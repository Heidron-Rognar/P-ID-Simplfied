# Phase 2 — bug registry

Format: symptom → cause → fix → test lock → commit. Add an entry in
the same commit as any fix.

## Entries

### B2-1 — build()/fromRegistry() threw on hostile input (never-throws breach)
- Symptom: entries with throwing `id`/`dependsOn` getters, `length`-
  throwing Proxies, or a registry with a throwing `listProperties`
  getter made `build()`/`fromRegistry()` throw — contradicting the
  documented "never throws" contract.
- Cause: property reads sat outside any guard; `fromRegistry` read
  `registry.listProperties` before its try block.
- Fix: `build()` is now a thin try/catch wrapper over `buildGraph()`
  (error text built defensively with a nested guard for unprintable
  errors — same lesson as the Phase 1 Symbol round); `fromRegistry`
  performs its access check inside the try.
- Test lock: §11b evil-getter/proxy checks.
- Commit: this commit.

### B2-2 — reported cycle paths could be false loops in multi-loop groups
- Symptom: in SCCs containing several interlocking loops, `cycles`
  could report a member list whose consecutive steps were not real
  `dependsOn` edges (greedy-walk fallback returned sorted members).
  18/200 random graphs exposed a bad path.
- Cause: greedy first-edge walk that gave up and returned the sorted
  component instead of a loop.
- Fix: true-loop extraction — DFS from the component's earliest
  member over in-component edges; the first node (DFS preorder) with
  an edge back to the start closes a genuine loop via its DFS-tree
  path. Contract: the reported loop passes through the earliest
  member; full membership stays in `cyclic` (a figure-eight group
  need not have one simple loop covering every member).
- Test lock: §11b multi-loop + shared-node true-loop checks; audit
  sweep 0/200 bad paths after fix.
- Commit: this commit.

### B2-3 — quadratic hot spots (dedup + DFS frame recomputation)
- Symptom: a hub with 12,000 dependencies took ~3.6 s to build; a
  300-node complete digraph ~0.55 s.
- Cause: dependency dedup used `Array.indexOf` per entry (O(k²));
  Kosaraju's first pass recomputed `registeredDeps(frame)` on every
  frame revisit (filter per edge step).
- Fix: null-prototype seen-set for dedup (O(k)); DFS frames cache
  their dep list at push time. After: star ~37 ms, complete digraph
  ~22 ms. Remaining cost is linear-ish allocation (100k chain
  ~0.5 s) — acceptable at app scale.
- Test lock: timings are probe evidence (not asserted in suite —
  timing asserts would be flaky); behavior locks §11/§11b unchanged.
- Commit: this commit.

### B2-4 — returned arrays were mutable despite the read-only contract
- Symptom: callers could push into `order`/`cycles`/`cyclic`/
  `dangling`. Traversals were unaffected (methods close over internal
  maps), but the returned snapshot visibly changed.
- Fix: freeze all returned arrays (plus cycle sub-arrays and
  dangling entries) at the return boundary. Internal state stays
  unfrozen (Phase 1 lesson: freeze snapshots leaving the module,
  never live internals).
- Test lock: §11b frozen-returns check.
- Commit: this commit.

### B2-5 — docs overpromised the ordering tie-break (wording only)
- Symptom: header/binder claimed "input-order tie-break everywhere";
  the Kahn implementation is stable FIFO (ready set seeded in input
  order, newly-freed nodes appended) — deterministic and
  dependencies-first, but a newly-freed earlier-input node does not
  jump the queue (a,c,b,d rather than a,b,c,d in one probe case).
- Fix: wording corrected in the `js/graph.js` header, this phase's
  README and goals.md. Behavior unchanged.
- Test lock: none needed (no behavior change).
- Commit: this commit.

Inherited Phase 1 issues that Phase 2 surfaces rather than hides:
silent cycles (now reported), forward-referenced dependencies (now
in `dangling`).
