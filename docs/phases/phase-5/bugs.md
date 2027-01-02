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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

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
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### SMALL-03 — orificeDp formula wrong by ~4,829× (unused legacy helper)
- Symptom: `orificeDp(10, 25)` returned 0.00443 "kPa" vs F8-correct
  ≈ 21.39 kPa; divided by 36.13 instead of the Cv conversion.
  `cv = 0/NaN` silently returned 0. (PID_SIM does not call it.)
- Fix: F8 equation at SG = 1 — Δp[kPa] = (Q·4.40287/Cv)²·6.894757;
  null for invalid flow/Cv. Viscosity parameter renamed/documented
  (mPa·s in `reynolds` vs Pa·s in `pipePressureDrop` — both now
  explicitly guarded and commented).
- Test lock: §12 orificeDp checks.
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA7-01 — Psat-fallback message inverted ("at or above" for P ≤ Psat)
- Symptom: `properties()` Psat-fallback rejection (Phase unavailable,
  P ≤ Psat(T)) told the user the state "is at or above its saturation
  pressure" — the opposite of the condition (P ≤ Psat ⇔ T ≥ Tsat(P),
  boiling side).
- Cause: wording written in the QA6 Psat branch; direction flipped in
  prose only (the P ≤ Psat test itself was correct).
- Fix: message corrected to "at or below its saturation pressure";
  fluids cache tag bumped (p5-v8); §90 lock regex updated.
- Test lock: §90 P15-04 wording (as corrected), §92 suite note (P17-01).
- Commit: `c92c2e5` (fix); logged here per QA8 audit (AGENTS.md
  same-commit rule) — registry backfill in the QA8 commit.

### QA7-02 — critical-point state() served EOS artifacts (negative cp)
- Symptom: `state('water', 373.946 °C, 22.064 MPa)` returned phase
  `near-saturation` with cpJkgK = −698394 (non-physical EOS derivative
  at Tc/Pc); properties() correctly rejected the state (phase 1).
- Cause: Tsat(Pc) = Tc puts the point in the ±0.5 K deadband label;
  homogeneous properties were only nulled for two-phase, not at-critical.
- Fix: explicit critical-point classification (|ΔT| ≤ 1 K,
  |ΔP| ≤ 1 % Pc) with cp/cv/μ/k/Pr nulled, mirroring two-phase handling.
- Test lock: §92 P17-02 (negative-cp replay fake); smoke-wasm.mjs
  real-build critical-point check.
- Commit: `c92c2e5` (fix); logged here per QA8 — see QA7-01.

### QA7-03 — table fallback served liquid water below the triple point
- Symptom: with CoolProp unavailable, `properties('water', 0 °C, 100 Pa)`
  returned ok:true liquid (ρ=999.8, backend tables) — below the
  triple-point pressure (611.657 Pa) liquid water cannot exist.
- Cause: the Antoine boiling guard returns null outside its −10…100 °C
  range, so sub-triple pressures skipped every guard and fell through
  to the saturated-liquid table.
- Fix: table fallback refuses P < 611.657 Pa with an explicit
  triple-point error (QA8 extends the same refusal + toFixed(1)
  wording to the CoolProp path, QA8-01).
- Test lock: §92 P17-03; smoke-wasm.mjs CP-off triple-point check.
- Commit: `c92c2e5` (fix); logged here per QA8 — see QA7-01.

### QA8-01 — sub-triple-point wording/consistency (QA8 follow-ups)
- Symptom: (a) table triple-point message printed Math.round(611.656)
  as "612 Pa is below the triple-point pressure (611.657 Pa)";
  (b) with CoolProp ON, 20 °C/100 Pa water reported "above its
  saturation temperature (−22.6 °C…)" from the extrapolated
  sublimation line instead of the triple-point refusal.
- Cause: (a) integer rounding in the message; (b) the P17-03 guard
  lived only in the table fallback, not the HEOS branch.
- Fix: toFixed(1) pressure formatting in both messages; water-only
  (fluid-specific triple points differ for refrigerants) triple-point
  guard at the head of the HEOS branch, identical wording both paths.
- Test lock: §93 P18-02/P18-03 (611.7 formatting; CP-ON water triple
  refusal; refrigerant at 100 Pa NOT triple-refused).
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA9-01 — detectTopology walk O(N²) on long chains (pre-existing)
- Symptom: stress audit (20 000-node chain) — buildNetworkGraph
  117 ms but detectTopology classification 92.2 s (browser-hang class
  on pathological drawings; realistic drawings unaffected).
- Cause: `walkFrom` recomputed `compEdges().length` (an O(E) filter)
  on every step and scanned `pathEdges` with `indexOf` per candidate.
- Fix: edge count hoisted once (`focusEdgeCount`, static per focus
  component) and path membership via a Set. Behaviour-identical
  (differential fuzz + full suite); C1b nodal solver must keep the
  Set/no-rescan discipline (scope doc §7).
- Test lock: §96 P21-02 (source pattern) + unchanged 763-lock suite.
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA10-01 — CRITICAL-1: nodal law re-queried the fluid backend per probe (perf cliff)
- Symptom: PR #53 audit — R134a mesh 50.0 s, 3×3 grid 129 s, 4×4
  grid > 360 s; table-backend 6×6/8×8 grids exhausted the 300k
  evaluation budget in ~0.74 s. Every bisection step inside every
  finite-difference Jacobian column re-ran `computeConnections`,
  re-parsing geometry and re-querying `FLUIDS.properties` (CoolProp
  WASM per call).
- Cause: `netBranchLaw` delegated to `computeConnections` per probe
  instead of evaluating pipes directly on cached statics.
- Fix: per-pipe statics (D, L, ΣK incl. bend weight) precomputed
  once per solve; branch law calls `CALC.pipePressureDrop` directly
  with the solve-wide fluid props; Jacobian is analytic
  (dQ/dH = 1/(dLaw/dQ)); branch inversion uses false-position
  (Illinois). Mesh now ~20 ms through real CoolProp.
- Test lock: §98 P23-04 (6×6 grid) + smoke-wasm mesh timing guard
  (< 5 s; measured 21 ms).
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA10-02 — CRITICAL-2: PD pump solved as constant-pressure, not fixed-flow
- Symptom: audit — PD ring (rated 10 m³/h) solved to 50.06 m³/h with
  `pumpRisePa = 0` excluded yet the law balancing rise = losses;
  parallel PD likewise unpinned. Contradicted A14.
- Cause: branch law charged PD pumps a constant rise
  (ratedPressureRiseKpa) like a curve pump.
- Fix: PD pumps are fixed-flow boundaries — branch flow pinned at
  dir × ratedFlowM3h (conflicting pins in one branch = explicit
  error); the PD pressure jump is recovered from the branch head
  balance at reporting and excluded from totals.
- Test lock: §98 P23-01 (ring pinned exact) + P23-02 (parallel).
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA10-03 — CRITICAL-3: totals double-counted opposing/parallel pumps
- Symptom: audit — opposing unequal pumps gave netPa +88.8 kPa
  (2× the opposing rise double-counted); branched networks reported
  large nonzero netPa despite exact power balance.
- Cause: `pumpRiseTotal` summed magnitudes, and `netPa` summed every
  pipe once across parallel paths (not a loop balance).
- Fix: pump rises signed vs branch traversal (matches the law);
  `netPa` reported only for a single unbranched curve-pump loop,
  null otherwise (incl. any PD pump).
- Test lock: §98 P23-03 (opposing netPa ~0; mesh netPa null).
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA10-04 — HIGH-1: 8% of random meshes failed to converge
- Symptom: audit fuzz 276/300 converged; failures incl. a 6-node
  tree at Q=1 m³/h, plus 6×6/8×8 grids. Causes: 1 Pa finite-
  difference heads at ΔH≈0 (dQ/dH→∞), zero-head start, non-strict
  line search.
- Fix: analytic Jacobian (no head perturbations); spanning-tree
  warm start (KCL-exact tree flows, heads from tree laws); strict-
  decrease backtracking; two-sided root preference for
  non-monotone pump branches (nearest last iterate, else pump
  direction). Local rerun: 200/200 injection fuzz (KCL ≤ 1e-10
  rel), 120/120 pumped cases.
- Test lock: §98 P23-04/P23-05 + fuzz evidence in PR #53 re-audit
  comment.
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA10-05 — MEDIUM/LOW bundle: silent boundary/identity failures
- Symptom: manual shim silently ignored stated flowM3h on pumped
  meshes; injections were global (second circuit silently zeroed);
  duplicate pipe ids collided in flow maps; uid-less elements
  coerced to `byUid["undefined"]`; isolated-node injections
  vanished; zero-length pipes gave a generic solve error.
- Fix: circulation warning when stated flow is not imposed;
  per-circuit injection selection (uninjected pump-less circuits
  default-inject with warning); duplicate pipe ids warn with
  per-entry reporting by index; uid-less elements skipped with
  warning; unconsumed injections warn; invalid route lengths fail
  upfront naming the pipe. Reverse-flow pump operation warns
  (curve at |Q| is approximate — accepted limitation); pump at a
  junction remains warn-only (rise unmodelled, documented).
- Test lock: §98 P23-06…P23-12.
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA11-01 — single-loop netPa = −2×losses at Q < 0 (sign)
- Symptom: reversed-traversal single loop (Q = −37.4 m³/h):
  pumpRisePa = −140.6 kPa (signed) minus unsigned losses gave
  netPa = −281.2 kPa instead of ~0.
- Fix: losses signed by loop-flow sign in the single-loop balance;
  operatingPoint.headM signed consistently (positive along flow).
- Test lock: §99 P24-01. Commit: this commit.

### QA11-02 — duplicate pipe id zero-flow rows fabricated flow
- Symptom: zero-flow bridge/spur sharing a duplicate id reported
  flowM3h = 18 (the reporting fallback) with ΔP = 6849.8 Pa beside
  signedFlowM3h = 0 — fabricated data on the duplicate-id path.
- Fix: zero-flow graph edges emit the zero record directly on both
  reporting paths (shared `zeroFlowRecord`); no fallback flow.
- Test lock: §99 P24-02. Commit: this commit.

### QA11-03 — operatingPoint heads summed on branched networks
- Symptom: headM/systemHeadM summed parallel rises and every
  branch ΔP once — meaningless off-loop (same defect class as the
  QA10-03 netPa fix, missed fields).
- Fix: both null unless single unbranched curve-pump loop (same
  gate as netPa).
- Test lock: §99 P24-03. Commit: this commit.

### QA11-04 — PD sole bridge surfaced as singular-matrix error
- Symptom: PD pump as only bridge between subgraphs failed with
  "singular junction system" for both consistent and impossible
  boundary injections.
- Fix: pressure-zone islands (per-island head datum, PD-excluded
  spanning structure) + explicit zone balance check vs PD cut flow
  with a named diagnostic; consistent zones solve independently.
- Test lock: §99 P24-04. Commit: this commit.

