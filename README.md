# P&ID Simplified

P&ID Simplified is evolving from a browser-based **Piping & Instrumentation
Diagram (P&ID) editor** into **ECF — the Engineering Calculation Framework**:
an interactive **HVAC engineering calculation and simulation environment**,
conceptually a Multisim-style laboratory for thermal-fluid systems, in the
browser. (Repository/product name remains *P&ID Simplified*; ECF is the
engineering platform it is evolving into.)

Users should be able to construct HVAC systems visually, connect equipment,
configure operating conditions, perform engineering calculations, and
observe how the entire interconnected system responds to changes — flow,
pressure, temperature, capacity, and energy behavior — and experiment with
undersized, oversized, overloaded, or inefficient designs. Instead of
treating every calculation as isolated, equipment is represented as
connected engineering objects: changing one component (for example an AHU
cooling load) should trigger recalculation of affected components — cooling
coil performance, required fluid flow, pipe velocities, friction and fitting
losses, pump operating points, chiller loading, and overall system
performance. The application should feel like an engineering laboratory,
not simply a diagram editor.

**We are not starting over.** The existing P&ID editor is the foundation:
its canvas, symbol library, component/port/connection model, JSON
save/load, and import/export are preserved and form the engineering network
the calculations are built on. There will be no second canvas and no
replacement drawing engine (see "Platform direction").

> **Status honesty:** today this is a working P&ID/HVAC-schematic *drawing*
> application with a small calculation seam. HVAC load calculation,
> psychrometrics, network solving, and dynamic simulation do **not** exist
> yet — they are the roadmap below. See "Implemented today vs. planned".

## Implemented today vs. planned

| Capability | Status |
| --- | --- |
| SVG canvas editor: drag/drop placement, snap, pan/zoom, rotate, duplicate, box-select, 60-level undo/redo, themes | ✅ Implemented (`js/editor.js`) |
| 500 engineering symbols (63 curated + 87 legacy mxGraph + 55 Equinor + 295 ISO 10628‑2) with ports, search/filter palette | ✅ Implemented (`js/symbols.js`, generated collections) |
| Port-to-port pipe connections with derived orthogonal/angled routing, floating endpoints, per-instance connector editing | ✅ Implemented (`js/routing.js`, `js/editor.js`) |
| Dimensions (mm, calibrating scale, anchored to ports/edges/pipes), text annotations, DN pipe tags, system color coding | ✅ Implemented |
| JSON save/load, SVG/PNG export, print-to-PDF | ✅ Implemented |
| Engineering extension fields on elements/ports/connections survive save/load round-trips | ✅ Implemented (see `docs/ecf-compatibility-audit.md`) |
| **Edit mode** — construct networks visually, add/remove equipment, connect components, configure drawing parameters | ✅ Drawing editor today; engineering configuration is Phase 1–2 |
| `PID_CALC` — pipe velocity, Reynolds number, orifice Δp, Haaland friction factor, Darcy–Weisbach pipe Δp | ⚠️ Pure helpers (`js/calc.js`), used by the live-sim demonstrator |
| **Live simulation demonstrator** — single-circuit hydraulics: set fluid (water today)/temperature/roughness and choose **Manual flow** (stated total flow; split across a supported parallel section by resistance) or **Solve with pump** (operating point, pump curve ∩ system curve — series pumps, trunk pumps with parallel loads, or parallel pumps); animated flow (dash speed ∝ velocity) plus per-pipe v/Re/Δp readouts update live. Explicitly *not* a general network solver (supported patterns only — see Formula.md F16) | ⚠️ Demonstrator (`js/fluids.js`, `js/sim.js`, sim bar in the shell) |
| **Engineering component data in symbols** — chiller, pumps, cooling tower, FCU, AHU, ACU, heat exchanger, valves (K factors / control-valve Cv), strainer, and accessories carry rated/default data (auto by symbol or assigned per placed unit in the inspector, editable, saved in JSON); when connected they report live Δp / pump head & shaft power / flow-vs-rated in the sim readout and inspector. Centrifugal pumps accept a parametric fallback curve **or a user-depicted curve** (points plotted/typed in the inspector curve editor, interpolated, never extrapolated; datasheet-image digitising is a later v2). All formulas in `Formula.md`, all assumptions/defaults in `Assumptions.md`, property dependencies/stale-risk in `Research.md` | ✅ Implemented (`js/equipment.js`) — defaults are typical starting values to verify |
| Typed quantities/units, fluid definitions, CoolProp / PsychroLib integration | ✅ Integrated in Phase 5 (`js/fluids.js`: CoolProp WASM backend with table fallback, PsychroLib moist air — see `Assumptions.md` A49, `THIRD_PARTY_NOTICES.md`) |
| Engineering component model on the existing graph: typed connections, dependency graph, automatic recalculation, live values; first equipment models (coil, pump, chiller, pipe/duct…) | 🔭 Planned — Phase 2 |
| Hydraulic/thermal network solver with convergence diagnostics | 🔭 Planned — Phase 3 |
| Complete HVAC system solving/simulation: multiple circuits, multi-equipment configurations, diagnostics | 🔭 Planned — Phase 4 |
| **Solve mode** (steady-state hydraulic/thermal resolution, infeasibility reporting) and **Simulation mode** (time-dependent behavior, controls) | 🔭 Planned — Phases 3–5 |

