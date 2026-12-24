#!/usr/bin/env python3
"""Build the small Japanese font used by KiteLab's 3D UI.

Requires fontTools. The source is Noto Sans CJK JP (TTC face 0).
All characters used in the listed UI/source files are included, plus printable ASCII.
The derivative is renamed to avoid using the original primary font name.
"""

from argparse import ArgumentParser
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
SOURCE_FILES = [
    "src/World.tsx",
    "src/components/TelemetryPanel.tsx",
    "src/components/WindFieldView.tsx",
    "src/platform/controls.ts",
    "src/platform/selftest.ts",
]


def main() -> None:
    parser = ArgumentParser()
    parser.add_argument("--source-font", required=True, type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "public/fonts/KiteLab-JP-Sans.ttf")
    args = parser.parse_args()

    text = "".join(chr(code) for code in range(32, 127))
    for relative in SOURCE_FILES:
        text += (ROOT / relative).read_text(encoding="utf-8")

    font = TTFont(args.source_font, fontNumber=0)
    options = subset.Options()
    options.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]
    options.name_languages = ["*"]
    subsetter = subset.Subsetter(options=options)
    subsetter.populate(text=text)
    subsetter.subset(font)

    names = {
        1: "KiteLab JP Sans",
        2: "Regular",
        3: "KiteLabJPSans-Regular-1.0",
        4: "KiteLab JP Sans Regular",
        6: "KiteLabJPSans-Regular",
        16: "KiteLab JP Sans",
        17: "Regular",
    }
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())

    args.output.parent.mkdir(parents=True, exist_ok=True)
    font.save(args.output)
    print(f"Wrote {args.output} ({args.output.stat().st_size} bytes)")
    print(f"Family: {font['name'].getDebugName(1)}")
    print(f"Copyright preserved: {font['name'].getDebugName(0)}")


if __name__ == "__main__":
    main()
