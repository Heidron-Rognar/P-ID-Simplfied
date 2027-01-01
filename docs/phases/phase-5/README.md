# Phase 5 — Engineering (HVAC) calculation modules

**Status: in progress — slice 1 landed 2027-01-01 (CoolProp rank-0 backend + `pressurePa` input + PsychroLib facade, §80), slice 2a landed 2027-01-01 (AbstractState `state()` API + HAPropsSI cross-check, §81), slice 2b landed 2027-01-01 (Pressure/Elevation sim-bar fields, ISA mirrors, §82); QA round 1 landed 2027-01-01 (§83), QA round 2 landed 2027-01-01 (§84; suite 695/0).** No HVAC relationships in the engine
core (plan §9) — engineering modules register properties/calculations
with the Phase 1 registry via the Phase 3 scheduler.

Scope (per `DEPENDENCY_ENGINE_PLAN.md` + `Research.md`): coils, pumps,
chillers, pipe/duct runs, valves… as registered calculations over
classified properties, fluids via CoolProp. Generic demonstration
graph first; real modules only once the foundation is stable.

**Sourcing decision (2027-01-01, A49):** CoolProp is *imported* —
the official JS/WASM build (~10.4 MB) vendored under
`public-assets/`, registered rank-0 in `fluids.js` behind a
prefetch cache, tables demoted to fallback. PsychroLib's official
JS implementation is vendored likewise (MIT, DOI-cited, pinned
version; not the npm copy), pressure-parametric so room design
is altitude-correct. Pressure becomes a real fluid input
(retiring A8's neglect where the backend supports it).

**Slice 1 landed (2027-01-01):** vendored `js/coolprop.js` +
`js/coolprop.wasm` (npm `coolprop-wasm@6.6.0`, CoolProp 7.2.1dev)
and official `js/psychrolib.js` v2.5.0, mirrored under
`public-assets/js/` (SMALL-07 lock); provenance in
`THIRD_PARTY_NOTICES.md`. `js/fluids.js` registers the rank-0
`coolprop` backend: async lazy load (dynamic import of the glue,
idle prefetch in-browser, sync fake-seam for tests), tables as
fallback while loading/failed. Water evaluates at stated
`pressurePa` (sim-threaded, default 1 atm) with a saturation
guard (honest `{ok:false}` above Tsat(P); table within 0.5 K).
Glycols attempt CoolProp INCOMP and fall through to Melinder —
the vendored npm glue has no INCOMP (probed `Infinity`), so the
official coolprop.org build swap remains a pending drop-in.
`airProperties` facade wraps PsychroLib (SI, pressure-explicit,
input-validated). CSP gained `'wasm-unsafe-eval'` + `/*.wasm`
cache rule. Locks: §80 (P5-01…P5-20), suite **661/0**.
**Pending:** real-browser WASM-load smoke test (Node probe +
locks cover logic; table fallback bounds risk); app UI pressure
field; specific brine/refrigerant CoolProp fluid registrations;
INCOMP-capable official build swap; then HVAC modules proper
(coils/pumps/valves as registered calculations).

**Slice 2a landed (2027-01-01; owner picked the two already-vendored
API items over UI/registrations):** `PID_FLUIDS.state()` — full
AbstractState (PT/HmassP/PSmass/PQ input pairs; h/s/cp/cv/μ/k/Pr/
quality/phase/molar mass/acentric/criticals), no table fallback,
probed phase-label derivation (Q() + Tsat compare; glue `phase()`
returns `{}`), derivatives deliberately unexposed (glue embind
throws, probed). `airProperties.coolpropCrossCheck` via HAPropsSI
(probed ≈0.5% from PsychroLib), null when CoolProp unavailable.
Locks §81 (P6-01…P6-11). **Deferred by owner decision:** app UI
pressure/elevation field, Open-Meteo elevation lookup (CSP
`connect-src` loosening), brine/refrigerant registrations,
official-build INCOMP swap, real-browser smoke test.

**Slice 2b landed (2027-01-01; owner: offline manual fields, direct
pressure as default mode):** sim-bar Pressure (`pressureKpa`, seed
101.325) + Elevation (`siteElevationM`, seed 0) inputs — canonical
registered scenarios (10–110 kPa / −500–11000 m constraints, slice-4
kPa↔psi and m↔ft display), kept as consistent mirrors via the ISA
helpers `pressurePaFromElevation`/`elevationFromPressurePa`
(Formula F21). Editing either recomputes the other; assembly reads
only canonical pressureKpa (×1000 → `pressurePa`, strict-parse
doctrine). Locks §82 (P7-01…P7-10). **Still deferred:** Open-Meteo
auto-elevation button (CSP `connect-src` decision), brine/
refrigerant registrations, official INCOMP build swap, real-browser
smoke test.

Watch-outs inherited from Phase 1:
- Dimension *semantics* are the module's responsibility: distinct
  quantities need distinct dimensions (e.g. flow coefficient ≠
  volumetric flow) — see phase-1 bugs F-07/F-08.
- Default-backed inputs are `valid` but tagged `valueSource:
  'default'` — sizing decisions must not confuse fallback defaults
  with verified input.
- Every formula/assumption goes in `Formula.md`/`Assumptions.md` in
  the same commit (AGENTS.md rule).

## Bugs

QA round 1 (10× audit of slices 1/2a/2b, 2027-01-01; §83 locks):

- **P8-01** ISA inverse rejected its own boundary pressures →
  float dust (−500.0000000000028 m) past the bounds → 1e-6 tolerance
  + clamp in `elevationFromPressurePa`.
- **P8-02** `airProperties` failed the whole call at RH=0 →
  PsychroLib dew-point throws at zero vapor pressure → RH=0
  special-case in the facade (W=0, `dewPointC: null`, wet-bulb via
  humidity ratio).
- **P8-03** loader completing after a mid-load seam injection could
  clobber the injected module → completion handlers only transition
  from `'loading'`.
- **P8-04** Pressure/Elevation widgets rendered full-precision
  conversions raw (reflect + boot seeding) → display-rounded for
  `type=number` inputs only (sliders unchanged).
- **P8-05** stale elevation reading beside sub-ISA-floor pressures
  (10–22.6 kPa) → elevation output shows '—' (display only; stored
  param untouched, pressure remains truth).
- **P8-06** stale "UI field follows in a later slice" comments
  (sim.js, Formula F20) → updated for slice 2b; fluids `properties`
  doc now states `pressurePa` echo is coolprop-results-only.
- **P8-07** (locked behavior, no code change) `state()` on a
  PropsSI-only module fails honestly, never throws.

QA round 2 (10× re-audit incl. QA1 fixes, 2027-01-01; §84 locks):

- **P9-01** `airProperties` returned silent garbage for physically
  impossible states (pv ≥ P — PsychroLib floors W at 1e-7: 100 °C
  saturated, 200 °C/50 % at 1 atm both "worked") and extrapolated to
  100 atm → facade validity envelope: saturation guard via
  PsychroLib's own vapor-pressure function (`pv < P`) plus
  near-atmospheric domain `pressurePa ≤ 200000`.
- **P9-02** tiny RH (1e-9) failed the whole call while RH=0 worked
  → PsychroLib dew-point validity floor (probed pv≈3e-6 Pa throws,
  0.3 Pa works) → `dewPointC: null` below pv<1 Pa; non-trivial-pv
  dew-point throws still fail the call honestly.
- **P9-03** (locked behavior, no code change) `state()` with a
  factory-but-no-input_pairs module fails honestly, never throws.

Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
