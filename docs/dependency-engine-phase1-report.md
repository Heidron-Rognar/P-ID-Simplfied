# Dependency Engine — Phase 1 Report (Property Registry)

Plan §10 transparency report for Phase 1 of `DEPENDENCY_ENGINE_PLAN.md`,
consolidating the initial implementation and the audit rounds that hardened
it (2026-12-30 → 2026-12-31). Phase 0 findings and per-round detail remain
in `docs/dependency-engine-phase0-inspection.md` (addenda); this report is
the current-state summary. Current suite: **235 checks, all passing**
(test-logic §1–§9 general/editor/sim suites, §10a–§10j dependency-engine).

## 1. Files created or modified (this phase)

- `js/deps.js` — **created**. DOM-free, HVAC-agnostic property registry
  (`PID_DEPS.createRegistry()`), plus curated unit tables and conversion.
  Loaded in `index.html` before `app.js`; not yet wired into the app
  (Phase 4) and not used by editor/sim.
- `index.html` — script tag for `js/deps.js` (cache-bumped per change).
- `tests/test-logic.js` — §10a–§10j regression sections (see §7 below).
- `js/equipment.js` — `valuesFor` override admission made strict
  (2026-12-31 audit round).
- `js/editor.js` — `duplicate()` carries `engType`/`eng`; `loadJSON`
  sanitises modelled `eng`/`engType`; public `pushUndo()` checkpoint.
- `js/app.js` — inspector and arrow-key edits call `editor.pushUndo()`
  before mutating (undo coverage for shell edits).
- `Formula.md` F18, `Assumptions.md` A34/A35 — unit conversion record.
- `docs/dependency-engine-phase0-inspection.md` — Phase 0 addenda.
- `docs/dependency-engine-phase1-report.md` — this report.

## 2. Architecture changes

None to the running app: Phase 1 adds an isolated registry module beside
the existing editor/sim stack. Layering follows the plan — the registry
knows classifications, statuses, validation and staleness propagation; it
knows no HVAC relationships, no canvas, no formulas. Engineering modules
(sim/equipment today, Phase 5 modules later) are the future registrants of
properties; the Phase 4 adapter will own one registry per drawing and sync
it with the editor model (`el.eng` backstops Primary Inputs; derived
values live only in the registry).

Two deliberate Phase 1 boundaries:

- **No calculation execution.** The registry stores and invalidates; it
  never computes. Scheduling/ordering is Phase 2/3.
- **Stale propagation is registry-level only.** `dependsOn` metadata drives
  invalidation today; the graph proper (topological order, cycle
  reporting) is Phase 2. Propagation arriving in Phase 1 was kept minimal
  and is now hardened (see §4) rather than removed, because the plan's
  definition of success already requires automatic invalidation
  identification at registry level.

## 3. Data structures introduced

Per registry instance (`createRegistry()`):

- `props` — id → property record: `id, name, description, ownerId,
  dataType, unit, unitSystem (derived), classification, value,
  defaultValue, hasValue, hasDefault, constraints, dependsOn,
  calculationId, lastCalculationId, statusReason, assumptions,
  references, status`.
- `order` — registration order (stable `listProperties()`).
- `dependents` — reverse `dependsOn` index (dependency id → dependent
  ids), maintained by register/unregister/`setDependencies`/`clear`.
  This replaced a per-hop full scan: an 8000-property chain now
  propagates one write in ~4 ms (was ~3.6 s).
- `eventQueue` / `listeners` / `listenerErrors` — queued FIFO event
  dispatch (see §4); listener faults recorded, never propagated.

Classifications: `input | derived | reference | constant` (plan §2
Primary Input / Derived / Reference / Constant ≡ Research.md
User Input / Affected / +Reference / Constant). Statuses:
`valid | stale | missing | calculating | error | not-applicable`,
policed by `STATUS_TRANSITIONS` — `valid` is reachable only through
writes (`setValue`/`setCalculatedValue`), never manufactured by
`setStatus`. Same-status `setStatus` is a silent no-op (no event).

Unit tables: curated `UNITS` (metric primary, imperial secondary;
Assumptions A34) and per-dimension `UNIT_FACTORS` in `js/deps.js`.
Exported tables are frozen snapshots; `registerUnit()` extends the
internal tables at runtime and publishes fresh snapshots.

## 4. Algorithms implemented

- **Registration validation** — opaque non-empty ids (reserved names
  rejected); classification/dataType whitelists; unit must be known
  (unless registered via `registerUnit`); deep plain-data validation of
  values, defaults and metadata fields (finite numbers, strings,
  booleans, null, dense arrays, plain objects — NaN/undefined/functions/
  class instances/circulars rejected at any depth instead of being
  silently mangled by JSON cloning); constraint parsing with unknown-key
  rejection, strict finite bounds (`min/max/gt/gte/lt/lte`), coherence
  checks, and plain-data-validated enum entries (object enums match
  key-order-independently); derived properties cannot be seeded with
  values; constants must declare a value; `stale` at registration
  requires a value.
- **Write paths** — `setValue` (input/reference only, rejects
  derived/constants) and `setCalculatedValue` (derived only; refuses to
  mark `valid` while any `dependsOn` id is unregistered; records
  `lastCalculationId`, cleared whenever a value is written without one
  or reset). Identical-value writes are no-ops (`unchanged: true`).
  Non-string ids are rejected rather than coerced.
