# Phase 5 — Engineering (HVAC) calculation modules

**Status: in progress — Stage D scoped + decisions confirmed 2027-01-02 (`STAGE-D-SCOPE.md`); Stage D1 room load engine landed (`js/thermal.js`, F23/A52, §145 P70-01…28; PR #58 merged); Stage D2a/D2b cooling coil landed (F24/A53, §146 P71-01…21; QA63/QA64 fixes); Stage D5 room + coil readout panel landed (`js/thermal-ui.js`, §147 P72-01…10; readout only, not saved to the diagram; room→coil mixing and port labels still open); Stage P1 attachable probes landed (velocity, flow, temperature, pressure as system input, fluid properties; A54; §148 P73-01…08; not saved to the diagram; local pressure is Stage P2); pipe ID basis selector landed (nominal default; Schedule 40 and Schedule 80 inner diameters, F25/A55, §149 P74-01…06); suite 1058/0; slice 1 landed 2027-01-01 (CoolProp rank-0 backend + `pressurePa` input + PsychroLib facade, §80), slice 2a landed 2027-01-01 (AbstractState `state()` API + HAPropsSI cross-check, §81), slice 2b landed 2027-01-01 (Pressure/Elevation sim-bar fields, ISA mirrors, §82); QA round 1 landed 2027-01-01 (§83), QA round 2 landed 2027-01-01 (§84), QA round 3 landed 2027-01-01 (§85 — Gemini external-audit fixes P10-01…P10-10), QA round 4 landed 2027-01-01 (§86 — Gemini re-audit fixes P11-01…P11-06); slice 3 decision: INCOMP build swap evaluated against genuine official 8.2.0 artifacts and rejected on evidence — no code change (§87 P12-01); slice 4 landed 2027-01-01 (15 refrigerant registrations, §88 P13-01…P13-06); QA5 audit fixes on PR #48 (§89 P14-01…P14-04); QA6 handoff (full Phase enum P15-01…P15-04 + per-fluid HVAC warnings P15-05/P15-06, §90); PR #48 merged `b5528ec`; Stage B landed 2027-01-01 (real-WASM smoke harness `tests/smoke-wasm.mjs`, §91 P16-01/P16-02); QA7 audit fixes on PR #49 (§92 P17-01…P17-04); QA8 re-audit follow-ups (§93 P18-01…P18-04); Stage C scoped 2027-01-01 (`STAGE-C-SCOPE.md`, §94 P19-01/P19-02); Stage C1a landed (buildNetworkGraph extraction, §95); QA9 stress follow-ups (§96 P21-01…P21-03; suite 766/0); Stage C1b landed 2027-01-01 (nodal `computeNetwork` + D5 manual-mode shim, §97 P22-01…P22-08; suite 774/0); QA10 audit fixes on PR #53 (§98 P23-01…P23-13; suite 787/0, smoke 23/23); QA11 EVP re-audit fixes (§99 P24-01…P24-06; suite 793/0); QA12 audit fixes (§100 P25-01…P25-11); QA13 nits (§102 P27), §101 manual-path advisories (P26), QA14 bot round-1 follow-ups (§103 P28), QA15 bot round-2 follow-ups (§104 P29), QA16 bot round-3 follow-ups (§105 P30), QA17 systemIssues allowlist (§106 P31), QA18 bot round-4 follow-ups (§107 P32), QA19 bot round-5 follow-ups (§108 P33), QA20 nodal audit + bot round-6 follow-ups (§109 P34), QA21 re-audit approval follow-up (§110 P35), QA22 bot round-7 follow-up (§111 P36), QA23 bot round-8 follow-up (§112 P37), C2 multi-circuit landed (§113 P38), bot C2-round follow-ups (§114 P39), QA26 tertiary C2 audit fixes (§115 P40), bot-87caddf Low closures (§116 P41), bot-352f242 Low closures (§117 P42), bot-3476810 Low closures (§118 P43), bot-43df575 Low closures (§119 P44), bot-c2dce04 dispositions (§120 P45), Gemini-Hydrogen re-audit fixes (§121 P46), bot-c896f5c High/Medium fixes (§122 P47), bot-44d8157 Medium fixes (§123 P48), bot-521d65c Low closures (§124 P49), bot-c397727 Low closures (§125 P50), Stage C3 integration (§126 P51), Ultra QA audit fixes (§127 P52), Ultra QA re-audit fixes (§128 P53), conditional-pass follow-ups (§129 P54), refusal-path picker fix (§130 P55), occupant-shift repaint (§131 P56), nodal tee-K (§132 P57), solver-refusal honesty + pump-less ring routing + blocking completeness (§133 P58), QA46 (§134 P59), QA47 (§135 P60), QA48 (§136 P61 — depicted-curve domains at every nodal entry point, multi-start Newton, pure-ring datum face, headline scalar omission), QA49 (§137 P62 — attempt-isolated Newton state, series-only scalar collapse), QA50 (§138 P63 — orientation-independent bisect seeding, clean-bank totals), QA51 (§139 P64 — directed/passive clean-bank conditions, unsigned pump-rise reporting, rated-dp density basis documented), QA52 (§140 P65 — single-loop net pump-rise identities, deadhead identification, JSON branch keys), QA53 (§141 P66 — same-direction deadhead subgroups, multi-circuit totals reconciliation), QA54 (§142 P67 — decisive forward-root selection + phantom-root rejection, fuzz order-invariance locks), QA55 (§143 P68 — bisect window-edge refinement for depicted REV roots), QA56 (§144 P69 — canonical uid datum + edge-only bisect refinement, round-12 follow-up); suite 983/0, DOM integration 28/28 (QA45–QA56).** No HVAC relationships in the engine
core (plan §9) — engineering modules register properties/calculations
with the Phase 1 registry via the Phase 3 scheduler.

Scope (per `DEPENDENCY_ENGINE_PLAN.md` + `Research.md`): coils, pumps,
chillers, pipe/duct runs, valves… as registered calculations over
classified properties, fluids via CoolProp. Generic demonstration
graph first; real modules only once the foundation is stable.

**Sourcing decision (2027-01-01, A49):** CoolProp is *imported* —
the official JS/WASM build (~10.4 MB) vendored under
`public-assets/`, registered rank-0 in `fluids.js` behind a
prefetch cache, tables demoted to fallback. PsychroLib's official
JS implementation is vendored likewise (MIT, DOI-cited, pinned
version; not the npm copy), pressure-parametric so room design
is altitude-correct. Pressure becomes a real fluid input
(retiring A8's neglect where the backend supports it).

**Slice 1 landed (2027-01-01):** vendored `js/coolprop.js` +
`js/coolprop.wasm` (npm `coolprop-wasm@6.6.0`, CoolProp 7.2.1dev)
and official `js/psychrolib.js` v2.5.0, mirrored under
`public-assets/js/` (SMALL-07 lock); provenance in
`THIRD_PARTY_NOTICES.md`. `js/fluids.js` registers the rank-0
`coolprop` backend: async lazy load (dynamic import of the glue,
idle prefetch in-browser, sync fake-seam for tests), tables as
fallback while loading/failed. Water evaluates at stated
`pressurePa` (sim-threaded, default 1 atm) with a saturation
guard (honest `{ok:false}` above Tsat(P); table within 0.5 K).
Glycols attempt CoolProp INCOMP and fall through to Melinder —
the vendored npm glue has no INCOMP (probed `Infinity`), so the
official coolprop.org build swap remains a pending drop-in.
`airProperties` facade wraps PsychroLib (SI, pressure-explicit,
input-validated). CSP gained `'wasm-unsafe-eval'` + `/*.wasm`
cache rule. Locks: §80 (P5-01…P5-20), suite **661/0**.
**Pending:** real-browser WASM-load smoke test (Node probe +
locks cover logic; table fallback bounds risk); app UI pressure
field; specific brine/refrigerant CoolProp fluid registrations;
INCOMP-capable official build swap; then HVAC modules proper
(coils/pumps/valves as registered calculations).

**Slice 2a landed (2027-01-01; owner picked the two already-vendored
API items over UI/registrations):** `PID_FLUIDS.state()` — full
AbstractState (PT/HmassP/PSmass/PQ input pairs; h/s/cp/cv/μ/k/Pr/
quality/phase/molar mass/acentric/criticals), no table fallback,
probed phase-label derivation (Q() + Tsat compare; glue `phase()`
returns `{}`), derivatives deliberately unexposed (glue embind
throws, probed). `airProperties.coolpropCrossCheck` via HAPropsSI
(probed ≈0.5% from PsychroLib), null when CoolProp unavailable.
Locks §81 (P6-01…P6-11). **Deferred by owner decision:** app UI
pressure/elevation field, Open-Meteo elevation lookup (CSP
`connect-src` loosening), brine/refrigerant registrations,
official-build INCOMP swap, real-browser smoke test.

**Slice 2b landed (2027-01-01; owner: offline manual fields, direct
pressure as default mode):** sim-bar Pressure (`pressureKpa`, seed
101.325) + Elevation (`siteElevationM`, seed 0) inputs — canonical
registered scenarios (10–2000 kPa QA3-raised / −500–11000 m constraints, slice-4
kPa↔psi and m↔ft display), kept as consistent mirrors via the ISA
helpers `pressurePaFromElevation`/`elevationFromPressurePa`
(Formula F21). Editing either recomputes the other; assembly reads
only canonical pressureKpa (×1000 → `pressurePa`, strict-parse
doctrine). Locks §82 (P7-01…P7-10). **Still deferred:** Open-Meteo
auto-elevation button (CSP `connect-src` decision), brine
registrations, browser click-through smoke (Node real-WASM harness landed §91). (The INCOMP
build swap was evaluated in slice 3 and rejected on evidence —
see P12-01.)

**Slice 4 landed (2027-01-01; refrigerant registrations):** 15
refrigerants registered as HEOS fluids via `coolpropName` (11
pure + R404A/R407C/R410A/R507A pseudo-pure blends), each
probe-verified at compressed-liquid states (finite ρ/cp/μ +
AbstractState factory update) before registration. The JS
wrapper fluid subset is curated: R744/CO2, R1336mzz(Z), R407F,
R422D, R438A, R448A, R449A, R450A, R452A, R513A probed `Infinity`
and stay unregistered (honest unknown-fluid errors). The
saturation guard generalizes from Water to all `coolpropName`
fluids (blends: bubble point); refrigerants have no table
fallback — CoolProp-only with honest failure. Generic
`refrigerant` id retired; sim-bar gains a Refrigerants optgroup;
registry enum extended. Locks §88 (P13-01…P13-06).

**QA5 audit fixes on PR #48 (2027-01-01; §89 P14-01…P14-04):**
external audit reproduced 1 HIGH + 1 MEDIUM + 1 LOW. HIGH: at
≤15 kPa the Tsat(P,Q=0) solve returns `Infinity` for R410A/R407C
while `PropsSI(T,P)` returns the vapor root (ρ≈0.3 kg/m³,
previously served as liquid `ok:true`, and `state()` labelled
it `'single-phase'`). The guard now falls back to CoolProp's
Phase index (probed mapping 0 liquid / 1 supercritical / 2
gas-above-Tc / 5 vapor) and a Psat(T) cross-check whenever Tsat
is unavailable; `state()` classifies gas/supercritical from the
same index. MEDIUM: the refrigerant ±0.5 K deadband fell
through to a false "CoolProp is not loaded" error — now an
explicit near-saturation error (water still defers to its
table). LOW: stale idle-readout copy corrected (brine pending;
refrigerants registered). Real-WASM repros from the audit all
now reject/classify correctly; suite 743/0.

**QA6 handoff fixes on PR #48 (2027-01-01; §90 P15-01…P15-06):**
external re-audit at `c99a71f` found one MEDIUM (phase index 3,
`iphase_supercritical_liquid`, falsely rejected as gas/vapor in
`properties()` and labelled `gas` in `state()` — probed real:
Water 120 °C/250 bar ρ=955.05) and one LOW (the §89 mock
labelled R410A @80 °C/10 kPa phase 1; the real build returns
phase 2). Fixed with a single shared `phaseKind()` enum map
(0 liquid, 1 supercritical, 2 supercritical-gas→gas,
3 supercritical-liquid, 4 critical-point, 5 gas, 6 two-phase,
7/8 unknown): liquid calls accept 0+3, `state()` labels every
kind; mock aligned + locks for phases 3/2/4/6/7; Psat fallback
now rejects at P ≤ Psat (optional LOW). Owner request same
round: **per-fluid HVAC warnings** — every fluid definition
carries a `warning` (A3 flammability for R290/R600a, B2L
toxicity for R717, A2L classes, legacy CFC/HCFC status,
R407C glide, uninhibited-glycol and CoolProp-only limits,
brine unregistered) shown under the Fluid select
(`#sim-fluid-note`, refreshed on change/reflect/boot). Suite
749/0.

**Stage B landed (2027-01-01; §91 P16-01/P16-02):** after PR #48
merged, the ad-hoc real-WASM probes became a repeatable in-repo
harness — `node tests/smoke-wasm.mjs` loads the actual vendored
`coolprop.wasm` through the `fluids.js` seam (the Node suite
mocks CoolProp) and asserts 12 checks: water/R134a reference
anchors, QA5 Phase-2 vapor rejection, QA6 Phase-3 acceptance +
`supercritical-liquid`/`supercritical` state labels, explicit
deadband error, EG20 Melinder anchors at ISA-5000 m pressure
(pressure-independence), R1233zd(E) conductivity-null honesty,
`sim.js` integration, and CoolProp-off refrigerant failure.
All pass (root + foreign cwd). **Still pending:** a true
browser click-through smoke — probed 2027-01-01 that this
sandbox cannot download a browser (CDN unreachable, none
installed), so it needs a browser-capable runner or CI; not
claimed as done. Suite 751/0.

**QA7 audit fixes on PR #49 (2027-01-01; §92 P17-01…P17-04):**
external accuracy audit (physics verified exact — Darcy–
Weisbach vs hand calc, Antoine, ISA, phase sweep 0 leaks) found
small fixes: HIGH inverted Psat message ("at or above" →
"at or below" its saturation pressure, fluids tag p5-v8);
LOW critical-point `state()` returned `near-saturation` with
cp=−698394 J/kg·K — now `critical-point` + homogeneous nulls;
LOW table fallback served liquid below the triple point (611.657
Pa) — now refused; MEDIUM smoke not in CI + shallow — the
harness now runs as a CI step and covers all 15 refrigerants,
μ anchors, Phase-5/glide rejects, PsychroLib×HAPropsSI,
molar-mass, abort recovery, critical-point honesty, real-pipe
sim (21 checks, all pass). Browser click-through remains the
only pending Stage-B half. Suite 754/0.

**QA8 re-audit follow-ups on PR #49 (2027-01-01; §93
P18-01…P18-04):** re-audit verdict approve-with-minors (physics
exact; real-pipe hand-calc matches sim to 9e-13 Pa). Closed:
smoke pipe assertion pinned to hand-computed anchors (Δp
5242.395 Pa ±1, v/Re/f bands) + 0.90×Psat vapor bracket +
54020 Pa air point + full critical-point nulls in the harness;
sub-triple-point wording fixed (toFixed(1) pressures; same
water-only triple refusal on the CoolProp path — refrigerants
unaffected); bugs.md backfilled for QA7-01…03 + QA8-01 per
AGENTS.md (symptom→cause→fix→lock); README glide typo;
`npm run test:smoke`. **Confirmed intentional (owner-disposition
kept):** water within ±0.5 K of Tsat(P) defers to the liquid
table even on the vapor-side edge (100 °C/1 atm stays
table-served; rejection only above Tsat+0.5 K) — QA2 trade-off,
reaffirmed here rather than changed. Fluids tag p5-v9. Suite
758/0.

**Stage C scoped (2027-01-01; §94 P19-01/P19-02):** multi-loop
node–branch solver scoped in `STAGE-C-SCOPE.md` (same folder) —
evidence table of today's pattern-matcher limits, nodal-head
architecture reusing the existing graph build + `calc.js` +
bisection helpers, per-circuit fluid states/boundaries, slice
breakdown C1 (engine core, bit-identical shim) → C2 (multiple
circuits) → C3 (UI + scheduler + coupling-port stub), non-goals,
and owner decisions D1–D5 to confirm before C1 builds. No code
change in the scoping commit.

**QA9 stress-audit follow-ups (2027-01-01; §96 P21-01…P21-03):**
PR #51 verified behaviour-identical (3 000-graph differential fuzz,
0 diffs) and merged; audit caught a HIGH golden trap — Appendix A
was Colebrook-basis while `calc.js` is Haaland (heads −1.2 %, would
have failed its own ±1 % tolerance and tempted a D5-breaking
calc change). Appendix A now records verified Haaland-basis values
(HS 8725.56 Pa etc., recomputed through `pipePressureDrop`) as the
C1b acceptance target at ±0.5 %, Colebrook kept as ±2 % physics
reference. Also: legacy `walkFrom` O(N²) hoisted (QA9-01 in
bugs.md; 20 000-node chain classification was 92 s); pre-existing
graph edge cases (undefined-uid coercion, isolated self-loop
reason, duplicate-uid overwrite) deferred to C1b adoption and
recorded in the scope doc §7. Suite 766/0.

