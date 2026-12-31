#!/usr/bin/env python3
"""Apply Tupir Hisab custom launcher icons and splash screens to a Capacitor Android res/ dir.

Uses only the Python standard library (struct, zlib) so it works cleanly in any CI runner
without external native dependencies.
"""

from __future__ import annotations

import re
import struct
import sys
import zlib
from pathlib import Path


def _paeth(a: int, b: int, c: int) -> int:
    p = a + b - c
    pa = abs(p - a)
    pb = abs(p - b)
    pc = abs(p - c)
    if pa <= pb and pa <= pc:
        return a
    if pb <= pc:
        return b
    return c


def read_png_rgba(path: Path) -> tuple[int, int, bytearray]:
    raw = path.read_bytes()
    if raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"{path} is not a valid PNG file")

    pos = 8
    width = height = bit_depth = color_type = interlace = 0
    idat = bytearray()

    while pos < len(raw):
        length = struct.unpack(">I", raw[pos : pos + 4])[0]
        chunk_type = raw[pos + 4 : pos + 8]
        data = raw[pos + 8 : pos + 8 + length]
        pos += 12 + length

        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", data)
        elif chunk_type == b"IDAT":
            idat.extend(data)
        elif chunk_type == b"IEND":
            break

    if bit_depth != 8 or color_type != 6 or interlace != 0:
        raise ValueError(
            f"Unsupported PNG format in {path}: bit_depth={bit_depth}, color_type={color_type}, interlace={interlace}"
        )

    decomp = zlib.decompress(bytes(idat))
    bpp = 4
    stride = width * bpp
    out = bytearray(height * stride)
    in_pos = 0

    for y in range(height):
        flt = decomp[in_pos]
        in_pos += 1
        row_start = y * stride
        prev_start = (y - 1) * stride

        for x in range(stride):
            val = decomp[in_pos]
            in_pos += 1
            left = out[row_start + x - bpp] if x >= bpp else 0
            up = out[prev_start + x] if y > 0 else 0
            up_left = out[prev_start + x - bpp] if (y > 0 and x >= bpp) else 0

            if flt == 0:
                out[row_start + x] = val
            elif flt == 1:
                out[row_start + x] = (val + left) & 0xFF
            elif flt == 2:
                out[row_start + x] = (val + up) & 0xFF
            elif flt == 3:
                out[row_start + x] = (val + ((left + up) >> 1)) & 0xFF
            elif flt == 4:
                out[row_start + x] = (val + _paeth(left, up, up_left)) & 0xFF
            else:
                raise ValueError(f"Unknown PNG filter {flt}")

    return width, height, out


def write_png_rgba(path: Path, width: int, height: int, rgba: bytes | bytearray) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    stride = width * 4
    raw_lines = bytearray((stride + 1) * height)
    for y in range(height):
        dst = y * (stride + 1)
        src = y * stride
        raw_lines[dst] = 0
        raw_lines[dst + 1 : dst + 1 + stride] = rgba[src : src + stride]

    def chunk(ctype: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(ctype + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + ctype + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_lines), level=6)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    path.write_bytes(png)


def resize_bilinear(src_w: int, src_h: int, src: bytearray, dst_w: int, dst_h: int) -> bytearray:
    dst = bytearray(dst_w * dst_h * 4)
    x_ratio = (src_w - 1) / max(1, dst_w - 1) if dst_w > 1 else 0.0
    y_ratio = (src_h - 1) / max(1, dst_h - 1) if dst_h > 1 else 0.0

    for dy in range(dst_h):
        sy = dy * y_ratio
        y0 = int(sy)
        y1 = min(y0 + 1, src_h - 1)
        fy = sy - y0
        row0 = y0 * src_w * 4
        row1 = y1 * src_w * 4

        for dx in range(dst_w):
            sx = dx * x_ratio
            x0 = int(sx)
            x1 = min(x0 + 1, src_w - 1)
            fx = sx - x0

            p00 = row0 + x0 * 4
            p10 = row0 + x1 * 4
            p01 = row1 + x0 * 4
            p11 = row1 + x1 * 4

            w00 = (1.0 - fx) * (1.0 - fy)
            w10 = fx * (1.0 - fy)
            w01 = (1.0 - fx) * fy
            w11 = fx * fy

            out_i = (dy * dst_w + dx) * 4
            for c in range(4):
                v = (
                    src[p00 + c] * w00
                    + src[p10 + c] * w10
                    + src[p01 + c] * w01
                    + src[p11 + c] * w11
                )
                dst[out_i + c] = int(round(v))

    return dst


def apply_circle_mask(size: int, rgba: bytearray) -> bytearray:
    out = bytearray(rgba)
    center = (size - 1) / 2.0
    radius = size / 2.0
    for y in range(size):
        dy = y - center
        for x in range(size):
            dx = x - center
            dist = (dx * dx + dy * dy) ** 0.5
            alpha_idx = (y * size + x) * 4 + 3
            if dist > radius:
                out[alpha_idx] = 0
            elif dist > radius - 1.0:
                factor = max(0.0, min(1.0, radius - dist))
                out[alpha_idx] = int(round(out[alpha_idx] * factor))
    return out


