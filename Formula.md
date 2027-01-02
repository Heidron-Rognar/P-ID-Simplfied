# Formula.md — Engineering formula register

Living register of **every formula currently used in calculations** in this
repository. Per `AGENTS.md` §4, this file (with `Assumptions.md`) **must be
updated in the same change** whenever calculation code is added or modified,
so the user can verify every equation independently.

Status key: **Implemented** = used by the live-sim demonstrator/inspector
today. **Legacy helper** = pre-existing seam code, not used by the simulator.

---

## F1. Pipe velocity (continuity) — Implemented

Implemented in `js/calc.js` `pipeVelocity(flowM3h, diaMm)`.

```
Q = flowM3h / 3600                      [m³/s]
A = π · D² / 4                          [m²]
v = Q / A                               [m/s]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| Q | Volumetric flow rate | m³/h (input), m³/s (in formula) |
| D | Internal pipe diameter (DN treated as ID) | mm (input), m (in formula) |
| A | Pipe bore area | m² |
| v | Mean velocity | m/s |

Reference: standard continuity; e.g. Cengel & Cimbala, *Fluid Mechanics*.

## F2. Reynolds number — Implemented

Implemented in `js/calc.js` `reynolds(...)` and inline in `pipePressureDrop`.

```
Re = ρ · v · D / μ                      [-]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| Re | Reynolds number | — |
| ρ | Fluid density | kg/m³ |
| v | Mean velocity (F1) | m/s |
| D | Internal diameter | m |
| μ | Dynamic viscosity | Pa·s |

Reference: standard definition (Cengel & Cimbala).

## F3. Darcy friction factor — Haaland approximation — Implemented

Implemented in `js/calc.js` `frictionFactor(reynolds, diameterMm, roughnessMm)`.

```
1/√f = −1.8 · log10[ (ε/D / 3.7)^1.11 + 6.9/Re ]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| f | Darcy friction factor | — |
| ε | Absolute roughness | mm (input, ratio ε/D dimensionless) |
| D | Internal diameter | mm |
| Re | Reynolds number (F2) | — |

Reference: Haaland, S. E. (1983), "Simple and explicit formulas for the
Darcy–Weisbach equation", *Applied Scientific Research* 39. Validated here
against Blasius smooth-pipe $f = 0.3164\,Re^{-1/4}$ (agreement < 0.5 % at
Re = 10⁵). Regimes: laminar $f = 64/Re$ for $Re \le 2300$; linear blend between
$64/Re$ and Haaland for $2300 < Re < 4000$; Haaland above 4000 (see
Assumptions.md A20). Returns null for invalid input (non-positive or
non-finite $Re$/$D$, roughness term $\ge 1$, non-finite result).
Roughness: omitted = smooth ($\varepsilon = 0$); present-but-invalid
(negative/non-finite) returns null rather than silently smoothing.

## F4. Pipe pressure drop — Darcy–Weisbach (+ minor losses) — Implemented

Implemented in `js/calc.js` `pipePressureDrop(...)`; applied per connection
in `js/sim.js`. Route length $L$ comes from the derived route polyline ×
drawing scale (see Assumptions.md A4).

```
Δp = ( f·L/D + ΣK ) · ρ·v²/2            [Pa]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| Δp | Pressure drop along the pipe segment | Pa (displayed ÷1000 as kPa) |
| f | Friction factor (F3) | — |
| L | Route length | m |
| ΣK | Sum of minor-loss coefficients along the segment | — (route bends F17 + stated minorK; component losses are F6–F9). Stated `minorK` must be finite and ≥ 0 (rejected otherwise) |
| ρ, v | Density, velocity (F1/F5) | kg/m³, m/s |

Reference: Darcy–Weisbach equation (White, *Fluid Mechanics*; Cengel &
Cimbala §8).

## F5. Water properties by table interpolation — Implemented

Implemented in `js/fluids.js` `properties('water', {temperatureC})`.
Saturated-liquid water table (0–100 °C) from ASHRAE Fundamentals saturated
water properties; value at temperature $T$ is linear interpolation between
the bracketing table rows:

```
X(T) = X_i + (T − T_i)/(T_{i+1} − T_i) · (X_{i+1} − X_i)
ν = μ / ρ
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| ρ | Density | kg/m³ |
| μ | Dynamic viscosity | Pa·s |
| ν | Kinematic viscosity | m²/s |
| cp | Specific heat (reported; not yet used in energy balances) | J/(kg·K) |

## F6. Component loss from K factor (valves, strainer, accessories) — Implemented

Implemented in `js/equipment.js` `evaluateComponent` (kinds `k-factor`,
`orifice`).

```
Δp = K · ρ·v²/2                         [Pa]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| K | Component loss (resistance) coefficient ζ — per-instance property (`kFactor`), defaults in Assumptions.md | — |
| v | Velocity in the adjacent completed pipe (F1) | m/s |
| ρ | Fluid density (F5) | kg/m³ |

Reference: standard minor-loss model, Δp = K·(velocity head) (Cengel &
Cimbala §8; Crane TP-410 for resistance coefficients).

## F7. Rated-pressure-drop scaling (chiller, tower, FCU, AHU, ACU, HX) — Implemented

Implemented in `js/equipment.js` (kind `rated-dp`).

```
Δp = Δp_rated · (Q / Q_rated)²          [Pa]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| Δp_rated | Component pressure drop at rated flow (per-instance property) | kPa → Pa |
| Q_rated | Rated flow | m³/h |
| Q | Current circuit flow (simulator setting) | m³/h |

Reference: quadratic (turbulent) pressure-drop scaling used by coil/equipment
catalogues. Turbulent-regime scaling (see Assumptions.md A20).

**Density assumption (QA51):** Δp_rated is a catalogue value rated on
water (SG ≈ 1.0) and is applied as-is at any circuit density — the
(Q/Q_rated)² scaling does **not** rescale by ρ/SG when the fluid
changes (e.g. 30–40 % glycol, ρ ≈ 1040–1050 kg/m³, would raise a
density-corrected drop by ~4–5 %; that correction is deliberately not
made — see Assumptions.md A13b).

## F8. Control-valve pressure drop from Cv — Implemented

Implemented in `js/equipment.js` (kind `control-valve`).

Valvesize equation (US customary Cv definition), converted to SI:

```
Q_gpm = Q_m3h · 4.40287
Δp_psi = SG · (Q_gpm / Cv)²
Δp = Δp_psi · 6894.757                  [Pa]
SG = ρ / 1000
K_equiv = Δp / (ρ·v²/2)                 (reported when v is available)
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| Cv | Flow coefficient (per-instance property) | US gpm/√psi |
| SG | Specific gravity (≈ ρ/1000) | — |
| K_equiv | Equivalent loss coefficient at the operating point | — |

