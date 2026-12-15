# ISO 10628-2 symbol data attribution and license

This folder contains symbol data derived from **“ISO 10628-2:2012 Symbols” sheets 1–7** by **Steven Baltakatei Sandoval (2020)**, published on Wikimedia Commons at <https://w.wiki/dg9>, and adapted by **Vincent Thielens / PFD Studio (2026)**. Upstream project: <https://github.com/VThielens/pfd-studio>.

The upstream PFD Studio symbol dataset, including `iso-symbols.js`, is licensed **Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**. Full license terms: <https://creativecommons.org/licenses/by-sa/4.0/legalcode>.

## Changes made in this project

- Converted the upstream `PFD_ISO` data into this editor's `PID_SYMBOLS` format.
- Mapped its port directions (`u`, `r`, `d`, `l`) to this editor's cardinal directions (`N`, `E`, `S`, `W`).
- Grouped the source's 29 symbol groups into four palette categories; retained each symbol's English name, ISO registration number, group, and connector positions.
- Kept the shared SVG marker/pattern definitions required by the source artwork.

`js/iso10628-symbols.js` is generated from `iso-symbols.js` by `tools/convert_pfdstudio_iso.py`. The generated ISO symbol collection and adaptations are also provided under CC BY-SA 4.0. The rest of this application's code and independently created symbol collections remain under their own stated licenses.

This project is not affiliated with or endorsed by ISO or PFD Studio. The symbols should be checked against the applicable licensed edition of the standard before contractual engineering use.
