# Research.md — User-input / Affected / Constant property map

Single register of **every engineering property in the HVAC chain** —
Room → FCU → AHU → VAV → Chiller → Pumps → Cooling Tower → pipes/valves —
classified into the three categories that decide what must recalculate
when something changes:

| Category | Meaning |
| --- | --- |
| **User Input** | Set by the user/designer: scenario settings, per-instance engineering data, drawing topology, design conditions, setpoints. The independent variables. |
| **Affected** | Calculated from inputs. If any upstream property changes, an Affected property **must** recalculate — otherwise it is *stale* (see §10). |
| **Constant** | Fixed in code/physics: physical constants, correlation coefficients, conversion factors, property-table data. Never recalculated, never user-edited (defaults that *ship* pre-filled but are editable count as User Input, not Constant). |

Status tags: ✅ implemented and affecting calculations today ·
💾 stored on the element but currently affects nothing (stale-risk
until wired) · 🔭 proposed for the thermal stage, not in the app yet.
Formula references are to [Formula.md](Formula.md) (F#); assumptions to
[Assumptions.md](Assumptions.md) (A#); code to the `js/` modules. When a
🔭 property is implemented, its F/A entries and an anti-stale regression
test (change upstream input → downstream must move) are required in the
same commit — see §11.

Why this file exists: changing a room design condition must propagate
Room → terminals/coils → CHW temps/flows → chiller load → condenser →
tower. Today only the **hydraulic** chain propagates (§9); most thermal
properties are 💾/🔭, which is precisely where silent staleness would
hide. This register is the contract the future recalculation engine
(direct dependencies, §11) will be built against.

---

## 0. How properties propagate (the chain)

**Thermal chain (future, 🔭):**
Room design + loads + outdoor air → zone cooling load →
terminal/coil load (FCU/AHU/VAV) → waterside ΔT at coil flow →
CHWR returning to chiller → chiller evaporator load →
condenser heat (load + compressor) → tower duty at wet bulb.

**Hydraulic chain (✅ today):**
Pump curve (parametric/depicted) ∩ system resistance (pipes + bends +
components) → flows (series/branch) → velocities → component Δp →
pump head/power. (F15/F16.)

**Control chain (future, 🔭):** zone temperature error →
VAV damper/airflow (Affected, not a direct input) → AHU fan/coil
response. Setpoints/limits are User Inputs; damper position and
delivered airflow are Affected.

---

## 1. Room design conditions — 🔭 nothing in the app yet

No room element, symbol, or data type exists today. Typical cooling
design basis in standards practice: indoor ≈24 °C dry-bulb, RH ≤ ~50–65%
([ASHRAE Handbook Ch. 17](https://handbook.ashrae.org/Handbooks/F21/SI/F21_Ch17/F21_Ch17_si.aspx));
the register stores the *user's chosen* values, not these defaults.

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Room design dry-bulb T (°C) | User Input (design) | ✅ engine (D1) | — (design choice/code) | The temperature the space is held at; drives envelope ΔT, SHR, supply-air ΔT |
| Room humidity (RH % *or* humidity ratio W — store one) | User Input (design) | ✅ engine (D1) | — (design choice) | The other humidity parameter is Affected via psychrometrics (PsychroLib, §12); never store both as independent inputs |
| Internal sensible load (kW) | User Input (design) | ✅ engine (D1) | occupancy, lights, equipment, envelope/solar (sub-inputs, future) | Heat that raises temperature; sum of component gains |
| Internal latent load (kW) | User Input (design) | ✅ engine (D1) | occupancy moisture, processes | Moisture to be condensed at coils; drives dehumidification |
| Outdoor-air design state (DB/WB °C) | User Input (design) | ✅ engine (D1) | climate data (ASHRAE climatic design conditions) | Ventilation + infiltration load driver; wet bulb is the tower's driver too (§7) |
| Ventilation airflow (m³/h) | User Input (design) | ✅ engine (D1) | occupancy/area, code minimums | Enters at AHU; a coil/system load, not a direct room load |
| Total room cooling load (kW) | **Affected** | ✅ engine (D1) | sensible + latent loads, ventilation state | Rate heat must be removed to hold design conditions ([ASHRAE Ch. 17](https://handbook.ashrae.org/Handbooks/F21/SI/F21_Ch17/F21_Ch17_si.aspx)) |
| Sensible/latent split, SHR (–) | **Affected** | ✅ engine (D1) | sensible, latent loads | SHR = Q_s/Q_t; equipment must be selected to match it |
| Required supply airflow (m³/h) | **Affected** | ✅ engine (D1) | Q_s, room T, supply-air T | ≈ Q_s/(ρ·cp·ΔT); sizes FCU/AHU/VAV airflows downstream |

**Status (Stage D1, F23/A52):** the room engine (`js/thermal.js`) computes
the load chain from these inputs. Not yet wired to the app UI or to the
coil/chiller/tower (D2–D5), so room edits still reach nothing downstream
in the app — the register §10 row stays open until D5.

## 2. FCU — Fan Coil Unit (in the room)

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Rated cooling capacity (kW) | User Input (instance) | 💾 default 5 | — (selection) | Nameplate class value; **affects nothing today** |
| Rated water flow (m³/h) | User Input (instance) | ✅ default 0.9 | — | Denominator of the coil Δp scaling (F7) |
| Coil rated Δp (kPa) | User Input (instance) | ✅ default 30 | — | Δp at rated flow; live Δp = Δp_rated·(Q/Q_rated)² (F7) |
| Rated airflow (m³/h) | User Input (instance) | 💾 default 600 | — | **Affects nothing today** |
| Entering water temperature (°C) | **Affected** (from chiller CHWS port) | 🔭 | chiller supply setpoint, circuit | The coil's cold source; proposed port property (§5) |
| Entering air state (T, W) | **Affected** (room state) | 🔭 | room design/actual state (§1) | Return air the coil sees |
| Coil load delivered (kW) | **Affected** | 🔭 | UA/LMTD or NTU-effectiveness, flows, entering states | Q = U·A·LMTD ([EnergyPlus coils](https://bigladdersoftware.com/epx/docs/23-2/engineering-reference/coils.html)) |
| Leaving air T/W (°C, kg/kg) | **Affected** | 🔭 | coil load, airflow, entering air | Supply to room; latent part condenses moisture |
| Leaving water T = CHWR (°C) | **Affected** | 🔭 | coil load, water flow: ΔT=Q/(ṁ·cp) | Feeds chiller return temperature |
| Actual airflow (m³/h) | User Input (setpoint/fan speed) | 🔭 | fan selection/speed | Instance input when thermal models land |

**Constants used:** water cp (property lookup, Affected by temperature,
§9); air psychrometrics via the bundled PsychroLib implementation (§12; CoolProp-HA not used).

## 3. AHU — Air Handling Unit

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Coil capacity (kW) | User Input (instance) | 💾 default 50 | — | **Affects nothing today** |
| Rated water flow (m³/h) / coil Δp (kPa) | User Input (instance) | ✅ defaults 8 / 50 | — | Live coil Δp via F7, as FCU |
| Rated airflow (m³/h) | User Input (instance) | 💾 default 5000 | — | **Affects nothing today** |
| Outdoor-air fraction/airflow | User Input (design) | 🔭 | ventilation requirement (§1) | Mixed-air driver |
| Mixed-air state (T, W, h) | **Affected** | 🔭 | return-air state + outdoor-air state, OA fraction | Enthalpy/humidity mass-weighted — **not** a plain temperature average ([EnergyPlus coils](https://bigladdersoftware.com/epx/docs/23-2/engineering-reference/coils.html)) |
| Entering CHW temperature | **Affected** | 🔭 | chiller CHWS | As FCU |
| Coil load (kW) | **Affected** | 🔭 | mixed-air state, CHW state, both flows | Sum of zone demands + ventilation load it serves |
| Supply-air state (T, W) | **Affected** | 🔭 | coil load, total airflow | Feeds every VAV/FCU zone downstream |
| Fan power / static pressure | **Affected** (future fan model) | 🔭 | airflow, duct system | Not modelled today |

**Constants used:** psychrometric formulae are ASHRAE-coefficient based
(PsychroLib implements ASHRAE Handbook Fundamentals Ch. 1 —
[PsychroLib](https://github.com/psychrometrics/psychrolib/blob/master/docs/overview.md)).

## 4. VAV terminal box (user's "VAF" — interpreted as VAV)

No symbol or data type exists today (curated or imported). VAV boxes
modulate airflow at (near-)constant supply-air temperature to hold zone
setpoint ([EnergyPlus VAV terminals](https://bigladdersoftware.com/epx/docs/9-0/engineering-reference/air-system-distribution-terminals.html)).

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Zone temperature setpoint (°C) | User Input (setpoint) | 🔭 | room design (§1) | What the zone controller defends |
| Max / min airflow (m³/h) | User Input (design) | 🔭 | zone load sizing | Damper saturates between these |
| Reheat capacity (kW, if fitted) | User Input (instance) | 🔭 | selection | Trims supply temperature at minimum airflow |
| Delivered airflow (m³/h) | **Affected** (control output) | 🔭 | zone load, supply-air T, setpoint, min/max limits | ≈ clamp(Q_zone/(cp·ΔT), min, max) — computed by the controller loop ([EnergyPlus](https://bigladdersoftware.com/epx/docs/9-0/engineering-reference/air-system-distribution-terminals.html)) |
| Damper position (%) | **Affected** (control output) | 🔭 | delivered airflow vs max | Not a direct user input except in manual override |
| Reheat energy (kW) | **Affected** | 🔭 | damper at minimum + zone still below setpoint | Avoidable simultaneous heat/cool — key VAV metric |

## 5. Chiller — incl. CHWS / CHWR temperatures (your example)

Port convention (proposed, §11): the `out` port leaving the evaporator
is **CHWS** (supply, e.g. 7 °C setpoint); the `in` port returning from
loads is **CHWR** (e.g. 12 °C).

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Rated capacity (kW) | User Input (instance) | 💾 default 350 | — | **Affects nothing today** |
| Rated COP (–) | User Input (instance) | 💾 default 5.0 | — | **Affects nothing today**; real COP varies with load % and condenser temp ([chiller COP](https://episensor.com/knowledge-base/tools/chiller-cop)) |
| Rated flow (m³/h) / evaporator Δp (kPa) | User Input (instance) | ✅ defaults 50 / 50 | — | Live Δp via F7 |
| **T_CHWS (°C)** supply setpoint | User Input (setpoint) | 🔭 | control strategy | Chiller leaving-water setpoint, typically ~7 °C |
| **T_CHWR (°C)** return entering | **Affected** *(or input — see note)* | 🔭 | sum of coil loads ÷ CHW flow (ṁ·cp) | Comes *from* the coils; modelling choice below |
| Cooling load Q_evap (kW) | **Affected** | 🔭 | ṁ·cp·(T_CHWR − T_CHWS) — or loads directly | The duty the evaporator actually absorbs |
| Capacity utilisation (%) | **Affected** | 🔭 | Q_evap ÷ rated capacity | Overload/underload flag in UI |
| Electrical/compressor power (kW) | **Affected** | 🔭 | Q_evap ÷ COP(conditions) | COP at current conditions, not the nameplate constant |
| Condenser heat Q_rej (kW) | **Affected** | 🔭 | Q_evap + compressor power = Q_evap·(1+1/COP) | What the tower must reject (§7) — "≈1.25× load" is derived, **not** a constant ([tower sizing](https://mepbase.com/cooling-tower-sizing/)) |
| Entering condenser-water T (°C) | **Affected** (from tower) | 🔭 | tower leaving temperature | Higher CW temp raises condensing temp, lowers COP/capacity |

**Modelling note (overdetermination):** flow + T_CHWS + T_CHWR + load
are only 3 independent: Q̇ = ṁ·cp·ΔT. The thermal design must pick
which three are inputs (recommended: loads from coils + CHWS setpoint +
solved flow → CHWR and Q_evap are Affected) and the register/tests must
enforce that choice. ΔT measurement sensitivity is high: at 5 K ΔT a
0.1 K sensor error is a 2 % load/COP error
([chiller COP](https://episensor.com/knowledge-base/tools/chiller-cop)).

## 6. Pumps (CHW / CW / HHW — same model per circuit)

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Curve source: parametric / depicted points / none | User Input (instance) | ✅ | — | Parametric = rated point fallback; depicted = user points (F14) |
| Rated flow/head, shutoff ratio | User Input (instance) | ✅ defaults 20 m³/h, 35 m, 1.25 | — | Parametric curve definition (F10) |
| Depicted (Q,H) points + curve label | User Input (instance) | ✅ / 💾 label | user digitising | Label is provenance only — affects nothing (A26) |
| Efficiency η (constant, per instance) | User Input (instance) | ✅ default 0.65 | — | Shaft power only; genuinely does **not** affect head/flow |
| PD rated pressure rise | User Input (instance) | ✅ default 400 kPa | — | Constant-head model (F11) |
| Head at flow H(Q) (m) | **Affected** | ✅ | curve source, operating flow (solver) | From curve at the operating point |
| Pressure rise Δp = ρgH (Pa) | **Affected** | ✅ | H(Q), fluid density (temperature input) | |
| Shaft power (kW) | **Affected** | ✅ | Q, Δp_rise, η | P = Q·Δp/η |
| Operating flow/head (solver) | **Affected** | ✅ | pump curve ∩ system curve (F15/F16), topology | Manual mode: flow is Input instead |
| Speed (rpm) | User Input (future) | 🔭 | VFD setting | Affinity scaling Q∝N, H∝N², P∝N³ not yet applied (A26) — [affinity laws](https://wilo.com/us/en_us/Training/On-Demand-Resources/Pump-Basics/Affinity-Laws-Made-Simple/) |

**Constants:** g = 9.80665 m/s² (in Δp = ρgH and F10–F11).

## 7. Cooling tower

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Rated heat rejection (kW) | User Input (instance) | 💾 default 500 | — | **Affects nothing today** |
| Rated flow (m³/h) / spray Δp (kPa) | User Input (instance) | ✅ defaults 60 / 40 | — | Live Δp via F7 |
| Fan power (kW, rated) | User Input (instance) | 💾 default 15 | — | **Affects nothing today** |
| Entering wet-bulb T (°C) | User Input (design) | 🔭 | climate design data | **The** tower driver — dry bulb is irrelevant to rating ([tower range/approach](https://mep.center/cooling-tower-range-and-approach/)) |
| Approach (°C) | User Input (design choice) | 🔭 | design choice (typ. 3–5.5 K) | Cold water = wet bulb + approach; tighter = bigger/more fan energy ([tower sizing](https://mepbase.com/cooling-tower-sizing/)) |
| Tower duty Q_rej (kW) | **Affected** | 🔭 | chiller Q_rej (§5) | Must equal condenser heat |
| Range (°C) | **Affected** | 🔭 | Q_rej ÷ (ṁ·cp) | Hot − cold water; set by heat/flow ([tower range/approach](https://mep.center/cooling-tower-range-and-approach/)) |
| Leaving (cold) water T (°C) | **Affected** | 🔭 | wet bulb + approach | Feeds chiller condenser (↑COP when colder, costs fan power) |
| Effectiveness (–) | **Affected** | 🔭 | range ÷ (range + approach) | Tower figure of merit |
| Evaporation/make-up (future) | **Affected** | 🔭 | range, flow, cycles of concentration | Water balance — later stage |

**Constants:** water cp (lookup); "1.25×" heat-rejection factor is
*derived* (1+1/COP, §5), never hard-code it as a Constant.

## 8. Pipes, valves, strainers, accessories (hydraulic network) — ✅ live today

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Topology (connections, ports) | User Input (drawing) | ✅ | — | Graph the solver runs on (F16); pump orientation by port names |
| DN tag per pipe / drawing scale | User Input (drawing) | ✅ | — | Diameter (DN≈bore, A3) and route length source (A4) |
| Pipe roughness ε class | User Input (scenario) | ✅ | material choice | Sim-bar setting (A11) |
| Bend class K per 90° | User Input (scenario) | ✅ | fitting class choice | Off/Flanged 0.3/Threaded 1.5 (F17/A32) |
| K factors (valve types, strainer, tee run…) | User Input (instance) | ✅ | — | Δp = K·ρv²/2 (F6); tee values by through-path (F17) |
| Control-valve Cv | User Input (instance) | ✅ default 25 | — | Δp via US Cv equation (F8) |
| Orifice β | User Input (instance) | ✅ default 0.5 | — | K from β (F9) |
| Velocity v, Reynolds Re, friction f | **Affected** | ✅ | flow, DN, fluid properties, roughness | F1–F3 |
| Pipe Δp, bend Δp, component Δp | **Affected** | ✅ | above + K/Cv/β | F4, F6–F9, F17 |
| Branch flows, operating point | **Affected** | ✅ | topology + pump curves (F15/F16) | Solve mode; manual mode flow is Input |
| Totals ΣΔp, net pressure | **Affected** | ✅ | all of the above | Readout headline figures |
| Per-circuit scenario overrides `circuit.<i>.<key>` (fluid, T, glycol, flow, pressure, roughness, bend-K) | User Input (scenario, per circuit) | ✅ | sim-bar Loop picker; registry props `circuit.<i>.<key>` | Stage C3 (F22/A51): each piped component carries its own fluid state; inherit drawing-global defaults unless overridden (glycol-switch commits its concentration, QA38) |
| `params.circuits` routing (D5 shim) | — (solver routing) | ✅ | applicable overrides only (QA38) | Stated applicable overrides solve nodally in both modes incl. single-circuit; unstated/no-op drawings keep bit-identical legacy results |
| Circuit boundary nodes (`boundaryNodes`) | **Affected** | ✅ stub | circuit pumps / imposed injections | Named coupling ports for Stage D thermal links (F22); no duty math yet |
| Site elevation → ISA ambient pressure | User Input (drawing-global) | ✅ | pressure in global scope only | Site altitude, not a loop property: editing loop pressure in circuit scope never writes it (QA38) |

**Constants:** Haaland coefficients 1.8/3.7/6.9/1.11 (F3); orifice
Cd = 0.61 (F9); Cv conversions 4.40287 gpm per m³/h and 6894.757 Pa/psi
(F8); π, 3600.

## 9. Fluids & moist air (properties everything else consumes)

| Property | Category | Status | Depends on | Brief explanation |
| --- | --- | --- | --- | --- |
| Fluid identity + composition (glycol % etc.) | User Input (scenario) | ✅ water + EG/PG glycol–water (Melinder fallback, A8); brines/refrigerants/unknown fail explicitly | — | CoolProp HEOS (bundled WASM) is primary when loaded, tables/Melinder fallback otherwise (A8); water is never substituted |
| Bulk temperature (°C) | User Input (scenario) | ✅ sim bar | — | Property lookup key (water / EG–PG glycol–water; CoolProp primary, F5/F20) |
| Pressure, humidity state pair | User Input (scenario) | ✅ sim Pressure/Elevation inputs (ISA barometric seed); CoolProp state pairs live | — | CoolProp needs 2 state variables; moist air needs (T, W or RH, p) ([CoolProp humid air](https://coolprop.org/fluid_properties/HumidAir.html)) |
| Density ρ, viscosity μ, cp, ν | **Affected** (lookup/interpolation) | ✅ water table F5; glycol Melinder correlations F5 (A8) | fluid + temperature (+composition) | ASHRAE saturated-liquid water table, linear interpolation |
| Moist-air h, W, T_wb, T_dp, ρ_air | **Affected** | ✅ PsychroLib bundled (`js/psychrolib.js`); CoolProp-HA not used | dry-bulb + humidity parameter + pressure | ASHRAE Ch.1 formulae ([PsychroLib](https://github.com/psychrometrics/psychrolib/blob/master/docs/overview.md)) |

**Constants:** the ASHRAE water-table values themselves; PsychroLib/
CoolProp HEOS is bundled as WASM (`js/coolprop.js` + `js/coolprop.wasm`); PsychroLib coefficients are vendored (`js/psychrolib.js`, THIRD_PARTY_NOTICES.md). Note water cp is *reported*
today but used by no calculation yet (A9) — first consumer will be the
thermal chain above.

---

## 10. Staleness map — what breaks (silently) today

Change → should affect → today:

| If you change… | Should affect… | Today |
| --- | --- | --- |
| Room design conditions | everything thermal downstream | ✅ engine (D1) computes loads/airflow; **app wiring pending D5** — still affects nothing in the app |
| FCU/AHU capacity or airflow | delivered cooling, CHWR, chiller load | 💾 stored only — affects nothing |
| Chiller capacity or COP | utilisation, electrical power, tower duty | 💾 stored only — affects nothing |
| Tower heat rejection / fan power | tower duty, condenser temp | 💾 stored only |
| Pump curve label / speed (future input) | — | 💾/🔭 label documentation only; speed not applied (A26) |
| Rated flow/Δp, K, Cv, β, DN, roughness, bends, topology | Δp, flows, operating point | ✅ recalculates (sim refresh on edit) |
| Pump depicted points / rated head | head, power, operating point (solve mode) | ✅; manual-mode flow unchanged *by definition* |
| Pump efficiency η | shaft power only | ✅ correct — η genuinely cannot change head/flow |
| Fluid temperature (water) | ρ/μ → Re, friction, Δp, pump rise | ✅ |
| Sim turned OFF | — | inspector "Live:" values clear (shown stale-by-design, with hint) |
| Element field edit (inspector) | registry `el:<uid>:<key>` mirror + `el.eng` (sim) | ✅ both move together via adapter write-through (Phase 4 slice 2, A45); registry-only writes do not reach the sim until the slice-3 read flip |
| Sim-bar scenario edit | registry `scenario:<name>` (authoritative) → sim params | ✅ sim reads the registry copy since Phase 4 slice 3 (A47); DOM widgets are the editor + fallback when the registry path is unavailable |

Rule of thumb: **every 💾 row above is a known stale-risk** to be
wired or explicitly retired when the thermal stage lands; none may be
left silently disconnected.

## 11. Building the thermal stage against this register (next steps)

1. **Port properties first** (enables CHWS/CHWR): keep stable port IDs;
   add per-port `label` + `role` (Supply/Return/Suction/Discharge) +
   optional temperature setpoint, edited in the connector inspector,
   shown on canvas. Presets: chiller `in`=CHWR, `out`=CHWS.
   *(Phase 4 slice 1 landed the id scheme + registry registration — `js/adapter.js`, A44. Slice 2 added the `el:` field properties with inspector write-through and the `scenario:` inputs (A45); inspector editing of label/role/setpoint is a later slice.)*
2. **Room element/type**: design T, humidity (RH *or* W), sensible/
   latent loads, outdoor-air state — the 🔭 root inputs of §1.
3. **Coil thermal model** (FCU/AHU/HX): UA–LMTD or NTU-effectiveness
   with entering states from ports/rooms — registers new F-entries.
4. **Chiller thermal model**: pick the independent set (§5 note),
   COP at conditions, Q_rej to condenser side.
5. **Tower model**: wet bulb + approach/range (§7).
6. **VAV type + control**: airflow as Affected property of zone error.
7. Each step: Formula.md + Assumptions.md entries, Research.md
   status flips 🔭/💾 → ✅, and an **anti-stale test** — perturb the
   furthest-upstream input, assert every downstream Affected property
   in the chain moved. Dependency-triggered recalculation (not poll-
   and-hope) is the end state; this register is its specification.

## 12. References

**Internal:** [Formula.md](Formula.md) · [Assumptions.md](Assumptions.md) ·
[README.md](README.md) ·
[`js/equipment.js`](js/equipment.js) ·
[`js/sim.js`](js/sim.js) · [`js/calc.js`](js/calc.js) ·
[`js/fluids.js`](js/fluids.js)

**External:**
- ASHRAE Handbook — Residential cooling/heating load calculations, indoor design conditions: <https://handbook.ashrae.org/Handbooks/F21/SI/F21_Ch17/F21_Ch17_si.aspx>
- EnergyPlus Engineering Reference — Coils (UA/LMTD, NTU-effectiveness, wet-coil enthalpy method): <https://bigladdersoftware.com/epx/docs/23-2/engineering-reference/coils.html>
- EnergyPlus Engineering Reference — VAV terminal units & control: <https://bigladdersoftware.com/epx/docs/9-0/engineering-reference/air-system-distribution-terminals.html>
- Trane Engineers Newsletter — chilled-water coil design (LMTD, bypass factor): <https://www.trane.com/content/dam/Trane/Commercial/global/products-systems/education-training/engineers-newsletters/airside-design/adm_apn002_en_021302.pdf>
- PsychroLib (ASHRAE Fundamentals Ch. 1 moist-air formulae): <https://github.com/psychrometrics/psychrolib/blob/master/docs/overview.md>
- CoolProp humid-air properties (state pairs, humidity ratio): <https://coolprop.org/fluid_properties/HumidAir.html>
- CoolProp high-level API / mixtures & incompressibles (glycol): <https://github.com/CoolProp/CoolProp/blob/master/Web/coolprop/HighLevelAPI.rst>
- Cooling tower range & approach (wet-bulb basis, Q_rej = Q(1+1/COP)): <https://mep.center/cooling-tower-range-and-approach/> · <https://mepbase.com/cooling-tower-sizing/>
- Chiller COP / kW-per-ton and its condition-dependence: <https://episensor.com/knowledge-base/tools/chiller-cop>
- Pump affinity laws (Q∝N, H∝N², P∝N³): <https://wilo.com/us/en_us/Training/On-Demand-Resources/Pump-Basics/Affinity-Laws-Made-Simple/>

*Maintenance: any property added, removed, reclassified, or whose
dependencies/status change must update this register in the same commit
as its Formula.md/Assumptions.md entries (AGENTS.md accountability rule).*