## Engineering architecture

Strict separation of concerns. The visual diagram must never become the
calculation engine, and engineering relationships are represented by
structured data — never inferred solely from how symbols look on screen.
The visual representation stays separate from the underlying engineering
model, so future 2D diagrams, 3D visualization, calculation reports, and
simulation interfaces can share the same engineering data.

- **A. Visual layer** — canvas rendering, symbols, drawing tools, pipe/duct
  route visualization, labels/annotations, live parameter displays,
  diagnostics, user interaction.
  *Today: `js/editor.js` (canvas/model/interaction), `js/app.js` (shell),
  `js/symbols*.js` (artwork + ports), `css/style.css`.*
- **B. Engineering domain layer** — equipment identity, component types,
  ports/connections, fluid circuits, physical properties, operating
  conditions, inputs/outputs, units, constraints, dependencies, and
  calculation behavior for each component. Connections represent meaningful
  engineering relationships, typed by what they carry.
  *Today: the element/port/connection graph in `js/editor.js` plus the
  `system` color tag. Fluid circuits, typed properties, and constraints
  are planned (Phases 1–2) and will attach to this graph, not replace it.*
- **C. Calculation engine** — HVAC loads, psychrometrics, fluid properties,
  heat transfer, pipe/duct pressure losses, pump calculations, equipment
  performance, system energy balances.
  *Today: the `PID_CALC` seam in `js/calc.js`, plus fluid and moist-air
  properties via CoolProp/PsychroLib (`js/fluids.js`, Phase 5). Planned:
  Phase 1–2 loads/heat-transfer/equipment-performance models on top.*
- **D. Network solver** — mass conservation, pressure balance, flow
  distribution, series/parallel equipment, pump operating points, thermal
  network relationships, operating-limit constraints, convergence
  diagnostics. *Planned: Phase 3–4. No solver exists today.*
- **E. Dynamic simulation** — time-dependent behavior, changing loads,
  equipment response, controls, startup/shutdown/transients, energy
  simulation. *Planned: Phase 5, including possible OpenModelica
  integration.*

The dependency graph determines which calculations update when inputs
change; unrelated components are not recalculated unnecessarily, and the
system must support an extensible number of components (equipment can be
added/removed without rebuilding the calculation system).

### Multiple fluid circuits (design principle)