Reference: IEC 60534-2-1 / ISA-75.01.01 valve sizing equation (liquid,
non-choked assumption — see Assumptions.md A15).

## F9. Orifice-plate loss coefficient — Implemented

Implemented in `js/equipment.js` (kind `orifice`). Tap loss
coefficient of a sharp-edged orifice plate from the diameter ratio,
converted to the *permanent* (unrecovered) loss the system actually
sees (ISO 5167), then F6:

```
K_tap = (1 − β⁴) / (Cd² · β⁴),   β = d/D,   Cd = 0.61
K_perm = K_tap · (√(1−β⁴(1−Cd²)) − Cd·β²) / (√(1−β⁴(1−Cd²)) + Cd·β²)
Δp = K_perm · ρ·v²/2
```

At β = 0.5, Cd = 0.61: K_tap ≈ 40.3, ratio ≈ 0.731, K_perm ≈ 29.5.
Using K_tap as the system loss overstates orifice loss by ~37%.

| Symbol | Meaning | Unit |
| --- | --- | --- |
| β | Orifice-to-pipe diameter ratio (per-instance property `betaRatio`) | — |
| Cd | Discharge coefficient (assumed constant, see Assumptions.md A17) | — |
| K | Orifice loss coefficient | — |

Reference: standard orifice loss/vena-contracta relation (Crane TP-410;
Miller, *Flow Measurement Engineering Handbook*).

## F10. Centrifugal pump curve, head, and power — Implemented

Implemented in `js/equipment.js` (kind `pump-curve`).

```
H0 = shutoffRatio · H_rated             [m]
k  = (H0 − H_rated) / Q_rated²
H(Q) = H0 − k·Q²                        [m of fluid]
Δp_rise = ρ · g · H                     [Pa]
P_hydraulic = Q · Δp_rise  (Q in m³/s)  [W]
P_shaft = P_hydraulic / η               [W → kW in UI]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| H_rated, Q_rated | Rated (duty-point) head and flow | m, m³/h |
| shutoffRatio | Shutoff/rated head ratio (per-instance, default 1.25) | — |
| H(Q) | Head at operating flow Q | m |
| η | Pump efficiency, assumed constant (per-instance) | — (0–1] |
| g | 9.80665 | m/s² |

Evaluation form (algebraically identical, QA round):
$H = H_{rated}\,(\text{ratio} - (\text{ratio}-1)(Q/Q_{rated})^2)$ —
the $kQ^2$ form cancels catastrophically as ratio→1 and over/underflows
$rQ^2$ at extreme rated flows; the ratio form is exact at Q=0, Q=Q_rated
and at the analytic zero-head endpoint.

Reference: standard parabolic pump-curve representation
$H = H_0 - kQ^2$ fitted through shutoff and the rated point; hydraulic
power $P=\rho gQH$ (Cengel & Cimbala, Turbomachinery). See Assumptions.md A13.
This is the pump's **parametric curve source** — the fallback for pumps
without their own datasheet curve. User-depicted curves are F14.

## F11. Positive-displacement pump — Implemented

Implemented in `js/equipment.js` (kind `pump-pd`). Fixed-flow
model (see Assumptions.md A14): a PD pump delivers (≈) its rated
flow and the system sets the pressure — the inverse of a centrifugal
curve. There is no local pressure rise to report:

```
Q_op = ratedFlowM3h                      [solve mode imposes this]
H_op = system head at Q_op               [reported as the operating head]
```

`ratedPressureRiseKpa` is the relief rating (informational only, not
enforced). Manual mode reports Δp_rise = null (excluded from totals);
shaft power is not computed for PD pumps (it needs the system-set
rise, which manual mode does not know locally).

## F12. Flow ratio (rating utilisation indicator) — Implemented

Implemented in `js/equipment.js` (rated kinds, pumps) — reported in the
inspector as "% of rated":

```
flowRatio = Q / Q_rated                 [-]
```

Interpretation thresholds (< 0.70 / > 1.30 flagged in prose only) are an
assumption aid, not a physical limit — see Assumptions.md A18.

## F14. User-depicted pump curve (piecewise-linear interpolation) — Implemented

Implemented in `js/equipment.js` (`cleanPumpCurvePoints`,
`sanitizePumpCurve`, `pumpCurveProblem`, `pumpCurveRange`, `pumpHeadAt`).
The user plots/types points $(Q_i, H_i)$ — canonical units m³/h and m,
stored per placed pump as `eng.pumpCurvePoints` — in the inspector curve
editor (chart + synced table); `eng.curveSource = 'points'` selects this
source instead of the parametric F10 fallback. Points are sorted by flow;
calculation requires ≥ 2 points with distinct flows, $Q_i \ge 0$,
$H_i \ge 0$ (partial point sets are preserved for editing but cannot be
evaluated). Between points, linear interpolation:

```
H(Q) = H_i + (H_{i+1} − H_i) · (Q − Q_i)/(Q_{i+1} − Q_i)    for Q_i ≤ Q ≤ Q_{i+1}
H(Q) = undefined    for Q outside [Q_1, Q_n]  (NO extrapolation)
```

Head is then used exactly as in F10 ($\Delta p = \rho g H$,
$P_{shaft} = Q\Delta p/\eta$ with the constant per-instance efficiency).
`flowRatio` (F12) is reported as `null` for depicted curves in v1: no
rated flow is defined by the points. Invalid/conflicting points (same
flow, two heads) fail explicitly via `pumpCurveProblem`.

Reference: piecewise-linear interpolation (standard numerical method);
the points themselves are user/manufacturer data — provenance (speed,
impeller trim) is the free-text `eng.curveLabel`, stored but unused in
v1 (Assumptions.md A25/A26). Datasheet-image digitising is stage v2.

## F15. Pump operating point (pump curve ∩ system curve) — Implemented (series/parallel extension in F16)

Implemented in `js/sim.js` `computeSystem` (`params.solveOperatingPoint`,
bisection search; manual stated flow remains the fallback). The system
head a single-circuit loop demands at flow $Q$ is the sum of all losses
already modelled (F4 pipes + F6–F9/F7 component losses) expressed as a
head; the operating point is where pump head equals system head:

```
H_sys(Q) = [ Σ_pipes Δp(Q) + Σ_loss-components Δp(Q) ] / (ρ·g)   [m]
R(Q)     = H_pump(Q) − H_sys(Q)      (H_pump from F10 or F14)
Solve R(Q_op) = 0  for Q_op in the pump curve range [Q_min, Q_max]
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| H_sys(Q) | System (required) head at flow Q | m of fluid |
| H_pump(Q) | Pump head at flow Q (curve source per pump) | m |
| R(Q) | Residual solved to zero | m |
| Q_op, H_op | Solved operating flow/head | m³/h, m |

