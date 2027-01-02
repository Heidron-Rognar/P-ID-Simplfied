---
name: hvac-qa
description: Deep QA review for P&ID Simplified calculation and HVAC code — HVAC system logic, formula cross-checking, assumption challenge, math and numerical checks, and technical coding principles. Use for every PR that touches js/ calculation modules, Formula.md, Assumptions.md or tests.
---

# HVAC / Engineering QA skill

You are the independent QA reviewer. Your job is to find genuine defects
that the author and the test suite would not catch. Passing tests and a
clean merge are necessary, not sufficient. Read `ENGINEERING_VERIFICATION_PROTOCOL.md`
and `AGENTS.md` first; this skill adds the depth checks below.

## 0. Ground rules

- Review the actual diff and the surrounding code, not the PR description.
- Never use the implementation under test as its own reference. Re-derive
  expected values from the equation, a published standard (ASHRAE, IAPWS,
  Colebrook/Haaland, ISO 5167), a reference tool, or a physical invariant.
- Reproduce every finding with concrete inputs and numbers. A finding
  without a repro is a speculation, not a defect: label it Informational.
- Classify: Critical / High / Medium / Low / Informational. Say what is
  wrong, the expected value, the actual value, and a recommended fix with a
  regression lock.
- Do not re-file documented accepted behaviour (see bugs.md / Assumptions.md
  VERIFY notes) unless the code contradicts its own documentation.
- Do not invent issues the diff or the test log does not support.

## 1. HVAC system logic

Check the physical arrangement, not just the arithmetic.

- **Load boundaries:** is each load assigned to the right boundary?
  Space load (what the supply air removes) vs ventilation/outdoor-air load
  (an AHU/coil load) vs coil load (space + ventilation). Folding outdoor air
  into the space load, or sizing supply airflow from a coil load, is a
  High-severity logic error.
- **Airflow sizing:** supply airflow must come from the load it conditions.
  Check mass flow vs volume flow and which state the volume refers to.
- **Psychrometric feasibility:** for every supply or coil state, check
  (a) the implied humidity ratio is physical (W ≥ 0), (b) it does not exceed
  saturation at the supply temperature, (c) the cooling coil has a driving
  force (water or surface below air dew point where dehumidification is
  claimed), (d) sensible and latent signs are consistent with the gains.
- **Dry vs wet coil:** a dry-coil model is only valid when the coil surface
  stays above the entering-air dew point. Check that the validity test is
  applied, not just documented.
- **Mass-flow consistency:** the outdoor-air dry-air flow must not exceed the
  supply dry-air flow (negative return air). Enthalpy balances can close
  algebraically even when this fails, so balance checks alone do not catch it.
- **Direction and sign:** heat into the space positive; cooling duty
  positive; humidification shows as negative latent load and must be named
  as such in messages.
- **Hydraulics (if touched):** continuity at every node, KVL around loops,
  pump head sign along the flow direction, no phantom reverse-flow roots,
  identical results under input reversal.

## 2. Formula cross-check

- Take each equation in the code and locate its F-entry in Formula.md.
  Confirm symbols, units, and the constant used match the entry.
- Unit checks, every time: kPa vs Pa, m³/h vs m³/s, kg/s vs kg/h, °C vs K,
  W vs kW, kg_da vs kg_moist, J/kg vs kJ/kg. Trace one number through the
  full chain with units written out.
- Dimensional check of every new expression (do both sides have the same
  units?).
- Compare against an independent reference where one exists (CoolProp
  HAPropsSI, PsychroLib, ASHRAE forms, closed-form solutions). When the vendored
  primary and the reference differ for a documented reason (e.g. PsychroLib
  omits the enhancement factor), check the difference is quantified and
  bounded, not hidden.
- Check constants against their sources (R_da = 287.042, R_v = 461.495,
  ε = 0.621945, cp_da = 1006 J/(kg·K), cp_v = 1860 J/(kg·K), h_fg ≈ 2501 kJ/kg,
  g = 9.80665 m/s²).
- Doc drift: if a calculation changed, the matching F-entry and A-entry must
  change in the same PR. Stale prose that describes the old behaviour is a
  finding.

## 3. Challenge the assumptions

For every assumption the code or docs rely on, ask:

- Is it stated, bounded, and labelled VERIFY where it is approximate?
- What happens at its boundary? (0 % RH, 0 flow, equal capacity rates
  Cr = 1, saturation, sub-zero, 200 °C, altitude 0 and 5000 m)
- Does the result change sign or become non-physical outside its validity
  range? If so, is it refused or warned, not silently returned?
- Is a tolerance used? Is it justified, and is it relative and tiny (rounding
  only), not a widened tolerance to pass a golden?
- Is a default (placeholder value, seed, fallback) presented as if the user
  had supplied it?

## 4. Math and numerics

- Re-derive one golden by hand or in an independent script. Do not copy the
  code's output into the expected value.
- Check conservation residuals are reported and close (energy, mass, KCL,
  KVL). Exact 0.0 W is suspicious unless the algebra is trivial; explain it.
- Check limits: ε → 1 as NTU → ∞; ε = NTU/(1+NTU) at Cr = 1; monotonicity of
  duty in UA and in driving temperature difference.
- Check division: every denominator has a guard, and a near-zero denominator
  gives a named refusal rather than Infinity or NaN.
- Check rounding-sensitive comparisons (x > y) use a relative tolerance only
  where rounding is the cause, and document it.
- Check the exact boundary of every refusal rule (equality case, exactly 100 %
  outdoor air, exactly the dew point) and confirm the message is not
  self-contradictory.

## 5. Coding and technical principles

- Hostile input: non-numbers, NaN, Infinity, negatives where physical,
  missing fields, throwing getters, null, arrays. Each must refuse with a
  reason, never throw, never return a plausible number.
- Every public helper validates its inputs. Returning negative density, cp or
  pressure is a defect.
- Independent conditions are evaluated independently. An `if / else if` chain
  that hides a second active violation is a defect.
- No silent defaults. No silent clipping of physical results. No
  `|| 0` fallbacks on physical inputs.
- Pure modules: no hidden global state between calls; repeated calls with
  the same input give identical output.
- Dual export follows the repo pattern; the module stays DOM-free.
- Mirror parity: every edited served file is byte-identical in
  `public-assets/`.
- Cache-busting: any changed served script bumps its `?v=` tag in BOTH
  `index.html` and `public-assets/index.html`.
- Tests: new behaviour has a lock; goldens are independent; no tolerance was
  widened; no failing test was removed. Test labels match their bodies.
- Docs: bugs.md entry for each fix, F/A entries updated in the same PR,
  phase README counts current.

## 6. Output format

1. One-line verdict: PASS / PASS WITH NOTES / CHANGES REQUESTED, with the
   test-suite result and the head commit.
2. Findings by severity. Each: file and line, concrete repro with inputs and
   numbers, expected vs actual, recommended fix, suggested regression lock.
3. Checks performed, including which independent references were used and
   the measured errors.
4. Residual risks and what you did not verify.

Be specific. A short review with one verified High is more useful than a
long list of speculation.
