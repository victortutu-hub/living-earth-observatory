"""COS-V2-14: several captures on one sheet, to look at them side by side (local only, explicitly invoked).
Usage: <python with Pillow> -I tools/cosmos-v2/sheet.py <out.png> <columns> <width of each, px> <picture> ..."""
import sys

from PIL import Image

out, columns, width = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
pictures = [Image.open(p).convert('RGB') for p in sys.argv[4:]]
pictures = [p.resize((width, round(p.height * width / p.width)), Image.LANCZOS) for p in pictures]
height = max(p.height for p in pictures)
rows = -(-len(pictures) // columns)
sheet = Image.new('RGB', (columns * (width + 6) - 6, rows * (height + 6) - 6), (60, 60, 60))
for i, p in enumerate(pictures):
    sheet.paste(p, ((i % columns) * (width + 6), (i // columns) * (height + 6)))
sheet.save(out)
