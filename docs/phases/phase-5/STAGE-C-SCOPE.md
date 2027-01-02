# Stage C scope — multi-loop node–branch network solver (2027-01-01)

**Status: SCOPED, not built.** This document defines the slice so the
build can start from agreed decisions. No code changes in the scoping
commit. Roadmap context: Stage A (close PR #48) ✅ merged `b5528ec`;
Stage B (real-WASM smoke + CI) ✅ merged `a6badc7`; **Stage C is this
document**; Stage D (thermal/energy-balance modules + room design
conditions) and Stage E (brine, air/duct, cycles, OpenModelica export)
follow after.

## 1. Objective

Generalise the hydraulic solver from *one supported pattern per
drawing* to a **domain-agnostic multi-loop node–branch network
solver**: any connected pipe network the user can draw is solved as a
network (junction heads/flows from continuity + branch
pressure-drop/head curves), and **several independent circuits on one
drawing are solved in one pass, each with its own fluid state and
boundary condition**. Circuits stay hydraulically independent in
Stage C; thermal coupling through equipment (chiller, HX, coils) is
Stage D's `coupling ports`, stubbed in C3 only.

Hard constraint carried from every prior slice: **honesty doctrine** —
unsupported or unsolvable states fail with an explicit reason, never a
fabricated operating point; and **single-circuit results stay
bit-identical** (the existing 758-lock suite is the regression net).

## 2. Where the solver stands today (evidence)

| Capability | Today | Evidence |
|---|---|---|
| Per-pipe Δp at stated flow | ✅ | `computeConnections` (`js/sim.js:144`) over `calc.js` primitives (`frictionFactor`, `pipePressureDrop`, `orificeDp`) |
| Topology patterns | Series open/closed loop; two-junction/three-path (trunk-pumps, parallel-pumps, branch-pumps) | `detectTopology` (`js/sim.js:470`) |
| Multiple pump circuits | ❌ explicit rejection | "multiple separate pump circuits — this slice solves one circuit at a time" (`js/sim.js`, `detectTopology` components stage) |
| Arbitrary junctions/meshes | ❌ explicit rejection | "branching topology is not a supported pattern … supported: single series loop, or two parallel branches between two junctions" |
| Junction elements | Tee junctions only; non-tee rejected | `teeKForPorts`/`junctionK` (`js/sim.js:365-375`) |
| Operating point | ✅ bisection on pump ∩ system curve (series; trunk/branch splits via head equality) | `computeSystem` (`js/sim.js:813`), `bisectFn`/`expandBracket` |
| Fluid state | **One global state per drawing** (`fluidId, temperatureC, pressurePa, flowM3h` in one params object) | `cleanParams` (`js/sim.js:123`), app scenario registry |
| Fabricated-point guard | ✅ residual check at finish | `finishSolved` doctrine (CRIT-02/03 in `bugs.md`) |

The pattern matcher (`detectTopology`) is the ceiling: it *classifies*
a drawing into one of a few shapes and refuses everything else. The
graph it already builds (adjacency, edges, resolved equipment values)
is exactly the input a general network solver needs — Stage C keeps
the graph, replaces the classifier.

## 3. Proposed architecture

### 3.1 Graph model (mostly reused)

- **Nodes** = equipment elements (and their ports where orientation
  matters, as today via `endpointPort`).
- **Branches** = completed pipes between elements, each with a
  signed Δp(Q) law assembled from the existing primitives:
  pipe friction + minors (`calc.js`), valve Cv/K and junction losses
  (`EQUIP.valuesFor`, `junctionK`), pump **head** curves as negative
  Δp(Q) along the branch orientation (`pumpSign` generalises to
  branch orientation).
- The `detectTopology` graph build (adjacency/edges/`resolved`)
  becomes `buildNetworkGraph` — same hostile-input hardening, no
  pattern classification.

### 3.2 Circuits (new concept, auto-detected)

- A **circuit** = one connected component of the pipe graph
  (today's `components`). No new drawing semantics: if it connects,
  it's one circuit; if it's disconnected, it's another circuit or an
  explicit error (island with no boundary condition).
- Each circuit carries its **own parameter set**:
  `{ fluidId, temperatureC, pressurePa, concentration?, boundary }`
  where `boundary` is one of:
  - `{ mode: 'pump' }` — operating point solved from pump curve(s)
    in the circuit (default when the circuit contains a pump), or
  - `{ mode: 'flow', flowM3h }` — stated total flow (entering branch
    splits are solved, not stated).
  A circuit with neither pump nor stated flow → explicit error
  ("no boundary condition"), never an invented flow.

### 3.3 Numerical method

**Nodal-head Newton** (unknowns: junction heads; equations: continuity
ΣQ = 0 at every free node; branch Q from its Δp(Q)/head(Q) law,
inverted per branch — quadratic-region branches invert analytically,
pump branches by the existing bracketed bisection). Rationale over
loop-flow Hardy–Cross: pumps as head sources fit naturally, meshes
and trees are the same code path, and the existing
`bisectFn`/`expandBracket` helpers (BF-02/SIM-08 hardened) are reused
for branch inversions. Convergence guardrails, mirroring current
doctrine:

- Finish check: max nodal imbalance and head residuals below scaled
  tolerance, else explicit failure (generalises `finishSolved`).
- Singular systems (pump-less closed ring with no flow boundary,
  single-node-dangling branches) → explicit reasons, enumerated in
  tests, never a least-squares guess.
- Bracket failures inside pump curves (curve exhausted) propagate as
  the existing NaN-aware path — a branch that cannot deliver its
  inverted flow makes the *circuit* fail honestly.

### 3.4 API shape

```js
computeNetwork(items, elements, paramsByCircuit)
// paramsByCircuit: { [circuitId]: {fluidId, temperatureC, pressurePa,
//   concentration?, boundary:{mode:'flow',flowM3h}|{mode:'pump'} } }
//   circuitId: stable id from the anchor element (pump uid else
//   lexicographically-first node uid) — deterministic, host-independent.
// returns { ok, circuits: [{ id, nodes, branches, ok/error,
//   fluid, totals, operatingPoint?, branchResults[], warnings[] }],
//   warnings[] }
```

`computeSystem` becomes a shim: single-circuit case delegates to
`computeNetwork` and re-shapes the result to today's contract, so the
app and all 758 locks keep working bit-identically. Whether the shim
path must be bit-identical or merely tolerance-identical is decision
D5 below.

### 3.5 Scheduler/dependency integration (outline; built in C3)

Per-circuit calculations register as separate property-graph nodes
(Phase 3 scheduler, traceability via `traceFor`), so a circuit's
failure invalidates only its own readouts. The global scenario
registry gains per-circuit parameter groups (see §5 C3).

## 4. Slice breakdown

### C1 — solver core (engine only, no UI)
- `buildNetworkGraph` extracted from `detectTopology`; nodal solver
  for **one** circuit of arbitrary topology (series/branch patterns
  become special cases, verified against existing goldens).
- `computeNetwork` API with per-circuit params; `computeSystem` shim.
- Goldens computed **before** implementation (standing rule —
  expected values never tuned to code output):
  - 3-junction mesh with analytic flow split (equal-head conductances,
    hand-derived branch flows),
  - closed ring with one pump (operating point by hand iteration),
  - uneven parallel branches (flow split by equal Δp, hand-solved),
  - regression: every existing single-circuit lock unchanged.
- Failure-mode locks: island node, pump-less ring without boundary,
  reversed pumps in one branch, curve-exhausted inversion.

### C2 — multiple circuits (engine + minimal readout)
- All circuits on a drawing solved in one `computeNetwork` call;
  per-circuit fluid states (two circuits, different fluids/T/P —
  e.g. water loop + EG loop on one drawing).
- `detectTopology`'s "multiple separate pump circuits" rejection
  retired; islands/self-loops keep explicit reasons.
- App readout lists per-circuit totals/status (no per-circuit editing
  UI yet — parameters come from the registry defaults per circuit,
  see D2/D3).
  **Landed (§113 P38, QA25 §114 P39, QA26 §115 P40, QA27 §116 P41, QA28 §117 P42, QA29 §118 P43, QA30 §119 P44, QA31 §120 P45, QA32 §121 P46, QA33 §122 P47, QA34 §123 P48, QA35 §124 P49, QA36 §125 P50):** per-circuit fluids/boundaries via
  `params.circuits`; `computeSystem` routes multi-circuit drawings
  nodally in both modes (nodal failure → legacy fallback with
  warning, hard error when injections stated); readout lists loops;
  `circuitSummaries` on both solver returns.

### C3 — integration (UI + scheduler)
- Per-circuit scenario editing in the sim bar (circuit picker;
  fluid/T/P/concentration/boundary per circuit; Pressure/Elevation
  ISA mirror becomes per-circuit).
- Scheduler registration + traceability per circuit; readout and
  inspector consume `computeNetwork` directly (shim retired).
- **Coupling-port stub only:** circuits expose named boundary nodes
  where Stage D will attach HX/chiller thermal links. No duty math.
  **Landed (§126 P51, QA37):** Loop picker + per-circuit editing
  (fluid/T/glycol/flow/pressure/roughness/bend-K) into
  `params.circuits` and registry props `circuit.<i>.<key>` with
  per-circuit traceability (the app's scenario registry is its
  traceability surface — the Phase-3 scheduler never carried sim
  calculations); `computeSystem` routes nodally whenever circuits
  are stated (both modes, single-circuit included — D5 shim
  retired, unstated results bit-identical); `boundaryNodes`
  coupling-port stub on every summary; per-loop ΣΔp/boundary/
  stated-flow readout. Loop pressure is per-circuit; site
  elevation remains drawing-global by design (site altitude, not
  a loop property). Acceptance met browser-independently
  (locks + smoke); browser click-through still pending its runner.
  Ultra QA audit fixes landed as QA38 (§127 P52): glycol-switch
  concentration commit, `system.error` readout, solved-flow
  headline, drawing-lifecycle resets + signature remapping,
  units/ISA scope isolation, registry-refusal restore +
  `circuit.<i>.*` subscriber folding, applicable-only routing
  trigger, picker component fallback. Re-audit fixes QA39 (§128
  P53): instance parse export revives the subscriber, pre-solve
  signature-first remap, refusal snap-back, sub-zero domains,
  glycol-badge scoping + adapter circuit-prop purge. Conditional
  pass follow-ups QA40 (§129 P54): remap-time registry sync +
  seed-echo suppression + fluid-handler repaint. QA41 (§130 P55):
  picker refreshes from components on the refusal path too. QA42
  (§131 P56): scoped widgets repaint on same-index occupant
  shifts after deletions. QA43 (§132 P57): nodal branch-end tee
  K charged per-leg with reconciled reporting (independent
  golden); legacy trunk exemption retained as pattern convention.
  QA44: jsdom DOM integration runner (`tests/browser-dom.mjs`)
  covers sim-bar interactions end-to-end; true-browser
  click-through (layout/canvas/WASM) still pending. QA45 (§133
  P58): pump-less closed rings route nodally with junction-end
  equipment charged per-leg (golden-backed); solve refusals and
  blocking completeness lead the readout via structured
  `operatingPoint.reason` / `blockingIssues`. QA46 (§134 P59,
  Ultra QA): tee-only branch-end charging restored (non-tee
  junction equipment excluded with named warnings); per-leg
  head-walk drops; no duplicated readout notices; null net
  rendered honestly. QA47 (§135 P60, Ultra QA round 3):
  pump-domain-anchored branch inversion (points curves with
  minQ>0 solve nodally); common-flow scalar operating point for
  series pumps; canonical downstream-face interior heads.
  QA48 (§136 P61, Ultra QA round 4): depicted-curve domains
  enforced at every nodal entry point (warm-start walks and
  seeds clamped into the branch pump domain) with multi-start
  Newton and a bracketed single-unknown fallback — short-pipe,
  parallel and series depicted networks and parallel-parametric
  trunks solve nodally; pure-ring datum stores its downstream
  face; multi-loop headline omits the null-scalar token.
  QA49 (§137 P62, Ultra QA round 5): Newton attempts isolated
  (branch.lastQ snapshot/restore + pumpPref-consistent bisect
  reset + residual-based bisection stop) — equal parallel
  depicted pumps solve across the minQ sweep; scalar operating
  flow collapses only for same-branch series pumps (parallel
  totals are pump-flow sums, scalar null). QA50 (§138 P63,
  Ultra QA round 6): bisect seeding is NaN-reset (pumpPref always
  decisive, orientation-independent); totalFlowM3h defined only
  for clean parallel banks (per-branch representatives) — booster
  and mixed series-parallel topologies report null instead of a
  double-counted sum. QA51 (§139 P64, Ultra QA round 7): the
  clean-bank total additionally requires same-directed-sense pump
  branches and a non-pump return path between the pair (trunk
  booster / opposing-pump banks report null); reported pumpRisePa
  is the unsigned sum (signed kept for loop balances); rated-dp
  water-density basis documented (F7/A13b). QA52 (§140 P65,
  Ultra QA round 8): on single loops reported pumpRisePa is the
  flow-direction net rise (balance identities hold by
  construction); parallel deadhead refusals name the
  deadheaded/back-driven pump; branch-identity keys are
  JSON-serialized (separator-hostile ids safe). QA53 (§141 P66,
  Ultra QA round 9): deadhead diagnosis restricted to
  same-directed siblings with runout distinguished from deadhead
  by imposed-drop position; multi-circuit totals.pumpRisePa
  equals the sum of per-circuit reported values. QA54 (§142
  P67, Ultra QA round 10 CRITICAL fuzz catch): pumpPref root
  selection is decisive and phantom reverse-flow roots are
  rejected on pump-circulation circuits — parallel-pump solves
  are input-order invariant (seeded fuzz locked); injection-
  imposed reverse flow remains modelled + warned. QA55 (§143
  P68, Ultra QA round 11): bisect48 refines finite-window edges
  so depicted-curve roots hiding in evaluability-boundary
  slivers are bracketed under either datum orientation. QA56
  (§144 P69, round-12 follow-up): the island datum is canonical
  (lowest junction uid) so solves are input-order invariant by
  construction, and bisect48 refinement is edge-only (finite<->
  unevaluable binary search), capping refusal scan cost.

## 5. Non-goals (explicit)

Thermal/energy balance, equipment duties, room/zone loads (Stage D);
two-phase flow; transients; air-side ducts (different branch law —
later stage); vapour-compression cycles; OpenModelica (Phase 6);
any change to fluids property models (`js/fluids.js` untouched).

## 6. Owner decisions — CONFIRMED 2027-01-01

- **D1 — Circuit identity: CONFIRMED (auto components).** A loop is
  whatever is disconnected: each connected pipe component is its own
  circuit and is live-simulated — e.g. elements connected through a
  chiller form another circuit with its own state, solved alongside
  the first. No user grouping.
- **D2 — Default boundary: CONFIRMED (recommended).** Pump-solve
  when the circuit contains a pump, else stated flow.
- **D3 — C2 parameter UI: CONFIRMED (recommended).** Engine accepts
  per-circuit params in C2; editing UI in C3.
- **D4 — Vocabulary: CONFIRMED (recommended).** "Circuit" in
  code/API/reasons; "Loop" in UI labels.
- **D5 — Shim fidelity: CONFIRMED (recommended).** Bit-identical
  single-circuit results through the shim; any intentional numeric
  change needs its own golden justification.

Open inside C1 (not owner decisions): the arbitrary-junction K rule
(§7) — element-supplied K with tee presets, explicit refusal
otherwise, to be locked in C1 tests.

## 7. Risks

- **Convergence** on meshed networks with pump curves (non-monotonic
  branch laws): mitigated by bracketed branch inversion + finish
  residual check; worst case is an honest failure, by design.
- **Junction-loss modelling** at arbitrary junctions: today only tee
  K exists (`teeKForPorts`). C1b rule (landed): junction elements
  contribute no loss in the nodal branch laws (port-pair loss
  modelling deferred to C2/C3); interior degree-2 elements are
  charged by their through-path ports, as in the legacy path
  evaluation. Degree ≥ 4 / non-tee junctions solve nodally under
  this rule (junction components reported skipped with the reason;
  a pump at a junction warns explicitly).
- **Regression:** the shim + 758 locks are the net; any intentional
  numeric change needs its own golden justification (never tune
  expected values to new output).
- **Scope creep toward Stage D:** resisted by the coupling-port stub
  boundary — C3 ends where duty math would begin.
- **Known pre-existing graph edges (QA9 stress audit, deferred to
  C1b adoption, behaviour-identical today):** element missing `uid`
  writes `byUid["undefined"]`; a lone self-loop node reports "no
  completed pipe connections" instead of the self-loop reason;
  duplicate element UIDs overwrite silently (last wins). Guard when
  `buildNetworkGraph` becomes the production path, with locks.
  **C1b landed (§97 P22-07):** `computeNetwork` dedupes element UIDs
  first-wins with a warning and excludes self-loop /
  unknown-or-missing-endpoint connections explicitly; legacy
  `buildNetworkGraph` / `detectTopology` behaviour is unchanged.
- **Performance:** `detectTopology`'s legacy walk was O(N²)
  (`compEdges()` recomputed per step — QA9-01 hoists it); the C1b
  nodal solver must use Set/Map membership and precomputed counts,
  never per-step linear scans (stress: 20 000-node chain graph build
  117 ms vs legacy classification 92 s). The C1b nodal solver
  follows the same discipline (Set membership for visited edges,
  analytic Jacobian over junctions only, 600k branch-law evaluation
  budget → explicit error instead of a hang).
- **QA10 stress fixes (PR #53 audit):** per-pipe statics precomputed
  once + direct `calc` calls (fluid props fetched once per solve, not
  per probe — R134a mesh 50 s → ~20 ms with a smoke timing guard),
  analytic Jacobian (`dQ/dH = 1/(dLaw/dQ)`), spanning-tree warm start,
  strict-decrease line search, and two-sided root preference for
  non-monotone pump branches. Local rerun: 200/200 random injection
  meshes (KCL ≤ 1e-10 rel) and 120/120 pumped cases converge; 6×6 and
  8×8 grids solve in ~10–30 ms (table backend).
- **PD pumps are fixed-flow boundaries (A14)** in the nodal solver:
  branch flow pinned at dir × rated flow (conflicting PD flows in one
  branch are an explicit error); the PD pressure jump is recovered
  from the branch head balance, excluded from `pumpRisePa`, and
  forces `netPa` to null.
- **`totals.netPa` is meaningful only for a single unbranched loop**
  of curve pumps (signed rises): branched networks sum every
  pipe once, so rise−loss is not a balance there — report null and
  use heads/flows. Pump rises are signed vs branch traversal, and the
  single-loop balance is signed by the loop flow direction (QA11-01:
  a reversed-traversal loop balances to ~0, not −2×losses).
- **PD pressure zones (QA11-04):** a PD pump as sole bridge splits the
  circuit into independent pressure zones (one head datum each); zone
  injection balance vs the PD cut flow is checked explicitly with a
  named diagnostic, and consistent zones solve independently.
- **Head-to-head plumbing (QA12):** discharge-to-discharge /
  suction-to-suction edges reverse the downstream pump (signed
  rise subtracts) and warn per edge — never silent aiding.
- **PD relief advisory (QA12):** on a single loop, required rise
  (loop losses at the fixed flow) above `ratedPressureRiseKpa`
  warns with magnitudes; PD shaft power stays excluded (A14).
- **Reverse-flow pump operation** is approximate: the curve is
  evaluated at |Q| and a solution flow opposite the discharge
  direction warns explicitly (QA10 LOW, accepted for C1b).

## 8. Acceptance criteria (per slice)

- C1: existing suite unchanged-green; new hand-calc mesh/ring/split
  goldens pass; failure-mode locks pass; smoke-wasm extended with one
  mesh case (real engine). Formula.md F15 addendum + binder entry.
- C2: two-circuit drawing (different fluids) solves both circuits in
  one call with independent totals; island/self-loop reasons locked.
- C3: per-circuit editing live in UI; traceability per circuit;
  shim retired; browser-independent locks + smoke only (browser
  click-through still pending its runner).

## Appendix A — C1b mesh golden (computed 2027-01-01, pre-implementation)

Independent Python nodal solve (iterated Colebrook, Newton on heads;
continuity residuals ~1e-13 m³/s) — expected values for C1b tests,
never tuned to solver output. Network: square mesh S–A–T (top),
S–B–T (bottom), A–B cross-link; all DN50, roughness 0.045 mm,
minors K=0; water 20 °C nominal (ρ=998.2 kg/m³, μ=1.002e-3 Pa·s).
Boundary: inflow 18 m³/h at S, outflow at T. Branch lengths:
S–A 10 m, A–T 10 m, S–B 20 m, B–T 10 m, A–B 5 m.

| Branch | L (m) | Q (m³/h) | ΔP (Pa) |
|---|---|---|---|
| S–A | 10 | 10.6132 | 5071.33 |
| A–T | 10 | 9.0500 | 3760.25 |
| S–B | 20 | 7.3868 | 5148.65 |
| B–T | 10 | 8.9500 | 3682.92 |
| A–B | 5 | 1.5633 (A→B) | 77.33 |

Junction heads (T = 0 reference): HS = 8831.57 Pa, HA = 3760.25 Pa,
HB = 3682.92 Pa. Required S–T ΔP = **8831.57 Pa**.

**Haaland basis (QA9 correction, 2027-01-01):** the table above is
Colebrook–White, but `js/calc.js` — which C1b must reuse under D5
(bit-identical) — implements Haaland. Re-solving the identical mesh
through `calc.pipePressureDrop` (verified 2027-01-01, residuals
~1e-14 m³/s): HS = **8725.56 Pa**, HA = 3714.75 Pa, HB = 3638.59 Pa;
branch flows Q = 10.6102 / 9.0497 / 7.3898 / 8.9503 / 1.5605 m³/h
(agree with Colebrook within 0.5 %); branch ΔP = 5010.81 / 3714.75 /
5086.97 / 3638.59 / 76.16 Pa (−1.2 % vs Colebrook — Haaland's known
offset, cf. Formula F3). **C1b acceptance:** against the
**Haaland-basis values within ±0.5 %** (flows and heads); the
Colebrook table stands as the physics reference (±2 % on heads/ΔP).
Do not "fix" `calc.js` to Colebrook to chase this table — D5 forbids
it.

## Appendix B — C1b segment + uneven-parallel goldens (2027-01-01, pre-implementation)

Same independent method as Appendix A: nodal Newton through
`calc.pipePressureDrop` (Haaland) with `js/fluids.js` water @ 20 °C
properties (ρ = 998.2 kg/m³, μ = 1.002e-3 Pa·s), continuity residuals
~1e-13 m³/s. Roughness 0.045 mm, minors K = 0 throughout.

**Segment:** trunk S–A 6 m; parallel A–B via C (8 + 8 m) and via D
(5 + 5 m); trunk B–T 6 m; all DN50; inflow 20 m³/h at S, out at T.

| Branch | Q (m³/h) | ΔP (Pa) |
|---|---|---|
| S–A | 20.0000 | 10064.10 |
| A–C | 8.7578 | 2794.62 |
| C–B | 8.7578 | 2794.62 |
| A–D | 11.2422 | 2794.62 |
| D–B | 11.2422 | 2794.62 |
| B–T | 20.0000 | 10064.10 |

Heads (T = 0): HS = **25717.45 Pa**, HA = 15653.34 Pa, HB = 10064.10 Pa.

**Uneven parallel:** trunk S–A 4 m DN50; three A–B branches via C
(5 + 5 m DN40), via D (12 + 12 m DN50), via E (3 + 3 m DN65); trunk
B–T 4 m DN50; inflow 24 m³/h at S, out at T. All three branches see
the same A–B drop (942.42 Pa) — the split is by resistance.

| Branch | Q (m³/h) | ΔP (Pa) |
|---|---|---|
| S–A | 24.0000 | 9537.20 |
| A–C / C–B (DN40) | 3.4571 ea. | 942.42 ea. |
| A–D / D–B (DN50) | 3.9026 ea. | 942.42 ea. |
| A–E / E–B (DN65) | 16.6403 ea. | 942.42 ea. |
| B–T | 24.0000 | 9537.20 |

Heads (T = 0): HS = **20959.23 Pa**, HA = 11422.03 Pa, HB = 9537.20 Pa.
C1b acceptance: ±0.5 % on flows, drops and head differences (§97
P22-02/P22-03).
