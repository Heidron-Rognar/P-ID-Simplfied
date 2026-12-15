# P&ID Simplified

A lightweight, browser-based editor for **Piping & Instrumentation Diagrams (P&IDs)** built for
engineers. Drag ISA‑style basic symbols onto a sheet, connect their ports to route orthogonal
pipes, tag your equipment, and export to SVG/PNG or save/load JSON.

## Run it

No build step, no dependencies — pure HTML/CSS/JS.

```bash
# from the repo root
python3 -m http.server 8000 --bind 0.0.0.0
# then open http://localhost:8000/
```

Or just open `index.html` in a modern browser (Chrome/Edge/Firefox/Safari).

For Cloudflare Workers Builds, `wrangler.jsonc` serves the repository root as static assets and enables Wrangler Preview deployments.

## Publish on Cloudflare Pages

This is a static site, so it can be hosted directly on Cloudflare Pages with no build tool or server:

1. Push this repository to GitHub, then in the Cloudflare dashboard open **Workers & Pages → Create application → Pages → Connect to Git** and select the repository.
2. Set **Framework preset** to **None**, leave **Build command** blank, and set **Build output directory** to `.` (the repository root). Leave the root directory blank.
3. Deploy. Cloudflare provides a public `*.pages.dev` URL. Pushes to the configured production branch update that URL; other branches can get preview URLs if branch previews are enabled.
4. To use a custom domain, open the Pages project’s **Custom domains** tab and add a domain managed by Cloudflare.

No API keys or application secrets are needed. The included `_headers` file sets basic browser security headers and conservative caching for the page and its static assets. To publish, the repository must be pushed to your GitHub account and connected to a Cloudflare account; this project cannot create that account or publish from here.

The app always opens to a blank sheet. No example drawing is loaded or included; open a saved JSON drawing explicitly when you want to continue existing work.

## Target platforms

The core logic (`js/symbols.js`, `js/routing.js`, `js/editor.js`, `js/calc.js`) is plain
ECMAScript with **no DOM/Browserlock‑ins** beyond the SVG render layer, so the same code runs:

- **In the browser** — as shipped (`index.html`).
- **On Android** — wrapped in a `WebView` via Capacitor or Cordova. The script files are
  framework‑agnostic (`window.PID_*` globals, also exported under `module.exports` for Node),
  so they drop into a WebView or a React‑Native WebView with no changes; only `js/app.js` is the
  browser‑shell glue and can be swapped for a native wrapper.

## Roadmap

- **Calculations** (next): line sizing, relief/flare load, control‑valve Cv, pump NPSH — built on
  the `PID_CALC` seam, surfaced in the inspector / a results panel.
- Richer ISO/DIN/EN symbol variants and a project legend sheet.
- Multi‑sheet drawings and export to PDF.

## What's included

- **48 curated symbols** across 5 categories — Valves, Equipment, Instruments, Piping, and Annotations (`js/symbols.js`), plus **87 legacy mxGraph shapes**, **55 Equinor symbols**, and **295 symbols from the PFD Studio ISO 10628-2:2012 collection** (`js/legacy-symbols.js`, `js/equinor-symbols.js`, `js/iso10628-symbols.js`). Imported collections remain distinct and should be checked against the applicable licensed standard before contractual use.
- The Equinor source JSON and MIT license are in `assets/equinor-engineering-symbols/`. The PFD Studio ISO symbol source is pinned in `assets/pfd-studio/`; its symbols and adaptations are separately licensed **CC BY-SA 4.0** with attribution in `assets/pfd-studio/ATTRIBUTION.md`. The rest of the application remains under its own license.
  - **Equipment → ISO 10628‑2** (graphical symbols for process plants): pumps/compressors as
    circles with impeller marks, vessels/tanks as capsules with elliptical heads, shell‑&‑tube
    and plate heat exchangers, separator, reactor, distillation column, motor, turbine, etc.
  - **Valves / dampers → ISO 14617‑8** (compatible with the ANSI/ISA‑5.1 bowtie bodies):
    gate (with the ISO gate bar), globe, ball, plug, butterfly, check, control, motor‑operated,
    relief/safety, solenoid, diaphragm, 3‑way.
  - **Instruments → IEC 62424 + ANSI/ISA‑5.1** bubble notation (T/C/I/S bubbles, transmitters,
    flow/level meters, actuators, steam traps).
  - **Piping → ISO 14617‑2 / ISO 10628‑2**: elbow, tee, reducer, flange, blind, flow arrow, line
    break, orifice plate, spectacle blind.
  The 48 curated symbols still carry legacy standard references; they have not yet been audited against current editions. Use the **standard filter** in the palette to show symbols by source/reference, not as a compliance certification.
- **Editable pipe/arrow connections** — click and drag a route while holding the left mouse button to reposition its path without detaching endpoints; select it to set a name/tag, choose where arrowheads appear (start, end, both, middle, or none), choose a 25°, 30°, 45°, 60°, 75°, or 90° route angle, reverse arrow direction, or delete it. Floating endpoints remain draggable and connectable (`js/routing.js`, `js/editor.js`).
- **Adjustable flow arrows** — toggle them on and use the toolbar size slider to make arrows smaller or larger.
- **SVG canvas editor** with drag/drop, grid snap, pan/zoom, move, click‑click and drag
  connections, text annotations, left/right-drag box selection, middle-button panning, rotate, duplicate, and 60‑level undo/redo (`js/editor.js`).
