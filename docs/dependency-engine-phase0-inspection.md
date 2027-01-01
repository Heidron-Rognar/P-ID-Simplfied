# Phase 0 — Repository inspection for the Universal Dependency Engine

Date: 2026-12-30 · Branch: `arena/8ee6f05c-p-id-simplfied` · Base:
`main` merge `4857032` + plan upload `022c9fb`
Governing plan: [`DEPENDENCY_ENGINE_PLAN.md`](../DEPENDENCY_ENGINE_PLAN.md) ·
Property classification map: [`Research.md`](../Research.md)
Method: source inspection of all `js/` modules, `index.html`,
`tests/test-logic.js`, and the registers — plus headless probes
(`node`, same style as the test suite). **Phase 0 changes no code**;
this document records what exists, what can be reused, where the
integration boundaries are, and what is proposed next.

## Verdict in one line

The repo already has the right seams for the dependency engine:
DOM-free calculation modules (`PID_CALC`, `PID_FLUIDS`,
`PID_EQUIPMENT`, `PID_SIM`), a canvas/model component (`PID_EDITOR`)
that the shell drives through callbacks, per-instance engineering
data (`el.eng`) that survives save/load, and a property classification
contract (`Research.md`). What's missing is exactly the plan's core:
a property registry with classifications/statuses, a property-level
dependency graph, change propagation with staleness, a calculation
scheduler, and trace records. Today recalculation is
**recompute-everything on every edit** while the sim is on — correct
results, but no notion of *which* properties a change affects.

---

## 1. Repository architecture as-is

Plain HTML/CSS/JS, no build step, no dependencies. Script load order
in `index.html` (lines 146–157): symbol libraries → `routing.js` →
`editor.js` → `calc.js` → `fluids.js` → `equipment.js` → `sim.js` →
`deps.js` (added by Phase 1) → `app.js`. Logic modules expose `window.PID_*` and `module.exports`;
`sim.js` also `require()`s `calc.js`/`fluids.js` when loaded headless.

| Module | Responsibility today | DOM-free? |
| --- | --- | --- |
| `js/symbols.js` (+ `legacy-`, `equinor-`, `iso10628-symbols.js`, generated) | Symbol library: 500 symbols, 1,571 ports. Normalized def `{id, name, category, tagPrefix, standard, desc, w, h, ports[], svg}` (generated collections add provenance fields: `sourceId/sourceRepository/sourceBlob/scopeSvgIds`, `reg/isoGroup/sourceCommit`) | ✅ |
| `js/routing.js` (`PID_ROUTING`) | Route geometry: `portWorld`, `routePoints`, `routePointsAtAngle`, `pointsToPath` — polylines are **derived**, never stored | ✅ |
| `js/editor.js` (`PID_EDITOR`, ~1,760 lines) | Canvas **and** model in one component: elements/connections/texts/dimensions arrays, render, drag tools, port editing, undo snapshots, `toJSON`/`loadJSON`, exports | ❌ (owns the SVG) |
| `js/calc.js` (`PID_CALC`) | Pure pipe helpers: velocity, Reynolds, Haaland friction, Darcy–Weisbach (`pipePressureDrop`) | ✅ |
| `js/fluids.js` (`PID_FLUIDS`) | Water saturated-liquid table 0–100 °C, linear interpolation; glycol supported via Melinder correlations as the rank-100 'tables' fallback backend (A8); brine/refrigerant pending the Phase 5 CoolProp integration (A49). `properties()` returns `{ok, …}` or `{ok:false, error}` | ✅ |
| `js/equipment.js` (`PID_EQUIPMENT`) | 20 component types with fields/defaults; per-instance merge (`valuesFor`); component evaluation (`evaluateComponent`); pump-curve sources + depiction rules | ✅ |
| `js/sim.js` (`PID_SIM`, ~900 lines) | Single-circuit hydraulics: `computeConnections`, `evaluateAtFlow`, `detectTopology` (series/theta patterns), `computeSystem` (manual flow + operating-point solve by bisection) | ✅ |
| `js/app.js` (~760 lines) | Browser shell only: palette, toolbar, inspector, sim bar, file I/O. Builds plain DTOs from editor state, calls `PID_SIM`, renders readouts | ❌ (shell) |
| `tests/test-logic.js` | Headless suite (274 checks incl. §10a–§10m, §11; count history in the addenda): symbols, routing, editor model, calc/fluids/sim/equipment behaviour, dependency-engine registry | ✅ |

Separation verdict: the plan's layering (canvas / registry / graph /
propagation / scheduler / calculation modules / inspector) maps
cleanly onto editor / *(new engine)* / equipment+calc+fluids+sim /
app inspector. The one impurity: `editor.js` fuses canvas and model,
and `app.js` reaches into editor privates for tool modes
(`editor._placement` etc.). The engine must not deepen that coupling —
it talks to the model through the same DTO style `app.js` already
uses (§6).

## 2. Existing node, port, and connection structures

**Placed element** (`addElement`, `js/editor.js:371`):
`{uid:'elN', symbolId, x, y, rotation, tag, label, labelOffsetX/Y, w, h}`
plus optional `system` (a `SYSTEMS`-registry id — validated on
load/set: process/steam/cooling-water/instrument-air/fuel-gas/
electrical/drain),
optional `ports` (per-instance shadow of the library ports, created
lazily by `_editablePorts`), and extension fields (§4) — including
`engType` and `eng` (§3).

