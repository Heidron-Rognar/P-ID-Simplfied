# Phase 1 — Property registry

**Status: complete + hardened through four audit rounds.** Read
`bugs.md` before touching `js/deps.js` — almost every line there exists
because of a numbered bug below.

## What it is

`js/deps.js` (`PID_DEPS.createRegistry()`) — a DOM-free, HVAC-agnostic
registry: classified (`input/derived/reference/constant`), validated,
statused (`valid/stale/missing/calculating/error/not-applicable`)
properties with dependencies, units, queued change events, and
registry-level stale propagation. Loaded before `app.js`; **not yet
wired into the app** (Phase 4).

## Canonical detail

- `docs/dependency-engine-phase1-report.md` — plan §10 report
  (architecture, data structures, algorithms, limits, per-round
  findings §10–§12).
- Tests: `tests/test-logic.js` §10a–§10m (263 checks at Phase 1 close; suite now 274 incl. Phase 2 §11).

## API surface (current)

- Register/get: `registerProperty`, `getProperty`, `hasProperty`,
  `listProperties`, plus copy fields incl. `valueSource`
  (`value`/`default`/`none`), `statusReason`, `lastCalculationId`.
- Writes: `setValue` (input/reference), `setCalculatedValue` (derived
  only; freshness-enforced; identical-write no-op; provenance-only
  update supported), `resetValue` (idempotent), `setStatus` (policed
  transitions; constants locked; same-status silent), `validateValue`.
- Dependencies: declared via `dependsOn`; changed via
  `setDependencies`; `unregisterProperty`; `clear()` (drawing-load
  duty, Phase 4).
- Events: `subscribe` → token unsubscribe; FIFO queue dispatched after
  state settles; per-listener copies; faults in `listenerErrors`;
  10,000-event-per-flush budget with recorded diagnostic.
- Units: curated metric-primary/imperial-secondary tables;
  `convert`, `convertDelta` (temperature differences, no offset),
  `getValueIn` (carries `status`/`statusReason`/`usable`),
  `registerUnit` extension point (reserved/colliding names refused).
- Semantics that bite: a `defaultValue` is an *effective* value;
  `stale` requires a value; `valid` is reachable only via writes.

## Boundaries (not Phase 1)

Graph ordering/cycle reporting (Phase 2) · calculation execution +
mandatory provenance (Phase 3) · app wiring, `clear()` on load, undo
resync, unit toggle (Phase 4) · HVAC formulas (Phase 5).
