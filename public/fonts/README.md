# Fonts

- `KiteLab-JP-Sans.ttf`: a small subset of Noto Sans CJK JP Regular for the Japanese 3D UI. Original copyright © 2014-2021 Adobe. SIL OFL 1.1; see `Noto-CJK-LICENSE.txt`.
- `PottaOne-Regular.woff`: Potta One for the letters on kites, all of its characters, without its layout tables. Original copyright © 2020 The Potta Project Authors. SIL OFL 1.1; see `PottaOne-LICENSE.txt`.

The Japanese derivative is renamed **KiteLab JP Sans**. Its source characters are collected from the UI source files, and original copyright/license metadata is preserved.

To regenerate after changing UI text:

```bash
python3 -m pip install fonttools
python3 scripts/subset_font.py \
  --source-font /path/to/NotoSansCJK-Regular.ttc \
  --output public/fonts/KiteLab-JP-Sans.ttf
```

The TTC face index 0 must be Noto Sans CJK JP. No font is downloaded at runtime.
