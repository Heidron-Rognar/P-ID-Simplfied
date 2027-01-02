# Assumptions.md — Engineering assumptions register

Living register of **every assumption behind the calculations** in this
repository, so the user can verify each one. Per `AGENTS.md` §4, this file
(with `Formula.md`) **must be updated in the same change** whenever
calculation code is added or modified. Items marked **VERIFY** are defaults
or typical values chosen by the agent that the user should confirm or
replace with project/vendor data.

---

## Global assumptions

- **A1 — Steady, incompressible, single-phase flow.** All simulator math
  assumes steady flow of a liquid with constant properties evaluated at the
  stated bulk temperature. No transients, compressibility, or two-phase
  effects are modelled.
- **A2 — One stated flow through every completed pipe.** The live-sim
  demonstrator applies the single UI flow setting to *every* completed
  connection (series interpretation) — **except** in a supported
  parallel section (F16/A29), where the stated total flow is split
  between branches by junction-head equality. Full nodal network
  balancing is implemented in the solver (`computeNetwork`, Stage C1b);
  the Live UI still routes through the pattern solver/shim until
  Stage C3. Floating (unterminated) pipes
  are skipped explicitly, never assumed connected.
- **A3 — Nominal diameter = internal diameter.** A pipe's DN tag (e.g.
  DN50) is treated as the bore diameter in F1–F4. Real schedule/wall
  thickness is not modelled. **VERIFY** if DN ≠ bore matters for a project.
- **A4 — Pipe length from drawing geometry.** Length = derived route
  polyline length × drawing scale (`scaleMmPerUnit` once a dimension has
  calibrated it; otherwise an explicit default of 10 mm/unit is used and
  flagged in the readout). Route geometry is presentation-derived
  (`js/routing.js`), so lengths follow the drawn path including stubs.
- **A5 — Alignment with Formula.md.** Where an assumption and a formula
  disagree, Formula.md states the implemented math and this file states
  the physical interpretation; flag any mismatch as a bug.

## Fluid properties

- **A6 — Water and EG/PG glycol–water liquids.** Water properties come from the saturated-liquid
  table (ASHRAE Fundamentals), linearly interpolated in temperature
  (Formula F5), valid 0–100 °C. Outside that range the simulator fails
  explicitly. EG/PG glycol–water uses Melinder correlations (A8) over
  the stated concentration, with concentration-dependent freezing
  limits; outside the supported range it likewise fails explicitly.
- **A7 — Pressure-independent liquid properties.** The saturated-table
  values are used at any operating pressure; pressure dependence of liquid
  ρ/μ/cp is neglected (small for water in HVAC ranges).
- **A8 — Glycol via fallback tables; CoolProp is the Phase 5 primary.**
  Water: saturated-liquid table (0–100 °C). Ethylene/propylene glycol
  mixtures: Melinder (2010) correlations (the polynomials behind
  CoolProp's incompressible backend), served by the rank-100 'tables'
  FALLBACK backend in `js/fluids.js`. Concentration basis is VOLUME
  fraction (0–0.6, the HVAC charging convention), converted to mass
  fraction at the seam with pure densities at 20 °C. Brines and
  refrigerants still return an explicit "requires CoolProp integration
  (Phase 5)" failure. **Water values are never substituted** for another
  fluid. At Phase 5, CoolProp registers at a lower backend rank and
  becomes the primary for ALL fluids (water included); the tables remain
  only as fallback — they must not grow into a rival engine.
- **A9 — cp is reported but unused.** Specific heat is carried in the
  property object for future energy balances; no current result depends on it.

## Hydraulics (pipes)

- **A10 — Pipe-segment losses in the UI.** The sim bar's stated ΣK
  (`minorK`) is 0; pipe segments instead charge **route-bend losses**
  (A32, F17) for every drawn direction change, and component losses
  (valves, strainer, elbows placed as symbols, …) are modelled per
  placed symbol (F6–F9) attached to the graph. A bend drawn both as a
  route corner *and* as an elbow symbol is charged twice — draw the
  physical elbow once. Bends that are merely part of a routed polyline
  still count (they are drawn elbows), at the sim-bar bend setting.
- **A11 — Roughness defaults (ε, mm).** Drawn tubing 0.0015 · commercial
  steel 0.045 (default) · galvanised iron 0.26. Typical values from standard
  roughness tables (e.g. Cengel & Cimbala Table 8-2). **VERIFY** per material/project.
- **A12 — Default diameter.** A completed pipe with no DN tag uses DN50 and
  is flagged as an estimate in the readout (`*` on the selected pipe,
  ⚠ warning list). **VERIFY** the DN50 default if undesirable.
- **A20 — Friction regimes.** Laminar $f = 64/Re$ for $Re \le 2300$;
  linear blend to Haaland between 2300 and 4000 (simplification — the
  transitional regime is inherently uncertain); Haaland (F3) above 4000.
  Invalid domains (non-positive/non-finite $Re$ or $D$, $\varepsilon/D$
  term $\ge 1$) return null and fail the pipe computation explicitly.
  (Tertiary audit CRIT-01, 2026-12-31: Haaland-only previously hit a
  singularity at smooth-pipe $Re \approx 6.9$ and under-predicted laminar
  friction by up to ~145×.)

## Component data defaults (starting values, editable per placed unit)

All values below live in `js/equipment.js` and are copied onto a placed
element when its type is assigned; every value is editable in the inspector.
They are *typical catalogue-class starting points for engineering review*,
not vendor data for a specific model. **VERIFY** each against the intended
equipment schedule.

| Type | Default data | Basis |
| --- | --- | --- |
| Chiller | 350 kW, 50 m³/h, Δp 50 kPa @ rated, COP 5.0 | Mid-size water-cooled chiller class; evaporator Δp 30–70 kPa typical |
| Centrifugal pump | 20 m³/h @ 35 m, shutoff ratio 1.25, η 0.65 | §A13 below |
| PD pump | 10 m³/h, 400 kPa rise, η 0.70 | §A14 below |
| Cooling tower | 500 kW rejection, 60 m³/h, Δp 40 kPa, fan 15 kW | Wet tower spray-system Δp class |
| FCU | 5 kW, 0.9 m³/h, coil Δp 30 kPa, air 600 m³/h | Typical ceiling/wall FCU class |
| AHU | 50 kW coil, 8 m³/h, coil Δp 50 kPa, air 5000 m³/h | Hydronic coil AHU class |
| ACU | 10 kW, 3 m³/h, Δp 25 kPa, COP 3.2 | Packaged unit, hydronic-variant values |
| Heat exchanger | 10 m³/h, Δp 30 kPa (one side) | Shell/plate HX class, one-side Δp only |

- **A13 — Pump curve shape.** Parabolic curve through the rated point with
  shutoff head = 1.25 × rated head (**VERIFY** ratio per pump), constant
  efficiency η (no efficiency curve). Flows beyond the curve's zero-head
  point are reported as "outside pump curve", never extrapolated silently.
- **A13b — Rated-Δp density basis.** Catalogue rated pressure drops
  (kind `rated-dp`, Formula F7) are water-rated values (SG ≈ 1.0) and
  are applied unchanged in glycol circuits: Δp = Δp_rated·(Q/Q_rated)²
  with no ρ/SG rescaling (a ~4–5 % effect at 30–40 % glycol is
  deliberately neglected; re-rate the per-instance Δp_rated if a
  density-corrected value is available).
- **A14 — PD pump fixed-flow model.** A positive-displacement pump
  delivers (≈) constant *flow* (its displacement × speed =
  `ratedFlowM3h`); the system sets the pressure. Solve mode therefore
  imposes Q = ratedFlowM3h on its branch (any circuit topology in
  the nodal solver — series, parallel branch, ring; branches with
  conflicting fixed flows fail explicitly). Manual mode reports no PD rise
  (excluded from totals, with a warning) — previously a constant
  pressure rise was modelled, which is centrifugal-pump physics
  inverted (Sonnet audit F07). Slip vs pressure and relief-valve
  behaviour are not modelled; `ratedPressureRiseKpa` is the relief
  rating, informational only.
- **A15 — Control-valve equation regime.** F8 assumes liquid, non-choked,
  incompressible service with SG = ρ/1000, standard US Cv definition.
  Cavitation, flashing, choked flow, and valve inherent characteristics vs
  opening are not modelled; Cv is a per-instance constant (fully-open
  equivalent). **VERIFY** Cv source (manufacturer sizing) per valve.

## Loss coefficients (K) defaults — typical fully-open values

From `js/equipment.js`; editable per placed unit. Ranges are the typical
published spreads (Crane TP-410 / Cengel & Cimbala minor-loss tables);
the single default chosen is marked. **VERIFY** against manufacturer data
for any valve credited in a calculation.

| Component | Default K | Typical range | Notes |
| --- | --- | --- | --- |
| Gate valve (incl. MOV body) | 0.15 | 0.10–0.22 (Crane TP-410, size-dependent) | Fully open; 0.15 typical mid-size |
| Globe valve | 10 | 4–10 | Fully open; upper end for larger sizes |
| Ball valve | 0.05 | 0.05–0.1 | Fully open, full port |
| Butterfly valve | 0.3 | 0.3–0.9 | Fully open, wafer/lug class |
| Check valve (swing/dual/lift) | 2.0 | 1.5–2.5 | Fully open, forward flow only assumed |
| Generic valve (plug/diaphragm/solenoid/3-way) | 1.0 | wide | Placeholder class — **VERIFY** per symbol |
| Y-strainer / filter-strainers (clean) | 3 | 1.5–5 (clean) | **A16:** fouling/blockage not modelled; increase K as fouling allowance |
| Elbow 90° (flanged symbol) | 0.3 | 0.3 flanged · ~1.5 threaded | A threaded elbow needs a manual K edit |
| Tee (branch path) | 1.5 | ~1.5 branch · ~0.5 run | Single K assumes branch-path flow |
| Reducer/expander | 0.5 | 0.15–0.5 | Direction/size-ratio dependent; placeholder |
| Orifice plate | β = 0.5 → K_perm ≈ 29.5 (tap K ≈ 40.3) | β-driven (F9) | **A17:** Cd = 0.61 constant (sharp-edged) |

- **A16 — Strainer state.** K is the *clean* value. No fouling factor,
  mesh area ratio, or Δp-vs-blockage curve is modelled; the user raises K
  manually to represent fouling allowance.
- **A17 — Orifice discharge coefficient.** Cd = 0.61 constant regardless of
  β/Re/tap arrangement. Refine per ISO 5167 if orifice metering accuracy
  is ever credited. The loss charged to the system is the *permanent*
  (unrecovered) loss: K_perm = K_tap × ISO 5167 ratio (F9), not the
  tap differential.
- **A18 — Rating utilisation thresholds.** `flowRatio` (F12) flags are
  interpretive only: < 0.70 "low vs rated", > 1.30 "high vs rated". These
  are agent-chosen review aids, not physical limits or standards.
- **A19 — Relief/safety-type symbols carry no auto K.** The relief-valve
  symbol is intentionally *not* auto-mapped to a loss type (normally
  closed); assign a type manually if a relieving path must be modelled.

## Component-result wiring assumptions

- **A21 — Adjacent-pipe velocity.** A K/orifice/control component uses the
  velocity of the *first* completed pipe touching it (connection order).
  With mixed diameters at one component this is an approximation; the
  component's own port size is not otherwise modelled.
- **A22 — One Δp per component instance.** Each placed symbol counts once,
  at the circuit flow. Multi-port equipment (chiller refrigerant side,
  HX second side, 3-way branch) is represented by its single hydronic
  rating; the other side is not solved.
- **A23 — Pump/component coexistence.** Pump pressure rise and all loss Δp
  are summed in the readout's net figure (rise − pipe losses − component
  losses). In manual mode the operating flow is *set by the user*; the
  converged pump/system-curve intersection solve (F15/F16 pattern
  solver, and the Stage C1b nodal network solver) is implemented —
  totals there are the solved-circuit scoped sums, not this raw sum.