**Port**: `{id, x, y, dir}` (`dir` ∈ N/E/S/W), local symbol-box
coordinates. IDs are unique per symbol: curated symbols use semantic
IDs (`in`, `out`, `suction`, `discharge`, chiller `refrig-in/out`),
imported ones mostly positional (`port-1`, `connector-2`). Users can
add (`custom-N`), move (drag or exact X/Y), re-direction, and delete
unused connectors per placed element (`addPort`/`updatePort`/
`removePort`). **No label/role/setpoint field exists on ports yet** —
the future CHWS/CHWR port-properties work hooks in here.

**Connection**: `{id:'cN', fromEl, fromPort, toEl, toPort}` where
`toEl` may be `null` (floating end with `endX/endY`), plus optional
`label`, `sizeDN` (e.g. `'DN50'`), `system`, route overrides
(`angle`, `routeOffset`, `routeShiftX/Y`), `reversed`, `arrowMode`.
Endpoints are logical references; the drawn polyline is re-derived
on demand via `editor.connectionPoints(conn)` → `PID_ROUTING`.

**Element graph**: derived, not stored. `PID_SIM.detectTopology`
builds the undirected element graph from completed connections
(ports matter for pump orientation and tee through-path K selection) and classifies series /
theta patterns, failing explicitly otherwise (Formula.md F16).

## 3. Existing property structures

**Component templates** (`PID_EQUIPMENT.TYPES`, 20 types):
`{id, label, kind, matchSymbols[]/matchName, fields:[{key,label,unit}], defaults:{key:value}}`.
Kinds: `rated-dp`, `k-factor`, `control-valve`, `orifice`,
`pump-curve`, `pump-pd`. This is already a seed property-template
system — fields carry key/label/unit; defaults carry the typical
starting values.

**Per-instance values**: `el.engType` (`'none'` opts out; absent =
auto-match by symbol) and `el.eng` (per-key overrides; assigning a type explicitly in
the inspector seeds `el.eng` with the full type defaults).
`valuesFor(el)`
merges type defaults with finite numeric overrides for keys present
in the type's defaults; pump-centrifugal
adds `curveSource` (`parametric|points|none`), `pumpCurvePoints`
(`[{qM3h,hM}]`, sanitised, never extrapolated), `curveLabel`
(provenance text). Inspector edits write through `el.eng[key]`
(`js/app.js` eng-field handlers), accepting finite numbers only.

**Validation today is scattered but real**: inspector rejects
non-finite numbers; `evaluateComponent` guards every kind (rated
flow > 0, β ∈ (0,1), η ∈ (0,1], Cv > 0, K ≥ 0, pump-curve problem
strings); `cleanPumpCurvePoints` rejects ambiguous duplicates (same flow,
different heads) and de-duplicates identical points.
There are no declared per-property ranges/units-checks in a registry
sense, and no classification or status stored anywhere.

**Scenario inputs live in the DOM, not the model**: fluid, bulk
temperature, manual flow, roughness class, bend K, sim mode are read
from sim-bar controls on every refresh (`refreshLiveSim`,
`js/app.js:212`). They are not in the saved JSON. Moving them into a
modelled scenario object is a Phase 4 decision (§7), not a Phase 0
change.

**Derived results are ephemeral**: `computeSystem` returns
`pipe.results[]` (v/Re/f/Δp per connection), `components[]`
(per-element Δp/head/power, or `{skipped, skipReason}`), `totals`,
`operatingPoint`. The shell keeps only the last result
(`lastSystem`) to paint the readout and the inspector "Live:" text.
Nothing derived is persisted, and nothing carries a status beyond
the ad-hoc `skipped` flag and warning strings.

## 4. State management and recalculation today

- **Single source of truth**: the `Editor` instance's arrays
  (`elements`, `connections`, `texts`, `dimensions`) plus counters.
  `app.js` holds only presentation state (theme in `localStorage`,
  sim animation offsets, `lastSystem`).
- **Undo**: full-model JSON snapshot strings (`_snapshot`, cap 60)
  pushed by editor mutators before each editor-side mutation;
  restore re-renders and fires `onChange`/`onSelect`. Shell-side
  edits in `app.js` (inspector eng/tag/label fields, arrow-key
  nudges) mutate elements directly with no snapshot, so undo does
  not cover them. Snapshots include extension fields (`eng`,
  custom ports) because they serialize the live objects.
- **Persistence**: `toJSON()`/`loadJSON()`. Known fields are
  sanitised through whitelist handling; unknown/extension fields are
  preserved verbatim by `copyUnknownFields` (prototype-polluting keys
  excluded). ID counters resume past the highest loaded suffix.
  New modelled fields must join the sanitised set + get a test
  (AGENTS.md rule).
- **Change notification**: editor callbacks `onChange`/`onSelect`/
  `onStatus`. `onChange → updateStatus → refreshLiveSim()` (§3)
  recomputes the **whole** system; engineering edits in the
  inspector also call `refreshLiveSim()` directly. There is no
  granularity, no dirty/stale marking, and no preservation of
  unaffected results — because everything is recomputed, nothing can
  *display* stale while sim is on. The failure mode `Research.md`
  warns about is different: inputs that are stored but wired to
  nothing (capacities, COP, airflows…) silently affect nothing.
