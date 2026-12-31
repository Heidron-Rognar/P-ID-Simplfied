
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
