# AGENTS.md — Development instructions for P&ID Simplified

Instructions for any AI agent (or human contributor) working in this
repository. Read this before changing code. The product README
(`README.md`) describes what is implemented vs. planned; this file governs
*how* we build.

## Product direction (one paragraph)

P&ID Simplified is evolving from a P&ID drawing editor into a browser-based
HVAC engineering and simulation environment (Multisim-style laboratory for
thermal-fluid systems): draw systems with engineering symbols, connect
equipment ports with piping/ductwork, configure operating conditions and
physical properties, define fluid circuits and working fluids, calculate
thermal/hydraulic performance, solve connected networks, and eventually run
time-dependent simulations. The intent, the phased roadmap (Phase 0 visual
foundation → 1 engineering properties → 2 first models → 3 network solver →
4 HVAC system solving → 5 dynamic simulation), and the
implemented-vs-planned status table live in `README.md`. Do not re-litigate
them here; if you believe they are wrong, surface it instead of silently
diverging.

## Non-negotiables

1. **Preserve the working application.** The existing canvas, symbol
   library, placement/manipulation, pipe routing/connections, dimensions/
   annotations, JSON save/load, import/export, and user workflows are
   valuable infrastructure. Improve them; do not replace working systems
   unnecessarily, and do not break existing drawing files (see JSON rules).
2. **No second canvas.** Evolve the existing component/port/connection
   architecture (`js/editor.js` model) into the engineering network. Never
   introduce a competing drawing engine or a parallel diagram
   representation that can drift from the saved model.
3. **Visual layer ≠ calculation engine.** The diagram must not become the
   solver. Engineering relationships (connectivity, circuits, properties,
   constraints) are structured data on elements/ports/connections — never
   inferred solely from pixels, artwork, colors, or route geometry.
   Derived route polylines (`PID_ROUTING`) are presentation; hydraulic or
   thermal meaning comes from the stored graph plus engineering properties.
4. **Multiple independent fluid circuits.** Design for several circuits in
   one project (chilled water, condenser water, refrigerant, glycol,
   heating water…). Different fluids are never interchangeable. Fluid
   identity, composition, concentration basis, temperature, and pressure
   are engineering data where applicable. Heat exchangers couple circuits
   thermally without mixing fluids. (The existing `system` field is only a
   color tag — do not mistake it for a fluid-circuit model.)
5. **Never claim unimplemented capabilities.** Do not state or imply that
   engineering calculations, hydraulic solving, psychrometrics, or dynamic
   simulation exist unless verified in source. Today the only calculation
   code is the three-helper `PID_CALC` seam in `js/calc.js` (pipe velocity,
   Reynolds number, orifice Δp), loaded but not wired into the UI.
6. **Documentation-only tasks change documentation only.** When asked for a
   docs/governance update, do not modify application source code.

## Architecture map (current, verified in source)

No build step, no dependencies: plain HTML/CSS/JS. Scripts are ES5-style
IIFE modules exposing `window.PID_*` globals and also `module.exports` for
Node tests. Match the surrounding style in each file.

| File | Role | Layer |
| --- | --- | --- |
| `index.html` | App shell markup; script load order matters (symbols → generated collections → routing → editor → calc → app) | Visual/shell |
| `js/app.js` | Shell only: palette, toolbar, inspector, menus, file I/O, keyboard. Instantiates `PID_EDITOR` with `onChange/onSelect/onStatus` callbacks | Visual/shell |
| `js/editor.js` | Canvas + model: `elements[]`, `connections[]`, `texts[]`, `dimensions[]`, selection, view, undo/redo, render, `toJSON/loadJSON`, SVG export. Needs a real `<svg>` element | Visual + domain graph |
| `js/symbols.js` | 60 curated symbol definitions `{id,name,category,tagPrefix,w,h,standard,desc,ports[{id,x,y,dir}],svg}` (`svg` is a markup string) | Visual/domain |
| `js/legacy-symbols.js`, `js/equinor-symbols.js`, `js/iso10628-symbols.js` | Generated imports pushed into `PID_SYMBOLS.SYMBOLS` (87 + 55 + 295). **Do not hand-edit** — regenerate via `tools/convert_*.py` | Visual/domain |
| `js/routing.js` | Pure, DOM-free: `portWorld`, `routePoints`, `routePointsAtAngle`, `pointsToPath`. Route geometry is derived from endpoints + stored overrides (`angle`, `routeOffset`, `routeShiftX/Y`), never stored as points | Visual (presentation geometry) |
| `js/calc.js` | Pure, DOM-free `PID_CALC` seam: `pipeVelocity`, `reynolds`, `orificeDp`. Seed for the calculation engine — not HVAC engineering yet | Calculation (future) |
| `tests/test-logic.js` | Headless Node tests for symbols/ports/routing/editor model. Run: `node tests/test-logic.js` | Tests |
| `docs/ecf-compatibility-audit.md` | Verified audit of the internal model (symbols, ports, routes, JSON fidelity, canvas separation). Read before touching the data model | Reference |

