"""Build the small Chinese font embedded in invoice PDFs (public/SourceHanSansCN-Invoice.otf).

The full SourceHanSansCN (~8 MB) made every invoice ~7 MB. This keeps only what invoices need: the 6,763
standard Simplified Chinese characters (GB2312), Latin, common punctuation, plus any character found in the
extra text file given on the command line (e.g. product names). pdf-lib's own `subset: true` was tried and
drops glyphs from this font, so the trimmed font is embedded whole instead.

  agent/.venv/bin/python scripts/fonts/make-invoice-font.py [extra-characters.txt]
"""
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[2]
SRC, DST = ROOT / "public/SourceHanSansCN-Regular.otf", ROOT / "public/SourceHanSansCN-Invoice.otf"

chars = {chr(c) for c in range(0x20, 0x7F)} | {chr(c) for c in range(0xA0, 0x180)}
for hi in range(0xA1, 0xF8):
    for lo in range(0xA1, 0xFF):
        try:
            chars.add(bytes([hi, lo]).decode("gb2312"))
        except UnicodeDecodeError:
            pass
chars |= set("×·—–‘’“”…、。，：；！？（）【】《》￥％＋－＝／～　")
if len(sys.argv) > 1:
    chars |= set(Path(sys.argv[1]).read_text(encoding="utf-8"))

options = subset.Options()
options.layout_features = []
options.name_IDs = ["*"]
options.notdef_outline = True
font = TTFont(SRC)
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=[ord(c) for c in chars if c.isprintable()])
subsetter.subset(font)
font.save(DST)
print(f"wrote {DST.name}: {len(chars)} characters, {DST.stat().st_size // 1024} KB")
