# Engineering Verification Protocol (EVP)

**Project:** Engineering Companion Framework (ECF) — P-ID-Simplfied
**Status:** Adopted 2027-01-01. Applies to **every** pull request and to
every AI or human QA audit of this repository, without exception.
**Machine-readable pointers:** `.github/muse-instructions.md` (GitHub
AI instructions), `AGENTS.md` (agent harnesses),
`.github/pull_request_template.md` (PR acceptance checklist),
`.github/ISSUE_TEMPLATE/qa-finding.md` (finding format),
`.github/workflows/pr-verification-protocol.yml` (posts this protocol on
every new PR).

**Purpose:** Independent engineering validation, calculation
verification, automated testing, and regression prevention.

---

## 1. Core Principle

Every engineering calculation implemented in ECF must be independently
verifiable.

Code correctness does not automatically establish engineering
correctness.

A calculation can:

- Execute without errors but produce incorrect results.
- Match expected results for normal inputs but fail at boundaries.
- Use mathematically valid formulas with incorrect engineering assumptions.
- Produce correct outputs while violating physical laws.
- Break previously validated calculations after unrelated modifications.

Therefore, ECF must maintain independent verification mechanisms
separate from its primary implementation.

AI agreement is not proof of engineering correctness.

---

## 2. Responsibilities

### 2.1 Arena AI — Developer

Responsible for:

- Implementing engineering calculations.
- Writing unit and integration tests.
- Maintaining calculation modules.
- Fixing identified defects.
- Providing evidence for claimed corrections.
- Maintaining compatibility with existing functionality.

Arena AI must not treat its own implementation as the sole reference
for correctness.

### 2.2 Gemini — Independent QA Auditor

Responsible for:

- Reviewing modified source code.
- Identifying mathematical and logical defects.
- Challenging engineering assumptions.
- Reviewing unit conversions and dimensional consistency.
- Identifying missing boundary conditions.
- Reviewing test coverage.
- Independently inspecting corrected implementations.

Gemini must independently verify the actual updated source code
rather than accepting developer explanations as proof.

### 2.3 Independent Engineering Verification

Responsible for establishing calculation correctness through:

- Verified engineering benchmarks.
- Independent reference implementations.
- Analytical calculations.
- Physical and mathematical invariants.
- Boundary-condition testing.
- Regression testing.

Neither developer nor QA conclusions replace independent
verification evidence.

---

## 3. Verification Layers

Every applicable engineering calculation should be evaluated through
the following layers.

### Layer 1 — Mathematical Verification

Verify:

- Correct governing equations.
- Correct equation arrangement.
- Mathematical operations and numerical precision.
- Correct constants.
- Correct assumptions.
- Correct variable relationships.

Check that equations are implemented as specified and that no hidden
approximations have been introduced.

### Layer 2 — Dimensional Verification

Verify that:

- Input units are correctly interpreted.
- Internal calculations use compatible units.
- Conversion factors are correct.
- Output units are correct.
- Equations are dimensionally consistent.

Never assume that a numerically plausible answer is dimensionally
correct.

### Layer 3 — Engineering Verification

Verify compliance with applicable physical principles.

Examples:

- **Mass conservation** — mass entering and leaving a system must
  balance, accounting for accumulation.
- **Energy conservation** — energy input, output, storage, and losses
  must balance.
- **Fluid mechanics** — check flow continuity, velocity, pressure
  relationships, and friction losses.
- **Thermodynamics** — check property relationships, energy balances,
  and physically possible operating states.
- **Heat transfer** — check heat-flow direction, temperature
  differences, and energy balances.

### Layer 4 — Numerical Verification

Check:

- Floating-point precision.
- Rounding behaviour.
- Numerical stability.
- Division by zero.
- Extremely small and large values.
- Convergence behaviour where applicable.
- Error propagation.

---

## 4. Independent Benchmark Library

Maintain a permanent collection of engineering problems with
independently established reference answers.

Each benchmark should contain:

1. Benchmark identification.
2. Engineering discipline.
3. Input parameters.
4. Input units.
5. Governing equations.
6. Assumptions and constraints.
7. Independently derived expected output.
8. Expected output units.
9. Acceptable numerical tolerance.
10. Reference source or calculation methodology.

Suggested reference tools:

| Engineering domain | Reference tool |
|---|---|
| Psychrometrics | PsychroLib |
| Refrigerant properties | CoolProp |
| Building energy simulation | EnergyPlus |
| Thermodynamic system simulation | OpenModelica |
| HVAC system modelling | Modelica Buildings Library |
| Engineering equations | Applicable ASHRAE publications |

