"""Arrange actual production captures without retouching app pixels."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).resolve().parent
font = ImageFont.load_default(size=18)
for output, files, width in [
    ("live-sales-themes.jpg", ["live-sales-light-1440.jpg", "live-sales-dark-1440.jpg"], 720),
    ("live-mobile-themes.jpg", ["live-tables-light-375.jpg", "live-tables-dark-375.jpg"], 375),
]:
    tiles = []
    for filename, theme in zip(files, ["Light", "Dark"]):
        with Image.open(root / filename) as source:
            image = source.convert("RGB")
            image.thumbnail((width, 1000))
            tile = Image.new("RGB", (width, image.height + 40), "#eeeeee")
            ImageDraw.Draw(tile).text((10, 10), f"LIVE / {theme} / empty future date", fill="#111111", font=font)
            tile.paste(image, (0, 40))
            tiles.append(tile)
    sheet = Image.new("RGB", (width * 2, max(tile.height for tile in tiles)), "#eeeeee")
    for index, tile in enumerate(tiles):
        sheet.paste(tile, (index * width, 0))
    sheet.save(root / output, quality=92)
