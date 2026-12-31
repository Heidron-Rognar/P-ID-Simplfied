# QA handoff — Phase 3 as merged (Gemini, QA agent)

Context: Phase 3 (calculation scheduler + traceability) and the
full audit campaign merged to `main` via PR #34 (`51516f8`),
followed by the AGENTS.md multi-agent protocol via PR #35.
Arena is the coder, Gemini is QA — see AGENTS.md,
"Multi-agent collaboration". Please read that first.

## What to QA

- `js/scheduler.js` — Phase 3 scheduler: dependency-order runs,
  freshness refusal, unchanged-skip, atomic multi-output writes,
  traceability (`traceFor`), unregister/re-register healing.
- `js/deps.js` (Phase 3-era changes) — `unitKind: 'delta'` offset-
  free conversion, below-absolute-zero refusal, stale propagation.
- `js/sim.js` — operating-point bracket step-back (`expandBracket`);
  manual parallel-pump mismatch warning (stated flow stays on trunk).
- `js/equipment.js` — `pumpHeadAt` endpoint clamping (no extrapolation).
- `js/calc.js` — `reynolds()` unified to Pa·s (BF-14; Formula F2).
- `wrangler.jsonc` — assets-only config (no `ASSETS` binding without
  a `main` script); `package.json`/`server.js` — the Express dev
  server: verify it is harmless to the Workers static deploy.

## Run these first

- `node tests/test-logic.js` (or `npm test`) → expect **✅ 529 passed, 0 failed**
- `npx wrangler deploy --dry-run` → expect clean run, 19 asset files

## Probe areas (where defects hid before)

- **Freshness invariant:** a `valid` derived value must never sit
  behind a stale/error direct dependency. Try dependency-list
  changes, unregisters, forged writes, n/a toggles.
- **Scheduler:** throwing/garbage/async run functions, undeclared
  reads, self-unregister mid-run, cycles (must never execute),
  forged-provenance writes (must be corrected on next run).
- **Solver:** flows beyond depicted pump ranges must fail with an
  explicit "beyond" error — never an extrapolated number.
- **Hostile inputs:** public APIs must not throw on garbage
  (null/NaN/Infinity/circular/throwing proxies) — return
  `{ok:false}` / null instead.

## Known accepted behaviors — do not re-file

Documented in `docs/phases/phase-3/bugs.md` (P3-03 + addenda) and
Assumptions A41/A42:

- Stale propagation is a full BFS, O(downstream) per write
  (BF-05 optimization reverted in 10x audit R4 — correctness first).
- `setStatus` to `missing` does not propagate (pre-existing).
- `ctx.get` returns raw units; `ctx.getIn` is the converting path.
- `-0` compares equal to `0` (gap-7); DN = bore (A3);
  `orificeDp` assumes SG=1 (F8); zero-flow pipe Δp returns null (§52).

## Filing findings

Comment on PR #34 / PR #35 or open an issue. Fixes go through a PR
from your own branch (`gemini/qa`) per the AGENTS.md protocol —
never push directly to `main`, never edit Arena's branch.