### QA11-05/06/07 — hygiene (Low/Informational)
- Unreachable secant block in `netBranchDeriv` removed; derivative
  comment corrected (central finite difference in flow space,
  inverted for the analytic Jacobian). `b.lastQ` root-preference
  hints committed only on accepted Newton steps. EVP workflow
  opened-only trigger documented as intentional.
- Test lock: §99 P24-05/P24-06 (source-pattern). Commit: this commit.

### QA12-01 — zero-length branch pipe: phantom-resistance split (Critical claim, partially reproduced)
- QA evidence (prior solver): zero-length parallel branch returned
  branchFlows ~1.21e24 m³/h silently. On current head the 2^80
  doubling already fails honestly with NaN (QA-round guard), but a
  zero-length branch pipe is SKIPPED by computeConnections, leaving
  phantom junction-K resistance and a finite fabricated split
  (verified: manual theta split 16.08/3.92 at stated 20 with the
  branch pipes and chiller silently excluded).
- Fix: zero-length path pipes are unevaluable in evaluatePath;
  computeSystem names the pipe and refuses the manual split /
  operating-point solve. Nodal solver already failed named (QA10).
- Test lock: §100 P25-05. Commit: this commit.

### QA12-02 — PD pump inspector showed "Live: Δp NaN kPa" (High, browser-confirmed by QA)
- Cause: pump-pd evaluation returns headM/pressureDropPa null;
  engLiveText fell through to pressureDropPa/1000.
- Fix: explicit pump-pd live text (fixed flow + % of rated, rise
  set by system) and a null-Δp guard. No browser-capable runner in
  the sandbox — verified by source lock + suite, browser re-check
  requested in the PR handoff.
- Test lock: §100 P25-09 (source-pattern). Commit: this commit.

### QA12-03 — head-to-head pumps solved as silent series-aiding (High)
- Cause: pumpSign only recognised suction-in/discharge-out (+1)
  and discharge-in/suction-out (−1); discharge→discharge plumbing
  fell through to +1 for BOTH pumps.
- Fix: entering via discharge or leaving via suction is reversed
  (−1) for any pairing; nodal solver warns per offending edge
  (discharge-to-discharge / suction-to-suction) plus the existing
  reverse-flow warning. Signed rises now subtract — pumps fight.
- Test lock: §100 P25-01. Commit: this commit.

### QA12-04 — glycolVolPct ''/false → 0% (High claim) — verified already fixed
- Probed on current head: '', false, null, '30' all refuse via
  strictNum before the fluids backend (missing is not zero already
  holds on both paths). No code change; regression-locked.
- Test lock: §100 P25-03 (glycol clause). Commit: this commit.

### QA12-05 — scheduler multi-output non-atomic write (High claim) — verified already fixed
- Probed on current head with the exact QA shape (seed y1=1/y2=2,
  run returns y1=99/y2=999 against max 100/5): trace error, y1
  still holds 1 (BF-09 normalise-before-write + QA-round 6a
  registry pre-validation + snapshot rollback). Register-failure
  dependency leak likewise already rolled back.
- Test lock: §100 P25-11. Commit: this commit.

### QA12-06 — PD pump over-pressure silent; efficiency unused; constant-head remnants (Medium)
- Fixed: single-loop PD required rise (loop losses at fixed flow)
  above ratedPressureRiseKpa now warns with magnitudes (nodal
  solver). PD efficiency/shaft power remains excluded in solve
  mode — now stated in the warning text (A14: rise is system-set;
  indicative shaft power deferred).
- Noted, deferred: the legacy manual-pattern solver still
  evaluates a PD trunk pump as constant rise in theta passing
  (the 'pd-constant' source label is reachable there, contra the
  "dead code" claim); series PD is fixed-flow correct. Aligning
  the pattern solver is Stage C3 routing work — nodal solver is
  correct today. Sole-bridge PD zones judge no required rise
  (independent datums).
- Test lock: §100 P25-02. Commit: this commit.
- Follow-up (§101, same audit cycle): the advisory initially
  landed only in the nodal solver; a stale-snapshot
  re-verification probed the manual `computeSystem` path (the
  Live-UI route) and still saw silence. The pattern-solver PD
  series finish now warns identically, and head-to-head edges
  warn on the manual path too (QA12-03 manual half).
- Test locks: §101 P26-01/P26-02. Commit: this commit.

### QA12-07 — bendK/defaultDiameterMm/numOr validation (Medium/Low)
- bendK already refuses loudly (verified pre-existing). Stated
  defaultDiameterMm (Infinity/≤0/non-numeric) now refuses loudly
  in computeConnections + computeNetwork instead of silently
  falling back to DN50 (the QA#16/17 lock was deliberately
  updated — absent still defaults). numOr is now strict-typed
  (unary + coerced ''/false/null to 0 and threw on Symbol).
- Test lock: §100 P25-03/P25-09. Commit: this commit.

### QA12-08 — bundle: systemIssues, deps trap, editor/inspector sanitisation, flat curve, sliders, docs (Medium/Low/Info)
- systemIssues: electrical connections no longer count as
  hydraulic connection; missing-tower error requires a CONNECTED
  tower (unconnected tower keeps the error, CONNECTED wording);
  ACU removed from the needs-chiller coil rule (self-contained).
  (Explicit water-cooled chiller still always needs a tower, A40.)
- deps: not-applicable -> missing discards a stored value when no
  default exists (trap removed); with a default still refuses.
- editor loadJSON: unknown engType dropped; on resolved types,
  out-of-range/non-finite numeric eng fields and invalid
  curveSource/condenserType dropped with a warning count;
  depicted points replaced by cleaned form; unknown eng keys and
  unresolved-symbol payloads preserved (extension philosophy +
  CRIT-06 lock). Inspector legacy eng fallback now range-checked
  like the registry path.
- Flat centrifugal curve (shutoffRatio 1.0): solver advisory
  (constant head, no runout limit); ratio >= 1 storage unchanged.
- UI ranges: glycol slider max 60 -> 57 vol% (EG exceeds the 60
  mass% correlation limit at 58+; probed EG max-ok 57, PG 59);
  temp slider 0–90 -> -50–100 °C (water backend honestly refuses
  outside 0–100; glycol sub-zero now reachable).
- Verified already-correct QA claims (no change): EG 0 vol% at
  0 °C (freezing clamped to 0, locked §61), idle sim copy
  (already describes Melinder fallback), Research.md fluid rows
  (already synced). Tee velocity/branch-port warnings are the
  deterministic A38 velocity-source rule, kept.
- Docs drift fixed: Assumptions A6 (water-only -> +EG/PG), A2/A23
  (Phase-3-solver future tense), A14 (parallel PD now solves),
  A27 (PD heads-add wording); Formula F16 (PD constant head ->
  fixed-flow/no head term).
- Test locks: §100 P25-04/P25-06/P25-07/P25-08/P25-10.
  Commit: this commit.