Reference tools must only be used where their calculation scope,
property models, assumptions, and applicable operating ranges are
understood.

A reference implementation is not automatically correct for every
application.

### Benchmark independence

Expected results must not simply be copied from ECF outputs.

Derive them independently or obtain them from a suitable, documented
reference source.

Where practical, use two independent methods for high-impact
calculations.

---

## 5. Automated Testing Requirements

### 5.1 Unit Tests

Test individual calculation functions independently.

Examples:

- Flow calculations.
- Pressure loss.
- Heat transfer.
- Equipment capacity.
- Fluid property calculations.
- Unit conversions.

### 5.2 Integration Tests

Verify that connected calculation modules exchange correct values.

Check:

- Input and output mapping.
- Unit compatibility.
- Dependency propagation.
- Missing input handling.
- Calculation execution order.

### 5.3 Regression Tests

Previously validated calculations must remain correct after
modifications.

Every confirmed defect should produce a regression test whenever
practical.

A resolved defect must not silently return in a future PR.

### 5.4 Boundary Tests

Test:

- Zero values.
- Minimum permitted values.
- Maximum permitted values.
- Near-zero values.
- Extreme operating conditions.
- Invalid inputs.
- Missing inputs.
- Disconnected dependencies.

The system must fail safely when inputs are invalid or outside
supported conditions.

### 5.5 Metamorphic Tests

Test expected relationships when inputs change.

Examples:

- Increasing airflow should produce corresponding changes in
  velocity and pressure loss under the specified flow conditions.
- Doubling mass flow at constant specific heat and temperature
  difference should double sensible heat transfer.
- Increasing pipe length under otherwise identical conditions should
  increase frictional pressure loss.
- Zero temperature difference should produce zero sensible heat
  transfer.

Expected relationships must account for the actual governing
equations and applicable operating assumptions.

---

## 6. Tolerance Management

Not all engineering calculations should use the same numerical
tolerance.

Establish tolerances according to:

- Engineering application.
- Governing equations.
- Numerical method.
- Reference tool precision.
- Input uncertainty.
- Expected output precision.

Distinguish between:

- **Numerical tolerance:** Acceptable computational difference.
- **Engineering tolerance:** Acceptable deviation based on the
  intended engineering application.
- **Input uncertainty:** Uncertainty inherited from measured or
  assumed input values.

Do not increase tolerances merely to make a failed test pass.

Any tolerance adjustment must be justified and documented.

---

## 7. PR Verification Workflow

Every PR must undergo the following process.

### Stage 1 — Development

Arena AI:

1. Implements the requested changes.
2. Identifies affected modules.
3. Creates or updates automated tests.
4. Documents relevant engineering assumptions.

### Stage 2 — Independent QA

Gemini:

1. Inspects the actual PR diff.
2. Reviews relevant surrounding source files.
3. Checks mathematical and engineering logic.
4. Identifies potential defects.
5. Reviews test coverage.
6. Reports findings with evidence.

### Stage 3 — Independent Engineering Verification

For affected engineering calculations:

1. Identify applicable benchmark cases.
2. Independently derive or obtain expected results.
3. Execute the ECF implementation.
4. Compare results.
5. Check physical and mathematical invariants.
6. Record discrepancies.

### Stage 4 — Iterative Correction

Arena AI and Gemini exchange findings until:

- Valid findings have been addressed.
- Disputed findings have been investigated.
- Corrected code has been independently inspected.
- Regression tests pass.
- Relevant engineering benchmarks pass.

Arena AI must provide evidence for each claimed correction.

Gemini must not accept a correction solely based on the developer's
explanation.

### Stage 5 — Final Verification

Perform a fresh verification of the final PR state.

Confirm that:

- The actual updated code was inspected.
- All relevant automated tests pass.
- Relevant engineering benchmarks pass.
- No unresolved critical or high-severity findings remain.
- Existing functionality has not regressed.
- Any remaining limitations are documented.

Convergence between Arena AI and Gemini is a review milestone, not
proof of correctness.

---

## 8. Finding Classification

| Severity | Definition |
|---|---|
| Critical | Engineering results are fundamentally invalid, or serious data corruption occurs. |
| High | Major calculation or functional errors affecting core operations. |
| Medium | Conditional errors, incomplete handling, or significant inconsistencies. |
| Low | Minor defects, maintainability issues, or non-critical inconsistencies. |
| Informational | Recommendations, limitations, or observations without confirmed defects. |

Every finding should include:

- Finding ID.
- Severity.
- Affected file and location.
- Description.
- Evidence.
- Reproduction conditions.
- Expected behaviour.
- Actual behaviour.
- Recommended correction.
- Verification status.

