# Dependency Engine — Phase 1 Report (Property Registry)

Plan §10 transparency report for Phase 1 of `DEPENDENCY_ENGINE_PLAN.md`,
consolidating the initial implementation and the audit rounds that hardened
it (2026-12-30 → 2026-12-31, plus the corrective round below). Phase 0 findings and per-round detail remain
in `docs/dependency-engine-phase0-inspection.md` (addenda); this report is
the current-state summary. Current suite: **263 checks, all passing**
(test-logic §1–§9 general/editor/sim suites, §10a–§10m dependency-engine).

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
  (12) · §10i round-3 holes (6) · §10j external-audit disposition (33) ·
  §10k corrective round F-01…F-14 (17) · §10l second gap audit (9) ·
  §10m post-merge triple-check locks (2).
- One legacy check updated in §10j: a never-calculated property can no
  longer be marked `stale` (corrected semantics; see limitations). One
  in §10i updated in §10k: propagation-through-missing is now exercised
  via `resetValue` to `missing`, because the freshness policy (below)
  rightly refuses calculated writes on missing dependencies.

## 8. Test results

**263 passed, 0 failed** (2026-12-31). The 8000-property propagation
check asserts < 2000 ms and observed ~4 ms; the 3000-dependent wide
graph check asserts < 2000 ms and observed ~170 ms. All checks are headless and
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

## 10. Corrective round — external audit F-01…F-14 (2026-12-31)

A source-level external audit of the merged Phase 1 raised fourteen
findings. Each was probed headlessly (`js/deps.js` only) before any
change; confirmed defects were fixed with regression locks in
test-logic §10k (17 checks; suite 235 → 252). No public API was removed;
two behaviours tightened (freshness, missing/default), both documented
in Assumptions A36.

- **F-01 (critical, confirmed): prototype pollution via `registerUnit`.**
  A dimension of `__proto__` wrote onto `Object.prototype` for real
  (probe: a plain `{}` gained the registered property). Fixed: reserved
  symbols/dimensions rejected (`__proto__`/`constructor`/`prototype`),
  dimension names that collide with `Object.prototype` members
  (`toString`, …) rejected, dimensions must be plain identifiers, new
  dimension maps are null-prototype objects. Regression: §10k asserts
  `Object.prototype` is untouched.
- **F-02 (high, confirmed): reverse-index corruption on
  unregister/re-register.** Unregistering deleted the dependents list
  for that id, so a re-registered id never propagated again — downstream
  stayed `valid` silently. Fixed: `unregisterProperty` retains
  `dependents[id]` (still-declared dependencies stay indexed; entries
  are removed by the dependent's own unregister/`setDependencies` and
  by `clear()`). Regression: the auditor's exact A→B→C sequence.
- **F-03 (high, confirmed): freshness bypass.** `setCalculatedValue`
  checked dependency existence only. Now it enforces freshness:
  dependencies must be `valid` or `not-applicable`; `stale`/`missing`/
  `calculating`/`error` reject the write. Policy in Assumptions A36.
  The Phase 3 scheduler must still order calculations correctly; the
  registry now refuses to bless out-of-order results as defence in
  depth.
- **F-04 (confirmed): identical calculated writes.** Same-value +
  same-provenance rewrites onto a `valid` property are no-ops
  (`unchanged: true`, no events, no stale wave). Same value with new
  provenance updates `lastCalculationId`, emits one `calculated`
  event, and does not invalidate downstream (`provenanceUpdated: true`).
  A `stale` property re-written with the same value takes the normal
  path back to `valid`.
- **F-05 (confirmed): reset idempotency.** `resetValue` on a property
  already in its reset state (value/status equal to target) is a
  silent no-op (`unchanged: true`).
- **F-06 (cosmetic, fixed):** `rpm`/`rps` reclassified metric
  (system-neutral; primary system).
- **F-07/F-08 (design boundary, documented):** arbitrary dimensions are
  now identifier- and collision-checked, but the registry cannot judge
  physical semantics — modules must assign distinct dimensions to
  non-interchangeable quantities (as `flow-coefficient` already does
  vs volumetric flow). Recorded here and in A36; no code change beyond
  F-01's guards.
- **F-09 (policy, fixed):** `getValueIn` now returns `usable`
  (`status === 'valid'`). Contract: conversion of stale/error values
  remains available for display/diagnostics, explicitly flagged; live
  engineering consumption must check `usable`/`status` (A36).
- **F-10 (confirmed, all sub-cases): validator hardening.** Symbol-keyed
  and non-enumerable properties, accessor properties (getters are now
  rejected *without being invoked* — probe showed 3 getter calls and a
  stored value different from the validated one), decorated/sparse
  arrays, and circular `calculationId` (previously aliased live into
  the registry) are all rejected. Ordinary nested plain data still
  accepted.
- **F-11 (confirmed): missing/default semantics defined (A36).** A
  `defaultValue` is an *effective* value: explicit status `missing`
  combined with a value/default is rejected at registration, and
  `setStatus('missing')` is rejected while an effective value exists.
- **F-12 (deferred by design):** provenance stays optional in Phase 1
  (manual/test writes legitimately lack a calculation identity;
  `lastCalculationId: null` states that honestly, never fabricated).
  Requiring a registered calculation identity lands with the Phase 3
  scheduler, which owns calculation registration.
- **F-13 (confirmed):** BFS queue now uses a head index instead of
  `Array.shift()` (wide graph probe: 20,000 dependents 613 ms → 170 ms).
  Chain/wide/diamond/dense shapes are all regression-tested; the chain
  timing check remains.
