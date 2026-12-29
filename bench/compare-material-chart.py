#!/usr/bin/env python3
"""Perceptual comparison of the 12-material PBR chart: cherry3d vs three.js r188.

Stdlib + Pillow only (no numpy). Two modes:

  python3 bench/compare-material-chart.py --capture
      Serves bench/browser/ locally, caches three.js r188 from commit ecad852,
      runs Chrome headless on both chart pages with the real GPU flags, captures
      canvas.toDataURL PNGs into bench/out/material-chart/{three,blood}.png, and
      prints the perceptual JSON report.

  python3 bench/compare-material-chart.py
      Recomputes the report from the existing PNGs.

Metrics mirror pkg/cherry3d/testing/perceptual_tests.blood: PSNR on RGB, SSIM on
non-overlapping 8x8 windows (Rec.601 luma, C1=650.25, C2=5852.25) and CIE76
DeltaE (sRGB -> XYZ D65 -> Lab). The evaluation mask is the analytic inscribed
silhouette of the 12 projected spheres, identical for both images and independent
of their pixels; 8x8 SSIM windows are kept only when fully inside the mask.
"""
import argparse
import base64
import http.server
import json
import math
import os
import shutil
import socket
import socketserver
import subprocess
import sys
import time
import urllib.parse

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BROWSER = os.path.join(ROOT, "bench", "browser")
OUT = os.path.join(ROOT, "bench", "out", "material-chart")
THREE_PNG = os.path.join(OUT, "three.png")
BLOOD_PNG = os.path.join(OUT, "blood.png")
DIFF_PNG = os.path.join(OUT, "diff.png")
SIDE_PNG = os.path.join(OUT, "side-by-side.png")

# Chart id c3d-mat-v1: kept in sync with material-chart.html and
# cherry3d-material-chart.html; --capture checks these literals in both pages.
W, H = 640, 360
R, SEG_U, SEG_V = 0.48, 32, 24
DIST, FOV, DX, DY = 5.5, 40, 1.10, 1.10
BG_SRGB = [13, 15, 23]
CUBE_SIZE = 64
EXPOSURE_PRE = 1.0 / 0.6
SWATCHES = [
    "gold", "copper", "chrome", "dielectric", "clay", "wet",
    "clearcoat", "sheen", "glass", "emissive", "marble", "graphite",
]
LIMITS = {"max_mean_delta_e": 2.0, "min_ssim": 0.97, "min_psnr_db": 30.0}
GPU_FLAGS = ("--ignore-gpu-blocklist --use-gl=angle --use-angle=gl "
             "--enable-unsafe-webgpu --enable-features=Vulkan").split()
CHROME = os.environ.get("CHROME", "google-chrome-stable")
SPEC_MARKERS = (
    "const W = 640, H = 360, R = 0.48, SEG_U = 32, SEG_V = 24;",
    "const DIST = 5.5, FOV = 40, DX = 1.10, DY = 1.10;",
    "const BG_SRGB = [13, 15, 23], CUBE_SIZE = 64;",
    "const EXPOSURE_PRE = 1.0;",
    "const LIGHTS = [",
)


def check_spec():
    """Fail loudly if the two chart pages drift from the Python mask spec."""
    for name in ("material-chart.html", "cherry3d-material-chart.html"):
        text = open(os.path.join(BROWSER, name), encoding="utf-8").read()
        if "c3d-mat-v1" not in text:
            raise SystemExit(f"spec mismatch: {name} lacks chart id c3d-mat-v1")
        for marker in SPEC_MARKERS:
            if marker not in text:
                raise SystemExit(f"spec mismatch: {name} lacks {marker!r}")


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def vendor_three(dest):
    """Reuse the r188 modules cached by compare-current.sh / commit ecad852."""
    cached = os.path.join(OUT, "vendor")
    os.makedirs(cached, exist_ok=True)
    for name in ("three.module.min.js", "three.core.js"):
        target = os.path.join(cached, name)
        if not os.path.isfile(target) or os.path.getsize(target) < 10000:
            blob = subprocess.check_output(
                ["git", "show", f"ecad852:bench/browser/{name}"], cwd=ROOT)
            with open(target, "wb") as f:
                f.write(blob)
        shutil.copyfile(target, os.path.join(dest, name))


