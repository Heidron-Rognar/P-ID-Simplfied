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
    (stable FIFO: ready set seeded in input order); cyclic nodes and
    everything downstream of a cycle are excluded.
  - `cycles` — one entry per circular group: a true loop following
    `dependsOn` edges through the group's earliest-input member
    (self-dependency = one-node cycle). `cyclic` lists every member —
    a figure-eight group may contain loops the path doesn't trace.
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

Test-logic §11 (18 checks incl. §11b audit locks): plan §8 demo
shape, independent branches, diamond convergence, cycle + self-loop
reporting, dangling handling, garbage rejection, determinism,
registry snapshot semantics, seeded random-graph invariants (order
validity, traversals vs brute force, order/cyclic/downstream
partitioning) over 60 random graphs — plus the Phase 2 audit round
(B2-1…B2-5): throwing getters/proxies never escape as exceptions,
reported cycle paths verified edge-by-edge as true loops, hostile
ids without pollution, frozen input and frozen returns.

Brute-force campaign after the audit (90,784 graphs checked against
an independent reachability oracle — every digraph up to 4 nodes,
20,000 random graphs, shape/permutation sweeps — plus 8,010
malformed-input cases and lying-getter TOCTOU probes): 0 violations.
Lying getters are always captured consistently or rejected, never
thrown and never silently inconsistent.

## Watch-outs

- Graph is a **snapshot**: later registry edits are invisible until
  rebuild. Don't treat a stale graph as truth in Phase 4 wiring.
- A node downstream of a cycle is excluded from `order` but is *not*
  itself `cyclic` — check both fields.
- Coupled/iterative systems (pump operating point) remain Phase 3
  calculation blocks, not graph edges.
- Returned arrays (`order`, `cycles`, `cyclic`, `dangling`, `ids`)
  are frozen — rebuild a fresh graph instead of editing one.

## Bugs

Five entries from the first full audit (B2-1 never-throws breach,
B2-2 false cycle paths, B2-3 quadratic hot spots, B2-4 mutable
returns, B2-5 tie-break wording) — see `bugs.md`. Registry rule:
add entries (symptom → cause → fix → test lock) in the same commit
as any fix.
