"""Assemble actual browser captures with labels, preserving raw evidence."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).parent / "evidence"
font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial.ttf", 22)
for page, width, label in [(p, w, l) for p in ("floor", "bookings", "waitlist")
                          for w, l in ((1440, "desktop"), (375, "mobile"))]:
    sources = [root / f"{stage}-{page}-{theme}-{width}.jpg"
               for theme in ("light", "dark") for stage in ("before", "after")]
    pictures = [Image.open(source).convert("RGB") for source in sources]
    cell_w = max(picture.width for picture in pictures)
    cell_h = max(picture.height for picture in pictures)
    margin, caption = 12, 44
    sheet = Image.new("RGB", (cell_w * 2 + margin * 3,
                             (cell_h + caption) * 2 + margin * 3), "#e8e8e8")
    draw = ImageDraw.Draw(sheet)
    for index, picture in enumerate(pictures):
        x = margin + (index % 2) * (cell_w + margin)
        y = margin + (index // 2) * (cell_h + caption + margin)
        theme = ("Light", "Dark")[index // 2]
        stage = ("BEFORE", "AFTER")[index % 2]
        draw.text((x, y + 8), f"{page.title()} | {theme} | {stage} | {width}px", fill="#111111", font=font)
        sheet.paste(picture, (x, y + caption))
    sheet.save(root / f"compare-{page}-{label}.jpg", quality=92)
