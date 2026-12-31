# Phase 1 — bug registry

Every confirmed defect in `js/deps.js` (or its immediate neighbours),
grouped by the audit round that found it. Format: symptom → fix →
lock (test-logic section) → commit. Read before modifying the registry.

## Initial hardening — double/triple checks (§10b/§10c)

- Constants could be reset; explicit `undefined` accepted;
  `valid`-without-value accepted; empty enum accepted; non-string
  `assumptions` mishandled → registration/write guards (§10b).
- `getProperty` copies leaked live references (`assumptions`,
  `ownerId`, `calculationId`); enum entries aliased at registration;
  circular values accepted and stored by reference → deep-copy
  boundaries everywhere (§10c).

## Brutal audit (§10f)

- Silent data corruption by JSON cloning: nested `NaN`→`null`, nested
  `undefined`/functions dropped, `Date`→string → deep plain-data
  validation in `valueProblem` (finite numbers, plain objects/arrays
  only, circular rejected at any depth).
- Object-valued enums could never match (reference equality) →
  deep-equality enum matching (now key-order-independent, §10k).
- Constants could be unregistered → guarded permanently.

## Four remaining debts (§10g/§10h)

- Statuses were any-to-any → `STATUS_TRANSITIONS` policed; `valid`
  only via writes.
- Derived properties accepted direct `setValue`/seeding → write
  protection + privileged `setCalculatedValue` with
  `lastCalculationId` provenance.
- Pull-only API, no invalidation → `subscribe` events + transitive
  stale propagation via `dependsOn`.
- `unit` was an unvalidated label → curated unit tables (metric
  primary, imperial secondary; Assumptions A34), `convert`/
  `getValueIn` (Formula F18, A35).

## Brutal audit round 3 (§10i)

- `setStatus` could manufacture `valid` (`calculating→valid`) →
  transition removed.
- `convert` coerced `'100'`/`''` to numbers → strict finite-number only.
- Exported tables caller-mutable → frozen (entries + snapshots).
- Listeners shared one event object → per-listener copies.
- `getValueIn` hid source status → returns `status` (now also
  `statusReason`/`usable`).

## External audit round (§10j, `4457462`)

- Events fired before stale marking (listener recalcs overwritten) →
  queued FIFO dispatch after state settles; nested writes ordered;
  mid-dispatch unsubscribe honoured; token unsubscribe.
- Unregister/re-register left dependents falsely `valid` (partial —
  see F-02 below) → dependents staled on unregister.
- `setStatus` never propagated → stale/error/not-applicable now
  propagate with `statusReason`.
- `setCalculatedValue` blessed unregistered dependencies → refused.
- Array ids coerced to real ids → non-string ids rejected.
- Same-value writes stale-waved downstream → identical-write no-op;
  same-status `setStatus` emitted → silent no-op.
- Constants movable via `setStatus`; valueless constants accepted;
  never-calculated `stale` (one legacy test updated); `lastCalculationId`
  surviving new values → guards + provenance clearing.
- Bounds ignored under `dataType:'any'`; misspelled constraints
  silent; no `gt` → strict bounds incl. gt/gte/lt/lte, unknown-key
  rejection, metadata plain-data validation.
- Missing HVAC units; `cP` mislabelled imperial; `convert` overflow
  returned `Infinity` ok; ΔT affine bug (5 K → −268.15 °C) →
  units added, `convertDelta`, overflow rejection, `registerUnit`.
- 8,000-chain write 3.6 s (per-hop full scan) → reverse-dependency
  index (~4 ms). Listener errors swallowed → `listenerErrors`.
  Double-unsubscribe killed twin subscriptions → token unsubscribe.
- New APIs from this round: `setDependencies`, `clear`.

## Corrective round F-01…F-14 (§10k, `5ee4e05`)

- **F-01 Prototype pollution:** `registerUnit` dimension `__proto__`
  really wrote onto `Object.prototype`. → Reserved/colliding names
  refused, identifier rules, null-prototype dimension maps; test
  asserts `Object.prototype` untouched.
- **F-02 Index loss on unregister→re-register:** `delete
  dependents[id]` silently broke all later propagation (worst bug).
  → Index entry retained; cleaned up when emptied (round below).
- **F-03 Freshness bypass:** calculated writes blessed stale/missing
  inputs → deps must be `valid` or `not-applicable`.
- **F-04/F-05 No idempotency:** identical calculated writes / at-default
  resets → silent no-ops; provenance-only updates don't invalidate.
- **F-09** `getValueIn` gains `usable` flag. **F-06** rpm/rps metric.
- **F-10 Validator escapes:** symbol keys, non-enumerables, accessors
  (getter invoked 3×, stored ≠ validated), decorated arrays, circular
  `calculationId` aliased live → all rejected, getters never invoked.
- **F-11** Explicit `missing` coexisted with a default while
  `getValue` returned it → defaults are effective values; guards at
  registration and `setStatus`.
- **F-13** BFS `Array.shift()` reindexing (wide 20k: 613 ms) → head-index
  queue (170 ms); wide/diamond/dense locked.
- **F-14** Listener feedback loop ran forever → per-flush budget
  (10,000) with recorded `dispatch-budget-exceeded` diagnostic.
- F-07/F-08 (dimension semantics = module responsibility) and F-12
  (mandatory provenance → Phase 3) documented, by design.

## Second gap audit (§10l, `64340a0`)

- `RESERVED_IDS` plain literal: prototype-chain lookups falsely
  rejected ids/symbols like `toString`/`valueOf` (and the literal
  `__proto__` key never became an own property) → null-prototype map.
