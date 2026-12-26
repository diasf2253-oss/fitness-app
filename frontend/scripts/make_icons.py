"""
Generate the PWA icon set into frontend/public/.

The mark is three linked rings, one per area: Training (silver) on top,
Health (blue) and Diet (green) below. Same geometry as
src/components/nav/AreaMark.jsx, on a 100-unit grid.

Usage (Pillow is only needed for this script, not the app):
    pip install pillow
    python scripts/make_icons.py
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

PUBLIC = Path(__file__).resolve().parent.parent / "public"
BG = (13, 17, 24, 255)        # #0d1118, neutral so all three colours stand out
RINGS = {"training": (50, 33, (201, 202, 203)), "health": (33, 63, (95, 128, 201)), "diet": (67, 63, (111, 177, 143))}
R, STROKE, OVERSAMPLE = 23, 9, 4


def outer_crossing(a: str, b: str) -> float:
    """Angle on ring a of its crossing with ring b that lies away from the centre."""
    (ax, ay, _), (bx, by, _) = RINGS[a], RINGS[b]
    dx, dy = bx - ax, by - ay
    d = math.hypot(dx, dy)
    h = math.sqrt(R * R - d * d / 4)
    points = [((ax + bx) / 2 - q * dy / d * h, (ay + by) / 2 + q * dx / d * h) for q in (1, -1)]
    x, y = max(points, key=lambda p: math.hypot(p[0] - 50, p[1] - 53))
    return math.degrees(math.atan2(y - ay, x - ax))


def draw_mark(size: int, *, full_bleed: bool, scale: float) -> Image.Image:
    """`scale` is the mark's size inside the icon (maskable icons keep an ~80% safe zone)."""
    s = size * OVERSAMPLE
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=0 if full_bleed else int(s * 0.21), fill=BG)
    unit = s / 100 * scale

    def arc(name: str, start: float, end: float) -> None:
        x, y, color = RINGS[name]
        cx, cy = s / 2 + (x - 50) * unit, s / 2 + (y - 50.5) * unit
        r = (R + STROKE / 2) * unit
        d.arc([cx - r, cy - r, cx + r, cy + r], start, end, fill=color, width=round(STROKE * unit))

    for name in RINGS:
        arc(name, 0, 360)
    # Each ring passes over one neighbour, so they truly link
    for over, under in (("training", "health"), ("training", "diet"), ("health", "diet")):
        t = outer_crossing(over, under)
        arc(over, t - 24, t + 24)
    return img.resize((size, size), Image.LANCZOS)


def main() -> None:
    draw_mark(512, full_bleed=False, scale=0.98).save(PUBLIC / "icon-512.png", optimize=True)
    draw_mark(192, full_bleed=False, scale=0.98).save(PUBLIC / "icon-192.png", optimize=True)
    draw_mark(512, full_bleed=True, scale=0.78).save(PUBLIC / "icon-512-maskable.png", optimize=True)
    # iOS rounds its own corners — give it a full-bleed square
    draw_mark(180, full_bleed=True, scale=0.9).save(PUBLIC / "apple-touch-icon.png", optimize=True)
    print(f"Icons written to {PUBLIC}")


if __name__ == "__main__":
    main()
