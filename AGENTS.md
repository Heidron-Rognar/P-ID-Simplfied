# AGENTS.md — Development instructions for P&ID Simplified / ECF

Instructions for any AI agent (or human contributor) working in this
repository. Read this before making architectural or implementation
decisions, and read `README.md` for the overall vision, implemented-vs-
planned status, and roadmap.

## 1. Project understanding

**ECF (Engineering Calculation Framework)** is a browser-based HVAC
engineering calculation and simulation environment evolving out of this
repository's existing application, **P&ID Simplified**. Its central purpose
is to let users construct interconnected HVAC systems, configure their
operating conditions, perform engineering calculations, and simulate system
behavior — an interactive engineering simulation environment similar in
concept to Multisim, designed specifically for HVAC and thermal-fluid
systems: draw with engineering symbols, connect piping/ductwork between
component ports, define fluid circuits and working fluids, calculate
thermal and hydraulic performance, solve connected networks, observe flow,
pressure, temperature, capacity, and energy behavior, experiment with
undersized/oversized/overloaded/inefficient designs, and run time-dependent
simulations. It should feel like an engineering laboratory, not simply a
diagram editor.

Naming reconciliation: the repository/product remains *P&ID Simplified*;
ECF is the engineering platform being built on the preserved P&ID
foundation (see Non-negotiables). Do not rename the product, files, or
saved-format identity (`"app": "P-ID-Simplfied"`) casually.

## 2. Non-negotiables

1. **Preserve the working application.** The existing canvas and drawing
   engine, symbol library, component placement/manipulation, pipe routing
   and connections, dimensions/annotations, project saving/loading,
   import/export, and existing user workflows are valuable infrastructure.
   Improve them; do not replace working systems unnecessarily, and do not
   break existing drawing files (see JSON rules in §6).
2. **No second canvas.** Evolve the existing component/port/connection
   architecture (`js/editor.js` model) into the foundation of the
   engineering network. Never introduce a competing drawing engine
   (including as a "preferred library" swap — see §10 Platform) or a
   parallel diagram representation that can drift from the saved model.
3. **Visual layer ≠ calculation engine.** The visual diagram must not
   become the calculation engine. Engineering relationships are structured
   data (identity, type, ports/connections, circuits, properties, operating
   conditions, constraints) — never inferred solely from how symbols look
   on screen. Derived route polylines (`PID_ROUTING`) are presentation
   geometry; hydraulic/thermal meaning comes from the stored graph plus
   engineering properties. The visual representation stays separate from
   the engineering model so future views can share the same data.
4. **Multiple independent fluid circuits.** Support several circuits in one
   project (chilled water, condenser water, refrigerant, glycol, heating
   water…). Different fluids are never interchangeable and may coexist.
   Distinguish direct fluid connections, fluid mixing, and heat exchange
   between separate circuits. Never assume water; never hardcode water
   properties for a glycol mixture or other supported fluid. (The existing
   `system` field is only a color tag — not a circuit model.)
5. **Fail explicitly, never silently.** Do not allow incompatible fluid
   connections to silently produce calculations. Fluid-property failures,
   unsupported mixtures, invalid operating conditions, invalid networks,
   and solver convergence failures must be reported explicitly. Never
   silently substitute arbitrary/default values when a network cannot be
   solved, and never present assumed, approximated, or unverified
   engineering results as established facts.
6. **Never claim unimplemented capabilities.** Do not state or imply that
   engineering calculations, hydraulic solving, psychrometrics, or dynamic
   simulation exist unless verified in source. Today the only calculation
   code is `PID_CALC` in `js/calc.js` (pipe velocity, Reynolds number,
   orifice Δp, Haaland friction factor, Darcy–Weisbach pipe Δp), water
   properties in `js/fluids.js`, and the single-circuit live-sim
   *demonstrator* in `js/sim.js` — no network solver, psychrometrics, or
   dynamic simulation exists yet.
7. **Documentation-only tasks change documentation only.** When asked for
   a docs/governance update, do not modify application source code.