- 50,000-deep value threw `RangeError` out of `setValue` instead of
  `{ok:false}` → 100-level depth limit in `plainDataProblem`.
- Emptied `dependents` entries lingered after unregister/rewire →
  deleted when upstream unregistered (retention itself verified
  zombie-safe: worst case spurious `stale`, never false `valid`).
- Default-backed values indistinguishable from explicit ones →
  `valueSource` (`value`/`default`/`none`) on `getProperty` copies.
- Verified already-correct: NaN/±Infinity rejected, null-prototype
  objects accepted, `-0` stored as written (equality ≡ 0), rotational
  2π exact (now in F18 + locked).

## Post-merge triple-check (§10m, `030c305`)

- Error messages concatenating unchecked ids/units threw `TypeError`
  for Symbol inputs across most public methods → messages built with
  `String(...)` (identical output for strings). Public APIs never
  throw on malformed input. (Fuzz: ~2,900 garbage checks + 600-op
  model invariants, all held.)

## Tertiary audit batch 2 (2026-12-31, §12b)

- **SMALL-01 Null-prototype ids/units threw TypeError.** Symptom:
  `convert`/`getValueIn`/`setValue`/`registerProperty` with
  `Object.create(null)` units threw (bare `String()` throws on
  null-prototype objects); a listener throwing one broke dispatch
  for later listeners. Extension found while fixing: a listener
  throwing an object whose `message` getter throws escaped into the
  mutating caller and aborted the queue (error recording read
  `e.message` inside the catch). Fix: `safeLabel()` at every error
  site; `safeErrorMessage()` wraps message extraction; dispatch
  continues and records `<object>` / `<unreadable error>`. Assumption
  A36 wording updated. Test lock: §12b. Commit: this commit.
- **SMALL-04 Metric flow coefficient missing; rps/Hz confusion.**
  Symptom: no `m³/h/√bar` unit existed (only US `gpm/√psi`), so
  Kv→Cv conversion was impossible; `rps`→`Hz` looked like a gap.
  Fix: `m³/h/√bar` added (`flow-coefficient` dimension, factor
  11.559837 = 4.40287/√0.1450377 vs `gpm/√psi`). rps↔Hz stays an
  explicit dimension mismatch by design (F-07: revolutions ≠
  cycles; a shaft-speed module may equate them explicitly, the
  registry must not guess) — comment added at the factor table.
  Test lock: §12b round-trip + mismatch. Commit: this commit.

## Sonnet tertiary audit batch A (2026-12-31, §13)

- **Kv→Cv factor was 10× too large (own bug from batch 2, SMALL-04).**
  Symptom: `convert(1,'m³/h/√bar','gpm/√psi')` returned 11.559837;
  correct is 1.1560998745 (4.40287/√14.5038; published Cv ≈ 1.156 Kv).
  Cause: the derivation comment put 14.50377/100 = 0.1450377 under
  the root instead of 14.50377. The batch-2 lock asserted a
  round-trip (10 → 115.598 → 10), which passes for ANY factor and
  therefore locked the wrong value. Fix: factor corrected; §12b
  lock corrected to the absolute value and §13 adds an independent
  absolute check (1 → 1.1561). Lesson recorded: round-trip tests
  cannot validate conversion factors — lock absolute values
  against an independent expectation. Commit: this commit.

## Hydrogen round 3 batch F (2026-12-30, §14F/§14G) — strict inputs & auto-matching

- **EQ-01 Unary-plus coercion invented zeros.** `+null`, `+""`,
  `+false`, `+[]` all read as 0: a missing pipe length computed
  Δp=0 with velocity/Reynolds present, empty-string roughness
  became a smooth pipe in a DN150 line, junk curve points became
  (0,0). Fix: calc.js strictNum() accepts only genuine numbers
  (everything else NaN → existing finite checks → null);
  equipment num() likewise ("" / null / false are missing, not 0).
  Locks: §14F.
- **EQ-02 Hostile inputs threw.** Symbol / null-prototype inputs
  threw TypeError through unary + and string interpolation in
  calc/fluids. Fix: strictNum never coerces (Symbols → NaN →
  null results); fluids.properties() labels unknown fluids safely
  (string ids only). Lock: §14F.
- **EQ-03 Imported valves/pumps/HX unmatched (47/500).** TYPES
  auto-matched only curated symbol ids; legacy/ISO "Ball Valve",
  "Centrifugal Pump 2", "Shell and Tube Heat Exchanger 1" etc.
  resolved to None. Fix: unambiguous matchName regexes per type
  (incl. ISO comma forms "Valve, gate type" / "Pump, gear type")
  → 112/500 matched. Deliberately still unmatched: relief/safety/
  back-pressure/bleeder valves (not series loss devices),
  flow meters (existing policy), compressors/vacuum pumps and
  vessels (no types exist), bare "Angle"/"Plug" legacy names
  (ambiguous). Lock: §14G spot checks. Remaining 388 are
  instruments/vessels/fittings artwork with no engineering type —
  by design until Phase 5.
- **DEPS-01 Reserved names accepted as units/dependencies.**
  registerUnit("toString") registered (snapshots then read
  Object.prototype members); dependsOn/setDependencies accepted
  "__proto__". Fix: Object.prototype-colliding unit symbols and
  RESERVED_IDS entries rejected (units, dependsOn, setDependencies).
  Supersedes the older gap-1 lock that allowed a "toString" unit
  (its reason was snapshot safety; rejection is safer and matches
  the existing dimension-name rule). Locks: §14F + gap-1 relock.