- **Observed wart**: `duplicate()` copies rotation/tag/label/
  labelOffsets/system/ports but **not** `engType`/`eng` — a duplicated pump falls back
  to type defaults. Documented here so the Phase 4 sync design
  mirrors the real model (or the user decides to fix it then).

## 5. Gap analysis against the plan's five subsystems

| Plan subsystem | Exists today | Gap |
| --- | --- | --- |
| 3.1 Property Registry | Templates (`TYPES` fields/defaults/units); per-instance sparse overrides; finite-number admission | No property **instances** with classification (Input/Derived/Reference/Constant), status, validation metadata, or source refs. Defaults are not classified (Research.md: editable defaults = User Input, never Constant) |
| 3.2 Dependency Graph | Element-level topology detection in `sim.js`; dependencies implicit in code (`evaluateAtFlow` adjacency, `valuesFor` merging) | No property-level graph, no upstream/downstream traversal, no cycle detection, no calculation ordering |
| 3.3 Change Propagation | Full recompute on change while sim is on | No invalidation: affected-only marking, unaffected preservation, stale status, recalculated-but-unchanged distinction |
| 3.4 Calculation Scheduler | Monolithic `computeSystem` (manual evaluate → topology detect → nested bisection → final evaluate) | No registered calculations (declared inputs/outputs), no ordering, no per-calculation error isolation. The coupled operating-point solve must register as a multi-output calculation block, not be faked into a DAG |
| 3.5 Validation & Traceability | Formula/Assumption registers (F1–F18, A1–A35); `skipReason`/warning strings; `{ok:false,error}` fluid shape | No trace records (calculation id, input values used, outputs, units, status, errors) attached to results; user cannot yet ask "how was this number obtained?" per property |

Classification mapping (`Research.md` → plan §2): User Input →
**Primary Input**; Affected → **Derived**; code/table constants →
**Constant**; **Reference** is new — the natural first citizens are
fluid-property lookups (`PID_FLUIDS.properties`, later CoolProp):
values retrieved from a property library, exactly the plan's wording.

## 6. Integration boundaries (proposed, not built)

1. **New DOM-free core module** `js/deps.js` → `window.PID_DEPS` +
   `module.exports`, loaded in `index.html` before `app.js` with the
   usual `?v=` cache bump. No DOM, no SVG, no knowledge of symbols or
   HVAC (plan §9). Subsystems inside one module file as separate
   internal sections (registry / graph / propagation / scheduler /
   trace), mirroring the plan's five parts.
2. **API shape (Phases 1–3)** — plain functions over a registry
   object, styled after `PID_EQUIPMENT`/`PID_FLUIDS`:
   `registerProperty(def)`, `getProperty(id)`, `setValue(id, value, source)`,
   `addDependency(from, to)`, `downstreamOf(id)`, `topologicalOrder()`,
   `findCycles()`, `registerCalculation({id, inputs, outputs, fn, formulaRef, assumptionsRef})`,
   `run(changedIds)` → `{trace:[…]}`, `statusOf(id)` (as built in
  Phase 1: a `createRegistry()` factory whose instances expose
  `registerProperty`/`getProperty`/`setValue(id, value)`/… — see
  Addendum).
   Statuses use the plan's enum: Valid / Stale / Missing /
   Calculating / Error / Not Applicable.
3. **Property identity**: template vs instance, both stable across
   save/load. Instances are addressed as
   `` `<ownerUid>.<key>` `` for element-owned properties (uids are
   persisted), `` `<connId>.<key>` `` for pipe-owned ones,
   `scenario.<key>` for §3's scenario inputs, and bare dotted IDs
   (`chiller.evaporator.delta_t`, plan §4 style) for templates and
   the generic demonstration graph. Port IDs are **not** baked into
   property IDs (imported-symbol port IDs are positional).
4. **Source of truth stays split deliberately**: the editor model
   remains truth for canvas/topology; `el.eng` remains the backing
   store for equipment Primary Inputs; derived values live only in
   the registry (ephemeral; `Missing` after load until the first
   run). An adapter in `app.js` (Phase 4) syncs model ⇄ registry:
   element/eng edits → `setValue`; scheduler outputs → the DTOs
   `refreshLiveSim`/inspector already consume. The engine never
   renders and the canvas never calculates.
5. **Undo/load**: after `_restore`/`loadJSON`, the adapter re-syncs
   from the model and marks derived `Stale`/`Missing` — snapshots
   are model JSON strings, so registry state must not be smuggled
   into them.
6. **Solver boundary**: `PID_SIM.computeSystem` keeps its internals
   (bisection is iteration *inside* one calculation). Phase 4/5
   registers it as one calculation with declared inputs (fluid
   state, flows, eng values, topology DTO) and outputs (per-pipe
   results, component results, operating point). Finer-grained
   registration (e.g. `evaluateComponent` per element) is possible
   later; the plan explicitly does not require iterative solvers in
   the first implementation.

## 7. Proposed changes by phase (refined against this codebase)

- **Phase 1 — Registry** (standalone `js/deps.js`): register/get/set/
  validate properties with classification, unit, status, defaults;
  generic demo properties only in tests. No app wiring.
