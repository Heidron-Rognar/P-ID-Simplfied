# Phase 2 — goal checklist

Source of truth for what Phase 2 is (per `DEPENDENCY_ENGINE_PLAN.md`,
"Phase 2 — Dependency Graph"). Tick items as they land; every ticked
item needs a test lock in `tests/test-logic.js` §11.

## The plan's six goals

- [x] **Dependency registration** — declared `dependsOn` edges are
  readable as a set. (Registration itself lives in the Phase 1
  registry; the graph consumes it via `listProperties()` copies /
  `fromRegistry()`.) Lock: §11 `fromRegistry` snapshot test.
- [x] **Calculation ordering** — dependencies always precede their
  dependents; deterministic (stable FIFO, seeded in input order).
  Lock: §11 demo
  order `A,B,C,D,E` + determinism test + random-graph invariants.
- [x] **Upstream traversal** — everything a value is built from,
  transitively. Lock: §11 `upstreamOf('E')` on the demo graph +
  brute-force comparison on 60 random graphs.
- [x] **Downstream traversal** — everything a value feeds,
  transitively. Lock: §11 `downstreamOf('A')` + random-graph
  brute-force comparison.
- [x] **Dependency invalidation** — Phase 1 registry marks dependents
  `stale` when an input changes (Phase 1, locked in §10). Phase 2's
  part: the graph is a read-only snapshot; rebuild after changes.
  Lock: §11 snapshot/rebuild test.
- [x] **Circular dependency detection** — cycles reported as loop
  paths (self-dependency = one-node cycle); cyclic nodes and their
  downstream excluded from the safe order. Lock: §11 cycle +
  self-loop tests + random-graph partitioning invariant.

## The plan's verification demand

- [x] **Independent branches** — branches stay isolated; changing one
  branch's root touches only that branch's downstream. Lock: §11
  branch test.
- [x] **Multiple dependency paths** — diamond shapes converge
  correctly (a join fed by two branches). Lock: §11 join test.

## Bonus safety (found while building)

- [x] **Dangling dependencies reported** — forward-references to
  not-yet-registered ids listed in `dangling`, never crash, never
  block ordering. Lock: §11 dangling test.
- [x] **Garbage-proof** — malformed input returns `{ok:false}`,
  never throws. Lock: §11 garbage test.

## Explicitly NOT Phase 2 (later phases)

- ⬜ Calculation *execution* (running formulas in order) — Phase 3
  scheduler.
- ⬜ App wiring (UI uses the graph; `fromRegistry` on load; live
  rebuilds) — Phase 4.
- ⬜ HVAC property definitions (room/chiller/pump modules) — Phase 5.
