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
Re = 10⁵). Turbulent/transitional correlation — see Assumptions.md A20.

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
| ΣK | Sum of minor-loss coefficients along the segment | — (sim UI uses 0; component losses are F6–F9) |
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
catalogues. See Assumptions.md A11.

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

Implemented in `js/equipment.js` (kind `orifice`). Loss coefficient of a
sharp-edged orifice plate from the diameter ratio, then F6:

```
K = (1 − β⁴) / (Cd² · β⁴),   β = d/D,   Cd = 0.61
Δp = K · ρ·v²/2
```

| Symbol | Meaning | Unit |
| --- | --- | --- |
| β | Orifice-to-pipe diameter ratio (per-instance property `betaRatio`) | — |
| Cd | Discharge coefficient (assumed constant, see Assumptions.md A16) | — |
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

Reference: standard parabolic pump-curve representation
$H = H_0 - kQ^2$ fitted through shutoff and the rated point; hydraulic
power $P=\rho gQH$ (Cengel & Cimbala, Turbomachinery). See Assumptions.md A13.

## F11. Positive-displacement pump — Implemented

Implemented in `js/equipment.js` (kind `pump-pd`). Ideal-PD assumption
(constant pressure rise, see Assumptions.md A14):

```
Δp_rise = ratedPressureRiseKpa · 1000   [Pa]
H = Δp_rise / (ρ·g)                     [m, reported]
P_shaft = Q · Δp_rise / η               [W, Q in m³/s]
```

## F12. Flow ratio (rating utilisation indicator) — Implemented

Implemented in `js/equipment.js` (rated kinds, pumps) — reported in the
inspector as "% of rated":

```
flowRatio = Q / Q_rated                 [-]
```

Interpretation thresholds (< 0.70 / > 1.30 flagged in prose only) are an
assumption aid, not a physical limit — see Assumptions.md A18.

## F13. Legacy helpers (pre-existing `PID_CALC` seam) — Legacy helper

These predate the simulator and are **not** used by `js/sim.js`
(F1/F2 above supersede the velocity/Reynolds parts with identical math):

```
orificeDp:  Δp_kPa ≈ (Q/Cv)² / 36.13      (Q in m³/h — simplified liquid form)
```

Status: retained for compatibility (`js/calc.js`); the simulator uses F8
instead. Do not use F13 for new engineering work without re-deriving it
under §4 accountability.

---

*Update rule: any change to calculation code must add/revise the matching
F-entry here (and the matching A-entry in `Assumptions.md`) in the same
commit. See `AGENTS.md` §4.*
