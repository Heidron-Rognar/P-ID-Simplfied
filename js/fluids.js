/* Working-fluid properties — Phase 1 foundation (see AGENTS.md §5).
 *
 * Pure and DOM-free (window.PID_FLUIDS / module.exports), like routing.js
 * and calc.js. Lookups run through a rank-ordered BACKEND chain: the
 * built-in 'tables' backend (rank 100) is the FALLBACK — water from the
 * saturated-liquid table (ASHRAE Fundamentals), glycol-water mixtures
 * from the Melinder (2010) correlations (the same polynomials CoolProp's
 * incompressible backend evaluates). The designated PRIMARY backend is
 * CoolProp (Phase 5): it registers at a lower rank and takes over every
 * fluid without callers changing. Brines and refrigerants have no table
 * source and stay explicitly unsupported until then — no calculation may
 * silently substitute water properties for another fluid (Assumptions A8).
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
    { id: 'water', name: 'Water', supported: true,
      source: 'Saturated-liquid water table, linear interpolation (ASHRAE Fundamentals)' },
    { id: 'ethylene-glycol', name: 'Ethylene glycol / water', supported: true,
      source: 'Melinder (2010) correlations via fallback table backend' },
    { id: 'propylene-glycol', name: 'Propylene glycol / water', supported: true,
      source: 'Melinder (2010) correlations via fallback table backend' },
    { id: 'brine', name: 'Brine', supported: false,
      requires: 'CoolProp integration (Phase 5)' },
    { id: 'refrigerant', name: 'Refrigerant', supported: false,
      requires: 'CoolProp integration (Phase 5)' }
  ];

  function byId(id) {
    for (var i = 0; i < FLUIDS.length; i++) if (FLUIDS[i].id === id) return FLUIDS[i];
    return null;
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

  /* The fallback table backend. Returns a result object for fluids it can
   * serve (water, glycols — including honest ok:false range/composition
   * errors) and null for fluids with no table source (brine, refrigerant),
   * letting properties() fall through to the unsupported message. */
  function tableLookup(fluid, state) {
    var tempC, concentration;
    try { tempC = state && state.temperatureC; concentration = state && state.concentration; } catch (e) {
      return { ok: false, error: 'Fluid state could not be read (throwing property access).' };
    }
    if (fluid.id === 'water') {
      var w = interpolateWater(tempC);
      if (!w) return { ok: false, error: 'Water properties are tabulated for 0–100 °C; got ' +
        (typeof tempC === 'number' ? tempC : 'a non-numeric value') + ' °C.' };
      return { ok: true, fluidId: fluid.id, temperatureC: +tempC,
        densityKgM3: w.density, dynamicViscosityPaS: w.dynamicViscosity,
        kinematicViscosityM2S: w.dynamicViscosity / w.density,
        cpJkgK: w.cp, backend: 'tables',
        source: fluid.source + ', linear interpolation in temperature' };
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
    var massFrac = (concentration * model.pureDensity20) /
      (concentration * model.pureDensity20 + (1 - concentration) * 998.2);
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
      source: 'Melinder (2010) correlations (fallback backend; CoolProp primary at Phase 5)' };
  }

  /* Backend chain, rank ascending (lower tried first). 'tables' sits at
   * rank 100 as the FALLBACK by design: Phase 5 registers CoolProp at a
   * lower rank and it becomes primary for every fluid — callers and the
   * result shape do not change. A backend lookup returns a result object
   * (handled) or null (fall through); throwing lookups fall through too. */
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

  /* properties(fluidId, state) -> {ok:true, fluidId, temperatureC,
   *   densityKgM3, dynamicViscosityPaS, kinematicViscosityM2S, cpJkgK,
   *   backend, source, ...} or {ok:false, error}. State:
   *   {temperatureC, concentration?} — concentration is the glycol volume
   *   fraction 0–0.6 (required for glycol fluids, ignored for water).
   *   Pressure does not affect the fallback liquid correlations. */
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
    registerBackend: registerBackend, unregisterBackend: unregisterBackend };
  global.PID_FLUIDS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