class CaptureHandler(http.server.SimpleHTTPRequestHandler):
    root = BROWSER
    out_dir = OUT
    result_path = None

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=self.root, **kw)

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length)
        if parsed.path.startswith("/upload/"):
            name = os.path.basename(parsed.path)
            if not name.endswith(".png") or "/" in name:
                self.send_error(400)
                return
            if not body.startswith(b"data:image/png;base64,"):
                self.send_error(400, "not a PNG data URL")
                return
            raw = base64.b64decode(body.split(b",", 1)[1])
            with open(os.path.join(self.out_dir, name), "wb") as f:
                f.write(raw)
            self.send_response(204)
            self.end_headers()
            return
        self.send_error(404)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/r":
            q = urllib.parse.parse_qs(parsed.query)
            payload = q.get("data", ["{}"])[0]
            if self.result_path:
                with open(self.result_path, "w", encoding="utf-8") as f:
                    f.write(payload)
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def log_message(self, *a):
        pass


def run_capture():
    """Run both pages in the same Chrome/GPU configuration and collect PNGs."""
    os.makedirs(OUT, exist_ok=True)
    work = os.path.join(OUT, "serve")
    if os.path.isdir(work):
        shutil.rmtree(work)
    os.makedirs(work)
    for name in os.listdir(BROWSER):
        if name.endswith((".html", ".js")):
            shutil.copyfile(os.path.join(BROWSER, name), os.path.join(work, name))
    vendor_three(work)
    for f in (THREE_PNG, BLOOD_PNG):
        if os.path.exists(f):
            os.remove(f)

    port = free_port()
    result_file = os.path.join(work, "result.json")
    handler = type("H", (CaptureHandler,), {
        "root": work, "out_dir": OUT, "result_path": result_file})
    class Server(socketserver.ThreadingTCPServer):
        allow_reuse_address = True
        daemon_threads = True
    srv = Server(("127.0.0.1", port), handler)
    import threading
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    reports = {}
    try:
        for page, key in (("material-chart.html", "three"),
                          ("cherry3d-material-chart.html", "blood")):
            if os.path.exists(result_file):
                os.remove(result_file)
            # Chrome profiles contain Singleton* symlinks; keep them outside
            # the workspace so Blood's package file scanner never sees them.
            profile = os.path.join("/tmp/opencode", "material-chart-profile-" + key)
            cmd = [CHROME, "--headless=new", "--no-sandbox", "--disable-dev-shm-usage",
                   *GPU_FLAGS, f"--user-data-dir={profile}", "--window-size=640,360",
                   f"http://127.0.0.1:{port}/{page}"]
            logf = open(os.path.join(OUT, "chrome-" + key + ".log"), "w")
            proc = subprocess.Popen(cmd, stdout=logf, stderr=subprocess.STDOUT)
            logf.close()
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                if os.path.isfile(result_file):
                    break
                if proc.poll() is not None:
                    break
                time.sleep(0.15)
            time.sleep(0.3)
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
            if not os.path.isfile(result_file):
                raise SystemExit(f"capture: {page} produced no result (Chrome exited or timed out)")
            with open(result_file, encoding="utf-8") as f:
                rep = json.load(f)
            reports[key] = rep
            png = os.path.join(OUT, key + ".png")
            if "error" in rep or not os.path.isfile(png):
                raise SystemExit(f"capture: {page} failed: {json.dumps(rep)}")
            print(f"capture: {key} -> {png} adapter={rep.get('adapter')}", file=sys.stderr)
        with open(os.path.join(OUT, "capture.json"), "w", encoding="utf-8") as f:
            json.dump(reports, f, indent=2, ensure_ascii=False)
    finally:
        srv.shutdown()
        srv.server_close()
    return reports


