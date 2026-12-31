# Phase 0 — bug & trap registry

Bugs/traps *found during* Phase 0 (mostly pre-existing code), and where
each was fixed. Read before touching editor duplicate/undo/load paths.

## Fixed

- **B0-1 `duplicate()` dropped engineering data.** Copying an element
  lost `engType` and `eng` overrides. → Fixed: carries `engType` +
  deep-cloned `eng` (`4457462`, tests §10j).
- **B0-2 Shell edits bypassed undo.** Inspector writes (tag/label/
  rotation/position, eng fields, pump-curve points) and arrow-key
  nudges in `js/app.js` mutated elements with no undo snapshot. →
  Fixed: `editor.pushUndo()` checkpoint before each mutation
  (`4457462`, §10j).
- **B0-3 `valuesFor` coerced junk overrides to numbers.** `el.eng`
  values `null`/`''` became `0`, `'25'` became `25` via unary `+`. →
  Fixed: only finite numbers admitted; rest fall back to type
  defaults (`4457462`, §10j).
- **B0-4 `el.eng`/`engType` unvalidated on load.** Garbage shapes rode
  through `loadJSON` via `copyUnknownFields`. → Fixed: modelled fields
  joined the sanitised set (string/plain-object checks), unknown
  extensions still preserved (`4457462`, §10j).

## Open (by design — Phase 4 decisions)

- **B0-5 Scenario inputs are DOM state.** Sim-bar inputs live in the
  shell, not saved JSON, so they cannot be registered properties yet.
  Needs the Phase 4 decision (adapter supplies them per run until then).
- **B0-6 Element ids repeat across drawings.** `el1`, … recur per
  drawing. Registry side exists (`clear()`); drawing-load wiring is
  Phase 4 — load **must** clear, never just mark stale.
- **B0-7 No port-property id scheme.** Ports have no property ids yet
  (`Research.md` names this the first next step — Phase 4 naming).
