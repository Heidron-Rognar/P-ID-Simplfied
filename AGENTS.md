# Agent instructions — P-ID-Simplfied (ECF)

## Read first (mandatory)

1. **`ENGINEERING_VERIFICATION_PROTOCOL.md`** — the standing
   verification protocol for every PR (independent QA, benchmarks,
   invariants, tolerance discipline, finding classification,
   final-acceptance checklist). Follow it for all development and
   audit work.
2. **`.github/muse-instructions.md`** — distilled QA rules and
   repository facts.

## Commands

- Logic suite: `node tests/test-logic.js`
- Real-WASM smoke: `npm run test:smoke`
- No build step (static app). Mirror edits into `public-assets/`
  byte-identically (suite-verified).

## Working rules

- Expected/golden values must be derived independently of the code
  under test (EVP §4/§9) — never tuned to current output.
- Every confirmed defect needs a regression lock; record it in the
  active phase `bugs.md`.
- Previously validated calculations stay bit-identical unless the
  change is explicitly scoped with new independent goldens.
- Governing equations: `Formula.md`; assumptions: `Assumptions.md`.
- Calculation/solver changes update the matching `Formula.md` F-entry
  and `Assumptions.md` A-entry (and `Research.md` when sources
  change) in the SAME commit — doc drift is a review finding.
- Branch lanes: never push directly to `main` and never force-push
  shared branches; work stays on the session/PR branch.