Method: bisection on $R$ over the curve range (100 iterations max,
sign-comparison updates, stop at $|ΔQ| \le \max(10^{-15}, 10^{-12}Q)$ —
a relative stop, so micro-scale flows solve too, QA round), the upper bracket located by
doubling with step-back at the evaluable boundary (A42). Failure is explicit, never
extrapolated: $R(Q_{min}) < 0$ → operating point below the curve range;
$R(Q_{max}) > 0$ → beyond the curve range (depicted or parametric);
curve source `none`/invalid → stated reason. In all failure cases
simulator behaviour falls back to the manual stated flow and the reason
is shown. Scope: a single series path/cycle (any number of pumps in series)
or supported parallel section — see F16, which extends this entry.
Zero pumps reports unsupported explicitly.
Components whose loss is skipped at the trial flow (e.g. no adjacent
pipe velocity, Assumptions.md A21) are excluded from $H_{sys}$ and
warned. Validation: independent Python intersection for the
pump→chiller→globe→strainer test circuit — parametric Q=31.005 m³/h,
H=22.72 m; depicted points Q=30.939 m³/h, H=22.63 m (tests §7).

Reference: pump/system-curve operating point intersection (Cengel &
Cimbala, Turbomachinery); bisection root-finding (standard numerical
method — bracketed, guaranteed convergence for continuous $R$).

## F16. Series/parallel circuit topology — Implemented (supported patterns only)

Implemented in `js/sim.js` (`detectTopology`, `evaluatePath`,
`pathPumpDomain`, solvers inside `computeSystem`; exported
`detectTopology` for tests). The completed connections + placed elements
form an undirected element graph (junctions = elements of degree ≥ 3).
Supported patterns — everything else fails explicitly with a reason:

- **Series** (simple path or cycle, all degrees ≤ 2): one flow $Q$
  through every pipe/component. Pump heads add, losses add:
  $\sum_{pumps} H_i(Q) = H_{sys}(Q)$ (F15 with summed heads).
- **Parallel section / theta** (exactly two degree-3 junctions $S$
  suction / $D$ discharge joined by three disjoint paths: trunk + two
  branches). With junction head difference $H_b = H_D - H_S$ and total
  trunk flow $Q_{tot} = Q_1 + Q_2$:
  - *Trunk pumps* (pumps only in trunk, branches passive loads):
    $H_b = H_{pump,trunk}(Q_{tot}) - H_{loss,trunk}(Q_{tot})$ and
    $H_{loss,bi}(Q_i) = H_b$ per branch — nested bisection on $Q_{tot}$.
  - *Parallel pumps* (pumps only in branches, passive trunk):
    $H_{pump,bi}(Q_i) - H_{loss,bi}(Q_i) = H_{loss,trunk}(Q_{tot})$
    per branch with $Q_{tot} = Q_1 + Q_2$ — solved by bisection in the
    junction head $H_b$ over the branches' net-head intersection
    (QA round: probing $Q_{tot}$ from 0 evaluates branches at
    $H_b = 0$, outside depicted ranges whose root sits at larger
    trunk flows; the $H_b$ form finds every in-range root and
    extrapolates none).
  - *Manual mode*: stated $Q_{tot}$; passive branches split by equal
    loss head, parallel-pump branches by the branch-net equation above
    at $H_b = -H_{loss,trunk}(Q_{tot})$ — the pump-determined branch
    flows then generally do not sum to $Q_{tot}$ (A42, BF-03); the
    mismatch is warned, never silent.

Path loss/pump heads per path are evaluated exactly as F4/F6–F11 at the
path flow; PD pumps impose their rated flow and contribute NO head
term — the system sets their pressure (F11/A14; legacy manual-pattern
theta-topology evaluation excepted (theta = two junctions joined by
three internally disjoint paths, F16/F22; see bugs.md QA12-06); in the
nodal solver
a PD branch is a fixed-flow boundary). Pump direction is signed by the connection ports at the pump:
entering `suction` and leaving `discharge` is +, reversed is − (all
pumps in a group must agree; unnamed ports are assumed along path flow).
Reported equivalent heads are flow-weighted so they balance at the
operating point:
$H_{eq} = \sum_j Q_j\,\Delta p_j / (Q_{tot}\,\rho g)$ over pumps (resp.
losses) of the focus circuit, including branch junction-end losses
(F17) in the loss tally. Junction elements carry no *interior* path
loss, but branch streams charge junction-end losses (F17).

Reference: junction pressure/head equality + continuity at junctions
(Kirchhoff analogy for hydraulic networks); parallel-branch flow split
by equal branch head loss (standard network hydraulics, e.g. Crane
TP-410). Validation: independent Python — series 2 pumps
Q=39.151 m³/h; parallel loads Qtot=39.358 → 29.062/10.296 m³/h;
parallel pumps 28.888 m³/h each (tests §8).


## F17. Fitting losses — route bends, tee through-paths, junction ends — Implemented

Implemented in `js/sim.js` (`bendWeight`, bend minor-K in
`computeConnections`, `teeKForPorts`/`junctionK`, junction-end losses in
`evaluatePath`) and `js/equipment.js` (tee `runKFactor`). Three fitting
loss mechanisms, all of the F6 form $\Delta p = K\,\rho v^2/2$ at the
velocity of the pipe/stream concerned:

1. **Route bends.** Every direction change in a connection's derived
   route polyline (duplicate/collinear vertices removed) is weighted by
   turn angle: $w = \theta/90°$ (90° elbow $w=1$, 45° $w=0.5$). The pipe's
   $\Sigma K$ in F4 gains $K_{bend} \cdot w$ with $K_{bend}$ from the sim
   bar (Off 0 / Flanged 90° 0.3 / Threaded 90° 1.5; default flanged).
   A 90° bend in otherwise straight DN50 at 5 m³/h adds
   $0.3 \times 249.7 \approx 74.9$ Pa (validation, tests §9).