- **System color coding** for equipment and connections (Process, Steam, Cooling water, Instrument air, Fuel gas, Electrical, Drain/Waste); set a system in the inspector and matching equipment/lines use its color. Connections inherit a shared system from their equipment endpoints unless explicitly assigned another system.
- **UI shell** — palette with search, standard filter, and component-type filter (pumps, measuring devices, valves, vessels, exchangers, and piping), plus toolbar, inspector, status bar, file I/O, and PNG/SVG export (`index.html`, `css/style.css`, `js/app.js`).
- **Calculations seam** — `js/calc.js` exposes `PID_CALC` (pipe velocity, Reynolds number,
  orifice Δp) as a framework‑agnostic module; this is the hook for the future
  "calculations" feature (line sizing, relief load, control‑valve Cv, …).

## How to draw

- **Add:** drag a symbol from the left onto the sheet, or click it then click the sheet
  (Shift‑click to drop several). Press the toolbar **T** tool, then click the sheet to add editable text.
- **Connect:** hover or select a component to reveal its highlighted ports, then drag between ports or click one port followed by another. Double-click a port, then click or drag on the sheet to place a floating pipe end; drag that end to another port to connect it. Drag a connection segment perpendicular to itself to reposition that segment while keeping the route orthogonal and endpoints attached.
- **Dimensions / sizes:** use `↔` and click two measurement points; the dimension is placed automatically and prompts for a value in **mm**. The first dimension calibrates a global measurement scale for the drawing; later prompts default to the scale-based measurement, and changing a value only overrides that dimension. Double-click a dimension value to edit it. Dimensions are horizontal or vertical only and can be dragged to reposition. Pipe connections highlight in the active theme on hover and can be clicked along their body as endpoints; endpoints also snap to nearby ports or symbol edges. Use `DN` to assign a nominal size such as `DN50` to a pipe connection.
- **View scale:** choose `1:50`, `1:100`, `1:500`, or `1:1000` from the toolbar (new drawings default to `1:50`). Changing it adjusts on-screen zoom only; geometry and dimension values remain unchanged. Fit-to-view respects the selected scale.
- **Settings:** open the three-line menu for six color/font themes, including the navy, parchment, cyan, and cobalt VHS 1986 palette with gradient symbol fills, sheet save/open and PNG/SVG/PDF exports, and the full drawing guide. The selection inspector appears only while an object is selected.
- **Move / pan / zoom:** drag a symbol or selected group; drag a component’s name/tag label to move it independently and clear it from pipe lines. Hold the middle mouse button and drag to pan; scroll to zoom. Drag on blank paper (or right-drag anywhere) to box-select symbols and text. Connector nodes appear when a component is hovered or selected; the `○` view toggle can disable them while keeping connection hit areas active.
- **Edit:** select a symbol and set its Tag / Label / Rotation in the right‑hand inspector. Under **Connectors**, choose **Edit connectors** to drag a port, use **+ Add** then click the symbol to create one, or select a connector to change its coordinates/direction or delete it. Select a connection to set its tag/name, route angle, or arrow direction. Connector edits are saved per placed symbol; a connector used by a pipe cannot be deleted until that pipe is removed or reconnected.
- **Keys:** `Del` delete · `R` rotate · `Ctrl+D` duplicate · `Ctrl+Z`/`Ctrl+Y` undo/redo ·
  `arrows` nudge (Shift = 1px) · `+`/`-` zoom · `Esc` cancel.

## File format

Drawings are plain JSON:

```json
{ "app": "P-ID-Simplfied", "version": 1, "scaleMmPerUnit": 10, "sheetScale": 50,
  "elements":  [{ "uid": "el1", "symbolId": "centrifugal-pump", "x": 260, "y": 200, "rotation": 0, "tag": "P-101", "label": "Feed Pump", "system": "process" }],
  "connections": [{ "id": "c1", "fromEl": "el1", "fromPort": "discharge", "toEl": "el2", "toPort": "in", "system": "process", "sizeDN": "DN50", "angle": 45, "reversed": false, "label": "Feed" }],
  "dimensions": [{ "id": "dim1", "x1": 120, "y1": 100, "x2": 320, "y2": 100, "orientation": "horizontal", "offsetX": 0, "offsetY": -24, "valueMm": 2000, "valueOverride": true }],
  "texts": [{ "id": "txt1", "x": 120, "y": 100, "text": "Process Area", "fontSize": 16, "color": "#1f2937" }] }
```

## Tests

```bash
node tests/test-logic.js   # logic, imported-symbol, and routing checks
python3 tools/convert_mxgraph_shapes.py  # regenerate js/legacy-symbols.js from the source XML
python3 tools/convert_equinor_symbols.py  # regenerate js/equinor-symbols.js from the pinned JSON
python3 tools/convert_pfdstudio_iso.py   # regenerate js/iso10628-symbols.js from the CC BY-SA source
```

## Project layout

```
index.html        app shell
css/style.css      styling
js/symbols.js      curated symbol library (PID_SYMBOLS)
js/legacy-symbols.js generated SVG/ports for imported mxGraph stencils
js/equinor-symbols.js generated SVG/ports from the Equinor library
js/iso10628-symbols.js generated ISO 10628-2 symbol collection (CC BY-SA 4.0)
assets/drawio-shapes/ source XML shape libraries from the user-provided files
assets/equinor-engineering-symbols/ pinned JSON + MIT license from Equinor
assets/pfd-studio/ pinned PFD Studio source + CC BY-SA attribution
tools/convert_mxgraph_shapes.py regenerates the Draw.io stencil import
tools/convert_equinor_symbols.py regenerates the Equinor import
tools/convert_pfdstudio_iso.py regenerates the ISO symbol import
js/routing.js      orthogonal pipe routing (PID_ROUTING)
js/editor.js       SVG canvas editor (PID_EDITOR)
js/calc.js         engineering-calc seam for future features (PID_CALC)
js/app.js          palette / toolbar / inspector wiring (browser shell)
tests/test-logic.js  headless data/routing/standards tests
```
