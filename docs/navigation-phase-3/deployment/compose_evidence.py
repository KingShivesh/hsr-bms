"""Arrange unaltered production captures; only resize and label each panel."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent
sheet = Image.new("RGB", (1600, 1490), "#ededf0")
draw = ImageDraw.Draw(sheet)
font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 25)
draw.text((24, 16), "LIVE PRODUCTION - approved menu photos - 19 December 2026", fill="#161619", font=font)
panels = [
    ("live-menu-light-1440.jpg", "Light - 1440px", 24, 91, 764),
    ("live-menu-dark-1440.jpg", "Dark - 1440px", 812, 91, 764),
    ("live-menu-light-375-scrolled.jpg", "Light - 375px (menu scrolled)", 300, 690, 345),
    ("live-menu-dark-375-scrolled.jpg", "Dark - 375px (menu scrolled)", 930, 690, 345),
]
for file, label, x, y, width in panels:
    draw.text((x, y - 34), label, fill="#161619", font=font)
    with Image.open(root / file) as capture:
        size = (width, round(capture.height * width / capture.width))
        sheet.paste(capture.resize(size, Image.Resampling.LANCZOS), (x, y))
sheet.save(root / "live-menu-proof.jpg", quality=92, optimize=True)
