"""cherry3d-mcp: Pure image/codec helpers: hashing, PNG, EXR, metrics and contact sheets.
"""

from __future__ import annotations

from typing import Any
from pathlib import Path
import hashlib
import json
import math
import struct
import zlib


def canonical_json(value: Any) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_files(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for path in paths:
        h.update(path.name.encode("utf-8"))
        h.update(b"\0")
        h.update(sha256_file(path).encode("ascii"))
        h.update(b"\n")
    return h.hexdigest()


def png_chunk(kind: bytes, data: bytes) -> bytes:
    return (
        struct.pack(">I", len(data))
        + kind
        + data
        + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    )


def png_encode_rgba(width: int, height: int, rgba: bytes, *, level: int = 9) -> bytes:
    """Encode RGBA8 bytes as a deterministic PNG (filter 0 on every scanline)."""
    if len(rgba) != width * height * 4:
        raise ValueError("RGBA buffer size mismatch")
    stride = width * 4
    raw = bytearray()
    for y in range(height):
        raw.append(0)  # filter type 0: None
        raw.extend(rgba[y * stride : (y + 1) * stride])
    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + png_chunk(b"IHDR", ihdr)
        + png_chunk(b"IDAT", zlib.compress(bytes(raw), level))
        + png_chunk(b"IEND", b"")
    )


def png_decode_rgba(data: bytes) -> tuple[int, int, bytes]:
    """Decode an 8-bit RGB/RGBA non-interlaced PNG into RGBA8 (stdlib only)."""
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("not a PNG")
    pos = 8
    width = height = 0
    channels = 0
    idat = bytearray()
    while pos + 8 <= len(data):
        size = struct.unpack(">I", data[pos : pos + 4])[0]
        kind = data[pos + 4 : pos + 8]
        payload = data[pos + 8 : pos + 8 + size]
        pos += 12 + size
        if kind == b"IHDR":
            width, height, depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", payload)
            if depth != 8 or interlace != 0 or color_type not in (2, 6):
                raise ValueError(f"unsupported PNG format depth={depth} color={color_type} interlace={interlace}")
            channels = 4 if color_type == 6 else 3
        elif kind == b"IDAT":
            idat.extend(payload)
        elif kind == b"IEND":
            break
    if width <= 0 or height <= 0 or channels == 0:
        raise ValueError("malformed PNG header")
    raw = zlib.decompress(bytes(idat))
    bpp = channels
    stride = width * bpp
    if len(raw) != height * (stride + 1):
        raise ValueError("malformed PNG scanline data")
    out = bytearray(width * height * 4)
    prev = bytearray(stride)
    for y in range(height):
        start = y * (stride + 1)
        ftype = raw[start]
        scan = bytearray(raw[start + 1 : start + 1 + stride])
        if ftype == 1:  # Sub
            for x in range(bpp, stride):
                scan[x] = (scan[x] + scan[x - bpp]) & 255
        elif ftype == 2:  # Up
            for x in range(stride):
                scan[x] = (scan[x] + prev[x]) & 255
        elif ftype == 3:  # Average
            for x in range(stride):
                left = scan[x - bpp] if x >= bpp else 0
                scan[x] = (scan[x] + ((left + prev[x]) >> 1)) & 255
        elif ftype == 4:  # Paeth
            for x in range(stride):
                a = scan[x - bpp] if x >= bpp else 0
                b = prev[x]
                c = prev[x - bpp] if x >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                pr = a if pa <= pb and pa <= pc else (b if pb <= pc else c)
                scan[x] = (scan[x] + pr) & 255
        elif ftype != 0:
            raise ValueError(f"unsupported PNG filter {ftype}")
        for x in range(width):
            s = x * bpp
            d = (y * width + x) * 4
            out[d] = scan[s]
            out[d + 1] = scan[s + 1]
            out[d + 2] = scan[s + 2]
            out[d + 3] = scan[s + 3] if bpp == 4 else 255
        prev = scan
    return width, height, bytes(out)


def _half_bits(v: float) -> int:
    """IEEE-754 binary16 bits for a finite float (round to nearest even)."""
    if v == 0.0:
        return 0
    sign = 0x8000 if v < 0.0 else 0
    v = abs(v)
    if v > 65504.0:
        return sign | 0x7BFF
    if v < 6.103515625e-5:
        return sign | min(0x03FF, int(round(v / 5.960464477539063e-8)))
    bits = struct.unpack(">I", struct.pack(">f", v))[0]
    exp = (bits >> 23) & 0xFF
    mant = bits & 0x7FFFFF
    half_exp = exp - 127 + 15
    if half_exp <= 0:
        return sign | ((mant | 0x800000) >> (14 - half_exp))
    return sign | (half_exp << 10) | (mant >> 13)


