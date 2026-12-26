#!/bin/sh
# check-bit-exact: D1/D2 diff gate between CPU, WebGL2 and WebGPU frames.
#
#   tools/check-bit-exact.sh [--frames 0,180,405,540,870|all] [--backend webgl2|webgpu|both]
#                            [--require d1|d2] [--cpu-dir DIR] [--json] [--exact]
#   tools/check-bit-exact.sh --cpu A.rgba --gl B.rgba [--wgpu C.rgba] [--require d1|d2] [--json]
#
# Without the fixture inputs (`--cpu`/`--gl`/`--wgpu`), frames are rendered via
# `tools/mcp/blood3d_mcp.py --call preview_frame` (one Chrome at a time) and
# compared with the CPU goldens in --cpu-dir. Exit 0 only when every requested
# backend meets --require; a missing backend fails with exit 3 and never prints ok.
set -eu
cd "$(dirname "$0")/.."

frames="0,180,405,540,870"
backend="both"
require=""
cpu_dir="/home/jp/opencode-gpu-qa/v14/cpu_golden"
json=0
exact=0
fixture_cpu=""
fixture_gl=""
fixture_wgpu=""

usage() {
    echo "usage: tools/check-bit-exact.sh [--frames LIST|all] [--backend webgl2|webgpu|both] [--require d1|d2] [--cpu-dir DIR] [--json] [--exact]" >&2
    echo "       tools/check-bit-exact.sh --cpu A.rgba --gl B.rgba [--wgpu C.rgba] [--require d1|d2] [--json]" >&2
}

while [ $# -gt 0 ]; do
    case "$1" in
        --frames|--backend|--require|--cpu-dir|--cpu|--gl|--wgpu)
            [ $# -ge 2 ] || { usage; exit 2; }
            opt=$1
            val=$2
            shift
            case "$opt" in
                --frames) frames=$val ;;
                --backend) backend=$val ;;
                --require) require=$val ;;
                --cpu-dir) cpu_dir=$val ;;
                --cpu) fixture_cpu=$val ;;
                --gl) fixture_gl=$val ;;
                --wgpu) fixture_wgpu=$val ;;
            esac
            ;;
        --json) json=1 ;;
        --exact) exact=1 ;;
        -h|--help) usage; exit 0 ;;
        *) usage; exit 2 ;;
    esac
    shift
done

if [ "$backend" != "webgl2" ] && [ "$backend" != "webgpu" ] && [ "$backend" != "both" ]; then
    usage; exit 2
fi
if [ -n "$require" ] && [ "$require" != "d1" ] && [ "$require" != "d2" ]; then
    usage; exit 2
fi

tmp=$(mktemp -d /home/jp/opencode-bit-exact.XXXXXX)
trap 'rm -rf "$tmp"' EXIT

if [ -n "$fixture_cpu" ] || [ -n "$fixture_gl" ] || [ -n "$fixture_wgpu" ]; then
    [ -n "$fixture_cpu" ] && [ -n "$fixture_gl" ] || { usage; exit 2; }
    [ -f "$fixture_cpu" ] && [ -f "$fixture_gl" ] || {
        echo "check-bit-exact: fixture input missing" >&2; exit 2
    }
    if [ -n "$fixture_wgpu" ] && [ ! -f "$fixture_wgpu" ]; then
        echo "check-bit-exact: fixture input missing" >&2; exit 2
    fi
    status=0
    report=""
    for pair in "webgl2:$fixture_gl" "webgpu:$fixture_wgpu"; do
        name=${pair%%:*}
        file=${pair#*:}
        [ -n "$file" ] || continue
        out=$(tools/blood3d bit-exact "$fixture_cpu" "$file" --json ${require:+--require "$require"} 2>"$tmp/err") || status=$?
        if [ "$status" -eq 2 ]; then
            cat "$tmp/err" >&2
            echo "check-bit-exact: invalid fixture input" >&2
            exit 2
        fi
        line=$(printf '%s' "$out" | tail -n 1)
        report=$(printf '%s\n{"frame":-1,"backend":"%s","diff":%s}' "$report" "$name" "$line")
    done
    if [ "$json" -eq 1 ]; then
        printf '[%s]\n' "$(printf '%s' "$report" | sed '/^$/d' | paste -sd, -)"
    else
        printf '%s\n' "$report" | sed '/^$/d'
    fi
    exit "$status"
fi

if [ "$frames" = "all" ]; then
    frames=$(seq 0 899 | paste -sd, -)
fi

# Resolve the backend list.
set -- webgl2
if [ "$backend" = "both" ]; then
    set -- webgl2 webgpu
elif [ "$backend" = "webgpu" ]; then
    set -- webgpu
fi
backends="$*"

status=0
report=""
for frame in $(printf '%s' "$frames" | tr ',' ' '); do
    case "$frame" in
        ''|*[!0-9]*) usage; exit 2 ;;
    esac
    f6=$(printf '%06d' "$frame")
    if [ -f "$cpu_dir/$f6.rgba" ]; then
        cpu="$cpu_dir/$f6.rgba"
    elif [ -f "$cpu_dir/$f6.png" ]; then
        cpu="$cpu_dir/$f6.png"
    else
        echo "check-bit-exact: missing CPU reference for frame $frame in $cpu_dir" >&2
        exit 3
    fi
    for name in $backends; do
        args="{\"project\":\"films/showcase\",\"frame\":$frame,\"backend\":\"$name\",\"scale\":1}"
        if [ "$exact" -eq 1 ]; then
            args="{\"project\":\"films/showcase\",\"frame\":$frame,\"backend\":\"$name\",\"scale\":1,\"exact\":true}"
        fi
        out_dir="$tmp/f${frame}_${name}"
        if ! python3 tools/mcp/blood3d_mcp.py --call preview_frame "$args" --out-dir "$out_dir" \
                >"$tmp/mcp.json" 2>"$tmp/mcp.err"; then
            echo "check-bit-exact: preview_frame failed for $name frame $frame" >&2
            cat "$tmp/mcp.err" >&2
            exit 3
        fi
        gpu="$out_dir/image_0.png"
        if [ ! -f "$gpu" ]; then
            echo "check-bit-exact: no PNG returned for $name frame $frame" >&2
            exit 3
        fi
        rc=0
        diff=$(tools/blood3d bit-exact "$cpu" "$gpu" --json ${require:+--require "$require"} 2>"$tmp/err") || rc=$?
        if [ "$rc" -eq 2 ]; then
            cat "$tmp/err" >&2
            exit 2
        fi
        if [ "$rc" -ne 0 ]; then status=$rc; fi
        line=$(printf '%s' "$diff" | tail -n 1)
        report=$(printf '%s\n{"frame":%s,"backend":"%s","diff":%s}' "$report" "$frame" "$name" "$line")
    done
done

if [ "$json" -eq 1 ]; then
    printf '[%s]\n' "$(printf '%s' "$report" | sed '/^$/d' | paste -sd, -)"
else
    printf '%s\n' "$report" | sed '/^$/d'
    if [ "$status" -eq 0 ]; then echo "ok: bit-exact gate ($backends, ${require:-report})"; fi
fi
exit "$status"