Stage C1b landed 2027-01-01 (nodal solver, §97 P22-01…P22-08; suite
774/0): `computeNetwork` solves general networks — Newton on
junction heads, branches as maximal paths between junctions through
degree-2 elements, branch laws reusing `calc.js` (Haaland) +
`equipment.js` element/pump models. Mesh / segment /
uneven-parallel goldens (scope Appendices A/B) match within ±0.5 %;
a pumped ring reproduces the legacy series operating point to
~1e-11 relative. D5 shim: manual-mode single-circuit branching
topologies route to the nodal solver inside `computeSystem`;
series / theta / solve-mode / multi-circuit stay on the legacy
paths (all 766 pre-C1b locks pass unchanged — bit-identical).
Junction elements contribute no loss under the nodal rule
(port-pair modelling deferred to C2/C3); the QA9 deferred graph
guards landed in `computeNetwork` (duplicate-uid first-wins,
self-loop / unknown-endpoint exclusion with warnings, P22-07).
Solve-mode network routing and multi-circuit scheduling remain
for C2/C3. QA10 audit (PR #53, request-changes) then found and this
slice fixed: a per-probe fluid-backend re-query perf cliff (R134a
mesh 50 s → ~20 ms; statics precompute + direct CALC + analytic
Jacobian + smoke timing guard, bugs.md QA10-01), PD pumps solved
as constant-pressure instead of fixed-flow A14 boundaries
(QA10-02), signed pump totals with `netPa` only for a single
unbranched loop (QA10-03), 8% random-mesh non-convergence fixed by
spanning-tree warm start + strict line search + two-sided root
preference (QA10-04; local fuzz rerun 200/200 + 120/120), and a
bundle of silent-boundary/identity guards (QA10-05, §98
P23-01…P23-13; suite 787/0).

Engineering Verification Protocol adopted 2027-01-01 (repo root
`ENGINEERING_VERIFICATION_PROTOCOL.md`, with `.github/muse-instructions.md`,
`AGENTS.md`, the PR template's §11 acceptance checklist, the QA-finding
issue template, and a workflow that posts the protocol on every new PR):
independent QA + benchmark/invariant verification per EVP §7 now governs
every PR, including the PR #53 re-audit. The EVP re-audit (QA11,
request-changes) confirmed QA10-01/02/04 fixed and added targeted
fixes now landed: single-loop balance signed by loop flow with
off-loop `headM` nulling (QA11-01/03), duplicate-id zero-flow
reporting emitting true zeros (QA11-02), PD pressure-zone islands
with explicit balance diagnostics (QA11-04), and derivative/lastQ
hygiene (QA11-05…07, §99 P24-01…P24-06; suite 793/0). The QA12
audit (1 Critical claim partially reproduced, 4 High, rest
Medium/Low) was verified finding-by-finding on the then-head:
genuine defects fixed here are the zero-length phantom branch
split (named refusal), head-to-head pump signing + warnings,
PD over-pressure advisory, stated-defaultDiameterMm refusal,
deps not-applicable trap, systemIssues hydraulic/connected
rules, editor/inspector eng sanitisation, flat-curve advisory,
PD inspector NaN text, slider ranges (glycol ≤57 vol%,
temp −50…100 °C) and A6/A14/A23/A27/F16 doc drift (§100
P25-01…P25-11; suite 805/0); the glycol ''/false and scheduler
atomicity Highs were verified already-fixed and locked, and
the manual-pattern PD-theta constant-head legacy is deferred
to Stage C3 routing (nodal solver correct).