- **Phase 2 — Graph**: dependency edges, upstream/downstream
  traversal, topological order, cycle detection; tests for diamond
  and independent-branch graphs.
- **Phase 3 — Scheduler + trace**: registered calculations executed
  in dependency order; the plan §8 A→E demonstration graph
  (A=10,B=5 → C=25,D=50,E=47 after A:=20) as the acceptance test,
  plus the plan's extra cases (missing dep, invalid value/unit,
  cycle, simultaneous changes, calculation error,
  recalculated-but-unchanged). Trace records per run.
- **Phase 4 — App integration**: adapter sync (§6.4); inspector
  shows registry status next to today's "Live:" text (the eng-editor
  section is the natural host — it is already field-driven from
  `TYPES.fields`); `el.eng` edits route through `setValue` so
  staleness is real. Decide then: move sim-bar scenario inputs into
  a modelled `scenario` object (new sanitised `loadJSON` field +
  test) or keep them DOM-side as external Primary Inputs.
- **Phase 5 — Engineering modules** (one at a time, each with
  Formula/Assumptions/Research entries + anti-stale tests):
  fluid properties as Reference provider first, then equipment
  kinds as registered calculations wrapping today's
  `evaluateComponent`, then the thermal chain per `Research.md` §11.

Explicit non-goals for the foundation: no topology-solver rewrite,
no HVAC formulas inside the engine, no JSON format change before
Phase 4, no canvas changes beyond status display in Phase 4.

## 8. Reusable components inventory

| Existing piece | Reuse in the engine programme |
| --- | --- |
| `PID_EQUIPMENT.TYPES` (fields/defaults/units, `valuesFor` merge) | Seed templates for Phase 1/5 property registration; classification defaults per `Research.md` |
| `PID_EQUIPMENT.evaluateComponent` + curve sanitizers | First registered calculations (Phase 5 wrapper); validation idioms (`pumpCurveProblem` strings → Error statuses) |
| `PID_CALC` pure functions | Calculation-module examples; already DOM-free, unit-explicit |
| `PID_FLUIDS.properties` `{ok/error}` shape | Reference-provider pattern; maps to Reference classification |
| `PID_SIM` DTOs (`items`, `elements`, `params`) + result objects | Phase 4 adapter contract — already plain data, no DOM |
| `Editor.portsFor/getElement/connectionPoints`, `SYSTEMS` registry | Owner/endpoint addressing for instances; registry-validation pattern to mirror |
| `copyUnknownFields` + sanitised `loadJSON` | Persistence path for any future modelled state (with tests) |
| Inspector eng-editor (field-driven UI) | Host for status display; proof that template-driven property UI works |
| `tests/test-logic.js` harness | New engine sections slot in as numbered sections with `ok()` |
| `Formula.md` / `Assumptions.md` / `Research.md` | Documentation layer the trace records will reference (formulaRef/assumptionsRef) |

## 9. Risks and open questions

1. **Dual source of truth** (`el.eng` vs registry values): mitigate
   by the one-way sync rule in §6.4 — registry writes (`setValue`
   for inputs, `setCalculatedValue` for derived) are the only write
   paths after Phase 4; `el.eng` becomes its
   backing store, never edited behind the engine's back.
2. **Undo/restore, duplicate, and shell-side edits** mutate the
   model outside normal edit handlers. Since the 2026-12-31 audit
   round, `app.js` inspector and arrow-key edits checkpoint via
   `editor.pushUndo()` before mutating, and `duplicate()` carries
   `engType`/`eng`. Remaining Phase 4 hook: undo/restore replace
   the model from JSON snapshots, so registry sync must hook
   restore (including `clear()` on drawing load — element ids
   repeat across drawings) rather than replay individual edits.
3. **Scenario inputs are DOM state** (§3): they cannot be
   registered properties until the Phase 4 decision; until then the
   scheduler's fluid/manual-flow inputs are supplied by the adapter
   per run.
4. **Coupled solvers vs DAG ordering**: operating-point bisection
   is a fixed-point search, not a DAG node. Registering at
   calculation-block granularity (§6.6) avoids fake dependencies;
   per-property granularity inside the parallel-section solve is a
   later refinement, if ever.
5. **Performance**: full recompute is fine at current drawing sizes;
   incremental scheduling is an architectural requirement (plan),
   not a performance rescue — tests should assert *which* properties
   recalculate, using trace records, not wall-clock.
6. **Open naming decision**: `js/deps.js`/`PID_DEPS` (short, matches
   `calc`/`fluids`/`sim`) vs `js/dependency-engine.js`/`PID_DEPS`.
   Recommendation: `js/deps.js`, with the plan's subsystem names as
   section headers inside. (Resolved in Phase 1: `js/deps.js` —
   see Addendum.)

---

## 10. Engineering transparency report (plan §10)

1. **Files created**: `docs/dependency-engine-phase0-inspection.md`
   (this document). **Modified**: `README.md` (index line only).
2. **Architecture changes**: none — inspection only. Proposed
   boundaries in §6–§7 are recommendations for approval at the
   Phase 1 gate, not implemented decisions.
3. **Data structures introduced**: none in code. Existing structures
   documented in §2–§3 with file/function references.