## 3. Development philosophy

1. Build functional features early; prioritize visible progress.
2. Follow the cycle: **build → demonstrate → validate → refine → expand**.
   Every meaningful milestone should move the application closer to
   calculating, solving, or simulating real HVAC systems.
3. Keep engineering calculations separate from UI rendering.
4. Avoid unnecessary architectural complexity, documentation, approval
   chains, and abstractions. Do not create documents merely for their own
   sake; update `README.md` when capabilities/status actually change.
5. Use established engineering libraries where appropriate (§4) — they
   are foundations, not substitutes for this project's own engineering
   models and validation (or ECF's own models).
6. Maintain explicit units and assumptions everywhere engineering data
   is stored, displayed, or computed.
7. Preserve working functionality (Non-negotiable 1).
8. Validate engineering calculations (see §4 Accountability).
9. Keep the application responsive; heavy computation belongs behind the
   calculation layer (future Web Workers are a candidate for this, §10).
10. Document meaningful decisions without bureaucracy.

Agents may make reasonable implementation decisions independently and
continue development. Do not turn ordinary development into an approval or
documentation workflow. Ask the user only when a decision materially
affects engineering correctness, architecture, or product direction — or
when a fundamental engineering/project-direction decision genuinely
requires clarification.

## 4. Engineering accountability — mandatory

This is the primary safeguard for all engineering-related development and
a transparency requirement, not an approval workflow.

Whenever an agent creates or modifies engineering formulas,
physical-property calculations, equipment models, hydraulic calculations,
thermal calculations, or simulation behavior, it **must** provide an
**Engineering Change Report** containing:

**A. Formulas used** — complete mathematical equations; variable
definitions; units; constants and coefficients; engineering references or
sources.

**B. Assumptions** — physical assumptions; operating and boundary
conditions; simplifications/approximations; fluid properties and
composition; default or inferred values.

**C. Implementation** — modified files and functions; how equations were
implemented; input/output relationships; dependencies; known limitations.

**D. Validation** — test cases; expected vs. actual results; independent
verification (hand calculations, published/example values, cross-checks —
headless tests in `tests/test-logic.js` style where code is headless);
known discrepancies.

**E. Unverified items** — explicitly identify anything not validated.

The user manually reviews and verifies the formulas, assumptions, and
implementation, and retains engineering approval authority over the
engineering content. The agent is responsible for transparency: report
fully, then continue unless the user redirects — the report itself is not
a pre-approval gate.

**Formula/Assumptions registers — always update (mandatory):** whenever a
change touches calculations (formulas, physical-property calculations,
equipment models/data, hydraulic/thermal calculations, K factors, solver
or simulation behavior, or any engineering default value), the agent
**must update `Formula.md` and `Assumptions.md` in the same commit**:
`Formula.md` gains/revises an entry for every formula used (equation,
variables with units, reference, implementing file/function), and
`Assumptions.md` gains/revises an entry for every assumption and default
value introduced (with basis/source and a **VERIFY** flag where the user
must confirm typical/default data). The goal is that the user can verify
all engineering from those two files alone. A calculation change without
corresponding Formula.md/Assumptions.md updates is incomplete — say so
explicitly in the Engineering Change Report if any item could not be
updated.

**UI-only changes** (styling, layout, navigation, and other
non-engineering changes) require only a concise implementation summary.
Canvas/data-model fixes follow the UI rule unless they touch engineering
data semantics (ports, connections, circuits, JSON), in which case state
the data impact explicitly.

## 5. Engineering libraries

- **PsychroLib** — use for supported moist-air psychrometric calculations
  (dry/wet-bulb temperature, relative humidity, humidity ratio, dew point,
  enthalpy, specific volume).
- **CoolProp** — primary thermophysical property source for supported
  fluids (water, ethylene/propylene glycol mixtures, supported brines,
  refrigerants, other heat-transfer fluids). Account for fluid identity,
  mixture composition, concentration basis, operating temperature and
  pressure, and property validity/supported ranges. CoolProp provides
  properties, not complete HVAC equipment models; ECF implements and
  validates its own engineering equations.
- **OpenModelica / Modelica Buildings Library** — future advanced dynamic
  simulation integration (HVAC and control-system behavior). Evaluate
  integration requirements before adopting models; do **not** make
  OpenModelica mandatory for the initial browser application.

None of these are integrated today (verified in source). Integrating one
means stating units, property bases, and ranges, and validating against
independent values under §4.

## 6. Engineering model architecture

### Principles

The engineering model must remain independent of the visual canvas. Each
engineering component should carry appropriate identity, component type,
properties, inputs, outputs, units, constraints, dependencies, calculation
behavior, and connection definitions. Connections represent meaningful
engineering relationships (typed by what they carry — fluid, air, heat,
signal), never just drawn lines. Support an extensible number of
components rather than hardcoded equipment counts. The dependency graph
determines which calculations update when inputs change; avoid unnecessary
recalculation of unrelated components. Property calculations, equipment
models, and network calculations stay logically separated. Fluid circuits,
typed quantities, the dependency graph, automatic recalculation, and live
engineering values are Phase 1–2 work (§11) built on the existing graph.

### Current verified model (preserve this)

No build step, no dependencies: plain HTML/CSS/JS. Scripts are ES5-style
IIFE modules exposing `window.PID_*` globals and also `module.exports`
for Node tests. Match the surrounding style in each file.

| File | Role | Layer |
| --- | --- | --- |
| `index.html` | App shell markup; script load order matters (symbols → generated collections → routing → editor → calc → app) | Visual/shell |
| `js/app.js` | Shell only: palette, toolbar, inspector, menus, file I/O, keyboard. Instantiates `PID_EDITOR` with `onChange/onSelect/onStatus` callbacks | Visual/shell |
| `js/editor.js` | Canvas + model: `elements[]`, `connections[]`, `texts[]`, `dimensions[]`, selection, view, undo/redo, render, `toJSON/loadJSON`, SVG export. Needs a real `<svg>` element | Visual + domain graph |
| `js/symbols.js` | 60 curated symbol definitions `{id,name,category,tagPrefix,w,h,standard,desc,ports[{id,x,y,dir}],svg}` (`svg` is a markup string) | Visual/domain |
| `js/legacy-symbols.js`, `js/equinor-symbols.js`, `js/iso10628-symbols.js` | Generated imports pushed into `PID_SYMBOLS.SYMBOLS` (87 + 55 + 295 = 497 total). **Do not hand-edit** — regenerate via `tools/convert_*.py` | Visual/domain |
| `js/routing.js` | Pure, DOM-free: `portWorld`, `routePoints`, `routePointsAtAngle`, `pointsToPath`. Route geometry is derived from endpoints + stored overrides (`angle`, `routeOffset`, `routeShiftX/Y`), never stored as points | Visual (presentation geometry) |
| `js/calc.js` | Pure, DOM-free `PID_CALC`: `pipeVelocity`, `reynolds`, `orificeDp`, `frictionFactor` (Haaland), `pipePressureDrop` (Darcy–Weisbach + minorK) | Calculation |
| `js/fluids.js` | Pure `PID_FLUIDS`: water saturated-liquid property table (interpolated); glycol/brine/refrigerant explicitly unsupported until CoolProp (Phase 1) — never substitute water values | Calculation/Properties |
| `js/sim.js` | Pure `PID_SIM`: single-circuit parametric pipe hydraulics over drawing connections (route length × scale, DN diameter, explicit skips/warnings) plus per-component results via `computeSystem`. Live-sim *demonstrator* — not the network solver | Calculation/Simulation |
| `js/equipment.js` | Pure `PID_EQUIPMENT`: engineering component types with rated/default data (chiller, pumps, cooling tower, FCU/AHU/ACU, heat exchanger, valves incl. K/Cv, strainer, accessories) auto-matched to symbols or assigned per element (`engType`/`eng`); K-factor, rated-Δp, Cv, orifice, and pump-curve evaluation | Domain/Calculation |
| `Formula.md` / `Assumptions.md` | Living registers of every formula and assumption/default used in calculations — **must be updated in the same commit as any calculation change** (§4) | Reference (mandatory) |
| `tests/test-logic.js` | Headless Node tests for symbols/ports/routing/editor model. Run: `node tests/test-logic.js` | Tests |
| `docs/ecf-compatibility-audit.md` | Verified audit of the internal model (symbols, ports, routes, JSON fidelity, canvas separation). Read before touching the data model | Reference |

Model facts every agent must respect:

- Placed element: `{uid, symbolId, x, y, rotation, tag, label,
  labelOffsetX/Y, w, h, system?, ports?}`. `ports` present ⇒ per-instance
  override shadowing the library list (`portsFor`).
- Connection: `{id, fromEl, fromPort, toEl, toPort, label?, sizeDN?,
  system?, angle?, routeOffset?, routeShiftX/Y?, reversed?, arrowMode?,
  endX/endY?}`. Floating pipes have `toEl/toPort = null` — incomplete;
  future solvers must treat them as such, never as connected. Use
  `editor.connectionPoints(conn)` / `PID_ROUTING` for geometry; do not
  copy the render loop's derivation.
- Port IDs are unique per symbol, globally only as `(uid, portId)`.
  Curated IDs are semantic; imported IDs are largely positional
  (`port-1…`, `connector-N`, `n/s/e/w`). Do not build semantics on
  positional IDs without recording the mapping, and do not rename port IDs
  casually — saved files reference them.
- JSON: `version: 1`, `"app": "P-ID-Simplfied"`. `loadJSON` sanitises
  known fields (valid systems, route angles, DN format, font limits) and
  preserves non-modelled extension fields on elements/ports/connections/
  texts/dimensions. Engineering features store data as modelled or
  clearly-named extension fields and must survive a round-trip test.
  Sequential IDs (`elN/cN/txtN/dimN`) resume past the highest loaded
  suffix; do not reintroduce length-based counter rebuilds.

## 7. Multi-fluid support

Never assume all circuits use water. Support multiple independent fluid
circuits in one project using CoolProp where applicable; different fluids
may coexist. Each circuit identifies fluid type, composition/concentration
and basis, operating temperature and pressure, and relevant properties.
Distinguish direct fluid connections, fluid mixing, and heat exchange
between separate circuits; different fluids must not be directly mixed
without an explicitly modeled, physically valid mixing arrangement. Heat
exchangers allow thermal interaction between independent circuits without
mixing fluids. Do not allow incompatible fluid connections to silently
produce calculations; report property failures, unsupported mixtures, and
invalid operating conditions explicitly (Non-negotiables 4–5).

## 8. Hydraulic network calculations (planned scope)

The future hydraulic solver should eventually support Darcy–Weisbach
friction losses, minor/fitting loss coefficients, Reynolds number, friction
factor, pipe flow calculations, junction mass conservation, loop pressure
balance, pump curves, system curves, series and parallel pumps, valve
pressure losses, equipment pressure drops, and differential pressures. It
must identify invalid network conditions and convergence failures
explicitly — never silently substitute arbitrary values for an unsolvable
network. None of this exists today beyond the `PID_CALC` helpers (§6).

## 9. Thermal and air-side calculations (planned scope)

Support interconnected air-side and fluid-side engineering calculations:
AHU cooling coils, heating coils, air/water energy balances, sensible and
latent cooling, fluid-flow requirements, entering/leaving conditions, and
heat-exchanger performance — plus equipment such as chillers, FCUs, and
cooling towers, and distribution networks (chilled/hot/glycol piping,
refrigerant circuits where modeled, supply/return/exhaust/fresh-air ducts).
Keep property calculations, equipment models, and network calculations
logically separated (§6). Diagnostics should identify insufficient
capacity, excessive losses/velocity, insufficient pump head, uneven flow
distribution, operating-limit violations, unmet loads, and convergence
failures.

## 10. Application platform and technology direction

ECF is browser-first and responsive; the browser remains the primary
engineering workspace. The full workspace is optimized for desktop while
retaining useful editing, inspection, and calculation capabilities on
mobile. Support local project storage with progressive offline capability
and optional future synchronization. **Do not introduce unnecessary
backend services.**

**Conflict reconciled:** the project plans name React, TypeScript, React
Flow (or an appropriate 2D diagramming library), Web Workers, IndexedDB,
and optional PWA support as the *preferred technology direction* —
"technology choices may evolve when technically justified." Those are
future **evaluation candidates**, not the current stack (verified in
source: dependency-free HTML/CSS/JS, built-in SVG canvas, JSON file
storage; no React/TypeScript/React Flow/IndexedDB/Web Workers exist in
this repo) and adopting any of them must not violate Non-negotiables 1–2.
In particular, replacing the canvas with React Flow/another diagramming
library, or the JSON file model with database-only storage, is a material
architecture decision requiring explicit technical justification and a
preservation/migration story for existing drawings and workflows — ask the
user before undertaking it (§3). Incremental, compatible adoptions (e.g.
Web Workers for solver computation, IndexedDB *in addition to* portable
JSON) are preferred over wholesale replacement.

## 11. Development roadmap (directional)

Does not require completing all stages before building functional
software. Phase 0 largely exists in this repository; the uploaded plan's
Phase 0 items that are not yet done (responsive-shell polish, evolving the
drawing property editor into an engineering property editor) continue
inside it — it is not a restart.

- **Phase 0 — Browser/visual foundation (largely implemented).**
  Responsive application-shell direction, 2D engineering canvas, component
  placement, component property editor, basic connections — and, already
  beyond that baseline here: full routing/connections, dimensions,
  annotations, undo/redo, JSON save/load, import/export.
- **Phase 1 — Engineering properties.** PsychroLib integration, CoolProp
  integration, typed unit handling, fluid/circuit definitions, basic
  engineering calculations, engineering component properties.
- **Phase 2 — Connected systems.** Engineering component model (on the
  existing graph), typed connections, dependency graph, automatic
  recalculation, live engineering values; first equipment models built and
  validated incrementally as the connected model grows (cooling/heating
  coils, pumps, chillers, pipes/fittings, air-side).
- **Phase 3 — Network solver.** Pipe networks, hydraulic calculations,
  fitting losses, pump curves, flow distribution, pressure balancing,
  convergence/diagnostics.
- **Phase 4 — HVAC system simulation/solving.** Chiller models, AHU/coil
  models in complete systems, multiple equipment configurations,
  multi-fluid systems with thermal/hydraulic interaction, system
  diagnostics and performance evaluation.
- **Phase 5 — Dynamic simulation.** OpenModelica integration, Modelica
  Buildings Library, time-dependent system behavior, controls, load
  variation, energy simulation.

Operating modes follow this roadmap: **Edit** (exists as the drawing
editor; engineering configuration in Phases 1–2), **Solve** (Phases 3–4),
**Simulation** (Phase 5).

## 12. Working rules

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
- Keep new engineering code headless-testable in the `PID_ROUTING`/
  `PID_CALC` pattern (pure functions, `module.exports`, tests), and keep
  the drawing editor fully operable without the engineering layers.
- **Calculation changes ship with `Formula.md` + `Assumptions.md` updates**
  in the same commit (§4) — every new formula, assumption, and default
  engineering value (rated data, K factors, thresholds) listed there for
  user verification.
- When a task is documentation-only, restrict edits to documentation
  files and say so in the report.

## 13. Final development principle

Do not overcomplicate development. Do not spend excessive time preparing
frameworks, documents, and abstractions before producing functional
features. Build incrementally, demonstrate progress, validate engineering,
and improve the application. Every engineering change must be transparent
enough for the user to independently review. The priority is building a
functional HVAC engineering simulator — not building bureaucracy around
its development.
