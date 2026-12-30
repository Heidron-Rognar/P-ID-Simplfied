# P&ID Simplified

P&ID Simplified is evolving from a browser-based **Piping & Instrumentation
Diagram (P&ID) editor** into an interactive **HVAC engineering and simulation
environment** — conceptually a Multisim-style laboratory for thermal-fluid
systems, in the browser.

The long-term goal: draw an HVAC system with engineering symbols, connect
piping and ductwork between real component ports, configure equipment
operating conditions and physical properties, define fluid circuits and
working fluids, then **calculate, solve, and simulate** the connected
network — observing flow, pressure, temperature, capacity, and energy
behavior, and experimenting with undersized, oversized, overloaded, or
inefficient designs. The application should feel like an engineering
laboratory, not simply a diagram editor.

**We are not starting over.** The existing P&ID editor is the foundation:
its canvas, symbol library, component/port/connection model, JSON
save/load, and import/export are preserved and form the engineering network
the calculations will be built on. There will be no second canvas and no
replacement drawing engine.

> **Status honesty:** today this is a working P&ID/HVAC-schematic *drawing*
> application with a small calculation seam. HVAC load calculation,
> psychrometrics, network solving, and dynamic simulation do **not** exist
> yet — they are the roadmap below. See "Implemented today vs. planned".

## Implemented today vs. planned

| Capability | Status |
| --- | --- |
| SVG canvas editor: drag/drop placement, snap, pan/zoom, rotate, duplicate, box-select, 60-level undo/redo, themes | ✅ Implemented (`js/editor.js`) |
| 497 engineering symbols (60 curated + 87 legacy mxGraph + 55 Equinor + 295 ISO 10628‑2) with ports, search/filter palette | ✅ Implemented (`js/symbols.js`, generated collections) |
| Port-to-port pipe connections with derived orthogonal/angled routing, floating endpoints, per-instance connector editing | ✅ Implemented (`js/routing.js`, `js/editor.js`) |
| Dimensions (mm, calibrating scale, anchored to ports/edges/pipes), text annotations, DN pipe tags, system color coding | ✅ Implemented |
| JSON save/load, SVG/PNG export, print-to-PDF | ✅ Implemented |
| Engineering extension fields on elements/ports/connections survive save/load round-trips | ✅ Implemented (see `docs/ecf-compatibility-audit.md`) |
| `PID_CALC` — pipe velocity, Reynolds number, orifice Δp (3 helpers, not yet wired into the UI) | ⚠️ Seam only (`js/calc.js`) |
| Typed quantities/units, fluid definitions, CoolProp / PsychroLib integration | 🔭 Planned — Phase 1 |
| Equipment performance models (coil, pump, chiller, pipe/duct losses…) | 🔭 Planned — Phase 2 |
| Hydraulic/thermal network solver with convergence diagnostics | 🔭 Planned — Phase 3 |
| Multi-circuit HVAC system solving (chilled water + condenser water + air side…) | 🔭 Planned — Phase 4 |
| Dynamic (time-dependent) simulation, controls, OpenModelica integration | 🔭 Planned — Phase 5 |

## Engineering architecture

Strict separation of concerns. The visual diagram must never become the
calculation engine, and engineering relationships are represented by
structured data — never inferred solely from how symbols look on screen.

- **A. Visual layer** — canvas rendering, symbols, drawing tools, pipe/duct
  route visualization, labels/annotations, user interaction.
  *Today: `js/editor.js` (canvas/model/interaction), `js/app.js` (shell),
  `js/symbols*.js` (artwork + ports), `css/style.css`.*
- **B. Engineering domain layer** — equipment identity, component types,
  ports/connections, fluid circuits, physical properties, operating
  conditions, engineering constraints.
  *Today: the element/port/connection graph in `js/editor.js` plus the
  `system` color tag. Fluid circuits, typed properties, and constraints
  are planned (Phases 1–2) and will attach to this graph, not replace it.*
- **C. Calculation engine** — HVAC loads, psychrometrics, fluid properties,
  heat transfer, pipe/duct pressure losses, pump calculations, equipment
  performance. *Today: only the `PID_CALC` seam in `js/calc.js`. Planned:
  Phase 1–2 models built on CoolProp/PsychroLib properties.*
- **D. Network solver** — mass conservation, pressure balance, flow
  distribution, series/parallel equipment, pump operating points, thermal
  network relationships, operating-limit constraints.
  *Planned: Phase 3–4. No solver exists today.*
- **E. Dynamic simulation** — time-dependent behavior, changing loads,
  equipment response, controls, startup/shutdown/transients.
  *Planned: Phase 5, including possible OpenModelica integration.*

### Multiple fluid circuits (design principle)

The platform must support multiple independent fluid circuits in one
project — chilled water, condenser water, refrigerant, glycol,
heating water, … Different fluids are never interchangeable: fluid
identity, composition/concentration basis, temperature, and pressure are
part of the data wherever they matter. Heat exchangers couple circuits
*thermally* without mixing their fluids.

Note what exists today: the editor's `system` field (Process, Steam,
Cooling water, …) is a **color-coding tag inherited by connections**, not a
fluid-circuit definition. It is a useful visual precursor, but a real
circuit model (fluid, composition, operating conditions, connectivity
rules) is Phase 1 work.

## Engineering foundations (roadmap)

These are building blocks to integrate, not substitutes for this project's
own engineering models, validation, or ECF's own engineering models:

- **PsychroLib** — moist-air properties: humidity ratio, relative humidity,
  enthalpy, wet-bulb/dew-point temperatures, psychrometric calculations.
