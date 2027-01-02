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
  var H_V0 = 2501;      // kJ/kg, vapour enthalpy offset (ASHRAE humid form, same basis as airProperties)

  function finite(v) { return typeof v === 'number' && Number.isFinite(v); }

  function airFacade() {
    var F = global.PID_FLUIDS || null;
    return F && typeof F.airProperties === 'function' ? F.airProperties : null;
  }

  /* Moist-air density (kg/m³) and cp (J/kg_da·K) at a given air state.
   * Ideal-gas mixture: pv recovered exactly from W and total pressure.
   * Public helper: invalid input returns null (no negative/garbage
   * density, cp or vapour pressure — QA58 hardening). */
  function airDensityAndCp(Tc, W, P) {
    if (!finite(Tc) || !finite(W) || !finite(P)) return null;
    if (W < 0 || P <= 0 || Tc <= -273.15) return null;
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
    if (!dc) return { ok: false, error: label + ': air state could not be characterised (non-physical density/cp).' };
    return { ok: true, temperatureC: r.temperatureC, relativeHumidity: r.relativeHumidity,
      pressurePa: r.pressurePa, humidityRatioKgKg: r.humidityRatioKgKg, enthalpyJkg: r.enthalpyJkg,
      densityKgM3: dc.rho, cpJkgK: dc.cp, pvPa: dc.pvPa, dewPointC: r.dewPointC };
  }

  /* roomLoads(input)
   * input = {
   *   room:       { temperatureC, relativeHumidity, pressurePa? },  // design (S2: RH stored)
   *   gains:      { sensibleW, latentW },                          // internal space gains, W
   *   outdoorAir: { temperatureC, relativeHumidity, airflowM3h },  // AHU ventilation; airflowM3h may be 0
   *   supply:     { temperatureC }                                  // supply-air temperature
   * }
   * Separation (QA58, Research §1): SPACE loads = internal gains only
   * (what the supply air must remove); VENTILATION = outdoor air
   * treated at the AHU coil; COIL = space + ventilation. Supply airflow
   * is sized from the SPACE sensible load only. Outdoor air is never a
   * direct room load here. */
  function roomLoads(input) {
    var room, gains, oa, sup;
    try {
      if (!input || typeof input !== 'object') return { ok: false, error: 'roomLoads needs an input object.' };
      room = input.room; gains = input.gains; oa = input.outdoorAir; sup = input.supply;
      if (!room || !gains || !oa || !sup) return { ok: false, error: 'roomLoads needs room, gains, outdoorAir and supply.' };
      var snap = { room: { temperatureC: room.temperatureC, relativeHumidity: room.relativeHumidity, pressurePa: room.pressurePa },
        gains: { sensibleW: gains.sensibleW, latentW: gains.latentW },
        oa: { temperatureC: oa.temperatureC, relativeHumidity: oa.relativeHumidity, airflowM3h: oa.airflowM3h, pressurePa: oa.pressurePa },
        sup: { temperatureC: sup.temperatureC } };
      room = snap.room; gains = snap.gains; oa = snap.oa; sup = snap.sup;
    } catch (e) {
      return { ok: false, error: 'roomLoads input could not be read (throwing property access).' };
    }
    if (!finite(gains.sensibleW) || !finite(gains.latentW)) return { ok: false, error: 'gains.sensibleW and gains.latentW must be finite numbers (W).' };
    if (!finite(oa.airflowM3h) || oa.airflowM3h < 0) return { ok: false, error: 'outdoorAir.airflowM3h must be a finite number ≥ 0 (m³/h); 0 means no ventilation.' };
    if (!finite(sup.temperatureC)) return { ok: false, error: 'supply.temperatureC must be a finite number (°C).' };
    var P = room.pressurePa != null ? room.pressurePa : DEFAULT_P;
    if (oa.pressurePa != null && oa.pressurePa !== P) return { ok: false, error: 'outdoorAir.pressurePa must equal the room site pressure (one site, one barometric pressure); got ' + oa.pressurePa + ' Pa vs ' + P + ' Pa.' };
    var R = evalAir('room', { temperatureC: room.temperatureC, relativeHumidity: room.relativeHumidity, pressurePa: P });
    if (!R.ok) return R;
    var O = evalAir('outdoor air', { temperatureC: oa.temperatureC, relativeHumidity: oa.relativeHumidity, pressurePa: P });
    if (!O.ok) return O;
    var S = evalAir('supply air', { temperatureC: sup.temperatureC, relativeHumidity: 1, pressurePa: P });

    var warnings = [];
    /* Ventilation (AHU coil load): outdoor dry-air mass flow from the volume at the OA state. */
    var mdaOa = oa.airflowM3h / 3600 * O.densityKgM3 / (1 + O.humidityRatioKgKg);
    var ventTotal = mdaOa * (O.enthalpyJkg - R.enthalpyJkg);
    var ventSensible = mdaOa * R.cpJkgK * (O.temperatureC - R.temperatureC);
    var ventLatent = ventTotal - ventSensible;
    if (oa.airflowM3h === 0) warnings.push('No ventilation stated (outdoorAir.airflowM3h = 0): ventilation load is zero.');

    /* Space loads (what the supply air removes). */
    var spaceSens = gains.sensibleW, spaceLat = gains.latentW, spaceTot = spaceSens + spaceLat;
    var coilSens = spaceSens + ventSensible, coilLat = spaceLat + ventLatent, coilTot = coilSens + coilLat;

    var shr = spaceTot > 0 ? spaceSens / spaceTot : null;
    var shrReason = spaceTot > 0 ? null : 'SHR undefined: space total load is not positive (' + Math.round(spaceTot) + ' W).';
    var coilShr = coilTot > 0 ? coilSens / coilTot : null;
    var coilShrReason = coilTot > 0 ? null : 'Coil SHR undefined: coil total load is not positive (' + Math.round(coilTot) + ' W).';
    if (shr !== null && (shr < 0 || shr > 1)) warnings.push('Space SHR ' + shr.toFixed(3) + ' is outside [0, 1]: the gains have mixed signs, so SHR is not a coil-selection ratio.');
    if (coilShr !== null && (coilShr < 0 || coilShr > 1)) warnings.push('Coil SHR ' + coilShr.toFixed(3) + ' is outside [0, 1] (outdoor-air dominated or mixed-sign loads): do not use it for coil selection without review.');

    var dT = R.temperatureC - sup.temperatureC;
    var supplyFlow = null, supplyReason = null, massFlow = null, impliedW = null, feasible = null, feasReason = null;
    var Wsat = S.ok ? S.humidityRatioKgKg : null;
    if (!S.ok) warnings.push('Supply feasibility not checked: ' + S.error);
    if (!(dT > 0) && !S.ok) feasReason = 'Supply feasibility not checked: ' + S.error;
    if (!(dT > 0)) supplyReason = 'Supply airflow undefined: supply-air temperature must be below room temperature (ΔT = ' + dT.toFixed(2) + ' K).';
    else if (!(spaceSens > 0)) supplyReason = 'Supply airflow undefined: space sensible load is not positive (' + Math.round(spaceSens) + ' W).';
    else {
      massFlow = spaceSens / (R.cpJkgK * dT);                 // kg_da/s, space sensible only
      supplyFlow = massFlow * (1 + R.humidityRatioKgKg) / R.densityKgM3 * 3600;   // m³/h at room state (F23)
      /* Implied supply humidity: enthalpy balance over the space. */
      var hS = R.enthalpyJkg - spaceTot / massFlow;                                  // J/kg_da
      impliedW = (hS / 1000 - (CP_DA / 1000) * sup.temperatureC) / (H_V0 + (CP_V / 1000) * sup.temperatureC);
      if (!finite(impliedW)) impliedW = null;
      /* QA60: every hard violation is evaluated independently and all
       * active ones are reported (no else-if masking). */
      var viol = [];
      var MASS_TOL = 1e-9;   // relative tolerance on the dry-air mass-flow comparison (rounding only)
      if (mdaOa > massFlow * (1 + MASS_TOL)) viol.push('Outdoor-air dry-air mass flow (' + mdaOa.toFixed(4) + ' kg_da/s) exceeds the supply dry-air mass flow (' + massFlow.toFixed(4) + ' kg_da/s): the return-air flow would be negative.');
      if (impliedW !== null && impliedW < 0) viol.push('Supply cannot deliver the space load: implied supply humidity ratio ' + impliedW.toFixed(5) + ' kg/kg is negative (non-physical).');
      if (S.ok && impliedW !== null && impliedW > Wsat + 1e-12) viol.push('Supply cannot deliver the space moisture balance (latent load ' + Math.round(spaceLat) + ' W) at ' + sup.temperatureC + ' °C: implied supply humidity ratio ' + impliedW.toFixed(5) + ' kg/kg exceeds saturation ' + Wsat.toFixed(5) + ' kg/kg.');
      viol.forEach(function (m) { warnings.push(m); });
      if (viol.length > 0) { feasible = false; feasReason = viol.join(' '); }
      else if (S.ok) feasible = true;
      else { feasible = null; feasReason = 'Supply feasibility not checked: ' + S.error; }
    }

    return {
      ok: true,
      room: { temperatureC: R.temperatureC, relativeHumidity: R.relativeHumidity, pressurePa: R.pressurePa,
        humidityRatioKgKg: R.humidityRatioKgKg, enthalpyJkg: R.enthalpyJkg, densityKgM3: R.densityKgM3, cpJkgK: R.cpJkgK },
      outdoorAir: { temperatureC: O.temperatureC, relativeHumidity: O.relativeHumidity, humidityRatioKgKg: O.humidityRatioKgKg,
        enthalpyJkg: O.enthalpyJkg, airflowM3h: oa.airflowM3h, dryAirMassFlowKgS: mdaOa },
      space: { sensibleW: spaceSens, latentW: spaceLat, totalW: spaceTot },
      ventilation: { sensibleW: ventSensible, latentW: ventLatent, totalW: ventTotal },
      coil: { sensibleW: coilSens, latentW: coilLat, totalW: coilTot },
      shr: shr, shrReason: shrReason, coilShr: coilShr, coilShrReason: coilShrReason,
      supply: { temperatureC: sup.temperatureC, deltaTK: dT, airflowM3h: supplyFlow, massFlowKgS: massFlow,
        humidityRatioKgKg: impliedW, maxHumidityRatioKgKg: Wsat,
        feasible: feasible, feasibilityReason: feasReason, reason: supplyReason },
      warnings: warnings
    };
  }

  /* Stage D2a — dry (sensible-only) cooling coil, ε-NTU (F24, S4).
   * input = {
   *   air:   { temperatureC, relativeHumidity, pressurePa?, flowM3h },  // entering air, volume at entering state
   *   water: { temperatureC, massFlowKgS, cpJkgK },                     // entering chilled water (fluid supplied by caller)
   *   uaWperK                                                           // coil overall conductance, W/K
   * }
   * Counterflow ε-NTU (A53). Water-side fluid properties are supplied by
   * the caller, so the engine stays pure. A coil whose water inlet is
   * below the entering-air dew point would condense: refused as wet
   * (not modelled in D2a). Energy balance is checked between the two
   * sides. */
  function coilDry(input) {
    var air, water, ua;
    try {
      if (!input || typeof input !== 'object') return { ok: false, error: 'coilDry needs an input object.' };
      air = input.air; water = input.water; ua = input.uaWperK;
      if (!air || !water) return { ok: false, error: 'coilDry needs air and water.' };
      air = { temperatureC: air.temperatureC, relativeHumidity: air.relativeHumidity, pressurePa: air.pressurePa, flowM3h: air.flowM3h };
      water = { temperatureC: water.temperatureC, massFlowKgS: water.massFlowKgS, cpJkgK: water.cpJkgK, freezePointC: water.freezePointC };
    } catch (e) { return { ok: false, error: 'coilDry input could not be read (throwing property access).' }; }
    if (!finite(air.flowM3h) || air.flowM3h <= 0) return { ok: false, error: 'coil air.flowM3h must be a finite number > 0 (m³/h).' };
    if (!finite(water.massFlowKgS) || water.massFlowKgS <= 0) return { ok: false, error: 'coil water.massFlowKgS must be a finite number > 0 (kg/s).' };
    if (!finite(water.cpJkgK) || water.cpJkgK <= 0) return { ok: false, error: 'coil water.cpJkgK must be a finite number > 0 (J/(kg·K)).' };
    if (!finite(water.temperatureC)) return { ok: false, error: 'coil water.temperatureC must be a finite number (°C).' };
    if (water.freezePointC != null && !finite(water.freezePointC)) return { ok: false, error: 'coil water.freezePointC must be a finite number (°C) when given.' };
    if (!finite(ua) || ua <= 0) return { ok: false, error: 'coil uaWperK must be a finite number > 0 (W/K).' };
    if (water.temperatureC <= -273.15) return { ok: false, error: 'coil water.temperatureC ' + water.temperatureC + ' °C is at or below absolute zero: not physical.' };
    /* A53c: freeze gate. Plain water freezes at 0 °C; glycol/brine passes its own freeze point. */
    var freezeC = water.freezePointC != null ? water.freezePointC : 0;
    if (water.temperatureC <= freezeC) return { ok: false, error: 'coil water inlet ' + water.temperatureC + ' °C is at or below the freeze point ' + freezeC + ' °C (plain water default 0 °C; pass water.freezePointC for glycol or brine).' };
    var P = air.pressurePa != null ? air.pressurePa : DEFAULT_P;
    var A = evalAir('coil entering air', { temperatureC: air.temperatureC, relativeHumidity: air.relativeHumidity, pressurePa: P });
    if (!A.ok) return A;
    if (!(water.temperatureC < A.temperatureC)) return { ok: false, error: 'coil has no cooling driving force: water inlet ' + water.temperatureC + ' °C is not below entering air ' + A.temperatureC + ' °C.' };
    /* Regime gate (A53b). RH = 0: dry air, no condensation possible. RH > 0 with
     * no dew point (null): the regime cannot be confirmed, refused. Water inlet
     * below the entering-air dew point: wet (condensing) regime. Otherwise dry. */
    var wetRegime = false;
    if (A.dewPointC === null) {
      if (air.relativeHumidity > 0) return { ok: false, error: 'coil entering-air dew point is unavailable for RH > 0 (extreme cold or vapour pressure); the dry/wet regime cannot be confirmed, so the coil is refused.' };
    } else if (water.temperatureC < A.dewPointC) {
      wetRegime = true;
    }
    var ma = air.flowM3h / 3600 * A.densityKgM3 / (1 + A.humidityRatioKgKg);   // kg_da/s
    var Ca = ma * A.cpJkgK;                                                    // W/K, air side
    var Cw = water.massFlowKgS * water.cpJkgK;                                 // W/K, water side
    if (!finite(Ca) || !finite(Cw) || !(Ca > 0) || !(Cw > 0)) return { ok: false, error: 'coil capacity rates are not finite (air ' + Ca + ' W/K, water ' + Cw + ' W/K): refused.' };
    var Cmin = Math.min(Ca, Cw), Cmax = Math.max(Ca, Cw);
    var Cr = Cmin / Cmax, NTU = ua / Cmin;
    if (!finite(NTU) || !finite(Cr)) return { ok: false, error: 'coil NTU is not finite: refused.' };
    var Q, airOut, waterOut, qAir, qWater, eps, sensibleQ, latentQ, condensate = 0, dewOut = null;
    if (wetRegime) {
      /* A53b: enthalpy-potential contact-factor model. The coil surface is taken as
       * saturated at the water inlet (apparatus dew point, ADP). Air-side enthalpy
       * effectiveness eh = 1 − e^−NTU_a with NTU_a = UA/C_a (Lewis 1). Outlet air is
       * the mix of entering air and ADP with contact factor BF = e^−NTU_a. */
      var S = evalAir('coil apparatus dew point (saturated at water inlet)', { temperatureC: water.temperatureC, relativeHumidity: 1, pressurePa: P });
      if (!S.ok) return S;
      var hi = A.enthalpyJkg, hAdp = S.enthalpyJkg, wAdp = S.humidityRatioKgKg;
      if (!(hi > hAdp)) return { ok: false, error: 'wet coil has no enthalpy driving force: entering air enthalpy does not exceed saturated air at the water inlet.' };
      var BF = Math.exp(-ua / Ca), eh = -Math.expm1(-ua / Ca);
      eps = eh;
      Q = ma * eh * (hi - hAdp);                                   // W, total duty
      var hOut = hi - Q / ma;
      var wIn = A.humidityRatioKgKg;
      var wOut = BF * wIn + eh * wAdp;
      airOut = (hOut - wOut * 2501000) / (1006 + 1860 * wOut);
      waterOut = water.temperatureC + Q / Cw;
      sensibleQ = ma * (1006 + 1860 * (wIn + wOut) / 2) * (A.temperatureC - airOut);
      latentQ = Q - sensibleQ;
      condensate = ma * (wIn - wOut);
      dewOut = null;
      qAir = ma * (hi - hOut); qWater = Cw * (waterOut - water.temperatureC);
      if (!finite(Q) || !finite(airOut) || !finite(waterOut) || !finite(sensibleQ) || !finite(latentQ) || !finite(condensate) || !finite(qAir)) return { ok: false, error: 'wet coil outputs are not finite: refused.' };
      if (!(condensate >= 0)) return { ok: false, error: 'wet coil condensate is negative: refused.' };
      if (waterOut > A.temperatureC) return { ok: false, error: 'wet coil water outlet would exceed the entering air temperature: refused.' };
    } else {
      /* A53: dry coil, cross-flow with one fluid mixed (water in tubes, mixed per
       * row) and the air unmixed. x = 1 − e^−NTU; Cr = Cmin/Cmax. The mixed fluid
       * is Cmax when Cw > Ca, otherwise Cmin. */
      var x = -Math.expm1(-NTU);
      if (Cr === 0) eps = x;
      else if (Cw > Ca) eps = -Math.expm1(-Cr * x) / Cr;
      else eps = -Math.expm1(-(1 / Cr) * (-Math.expm1(-Cr * NTU)));
      Q = eps * Cmin * (A.temperatureC - water.temperatureC);      // W, sensible, cooling positive
      airOut = A.temperatureC - Q / Ca; waterOut = water.temperatureC + Q / Cw;
      qAir = ma * A.cpJkgK * (A.temperatureC - airOut); qWater = water.massFlowKgS * water.cpJkgK * (waterOut - water.temperatureC);
      sensibleQ = Q; latentQ = 0;
      if (!finite(Q) || !finite(airOut) || !finite(waterOut) || !finite(qAir) || !finite(qWater) || !finite(ma) || !finite(eps)) return { ok: false, error: 'coil outputs are not finite (duty, outlet temperatures or energy balance): refused.' };
      dewOut = null;
    }
    if (!finite(qAir) || !finite(qWater)) return { ok: false, error: 'coil energy-balance terms are not finite: refused.' };
    return { ok: true, regime: wetRegime ? 'wet' : 'dry',
      air: { inletC: A.temperatureC, outletC: airOut, humidityRatioKgKg: A.humidityRatioKgKg, massFlowKgS: ma, dewPointInC: A.dewPointC },
      water: { inletC: water.temperatureC, outletC: waterOut, massFlowKgS: water.massFlowKgS, freezePointC: freezeC },
      dutyW: Q, sensibleDutyW: sensibleQ, latentDutyW: latentQ, condensateKgS: condensate,
      effectiveness: eps, ntu: NTU, capacityRatio: Cr, Cmin: Cmin, Cmax: Cmax,
      energyBalanceResidualW: qAir - qWater,
      model: wetRegime ? 'wet coil enthalpy-potential ADP at water inlet (A53b)' : 'dry-coil ε-NTU cross-flow, water mixed, air unmixed (A53a)' };
  }

  var api = { roomLoads: roomLoads, coilDry: coilDry, airDensityAndCp: airDensityAndCp, constants: {
    R_DA: R_DA, R_V: R_V, EPS: EPS, CP_DA: CP_DA, CP_V: CP_V } };
  global.PID_THERMAL = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