### QA13-01 — Imperial route-length default printed unrounded (Minor nit)
- Readout showed `route length at default 0.393701 in/unit` (exact
  mm->in factor at the scenario formatter's 6dp).
- Fix: the route-length hint uses the existing 3dp display trim
  (`fmtTrimVal`); S4-04 lock deliberately re-pointed.
- Test lock: §102 P27-01. Commit: this commit.

### QA13-02 — smoke harness MODULE_TYPELESS_PACKAGE_JSON warning (Minor nit)
- `import` of the ESM CoolProp loader in a typeless package
  reparse-warns on every run. A data: URL import was tried and
  rejected (Emscripten `createRequire(import.meta.url)` throws on
  data: URLs); js/ must stay typeless (CJS requires elsewhere).
- Fix: dynamic import wrapped in a narrow, restored-after-use
  `process.emitWarning` filter for that one warning code.
- Test lock: §102 P27-02 + clean-stderr smoke run. Commit: this commit.

### QA13-03 — Research.md future-tense CoolProp/PsychroLib (docs drift)
- Rows said CoolProp "becomes primary at Phase 5", PsychroLib
  future/🔭, pressure pair future — all implemented and bundled.
- Fix: present-tense rows (bundled WASM primary, PsychroLib
  bundled, Pressure/Elevation inputs live); §12 psychrometrics
  line likewise.
- Test lock: §102 P27-03. Commit: this commit.

### QA14 — Gemini bot review (PASS WITH NOTES) follow-ups
- Medium: PD inspector substituted 0/NaN when flowRatio/ratedFlow
  missing — now finite-guarded with an explicit not-evaluated text.
- Low: loadJSON silently shrank pumpCurvePoints / altered
  curveLabel — dropped points and label alteration now count
  toward the load warning. Pipe-less branch guard hoisted above
  the Q>0 block in netBranchLaw. Scope budget doc 300k -> 600k
  (matches enforcement). Bot diff-truncation scope note accepted
  (100 KB harness cap; manual full-scope QA covers the rest).
- Test locks: §103 P28-01..04. Commit: this commit.

### QA15 — Gemini bot review round 2 (PASS WITH NOTES) follow-ups
- L1: `netBranchLaw` now rejects non-finite loss sums as invalid
  (no pin-able `fixedQOk` on overflow). L2: per-branch `seqIdxOf`
  precomputed in `finishBranch` (O(1) law evals). L3: `loadJSON`
  guards a missing `equipApi.valueInRange`. L4: `systemIssues`
  comment aligned to the electrical-only filter. L5: same-port
  pump wiring warns (contradictory, treated reversed).
- M1 (stale PR description): rewritten via API after the bot
  snapshot; head now described at 814/0 (§104; this commit 819/0).
- L6 (informational, `q *= 4` ladder on steep reversed-pump
  branches): no failing fixture reproduced — kept on the C2/C3
  fuzz watchlist, not a confirmed defect.
- Test locks: §104 P29-01..05. Commit: this commit.

### QA16 — Gemini bot review round 3 (PASS WITH NOTES) follow-ups
- L1: `dropPa` sum-overflow guard completes the QA15 L1 fix.
- L2: floating connections (null endpoint) never count as
  connected in `systemIssues`.
- L3 (doc/metadata): PR title de-counted (no suite figure to go
  stale), binder status through QA15, A6 glycol body sentence,
  repo facts (loadJSON whitelist, `?v=` bumps, dual export)
  restored to muse-instructions.
- Test locks: §105 P30-01..04. Commit: this commit.

### QA17 — stale-snapshot re-report: systemIssues allowlist alignment
- The re-report's other items were all verified fixed at head
  (P25–P30); its systemIssues acceptance asked for sim.js's
  hydraulic allowlist rather than an electrical-only exclusion.
- `systemIssues` now connects only via null/''/process/
  cooling-water (steam, instrument-air, fuel-gas, drain and
  electrical lines do not count), matching `isHydraulicSystemId`.
- Test lock: §106 P31-01. Commit: this commit.

### QA18 — Gemini bot review round 4 (PASS WITH NOTES) follow-ups
- L1: NaN component drops no longer masked as zero loss in
  `netBranchLaw` (null/undefined only default). L2: self-loop
  connections do not count as connected in `systemIssues`.
  L3/L4: scope Jacobian wording + binder QA16 line. F16 legacy
  exception cross-reference added. netIllinois same-sign-bracket
  note accepted as informational (no confirmed defect).
- Test locks: §107 P32-01..03. Commit: this commit.

### QA19 — Gemini bot review round 5 (PASS WITH NOTES) follow-ups
- L2: inspector live-text head/drop fallbacks now require finite
  `headM`/`pressureDropPa` (and finite shaft/flow/kFactor before
  rendering them) — a non-finite value shows the not-evaluated
  placeholder, never NaN/0.00.
- L1: binder status line through QA18/QA19; PR #53 description
  refreshed (QA10–QA19, §97–§108). L3 truncation scope note
  accepted (standing).
- Test locks: §108 P33-01..02. Commit: this commit.

### QA20 — deep audit of `cbd7607`: 2 Highs in the nodal solver
- QA20-01 (High): with every junction an island datum (sole-bridge
  PD between self-contained loops) Newton never ran and branch
  flows stayed unassigned — reporting fabricated fallback flow.
  Flows now assigned at flat datum heads (fixedQ pinned); finish
  guard prevents undefined entering the branch law.
- QA20-02 (High): nodal PD relief judged raw loop losses, ignoring
  signed centrifugal rise — missed lifts behind opposing pumps,
  bogus lifts behind aiding ones. Required rise is now
  |loopSgn·losses − pumpRiseTotal|; multiple PDs on a loop report
  their combined rise jointly (split indeterminate).
- QA20-03: branch inversion seeded from the last accepted iterate
  (10×10 grid now converges, ~0.3 s); budget breach stops probing
  and surfaces by name instead of generic non-convergence.
- QA20-04: first-residual failure retries flat datum heads and
  names the unevaluable branch/reason.
- QA20-05: interior heads across a sole-bridge PD branch stay
  unpopulated (independent island datums).
- QA20-06: Formula.md F22 documents the C1b nodal solver; "theta"
  defined as the two-junction/three-path topology (not a typo —
  `topo.kind === 'theta'` retained deliberately).
- QA20-07: D5 shim surfaces computeNetwork errors when nonzero
  injections are stated; head-to-head detection (nodal + manual)
  filters by the hydraulic allowlist.
- QA20-08 (Low): deg-2-with-injection junction wording; dead
  `jacBad` removed; duplicate-id warning suppression guarded;
  exact runout head=0 evaluates as zero rise in equipment.js
  (matching netBranchLaw); reversed-loop totals sign convention
  documented in code; Cv/SG note already locked (§36-era, F8);
  origin/main merged (`.env.example` + gemini workflow; runner
  identical) so the PR base is current.
- Bot round 6 (on `cbd7607`, PASS WITH NOTES): PR-body sim tag
  corrected by the v11 bump below; binder historical QA12 count
  805/0; constructor-uid lock added; AGENTS.md doc-sync/branch
  rules restored.
- Test locks: §109 P34-01..12. Commit: this commit.

### QA21 — re-audit APPROVAL of `aec276e` + over-aiding wording fix
- QA verdict: Approve (pass with minor non-blocking notes); all
  QA20-01..08 verified fixed, 100/100 pumped fuzz converged.
- Fixed the one wording defect: when the signed PD required rise
  is negative (aiding centrifugal(s) exceed loop losses), the
  advisory now reports the reverse differential / back-driven
  condition instead of a relief lift (single- and multi-PD).
- Accepted residual (roadmap): 2/400 external-seed random meshes
  still hit maxIter and refuse honestly (`ok:false`); Stage C
  candidate = L2 merit/damping around the Re 2300..4000 blend.
- Bot round 7 on `aec276e` failed at the Gemini API step (suite
  step passed; infra — re-triggered by this push).
- Test lock: §110 P35-01. Commit: this commit.

### QA22 — Gemini bot round 7 (PASS WITH NOTES) follow-ups
- Medium: the QA20-08 runout guard (`headM < 0`) let NaN/Infinity
  heads fall through (previously caught only by `finish()`).
  Guard is now `!Number.isFinite(headM) || headM < 0`; skip reason
  corrected to `(head < 0 or non-finite)`.
- Low: Formula F22 lock range synced to §97–§111.
- Test lock: §111 P36-01. Commit: this commit.

### QA23 — Gemini bot round 8 (PASS WITH NOTES, no High/Medium) follow-ups
- loadJSON: an altered `curveLabel` is persisted only when the
  cleaned value is still a string (defensive; real `valuesFor`
  cannot currently yield a non-string cleaned label).
- Inspector legacy-refusal: `typeof valueInRange === 'function'`
  guard, matching editor.js stub parity.
- Docs: Research.md bulk-temperature row and Assumptions A6
  heading no longer say "water today".
- Test lock: §112 P37-01 (source-pattern, honestly labelled).
  Commit: this commit. Bot loop closed here — human QA approval
  of `aec276e` governs; further bot Lows become backlog notes.

### QA24 — Stage C2 multi-circuit landed
- `computeNetwork`: `params.circuits[i]` per-circuit fluid/boundary
  overrides (fluidId, temperatureC, glycolVolPct, pressurePa,
  flowM3h, roughnessMm, minorK, bendK, defaultDiameterMm; geometry
  scale stays drawing-global). Statics + ctx fluid fields are
  per-circuit; reporting groups pipes by circuit. Results carry
  `circuitSummaries` (pumps/flows/fluid/boundary per circuit).
- `computeSystem`: multi-circuit drawings route nodally in both
  modes (D1/D2); nodal failure falls back to legacy with a warning
  (hard error only when injections stated, QA20-07 preserved).
  R10 refusal + SIM-04 scoping locks updated to C2 semantics.
- App: live readout lists loops when >1 circuit (minimal readout;
  per-circuit editing UI + scheduler = C3).
- Test locks: §113 P38-01..08. Commit: this commit.

### QA25 — Gemini bot review of PR #54 (CHANGES REQUESTED) follow-ups
- M1 (refuted as stated, hardened): multi-circuit heads are null
  in both fluid orders (`singleLoop` requires exactly one
  circuit); loop heads now divide by the circuit's recorded rhoG
  instead of the mutable shared ctx.
- M2 (fixed): invalid `params.circuits` values hard-refuse by
  circuit name in `computeSystem` too; legacy fallback is only
  for solver/topology failures.
- M3 (refuted as stated, hardened): unpiped spares (valve/pump/
  self-loop/floating/dangling variants probed) never formed
  components; routing now counts only ≥2-node components and
  the readout filters zero-branch summaries.
- L4/L5/L6 (fixed): negative circuit keys warn; fluidId override
  clears inherited glycolVolPct; explicit flowM3h/fluidId
  validated per circuit. L7: internal `_fields` stripped before
  `computeConnections`; dup-id cross-fluid coverage added.
  (Global `defDia` is not dead — `zeroFlowRecord` fallback.)
- Assumptions A51 records C2 multi-circuit semantics.
- Test locks: §114 P39-01..07. Commit: this commit.

### QA26 — Tertiary calculation audit of the C2 head (2fef4bb)
- **Medium (fixed):** multi-circuit *reported* pump rises/powers
  were re-evaluated at the drawing-global density, under/over-
  reporting Δp = ρgH and shaft power by the density ratio on any
  circuit whose fluid override differs from the global (flows,
  pipes and passive components were already per-circuit correct;
  per-circuit energy balance was off by −5,542 Pa on the probe).
  Reporting now uses each element's own circuit density.
- Bot PASS-WITH-NOTES Lows closed: array-form `params.circuits`,
  per-circuit minorK/defaultDiameterMm refusal parity, SYS
  multi-circuit fallback warning, non-integer circuit keys warn,
  0% glycol readout renders, doc lock-ranges §97–§115.
- Single-circuit `computeSystem` now warns that `params.circuits`
  is D5-not-applied instead of silently using global parameters.
- Verified clean: branch law per-circuit fluid swap, pipe/result
  grouping, component (de.ev) path, calc.js Haaland/laminar blend
  vs independent Darcy calc, EG/PG/hot-water cross-checks vs
  single-circuit solves, stated-flow pump-less circuit.
- Test locks: §115 P40-01..09. Commit: this commit.

### QA27 — Bot PASS-WITH-NOTES follow-ups on 87caddf
- Array-form `params.circuits` non-object entries warn ignored
  (null/sparse holes stay silent, preserving P40-04).
- Single-circuit SYS D5 warning now triggers on any stated
  `params.circuits` entry, malformed included.
- `circuits` table stripped from `computeConnections` reporting
  copies (grouped + dup-id paths).
- Loops readout: no glycol % on plain water; loop numbers use
  the true circuit index. Pump-less stated-flow display deferred
  to C3 (accepted for C2).
- Test locks: §116 P41-01..04. Commit: this commit.

### QA28 — Bot PASS-WITH-NOTES follow-ups on 352f242
- Object-form `params.circuits` array values warn ignored
  (parity with the array form).
- Loops readout temperature uses display-unit conversion
  (`toDisplayValue`/`dispUnitFor`) instead of hardcoded °C.
- `circuitIdxByUidC2`/`circuitSummaries` key `circuitRecords`
  by the recorded component index (`cc.index`), not push
  position (latent until a component could be skipped).
- Test locks: §117 P42-01..03. Commit: this commit.

### QA29 — Bot PASS-WITH-NOTES follow-ups on 3476810
- `loopRhoG51` keys `circuitRecords` by `circuits[0].index`.
- Single-circuit SYS D5 warning triggers on any stated
  `params.circuits` key, explicit `undefined` included
  (parity with computeNetwork awareness).
- `pBase` strips `circuits` at construction (all reporting
  copy paths covered).
- Test locks: §118 P43-01..03. Commit: this commit.

### QA30 — Bot PASS-WITH-NOTES follow-ups on 43df575
- `computeNetwork` flags stated-parameter refusals with
  structured `paramError: true` (circuit-params and per-circuit
  fluid-property failures); `computeSystem` branches on the flag
  (error-prefix regex kept as backstop) so refusal parity no
  longer depends on message wording.
- `circuitParamsOf` strips the `circuits` table into
  per-circuit params at the source.
- Double `buildNetworkGraph` on routed SYS calls: accepted
  as-is (trivial vs solve cost; revisit at C3 routing).
- Test locks: §119 P44-01..02. Commit: this commit.

### QA31 — Bot PASS-WITH-NOTES follow-ups on c2dce04
- Non-object truthy `params.circuits` (string/number/boolean)
  warns `params.circuits ignored` in `computeNetwork` and trips
  the single-circuit SYS D5 warning.
- String-numeric leak claim refuted by probe: string
  `temperatureC`/`glycolVolPct` refuse by circuit name with
  `paramError` in NET and SYS (global path identical); nothing
  reaches `circuitSummaries`. Locked as P45-02 parity.
- Dup-ID zero-flow `defDia` claim refuted by construction:
  `zeroFlowRecord` prefers the per-circuit static
  (`stZ.diameterMm`, built for every graph edge with the
  circuit `_defDia`); the global fallback is unreachable on
  graph edges.
- Test locks: §120 P45-01..02. Commit: this commit.

### QA32 — Gemini Hydrogen re-audit follow-ups on 04c8acf
- **C2b-01 (fixed):** PD relief/back-driven judgement now runs
  per single-loop circuit in multi-circuit drawings (was gated
  on the global singleLoop, silently skipping relief warnings
  whenever 2+ circuits existed). Single-circuit wording/values
  unchanged.
- **C2-02 (fixed):** `circuitSummaries` carry per-circuit
  `pipeDpPa`/`componentDpPa`/`pumpRisePa`/`netPa`/`headM`/
  `systemHeadM`/`shaftPowerKw`; sums equal the global totals.
- **C2-03 (fixed):** invalid drawing-global fluid/K values
  defer when `params.circuits` is stated — full overrides
  solve, inherited invalids refuse by circuit name;
  single-circuit `pipe.fluid` is the circuit's fluid.
- **C2-04 (fixed):** stated per-circuit `pressurePa` must be
  finite > 0 (refuses by circuit name); unknown override keys
  warn by name (`scaleMmPerUnit` noted drawing-global).
- C2-05 accepted-as-designed (whole-drawing legacy fallback
  with named warning — never-partial-numbers policy);
  C2-06 polish deferred to C3.
- Test locks: §121 P46-01..08. Commit: this commit.

### QA33 — Bot CHANGES REQUESTED on c896f5c (High + Medium)
- **High (fixed):** PD required-rise sign was traversal-signed;
  with loop flow against branch traversal (reachable by
  element/item ordering alone) relief and back-driven verdicts
  flipped. Now flow-direction: losses − loopSgn × traversal-
  signed centrifugal rise (identical values at loopSgn +1, so
  all QA20/QA21 locks unchanged). Reversed-traversal locks:
  PD-only relief, aiding<loss silent, over-aiding back-driven,
  reversed multi-PD combined rise.
- **Medium Path B (fixed):** zero-circuit drawings refuse
  deferred invalid globals (were ok:true with
  `pipe.fluid.ok === false`).
- **Medium Path A (fixed):** unconnected-item reporting group
  uses benign defaults under deferred invalid globals (valid
  overriding circuits solve in NET and SYS — SYS manual
  placeholder retries sanitized); circuit-group reporting
  refusals carry `paramError`.
- **Low:** explicit-null per-circuit `pressurePa` is
  absent-valued like sibling overrides.
- Test locks: §122 P47-01..07. Commit: this commit.

### QA34 — Bot CHANGES REQUESTED on 44d8157 (Mediums + Low)
- **Medium-1 (fixed):** the QA33 sanitized manual placeholder
  no longer feeds fabricated defaults into the legacy fallback:
  provenance is tracked (`usedSanManualC2`) and a non-paramError
  nodal failure then refuses with the original manual error.
- **Medium-2 (refuted as stated, hardened):** the stated repro
  aborts the whole solve ok:false (pump-less no-boundary sets
  compErr) and unpiped spares are not graph components, so
  `circuits[0].index !== 0` with ok:true is unreachable today;
  `pipe.fluid` now keys by `circuits[0].index` anyway (QA28
  parity), locked on the reachable spare variant.
- **Low (fixed):** explicit-null per-circuit `flowM3h`/
  `pressurePa` inherit the drawing-global values.
- Test locks: §123 P48-01..03. Commit: this commit.

### QA35 — Bot PASS-WITH-NOTES follow-ups on 521d65c
- Uniform explicit-null rule: `null` inherits the
  drawing-global value for every per-circuit override key
  (copy loop now skips nulls); `fluidId: null` remains the
  documented exception (refuses by circuit name).
- Sanitized-placeholder provenance extended to the sibling
  SYS refusal returns (injections + paramError): they carry
  the original manual `pipe`, never fabricated defaults.
- Test locks: §124 P49-01..03. Commit: this commit.

### QA36 — Bot PASS-WITH-NOTES follow-ups on c397727
- Explicit-null `glycolVolPct` no longer cross-inherits onto a
  switched fluid (A51 clearing rule takes precedence over
  uniform-null inheritance; same-fluid null still inherits).
- Duplicate-ID reporting path sanitizes unconnected items
  under deferred invalid globals (parity with grouped path).
- Redundant explicit-null restore branches removed.
- Test locks: §125 P50-01..03. Commit: this commit.

### QA37 — Stage C3 integration (per-circuit editing UI; D5 shim retired)
- `computeSystem` routes nodally whenever `params.circuits` is
  stated — both modes, single-circuit included; the QA26 D5
  "not applied on this single-circuit drawing" warning is
  retired (malformed `params.circuits` warns identically in NET
  and SYS; nodal-failure fallback on a single circuit notes the
  stated overrides were not applied). Unstated drawings keep
  bit-identical legacy results (P51-01 plain-path arm).
- `circuitSummaries`: pump-less stated-flow `flowM3h` readout;
  `boundaryNodes` coupling-port stub (pump nodes / injection
  nodes; no duty math — Stage D).
- App: Loop picker in the sim bar; per-circuit
  fluid/T/glycol/flow/pressure/roughness/bend-K editing routed
  into circuit overrides + registry props `circuit.<i>.<key>`
  (seeded from each circuit's effective state); loop pressure
  per-circuit, elevation stays site-global (readout blanks in
  circuit scope); readout shows per-loop ΣΔp, boundary kind and
  pump-less stated flows.
- Old locks P40-08/P41-02/P43-02/P45-01 rewritten to the C3
  semantics; new locks §126 P51-01..05. Suite 911/0, smoke PASS.
- Test locks: §126 P51-01..05. Commit: this commit.

### QA38 — Ultra QA audit fixes on c2dcd6d (CHANGES REQUESTED → addressed)
- F1 CRITICAL: switching a loop to EG/PG commits the displayed
  glycol concentration into the circuit override (A51 clearing no
  longer strips it into a refusal).
- F2 CRITICAL: SYS refusals paint `system.error` (placeholder pipe
  error was blanking the readout).
- F3 HIGH: single-circuit `pipe.flowM3h` is the solved flow in NET
  and SYS (never the unused slider value); single-loop boundary
  kind shown in the readout.
- F4 HIGH: Clear / Load / autosave reset all per-circuit state
  (overrides, registrations, signatures, scope, picker) and refresh
  a live sim on load; overrides remap by node-set signature when
  circuits shift and prune when they vanish.
- F5 HIGH: units switch repaints circuit-scope widgets (trimmed
  number formatting, no stepMismatch).
- F6 HIGH: ISA mirror decoupled in circuit scope — pressure never
  writes global siteElevationM; elevation control disabled there;
  invalid inputs snap back.
- F7 MEDIUM: registry refusals restore the circuit override;
  programmatic `circuit.<i>.<key>` writes fold into overrides +
  widgets + live sim; circuit constraints align to widget ranges
  (temp −50…100, glycol 0…57).
- F8 MEDIUM/LOW: only applicable overrides route single-circuit
  drawings nodally (no-op entries stay bit-identical legacy, warn
  like NET); Loop picker lists components via new
  `PID_SIM.circuitComponentsOf` before any override exists;
  pump-less ring injection-pair split documented (uniform
  circulation is unattainable without a head element — first/
  last-element pair kept, warning names both nodes); nodal
  branch-end tee-K gap documented (attempted fix reverted: tee
  port-pair K semantics differ by path role, needs its own
  golden-backed change).
- Test locks: §127 P52-01..06. Commit: this commit.

### QA39 — Ultra QA re-audit fixes on ac7a600
- F1 HIGH: `parseScenarioPropertyId` exported on the adapter
  instance — the registry.subscribe gate in app.js was dead at
  runtime (zero listeners ever attached; P52-01's source grep
  could not see it). Execution lock now runs a real instance.
- F2 HIGH: override remap is signature-first (index fallback only
  for never-recorded indices) and runs BEFORE computeSystem in
  refreshLiveSimNow — deleting Loop 1 no longer copies its
  overrides onto the surviving loop in the same solve.
- F3 HIGH: circuit-scope registry refusal repaints scope widgets
  (snap-back) before returning false.
- F4 MEDIUM-HIGH: SCENARIO_WIDGETS temperature ranges widened to
  -50..100 °C / -58..212 °F and global registerScenarios
  constraints aligned (temp -50..100, glycol 0..57) — sub-zero
  loops enterable in every scope.
- F5 MEDIUM: glycol % badge only on EG/PG fluids; switching a
  loop to a non-glycol fluid clears its glycol override (sync +
  subscriber paths); adapter purges drawing-scoped circuit.<i>.*
  scenarios in applyModel(clearFirst) so Load/Clear cannot
  resurrect them (drawing-global scenarios still survive, B0-5).
- Test locks: §128 P53-01..03 (execution-based). Commit: this commit.

### QA40 — Conditional-pass follow-ups on 7e5ae0a
- F1 MEDIUM: registry now mirrors remapped overrides —
  `syncCircuitRegistryC3` runs inside the remap: pushes active
  `circuit.<i>.*` values, unregisters vanished circuits' props,
  drops stale keys at occupant-changed indices (new adapter
  instance method `unregisterScenario`). Seed-registration
  subscriber echoes are suppressed (`circuitSeedingC3`) so
  effective seeds never fold into phantom explicit overrides.
- F2 LOW-MEDIUM: `#sim-fluid` change handler repaints circuit
  widgets — EG→r134a→EG glycol commit/clear is visible in
  `#sim-glycol` immediately.
- Test locks: §129 P54-01..02. Commit: this commit.

### QA41 — Refusal-path picker deadlock (conditional pass on c5e021a)
- On `system.ok === false`, `refreshLiveSimNow` returned before
  `refreshCircuitPickerC3`, leaving `#sim-circuit` listing a
  deleted loop and `simScopeC2` trapped on a phantom index —
  edits then wrote to a nonexistent circuit with no recovery
  path. The refusal branch now refreshes the picker from piped
  components (`refreshCircuitPickerC3(null, items, simElements)`)
  before returning: options track topology, a vanished selected
  index snaps scope to global, and registrations stay current
  during error states (also covers Live-Sim-on into an already
  refusing drawing).
- Test locks: §130 P55-01. Commit: this commit.

### QA42 — Same-index occupant shift repaint (conditional pass on d2e7848)
- Deleting the selected Loop 1 ('0') shifts Loop 2 into index
  '0'; scope stayed '0' (`want === simScopeC2`) so the picker
  skipped `loadScopeWidgetsC3()` and widgets kept showing the
  deleted loop's values while solver/registry used the
  survivor's. The remap now flags scoped-circuit signature
  changes (`scopeOccupantChangedC3`); the picker repaints scoped
  widgets on same-index occupant shifts (vanish/global snap-back
  unchanged).
- Test locks: §131 P56-01. Commit: this commit.

### QA43 — Nodal branch-end tee K (F8a root cause, deferred from QA38)
- `netBranchLaw` charges single-port tee K (F17: branch port 1.5,
  run port 0.5) at every branch end terminated by a tee element,
  at the incident edge velocity; mid-branch tees unchanged
  (through-path pair K via evaluateComponent).
- Reporting: junction-end charges accumulate per tee across
  branches (`junctionEndDetail`) and tee component Δp sums the
  law-applied charges — headline totals reconcile exactly
  (Σ(pipe+comp) = pump rise + junction head on theta).
- Independent Python golden (analytic pump parabola, component
  quadratics, Haaland): Qtot 38.3897, split 27.6203/10.7694,
  Hb 38530 Pa — engine matches ±0.5%. Mesh/segment/uneven/ring
  goldens unaffected (no tee junctions); legacy theta keeps the
  F17 trunk-end exemption (39.0703 bit-identical). The nodal vs
  legacy theta divergence is now a documented convention, not a
  gap (prior QA38 attempt reverted for charging without the
  reporting reconciliation + golden).
- Test locks: §132 P57-01..03. Commit: this commit.

### QA44 — DOM integration runner (Stage-B click-through debt, jsdom)
- New `tests/browser-dom.mjs` (`npm run test:dom`, CI step with
  ephemeral jsdom@31.3.0 install): boots the real index.html +
  app over local HTTP, seeds drawings through the app's own
  localStorage autosave restore, and drives the sim bar with real
  DOM events + programmatic registry writes. 7 cases / 18 checks:
  boot+live readout+picker, programmatic circuit write sync
  (QA39 F1 regression), glycol commit (QA38 F1), refusal snap-back
  (QA39 F3), units repaint (QA38 F5), refusal-path picker
  (QA41), clear reset + registry purge (QA38 F4) — plus zero
  console/page-error assertion per case.
- Honest limits: jsdom has no layout (canvas drawing itself is
  seeded, not clicked), no CoolProp WASM (table fallback;
  refrigerant refusals still surface explicitly). True-browser
  click-through remains pending a real browser runner; pointer-
  drawn deletion legs (QA42-class) stay covered by source locks.
- Test locks: DOM-INTEGRATION ALL PASS (18 checks). Commit: this commit.

### QA45 — Solver-refusal honesty, pump-less ring routing, blocking completeness (risks #3/#4/#5)
- #4 (pump-less injection pair): two defects probed. (a) Nodal law
  silently dropped non-tee junction-end equipment (chiller/HX at
  injection nodes skipped with a misleading QA43 tee reason; ring
  componentDp read 0 against 200 kPa of rated losses). Fixed by
  generalizing QA43 per-leg branch-end charging to any non-pump
  junction-end equipment (evaluateComponent at branch flow),
  reporting the summed law-applied charges; cycle-branch start
  elements (already interior-charged) are not double-charged.
  Independent Python golden: ring split 12.2925/12.7075 at
  25 m³/h, pipeDp 10143.4, compDp 100254.0 — engine exact.
  (b) Unstated pump-less closed rings took the legacy pattern
  path and presented uniform circulation with no head element
  (silent, and different from NET for the same drawing). They now
  route nodally in both modes (named injection-pair split);
  pumped rings keep bit-identical legacy series behaviour.
  Nodal open-chain endpoint losses now match legacy totals.
- #3 (honest refusals, presentation): solve-mode refusals were
  structured (`operatingPoint.solved===false` + reason) but the
  readout headlined the manual stated flow as if it were the
  answer, with the refusal buried at the tail. The app now leads
  with `⚠ Operating point NOT solved: <reason>` + sim-error class
  and labels subsequent figures as the manual stated-flow
  evaluation; legacy-fallback warnings lead likewise.
- #5 (water-cooled chiller without tower): completeness errors
  (missing tower/coils-no-source) stayed advisory by A40 design —
  presence logic cannot judge partial-scope drawings, so
  hydraulics still compute — but `ok:true` hid them in the tail.
  `computeSystem` now returns structured `blockingIssues`
  (error-level subset) on BOTH ok paths, and the app leads the
  readout with `⚠ System incomplete (blocking): … Hydraulics
  below are provisional.` Status-bar blocking count unchanged.
- Test locks: §133 P58-01..06 (golden + routing + parity +
  blockingIssues both paths + app-lead source), DOM cases
  solve-refused/pump-less-ring + blocking-lead execution locks
  (21 checks). Commit: this commit.

### QA46 — Ultra QA changes-requested fixes on QA45 (2 HIGH, 1 MEDIUM, 2 LOW)
- HIGH-1 (physics): QA45's per-leg charging of non-tee junction-end
  equipment mis-scaled whole-device drops (×3 on a degree-3 header,
  ~½× on the injection ring, direction-blind). Reverted to tee-only
  branch-end charging (QA43 stands); non-tee junction equipment is
  excluded from branch laws/totals WITH named warnings (C1b
  deferral) — explicit, never silent. Ring golden reverted to the
  independent pipes+B1 values (10.1349/14.8651, 9346.08/153.91 Pa).
- HIGH-2 (head walk): `elemDrop` keyed by uid overwrote a
  self-cycle tee's departure leg with its arrival leg; `sumElem`
  double-summed the survivor (PD jumps wrong); interior heads on
  non-cycle branches omitted the upstream tee leg. Drops are now
  per-leg (`endLeg` records), `sumElem` sums records, and the
  departure leg drops the head before the first pipe on every
  branch. Audit probes reproduced exactly pre-fix (centrifugal
  H(P2) 26669.70 vs correct 1548.19) and pass post-fix.
- MEDIUM (UI): blocking/fallback texts rendered twice (lead +
  tail). Tail append now filters lead-carried texts.
- LOW: summed junction-end reporting nulls scalar flow/velocity
  (per-leg arrays added); null `netPa` renders `net — (no
  single-loop balance)` instead of `net 0.0 kPa`.
- CI note acknowledged: `test:dom` needs the ephemeral jsdom
  install (documented in the harness header + CI step).
- Test locks: §133 P58-01/02/04 corrected, §134 P59-01..05, DOM
  duplication/net/junction-warning executions (23 checks).
  Commit: this commit.

### QA47 — Ultra QA round-3 fixes (2 HIGH, 1 MEDIUM, 1 LOW)
- HIGH-1: `netSolveBranchFlow` anchored at Q=0 unconditionally —
  depicted ('points') curves with minQ>0 aborted every nodal
  solve (legacy solved). Inversion now anchors each side at the
  branch pump-domain [domLo, domHi] (range intersection).
- HIGH-2: multi-pump/multi-loop nodal operating points render
  `Q=0.00 · H(eq)=0.0` via dsp(null) and mislabel as series. App
  labels network solves as such, renders per-pump flows, omits
  null H(eq); engine now reports the common scalar flow for
  single-circuit equal-flow (series) pumps in operatingPoint,
  circuit summary and headline (multi-circuit stays null).
- MEDIUM: interior `heads[uid]` flipped suction/discharge with
  traversal sign. Canonicalized to the downstream (flow-exit)
  face — traversal-independent; documented in Formula F22.
- LOW: pump-less ring at stated flow 0 skipped the redundant
  nodal attempt (direct zero-flow refusal).
- Test locks: §135 P60-01..06, DOM solve-network-label execution
  (25 checks). Commit: this commit.

### QA48 — Ultra QA round-4 fixes (1 HIGH, 1 MEDIUM, 1 LOW)
- HIGH: depicted ('points') pump curves still failed
  `computeNetwork` whenever dH=0 lay outside the branch's
  evaluable head range (short pipes with loss(maxQ) < H(maxQ),
  parallel depicted, series depicted, classic parallel
  parametric + HX trunk): tree-branch `walkHeads` substituted
  dh=0 on unevaluable laws, the flat retry anchored at Hz20=0,
  and Newton fell into a shutoff-boundary basin (pump flows ->0,
  steps exploding to ~1.5e6 Pa). Fix: branch pump-domain
  clamping at every nodal entry point (inversion AND all
  warm-start walks/seeds) + multi-start Newton (tree-walk
  clamped / all-branch clamped / mid-domain pump-seeded / flat,
  band-filtered) + bracketed bisection-secant fallback for
  single-unknown circuits. Infeasible ranges (no root inside
  the curves) refuse honestly as non-convergence — the false
  "pump has no head at |Q|=0" diagnosis is gone.
- MEDIUM: pure-ring datum element stored its suction face
  (pinned 0 Pa) while every other element stores its downstream
  face. The datum now stores its downstream (flow-exit) face —
  discharge face for Q>0 — making the Formula F22 guarantee
  unconditional. Junction datums in branched circuits unchanged.
- LOW: multi-loop solve headline led with the unused manual
  slider flow (`pipe.flowM3h` is only overwritten for
  single-circuit solves). The scalar token is omitted when the
  solved operating point has null scalar Q; per-pump flows in
  the operating-point segment carry the information.
- Test locks: §136 P61-01..08, DOM headline check (28 checks).

### QA49 — Ultra QA round-5 fixes (2 HIGH, 1 LOW note)
- HIGH-1: failed attemptNewton48 candidates committed negative
  branch.lastQ values onto shared branches; netSolveBranchFlow's
  root preference flipped on the sign, so bisect48()'s residual
  jumped across the reverse-root discontinuity and bisected onto
  it — equal parallel depicted pumps failed for minQ 5/8/9/10
  while legacy solved. Fix: snapshot/restore lastQ per Newton
  attempt (failures fully isolated), pumpPref-consistent lastQ
  reset before bisect48(), and a residual-based bisection stop
  (width-only stopping stalled above the acceptance gate).
- HIGH-2: opCommonFlow47 collapsed equal pump flows to a scalar
  operating flow without distinguishing series from parallel —
  identical parallel pumps reported one branch flow (half the
  real total) as operatingPoint.flowM3h/totalFlowM3h, circuit
  summary flow and headline. Fix: scalar collapse only for
  same-branch (series) pumps via interiorDetail branch identity;
  parallel totals are pump-flow sums with null scalar (per-pump
  flows ride pumpFlows).
- LOW (note, no code change): totals.pumpRisePa sums all pumps
  (2 x 188 = 376 kPa on the parallel fixture) beside net — ;
  consistent with totals.pipeDpPa summing all pipes — verified
  honest pairing, left as-is.
- Test locks: §137 P62-01..04. Commit: this commit.

### QA50 — Ultra QA round-6 fixes (2 HIGH)
- HIGH-1: the QA49 bisect reset (clampFlowToDomain48 of bq0)
  preserved bq0's sign; leaf elimination assigns bq0 opposite
  pumpPref under t1->P->t2 orientation / branch-order swaps, so
  bisect48() was still poisoned into the reverse-root jump.
  Fix: lastQ = NaN before bisect48() — netSolveBranchFlow then
  always honors pumpPref regardless of ordering (audit
  counterfactual-verified). Forward, reversed and both-order
  asymmetric fixtures now solve identically.
- HIGH-2: opTotalFlow49 blindly summed all pump flows whenever
  the circuit was not single-branch — double-counting series
  stages (trunk booster, 2x2 series-parallel: exact 2x totals).
  Fix: totalFlowM3h is defined only for a clean parallel bank
  (>=2 distinct pump branches, same junction pair, exactly two
  circuit junctions) as one representative flow per pump branch;
  booster / primary-secondary / mixed topologies report null.
- Test locks: §138 P63-01..04. Commit: this commit.

### QA51 — Ultra QA round-7 fixes (1 HIGH, 1 MEDIUM/LOW, 1 LOW-doc)
- HIGH: clean-bank total still misreported on 2-junction
  trunk-booster (third path all-pump: exact 2x sum) and opposing
  pumps (fighting magnitudes summed, 82.9x net HX flow) — the
  QA50 test sorted the junction pair and ignored direction and
  branch passivity. Fix: clean49 additionally requires all pump
  branches to carry flow in the same directed sense along the
  pair (branch-record signed flows) AND at least one non-pump
  return/load branch joining the pair; otherwise total is null.
- MEDIUM/LOW: reported totals.pumpRisePa / summary pumpRisePa
  was the raw traversal-signed sum (269 kPa vs 367.6 kPa losses
  on the booster fixture; ~0 on opposing pumps) beside unsigned
  loss sums. Reported pumpRisePa is now the unsigned sum; the
  signed sum is kept internally for single-loop netPa/headM.
- LOW (doc): rated-dp Δp scaling does not rescale by rho/SG on
  fluid change — the water-rated (SG≈1.0) basis is now documented
  in Formula.md F7, Assumptions.md A13b, and at the
  equipment.js site (behaviour unchanged, locked).
- Test locks: §139 P64-01..05. Commit: this commit.

### QA52 — Ultra QA round-8 fixes (1 HIGH, 1 MEDIUM, 2 LOW)
- HIGH: QA51's unconditional unsigned pumpRisePa broke the
  single-loop balance identities on opposing-pump loops
  (424.4 kPa reported beside netPa 0 / headM 18.6 m). On single
  loops the reported pumpRisePa is now the flow-direction net
  rise (loopSgn x traversal-signed internal sum): pumpRisePa -
  losses = netPa and pumpRisePa/rhog = headM hold by
  construction, traversal-independent. Off-loop it remains the
  unsigned gross sum where netPa/headM are null.
- MEDIUM: parallel-pump deadhead (weak pump shutoff below the
  head imposed by a stronger sibling) refused with a generic
  non-convergence. The failure path now identifies it: pump
  branches grouped by junction pair, deliverable rise measured
  in each pump's own direction at a representative forward
  flow; a branch whose forward root vanishes at the strongest
  sibling's imposed head difference is named deadheaded/
  back-driven in the refusal message.
- LOW: pump-branch identity keys built by string joins collided
  on separator-containing edge ids ('e1','e2' vs 'e1,e2') —
  keys are JSON-serialized now. Stale QA20-08 comment and the
  Formula F22 traversal-signed wording updated to QA52
  semantics.
- Test locks: §140 P65-01..05. Commit: this commit.

### QA53 — Ultra QA round-9 fixes (1 MEDIUM, 1 LOW)
- MEDIUM: the QA52 deadhead diagnosis grouped pump branches by
  unordered junction pair without direction, and treated any
  null root as deadhead — an opposing sibling aiding a pump
  forward past its curve limit (runout) was falsely blamed as
  deadheaded. The diagnosis now compares only same-directed
  siblings and classifies by imposed-drop position: beyond the
  weak branch's edge drop (rise beyond shutoff) or a reverse-sign
  root = deadheaded/back-driven; beyond its max-flow drop =
  runout past the curve range (distinct message).
- LOW: multi-circuit totals.pumpRisePa switched to the unsigned
  gross sum while per-circuit summaries report loop nets, so
  totals no longer reconciled with the summaries beside it.
  On multi-circuit drawings totals.pumpRisePa is now the sum of
  the reported per-circuit values.
- Test locks: §141 P66-01..04. Commit: this commit.

### QA54 — Ultra QA round-10 CRITICAL fuzz catch (phantom reverse roots)
- Randomized parallel-pump fuzzing found order-dependent spurious
  reverse-flow roots in ~30% of cases (18/60): reversing input
  order flipped between the true all-forward solution and a
  phantom solution with a pump flowing ~218% of rated BACKWARD,
  both ok:true with KCL~0. Root cause: netBranchLaw evaluates
  H_pump(|Q|) at Q<0 (curve undefined there — a fictitious root
  exists wherever Q² pipe loss overtakes H(|Q|)), and
  nearer-to-lastQ root selection locked onto it once an accepted
  Newton step committed a negative lastQ.
- Fix (circulation circuits only, ctx.fwdOnlyQ54): pumpPref root
  selection is DECISIVE whenever the forward root exists, and
  converged solutions containing pump-branch flow against
  pumpPref are REJECTED (next candidate / bisect / deadhead
  diagnosis). Injection-imposed reverse flow (boundaryKind
  'injections') is untouched: still modelled with its warning
  (P67-03 guard; P23-12 intact).
- Test locks: §142 P67-01..03 — audit repro #1 order identity +
  seeded 12-case near-identical-triple fuzz sweep asserting
  outcome-class agreement across input reversal (identical
  all-forward flows, or identical deadhead diagnosis).
- PR held at DO-NOT-MERGE pending round-11 re-audit per audit.

### QA55 — Ultra QA round-11 fix (HIGH, depicted-curve REV refusal)
- Depicted (minQ>0) parallel pumps solved in FWD order but
  refused in REV order with a false deadhead accusation
  (13.3% of depicted fuzz trials): the datum flip put the root
  in a ~15 kPa sliver between the last finite bisect scan point
  and the evaluability boundary; the fixed scan spacing sampled
  only same-sign finite residuals and never bracketed it.
  bisect48() now inserts midpoint refinements around
  finite-window edges (incl. NaN neighbours) for a few rounds
  until a sign change brackets or the window is exhausted.
  Audit repro i=0 and all order permutations now solve
  identically (10.0040/14.0515/8.9676, total 33.0231).
- The deadhead diagnosis wording now notes its domain-edge-head
  comparison basis for depicted minQ>0 curves (parametric
  wording unchanged).
- Test locks: §143 P68-01..03. PR remains DO-NOT-MERGE pending
  round-12 re-audit.

### QA56 — Ultra QA round-12 follow-up (canonical datum + edge-only bisect)
- Round-12 verdict on QA55: conditionally mergeable, zero math
  errors; remaining non-blocking tail was 1.0–1.7% depicted
  minQ>0 order sensitivity (4/320 extreme random trials) plus a
  4.3 s worst-case refusal scan from QA55's all-interval
  refinement. Same mechanism as QA54/QA55: the island datum was
  the first junction by element insertion order, so REV input
  flipped the datum and the numeric path. The datum is now the
  lowest junction uid (lexicographic) per island — the unknown
  set is input-order invariant — and bisect48() refines only
  finite<->NaN evaluability edges by binary search (≤50 halvings
  per edge, sign-checked against the previous finite sample),
  replacing QA55's 4 rounds over every finite interval. Seeded
  fuzz (mulberry32 seeds 777/20270102/424242, 520 depicted
  2–4-pump trials): 0 FWD/REV mismatches post-fix (2 pre-fix in
  the same harness), worst-case pair time ~0.37 s.
- Test locks: §144 P69-01..03 (seeded trial-66 case locked both
  orders + canonical-datum heads; genuinely infeasible depicted
  bank still refuses identically in both orders). P24-02 zero-flow
  lock relaxed to tolerance (canonical datum changes the Newton
  path; bridge residual ~1e-16 m3/h instead of exact 0.0).
- Round-12 also verified clean: Haaland/Cv/pump/moist-air goldens,
  510-trial network fuzz conservation, parametric parallel
  150-trial order invariance, 40/40 meshed trials. Nominal-bore
  sizing note (parseDN uses nominal DN mm, not schedule ID) left
  as-is — documented behaviour, not changed in QA56.

## Tertiary audit batch 2 (2026-12-31) — verified, no code change

- **SEMI-04/SMALL-05 bendWeight.** Probe: aligned facing ports
  30 px and 100 px apart → simplified 2-point route, bendWeight 0
  (no micro-jog double-count). A true U-turn counts 2.0 — two
  elbows' worth, accepted as modelled. NaN points yield 0 bends
  silently; app inputs are editor-routed finite points. No change.
  (Editor-side refuted entry: phase-0 bugs.md.)

## Sonnet tertiary audit batch A (2026-12-31, §13) — engineering numbers

Static-read audit (claudesonnet5.6.html); every claim re-probed
against the real modules before fixing.

- **F03 Unconnected equipment polluted totals.** Symptom: a loose
  chiller (no pipe) added 2,000 Pa and a loose pump 41.6 m rise to
  the totals, evaluated at the global flow. Cause: `evaluateAtFlow`
  fell back to `pipe.flowM3h` for components with no incident pipe.
  Fix: components with no computed incident pipe are skipped with
  an explicit warning. Lock: §13. Commit: this commit.
- **F04 Parallel totals double-counted.** Symptom: ΣΔp summed both
  parallel branches and both parallel pump heads (209 kPa rise for
  two 10.7 m pumps); net never reconciled. Fix: totals describe one
  path (trunk + first branch, A39); probe net ≈ 0.00002 Pa on the
  §13 topology. Lock: §13. Commit: this commit.
- **F05 Steam/air/gas/drain/signal lines calculated as water.**
  Symptom: only `electrical` was skipped; a steam line got water
  Δp. Cause: skip was electrical-only. Fix: hydraulic allowlist
  (untagged/process/cooling-water) in `computeConnections` +
  `detectTopology`; everything else skipped with a reason (A39).
  Lock: §13. Commit: this commit.
- **F06/F07 (sim halves) — see equipment entries below; PD solve.**
  PD pumps were solved as constant pressure rise (centrifugal
  physics inverted): probe solved a 400 kPa PD pump at 63.5 m³/h.
  Fix: series fixed-flow solve at rated displacement
  (`source: 'pd-fixed-flow'`), parallel/mixed PD fails explicitly,
  manual totals exclude PD rise with a warning (A14/F11 rewritten).
  Lock: §13. Commit: this commit.
- **F12 Velocity source string-sort.** Symptom: with pipes `c10`
  (DN50) and `c2` (DN100) at a valve, lexicographic sort picked
  `c10` — 16× Δp error. Fix: natural id order (`c2` before `c10`);
  A38 wording updated. Lock: §13. Commit: this commit.
- **F13 Non-monotonic depicted curves accepted.** Symptom: heads
  rising with flow passed `cleanPumpCurvePoints`/`pumpCurveProblem`;
  bisection could silently return one of several roots. Fix:
  `pumpCurveProblem` rejects rises beyond digitising noise
  (0.05 m / 0.1% of max head). Lock: §13. Commit: this commit.
- **F16 Solve mode blocked at manual flow 0.** Symptom: flow slider
  at 0 → "Set a positive volumetric flow" even in Solve mode.
  Fix: solve mode substitutes a pump rated flow (else 1 m³/h) for
  the initial display evaluation. Lock: §13. Commit: this commit.
- **Orifice permanent loss (F06).** Symptom: K from the tap formula
  (40.3 at β=0.5) was charged as system loss — ~37% overstatement.
  Fix: ISO 5167 permanent-loss ratio (K_perm ≈ 29.45 at β=0.5);
  tap K and ratio reported on the result (F9/A17 updated).
  Lock: §13 (+ corrected §6 lock). Commit: this commit.
- **Flow-meter auto-matched to orifice (F14).** Symptom: the
  `flow-meter` symbol resolved to `orifice-plate` (β=0.5, K≈29.5)
  even for mag/ultrasonic meters. Fix: removed from
  `matchSymbols`; assign orifice type explicitly when wanted.
  Lock: §13. Commit: this commit.
- **Calc impossible inputs (Low).** `pipeVelocity(10,-50)` returned
  a positive velocity; negative flow → negative velocity; infinite
  length → infinite Δp; junk roughness silently → smooth pipe.
  Fix: finite/positive guards in `pipeVelocity`/`reynolds`/
  `pipePressureDrop`/`frictionFactor` (omitted roughness still
  means smooth, documented in F3). Lock: §13. Commit: this commit.
- **Equipment overrides unrange-checked (Low).** Symptom:
  `valuesFor` accepted capacityKw −5, cop −1, efficiency 2.
  Fix: `FIELD_RANGES` + `valueInRange` in `valuesFor` (out-of-range
  falls back to default); `defaultValues()` helper added for the
  inspector type-reset (app wiring in batch C). Lock: §13.
  Commit: this commit.
- **Tee branch K=0 replaced by 1.5 (Low, was Verify).** Symptom:
  `numOr` required > 0, so a stored branch K of 0 became 1.5
  (1,498 Pa probe). Fix: `numOr` accepts ≥ 0. Lock: §13.
  Commit: this commit.
- **F15 Port identity ignored in circuit graph (Verify).**
  Verified as stated and already documented: the graph is
  element-based (A29/A31); multi-circuit elements make patterns
  unsupported and fail explicitly. Port-pair graph construction is
  Phase 4/5 work (B0-7). No change.
- **F17 No closed/isolated valve state (Low).** Verified: valves
  are fully-open K/Cv only; check valves pass either direction in
  the solver. Opening-%/closed states are Phase 5 feature work —
  logged here as a known limitation, not changed in this batch.

## Hydrogen tertiary round 3 batch E (2026-12-31, §14) — solver integrity

Audited commit `6d1b105`; every claim re-probed on real modules.
Several findings were leftovers/regressions of the Sonnet batches.

- **SIM-01 Parallel totals broke under connection-id reordering.**
  Batch-A one-path totals summed junction tees' whole-element
  evaluations (lowest-id velocity source) while the solver charges
  branch-end junction K at exact end edges: probe netPa −4,287 Pa
  at solved head equality (Hydrogen: −28.3 kPa, geometry-dependent).
  Fix: totals exclude junction elements and add branch[0]'s two
  solver-consistent junction-end charges. A39 amended. Lock: §14.
- **SIM-02 Solver vs final-evaluation velocity rules diverged.**
  `evaluatePath` used first-traversal-edge velocity,
  `evaluateAtFlow` lowest-id: mixed-DN loop (DN100/DN25) solved
  then rejected 'residual too large'. Fix: evaluatePath uses the
  lowest-id incident path edge (A38 everywhere). Lock: §14.
- **SIM-03 `solveForNetHead` fabricated branch flows.** Endpoint
  clamps (lo/hi) returned finite flows for deadheaded/
  out-of-range branches; flow-weighted residual masked them.
  Hydrogen's exact numbers did not reproduce (geometry-dependent)
  but the clamp mechanism is in the code. Fix: NaN outside the
  bracket (netHead increases with Q); callers fail explicitly
  ('cannot evaluate...'); depicted ranges never extrapolated.
  CRIT-02 lock updated to the new explicit reason. Lock: §14.
- **SIM-04 Disconnected circuits polluted solved totals.**
  `finishSolved` evaluated ALL items at the solved flow (probe:
  netPa −4.22 MPa from a second loop). Fix: non-focus pipes/
  components marked skipped 'outside the solved circuit', totals
  retotaled over the focus circuit. Lock: §14.
- **SIM-05 Manual parallel fallback claimed reconciliation.**
  Failed branch split applied the stated total to every pipe
  (mass broken) while the totals warning claimed reconciliation;
  the thetaFlowsAt-null path warned not at all. Fix:
  thetaSplitFailed tracking + honest wording. Lock: §14.
- **SIM-06 2-node theta misreported 'no pump'.** Pump/chiller as
  junctions are sliced from every evalUids. Fix: junctions
  resolving to non-tee equipment types are explicitly unsupported
  ('not a tee junction'). Lock: §14.
- **SIM-07 Placeholder flow leaked on failed solve at flow 0.**
  Batch-A substitution presented ok:true at 1 m³/h. Fix: failed
  solve with stated flow ≤ 0 returns the zero-flow error plus the
  solve reason. Lock: §14.
- **SIM-08 Plain-{} maps crashed on prototype uids.** 'toString'/
  'constructor'/'valueOf' threw TypeError in computeSystem.
  Fix: Object.create(null) for every uid/connection-id map in
  sim.js. Lock: §14.
- **SIM-09 Odd-port pumps unverified silently.** pumpSign/
  flowSigns hardcode suction/discharge; ISO/legacy pump symbols
  (port-1/port-2, n/s/w/e) default +1. (Hydrogen's example symbol
  iso-x5101 does not exist; iso-2301 used.) Fix: explicit warning
  when a pump's incident ports lack 'discharge'. Lock: §14.
- **SIM-10 Cumulative curve rise evaded monotonicity.** Adjacent-
  only tolerance passed 50 × +0.04 m drift (+20% head). Fix:
  running-minimum comparison in pumpCurveProblem. Lock: §14.

## Whole-system completeness warnings (2026-12-30, §15) — live parametric feedback

- **Removing a critical component was invisible.** Deleting the
  only cooling tower (or the only chiller, or leaving coils with
  no cooling source) produced no feedback: the sim only ever
  warned about hydraulics (pipes, pump curves), never about
  whole-system gaps. Symptom → cause: no drawing-level
  completeness logic existed anywhere.
- **Fix:** pure `EQUIP.systemIssues(elements, connections)`
  (js/equipment.js) — presence of resolved types sheet-wide,
  subject elements gated on being connected into a circuit:
  water-cooled chiller + no tower = error; connected coils + no
  chiller = error; connected tower + no chiller = warning;
  connected chiller + no pump = warning. New per-instance
  chiller field `condenserType` (auto/water/air; auto = needs a
  tower once connected) with inspector select. Surfaced three
  ways: sim readout warnings (⚠) with error-level issues also
  turning the readout red (sim-error class), a permanent
  status-bar summary ("⚠ system incomplete (n blocking)") that
  works with live sim off, and computeSystem's `systemIssues`
  array. Registered as Assumptions A40 + Formula F19.
  Deliberately NOT checked: capacity adequacy (kW sums) —
  nameplate ratings are not loads; that needs the Phase 5
  room/load model. Locks: §15 (13 checks incl. sim integration).

- **Double-audit brute force (2026-12-30).** Independent
  role-based oracle vs `systemIssues` over 252 exhaustive state
  combos (chiller cond×connected × tower × coil × pump, incl.
  engType-none tower and junk sprinkles) + 8 targeted
  multi-chiller cases: 0 mismatches; determinism and
  no-input-mutation asserted per case (frozen-input subset
  included). 3,000 hostile-fuzz inputs (Symbols, lying getters,
  junk types): never throws, outputs always well-formed.
  Sim integration checked in manual + solve modes (7 plants):
  `systemIssues` field agrees with the direct call and texts
  ride in warnings; static check confirmed the readout slice
  keeps appended texts visible in both paths. One cosmetic
  edge fixed: uid-less elements could false-match
  `connected["undefined"]` — now guarded (`el.uid != null`).
  Locks: §15 matrix (12 cases) + uid guard.

- **Batch G — hostile-input hardening (2026-12-30, audit
  round 4).** A hostile-input battery (throwing getters,
  Symbol values, non-array collections) found surviving
  throw paths in public entry points; all now degrade to
  their documented invalid/skipped/default results:
  `calc.pipePressureDrop` (reads wrapped → null),
  `fluids.properties` (state read → `{ok:false}`),
  `equipment.resolveTypeId`/`valuesFor` (hostile records →
  no-type / defaults), `sim.computeConnections`/
  `computeSystem` (`safeNum` coercions, `cleanParams` +
  `safeArray` entry sanitizers, null pipe/element guards —
  Symbol/null params/items/elements no longer crash),
  `deps.registerProperty`/`registerUnit` (impl wrappers →
  `{ok:false}`), `routing` (`+Symbol` rot/angle/offset →
  identity/defaults). Verified clean and left alone:
  deps subscriber reentrancy (events queue, depth 1,
  50-deep chain terminates), registry cycles via
  `setDependencies` (graph.js is the cycle authority by
  design), editor JSON round-trip (condenserType + custom
  ports survive). Locks: §16 (13 checks).

- **Audit rounds 5–8 (2026-12-30, ten-round campaign).**
  R5 numeric extremes: calc leaked `Infinity` on intermediate
  overflow → finite-guards in `pipeVelocity`/`orificeDp`/
  `pipePressureDrop` (§17). R6 string/identity attacks:
  `__proto__` & friends clean everywhere — deps refuses reserved
  ids, graph/sim/equipment maps null-prototype, no pollution
  (§18). R7 aliasing: `EQUIP.TYPES`/`FIELD_RANGES` and fluids
  tables were live shared state → frozen; deps getters copy,
  emit-time structural mutation queued safely (§19). R8
  determinism: shuffled inputs give identical per-pipe values
  and bit-identical solved flows; grand totals may differ ~1 ULP
  (FP addition order — accepted, tolerance-locked) (§20).

- **Audit rounds 9–14 (2026-12-30, ten-round campaign).**
  R9 editor state machine: loadJSON atomicity, undo cap, delete/
  undo fidelity verified (§21; SYMBOLS deliberately unfrozen —
  satellite libraries push at load). R10 solver topologies:
  rings/series solve, islands/self-loops/degenerate curves refuse
  with reasons (§22). R11 units: 39 absolute conversions match
  their definitions (§23). R12: duplicate connections in files
  now dropped at load like addConnection (§24). R13 scale: 50k
  graph ring, 10k deps chain, 200-pipe solve, 20k-element load
  all correct (§25). R14 integration: sim≡direct CALC+FLUIDS
  bit-exact, manual@Q* reproduces solved points, registry↔graph
  equivalence, script load-order contract (§26).

- **Batch H — glycol fallback tables (2026-12-30).** EG/PG water
  mixtures now served by the Melinder (2010) correlations — the
  exact polynomials behind CoolProp's INCOMP backend, transcribed
  from CoolProp's `MelinderFluids.py` and validated digit-for-digit
  against CoolProp-published values. Served by the rank-100
  'tables' FALLBACK backend (`registerBackend` seam in fluids.js);
  Phase 5 CoolProp registers rank 0 and becomes primary for ALL
  fluids — tables must not grow into a rival engine. Concentration
  basis: volume fraction 0–0.6 (HVAC charging convention), converted
  to mass fraction at the seam (pure densities @20 °C). Guards:
  −50–100 °C, ≤60 mass%, T ≥ mixture freeze point (honest errors).
  Brine/refrigerant remain CoolProp-only stubs. Sim passes
  `params.glycolVolPct`; UI gained a Glycol % slider. Locks: §27
  (5 checks) + 2 rewritten stub-era locks. Registered as A8
  (rewritten) + Formula F20. User case: 10 vol% EG, 4 kW @ 0.5 kg/s
  → cp 4024 J/kg·K → ΔT 1.99 K.

## Audit R21 (2026-12-31) — routing geometry hardening

4000-case fuzz of `routePoints` + 3000 of `routePointsAtAngle`.
Defect: plain midpoint routing had no fold-back guard — when the
elbow lane lay behind a stub, collinear simplification erased the
stub point and the pipe visually exited through the symbol body.
Fix: orientation swap when the other elbow is fold-free (cf. CAN-04);
unchanged when both fold (ports facing away — no fold-free single
elbow exists; angled override is the manual escape) or when the
preferred elbow is already clean. Also: collinear removal no longer
strands ≤0.5px hops, and null/string/Symbol geometry degrades to
NaN points instead of throwing (string coords now coerce numeric).
Documented residual: `routePointsAtAngle` can still fold >90° at a
stub junction when a port faces away from its lane (stub ⟂ lane) —
single-lane geometry cannot avoid it; CAN-04's slide guard covers
the along-lane cases and always prevents lane inversion. Locks: §34.

## Audit campaign R15–R24 (2026-12-31) — consolidated record

Ten-round audit requested by user; suite 439 → 461 locks (§28–§37).

- **R15 glycol deep-dive** (§28): EG grids exact vs CoolProp-published
  Melinder values; PG ~0.5% vs inhibited-product tables accepted as
  source-basis difference (locked to Melinder-exact). Defect fixed:
  backend chain passed junk results through verbatim — now only
  `{ok:boolean}` object results accepted; throwers fall through.
- **R16 sim boundaries** (§29): `flowM3h=Infinity` slipped the
  positive-flow gate — finite now required. All other knobs honest.
- **R17 component abuse** (§30): all 20 types under numeric poison.
  First pass vacuous (probe passed type objects, not ids) — caught by
  R18 and re-run honestly; lock made non-vacuous.
- **R18 pump curves + overflow** (§31): `ratedDpKpa=1e308` →
  `pressureDropPa=Infinity` across rated kinds — computed results now
  finite-guarded (`finish()`); throwing point getter crashed the
  evaluator — curve sanitization now try/caught. Strict whole-curve
  rejection (invalid point / duplicate-q-two-heads) confirmed by design.
- **R19 deps adversarial #2** (§32): no defects. Reserved ids, cycle
  storage with terminating propagation, 20k-deep iterative chains,
  subscriber storm cap (MAX_EVENTS_PER_FLUSH), clone immunity.
- **R20 graph property fuzz** (§33): 3000 random graphs vs independent
  Warshall oracle — cyclic sets, topo order, witness cycles, dangling,
  traversals all exact; permutation-invariant; invalid inputs rejected.
  One probe-oracle bug (Warshall update) fixed along the way.
- **R21 routing geometry** (§34): plain `routePoints` folded pipes back
  through symbols when the elbow lane lay behind a stub — orientation
  -swap guard added (cf. CAN-04); simplify no longer strands ≤0.5px
  hops; junk geometry degrades instead of throwing. Residual
  both-facing-away folds documented as single-elbow/single-lane limits.
- **R22 mega-fuzz incl. BigInt** (§35): ~9000 hostile calls across all
  module APIs. Fixed: frictionFactor subnormal-Re overflow, parseDN /
  velocityByConnection / evaluateComponent / pumpCurveProblem /
  valueInRange / routing throw sites, polylineLength/bendWeight NaN
  propagation. Exemptions documented: routing NaN-out, pumpCurveRange
  `maxQ=Infinity` unbounded sentinel.
- **R23 physics invariants** (§36): monotonicity + identities vs
  independent oracles (iterated Colebrook, bisection operating point).
  No defects; one probe false alarm (Cv SG=1 by design in calc).
- **R24 regression + drift** (§37): all round probes re-run clean
  (round15 PG item = accepted basis difference). Formula F1–F20 and
  Assumptions A1–A40 registers verified complete with all js/
  citations resolving; new lock guards both registers. No stale
  glycol-stub language, no TODO/FIXME, deterministic suite.

## External verification audit R25–R34 (second AI findings are leads only)

External-source campaign (expected values from textbooks/standards/
libraries, never from our own output). Rounds:

- **R25 source audit:** every constant traced externally — Haaland
  coefficients, laminar 64/Re, g = 9.80665 (CGPM definition),
  Cd = 0.61 (ISO 5167 sharp-edged typical), Cv conversion constants
  (exact gallon/psi definitions), valve K defaults inside Crane
  TP-410 spreads (Assumptions gate range corrected to 0.10–0.22).
  No placeholder/seed data found in production paths.
- **R26–R27 goldens:** published worked examples reproduced —
  300 L/min/100 m/50 mm steel (v, Re, Colebrook f, dp);
  Haaland table + library digits; 500-rule 100 GPM×10 °F;
  Cv globe/gate 4-in example; WPI pump BHP examples; ISO orifice
  example (25 kPa tap → 73% permanent). Tolerances set BEFORE
  running; one probe unit slip fixed probe-side only.
- **R28 cross-checks:** water table vs CoolProp/IAPWS
  (rho ≤0.011%, cp ≤0.07%, mu ≤0.7%); 40-case dp chain vs
  independent Python Haaland ≤0.1%; ours vs iterated Colebrook ≤1.4%.
- **R29 units/dimensions:** Pint confirms conversion constants
  (gpm factor rel 5.6e-7, Pa/psi rel 4.3e-8) and formula dimensions.
- **R30 invariants:** 12,000 random checks (monotonicity, orifice
  ratio bounds, pump energy, Cv round-trip 1e-9).
- **R31 edges:** explicit zero/negative/blank/huge/out-of-table
  matrix — nulls/skips/errors, never silent guesses.
- **R32 end-to-end:** totals = sums of parts; sim dp = direct calc;
  operating point reruns to netPa ≈ −5e-6 Pa; JSON bit-exact;
  rounding is display-only.
- **R33 mutations:** 9 deliberate formula breaks all detected by
  golden tolerances; run exposed two golden-set gaps (mid-rough
  Haaland digit, minorK difference) — closed in §54.
- **R34** placeholder sweep + regression lock (see §55).

Standing rule (user-directed): expected values must never be tuned
to code output; a second AI's suspicions are leads, not evidence;
no test set proves zero errors — qualified human review required
before any real design use.

### QA58/QA59 (PR #58 review) — Stage D1 room load engine: OA folded into space load, supply infeasibility unflagged
- Symptom: outdoor air was added to the room sensible load and sized the room supply airflow (G1: 1844.7 m³/h, +35 % over the space-only 1366.24 m³/h). A 13 °C supply that cannot absorb the latent load (saturation) returned ok with no warning. Over-ventilation (OA dry-air flow above supply) was silently accepted. Non-physical inputs to `airDensityAndCp` returned negative density/cp; throwing input getters escaped; SHR out of range had no warning; an undefined coil SHR had no reason; a failed supply-state evaluation was silently null; the A52 density difference was understated (≈1 % instead of +3.8 %).
- Cause: the D1 first revision merged the ventilation load into the space load; supply feasibility and mass-flow consistency were not checked; input guards missing.
- Fix: space, ventilation and coil loads reported separately; supply airflow from space sensible only; implied supply humidity from the space enthalpy balance, flagged infeasible against saturation and zero; over-ventilation flagged; input guards, throwing-getter refusal, SHR/coil-SHR warnings and reasons; A52 density corrected; F23/A52 updated.
- Test lock: §145 P70-01…P70-28 (tests/test-logic.js).
- Commit: 0e9a750 (QA59); QA60 masking/tolerance fix: 911b46e; QA61 nits: c0f5093; QA62 ΔT<=0 feasibility reason: this commit.

### QA63 (PR #59 review) — Stage D2a dry coil: null dew-point crash, ε cancellation, non-finite results returned ok
- Symptom: (1) `coilDry` threw `TypeError: Cannot read properties of null (reading 'toFixed')` for RH = 0 with water below 0 °C, and for RH = 1e-9 or −100 °C/RH 0.5 with water below 0 °C (null dew point coerced to 0 °C). (2) As Cr → 1⁻, the ε formula cancelled: at δ = 1e-15 and small NTU ε fell to 0 (−100 %), and at NTU ≈ 2.27 it was off by up to 2.9 %. (3) Water Cw = ∞ (massFlow 1e305 × cp 1e10) returned `ok: true` with duty 5927 W and NaN energy residual. Water at −300 °C was refused only by accident.
- Cause: the dew-point gate compared against a null value; ε used `1 − Cr·e^(−z)` with near-equal terms; derived quantities were not finiteness-checked; no absolute-zero check.
- Fix: dew-point gate skips RH = 0, refuses RH > 0 with unavailable dew point; water at or below −273.15 °C refused; stable ε = N/(N + ω·e^(−z)) with ω from Cmax − Cmin; finiteness guard on capacity rates, NTU, ε, duty, outlets and residual terms.
- Test lock: §146 P71-10…P71-17 (tests/test-logic.js).
- Commit: this commit (QA63). Suite 1029/0.

### QA64 (A53 VERIFY items) — Stage D2b: cross-flow dry coil, enthalpy-potential wet coil, caller freeze point
- Symptom: A53 flagged three approximations: counterflow geometry for a finned coil; the dry/wet split refused every coil colder than the air's dew point (most chilled-water coils); and no freeze check on the water side.
- Cause: first-slice simplifications, recorded as VERIFY rather than fixed.
- Fix: (A53a) dry coil is cross-flow, one fluid mixed, air unmixed; (A53b) wet regime (water inlet below dew point) uses the enthalpy-potential contact-factor model, returning sensible/latent duty and condensate; (A53c) freeze gate refuses a water inlet at or below the freeze point (default 0 °C, caller-supplied for glycol/brine).
- Behaviour changes: water inlets at or below 0 °C are now refused unless a freeze point is supplied (P71-10/11 updated to pass one). The Cr → 1 limit moved from counterflow to cross-flow (P71-04, P71-16/17 updated). Water below the dew point is now computed, not refused (P71-06 updated).
- Test lock: §146 P71-01…21 (tests/test-logic.js); wet golden from an independent Python derivation.
- Commit: this commit (QA64). Suite 1034/0.
