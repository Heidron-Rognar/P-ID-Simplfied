/* Stage D1 — room design conditions and cooling-load engine (Research §1,
 * STAGE-D-SCOPE.md §3.1–§3.2, decisions S1–S6 confirmed 2027-01-02).
 *
 * Pure and DOM-free (window.PID_THERMAL / module.exports), like calc.js.
 * Every moist-air quantity comes from PID_FLUIDS.airProperties (vendored
 * PsychroLib, pressure-explicit, A49) — no air constants are hard-coded
 * except the ideal-gas gas constants and the ASHRAE humid-specific-heat
 * form, which are documented in Formula.md F23 / Assumptions.md A52.
 *
 * Honesty doctrine: every invalid or out-of-domain input returns
 * { ok:false, error } with a reason; a derived quantity that is not
 * defined for the stated inputs (e.g. SHR at zero/negative total load,
 * supply airflow at zero or negative air-temperature drop) is null with
 * a named reason, never a clipped or invented number.
 *
 * Sign convention: gains and loads are positive when heat enters the
 * conditioned room (cooling demand). Outdoor-air loads are signed the
 * same way: hotter/moister outdoor air is a positive load.
 */
(function (global) {
  'use strict';

  var R_DA = 287.042;   // J/(kg·K), dry air (ideal gas)
  var R_V = 461.495;    // J/(kg·K), water vapour (ideal gas)
  var EPS = 0.621945;   // Mw/Ma
  var CP_DA = 1006;     // J/(kg_da·K), dry-air specific heat (ASHRAE humid form)
  var CP_V = 1860;      // J/(kg_v·K), vapour specific heat (ASHRAE humid form)
  var DEFAULT_P = 101325;

  function finite(v) { return typeof v === 'number' && Number.isFinite(v); }

  function airFacade() {
    var F = global.PID_FLUIDS || null;
    return F && typeof F.airProperties === 'function' ? F.airProperties : null;
  }

  /* Moist-air density (kg/m³) and cp (J/kg_da·K) at a given air state.
   * Ideal-gas mixture: pv recovered exactly from W and total pressure. */
  function airDensityAndCp(Tc, W, P) {
    var TK = Tc + 273.15;
    var pv = W * P / (EPS + W);
    var rho = (P - pv) / (R_DA * TK) + pv / (R_V * TK);
    var cp = CP_DA + CP_V * W;
    return { rho: rho, cp: cp, pvPa: pv };
  }

  /* Evaluate one air state through PsychroLib; returns {ok, ...} */
  function evalAir(label, st) {
    var air = airFacade();
    if (!air) return { ok: false, error: 'PID_FLUIDS.airProperties is unavailable; ' + label + ' was NOT estimated.' };
    if (!st || typeof st !== 'object') return { ok: false, error: label + ' state is missing.' };
    var r = air({ temperatureC: st.temperatureC, relativeHumidity: st.relativeHumidity, pressurePa: st.pressurePa });
    if (!r || !r.ok) return { ok: false, error: label + ': ' + ((r && r.error) || 'air state could not be evaluated') };
    var dc = airDensityAndCp(r.temperatureC, r.humidityRatioKgKg, r.pressurePa);
    return { ok: true, temperatureC: r.temperatureC, relativeHumidity: r.relativeHumidity,
      pressurePa: r.pressurePa, humidityRatioKgKg: r.humidityRatioKgKg, enthalpyJkg: r.enthalpyJkg,
      densityKgM3: dc.rho, cpJkgK: dc.cp, pvPa: dc.pvPa };
  }

  /* roomLoads(input)
   * input = {
   *   room:       { temperatureC, relativeHumidity, pressurePa? },   // design (S2: RH stored)
   *   gains:      { sensibleW, latentW },                           // internal gains, W
   *   outdoorAir: { temperatureC, relativeHumidity, airflowM3h },   // ventilation; airflowM3h may be 0
   *   supply:     { temperatureC }                                   // supply-air temperature
   * }
   * Returns the room moist-air state, ventilation split, total and
   * sensible/latent loads, SHR, and required supply airflow. */
  function roomLoads(input) {
    if (!input || typeof input !== 'object') return { ok: false, error: 'roomLoads needs an input object.' };
    var room = input.room, gains = input.gains, oa = input.outdoorAir, sup = input.supply;
    if (!room || !gains || !oa || !sup) return { ok: false, error: 'roomLoads needs room, gains, outdoorAir and supply.' };
    if (!finite(gains.sensibleW) || !finite(gains.latentW)) return { ok: false, error: 'gains.sensibleW and gains.latentW must be finite numbers (W).' };
    if (!finite(oa.airflowM3h) || oa.airflowM3h < 0) return { ok: false, error: 'outdoorAir.airflowM3h must be a finite number ≥ 0 (m³/h); 0 means no ventilation.' };
    if (!finite(sup.temperatureC)) return { ok: false, error: 'supply.temperatureC must be a finite number (°C).' };
    var P = room.pressurePa != null ? room.pressurePa : DEFAULT_P;
    var R = evalAir('room', { temperatureC: room.temperatureC, relativeHumidity: room.relativeHumidity, pressurePa: P });
    if (!R.ok) return R;
    var O = evalAir('outdoor air', { temperatureC: oa.temperatureC, relativeHumidity: oa.relativeHumidity, pressurePa: P });
    if (!O.ok) return O;

    var warnings = [];
    /* Outdoor-air dry-air mass flow: volume flow at the OA state → moist mass → dry mass. */
    var mdaOa = oa.airflowM3h / 3600 * O.densityKgM3 / (1 + O.humidityRatioKgKg);
    var ventTotal = mdaOa * (O.enthalpyJkg - R.enthalpyJkg);
    var ventSensible = mdaOa * R.cpJkgK * (O.temperatureC - R.temperatureC);
    var ventLatent = ventTotal - ventSensible;
    if (oa.airflowM3h === 0) warnings.push('No ventilation stated (outdoorAir.airflowM3h = 0): ventilation load is zero.');

    var sensTot = gains.sensibleW + ventSensible;
    var latTot = gains.latentW + ventLatent;
    var total = sensTot + latTot;

    var shr = total > 0 ? sensTot / total : null;
    var shrReason = total > 0 ? null : 'SHR undefined: total cooling load is not positive (' + Math.round(total) + ' W).';

    var dT = R.temperatureC - sup.temperatureC;
    var supplyFlow = null, supplyReason = null, massFlow = null;
    if (!(dT > 0)) supplyReason = 'Supply airflow undefined: supply-air temperature must be below room temperature (ΔT = ' + dT.toFixed(2) + ' K).';
    else if (!(sensTot > 0)) supplyReason = 'Supply airflow undefined: room sensible load is not positive (' + Math.round(sensTot) + ' W).';
    else {
      massFlow = sensTot / (R.cpJkgK * dT);                 // kg_da/s
      /* Volume at the room state (Research §1 / F23 basis). */
      supplyFlow = massFlow * (1 + R.humidityRatioKgKg) / R.densityKgM3 * 3600;
    }

    return {
      ok: true,
      room: { temperatureC: R.temperatureC, relativeHumidity: R.relativeHumidity, pressurePa: R.pressurePa,
        humidityRatioKgKg: R.humidityRatioKgKg, enthalpyJkg: R.enthalpyJkg, densityKgM3: R.densityKgM3, cpJkgK: R.cpJkgK },
      outdoorAir: { temperatureC: O.temperatureC, relativeHumidity: O.relativeHumidity, humidityRatioKgKg: O.humidityRatioKgKg,
        enthalpyJkg: O.enthalpyJkg, airflowM3h: oa.airflowM3h, dryAirMassFlowKgS: mdaOa,
        totalW: ventTotal, sensibleW: ventSensible, latentW: ventLatent },
      loads: { sensibleW: sensTot, latentW: latTot, totalW: total,
        internalSensibleW: gains.sensibleW, internalLatentW: gains.latentW },
      shr: shr, shrReason: shrReason,
      supply: { temperatureC: sup.temperatureC, deltaTK: dT, airflowM3h: supplyFlow, massFlowKgS: massFlow, reason: supplyReason },
      warnings: warnings
    };
  }

  var api = { roomLoads: roomLoads, airDensityAndCp: airDensityAndCp, constants: {
    R_DA: R_DA, R_V: R_V, EPS: EPS, CP_DA: CP_DA, CP_V: CP_V } };
  global.PID_THERMAL = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
