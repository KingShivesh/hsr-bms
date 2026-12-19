"""Package local representative images; never imports the app or accesses a DB."""

import ast
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
ITEMS = json.loads((ROOT / "items.json").read_text())
SOURCES = json.loads((ROOT / "sources.json").read_text())
FONT = "/System/Library/Fonts/Supplemental/Arial.ttf"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def menu_names():
    tree = ast.parse((REPO / "backend/hsr_config.py").read_text())
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == "MENU_ITEMS"
            for target in node.targets
        ):
            return [row[0] for row in ast.literal_eval(node.value) if row[0] != "Cigarettes"]
    raise AssertionError("MENU_ITEMS not found")


def build():
    assert [item["name"] for item in ITEMS] == menu_names(), "Menu coverage differs"
    assert len(ITEMS) == len(SOURCES) == 31
    assert len({item["slug"] for item in ITEMS}) == 31
    by_slug = {item["slug"]: item for item in SOURCES}
    assert len(by_slug) == 31
    for directory in ("images", "thumbnails", "sheets"):
        (ROOT / directory).mkdir(exist_ok=True)

    manifest = []
    for number, item in enumerate(ITEMS, 1):
        source = by_slug[item["slug"]]
        assert source["name"] == item["name"]
        with Image.open(source["path"]) as original:
            original.load()
            image = ImageOps.exif_transpose(original).convert("RGB")
            assert image.width >= 768 and image.height >= 768
            # Square source is retained without food-cropping; only resolution changes.
            image.thumbnail((768, 768), Image.Resampling.LANCZOS)
            review = ROOT / "images" / f"{item['slug']}.webp"
            image.save(review, "WEBP", quality=88, method=6)
            thumbnail = image.copy()
            thumbnail.thumbnail((320, 320), Image.Resampling.LANCZOS)
            thumb = ROOT / "thumbnails" / f"{item['slug']}.webp"
            thumbnail.save(thumb, "WEBP", quality=82, method=6)
        assert thumb.stat().st_size <= 65536
        with Image.open(thumb) as check:
            check.load()
            assert check.format == "WEBP" and max(check.size) <= 320
        manifest.append({
            "number": number,
            "name": item["name"],
            "category": item["category"],
            "slug": item["slug"],
            "status": "proposed-not-assigned",
            "origin": "AI-generated representative image; not actual HSR photography",
            "review_image": str(review.relative_to(ROOT)),
            "thumbnail": str(thumb.relative_to(ROOT)),
            "review_bytes": review.stat().st_size,
            "thumbnail_bytes": thumb.stat().st_size,
            "review_sha256": digest(review),
            "thumbnail_sha256": digest(thumb),
            "source_sha256": digest(Path(source["path"])),
            "prompt": source["prompt"],
        })
    assert len({entry["source_sha256"] for entry in manifest}) == 31
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

    sheets = [
        ("01-vegetarian", "Vegetarian snacks", manifest[:9]),
        ("02-chicken-eggs", "Chicken and egg dishes", manifest[9:20]),
        ("03-noodles-drinks", "Noodles, drinks and ice cream", manifest[20:]),
    ]
    for filename, title, entries in sheets:
        width, margin, gap, columns = 1140, 24, 18, 3
        cell = (width - 2 * margin - gap * (columns - 1)) // columns
        row_height, header = cell + 70, 116
        sheet = Image.new("RGB", (width, header + math.ceil(len(entries) / columns) * row_height + 30), "white")
        draw = ImageDraw.Draw(sheet)
        draw.text((margin, 18), title, font=ImageFont.truetype(FONT, 32), fill="#161619")
        draw.text((margin, 61), "AI-generated references - not actual HSR dishes. Review only; not uploaded.", font=ImageFont.truetype(FONT, 21), fill="#404047")
        for index, entry in enumerate(entries):
            x = margin + (index % columns) * (cell + gap)
            y = header + (index // columns) * row_height
            with Image.open(ROOT / entry["review_image"]) as photo:
                photo.thumbnail((cell, cell), Image.Resampling.LANCZOS)
                sheet.paste(photo, (x + (cell - photo.width) // 2, y))
            label = f"{entry['number']:02}. {entry['name']}"
            font = ImageFont.truetype(FONT, 22)
            words, lines, line = label.split(), [], ""
            for word in words:
                candidate = f"{line} {word}".strip()
                if draw.textlength(candidate, font=font) > cell:
                    lines.append(line)
                    line = word
                else:
                    line = candidate
            lines.append(line)
            assert len(lines) <= 2
            for line_number, line in enumerate(lines):
                draw.text((x, y + cell + 10 + 25 * line_number), line, font=font, fill="#161619")
        sheet.save(ROOT / "sheets" / f"{filename}.jpg", quality=90, optimize=True)

    result = {
        "menu_source": "backend/hsr_config.py::MENU_ITEMS",
        "live_catalog_verified": False,
        "expected_food_and_drink_items": 31,
        "covered": len(manifest),
        "missing": [],
        "unique_source_images": 31,
        "thumbnails_within_320px_and_64KiB": len(manifest),
        "maximum_thumbnail_bytes": max(entry["thumbnail_bytes"] for entry in manifest),
        "total_thumbnail_bytes": sum(entry["thumbnail_bytes"] for entry in manifest),
        "total_review_image_bytes": sum(entry["review_bytes"] for entry in manifest),
        "contact_sheets": len(sheets),
        "production_requests": 0,
        "production_writes": 0,
        "excluded_non_food_item": "Cigarettes",
        "status": "review-only; approval required before assignment or deployment",
    }
    (ROOT / "verification.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    build()
