#!/usr/bin/env python3
"""生成 PWA 图标（运行一次即可）。

用法（使用 DSH 自带的带 Pillow 的 Python）：
  /Users/marson/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3 tools/make_icons.py
"""

from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
BG = (0xBC, 0x5A, 0x38, 255)
FG = (0xFA, 0xF6, 0xEF, 255)
DESIGN = 64.0  # 设计稿坐标：64 x 64


def draw_icon(size: int, content_scale: float) -> Image.Image:
    ss = 4  # 超采样，边缘更干净
    px = size * ss
    unit = px / DESIGN
    img = Image.new("RGB", (px, px), BG[:3])
    draw = ImageDraw.Draw(img)

    def p(x: float, y: float) -> tuple[float, float]:
        cx = cy = DESIGN / 2
        return ((cx + (x - cx) * content_scale) * unit, (cy + (y - cy) * content_scale) * unit)

    # 碗：椭圆下半部分（平边在 y=31，深度到 y=47）
    x0, y0 = p(16, 15)
    x1, y1 = p(48, 47)
    draw.chord([x0, y0, x1, y1], 0, 180, fill=FG)

    # 碗底横线
    bx0, by0 = p(13, 51)
    bx1, by1 = p(51, 55)
    draw.rounded_rectangle([bx0, by0, bx1, by1], radius=(by1 - by0) / 2, fill=FG)

    # 三缕热气
    for x, top, bottom in ((25, 13, 21.4), (32, 9.5, 18.5), (39, 13, 21.4)):
        sx0, sy0 = p(x - 1.5, top)
        sx1, sy1 = p(x + 1.5, bottom)
        draw.rounded_rectangle([sx0, sy0, sx1, sy1], radius=(sx1 - sx0) / 2, fill=FG)

    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    targets = [
        ("icon-512.png", 512, 0.82),
        ("icon-192.png", 192, 0.82),
        ("icon-maskable-512.png", 512, 0.72),
        ("apple-touch-icon.png", 180, 0.86),
    ]

    for name, size, scale in targets:
        icon = draw_icon(size, scale)
        icon.save(OUT / name, "PNG", optimize=True)
        print(f"✓ assets/{name}  {size}x{size}")


if __name__ == "__main__":
    main()