Watch-outs inherited from Phase 1:
- Dimension *semantics* are the module's responsibility: distinct
  quantities need distinct dimensions (e.g. flow coefficient ≠
  volumetric flow) — see phase-1 bugs F-07/F-08.
- Default-backed inputs are `valid` but tagged `valueSource:
  'default'` — sizing decisions must not confuse fallback defaults
  with verified input.
- Every formula/assumption goes in `Formula.md`/`Assumptions.md` in
  the same commit (AGENTS.md rule).

## Bugs

QA round 1 (10× audit of slices 1/2a/2b, 2027-01-01; §83 locks):

- **P8-01** ISA inverse rejected its own boundary pressures →
  float dust (−500.0000000000028 m) past the bounds → 1e-6 tolerance
  + clamp in `elevationFromPressurePa`.
- **P8-02** `airProperties` failed the whole call at RH=0 →
  PsychroLib dew-point throws at zero vapor pressure → RH=0
  special-case in the facade (W=0, `dewPointC: null`, wet-bulb via
  humidity ratio).
- **P8-03** loader completing after a mid-load seam injection could
  clobber the injected module → completion handlers only transition
  from `'loading'`.
- **P8-04** Pressure/Elevation widgets rendered full-precision
  conversions raw (reflect + boot seeding) → display-rounded for
  `type=number` inputs only (sliders unchanged).