The platform must support multiple independent fluid circuits in one
project — chilled water, condenser water, refrigerant, glycol (ethylene or
propylene), heating water, brines, … Different fluids are never
interchangeable and must coexist explicitly: each circuit identifies fluid
type, composition/concentration and its basis, operating temperature and
pressure, and relevant thermophysical properties. The system must
distinguish **direct fluid connections**, **fluid mixing**, and **heat
exchange between separate circuits**; different fluids must not be directly
mixed without an explicitly modeled, physically valid mixing arrangement,
and incompatible connections must never silently produce calculations.
Heat exchangers couple circuits *thermally* without mixing their fluids.
Fluid-property failures, unsupported mixtures, and invalid operating
conditions are reported explicitly. Different equipment may operate with
different fluids in the same project.

Note what exists today: the editor's `system` field (Process, Steam,
Cooling water, …) is a **color-coding tag inherited by connections**, not a
fluid-circuit definition. It is a useful visual precursor, but a real
circuit model (fluid, composition, operating conditions, connectivity
rules) is Phase 1 work.

## Engineering foundations (roadmap)

Established libraries alongside ECF's own calculation engine. These are
foundations, not substitutes for this project's own engineering models,
validation, or ECF's own engineering models. PsychroLib and CoolProp
are integrated today (Phase 5, `js/fluids.js`); OpenModelica/Modelica
remain future work.

- **PsychroLib** — moist-air properties: dry-bulb and wet-bulb temperature,
  relative humidity, humidity ratio, dew-point temperature, enthalpy,
  specific volume, and other psychrometric/process calculations.
- **CoolProp** — primary thermophysical property source for supported
  fluids: water, ethylene/propylene glycol mixtures, supported brines,
  refrigerants, and other heat-transfer fluids (density, specific heat,
  dynamic viscosity, thermal conductivity, enthalpy, …), evaluated at the
  actual composition, temperature, and pressure within supported ranges.
  CoolProp provides properties, not complete HVAC equipment models — ECF
  implements and validates its own equations and equipment models.
- **OpenModelica / Modelica Buildings Library** — future advanced/dynamic
  simulation integration (chiller/pump response, variable loads, AHU
  behavior, controls, energy). An integration target, **not** mandatory
  for the initial browser application; evaluate integration requirements
  before adopting models.

Integrations must state units, property bases, assumptions, and applicable
ranges (see Engineering accountability in `AGENTS.md`). Never hardcode
water properties when the actual fluid is a glycol mixture or another
supported fluid.

## HVAC network simulation scope (planned)

Complete interconnected HVAC systems, to be built incrementally:

- **Equipment:** chillers, pumps, AHUs, FCUs, cooling/heating coils, heat
  exchangers, cooling towers, valves, and other HVAC equipment.
- **Distribution:** chilled-water, hot-water, and glycol piping, refrigerant
  circuits where modeled, supply/return/exhaust/fresh-air ducts.
- **Hydraulics:** Darcy–Weisbach friction losses, fitting/accessory loss
  coefficients, Reynolds number and friction factor, pipe-network pressure
  balancing and flow distribution, series/parallel pumps, pump and system
  curves, valve pressure losses, equipment pressure drops, differential
  pressures.
- **Thermal/air-side:** interconnected air- and fluid-side calculations —
  AHU cooling/heating coils, air/water energy balances, sensible and latent
  loads, fluid-flow requirements, entering/leaving conditions, heat-exchanger
  performance. Property, equipment-model, and network calculations stay
  logically separated.
- **Diagnostics:** the system should identify insufficient cooling capacity,
  excessive pressure losses or pipe velocity, insufficient pump head, unequal
  flow distribution, operating-limit violations, unmet thermal loads, and
  hydraulic/thermal convergence failures — explicitly, never by silently
  substituting arbitrary values when a network cannot be solved.

## Operating modes (planned)

- **Edit mode** — construct HVAC networks, add/remove equipment, connect
  components, configure operating parameters. *(The drawing editor exists
  today; engineering configuration arrives Phases 1–2.)*
- **Solve mode** — calculate steady-state operating conditions, resolve
  hydraulic and thermal networks, recalculate affected components, identify
  invalid or infeasible conditions. *(Planned, Phases 3–4.)*
