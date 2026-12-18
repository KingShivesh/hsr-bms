"""Arrange actual browser captures; never repaint application pixels."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).parent / "evidence"
font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 22)
for view in ("order", "catalog"):
    for width in (1440, 375, 414):
        pictures = [Image.open(root / f"{stage}-{view}-{theme}-{width}.jpg").convert("RGB")
                    for theme in ("light", "dark") for stage in ("before", "after")]
        w, h = max(p.width for p in pictures), max(p.height for p in pictures)
        sheet = Image.new("RGB", (w * 2 + 36, (h + 44) * 2 + 36), "#e8e8e8")
        draw = ImageDraw.Draw(sheet)
        for index, picture in enumerate(pictures):
            x, y = 12 + index % 2 * (w + 12), 12 + index // 2 * (h + 56)
            label = f"{view.title()} | {('Light', 'Dark')[index // 2]} | {('BEFORE', 'AFTER')[index % 2]} | {width}px"
            draw.text((x, y + 8), label, font=font, fill="#111111")
            sheet.paste(picture, (x, y + 44))
        sheet.save(root / f"compare-{view}-{width}.jpg", quality=92)

photos = [Image.open(root / f"editor-{theme}-375.jpg").convert("RGB") for theme in ("light", "dark")]
w, h = max(p.width for p in photos), max(p.height for p in photos)
sheet = Image.new("RGB", (w * 2 + 36, h + 68), "#e8e8e8")
draw = ImageDraw.Draw(sheet)
for index, picture in enumerate(photos):
    x = 12 + index * (w + 12)
    draw.text((x, 20), f"Photo editor | {('Light', 'Dark')[index]} | 375px", font=font, fill="#111111")
    sheet.paste(picture, (x, 56))
sheet.save(root / "editor-mobile-themes.jpg", quality=92)
