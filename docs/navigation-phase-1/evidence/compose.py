from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root = Path(__file__).parent
font_file = '/System/Library/Fonts/Supplemental/Arial.ttf'

def comparison(suffix, before_suffix, after_suffix, font_size):
    pairs = [(root / f'before-{theme}-{before_suffix}.jpg',
              root / f'analytics-{theme}-{after_suffix}.jpg', theme)
             for theme in ['light', 'dark']]
    width = max(Image.open(path).width for a, b, _ in pairs for path in [a, b])
    height = max(Image.open(path).height for a, b, _ in pairs for path in [a, b])
    label_height = font_size * 2
    sheet = Image.new('RGB', (width * 2, (height + label_height) * 2), '#202024')
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.truetype(font_file, font_size)
    for row, (before, after, theme) in enumerate(pairs):
        y = row * (height + label_height)
        for column, (path, label) in enumerate([(before, 'Before: 15 primary items'), (after, 'After: five primary items')]):
            x = column * width
            draw.text((x + 12, y + 8), f'{label} / {theme}', fill='white', font=font)
            image = Image.open(path).convert('RGB')
            sheet.paste(image, (x, y + label_height))
    output = root / f'comparison-{suffix}.jpg'
    sheet.save(output, quality=93)
    print(output)

comparison('desktop', 'desktop', '1440', 26)
comparison('375', '375', '375', 14)
comparison('414', '414', '414', 14)