- **A24 — Visual flow animation is not physical time.** Dash speed is
  proportional to velocity with a display scale factor (48 px per m/s·s);
  reversed connections animate backwards. No transient/physical time
  exists in this demonstrator.

- **A25 — User-depicted pump curves.** A centrifugal pump's curve source
  is per-instance: `parametric` (F10 fallback), `points` (user-depicted),
  or `none`. Depicted points are stored canonically (m³/h, m), sorted by
  flow, piecewise-linearly interpolated, and **never extrapolated**
  (F14). Calculation needs ≥ 2 valid points with distinct flows;
  partial sets (0–1 points, mid-edit) are preserved on the element but
  evaluate as "needs ≥ 2 valid points". **The depicted points are the
  user's engineering data: their accuracy/provenance is user
  responsibility and is not verified by the application.** VERIFY points
  against the manufacturer's curve for the actual duty/speed/trim.
- **A26 — Depicted-curve provenance is not applied.** `eng.curveLabel`
  (free text, e.g. speed/trim as depicted) is stored for documentation
  only. No affinity-law scaling ($Q\propto N$, $H\propto N^2$) is applied
  in v1: a curve depicted at one speed is used as-is at any operating
  setting. **VERIFY** the depicted speed matches the intended duty.
- **A27 — Operating-point solver scope.** The F15/F16 solve supports a
  single circuit in a supported topology pattern: a series path/cycle
  (any number of centrifugal pumps in series — heads add; PD pumps in
  series impose their (shared) rated flow and add no head, A14) or one
  parallel section (trunk pumps with passive branches, or parallel
  branch pumps with passive trunk; A29). Zero pumps, multiple separate
  pump circuits, and unsupported branching fail the solve explicitly
  with the manual flow as fallback. Multi-circuit general networks
  are solved by the Stage C1b nodal solver (`computeNetwork`); the
  pattern solver above remains the Live-UI path pending Stage C3
  routing. Losses
  of components skipped at a trial flow are excluded from $H_{sys}$
  (with the standing ⚠ warnings); components outside the focus circuit
  are excluded from its system head with a stated warning.
- **A28 — Efficiency for depicted curves.** Shaft power for a depicted
  H–Q curve uses the same constant per-instance efficiency η as the
  parametric model (A13); an H–Q curve alone determines hydraulic power
  $P=\rho gQH$ but not shaft power. Depicted efficiency/power curves
  are not supported in v1.

- **A29 — Topology detection simplifications.** The graph is at element
  level: a connection joins its two endpoint elements regardless of
  which ports they are (except pump suction/discharge orientation,
  A30). Parallel junctions are elements of degree 3 (typically tee
  symbols); junction elements' own interior losses are excluded from
  path losses, but branch streams charge junction-end losses at both
  junctions by their port there (A33/F17). The element-level graph joins
  connections by endpoint elements regardless of port role, so auxiliary
  ports (chiller refrigerant side, pump drain, HX utility side) DO join
  the graph; multi-circuit patterns they form (e.g. a condenser loop
  sharing evaporator-circuit elements) are unsupported and fail
  explicitly (A31) — there is no port-role filtering yet. Electrical
  connections are excluded from hydraulics entirely (no pipe Δp, no
  topology edges). Only ONE parallel
  section per circuit is supported — nested/chained parallel sections
  are unsupported. Branch-interior components are evaluated at their
  branch flow; trunk components at total flow.
- **A30 — Pump orientation.** Where pump connection ports are named
  `suction`/`discharge`, direction along a path is enforced: reversed
  or disagreeing pumps in a group fail the solve explicitly. Where
  ports are unnamed (imported symbols), pumps are assumed oriented
  along the evaluated path flow — the drawing/order is then the user's
  responsibility. **VERIFY** pump orientation in the drawing.
- **A31 — Unsupported topologies.** Degree patterns other than series
  (≤2) or theta (two degree-3 junctions), pumps in all three theta
  paths (mixed), self-loops, and multiple pump circuits are
  unsupported: solve mode reports the reason; manual mode falls back
  to one stated flow on every pipe (with a ⚠ when branching was
  detected). Nothing is silently re-routed or approximated.

- **A32 — Route-bend losses.** Sim-bar setting (default: flanged 90°
  elbow, K=0.3 per weighted 90° bend; options Off / Threaded K=1.5).
  Bend weight is turn-angle/90° of the *derived route polyline*
  (A4) after removing duplicate/collinear vertices — so routing stubs
  and orthogonal jogs count as drawn. K values are the standard
  published elbow coefficients (Crane TP-410: flanged 90° ≈ 0.3,
  threaded regular 90° ≈ 1.5). **VERIFY** the fitting class per project;
  bend angle weighting is linear in angle (simplification — real
  45°/90° coefficient ratios are only approximately linear).
- **A33 — Tee/junction losses.** Tee branch-path K=1.5 and run-through
  K=0.5 are typical published starting values (editable per placed
  tee: `kFactor` / `runKFactor`); junction-end losses use the same
  pair by endpoint port name (`branch` vs otherwise). Junction
  elements that are not tee-typed use the same defaults by port name.
  Real tee coefficients depend on flow ratio and size ratio — this
  model uses fixed K per through-path (**VERIFY** per design). Branch
  detection is by endpoint port name (`branch`): a tee whose incident
  connections use other port names (custom/renamed ports) is charged
  the run-through K on every path, and the evaluation warns explicitly.

## A34. Unit systems — metric primary, imperial secondary (2026-12-30)

Project decision: the primary unit system is metric; imperial is
secondary. Dependency-engine properties (`js/deps.js`) declare a unit
from the curated `PID_DEPS.UNITS` table — metric and imperial symbols
including ASCII aliases (`m3/h` for `m³/h`) and the exact strings used
by `PID_EQUIPMENT` fields (`m³/h`, `kW`, `kPa`, `m`, `—`, `gpm/√psi`).
Unknown units are rejected at registration unless an engineering
module has registered them via `registerUnit` (Phase 1 audit round),
and each property's `unitSystem` is derived from the table. Values
are stored in the declared unit. Unit *conversion* is implemented
at registry level since 2026-12-30 (`convert`/`getValueIn`/
`convertDelta`, A35/F18); app-level display-system switching (the
inspector/sim-bar toggle) remains Phase 4 work. Dimensionless
units (`—`, `%`) belong to the primary (metric) set.


## A35. Unit-conversion factors (registry level, 2026-12-30)

Conversions use exact defining constants where they exist (inch,
foot, US gallon, pound — see Formula.md F18) and this repo's
established psi constant (6894.757 Pa, already used since F8) so
registry conversions stay consistent with existing Cv calculations.
1 hp = 745.6998715822702 W (550 ft·lbf/s) and 1 BTU/h =
1055.05585/3600 W are the conventional exact watt equivalents. No
conversion is applied implicitly: registry values remain in their
declared unit, and conversion happens only where a caller asks
(`convert`/`getValueIn`/`convertDelta`) — **VERIFY** against project
unit conventions when a display toggle is added (Phase 4).
Temperature differences use `convertDelta` (no affine offset);
results that overflow to non-finite are rejected, never returned
as `ok:true`. Units beyond the curated table are added by
engineering modules through `registerUnit` rather than by editing
the core module.


## A36. Registry freshness, defaults, and dispatch budget (2026-12-31)