4. **Algorithms implemented**: none.
5. **Formulas introduced**: none.
6. **Assumptions introduced**: no engineering assumptions or
   defaults. Architectural proposals (§6–§9) are labelled as such;
   `Formula.md`/`Assumptions.md` correctly unchanged.
7. **Tests performed**: `node tests/test-logic.js` before and after;
   headless counts (500 symbols / 1,571 ports / 20 equipment types;
   chiller ports `in/out/refrig-in/refrig-out`).
8. **Test results**: ✅ 128 passed, 0 failed (unchanged — docs-only).
9. **Known limitations**: findings are from source inspection at
   commit `022c9fb`; line references may drift. The `duplicate()`
   `eng`-loss wart (§4) and DOM-resident scenario inputs (§3) are
   documented, not fixed, in Phase 0.

---

## Addendum — Phase 1 gate review and implementation (2026-12-30)

Before coding Phase 1, the §6–§7 proposals were re-reviewed against
`DEPENDENCY_ENGINE_PLAN.md` and repo idioms. Seven modifications were
adopted and built in (`js/deps.js`, Phase 1):

1. **Error style**: mutations return `{ok:true,…}` / `{ok:false,error}`
   (repo idiom, cf. `PID_FLUIDS.properties`) instead of throwing.
2. **Registry factory**: `PID_DEPS.createRegistry()` returns an
   independent registry (tests, and later one per drawing) rather
   than a module singleton.
3. **Plan §4 spelling**: registration accepts `depends_on` /
   `calculation_id`, stored canonically as `dependsOn`/`calculationId`.
4. **Opaque IDs**: the core validates non-empty unique strings
   (prototype-polluting ids rejected) but hardcodes no uid scheme —
   instance namespacing is the Phase 4 adapter's decision (§6.3).
5. **Constants immutable**: `setValue` on a `constant` is rejected;
   constants are fixed at registration (plan §2).
6. **Initial status**: a derived property without a value/default
   starts `missing`; `stale` is reserved for invalidation of a
   previously valid value (Phase 2/3) and is never assigned
   automatically at registration (an explicit caller-supplied
   initial status is accepted as given).
7. **Self-dependency rejected** at registration; dependency
   *existence* is not enforced until the Phase 2 graph.

The §9 naming question is resolved: `js/deps.js` (`PID_DEPS`).
Phase 1 implements the registry only — register/get/set/validate/
reset/unregister/list, classifications, units, constraints
(min/max/enum), statuses, `dependsOn` metadata. No graph traversal,
no scheduler, no app wiring and no HVAC logic (plan §9). Tests:
Section 10 of `tests/test-logic.js` (22 checks; suite 128 → 150).
No engineering formulas or defaults were introduced, so
`Formula.md`/`Assumptions.md` are unchanged; `Research.md`
classifications are unchanged (the registry now enforces them in
code). Next: Phase 2 (dependency graph).

**Phase 1 double-check (2026-12-30):** an audit pass with headless
edge-case probes found five defects, all fixed in `js/deps.js` with
regression checks (test-logic Section 10b): `resetValue` on a
constant without a default destroyed its value (now rejected);
explicit `undefined` values were accepted for `any`-typed
properties (now rejected everywhere); explicit status `valid`
without a value/default was accepted (now rejected); an empty
`enum` constraint registered an unusable property (now rejected);
and non-string `assumptions` metadata was silently dropped (now
cloned like `references`). Verified clean in the same pass:
falsy-value round-trips (0/false/''), NaN/Infinity rejection,
prototype-pollution safety, registration ordering,
register-side copy isolation (get-side field leaks were found
later, in the triple-check), and registry independence.
Suite: 150 → 156 passed.

**Phase 1 triple-check (2026-12-30):** a third, adversarial pass
(focused on aliasing/copy-isolation, which the double-check's
register-side test had missed) found four more leaks, all fixed
with Section 10c regression checks: `getProperty` returned the
stored `assumptions`, `ownerId`, and `calculationId` by reference
(mutating a returned copy corrupted the registry — all now cloned
in `copyOf`); enum constraint entries were shallow-copied at
registration (caller mutation rewrote constraints — now deep
cloned); and circular object values were accepted and stored by
reference (clone fallback) — now rejected as non-plain data.
Verified clean this pass: nested `getValue` deep copies, detached
method calls, and non-string id lookups. Accepted limitation:
top-level function/bigint values under dataType `any` pass through
by reference — outside the engineering-data domain (Phase 3+
calculations produce numbers/strings/arrays). Suite: 156 → 165
passed.

**Phase 0 audit (2026-12-30):** every factual claim in §1–§5 and
the addenda was re-verified against the sources (counts re-run
headlessly, line citations grepped, plan §8 demo numbers and
Research.md classifications re-checked). Corrections applied:
script-load lines now 146–157 including Phase 1's `deps.js`; the
tests-row count updated (history in the addenda); the normalized
symbol definition now lists the generated collections' provenance
fields (`sourceId/sourceRepository/sourceBlob/scopeSvgIds`,
`reg/isoGroup/sourceCommit`); the element-graph note now records
that ports also select tee through-path K (F17), not only pump
orientation; `valuesFor` override scope narrowed to keys present
in the type defaults; the `duplicate()` wart now lists label
offsets among copied fields; §5/3.3 gained its "while sim is on"
qualifier; §6.2 notes the as-built Phase 1 factory shape; §9.6 is
annotated resolved; Addendum item 6 no longer claims `stale` can
never be initial (explicit caller-supplied status is accepted —
locked by a Section 10d test, which also locks the registration-
ordering claim); and the double-check note's copy-isolation claim
is narrowed to register-side (get-side leaks were the triple-check
findings). Verified unchanged: 500 symbols / 1,571 ports / 35
zero-port symbols; 20 equipment types / 6 kinds; `editor.js:371`,
`app.js:212`; F1–F17 and A1–A33 registers; SYSTEMS ids; chiller
ports; positional port-id examples; `computeSystem` evaluation
order; plan §8 demo arithmetic; suite-count history
(128 → 150 → 156 → 165 → 167 with §10d).

