"""Build dist/Label Vectorizer.html from src/ (inlines the three scripts into the page template)."""
from pathlib import Path
root = Path(__file__).parent
src = root / "src"
html = (src / "template.html").read_text(encoding="utf-8")
tiff = (src / "vendor" / "pako_inflate.min.js").read_text(encoding="utf-8") + "\n" + (src / "vendor" / "UTIF.js").read_text(encoding="utf-8")
assert "/*__TIFF__*/" in html
html = html.replace("/*__TIFF__*/", tiff)
for mark, name in (("/*__CORE__*/", "core.js"), ("/*__TEXTFIT__*/", "textfit.js"), ("/*__OCR__*/", "ocr.js")):
    assert mark in html, mark
    html = html.replace(mark, (src / name).read_text(encoding="utf-8"))
out = root / "dist" / "Label Vectorizer.html"
out.write_text(html, encoding="utf-8")
print("wrote", out, len(html) // 1024, "KB")