- **P8-05** stale elevation reading beside sub-ISA-floor pressures
  (10–22.6 kPa) → elevation output shows '—' (display only; stored
  param untouched, pressure remains truth).
- **P8-06** stale "UI field follows in a later slice" comments
  (sim.js, Formula F20) → updated for slice 2b; fluids `properties`
  doc now states `pressurePa` echo is coolprop-results-only.
- **P8-07** (locked behavior, no code change) `state()` on a
  PropsSI-only module fails honestly, never throws.

QA round 2 (10× re-audit incl. QA1 fixes, 2027-01-01; §84 locks):

- **P9-01** `airProperties` returned silent garbage for physically
  impossible states (pv ≥ P — PsychroLib floors W at 1e-7: 100 °C
  saturated, 200 °C/50 % at 1 atm both "worked") and extrapolated to
  100 atm → facade validity envelope: saturation guard via
  PsychroLib's own vapor-pressure function (`pv < P`) plus
  near-atmospheric domain `pressurePa ≤ 200000`.
- **P9-02** tiny RH (1e-9) failed the whole call while RH=0 worked
  → PsychroLib dew-point validity floor (probed pv≈3e-6 Pa throws,
  0.3 Pa works) → `dewPointC: null` below pv<1 Pa; non-trivial-pv
  dew-point throws still fail the call honestly.
