# Stage D scope — thermal / energy-balance modules + room design conditions (2027-01-02)

**Status: SCOPED 2027-01-02; decisions S1–S6 CONFIRMED (all recommended
options). D1 landed (engine only — `js/thermal.js`, F23/A52, §145 P70-01…28; merged PR #58).
D2a dry coil landed (engine only, F24/A53, §146 P71-01…09). D2b (cross-flow dry, enthalpy-potential wet, freeze gate; QA64, F24/A53, §146 P71-01…21) landed. D5 room + coil readout panel landed (UI, §147 P72-01…10; `js/thermal-ui.js`). D5 not yet: per-port CHWS/CHWR labels, saving inputs into the diagram, and room→coil mixing. D3 chiller and D4 tower not started.**
This document defines the slice; the scoping commit carried no code. Roadmap context: Stages A–C are landed (Stage C closed by C3,
§126 P51 and the QA38–QA56 follow-ups). Stage D is the thermal stage
that Stage C deliberately stopped short of (`STAGE-C-SCOPE.md` §5, §7:
"C3 ends where duty math would begin"). Stage E (brine, air/duct
branch law, vapour-compression cycles, OpenModelica export) follows.

Governing register: `Research.md` §1 (room), §2–§7 (FCU/AHU/coil,
chiller, tower), §10 (staleness map), §11 (build order). Stage D is
the specification-driven implementation of those rows, not a new
design.

## 1. Objective

Turn the 🔭 / 💾 rows of `Research.md` that describe the thermal chain
into live, traced calculations:

**Room design conditions → zone load → supply airflow → coil duty →
chilled-water flow/return temperature → chiller duty → condenser heat
→ tower duty at wet bulb.**

Every link must be **dependency-driven**: changing the furthest
upstream input (room design dry-bulb, say) must move every downstream
Affected property in the chain. The §10 staleness map is the
acceptance checklist: no 💾 row may remain silently disconnected.

Hard constraints carried from every prior slice:

- **Honesty doctrine.** Missing or out-of-domain inputs produce an
  explicit refusal with a reason, never a fabricated duty or
  operating point. Nameplate ratings are not loads (A-entry on
  chiller capacity adequacy): capacity checks are a *report*, not a
  silent substitution.
- **Energy balance is an invariant, not a summary.** Each equipment
  model must satisfy its own energy balance (air side ↔ water side ↔
  refrigerant side) to a stated tolerance; tests check conservation,
  not just exit codes (`ENGINEERING_VERIFICATION_PROTOCOL.md` §9).
- **Goldens derived independently** of the code under test (hand
  calculation, ASHRAE/PsychroLib/CoolProp reference values) — never
  tuned to output.
- **Existing hydraulic results stay bit-identical.** Stage D adds
  thermal outputs; it does not change `calc.js`, `sim.js` hydraulics,
  or `fluids.js`.

## 2. Where the thermal stage stands (evidence)

| Capability | Today | Evidence |
|---|---|---|
| Moist-air properties, pressure-explicit | ✅ facade | `airProperties` over vendored PsychroLib v2.5.0 (`js/psychrolib.js`; A49, §80–§81) |
| Fluid properties at stated pressure | ✅ | CoolProp rank-0 backend, `PID_FLUIDS.state()` (§81) |
| Site pressure from elevation | ✅ | Pressure/Elevation ISA mirrors (§82) |
| Per-circuit fluid state (CHW / glycol / condenser water) | ✅ | Stage C3, `params.circuits` (F22/A51) |
| Named circuit boundary nodes (coupling-port stub) | ✅ stub, no duty | `boundaryNodes` (F22, §126) |
| Room element / design conditions | 🔭 none | `Research.md` §1 |
| Loads, SHR, required supply airflow | 🔭 none | `Research.md` §1 |
| Coil (FCU/AHU) duty | 💾 stored only | `Research.md` §2–§3 |
| Chiller capacity/COP | 💾 stored only; nothing consumes it | `Research.md` §5, §10 |
| Tower heat rejection | 💾 stored only | `Research.md` §7, §10 |
| Port labels / roles (CHWS/CHWR, suction/discharge) | 🔭 per-port metadata not yet built | `Research.md` §11 step 1 |
| Chiller "capacity adequacy" check | deliberately absent | `Assumptions.md` (chiller condenser-type note) |

## 3. Proposed architecture

### 3.1 Room and zone (new element type)

A **room** element carries design inputs only (User Input, §1 of
`Research.md`): design dry-bulb T, humidity stored as **one** of RH or
W (the other is derived via PsychroLib, never stored as an
independent input), sensible and latent internal gains, outdoor-air
design state (DB/WB), ventilation airflow. Pressure comes from the
drawing-global site pressure (ISA), so room psychrometrics are
altitude-correct by construction.

### 3.2 Load and airflow (Affected, pure functions)

- Total load `Q_t = Q_s + Q_l`; `SHR = Q_s / Q_t`.
- Required supply airflow `V̇ = Q_s / (ρ·cp·ΔT_supply)` with ρ, cp from
  `airProperties` at the room state (not hard-coded air constants).
- Outdoor air is an AHU/coil load, reported separately (ventilation
  load) and summed into the coil load (QA58). It does not size the room
  supply airflow. Supply airflow and the implied supply state come from
  the space load alone; an infeasible supply state is flagged.

### 3.3 Coil model (FCU/AHU/HX — Research §2–§3)

NTU–effectiveness (or UA–LMTD; decision S4) with:

- air side: entering state (room return, or OA mix), airflow from 3.2;
- water side: CHWS/CHWR from the circuit boundary (the C3 coupling
  port) with ṁ and cp from the circuit's fluid state;
- outputs: duty Q, leaving air T/W, leaving water T, sensible/latent
  split (latent via the dew-point / saturation-at-coil-surface
  approach, stated as a modelling assumption).

Energy balance check: `Q_air = Q_water` to tolerance.

### 3.4 Chiller model (Research §5)

Independent set chosen explicitly (`Research.md` §5 note): evaporator
duty from the chilled-water side `Q_evap = ṁ·cp·(T_CHWR − T_CHWS)`
with the load from the coil side; COP at conditions (a stated
performance-map form, not a constant); condenser heat
`Q_rej = Q_evap + P_elec`. Nameplate capacity is *compared* and
reported, never used to clip or override the load.

### 3.5 Tower model (Research §7)

Wet-bulb-driven: leaving condenser-water T = WB + approach; range
= Q_rej / (ṁ·cp); tower duty must equal condenser heat (staleness
map §10). Fan power reported, not modelled in detail.

### 3.6 Scheduler / registry integration

Each thermal calculation registers as a property-graph node
(Phase 3 scheduler) so a change invalidates only its downstream
readouts. Per-room and per-equipment parameters go through the
registry (`scenario:` / `el:` namespaces, A45/A47 pattern), so the
sim-bar and inspector remain the editors.

## 4. Slice breakdown

### D1 — Room design conditions + load engine (no coupling yet) — LANDED (engine; UI in D5)
- Room element + inputs; psychrometric derivation (RH ↔ W);
  `Q_s`, `Q_l`, `Q_t`, SHR, required supply airflow; ventilation
  load.
- Goldens: hand-derived sensible load from `Q = ṁ·cp·ΔT` with
  density/cp at the room state cross-checked against PsychroLib
  (independent reference); SHR and airflow by hand.
- Anti-stale test: perturb room dry-bulb → every D1 Affected output
  moves.
- Formula.md F-entry + Assumptions.md A-entry + Research.md §1 rows
  flipped to ✅ in the **same** commit.

### D2 — Coil model (FCU/AHU), air ↔ water energy balance
- Coil element with UA or effectiveness; air-side entering state from
  room/OA (D1); water side from circuit boundary.
- Goldens: hand-solved effectiveness case and a dry-coil case
  (latent = 0) where the answer is analytic.
- Locks: energy balance `Q_air = Q_water`; condensation branch
  (latent > 0) only when coil surface < dew point; refusal on
  missing circuit boundary.

### D3 — Chiller thermal model
- Evaporator duty from CHW side; COP map; condenser heat
  `Q_rej = Q_evap + P`; capacity-adequacy **report** (not clip).
- Goldens: analytic energy balance at two operating points; COP-map
  interpolation against hand-computed points.

### D4 — Tower and condenser loop closure
- Approach/range model at wet bulb; duty = condenser heat.
- Closed-loop energy check across chiller → condenser loop → tower.
- Goldens: hand-computed approach/range at two wet-bulb values.

### D5 — Port metadata + readout (UI)
- Per-port label/role (CHWS/CHWR, suction/discharge) per Research
  §11 step 1; inspector editing; thermal readouts per room/coil/
  chiller/tower; registry traceability per node (`traceFor`).
- Browser click-through still gated on the runner (as in C3).

## 5. Non-goals (explicit)

- VAV terminal control and zone temperature dynamics (Research §6)
  → Stage E or later; Stage D is steady-state design/operating points.
- Transients, controls loops, thermal storage (Modelica territory,
  Phase 6, A50).
- Vapour-compression **cycle** modelling (compressor/expansion
  states) → Stage E. The chiller in D3 is a performance-map model.
- Air-side duct pressure-drop law (different branch law) → Stage E.
- Brine/refrigerant registrations beyond what CoolProp already
  supplies → Stage E.
- Any change to `js/calc.js`, `js/sim.js` hydraulics, or
  `js/fluids.js` properties.
- Occupant comfort / code compliance checks (ASHRAE 55/62.1) — inputs
  are user-stated design values, not validated against code.

## 6. Owner decisions — CONFIRMED 2027-01-02

The owner confirmed the recommended option for every decision (asked via
the decision prompt, 2027-01-02).

- **S1 — Order. CONFIRMED: room-first.** Room-first (D1 → D2 → D3 → D4), matching
  `Research.md` §11. *Recommended.* Alternative: chiller-first
  (D3 → D4 with a stated CHW load), which delivers the chiller/tower
  pair sooner but leaves the room input dangling.
- **S2 — Humidity storage. CONFIRMED: RH.** Store **RH** as the user input, derive
  W. *Recommended* (`Research.md` §1 says store one; RH is the
  familiar design input). Alternative: store W.
- **S3 — Design-basis defaults. CONFIRMED: 24 °C / 50 % placeholders.** Seed indoor 24 °C DB and 50 % RH
  as *placeholder* defaults only; the register stores the user's
  chosen values. *Recommended.* Alternative: no defaults (force entry).
- **S4 — Coil method. CONFIRMED: NTU–effectiveness.** NTU–effectiveness (closed form, no
  iteration). *Recommended.* Alternative: UA–LMTD with a per-row
  discretisation.
- **S5 — Chiller model form. CONFIRMED: performance map.** Performance map (COP at conditions
  from a stated curve set) with nameplate as a comparison only.
  *Recommended.* Alternative: constant COP (simpler, less honest at
  part load — would need an explicit assumption entry).
- **S6 — Stage boundary. CONFIRMED: ends at tower closure + readouts.** Stage D ends at tower closure + readouts
  (D1–D5). VAV control, cycles, duct law, and Modelica stay out.
  *Recommended.*

## 7. Risks

- **Scope creep into controls/cycles.** Resisted by the steady-state
  boundary in §5; any dynamic request is logged as Stage E.
- **Hidden air constants.** Violates the PsychroLib pressure-explicit
  rule if ρ/cp are hard-coded; the build must route all air
  properties through `airProperties`.
- **Cooling-only coil with drier outdoor air (QA61 review note).** If the
  mixed entering air is drier than the space supply state, a cooling-only
  coil cannot deliver the space moisture balance without humidification.
  D1 flags the supply state and reports a negative coil latent load; D2
  must refuse or flag this explicitly for cooling-only coils.
- **Latent-load modelling.** Coil latent split depends on the
  surface/dew-point assumption; must be an explicit A-entry with a
  VERIFY note, not a silent constant.
- **Chiller performance map extrapolation.** Outside the map's
  domain the model must refuse, not extrapolate quietly.
- **Docs drift.** Every calculation slice updates Formula.md,
  Assumptions.md, and Research.md in the same commit (AGENTS.md rule).