Phase 1 corrective round semantics (external audit F-03/F-09/F-11/F-14):
a `defaultValue` is an *effective* value — status `missing` cannot
coexist with a value/default (rejected at registration and in
`setStatus`); `getValue` returns the effective value (explicit value,
else default, else none). `setCalculatedValue` marks `valid` only on
dependencies that are `valid` or `not-applicable` — stale/missing/
calculating/error dependencies reject the write, so outdated inputs
cannot silently produce valid-looking outputs. `getValueIn` returns
`usable` (true only when the source status is `valid`); converting
stale/error values remains possible for display and diagnostics but
is flagged not-usable — live engineering consumption must check.
Event dispatch has a per-flush budget (10,000 events); breaching it
drops the remaining queue and records a `dispatch-budget-exceeded`
diagnostic in `listenerErrors` rather than looping forever.
Dimension *semantics* (which physical quantity a dimension means)
remain the registering module's responsibility — distinct quantities
need distinct dimensions; the registry only checks names are safe
identifiers (F18). `getProperty` exposes `valueSource`
(`value`/`default`/`none`) so default-backed inputs stay
distinguishable from explicit ones. The registry is fully ephemeral
— nothing is persisted, so there is no registry-state schema to
version or migrate (`?v=` cache strings are browser script-cache
busting only); if Phase 4 ever persists registry state it must carry
its own schema version. On `dispatch-budget-exceeded` only
notifications are dropped (state is never partially mutated) and the
consumer must re-sync from registry state. Stored `-0` compares
equal to `0` for identical-write purposes (same engineering number).
Public registry methods never throw on malformed input — including
Symbol/object ids and units, whose error messages are built with a
guarded stringifier (`safeLabel`: bare `String()` itself throws on
null-prototype objects — tertiary audit SMALL-01, 2026-12-31).

## A37. Solver residual verification (2026-12-31)

A solved operating point is only reported when the final evaluation
is self-consistent: pump head and system head must agree within
`max(1e-4 m, 1e-6 · system head)` (`finishSolved` residual check in
`js/sim.js`). Previously the parallel-pumps path could report a
point clamped at depicted-curve domain edges (head ≠ system head by
tens of metres) when the true equilibrium lay below a depicted
curve's minimum flow — now rejected explicitly with the residual in
the reason (tertiary audit CRIT-02 residual). Manual parallel-pumps
branch flows are likewise verified against the junction head before
use; on mismatch the stated-flow fallback applies with an explicit
warning.

## A38. Component velocity source (2026-12-31)

In unsolved/reporting evaluation (`evaluateAtFlow`), a component's
velocity (and flow) come from its incident computed pipe with the
lowest connection id in natural order (`c2` before `c10`) — deterministic and independent of drawing/
items order (previously first-in-items, so reordering pipes could
change a valve Δp by an order of magnitude across a reducer —
tertiary audit CRIT-03). When incident pipes disagree on velocity
the evaluation warns explicitly and the component loss is
approximate. Solver path evaluation uses the predecessor edge along
the traversed path; junction-end losses use the exact edge attached
to the junction end in both solver and reporting paths.

## A39. Parallel totals, flow signs, and hydraulic systems (2026-12-31)

In a parallel section, reported totals (pipe/component/pump/net)
describe ONE path — trunk + first branch — so the net balance
reconciles along a single route; summing both branches and both
parallel pump heads double-counted (Sonnet audit F04). Junction
losses in totals are the solver's branch-end junction charges at
the exact end-edge velocities (junction elements' whole-element
evaluations are excluded), so solved totals reconcile regardless
of connection-id order (Hydrogen round 3 SIM-01). `flowSignsByConnection` reports signed
flow direction per connection (+1 = fromEl→toEl) from topology
traversal oriented by the first pump's discharge port; flow
animation uses it instead of drawing order. Only true liquid lines
enter hydraulics: untagged connections count as process lines;
tagged steam / instrument-air / fuel-gas / drain / electrical lines
are skipped with an explicit reason (`computeConnections`) and
excluded from the circuit graph — never calculated as water.

## A40. Whole-system completeness warnings (2026-12-30)

Live warnings include drawing-level HVAC completeness checks
(`EQUIP.systemIssues`, pure presence logic over resolved types —
no numeric model): a water-cooled chiller in a circuit with no
cooling tower anywhere in the drawing is an **error** (condenser
heat has nowhere to go); connected AHU/FCU/ACU coils with no
chiller are an **error** (no cooling source); a connected cooling
tower with no chiller, and a connected chiller with no pump
anywhere, are **warnings**. Presence counts any placed element of
the type (connected or not); a subject element triggers checks
only once connected into a circuit, so symbols just placed on an
empty sheet stay quiet. Chiller condenser type is per-instance
(`condenserType`): `air` never needs a tower, `water` always
does, unset (auto) needs one once connected. The curated chiller
symbol's refrigerant ports are not condenser-water ports, so no
port-based inference is used. Capacity adequacy (kW sums) is
deliberately NOT checked — nameplate ratings are not loads; that
comparison belongs to the Phase 5 room/load model. VERIFY the
auto rule (connected ⇒ water-cooled) against your workflow; mark
air-cooled chillers explicitly.


## A41. Calculation scheduler execution model (2026-12-31)

`js/scheduler.js` (Phase 3) executes registered calculations in
dependency order. The model assumptions, all enforced in code:

- **Purity contract.** A calculation's `run` must be a function of
  its declared inputs only (read via `ctx.get`, which refuses
  undeclared inputs). The scheduler exploits this: a calculation
  whose input snapshot is identical to its last successful run —
  and whose outputs are still valid under its provenance — is
  skipped as unchanged instead of re-run.
- **Single writer.** Each derived output property has at most one
  registered calculation; a second registration for the same output
  is refused. Outputs must be `derived` classification (registry
  write contract). Manual writes remain possible and stay honestly
  unprovenanced (`lastCalculationId: null`, per F-12).
- **Truthful dependencies.** Registration unions the calculation's
  inputs into each output's `dependsOn`, so the Phase 2 graph — and
  therefore scheduling order and Phase 1 freshness enforcement
  (A36) — reflects what the calculation actually reads.
