/* Working-fluid properties — Phase 1 foundation (see AGENTS.md §5).
 *
 * Pure and DOM-free (window.PID_FLUIDS / module.exports), like routing.js
 * and calc.js. Lookups run through a rank-ordered BACKEND chain: the
 * 'coolprop' backend (rank 0, Phase 5 slice 1, A49) is PRIMARY — the
 * vendored CoolProp WASM build (js/coolprop.js + js/coolprop.wasm; see
 * THIRD_PARTY_NOTICES.md), lazy-loaded on first use. The
 * built-in 'tables' backend (rank 100) is the FALLBACK — water from the
 * saturated-liquid table (ASHRAE Fundamentals), glycol-water mixtures
 * from the Melinder (2010) correlations (the same polynomials CoolProp's
 * incompressible backend evaluates). While the WASM is loading, or when
 * a build lacks a fluid family (the currently vendored npm glue has no
 * INCOMP glycol/brine mixtures), the coolprop backend returns null and
 * the tables serve unchanged. Brines and refrigerants have no table
 * source and stay explicitly unsupported until a specific CoolProp
 * fluid is registered — no calculation may silently substitute water
 * properties for another fluid (Assumptions A8/A49). Room-air
 * psychrometrics (airProperties) wrap the vendored PsychroLib JS build
 * (js/psychrolib.js) — pressure-explicit, hence altitude-correct — and
 * carry a CoolProp HAPropsSI cross-check when available (slice 2a).
 * state() exposes the full CoolProp AbstractState (any T/P/h/s/Q input
 * pair) for the cycle calculations of later Phase 5 slices.
 */