- **CoolProp** — thermophysical properties for water, ethylene/propylene
  glycol mixtures, supported brines, refrigerants, and other working fluids.
- **OpenModelica / Modelica Buildings Library** — future dynamic-simulation
  integration for HVAC equipment and control behavior.

None of these are integrated today. Integrations must state units,
assumptions, and applicable ranges (see Engineering accountability in
`AGENTS.md`).

## Roadmap (directional)

The roadmap is directional — useful engineering functionality ships
incrementally, not only when a phase is "complete." Every milestone should
move the application closer to calculating, solving, or simulating real
HVAC systems, following: **build → demonstrate → validate → refine →
expand**.

- **Phase 0 — Existing visual foundation (current).** Preserve and improve
  the P&ID editor: canvas, symbols, placement, routing/connections,
  dimensions/annotations, save/load, import/export, existing workflows.
- **Phase 1 — Engineering properties.** Typed quantities and units; fluid
  definitions; CoolProp and PsychroLib integration; engineering component
  properties; dependency graph between inputs and results.
- **Phase 2 — First engineering models.** Cooling coil, heating coil,
  pumps, chillers, pipes and fittings, air-side calculations — built and
  validated incrementally, one real model at a time.
- **Phase 3 — Network solver.** Hydraulic network equations, flow
  distribution, pressure losses, pump curves, equipment pressure drops,
  convergence and diagnostics.
- **Phase 4 — HVAC system solving.** Connected chilled-water systems,
  air-side systems, multiple fluid circuits with thermal/hydraulic
  interaction, system performance evaluation.
- **Phase 5 — Dynamic simulation.** Time-dependent calculations, equipment
  response, controls, load variation, OpenModelica integration where
  appropriate.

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

The data/routing/calc modules (`js/symbols.js`, `js/routing.js`, `js/calc.js`)
are plain ECMAScript exposed as `window.PID_*` globals and also exported via
`module.exports` for Node, so they run headlessly in tests and can be reused
outside the browser. `js/editor.js` is the SVG canvas component (needs a real
SVG element) and `js/app.js` is the browser shell; see
`docs/ecf-compatibility-audit.md` for the exact separation and coupling
points. The intended direction remains browser-first, with WebView/native
wrapping possible later — not a current tested claim.

## What's included (current application)

- **60 curated symbols** across 5 categories — Valves, Equipment, Instruments, Piping, and Annotations (`js/symbols.js`), plus **87 legacy mxGraph shapes**, **55 Equinor symbols**, and **295 symbols from the PFD Studio ISO 10628-2:2012 collection** (`js/legacy-symbols.js`, `js/equinor-symbols.js`, `js/iso10628-symbols.js`) — 497 total. Imported collections remain distinct and should be checked against the applicable licensed standard before contractual use.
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
  The 60 curated symbols still carry legacy standard references; they have not yet been audited against current editions. Use the **standard filter** in the palette to show symbols by source/reference, not as a compliance certification.
- **Editable pipe/arrow connections** — click and drag a route while holding the left mouse button to reposition its path without detaching endpoints; select it to set a name/tag, choose where arrowheads appear (start, end, both, middle, or none), choose a 25°, 30°, 45°, 60°, 75°, or 90° route angle, reverse arrow direction, or delete it. Floating endpoints remain draggable and connectable (`js/routing.js`, `js/editor.js`).
- **Adjustable flow arrows** — toggle them on and use the toolbar size slider to make arrows smaller or larger.
- **SVG canvas editor** with drag/drop, grid snap, pan/zoom, move, click‑click and drag
  connections, text annotations, left/right-drag box selection, middle-button panning, rotate, duplicate, and 60‑level undo/redo (`js/editor.js`).
- **System color coding** for equipment and connections (Process, Steam, Cooling water, Instrument air, Fuel gas, Electrical, Drain/Waste); set a system in the inspector and matching equipment/lines use its color. Connections inherit a shared system from their equipment endpoints unless explicitly assigned another system. (Visual tag only — not yet a fluid-circuit model; see "Multiple fluid circuits" above.)
- **UI shell** — palette with search, standard filter, and component-type filter (pumps, measuring devices, valves, vessels, exchangers, and piping), plus toolbar, inspector, status bar, file I/O, and PNG/SVG export (`index.html`, `css/style.css`, `js/app.js`).
- **Calculations seam** — `js/calc.js` exposes `PID_CALC` (pipe velocity, Reynolds number,
  orifice Δp) as a framework‑agnostic module. It is loaded by the page but not yet
  wired into the UI; it is the seed for the Phase 1–2 calculation engine, not an
  HVAC calculation feature. Anything engineering must follow the accountability
  requirements in `AGENTS.md`.

Older P&ID-era wishlist items (multi-sheet drawings, legend sheet, PDF
export refinements, richer symbol variants) remain possible improvements to
the drawing foundation, but they are subordinate to the
calculate → solve → simulate roadmap above.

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

Model notes (details in `docs/ecf-compatibility-audit.md`): connections store
endpoint *references* (`fromEl/fromPort/toEl/toPort`, or floating
`endX/endY`); route polylines are derived deterministically by
`js/routing.js` (`editor.connectionPoints(conn)`), not stored. `loadJSON`
sanitises known fields but preserves non-modelled extension fields (host/ECF
properties) on elements, ports, connections, texts, and dimensions, so
engineering data attached by future features round-trips safely.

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
docs/ecf-compatibility-audit.md  internal data-model audit (symbols, ports, routes, JSON, canvas separation)
AGENTS.md          AI development instructions and engineering accountability rules
```
