# Phase 2 — Dependency graph

**Status: first brick built** — graph queries over Phase 1 metadata.
Read `bugs.md` before touching `js/graph.js`.

## What it is

`js/graph.js` (`PID_GRAPH`) — pure, DOM-free, read-only analysis. It
consumes property-like records `{id, dependsOn}` (Phase 1 registry
`listProperties()` copies drop straight in via `fromRegistry`) and
never mutates them. The registry remains the authority on values and
invalidation; this module answers shape questions only. No
calculation execution (Phase 3), no app wiring (Phase 4).

## API

- `build(properties)` → graph or `{ok:false,error}` (never throws):
  - `order` — topological, dependencies first, deterministic
    (input-order tie-break); cyclic nodes and everything downstream
    of a cycle are excluded.
  - `cycles` — one entry per circular group, as a loop path following
    `dependsOn` edges (self-dependency = one-node cycle).
  - `cyclic` — every node inside a cycle.
  - `dangling` — `[{id, missing}]` for forward-referenced deps not in
    the set; dangling deps do not block ordering.
  - `has(id)`, `ids`, `dependenciesOf(id)` (declared, deduplicated),
    `dependentsOf(id)`, `upstreamOf(id)`, `downstreamOf(id)`
    (transitive, BFS deterministic; unknown id → `[]`).
- `fromRegistry(registry)` — snapshot convenience. Rebuild after
  registry changes (cheap at current scales; Phase 4 may subscribe to
  registry events instead).

## Verification

Test-logic §11 (11 checks): plan §8 demo shape, independent branches,
diamond convergence, cycle + self-loop reporting, dangling handling,
garbage rejection, determinism, registry snapshot semantics, and
seeded random-graph invariants (order validity, traversals vs brute
force, order/cyclic/downstream partitioning) over 60 random graphs.

## Watch-outs

- Graph is a **snapshot**: later registry edits are invisible until
  rebuild. Don't treat a stale graph as truth in Phase 4 wiring.
- A node downstream of a cycle is excluded from `order` but is *not*
  itself `cyclic` — check both fields.
- Coupled/iterative systems (pump operating point) remain Phase 3
  calculation blocks, not graph edges.

## Bugs

None found in the first brick. Registry in `bugs.md` — add entries
(symptom → cause → fix → test lock) in the same commit as any fix.