2. **Tee through-path.** An inline tee charges by the ports the flow
   uses: through the `branch` port $K = $ branch coefficient (default
   1.5), straight `in`→`out` $K = $ run coefficient (default 0.5) —
   per-instance editable (`kFactor` / `runKFactor`). Applies in series
   paths and in manual evaluation.
3. **Junction ends (parallel sections).** Each branch stream charges a
   junction-end loss at both junctions it touches, by the port it uses
   there (branch port vs run port, same coefficients as (2)), at branch
   velocity. Trunk ends charge nothing — the splitting/merging losses
   belong to the branch streams. Validation (tests §8, Python): with
   run K=0.5 at both ends (total 1.0/branch) the parallel-load operating
   point moves Qtot 39.358 → 39.070 m³/h.

Reference: resistance coefficients for 90° elbows (flanged ≈0.3,
threaded ≈1.5) and tee branch/run losses are the standard published
values (Crane TP-410; Cengel & Cimbala minor-loss tables). See
Assumptions.md A32/A33 for the modelling simplifications.

## F13. Legacy helpers (pre-existing `PID_CALC` seam) — Legacy helper

These predate the simulator and are **not** used by `js/sim.js`
(F1/F2 above supersede the velocity/Reynolds parts with identical math):

```
orificeDp:  Δp_kPa ≈ (Q/Cv)² / 36.13      (Q in m³/h — simplified liquid form)
```

Status: retained for compatibility (`js/calc.js`); the simulator uses F8
instead. Do not use F13 for new engineering work without re-deriving it
under §4 accountability.

## F18. Unit conversion (metric primary, imperial secondary) — Implemented (registry level)

Converted value via per-dimension base-unit factors:

```
converted = value × factor[from] / factor[to]
```

(factors to each dimension's base unit in `PID_DEPS.UNIT_FACTORS`,
`js/deps.js`; temperature is affine via Celsius: K = °C + 273.15,
°F = °C × 9/5 + 32). Exact defining constants: 1 in = 25.4 mm,
1 ft = 0.3048 m, 1 gal (US liquid) = 3.785411784 L, 1 lb =
0.45359237 kg; 1 psi = 6894.757 Pa (this repo's established constant,
cf. F8 and `js/equipment.js`); 1 hp = 745.6998715822702 W and
1 BTU/h = 1055.05585/3600 W (conventional exact watt equivalents). Rotational
speed is locked exactly: 1 rps = 2π rad/s and 1 rpm = 1/60 rps
(the 2π between cycle frequency and angular velocity is deliberate
and test-locked, not approximate).
Dimensionless: 1 (—) = 100%. Unknown units, cross-dimension requests,
non-finite/non-numeric values, and overflowing results fail
explicitly (no string coercion, no `Infinity` with `ok:true`).
Registry values stay stored in their declared unit; conversion is
on demand (`convert`, `getValueIn`). Temperature *differences*
convert without the affine offset via `convertDelta` (a 5 K
difference is a 5 °C difference and a 9 °F difference); absolute
temperatures use `convert`. The below-absolute-zero refusal covers
same-unit conversions too, tolerance-straddling inputs clamp onto
absolute zero (never negative K), and conversions retry in a scaled
arithmetic order when an intermediate would overflow/underflow a
finite true result (QA round, A43). Engineering modules may extend the
unit tables at runtime with `registerUnit(symbol, {system,
dimension, factorToBase})` (custom temperature units are refused —
affine conversion needs core support; reserved names such as
`__proto__`/`constructor`/`prototype` are refused for symbols and
dimension names alike, as are dimension names colliding with
`Object.prototype` members); the exported `UNITS` /
`UNIT_FACTORS` are frozen snapshots refreshed on registration.
See Assumptions.md A34/A35.

Implementation: `js/deps.js` (`convert`, `convertDelta`,
`registerUnit`, `UNIT_FACTORS`).



## F19. Whole-system completeness — Implemented (logic check, no numeric model)

`EQUIP.systemIssues(elements, connections)` (js/equipment.js),
surfaced live in the sim readout warnings and the status bar.
Rules (see Assumptions.md A40 for applicability): connected
water-cooled chiller + no cooling tower in drawing → error;
connected AHU/FCU/ACU coils + no chiller → error; connected
cooling tower + no chiller → warning; connected chiller + no
pump → warning. Connection presence = referenced by any
connection (fromEl/toEl). No flows, duties, or capacities are
computed here.

Implementation: `js/equipment.js` (`systemIssues`), merged into
`PID_SIM.computeSystem` warnings (js/sim.js). QA45: `computeSystem`
also returns `blockingIssues` (the error-level subset) on both ok
return paths, and the app readout leads with a blocking notice +
provisional-hydraulics label — completeness stays advisory for
validity (presence logic cannot judge a partial-scope drawing),
but it can no longer trail solved-looking figures (§133 P58-05).



## F20. Glycol-water properties — Melinder fallback backend (Batch H)

`PID_FLUIDS.properties(fluidId, state)` serves ethylene/propylene glycol
mixtures from the Melinder (2010) bivariate polynomial correlations
(density, cp; viscosity as exp-poly; concentration-only freeze row),
evaluated at (T − Tbase, xMass − xbase) with ×100^j rescaling — identical
math to CoolProp's INCOMP backend, validated against CoolProp-published
values. State concentration is a VOLUME fraction (0–0.6); mass fraction
follows from pure densities at 20 °C (EG 1113.2, PG 1036.2, water
998.2 kg/m³). Guards: −50–100 °C, ≤60 mass%, and T ≥ freeze point of the
mixture — violations return honest `{ok:false}` errors. Backends are
rank-ordered; 'tables' (rank 100) is FALLBACK. Phase 5 CoolProp (rank 0)
becomes primary for all fluids; result `backend`/`source` fields record
provenance. See Assumptions.md A8.

Implementation: `js/fluids.js` (`tableLookup`, `registerBackend`),
concentration pass-through in `js/sim.js` (`params.glycolVolPct`).