- **P9-03** (locked behavior, no code change) `state()` with a
  factory-but-no-input_pairs module fails honestly, never throws.

QA round 3 (Gemini external audit of `d21e460`, 2027-01-01; §85 locks):

- **P10-01** Pressure/Elevation labels went stale — the edited field's
  own label depended solely on the registry-subscribe echo, and a
  '—' left by an out-of-range mirror persisted after the value was
  valid again → input listeners repaint the label live (change still
  commits), change handlers self-echo `reflectScenario(<self>)`
  unconditionally; '—' now covers BOTH out-of-band sides (sub-floor
  and pressurized-loop pressures).
- **P10-02** `molarMassKgKmol` was 1000× off (vendored glue returns
  kg/mol = 0.018015268 for water; the §81 mock returned kg/kmol and
  masked it) → ×1000 conversion in `state()`; mock corrected to the
  real glue value, P6-03 lock re-pointed at a tolerance.
- **P10-03** `state()` leaked embind AbstractState objects (no
  `delete()` — externally measured `std::bad_alloc` after ~1900
  calls; `properties()` then silently fell back to tables) →
  `delete()` in a `finally` on every path after factory creation.
- **P10-04** `sim.js` cache tag (`?v=20270101-qa-v3`) lagged its
  content → tags bumped for every QA3-changed module (fluids p5-v3,
  app p5-v4, sim qa-v4, psychrolib p5-v2) and older tag locks updated.