- **Simulation mode** — time-dependent simulations; observe changing
  temperatures, pressures, and flows; investigate system response and
  operating/control strategies. *(Planned, Phase 5.)*

## Roadmap (directional)

Directional, per the project plans: completing every phase is **not**
required before building functional software. Every meaningful milestone
should move the application closer to calculating, solving, or simulating
real HVAC systems: **build → demonstrate → validate → refine → expand**.

- **Phase 0 — Browser/visual foundation (largely implemented).** Preserve
  and improve the existing P&ID editor — responsive shell direction, 2D
  canvas, component placement, property editing, connections — plus what
  already exists beyond that baseline: routing, dimensions/annotations,
  undo/redo, JSON save/load, import/export, existing workflows. Evolve the
  drawing property editor into the engineering property editor; do not
  restart the foundation.
- **Phase 1 — Engineering properties.** PsychroLib and CoolProp
  integration, typed quantities/unit handling, fluid/circuit definitions,
  basic engineering calculations, engineering component properties.
  *(Properties integration landed in Phase 5 — `js/fluids.js`, A49; the
  rest remains roadmap.)*
- **Phase 2 — Connected systems.** Engineering component model on the
  existing element/port/connection graph, typed connections, dependency
  graph, automatic recalculation, live engineering values — with the first
  equipment models (cooling/heating coils, pumps, chillers, pipes/fittings,
  air-side) built and validated incrementally as the connected model grows.
- **Phase 3 — Network solver.** Pipe-network hydraulics (Darcy–Weisbach,
  fitting losses, Reynolds/friction factor), pump curves and system curves,
  flow distribution, pressure balancing, series/parallel equipment,
  convergence diagnostics.
- **Phase 4 — HVAC system simulation/solving.** Chiller/AHU/coil models in
  complete systems, multiple equipment configurations, multi-fluid systems
  with thermal and hydraulic interaction, system performance evaluation and
  diagnostics.
- **Phase 5 — Dynamic simulation.** OpenModelica integration, Modelica
  Buildings Library models, time-dependent behavior, controls, load
  variation, and energy simulation.

## Platform direction

ECF is **browser-first**: the browser is the primary engineering workspace,
accessible without mandatory desktop installation and without introducing
unnecessary backend services. It should support mobile devices and desktop
browsers with responsive interfaces and local project storage (with
progressive offline/PWA capabilities and optional future synchronization);
the full engineering workspace is optimized for desktop while retaining
useful editing, inspection, and calculation capabilities on mobile.

Technology choices may evolve when technically justified. Candidate
directions named in the project plans — React, TypeScript, React Flow or an
appropriate 2D diagramming library, Web Workers for computational tasks,
IndexedDB for local project storage, optional PWA support — are **future
evaluation candidates, not the current stack** (today: dependency-free
HTML/CSS/JS with the built-in SVG canvas; JSON file storage). No candidate
may be adopted in a way that discards the preserved foundation above —
replacing the canvas or the saved-file model is a material architecture
decision requiring explicit justification, not a routine upgrade. Web
Workers remain a natural fit for keeping solver/simulation work off the UI
thread whenever that work exists. See `AGENTS.md` for the governing rules.

Long-term vision: an interactive HVAC engineering environment where users
can construct, calculate, simulate, and stress-test complete HVAC systems —
making HVAC engineering experimentation more accessible, visual, and
interconnected. *Build systems. Change conditions. Observe behavior.
Understand why they work or fail.*

## Run it

No build step, no dependencies — pure HTML/CSS/JS.

```bash
# from the repo root
python3 -m http.server 8000 --bind 0.0.0.0
# then open http://localhost:8000/
```

Or just open `index.html` in a modern browser (Chrome/Edge/Firefox/Safari).

For Cloudflare Workers Builds, `wrangler.jsonc` serves `public-assets/` — the deployable copy of `index.html`, `css/`, and `js/` — as static assets and enables Wrangler Preview deployments. After editing any of those files, re-copy them into `public-assets/`; `node tests/test-logic.js` fails if the copies drift (see `docs/phase-0-deploy.md`).

