#!/usr/bin/env python3
"""Activa los assets PBR externos del escaparate y genera su banda sonora.

Los GLB y el HDRI NO se generan: se descargan de URLs fijadas con verificación
SHA-256 (ver `AGENTS.md` para licencias y atribución). Este script solo comprueba
o descarga exactamente esos bytes y sintetiza `assets/workshop_theme.wav` de
forma determinista (30 s, 44100 Hz, PCM16).

Uso:
    python3 films/showcase/generate_assets.py            # verifica / descarga
    python3 films/showcase/generate_assets.py --no-net   # solo verifica locales
"""
import hashlib
import math
import struct
import sys
import urllib.request
from pathlib import Path

ASSETS = Path(__file__).resolve().parent / "assets"

# (nombre, URL, sha256, bytes, licencia) — fijados, sin red en el render.
PINNED = (
    (
        "DamagedHelmet.glb",
        "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/DamagedHelmet/glTF-Binary/DamagedHelmet.glb",
        "a1e3b04de97b11de564ce6e53b95f02954a297f0008183ac63a4f5974f6b32d8",
        3773916,
        "CC-BY 4.0",
    ),
    (
        "Fox.glb",
        "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Fox/glTF-Binary/Fox.glb",
        "d97044e701822bac5a62696459b27d7b375aada5de8574ed4362edbba94771f7",
        162852,
        "CC0 1.0",
    ),
    (
        "studio_small_09_1k.hdr",
        "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/studio_small_09_1k.hdr",
        "e7cfda5f4e98e623db12b8bfd0184e048488e4855d9c83e2751fb44a32e80c45",
        1615248,
        "CC0 1.0",
    ),
    # Descargado y evaluado, pero NO declarado en film.json: sus 4 PNG 2K
    # (9,56 MB) elevan el tiempo de fotograma por encima del objetivo de 10 min
    # en 900 frames. Se conserva el pin por si se reactiva en su momento.
    (
        "Lantern.glb",
        "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Lantern/glTF-Binary/Lantern.glb",
        "a79458c4b02d695187a952f23a63b8bf278e7bc3d316a3c2a314f2d6974181f1",
        9564264,
        "CC0 1.0",
    ),
)


def synth_wav(duration_s: float = 30.0, rate: int = 44100) -> bytes:
    """Banda sonora determinista de 30 s: drone, campanas y aire filtrado."""
    import array

    n = int(duration_s * rate)
    state = 20261225
    lp = 0.0
    pcm = array.array("h")
    chimes = (
        (0.25, 392.00), (2.60, 587.33), (5.40, 783.99), (8.20, 523.25),
        (11.00, 659.25), (13.80, 880.00), (16.60, 587.33), (19.40, 783.99),
        (22.20, 523.25), (25.00, 659.25), (27.40, 392.00),
    )
    motif = (98.00, 110.00, 123.47, 130.81, 146.83, 130.81, 110.00, 98.00)
    for i in range(n):
        t = i / rate
        state = (1103515245 * state + 12345) & 0x7FFFFFFF
        white = (state / 0x3FFFFFFF) - 1.0
        lp = lp * 0.996 + white * 0.004
        swell = 0.55 + 0.45 * math.sin(2 * math.pi * 0.0833333 * t - 0.5)
        root = motif[min(int(t / 3.75), len(motif) - 1)]
        drone = (0.22 * math.sin(2 * math.pi * root * t)
                 + 0.14 * math.sin(2 * math.pi * root * 1.4983 * t + 0.3)
                 + 0.07 * math.sin(2 * math.pi * root * 2.0 * t + 0.7)) * swell
        bell = 0.0
        for hit, freq in chimes:
            dt = t - hit
            if 0.0 <= dt < 2.6:
                env = math.exp(-dt * 1.7) * min(1.0, dt * 80.0)
                bell += env * (0.16 * math.sin(2 * math.pi * freq * dt)
                               + 0.07 * math.sin(2 * math.pi * freq * 2.01 * dt)
                               + 0.025 * math.sin(2 * math.pi * freq * 3.98 * dt))
        fade_in = min(1.0, t / 0.45)
        fade_out = min(1.0, (duration_s - t) / 1.4)
        v = (drone + bell + 0.50 * lp) * fade_in * fade_out
        s = max(-1.0, min(1.0, v))
        pcm.append(int(round(s * 32767)))
    data = pcm.tobytes()
    header = struct.pack("<4sI4s4sIHHIIHH", b"RIFF", 36 + len(data), b"WAVE",
                         b"fmt ", 16, 1, 1, rate, rate * 2, 2, 16)
    header += struct.pack("<4sI", b"data", len(data))
    return header + data


def main() -> int:
    ASSETS.mkdir(parents=True, exist_ok=True)
    allow_net = "--no-net" not in sys.argv
    for name, url, want_sha, want_size, license_id in PINNED:
        path = ASSETS / name
        if not path.exists() and allow_net:
            with urllib.request.urlopen(url, timeout=120) as resp:
                path.write_bytes(resp.read())
        if path.exists():
            data = path.read_bytes()
            got_sha = hashlib.sha256(data).hexdigest()
            if got_sha != want_sha or len(data) != want_size:
                print(f"ERROR: {name} sha256/size mismatch: {got_sha} {len(data)}",
                      file=sys.stderr)
                return 1
            print(f"{name}: {len(data)} B sha256={got_sha} ({license_id})")
        elif name != "Lantern.glb":
            print(f"ERROR: missing asset {name} (pass without --no-net to fetch)",
                  file=sys.stderr)
            return 1
    wav = synth_wav()
    (ASSETS / "workshop_theme.wav").write_bytes(wav)
    print(f"workshop_theme.wav: {len(wav)} B "
          f"sha256={hashlib.sha256(wav).hexdigest()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
