## Summary

<!-- What changes and why. Identify affected modules. -->

## Verification evidence (EVP §7 Stage 1 / §11)

Development must attach evidence, not assertions. QA must verify
independently against the actual code (EVP §7 Stages 2–3, §9).

**Automated tests**
- [ ] `node tests/test-logic.js` — result: <!-- e.g. 787 passed, 0 failed -->
- [ ] `npm run test:smoke` — result: <!-- ALL PASS / n/a with reason -->

**Benchmarks (EVP §4)** — expected values derived *independently* of
the implementation under test. Never tuned to code output.

| Benchmark | Reference / method | Expected | Actual | Tolerance |
|---|---|---|---|---|
| <!-- id + calc module --> | <!-- analytical / CoolProp / PsychroLib / ASHRAE / independent implementation --> | | | |

**Invariants checked (EVP Layer 3)** — e.g. KCL/KVL residuals, energy
balance, monotonicity: <!-- what, values, tolerance -->

**Boundaries (EVP §5.4)** — zero / extreme / invalid / missing /
disconnected inputs: <!-- what was probed, explicit-failure behaviour -->

**Assumptions changed?** <!-- none, or list + justification (EVP §9.6) -->
**Tolerance changes?** <!-- none, or list + justification (EVP §6) -->

## Final acceptance checklist (EVP §11)

- [ ] Code changes have undergone independent QA.
- [ ] Applicable mathematical equations have been checked.
- [ ] Dimensional consistency has been checked.
- [ ] Relevant engineering benchmarks pass.
- [ ] Automated tests pass.
- [ ] Boundary conditions have been considered.
- [ ] Regression tests pass.
- [ ] Confirmed findings have been addressed or explicitly documented.
- [ ] Final changes have been inspected.
- [ ] Verification evidence is available (this PR).

## Limitations / deferred

<!-- Known approximations, unsupported cases, follow-up slices. -->