- **Freshness before fidelity.** Inputs must be `valid` or
  `not-applicable` before a calculation runs; cyclic outputs never
  execute (reported via the graph's cycle witnesses). Writes go
  only through `setCalculatedValue` with the calculation id.
- **Coupled solves are blocks.** Mutually-dependent solves (e.g.
  pump/system operating-point bisection) register as ONE
  multi-output calculation — never as fake DAG edges between their
  outputs, which would fabricate an acyclic order that does not
  exist.
- **Traces are logical, not wall-clock.** Trace records carry a
  monotonic sequence number, calculation id, input snapshot
  (values/units/statuses), outputs written, and errors; capped at
  2000 records (oldest skipped traces evicted first). "How was this number obtained?"
  is answered from the trace, not from timestamps.
- **Brute-force hardening (BF-04/BF-09..12, 2026-12-31).** A declared not-applicable input with no
  stored value refuses the calculation before it runs (skipped
  trace), and reading one via `ctx.get` is a guarded error
  (never its defaultValue — no phantom zeros; 10x audit R5); not-applicable
  outputs are never overwritten. `ctx.getIn` converts from the
  attempt snapshot (delta properties — `unitKind: 'delta'` — convert
  offset-free: 5 K/°C diff = 9 °F diff). Multi-output results
  validate atomically before any write (null/undefined/non-finite/
  Promise results write nothing; async run functions are refused
  synchronously with rejections swallowed). Unregistering restores
  each output's pre-registration dependencies, and runs re-assert
  declared dependencies healed against external edits. The
  unchanged-skip also verifies output values still equal what the
  calculation last wrote (forged provenance is corrected).
  `traceFor` returns the owning calculation's latest run
  (ok/error); the 2000-trace cap evicts skipped traces before
  ok/error ones. `setDependencies` staling propagates downstream
  like every other self-staling path (10x audit R5). Registry
  stale propagation is a full BFS through all dependents: an
  earlier transition-only recursion optimization (BF-05) was
  reverted when the 10x audit (round 4) proved by fuzz that it
  could leave valid values behind stale intermediates via a
  not-applicable bridge — exact pre-BF equivalence restored at
  an accepted O(downstream)-per-write cost (4000-chain scheduler
  runAll ~1.7 s; second unchanged-skip run ~0.07 s).

## A42. Operating-point bracket search; manual parallel-pump flows (2026-12-31)

- **Bracket search (BF-01/BF-02).** The operating-point solver
  locates its upper bracket by doubling, stepping back inward when
  a probe leaves the evaluable domain (pump head exhausted, or a
  parallel branch's junction head beyond the weaker pump's reach).
  A crossing inside the curve ranges is therefore found whenever
  one exists; "beyond range" is reported only when the residual
  keeps its sign up to the evaluable boundary — e.g. a weak
  parallel pump whose shutoff head is below the junction head the
  strong pump establishes (that branch would need reverse flow,
  outside the forward model) genuinely has no operating point.
  Parametric `pumpHeadAt` clamps rounding-level negative heads at
  the analytic zero-head flow to 0 (BF-01).
- **Manual mode with pumps in both branches (BF-03).** The stated
  total flow, junction-head equality, and branch pump curves are
  three constraints on two branch flows: generally inconsistent.
  Manual mode shows the stated flow on the trunk (one-path totals
  reconcile against it, A39) and the pump-determined flows in the
  branches, with an explicit warning that mass is not conserved at
  the junctions. Solve mode is the mass-conserving path.

## A43. External QA round hardening (2026-12-31, Gemini PR #34 audit)

Findings #1–#17 + lows from the external QA report, each verified by
reproduction before fixing; locks in tests §61. Semantics added or
tightened (all failures explicit, never silent substitution):

- **Parallel-pump solves run in junction-head space.** The old
  total-flow probe at Q=0 evaluated branch flows at Hb=0, which
  depicted branches cannot serve when loss(maxQ) − H(maxQ) < 0, so
  solvable circuits aborted (339/500 false failures in the QA sweep).
  The root Hb lies in the branch net-head intersection
  [max net(lo), min(0, min net(hi))]; G(Hb) = Σ branch flows − trunk
  flow is bisected there. No root inside the intersection → explicit
  beyond-range failure, never extrapolated.
- **Registration is refused mid-run** (`registerCalculation` /
  `unregisterCalculation` while the scheduler is running), matching
  reentrant runAll/runCalculation refusal: a deleted calculation can
  no longer execute later in the same runAll and write provenance.
  Multi-output registration is atomic (dependency unions roll back
  on failure); baseline restore on unregister only applies when the
  live dependency list is still exactly that calculation's union, so
  a stale baseline can never clobber a re-registered property.
- **Writes are atomic at registry level too.** Before writing, the
  scheduler pre-validates every output (constraints/type via
  `validateValue`, dependency freshness, existence, and the
  not-applicable-output rule re-checked after `run()`), snapshots
  prior values, and rolls back earlier writes if a later write still
  fails. Result objects are read exactly once per output (getter
  TOCTOU). A freshness refusal re-stales owned valid outputs
  (provenance = the calculation, or manual/null), so forged writes
  behind a not-applicable-no-value input cannot survive a runAll.
- **Hostile values return {ok:false}.** `validateValue`/`setValue`/
  `setCalculatedValue`/`setStatus`/`setDependencies` never throw on
  throwing-Proxy values or calculation ids; `plainDataProblem`
  probes one absent key's descriptor so empty-keyed
  throwing-getOwnPropertyDescriptor proxies are rejected instead of
  stored as `{}`; cloning no longer falls back to the live hostile
  reference.
- **Stated sim parameters are strict.** `glycolVolPct`, `minorK` and
  `bendK` accept only genuine finite numbers ≥ 0 when present
  (''/false/[]/negative/garbage fail loudly; the Batch G
  degrade-bendK-to-0 lock is superseded). `defaultDiameterMm:
  Infinity` falls back to DN50. Pipes whose Darcy evaluation
  overflows warn explicitly and the solver treats them as
  unevaluable at that flow — a skipped pipe can no longer pass a
  0 = 0 residual as a solved operating point. Manual passive-theta
  splits verify bracket reach and mass conservation before
  reporting branch flows, else warn and withhold them.
- **Numerics.** Bisection compares residual SIGNS (no product
  underflow) with a relative stop (tiny flows solve); midpoints are
  overflow-safe. The parametric pump curve evaluates in the
  algebraically identical ratio form
  H = H_rated·(ratio − (ratio−1)(Q/Q_rated)²), exact at extreme
  rated flows and at the ratio→1 endpoint. `bendWeight` uses
  normalized direction components (finite at 1e200 coordinates) and
  drops non-finite points. `connIdCompare` compares digit runs as
  strings (no Infinity−Infinity). `pipeVelocity` divides by the
  radius twice when the squared area overflows (no false 0 at
  d=1e160 mm).
- **Conversions.** The below-absolute-zero refusal also covers the
  same-unit shortcut, and tolerance-straddling values clamp ONTO
  absolute zero (never negative K). Linear and temperature
  conversions retry in a scaled order when an intermediate
  overflows/underflows a finite true result. The metric flow
  coefficient factor is now the exact-definition value
  1.1560992283536566 (was derived from rounded 14.5038 psi/bar).
  `setDependencies` with an identical set is a no-op (no stale wave).
- **Fluids.** The Melinder EG freeze fit is clamped at 0 °C (it
  returned +0.000285 °C at 0 vol%, rejecting T=0 °C liquid states);
  aqueous glycol never freezes above pure water's 0 °C.

## A44. Phase 4 slice 1 — drawing adapter and port-property scheme (2026-12-31)

*Addendum (He-Lite review, PR #38):* port role/label tables are
null-prototype (ids like `constructor`/`toString` stay plain labels);
id parsing is canonical (re-encoding must reproduce the segment —
hand-written `%u0041`-style ids parse to null). The editor mints a
drawing-generation id (`drawing-N`) on `loadJSON`/`clearAll` and
carries it in undo snapshots; `refresh()` clears + re-registers when
the identity changes, so undo across a load cannot leak the other
drawing's values through recycled port ids. Accepted residual:
registry values do not survive drawing replacement or
element-deletion-then-undo (ports re-register empty) — structural
presence resyncs only until the inspector-sync slice defines value
snapshot semantics. Refresh cost is O(ports) per `onChange`
(~4.5 ms at 1,000 elements measured) with zero registry churn when
topology is unchanged. Locks §64.

- **One registry + scheduler per drawing**, owned by
  `js/adapter.js` (`PID_ADAPTER.createAdapter`, duck-typed editor
  `{elements, portsFor}`). The canvas/sim contain no engine logic;
  the shell (`js/app.js`) creates the adapter, attaches it to the
  editor, refreshes it from `onChange`, and calls `loadDrawing()`
  after every `loadJSON`/new-sheet path. Engine absence degrades
  silently to today's behaviour (no adapter).
- **Property id scheme (B0-7):** `el:<enc(uid)>`,
  `port:<enc(uid)>:<enc(portId)>`, `scenario:<enc(name)>`
  (encodeURIComponent segments; parse is the exact inverse, junk
  parses to null). Scenario ids are reserved now; registering the
  sim-bar DOM inputs as scenario properties is a later slice
  (B0-5: the adapter would supply them per run until then — they
  are never persisted in drawing JSON).
- **Port properties:** one `input` property per element port,
  `dataType: 'any'` (the quantity contract per port is Phase 5),
  `ownerId` = element uid, name = label, description carries
  symbol + role. Chiller presets per Research §5/§11: `in` = CHWR
  (return), `out` = CHWS (supply); other ports take their role
  from the port name (suction/discharge/supply/return/inlet/
  outlet), else `port`.
- **Lifecycle (B0-6):** `loadDrawing()` CLEARS the registry before
  registering the new drawing — element ids repeat across
  drawings, so previous values must never resurrect under recycled
  ids. `refresh()` (same drawing: edits, undo/redo snapshot
  restores) is diff-based and signature-guarded: unchanged
  properties keep values/provenance, vanished ports unregister,
  new ports register. A snapshot restore replaces the model and
  the registry resyncs to it — edits are never replayed. Registry
  state is ephemeral (not persisted); if that changes it needs its
  own schema version.
- **Slice boundary:** the adapter registers NO calculations yet
  and the sim/inspector do not read registry values yet — those
  syncs are the next Phase 4 slices. Junk drawing shapes
  (non-objects, duplicate/missing uids, throwing getters, ports
  without string ids) degrade to skipped entries with reasons,
  never a throw. Locks §62.

## Unverified items (explicit)

1. Transitional-regime friction (2300 < Re < 4000) uses a linear blend (A20) — inherently uncertain regime physics.
2. All catalogue-class defaults (component table, K table) — typical values
   awaiting project/manufacturer verification; editable per instance.
3. Control-valve cavitation/choked regimes and opening-dependent Cv (A15).
4. Orifice Cd variation with β/Re (A17); no ISO 5167 tap modelling.
5. No uncertainty/sensitivity analysis is performed on any result.
6. Water-table interpolation error between rows is unquantified (linear;
   rows are ≤10 °C apart in the used range).
7. User-depicted pump-curve points (A25) — accuracy and speed/trim
   provenance are the user's data, unverified by the application;
   operating points inherit the single-circuit topology patterns
   (A2/A27/A29) until general network solving exists.
8. Topology-detection simplifications (A29/A30): element-level graph,
   assumed orientation for unnamed ports — VERIFY drawn junctions/pump
   directions match the intent.
9. Route-bend weighting (A32) and fixed tee K pair (A33) are
   simplifications of geometry/flow-ratio-dependent real coefficients;
   VERIFY against the intended fitting schedule.

---

*Update rule: any change to calculation code must add/revise the matching
A-entry here (and the matching F-entry in `Formula.md`) in the same commit,
with new defaults/assumptions flagged above for user verification.
See `AGENTS.md` §4.*

## A45. Phase 4 slice 2 — element field properties, inspector write-through, scenario inputs (2026-12-31)

- One 'input' property per numeric engineering field of each
  element's resolved equipment type: id `el:<uid>:<fieldKey>`,
  dataType 'number', unit from the equipment field when the engine
  unit registry knows it (unknown units register unit-less; the
  declared unit stays in the description), defaultValue = type
  default, value seeded when a valid stored override exists.
  Descriptors come from the shell's fieldsFor callback built on
  `PID_EQUIPMENT.valuesFor` + `valueInRange` — the same
  range-filtered effective values the sim consumes. `el.eng` may
  still hold out-of-range stored values that valuesFor ignores
  (pre-existing behavior, unchanged).
- Provenance: 'user' when the property holds a value differing from
  its defaultValue, else 'default' (a reset-to-default counts as
  'default' even though hasValue is then set). The inspector shows
  provenance + non-valid status per field when the adapter is live.
- Inspector edits write through `adapter.setFieldValue`: finite-only
  validation, one `pushUndo()` checkpoint, `el.eng` and the registry
  property move together, registry refusal rolls `el.eng` back. Any
  refusal falls back to the legacy direct `el.eng` write, so UI
  behavior is identical with or without the engine. No constraints
  are registered this slice (range policing stays in valuesFor/sim
  reads) and no scheduler run is triggered (no calculations consume
  fields yet; deps-level staleness on setValue covers future
  dependents).
- Undo/redo restores field values: refresh re-syncs fields from
  `el.eng` (setValue or reset-to-default), closing the A44-addendum
  residual for fields. Port values still re-register empty after
  undo across a replacement (unchanged residual). The unchanged
  fast-path verifies field VALUES against registry state, not just
  ids: setFieldValue and legacy `el.eng` writes move values outside
  refresh, and a signature armed before such a write would
  otherwise mask the drift after undo (caught by the §65 locks
  during slice-2 development).
- Scenario inputs (B0-5): sim-bar state registered as
  `scenario:<name>` inputs (fluidId, temperatureC, glycolVolPct,
  flowM3h, roughnessMm, bendK, mode; minorK is a hardcoded 0 with
  no UI input and is not registered). App-level: preserved across
  loadDrawing clears (re-registered with values), never persisted
  to drawing JSON, never swept by refresh. refreshLiveSim still
  reads the DOM inputs this slice; the registry read-flip is
  slice 3. Locks §65.

*Addendum (Gemini slice-2 QA, PR #39, S2-01…S2-10):* field
descriptors may carry `range:[lo,hi]` (the shell passes
`PID_EQUIPMENT.FIELD_RANGES`); it registers as engine constraints
`{gte,lte}` (infinite bounds omitted) and `setFieldValue`
pre-validates against the registered constraints. Refusals carry
codes: `'value'` (non-finite, out-of-range, prototype-polluting
keys `__proto__`/`constructor`/`prototype`) — the shell must NOT
write those through its legacy fallback, or `el.eng` would persist
poisons the registry/sim ignore; `'shape'` (structural) keeps the
legacy fallback. All setFieldValue validation runs BEFORE the undo
checkpoint; late failures roll back both the write (including a
newly created `el.eng`) and the checkpoint — a refused edit
consumes no undo step. Scenario writes are type-stable: typed
scenarios refuse incompatible types instead of re-registering
(which stranded dependents/subscribers), and preserved scenario
state commits only on success (registerScenarios/setScenarioValue),
so refusals never resurrect at load. Identical re-registration is
a no-op. defaultValue/constraint changes alone now re-register
fields. `createAdapter` tolerates hostile opts (throwing
Proxies/getters degrade to defaults). Locks §66.

*Addendum 2 (PR #39 review, PR39-01…04):* adapter write paths are
throw-safe against sabotaged registry methods — `setValue` throws
roll back like refusals, and `registerOneScenario` never throws
(state restore rides the existing false path). Checkpoint rollback
handles the editor's 60-entry undo cap (head saved/restored around
push+shift) and restores the redo stack. The refresh signature
encodes field `defaultValue` unconditionally, and the fast-path
verifies `defaultValue` + constraints against registry state, so
external drift in either is repaired. Locks §67.

*Addendum 3 (PR #39 final review Lows):* scenario value-only updates
write in place via `setValue` — a live property is never
unregistered for a value change; metadata-changing re-registration
failures best-effort restore the prior property and always restore
preserved state. Undo/redo stack captures are independent (one
hostile getter cannot disable the other), the redo snapshot is
copied, and cap-60 rollback verifies push identity by stack-top
before treating same-length as push+shift. Hostile
null/undefined registry results guard every adapter write path.
Locks §68.

*Addendum 4 (PR #39 final review round 2):* a throwing
`registerProperty` in scenario (re-)registration enters the same
restore path as a refusal — the prior live property is restored
immediately, not just at next load. Cap-60 checkpoint rollback
detects push+shift by head OR top identity (duplicate-top
snapshots are not no-ops). `applyModel` guards null/undefined
registry results on all four write sites, completing Addendum 3's
"every adapter write path" claim — a hostile null records a
per-item skip and the sync continues. Locks §69.

## A46. Gemini full-audit follow-ups — hostile-input degradation & lifecycle semantics (2027-01-01)

No formula or engineering default changes; hostile/garbage inputs
degrade honestly instead of throwing or fabricating (§70):

- **Hostile params/eng objects are absent, not zero.** A throwing-
  `ownKeys` Proxy passed as sim params degrades to absent params
  (downstream stated-input errors fire as usual); a hostile proxy
  `el.eng` degrades `valuesFor` to the equipment type defaults.
  Missing is never silently replaced with a plausible value (P0-01,
  P0-02).
- **Prototype-flavoured keys are junk keys.** `valueInRange` and the
  shell's range lookup treat `constructor`/`toString` etc. as
  unconstrained (hasOwnProperty guard), matching the long-stated
  junk-key intent (P4-04).
- **`traceFor` successor semantics.** Once a successor calculation
  owns an output, `traceFor` returns `null` until that successor
  runs — never the departed owner's trace. With no current owner
  the departed trace remains the answer (provenance still names
  it) (QA-07).
- **Calculations are drawing-scoped.** `loadDrawing` clears the
  scheduler's calculations and traces together with the registry;
  owners re-register after the load. Scenario inputs stay
  app-level and survive loads (P4-01). A redundant `loadDrawing`
  of the identical drawing (identity + signature verified against
  registry state) is a no-op, not a second clear (P4-02).
- **Strict inspector parsing.** Engineering-field and pump-curve
  point inputs parse via `Number` with empty → NaN (refused): the
  empty string is missing, never 0, and trailing junk is refused
  rather than truncated (P4-03).

*Addendum (PR #40 QA scour, §71):* the drawing-load lifecycle is
atomic against a running scheduler — if calculations cannot be
cleared (execution in progress), `loadDrawing` aborts before
touching the registry and the next sync retries the same load;
a refused load never leaves a half-cleared registry (PR40-01).
Strict inspector parsing counts whitespace-only text as empty
(missing → refused), since `Number('   ')` would otherwise read
as a stated 0 (PR40-02).

## A47. Phase 4 slice 3 — sim reads scenario params from the registry (2027-01-01)

`refreshLiveSimNow` no longer reads the seven sim-bar widgets
directly. Each scenario param (`fluidId`, `temperatureC`,
`glycolVolPct`, `flowM3h`, `roughnessMm`, `bendK`, `mode`) is read
via the adapter's `getScenarioValue` through strict helpers in
`js/app.js`: a number scenario must return a finite number and a
string scenario a non-empty string, otherwise the DOM widget value
is the fallback (missing adapter, missing scenario, or throwing
getter included). The registry is authoritative when it answers —
sim-bar edits already sync into it on the existing listeners
(slice 2), and programmatic registry writes now drive the sim the
same way. Failure-degraded by design: the editor/sim keep working
with the engine unavailable, on DOM values exactly as before this
slice. Golden equivalence is test-locked (§72): identical inputs
produce identical sim output through either path. Out of scope,
unchanged: element `eng` reads stay on `el.eng` (slice-2 write-
through keeps registry fields in step); `minorK` stays hardcoded
0; the metric/imperial toggle is slice 4. No formula or default
changes.

*Addendum (PR #41 QA S3-01…06, §73):* registry-authoritative means
all three directions, not just the read. (1) *Reactivity:* the
shell subscribes to scenario registry events — any write path
reflects into the sim-bar widgets/output labels and re-runs the
live sim; a refused widget edit snaps back to the registry value
instead of split-braining. (2) *Durability:* direct
`registry.setValue` writes to scenario properties are harvested
into preserved state before the loadDrawing clear (valid values
only), so they survive drawing loads like adapter-API writes.
(3) *Units/status:* scenario reads gate on `valid` status and
convert through the registry when the property's unit differs
from the expected unit (incompatible dimensions read as absent →
DOM fallback); `getScenarioState` exposes status/unit/usable for
callers that need the distinction. (4) *Domain:* scenario
descriptors declare widget-domain constraints/enums (fluidId
includes brine/refrigerant — accepted by the registry, still
failing explicitly in fluids until Phase 5); `sim.js` now also
validates a stated `roughnessMm` upfront (finite ≥ 0) like
`minorK`/`bendK`.

*Addendum 2 (PR #41 QA round 2 S3-08…12, §74):* preservation must
be full-fidelity or it corrupts silently. (1) *Wholesale harvest:*
the pre-clear harvest copies the live record whole — label, unit,
dataType, value+hasValue, defaultValue+hasDefault, constraints,
status, statusReason — never the value alone under stale metadata
(the L/s=10-read-as-10 m³/h and K=293.15-read-as-°C corruptions).
Re-registration reconciles value/status in place when metadata
matches and lands harvested status directly via `def.status`
otherwise; `statusReason` rides in adapter state only (the
registration API has no reason field). Failed re-registrations are
excluded from `scenariosRegistered` and named in `skipped` —
reporting is driven by live records, not intentions. (2) *Writes
mirror the live record:* `setScenarioValue` preserves state from
the record it just wrote, so a directly-registered Kelvin scenario
keeps its unit and bounds (310 K never reads back as 310 °C).
(3) *Deletion semantics:* a directly-unregistered scenario is
authoritatively deleted (no resurrection at load), while its
`error`/`stale` status and `defaultValue`-only shape otherwise
survive loads; the sole exception is adapter-caused orphaning
(the adapter's own clear/unregister destroyed the record and the
replacement refused, PR39-03) — that state stays load-recoverable
and marked, never indistinguishable from a policy deletion.
(4) *Unit contract:* a unit-bearing caller reading a unit-less
record gets null (failure → DOM fallback), never a silent
reinterpretation — the 293.15-with-no-unit-read-as-°C hole is
closed; genuinely dimensionless scenarios pass no expected unit.
`vol%` joined the registry's dimensionless units (factor 0.01,
F18), so `glycolVolPct` carries a unit end-to-end. (5) *Polish:*
converted values are display-rounded in shell labels only; enum
constraints compare as sets; a dead (error/stale) scenario leaves
the widget at its prior value as the DOM fallback — an accepted
limitation flagged for the slice-4 unit work.

*Addendum 3 (PR #41 QA round 3 S3-13…16, §75):* wholesale means
every semantic field, not just the visible ones. `unitKind`
('delta' temperature differences) and `classification`
('constant'/'reference') now ride the harvest/re-register path
like unit and constraints — flattening a delta to 'absolute' is a
+273.15 K silent corruption, and rewriting 'constant' to 'input'
silently makes an immutable property mutable. Descriptors that
omit either inherit from the live record (unspecified means
preserve); descriptors that specify them are authoritative.
Orphaned-state preservation no longer depends on prior adapter
state existing (a directly-registered record orphaned by a failed
`registerScenarios` recovers at load), while `setScenarioValue`
reuses prior state only when orphaned — a policy-deleted
scenario's stale bounds never leak into its fresh registration.
Hostile registry listings (null/non-object entries) are guarded
at every adapter listing loop.

*Addendum 4 (PR #41 QA round 4, §76):* approved as-is; the one
prescribed nit landed — `setScenarioValue` builds preserved state
from the as-written record (fresh registry read, then result
payload, then pre-write snapshot) instead of assuming a landed
write implies `valid`, since a same-value write on a dead-status
property returns `{unchanged:true}` with status untouched.
Behavior-neutral today (harvest always corrected it before any
consumer); it keeps internal state truthful for pre-harvest
consumers such as the slice-4 dead-state widget work.

## A48. Phase 4 slice 4 — display unit-system toggle (2027-01-01)

The sim-bar Units select (metric primary, A34) is a display
preference only, persisted as `pid-display-system` (invalid/absent
storage reads metric). Canonical storage never changes: scenario
properties keep their declared units, `el.eng` stays metric, the
sim computes metric — conversion happens solely at display
boundaries (sim-bar widgets/readouts, inspector fields and live
line, pump-curve titles/axis labels, dimension field) through
`PID_DEPS.convert` (A35), and every write path converts
display→canonical before touching the registry or `el.eng`.
Failure-degraded: without the conversion engine, display units
fall back to canonical labels with raw values (labels never lie).
Slider ranges convert with the system (flow's imperial max shaved
inside the canonical 200 m³/h so a dragged-to-max write cannot
epsilon-refuse the constraint); selects keep canonical option
values and convert only their labels. The canonical Cv field
(`gpm/√psi`) displays as Kv (`m³/h/√bar`) in metric mode.
Dead-state widgets (S3-12, closed here): an error/stale/missing
scenario blanks its output to `—` in danger color and dims the
widget, but the widget value is retained — it stays the sim's
DOM fallback truth and remains editable. Out of scope: text the
editor renders on canvas (dimension callouts) and DN size
designations stay canonical — conversion there is editor scope,
not shell display scope. Metric-mode rendering is the identity
conversion, byte-identical to pre-toggle output.

*Addendum (PR #42 QA S4-01…05, §78):* fail-degrade must cover
ranges too, not just labels — imperial slider ranges apply only
when `PID_DEPS.convert` actually works (absent engine boots
metric, imperial option disabled). Boot seeding captures
canonical values before any range snapping and registration
consumes those captures directly, so an imperial boot registers
exactly 10 m³/h, never a step-snapped 9.9935; output labels are
seeded from the same pass. The pump-curve table converts like
the chart (display inputs, canonical saves, unit-aware hint);
SVG axis/tooltip numbers are display-rounded (6dp doctrine) and
the Y axis carries its unit. Displayed inspector/dimension
numbers are likewise 6dp-rounded — storage is unaffected unless
the field is edited. Dead-state widgets carry a recovery hint:
a *different* value clears the state; re-submitting the identical
value intentionally does not (`{unchanged:true}` contract). Round-2 QA approved (316deda); its remaining nits are accepted:
the boot output label shows the step-snapped slider reading
(cosmetic, self-heals at next reflect/drag) while registration
holds the exact canonical seed, and 6dp display rounding can
drift an unedited paired input by ~1e-7 on re-save — both below
any engineering significance. The dimension input's `min` is
unit-aware (0.01 mm expressed in the display unit) and the
toggle re-guards on engine availability.

## A49. Phase 5 sourcing decision — import authoritative libraries, tables as fallback (2027-01-01)

Decided with the project owner during Phase 4 close-out: fluid and
psychrometric properties come from *imported authoritative
implementations*, not hand-transcribed local engines.
(1) *CoolProp*: vendor the official JavaScript build
(`coolprop.js` + `coolprop.wasm`, ~10.4 MB total, MIT) obtained
from coolprop.org, self-hosted under `public-assets/` with the
wasm served as `application/wasm`; registered as the rank-0
backend in `js/fluids.js` (per A8's ladder), lazy-loaded behind a
prefetch cache with the existing Melinder/saturation tables as
rank-100 fallback (never a rival engine, never water substituted
for another fluid). This gives exact CoolProp values for every
fluid in the build at any (T, P) — the browser runs the same
library a Python server would. (2) *PsychroLib*: vendor the
official JavaScript implementation from
`psychrometrics/psychrolib` (MIT; cite the DOI of the pinned
version), wrapped as its own module — NOT the third-party npm
copy. Its ASHRAE formulas take barometric pressure as an explicit
input, so room design is altitude-correct by construction (a
sea-level chart is not). (3) *Pressure becomes a real input*:
fluid properties are evaluated at actual system pressure,
retiring A8's pressure-neglect for backends that support it.
Rationale: imported implementations are upstream-tested at
standard-grade accuracy; hand transcription earns the same trust
only through digit-for-digit validation effort (the glycol
precedent) and then drifts. Local code remains fallback and
validation cross-checks, never the primary source of truth.

*Slice 1 implementation note (2027-01-01, §80 locks P5-01…P5-20):*
vendored artifacts are npm `coolprop-wasm@6.6.0` (runtime reports
CoolProp 7.2.1dev) for CoolProp and the official PsychroLib JS
v2.5.0 — exact provenance/licenses in `THIRD_PARTY_NOTICES.md`.
Probed limitation (real glue, Node): HEOS pure fluids work, INCOMP
mixtures (`MEG[x]`/`PG[x]`) and `|liquid` suffixes return
`Infinity` in this build, so glycols still evaluate via Melinder
tables until the official coolprop.org build is swapped in — a
drop-in artifact swap because the rank-0 backend is
capability-driven (non-finite → fall through). CSP `script-src`
gained `'wasm-unsafe-eval'` (compilation of the self-hosted WASM
only; no JS `eval` granted) and a `/*.wasm` cache rule was added.
Water at stated pressure carries a saturation guard: above
Tsat(P) the lookup fails honestly instead of returning HEOS vapor
density as a liquid property; within 0.5 K of Tsat the liquid
table answers (ambiguous (T,P) root). `airProperties` validates
inputs before PsychroLib because upstream throws on bad RH but
silently garbage-answers negative pressure (probed). The app UI
pressure field, specific brine/refrigerant fluid registrations,
and the official-build INCOMP swap are later Phase 5 slices;
real-browser WASM load verification is pending (Node probe +
suite locks cover the logic; graceful table fallback bounds the
risk).

*Slice 2a implementation note (2027-01-01, owner chose API-surface
items 1–2 over UI/registrations first; §81 locks P6-01…P6-11):*
`PID_FLUIDS.state()` exposes the vendored build's full AbstractState
(PT/HmassP/PSmass/PQ pairs; h, s, cp, cv, viscosity, conductivity,
Prandtl, quality, molar mass, acentric factor, critical constants)
with deliberately no table fallback — tables cannot supply h/s, so
an unloaded CoolProp fails honestly. Phase labels derive from Q()
plus a Tsat(P) comparison because this glue's `phase()` returns an
empty object (probed). Derivative methods exist in the glue but
throw in embind enum marshalling (probed three ways) and are NOT
exposed until a build fixes that — omitted, never faked.
`airProperties` now also reports `coolpropCrossCheck` (HAPropsSI
humid-air W/H from the same build; probed within 0.5% of PsychroLib
at 24 °C/RH 0.657) alongside the primary PsychroLib values, null
when CoolProp is unavailable. Deferred by owner decision: app UI
pressure/elevation fields, Open-Meteo elevation lookup (would need
a deliberate CSP `connect-src` loosening), specific brine/refrigerant
registrations, official-build INCOMP swap.

*Slice 2b implementation note (2027-01-01, owner decision: build the
offline manual fields, direct pressure as the DEFAULT mode; §82 locks
P7-01…P7-10):* the sim bar gains Pressure (canonical `pressureKpa`,
seeded 101.325 kPa = sea level) and Elevation (canonical
`siteElevationM`, seeded 0 m) number inputs, registered scenarios
with constraints 10–2000 kPa (raised from 110 kPa in QA round 3,
P10-05) / −500–11000 m and slice-4 display
conversion (kPa↔psi, m↔ft already in DISPLAY_IMPERIAL). The two
params are mirrors kept consistent by the widget listeners through
`PID_FLUIDS.pressurePaFromElevation` /
`elevationFromPressurePa` (ISA troposphere barometric formula,
P = 101325·(1−2.25577e-5·h)^5.25588, valid −500..11000 m, honest
failure outside). Editing either field recomputes and syncs the
other; sim assembly consumes only canonical pressureKpa (×1000 →
`pressurePa`), so programmatic registry writes that update one
mirror without the other still compute correctly — elevation is a
convenience view, pressure is truth. Empty/garbage input is absent
(never coerced to 0 — §79 strict-parse doctrine) and snaps back to
the registry value. Open-Meteo auto-elevation remains deferred
(would need a deliberate CSP `connect-src` loosening; manual entry
covers offline use).

*QA round 2 note (2027-01-01, §84 locks P9-01…P9-03):* the
`airProperties` facade now enforces a validity envelope probed
against PsychroLib's own gates — saturation guard (vapor partial
pressure must be < barometric pressure; PsychroLib otherwise
silently floors humidity ratio at 1e-7 for impossible states),
near-atmospheric domain (pressurePa ≤ 200000 Pa), and `dewPointC:
null` below the dew-point equation's vapor-pressure validity floor
(pv<1 Pa, where RH=0 was already special-cased). Pressurized-vessel
air states remain available via CoolProp `state()` embedder paths,
not the room-air facade.

*QA round 3 note (2027-01-01, external Gemini audit of d21e460,
§85 locks P10-01…P10-10):* loop pressure and site ambient pressure
are now explicitly distinct: `pressureKpa` is the LOOP pressure the
backend saturation guard consumes (cap raised 110 → 2000 kPa ≈
hydronic practice; the old cap silently refused ordinary
pressurized loops); Elevation converts to the ISA ambient pressure
at the site and only SEEDS the pressure field with that value —
pressures outside the ISA band (≈22.6–107.5 kPa) show '—' for the
elevation mirror on either side. The table fallback now applies
the same boiling guard as CoolProp via the NIST Antoine equation
(errors <0.1 K vs probed HEOS at the locked points, inside the
shared 0.5 K deadband), so a WASM load failure cannot flip a
boiling verdict; glycols remain deliberately unguarded on both
backends (liquid-only correlations/models — the stated loop
pressure is the caller's truth there, unlike plain-Water HEOS
vapor answers which are a category error). CoolProp loading is
first-use only (no idle prefetch of the 6.5 MB WASM), failed loads
retry throttled at 30 s, and `onCoolpropReady` re-runs the live sim
when the module lands; the readout names the active backend.
`state()` now deletes every embind AbstractState object (leaking
them exhausts WASM memory — externally measured `std::bad_alloc`
after ~1900 calls), converts the glue's kg/mol `molar_mass` to the
field's kg/kmol, and nulls homogeneous cp/cv/viscosity/
conductivity/Prandtl inside the saturation dome. PsychroLib is
re-pinned to the verbatim 2.5.0 tag file (the previous copy was
master, mislabelled; numerics identical).

*QA round 4 note (2027-01-01, Gemini re-audit of 2a00d56, §86 locks
P11-01…P11-06):* the vendored WASM build aborts permanently after
repeated C++ exception unwinding (~668 update throws at impossible
states, ~1500 INCOMP factory throws — both probed; plain PropsSI
calls do not accumulate) — abort-class errors now unload the module
to 'failed' honestly (throttled retry installs a fresh one) and
INCOMP-unsupported is memoized per module after one factory throw.
`airProperties` initializes PsychroLib's unit system before any
computation (a fresh instance threw inside the guard's own probe,
silently bypassing it on the first call). The elevation '—' mirror
state is enforced by `reflectScenario` on every reflection path,
and the readout's backend wording follows `coolpropStatus()`.

*Slice 3 decision (2027-01-01, §87 lock P12-01):* the long-planned
official-build INCOMP swap was evaluated against the genuine
official 8.2.0 artifacts (user-supplied from SourceForge
`CoolProp/8.2.0/Javascript`; hashes in the phase-5 binder P12-01)
and rejected on evidence: the official Emscripten JS wrapper build
lacks working parametric INCOMP in all three builds probed
(vendored npm 7.2.1dev runtime, npm 8.0.1dev, official 8.2.0) —
MEG/CaCl2 mixtures return `Infinity`, PG answers pure-PG values at
every fraction through `PropsSI` (a silent ~36% cp error at
30 vol% through our seam), and `factory('INCOMP', …)` rejects
mixture names. Decision criteria (owner): most accurate +
one-and-done + no maintenance. Melinder glycol correlations at
exact composition are in the same accuracy class as CoolProp
INCOMP fits and are already validated and locked; a custom
Emscripten build would be a permanent maintenance burden for no
accuracy gain. The capability-driven seam remains: any future
build with working parametric INCOMP is adopted automatically.

*Slice 4 note (2027-01-01, §88 locks P13-01…P13-06):* fifteen
refrigerants are registered as HEOS fluids (`coolpropName`):
pures R12, R22, R32, R134a, R152a, R290, R600a, R717, R1234yf,
R1234ze(E), R1233zd(E) and pseudo-pure blends R404A, R407C,
R410A, R507A — each probe-verified against the vendored build at
compressed-liquid states before registration. The JS wrapper's
fluid subset is curated, not complete: R744/CO2, R1336mzz(Z) and
most newer blends answer `Infinity` and stay unregistered
(honest unknown-fluid failure, never a substitute). The HEOS
saturation guard generalizes from Water to every registered
fluid (blends: Q=0 bubble point; the glide span rejects as
boiling for liquid calls). Refrigerants have no table fallback —
CoolProp-only, failing honestly when unavailable. The generic
`refrigerant` fluid id is retired (a saved drawing naming it now
fails as an unknown fluid rather than silently defaulting).
*QA5 audit note (2027-01-01, §89 locks P14-01…P14-04):* external
audit of PR #48 found the Tsat guard silently bypassed for
R410A/R407C at ≤15 kPa — pseudo-pure blends return `Infinity`
for Tsat(P,Q=0) there while `PropsSI(T,P)` returns the vapor
root (ρ≈0.3 kg/m³). When Tsat is unavailable the guard now
decides by CoolProp's Phase index (probed: 0 liquid, 1
supercritical, 2 gas above Tc, 5 vapor), cross-checked by
Psat(T); only a verified liquid root proceeds, and `state()`
classifies gas/supercritical from the same index. Refrigerant
±0.5 K deadband now errors explicitly as near-saturation
instead of implying CoolProp failed to load.
*QA6 note (2027-01-01, §90 locks P15-01…P15-06):* QA handoff on
PR #48 @`c99a71f` found phase index 3 (`iphase_supercritical_liquid`)
falsely rejected as gas/vapor — it is a dense liquid-like root
(probed: Water 120 °C/250 bar ρ=955.05 kg/m³) and is now
accepted for liquid calls and labelled `supercritical-liquid`
in `state()`. The full CoolProp phase enum is mapped in one
place (`phaseKind`: 0 liquid, 1 supercritical, 2
supercritical-gas→`gas`, 3 supercritical-liquid, 4
critical-point, 5 gas, 6 two-phase, 7/8 unknown→reject/label
`unknown`); the §89 mock was aligned to the real build (R410A
80 °C/10 kPa = phase 2, not 1). Owner request in the same round:
every fluid definition now carries an HVAC `warning` text
(flammability class, ammonia toxicity, legacy-refrigerant
status, blend glide, uninhibited-glycol and CoolProp-only
limits), displayed under the Fluid select and updated on every
fluid change — the tool is an HVAC P&ID hydraulic model, and
the warnings say so at the point of selection.
*QA7 note (2027-01-01, §92 locks P17-01…P17-04):* external
accuracy audit of PR #49 found (HIGH) the Psat-fallback message
inverted ("at or above" for P ≤ Psat) — corrected to "at or
below"; (LOW) `state()` at the exact critical point returned
`near-saturation` with a negative EOS cp artifact — now
`critical-point` with homogeneous properties nulled; (LOW) the
table fallback served liquid water below the triple-point
pressure (Antoine guard returns null outside its range) — now
refused below 611.657 Pa; (MEDIUM) the Stage-B smoke was not in
CI and was shallow — it now runs in `.github/workflows/tests.yml`
and covers all 15 refrigerants (liquid @1.5×Psat + vapor
rejection), viscosity anchors, Phase-5 wording, R407C glide,
PsychroLib/HAPropsSI cross-check, molar-mass conversion, abort
recovery, critical-point honesty, and a real drawn pipe through
`sim.js`. Core physics cross-checks in the audit (Darcy–
Weisbach vs hand calc ≤1e-10 Pa, Antoine ≤0.13 K, ISA, Melinder
anchors) verified exact.
*QA8 note (2027-01-01, §93 locks P18-01…P18-04):* re-audit
follow-ups — smoke assertions pinned to hand-computed anchors;
triple-point refusal made consistent across backends (water
only, toFixed(1) wording); bugs.md backfilled (QA7-01…03,
QA8-01). The water ±0.5 K saturation-deadband deferral to the
liquid table (including the vapor-side edge, so 100 °C/1 atm
stays table-served; hard rejection only above Tsat+0.5 K) was
explicitly re-confirmed as the intended QA2 trade-off — a
documented decision, not an oversight.

## A50. Phase 6 direction — OpenModelica importation for long-duration duty studies (2027-01-01)

Owner decision: after Phase 5, add Phase 6 — OpenModelica
importation so a drawing can be run as a long-duration duty study
(owner's motivating case: run the components at full load for one
year and identify what breaks down first). Two-gear architecture
is non-negotiable: the in-app Live sim (instant steady-state,
Phase 4) stays untouched; OpenModelica is the heavyweight *study*
gear reached by export, never a replacement for live interaction
(OM compiles before it computes — incompatible with live
dragging). Importation path, in order: (1) generate Modelica
models from the P&ID topology + component parameters (`.mo` export
opened in OpenModelica/OMEdit); (2) duty-profile/wear workflow —
operating hours per component from simulation results feed
per-component life models (bearing L10, erosion, fouling growth):
OM supplies the duty, life models supply the verdict — a
year-long run is evaluated as steady operating points × duration
profile, not 31.5M fixed steps; (3) results import back into the
app as component stress/life readouts. In-browser FMU/WASM
co-simulation is an explicit stretch goal only if justified by
use. Breakdown prediction must never be presented as the
simulator's raw output: predicted life = duty × named life model,
with the model cited (Formula.md/Assumptions.md same-commit rule).

## A51. Multi-circuit drawings — per-circuit fluids and boundaries (Stage C2)

Each disconnected pipe component is its own circuit (D1) and is
simulated in the same solve with its own fluid state and boundary
(`params.circuits` overrides in `computeNetwork`; per-circuit
editing UI arrives in Stage C3). Geometry scale
(`scaleMmPerUnit`, hence pipe lengths) remains drawing-global. A
per-circuit `fluidId` override away from the drawing fluid clears
any inherited glycol concentration. Unpiped spare elements are not
circuits and never affect routing or readouts. On a
single-circuit drawing, `computeSystem`'s D5 legacy path does not
apply `params.circuits` (it warns); `computeNetwork` applies
circuit 0's override. Pump rises/powers reported by
`computeNetwork` use each circuit's own density. When
`params.circuits` is stated, invalid drawing-global fluid/K
values do not block fully-overriding circuits (refusals name
the circuit); `pipe.fluid` is the single circuit's fluid on
single-circuit drawings. PD relief/back-driven advisories are
judged per single-loop circuit in multi-circuit drawings,
in the flow direction. Zero-circuit drawings refuse deferred
invalid globals instead of succeeding with an invalid fluid.

*Addendum (Stage C3, QA37):* the D5 single-circuit shim is
retired — stated `params.circuits` overrides now apply through
`computeSystem` on single-circuit drawings in both modes (nodal
routing); drawings without stated overrides keep bit-identical
legacy results. The sim bar's Loop picker edits per-circuit
fluid/T/glycol/flow/pressure/roughness/bend-K into
`params.circuits` and registry props `circuit.<i>.<key>` (the
app's existing traceability surface; the Phase-3 scheduler has
never carried sim calculations). Loop pressure is per-circuit;
site elevation stays drawing-global (it is a site altitude, not
a loop property — its ISA readout blanks in circuit scope).

*Addendum (Ultra QA audit, QA38):* only applicable overrides route
a single-circuit drawing nodally — no-op `params.circuits`
entries (`undefined`/empty/out-of-range) never leave the legacy
path and warn exactly as `computeNetwork` warns them. In circuit
scope the ISA mirror is fully decoupled: loop pressure edits
never write the global site elevation, and the elevation control
is disabled (it is a site property). Pump-less stated-flow
circuits are through-flow injection pairs between the first and
last elements: a closed ring splits between the two joining
paths (uniform circulation requires a head element); the warning
names both nodes. *Addendum (QA43):* the nodal solver now charges
branch-end tee junction K at every tee-terminated branch end
(standard per-leg fitting loss; reporting sums the applied
charges per tee). The legacy pattern solvers' trunk-end exemption
is a pattern convention, so `computeNetwork` theta answers differ
from legacy theta goldens by design (independent golden, §132);
unstated single-circuit legacy results are unaffected.

*Addendum (QA45, risks #3/#4/#5):* branch-end charging generalizes
to non-pump junction-end equipment per incident branch (the QA43
per-leg convention); a pump-less closed ring stated flow is the
named first/last injection pair in BOTH routers (unstated rings
route nodally — uniform circulation without a head element is
never presented); a refused pump operating point and blocking
completeness issues lead the app readout (structured
`operatingPoint.reason` / `blockingIssues`), with manual figures
labelled as solutions. *Correction
(QA46, Ultra QA HIGH-1):* the branch-end generalization to
non-pump equipment is reverted — tees only (QA43); junction-end
equipment is excluded from nodal laws with named warnings (C1b
deferral), and junction-end head drops apply per-leg in the
head walk (§134).


## A52. Stage D1 room loads — psychrometric basis, load separation, supply sizing (2027-01-02, revised QA58)

Stage D1 (`STAGE-D-SCOPE.md` §4, decisions S1–S6 confirmed 2027-01-02)
adds the first thermal calculation: space and coil loads and the
required supply airflow (F23).

- **Load separation.** Space load = internal gains only (what the supply
  air removes). Outdoor air is an AHU/coil load, reported separately and
  summed into the coil load. It does **not** size the room supply airflow
  and is not a direct space load. (QA58 corrected the first revision,
  which folded outdoor air into the room load and oversized the supply
  airflow by ~35 % at the G1 case, 1844.7 → 1366.2 m³/h.)
- **Basis of moist-air state.** All humidity ratio, enthalpy and dew
  point values come from the vendored PsychroLib (A49). Design humidity
  is stored as RH (S2); W is derived, never stored.
- **PsychroLib enhancement-factor basis (VERIFY).** PsychroLib's RH→W
  conversion omits the enhancement factor f (ASHRAE 2017 applies
  f ≈ 1.0041 at 1 atm, 24 °C). Measured 2027-01-02: PsychroLib saturation
  pressure at 24 °C is 2985.127 Pa (matches the Hyland–Wexler form
  exactly), and its W is 0.4 % below the f-inclusive value. Effect: coil
  total load 0.10 % and coil latent load 0.35 % versus the f-inclusive
  reference. The vendored primary is kept (A49, no silent swap). Locks:
  PsychroLib basis to 1e-6; f-inclusive reference to 0.5 %.
- **Density and humid heat.** Moist-air density uses the ideal-gas
  mixture relation with p_v recovered from W; humid specific heat uses
  the ASHRAE form 1006 + 1860·W J/(kg_da·K). Both are closed forms,
  locked against independent values; no air constant is tuned.
  `airDensityAndCp` returns null for non-physical inputs.
- **Ventilation load split.** Outdoor-air total load is the exact enthalpy
  difference times the dry-air mass flow; the sensible part uses the
  room-state humid heat; the latent part is the remainder, so sensible
  plus latent reconciles exactly to ṁ·Δh. This is a modelling convention,
  stated so the split is auditable.
- **Supply airflow basis (VERIFY).** Sized from the space sensible load
  at the room-state density and humid heat, with the (1+W) dry-to-moist
  volume correction. The supply-air density is higher: at 13 °C and the
  room W, ρ is 1.2267 kg/m³ against 1.1813 kg/m³ at 24 °C, a **+3.8 %**
  density difference. The actual supply volume is therefore about 3.7 %
  lower than the room-state figure, so the room-state basis is
  conservative (it oversizes the supply by that margin). The basis is
  stated, not silently substituted.
- **Supply feasibility (QA58).** The implied supply humidity comes from
  an enthalpy balance over the space. It is flagged infeasible if it is
  negative or exceeds saturation at the supply temperature. At the G1
  case it is 8.41 g/kg against a saturation limit of 9.33 g/kg (feasible).
- **Over-ventilation (QA59).** The outdoor-air dry-air mass flow must not
  exceed the supply dry-air mass flow; otherwise the return-air flow would
  be negative and the case is infeasible, even though the enthalpy balance
  closes algebraically.
- **Sign convention.** Heat into the space is positive. Colder or drier
  outdoor air reduces the load (signed negative) and is never clipped.
- **Honesty.** SHR and supply airflow are null with a named reason when
  undefined. SHR outside [0, 1] is reported with a warning. Zero
  ventilation is valid and warned.
- **Not assumed in D1.** Internal gains are user-stated design values, not
  derived from occupancy, lighting or equipment schedules. No envelope or
  solar model and no code-compliance check (ASHRAE 55/62.1). Infiltration
  is not modelled as a separate term.

## A53. Stage D2a dry cooling coil — counterflow ε-NTU, dry-coil validity (2027-01-02)

Stage D2a (`STAGE-D-SCOPE.md` §4, decision S4 = NTU–effectiveness, confirmed
2027-01-02) adds the dry (sensible-only) cooling coil (F24).

- **Geometry (A53a, revised D2b).** The dry coil is cross-flow with one fluid
  mixed (water in tubes, mixed per row; air unmixed), the standard finned-coil
  arrangement. This replaces the earlier counterflow approximation. The
  both-unmixed arrangement is not modelled (later slice).
- **Conductance.** UA is a user input (W/K). No correlation for UA from
  geometry is assumed.
- **Water side.** Water density and cp are supplied by the caller (from the
  fluid layer, or explicitly). The coil engine does not read a water table.
  The golden uses cp = 4190 J/(kg·K) explicitly.
- **Dry/wet regime (A53b, VERIFY).** The coil is dry when the water inlet is at
  or above the entering-air dew point (or RH = 0). Below it, the wet model
  applies: enthalpy-potential contact-factor with the coil surface taken as
  saturated at the water inlet (apparatus dew point). This is an approximation.
  Its known limits: (i) the dry and wet results differ at the dew point (wet
  includes latent duty, so the duty steps up as the water inlet crosses the
  dew point); (ii) the sensible/latent split is approximate; (iii) the ADP is
  taken at the water inlet rather than solved from the coil's surface-temperature
  profile. Validate against manufacturer coil data before design use.
- **Humidity.** In a dry coil the humidity ratio passes through unchanged.
  The latent duty is zero by construction, and the sensible duty is the
  total duty.
- **Dry-air and missing-dew-point gate (QA63).** RH = 0 is dry air, so the
  wet-coil check is skipped. If RH > 0 and `airProperties` returns no dew
  point, the coil is refused rather than compared against 0 °C.
- **Water freeze gate (A53c).** A water inlet at or below the freeze point is
  refused. The freeze point defaults to 0 °C (plain water) and can be supplied
  by the caller for glycol or brine (`water.freezePointC`). The freeze point is
  a caller input, not a fluid-table lookup, so a wrong value is the caller's
  responsibility.
- **Honesty.** Invalid geometry, flows and states refuse explicitly. A coil
  with no cooling driving force refuses. The energy balance is reported as a
  residual rather than assumed.

## A54. Stage P1 attachable probes — readout semantics (2027-01-04)

Probes (`js/probes.js`, `editor` probe tool) are readouts attached to a pipe
connection at a fraction of its route length. They add no calculation.

- **Velocity, flow, Reynolds number, nominal diameter:** the solver's per-pipe
  record, unchanged. The diameter is the nominal DN value, the same basis as
  the solver (see the Schedule 40/80 follow-up, which may change it).
- **Temperature:** the set fluid temperature. No heat exchange is modelled along
  a pipe, so it is the same everywhere on the pipe. Labelled in the readout.
- **Pressure:** the system pressure input (absolute). It is NOT a local
  pressure: the solver does not yet give a pressure at each point along a pipe
  (Stage P2). Labelled in the readout.
- **Fluid properties (density, dynamic viscosity, specific heat):** from
  `PID_FLUIDS.properties` at the set temperature and system pressure, with the
  solver's glycol concentration for glycol fluids. Refusals are shown verbatim.
- **Not saved:** probes live in the editor session; they are not written to the
  diagram file yet.
- **Live sim must be on** for values to show; otherwise the readout says so.

## A55. Pipe ID basis — nominal default, schedule options (2027-01-04)

- **Default is nominal DN.** Existing results are unchanged until the user
  picks Schedule 40 or 80.
- **Source.** Schedule 40 and 80 outside diameters and wall thicknesses are
  from ASME B36.10M (inches), transcribed into `js/pipe-schedule.js`. These are
  standard published values, not measurements of a specific pipe. Verify against
  the pipe specification before design use.
- **Pipe-wall and roughness.** Roughness is the same for all bases. Only the
  flow area and the Δp scaling change.
- **Coverage.** DN15 to DN300 only. Other sizes, and untagged pipes, fall back
  to the nominal DN, and the app says which pipes fell back.
- **Cross-check.** Friction and velocity in the solver use the chosen diameter
  exactly as they use the nominal one. Nothing else in the model changes.

