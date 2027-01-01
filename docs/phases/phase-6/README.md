# Phase 6 — OpenModelica importation (long-duration duty studies)

**Status: planned, not started — direction decided (A50, 2027-01-01).**
Runs after Phase 5. Motivating case (owner): run the drawing's
components at full load for one year and identify which breaks
down first.

## Architecture guardrail (A50)

Two gears, never merged: the Phase 4 **Live sim** (instant
steady-state, drag-responsive) stays exactly as is. OpenModelica
is the heavyweight **study** gear reached by export — it compiles
before it computes, so it can never be the live interaction path.

## Scope sketch (in order)

1. **Modelica export generator** — P&ID topology (components,
   connections, parameters from the registry/`el.eng`) → `.mo`
   model text loadable in OpenModelica/OMEdit. Pure generation in
   JS; no simulator runtime in the browser.
2. **Duty + wear workflow** — a year-long study is evaluated as
   steady operating points × duration profile (not 31.5M fixed
   time steps). OM supplies operating hours/conditions per
   component; per-component life models (bearing L10, erosion,
   fouling…) convert duty → predicted life. Predicted breakdown
   is always presented as *duty × named life model*, never as raw
   simulator output (Formula.md/Assumptions.md same-commit rule).
3. **Results import** — study results come back into the app as
   component stress/life readouts (inspector), provenance-traced
   through the registry like any other value.
4. *Stretch only if justified:* in-browser FMU/WASM
   co-simulation with our scheduler as master algorithm.

## Watch-outs

- OM's strength is dynamics (transients, controls, thermal
  storage); steady full-load duty is the trivial case for it —
  value comes from the wear layer, not the integrator.
- Export must be faithful: parameters/units converted explicitly
  (canonical storage is metric; Modelica SI), never silently
  re-based.
- Long-duration honesty: state the duty profile assumptions next
  to every life prediction; "1 year at full load" is a profile,
  not a default.

## Bugs

None yet. Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