## Publish on Cloudflare Pages

This is a static site, so it can be hosted directly on Cloudflare Pages with no build tool or server:

1. Push this repository to GitHub, then in the Cloudflare dashboard open **Workers & Pages → Create application → Pages → Connect to Git** and select the repository.
2. Set **Framework preset** to **None**, leave **Build command** blank, and set **Build output directory** to `public-assets`. Leave the root directory blank. `public-assets/` holds byte-identical copies of the served files plus `_headers`; keep it in sync after edits (the test suite checks this).
3. Deploy. Cloudflare provides a public `*.pages.dev` URL. Pushes to the configured production branch update that URL; other branches can get preview URLs if branch previews are enabled.
4. To use a custom domain, open the Pages project’s **Custom domains** tab and add a domain managed by Cloudflare.

No API keys or application secrets are needed. The included `_headers` file sets basic browser security headers and conservative caching for the page and its static assets. To publish, the repository must be pushed to your GitHub account and connected to a Cloudflare account; this project cannot create that account or publish from here.

The app opens to a blank sheet, or to your autosaved drawing if one exists: edits are saved to browser storage (localStorage, debounced) and restored on the next visit, so a refresh no longer loses work. Use **Clear sheet** to start over, and **Save drawing JSON** to keep a portable copy. No example drawing is loaded or included.

## Target platforms

