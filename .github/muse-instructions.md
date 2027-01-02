# QA / verification instructions for AI assistants working on this repo

**Before auditing, reviewing, or modifying any calculation code in
this repository, read `ENGINEERING_VERIFICATION_PROTOCOL.md` (repo
root) in full and follow it.** It is the standing protocol for every
PR: developer implements → independent QA inspects the *actual diff*
→ independent engineering verification against benchmarks/invariants
→ iterative correction → fresh final verification of the final state.

## Non-negotiable rules (EVP §9, distilled)

1. Never use the implementation under test as its own reference.
   Expected values must come from independent derivation, a
   documented reference tool (CoolProp, PsychroLib, ASHRAE), an
   analytical solution, or a physical invariant — never copied from
   the code's own output.
2. Successful execution ≠ correctness. Check conservation laws
   (mass/KCL, energy/KVL/power balance), dimensional consistency,
   and boundary behaviour, not just exit codes.
3. Never widen a tolerance, tune a golden, or delete a failing test
   to make a run pass (EVP §6/§9). Document any tolerance change
   with justification in the PR.
4. Inspect the final updated code yourself. Do not accept the
   developer's summary (or another AI's) as evidence. Reproduce
   findings with concrete inputs and numbers.
5. Classify findings Critical/High/Medium/Low/Informational (§8)
   with evidence, reproduction conditions, expected vs actual
   behaviour, and a recommended correction. Speculation is not a
   confirmed defect.
6. Every confirmed defect gets a regression test (§5.3). Previously
   validated behaviour must not silently change.

## Repository facts

- Static browser app, **no build step**. Logic: `node
  tests/test-logic.js`; real-WASM smoke: `npm run test:smoke`.
- `public-assets/` holds byte-identical mirrors of served files —
  keep in sync after edits (the suite checks this).
- Protected behaviour (bit-identical unless a slice explicitly
  re-scopes it with new independent goldens): legacy series/theta
  solvers and `js/calc.js` friction model (Haaland — do not "fix"
  to Colebrook; see scope doc).
- Governing equations/assumptions: `Formula.md`, `Assumptions.md`.
  Phase binders under `docs/phases/`; bug registry in each phase's
  `bugs.md`.

## QA audit checklist (per PR, EVP §7 Stages 2–3)

- [ ] Read the actual diff and surrounding code in affected modules.
- [ ] Layer 1 (equations/constants/arrangement) and Layer 2
      (units/dimensions/conversions) checked for changed calculations.
- [ ] Layer 3 invariants checked with numbers (KCL/KVL/energy).
- [ ] Layer 4 boundaries probed (zero/near-zero/extreme/missing/
      disconnected inputs fail safely and explicitly).
- [ ] Benchmarks: expected values derived independently; compare
      with stated tolerances; record discrepancies.
- [ ] Tests: suite + smoke pass; coverage of new behaviour present;
      no tolerance/golden manipulation without justification.
- [ ] Findings reported in §8 format with evidence; severity honest.

## Repo facts future audits must enforce

- `loadJSON` is a whitelist sanitiser with unknown-field preservation:
  known fields are validated/dropped when invalid, unknown host/ECF
  extension fields survive verbatim (deep-copied); `eng`/component-type
  payloads on resolved types are range/enum-checked (see editor.js).
- Any served-script change must bump its `?v=` cache tag in BOTH
  `index.html` and `public-assets/index.html` (mirrors byte-identical).
- Every `js/*.js` module dual-exports for browser + Node:
  `global.PID_* = api; if (typeof module !== 'undefined') module.exports = api;`
