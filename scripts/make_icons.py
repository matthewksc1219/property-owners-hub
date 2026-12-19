#!/usr/bin/env python3
"""Generate PNG icons matching assets/icon.svg (no external assets)."""
from PIL import Image, ImageDraw
import os

OUT = os.path.join(os.path.dirname(__file__), "..", "assets")


def draw(size):
    s = size / 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(96 * s), fill=(20, 83, 45, 255))
    d.rounded_rectangle([118 * s, 150 * s, 288 * s, 412 * s], radius=int(14 * s), fill=(255, 255, 255, 255))
    d.rounded_rectangle([288 * s, 220 * s, 394 * s, 412 * s], radius=int(14 * s), fill=(187, 247, 208, 255))
    d.polygon([(96 * s, 158 * s), (203 * s, 74 * s), (310 * s, 158 * s)], fill=(180, 83, 9, 255))
    for x, y in [(146, 196), (218, 196), (146, 264), (218, 264)]:
        d.rounded_rectangle([x * s, y * s, (x + 42) * s, (y + 42) * s], radius=int(8 * s), fill=(22, 101, 52, 255))
    d.rounded_rectangle([316 * s, 258 * s, 366 * s, 300 * s], radius=int(8 * s), fill=(22, 101, 52, 255))
    d.rounded_rectangle([182 * s, 338 * s, 230 * s, 412 * s], radius=int(10 * s), fill=(180, 83, 9, 255))
    d.ellipse([330 * s, 80 * s, 434 * s, 184 * s], fill=(245, 158, 11, 255))
    d.line([(358 * s, 132 * s), (376 * s, 150 * s), (410 * s, 114 * s)], fill=(255, 255, 255, 255),
           width=max(2, int(16 * s)), joint="curve")
    return img


if __name__ == "__main__":
    for size in (64, 180, 192, 512):
        draw(size).save(os.path.join(OUT, f"icon-{size}.png"))
        print("icon", size)