(function (global) {
  'use strict';

  // [temperatureC, density kg/m3, dynamic viscosity Pa·s, cp J/(kg·K)]
  var WATER_TABLE = [
    [0, 999.8, 1.792e-3, 4217], [5, 1000.0, 1.519e-3, 4205],
    [10, 999.7, 1.307e-3, 4192], [15, 999.1, 1.139e-3, 4186],
    [20, 998.2, 1.002e-3, 4182], [25, 997.0, 0.890e-3, 4180],
    [30, 995.7, 0.797e-3, 4178], [35, 994.0, 0.720e-3, 4178],
    [40, 992.2, 0.653e-3, 4179], [50, 988.0, 0.547e-3, 4181],
    [60, 983.2, 0.467e-3, 4185], [70, 977.8, 0.404e-3, 4189],
    [80, 971.8, 0.354e-3, 4196], [90, 965.3, 0.315e-3, 4205],
    [100, 958.4, 0.282e-3, 4216]
  ];

  var FLUIDS = [
    { id: 'water', name: 'Water', supported: true, coolpropName: 'Water',
      warning: 'Liquid-water HVAC loops only; boiling/vapor states are rejected. No freeze protection is modelled — protect against freezing separately.',
      source: 'CoolProp HEOS (vendored WASM, Phase 5) when loaded; saturated-liquid table fallback (ASHRAE Fundamentals)' },
    { id: 'ethylene-glycol', name: 'Ethylene glycol / water', supported: true,
      warning: 'Uninhibited-glycol (Melinder) values — inhibited commercial products differ. Concentration is vol%. No boiling guard: keep loop pressure above the boiling point at your temperature.',
      source: 'Melinder (2010) correlations (fallback); CoolProp INCOMP (MEG) primary when the loaded build provides it' },
    { id: 'propylene-glycol', name: 'Propylene glycol / water', supported: true,
      warning: 'Low-toxicity glycol for HVAC/food-adjacent duties; otherwise as EG: uninhibited Melinder values, vol%, no boiling guard.',
      source: 'Melinder (2010) correlations (fallback); CoolProp INCOMP (PG) primary when the loaded build provides it' },
    { id: 'brine', name: 'Brine', supported: false,
      warning: 'Not registered in this build — brine selections fail explicitly. Never substitute water/glycol values for a brine loop.',
      requires: 'a specific brine correlation registered in js/fluids.js (CoolProp INCOMP unavailable in JS builds — P12-01)' },
    /* Slice 4 registrations: HEOS pure fluids + pseudo-pure blends
     * probe-verified against the vendored build at liquid states
     * (2027-01-01: finite D/cp/μ + factory update for every entry).
     * Absent from the JS subset and therefore NOT registered: R744/
     * CO2, R1336mzz(Z), R407F, R422D, R438A, R448A, R449A, R450A,
     * R452A, R513A (probed Infinity — see binder slice 4). No table
     * fallback exists for these fluids: the CoolProp backend is the
     * only source, and its absence fails honestly. */
    { id: 'r134a', name: 'R134a', supported: true, coolpropName: 'R134a',
      warning: 'Legacy HFC (high GWP). Liquid-only: keep pressure above saturation. CoolProp-only — no table fallback if the WASM is unavailable.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r410a', name: 'R410A (blend)', supported: true, coolpropName: 'R410A',
      warning: 'High-pressure HFC blend (pseudo-pure model). Liquid-only: pressure must exceed the bubble-point pressure. CoolProp-only.',
      source: 'CoolProp HEOS pseudo-pure blend (vendored WASM; slice-4 registration)' },
    { id: 'r407c', name: 'R407C (blend)', supported: true, coolpropName: 'R407C',
      warning: 'Zeotropic blend (~5 K glide): saturation here is the bubble point; glide/fractionation beyond pseudo-pure is not modelled. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS pseudo-pure blend (vendored WASM; slice-4 registration)' },
    { id: 'r404a', name: 'R404A (blend)', supported: true, coolpropName: 'R404A',
      warning: 'High-GWP HFC blend (legacy transport refrigeration). Pseudo-pure; liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS pseudo-pure blend (vendored WASM; slice-4 registration)' },
    { id: 'r507a', name: 'R507A (blend)', supported: true, coolpropName: 'R507A',
      warning: 'HFC blend used in existing refrigeration plant. Pseudo-pure; liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS pseudo-pure blend (vendored WASM; slice-4 registration)' },
    { id: 'r32', name: 'R32', supported: true, coolpropName: 'R32',
      warning: 'A2L mildly flammable HFC. Liquid-only at high pressure; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r22', name: 'R22', supported: true, coolpropName: 'R22',
      warning: 'Legacy HCFC (ozone-depleting, phased out) — existing-plant service/retrofit only. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r12', name: 'R12', supported: true, coolpropName: 'R12',
      warning: 'Legacy CFC (production banned) — existing-plant service only. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r152a', name: 'R152a', supported: true, coolpropName: 'R152a',
      warning: 'Flammable HFC (A2). Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r290', name: 'R290 (propane)', supported: true, coolpropName: 'R290',
      warning: 'Propane — HIGHLY flammable (A3): charge and ventilation per flammable-refrigerant code; this P&ID tool models hydraulics only. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r600a', name: 'R600a (isobutane)', supported: true, coolpropName: 'R600a',
      warning: 'Isobutane — highly flammable (A3), small charges typical. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r717', name: 'R717 (ammonia)', supported: true, coolpropName: 'R717',
      warning: 'Ammonia — TOXIC (B2L): machinery-room/ventilation code applies; this tool models hydraulics only. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r1234yf', name: 'R1234yf', supported: true, coolpropName: 'R1234yf',
      warning: 'A2L mildly flammable HFO (automotive origin). Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r1234ze-e', name: 'R1234ze(E)', supported: true, coolpropName: 'R1234ze(E)',
      warning: 'A2L mildly flammable HFO. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' },
    { id: 'r1233zd-e', name: 'R1233zd(E)', supported: true, coolpropName: 'R1233zd(E)',
      warning: 'HFO chiller fluid; this build has no conductivity model for it (state() k/Pr null) — density/viscosity/cp hydraulics unaffected. Liquid-only; CoolProp-only.',
      source: 'CoolProp HEOS (vendored WASM; slice-4 registration)' }
  ];

  function byId(id) {
    for (var i = 0; i < FLUIDS.length; i++) if (FLUIDS[i].id === id) return FLUIDS[i];
    return null;
  }

  /* Saturation temperature of water by the NIST low-range Antoine
   * equation (log10 P[mmHg] = A − B/(C+T[°C]), A=8.07131, B=1730.63,
   * C=233.426; valid 1–100 °C), inverted. QA2 P10-06: lets the TABLE
   * fallback apply the same boiling guard as the CoolProp backend —
   * verified against probed HEOS saturation points (101325 Pa →
   * 99.997 °C; 50662.5 Pa → 81.72 °C vs HEOS 81.645; errors <0.1 K,
   * inside the 0.5 K deadband both guards share), so fallback and
   * primary verdicts agree instead of flipping on load success.
   * Returns null outside −10..100 °C (table-range errors govern). */
  function waterTsatC(pressurePa) {
    if (typeof pressurePa !== 'number' || !Number.isFinite(pressurePa) || pressurePa <= 0) return null;
    var denom = 8.07131 - Math.log10(pressurePa / 133.322368);
    if (!(denom > 0)) return null;
    var t = 1730.63 / denom - 233.426;
    return (t >= -10 && t <= 100) ? t : null;
  }

  function interpolateWater(tempC) {
    /* Strict numeric temperature: null/""/false/[] must NOT coerce to
     * 0 °C water (unary + would silently turn them into 0). */
    if (typeof tempC !== 'number' || !Number.isFinite(tempC) || tempC < 0 || tempC > 100) return null;
    var t = tempC;
    for (var i = 1; i < WATER_TABLE.length; i++) {
      if (t <= WATER_TABLE[i][0]) {
        var a = WATER_TABLE[i - 1], b = WATER_TABLE[i];
        var f = (t - a[0]) / (b[0] - a[0]);
        return {
          density: a[1] + f * (b[1] - a[1]),
          dynamicViscosity: a[2] + f * (b[2] - a[2]),
          cp: a[3] + f * (b[3] - a[3])
        };
      }
    }
    return null; /* unreachable for t in [0, 100]; kept explicit */
  }

  /* Glycol-water mixtures via the Melinder (2010) correlations — the same
   * bivariate polynomials CoolProp's INCOMP backend evaluates (transcribed
   * from CoolProp's MelinderFluids.py, validated to reproduce CoolProp's
   * published MEG values exactly). Coefficients C[j][i] multiply
   * (T − TbaseK)^i · (xMass − xbase)^j, pre-scaled ×100^j (the source data
   * is in mass percent). Viscosity is exp(poly) in mPa·s; freeze is the
   * concentration-only row (i = 0). This is the FALLBACK backend: Phase 5
   * CoolProp registers at a lower rank and becomes primary (see A8/F20). */
  var GLYCOL_MODELS = {
    'ethylene-glycol': { TbaseK: 304.878, xbase: 0.308462, pureDensity20: 1113.2,
      freeze: [[-15.25, -0.000001566, -2.278e-7, 2.169e-9], [-80.80000000000001, -0.0001339, 0.000002047, -2.717e-9], [-133.4, 0.0006322000000000001, 0.000002373, -2.1829999999999998e-8], [-72.92999999999999, 0.001764, -0.00002442], [100.6, -0.007662], [11.4]],
      density: [[1034, -0.4781, -0.002692, 0.000004725], [131.1, -0.6876, 0.004805, 0.00000169], [0.749, 0.7855, -0.003995, 0.00004982], [-106.2, 1.229, -0.01153], [-96.23, -7.211], [489.09999999999997]],
      cp: [[3737, 2.93, -0.004675, -0.00001389], [-1798.9999999999998, 10.459999999999999, -0.04147, 0.00001847], [-993.3000000000001, 3.516, 0.051089999999999997, -0.0007137999999999999], [2610, -1.189, -0.1643], [1537, -42.72], [-16180]],
      viscExp: [[0.4705, -0.0255, 0.0001782, -7.669e-7], [2.471, -0.01171, 0.00010520000000000001, -0.000001634], [0.033280000000000004, 0.01086, 0.0001051, -0.000006475], [1.6589999999999998, 0.003157, 0.00040629999999999996], [3.089, 0.01831], [-18.650000000000002]] },
    'propylene-glycol': { TbaseK: 305.8583, xbase: 0.307031, pureDensity20: 1036.2,
      freeze: [[-13.25, -0.0000382, 7.865e-7, -1.733e-9], [-66.31, 0.0006774, -0.000006242, -7.819e-8], [-109.4, 0.0005332, -0.00004169, 3.288e-7], [-228.29999999999998, -0.01131, 0.0001918], [-340.9, 0.008035], [146.5]],
      density: [[1018, -0.5406, -0.002666, 0.00001347], [76.03999999999999, -0.9450000000000001, 0.005541, -0.00001343], [-24.979999999999997, 0.26999999999999996, -0.004018, 0.00003376], [-155, 2.8289999999999997, -0.007175], [-113.10000000000001, -2.2209999999999996], [234.20000000000002]],
      cp: [[3882, 2.699, -0.001659, -0.00001032], [-1304, 5.07, -0.004752, 0.0001522], [-1598, 0.9534, 0.1167, -0.000487], [353.9, 31.019999999999996, -0.295], [5000, -71.35000000000001], [-4959]],
      viscExp: [[0.6837, -0.03045, 0.0002525, -0.000001399], [3.328, -0.03984, 0.0004332, -0.0000018600000000000002], [0.5453, -0.00086, -0.00015930000000000002, -4.4650000000000003e-7], [-3.9, 0.10540000000000001, -0.001589], [-1.587, 0.04475], [35.64]] }
  };

  function melinderPoly(C, dT, dx) {
    var s = 0;
    for (var j = 0; j < C.length; j++) {
      var dxj = Math.pow(dx, j);
      for (var i = 0; i < C[j].length; i++) s += C[j][i] * Math.pow(dT, i) * dxj;
    }
    return s;
  }

  /* HVAC charging basis -> correlation basis: volume fraction to mass
   * fraction via pure-component densities at 20 °C (single-sourced here;
   * used by the tables, the coolprop backend, and state()). */
  function glycolMassFrac(model, volFrac) {
    return (volFrac * model.pureDensity20) /
      (volFrac * model.pureDensity20 + (1 - volFrac) * 998.2);
  }

  /* The fallback table backend. Returns a result object for fluids it can
   * serve (water, glycols — including honest ok:false range/composition
   * errors) and null for fluids with no table source (brine, refrigerant),
   * letting properties() fall through to the unsupported message. */
  function tableLookup(fluid, state) {
    var tempC, concentration, pressurePa;
    try { tempC = state && state.temperatureC; concentration = state && state.concentration; pressurePa = state && state.pressurePa; } catch (e) {
      return { ok: false, error: 'Fluid state could not be read (throwing property access).' };
    }
    if (fluid.id === 'water') {
      var w = interpolateWater(tempC);
      if (!w) {
        var rangeErr = 'Water properties are tabulated for 0–100 °C; got ' +
          (typeof tempC === 'number' ? tempC : 'a non-numeric value') + ' °C.';
        /* QA3 (LOW-2): above the table range at a stated pressure the
         * likely cause is the CoolProp ±0.5 K saturation deadband
         * deferring to this table (e.g. 212 °C at 2000 kPa) — say so
         * instead of leaving a bare range error. */
        if (typeof tempC === 'number' && typeof pressurePa === 'number' && Number.isFinite(pressurePa) && pressurePa > 0 && tempC > 100) {
          rangeErr += ' At the stated pressure this may be the ±0.5 K saturation deadband (CoolProp defers near-saturation states to the table); state a pressure whose saturation temperature is at least 0.5 K from ' + tempC + ' °C.';
        }
        return { ok: false, error: rangeErr };
      }
      /* QA2 P10-06: fallback boiling guard (Antoine) — same semantics
       * and 0.5 K deadband as the CoolProp guard, applied whenever a
       * valid pressure is stated, so a WASM load failure cannot flip
       * a boiling state to "accepted". */
      if (typeof pressurePa === 'number' && Number.isFinite(pressurePa) && pressurePa > 0) {
        /* QA7 (P17-03): below the triple-point pressure liquid
         * water cannot exist (sublimation region) — the Antoine
         * guard alone returns null there (outside its -10..100 °C
         * range) and the table previously served liquid values. */
        if (pressurePa < 611.657) {
          return { ok: false, error: 'Water at ' + tempC + ' °C and ' + pressurePa.toFixed(1) + ' Pa is below the triple-point pressure (611.657 Pa) — liquid water cannot exist there (sublimation region); no liquid properties. Raise the pressure above the triple point.' };
        }
        var tsatC = waterTsatC(pressurePa);
        if (tsatC !== null && tempC > tsatC + 0.5) {
          return { ok: false, error: 'Water at ' + tempC + ' °C and ' + Math.round(pressurePa) + ' Pa is above its saturation temperature (~' + tsatC.toFixed(1) + ' °C at this pressure) — boiling/vapor, no liquid properties. Raise the pressure or lower the temperature.' };
        }
      }
      return { ok: true, fluidId: fluid.id, temperatureC: +tempC,
        densityKgM3: w.density, dynamicViscosityPaS: w.dynamicViscosity,
        kinematicViscosityM2S: w.dynamicViscosity / w.density,
        cpJkgK: w.cp, backend: 'tables',
        /* QA2 P10-08: table results must not name CoolProp in source. */
        source: 'Saturated-liquid water table, linear interpolation (ASHRAE Fundamentals) — fallback backend' };
    }
    /* Glycols deliberately carry NO boiling guard on either backend:
     * the Melinder correlations and CoolProp INCOMP are liquid-only
     * models and pressurized glycol loops legitimately run above the
     * atmospheric boiling point — the stated loop pressure is the
     * caller's responsibility there (QA2 disposition, binder P10-06).
     * The water guard exists because HEOS plain-Water above Tsat
     * silently returns vapor properties — a category error, not a
     * loop-pressure statement. */
    /* Registered HEOS fluids other than water (slice-4 refrigerants)
     * have NO table data: fail honestly pointing at the CoolProp
     * backend rather than the generic unsupported-fluid message.
     * (Water returns above, so this branch is refrigerants only.) */
    if (fluid.coolpropName) {
      return { ok: false, error: fluid.name + ' properties are available only from the CoolProp backend (no table fallback exists for this fluid); CoolProp is not loaded, or ' + fluid.coolpropName + ' is not provided by the loaded build. No substitute fluid properties were used.' };
    }
    var model = GLYCOL_MODELS[fluid.id];
    if (!model) return null;
    /* Concentration is the HVAC charging basis: VOLUME fraction (0–0.6).
     * Converted to the correlations' mass fraction at the seam using
     * pure-component densities at 20 °C (documented convention, A8/F20). */
    if (typeof concentration !== 'number' || !Number.isFinite(concentration) || concentration < 0 || concentration > 0.6) {
      return { ok: false, error: fluid.name + ' properties need a concentration (volume fraction 0–0.6, e.g. 0.3 for 30 vol%); got ' +
        (typeof concentration === 'number' ? concentration : 'a non-numeric value') + '.' };
    }
    var massFrac = glycolMassFrac(model, concentration);
    if (massFrac > 0.6) {
      return { ok: false, error: fluid.name + ' at ' + Math.round(concentration * 100) + ' vol% exceeds the 60 mass% correlation limit.' };
    }
    if (typeof tempC !== 'number' || !Number.isFinite(tempC) || tempC < -50 || tempC > 100) {
      return { ok: false, error: fluid.name + ' properties are correlated for −50–100 °C; got ' +
        (typeof tempC === 'number' ? tempC : 'a non-numeric value') + ' °C.' };
    }
    var dT = (tempC + 273.15) - model.TbaseK, dx = massFrac - model.xbase;
    var freezeC = melinderPoly(model.freeze, 0, dx);
    /* QA round: the EG freeze polynomial extrapolated to 0 vol%
     * returns +0.000285 °C, rejecting liquid water-range states such
     * as T=0 °C at 0 vol%. Pure water freezes at 0 °C and aqueous
     * glycol never freezes above it — clamp the fit at 0. */
    if (massFrac === 0 || freezeC > 0) freezeC = 0;
    if (tempC < freezeC) {
      return { ok: false, error: fluid.name + ' is below its freezing point (' + freezeC.toFixed(1) +
        ' °C at this concentration) — slush/ice, no liquid properties.' };
    }
    var density = melinderPoly(model.density, dT, dx);
    var cp = melinderPoly(model.cp, dT, dx);
    var mu = Math.exp(melinderPoly(model.viscExp, dT, dx)) / 1000; /* poly is ln(mPa·s) */
    if (!Number.isFinite(density) || !Number.isFinite(cp) || !Number.isFinite(mu) || !(density > 0) || !(cp > 0) || !(mu > 0)) {
      return { ok: false, error: fluid.name + ' properties could not be evaluated at the stated state.' };
    }
    return { ok: true, fluidId: fluid.id, temperatureC: tempC,
      concentration: concentration, concentrationMassPct: massFrac * 100,
      densityKgM3: density, dynamicViscosityPaS: mu,
      kinematicViscosityM2S: mu / density, cpJkgK: cp,
      freezingPointC: freezeC, backend: 'tables',
      source: 'Melinder (2010) correlations (fallback backend)' };
  }

  /* Phase 5 slice 1 (A49) — CoolProp WASM backend, rank 0 (primary).
   * The vendored Emscripten glue (js/coolprop.js, dynamically imported —
   * this file stays a classic script) instantiates js/coolprop.wasm and
   * exposes PropsSI. Loading is ASYNC, lookups are sync: until the module
   * is ready this backend kicks the lazy load and returns null, so the
   * tables serve — identical results to the pre-Phase-5 app. Loading
   * kicks on first use only (no page-load download — QA2 load-cost
   * finding); the app shell re-runs the sim when the load lands. In
   * Node there is no document and the backend stays 'failed' unless a
   * loader/module seam is injected (below, tests use it). A failed
   * load retries at most once per 30 s on subsequent use. A build
   * without a requested fluid family (the vendored npm
   * glue has no INCOMP glycol mixtures — PropsSI returns Infinity for
   * them, probed 2027-01-01) falls through the same way: capability-
   * driven, never guessed. See THIRD_PARTY_NOTICES.md. */
  var CP_ASSET_V = '20270101-p5-v1'; /* cache-bust for coolprop.js/.wasm */
  var cpScriptUrl = null;
  try { if (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) cpScriptUrl = document.currentScript.src; } catch (e) { cpScriptUrl = null; }
  var cp = {
    state: (typeof document === 'undefined') ? 'failed' : 'idle',
    mod: null, promise: null, loader: null, failAt: 0, incompDead: false,
    err: (typeof document === 'undefined') ? 'CoolProp WASM needs a browser document (Node hosts inject a loader/module seam)' : null
  };
  function defaultCoolpropLoader() {
    if (typeof document === 'undefined') return Promise.reject(new Error(cp.err || 'CoolProp WASM needs a browser document'));
    var base = cpScriptUrl || (typeof location !== 'undefined' ? location.href : '');
    var glueUrl = new URL('coolprop.js?v=' + CP_ASSET_V, base).href;
    return import(glueUrl).then(function (m) {
      var factory = m && (m.default || m.CoolPropModule || m);
      if (typeof factory !== 'function') throw new Error('Vendored CoolProp glue exports no factory');
      return factory({ locateFile: function (p) {
        return p.endsWith('.wasm') ? new URL('coolprop.wasm?v=' + CP_ASSET_V, base).href : p;
      } });
    });
  }
  /* QA2 P10-06: readiness flight — subscribers (the app shell) re-run
   * the sim when the WASM lands, instead of serving table numbers
   * forever. Fires once per transition to 'ready' (ensureCoolprop
   * success or the setCoolpropModule seam); registering while already
   * ready invokes the callback immediately. Callback errors are
   * swallowed: a subscriber must never break the loader. */
  var cpReadyCbs = [];
  function fireCpReady() {
    var cbs = cpReadyCbs; cpReadyCbs = [];
    cbs.forEach(function (cb) { try { cb(cp.mod); } catch (e) { /* subscriber error: loader stays healthy */ } });
  }
  function onCoolpropReady(fn) {
    if (typeof fn !== 'function') return;
    if (cp.state === 'ready') { try { fn(cp.mod); } catch (e) { /* see fireCpReady */ } return; }
    cpReadyCbs.push(fn);
  }

  /* QA3 (Gemini HIGH-1): an Emscripten abort() poisons the whole
   * module — afterwards every embind call throws memory-access
   * errors forever, so a 'ready' status would be a lie and every
   * lookup would pointlessly re-enter the dead module (probed:
   * ~1500-2000 INCOMP factory throws, or ~668 update throws at
   * impossible states, kill the vendored build). Detect abort-class
   * throws anywhere on the CP surface and unload to 'failed'
   * (failAt stamps the throttled retry — a fresh module heals it).
   * Separately, memoize INCOMP-unsupported per module instance:
   * one factory('INCOMP', ...) throw is honest domain signalling,
   * repeated throws are what accumulate the fatal state. */
  function cpAbortError(e) {
    if (!e) return false;
    if (e.name === 'RuntimeError') return true;
    return /Aborted|memory access out of bounds/i.test(((e && e.message) || e) + '');
  }
  function poisonCoolprop(e) {
    if (cp.state !== 'ready') return;
    cp.state = 'failed'; cp.mod = null; cp.promise = null; cp.incompDead = false;
    cp.err = 'CoolProp WASM aborted and was unloaded: ' + (((e && e.message) || e) + '').slice(0, 160);
    cp.failAt = Date.now();
  }

  function ensureCoolprop() {
    if (cp.state === 'ready') return Promise.resolve(cp.mod);
    if (cp.state === 'loading') return cp.promise;
    if (cp.state === 'failed') {
      /* QA2 P10-06: throttled retry — a failed load re-kicks at most
       * once per 30 s on subsequent use (failAt=0 from a Node reset is
       * immediately retry-eligible). A still-failing host re-fails
       * into the same throttle instead of hammering, and the tables
       * keep serving meanwhile. */
      if (Date.now() - cp.failAt < 30000) return Promise.resolve(null);
      /* Node hosts (no document, no loader seam) stay 'failed' — the
       * documented contract: the backend never kicks without a real
       * browser script load or an injected loader (P5-01 lock). */
      if (!cp.loader && typeof document === 'undefined') return Promise.resolve(null);
      cp.state = 'idle'; cp.err = null;
    }
    cp.state = 'loading';
    var loader = cp.loader || defaultCoolpropLoader, p;
    try { p = loader(); } catch (e) { p = Promise.reject(e); }
    cp.promise = Promise.resolve(p).then(function (m) {
      /* P8-03: a seam may have installed a module (or reset the loader)
       * while this load was in flight — completion must never clobber
       * a state that is no longer 'loading'. */
      if (cp.state !== 'loading') return cp.mod;
      if (m && typeof m.PropsSI === 'function') { cp.mod = m; cp.state = 'ready'; cp.err = null; cp.failAt = 0; cp.incompDead = false; fireCpReady(); return m; }
      cp.state = 'failed'; cp.err = 'CoolProp module has no PropsSI'; cp.failAt = Date.now(); cp.mod = null; return null;
    }, function (e) {
      if (cp.state !== 'loading') return cp.mod;
      cp.state = 'failed'; cp.err = (e && e.message) || String(e); cp.failAt = Date.now(); cp.mod = null; return null;
    });
    return cp.promise;
  }
  /* Test/embedding seams (synchronous and deterministic — the test suite
   * is sync): setCoolpropModule installs an already-loaded module
   * (state 'ready'); setCoolpropLoader installs an async loader and
   * resets to 'idle' so the next prefetch/properties call kicks it
   * (loader=null restores the browser default). */
  function setCoolpropModule(m) {
    if (!m || typeof m.PropsSI !== 'function') return { ok: false, error: 'setCoolpropModule: a module with PropsSI(key, in1, v1, in2, v2, fluid) is required' };
    cp.mod = m; cp.state = 'ready'; cp.err = null; cp.failAt = 0; cp.incompDead = false; cp.promise = Promise.resolve(m);
    fireCpReady();
    return { ok: true };
  }
  function setCoolpropLoader(fn) {
    if (fn != null && typeof fn !== 'function') return { ok: false, error: 'setCoolpropLoader: a function or null is required' };
    cp.loader = fn || null; cp.mod = null; cp.promise = null; cp.incompDead = false;
    cp.state = (typeof document === 'undefined' && !cp.loader) ? 'failed' : 'idle';
    cp.err = cp.state === 'failed' ? 'CoolProp WASM needs a browser document (Node hosts inject a loader/module seam)' : null;
    return { ok: true };
  }
  function coolpropStatus() { return cp.state; }

  /* CoolProp phase index (PropsSI 'Phase'; enum probed against the
   * vendored build 2027-01-01, QA6): 0 liquid, 1 supercritical,
   * 2 supercritical-gas (above Tc, below Pc), 3 supercritical-liquid
   * (dense, liquid-like — probed ρ 955–1376 kg/m³), 4 critical point,
   * 5 gas/vapor, 6 two-phase, 7 unknown, 8 not imposed. Liquid
   * property calls accept 0 and 3 only; state() labels by kind. */
  function phaseKind(idx) {
    if (idx === 0) return 'liquid';
    if (idx === 3) return 'supercritical-liquid';
    if (idx === 1) return 'supercritical';
    if (idx === 2 || idx === 5) return 'gas';
    if (idx === 4) return 'critical-point';
    if (idx === 6) return 'two-phase';
    return 'unknown';
  }

  function coolpropLookup(fluid, state) {
    if (cp.state !== 'ready') { ensureCoolprop(); return null; } /* ensureCoolprop throttles failed-state retries internally */
    var tempC, concentration, pressurePa;
    try { tempC = state && state.temperatureC; concentration = state && state.concentration; pressurePa = state && state.pressurePa; } catch (e) { return null; } /* tables own the honest hostile-state error */
    if (typeof tempC !== 'number' || !Number.isFinite(tempC)) return null; /* tables own the honest range error */
    var M = cp.mod;
    var P = (typeof pressurePa === 'number' && Number.isFinite(pressurePa) && pressurePa > 0) ? pressurePa : 101325;
    var TK = tempC + 273.15;
    function propsI(key, fluidName) {
      try {
        var v = M.PropsSI(key, 'T', TK, 'P', P, fluidName);
        return (typeof v === 'number' && Number.isFinite(v) && v > 0) ? v : null; /* this glue returns Infinity on error (probed) */
      } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); return null; }
    }
    if (fluid.coolpropName) {
      /* QA8 (P18-02): water below the triple-point pressure gets the
       * same explicit refusal on the CoolProp path as the table
       * fallback (P17-03) — otherwise the sublimation-line Tsat
       * (-22.6 °C at 100 Pa, probed) produced a misleading
       * "above its saturation temperature" message. Water only:
       * refrigerant triple points differ. */
      if (fluid.id === 'water' && P < 611.657) {
        return { ok: false, error: 'Water at ' + tempC + ' °C and ' + P.toFixed(1) + ' Pa is below the triple-point pressure (611.657 Pa) — liquid water cannot exist there (sublimation region); no liquid properties. Raise the pressure above the triple point.' };
      }
      /* Saturation guard (A49 pressure input; generalized to all
       * registered HEOS fluids in slice 4): a plain HEOS fluid name
       * at (T,P) above Tsat(P) returns VAPOR properties (probed:
       * density 0.28 kg/m³ for Water at 120 °C/0.5 atm) — a silent
       * category error for a liquid call. Above saturation we fail
       * honestly; within 0.5 K of it the (T,P) flash root is
       * ambiguous, so the next backend answers (the water table for
       * Water; an honest no-fallback error for refrigerants).
       * Below, PropsSI is the liquid root. For pseudo-pure blends
       * Q=0 is the bubble point: liquid lives below it, and the
       * guard rejects the glide/two-phase span and superheated
       * vapor alike, as a liquid call requires. */
      var Tsat = null;
      try { var tv = M.PropsSI('T', 'P', P, 'Q', 0, fluid.coolpropName); if (typeof tv === 'number' && Number.isFinite(tv)) Tsat = tv; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); Tsat = null; }
      if (Tsat !== null) {
        if (TK > Tsat + 0.5) return { ok: false, error: fluid.name + ' at ' + tempC + ' °C and ' + Math.round(P) + ' Pa is above its saturation temperature (' + (Tsat - 273.15).toFixed(1) + ' °C at this pressure) — boiling/vapor, no liquid properties. Raise the pressure or lower the temperature.' };
        if (TK > Tsat - 0.5) {
          /* QA5 (P14-02): refrigerants have no table to defer to —
           * say near-saturation explicitly instead of falling
           * through to the misleading "CoolProp is not loaded"
           * error. Water keeps deferring to its table. */
          if (fluid.id !== 'water') return { ok: false, error: fluid.name + ' at ' + tempC + ' °C and ' + Math.round(P) + ' Pa is within 0.5 K of its saturation temperature (' + (Tsat - 273.15).toFixed(1) + ' °C at this pressure) — the (T,P) flash root is ambiguous there and no table fallback exists for this fluid, so no properties are returned. Move the temperature or pressure slightly off saturation.' };
          return null;
        }
      } else {
        /* QA5 (P14-01) + QA6 (P15-01): Tsat(P,Q=0) is unavailable
         * for pseudo-pure blends at low pressure (probed: R410A/
         * R407C return Infinity at ≤15 kPa while PropsSI(T,P)
         * happily returns the VAPOR root — density ~0.3 kg/m³ as
         * "liquid"), and above Pc generally. Decide by CoolProp's
         * Phase index instead (phaseKind: 0/3 liquid-like proceed,
         * all else rejects); if Phase is unavailable in this
         * build, cross-check Psat(T) (P ≤ Psat rejects). Only a
         * verified liquid root proceeds. */
        var phaseCp = null;
        try { var pv = M.PropsSI('Phase', 'T', TK, 'P', P, fluid.coolpropName); if (typeof pv === 'number' && Number.isFinite(pv)) phaseCp = pv; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); phaseCp = null; }
        if (phaseCp !== null) {
          /* QA6 (P15-01): full enum — 0 liquid and 3 supercritical-
           * liquid are dense liquid-like roots (probed) and proceed;
           * every other kind rejects with its own wording. */
          var kind = phaseKind(phaseCp);
          if (kind !== 'liquid' && kind !== 'supercritical-liquid') {
            var what = kind === 'supercritical' ? 'a supercritical fluid, not liquid'
              : kind === 'critical-point' ? 'at the critical point, not liquid'
              : kind === 'two-phase' ? 'in the two-phase saturation dome, not single-phase liquid'
              : kind === 'unknown' ? 'in an unverified CoolProp phase state, not verified liquid'
              : 'a gas/vapor, not liquid';
            return { ok: false, error: fluid.name + ' at ' + tempC + ' °C and ' + Math.round(P) + ' Pa is ' + what + ' (CoolProp phase index ' + Math.round(phaseCp) + ', ' + kind + '; saturation temperature unavailable at this pressure) — no liquid properties. Raise the pressure or lower the temperature.' };
          }
        } else {
          var Psat = null;
          try { var qv = M.PropsSI('P', 'T', TK, 'Q', 0, fluid.coolpropName); if (typeof qv === 'number' && Number.isFinite(qv)) Psat = qv; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); Psat = null; }
          if (Psat !== null) {
            if (P <= Psat) return { ok: false, error: fluid.name + ' at ' + tempC + ' °C and ' + Math.round(P) + ' Pa is at or below its saturation pressure (' + Math.round(Psat) + ' Pa at ' + tempC + ' °C) — boiling/vapor, no liquid properties. Raise the pressure or lower the temperature.' };
          } else if (fluid.id !== 'water') {
            return { ok: false, error: fluid.name + ' liquid state could not be verified at ' + tempC + ' °C and ' + Math.round(P) + ' Pa (saturation/phase probes unavailable in the loaded CoolProp build) — no properties returned rather than risk vapor values. No substitute fluid properties were used.' };
          } /* water: both probes unavailable -> propsI below, as before (table semantics own the edge) */
        }
      }
      var d = propsI('Dmass', fluid.coolpropName), mu = propsI('V', fluid.coolpropName), c = propsI('CPMASS', fluid.coolpropName);
      if (d === null || mu === null || c === null) return null;
      return { ok: true, fluidId: fluid.id, temperatureC: tempC, pressurePa: P,
        densityKgM3: d, dynamicViscosityPaS: mu, kinematicViscosityM2S: mu / d,
        cpJkgK: c, backend: 'coolprop',
        source: 'CoolProp HEOS ' + fluid.coolpropName + ' (vendored WASM build)' };
    }
    if (GLYCOL_MODELS[fluid.id]) {
      /* Tables validate first (composition/range/freeze errors stay
       * single-sourced); CoolProp INCOMP then supplies the values when
       * the loaded build provides MEG/PG mixtures, at the same mass
       * fraction the tables used. No INCOMP -> the table result in hand
       * is returned (backend 'tables' — accurate provenance). */
      var t = tableLookup(fluid, state);
      if (!t || !t.ok) return t;
      var mf = t.concentrationMassPct / 100;
      if (cp.incompDead) return t; /* memo: INCOMP proven unsupported on this module (P11-01) */
      var base = (fluid.id === 'ethylene-glycol' ? 'MEG[' : 'PG[') + mf + ']';
      var names = [base, base + '|liquid'], d2 = null, mu2 = null, c2 = null;
      for (var i = 0; i < names.length && d2 === null; i++) {
        d2 = propsI('Dmass', names[i]); mu2 = propsI('V', names[i]); c2 = propsI('CPMASS', names[i]);
        if (d2 === null || mu2 === null || c2 === null) { d2 = mu2 = c2 = null; }
      }
      if (d2 === null) return t;
      return { ok: true, fluidId: fluid.id, temperatureC: tempC, pressurePa: P,
        concentration: t.concentration, concentrationMassPct: t.concentrationMassPct,
        densityKgM3: d2, dynamicViscosityPaS: mu2, kinematicViscosityM2S: mu2 / d2,
        cpJkgK: c2, freezingPointC: t.freezingPointC, backend: 'coolprop',
        source: 'CoolProp INCOMP (vendored WASM build); freeze point from Melinder fit' };
    }
    return null; /* brine: no specific fluid registered (no working INCOMP/table source in JS builds — P12-01) */
  }

  /* QA2 (load cost): NO idle prefetch — the 6.5 MB WASM downloads on
   * first use only (first properties()/state() call, or an explicit
   * prefetch()). Until it lands the tables serve; the app shell
   * re-runs the sim on load completion (app.js refresh hook). */

  /* Backend chain, rank ascending (lower tried first). 'coolprop' at
   * rank 0 is PRIMARY (Phase 5, A49); 'tables' at rank 100 is the
   * FALLBACK. A backend lookup returns a result object (handled) or
   * null (fall through); throwing lookups fall through too. */
  var backends = [];
  function registerBackend(name, rank, lookup) {
    if (typeof name !== 'string' || !name || !Number.isFinite(rank) || typeof lookup !== 'function') {
      return { ok: false, error: 'registerBackend: name (non-empty string), rank (finite number) and lookup (function) are required' };
    }
    unregisterBackend(name);
    backends.push({ name: name, rank: rank, lookup: lookup });
    backends.sort(function (a, b) { return a.rank - b.rank; });
    return { ok: true };
  }
  function unregisterBackend(name) {
    for (var i = backends.length - 1; i >= 0; i--) if (backends[i].name === name) backends.splice(i, 1);
    return { ok: true };
  }
  registerBackend('tables', 100, tableLookup);
  registerBackend('coolprop', 0, coolpropLookup);

  /* properties(fluidId, state) -> {ok:true, fluidId, temperatureC,
   *   densityKgM3, dynamicViscosityPaS, kinematicViscosityM2S, cpJkgK,
   *   backend, source, ...} or {ok:false, error}. State:
   *   {temperatureC, concentration?, pressurePa?} — concentration is the
   *   glycol volume fraction 0–0.6 (required for glycol fluids, ignored
   *   for water). pressurePa is the stated absolute pressure (Pa, Phase
   *   5/A49): the coolprop backend evaluates at it (absent/invalid ->
   *   1 atm = 101325 Pa, echoed as result.pressurePa on coolprop
   *   results); the fallback tables ignore pressure and carry no
   *   pressure field (documented A8 neglect, fallback only). */
  function properties(fluidId, state) {
    var fluid = byId(fluidId);
    if (!fluid) return { ok: false, error: 'Unknown fluid "' + (typeof fluidId === 'string' ? fluidId : 'unknown') + '".' }; /* hostile ids (Symbol/null-proto) must not throw here (EQ-02) */
    for (var i = 0; i < backends.length; i++) {
      var r = null;
      try { r = backends[i].lookup(fluid, state); } catch (e) { r = null; }
      /* Accept only well-formed results: a buggy primary backend returning
       * junk (42, 'hello', {}) falls through to the next backend instead
       * of poisoning callers (audit R15). */
      if (r && typeof r === 'object' && typeof r.ok === 'boolean') return r;
    }
    return { ok: false, error: fluid.name + ' properties are not available yet: requires ' +
      fluid.requires + '. No substitute fluid properties were used.' };
  }

  /* Room-air psychrometrics (A49) — vendored official PsychroLib JS
   * (js/psychrolib.js, classic-script global `psychrolib`, MIT; see
   * THIRD_PARTY_NOTICES.md). Pressure-explicit: barometric pressure is
   * a physical input to every humidity quantity and defaults to
   * sea-level standard atmosphere (101325 Pa) ONLY when the caller
   * states none — altitude sites pass their real pressure, which is
   * what makes room design altitude-correct by construction. SI
   * throughout: humidity ratio kg/kg, enthalpy J/kg, temperatures °C.
   * PsychroLib throws on out-of-range RH but silently garbage-answers
   * negative pressure (both probed 2027-01-01), so all inputs are
   * validated here before it is touched. */
  var psychroReady = false;
  function airProperties(state) {
    var temperatureC, relativeHumidity, pressurePa;
    try { temperatureC = state && state.temperatureC; relativeHumidity = state && state.relativeHumidity; pressurePa = state && state.pressurePa; } catch (e) {
      return { ok: false, error: 'Air state could not be read (throwing property access).' };
    }
    if (typeof temperatureC !== 'number' || !Number.isFinite(temperatureC)) return { ok: false, error: 'airProperties needs a numeric temperatureC (°C).' };
    if (typeof relativeHumidity !== 'number' || !Number.isFinite(relativeHumidity) || relativeHumidity < 0 || relativeHumidity > 1) return { ok: false, error: 'airProperties needs relativeHumidity as a fraction 0–1.' };
    if (pressurePa != null && (typeof pressurePa !== 'number' || !Number.isFinite(pressurePa) || pressurePa <= 0)) return { ok: false, error: 'airProperties pressurePa must be a positive number (Pa) when stated.' };
    var P = pressurePa != null ? pressurePa : 101325;
    var PR = global.psychrolib || null;
    if (!PR || typeof PR.GetHumRatioFromRelHum !== 'function') return { ok: false, error: 'PsychroLib is not loaded (js/psychrolib.js). Air state was NOT estimated.' };
    /* Validity envelope (QA round 2, P9-01 — probed): PsychroLib silently
     * floors humidity ratio at 1e-7 for physically impossible states
     * (vapor partial pressure ≥ barometric: e.g. 100 °C saturated or
     * 200 °C/50% at 1 atm — true W is unbounded there) and extrapolates
     * far beyond near-atmospheric use (100 atm "worked"). Reject both
     * honestly instead of returning floor/extrapolated numbers. The
     * guards use PsychroLib's own saturation vapor pressure, so the
     * boundary fuzz is the library's own (~0.1%). */
    if (P > 200000) return { ok: false, error: 'airProperties is a near-atmospheric room-air facade; pressurePa must be ≤ 200000 Pa (got ' + P + ').' };
    /* QA3 (Gemini HIGH-2): the unit system MUST be initialized before
     * any PsychroLib computation — on a fresh instance
     * GetVapPresFromRelHum throws "UnitSystem is undefined", which
     * the pv catch below would swallow, silently bypassing the
     * saturation guard on the very first call (probed: returned the
     * W=1e-7 floor garbage). Rechecking GetUnitSystem every call
     * also covers a swapped/fresh psychrolib global. */
    if (!psychroReady || (typeof PR.GetUnitSystem === 'function' && PR.GetUnitSystem() !== PR.SI)) {
      PR.SetUnitSystem(PR.SI); psychroReady = true;
    }
    var pv = null;
    try { pv = PR.GetVapPresFromRelHum(temperatureC, relativeHumidity, P); } catch (e) { pv = null; }
    if (pv !== null && !(typeof pv === 'number' && Number.isFinite(pv))) pv = null;
    if (pv !== null && pv >= P) return { ok: false, error: 'Air state is beyond saturation at this pressure (water vapor partial pressure ' + Math.round(pv) + ' Pa ≥ barometric ' + Math.round(P) + ' Pa) — no such moist-air state exists.' };
    try {
      var W, h, Tdp, Twb;
      if (relativeHumidity === 0) {
        /* P8-02: PsychroLib's dew-point-from-RH throws at exactly zero
         * vapor pressure (probed), but RH=0 is a stated, valid input.
         * Evaluate at W=0 exactly; the dew point is undefined (null)
         * rather than failing the whole call. */
        W = 0;
        h = PR.GetMoistAirEnthalpy(temperatureC, 0);
        Tdp = null;
        Twb = PR.GetTWetBulbFromHumRatio(temperatureC, 0, P);
      } else {
        W = PR.GetHumRatioFromRelHum(temperatureC, relativeHumidity, P);
        h = PR.GetMoistAirEnthalpy(temperatureC, W);
        try { Tdp = PR.GetTDewPointFromRelHum(temperatureC, relativeHumidity, P); }
        catch (e2) {
          /* P9-02: below PsychroLib's dew-point vapor-pressure validity
           * floor (probed: pv≈3e-6 Pa throws, 0.3 Pa works) the dew point
           * is undefined for facade purposes — null, not a failed call —
           * while a throw at non-trivial vapor pressure is a real
           * evaluation failure and propagates to the outer handler. */
          if (pv !== null && pv < 1) Tdp = null; else throw e2;
        }
        Twb = PR.GetTWetBulbFromRelHum(temperatureC, relativeHumidity, P);
      }
      var vals = [W, h, Twb];
      for (var i = 0; i < vals.length; i++) if (typeof vals[i] !== 'number' || !Number.isFinite(vals[i])) throw new Error('non-finite psychrometric value');
      if (Tdp !== null && (typeof Tdp !== 'number' || !Number.isFinite(Tdp))) throw new Error('non-finite psychrometric value');
      /* Cross-check (Phase 5 slice 2a): when CoolProp is ready, its
       * HAPropsSI humid-air backend (same vendored build) independently
       * evaluates humidity ratio + enthalpy at this state. PsychroLib
       * remains primary (A49); the cross-check is reported, never
       * substituted. CoolProp absent/failing -> null, honestly. */
      var cross = null;
      if (cp.state === 'ready' && cp.mod && typeof cp.mod.HAPropsSI === 'function') {
        try {
          var Wc = cp.mod.HAPropsSI('W', 'T', temperatureC + 273.15, 'P', P, 'R', relativeHumidity);
          var Hc = cp.mod.HAPropsSI('H', 'T', temperatureC + 273.15, 'P', P, 'R', relativeHumidity);
          if (typeof Wc === 'number' && Number.isFinite(Wc) && typeof Hc === 'number' && Number.isFinite(Hc)) {
            cross = { humidityRatioKgKg: Wc, enthalpyJkg: Hc, backend: 'coolprop' };
          }
        } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); cross = null; }
      }
      return { ok: true, temperatureC: temperatureC, relativeHumidity: relativeHumidity, pressurePa: P,
        humidityRatioKgKg: W, enthalpyJkg: h, dewPointC: Tdp, wetBulbC: Twb, coolpropCrossCheck: cross,
        source: 'PsychroLib (vendored official JS, ASHRAE 2017 Fundamentals Ch.1)' };
    } catch (e) {
      return { ok: false, error: 'PsychroLib could not evaluate this air state: ' + ((e && e.message) || e) };
    }
  }

  /* Phase 5 slice 2a (A49) — full CoolProp AbstractState access.
   * properties() answers the liquid-design question; state() is the
   * general (T,P,h,s,Q) state solver refrigeration-cycle modules will
   * build on: exactly one state variable beside pressure (pressure
   * defaults to 1 atm when unstated) —
   *   {temperatureC} PT · {enthalpyJkg} HmassP · {entropyJkgK} PSmass ·
   *   {quality} PQ.
   * There is deliberately NO table fallback: the Melinder/saturation
   * tables cannot supply h/s/phase, so an unloaded CoolProp fails
   * honestly here. Phase label: Q() in [0,1] -> 'two-phase'; otherwise
   * the single-phase side is decided against Tsat(P) ('liquid' /
   * 'gas' / 'near-saturation' within 0.5 K; when Tsat is unavailable
   * — low-pressure blends — by CoolProp's Phase index via
   * phaseKind() ('liquid' / 'supercritical-liquid' / 'supercritical'
   * / 'gas' / 'critical-point' / 'two-phase' / 'unknown', QA5 P14-03
   * + QA6 P15-01; 'single-phase' only when both probes are
   * unavailable in the loaded build). Probed glue
   * quirks (2027-01-01): phase() returns
   * an empty object and first/second_partial_deriv throw in embind
   * enum marshalling — derivatives are therefore NOT exposed yet
   * rather than faked. Glycol states ride INCOMP at the same mass
   * fraction as properties(); this build lacks INCOMP, so they fail
   * honestly until the official build swap (A49 addendum). */
  function fluidState(fluidId, input) {
    var fluid = byId(fluidId);
    if (!fluid) return { ok: false, error: 'Unknown fluid "' + (typeof fluidId === 'string' ? fluidId : 'unknown') + '".' };
    if (cp.state !== 'ready' || !cp.mod) {
      ensureCoolprop(); /* kicks idle loads; failed-state retries are throttled inside */
      return { ok: false, error: 'CoolProp is not loaded yet (status: ' + cp.state + ') — state() has no table fallback; use properties() for liquid design values meanwhile.' };
    }
    var temperatureC, pressurePa, enthalpyJkg, entropyJkgK, quality, concentration;
    try {
      temperatureC = input && input.temperatureC; pressurePa = input && input.pressurePa;
      enthalpyJkg = input && input.enthalpyJkg; entropyJkgK = input && input.entropyJkgK;
      quality = input && input.quality; concentration = input && input.concentration;
    } catch (e) { return { ok: false, error: 'State input could not be read (throwing property access).' }; }
    function num(v) { return (typeof v === 'number' && Number.isFinite(v)) ? v : null; }
    var T = num(temperatureC), P = num(pressurePa), H = num(enthalpyJkg), S = num(entropyJkgK), Q = num(quality);
    if (pressurePa != null && P === null) return { ok: false, error: 'state() pressurePa must be a finite number when stated.' };
    if (P !== null && P <= 0) return { ok: false, error: 'state() pressurePa must be positive.' };
    if (Q !== null && (Q < 0 || Q > 1)) return { ok: false, error: 'state() quality must be within 0–1.' };
    var stated = [];
    if (T !== null) stated.push('temperatureC'); if (H !== null) stated.push('enthalpyJkg');
    if (S !== null) stated.push('entropyJkgK'); if (Q !== null) stated.push('quality');
    var Puse = P !== null ? P : 101325;
    var pair = null, v1 = null, v2 = null;
    if (stated.length === 1 && T !== null) { pair = 'PT_INPUTS'; v1 = Puse; v2 = T + 273.15; }
    else if (stated.length === 1 && H !== null) { pair = 'HmassP_INPUTS'; v1 = H; v2 = Puse; }
    else if (stated.length === 1 && S !== null) { pair = 'PSmass_INPUTS'; v1 = Puse; v2 = S; }
    else if (stated.length === 1 && Q !== null) { pair = 'PQ_INPUTS'; v1 = Puse; v2 = Q; }
    else return { ok: false, error: 'state() needs exactly one state variable beside pressure — temperatureC, enthalpyJkg, entropyJkgK or quality (got ' + (stated.length ? stated.join(', ') : 'none') + ').' };
    var M = cp.mod, backendName = 'HEOS', fluidName = null;
    if (fluid.coolpropName) fluidName = fluid.coolpropName; /* HEOS pure/blend: water + slice-4 refrigerants */
    else if (GLYCOL_MODELS[fluid.id]) {
      var model = GLYCOL_MODELS[fluid.id];
      if (typeof concentration !== 'number' || !Number.isFinite(concentration) || concentration < 0 || concentration > 0.6) {
        return { ok: false, error: fluid.name + ' state() needs a concentration (volume fraction 0–0.6, e.g. 0.3 for 30 vol%); got ' +
          (typeof concentration === 'number' ? concentration : 'a non-numeric value') + '.' };
      }
      var mf = glycolMassFrac(model, concentration);
      if (mf > 0.6) return { ok: false, error: fluid.name + ' at ' + Math.round(concentration * 100) + ' vol% exceeds the 60 mass% correlation limit.' };
      backendName = 'INCOMP';
      fluidName = (fluid.id === 'ethylene-glycol' ? 'MEG[' : 'PG[') + mf + ']';
    } else {
      return { ok: false, error: fluid.name + ' state() needs a specific CoolProp fluid; ' + fluid.requires + '. No substitute state was computed.' };
    }
    /* QA3 (P11-01): never re-enter a proven-unsupported INCOMP
     * factory on this module — repeated throws poison the WASM. */
    if (backendName === 'INCOMP' && cp.incompDead) {
      return { ok: false, error: 'CoolProp INCOMP mixtures are not available in the loaded build (unsupported on this module, probed once — not retried). Glycol state() needs the official CoolProp build; use properties() (Melinder tables) meanwhile.' };
    }
    var A = null;
    try { A = M.factory(backendName, fluidName); } catch (e) {
      if (backendName === 'INCOMP') cp.incompDead = true;
      if (cpAbortError(e)) poisonCoolprop(e);
      return { ok: false, error: 'CoolProp could not initialise ' + fluid.name + ' (' + backendName + ') in the loaded build: ' + (((e && e.message) || e) + '').slice(0, 160) };
    }
    if (!A || typeof A.update !== 'function') {
      try { if (A && typeof A.delete === 'function') A.delete(); } catch (e) { /* best-effort */ }
      return { ok: false, error: 'CoolProp factory returned no usable state object for ' + fluid.name + '.' };
    }
    /* QA2 P10-03: embind AbstractState objects MUST be delete()d —
     * leaking them exhausts WASM memory (measured externally:
     * std::bad_alloc after ~1900 state() calls). Every path after
     * factory creation funnels through this finally. */
    try {
      try { A.update(M.input_pairs[pair], v1, v2); } catch (e) {
        if (cpAbortError(e)) poisonCoolprop(e);
        return { ok: false, error: 'CoolProp could not evaluate ' + fluid.name + ' at the stated state: ' + (((e && e.message) || e) + '').slice(0, 200) };
      }
      function out(fn) {
        try { var v = A[fn](); return (typeof v === 'number' && Number.isFinite(v)) ? v : null; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); return null; }
      }
      var Tactual = out('T'), Pactual = out('p'), rho = out('rhomass');
      if (Tactual === null || Pactual === null || rho === null) {
        return { ok: false, error: 'CoolProp returned no usable state for ' + fluid.name + ' at the stated inputs.' };
      }
      var Qactual = out('Q');
      var twoPhase = (Qactual !== null && Qactual >= 0 && Qactual <= 1);
      var Tc = out('T_critical'), Pc = out('p_critical');
      /* QA7 (P17-02): at the critical point the EOS homogeneous
       * derivatives are model artifacts (probed real: water at
       * Tc/Pc returns cp = -698394 J/kgK) and Tsat(Pc) = Tc makes
       * the deadband mislabel it 'near-saturation' — classify
       * explicitly and null the homogeneous set, as for two-phase. */
      var atCrit = (!twoPhase && Tc !== null && Pc !== null &&
        Math.abs(Tactual - Tc) <= 1 && Math.abs(Pactual - Pc) <= 0.01 * Pc);
      var phaseLabel = 'single-phase';
      if (twoPhase) phaseLabel = 'two-phase';
      else if (atCrit) phaseLabel = 'critical-point';
      else {
        var Tsat = null;
        try { var tv = M.PropsSI('T', 'P', Pactual, 'Q', 0, fluidName); if (typeof tv === 'number' && Number.isFinite(tv)) Tsat = tv; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); Tsat = null; }
        if (Tsat !== null) phaseLabel = (Tactual < Tsat - 0.5) ? 'liquid' : (Tactual > Tsat + 0.5 ? 'gas' : 'near-saturation');
        else {
          /* QA5 (P14-03): Tsat(P) unavailable (low-pressure blends
           * probe Infinity) — classify by CoolProp's Phase index
           * (probed: 0 liquid, 1 supercritical, 2 gas above Tc,
           * 5 vapor) instead of the meaningless 'single-phase'. */
          var phaseCp = null;
          try { var pv = M.PropsSI('Phase', 'T', Tactual, 'P', Pactual, fluidName); if (typeof pv === 'number' && Number.isFinite(pv)) phaseCp = pv; } catch (e) { if (cpAbortError(e)) poisonCoolprop(e); phaseCp = null; }
          if (phaseCp !== null) phaseLabel = phaseKind(phaseCp); /* QA6: full enum incl. supercritical-liquid/critical-point/two-phase/unknown */
        }
      }
      var mm = out('molar_mass');
      /* QA2 P10-02: the vendored glue's molar_mass() returns kg/mol
       * (probed: water 0.018015268), unlike the C++ API's kg/kmol —
       * this field is named KgKmol, so convert (x1000). */
      return { ok: true, fluidId: fluid.id, backend: 'coolprop', inputPair: pair,
        source: 'CoolProp AbstractState (vendored WASM build)',
        temperatureC: Tactual - 273.15, pressurePa: Pactual, densityKgM3: rho,
        enthalpyJkg: out('hmass'), entropyJkgK: out('smass'),
        /* QA2/QA7: homogeneous cp/cv/viscosity/conductivity/Prandtl
         * inside the saturation dome or at the critical point are
         * model artifacts — null in two-phase and at-critical. */
        cpJkgK: (twoPhase || atCrit) ? null : out('cpmass'), cvJkgK: (twoPhase || atCrit) ? null : out('cvmass'),
        dynamicViscosityPaS: (twoPhase || atCrit) ? null : out('viscosity'),
        thermalConductivityWmK: (twoPhase || atCrit) ? null : out('conductivity'),
        prandtl: (twoPhase || atCrit) ? null : out('Prandtl'),
        quality: twoPhase ? Qactual : null, phase: phaseLabel,
        molarMassKgKmol: mm === null ? null : mm * 1000, acentricFactor: out('acentric_factor'),
        criticalTemperatureC: Tc === null ? null : Tc - 273.15, criticalPressurePa: Pc };
    } finally {
      try { if (A && typeof A.delete === 'function') A.delete(); } catch (e) { /* best-effort */ }
    }
  }

  /* Phase 5 slice 2b (A49) — site pressure <-> elevation, ISA standard
   * atmosphere troposphere barometric formula:
   *   P(h) = 101325 · (1 − 2.25577e-5 · h)^5.25588   [Pa, h in m]
   * defined for −500..11000 m (below/above that the troposphere model
   * is out of range and we fail honestly instead of extrapolating).
   * The app keeps pressureKpa (canonical kPa) and siteElevationM as
   * mutually-consistent scenario mirrors — editing either field
   * recomputes the other through these helpers; sim assembly always
   * consumes pressure (option 2, direct pressure, is the default
   * mode; elevation is the convenience converter, owner decision
   * 2027-01-01). QA2 semantics (Gemini P10-05): pressureKpa is the
   * LOOP (system) pressure the backend saturation guard consumes;
   * elevation converts to the ISA AMBIENT pressure at the site,
   * which is the default loop-pressure assumption only — a
   * pressurized loop at altitude must state its loop pressure in
   * the Pressure field directly (cap raised to 2000 kPa, QA2).
   * Pressures outside the ISA troposphere band (≈22.6–107.5 kPa)
   * have no elevation mirror ('—' in the UI; stored value kept).
   * Reference: ISA table — 1000 m = 89 874.6 Pa,
   * 2000 m = 79 495.2 Pa, 3000 m = 70 108.5 Pa (locked in §82). */
  var ISA_P0 = 101325, ISA_LAPSE = 2.25577e-5, ISA_EXP = 5.25588, ISA_HMIN = -500, ISA_HMAX = 11000;
  function pressurePaFromElevation(elevationM) {
    if (typeof elevationM !== 'number' || !Number.isFinite(elevationM)) {
      return { ok: false, error: 'pressurePaFromElevation needs a finite elevation in metres; got ' +
        (typeof elevationM === 'number' ? elevationM : typeof elevationM) + '.' };
    }
    if (elevationM < ISA_HMIN || elevationM > ISA_HMAX) {
      return { ok: false, error: 'ISA troposphere barometric formula is defined for −500..11000 m; got ' + elevationM + ' m.' };
    }
    return { ok: true, elevationM: elevationM,
      pressurePa: ISA_P0 * Math.pow(1 - ISA_LAPSE * elevationM, ISA_EXP),
      source: 'ISA standard atmosphere (troposphere barometric formula)' };
  }
  function elevationFromPressurePa(pressurePa) {
    if (typeof pressurePa !== 'number' || !Number.isFinite(pressurePa) || pressurePa <= 0) {
      return { ok: false, error: 'elevationFromPressurePa needs a positive finite pressure in Pa.' };
    }
    var h = (1 - Math.pow(pressurePa / ISA_P0, 1 / ISA_EXP)) / ISA_LAPSE;
    /* Boundary epsilon (P8-01): the forward formula's own boundary
     * pressures invert to −500.0000000000028 / 11000.000000001 m
     * (float dust) — tolerate 1e-6 m and clamp, rather than rejecting
     * the exact boundaries the forward direction accepts. */
    if (h < ISA_HMIN - 1e-6 || h > ISA_HMAX + 1e-6) {
      return { ok: false, error: 'Pressure ' + Math.round(pressurePa) + ' Pa corresponds to ' + Math.round(h) +
        ' m — outside the ISA troposphere range (−500..11000 m).' };
    }
    h = Math.min(ISA_HMAX, Math.max(ISA_HMIN, h));
    return { ok: true, pressurePa: pressurePa, elevationM: h,
      source: 'ISA standard atmosphere (troposphere barometric formula, inverted)' };
  }

  /* Frozen reference data (audit R7): byId hands out live entries. */
  FLUIDS.forEach(function (f) { Object.freeze(f); });
  Object.freeze(FLUIDS);
  WATER_TABLE.forEach(function (r) { Object.freeze(r); });
  Object.freeze(WATER_TABLE);
  Object.keys(GLYCOL_MODELS).forEach(function (id) {
    var m = GLYCOL_MODELS[id];
    ['freeze', 'density', 'cp', 'viscExp'].forEach(function (k) {
      m[k].forEach(function (row) { Object.freeze(row); });
      Object.freeze(m[k]);
    });
    Object.freeze(m);
  });
  Object.freeze(GLYCOL_MODELS);

  var api = { FLUIDS: FLUIDS, byId: byId, properties: properties, WATER_TABLE: WATER_TABLE,
    registerBackend: registerBackend, unregisterBackend: unregisterBackend,
    airProperties: airProperties, state: fluidState,
    prefetch: ensureCoolprop, coolpropStatus: coolpropStatus, onCoolpropReady: onCoolpropReady,
    setCoolpropModule: setCoolpropModule, setCoolpropLoader: setCoolpropLoader,
    pressurePaFromElevation: pressurePaFromElevation, elevationFromPressurePa: elevationFromPressurePa };
  global.PID_FLUIDS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