- **P10-05** site/barometric pressure was consumed as loop pressure:
  at altitude a pressurized hot loop was falsely flagged boiling,
  the 110 kPa cap blocked ordinary loop pressures, and e.g. 500 kPa
  silently reverted → `pressureKpa` is explicitly the LOOP pressure
  (cap 2000 kPa); Elevation seeds it with the ISA ambient value
  only; labels/titles/docs say so.
- **P10-06** boiling verdicts depended on load success: CoolProp
  rejected water 90 °C/50 kPa while the table fallback accepted it;
  failed loads were never retried; the readout never named the
  backend; the live sim didn't re-run when CoolProp landed; the
  6.5 MB WASM downloaded on idle at page load → Antoine-equation
  guard in the table fallback (same semantics + 0.5 K deadband;
  glycols deliberately unguarded — liquid-only models, stated loop
  pressure is truth), 30 s-throttled retry, first-use-only loading,
  `onCoolpropReady` flight re-runs the sim, readout appends
  "fluid properties from tables (CoolProp WASM not loaded)".
- **P10-07** two-phase `state()` returned homogeneous-model
  cp/cv/viscosity/conductivity/Prandtl inside the dome → null in
  two-phase (quality/phase/h/s retained).
- **P10-08** table-fallback `source` strings named CoolProp →
  honest table-source text on the water path.
