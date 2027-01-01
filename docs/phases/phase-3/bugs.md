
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

**Addendum — 10x pre-merge audit round 5 (two freshness holes):**
scheduler churn fuzz (200 trials × 30 steps: pure/throwing/garbage/
undeclared-read calcs, forged writes, input n/a toggles, calc
unregister/re-register) found two violations of "valid output ⇒
declared inputs fresh":
1. `setDependencies` staled its node on a dependency-list change
   but never propagated — valid dependents survived behind the
   newly-stale node. Reachable via scheduler `unregisterCalculation`
   baseline restore (the fuzz's trigger) and any host
   `setDependencies` call. Long-standing mainline behavior (via
   PR #33 merge), not a BF regression. Fixed: propagate after
   self-staling, matching every other self-staling path.
   `healDeps` only calls it on actual dep changes, so no
   scheduler self-staling spam.
2. A declared input that is not-applicable with no stored value
   only refused at read time (BF-04 ctx.get guard); a calc that
   declared but never read it still produced valid output. Fixed:
   freshness step refuses before the run (`skipped`, consistent
   with other freshness blocks); read guard kept as defence in
   depth for mid-run mutation. §58 phantom lock updated to the
   skipped semantics (output now 'missing', never written).
Locks §59 (setDependencies wave, unregister wave, declared-unread
refusal). Both fuzzes BAD=0 after fixes (propagation fuzz extended
with a setDependencies op; scheduler fuzz attribution uses
per-incarnation calc ids).

**Addendum — 10x pre-merge audit round 6 (hostile arguments):**
13,559-call garbage barrage across registry/scheduler/calc/sim/
equipment/graph public APIs (nulls, NaNs, BigInt/Symbol/circular/
throwing-Proxy arguments): zero uncaught throws from non-proxy
garbage; one real escape — `sched.traceFor(hostileProxy)` threw
via property-key coercion (all sibling methods typeof-guard ids).
Fixed with the same guard (non-string → null); §60 lock.
Post-barrage invariants and a fresh-registry sanity scenario clean.

**Addendum — external QA round (Gemini PR #34 audit, 2026-12-31; A43/§61):**
17 findings + 8 lows, each reproduced before fixing; baseline
(✅529, mirror-clean) agreed with QA. Scheduler/deps items:
mid-run unregister executed the deleted calc (now registration
changes are refused while running, runAll re-checks incarnation);
forged valid output behind n/a-no-value input survived runAll
(freshness refusal now re-stales owned valid outputs); multi-output
registration left partial dependency unions on failure (now atomic
with rollback); multi-output result double-read let a getter smuggle
a Promise past swallowThenable (now single-read); registry-level
rejection (constraints) left a half-new block + trace (now
pre-validated before any write, rollback snapshot, run()-set n/a
outputs re-checked post-run); stale unregister baseline clobbered a
re-registered property (restore now requires the intact union);
throwing-Proxy values threw out of validate/set paths (now wrapped
{ok:false}, descriptor probe, no live-reference clone fallback).
Sim items: depicted parallel solves probed Hb=0 only (now junction-
head bisection over the net-head intersection; 339/500 QA false
fails addressed); glycolVolPct:'' coerced to 0 and bendK clamped
silently (strict stated parameters, Batch G bendK lock superseded);
overflow pipes dropped loss to 0 and could fabricate solved points
(pipe warnings, solver invalid-on-overflow, focus-pipe finish check);
manual passive-theta split exhausted its search silently (bracket +
mass verification, flows withheld with a warning); bisectFn product
underflow + absolute tolerance (sign compare, relative stop);
bendWeight NaN at 1e200 (normalized components, finite-point filter);
connIdCompare Infinity−Infinity (digit-string compare);
defaultDiameterMm:Infinity (finite check). Deps/calc/fluids items:
same-unit convert bypassed absolute-zero (now checked, tolerance
clamps onto 0 K); intermediate overflow/underflow conversions
(scaled retry); Kv factor last digits (exact-definition value);
pumpHeadAt rQ² extremes + ratio→1 endpoint (ratio form);
pipeVelocity area overflow → false 0 (double division);
EG freeze fit +0.000285 °C at 0 vol% (clamped at 0);
identical setDependencies staled (now no-op). Deliberate non-change:
traceFor's lastCalculationId fallback after unregister/re-register
kept (BF-10 semantics; the value's provenance still names the old
calc). Locks §61; probe re-run clean (QA13 unhandledRejections 1→0).

**Addendum — Gemini full audit Phase 0–4 slice 2 (2027-01-01, §70):
QA-07 (`traceFor` after calc replace) resolved, superseding the
deliberate non-change above in one case.** With a registered
successor owning the output, `traceFor` fell through to the no-owner
fallback and returned the departed calc's ok trace before the
successor had ever run. Fix: owner-present + owner has no traces →
`null`; the no-owner fallback is retained (value provenance still
names the departed calc, so its trace remains the truthful answer
until a successor registers). Companion: `clearCalculations()` —
bulk unregister + trace drop for adapter drawing loads (P4-01,
phase-4 binder) — so `loadDrawing` no longer orphans calculations
in a cleared registry. Locks §70.