def sphere_mask():
    """Analytic inscribed disc for each projected sphere, eroded by 2 px."""
    mask = [[False] * W for _ in range(H)]
    tan_half = math.tan(math.radians(FOV) / 2)
    for i in range(12):
        cx = (i % 6 - 2.5) * DX
        cy = (0.5 - i // 6) * DY
        px = W / 2 + (cx / (DIST * tan_half * (W / H))) * (W / 2)
        py = H / 2 - (cy / (DIST * tan_half)) * (H / 2)
        L = math.hypot(cx, cy, DIST)
        alpha = math.asin(R / L)
        beta = math.atan(math.hypot(cx, cy) / DIST)
        # Conservative inscribed radius in pixels (perspective ellipse -> circle).
        r_in = min(math.tan(beta + alpha) - math.tan(beta),
                   math.tan(beta) - math.tan(beta - alpha)) * (H / 2) / tan_half
        rad = max(1.0, 0.90 * r_in - 2.0)
        x0, x1 = max(0, int(px - rad)), min(W - 1, int(px + rad))
        y0, y1 = max(0, int(py - rad)), min(H - 1, int(py + rad))
        for y in range(y0, y1 + 1):
            for x in range(x0, x1 + 1):
                if (x + 0.5 - px) ** 2 + (y + 0.5 - py) ** 2 <= rad * rad:
                    mask[y][x] = True
    return mask, tan_half


def srgb_to_linear(c):
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def lab_table():
    """sRGB8 -> CIE Lab(D65) LUT, matching perceptual_tests.blood exactly."""
    tab = []
    for v in range(256):
        tab.append(srgb_to_linear(v))
    def f(t):
        eps = 216.0 / 24389.0
        kappa = 24389.0 / 27.0
        return t ** (1 / 3) if t > eps else (kappa * t + 16.0) / 116.0
    return tab, f


LIN, F_LAB = lab_table()


def rgb_to_lab(r, g, b):
    lr, lg, lb = LIN[r], LIN[g], LIN[b]
    x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047
    y = 0.2126729 * lr + 0.7151522 * lg + 0.0721750 * lb
    z = (0.0193339 * lr + 0.1191920 * lg + 0.9503041 * lb) / 1.08883
    fx, fy, fz = F_LAB(x), F_LAB(y), F_LAB(z)
    return 116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)


def luma(p):
    return 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2]


def percentile(vals, q):
    s = sorted(vals)
    if not s:
        return 0.0
    idx = min(len(s) - 1, max(0, int(math.ceil(q * len(s))) - 1))
    return s[idx]