- **P10-09** mirror values rendered at 6 dp and clipped
  (988.499853 m) — P8-04 was partial → 3-dp `fmtTrimVal` for
  Pressure/Elevation labels, outputs, and mirror writes.
- **P10-10** provenance/docs: vendored PsychroLib matched upstream
  `master`, not the labelled 2.5.0 tag (diff verified: 3 trivial
  hunks, numerics identical) → re-pinned verbatim tag file; CoolProp
  MIT license text added to `THIRD_PARTY_NOTICES.md` and mirrored
  into `public-assets/`; README no longer lists CoolProp/PsychroLib
  as planned/not integrated.
- **P10-11** (open, infra) Cloudflare Workers Builds fails on PR
  heads (22 s) while the `logic` check passes and a local Wrangler
  dry-run is clean → cause not readable from the repo (dashboard
  build log needed; the account MaxDeploys gate noted in
  `wrangler.jsonc` is a prime suspect). Not a code defect per the
  dry-run; tracked here so it isn't mistaken for one.

QA round 4 (Gemini re-audit of `2a00d56`, 2027-01-01; §86 locks):

- **P11-01** the vendored WASM silently dies after repeated C++
  exception unwinding (≈668 `A.update` throws at impossible states
  or ≈1500 `factory('INCOMP', …)` throws — both probed; afterwards
  every call throws "memory access out of bounds" while
  `coolpropStatus()` still said 'ready' and lookups kept re-entering
  the corpse) → abort-class detection (`RuntimeError` /
  `Aborted|memory access out of bounds`) unloads the module to
  'failed' (throttled retry installs a fresh one), and
  INCOMP-unsupported is memoized per module instance after the
  first factory throw. Valid-path `delete()` (P10-03) verified
  clean by the auditor at 10,000 calls.