def make_splash(
    canvas_w: int,
    canvas_h: int,
    icon_src_w: int,
    icon_src_h: int,
    icon_src: bytearray,
    bg_rgb: tuple[int, int, int] = (0xED, 0xF3, 0xFC),
) -> bytearray:
    bg_pixel = bytes((bg_rgb[0], bg_rgb[1], bg_rgb[2], 255))
    canvas = bytearray(bg_pixel * (canvas_w * canvas_h))
    icon_size = max(96, int(min(canvas_w, canvas_h) * 0.28))
    resized_icon = resize_bilinear(icon_src_w, icon_src_h, icon_src, icon_size, icon_size)

    ox = (canvas_w - icon_size) // 2
    oy = (canvas_h - icon_size) // 2

    for y in range(icon_size):
        dst_y = oy + y
        for x in range(icon_size):
            src_i = (y * icon_size + x) * 4
            sa = resized_icon[src_i + 3] / 255.0
            if sa <= 0.0:
                continue
            dst_i = (dst_y * canvas_w + (ox + x)) * 4
            for c in range(3):
                canvas[dst_i + c] = int(
                    round(resized_icon[src_i + c] * sa + canvas[dst_i + c] * (1.0 - sa))
                )
            canvas[dst_i + 3] = 255

    return canvas


def write_adaptive_xml(res_dir: Path) -> None:
    bg_xml = """<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#1D68F6</color>
</resources>
"""
    (res_dir / "values").mkdir(parents=True, exist_ok=True)
    (res_dir / "values" / "ic_launcher_background.xml").write_text(bg_xml, encoding="utf-8")

    adaptive_xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""
    anydpi_dir = res_dir / "mipmap-anydpi-v26"
    anydpi_dir.mkdir(parents=True, exist_ok=True)
    (anydpi_dir / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
    (anydpi_dir / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")

    # Remove default Capacitor vector foreground so our mipmap PNG foreground is used on API 24+.
    default_fg = res_dir / "drawable-v24" / "ic_launcher_foreground.xml"
    if default_fg.exists():
        default_fg.unlink()


def write_app_name(res_dir: Path, app_name: str = "Tupir Hisab") -> None:
    strings_path = res_dir / "values" / "strings.xml"
    if not strings_path.exists():
        return
    text = strings_path.read_text(encoding="utf-8")
    for key in ("app_name", "title_activity_main"):
        pattern = rf'(<string\s+name="{key}">)(.*?)(</string>)'
        text = re.sub(pattern, rf"\g<1>{app_name}\g<3>", text)
    strings_path.write_text(text, encoding="utf-8")


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: apply-android-branding.py <android/app/src/main/res>", file=sys.stderr)
        return 1

    repo_root = Path(__file__).resolve().parent.parent
    res_dir = Path(sys.argv[1]).resolve()
    icon_path = repo_root / "public" / "pwa-512x512.png"
    maskable_path = repo_root / "public" / "pwa-maskable-512x512.png"

    iw, ih, icon_rgba = read_png_rgba(icon_path)
    mw, mh, maskable_rgba = read_png_rgba(maskable_path)

    # Android launcher icon sizes: (folder, legacy_size, adaptive_foreground_size)
    densities = [
        ("mipmap-mdpi", 48, 108),
        ("mipmap-hdpi", 72, 162),
        ("mipmap-xhdpi", 96, 216),
        ("mipmap-xxhdpi", 144, 324),
        ("mipmap-xxxhdpi", 192, 432),
    ]

    for folder, legacy_size, fg_size in densities:
        out_dir = res_dir / folder
        legacy = resize_bilinear(iw, ih, icon_rgba, legacy_size, legacy_size)
        rounded = apply_circle_mask(legacy_size, legacy)
        fg = resize_bilinear(mw, mh, maskable_rgba, fg_size, fg_size)

        write_png_rgba(out_dir / "ic_launcher.png", legacy_size, legacy_size, legacy)
        write_png_rgba(out_dir / "ic_launcher_round.png", legacy_size, legacy_size, rounded)
        write_png_rgba(out_dir / "ic_launcher_foreground.png", fg_size, fg_size, fg)

    write_adaptive_xml(res_dir)
    write_app_name(res_dir, "Tupir Hisab")

    # Generate clean light icy-blue splash screens with centered Tupir Hisab logo
    splash_targets = [
        ("drawable", 480, 480),
        ("drawable-port-mdpi", 320, 480),
        ("drawable-port-hdpi", 480, 800),
        ("drawable-port-xhdpi", 720, 1280),
        ("drawable-port-xxhdpi", 960, 1600),
        ("drawable-port-xxxhdpi", 1280, 1920),
        ("drawable-land-mdpi", 480, 320),
        ("drawable-land-hdpi", 800, 480),
        ("drawable-land-xhdpi", 1280, 720),
        ("drawable-land-xxhdpi", 1600, 960),
        ("drawable-land-xxxhdpi", 1920, 1280),
    ]

    for folder, sw, sh in splash_targets:
        splash_rgba = make_splash(sw, sh, iw, ih, icon_rgba)
        write_png_rgba(res_dir / folder / "splash.png", sw, sh, splash_rgba)

    print(f"Applied custom Tupir Hisab icons and splash screens to {res_dir}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
