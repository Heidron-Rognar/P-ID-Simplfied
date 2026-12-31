/* Working-fluid properties — Phase 1 foundation (see AGENTS.md §5).
 *
 * Pure and DOM-free (window.PID_FLUIDS / module.exports), like routing.js
 * and calc.js. Water liquid properties come from linear interpolation of
 * the standard saturated-liquid water table (ASHRAE Fundamentals,
 * saturated water properties; values consistent with common engineering
 * tables, e.g. Cengel & Cimbala). Glycol mixtures, brines, and
 * refrigerants are deliberately NOT approximated here: they return an
 * explicit unsupported result until the CoolProp integration lands, so no
 * calculation can silently substitute water properties for another fluid.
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
    [80, 972.8, 0.354e-3, 4196], [90, 965.3, 0.315e-3, 4205],
    [100, 958.4, 0.282e-3, 4216]
  ];

  var FLUIDS = [
    { id: 'water', name: 'Water', supported: true,
      source: 'Saturated-liquid water table, linear interpolation (ASHRAE Fundamentals)' },
    { id: 'ethylene-glycol', name: 'Ethylene glycol / water', supported: false,
      requires: 'CoolProp integration (Phase 1)' },
    { id: 'propylene-glycol', name: 'Propylene glycol / water', supported: false,
      requires: 'CoolProp integration (Phase 1)' },
    { id: 'brine', name: 'Brine', supported: false,
      requires: 'CoolProp integration (Phase 1)' },
    { id: 'refrigerant', name: 'Refrigerant', supported: false,
      requires: 'CoolProp integration (Phase 1)' }
  ];

  function byId(id) {
    for (var i = 0; i < FLUIDS.length; i++) if (FLUIDS[i].id === id) return FLUIDS[i];
    return null;
  }

  function interpolateWater(tempC) {
    var t = +tempC;
    if (!Number.isFinite(t) || t < 0 || t > 100) return null;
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
    var last = WATER_TABLE[WATER_TABLE.length - 1];
    return { density: last[1], dynamicViscosity: last[2], cp: last[3] };
  }

  /* properties(fluidId, state) -> {ok:true, fluidId, temperatureC,
   *   densityKgM3, dynamicViscosityPaS, kinematicViscosityM2S, cpJkgK, source}
   * or {ok:false, error}. State: {temperatureC, pressureKpa?, concentration?}.
   * For liquid water the properties are evaluated at the stated temperature
   * (saturated-liquid table); pressure/composition do not affect the table
   * values — that simplification is explicit in `source`. */
  function properties(fluidId, state) {
    var fluid = byId(fluidId);
    if (!fluid) return { ok: false, error: 'Unknown fluid "' + fluidId + '".' };
    if (!fluid.supported) {
      return { ok: false, error: fluid.name + ' properties are not available yet: requires ' +
        fluid.requires + '. No substitute fluid properties were used.' };
    }
    var tempC = state && state.temperatureC;
    var w = interpolateWater(tempC);
    if (!w) return { ok: false, error: 'Water properties are tabulated for 0–100 °C; got ' +
      tempC + ' °C.' };
    return { ok: true, fluidId: fluid.id, temperatureC: +tempC,
      densityKgM3: w.density, dynamicViscosityPaS: w.dynamicViscosity,
      kinematicViscosityM2S: w.dynamicViscosity / w.density,
      cpJkgK: w.cp, source: fluid.source + ', linear interpolation in temperature' };
  }

  var api = { FLUIDS: FLUIDS, byId: byId, properties: properties, WATER_TABLE: WATER_TABLE };
  global.PID_FLUIDS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