Do not classify speculative concerns as confirmed defects without
sufficient evidence.

Report findings using `.github/ISSUE_TEMPLATE/qa-finding.md`.

---

## 9. Verification Independence Rules

The following rules are mandatory:

1. Do not use the implementation being tested as its only reference.
2. Do not derive expected results exclusively from the same
   calculation function.
3. Do not assume successful execution means engineering correctness.
4. Do not dismiss discrepancies without investigating their causes.
5. Do not modify benchmarks merely to accommodate incorrect outputs.
6. Do not silently change engineering assumptions.
7. Do not introduce approximations without documenting their purpose
   and limitations.
8. Do not remove existing tests simply because they fail after a
   modification.
9. Do not accept AI consensus as independent engineering evidence.
10. Always inspect the final updated implementation before completing
    an audit.

---

## 10. Verification Documentation

Maintain records for every important engineering benchmark and
confirmed defect.

Recommended structure:

```text
tests/
├── unit/
├── integration/
├── regression/
└── engineering/
    ├── benchmarks/
    ├── invariants/
    └── boundary_cases/

verification/
├── reference_calculations/
├── reference_sources/
├── tolerances/
└── validation_records/

QA_PROTOCOL.md
ENGINEERING_VERIFICATION_PROTOCOL.md
```

Each verification record should identify:

- Software version or commit.
- Calculation module.
- Test inputs.
- Reference methodology.
- Expected results.
- Actual results.
- Numerical differences.
- Tolerance.
- Pass/fail status.
- Date of verification.

---

## 11. Final Acceptance Criteria

A PR is considered verified when:

- [ ] Code changes have undergone independent QA.
- [ ] Applicable mathematical equations have been checked.
- [ ] Dimensional consistency has been checked.
- [ ] Relevant engineering benchmarks pass.
- [ ] Automated tests pass.
- [ ] Boundary conditions have been considered.
- [ ] Regression tests pass.
- [ ] Confirmed findings have been addressed or explicitly documented.
- [ ] Final changes have been inspected.
- [ ] Verification evidence is available.

Not every PR requires a new engineering benchmark. The verification
scope must match the actual changes.

A UI-only modification, for example, should undergo appropriate
functional and regression testing rather than unnecessary
thermodynamic verification.

---

## 12. Guiding Philosophy

ECF is an engineering application, not merely a software application
that performs calculations.

Its outputs must be:

- Mathematically sound.
- Dimensionally consistent.
- Physically reasonable.
- Reproducible.
- Independently verifiable.
- Traceable to documented assumptions and references.

Development creates functionality. QA challenges functionality.
Independent verification establishes whether engineering results are
trustworthy.

This protocol applies to all present and future ECF development
stages and PRs.

---

## Appendix — P-ID-Simplfied instantiation (how this protocol maps to this repo)

This appendix is additive guidance for this repository; the protocol
above governs where they might appear to differ.

- **Benchmarks (Layer 1/3, §4):** golden tables computed
  *independently of the implementation under test* are recorded in the
  phase scope docs (e.g.
  `docs/phases/phase-5/STAGE-C-SCOPE.md` Appendices A/B for the nodal
  solver) and locked as assertions in `tests/test-logic.js`. A golden
  basis never comes from the function being verified (e.g. Haaland
  goldens through `calc.pipePressureDrop` validate the *network*
  solver; the friction factor itself is validated against independent
  Colebrook/Python references). Never tune expected values to new
  output (§9.5).
- **Invariants (Layer 3):** KCL/KVL residuals, energy/power balance,
  pump operating-point residual checks, monotonicity sweeps — asserted
  in the logic suite and in QA fuzzers. Report the invariant actually
  checked, with its tolerance (e.g. KCL ≤ 1e-9 relative).
- **Tolerances (§6):** stated per benchmark (e.g. Haaland-basis
  ±0.5% acceptance; Colebrook physics reference ±2%). Tightening or
  widening requires a documented reason in the PR.
- **Regression (§5.3):** the full logic suite (`node
  tests/test-logic.js`) plus real-WASM smoke (`npm run test:smoke`)
  must pass; previously validated paths (e.g. legacy series/theta
  solvers under the D5 shim) must remain bit-identical unless a
  change is explicitly scoped and re-goldened.
- **Findings (§8):** record in `docs/phases/phase-5/bugs.md` (or the
  active phase binder) with sequential IDs (e.g. QA10-01) and a test
  lock per confirmed defect.
- **Layout note (§10):** this repo predates the suggested tree; tests
  live flat in `tests/`. Adopt the suggested structure only when a
  slice explicitly restructures — do not restructure opportunistically
  inside an unrelated PR.