- **F-14 (confirmed): runaway listeners.** A listener writing on every
  event looped forever (probe timed out). `flushEvents` now enforces a
  per-flush budget (10,000 events): on breach, remaining queued events
  are dropped *and* a `dispatch-budget-exceeded` diagnostic (with
  dropped count) is recorded in `listenerErrors`; the registry stays
  usable. Subscriber-level attribution remains future work.

Compatibility impact: calculated writes on non-fresh dependencies now
reject (intended; one §10i test rewritten to the new semantics);
explicit `missing`+value/default registrations now reject; values
using symbol keys/getters/non-enumerables now reject (they were
silently mangled before); `rpm`/`rps` report metric. Everything else
is additive.

## 11. Corrective round 2 — second gap audit (2026-12-31)

A follow-up gap analysis (written without code access, as hypotheses)
was probed against the implementation. Dispositions, each locked in
test-logic §10l (9 checks; suite 252 → 261):

1. **Reserved-key scope beyond dimensions.** `props`, `dependents` and
   the BFS visited set were already null-prototype maps and
   `isKnownUnit` already used `hasOwnProperty.call`, so no pollution
   path existed via property ids, dependency keys or unit names
   (probed). One real wart: `RESERVED_IDS` was a plain object literal,
   so lookups resolved through `Object.prototype` and *falsely*
   rejected ids/symbols like `toString`/`valueOf`. Fixed: reserved set
   is now a null-prototype map built by assignment (the literal form
   also silently drops an own `__proto__` key); those names now work
   safely everywhere, while `__proto__`/`constructor`/`prototype`
   stay refused and prototype-colliding *dimension* names stay
   refused by the F-01 guard.
2. **Index retention hygiene.** Retention (F-02 fix) cannot produce
   false-`valid` zombie propagation: reuse of an id is only reachable
   after its dependents were staled at unregister, and a re-registered
   dependent with a new dependency set has its old edges removed at
   its own unregister/rewire (probed sequence stays `valid`
   correctly). Emptied index entries are now deleted when the upstream
   id is unregistered, so churn leaks nothing.
3. **Defaulted inputs vs freshness.** Defaults carry status `valid`
   (they are effective values, A36) — no separate status was added,
   but `getProperty` now exposes `valueSource`
   (`value`/`default`/`none`) so a consumer (and the future scheduler)
   can always distinguish fallback defaults from explicit input.
4. **Validator edges.** NaN/±Infinity were already rejected (finite
   check) and null-prototype objects already accepted (no
   `obj.hasOwnProperty` calls) — probed and now test-locked. `-0` is
   stored as written; equality treats `-0` ≡ `0` (they are the same
   engineering number; documented). One real bug: deeply nested
   values threw `RangeError` out of the validator instead of
   returning `{ok:false}`. Fixed with a 100-level depth limit in
   `plainDataProblem` (all recursive paths), which also bounds
   `stableStringify`/`clone` on validated data.
5. **Provenance migration.** False alarm for now: the registry is
   fully ephemeral — nothing is persisted anywhere (no
   localStorage/sessionStorage in `deps.js`; the `?v=` strings are
   browser script-cache busting only). Drawing JSON persists
   `el.eng` inputs, never registry state, so Phase 3's provenance
   requirement needs no migration path; manual writes stay
   `lastCalculationId: null`, honestly unprovenanced (F-12).
6. **Dispatch-budget partial flush.** Accepted trade-off, contract now
   explicit (A36): registry *state* is never partially mutated — all
   mutations complete before dispatch; only notifications can be
   dropped, always with a recorded diagnostic. On
   `dispatch-budget-exceeded` the consumer must re-sync from registry
   state instead of trusting event flow (Phase 4 adapter duty).
7. **No-op equality vs units/NaN.** False alarms: a property's unit is
   fixed at registration (stored values carry no per-value unit), so
   identical-write comparison cannot conflate kPa with psi; NaN never
   reaches equality (rejected at validation).
8. **Cache/schema versioning.** No persisted registry snapshots exist
   to version (see 5). If Phase 4 ever persists registry state, it
   must carry its own schema version — noted for the adapter design.
9. **Rotational factor lock.** Conversions were already exact
   (1 rps = 2π rad/s; 60 rpm = 1 rps — probed), but F18 did not state
   the 2π lock explicitly. F18 amended; §10l test-locked.
10. **Performance portability.** Timings in §8 are this-machine
    observations; suite thresholds stay generous (2000 ms vs observed
    single-digit-to-hundreds of ms) as regression tripwires, not
    guarantees. CI variance is absorbed by the margin.

## 12. Post-merge triple-check (2026-12-31)

After merging corrective round 2, an adversarial triple-check was run
against the merged code (throwaway probe, ~2,900 checks): garbage
inputs (including Symbols, objects, functions, NaN) into every public
API; 600 randomized operation sequences against model invariants
(valid derived ⇒ fresh-or-calculating dependencies and a stored
value; constants immutable; statuses sane); copy-isolation attacks;
listener chaos (self-unsubscribe, clear-during-dispatch).

One real defect class found and fixed: error messages that
concatenated unchecked ids/units threw `TypeError` for Symbol inputs
(`convert`, `convertDelta`, `getValueIn`, `registerProperty`,
`setValue`, `setStatus`, `resetValue`, `unregisterProperty`,
`validateValue`) — violating the never-throw `{ok}` idiom. Fixed by
building those messages with `String(...)` conversion (byte-identical
output for string inputs). Locked in §10m. Everything else held:
invariants, copy isolation, listener chaos, and all prior audit
sequences. (One fuzz "failure" was a probe artifact: the fuzz itself
registered `toString` as a unit earlier in the same process, so a
later registration correctly accepted it.)
