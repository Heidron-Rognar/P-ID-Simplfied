# Phase 3 — Calculation scheduler + traceability

**Status: 🔨 first brick built** — `js/scheduler.js` (`PID_SCHEDULER.createScheduler`):
registered calculations with declared inputs/outputs, topo-ordered execution via
`PID_GRAPH`, A36 freshness re-check + registry write contract (mandatory
provenance, F-12), per-calculation error isolation, unchanged-skip, and trace
records (`getTraces` / `traceFor`). Model assumptions: A41. Locks: §38–§39.
No app wiring yet (Phase 4 owns editor/sim integration).

Scope (per `DEPENDENCY_ENGINE_PLAN.md`): registered calculations
(declared inputs/outputs/calculation id), execution scheduling in
dependency order, per-calculation error isolation, and trace records
(calculation id, input values used, outputs, units, status, errors) so
a user can ask "how was this number obtained?". Writes go through
Phase 1's `setCalculatedValue` (freshness already enforced there).

Watch-outs inherited from Phase 1:
- **Mandatory provenance lands here** (deferred F-12): scheduler writes
  must carry a registered calculation identity; manual writes stay
  explicitly `lastCalculationId: null`.
- Scheduler must re-check dependency freshness before executing (a
  late-finishing calculation must not overwrite a `stale` flag with an
  outdated result) — registry enforcement is defence in depth, not a
  substitute for ordering.
- Coupled solves (operating-point bisection) register as multi-output
  calculation blocks, not fake DAG edges.

## Bugs

None yet. Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
