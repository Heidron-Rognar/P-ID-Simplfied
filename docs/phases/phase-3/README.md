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

Tracked in `bugs.md` (P3-01 hostile definitions, P3-02 calculating
churn removed, P3-03 brute-force BF-04…14 + addenda incl. QA-07
traceFor successor semantics, §70). Add entries there (symptom →
cause → fix → test lock) in the same commit as any fix.

**Audit A1–A6 (2026-12-31):** state-machine edges (§40), trace
integrity (§41), snapshot-equality safety (§42), mid-run mutation /
reentrancy (§43), scale (§44), API mega-fuzz (§45). Defects fixed:
unregistered output misreported as cycle-blocked (A1); pre-run
`calculating` churn removed (A2, binder P3-02); `ctx.get` now serves
the attempt snapshot so traces record exactly the values used (A4).
Suite 471 → 485 locks. Probes: `/tmp/auditA1.js` … `/tmp/auditA6.js`,
`/tmp/phase3probe.js`, `/tmp/phase3hostile.js` — all clean.