- **P11-02** first-call saturation-guard bypass in `airProperties`:
  `GetVapPresFromRelHum` ran before `SetUnitSystem(SI)`, threw
  "UnitSystem is undefined" on a fresh PsychroLib, and the catch
  swallowed it as pv=null (probed: 100 °C saturated returned the
  W=1e-7 floor on call #1, correctly rejected on call #2) → unit
  system initializes before any computation, rechecked via
  `GetUnitSystem() !== SI` every call (covers swapped globals).
- **P11-03** readout claimed "CoolProp WASM not loaded" whenever
  the table backend served, even with CoolProp ready (glycol,
  0 °C water, deadband states) → wording follows `coolpropStatus()`.
- **P11-04** elevation '—' was overwritten by later reflections
  (units switch repainted the stored metres; programmatic
  `pressureKpa` writes bypassed the listener dash) →
  `reflectScenario` enforces '—' whenever the effective loop
  pressure is outside the ISA band, and repaints the mirror when
  pressure reflects back in-band.
- **P11-05** Formula.md F20 omitted the Antoine fallback equation
  (AGENTS.md requires every calc registered) and F21 plus two
  slice-2b notes still stated the retired 110 kPa cap → F20
  documents Antoine + deadband; cap corrected to 2000 kPa
  everywhere with the QA3 change noted.
- **P11-06** #sim-pressure/#sim-elevation HTML5 validity mismatches
  (seed 101.325 vs step 0.1 → stepMismatch; imperial bounds didn't
  cover exact conversions → rangeUnder/Overflow at extremes) →
  steps aligned to the 3-dp display grid (0.001), imperial bounds
  = exact widened conversions; also the above-table-range water
  error now explains the ±0.5 K saturation deadband when a
  pressure is stated (212 °C @ 2000 kPa embedder case).

Slice 3 decision (no code change; §87 lock):

- **P12-01** INCOMP build swap evaluated and rejected. Genuine
  official 8.2.0 artifacts obtained (SourceForge
  `CoolProp/8.2.0/Javascript`; `coolprop.js` 175,186 B sha256
  `84730105e16bbae8…`, `coolprop.wasm` 10,169,680 B sha256
  `e7f14f119e285a0a…`; wasm embeds an `8.2.0` version string) and
  probed in Node: HEOS anchors identical to the vendored build,
  but parametric INCOMP does not work in the official Emscripten
  JS wrapper — MEG/CaCl2 mixtures `Infinity` at every fraction,
  PG returns pure-PG values (1036.36 kg/m³, cp 2461) at every
  fraction via `PropsSI` (through our seam that silently
  mislabels pure-PG cp as a 30 vol% mixture: ~36% error),
  `factory('INCOMP', …)` rejects mixture names, no `|liquid`
  suffixes, no usable derivative enums. Same failure shape as
  the npm 8.0.1dev candidate probed earlier — the limitation is
  the JS wrapper build configuration, not the packaging. Owner
  criteria (most accurate + one-and-done + no maintenance):
  keep the vendored build; Melinder remains the glycol backend
  (validated, locked, same accuracy class as INCOMP fits). The
  capability-driven INCOMP seam stays in code — a future build
  with working parametric INCOMP would be adopted automatically.

Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