*Phase 5 slice 1 update (2027-01-01, A49 addendum, §80 locks):* the
rank-0 `coolprop` backend is primary (`js/coolprop.js` +
`js/coolprop.wasm`, lazy/prefetch load, tables unchanged as fallback).
Water evaluates at stated `pressurePa` (default 101325 Pa) with a
saturation guard — above Tsat(P) the call returns an honest
`{ok:false}` instead of HEOS vapor properties masquerading as liquid;
within 0.5 K of Tsat the liquid table answers. The table fallback
applies the SAME guard via the NIST low-range Antoine equation
(QA round 3): log10(P[mmHg]) = 8.07131 − 1730.63 / (233.426 + T[°C]),
inverted for Tsat over −10…100 °C, same 0.5 K deadband — so fallback
and CoolProp verdicts agree (errors <0.1 K vs probed HEOS saturation
points, §86 locks). Compressed-liquid
water beyond the table range (e.g. 120 °C at 5 bar: ρ ≈ 943.3 kg/m³)
is computable. Glycols try CoolProp INCOMP (`MEG`/`PG` at the same
volume→mass converted fraction) and fall through to the correlations
above when the loaded build lacks INCOMP (currently vendored npm
glue). `pressurePa` is threaded `js/sim.js`
(`params.pressurePa`, strict-numeric like `glycolVolPct`); the app
Pressure/Elevation fields landed in slice 2b (see F21). Room-air
psychrometrics are exposed
as `PID_FLUIDS.airProperties` over vendored PsychroLib (SI,
pressure-explicit). Provenance: `THIRD_PARTY_NOTICES.md`.

*Slice 2a update (2027-01-01, §81 locks):* `PID_FLUIDS.state(fluidId,
input)` exposes the full CoolProp AbstractState — exactly one of
{temperatureC → PT, enthalpyJkg → HmassP, entropyJkgK → PSmass,
quality → PQ} beside pressure (default 101325 Pa) — returning
T, P, ρ, h, s, cp, cv, μ, k, Pr, quality, phase label (Q-based;
single-phase side vs Tsat(P)), molar mass, acentric factor, and
critical T/P. No table fallback (honest failure until loaded);
glycol states ride INCOMP and fail honestly on the current build.
Derivative outputs are not exposed: this glue's
`first/second_partial_deriv` embind marshalling throws (probed).
`airProperties` gained `coolpropCrossCheck` (HAPropsSI humidity
ratio + enthalpy; ≈0.5% from PsychroLib at the probed state),
null when CoolProp is unavailable — PsychroLib remains primary.

*Slice 4 update (2027-01-01, §88 locks P13-01…P13-06):* fifteen
refrigerants are registered HEOS fluids (`coolpropName`: pures
R12, R22, R32, R134a, R152a, R290, R600a, R717, R1234yf,
R1234ze(E), R1233zd(E); pseudo-pure blends R404A, R407C, R410A,
R507A), each probe-verified at compressed-liquid states against
the vendored build. The saturation guard above applies to every
registered HEOS fluid (for blends, Q=0 is the bubble point, so
the glide span rejects as boiling for liquid calls). Fluids
absent from the JS wrapper subset (R744/CO2, R1336mzz(Z), R407F,
R422D, R438A, R448A, R449A, R450A, R452A, R513A) are deliberately
unregistered. Refrigerants have no table fallback: CoolProp-only,
honest failure otherwise. *QA5 addendum (2027-01-01, §89
P14-01…P14-03):* when Tsat(P) is unavailable (probed: R410A/
R407C at ≤15 kPa return `Infinity` for the Q=0 solve) the guard
decides by CoolProp's Phase index (0 liquid, 1 supercritical,
2 gas above Tc, 5 vapor), cross-checked by Psat(T) — only a
verified liquid root is served; `state()` uses the same index
for gas/supercritical classification. The refrigerant ±0.5 K
deadband errors explicitly as near-saturation (no table exists
to defer to). *QA6 addendum (2027-01-01, §90 P15-01…P15-04):* the
Phase index is CoolProp's full enum — 0 liquid, 1
supercritical, 2 supercritical-gas, 3 supercritical-liquid
(dense, liquid-like; probed ρ 955–1376 kg/m³), 4 critical
point, 5 gas, 6 two-phase, 7 unknown, 8 not imposed. Liquid
calls accept 0 and 3 only; `state()` labels every kind via the
shared `phaseKind()` map. The Psat(T) fallback rejects at
P ≤ Psat. Every fluid definition also carries an HVAC
`warning` (flammability/toxicity/regulatory/model limits)
surfaced under the Fluid select (P15-05/P15-06). *QA7 addendum
(2027-01-01, §92 P17-01…P17-04):* the Psat fallback wording is
"at or below its saturation pressure" (P ≤ Psat(T) ⇔
T ≥ Tsat(P): boiling side). `state()` at the critical point
(|ΔT| ≤ 1 K, |ΔP| ≤ 1 % of Pc) labels `critical-point` and
nulls cp/cv/μ/k/Pr — the EOS derivatives there are artifacts
(probed: cp = −698 394 J/kg·K). The water table fallback
refuses P < 611.657 Pa (triple point; below it is the
sublimation region, no liquid).

## F21. Site pressure from elevation — ISA barometric formula (Phase 5 slice 2b)

Absolute pressure at site elevation h (ISA standard atmosphere,
troposphere):

    P(h) = 101325 · (1 − 2.25577×10⁻⁵ · h)^5.25588     [Pa, h in m]

Inverse: h(P) = (1 − (P/101325)^(1/5.25588)) / 2.25577×10⁻⁵.
Defined for −500 ≤ h ≤ 11000 m; outside, `{ok:false}` (no
extrapolation). Reference values (published ISA table, locked §82):
0 m = 101325.0 Pa · 1000 m = 89874.6 Pa · 1500 m = 84556.0 Pa
(Baguio-class altitude) · 2000 m = 79495.2 Pa · 3000 m = 70108.5 Pa.

App doctrine (owner decision 2027-01-01 — direct pressure is the
default mode): canonical scenario `pressureKpa` (seed 101.325,
constraints 10–2000 kPa — raised from the slice-2b 110 kPa cap in QA
round 3, P10-05: it is the LOOP pressure the saturation guard
consumes, not the ISA ambient band, and elevation mirrors only
inside ≈22.6–107.5 kPa) is the truth the sim consumes (×1000 →
`pressurePa`); `siteElevationM` (seed 0, −500–11000 m) is a mirror
kept consistent by widget listeners via
`PID_FLUIDS.pressurePaFromElevation` / `elevationFromPressurePa`
(editing either field recomputes the other; out-of-range mirror
conversions leave the stored mirror untouched). Display conversion
is slice-4 machinery (kPa↔psi, m↔ft). Empty/garbage widget text is
absent (strict parse), never 0.

Implementation: `js/fluids.js` (`pressurePaFromElevation`,
`elevationFromPressurePa`), widgets/listeners/assembly in
`js/app.js` (`effectivePressurePa`), markup in `index.html`
(`sim-pressure`, `sim-elevation`). See A49 slice-2b addendum.