**Phase 0 triple-check (2026-12-30):** a third pass over the
inspection, probing claims the audit had not stressed. Confirmed
accurate: connector dragging really is implemented (`port-move`
drag in port-edit mode, §2); all 20 equipment types carry the
documented `{id,label,kind,matchSymbols,fields,defaults}` shape
with `{key,label,unit}` fields (§3); `operatingPoint` is present
in every `computeSystem` return shape (§3); pump-curve duplicate
handling matches §3 (identical points de-duplicated, same-flow/
different-head rejected — now stated explicitly); fluid list
(water supported; both glycols, brine, refrigerant unsupported)
matches §1; `computeSystem` order (manual evaluate → topology →
solve → final evaluate) matches §5/3.4. Corrections: the §4 undo
claim is scoped — editor mutators snapshot (22 `_pushUndo` sites,
all in `editor.js`), but shell-side edits in `app.js` (inspector
eng/tag/label writes, arrow-key nudges; zero `_pushUndo` in the
shell) mutate directly, so undo does not cover them (§9.2
extended to match — Phase 4 sync must hook shell edits too);
`system` validation is scoped to load/set (`addElement` extras
are unchecked); `el.eng` overrides are per-key, with explicit
type assignment seeding the full defaults (§3). Probe-only
registry behaviours are now test-locked (§10e: register-side
deep clone, `false`/`''` round-trips). Suite: 167 → 171 passed.

**Phase 1 brutally-honest audit (2026-12-30):** probes into unstressed corners found a silent-corruption class: nested NaN stored as null, nested undefined/function members silently dropped, Date objects stored as ISO strings — all consequences of JSON cloning without deep validation. Fixed in `js/deps.js`: deep plain-data validation in `valueProblem` (finite numbers, string/boolean/null, dense arrays, plain objects only; circular/non-plain/unsupported rejected at any depth — this supersedes the triple-check note's accepted limitation: top-level function/bigint under `any` are now rejected too); object enum entries now match by deep equality (previously a property could never satisfy its own enum at registration with an object initial value); constants can no longer be unregistered. Regression checks: test-logic Section 10f. Still-open debts, stated plainly: `unit` is an unvalidated label string (no unit system or conversion — the plan's invalid-units test needs expected-unit metadata, a Phase 3 design point); statuses have no transition rules (any-to-any allowed until the Phase 3 scheduler polices them); derived properties accept direct `setValue` until calculations are registered (Phase 3) — classification enforcement is honor-system in Phase 1; the API is pull-only (no change events — Phase 2/3 propagation design); every read deep-clones (fine at current scale, watch at Phase 4). Suite: 171 to 178 passed.


**Unit-system decision (2026-12-30):** metric primary, imperial secondary (Assumptions.md A34). The registry now validates each property's unit against a curated table (`PID_DEPS.UNITS`, incl. ASCII aliases and every unit string `PID_EQUIPMENT` already uses), rejects unknown units at registration, and derives `unitSystem` per property — closing the brutal-audit debt "unit is an unvalidated label" at the membership level (conversion/display switching remains Phase 3/5 work). Regression checks: test-logic Section 10g (6 checks). Suite: 178 to 184 passed.


**Remaining-debts fixes (2026-12-30):** the four Phase 1 debts from the brutally-honest audit are closed at registry level: (1) status transitions policed via `STATUS_TRANSITIONS` (same-status no-op; writes remain the legitimate path to `valid`); (2) derived write protection — direct `setValue` and registration seeding with values are rejected for derived properties, and `setCalculatedValue` is the privileged write path recording `lastCalculationId` provenance; (3) change events + propagation — `subscribe()` delivers register/value/calculated/status/reset/stale/unregister events synchronously (listener faults isolated), and value writes BFS-mark transitive derived dependents (via `dependsOn`) stale behind a visited set (graph ordering/cycle detection remain Phase 2, calculation execution Phase 3); (4) unit conversion — `convert()` via per-dimension base-unit factors (temperature affine) and per-property `getValueIn()` (Formula.md F18, Assumptions.md A35; UI display toggle remains Phase 4). Regression checks: test-logic Section 10h (12 checks; one legacy transition check updated). Suite: 184 to 196 passed.