def write_exr_rgba(path: Path, width: int, height: int, rgba: bytes) -> str:
    """Write a deterministic uncompressed OpenEXR (RGBA, HALF) from RGBA8.

    Used as a stdlib fallback when the compiled harness does not emit `--exr-out`.
    Linear-to-sRGB is left untouched: RGBA8 values are normalized to [0, 1].
    """
    if len(rgba) != width * height * 4:
        raise ValueError("EXR source RGBA size mismatch")
    magic = struct.pack("<II", 20000630, 2)  # EXR magic + scanline image, no tiled/long-names
    attrs: list[bytes] = []
    attrs.append(b"channels\0" + struct.pack("<I", 0) + b"chlist\0")
    # Build channel list: A, B, G, R (OpenEXR requires alphabetical order).
    chlist = bytearray()
    for name in ("A", "B", "G", "R"):
        chlist.extend(name.encode("ascii") + b"\0")
        chlist.extend(struct.pack("<iI", 1, 0))  # HALF, pLinear=0, reserved
        chlist.extend(struct.pack("<ii", 1, 1))  # xSampling, ySampling
    chlist.append(0)
    attrs[-1] = b"channels\0" + struct.pack("<I", len(chlist)) + b"chlist\0" + bytes(chlist)
    attrs.append(b"compression\0" + struct.pack("<I", 1) + b"compression\0" + b"\x00")
    attrs.append(b"dataWindow\0" + struct.pack("<I", 16) + b"box2i\0"
                 + struct.pack("<iiii", 0, 0, width - 1, height - 1))
    attrs.append(b"displayWindow\0" + struct.pack("<I", 16) + b"box2i\0"
                 + struct.pack("<iiii", 0, 0, width - 1, height - 1))
    attrs.append(b"lineOrder\0" + struct.pack("<I", 1) + b"lineOrder\0" + b"\x00")
    attrs.append(b"pixelAspectRatio\0" + struct.pack("<I", 4) + b"float\0" + struct.pack("<f", 1.0))
    attrs.append(b"screenWindowCenter\0" + struct.pack("<I", 8) + b"v2f\0" + struct.pack("<ff", 0.0, 0.0))
    attrs.append(b"screenWindowWidth\0" + struct.pack("<I", 4) + b"float\0" + struct.pack("<f", 1.0))
    header = magic + b"".join(attrs) + b"\0"
    data_start = len(header) + height * 8
    offsets = [data_start + y * (8 + width * 8) for y in range(height)]
    offset_table = struct.pack(f"<{height}Q", *offsets)
    body = bytearray()
    for y in range(height):
        body.extend(struct.pack("<ii", y, width * 8))
        row = rgba[y * width * 4 : (y + 1) * width * 4]
        for x in range(width):
            r, g, b, a = row[x * 4 : x * 4 + 4]
            for c in (a, b, g, r):
                body.extend(struct.pack("<H", _half_bits(c / 255.0)))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + offset_table + bytes(body))
    return sha256_bytes(header + offset_table + bytes(body))


def psnr_ssim(a: bytes, b: bytes) -> dict[str, float]:
    """Deterministic PSNR (dB) and SSIM on equal-size RGBA8 buffers."""
    if len(a) != len(b) or len(a) % 4:
        raise ValueError("RGBA buffer size mismatch for perceptual metrics")
    count = len(a) // 4
    if count == 0:
        return {"psnr_db": 0.0, "ssim": 0.0}
    mse = 0.0
    mean_a = mean_b = 0.0
    var_a = var_b = cov = 0.0
    for i in range(0, len(a), 4):
        for c in range(3):
            x = a[i + c]
            y = b[i + c]
            d = x - y
            mse += d * d
            mean_a += x
            mean_b += y
            var_a += x * x
            var_b += y * y
            cov += x * y
    n = count * 3
    mean_a /= n
    mean_b /= n
    var_a = var_a / n - mean_a * mean_a
    var_b = var_b / n - mean_b * mean_b
    cov = cov / n - mean_a * mean_b
    mse /= n
    psnr = 99.0 if mse == 0 else 10.0 * math.log10((255.0 * 255.0) / mse)
    c1 = (0.01 * 255.0) ** 2
    c2 = (0.03 * 255.0) ** 2
    ssim = ((2 * mean_a * mean_b + c1) * (2 * cov + c2)) / (
        (mean_a * mean_a + mean_b * mean_b + c1) * (var_a + var_b + c2)
    )
    return {"psnr_db": round(psnr, 4), "ssim": round(ssim, 6)}


def compose_contact_sheet(
    frames: list[tuple[int, int, bytes]], cols: int, *, max_cell_w: int = 320, max_cell_h: int = 200
) -> tuple[int, int, bytes]:
    """Compose RGBA8 frames into a PNG grid with nearest-neighbour downscaling.

    `frames` is a list of (width, height, rgba_bytes). All frames must share size.
    """
    if not frames:
        raise ValueError("empty contact sheet")
    width, height, _ = frames[0]
    cols = max(1, min(cols, len(frames)))
    scale = min(1.0, max_cell_w / width, max_cell_h / height)
    cell_w = max(1, int(width * scale))
    cell_h = max(1, int(height * scale))
    rows = math.ceil(len(frames) / cols)
    sheet_w = cell_w * cols
    sheet_h = cell_h * rows
    bg = bytes((14, 16, 22, 255))
    sheet = bytearray(bg * (sheet_w * sheet_h))
    for idx, (fw, fh, rgba) in enumerate(frames):
        if fw != width or fh != height or len(rgba) != fw * fh * 4:
            raise ValueError("contact sheet frame size mismatch")
        gx = (idx % cols) * cell_w
        gy = (idx // cols) * cell_h
        for dy in range(cell_h):
            sy = dy * fh // cell_h
            src_off = sy * fw * 4
            dst_off = ((gy + dy) * sheet_w + gx) * 4
            for dx in range(cell_w):
                sx = dx * fw // cell_w
                so = src_off + sx * 4
                do = dst_off + dx * 4
                sheet[do : do + 4] = rgba[so : so + 4]
    return sheet_w, sheet_h, png_encode_rgba(sheet_w, sheet_h, bytes(sheet))
