# Phase 0 — Repo inspection

**Status: complete.** Read `bugs.md` in this folder before touching
anything Phase 0 flagged.

## What it was

A read-only inspection of the existing editor/sim/equipment codebase to
answer: what can the dependency engine reuse, where are the integration
boundaries, and where are the traps? No code was changed in this phase
except the report itself.

## Canonical detail

- `docs/dependency-engine-phase0-inspection.md` — the full report
  (architecture, reuse inventory, gaps, risks, proposed Phase 4
  boundary) **plus dated addenda tracking every later audit round**.
  Numbers inside dated addenda are historical snapshots; the
  inventory table at the top carries current counts.

## Key facts future agents need

- Script load order: symbols → legacy → equinor → iso10628 → routing →
  editor → calc → fluids → equipment → sim → deps → app (`index.html`).
- `Editor` owns `elements/connections/texts/dimensions`; undo is JSON
  snapshots (cap 60); route polylines are **derived** from endpoints,
  never stored; no label/role/setpoint field on ports yet (future
  CHWS/CHWR hook).
- `loadJSON` sanitises known fields by whitelist and preserves unknown
  extension fields via `copyUnknownFields` (see AGENTS.md).
- Proposed Phase 4 boundary (not yet built): instance ids
  `<ownerUid>.<key>`; editor model stays truth for canvas/topology;
  `el.eng` backstops Primary Inputs; derived values live only in the
  registry.

## Traps found (details in bugs.md)

Scenario inputs live in sim-bar DOM state (not saved JSON);
`duplicate()` dropped engineering data; shell edits bypassed undo;
element ids repeat across drawings.
