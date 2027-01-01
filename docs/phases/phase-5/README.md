# Phase 5 — Engineering (HVAC) calculation modules

**Status: planned, not started — sourcing decided (A49). First slice: CoolProp-wasm + PsychroLib vendoring.** No HVAC relationships in the engine
core (plan §9) — engineering modules register properties/calculations
with the Phase 1 registry via the Phase 3 scheduler.

Scope (per `DEPENDENCY_ENGINE_PLAN.md` + `Research.md`): coils, pumps,
chillers, pipe/duct runs, valves… as registered calculations over
classified properties, fluids via CoolProp. Generic demonstration
graph first; real modules only once the foundation is stable.

**Sourcing decision (2027-01-01, A49):** CoolProp is *imported* —
the official JS/WASM build (~10.4 MB) vendored under
`public-assets/`, registered rank-0 in `fluids.js` behind a
prefetch cache, tables demoted to fallback. PsychroLib's official
JS implementation is vendored likewise (MIT, DOI-cited, pinned
version; not the npm copy), pressure-parametric so room design
is altitude-correct. Pressure becomes a real fluid input
(retiring A8's neglect where the backend supports it).

Watch-outs inherited from Phase 1:
- Dimension *semantics* are the module's responsibility: distinct
  quantities need distinct dimensions (e.g. flow coefficient ≠
  volumetric flow) — see phase-1 bugs F-07/F-08.
- Default-backed inputs are `valid` but tagged `valueSource:
  'default'` — sizing decisions must not confuse fallback defaults
  with verified input.
- Every formula/assumption goes in `Formula.md`/`Assumptions.md` in
  the same commit (AGENTS.md rule).

## Bugs

None yet. Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