def compare(three_path, blood_path):
    im_a = Image.open(three_path).convert("RGB")
    im_b = Image.open(blood_path).convert("RGB")
    if im_a.size != im_b.size or im_a.size != (W, H):
        raise SystemExit(f"unexpected sizes: three={im_a.size}, blood={im_b.size}, expected {(W, H)}")
    a, b = im_a.load(), im_b.load()
    mask, tan_half = sphere_mask()

    mse_sum = 0.0
    de_all = []
    per_swatch = [[] for _ in range(12)]
    for y in range(H):
        for x in range(W):
            if not mask[y][x]:
                continue
            pa, pb = a[x, y], b[x, y]
            for k in range(3):
                d = pa[k] - pb[k]
                mse_sum += d * d
            la, lb = rgb_to_lab(*pa), rgb_to_lab(*pb)
            de = math.sqrt(sum((la[k] - lb[k]) ** 2 for k in range(3)))
            de_all.append(de)
            i = min(11, max(0, x // (W // 6))) + 6 * (0 if y < H // 2 else 1)
            per_swatch[i].append(de)
    n = len(de_all)
    mse = mse_sum / (n * 3)
    psnr = float("inf") if mse <= 0 else 10.0 * math.log10(65025.0 / mse)

    # 8x8 SSIM, matching the Blood window algorithm exactly for windows
    # fully contained in the analytic mask (no edge/background contamination).
    C1, C2 = 650.25, 5852.25
    ssim_sum, windows = 0.0, 0
    for wy in range(0, H - 7, 8):
        for wx in range(0, W - 7, 8):
            if not all(mask[wy + dy][wx + dx]
                       for dy in range(8) for dx in range(8)):
                continue
            la = [luma(a[wx + dx, wy + dy]) for dy in range(8) for dx in range(8)]
            lb = [luma(b[wx + dx, wy + dy]) for dy in range(8) for dx in range(8)]
            mx = sum(la) / 64.0
            my = sum(lb) / 64.0
            vx = sum((v - mx) ** 2 for v in la) / 64.0
            vy = sum((v - my) ** 2 for v in lb) / 64.0
            cxy = sum((la[k] - mx) * (lb[k] - my) for k in range(64)) / 64.0
            ssim_sum += ((2 * mx * my + C1) * (2 * cxy + C2)) / (
                (mx * mx + my * my + C1) * (vx + vy + C2))
            windows += 1
    ssim = ssim_sum / windows if windows else 0.0

    # Full-frame stats (background included) for honest context.
    full_sum = 0.0
    for y in range(H):
        for x in range(W):
            for k in range(3):
                d = a[x, y][k] - b[x, y][k]
                full_sum += d * d
    full_mse = full_sum / (W * H * 3)
    full_psnr = float("inf") if full_mse <= 0 else 10.0 * math.log10(65025.0 / full_mse)

    swatches = {}
    for i, name in enumerate(SWATCHES):
        vals = per_swatch[i]
        swatches[name] = {
            "pixels": len(vals),
            "mean_delta_e": round(sum(vals) / len(vals), 3) if vals else None,
            "p95_delta_e": round(percentile(vals, 0.95), 3) if vals else None,
        }

    # Heatmap: DeltaE scaled to [0, 20] mapped black -> blue -> yellow -> red.
    heat = Image.new("RGB", (W, H))
    hp = heat.load()
    de_map = {}
    for y in range(H):
        for x in range(W):
            pa, pb = a[x, y], b[x, y]
            la, lb = rgb_to_lab(*pa), rgb_to_lab(*pb)
            de = math.sqrt(sum((la[k] - lb[k]) ** 2 for k in range(3)))
            de_map[(x, y)] = de
            if not mask[y][x]:
                hp[x, y] = (10, 12, 18)
                continue
            t = min(1.0, de / 20.0)
            if t < 0.5:
                u = t * 2
                hp[x, y] = (int(30 * u), int(80 * u), int(220 * u))
            else:
                u = (t - 0.5) * 2
                hp[x, y] = (int(30 + 225 * u), int(80 + 140 * u), int(220 * (1 - u)))
    heat.save(DIFF_PNG)
    side = Image.new("RGB", (W * 2, H))
    side.paste(im_a, (0, 0))
    side.paste(im_b, (W, 0))
    side.save(SIDE_PNG)

    metrics = {
        "psnr_db": round(psnr, 3) if math.isfinite(psnr) else None,
        "ssim_8x8": round(ssim, 6),
        "delta_e_mean": round(sum(de_all) / n, 4),
        "delta_e_p95": round(percentile(de_all, 0.95), 4),
        "delta_e_max": round(max(de_all), 4),
        "full_frame_psnr_db": round(full_psnr, 3) if math.isfinite(full_psnr) else None,
        "ssim_windows": windows,
        "mask_pixels": n,
    }
    ok = (metrics["delta_e_mean"] < LIMITS["max_mean_delta_e"]
          and metrics["ssim_8x8"] > LIMITS["min_ssim"]
          and (metrics["psnr_db"] is None or metrics["psnr_db"] >= LIMITS["min_psnr_db"]))
    report = {
        "chart": "c3d-mat-v1",
        "size": [W, H],
        "three_png": os.path.relpath(three_path, ROOT),
        "blood_png": os.path.relpath(blood_path, ROOT),
        "diff_png": os.path.relpath(DIFF_PNG, ROOT),
        "metrics": metrics,
        "per_swatch": swatches,
        "limits": LIMITS,
        "mask": ("analytic inscribed sphere discs (0.90*r_in - 2 px); "
                 "8x8 SSIM windows fully inside the mask"),
        "notes": ("cherry3d WebGL2 L8a GLSL_PBR_VS/FS with r188-equivalent GGX Smith-correlated "
                  "visibility, multiscatter compensation, exact 16x16 RG16F DFG LUT, GPU PMREM "
                  "convolution, clearcoat/sheen/transmission/anisotropy/emissive HDR layers and "
                  "exact ACESFilmicToneMapping + sRGB; RGBA16F used only offscreen for the "
                  "linear transmission buffer, presentation is RGBA8 sRGB"),
        "ok": ok,
    }
    caps = os.path.join(OUT, "capture.json")
    if os.path.isfile(caps):
        with open(caps, encoding="utf-8") as f:
            c = json.load(f)
        report["captures"] = {
            k: {kk: v[kk] for kk in ("engine", "adapter", "three_revision",
                                     "backend", "draw_calls", "upload_status")
                if kk in v}
            for k, v in c.items()
        }
    return report


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--capture", action="store_true",
                    help="render both PNGs in Chrome headless before comparing")
    ap.add_argument("--three", default=THREE_PNG)
    ap.add_argument("--blood", default=BLOOD_PNG)
    ap.add_argument("--out", default=os.path.join(OUT, "metrics.json"))
    args = ap.parse_args()
    check_spec()
    if args.capture:
        run_capture()
    rep = compare(args.three, args.blood)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=2, ensure_ascii=False)
    print(json.dumps(rep, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
