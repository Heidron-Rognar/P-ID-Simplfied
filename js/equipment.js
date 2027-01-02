/* Engineering component data — first data inside the symbols (Phase 1-2).
 *
 * Pure and DOM-free (window.PID_EQUIPMENT / module.exports). A component
 * TYPE (chiller, pump, cooling tower, FCU, AHU, ACU, heat exchanger,
 * valves, strainer, accessories) carries rated/default engineering data
 * and a calculation kind. Types auto-match placed symbols where a curated
 * or imported symbol represents them, and can be assigned explicitly to
 * any placed element (element.engType, with per-instance overrides in
 * element.eng) — engineering identity is structured data, independent of
 * the artwork. All formulas/assumptions are registered in Formula.md and
 * Assumptions.md; keep them in sync (AGENTS.md §4).
 *
 * Defaults below are typical catalogue-class starting values, editable per
 * placed instance in the inspector. They are starting points for
 * engineering review, not vendor data for a specific model.
 */
(function (global) {
  'use strict';

  var G = 9.80665;               // gravitational acceleration, m/s2
  var ORIFICE_CD = 0.61;         // sharp-edged orifice discharge coefficient [-]
  var GPM_PER_M3H = 4.40287;     // US gal/min per m3/h
  var PA_PER_PSI = 6894.757;

  function F(key, label, unit) { return { key: key, label: label, unit: unit }; }

  var TYPES = [
    { id: 'chiller', label: 'Chiller', kind: 'rated-dp',
      matchSymbols: ['chiller'],
      fields: [F('capacityKw', 'Rated cooling capacity', 'kW'), F('ratedFlowM3h', 'Rated flow', 'm³/h'),
               F('ratedDpKpa', 'Rated pressure drop (evaporator)', 'kPa'), F('cop', 'Rated COP', '—')],
      defaults: { capacityKw: 350, ratedFlowM3h: 50, ratedDpKpa: 50, cop: 5.0, condenserType: '' } },
    { id: 'pump-centrifugal', label: 'Pump (centrifugal)', kind: 'pump-curve',
      matchSymbols: ['centrifugal-pump'], matchName: /centrifugal pump|pump, centrifugal/i, /* EQ-03: imported families by name (adjectival + ISO comma forms) */
      fields: [F('ratedFlowM3h', 'Rated flow', 'm³/h'), F('ratedHeadM', 'Rated head', 'm'),
               F('shutoffRatio', 'Shutoff / rated head', '—'), F('efficiency', 'Efficiency at duty (assumed const.)', '—')],
      defaults: { ratedFlowM3h: 20, ratedHeadM: 35, shutoffRatio: 1.25, efficiency: 0.65,
        curveSource: 'parametric', pumpCurvePoints: [], curveLabel: '' } },
    { id: 'pump-pd', label: 'Pump (positive displacement)', kind: 'pump-pd',
      matchSymbols: ['pd-pump', 'gear-pump', 'screw-pump', 'diaphragm-pump', 'reciprocating-pump'],
      matchName: /(gear|screw|diaphragm|reciprocating) pump|pump, (gear|screw|diaphragm|reciprocating|progressive cavity)/i,
      fields: [F('ratedFlowM3h', 'Rated flow', 'm³/h'), F('ratedPressureRiseKpa', 'Rated pressure rise', 'kPa'),
               F('efficiency', 'Efficiency (assumed const.)', '—')],
      defaults: { ratedFlowM3h: 10, ratedPressureRiseKpa: 400, efficiency: 0.7 } },
    { id: 'cooling-tower', label: 'Cooling tower', kind: 'rated-dp',
      matchSymbols: [], matchName: /cooling tower/i,
      fields: [F('heatRejectionKw', 'Rated heat rejection', 'kW'), F('ratedFlowM3h', 'Rated water flow', 'm³/h'),
               F('ratedDpKpa', 'Rated pressure drop (spray system)', 'kPa'), F('fanPowerKw', 'Fan power', 'kW')],
      defaults: { heatRejectionKw: 500, ratedFlowM3h: 60, ratedDpKpa: 40, fanPowerKw: 15 } },
    { id: 'fcu', label: 'Fan coil unit (FCU)', kind: 'rated-dp',
      matchSymbols: ['fan-coil-unit'],
      fields: [F('capacityKw', 'Rated cooling capacity', 'kW'), F('ratedFlowM3h', 'Rated water flow', 'm³/h'),
               F('ratedDpKpa', 'Rated coil pressure drop', 'kPa'), F('airFlowM3h', 'Rated air flow', 'm³/h')],
      defaults: { capacityKw: 5, ratedFlowM3h: 0.9, ratedDpKpa: 30, airFlowM3h: 600 } },
    { id: 'ahu', label: 'Air handling unit (AHU)', kind: 'rated-dp',
      matchSymbols: ['air-handling-unit'],
      fields: [F('capacityKw', 'Rated coil capacity', 'kW'), F('ratedFlowM3h', 'Rated water flow', 'm³/h'),
               F('ratedDpKpa', 'Rated coil pressure drop', 'kPa'), F('airFlowM3h', 'Rated air flow', 'm³/h')],
      defaults: { capacityKw: 50, ratedFlowM3h: 8, ratedDpKpa: 50, airFlowM3h: 5000 } },
    { id: 'acu', label: 'Air conditioning unit (ACU)', kind: 'rated-dp',
      matchSymbols: ['air-conditioning-unit'],
      fields: [F('capacityKw', 'Rated cooling capacity', 'kW'), F('ratedFlowM3h', 'Rated flow (hydronic variant)', 'm³/h'),
               F('ratedDpKpa', 'Rated pressure drop (hydronic variant)', 'kPa'), F('cop', 'Rated COP', '—')],
      defaults: { capacityKw: 10, ratedFlowM3h: 3, ratedDpKpa: 25, cop: 3.2 } },
    { id: 'heat-exchanger', label: 'Heat exchanger / coil', kind: 'rated-dp',
      matchSymbols: ['heat-exchanger', 'plate-heat-exchanger', 'air-cooler'],
      matchName: /heat exchanger|condenser|re-?boiler|hairpin|evaporator/i,
      fields: [F('ratedFlowM3h', 'Rated flow (one side)', 'm³/h'), F('ratedDpKpa', 'Rated pressure drop (one side)', 'kPa')],
      defaults: { ratedFlowM3h: 10, ratedDpKpa: 30 } },
    { id: 'valve-gate', label: 'Valve — gate type', kind: 'k-factor',
      matchSymbols: ['gate-valve', 'motor-valve'], matchName: /gate valve|valve, gate\b/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 0.15 } },
    { id: 'valve-globe', label: 'Valve — globe type', kind: 'k-factor',
      matchSymbols: ['globe-valve'], matchName: /globe valve|valve, (angle )?globe\b/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 10 } },
    { id: 'valve-ball', label: 'Valve — ball type', kind: 'k-factor',
      matchSymbols: ['ball-valve'], matchName: /ball valve|valve, ball\b/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 0.05 } },
    { id: 'valve-butterfly', label: 'Valve — butterfly', kind: 'k-factor',
      matchSymbols: ['butterfly-valve'], matchName: /butterfly valve|valve, butterfly\b/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 0.3 } },
    { id: 'valve-check', label: 'Valve — check (non-return)', kind: 'k-factor',
      matchSymbols: ['check-valve', 'swing-check-valve', 'dual-plate-check-valve', 'lift-check-valve'],
      matchName: /(check|non-return|nonreturn) valve|valve, (check|non-return)/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 2.0 } },
    { id: 'valve-generic', label: 'Valve — generic', kind: 'k-factor',
      matchSymbols: ['plug-valve', 'diaphragm-valve', 'solenoid-valve', 'three-way-valve'],
      /* Deliberately NOT a bare /valve/ catch-all: relief/safety/back-pressure
       * valves are not series loss devices and must stay unmatched (EQ-03). */
      matchName: /(plug|pinch|knife|needle|solenoid|diaphragm) valve|(three|four)[- ]way valve|valve, (three|four)[- ]way|operated valve|hydraulic valve/i,
      fields: [F('kFactor', 'Loss coefficient K (fully open)', '—')], defaults: { kFactor: 1.0 } },
    { id: 'valve-control', label: 'Control valve', kind: 'control-valve',
      matchSymbols: ['control-valve'], matchName: /control valve/i,
      fields: [F('cv', 'Flow coefficient Cv (US)', 'gpm/√psi')], defaults: { cv: 25 } },
    { id: 'strainer', label: 'Strainer (clean)', kind: 'k-factor',
      matchSymbols: ['wye-strainer', 'filter'], matchName: /strainer/i,
      fields: [F('kFactor', 'Loss coefficient K (clean)', '—')], defaults: { kFactor: 3 } },
    { id: 'elbow', label: 'Elbow 90° (flanged)', kind: 'k-factor',
      matchSymbols: ['elbow'],
      fields: [F('kFactor', 'Loss coefficient K', '—')], defaults: { kFactor: 0.3 } },
    { id: 'tee', label: 'Tee (branch path)', kind: 'k-factor',
      matchSymbols: ['tee'],
      fields: [F('kFactor', 'Loss coefficient K (branch path)', '—'), F('runKFactor', 'Loss coefficient K (run through)', '—')],
      defaults: { kFactor: 1.5, runKFactor: 0.5 } },
    { id: 'reducer', label: 'Reducer / expander', kind: 'k-factor',
      matchSymbols: ['reducer'],
      fields: [F('kFactor', 'Loss coefficient K', '—')], defaults: { kFactor: 0.5 } },
    { id: 'orifice-plate', label: 'Orifice plate', kind: 'orifice',
      matchSymbols: ['orifice-plate'], // flow-meter deliberately NOT auto-matched: most flow meters are low-loss devices
      fields: [F('betaRatio', 'Diameter ratio β = d/D', '—')], defaults: { betaRatio: 0.5 } }
  ];

  function byId(id) {
    for (var i = 0; i < TYPES.length; i++) if (TYPES[i].id === id) return TYPES[i];
    return null;
  }

  /* Resolve the component type for a placed element:
   * explicit el.engType ('none' => null) wins; otherwise auto-match by
   * symbolId, then by symbol name. `el` may carry symbolName for the
   * keyword rules (the shell passes it from the library). */
  function resolveTypeId(el) {
    try {
      if (!el) return null;
      if (el.engType === 'none') return null;
      if (el.engType && byId(el.engType)) return el.engType;
      for (var i = 0; i < TYPES.length; i++) {
        if (TYPES[i].matchSymbols.indexOf(el.symbolId) >= 0) return TYPES[i].id;
      }
      var name = el.symbolName || '';
      for (var j = 0; j < TYPES.length; j++) {
        if (TYPES[j].matchName && TYPES[j].matchName.test(name)) return TYPES[j].id;
      }
    } catch (e) { return null; } /* hostile element records (throwing getters, Symbol names) resolve to no type */
    return null;
  }

  /* User-depicted pump curves (v1): a centrifugal pump's head curve can
   * come from (a) the parametric rated-point model ('parametric', the
   * fallback for pumps without their own datasheet curve), (b) points the
   * user plots/types themselves ('points', stored per instance as
   * eng.pumpCurvePoints = [{qM3h, hM}, ...] in canonical m³/h and m), or
   * (c) 'none' (no curve — manual-flow mode only). Depicted curves are
   * piecewise-linearly interpolated and NEVER extrapolated (Formula.md
   * F14; Assumptions.md A25–A28). eng.curveLabel is free-text provenance
   * (speed/trim as depicted), stored but not used in calculations in v1. */
  function cleanPumpCurvePoints(raw) {
    if (!Array.isArray(raw)) return null;
    var pts = [];
    try {
      for (var i = 0; i < raw.length; i++) {
        var p = raw[i];
        if (!p || typeof p !== 'object') return null;
        var q = num(p.qM3h != null ? p.qM3h : p.q), h = num(p.hM != null ? p.hM : p.h);
        if (q == null || h == null || q < 0 || h < 0) return null;
        pts.push({ qM3h: q, hM: h });
      }
    } catch (e) { return null; } /* hostile points (throwing getters, Proxies) invalidate the curve */
    pts.sort(function (a, b) { return a.qM3h - b.qM3h; });
    var out = [];
    for (var j = 0; j < pts.length; j++) {
      var last = out[out.length - 1];
      if (last && last.qM3h === pts[j].qM3h) {
        if (last.hM !== pts[j].hM) return null; /* same flow, two heads: ambiguous */
        continue;
      }
      out.push(pts[j]);
    }
    return out;
  }

  /* Strict form for calculation: at least 2 points with distinct flows. */
  function sanitizePumpCurve(raw) {
    var pts = cleanPumpCurvePoints(raw);
    return pts && pts.length >= 2 ? pts : null;
  }

  function pumpCurveProblem(values) {
    try { return pumpCurveProblemImpl(values); }
    catch (e) { return 'pump data unreadable'; } /* audit R22: hostile values degrade to a problem, never a throw */
  }

  function pumpCurveProblemImpl(values) {
    if (!values) return 'pump data not set';
    var src = values.curveSource || 'parametric';
    if (src === 'none') return 'no pump curve set (curve source: none)';
    if (src === 'points') {
      var pts = sanitizePumpCurve(values.pumpCurvePoints);
      if (!pts) return 'depicted pump curve needs at least 2 valid points with distinct flows (Q ≥ 0, H ≥ 0)';
      /* A non-monotonic curve can cross the system curve more than
       * once; bisection would silently return one root. Reject
       * rises beyond digitising noise (0.05 m / 0.1% of max head). */
      var maxH = 0;
      pts.forEach(function (p) { if (p.hM > maxH) maxH = p.hM; });
      var tol = Math.max(0.05, maxH * 0.001);
      /* Compare against the RUNNING MINIMUM, not just the previous
       * point: adjacent-only checks miss a curve that climbs slowly
       * over many points (50 x +0.04 m passed undetected, SIM-10). */
      var minH = pts[0].hM;
      for (var pi = 1; pi < pts.length; pi++) {
        if (pts[pi].hM > minH + tol) {
          return 'depicted pump curve head must not increase with flow (non-monotonic curve — operating point would be ambiguous)';
        }
        if (pts[pi].hM < minH) minH = pts[pi].hM;
      }
      return null;
    }
    if (src !== 'parametric') return 'unknown pump curve source "' + src + '"';
    var rQ = num(values.ratedFlowM3h), rH = num(values.ratedHeadM), ratio = num(values.shutoffRatio);
    if (!(rQ > 0) || !(rH > 0) || !(ratio >= 1)) {
      return 'parametric pump curve needs rated flow > 0, rated head > 0 and shutoff ratio ≥ 1';
    }
    return null;
  }

  function pumpCurveRange(values) {
    if (pumpCurveProblem(values)) return null;
    var src = values.curveSource || 'parametric';
    if (src === 'points') {
      var pts = sanitizePumpCurve(values.pumpCurvePoints);
      return { minQ: pts[0].qM3h, maxQ: pts[pts.length - 1].qM3h, source: src };
    }
    var ratio = num(values.shutoffRatio);
    return { minQ: 0, source: src,
      maxQ: ratio > 1 ? num(values.ratedFlowM3h) * Math.sqrt(ratio / (ratio - 1)) : Infinity };
  }

  /* Head [m] at flow Q [m³/h] from the selected curve source, or null
   * when outside the available/depicted range (no extrapolation). */
  function pumpHeadAt(values, Q) {
    Q = num(Q);
    if (Q == null || Q < 0 || pumpCurveProblem(values)) return null;
    var src = values.curveSource || 'parametric';
    if (src === 'points') {
      var pts = sanitizePumpCurve(values.pumpCurvePoints);
      if (Q < pts[0].qM3h || Q > pts[pts.length - 1].qM3h) return null;
      for (var i = 0; i < pts.length - 1; i++) {
        if (Q <= pts[i + 1].qM3h) {
          var a = pts[i], b = pts[i + 1];
          return a.hM + (b.hM - a.hM) * (Q - a.qM3h) / (b.qM3h - a.qM3h);
        }
      }
      return pts[pts.length - 1].hM;
    }
    var rH = num(values.ratedHeadM), ratio = num(values.shutoffRatio), rQ = num(values.ratedFlowM3h);
    if (!(rQ > 0)) return null;
    /* QA round — evaluate in the cancellation-free ratio form
     *   H = rH · (ratio − (ratio−1)·(Q/rQ)²)
     * The old (h0−rH)/(rQ·rQ) form broke at the extremes: rQ·rQ
     * overflows (rQ=1e200 → curveK=0 → flat h0 at Q=rQ) or underflows
     * (rQ=1e-200 → curveK=Infinity → NaN even at Q=0), and for
     * shutoffRatio ≈ 1 the subtraction h0−rH loses most of its bits
     * (≈25% of ratio∈[1+1e-15,1+1e-4] endpoints landed below zero and
     * reported null at the curve's own maxQ). With t=Q/rQ up to
     * ~1e8 (ratio→1+), t² stays finite; t overflow means Q is beyond
     * any finite curve end and correctly yields null below. */
    if (ratio === 1) return rH; /* flat curve: head is rH at every flow */
    var t = Q / rQ, t2 = t * t;
    var head = rH * (ratio - (ratio - 1) * t2);
    if (!Number.isFinite(head)) return null;
    if (head >= 0) return head;
    /* Rounding at the analytic zero-head flow (pumpCurveRange maxQ is
     * computed as rQ*sqrt(ratio/(ratio-1)), a different arithmetic path)
     * can land a hair below zero; clamp that to 0 instead of
     * reporting the curve's own endpoint as outside the curve (BF-01).
     * A non-finite t² (Q astronomically beyond the curve end) never
     * clamps — it is genuinely outside. */
    return Number.isFinite(t2) && head >= -1e-9 * (ratio * rH) ? 0 : null;
  }

  /* Per-field sanity ranges for stored overrides: any finite number
   * used to be accepted (negative capacity, efficiency 2). Values
   * outside their range fall back to the type default in valuesFor.
   * Unknown keys have no range (permissive) — new fields opt in here. */
  var FIELD_RANGES = {
    capacityKw: [0, Infinity], cop: [0, Infinity], ratedFlowM3h: [0, Infinity],
    ratedDpKpa: [0, Infinity], ratedHeadM: [0, Infinity], shutoffRatio: [0, Infinity],
    efficiency: [0, 1], fanPowerKw: [0, Infinity], heatRejectionKw: [0, Infinity],
    airFlowM3h: [0, Infinity], kFactor: [0, Infinity], runKFactor: [0, Infinity],
    cv: [0, Infinity], betaRatio: [0, 1], ratedPressureRiseKpa: [0, Infinity]
  };
  function valueInRange(key, v) {
    if (typeof key !== 'string') return true; /* audit R22: junk keys are unconstrained, never throw */
    try {
      /* hasOwnProperty: prototype keys ('constructor', 'toString')
       * are junk keys too — unconstrained, never the inherited
       * function treated as a range (P4-04 same-class guard). */
      var r = Object.prototype.hasOwnProperty.call(FIELD_RANGES, key) ? FIELD_RANGES[key] : null;
      return !r || (typeof v === 'number' && Number.isFinite(v) && v >= r[0] && v <= r[1]);
    } catch (e) { return true; }
  }
  /* Deep copy of a type's defaults ({} for unknown/null type). Used by
   * the inspector when the component type changes: the new type must
   * start from ITS defaults, never inherit the previous type's values. */
  function defaultValues(typeId) {
    var type = byId(typeId);
    if (!type) return null;
    var out = {};
    Object.keys(type.defaults).forEach(function (k) { out[k] = JSON.parse(JSON.stringify(type.defaults[k])); });
    return out;
  }

  function valuesFor(el) {
    var type = byId(resolveTypeId(el));
    if (!type) return null;
    var values = {};
    Object.keys(type.defaults).forEach(function (k) { values[k] = type.defaults[k]; });
    var eng = null;
    try { eng = (el && el.eng) || null; } catch (e) { eng = null; } /* hostile eng records degrade to defaults */
    function engField(k) { if (!eng) return undefined; try { return eng[k]; } catch (e) { return undefined; } }
    /* Hostile ownKeys (throwing Proxy eng) degrades to the type
     * defaults seeded above; the per-field engField reads below
     * stay individually guarded (P0-02). */
    if (eng) { try { Object.keys(eng).forEach(function (k) {
      var v;
      try { v = eng[k]; } catch (e) { return; }
      if (Object.prototype.hasOwnProperty.call(type.defaults, k) && typeof v === 'number' && Number.isFinite(v) && valueInRange(k, v)) values[k] = v;
    }); } catch (e) { /* hostile eng keys: defaults stand */ } }
    if (type.id === 'pump-centrifugal') {
      var src = engField('curveSource');
      values.curveSource = (src === 'points' || src === 'none' || src === 'parametric') ? src : 'parametric';
      var pts = cleanPumpCurvePoints(engField('pumpCurvePoints'));
      values.pumpCurvePoints = pts ? pts.map(function (p) { return { qM3h: p.qM3h, hM: p.hM }; }) : [];
      var cl = engField('curveLabel');
      values.curveLabel = typeof cl === 'string' ? cl.slice(0, 80) : '';
    }
    if (type.id === 'chiller') {
      var cond = engField('condenserType');
      values.condenserType = (cond === 'water' || cond === 'air') ? cond : ''; /* '' = auto: treat a connected chiller as water-cooled (A40) */
    }
    return { type: type, values: values };
  }

  function skipped(reason) { return { skipped: true, skipReason: reason }; }
  function num(v) { return typeof v === 'number' && Number.isFinite(v) ? v : null; } /* strict: ''/null/false are missing, not 0 (EQ-01) */

  /* evaluateComponent(typeId, values, ctx) — ctx: {flowM3h, densityKgM3,
   * velocityMps|null}. Returns pressureDropPa for losses, or for pumps
   * headM + pressureRisePa + shaftPowerKw; rated kinds also flowRatio.
   * Formulas: see Formula.md (F6–F12). */
  function evaluateComponent(typeId, values, ctx) {
    try { return evaluateComponentImpl(typeId, values, ctx); }
    catch (e) { return skipped('component data unreadable'); } /* audit R22: hostile getters/Proxies in values/ctx degrade to a skip */
  }

  function evaluateComponentImpl(typeId, values, ctx) {
    /* Audit R17: computed magnitudes must stay finite — a 1e308 rated
     * value passes the ≥0 gates but overflows the ×1000 / rho·g·H scalings. */
    function finish(out) {
      for (var k in out) {
        var vv = out[k];
        if (typeof vv === 'number' && !Number.isFinite(vv)) return skipped('computed value out of range');
      }
      return out;
    }
    var type = byId(typeId);
    if (!type) return skipped('unknown component type');
    values = values || {};
    ctx = ctx || {};
    var Q = num(ctx.flowM3h), rho = num(ctx.densityKgM3), v = ctx.velocityMps == null ? null : num(ctx.velocityMps);
    if (!(Q > 0) || !(rho > 0)) return skipped('simulation flow/density not set');
    if (type.kind === 'rated-dp') {
      /* QA51 (doc): rated Δp is applied AS-IS at any fluid density —
       * catalogue Δp_rated is a water (SG≈1.0) value and the
       * (Q/Q_rated)^2 scaling does NOT rescale by rho/SG when the
       * circuit fluid changes (glycol density effect ~4-5% ignored;
       * see Formula.md F7 / Assumptions.md A13b). */
      var ratedQ = num(values.ratedFlowM3h), ratedDp = num(values.ratedDpKpa);
      if (!(ratedQ > 0) || !(ratedDp >= 0)) return skipped('rated flow / pressure drop not set');
      return finish({ kind: type.kind, pressureDropPa: ratedDp * 1000 * Math.pow(Q / ratedQ, 2),
        flowRatio: Q / ratedQ });
    }
    if (type.kind === 'k-factor' || type.kind === 'orifice') {
      var K, tapK = null, permRatio = null;
      if (type.kind === 'orifice') {
        var beta = num(values.betaRatio);
        if (!(beta > 0 && beta < 1)) return skipped('orifice β must be between 0 and 1');
        var b4 = Math.pow(beta, 4);
        tapK = (1 - b4) / (ORIFICE_CD * ORIFICE_CD * b4);
        /* Permanent (unrecovered) loss, ISO 5167 — the tap differential
         * overstates the loss the system actually sees (F9). */
        var cTerm = ORIFICE_CD * beta * beta;
        var root = Math.sqrt(1 - b4 * (1 - ORIFICE_CD * ORIFICE_CD));
        permRatio = (root - cTerm) / (root + cTerm);
        K = tapK * permRatio;
      } else {
        K = num(values.kFactor);
        if (!(K >= 0)) return skipped('K factor not set');
      }
      if (v == null || !(v >= 0)) return skipped('no adjacent completed pipe to take velocity from');
      var out = { kind: type.kind, kFactor: K, pressureDropPa: K * rho * v * v / 2 };
      if (tapK != null) { out.orificeTapK = tapK; out.permanentLossRatio = permRatio; }
      return finish(out);
    }
    if (type.kind === 'control-valve') {
      var cv = num(values.cv);
      if (!(cv > 0)) return skipped('Cv not set');
      var qGpm = Q * GPM_PER_M3H;
      var sg = rho / 1000;
      var dpPa = sg * Math.pow(qGpm / cv, 2) * PA_PER_PSI;
      var equivK = v != null && v > 0 ? dpPa / (rho * v * v / 2) : null;
      return finish({ kind: type.kind, pressureDropPa: dpPa, kFactor: equivK });
    }
    if (type.kind === 'pump-curve') {
      var eta = num(values.efficiency);
      if (!(eta > 0 && eta <= 1)) return skipped('pump efficiency (0–1] required');
      var problem = pumpCurveProblem(values);
      if (problem) return skipped(problem);
      var src = values.curveSource || 'parametric';
      var headM = pumpHeadAt(values, Q);
      if (!Number.isFinite(headM) || headM < 0) { /* QA20-08 exact runout (head = 0) is a valid zero-rise point (netBranchLaw rejects only null heads); QA21/bot R7: null/NaN/±Infinity all refuse here, never fall through */
        return skipped(src === 'points'
          ? 'operating flow is outside the depicted pump curve range — no extrapolation (see Formula.md F14)'
          : 'operating flow is outside the pump curve (head < 0 or non-finite)');
      }
      var risePa = rho * G * headM;
      return finish({ kind: type.kind, curveSource: src, headM: headM, pressureRisePa: risePa,
        shaftPowerKw: (Q / 3600) * risePa / eta / 1000,
        flowRatio: src === 'parametric' ? Q / num(values.ratedFlowM3h) : null });
    }
    if (type.kind === 'pump-pd') {
      /* Fixed-flow model (F11/A14): a PD pump delivers (≈) its rated
       * flow and the system sets the pressure — there is no local
       * pressure rise to report (ratedPressureRiseKpa is the relief
       * rating, informational only). Rise/head/shaft power are null;
       * sim excludes PD rise from manual totals and imposes rated
       * flow in solve mode. */
      var pdEta2 = num(values.efficiency);
      if (pdEta2 != null && !(pdEta2 > 0 && pdEta2 <= 1)) return skipped('PD pump efficiency must be in (0, 1]');
      return finish({ kind: type.kind, pressureRisePa: null, headM: null,
        ratedFlowM3h: num(values.ratedFlowM3h),
        flowRatio: num(values.ratedFlowM3h) > 0 ? Q / num(values.ratedFlowM3h) : null });
    }
    return skipped('unsupported component kind');
  }

  /* Whole-drawing HVAC completeness (live parametric warnings).
   * Flags only hard gaps: a component the system genuinely cannot
   * run without. Presence counts any placed element of the resolved
   * type (connected or not); a SUBJECT element only triggers checks
   * once it is part of a circuit (referenced by a connection), so
   * symbols just placed on an empty sheet stay quiet. Chiller
   * condenser rule (A40): eng.condenserType 'air' never needs a
   * tower, 'water' always does, unset (auto) needs one once the
   * chiller is connected. Returns [{level:'error'|'warn', text}];
   * never throws (advisory only — must not break the sim). */
  function systemIssues(elements, connections) {
    var issues = [];
    try {
      var els = Array.isArray(elements) ? elements : [];
      var conns = Array.isArray(connections) ? connections : [];
      var connected = Object.create(null);
      conns.forEach(function (c) {
        /* QA12 + bot round 4: connectivity uses sim.js's hydraulic
         * allowlist (null/''/process/cooling-water) — electrical,
         * steam, instrument-air, fuel-gas and drain lines do not
         * hydraulically connect endpoints here either. A floating
         * connection (either endpoint null) connects nothing. */
        if (!c || !(c.system == null || c.system === '' || c.system === 'process' || c.system === 'cooling-water') ||
            c.fromEl == null || c.toEl == null || c.fromEl === c.toEl) return; /* bot R4: self-loops connect nothing */
        connected[c.fromEl] = true;
        connected[c.toEl] = true;
      });
      var chillers = [], towers = 0, towerConnected = false, coils = [], hasPump = false;
      els.forEach(function (el) {
        if (!el || typeof el !== 'object') return;
        var tid = resolveTypeId(el);
        if (!tid) return;
        var isConn = el.uid != null && !!connected[el.uid]; /* uid-less records can never count as connected (double-audit guard) */
        if (tid === 'chiller') chillers.push({ el: el, connected: isConn });
        else if (tid === 'cooling-tower') { towers++; if (isConn) towerConnected = true; }
        else if (tid === 'fcu' || tid === 'ahu') coils.push({ connected: isConn }); /* QA12: an ACU is self-contained (own refrigeration circuit) — it never needs a chiller */
        else if (tid === 'pump-centrifugal' || tid === 'pump-pd') hasPump = true;
      });
      var needsTower = chillers.some(function (c) {
        var cond = c.el.eng && c.el.eng.condenserType;
        if (cond === 'air') return false;
        return cond === 'water' ? true : c.connected;
      });
      if (needsTower && !towerConnected) {
        issues.push({ level: 'error', text: towers > 0
          ? 'Water-cooled chiller has no CONNECTED cooling tower — condenser heat has nowhere to go through a connected path. Connect the tower, or set the chiller condenser type to Air-cooled.'
          : 'Water-cooled chiller has no cooling tower in the drawing — condenser heat has nowhere to go. Add a cooling tower, or set the chiller condenser type to Air-cooled.' });
      }
      if (towerConnected && chillers.length === 0) {
        issues.push({ level: 'warn', text: 'Cooling tower is connected but there is no chiller in the drawing — it has no heat to reject.' });
      }
      if (coils.some(function (c) { return c.connected; }) && chillers.length === 0) {
        issues.push({ level: 'error', text: 'AHU/FCU coils are connected but there is no chiller in the drawing — no cooling source.' });
      }
      if (chillers.some(function (c) { return c.connected; }) && !hasPump) {
        issues.push({ level: 'warn', text: 'No pump in the drawing — chilled water cannot circulate to the coils.' });
      }
    } catch (err) { /* advisory only: hostile input yields no issues, never a crash */ }
    return issues;
  }

  /* Reference tables are frozen: valuesFor hands out live type objects and
   * FIELD_RANGES was shared mutable state — one stray write polluted every
   * later resolution (audit R7). Nothing legitimately writes post-init. */
  TYPES.forEach(function (t) { Object.freeze(t.defaults); Object.freeze(t); });
  Object.freeze(TYPES);
  Object.keys(FIELD_RANGES).forEach(function (k) { Object.freeze(FIELD_RANGES[k]); });
  Object.freeze(FIELD_RANGES);

  var api = { TYPES: TYPES, byId: byId, resolveTypeId: resolveTypeId, valuesFor: valuesFor, systemIssues: systemIssues,
    valueInRange: valueInRange, defaultValues: defaultValues, FIELD_RANGES: FIELD_RANGES,
    evaluateComponent: evaluateComponent, cleanPumpCurvePoints: cleanPumpCurvePoints,
    sanitizePumpCurve: sanitizePumpCurve, pumpCurveProblem: pumpCurveProblem,
    pumpCurveRange: pumpCurveRange, pumpHeadAt: pumpHeadAt,
    ORIFICE_CD: ORIFICE_CD, G: G };
  global.PID_EQUIPMENT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