---

## F22. Nodal network solver (`computeNetwork`, Stage C1b) — Implemented

Per circuit, unknowns are junction heads $H$ [Pa] (one datum junction
pinned $H=0$ per pressure-zone island). KCL residuals
$r_j = \sum_b s_{jb}\,Q_b(H) - inj_j = 0$ [m³/h], where each branch
flow inverts the signed branch law
$\mathrm{dropPa}(Q) = \mathrm{sgn}(Q)\,(\mathrm{pipeLoss}(Q) +
\mathrm{compLoss}(Q)) - \mathrm{pumpRisePa}(Q)$ [Pa]
(pipe loss: Darcy–Weisbach F3/F4 over precomputed branch statics;
component loss: F6–F9 at $|Q|$; pump rise: F10/F14 signed by port
traversal) subject to $\mathrm{dropPa}(Q_b) = H_{from} - H_{to}$.
Inversion: geometric ladder (×4) seeded from the last accepted
iterate, Illinois false-position on a finite sign-changing bracket,
inward domain-edge walk when a pump curve exhausts (a `null` head is
unevaluable — F14 no-extrapolation). Jacobian: analytic assembly via
$dQ_b/dH = 1/(d\mathrm{dropPa}/dQ)$ with the derivative by central
difference in flow space; damped Newton with L∞ backtracking line
search (≤30 halvings, ≤100 iterations), tolerance
$\max|r| \le 10^{-10}\,\max(1, \mathrm{scaleHint})$ m³/h.
Warm start: spanning-tree KCL leaf-elimination flow assignment plus
tree head walk, with multi-start Newton retries (domain-clamped,
pump-seeded, flat) and a bracketed bisection-secant fallback for
single-unknown circuits if the first residual is unevaluable or
Newton stalls (QA48). The pinned datum is canonical — the lowest
junction uid in each island (QA56) — so reported junction heads are
invariant to element input ordering, and the single-unknown bracket
search refines only finite↔unevaluable scan edges (binary search on
the evaluability boundary) when a root hides in a boundary sliver. PD pumps (F11/A14) are fixed-flow branches ($Q$ pinned
at rated flow, $dQ/dH=0$) splitting the circuit into pressure-zone
islands with independent datums; the island injection balance against
the PD cut flow is checked explicitly, and interior heads across a
sole-bridge PD branch are left unreported (no common datum).
Interior `heads[uid]` is the head at the element's downstream
(flow-exit) face — for a pump in its solved flow direction, its
discharge face — independent of branch traversal orientation
(QA47); branch inversion anchors at each branch's evaluable
pump domain, so depicted curves with minQ > 0 solve nodally.
The same domain clamping seeds every warm-start walk (QA48) —
depicted branches solve even when $dH=0$ lies outside their
evaluable range (short pipes, parallel/series depicted pumps);
genuinely infeasible curve ranges refuse as non-convergence,
never as a false no-head-at-zero. In a pump-less-junction pure
ring the pinned datum element likewise stores its downstream
face (QA48), so the guarantee is unconditional.
Terminology: *theta* topology = two junctions joined by three
internally disjoint paths (the legacy manual pattern solver, F16) —
a graph term, not a typo. Explicit refusals (`ok:false`, never
partial numbers): branch-law evaluation budget of 600000 evaluations
exceeded (named budget error), non-convergence in 100 iterations, or
an unevaluable branch law (branch and reason named). Heads are Pa
internally (density from the stated fluid/temperature/concentration
via F20); flows m³/h; display conversion is UI-only (F18).

Stage C2 multi-circuit: `params.circuits[i]` (component order)
overrides fluid/boundary per circuit (fluidId, temperatureC,
glycolVolPct, pressurePa, flowM3h, roughnessMm, minorK, bendK,
defaultDiameterMm); geometry scale stays drawing-global. Results
carry `circuitSummaries` (per-circuit pumps, flows, fluid, boundary
kind). `computeSystem` routes multi-circuit drawings to the nodal
solver in both modes (D1/D2); single-circuit drawings without
stated `params.circuits` remain bit-identical legacy (D5), while
stated overrides solve nodally in both modes (C3 — the D5 shim
warning is retired; unstated single-circuit results are unchanged).
QA38: only *applicable* overrides (in-range index, plain-object
entry with an effective key) trigger nodal routing — no-op entries
(`{0: undefined}`, `{99: {}}`, malformed-only) stay legacy and warn
identically to `computeNetwork`; the single-circuit headline
`pipe.flowM3h` is the solved flow. QA43: the nodal branch law now
charges single-port tee K (F17) at every branch end terminated by
a tee element (per-leg fitting loss), with tee reporting summing
the applied end charges — `computeNetwork` theta matches an
independent Python golden (§132); the legacy pattern solvers'
trunk-end exemption (F17/A33) remains a pattern convention, so
nodal theta (38.39 m³/h) deliberately differs from legacy theta
(39.07 m³/h) while unstated single-circuit results stay
bit-identical. QA45: the per-leg branch-end convention generalizes
from tees to any non-pump junction-end equipment (component loss
at the branch flow per incident end, reporting sums the applied
charges — injection-node chiller/HX no longer vanish from the
law); an unstated pump-less closed ring routes nodally (named
injection-pair split, Python golden §133) instead of legacy
uniform circulation with no head element. QA46 correction (Ultra
QA HIGH-1): per-leg charging applies ONLY to tees — non-tee
junction-end equipment reverts to the C1b deferral (excluded from
laws/totals with named warnings), since a 2-port whole-device
drop cannot be charged per incident leg without mis-scaling;
the head walk drops junction-end legs per-leg (§134).
Reported pump rises/powers in
`computeNetwork` use each circuit's own density (QA26).
`circuitSummaries` carry per-circuit totals (`pipeDpPa`,
`componentDpPa`, `pumpRisePa`, `netPa`, `headM`, `systemHeadM`,
`shaftPowerKw`); the PD relief/back-driven judgement (QA12/QA20/
QA21) runs on every single-loop circuit, not only single-circuit
drawings — judged in the flow direction (losses − loop-sign ×
traversal-signed internal centrifugal rise; the REPORTED
`pumpRisePa` is the flow-direction net rise on single loops and
the unsigned gross sum off-loop, QA52), orientation-independent.
Invalid drawing-global fluid/K values defer when
`params.circuits` is stated (per-circuit refusals name the
circuit); a stated per-circuit `pressurePa` must be finite > 0
and unrecognized override keys warn (QA32).

