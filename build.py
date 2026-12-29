"""Inline src/engine.js into src/page.html and write index.html (served by GitHub Pages)."""
from pathlib import Path
root = Path(__file__).parent
engine = (root / "src/engine.js").read_text().split("if (typeof module")[0]
page = (root / "src/page.html").read_text()
assert page.count("/*ENGINE*/") == 1
(root / "index.html").write_text(page.replace("/*ENGINE*/", engine))