The data/routing/calc modules (`js/symbols.js`, `js/routing.js`, `js/calc.js`)
are plain ECMAScript exposed as `window.PID_*` globals and also exported via
`module.exports` for Node, so they run headlessly in tests and can be reused
outside the browser. `js/editor.js` is the SVG canvas component (needs a real
SVG element) and `js/app.js` is the browser shell; see
`docs/ecf-compatibility-audit.md` for the exact separation and coupling
points. The intended direction remains browser-first (see "Platform
direction"), with WebView/native wrapping possible later — not a current
tested claim.

## What's included (current application)

- **63 curated symbols** across 5 categories — Valves, Equipment, Instruments, Piping, and Annotations (`js/symbols.js`), plus **87 legacy mxGraph shapes**, **55 Equinor symbols**, and **295 symbols from the PFD Studio ISO 10628-2:2012 collection** (`js/legacy-symbols.js`, `js/equinor-symbols.js`, `js/iso10628-symbols.js`) — 500 total. Imported collections remain distinct and should be checked against the applicable licensed standard before contractual use.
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
  The curated symbols still carry legacy/provided standard references; they have not yet been audited against current editions. (The three HVAC terminal-unit symbols — FCU/AHU/ACU — are new project symbols and make no standard claim.) Use the **standard filter** in the palette to show symbols by source/reference, not as a compliance certification.
- **Editable pipe/arrow connections** — click and drag a route while holding the left mouse button to reposition its path without detaching endpoints; select it to set a name/tag, choose where arrowheads appear (start, end, both, middle, or none), choose a 25°, 30°, 45°, 60°, 75°, or 90° route angle, reverse arrow direction, or delete it. Floating endpoints remain draggable and connectable (`js/routing.js`, `js/editor.js`).
- **Adjustable flow arrows** — toggle them on and use the toolbar size slider to make arrows smaller or larger.
- **SVG canvas editor** with drag/drop, grid snap, pan/zoom, move, click‑click and drag
  connections, text annotations, left/right-drag box selection, middle-button panning, rotate, duplicate, and 60‑level undo/redo (`js/editor.js`).
- **System color coding** for equipment and connections (Process, Steam, Cooling water, Instrument air, Fuel gas, Electrical, Drain/Waste); set a system in the inspector and matching equipment/lines use its color. Connections inherit a shared system from their equipment endpoints unless explicitly assigned another system. (Visual tag only — not yet a fluid-circuit model; see "Multiple fluid circuits" above.)
- **UI shell** — palette with search, standard filter, and component-type filter (pumps, measuring devices, valves, vessels, exchangers, and piping), plus toolbar, inspector, status bar, file I/O, and PNG/SVG export (`index.html`, `css/style.css`, `js/app.js`).
- **Calculations seam** — `js/calc.js` exposes `PID_CALC` (pipe velocity, Reynolds number,
  orifice Δp, Haaland friction factor, Darcy–Weisbach pipe pressure drop) as a
  framework‑agnostic module.
- **Live simulation demonstrator** — the sim bar under the canvas applies one stated total
  flow to every completed pipe in Manual mode (split across a supported parallel
  section) — or, in Solve-with-pump mode, finds the operating point against the
  system curve for series pumps or a supported parallel section (route length from the derived polyline × drawing
  scale, plus route-bend fitting losses per drawn 90° corner — sim-bar
  selectable Flanged/Threaded/Off — and tee/junction-end losses by
  through-path, Formula.md F17; diameter from the pipe's DN tag, defaulting explicitly to DN50 with a
  warning), animates flow dashes at speed ∝ velocity, and reads out ΣΔp and the
  selected pipe's v/Re/Δp live as sliders move. Fluid properties come from
  `js/fluids.js`: CoolProp (vendored WASM) once loaded, with the
  saturated-liquid water table and Melinder glycol correlations as
  fallback; selections no backend can serve fail explicitly. This is a Phase 1–2 demonstrator of the
  edit→solve→display loop, **not** the Phase 3 network solver. Anything engineering
  must follow the accountability requirements in `AGENTS.md`.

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
- **Move / pan / zoom:** drag a symbol or selected group; drag a component’s name/tag label to move it independently and clear it from pipe lines. Hold the middle mouse button and drag to pan; scroll to zoom. Drag on blank paper (or right-drag anywhere) to box-select symbols and text. Connector nodes appear when a component is hovered or selected; the `○` view toggle can disable them keeping connection hit areas active.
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
engineering data attached by future features round-trips safely. Local
browser storage (e.g. IndexedDB) is a future candidate in `AGENTS.md`; the
portable JSON file above remains the interchange format today.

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
js/calc.js         engineering-calc helpers (PID_CALC: velocity, Reynolds, Haaland, Darcy-Weisbach)
js/fluids.js       working-fluid + moist-air properties (PID_FLUIDS: CoolProp WASM backend, table/Melinder fallback, PsychroLib air)
js/sim.js          live-sim demonstrator core (PID_SIM: single-circuit parametric pipe hydraulics)
js/equipment.js    engineering component data + evaluation (PID_EQUIPMENT: chiller/pumps/tower/FCU/AHU/ACU/valves/strainer/accessories)
js/deps.js         dependency engine Phase 1 — property registry (PID_DEPS: classified, validated, statused properties)
js/graph.js        dependency engine Phase 2 — dependency graph (PID_GRAPH: ordering, upstream/downstream, cycle reporting over registry metadata)
Formula.md         living register of every calculation formula (update with any calc change — AGENTS.md §4)
Assumptions.md     living register of every calculation assumption and default value (update with any calc change)
Research.md  every property classified User Input / Affected / Constant with dependencies + stale-risk map (Room→…→Tower)
DEPENDENCY_ENGINE_PLAN.md universal engineering dependency engine — architecture + phased roadmap (governing plan)
docs/dependency-engine-phase0-inspection.md  Phase 0 repo inspection: existing structures, reuse inventory, integration boundaries for the dependency engine
docs/dependency-engine-phase1-report.md  Phase 1 property-registry report (plan §10 format): APIs, audit history/disposition, limits — graph (Phase 2) and scheduler (Phase 3) built; app wiring (Phase 4) still planned
docs/phases/            per-phase binders (phase-0 … phase-5): scope summary + bug registry per phase — start there before digging into a phase
js/app.js          palette / toolbar / inspector wiring (browser shell)
tests/test-logic.js  headless data/routing/standards tests
docs/ecf-compatibility-audit.md  internal data-model audit (symbols, ports, routes, JSON, canvas separation)
AGENTS.md          AI development instructions and engineering accountability rules
```
