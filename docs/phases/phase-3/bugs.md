
## P3-01 — scheduler entry points threw on hostile definitions (found pre-release, 2026-12-31)

- **Symptom:** `registerCalculation` threw on Proxy/getter definitions
  (`typeof def.run` access); `createScheduler` threw on a Proxy
  registry; a registry throwing mid-attempt propagated out of `runAll`.
- **Cause:** unguarded property reads on caller-supplied objects.
- **Fix:** wrapper pattern (house style): `registerCalculationImpl`
  behind a try/catch returning `{ok:false}`; usable-check guarded;
  `attemptSafe` converts mid-attempt registry throws into per-calc
  error traces. Invalid returned values (BigInt, circular, NaN) fail
  via registry validation into error traces — never throws.
- **Test lock:** §39 hostile-Proxy check; hostile probe
  (`/tmp/phase3hostile.js`) clean across 14 scenarios.

## P3-02 — pre-run 'calculating' marking removed (audit A2, 2026-12-31)

- **Symptom:** scheduler marked outputs `calculating` before running.
  Synchronous execution means no observer can act on that state, and
  the churn would defeat the registry's idempotent-write path where
  it applies.
- **Fix:** outputs keep their current status until write/error; the
  trace record is the run's observability surface. (Note: with a
  changed input the output is `stale` at write time anyway, so the
  registry takes its normal path — `trace.unchanged` fires only when
  an output was manually re-validated with the same value+stamp.)
- **Test lock:** §41 (same-value rewrite traces ok; downstream valid).

## P3-03 — brute-force audit BF-04..14 scheduler/deps hardening (2026-12-31)

External brute-force findings (all reproduced in probes before
fixing; locks §57–§58):

- **BF-04 phantom reads:** not-applicable input with only a
  defaultValue computed as that default and saved valid; n/a
  outputs overwritten; forged-provenance writes never corrected;
  `ctx.getIn` read live registry state (A4 had fixed only `get`).
  Fixes: snapshot carries hasValue/unitKind; reads of n/a-without-
  stored-value throw; `getIn` converts from snapshot via the deps
  converter; n/a outputs guard-skip; unchanged-skip verifies
  output values against the last write.
- **BF-05 stale propagation quadratic:** `propagateStale` re-walked
  all downstream on every write (4000-chain runAll 1486 ms, of
  which 1241 ms registry-only). Now recurses only through nodes
  transitioned by the call (semantics preserved: no manual route
  to valid exists in STATUS_TRANSITIONS). Registry writes 10 ms;
  full stale cascade verified intact.
- **BF-06/08 units:** `convert()` accepted below-absolute-zero
  temperatures; ΔT quantities converted as absolute (5 °C → 41 °F).
  Absolute-zero guard added; `unitKind: 'delta'` properties convert
  offset-free (5 → 9 °F) at registry and scheduler level.
- **BF-09 half-writes:** multi-output results wrote per-output; a
  missing key left new value valid + old value error. Results now
  validate atomically before any write; any failure marks the
  whole block error. Null/undefined/non-finite results rejected
  for every dataType ('any' still permits string/bool/object
  results per its generic contract — §41/§42 locks).
- **BF-10 traceability:** 2000-trace cap evicted real traces under
  skip floods (`traceFor` → null); `traceFor` returned an older ok
  trace for a value now in error. Cap now evicts oldest skipped
  first; `traceFor` returns the owner's latest run (ok/error).
- **BF-11 dependency truth:** unregister kept the departed calc's
  inputs as declared deps (successor permanently blocked / false
  cycles); external `setDependencies` drops could strand stale
  deps. Baselines restore on unregister; runs heal declared deps
  before graph build.
- **BF-12 async:** a rejecting Promise result surfaced as an
  unhandled rejection. Thenables are detected, swallowed, and
  reported as synchronous invalid results.
- **BF-13 long-chain cost:** per-attempt `indexOf` scans over the
  topological order/cycle list replaced with lookup maps built
  once per run.
- **BF-14 `reynolds()` units:** accepted mPa·s while
  `pipePressureDrop`/Formula F2 use Pa·s (silent 1000× hazard).
  Signature unified to Pa·s; locks updated.

Deliberately unchanged (documented): `-0` compares equal to `0`
(gap-7 lock — `-0` cannot survive JSON persistence or snapshot
cloning, so distinctness would drift across save/load); DN-as-bore
(A3); `orificeDp` SG=1 contract (F8); zero-flow pipe Δp returns
null (undefined friction regime, §52 lock); `ctx.get` raw-unit
arithmetic is the calc author's responsibility (unit contract now
stated in the scheduler header; `getIn` is the unit-safe path).

**Addendum — 10x pre-merge audit round 4 (BF-05 partially reverted):**
a randomized propagation fuzz (100 graphs × 400 ops; oracle =
reachability cascade after genuinely-changing ops + direct-dep
freshness invariant, missing-dep exempted) found the BF-05
transition-only recursion incorrect: a valid value behind a
not-applicable bridge survived below an already-stale node
(`valid <- not-applicable <- stale <- changed`, confirmed by
minimal repro). The BF-05 proof missed that a dependent can be
written valid while an intermediate is n/a and another ancestor
is already stale. `propagateStale` restored to the original
unconditional BFS — exact pre-BF-05 equivalence, fuzz BAD=0 over
40,000 ops. Accepted cost: O(downstream) per write — 4000-chain
registry-only writes ~1.3 s (optimized ~10 ms; pre-BF ~1.24 s);
scheduler 4000-chain runAll ~1.7 s with unchanged-skip second run
72 ms. Real models are far smaller; silently-valid stale values
are the failure mode the registry exists to prevent. Also
confirmed pre-existing, not a BF regression, unchanged:
`setStatus` to 'missing' never propagates (identical in pre-BF
code, verified via git history) — a valid dependent behind a
node manually set missing can survive; documented in the
`propagateStale` comment. §57 cascade lock retained, now
asserting the full-BFS cascade.
