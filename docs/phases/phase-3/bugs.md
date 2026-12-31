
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
