# Phase 4 — App wiring

**Status: in progress — slice 1 landed (2026-12-31, A44/§62).**
`js/adapter.js` owns one registry+scheduler per drawing: port/element/
scenario id scheme defined (B0-7), `loadDrawing()` clears on every
load path (B0-6), diff-based `refresh()` on edits/undo restores.
Remaining slices: inspector edits through registry write paths
(+ provenance/status display), sim reads from the registry,
sim-bar scenario-input registration (B0-5), metric/imperial UI
toggle.

Scope (per `DEPENDENCY_ENGINE_PLAN.md` + Phase 0 §6.4): one registry
per drawing owned by an adapter; `el.eng` backstops Primary Inputs,
derived values live only in the registry; inspector/sim-bar edits sync
through registry write paths; UI unit-system toggle (metric primary).

Non-negotiable wiring rules inherited from Phases 0–1 (see their
bugs.md):
- **Call `clear()` on every drawing load/replace** — element ids repeat
  across drawings; never let values survive under recycled ids.
- Undo/redo restore replaces the model from JSON snapshots: registry
  must resync/clear on restore, not replay edits. Shell edits already
  checkpoint via `editor.pushUndo()` (Phase 0 B0-2 fix) — keep that.
- Define the **port-property id scheme** (Phase 0 B0-7) and scenario
  input registration (B0-5) here.
- On `dispatch-budget-exceeded`, re-sync UI from registry state
  (dropped notifications are recorded in `listenerErrors`).
- If registry state is ever persisted, it needs its own schema
  version (today the registry is fully ephemeral).

## Bugs

None yet. Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
