"""Assemble unretouched browser screenshots into labeled review sheets."""
import argparse
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

parser = argparse.ArgumentParser()
parser.add_argument("evidence", type=Path)
args = parser.parse_args()
font = ImageFont.load_default(size=20)


def sheet(name, entries, width):
    tiles = []
    for label, filename in entries:
        with Image.open(args.evidence / filename) as source:
            image = source.convert("RGB")
            image.thumbnail((width, 1200))
            tile = Image.new("RGB", (width, image.height + 40), "#eeeeee")
            ImageDraw.Draw(tile).text((12, 8), label, fill="#111111", font=font)
            tile.paste(image, (0, 40))
            tiles.append(tile)
    row_height = max(tile.height for tile in tiles)
    result = Image.new("RGB", (2 * width, 2 * row_height), "#eeeeee")
    for index, tile in enumerate(tiles):
        result.paste(tile, ((index % 2) * width, (index // 2) * row_height))
    result.save(args.evidence / name, quality=92)


sheet("comparison-desktop.jpg", [
    ("BEFORE - Reports / light", "before-reports-light-1440.jpg"),
    ("AFTER - Sales / light / Today", "after-sales-today-light-full.jpg"),
    ("BEFORE - Reports / dark", "before-reports-dark-1440.jpg"),
    ("AFTER - Sales / dark / Today", "after-sales-today-dark-full.jpg"),
], 720)
sheet("comparison-mobile.jpg", [
    ("BEFORE - light / 375px", "before-reports-light-375.jpg"),
    ("AFTER - light / 375px", "after-sales-today-light-375.jpg"),
    ("BEFORE - dark / 375px", "before-reports-dark-375.jpg"),
    ("AFTER - dark / 375px", "after-sales-today-dark-375.jpg"),
], 375)
sheet("report-sections.jpg", [
    ("Food / light", "after-food-light-1440.jpg"),
    ("Tables / light", "after-tables-light-1440.jpg"),
    ("Members / dark", "after-members-dark-1440.jpg"),
    ("Shifts / dark", "after-shifts-dark-1440.jpg"),
], 720)
