# /// script
# requires-python = ">=3.12"
# dependencies = ["fonttools==4.69.1", "brotli==1.2.1"]
# ///
"""Cuts the display face to what app.css uses. Run with: uv run apps/web/scripts/build-fonts.py

Fraunces ships four axes. The app sets SOFT 40 and WONK 0 everywhere, uses weights 400 to 600
and never sets type above 72 px, so those are fixed or limited here. Optical size stays an axis:
pinning it would change how headings look. Fraunces is under the SIL Open Font License 1.1.
"""

from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

WEB = Path(__file__).resolve().parent.parent
SOURCE = WEB / "node_modules/@fontsource-variable/fraunces/files"
TARGET = WEB / "app/fonts"
AXES = {"SOFT": 40, "WONK": 0, "wght": (400, 600), "opsz": (9, 72)}

for subset in ("latin", "latin-ext"):
    font = TTFont(SOURCE / f"fraunces-{subset}-full-normal.woff2")
    cut = instancer.instantiateVariableFont(font, AXES)
    cut.flavor = "woff2"
    out = TARGET / f"fraunces-{subset}.woff2"
    cut.save(out)
    print(out.name, out.stat().st_size)
