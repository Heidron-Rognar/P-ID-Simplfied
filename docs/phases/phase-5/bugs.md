# Phase 5 — bug registry

Format: symptom → cause → fix → test lock → commit. Add an entry in
the same commit as any fix. (Calc/fluids/sim hydraulics bugs are
filed here — they are the calculation layer Phase 5 builds on.)

## Entries

### CRIT-01 — Haaland friction factor applied at all Re (singularity + laminar collapse)
- Symptom: smooth-pipe Re ≈ 6.9 gave f = Infinity (term = 1 ⇒
  −1.8·log10(1) = 0 ⇒ 0⁻²); Re = 1 gave f ≈ 0.439 instead of laminar
  64 (≈145× low); Re = 100 gave 0.229 instead of 0.64. Infinity
  propagated through pipePressureDrop unguarded.
- Cause: `frictionFactor()` applied Haaland unconditionally for all
  Re > 0 — no laminar (64/Re) or transitional branch (known
  limitation was already flagged in A20).
- Fix: regimes in `js/calc.js` — laminar f = 64/Re for Re ≤ 2300,
  linear blend 2300–4000, Haaland above; null for invalid domain
  (term ≥ 1, non-finite). Formula F3 + Assumption A20 updated.
- Test lock: §12 laminar/blend/turbulent checks.
- Commit: this commit.

### CRIT-02 (residual) — parallel-pumps solver could report a fabricated operating point
- Symptom: with depicted branch-pump curves starting at Q = 35 m³/h
  and heavy branch resistance, solve mode reported solved=true at
  clamped flows [35, 35] with pump head 45 m vs system head 96.8 m
  (51.8 m residual) instead of failing explicitly.
- Cause: `solveForNetHead` clamps to the depicted domain edges when
  the junction-head target is unreachable, making the outer search
  function well-defined but fictitious; nothing verified the final
  point's residual. (The tertiary audit's stated mechanism — a
  `fm > 0` NaN collapse in bisectFn — does not exist in current
  code; series/trunk-pumps dispatch already had finite/sign guards,
  verified by probe.)
- Fix: `finishSolved` residual check
  (|pump head − system head| ≤ max(1e-4, 1e-6·system head), else
  explicit error → failWith reason); manual parallel-pumps flows
  verified against junction head before use, else stated-flow
  fallback + warning. Assumption A37 added.
- Test lock: §12 fabricated-point rejection check.
- Commit: this commit.

### CRIT-03 — component velocity depended on items[] drawing order (16× Δp)
- Symptom: a globe valve between DN50 and DN100 pipes reported
  Δp ≈ 9,989 Pa or ≈ 624 Pa (16×) depending only on which pipe was
  drawn first (velocity² ∝ 1/D⁴).
- Cause: `evaluateAtFlow` took the first incident pipe in items[]
  order (`adjacentVelocity[uid] == null` first-wins).
- Fix: deterministic source — incident computed pipe with the
  lowest connection id; explicit warning when incident velocities
  disagree. Assumption A38 added. (Solver `evaluatePath` already
  used predecessor-edge velocity by traversal construction;
  junction-end velocity aligned to the exact end edge — SEMI-05.)
- Test lock: §12 order-independence + warning check.
- Commit: this commit.

### CRIT-04 (residual) — tee branch detection by port name only
- Symptom: a tee whose branch port is renamed (e.g. `out2`) is
  charged run-through K = 0.5 on the branch path instead of branch
  K = 1.5 (3× under-report; probe: 499 Pa vs 1,498 Pa).
- Cause: `teeKForPorts`/`junctionK` classify by the literal port
  name `branch`. The audit's wider premise (Equinor/ISO/custom tees
  misclassified) is refuted: the only tee-typed symbol in all four
  libraries is the built-in `tee` (ports in/out/branch), verified by
  catalogue scan.
- Fix: explicit warning in `evaluateAtFlow` when a tee's incident
  ports contain no `branch` (A33 clarified). Geometric port-role
  derivation remains Phase 4 territory (B0-7).
- Test lock: §12 renamed-port warning check.
- Commit: this commit.

### CRIT-05 — falsy coercion substituted fake physics (null/"" → 0 °C water, 1e-9 viscosity, negative ΣK)
- Symptom: `properties('water', {temperatureC: null})` returned
  ok:true at 0 °C (999.8 kg/m³); `reynolds` with μ = 0/NaN returned
  ~7×10⁹ via a `|| 1e-9` substitution; `minorK: -50` produced
  negative total Δp (−49,561 Pa, energy creation).
- Cause: unary `+tempC` coercion with only a range check; `||`
  fallbacks treating invalid input as 0; no sign validation on
  stated minorK.
- Fix: fluids requires `typeof tempC === 'number'` finite
  (error message never stringifies hostile values); `reynolds`
  returns null on invalid viscosity/result; `pipePressureDrop`
  and `computeConnections` reject negative/non-finite minorK
  explicitly (Formula F4 updated).
- Test lock: §12 batch-1 coercion/minorK checks.
- Commit: this commit.

### CRIT-07 (second half) + A29 correction — electrical connections computed as pipes; aux-port exclusion did not exist
- Symptom: an `electrical` connection passed pipe Δp computation
  (probe: 3,836 Pa on a cable). Conversely, Assumptions A29 claimed
  auxiliary ports (refrigerant/utility/drain) "do not create
  hydraulic paths", but no such exclusion exists in code — aux edges
  join the element graph and unsupported multi-circuit patterns
  fail explicitly as branching (verified by probe).
- Fix: `system: 'electrical'` items skipped in
  `computeConnections` (explicit skipReason) and excluded from
  `detectTopology` edges; app passes connection system through
  (batch 2). A29 rewritten to match code.
- Test lock: §12 electrical-skip check.
- Commit: this commit (app pass-through in batch-2 commit).

### SMALL-02 — water density at 80 °C typo (972.8 vs 971.8 kg/m³)
- Symptom: WATER_TABLE row [80, 972.8, …] ≈ +1.0 kg/m³ vs standard
  saturated-liquid value 971.8 (70 °C: 977.8 ✓, 90 °C: 965.3 ✓),
  a ~0.1% bump with a slope kink either side.
- Fix: corrected to 971.8; removed unreachable interpolateWater
  fallback lines.
- Test lock: §12 density-at-80 check.
- Commit: this commit.

### SMALL-03 — orificeDp formula wrong by ~4,829× (unused legacy helper)
- Symptom: `orificeDp(10, 25)` returned 0.00443 "kPa" vs F8-correct
  ≈ 21.39 kPa; divided by 36.13 instead of the Cv conversion.
  `cv = 0/NaN` silently returned 0. (PID_SIM does not call it.)
- Fix: F8 equation at SG = 1 — Δp[kPa] = (Q·4.40287/Cv)²·6.894757;
  null for invalid flow/Cv. Viscosity parameter renamed/documented
  (mPa·s in `reynolds` vs Pa·s in `pipePressureDrop` — both now
  explicitly guarded and commented).
- Test lock: §12 orificeDp checks.
- Commit: this commit.

## Tertiary audit batch 2 (2026-12-31) — verified, no code change

- **SEMI-04/SMALL-05 bendWeight.** Probe: aligned facing ports
  30 px and 100 px apart → simplified 2-point route, bendWeight 0
  (no micro-jog double-count). A true U-turn counts 2.0 — two
  elbows' worth, accepted as modelled. NaN points yield 0 bends
  silently; app inputs are editor-routed finite points. No change.
  (Editor-side refuted entry: phase-0 bugs.md.)