- **Stale propagation** — BFS over the reverse-dependency index with a
  visited set (cycle-safe). A write/reset/unregister marks transitive
  *derived* dependents holding a value stale (`valid`/`calculating` →
  `stale`, with `statusReason`); traversal continues through
  never-calculated properties, which themselves correctly stay
  `missing`. `setStatus` to `stale`/`error`/`not-applicable`
  propagates the same way. All state changes complete before any
  listener runs.
- **Events** — `subscribe(listener)` → token unsubscribe (idempotent;
  double-unsubscribe cannot remove a twin subscription). Events
  (`register`, `value`, `calculated`, `status`, `reset`, `dependencies`,
  `clear`, `unregister`, `stale`) are queued and delivered FIFO after
  the triggering operation settles; each listener receives its own copy
  (including the `value` payload); writes made inside listeners append
  to the same queue and deliver in order; unsubscribing mid-dispatch
  stops further delivery to that listener; listener exceptions are
  isolated and appended to `registry.listenerErrors`.
- **Dependency rewiring** — `setDependencies(id, deps)` validates,
  rewires the reverse index, marks a valued derived property stale
  (its value may predate the new dependency set), and locks constants.
- **Lifecycle** — `unregisterProperty` stales dependents before removal;
  `clear()` empties the registry (constants included). Drawing load in
  Phase 4 **must** call `clear()`: element ids repeat across drawings,
  so previous-drawing values must not survive under recycled ids.
- **Undo/dedup fixes outside the registry** (2026-12-31): `valuesFor`
  admits only finite-number `eng` overrides (null/`''`/`'25'`/booleans
  fall back to type defaults instead of coercing); `loadJSON` sanitises
  modelled `eng` (plain object) / `engType` (string) while preserving
  unknown extension fields; `duplicate()` carries `engType` and a
  deep-cloned `eng`; `app.js` inspector/arrow-key edits checkpoint via
  `editor.pushUndo()`.

## 5. Formulas introduced

F18 (`Formula.md`): registry unit conversion — per-dimension base-unit
factors, affine temperature, `convertDelta` for temperature
differences (no affine offset), overflow rejection, and the
`registerUnit` extension contract. No engineering (HVAC) formulas were
added in Phase 1; existing F1–F17 are untouched.

## 6. Assumptions introduced

A34 (metric primary / imperial secondary; conversion at registry level,
app display toggle Phase 4) and A35 (exact defining constants where
available, repo psi constant 6894.757 Pa, no implicit conversion,
`convertDelta` for differences, overflow rejected, runtime unit
registration by modules). No other assumptions were added.

## 7. Tests performed

Headless suite `node tests/test-logic.js` (§1–§9: symbols, routing,
editor model, calc/fluids/sim/equipment; §10a–§10j: registry). Each
audit round probed first, then locked with regression checks:

- §10a initial registry (22) · §10b double-check (6) · §10c copy
  isolation/enum cloning/circular rejection (9) · §10d (2) · §10e (4) ·
  §10f deep plain-data/object-enum/constant-unregister (7) · §10g unit
  systems (6) · §10h transitions/write protection/events/conversion
  (12) · §10i round-3 holes (6) · §10j external-audit disposition (33).
- One legacy check updated in §10j: a never-calculated property can no
  longer be marked `stale` (corrected semantics; see limitations).

## 8. Test results

**235 passed, 0 failed** (2026-12-31). The 8000-property propagation
check asserts < 2000 ms and observed ~4 ms. All checks are headless and
DOM-free; `js/app.js` undo-checkpoint wiring is verified by syntax check
and the `pushUndo` editor API test (the DOM handlers themselves are not
exercised headlessly).

## 9. Known limitations

- **Phase 2 not built:** no topological ordering, no cycle detection or
  reporting (declared cycles are tolerated by the visited-set BFS but
  never diagnosed), forward-referenced dependencies allowed at
  registration (existence enforced at `setCalculatedValue`).
- **Phase 3 not built:** no calculation registration/execution, no
  ordering, no scheduling. `setCalculatedValue` is the write contract a
  future scheduler must use — including re-checking status/dependencies
  before writing, so a late-finishing calculation cannot overwrite a
  stale flag with an outdated result.
- **Phase 4 not built:** the app/editor do not use the registry yet.
  Open Phase 4 decisions: port-property id scheme (no scheme exists —
  `Research.md` names it the first next step), instance-id convention
  (`<ownerUid>.<key>` proposed in Phase 0 §6), `clear()` on drawing
  load, undo/restore resync, inspector/sim-bar unit toggle. Until then
  nothing in `Research.md` is registered, so the registry enforces no
  Research classification in the running app — classifications exist as
  validated metadata only.
- **Events:** synchronous FIFO queue; a listener that writes on every
  event loops by its own design (identical-value writes are no-ops,
  which breaks the common self-trigger). `getValue` remains a bare
  pull returning the stored value; status/reason travel via
  `getProperty`/`getValueIn`.
- **Units:** custom temperature units cannot be registered (affine
  conversion needs core support); conversions use the curated/runtime
  tables only.
- **Reset semantics:** `resetValue` without a default returns the
  property to `missing` (documented reset-to-default meaning).
