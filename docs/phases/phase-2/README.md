# Phase 2 — Dependency graph

**Status: planned, not started.**

Scope (per `DEPENDENCY_ENGINE_PLAN.md`): build the property-level graph
on top of Phase 1's `dependsOn` metadata — topological ordering,
upstream/downstream traversal, **cycle detection and reporting**.
Registry-level stale propagation already exists (Phase 1); Phase 2 adds
ordering/diagnosis, it does not replace the registry.

Watch-outs inherited from Phase 1 (see phase-1/bugs.md):
- Declared cycles currently tolerated silently by visited-set BFS —
  Phase 2 must *report* them.
- Forward-referenced dependencies allowed at registration; existence
  enforced at `setCalculatedValue`. Graph validation belongs here.
- Coupled/iterative systems (pump operating point) are calculation
  blocks, not DAG nodes — keep graph vs solver separate.

## Bugs

None yet. Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
