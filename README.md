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

The app opens with a sample **feed → pump → flow‑control → heater → separator** loop so you can
see it working immediately. Press **▶ Sample** any time to reload it.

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

- **48 standards-based symbols** across 5 categories — Valves, Equipment, Instruments,
  Piping, Annotations — every symbol tagged with the standard it follows (`js/symbols.js`):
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
  Use the **standard filter** in the palette to show only symbols for a chosen code.
- **Orthogonal (Manhattan) pipe routing** with port stubs and a single tidy elbow
  (`js/routing.js`).
- **SVG canvas editor** with drag/drop, grid snap, pan/zoom, move, click‑click and drag
  connections, rotate, duplicate, and 60‑level undo/redo (`js/editor.js`).
- **UI shell** — palette with search + standard filter, toolbar, inspector, status bar, file
  I/O, PNG/SVG export (`index.html`, `css/style.css`, `js/app.js`).
- **Calculations seam** — `js/calc.js` exposes `PID_CALC` (pipe velocity, Reynolds number,
  orifice Δp) as a framework‑agnostic module; this is the hook for the future
  "calculations" feature (line sizing, relief load, control‑valve Cv, …).

## How to draw

- **Add:** drag a symbol from the left onto the sheet, or click it then click the sheet
  (Shift‑click to drop several).
- **Connect:** drag from a blue port to another port — pipes route orthogonally and snap to ports.
- **Move / pan / zoom:** drag a symbol; drag the background to pan; scroll to zoom.
- **Edit:** select a symbol and set its Tag / Label / Rotation in the right‑hand inspector.
- **Keys:** `Del` delete · `R` rotate · `Ctrl+D` duplicate · `Ctrl+Z`/`Ctrl+Y` undo/redo ·
  `arrows` nudge (Shift = 1px) · `+`/`-` zoom · `Esc` cancel.

## File format

Drawings are plain JSON:

```json
{ "app": "P-ID-Simplfied", "version": 1,
  "elements":  [{ "uid": "el1", "symbolId": "centrifugal-pump", "x": 260, "y": 200, "rotation": 0, "tag": "P-101", "label": "Feed Pump" }],
  "connections": [{ "id": "c1", "fromEl": "el1", "fromPort": "discharge", "toEl": "el2", "toPort": "in" }] }
```

`examples/sample-feed-loop.json` is a ready‑to‑open drawing.

## Tests

```bash
node tests/test-logic.js   # 68 assertions: symbol library, sample integrity, routing
```

## Project layout

```
index.html        app shell
css/style.css      styling
js/symbols.js      standards-based symbol library (PID_SYMBOLS)
js/routing.js      orthogonal pipe routing (PID_ROUTING)
js/editor.js       SVG canvas editor (PID_EDITOR)
js/sample.js       demo drawing (PID_SAMPLE)
js/calc.js         engineering-calc seam for future features (PID_CALC)
js/app.js          palette / toolbar / inspector wiring (browser shell)
tests/test-logic.js  headless data/routing/standards tests
examples/           sample drawings
```