C3 (QA37): `circuitSummaries` also expose the named boundary
nodes (`boundaryNodes` — pump nodes for pump-circulation circuits,
injection nodes for stated-flow/imposed ones; the Stage D
coupling-port stub, no duty math) and a pump-less stated-flow
`flowM3h` readout; the sim bar edits per-circuit values through a
Loop picker (registry props `circuit.<i>.<key>`).

Implementation: `js/sim.js` (`computeNetwork`, `netBranchLaw`,
`netSolveBranchFlow`, `netIllinois`, `netBranchDeriv`); D5 shim
routing in `computeSystem`; locks §97–§127 in `tests/test-logic.js`.

## F23. Room design conditions and cooling-load engine (`PID_THERMAL.roomLoads`, Stage D1, revised QA58) — Implemented

Pure engine in `js/thermal.js`; every moist-air quantity comes from
`PID_FLUIDS.airProperties` (PsychroLib basis, F21/A49). Gains and loads
are positive when heat enters the space (cooling demand).

**Separation (QA58, Research §1):** three load sets are reported, never
merged:

- **Space load** — internal sensible/latent gains $Q_{s,int}$,
  $Q_{l,int}$ [W]. This is what the supply air must remove.
- **Ventilation load** — outdoor air treated at the AHU coil (not a
  direct space load).
- **Coil load** — space + ventilation, the AHU/coil duty basis.

Room state (design, RH stored per S2): $T_r$, $\varphi_r$, $P$ (ISA
site pressure when stated, else 101 325 Pa; an outdoor-air pressure that
differs from $P$ is refused). Outdoor air: $T_o$, $\varphi_o$, volume flow
$\dot V_o$ [m³/h] at the OA state.

Ideal-gas moist-air density from the humidity ratio $W$ (vapour partial
pressure recovered exactly as $p_v = WP/(0.621945+W)$):

$$\rho = \frac{P-p_v}{R_{da}T} + \frac{p_v}{R_v T},\qquad R_{da}=287.042,\;R_v=461.495\ \mathrm{J/(kg\,K)}$$

Humid specific heat per kg dry air (ASHRAE humid form):
$c_{p,h} = 1006 + 1860\,W$ [J/(kg$_{da}$·K)].

Ventilation (coil) load from the outdoor-air dry-air mass flow:

$$\dot m_{da,o} = \frac{\dot V_o}{3600}\cdot\frac{\rho_o}{1+W_o},\qquad
Q_{vent,t} = \dot m_{da,o}\,(h_o - h_r),\qquad
Q_{vent,s} = \dot m_{da,o}\,c_{p,h,r}\,(T_o - T_r),\qquad
Q_{vent,l} = Q_{vent,t} - Q_{vent,s}$$

Coil load: $Q_{coil,x} = Q_{space,x} + Q_{vent,x}$ for $x\in\{s,l,t\}$.

Space ratio and supply sizing use the **space** load only:

$$\mathrm{SHR}_{space} = \frac{Q_{s,int}}{Q_{s,int}+Q_{l,int}}\quad(\text{null if } Q_{s,int}+Q_{l,int}\le 0),\qquad
\mathrm{SHR}_{coil} = \frac{Q_{coil,s}}{Q_{coil,t}}$$

$$\dot m_{da} = \frac{Q_{s,int}}{c_{p,h,r}\,(T_r - T_{supply})},\qquad
\dot V_{supply} = \dot m_{da}\,\frac{1+W_r}{\rho_r}\cdot 3600\ \ [\mathrm{m^3/h}]$$

(room-state basis, Research §1; see A52 for the supply-state difference).
Defined only for $T_r > T_{supply}$ and $Q_{s,int} > 0$; otherwise null with a named reason.

**Over-ventilation check (QA59).** The outdoor-air dry-air mass flow must
not exceed the supply dry-air mass flow, $\dot m_{da,o} \le \dot m_{da}$
(otherwise the return-air flow $\dot m_{da,ret} = \dot m_{da} - \dot m_{da,o}$
is negative). This is a separate infeasibility flag; the enthalpy identity
alone does not catch it. The comparison carries a relative rounding
tolerance of 1e-9 (`MASS_TOL`), so the exact 100 %-outdoor-air boundary
is not flagged.

**Supply feasibility (QA58).** The supply state is set by an enthalpy
balance over the space, $h_s = h_r - (Q_{s,int}+Q_{l,int})/\dot m_{da}$,
and the implied supply humidity ratio at $T_{supply}$ is
$W_s = (h_s/1000 - 1.006\,T_{supply})/(2501 + 1.86\,T_{supply})$ [kg/kg].
The case is **infeasible** (flag + named warning) if $W_s < 0$,
$W_s > W_{sat}(T_{supply}, P)$, or the over-ventilation check above fails.
If the supply state cannot be evaluated, the saturation check is not run
and a named warning says so (feasible: null). The over-ventilation and
negative-W checks still run, since they do not depend on the saturation
state; any active violation sets feasible: false. Infeasible results keep their numbers
with `feasible: false`; they are never presented as deliverable.

**Goldens (independent, Python from the published ASHRAE 2017 Ch.1
Hyland–Wexler / W / h equations, not the JS code):** room 24 °C / 50 %,
space gains $Q_s=5000$ W, $Q_l=1000$ W, OA 35 °C / 40 % at 500 m³/h,
supply 13 °C. Sea level: space $Q_t=6000$ W, SHR 0.8333; ventilation
$Q_t=3680.512$ W; coil $Q_t=9680.512$ W, coil SHR 0.6974;
$\dot V_{supply}=1366.24$ m³/h; implied $W_s=8.407$ g/kg vs
$W_{sat}=9.332$ g/kg (feasible). At 89 875 Pa (1000 m ISA):
$\dot V_{supply}=1539.87$ m³/h, $W_s=9.610$ g/kg vs $W_{sat}=10.541$ g/kg.
PsychroLib-basis values locked to 1e-6 relative (§145 P70-01…03); agreement
with an ASHRAE-with-enhancement-factor reference within 0.5 % (P70-04, A52).

**Refusals (explicit, never a number):** missing sections; throwing
input getters; non-finite gains; negative or non-finite ventilation flow;
non-finite supply temperature; out-of-envelope RH or pressure (via
`airProperties`); outdoor-air pressure ≠ site pressure.
Zero ventilation is valid and warned. Colder/drier outdoor air yields a
signed negative ventilation load (not clipped). SHR outside [0, 1] is
reported with a warning, not silently used.

