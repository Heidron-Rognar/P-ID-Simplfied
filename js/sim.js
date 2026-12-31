/* Live-simulation demonstrator — single-circuit parametric hydraulics.
 *
 * Pure and DOM-free (window.PID_SIM / module.exports). This is the first
 * slice of the Phase 1–3 path (see README/AGENTS): it applies ONE stated
 * volumetric flow to every completed pipe connection in the drawing and
 * computes, per connection, route length (from the derived route
 * polyline), velocity, Reynolds number, Darcy friction factor, and
 * Darcy–Weisbach pressure drop for the selected fluid at the selected
 * temperature. With params.solveOperatingPoint it additionally solves the
 * operating point of a SINGLE centrifugal pump (parametric or
 * user-depicted curve, see js/equipment.js) against the single-circuit
 * system curve by bisection — the manual stated flow remains the fallback
 * and is used whenever no operating point exists in the curve range.
 * It is NOT a network solver yet: no branch flow splits, no series/
 * parallel pump solving, no fitting database (minorK is a single stated
 * sum, default 0). Unsupported fluids and incomplete pipes fail/skip
 * explicitly — nothing is silently substituted.
 */
(function (global) {
  'use strict';

  var CALC = global.PID_CALC || (typeof module !== 'undefined' ? require('./calc.js') : null);
  var FLUIDS = global.PID_FLUIDS || (typeof module !== 'undefined' ? require('./fluids.js') : null);

  var DEFAULT_DIAMETER_MM = 50;
  var DEFAULT_SCALE_MM_PER_UNIT = 10;

  function parseDN(sizeDN) {
    var raw = String(sizeDN == null ? '' : sizeDN).trim().toUpperCase().replace(/^DN\s*/, '');
    if (!/^\d+$/.test(raw)) return null;
    var n = parseInt(raw, 10);
    return n > 0 ? n : null;
  }

  function polylineLength(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    var total = 0;
    for (var i = 1; i < points.length; i++) {
      total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    return total;
  }

  /* computeConnections(items, params)
   * items: [{id, sizeDN, floating, points}] — points from
   *   editor.connectionPoints(conn) (canvas units).
   * params: {fluidId, temperatureC, flowM3h, roughnessMm, minorK,
   *          scaleMmPerUnit, defaultDiameterMm}
   * Returns {ok, error?, fluid?, results:[{id, diameterMm,
   *   estimatedDiameter, lengthM, velocityMps, reynolds, frictionFactor,
   *   pressureDropPa, skipped?, skipReason?}], totalPressureDropPa,
   *   computedCount, warnings[]}. */
  function computeConnections(items, params) {
    params = params || {};
    var warnings = [];
    var props = FLUIDS.properties(params.fluidId || 'water', { temperatureC: params.temperatureC });
    if (!props.ok) return { ok: false, error: props.error, results: [], warnings: warnings };
    var flowM3h = +params.flowM3h;
    if (!(flowM3h > 0)) {
      return { ok: false, error: 'Set a positive volumetric flow (m³/h) to run the live simulation.',
        results: [], warnings: warnings };
    }
    var scale = Number.isFinite(+params.scaleMmPerUnit) && +params.scaleMmPerUnit > 0
      ? +params.scaleMmPerUnit : DEFAULT_SCALE_MM_PER_UNIT;
    var defaultDiameter = +params.defaultDiameterMm > 0 ? +params.defaultDiameterMm : DEFAULT_DIAMETER_MM;
    var results = [], total = 0, computed = 0;
    (items || []).forEach(function (item) {
      if (item.floating || !item.points) {
        results.push({ id: item.id, skipped: true,
          skipReason: 'floating endpoint — pipe is not connected' });
        return;
      }
      var lengthM = polylineLength(item.points) * scale / 1000;
      if (!(lengthM > 0)) {
        results.push({ id: item.id, skipped: true, skipReason: 'route has no length' });
        return;
      }
      var diameter = parseDN(item.sizeDN), estimated = false;
      if (diameter == null) {
        diameter = defaultDiameter; estimated = true;
        warnings.push(item.id + ': no DN tag — assumed DN' + diameter + ' (diameter is an estimate).');
      }
      var r = CALC.pipePressureDrop({ flowM3h: flowM3h, diameterMm: diameter, lengthM: lengthM,
        roughnessMm: params.roughnessMm, density: props.densityKgM3,
        dynamicViscosity: props.dynamicViscosityPaS, minorK: params.minorK || 0 });
      if (!r) {
        results.push({ id: item.id, skipped: true, skipReason: 'invalid pipe inputs' });
        return;
      }
      computed++; total += r.pressureDropPa;
      results.push({ id: item.id, diameterMm: diameter, estimatedDiameter: estimated,
        lengthM: lengthM, velocityMps: r.velocityMps, reynolds: r.reynolds,
        frictionFactor: r.frictionFactor, pressureDropPa: r.pressureDropPa });
    });
    return { ok: true, fluid: props, flowM3h: flowM3h, results: results,
      totalPressureDropPa: total, computedCount: computed, warnings: warnings };
  }

  function velocityByConnection(result) {
    var map = {};
    if (!result || !result.ok) return map;
    result.results.forEach(function (r) {
      if (!r.skipped) map[r.id] = r.velocityMps;
    });
    return map;
  }

  var EQUIP = global.PID_EQUIPMENT || (typeof module !== 'undefined' ? require('./equipment.js') : null);

  /* evaluateAtFlow(items, elements, params, flowM3h) — pipes plus
   * per-component results at one stated flow. Internal workhorse for
   * computeSystem and for the operating-point search. */
  function evaluateAtFlow(items, elements, params, flowM3h) {
    var p = {};
    Object.keys(params || {}).forEach(function (k) { p[k] = params[k]; });
    p.flowM3h = flowM3h;
    var pipe = computeConnections(items, p);
    if (!pipe.ok) return { ok: false, error: pipe.error, pipe: pipe, components: [], warnings: [] };
    var warnings = pipe.warnings.slice();
    var adjacentVelocity = {};
    (items || []).forEach(function (item, i) {
      var r = pipe.results[i];
      if (!r || r.skipped) return;
      [item.fromEl, item.toEl].forEach(function (uid) {
        if (uid && adjacentVelocity[uid] == null) adjacentVelocity[uid] = r.velocityMps;
      });
    });
    var components = [], componentDp = 0, pumpRise = 0;
    (elements || []).forEach(function (el) {
      var resolved = EQUIP.valuesFor(el);
      if (!resolved) return;
      var ev = EQUIP.evaluateComponent(resolved.type.id, resolved.values, {
        flowM3h: pipe.flowM3h, densityKgM3: pipe.fluid.densityKgM3,
        velocityMps: adjacentVelocity[el.uid] == null ? null : adjacentVelocity[el.uid]
      });
      var entry = { uid: el.uid, typeId: resolved.type.id, kind: resolved.type.kind,
        label: el.tag || el.label || el.uid };
      Object.keys(ev).forEach(function (k) { entry[k] = ev[k]; });
      if (ev.skipped) warnings.push(el.uid + ' (' + resolved.type.id + '): ' + ev.skipReason + '.');
      else if (resolved.type.kind === 'pump-curve' || resolved.type.kind === 'pump-pd') pumpRise += ev.pressureRisePa || 0;
      else componentDp += ev.pressureDropPa || 0;
      components.push(entry);
    });
    return { ok: true, pipe: pipe, components: components, warnings: warnings,
      totals: { pipeDpPa: pipe.totalPressureDropPa, componentDpPa: componentDp,
        pumpRisePa: pumpRise, netPa: pumpRise - pipe.totalPressureDropPa - componentDp } };
  }

  /* computeSystem(items, elements, params) — pipes (computeConnections)
   * plus per-component engineering data (PID_EQUIPMENT) for every element
   * that resolves to a component type and touches a completed pipe.
   * items carry fromEl/toEl so adjacency (first completed pipe velocity)
   * can be found. With params.solveOperatingPoint, the flow is solved
   * from pump curve ∩ system curve for a single centrifugal pump
   * (Formula.md F15); on failure the manual stated flow is used and
   * operatingPoint.reason says why. Returns {ok, error?, pipe,
   * components:[{uid, typeId, label, kind, pressureDropPa?,
   * pressureRisePa?, headM?, shaftPowerKw?, flowRatio?, kFactor?,
   * curveSource?, skipped?, skipReason?}],
   * totals:{pipeDpPa, componentDpPa, pumpRisePa, netPa},
   * operatingPoint:{solved, pumpUid, source, reason?, flowM3h?, headM?,
   * systemHeadM?}|null, warnings[]}. */
  function computeSystem(items, elements, params) {
    params = params || {};
    var manual = evaluateAtFlow(items, elements, params, params.flowM3h);
    if (!manual.ok) {
      return { ok: false, error: manual.error, pipe: manual.pipe, components: [], warnings: [], operatingPoint: null };
    }
    var operatingPoint = null, finalRes = manual;
    if (params.solveOperatingPoint) {
      operatingPoint = { solved: false, pumpUid: null, source: null, reason: null };
      var pumps = [];
      (elements || []).forEach(function (el) {
        var resolved = EQUIP.valuesFor(el);
        if (resolved && resolved.type.kind === 'pump-curve') pumps.push({ el: el, resolved: resolved });
      });
      if (!pumps.length) {
        operatingPoint.reason = 'no centrifugal pump in the circuit — add/assign one with a pump curve, or use Manual flow';
      } else if (pumps.length > 1) {
        operatingPoint.pumpUid = pumps[0].el.uid;
        operatingPoint.reason = 'multiple centrifugal pumps (' + pumps.length + ') — series/parallel pump solving is not supported yet (v1 solves a single pump)';
      } else {
        var pump = pumps[0], vals = pump.resolved.values;
        operatingPoint.pumpUid = pump.el.uid;
        operatingPoint.source = vals.curveSource || 'parametric';
        var problem = EQUIP.pumpCurveProblem(vals);
        var range = problem ? null : EQUIP.pumpCurveRange(vals);
        if (problem) {
          operatingPoint.reason = 'pump ' + pump.el.uid + ': ' + problem;
        } else {
          var rhoG = manual.pipe.fluid.densityKgM3 * EQUIP.G;
          var systemHeadAt = function (Q) {
            if (!(Q > 0)) return 0; /* no flow, no system loss */
            var ev = evaluateAtFlow(items, elements, params, Q);
            return ev.ok ? (ev.totals.pipeDpPa + ev.totals.componentDpPa) / rhoG : NaN;
          };
          var residual = function (Q) {
            var h = EQUIP.pumpHeadAt(vals, Q);
            return h == null ? NaN : h - systemHeadAt(Q);
          };
          var lo = range.minQ, hi = range.maxQ, rootQ = null;
          var flo = residual(lo);
          if (!Number.isFinite(flo)) {
            operatingPoint.reason = 'cannot evaluate pump/system head at the low end of the pump curve (Q=' + lo + ' m³/h)';
          } else if (flo < 0) {
            operatingPoint.reason = 'system head already exceeds pump head at the lowest available flow (Q=' + lo +
              ' m³/h) — operating point is below the pump curve range';
          } else if (flo === 0) {
            rootQ = lo;
          } else {
            var fhi, guard = 0;
            if (hi === Infinity) { /* flat parametric curve: expand bracket */
              hi = Math.max(lo * 2, numOr(vals.ratedFlowM3h, 1));
              fhi = residual(hi);
              while (fhi > 0 && guard++ < 80) { hi *= 2; fhi = residual(hi); }
            } else {
              fhi = residual(hi);
            }
            if (!Number.isFinite(fhi)) {
              operatingPoint.reason = 'cannot evaluate pump/system head at the high end of the pump curve';
            } else if (fhi > 0) {
              operatingPoint.reason = 'operating point is beyond the ' +
                (operatingPoint.source === 'points' ? 'depicted' : 'available') +
                ' pump curve range (pump head still exceeds system head at Q=' + range.maxQ +
                ' m³/h) — not extrapolated';
            } else if (fhi === 0) {
              rootQ = hi;
            } else {
              for (var iter = 0; iter < 100; iter++) {
                var mid = (lo + hi) / 2, fm = residual(mid);
                if (!Number.isFinite(fm)) break;
                if (fm === 0) { lo = hi = mid; break; }
                if (fm > 0) lo = mid; else hi = mid;
                if (hi - lo <= Math.max(1e-9, mid * 1e-10)) break;
              }
              rootQ = (lo + hi) / 2;
            }
          }
          if (rootQ != null) {
            var fin = evaluateAtFlow(items, elements, params, rootQ);
            if (fin.ok) {
              finalRes = fin;
              operatingPoint.solved = true;
              operatingPoint.flowM3h = rootQ;
              operatingPoint.headM = EQUIP.pumpHeadAt(vals, rootQ);
              operatingPoint.systemHeadM = (fin.totals.pipeDpPa + fin.totals.componentDpPa) / rhoG;
            } else {
              operatingPoint.reason = 'final evaluation at the solved flow failed: ' + fin.error;
            }
          }
        }
      }
      if (!operatingPoint.solved && operatingPoint.reason) {
        finalRes.warnings = finalRes.warnings.concat(
          (operatingPoint.pumpUid || 'pump') + ': operating point not solved — ' + operatingPoint.reason + '.');
      }
    }
    return { ok: true, pipe: finalRes.pipe, components: finalRes.components,
      warnings: finalRes.warnings, totals: finalRes.totals, operatingPoint: operatingPoint };
  }

  function numOr(v, fallback) { var n = +v; return Number.isFinite(n) && n > 0 ? n : fallback; }

  var api = { parseDN: parseDN, polylineLength: polylineLength,
    computeConnections: computeConnections, computeSystem: computeSystem,
    velocityByConnection: velocityByConnection,
    DEFAULT_DIAMETER_MM: DEFAULT_DIAMETER_MM, DEFAULT_SCALE_MM_PER_UNIT: DEFAULT_SCALE_MM_PER_UNIT };
  global.PID_SIM = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