**Brutal audit round 3 (2026-12-30):** probes aimed at the remaining-debts fixes themselves found five holes, all closed: `calculating -> valid` was reachable via `setStatus`, manufacturing `valid` on a value-less derived property (now denied — `valid` is reachable only through writes); `convert()` coerced numeric strings and even the empty string to 0 (now strict finite-number only); the exported tables (`UNITS`, `UNIT_FACTORS`, `STATUS_TRANSITIONS`, classification/status/unit-system arrays) were caller-mutable (now frozen); listeners shared one event object, so an early listener's mutation was visible to later ones (now a per-listener copy); and `getValueIn` did not expose the source status, so a stale value could convert silently (now returns `status`). Verified clean: propagation traverses correctly through a missing intermediate. Section 9.1 wording updated to name both write paths. Regression checks: test-logic Section 10i. Suite: 196 to 202 passed. Honest remaining limits unchanged: graph ordering/cycle reporting (Phase 2), calculation execution (Phase 3), UI unit toggle (Phase 4), and listener re-entrancy (a listener that writes on every event loops by its own design).

**External audit disposition (2026-12-31):** an external Phase 0/Phase 1 audit listed ~45 claims. Each was probed headlessly (`js/deps.js`, `js/equipment.js`, editor harness) before any fix; genuine defects were fixed with regression locks in test-logic §10j (33 checks; suite 202 → 235), and incorrect claims are corrected in this note. Registry propagation fixes in `js/deps.js`: state now settles before any listener runs — events dispatch through a FIFO queue with per-listener copies after the triggering operation (including stale propagation) completes, so a recalculation inside a value listener is no longer overwritten stale, writes inside listeners deliver in order ending on the newest value, unsubscribing mid-dispatch is honoured, and unsubscribe is token-based (double-unsubscribe cannot remove a twin subscription). Unregistering a dependency marks dependents stale, and re-registering the id does not resurrect them. `setStatus` to stale/error/not-applicable propagates downstream stale with a `statusReason` (also returned by `getValueIn`, which already carried `status`); `setCalculatedValue` refuses to mark valid while a dependency is unregistered; non-string ids (e.g. arrays) are rejected instead of coercing to a real id; identical-value writes are no-ops (`unchanged: true`, no stale wave); same-status `setStatus` emits nothing (no listener-loop fuel); constants must declare a value and cannot be moved by `setStatus`; stale requires a value to be stale about (one legacy transition test updated to the corrected semantics); `lastCalculationId` never survives a new value or reset silently. Validation: numeric bounds (min/max plus new gt/gte/lte/lt, so greater-than-zero is expressible) apply regardless of dataType `any`; misspelled constraint keys are rejected at registration; enum entries are plain-data-validated (NaN rejected) and object enums match key-order-independently; metadata fields (ownerId/calculationId/assumptions/references) are plain-data-validated and cloned — no NaN→null mangling, no live references. Listener faults are isolated and recorded in `registry.listenerErrors`. Units: `convertDelta` converts temperature differences without the affine offset (5 K Δ = 5 °C Δ = 9 °F Δ); overflow results are rejected instead of returning `Infinity` with `ok: true`; the audited HVAC units are registered (kg/s, kJ/kg, kJ/(kg·K), W/(m·K), kg/kg, rpm, Hz, kWh, TR, ft², …); cP corrected to metric; `registerUnit(symbol, {system, dimension, factorToBase})` lets engineering modules extend the tables at runtime (exports stay frozen snapshots, refreshed on registration; custom temperature units refused). Speed: a reverse-dependency index replaces the per-hop registry scan — an 8000-property chain now propagates in ~4 ms (was ~3.6 s). New registry APIs: `setDependencies(id, deps)` rewires the index, stales the value, and locks constants (the Phase 0 sketch's `addDependency` name was not adopted — dependencies are declared via `dependsOn` and changed via `setDependencies`, matching the Phase 1 declaration style); `clear()` empties the registry — Phase 4 drawing load must call it, because element ids (el1, …) repeat across drawings. Equipment/editor/app fixes: `valuesFor` ignores non-numeric `el.eng` overrides instead of coercing null/`''`/`'25'` to numbers (0/0/25); `loadJSON` now sanitises the modelled `eng`/`engType` fields (non-object/non-string dropped) while still preserving unknown extension fields; `duplicate()` carries `engType` and a deep-cloned `eng`; inspector and arrow-key edits in `app.js` checkpoint undo via `editor.pushUndo()` before mutating (this supersedes the §9-adjacent note above claiming shell edits cannot be undone). Docs: the Assumptions A34/A35 contradiction is resolved (conversion exists at registry level; the app display toggle remains Phase 4); inventory counts above are updated to the current suite (235 checks, F1–F18, A1–A35 — earlier addenda numbers stand as dated history); the standalone Phase 1 report in plan §10 format is `docs/dependency-engine-phase1-report.md`. Claims checked and found already-correct or by-design, unchanged: propagation traverses through a never-calculated intermediate while the intermediate itself correctly stays `missing` (it has no value to be stale about); `resetValue` on a property without a default returns it to `missing` — that is the documented meaning of reset-to-default, and provenance now clears explicitly; forward-referenced dependencies at registration remain permitted (existence is enforced where it matters — `setCalculatedValue` — full graph validation is Phase 2); a late calculation overwriting a stale flag is the Phase 3 scheduler's contract (re-check status/dependencies before writing), not registry behaviour; `getValue` stays a bare pull API, with status/reason carried by `getProperty`/`getValueIn`. Still open by design: the port-property id scheme (Phase 4 naming decision), graph ordering/cycle reporting (Phase 2), calculation execution (Phase 3), app wiring including `clear()` on load and the unit toggle (Phase 4). Suite: 202 → 235 passed.

**Phase 1 corrective round (2026-12-31):** a source-level external audit of the merged registry (findings F-01…F-14) was probed headlessly and dispositioned in `docs/dependency-engine-phase1-report.md` §10. Confirmed and fixed: F-01 prototype pollution through `registerUnit` dimension `__proto__` (real `Object.prototype` write; reserved/colliding names now rejected, null-prototype dimension maps); F-02 reverse-index loss on unregister→re-register (dependents list now retained — downstream silently staying `valid` was the worst defect); F-03 freshness enforcement in `setCalculatedValue` (dependencies must be `valid` or `not-applicable`); F-04/F-05 identical-calculated-write and reset idempotency; F-10 validator hardening (symbol keys, non-enumerables, accessors rejected without invocation, decorated arrays, circular `calculationId`); F-11 missing/default semantics (a default is an effective value); F-13 head-index BFS queue (wide-graph probe 613 ms → 170 ms); F-14 per-flush dispatch budget (10,000 events) with a recorded `dispatch-budget-exceeded` diagnostic — a listener writing on every event previously looped forever. Cosmetic: F-06 `rpm`/`rps` now metric. Policy: F-09 `getValueIn` gains `usable`. By-design/deferred: F-07/F-08 dimension semantics stay module responsibility (identifier/collision guards added); F-12 mandatory provenance lands with the Phase 3 scheduler (`null` states manual/unprovenanced honestly until then). Semantics recorded as Assumptions A36; Formula F18 amended for reserved unit names. Regression checks: test-logic §10k (17 checks; one §10i propagation-through-missing check rewritten to drive `missing` via `resetValue`, since calculated writes on missing dependencies now rightly reject). Suite: 235 → 252 passed. Phase 2/3/4 boundaries unchanged.

**Second gap audit (2026-12-31):** a hypothesis-style gap analysis (author had no code access) was probed item by item; detail in the Phase 1 report §11. Real fixes: `RESERVED_IDS` is now a null-prototype map — ids/symbols like `toString` were falsely rejected via prototype-chain lookup (no pollution path existed: `props`/`dependents`/visited were already null-prototype, `isKnownUnit` already own-key checked); `plainDataProblem` gained a 100-level depth limit after a 50,000-deep value threw `RangeError` out of `setValue` instead of returning `{ok:false}`; emptied reverse-index entries are cleaned up on unregister/rewire (retention itself verified zombie-safe: worst case is spurious `stale`, never false `valid`); `getProperty` exposes `valueSource` so default-backed inputs are distinguishable from explicit ones. Verified already-correct (now test-locked): NaN/±Infinity rejected, null-prototype objects accepted, `-0` stored as written (equality treats `-0` ≡ `0`), per-property units fixed at registration so identical-write checks cannot conflate units, rotational conversions exact (1 rps = 2π rad/s — now stated in Formula F18 and test-locked). No persistence exists to migrate or version (registry is ephemeral; `?v=` is script cache-busting) — Phase 3 provenance and any Phase 4 persistence schema are greenfield. Dispatch-budget contract clarified in Assumptions A36 (state is never partially mutated; only notifications drop, always with a diagnostic; consumers re-sync on breach). Regression checks: test-logic §10l (9 checks). Suite: 252 → 261 passed.

**Post-merge triple-check (2026-12-31):** after merging corrective round 2 (PR #29), an adversarial fuzz (~2,900 checks: garbage inputs incl. Symbols into every public API, 600 randomized ops against model invariants, copy-isolation attacks, listener chaos) found one real defect class: error messages concatenating unchecked ids/units threw `TypeError` for Symbol inputs across `convert`/`convertDelta`/`getValueIn`/`registerProperty`/`setValue`/`setStatus`/`resetValue`/`unregisterProperty`/`validateValue`. Fixed by `String(...)`-building those messages (identical output for strings); locked in test-logic §10m (2 checks). All invariants held (valid-derived freshness, constant immutability, copy isolation). Suite: 261 → 263 passed. Detail: Phase 1 report §12.

**Currency addendum (2027-01-01, docs tidy):** the dated addenda above
stand as history; three present-tense claims in them are now
superseded. (1) The fluids inventory row read "glycol/brine/
refrigerant explicitly unsupported" — corrected in place: glycol is
supported via Melinder tables (A8); brine/refrigerant await Phase 5's
imported CoolProp backend (A49). (2) "UI display toggle remains
Phase 4" / "conversion/display switching remains Phase 3/5 work" —
delivered: registry conversion since Phase 1, app toggle in Phase 4
slice 4 (A48/§77). (3) The 2026-12-31 "Still open by design" list
(port-property id scheme, graph ordering/cycles, calculation
execution, app wiring incl. `clear()` on load and the unit toggle)
is fully delivered: B0-7 scheme + `loadDrawing` clear in Phase 4
slice 1 (A44/§62), graph in Phase 2 (`js/graph.js`), scheduler in
Phase 3 (`js/scheduler.js`), Phase 4 complete through slice 4.
Phase 5 (CoolProp + PsychroLib imports, A49) and Phase 6
(OpenModelica importation, A50) are the open roadmap items now.