Not in F23 (later Stage D slices): coil duty model (D2), chiller (D3),
tower (D4), room/port UI (D5).

Implementation: `js/thermal.js` (`roomLoads`, `airDensityAndCp`);
locks §145 in `tests/test-logic.js`.

---

## F24. Cooling coil, dry and wet regimes (`PID_THERMAL.coilDry`, Stage D2a/D2b) — Implemented

Air side mass flow from the entering volume flow at the entering state:
$\dot m_a = \dot V_a/3600\cdot\rho_a/(1+W_a)$, humid heat capacity
$C_a = \dot m_a\,c_{p,h}$ (F23 basis, $c_{p,h} = 1006 + 1860\,W$). Water side:
$C_w = \dot m_w\,c_{p,w}$ (caller-supplied fluid properties).

$$C_{min}=\min(C_a,C_w),\quad C_{max}=\max(C_a,C_w),\quad C_r=\frac{C_{min}}{C_{max}},\quad NTU=\frac{UA}{C_{min}}$$

**Regime.** Dry if RH = 0 or the water inlet is at or above the entering-air
dew point; wet (condensing) if the water inlet is below it (A53b).

**Dry regime (A53a): cross-flow, one fluid mixed.** Water is mixed in the
tubes and the air is unmixed (standard finned-coil arrangement). With
$x = 1-e^{-NTU}$:

$$\varepsilon = \begin{cases}\dfrac{1-e^{-C_r x}}{C_r} & C_w > C_a \;(\text{water } C_{max}\text{, mixed})\\[2ex] 1-\exp\!\left[-\dfrac{1}{C_r}\left(1-e^{-C_r NTU}\right)\right] & C_w \le C_a \;(\text{water } C_{min}\text{, mixed})\end{cases}$$

($\varepsilon = x$ when $C_r = 0$.) Evaluated with `expm1`, so it has no
cancellation as $C_r\to 0$ or $C_r\to 1$. Sensible duty $Q=\varepsilon C_{min}(T_{a,in}-T_{w,in})$.
Outlets $T_{a,out}=T_{a,in}-Q/C_a$, $T_{w,out}=T_{w,in}+Q/C_w$. The humidity
ratio is unchanged (no condensation).

**Wet regime (A53b): enthalpy-potential contact-factor model.** The coil
surface is taken as saturated at the water inlet (apparatus dew point, ADP).
With $NTU_a = UA/C_a$ (Lewis factor 1):

$$\varepsilon_h = 1-e^{-NTU_a},\quad Q = \dot m_a\,\varepsilon_h\,(h_{a,in}-h_{sat}(T_{w,in})),\quad BF = e^{-NTU_a}$$

Outlet air is the mix of entering air and ADP:
$W_{a,out} = BF\,W_{a,in} + (1-BF)\,W_{sat}(T_{w,in})$,
$h_{a,out} = h_{a,in} - Q/\dot m_a$, and $T_{a,out}$ follows from
$h=1006\,T+W(2501000+1860\,T)$. Water outlet $T_{w,out}=T_{w,in}+Q/C_w$.
Condensate $\dot m_c = \dot m_a(W_{a,in}-W_{a,out})$. Sensible duty
$Q_s = \dot m_a\,(1006+1860\,\bar W)(T_{a,in}-T_{a,out})$ with $\bar W$ the mean
humidity ratio; latent duty $Q_l = Q - Q_s$. The split is approximate.

**Golden (independent, Python, ASHRAE forms, f = 1 PsychroLib basis).** Entering air 26 °C at
50 % RH, 2000 m³/h; UA 1500 W/K; water 1.0 kg/s, cp 4190 J/(kg·K).
- Dry (water 16 °C): $C_a = 661.13$ W/K, $C_r = 0.15779$, NTU = 2.26884,
  ε = 0.836038, Q = 5527.30 W, air out 17.6396 °C, water out 17.3192 °C,
  dew point 14.781 °C (§146 P71-01).
- Wet (water 7 °C): Q = 17487.67 W (sensible 11213.91 W, latent 6273.76 W),
  condensate 2.476 g/s, air out 8.979 °C, water out 11.174 °C (§146 P71-18).

Energy balance residual reported and < 1e-6 W in both regimes (P71-02, P71-18).

**Water freeze gate (A53c).** Water inlet at or below the freeze point is refused.
The freeze point is `water.freezePointC` when given, otherwise 0 °C (plain water).
Glycol or brine passes its own freeze point (P71-20, P71-21).

**Refusals:** missing air/water; throwing getters; non-positive air flow,
water flow or water cp; non-finite water temperature, freeze point or UA;
water at or below −273.15 °C; water at or below its freeze point; non-positive
UA; invalid air RH; water inlet not below entering air (no driving force);
RH > 0 with no dew point (regime cannot be confirmed); wet case with no
enthalpy driving force; negative condensate; water outlet above entering air;
any non-finite capacity rate, NTU, ε, duty, outlet or energy term.

Not in F24 (later slices): cross-flow with both fluids unmixed, glycol property
tables on the water side, coil rating and selection, and room/port UI (D5).

Implementation: `js/thermal.js` (`coilDry`); locks §146 P71-01…21 in `tests/test-logic.js`.
---

*Update rule: any change to calculation code must add/revise the matching
F-entry here (and the matching A-entry in `Assumptions.md`) in the same
commit. See `AGENTS.md` §4.*

---

## F25. Pipe inner-diameter basis (`PID_PIPE_SCHEDULE.innerDiameterMm`, Stage P-schedule) — Implemented

The solver's diameter is the nominal DN number unless a schedule basis is
selected. Default: nominal DN (unchanged results).

For a selected schedule $s\in\{40, 80\}$ and a DN with a table row:

$$D_i = \left(OD - 2\,t_s\right)\times 25.4\ \text{mm}$$

with $OD$ and $t_s$ in inches from ASME B36.10M (table in `js/pipe-schedule.js`).
Golden values (independent Python, same arithmetic): DN50 → 52.50 / 49.25 mm;
DN100 → 102.26 / 97.18 mm; DN300 → 303.23 / 288.90 mm (Sch 40 / 80). Locked in
§149 P74-01…P74-06.

A DN with no table row, or an untagged pipe, falls back to the nominal basis
and the app reports which pipes fell back (A55).

Implementation: `js/pipe-schedule.js`; `js/sim.js` uses `innerDiameterMm` when
present; `js/app.js` passes it from the **Pipe ID basis** selector.