Model facts every agent must respect:

- Placed element: `{uid, symbolId, x, y, rotation, tag, label,
  labelOffsetX/Y, w, h, system?, ports?}`. `ports` present ⇒ per-instance
  override shadowing the library list (`portsFor`).
- Connection: `{id, fromEl, fromPort, toEl, toPort, label?, sizeDN?,
  system?, angle?, routeOffset?, routeShiftX/Y?, reversed?, arrowMode?,
  endX/endY?}`. Floating pipes have `toEl/toPort = null` — they are
  incomplete, and future solvers must treat them as such, never as
  connected. Use `editor.connectionPoints(conn)` / `PID_ROUTING` for
  geometry; do not copy the render loop's derivation.
- Port IDs are unique per symbol, globally only as `(uid, portId)`.
  Curated IDs are semantic; imported IDs are largely positional
  (`port-1…`, `connector-N`, `n/s/e/w`). Do not build semantics on
  positional IDs without recording the mapping, and do not rename port IDs
  casually — saved files reference them.
- JSON: `version: 1`. `loadJSON` sanitises known fields (valid systems,
  route angles, DN format, font limits) and preserves non-modelled
  extension fields on elements/ports/connections/texts/dimensions.
  Engineering features should store their data as modelled fields or
  clearly-named extension fields — and must survive a round-trip test.
  Sequential IDs (`elN/cN/txtN/dimN`) resume past the highest loaded
  suffix; do not reintroduce length-based counter rebuilds.

## Development philosophy

- **Cycle:** build → demonstrate → validate → refine → expand. Prefer a
  working, demonstrable engineering increment over elaborate planning.
- **Prioritize functional engineering features.** Every meaningful
  milestone should move the application closer to calculating, solving, or
  simulating real HVAC systems.
- **Act independently on reasonable technical decisions.** Ask the user
  only when a decision materially affects engineering correctness,
  architecture, or product direction. Transparency (below) is not an
  approval workflow — do not invent approval chains.
- **Avoid excessive documentation, process, and abstraction.** No
  documents for their own sake. Update `README.md` when implemented
  capabilities or roadmap status actually change; keep it honest
  (implemented vs. planned). Add a new doc only when information genuinely
  needs a home and cannot live in code comments, tests, or the README.
- **Reuse foundations, own the engineering.** Roadmap foundations —
  PsychroLib (moist-air properties), CoolProp (water/glycol/brine/
  refrigerant properties), OpenModelica + Modelica Buildings Library
  (future dynamic simulation) — are building blocks, not substitutes for
  this project's own engineering models and validation (or ECF's).
  Integrating one means stating units, property bases, and ranges, and
  validating against independent values.
- **Preserve existing functionality** while extending it: keep the
  headless-testable module pattern (`PID_ROUTING`/`PID_CALC` style: pure
  functions, `module.exports`, covered by `tests/test-logic.js`) for new
  engineering code, and keep the editor operable without the engineering
  layers.

## Engineering accountability (mandatory)

Whenever you create or modify engineering formulas, physical-property
calculations, equipment models, hydraulic/thermal calculations, or
simulation behavior, your report to the user **must** include:

1. Equations and formulas used.
2. Variable definitions and units.
3. Assumptions and operating conditions.
4. Engineering references.
5. Implementation details.
6. Validation tests and independent calculations (hand calculations,
   published example values, or cross-checks — tests in
   `tests/test-logic.js` style where the code is headless).
7. Unverified items and known limitations.

The user manually verifies engineering formulas, assumptions, and
implementation. This is a transparency requirement, not an approval
workflow: report fully, then continue unless the user redirects.
**UI-only changes** (no engineering content) require only a concise
implementation summary. Pure drawing/canvas fixes follow the UI rule
unless they touch engineering data semantics (ports, connections, JSON),
in which case state the data impact explicitly.

## Working rules

- Before finishing code changes: run `node tests/test-logic.js` and report
  the result. Serve locally for UI checks:
  `python3 -m http.server 8000 --bind 0.0.0.0`.
- Respect licensing boundaries in the symbol data: Equinor collection is
  MIT (`assets/equinor-engineering-symbols/LICENSE`); the ISO 10628-2
  collection is CC BY-SA 4.0 with attribution
  (`assets/pfd-studio/ATTRIBUTION.md`). Generated symbol files are
  regenerated with the `tools/convert_*.py` scripts, never hand-edited.
- Bundled shell note: `js/app.js` reaches into a few `PID_EDITOR`
  privates for tool modes (`_placement`, `_dimensionPlacement`, …). Prefer
  public APIs (`addElement`, `addConnection`, `updateConnection`,
  `connectionPoints`, `toJSON/loadJSON`, …) in new code; if you must touch
  privates, keep the change minimal and note it.
- When a task is documentation-only, restrict edits to documentation
  files and say so in the report.
