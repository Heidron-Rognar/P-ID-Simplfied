# Phase binders — start here before digging

One folder per dependency-engine phase. Each binder is a **map, not a
copy**: it summarises scope, points at the canonical detail docs/code,
and keeps a **bug registry** so a future agent can find "was this bug
seen before?" in one small folder instead of excavating git history.

## How to use

- Before modifying a phase's code: read that phase's `README.md` and
  `bugs.md` first.
- When you fix a bug: add an entry to that phase's `bugs.md` in the
  same commit (symptom → cause → fix → test lock). Same-commit rule,
  like `Formula.md`/`Assumptions.md` for calculations.
- Canonical detail stays where it already lives (Phase 0 inspection,
  Phase 1 report §10, plan). Binders link; they don't duplicate.

## Phases

| Phase | What | Status | Code | Binder |
|---|---|---|---|---|
| 0 | Repo inspection: structures, traps, integration boundaries | ✅ Complete | — (docs only) | [phase-0](phase-0/README.md) |
| 1 | Property registry (`PID_DEPS`) | ✅ Complete, hardened | `js/deps.js` | [phase-1](phase-1/README.md) |
| 2 | Dependency graph: ordering, cycle reporting | 🔨 First brick built (`js/graph.js`) | `js/graph.js` | [phase-2](phase-2/README.md) |
| 3 | Calculation scheduler + traceability | 🔨 First brick built (`js/scheduler.js`) | `js/scheduler.js` | [phase-3](phase-3/README.md) |
| 4 | App wiring: editor/sim/inspector sync, unit toggle | ✅ Complete (slices 1–4) | `js/adapter.js`, `js/app.js` | [phase-4](phase-4/README.md) |
| 5 | Engineering (HVAC) calculation modules | 🔄 In progress (slice 1 vendoring + pressure; 2a AbstractState API; 2b Pressure/Elevation fields) | — | [phase-5](phase-5/README.md) |
| 6 | OpenModelica importation: long-duration duty + wear/breakdown studies | ⬜ Planned | — | [phase-6](phase-6/README.md) |

Governing plan: `DEPENDENCY_ENGINE_PLAN.md` (phases, §9 restrictions,
§10 report requirement). Property classifications: `Research.md`.
