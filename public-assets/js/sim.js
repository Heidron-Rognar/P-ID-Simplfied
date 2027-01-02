/* Live-simulation demonstrator — single-circuit parametric hydraulics.
 *
 * Pure and DOM-free (window.PID_SIM / module.exports). This is the first
 * slice of the Phase 1–3 path (see README/AGENTS): it applies ONE stated
 * volumetric flow to every completed pipe connection in the drawing and
 * computes, per connection, route length (from the derived route
 * polyline), velocity, Reynolds number, Darcy friction factor, and
 * Darcy–Weisbach pressure drop for the selected fluid at the selected
 * temperature. With params.solveOperatingPoint it additionally solves the
 * operating point (parametric or user-depicted pump curves, see
 * js/equipment.js) for supported single-circuit patterns — a series
 * path/cycle with any number of pumps, or one parallel section (trunk
 * pumps with passive branches, or parallel branch pumps) — by nested
 * bisection; the manual stated flow remains the fallback and is used
 * whenever no operating point exists in the curve range. It is NOT a
 * general network solver yet: unsupported branching fails explicitly,
 * and there is no fitting database (minorK is a single stated sum,
 * default 0). Unsupported fluids and incomplete pipes fail/skip
 * explicitly — nothing is silently substituted.
 */
(function (global) {
  'use strict';

  var CALC = global.PID_CALC || (typeof module !== 'undefined' ? require('./calc.js') : null);
  var FLUIDS = global.PID_FLUIDS || (typeof module !== 'undefined' ? require('./fluids.js') : null);

  var DEFAULT_DIAMETER_MM = 50;
  var DEFAULT_SCALE_MM_PER_UNIT = 10;

  function parseDN(sizeDN) {
    var raw;
    try { raw = String(sizeDN == null ? '' : sizeDN).trim().toUpperCase().replace(/^DN\s*/, ''); }
    catch (e) { return null; } /* audit R22: null-prototype/Proxy junk degrades to no-DN */
    if (!/^\d+$/.test(raw)) return null;
    var n = parseInt(raw, 10);
    return n > 0 ? n : null;
  }

  function polylineLength(points) {
    if (!Array.isArray(points) || points.length < 2) return 0;
    var total = 0;
    try {
      for (var i = 1; i < points.length; i++) {
        var a = points[i - 1], b = points[i];
        if (!a || !b || typeof a !== 'object' || typeof b !== 'object') continue;
        var seg = Math.hypot(safeNum(b.x) - safeNum(a.x), safeNum(b.y) - safeNum(a.y));
        total += Number.isFinite(seg) ? seg : 0; /* audit R22: junk coords contribute 0, never NaN */
      }
    } catch (e) { /* hostile arrays degrade to the partial length */ }
    return total;
  }

  /* Weighted route-bend count of a derived route polyline: duplicate and
   * collinear vertices are removed, each remaining direction change
   * contributes angle/(90°) (a drawn 90° elbow = 1, 45° = 0.5). Used to
   * charge route-bend minor loss K_bend per weighted bend (F17). */
  function bendWeight(points) {
    if (!Array.isArray(points) || points.length < 3) return 0;
    var sane = []; /* audit R22: junk points are dropped, coords coerced via safeNum.
     * QA round: points whose coords are not finite are dropped too —
     * a leading NaN point otherwise poisoned every segment (weight 0
     * for a route with a real bend after it). */
    try {
      points.forEach(function (pt) {
        if (pt && typeof pt === 'object') {
          var px = safeNum(pt.x), py = safeNum(pt.y);
          if (Number.isFinite(px) && Number.isFinite(py)) sane.push({ x: px, y: py });
        }
      });
    } catch (e) { return 0; }
    var pts = [];
    sane.forEach(function (pt) {
      var last = pts[pts.length - 1];
      if (!last || Math.abs(pt.x - last.x) > 1e-9 || Math.abs(pt.y - last.y) > 1e-9) pts.push(pt);
    });
    var cleaned = [];
    for (var i = 0; i < pts.length; i++) {
      if (i > 0 && i < pts.length - 1) {
        var a = pts[i - 1], b = pts[i], c = pts[i + 1];
        var ux = b.x - a.x, uy = b.y - a.y, vx = c.x - b.x, vy = c.y - b.y;
        var lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
        /* QA round: decide collinearity on NORMALIZED components —
         * cross and lu*lv both overflow to Infinity at ~1e200 coords
         * (Infinity/Infinity = NaN, bend silently lost). */
        if (lu > 0 && lv > 0) {
          var sinA = (ux / lu) * (vy / lv) - (uy / lu) * (vx / lv);
          var cosA = (ux / lu) * (vx / lv) + (uy / lu) * (vy / lv);
          if (Math.abs(sinA) <= 1e-9 && cosA > 0) continue; /* collinear */
        }
      }
      cleaned.push(pts[i]);
    }
    var total = 0;
    for (var j = 1; j < cleaned.length - 1; j++) {
      var p0 = cleaned[j - 1], p1 = cleaned[j], p2 = cleaned[j + 1];
      var ax = p1.x - p0.x, ay = p1.y - p0.y, bx = p2.x - p1.x, by = p2.y - p1.y;
      var la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (!la || !lb) continue;
      /* Normalized dot product: ax*bx+ay*by overflows to Infinity at
       * ~1e200 coords and la*lb likewise — Infinity/Infinity = NaN
       * turned the bend weight NaN and silently skipped the pipe
       * (QA round). Components are ≤1, so this cannot overflow. */
      var cos = Math.max(-1, Math.min(1, (ax / la) * (bx / lb) + (ay / la) * (by / lb)));
      total += Math.acos(cos) / (Math.PI / 2);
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
  function safeNum(v) { try { return +v; } catch (e) { return NaN; } } /* +Symbol / throwing valueOf degrade to NaN, never crash */
  /* Strict numeric parameter (QA round, EQ-01 aligned): only genuine
   * numbers pass — ''/false/[] must NOT coerce to 0 via safeNum for
   * stated engineering inputs (glycolVolPct, minorK, bendK). */
  function strictNum(v) { return typeof v === 'number' ? v : NaN; }
  function cleanParams(params) {
    var p = {};
    /* Hostile ownKeys (throwing Proxy) degrades the whole params
     * object to absent — downstream then fails honestly on the
     * missing stated inputs, never fabricates values (P0-01/QA-01). */
    var keys = [];
    try { if (params && typeof params === 'object') keys = Object.keys(params); } catch (e) { keys = []; }
    keys.forEach(function (k) {
      try { p[k] = params[k]; } catch (e) { /* throwing getters are treated as absent */ }
    });
    return p;
  }
  function safeArray(a) {
    try {
      if (!Array.isArray(a)) return [];
      var out = [];
      for (var i = 0; i < a.length; i++) { try { out.push(a[i]); } catch (e) { out.push(null); } } /* hostile index getters become null entries */
      return out;
    } catch (e) { return []; }
  }

  function computeConnections(items, params) {
    params = cleanParams(params);
    items = safeArray(items);
    var warnings = [];
    /* pressurePa (Phase 5/A49): stated absolute LOOP (system)
     * pressure in Pa, threaded to the fluid backend (saturation
     * guard lives in js/fluids.js). Absent -> backend default
     * 1 atm; the app's System-pressure field (slice 2b) feeds this
     * param. QA2 P10-05: this is the loop pressure, NOT site
     * barometric pressure — the Elevation field only seeds it with
     * the ISA ambient value; pressurized loops state their own. */
    var props = FLUIDS.properties(params.fluidId || 'water', { temperatureC: params.temperatureC,
      concentration: params.glycolVolPct != null ? strictNum(params.glycolVolPct) / 100 : undefined,
      pressurePa: params.pressurePa != null ? strictNum(params.pressurePa) : undefined });
    if (!props.ok) return { ok: false, error: props.error, results: [], warnings: warnings };
    var flowM3h = safeNum(params.flowM3h);
    if (!(flowM3h > 0) || !Number.isFinite(flowM3h)) { /* Infinity is not a settable flow (audit R16) */
      return { ok: false, error: 'Set a positive volumetric flow (m³/h) to run the live simulation.',
        results: [], warnings: warnings };
    }
    var statedMinorK = params.minorK == null ? 0 : strictNum(params.minorK);
    if (!Number.isFinite(statedMinorK) || statedMinorK < 0) {
      return { ok: false, error: 'minorK (stated ΣK) must be a finite number ≥ 0.', results: [], warnings: warnings };
    }
    /* QA round: bendK used to clamp silently (Math.max(0, …||0)) —
     * bendK:-5 and bendK:'abc' computed identically to bendK:0.
     * A stated coefficient that is present must be a finite number ≥ 0. */
    var statedBendK = params.bendK == null ? 0 : strictNum(params.bendK);
    if (!Number.isFinite(statedBendK) || statedBendK < 0) {
      return { ok: false, error: 'bendK (route-bend loss coefficient) must be a finite number ≥ 0.', results: [], warnings: warnings };
    }
    /* Same stated-parameter rule for roughness (S3-04): absent is
     * smooth-pipe default downstream; present must be a genuine
     * finite number ≥ 0 — a negative roughness used to slip past
     * with ok:true (calc's frictionFactor null only skipped the
     * pipes it touched, and an empty system reported a clean 0). */
    var statedRoughness = params.roughnessMm == null ? undefined : strictNum(params.roughnessMm);
    if (statedRoughness !== undefined && (!Number.isFinite(statedRoughness) || statedRoughness < 0)) {
      return { ok: false, error: 'roughnessMm (stated pipe roughness) must be a finite number ≥ 0.', results: [], warnings: warnings };
    }
    var scaleN = safeNum(params.scaleMmPerUnit);
    var scale = Number.isFinite(scaleN) && scaleN > 0 ? scaleN : DEFAULT_SCALE_MM_PER_UNIT;
    /* QA12: a STATED defaultDiameterMm must be finite > 0 (same
     * stated-parameter rule as minorK/bendK above) — Infinity/-5/'abc'
     * used to fall back silently to DN50, hiding a broken input.
     * Absent still defaults to DN50. */
    var statedDefDia = params.defaultDiameterMm == null ? null : strictNum(params.defaultDiameterMm);
    if (statedDefDia != null && !(Number.isFinite(statedDefDia) && statedDefDia > 0)) {
      return { ok: false, error: 'defaultDiameterMm (assumed diameter for untagged pipes) must be a finite number > 0.', results: [], warnings: warnings };
    }
    var defaultDiameter = statedDefDia != null ? statedDefDia : DEFAULT_DIAMETER_MM;
    var results = [], total = 0, computed = 0;
    (Array.isArray(items) ? items : []).forEach(function (item) {
      if (!item || typeof item !== 'object') {
        results.push({ id: null, skipped: true, skipReason: 'invalid pipe entry' });
        return;
      }
      if (!isHydraulicSystemId(item.system)) {
        results.push({ id: item.id, skipped: true,
          skipReason: 'non-hydraulic system "' + (typeof item.system === 'string' ? item.system : 'unknown') +
            '" — excluded from liquid hydraulics' });
        return;
      }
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
      /* F25: an explicit inner diameter (Schedule 40/80 basis from the app) wins over the nominal DN. */
      var diameter = (typeof item.innerDiameterMm === 'number' && isFinite(item.innerDiameterMm) && item.innerDiameterMm > 0) ? item.innerDiameterMm : parseDN(item.sizeDN), estimated = false;
      if (diameter == null) {
        diameter = defaultDiameter; estimated = true;
        warnings.push(item.id + ': no DN tag — assumed DN' + diameter + ' (diameter is an estimate).');
      }
      var itemFlow = flowM3h;
      try {
        if (params.flowByConnection && params.flowByConnection[item.id] != null) itemFlow = safeNum(params.flowByConnection[item.id]);
      } catch (e) { itemFlow = flowM3h; }
      if (!(itemFlow > 0) || !Number.isFinite(itemFlow)) {
        results.push({ id: item.id, skipped: true, skipReason: 'invalid pipe flow' });
        return;
      }
      var itemBendWeight = bendWeight(item.points);
      var itemMinorK = statedMinorK + statedBendK * itemBendWeight;
      var r = CALC.pipePressureDrop({ flowM3h: itemFlow, diameterMm: diameter, lengthM: lengthM,
        roughnessMm: statedRoughness, density: props.densityKgM3,
        dynamicViscosity: props.dynamicViscosityPaS, minorK: itemMinorK });
      if (!r) {
        /* QA round: say so loudly — at extreme flows/diameters the
         * Darcy result overflows to null and the pipe used to vanish
         * from the total with no trace (totalPressureDropPa: 0). */
        warnings.push(item.id + ': pipe could not be evaluated (invalid pipe inputs — flow, diameter, roughness or fluid values out of computable range); excluded from the total pressure drop.');
        results.push({ id: item.id, skipped: true, skipReason: 'invalid pipe inputs' });
        return;
      }
      computed++; total += r.pressureDropPa;
      results.push({ id: item.id, flowM3h: itemFlow, diameterMm: diameter, estimatedDiameter: estimated,
        lengthM: lengthM, bendWeight: itemBendWeight, velocityMps: r.velocityMps, reynolds: r.reynolds,
        frictionFactor: r.frictionFactor, pressureDropPa: r.pressureDropPa });
    });
    return { ok: true, fluid: props, flowM3h: flowM3h, results: results,
      totalPressureDropPa: total, computedCount: computed, warnings: warnings };
  }

  function velocityByConnection(result) {
    var map = Object.create(null);
    try {
      if (!result || !result.ok) return map;
      result.results.forEach(function (r) {
        if (!r.skipped) map[r.id] = r.velocityMps;
      });
    } catch (e) { /* audit R22: hostile result shapes degrade to the partial map */ }
    return map;
  }

  var EQUIP = global.PID_EQUIPMENT || (typeof module !== 'undefined' ? require('./equipment.js') : null);

  /* evaluateAtFlow(items, elements, params, flowM3h) — pipes plus
   * per-component results at one stated flow. Internal workhorse for
   * computeSystem and for the operating-point search. */
  function evaluateAtFlow(items, elements, params, flowM3h, flowByConnection) {
    var p = cleanParams(params);
    p.flowM3h = flowM3h;
    p.flowByConnection = flowByConnection || null;
    var pipe = computeConnections(items, p);
    if (!pipe.ok) return { ok: false, error: pipe.error, pipe: pipe, components: [], warnings: [] };
    var warnings = pipe.warnings.slice();
    var adjacentVelocity = Object.create(null), adjacentFlow = Object.create(null), incidentPorts = Object.create(null);
    /* Velocity/flow source per component: the incident computed pipe
     * with the lowest connection id — deterministic, never dependent
     * on items[] drawing order (A38). Disagreement warns explicitly. */
    var incidentByUid = Object.create(null), incidentChoice = Object.create(null), velocityAmbiguous = Object.create(null);
    (Array.isArray(items) ? items : []).forEach(function (item, i) {
      var r = pipe.results[i];
      if (!r || r.skipped) return;
      [item.fromEl, item.toEl].forEach(function (uid) {
        if (!uid) return;
        (incidentByUid[uid] = incidentByUid[uid] || []).push(
          { id: item.id, velocityMps: r.velocityMps, flowM3h: r.flowM3h });
        (incidentPorts[uid] = incidentPorts[uid] || []).push(endpointPort(item, uid));
      });
    });
    Object.keys(incidentByUid).forEach(function (uid) {
      var inc = incidentByUid[uid].slice().sort(function (a, b) { return connIdCompare(a.id, b.id); });
      incidentChoice[uid] = inc[0];
      adjacentVelocity[uid] = inc[0].velocityMps;
      adjacentFlow[uid] = inc[0].flowM3h; /* per-pipe flow (branch flow in parallel topologies) */
      velocityAmbiguous[uid] = inc.some(function (c2) { return c2.velocityMps !== inc[0].velocityMps; });
    });
    var components = [], componentDp = 0, pumpRise = 0;
    (Array.isArray(elements) ? elements : []).forEach(function (el) {
      var resolved = EQUIP.valuesFor(el);
      if (!resolved) return;
      if (!incidentByUid[el.uid]) {
        /* Not on any computed pipe: never evaluated at the global
         * flow (a loose chiller/pump used to pollute the totals). */
        components.push({ uid: el.uid, typeId: resolved.type.id, kind: resolved.type.kind,
          label: el.tag || el.label || el.uid, skipped: true,
          skipReason: 'not connected to any computed pipe' });
        warnings.push(el.uid + ' (' + resolved.type.id + '): not connected to any computed pipe — excluded from totals.');
        return;
      }
      var compValues = resolved.values;
      if (resolved.type.id === 'tee') {
        compValues = {};
        Object.keys(resolved.values).forEach(function (k) { compValues[k] = resolved.values[k]; });
        compValues.kFactor = teeKForPorts(resolved.values, incidentPorts[el.uid]);
      }
      var ev = EQUIP.evaluateComponent(resolved.type.id, compValues, {
        flowM3h: adjacentFlow[el.uid] != null ? adjacentFlow[el.uid] : pipe.flowM3h,
        densityKgM3: pipe.fluid.densityKgM3,
        velocityMps: adjacentVelocity[el.uid] == null ? null : adjacentVelocity[el.uid]
      });
      var entry = { uid: el.uid, typeId: resolved.type.id, kind: resolved.type.kind,
        label: el.tag || el.label || el.uid };
      Object.keys(ev).forEach(function (k) { entry[k] = ev[k]; });
      if (!ev.skipped && velocityAmbiguous[el.uid]) {
        warnings.push(el.uid + ' (' + resolved.type.id + '): incident pipes have different velocities — velocity of pipe ' +
          incidentChoice[el.uid].id + ' used (deterministic); component loss is approximate.');
      }
      if (!ev.skipped && resolved.type.id === 'tee' && incidentPorts[el.uid] &&
          incidentPorts[el.uid].indexOf('branch') < 0) {
        warnings.push(el.uid + ' (tee): no incident connection uses a port named "branch" — run-through K applied on every path; rename the branch port to "branch" for branch K.');
      }
      if (!ev.skipped && resolved.type.kind === 'pump-pd') {
        warnings.push(el.uid + ' (' + resolved.type.id + '): positive-displacement pump is a fixed-flow source (A14) — its pressure rise is set by the system and excluded from totals.');
      }
      if (isPumpResolved(resolved) && incidentPorts[el.uid] &&
          incidentPorts[el.uid].indexOf('discharge') < 0) {
        warnings.push(el.uid + ' (' + resolved.type.id + '): pump symbol has no discharge/suction-named ports — pump direction through this symbol is unverified (assign a pump symbol with named suction/discharge ports, or wire-check manually).');
      }
      if (ev.skipped) warnings.push(el.uid + ' (' + resolved.type.id + '): ' + ev.skipReason + '.');
      else if (resolved.type.kind === 'pump-curve' || resolved.type.kind === 'pump-pd') pumpRise += ev.pressureRisePa || 0;
      else componentDp += ev.pressureDropPa || 0;
      components.push(entry);
    });
    return { ok: true, pipe: pipe, components: components, warnings: warnings,
      totals: { pipeDpPa: pipe.totalPressureDropPa, componentDpPa: componentDp,
        pumpRisePa: pumpRise, netPa: pumpRise - pipe.totalPressureDropPa - componentDp } };
  }

  /* ---------- circuit topology (series / parallel-section, v-next) ----------
   * The completed connections plus placed elements form an undirected
   * element graph (ports matter only for pump orientation). Supported
   * single-circuit patterns (Formula.md F16):
   *  - 'series': a simple path or cycle (all degrees ≤ 2) — any number
   *    of pumps in series (heads add), loads in series (losses add).
   *  - 'theta': exactly two degree-3 junctions joined by three disjoint
   *    paths — a trunk path plus two parallel branches. Pumps may sit
   *    in the trunk ('trunk-pumps', parallel passive loads) or in the
   *    branches ('parallel-pumps', passive trunk); mixed placement is
   *    unsupported explicitly. Anything else is unsupported with reason.
   * items carry fromEl/fromPort/toEl/toPort; elements carry eng data. */

  function endpointPort(item, uid) {
    if (!item) return null;
    if (item.fromEl === uid) return item.fromPort || null;
    if (item.toEl === uid) return item.toPort || null;
    return null;
  }

  /* Tee loss coefficient by through-path: turning into/out of the
   * 'branch' port costs the branch K; running straight in->out costs
   * the (smaller) run K. Defaults: branch 1.5, run 0.5 (F17/A33). */
  function teeKForPorts(values, ports) {
    values = values || {};
    if (ports && ports.indexOf('branch') >= 0) return numOr(values.kFactor, 1.5);
    return values.runKFactor != null && Number.isFinite(+values.runKFactor) ? +values.runKFactor : 0.5;
  }

  function junctionK(resolved, port) {
    if (resolved && resolved.type.id === 'tee') return teeKForPorts(resolved.values, [port]);
    return port === 'branch' ? 1.5 : 0.5;
  }

  function isPumpResolved(resolved) {
    return resolved && (resolved.type.kind === 'pump-curve' || resolved.type.kind === 'pump-pd');
  }

  /* Only true liquid lines enter hydraulics. Untagged connections
   * (legacy drawings, drawn before systems existed) count as process
   * lines; every tagged non-liquid system is skipped explicitly —
   * never silently calculated as water. */
  function isHydraulicSystemId(sys) {
    return sys == null || sys === '' || sys === 'process' || sys === 'cooling-water';
  }

  /* Natural connection-id order: 'c2' before 'c10' (lexicographic
   * string sort put c10 first). Deterministic, prefix-aware. */
  function connIdCompare(a, b) {
    var sa, sb;
    try { sa = String(a); } catch (e) { sa = ''; }
    try { sb = String(b); } catch (e) { sb = ''; }
    var ma = sa.match(/^(.*?)(\d+)$/), mb = sb.match(/^(.*?)(\d+)$/);
    if (ma && mb && ma[1] === mb[1]) {
      /* Compare digit runs as strings (QA low): Number('9'.repeat(400))
       * is Infinity and Infinity−Infinity = NaN poisoned sorts. */
      var da = ma[2].replace(/^0+/, '') || '0', db = mb[2].replace(/^0+/, '') || '0';
      if (da.length !== db.length) return da.length < db.length ? -1 : 1;
      if (da !== db) return da < db ? -1 : 1;
      /* Numerically equal (c02 vs c2): fall through to the string
       * tie-break for a total order. */
    }
    return sa < sb ? -1 : (sa > sb ? 1 : 0);
  }

  function pdPumpUidsIn(topo) {
    var out = [];
    [topo.trunk].concat(topo.branches || []).forEach(function (path) {
      if (!path) return;
      (path.evalUids || []).forEach(function (uid) {
        var r = topo.graph.resolved[uid];
        if (r && r.type.kind === 'pump-pd' && out.indexOf(uid) < 0) out.push(uid);
      });
    });
    return out;
  }

  /* Signed flow direction per connection (+1 = flow fromEl -> toEl,
   * -1 = toEl -> fromEl) from topology traversal order, oriented so
   * flow leaves the first pump through its discharge port. Drives
   * flow-animation direction (A39); {} for unsupported topologies. */
  function flowSignsForTopology(topo, items) {
    var signs = Object.create(null);
    if (!topo || topo.unsupportedReason) return signs;
    function applyPath(path) {
      if (!path || !path.seq || !path.edges) return;
      path.edges.forEach(function (item, i) {
        if (item.fromEl === path.seq[i] && item.toEl === path.seq[i + 1]) signs[item.id] = 1;
        else if (item.fromEl === path.seq[i + 1] && item.toEl === path.seq[i]) signs[item.id] = -1;
      });
    }
    if (topo.kind === 'series') applyPath(topo.path);
    else if (topo.kind === 'theta') { applyPath(topo.trunk); (topo.branches || []).forEach(applyPath); }
    var resolved = topo.graph && topo.graph.resolved;
    var flip = false, anchored = false;
    (Array.isArray(items) ? items : []).forEach(function (item) {
      if (!item || anchored || signs[item.id] == null) return;
      [[item.fromEl, item.fromPort, 1], [item.toEl, item.toPort, -1]].forEach(function (en) {
        if (anchored) return;
        var res = resolved && resolved[en[0]];
        if (res && isPumpResolved(res) && en[1] === 'discharge') {
          if (signs[item.id] !== en[2]) flip = true; /* flow must LEAVE the pump here */
          anchored = true;
        }
      });
    });
    if (flip) Object.keys(signs).forEach(function (k) { signs[k] = -signs[k]; });
    return signs;
  }

  /* Signed pump direction along a path traversal: +1 if flow enters the
   * suction port and leaves discharge, -1 if reversed. Unnamed ports
   * (topology assumed from drawing order) default to +1. */
  function pumpSign(path, uid) {
    var seq = path.seq, edges = path.edges;
    var idx = seq.indexOf(uid);
    if (idx < 0) return 1;
    var inEdge = idx > 0 ? edges[idx - 1] : (path.cycle ? edges[edges.length - 1] : null);
    var outEdge = idx < seq.length - 1 ? edges[idx] : (path.cycle ? edges[0] : null);
    var inPort = inEdge ? endpointPort(inEdge, uid) : null;
    var outPort = outEdge ? endpointPort(outEdge, uid) : null;
    if (inPort === 'suction' && outPort === 'discharge') return 1;
    /* QA12 (head-to-head plumbing): entering through the discharge
     * port, or leaving through the suction port, means this pump is
     * traversed backwards — discharge-to-discharge and
     * suction-to-suction pairings make the downstream pump reversed
     * (opposing), never silently series-aiding. Unnamed ports keep
     * the +1 drawing-order default. */
    if (inPort === 'discharge' || outPort === 'suction') return -1;
    return 1;
  }

  /* Stage C1a (STAGE-C-SCOPE.md §3.1): network graph extraction —
   * behaviour-identical refactor of detectTopology's graph build.
   * C1b's nodal solver will consume this graph directly; the
   * pattern classification below stays until the shim lands.
   * components = connected components (Stage C circuits, D1). */
  function buildNetworkGraph(items, elements) {
    var byUid = Object.create(null), resolved = Object.create(null);
    (Array.isArray(elements) ? elements : []).forEach(function (el) {
      if (!el || typeof el !== 'object') return;
      byUid[el.uid] = el;
      var r = EQUIP.valuesFor(el);
      if (r) resolved[el.uid] = r;
    });
    var adjacency = Object.create(null), edges = [], hasSelfLoop = Object.create(null);
    (Array.isArray(items) ? items : []).forEach(function (item) {
      if (!item || !isHydraulicSystemId(item.system)) return; /* non-hydraulic lines (electrical, steam, air, gas, drain, signals) are not pipe paths */
      if (item.floating || !item.fromEl || !item.toEl || !byUid[item.fromEl] || !byUid[item.toEl]) return;
      if (item.fromEl === item.toEl) { hasSelfLoop[item.fromEl] = item.id; return; }
      var e = { item: item, id: item.id, from: item.fromEl, to: item.toEl };
      edges.push(e);
      (adjacency[item.fromEl] = adjacency[item.fromEl] || []).push({ to: item.toEl, edge: e });
      (adjacency[item.toEl] = adjacency[item.toEl] || []).push({ to: item.fromEl, edge: e });
    });
    var graph = { byUid: byUid, resolved: resolved, adjacency: adjacency, edges: edges };
    /* connected components (nodes with edges) */
    var seen = Object.create(null), components = [];
    Object.keys(adjacency).forEach(function (start) {
      if (seen[start]) return;
      var comp = [], stack = [start];
      seen[start] = true;
      while (stack.length) {
        var n = stack.pop();
        comp.push(n);
        (adjacency[n] || []).forEach(function (a) { if (!seen[a.to]) { seen[a.to] = true; stack.push(a.to); } });
      }
      components.push(comp);
    });
    return { graph: graph, hasSelfLoop: hasSelfLoop, components: components };
  }

  function detectTopology(items, elements) {
    var bg = buildNetworkGraph(items, elements);
    var graph = bg.graph, hasSelfLoop = bg.hasSelfLoop, components = bg.components;
    var adjacency = graph.adjacency, edges = graph.edges, resolved = graph.resolved;
    if (!edges.length) return { unsupportedReason: 'no completed pipe connections between components', hasBranching: false, graph: graph };
    function compHasPump(comp) {
      return comp.some(function (uid) { return isPumpResolved(resolved[uid]); });
    }
    var pumpComps = components.filter(compHasPump);
    if (pumpComps.length > 1) {
      return { unsupportedReason: 'multiple separate pump circuits — this slice solves one circuit at a time',
        hasBranching: components.some(function (c) { return c.some(function (n) { return (adjacency[n] || []).length >= 3; }); }),
        focusNodes: pumpComps[0], graph: graph };
    }
    var focus = pumpComps[0] || (components.length === 1 ? components[0] : null);
    if (!focus) {
      return { unsupportedReason: 'multiple disconnected circuits with no single pump circuit to solve',
        hasBranching: false, graph: graph };
    }
    var selfNode = focus.filter(function (n) { return hasSelfLoop[n]; })[0];
    if (selfNode) {
      return { unsupportedReason: 'self-loop connection at ' + selfNode + ' is not a supported circuit topology',
        hasBranching: false, focusNodes: focus, graph: graph };
    }
    var degrees = Object.create(null);
    focus.forEach(function (n) { degrees[n] = (adjacency[n] || []).length; });
    var hasBranching = focus.some(function (n) { return degrees[n] >= 3; });
    function compEdges() {
      var inFocus = Object.create(null);
      focus.forEach(function (n) { inFocus[n] = true; });
      return edges.filter(function (e) { return inFocus[e.from]; });
    }
    var focusEdgeCount = compEdges().length; /* QA9-01: hoisted (was an O(E) filter per walk step -> O(N^2) chains); value is static for this focus component */
    function walkFrom(start, firstEntry, endNode) {
      var seq = [start], pathEdges = [], pathEdgeSet = new Set(), prev = null, cur = start, entry = firstEntry || null;
      while (true) {
        var next = null;
        if (entry && entry.edge !== prev && seq.length === 1) next = entry;
        else {
          var cands = (adjacency[cur] || []).filter(function (a) { return a.edge !== prev && !pathEdgeSet.has(a.edge); });
          next = cands[0] || null;
        }
        if (!next) break;
        pathEdges.push(next.edge); pathEdgeSet.add(next.edge);
        prev = next.edge;
        cur = next.to;
        seq.push(cur);
        if (endNode && cur === endNode) break;
        if (!endNode && cur === start) break;
        if (pathEdges.length > focusEdgeCount) break;
      }
      return { seq: seq, edges: pathEdges };
    }
    var maxDeg = Math.max.apply(null, focus.map(function (n) { return degrees[n]; }));
    if (maxDeg <= 2) {
      var startNode = focus.filter(function (n) { return degrees[n] === 1; })[0] || focus[0];
      var walked = walkFrom(startNode, null, null);
      var closed = walked.seq.length > 1 && walked.seq[walked.seq.length - 1] === startNode;
      if (walked.edges.length !== focusEdgeCount) {
        return { unsupportedReason: 'could not trace the series circuit (graph walk covered ' + walked.edges.length +
          ' of ' + focusEdgeCount + ' pipes)', hasBranching: false, focusNodes: focus, graph: graph };
      }
      var seriesPath = { seq: walked.seq, edges: walked.edges.map(function (e) { return e.item; }),
        evalUids: closed ? walked.seq.slice(0, -1) : walked.seq.slice(), cycle: closed };
      var signs = seriesPath.evalUids.filter(function (uid) { return isPumpResolved(resolved[uid]); })
        .map(function (uid) { return pumpSign(seriesPath, uid); });
      if (signs.length && signs.every(function (s) { return s < 0; })) {
        seriesPath.seq = walked.seq.slice().reverse();
        seriesPath.edges = seriesPath.edges.slice().reverse();
      } else if (signs.some(function (s) { return s < 0; })) {
        return { unsupportedReason: 'pumps in the series circuit are oriented in opposite directions',
          hasBranching: false, focusNodes: focus, graph: graph };
      }
      return { kind: 'series', path: seriesPath, focusNodes: focus, hasBranching: false, graph: graph };
    }
    var junctions = focus.filter(function (n) { return degrees[n] === 3; });
    var othersOk = focus.every(function (n) { return degrees[n] === 2 || degrees[n] === 3; });
    if (junctions.length !== 2 || !othersOk) {
      var degList = focus.filter(function (n) { return degrees[n] !== 2; })
        .map(function (n) { return n + ' (degree ' + degrees[n] + ')'; }).join(', ');
      return { unsupportedReason: 'branching topology is not a supported pattern (non-series nodes: ' + degList +
        ') — supported: single series loop, or two parallel branches between two junctions',
        hasBranching: true, focusNodes: focus, graph: graph };
    }
    var Ja = junctions[0], Jb = junctions[1];
    /* Junctions must be tee elements (or unresolved plain nodes): a pump
     * or equipment load AS a junction is sliced out of every path's
     * evalUids, silently vanishing from the circuit — a pump-junction
     * read as the misleading 'no pump in the circuit' (SIM-06). */
    var badJunction = [Ja, Jb].filter(function (j) {
      var rj = resolved[j];
      return rj && rj.type.id !== 'tee';
    })[0];
    if (badJunction) {
      return { unsupportedReason: 'junction element ' + badJunction + ' (' + resolved[badJunction].type.id +
        ') is not a tee junction — parallel sections need tee junctions between the branches; elements used as junctions are not evaluated',
        hasBranching: true, focusNodes: focus, graph: graph };
    }
    var rawPaths = (adjacency[Ja] || []).map(function (entry) {
      var w = walkFrom(Ja, entry, Jb);
      return { seq: w.seq, edges: w.edges.map(function (e) { return e.item; }),
        evalUids: w.seq.slice(1, -1), cycle: false };
    });
    var usedCount = Object.create(null);
    rawPaths.forEach(function (p) { p.edges.forEach(function (it) { usedCount[it.id] = (usedCount[it.id] || 0) + 1; }); });
    var allUsedOnce = rawPaths.length === 3 && compEdges().every(function (e) { return usedCount[e.id] === 1; }) &&
      rawPaths.every(function (p) { return p.seq[p.seq.length - 1] === Jb; });
    if (!allUsedOnce) {
      return { unsupportedReason: 'could not trace three disjoint paths between junctions ' + Ja + ' and ' + Jb,
        hasBranching: true, focusNodes: focus, graph: graph };
    }
    function reversePath(p) {
      return { seq: p.seq.slice().reverse(), edges: p.edges.slice().reverse(), evalUids: p.evalUids.slice(), cycle: false };
    }
    function pumpSignsAlong(p) {
      return p.evalUids.filter(function (uid) { return isPumpResolved(resolved[uid]); })
        .map(function (uid) { return pumpSign(p, uid); });
    }
    function pumpCount(p) {
      return p.evalUids.filter(function (uid) { return isPumpResolved(resolved[uid]); }).length;
    }
    var counts = rawPaths.map(pumpCount);
    var pumpPathIdx = counts.map(function (c, i) { return c > 0 ? i : -1; }).filter(function (i) { return i >= 0; });
    var topo = { kind: 'theta', focusNodes: focus, hasBranching: true, graph: graph, junctions: [Ja, Jb] };
    if (pumpPathIdx.length === 1) {
      /* pumps concentrated in one path = trunk pumps, other paths are parallel passive loads.
       * Trunk flow S->D (suction to discharge junction); branches flow D->S. */
      var trunkRaw = rawPaths[pumpPathIdx[0]];
      var branchRaws = rawPaths.filter(function (p, i) { return i !== pumpPathIdx[0]; });
      var tSigns = pumpSignsAlong(trunkRaw);
      if (tSigns.some(function (s) { return s < 0; }) && tSigns.some(function (s) { return s > 0; })) {
        topo.unsupportedReason = 'trunk pumps are oriented in opposite directions';
        return topo;
      }
      if (tSigns.length && tSigns[0] < 0) {
        topo.trunk = reversePath(trunkRaw);
        topo.branches = branchRaws;
      } else {
        topo.trunk = trunkRaw;
        topo.branches = branchRaws.map(reversePath);
      }
      topo.case = 'trunk-pumps';
      topo.branches.forEach(function (b) { b.applyJunctionLoss = true; });
      return topo;
    }
    if (pumpPathIdx.length === 2) { /* third path is pump-free by construction (exactly 3 paths) */
      /* two pump-bearing paths and one passive path: parallel pumps, passive trunk (return).
       * Branch flow S->D; trunk flow D->S. */
      var passiveIdx = counts.map(function (c, i) { return c === 0 ? i : -1; }).filter(function (i) { return i >= 0; })[0];
      var branchIdxs = [0, 1, 2].filter(function (i) { return i !== passiveIdx; });
      var bSigns = branchIdxs.reduce(function (acc, i) { return acc.concat(pumpSignsAlong(rawPaths[i])); }, []);
      if (bSigns.some(function (s) { return s < 0; }) && bSigns.some(function (s) { return s > 0; })) {
        topo.unsupportedReason = 'parallel pumps are oriented in opposite directions';
        return topo;
      }
      if (bSigns.length && bSigns[0] < 0) {
        topo.branches = branchIdxs.map(function (i) { return reversePath(rawPaths[i]); });
        topo.trunk = rawPaths[passiveIdx];
      } else {
        topo.branches = branchIdxs.map(function (i) { return rawPaths[i]; });
        topo.trunk = reversePath(rawPaths[passiveIdx]);
      }
      topo.case = 'parallel-pumps';
      topo.branches.forEach(function (b) { b.applyJunctionLoss = true; });
      return topo;
    }
    if (pumpPathIdx.length === 0) {
      /* passive theta: manual split only. Trunk = path with no resolved load components if any. */
      var passiveTrunkIdx = 0;
      for (var pi = 0; pi < rawPaths.length; pi++) {
        var hasLoad = rawPaths[pi].evalUids.some(function (uid) { return !!resolved[uid]; });
        if (!hasLoad) { passiveTrunkIdx = pi; break; }
      }
      topo.trunk = rawPaths[passiveTrunkIdx];
      topo.branches = rawPaths.filter(function (p, i) { return i !== passiveTrunkIdx; });
      topo.case = 'passive';
      topo.branches.forEach(function (b) { b.applyJunctionLoss = true; });
      return topo;
    }
    topo.unsupportedReason = 'pumps are split between the trunk and a branch (mixed) — supported: pumps together in the trunk, or pumps in parallel branches with a passive trunk';
    return topo;
  }

  /* Evaluate one topology path at flow Q [m³/h]: sum of passive loss
   * pressure drops + signed pump head along the path flow direction.
   * Returns {lossDpPa, pumpHeadM, pumps:[{uid,headM}], skippedLoss} or
   * {invalid: reason}. ctx: {graph, params, densityKgM3, rhoG}. */
  function evaluatePath(path, Q, ctx) {
    var resolved = ctx.graph.resolved;
    var adjacentVelocity = Object.create(null);
    var pipeLoss = 0;
    if (Q > 0) {
      var p = {};
      Object.keys(ctx.params || {}).forEach(function (k) { p[k] = ctx.params[k]; });
      p.flowM3h = Q;
      p.flowByConnection = null;
      var pipeRes = computeConnections(path.edges, p);
      if (!pipeRes.ok) return { invalid: pipeRes.error || 'pipe evaluation failed' };
      /* QA round: a path pipe whose Darcy evaluation overflowed /
       * was invalid must not silently contribute 0 loss — that made
       * the solver accept endpoints like Q=1e155 with head 0 as a
       * solved operating point. Treat it as unevaluable at this Q. */
      var badPipe = null;
      (pipeRes.results || []).forEach(function (rr) {
        if (!badPipe && rr.skipped && rr.skipReason === 'invalid pipe inputs') badPipe = rr;
      });
      if (badPipe) return { invalid: 'pipe ' + badPipe.id + ' could not be evaluated at Q=' + Q + ' m³/h (invalid pipe inputs)' };
      /* QA12: a zero-length path pipe is skipped by computeConnections
       * and would contribute 0 loss — a phantom zero-resistance branch
       * whose split is set by stray junction K alone. Unevaluable. */
      var zeroPipe = null;
      (pipeRes.results || []).forEach(function (rr) {
        if (!zeroPipe && rr.skipped && rr.skipReason === 'route has no length') zeroPipe = rr;
      });
      if (zeroPipe) return { invalid: 'pipe ' + zeroPipe.id + ' has no route length (zero-length or missing route points) — path has no computable hydraulic resistance' };
      pipeLoss = pipeRes.totalPressureDropPa;
      var velById = Object.create(null);
      pipeRes.results.forEach(function (r) { if (!r.skipped) velById[r.id] = r.velocityMps; });
      /* Same velocity-source rule as evaluateAtFlow: lowest connection
       * id among incident path edges (A38) — solver and final evaluation
       * must agree or the residual check rejects valid roots (SIM-02). */
      var pathIncident = Object.create(null);
      path.edges.forEach(function (item) {
        [item.fromEl, item.toEl].forEach(function (uid) {
          if (!uid || velById[item.id] == null) return;
          (pathIncident[uid] = pathIncident[uid] || []).push({ id: item.id, velocityMps: velById[item.id] });
        });
      });
      Object.keys(pathIncident).forEach(function (uid) {
        var incP = pathIncident[uid].slice().sort(function (a, b) { return connIdCompare(a.id, b.id); });
        adjacentVelocity[uid] = incP[0].velocityMps;
      });
    }
    var loss = pipeLoss, pumpHead = 0, pumps = [], skippedLoss = false;
    for (var i = 0; i < path.evalUids.length; i++) {
      var uid = path.evalUids[i], res = resolved[uid];
      if (!res) continue;
      if (isPumpResolved(res)) {
        if (pumpSign(path, uid) < 0) return { invalid: 'pump ' + uid + ' is oriented against the evaluated flow direction' };
        var head = null;
        if (res.type.kind === 'pump-curve') {
          var problem = EQUIP.pumpCurveProblem(res.values);
          if (problem) return { invalid: 'pump ' + uid + ': ' + problem };
          head = EQUIP.pumpHeadAt(res.values, Q);
          if (head == null) return { invalid: 'pump ' + uid + ' has no head at Q=' + Q + ' m³/h (outside its curve range)' };
        } else {
          var riseKpa = +res.values.ratedPressureRiseKpa, etaPd = +res.values.efficiency;
          if (!(riseKpa > 0) || !(etaPd > 0 && etaPd <= 1)) return { invalid: 'pump ' + uid + ': PD pump rise/efficiency not set' };
          head = riseKpa * 1000 / ctx.rhoG;
        }
        pumpHead += head;
        pumps.push({ uid: uid, headM: head });
      } else {
        if (!(Q > 0)) continue; /* losses are zero at zero flow */
        var pathVals = res.values;
        if (res.type.id === 'tee') {
          var sIdx = path.seq.indexOf(uid);
          var inE = sIdx > 0 ? path.edges[sIdx - 1] : (path.cycle ? path.edges[path.edges.length - 1] : null);
          var outE = sIdx < path.seq.length - 1 ? path.edges[sIdx] : (path.cycle ? path.edges[0] : null);
          var tPorts = [];
          if (inE) tPorts.push(endpointPort(inE, uid));
          if (outE) tPorts.push(endpointPort(outE, uid));
          pathVals = {};
          Object.keys(res.values).forEach(function (k) { pathVals[k] = res.values[k]; });
          pathVals.kFactor = teeKForPorts(res.values, tPorts);
        }
        var ev = EQUIP.evaluateComponent(res.type.id, pathVals, {
          flowM3h: Q, densityKgM3: ctx.densityKgM3,
          velocityMps: adjacentVelocity[uid] == null ? null : adjacentVelocity[uid]
        });
        if (ev.skipped) skippedLoss = true;
        else loss += ev.pressureDropPa || 0;
      }
    }
    if (path.applyJunctionLoss && path.edges.length && Q > 0) {
      /* Branch-end junction losses: this branch's stream leaves one
       * junction and enters the other; each end charges by the port it
       * uses at that junction (branch port vs run port), at this
       * path's velocity. Trunk ends charge nothing (F17/A33). */
      var jEnds = [[path.seq[0], path.edges[0]],
                   [path.seq[path.seq.length - 1], path.edges[path.edges.length - 1]]];
      jEnds.forEach(function (end) {
        var vj = velById[end[1].id]; /* exact edge at this junction end (as in finishSolved) */
        if (vj == null) return;
        var kj = junctionK(ctx.graph.resolved[end[0]], endpointPort(end[1], end[0]));
        loss += kj * ctx.densityKgM3 * vj * vj / 2;
      });
    }
    return { lossDpPa: loss, pumpHeadM: pumpHead, pumps: pumps, skippedLoss: skippedLoss };
  }

  function pathPumpDomain(path, ctx) {
    var lo = 0, hi = Infinity;
    for (var i = 0; i < path.evalUids.length; i++) {
      var uid = path.evalUids[i], res = ctx.graph.resolved[uid];
      if (!res || !isPumpResolved(res)) continue;
      if (res.type.kind === 'pump-curve') {
        var problem = EQUIP.pumpCurveProblem(res.values);
        if (problem) return { invalid: 'pump ' + uid + ': ' + problem };
        var range = EQUIP.pumpCurveRange(res.values);
        lo = Math.max(lo, range.minQ);
        hi = Math.min(hi, range.maxQ);
      } else {
        var riseKpa = +res.values.ratedPressureRiseKpa, etaPd = +res.values.efficiency;
        if (!(riseKpa > 0) || !(etaPd > 0 && etaPd <= 1)) return { invalid: 'pump ' + uid + ': PD pump rise/efficiency not set' };
      }
    }
    return { lo: lo, hi: hi };
  }

  /* ---------- Stage C1b: nodal network solver (STAGE-C-SCOPE D5) ----------
   * General hydraulic network: every connected component (D1 circuit)
   * is solved by Newton iteration on junction heads (KCL at each
   * non-reference junction; branch flow from the signed branch law,
   * inverted by bracketed false-position). A branch is a maximal
   * path between junctions (degree != 2, or nonzero-injection nodes)
   * through degree-2 elements. Branch law = its pipes (calc.js
   * Haaland, called directly on per-pipe statics precomputed once —
   * QA10/CRITICAL-1: re-running computeConnections per probe
   * re-queried the fluid backend thousands of times) + interior
   * element losses (equipment.js, velocity from the lowest-id
   * incident branch pipe, the A38 rule) - curve-pump rises (signed
   * vs branch traversal via pumpSign). Positive-displacement pumps
   * are fixed-flow boundaries (A14): their branch flow is pinned at
   * dir * ratedFlowM3h and their pressure jump is recovered from
   * the branch head balance at reporting. Junction elements
   * contribute no loss (port-pair modelling deferred — legacy theta
   * branch-end K stays in the legacy solver, which computeSystem
   * still uses for series/theta under the D5 shim). Newton uses an
   * analytic Jacobian (dQ/dH = 1/(dLaw/dQ) per branch) warm-started
   * from a spanning-tree flow estimate (QA10/HIGH-1). Boundary
   * conditions per circuit: params.injections {uid: m3/h} entries
   * for that circuit; else circulation when it has a pump (stated
   * flowM3h is NOT imposed — warned); else flowM3h injected at the
   * first element and extracted at the last (warned). Non-
   * convergence or an unevaluable branch law is an explicit
   * ok:false — never numbers from a failed solve. */

  function netBranchLaw(branch, Q, ctx, detail) {
    /* Signed head drop from branch.from to branch.to [Pa] required by
     * flow Q [m3/h] along the branch traversal; or {invalid: reason}.
     * Pipes use precomputed branch.statics (direct CALC calls). */
    ctx.evals++;
    if (ctx.evals > 600000) return { invalid: 'network solver evaluation budget exceeded' };
    var aQ = Math.abs(Q), sgn = Q > 0 ? 1 : (Q < 0 ? -1 : 0);
    var pipeLoss = 0, detPipes = detail ? [] : null, velByIdx = null;
    if (!branch.statics.length) return { invalid: 'branch has no pipes' }; /* bot QA: guard at every Q, not only Q > 0 */
    if (aQ > 0) {
      velByIdx = [];
      for (var si = 0; si < branch.statics.length; si++) {
        var st = branch.statics[si];
        var r = CALC.pipePressureDrop({ flowM3h: aQ, diameterMm: st.diameterMm, lengthM: st.lengthM,
          roughnessMm: ctx.statedRoughness, density: ctx.densityKgM3,
          dynamicViscosity: ctx.dynamicViscosityPaS, minorK: st.minorK });
        if (!r) return { invalid: 'pipe ' + st.item.id + ' could not be evaluated in the network (invalid pipe inputs)' };
        pipeLoss += r.pressureDropPa;
        velByIdx[si] = r.velocityMps;
        if (detPipes) detPipes.push({ id: st.item.id, dropPa: r.pressureDropPa, velocityMps: r.velocityMps });
      }
    }
    var compLoss = 0, pumpRisePa = 0, detEls = detail ? [] : null;
    for (var i = 0; i < branch.evalUids.length; i++) {
      var uid = branch.evalUids[i], res = ctx.graph.resolved[uid];
      if (!res) continue;
      var seqIdx = (branch.seqIdxOf && branch.seqIdxOf[uid] != null) ? branch.seqIdxOf[uid] : branch.seq.indexOf(uid); /* Bot QA L2: O(1) via finishBranch precompute */
      var inSi = seqIdx > 0 ? seqIdx - 1 : (branch.cycle ? branch.statics.length - 1 : -1);
      var outSi = seqIdx < branch.seq.length - 1 ? seqIdx : (branch.cycle ? 0 : -1);
      if (isPumpResolved(res)) {
        var dir = pumpSign(branch, uid);
        if (res.type.kind === 'pump-pd') {
          /* Fixed-flow (A14): flow pinned by the branch boundary, no
           * rise term in the law (the system sets the pressure). */
          if (detEls) detEls.push({ uid: uid, pump: true, pd: true, dir: dir, seqIdx: seqIdx });
          continue;
        }
        var problem = ctx.pumpProblems[uid];
        if (problem === undefined) {
          problem = EQUIP.pumpCurveProblem(res.values);
          ctx.pumpProblems[uid] = problem || null;
        }
        if (problem) return { invalid: 'pump ' + uid + ': ' + problem };
        var head = EQUIP.pumpHeadAt(res.values, aQ);
        if (head == null) return { invalid: 'pump ' + uid + ' has no head at |Q|=' + aQ + ' m³/h (outside its curve range)' };
        var risePa = head * ctx.rhoG;
        pumpRisePa += dir * risePa;
        if (detEls) detEls.push({ uid: uid, pump: true, dir: dir, risePa: risePa, seqIdx: seqIdx });
      } else {
        if (!(aQ > 0)) { if (detEls) detEls.push({ uid: uid, lossPa: 0, seqIdx: seqIdx, vels: [], velSi: -1 }); continue; }
        var inE = inSi >= 0 ? branch.edges[inSi] : null;
        var outE = outSi >= 0 ? branch.edges[outSi] : null;
        var vals = res.values;
        if (res.type.id === 'tee') {
          var tPorts = [];
          if (inE) tPorts.push(endpointPort(inE, uid));
          if (outE) tPorts.push(endpointPort(outE, uid));
          vals = {};
          Object.keys(res.values).forEach(function (k) { vals[k] = res.values[k]; });
          vals.kFactor = teeKForPorts(res.values, tPorts);
        }
        var bestSi = -1, vels = [];
        [inSi, outSi].forEach(function (sIdx) {
          if (sIdx < 0 || !velByIdx || velByIdx[sIdx] == null) return;
          vels.push({ si: sIdx, id: branch.statics[sIdx].item.id, velocityMps: velByIdx[sIdx] });
          if (bestSi < 0 || connIdCompare(branch.statics[sIdx].item.id, branch.statics[bestSi].item.id) < 0) bestSi = sIdx;
        });
        var ev = EQUIP.evaluateComponent(res.type.id, vals, {
          flowM3h: aQ, densityKgM3: ctx.densityKgM3,
          velocityMps: bestSi >= 0 ? velByIdx[bestSi] : null });
        if (ev.skipped) {
          if (detEls) detEls.push({ uid: uid, skipped: true, skipReason: ev.skipReason, seqIdx: seqIdx, vels: vels, velSi: bestSi });
          continue;
        }
        compLoss += (ev.pressureDropPa == null ? 0 : ev.pressureDropPa); /* bot R4: NaN flows into the finiteness guard, never masked as 0 */
        if (detEls) detEls.push({ uid: uid, ev: ev, lossPa: ev.pressureDropPa || 0,
          velPipeId: bestSi >= 0 ? branch.statics[bestSi].item.id : null, velSi: bestSi,
          vels: vels, seqIdx: seqIdx });
      }
    }
    /* QA43 (audit F8a root cause): branch-end junction losses — a tee
     * at a branch endpoint node charges its single-port K (F17:
     * 'branch' port 1.5, run port 0.5) on the incident edge velocity,
     * mirroring the legacy theta/segment end losses. Mid-branch tees
     * are already charged via evaluateComponent above; endpoint tees
     * belong to no branch's evalUids. Convention note: the legacy
     * pattern solvers exempt trunk ends (F17/A33 pattern artifact);
     * the nodal solver charges every tee end (standard per-leg
     * fitting loss) — NET theta therefore differs from legacy theta
     * goldens by design (independent golden §132). */
    if (aQ > 0 && velByIdx) {
      var endSpecC2 = [{ uid: branch.from, si: 0 }, { uid: branch.to, si: branch.statics.length - 1 }];
      for (var eiJ = 0; eiJ < endSpecC2.length; eiJ++) {
        var eUidJ = endSpecC2[eiJ].uid, eSiJ = endSpecC2[eiJ].si;
        if (eUidJ == null || eSiJ < 0 || velByIdx[eSiJ] == null) continue;
        var eResJ = ctx.graph.resolved[eUidJ];
        if (!eResJ || isPumpResolved(eResJ)) continue; /* pumps at junctions: rise not modelled (C1b warning at reporting) */
        if (branch.evalUids.indexOf(eUidJ) >= 0) continue; /* cycle branch: the start element is already interior-charged (QA45) */
        var eEdgeJ = branch.edges[eSiJ];
        if (!eEdgeJ) continue;
        var vEndJ = velByIdx[eSiJ];
        /* Tee-only (QA46 reverts QA45's generalization): a tee's F17
         * loss is genuinely a per-leg port fitting, but 2-port
         * equipment (chiller/HX/valve) models a WHOLE-device drop —
         * charging it per incident branch mis-scales it (×3 on a
         * degree-3 header, ~½× on an injection ring). Non-tee
         * junction equipment contributes no loss in branch laws
         * (C1b deferral) and is reported skipped WITH a warning at
         * reporting — never silently dropped (QA46, Ultra QA HIGH). */
        if (eResJ.type.id !== 'tee') continue;
        var kEndJ = junctionK(eResJ, endpointPort(eEdgeJ.item || eEdgeJ, eUidJ));
        if (!(kEndJ > 0) || !Number.isFinite(kEndJ)) continue;
        var lossEndJ = kEndJ * 0.5 * ctx.densityKgM3 * vEndJ * vEndJ;
        compLoss += lossEndJ;
        if (detEls) detEls.push({ uid: eUidJ, junctionEnd: true, endLeg: eiJ, lossPa: lossEndJ, velSi: eSiJ, vels: [{ si: eSiJ, id: branch.statics[eSiJ].item.id, velocityMps: vEndJ }] });
      }
    }
    /* Bot QA L1: an overflowed/non-finite sum must be invalid, never
     * a pin-able fixedQOk=true with an infinite drop. */
    if (!Number.isFinite(pipeLoss) || !Number.isFinite(compLoss) || !Number.isFinite(pumpRisePa)) {
      return { invalid: 'branch law non-finite at Q=' + Q + ' m³/h (pipe loss ' + pipeLoss + ', component loss ' + compLoss + ', pump rise ' + pumpRisePa + ')' };
    }
    var dropPa105 = sgn * (pipeLoss + compLoss) - pumpRisePa;
    if (!Number.isFinite(dropPa105)) return { invalid: 'branch law drop non-finite at Q=' + Q + ' m³/h (loss sums overflow)' }; /* bot QA round 3: individually finite sums can still overflow */
    var out = { dropPa: dropPa105,
      pipeLossPa: pipeLoss, compLossPa: compLoss, pumpRisePa: pumpRisePa };
    if (detail) out.detail = { pipes: detPipes || [], elements: detEls || [] };
    return out;
  }

  function netIllinois(fn, lo, hi) {
    /* False-position (Illinois) inversion on a finite bracket with
     * opposite signs — far fewer law evals than bisection (CRITICAL-1). */
    var flo = fn(lo), fhi = fn(hi);
    if (!Number.isFinite(flo) || !Number.isFinite(fhi)) return NaN;
    if (flo === 0) return lo;
    if (fhi === 0) return hi;
    var side = 0;
    for (var iter = 0; iter < 100; iter++) {
      var m = (flo * hi - fhi * lo) / (flo - fhi);
      if (!Number.isFinite(m) || m <= Math.min(lo, hi) || m >= Math.max(lo, hi)) m = (lo + hi) / 2;
      var fm = fn(m);
      if (!Number.isFinite(fm)) return NaN;
      if (fm === 0) return m;
      if ((flo < 0) !== (fm < 0)) { hi = m; fhi = fm; if (side === 1) flo /= 2; side = 1; }
      else { lo = m; flo = fm; if (side === -1) fhi /= 2; side = -1; }
      if (Math.abs(hi - lo) <= Math.max(1e-15, Math.abs(m) * 1e-13)) return (lo + hi) / 2;
    }
    return (lo + hi) / 2;
  }

  /* QA48: evaluable |Q| domain of a branch = intersection of its
   * curve pumps' ranges (points curves start at minQ>0; parametric
   * at 0..Infinity-ish). Shared by inversion anchoring and warm-start
   * flow clamping. */
  function branchPumpDomain48(branch, ctx) {
    var lo = 0, hi = Infinity;
    branch.evalUids.forEach(function (uid48) {
      var rr48 = ctx.graph.resolved[uid48];
      if (!rr48 || !isPumpResolved(rr48) || rr48.type.kind !== 'pump-curve') return;
      var rng48 = EQUIP.pumpCurveRange(rr48.values);
      if (!rng48) return;
      if (rng48.minQ > lo) lo = rng48.minQ;
      if (rng48.maxQ < hi) hi = rng48.maxQ;
    });
    return { lo: lo, hi: hi };
  }
  function clampFlowToDomain48(branch, ctx, Q) {
    var dom48 = branchPumpDomain48(branch, ctx);
    if (!(dom48.lo > 0) && dom48.hi === Infinity) return Q;
    var a48 = Math.abs(Q), s48 = Q < 0 ? -1 : (branch.pumpPref < 0 ? -1 : 1);
    if (a48 < dom48.lo) return s48 * dom48.lo;
    if (a48 > dom48.hi) return s48 * dom48.hi;
    return Q;
  }

  function netSolveBranchFlow(branch, dH, ctx, scaleHint) {
    /* Invert the branch law: flow Q with law(Q) = dH, by a geometric
     * ladder + false-position. A PD branch (fixedQ) is pinned. The
     * law is continuous where evaluable (pipe loss grows past any
     * bounded pump rise), so a finite sign change brackets a root;
     * pump-curve exhaustion reads as unevaluable and ends that
     * side's ladder honestly (with an inward domain-edge walk). */
    if (branch.fixedQ != null) {
      if (branch.fixedQOk === undefined) {
        var lv = netBranchLaw(branch, branch.fixedQ, ctx, false);
        branch.fixedQOk = !lv.invalid;
        branch.fixedQErr = lv.invalid || null;
      }
      return branch.fixedQOk ? branch.fixedQ : null;
    }
    function g(Q) {
      var law = netBranchLaw(branch, Q, ctx, false);
      return law.invalid ? NaN : law.dropPa - dH;
    }
    /* QA47 (Ultra QA HIGH-1): anchor each side at the branch's
     * evaluable pump domain [domLo, domHi] (intersection of curve
     * ranges over branch pumps) instead of assuming Q=0 is always
     * in-domain — a depicted ('points') curve starting at minQ>0
     * has no head at 0, and the old unconditional g(0) aborted
     * every nodal solve on such branches while legacy solved. */
    var dom48 = branchPumpDomain48(branch, ctx);
    var domLo47 = dom48.lo, domHi47 = dom48.hi;
    if (domLo47 > domHi47) return null; /* pump ranges in this branch do not overlap */
    var B = Math.max(1, Math.abs(scaleHint) || 1);
    /* A branch containing a pump against the traversal can be
     * non-monotone (two roots — QA10): collect one root per side and
     * prefer the branch-consistent one (nearest the last iterate,
     * else the pump-direction side). */
    function findSide(dirSign) {
      var qAnchor = dirSign * domLo47;
      var gAnchor = g(qAnchor);
      if (!Number.isFinite(gAnchor)) return null;
      if (gAnchor === 0) return qAnchor;
      var lastQ = qAnchor, lastG = gAnchor, q = Math.max(B, domLo47);
      /* QA20-03 warm start: seed from the last accepted iterate (branch.lastQ is committed only on accepted steps) — the root is usually within a hair of it, so bracket [anchor, seed] or continue the ladder from |seed| instead of re-climbing from the anchor on every Newton evaluation. */
      var seed20 = branch.lastQ;
      if (Number.isFinite(seed20) && dirSign * seed20 > 0 && Math.abs(seed20) >= domLo47) {
        var gs20 = g(seed20);
        if (gs20 === 0) return seed20;
        if (Number.isFinite(gs20)) {
          if ((gAnchor < 0) !== (gs20 < 0)) {
            var sr20 = netIllinois(g, Math.min(qAnchor, seed20), Math.max(qAnchor, seed20));
            if (Number.isFinite(sr20)) return sr20;
          } else { lastQ = seed20; lastG = gs20; q = Math.max(B, Math.abs(seed20) * 2); }
        }
      }
      for (var k = 0; k < 44; k++) {
        if (ctx.evals > 600000) return null; /* QA20-03: budget spent — stop probing */
        var qq = dirSign * q, gv = g(qq);
        if (Number.isFinite(gv)) {
          if (gv === 0) return qq;
          if ((lastG < 0) !== (gv < 0)) {
            var root = netIllinois(g, Math.min(lastQ, qq), Math.max(lastQ, qq));
            return Number.isFinite(root) ? root : null;
          }
          lastQ = qq; lastG = gv;
        } else {
          var ea = lastQ, eb = qq, edgeDone = false;
          for (var em = 0; em < 60 && !edgeDone; em++) {
            var emid = (ea + eb) / 2, eg = g(emid);
            if (!Number.isFinite(eg)) { eb = emid; continue; }
            if (eg === 0) return emid;
            if ((lastG < 0) !== (eg < 0)) {
              var eroot = netIllinois(g, Math.min(ea, emid), Math.max(ea, emid));
              return Number.isFinite(eroot) ? eroot : null;
            }
            ea = emid; lastG = eg;
            if (Math.abs(eb - ea) <= Math.max(1e-15, Math.abs(emid) * 1e-12)) edgeDone = true;
          }
          break; /* domain exhausted on this side */
        }
        q *= 4;
        if (q > 1e14) break;
      }
      return null;
    }
    var rPos = findSide(1);
    /* QA54 (Ultra QA CRITICAL): pumpPref is DECISIVE for pump branches —
     * a committed negative lastQ (accepted Newton steps through the
     * wall) must not disable the preference. The reverse root of a
     * centrifugal pump branch is a phantom of H_pump(|Q|) evaluated at
     * Q<0 (the curve is undefined there); nearer-to-lastQ selection
     * locked onto it order-dependently in ~30% of random parallel-pump
     * fuzz cases (accepted reverse-flow solutions beside the true
     * all-forward root). Honour pumpPref whenever its root exists;
     * lastQ tiebreak survives only for pumpPref==0 branches. */
    if (rPos != null && branch.pumpPref > 0 && (ctx.fwdOnlyQ54 || !(Number.isFinite(branch.lastQ) && branch.lastQ < 0))) {
      return rPos;
    }
    if (ctx.evals > 600000) return null; /* QA20-03: budget spent probing the positive ladder — do not burn more on the negative side */
    var rNeg = findSide(-1);
    if (rPos != null && rNeg != null) {
      if (ctx.fwdOnlyQ54 && branch.pumpPref > 0) return rPos;
      if (ctx.fwdOnlyQ54 && branch.pumpPref < 0) return rNeg;
      if (branch.pumpPref < 0 && !(Number.isFinite(branch.lastQ) && branch.lastQ > 0)) return rNeg;
      if (Number.isFinite(branch.lastQ)) {
        return Math.abs(rPos - branch.lastQ) <= Math.abs(rNeg - branch.lastQ) ? rPos : rNeg;
      }
      return Math.abs(rPos) <= Math.abs(rNeg) ? rPos : rNeg;
    }
    return rPos != null ? rPos : rNeg;
  }

  function netBranchDeriv(branch, Q, ctx) {
    /* dLaw/dQ at Q: central finite difference in flow space; the
     * caller inverts it (1/d) to assemble the analytic Jacobian.
     * One-sided fallbacks at pump-curve domain edges. */
    if (branch.fixedQ != null) return Infinity; /* dQ/dH = 0 handled by caller */
    var h = Math.max(Math.abs(Q) * 1e-6, 1e-7);
    var lp = netBranchLaw(branch, Q + h, ctx, false);
    var lm = netBranchLaw(branch, Q - h, ctx, false);
    if (!lp.invalid && !lm.invalid) return (lp.dropPa - lm.dropPa) / (2 * h);
    var l0 = netBranchLaw(branch, Q, ctx, false);
    if (l0.invalid) return NaN;
    if (!lp.invalid) return (lp.dropPa - l0.dropPa) / h;
    if (!lm.invalid) return (l0.dropPa - lm.dropPa) / h;
    return NaN;
  }

  function netSolveLinear(A, b) {
    /* Dense Gaussian elimination with partial pivoting; null if singular. */
    var n = b.length;
    if (!n) return [];
    var M = A.map(function (row, i) { return row.concat([b[i]]); });
    for (var c = 0; c < n; c++) {
      var piv = c;
      for (var r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
      if (!(Math.abs(M[piv][c]) > 0)) return null;
      if (piv !== c) { var t = M[c]; M[c] = M[piv]; M[piv] = t; }
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === c) continue;
        var f = M[r2][c] / M[c][c];
        if (!f) continue;
        for (var cc = c; cc <= n; cc++) M[r2][cc] -= f * M[c][cc];
      }
    }
    var x = [];
    for (var i2 = 0; i2 < n; i2++) {
      x[i2] = M[i2][n] / M[i2][i2];
      if (!Number.isFinite(x[i2])) return null;
    }
    return x;
  }

  function computeNetwork(items, elements, params) {
    params = cleanParams(params);
    items = safeArray(items);
    elements = safeArray(elements);
    var warnings = [];
    /* QA32 (C2-03): when per-circuit overrides are stated, invalid
     * DRAWING-GLOBAL fluid/K values must not block circuits that fully
     * override them — per-circuit validation below refuses by circuit
     * name instead (inherited invalid values still refuse, better named). */
    var circuitsPresentC2 = !!(params.circuits && typeof params.circuits === 'object' && Object.keys(params.circuits).length > 0);
    var deferredGlobalErrC2 = null; /* QA33: first deferred invalid-global error, for empty-drawing refusal */
    var props = FLUIDS.properties(params.fluidId || 'water', { temperatureC: params.temperatureC,
      concentration: params.glycolVolPct != null ? strictNum(params.glycolVolPct) / 100 : undefined,
      pressurePa: params.pressurePa != null ? strictNum(params.pressurePa) : undefined });
    if (!props.ok && !circuitsPresentC2) return { ok: false, error: props.error, warnings: warnings };
    /* Stated-parameter rules identical to computeConnections. */
    var statedMinorK = params.minorK == null ? 0 : strictNum(params.minorK);
    if ((!Number.isFinite(statedMinorK) || statedMinorK < 0) && !circuitsPresentC2) {
      return { ok: false, error: 'minorK (stated ΣK) must be a finite number ≥ 0.', warnings: warnings };
    }
    var statedBendK = params.bendK == null ? 0 : strictNum(params.bendK);
    if ((!Number.isFinite(statedBendK) || statedBendK < 0) && !circuitsPresentC2) {
      return { ok: false, error: 'bendK (route-bend loss coefficient) must be a finite number ≥ 0.', warnings: warnings };
    }
    var statedRoughness = params.roughnessMm == null ? undefined : strictNum(params.roughnessMm);
    if (statedRoughness !== undefined && (!Number.isFinite(statedRoughness) || statedRoughness < 0) && !circuitsPresentC2) {
      return { ok: false, error: 'roughnessMm (stated pipe roughness) must be a finite number ≥ 0.', warnings: warnings };
    }
    if (circuitsPresentC2) {
      if (!props.ok) deferredGlobalErrC2 = props.error;
      else if (!Number.isFinite(statedMinorK) || statedMinorK < 0) deferredGlobalErrC2 = 'minorK (stated ΣK) must be a finite number ≥ 0.';
      else if (!Number.isFinite(statedBendK) || statedBendK < 0) deferredGlobalErrC2 = 'bendK (route-bend loss coefficient) must be a finite number ≥ 0.';
      else if (statedRoughness !== undefined && (!Number.isFinite(statedRoughness) || statedRoughness < 0)) deferredGlobalErrC2 = 'roughnessMm (stated pipe roughness) must be a finite number ≥ 0.';
    }
    /* Elements: skip uid-less entries (QA10 — prevents the
     * byUid["undefined"] coercion), dedupe UIDs first-wins (the graph
     * build is last-wins, so dedupe before it — QA9 deferred guard). */
    var seenUid = Object.create(null), dupUids = [], els = [], noUidCount = 0;
    elements.forEach(function (el) {
      if (!el || typeof el !== 'object') return;
      if (el.uid == null) { noUidCount++; return; }
      if (seenUid[el.uid]) { if (dupUids.indexOf(el.uid) < 0) dupUids.push(el.uid); return; }
      seenUid[el.uid] = true;
      els.push(el);
    });
    if (noUidCount) warnings.push(noUidCount + ' element(s) without a uid are ignored by the network solver.');
    dupUids.forEach(function (u) {
      warnings.push('duplicate element uid "' + u + '" — later definitions ignored by the network solver (first definition used).');
    });
    var bg = buildNetworkGraph(items, els);
    var graph = bg.graph, adjacency = graph.adjacency, resolved = graph.resolved, byUid = graph.byUid;
    /* Stage C2 (D3): params.circuits[i] (array or index-keyed object)
     * overrides the drawing-global params for circuit i (component
     * order). Geometry scale (scaleMmPerUnit) stays drawing-global. */
    var circOverridesC2 = Object.create(null);
    (function parseCircuitsC2() {
      var raw = params.circuits;
      if (raw == null) return;
      if (typeof raw !== 'object') { warnings.push('params.circuits ignored — it must be an array or index-keyed object of per-circuit overrides.'); return; } /* QA31 */
      if (Array.isArray(raw)) raw.forEach(function (o, i) {
        if (o == null) return; /* sparse holes/null entries stay silent (P40-04) */
        if (typeof o === 'object' && !Array.isArray(o)) circOverridesC2[i] = o;
        else warnings.push('params.circuits[' + i + '] ignored — circuit entries must be override objects (QA27).');
      });
      else Object.keys(raw).forEach(function (k) {
        var nn = parseInt(k, 10);
        if (Number.isFinite(nn) && String(nn) === k && raw[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k])) circOverridesC2[nn] = raw[k]; /* QA28: arrays are not override objects (either form) */
        else warnings.push('params.circuits[' + k + '] ignored — circuit keys must be integers naming an override object (QA26: non-integer keys and non-object entries are never silently dropped).');
      });
    })();
    Object.keys(circOverridesC2).forEach(function (k) {
      if (+k < 0 || +k >= bg.components.length) warnings.push('params.circuits[' + k + '] ignored — drawing has ' + bg.components.length + ' circuit(s).');
    });
    function circuitParamsOf(ci) {
      var out = {};
      Object.keys(params).forEach(function (k) { if (k !== 'circuits') out[k] = params[k]; }); /* QA30: per-circuit params carry no circuits table */
      var ov = circOverridesC2[ci] || {};
      ['fluidId', 'temperatureC', 'glycolVolPct', 'pressurePa', 'flowM3h', 'roughnessMm', 'minorK', 'bendK', 'defaultDiameterMm'].forEach(function (k) {
        if (ov[k] != null) out[k] = ov[k]; /* QA35: explicit null inherits the drawing-global value for every key (uniform rule; fluidId null still refuses below) */
      });
      /* QA32 (C2-04): unrecognized override keys warn by name (typos like
       * `tempreatureC` must not silently evaluate the global value);
       * scaleMmPerUnit stays drawing-global. */
      Object.keys(ov).forEach(function (k) {
        if (['fluidId', 'temperatureC', 'glycolVolPct', 'pressurePa', 'flowM3h', 'roughnessMm', 'minorK', 'bendK', 'defaultDiameterMm'].indexOf(k) < 0) {
          warnings.push('circuit ' + (ci + 1) + ': params.circuits[' + ci + '].' + k + ' ignored — not a per-circuit key' +
            (k === 'scaleMmPerUnit' ? ' (scaleMmPerUnit is drawing-global — set it at the drawing level).' : '.'));
        }
      });
      if (ov.fluidId !== undefined && (typeof ov.fluidId !== 'string' || ov.fluidId.trim() === '')) {
        return { error: 'circuit ' + (ci + 1) + ': fluidId must be a non-empty string.' };
      }
      /* A fluidId override away from the drawing fluid must not inherit its glycol concentration. */
      if (ov.fluidId !== undefined && ov.glycolVolPct == null && ov.fluidId !== params.fluidId) delete out.glycolVolPct; /* QA36: explicit null glycol does not cross-inherit onto a different fluid (A51), uniform-null rule notwithstanding */
      if (ov.flowM3h != null) {
        var fvC2 = strictNum(ov.flowM3h);
        if (!Number.isFinite(fvC2) || fvC2 <= 0) return { error: 'circuit ' + (ci + 1) + ': flowM3h must be a finite number > 0.' };
        out.flowM3h = fvC2;
      } /* QA36: explicit null flowM3h inherits via the copy loop (QA35) — no restore needed */
      /* QA32 (C2-04): an explicitly stated per-circuit pressurePa must be
       * usable — a non-positive/non-finite value previously fell silently
       * back to the fluids layer's default pressure. */
      if (ov.pressurePa != null) {
        var ppC2v = strictNum(ov.pressurePa);
        if (!Number.isFinite(ppC2v) || ppC2v <= 0) return { error: 'circuit ' + (ci + 1) + ': pressurePa must be a finite number > 0.' };
        out.pressurePa = ppC2v;
      } /* QA36: explicit null pressurePa inherits via the copy loop (QA35) */
      var minorKC = out.minorK == null ? 0 : strictNum(out.minorK);
      if (!Number.isFinite(minorKC) || minorKC < 0) return { error: 'circuit ' + (ci + 1) + ': minorK (stated ΣK) must be a finite number ≥ 0.' };
      var bendKC = out.bendK == null ? 0 : strictNum(out.bendK);
      if (!Number.isFinite(bendKC) || bendKC < 0) return { error: 'circuit ' + (ci + 1) + ': bendK (route-bend loss coefficient) must be a finite number ≥ 0.' };
      var roughC = out.roughnessMm == null ? undefined : strictNum(out.roughnessMm);
      if (roughC !== undefined && (!Number.isFinite(roughC) || roughC < 0)) return { error: 'circuit ' + (ci + 1) + ': roughnessMm (stated pipe roughness) must be a finite number ≥ 0.' };
      var defDiaInC = out.defaultDiameterMm == null ? null : strictNum(out.defaultDiameterMm);
      if (defDiaInC != null && !(Number.isFinite(defDiaInC) && defDiaInC > 0)) return { error: 'circuit ' + (ci + 1) + ': defaultDiameterMm (assumed diameter for untagged pipes) must be a finite number > 0.' };
      out._minorK = minorKC; out._bendK = bendKC; out._roughness = roughC;
      out._defDia = defDiaInC != null ? defDiaInC : DEFAULT_DIAMETER_MM;
      return out;
    }
    var ctx = { graph: graph, params: params, densityKgM3: props.ok ? props.densityKgM3 : 0,
      dynamicViscosityPaS: props.ok ? props.dynamicViscosityPaS : 0, statedRoughness: statedRoughness,
      rhoG: props.ok ? props.densityKgM3 * EQUIP.G : 0, evals: 0, pumpProblems: Object.create(null) }; /* QA32: placeholders only — swapped per circuit before any branch-law eval */
    /* Injections {uid: m3/h}, hostile-safe reads. */
    var injections = Object.create(null);
    try {
      var injIn = params.injections;
      if (injIn && typeof injIn === 'object') {
        Object.keys(injIn).forEach(function (k) {
          var v = strictNum(injIn[k]);
          if (Number.isFinite(v) && v !== 0) injections[k] = v;
          else if (v !== 0) warnings.push('injection at "' + k + '" is not a finite number — ignored.');
        });
      }
    } catch (e) { warnings.push('injections parameter unreadable — ignored.'); }
    var unknownInj = Object.keys(injections).filter(function (k) { return !byUid[k]; });
    if (unknownInj.length) {
      warnings.push('injections reference unknown element(s) ' + unknownInj.join(', ') + ' — ignored by the network solver.');
    }
    var flowM3h = safeNum(params.flowM3h);

    /* Per-pipe statics precomputed once (CRITICAL-1): geometry, DN,
     * minor-K total — the branch law then calls CALC directly. An
     * invalid static (zero/missing route length) fails the whole
     * network explicitly with the pipe named (QA10 LOW). */
    var scaleN = safeNum(params.scaleMmPerUnit); /* C2: geometry scale stays drawing-global */
    var scaleM = Number.isFinite(scaleN) && scaleN > 0 ? scaleN : DEFAULT_SCALE_MM_PER_UNIT;
    var statedDefDiaN = params.defaultDiameterMm == null ? null : strictNum(params.defaultDiameterMm);
    if (statedDefDiaN != null && !(Number.isFinite(statedDefDiaN) && statedDefDiaN > 0) && !circuitsPresentC2) {
      return { ok: false, error: 'defaultDiameterMm (assumed diameter for untagged pipes) must be a finite number > 0.', warnings: warnings };
    }
    if (statedDefDiaN != null && !(Number.isFinite(statedDefDiaN) && statedDefDiaN > 0) && circuitsPresentC2 && !deferredGlobalErrC2) deferredGlobalErrC2 = 'defaultDiameterMm (assumed diameter for untagged pipes) must be a finite number > 0.';
    var defDia = statedDefDiaN != null && Number.isFinite(statedDefDiaN) && statedDefDiaN > 0 ? statedDefDiaN : DEFAULT_DIAMETER_MM; /* QA32: invalid global falls back to the default when circuits override (statics use per-circuit _defDia) */
    /* Statics are built per circuit inside the component loop (C2
     * per-circuit DN-default/minor-K/bend-K); staticByItem accumulates
     * across circuits (each graph item belongs to exactly one). */
    var staticByItem = new Map(), staticsWarned = Object.create(null);
    var itemIndexByItemC2 = new Map(), itemCircuitIdx = Object.create(null), circuitRecords = [];
    items.forEach(function (item, idx) { if (item && typeof item === 'object') itemIndexByItemC2.set(item, idx); });

    /* Per-component branch assembly + solve. */
    var heads = Object.create(null), circuits = [], branchFlows = new Map();
    var interiorDetail = Object.create(null); /* uid -> detail record */
    var junctionEndDetail = Object.create(null); /* QA43: tee uid -> [{branch, Q, de}] branch-end charges (a junction tee is an end of several branches; interiorDetail's overwrite would keep only the last) */
    var junctionSetAll = Object.create(null), consumedInj = Object.create(null);
    var compErr = null, compErrParamC2 = false; /* QA30: stated-parameter refusals flagged structurally (computeSystem must not rely on error wording alone) */
    var elOrder = Object.create(null);
    els.forEach(function (el, idx) { if (el.uid != null && elOrder[el.uid] == null) elOrder[el.uid] = idx; });

    bg.components.forEach(function (compNodesRaw, ciC2) {
      if (compErr) return;
      var compNodes = compNodesRaw.slice().sort(function (a, b) {
        return (elOrder[a] != null ? elOrder[a] : 1e9) - (elOrder[b] != null ? elOrder[b] : 1e9);
      });
      var inComp = Object.create(null);
      compNodes.forEach(function (n) { inComp[n] = true; });
      /* Stage C2: this circuit's params/fluid (D3). The shared ctx
       * (single eval budget) swaps fluid fields per circuit; the
       * solve is sequential so no cross-circuit contamination. */
      var paramsC2 = circuitParamsOf(ciC2);
      if (paramsC2.error) { compErr = paramsC2.error; compErrParamC2 = true; return; }
      var propsC2 = FLUIDS.properties(paramsC2.fluidId || 'water', { temperatureC: paramsC2.temperatureC,
        concentration: paramsC2.glycolVolPct != null ? strictNum(paramsC2.glycolVolPct) / 100 : undefined,
        pressurePa: paramsC2.pressurePa != null ? strictNum(paramsC2.pressurePa) : undefined });
      if (!propsC2.ok) { compErr = 'circuit ' + (ciC2 + 1) + ' (' + compNodes.join(', ') + '): ' + propsC2.error; compErrParamC2 = true; return; }
      ctx.params = paramsC2; ctx.densityKgM3 = propsC2.densityKgM3;
      ctx.dynamicViscosityPaS = propsC2.dynamicViscosityPaS;
      ctx.rhoG = propsC2.densityKgM3 * EQUIP.G; ctx.statedRoughness = paramsC2._roughness;
      var flowC2 = safeNum(paramsC2.flowM3h);
      circuitRecords[ciC2] = { params: paramsC2, props: propsC2, boundary: null };
      (function buildStaticsC2() {
        var seenItemC2 = new Set();
        compNodes.forEach(function (n) {
          (adjacency[n] || []).forEach(function (en) {
            var item = en.edge.item;
            if (seenItemC2.has(item)) return;
            seenItemC2.add(item);
            var idxC2 = itemIndexByItemC2.get(item);
            var dia = (typeof item.innerDiameterMm === 'number' && isFinite(item.innerDiameterMm) && item.innerDiameterMm > 0) ? item.innerDiameterMm : parseDN(item.sizeDN), est = false;
            if (dia == null) {
              dia = paramsC2._defDia; est = true;
              warnings.push(item.id + ': no DN tag — assumed DN' + dia + ' (diameter is an estimate).');
              staticsWarned[item.id] = true;
            }
            var lenM = item.points ? polylineLength(item.points) * scaleM / 1000 : NaN;
            staticByItem.set(item, { item: item, itemIndex: idxC2, circuitIndex: ciC2, diameterMm: dia,
              estimated: est, lengthM: lenM,
              minorK: paramsC2._minorK + paramsC2._bendK * (item.points ? bendWeight(item.points) : 0) });
            if (idxC2 != null) itemCircuitIdx[idxC2] = ciC2;
            if (!compErr && !(Number.isFinite(lenM) && lenM > 0)) {
              compErr = 'pipe ' + item.id + ': route has no length (zero-length or missing route points) — network not solved.';
            }
          });
        });
      })();
      if (compErr) return;
      /* Boundary conditions for THIS circuit (QA10: per-circuit, not
       * a global has-injections flag). */
      var inj = Object.create(null), injSum = 0, compHasPump = false, scaleHint = 1;
      compNodes.forEach(function (n) {
        if (injections[n] != null) { inj[n] = injections[n]; injSum += injections[n]; consumedInj[n] = true; scaleHint = Math.max(scaleHint, Math.abs(injections[n])); }
        var rn = resolved[n];
        if (isPumpResolved(rn)) {
          compHasPump = true;
          var rf = +(rn.values && rn.values.ratedFlowM3h);
          if (Number.isFinite(rf) && rf > 0) scaleHint = Math.max(scaleHint, rf);
        }
      });
      var boundaryKindC2 = Object.keys(inj).length ? 'injections' : null;
      if (!Object.keys(inj).length) {
        if (compHasPump) {
          boundaryKindC2 = 'pump-circulation';
          /* circulation: no injection */
          if (Number.isFinite(flowC2) && flowC2 > 0) {
            warnings.push('circuit (' + compNodes.join(', ') + ') has a pump — solved by circulation from the pump laws; stated flowM3h (' +
              flowC2 + ' m³/h) is not imposed. Use injections to impose a through-flow.');
          }
        } else if (compNodes.length >= 2 && Number.isFinite(flowC2) && flowC2 > 0) {
          boundaryKindC2 = 'stated-flow';
          /* QA38 (audit F8c): pump-less stated flow is a through-flow
           * injection pair between the first and last elements — a
           * closed ring therefore splits between the two paths joining
           * them (uniform circulation needs a head element). The
           * warning names both nodes so the boundary is never silent. */
          inj[compNodes[0]] = flowC2;
          inj[compNodes[compNodes.length - 1]] = -flowC2;
          injSum = 0;
          scaleHint = Math.max(scaleHint, flowC2);
          warnings.push('pump-less circuit (' + compNodes.join(', ') + '): flow ' + flowC2 +
            ' m³/h injected at ' + compNodes[0] + ' and extracted at ' + compNodes[compNodes.length - 1] +
            ' (first/last element) — set params.injections or add a pump to define the boundary.');
        } else if (compNodes.length >= 2) {
          compErr = 'pump-less circuit (' + compNodes.join(', ') + ') has no boundary condition — set a positive flowM3h or params.injections.';
          return;
        }
      }
      circuitRecords[ciC2].boundary = boundaryKindC2;
      if (Math.abs(injSum) > 1e-9 * Math.max(1, scaleHint)) {
        compErr = 'network injections in circuit (' + compNodes.join(', ') + ') sum to ' + injSum +
          ' m³/h ≠ 0 — sources and sinks must balance.';
        return;
      }
      /* Junctions: degree != 2, plus injection nodes. */
      var junctionSet = Object.create(null);
      compNodes.forEach(function (n) {
        var deg = (adjacency[n] || []).length;
        if (deg !== 2 || inj[n]) { junctionSet[n] = true; junctionSetAll[n] = true; }
      });
      var junctions = compNodes.filter(function (n) { return junctionSet[n]; });
      /* Assemble branches. */
      var branches = [], visited = new Set();
      function finishBranch(b) {
        b.seqIdxOf = Object.create(null);
        b.seq.forEach(function (u9, i9) { if (b.seqIdxOf[u9] == null) b.seqIdxOf[u9] = i9; });
        b.statics = b.edges.map(function (it) { return staticByItem.get(it); });
        b.fixedQ = null; b.fixedQOk = undefined; b.fixedQErr = null;
        b.pumpPref = 0; b.lastQ = undefined;
        b.evalUids.forEach(function (uid) {
          var rp = resolved[uid];
          if (rp && isPumpResolved(rp) && rp.type.kind === 'pump-curve') b.pumpPref += pumpSign(b, uid);
        });
        /* PD fixed-flow boundary (A14): every PD element in the branch
         * must impose the same signed flow. */
        b.evalUids.forEach(function (uid) {
          var rr = resolved[uid];
          if (!rr || !isPumpResolved(rr) || rr.type.kind !== 'pump-pd') return;
          var rated = +(rr.values && rr.values.ratedFlowM3h);
          var eta = +(rr.values && rr.values.efficiency);
          if (b.invalidReason) return;
          if (!(rated > 0)) { b.invalidReason = 'pump ' + uid + ': PD pump rated flow (displacement) not set'; return; }
          if (!(eta > 0 && eta <= 1)) { b.invalidReason = 'pump ' + uid + ': PD pump efficiency must be in (0, 1]'; return; }
          var cand = pumpSign(b, uid) * rated;
          if (b.fixedQ == null) b.fixedQ = cand;
          else if (Math.abs(cand - b.fixedQ) > 1e-9 * Math.max(1, Math.abs(cand))) {
            b.invalidReason = 'positive-displacement pumps in one branch impose conflicting fixed flows (' + b.fixedQ + ' vs ' + cand + ' m³/h)';
          }
        });
        return b;
      }
      function walkBranch(start, firstEntry) {
        var seq = [start], edges = [], prev = null, cur = start, entry = firstEntry;
        for (var guard = 0; guard <= compNodes.length + 2; guard++) {
          if (!entry) return null;
          edges.push(entry.edge.item); visited.add(entry.edge); prev = entry.edge; cur = entry.to; seq.push(cur);
          if (junctionSet[cur]) break;
          var nxt = null;
          (adjacency[cur] || []).forEach(function (a) { if (!nxt && a.edge !== prev && !visited.has(a.edge)) nxt = a; });
          entry = nxt;
          if (!entry) return null;
        }
        if (seq.length < 2) return null;
        return finishBranch({ seq: seq, edges: edges, from: seq[0], to: seq[seq.length - 1],
          evalUids: seq.slice(1, -1), cycle: seq[0] === seq[seq.length - 1] });
      }
      if (!junctions.length) {
        /* Pure ring: one loop branch around the whole circuit. */
        var start0 = compNodes[0], seq0 = [start0], prevE0 = null, cur0 = start0, edges0 = [], ringOk = true;
        for (var gi = 0; gi <= compNodes.length + 1; gi++) {
          var nxt0 = null;
          (adjacency[cur0] || []).forEach(function (a) { if (!nxt0 && a.edge !== prevE0) nxt0 = a; });
          if (!nxt0) { ringOk = false; break; }
          edges0.push(nxt0.edge.item); visited.add(nxt0.edge); prevE0 = nxt0.edge; cur0 = nxt0.to; seq0.push(cur0);
          if (cur0 === start0) break;
        }
        if (!ringOk || cur0 !== start0) { compErr = 'could not assemble the ring circuit (' + compNodes.join(', ') + ').'; return; }
        branches.push(finishBranch({ seq: seq0, edges: edges0, from: start0, to: start0,
          evalUids: seq0.slice(0, -1), cycle: true }));
      } else {
        junctions.forEach(function (j) {
          (adjacency[j] || []).forEach(function (a) {
            if (visited.has(a.edge)) return;
            var b = walkBranch(j, a);
            if (!b) { compErr = 'could not assemble branches at junction ' + j + ' in circuit (' + compNodes.join(', ') + ').'; return; }
            branches.push(b);
          });
        });
        if (compErr) return;
      }
      var badBranch = branches.filter(function (b) { return b.invalidReason; })[0];
      if (badBranch) { compErr = badBranch.invalidReason; return; }
      var compEdgeCount = 0;
      compNodes.forEach(function (n) { compEdgeCount += (adjacency[n] || []).length; });
      compEdgeCount /= 2;
      if (visited.size !== compEdgeCount) {
        compErr = 'branch assembly covered ' + visited.size + ' of ' + compEdgeCount + ' connections in circuit (' + compNodes.join(', ') + ').';
        return;
      }
      /* Solve: loop branches scalar; normal branches by Newton on heads. */
      var ref = junctions.length ? junctions[0] : compNodes[0];
      var compHeads = Object.create(null);
      compHeads[ref] = 0;
      var loopBranches = branches.filter(function (b) { return b.cycle; });
      var normalBranches = branches.filter(function (b) { return !b.cycle; });
      /* Pressure-zone islands (QA11-04): fixed-flow PD branches carry
       * no head coupling (dQ/dH = 0), so junctions joined only through
       * them have independent head datums. Each island gets its own
       * reference; the island injection balance against the PD cut
       * flow is checked explicitly instead of surfacing as a singular
       * Jacobian. */
      var islandOf = Object.create(null), islandRefs = [], refSet = Object.create(null);
      (function () {
        var adjI = Object.create(null);
        junctions.forEach(function (j) { adjI[j] = []; });
        normalBranches.forEach(function (b) {
          if (b.fixedQ != null) return;
          adjI[b.from].push(b.to); adjI[b.to].push(b.from);
        });
        var seenI = Object.create(null), islIdx = 0;
        junctions.forEach(function (j0) {
          if (seenI[j0]) return;
          var isl = [], stackI = [j0];
          seenI[j0] = true;
          while (stackI.length) {
            var cn = stackI.pop();
            isl.push(cn);
            (adjI[cn] || []).forEach(function (nx) { if (!seenI[nx]) { seenI[nx] = true; stackI.push(nx); } });
          }
          /* QA56 (Ultra QA round 12 follow-up): canonical datum — the
           * island reference is the lowest junction uid (lexicographic),
           * NOT the first by element insertion order. Insertion-order
           * datums flip with input ordering, sending Newton/bisect down
           * different numeric paths per order (the QA54/QA55 order-
           * sensitivity mechanism); a uid-canonical datum makes the
           * unknown set identical for any input permutation. */
          var r0 = isl.slice().sort(function (a, b) {
            var sa56 = String(a), sb56 = String(b);
            return sa56 < sb56 ? -1 : (sa56 > sb56 ? 1 : 0);
          })[0];
          islandRefs.push(r0); refSet[r0] = true;
          isl.forEach(function (j) { islandOf[j] = islIdx; });
          islIdx++;
        });
        if (!junctions.length) { islandRefs = [compNodes[0]]; refSet[compNodes[0]] = true; }
      })();
      if (islandRefs.length > 1) {
        var islNodes = Object.create(null);
        junctions.forEach(function (j) { (islNodes[islandOf[j]] = islNodes[islandOf[j]] || []).push(j); });
        for (var ii2 = 0; ii2 < islandRefs.length && !compErr; ii2++) {
          var bal = 0, pdOut = 0;
          islNodes[ii2].forEach(function (j) { bal += inj[j] || 0; });
          normalBranches.forEach(function (b) {
            if (b.fixedQ == null) return;
            if (islandOf[b.from] === ii2 && islandOf[b.to] !== ii2) pdOut += b.fixedQ;
            else if (islandOf[b.to] === ii2 && islandOf[b.from] !== ii2) pdOut -= b.fixedQ;
          });
          var balTol = 1e-9 * Math.max(1, scaleHint, Math.abs(pdOut));
          if (Math.abs(bal - pdOut) > balTol) {
            compErr = 'circuit (' + compNodes.join(', ') + ') is split by fixed-flow PD pump(s) into independent pressure zones; zone (' +
              islNodes[ii2].join(', ') + ') injections net ' + bal + ' m³/h but the PD cut flow is fixed at ' + pdOut +
              ' m³/h — no flow satisfies both (adjust injections or add a bypass path).';
          }
        }
        if (compErr) return;
      }
      for (var li = 0; li < loopBranches.length && !compErr; li++) {
        var lb = loopBranches[li];
        var lq = netSolveBranchFlow(lb, 0, ctx, scaleHint);
        if (lq == null) {
          compErr = lb.fixedQErr
            ? 'PD branch (' + lb.edges.map(function (e) { return e.id; }).join(', ') + ') cannot carry its fixed flow: ' + lb.fixedQErr
            : 'circulation flow of loop branch (' + lb.edges.map(function (e) { return e.id; }).join(', ') + ') could not be solved (no operating flow inside the pump curve ranges).';
          break;
        }
        branchFlows.set(lb, lq);
      }
      if (compErr) return;
      var unknowns = junctions.filter(function (j) { return !refSet[j]; });
      var unkIdx = Object.create(null);
      unknowns.forEach(function (u, ui) { unkIdx[u] = ui; });
      var budgetMsg20 = 'network solve exceeded the 600000 branch-law evaluation budget in circuit (' + compNodes.join(', ') + ') — refusing partial results; simplify the network or reduce pump-curve detail.';
      ctx.fwdOnlyQ54 = boundaryKindC2 === 'pump-circulation'; /* QA54: forward-root enforcement ONLY where the solver chooses the operating point; injection-imposed reverse flow (P23-12) stays modelled+warned */
      function residuals(Hmap, commitHints) {
        var netr = Object.create(null);
        junctions.forEach(function (j) { netr[j] = -(inj[j] || 0); });
        var bq = [], okR = true;
        normalBranches.forEach(function (b) {
          if (ctx.evals > 600000) { okR = false; bq.push(null); return; } /* QA20-03: stop burning evaluations once the budget is spent */
          var Q = netSolveBranchFlow(b, Hmap[b.from] - Hmap[b.to], ctx, scaleHint);
          bq.push(Q);
          if (Q == null) { okR = false; return; }
          if (commitHints) b.lastQ = Q; /* QA11-06: never from rejected trial steps */
          netr[b.from] += Q;
          netr[b.to] -= Q;
        });
        return { r: unknowns.map(function (u) { return netr[u]; }), bq: bq, ok: okR };
      }
      if (unknowns.length) {
        var tol = 1e-10 * Math.max(1, scaleHint);
        function maxAbs(arr) { var m = 0; arr.forEach(function (v) { if (Math.abs(v) > m) m = Math.abs(v); }); return m; }
        /* Warm start (HIGH-1): spanning-tree flow assignment —
         * non-tree and PD branches take their law=0 / fixed flows,
         * tree branches then satisfy KCL exactly by leaf
         * elimination; heads follow by walking tree branch laws. */
        var H = Object.create(null);
        junctions.forEach(function (j) { H[j] = 0; });
        var inTree = Object.create(null), treeAdjB = Object.create(null), adjBAll = Object.create(null);
        junctions.forEach(function (j) { treeAdjB[j] = []; adjBAll[j] = []; });
        normalBranches.forEach(function (b, bi) {
          adjBAll[b.from].push({ bi: bi, other: b.to });
          adjBAll[b.to].push({ bi: bi, other: b.from });
          if (b.fixedQ == null) { /* PD branches are pre-assigned, not tree edges */
            treeAdjB[b.from].push({ bi: bi, other: b.to });
            treeAdjB[b.to].push({ bi: bi, other: b.from });
          }
        });
        (function () {
          /* Proper DFS spanning tree: a branch is a tree edge only
           * when it first reaches an unseen junction (QA10). */
          var seenJ = Object.create(null); islandRefs.forEach(function (rj) { seenJ[rj] = true; });
          var stack = islandRefs.slice();
          while (stack.length) {
            var cj = stack.pop();
            (treeAdjB[cj] || []).forEach(function (en) {
              if (inTree[en.bi] || seenJ[en.other]) return;
              inTree[en.bi] = true;
              seenJ[en.other] = true; stack.push(en.other);
            });
          }
        })();
        var bq0 = new Array(normalBranches.length).fill(0);
        var assignedB = new Array(normalBranches.length).fill(false);
        var need = Object.create(null);
        junctions.forEach(function (j) { need[j] = inj[j] || 0; });
        normalBranches.forEach(function (b, bi) {
          var qv = null;
          if (b.fixedQ != null) qv = b.fixedQ;
          else if (!inTree[bi]) { var qs = netSolveBranchFlow(b, 0, ctx, scaleHint); qv = qs == null ? clampFlowToDomain48(b, ctx, 0) : qs; } /* QA48: no dH=0 root (pump head exceeds loss over the whole depicted range) — seed at the domain edge in pump direction, never at unevaluable 0 */
          if (qv != null) {
            bq0[bi] = qv; assignedB[bi] = true;
            need[b.from] -= qv; need[b.to] += qv;
          }
        });
        var guardW = 0;
        for (;;) {
          var leafJ = null, leafBi = -1;
          junctions.forEach(function (j) {
            if (leafJ != null || refSet[j]) return;
            var cand = -1, cnt = 0;
            (treeAdjB[j] || []).forEach(function (en) { if (!assignedB[en.bi]) { cnt++; cand = en.bi; } });
            if (cnt === 1) { leafJ = j; leafBi = cand; }
          });
          if (leafJ == null) break;
          var lb2 = normalBranches[leafBi];
          var qLeaf = lb2.from === leafJ ? need[leafJ] : -need[leafJ];
          bq0[leafBi] = qLeaf; assignedB[leafBi] = true;
          if (lb2.from === leafJ) need[lb2.to] += qLeaf; else need[lb2.from] -= qLeaf;
          if (++guardW > normalBranches.length + 2) break;
        }
        /* QA48: clamp warm-start flows into each branch pump domain —
         * a tree flow of 0 (or below minQ) makes walkHeads evaluate an
         * unevaluable law and silently substitute dh=0, poisoning the
         * initial heads (audit: false 'no head at |Q|=0' aborts). */
        normalBranches.forEach(function (b, bi) { bq0[bi] = clampFlowToDomain48(b, ctx, bq0[bi]); });
        /* Heads from the SPANNING TREE at bq0 flows (their KCL flows
         * are consistent by assignment); remaining junctions (reached
         * only via PD/non-tree branches) follow afterwards. Walking a
         * non-tree branch first can land a tree branch at ΔH = 0,
         * where dQ/dH → ∞ for quadratic loss (QA10). */
        (function () {
          var seenH = Object.create(null); islandRefs.forEach(function (rj) { seenH[rj] = true; });
          function walkHeads(adjMap, treeOnly) {
            var stackH = islandRefs.slice();
            while (stackH.length) {
              var ch = stackH.pop();
              (adjMap[ch] || []).forEach(function (en) {
                if (seenH[en.other]) return;
                if (treeOnly && !inTree[en.bi]) return;
                var bb = normalBranches[en.bi];
                var lw = netBranchLaw(bb, bq0[en.bi], ctx, false);
                var dh = lw.invalid ? 0 : lw.dropPa;
                H[en.other] = bb.from === ch ? H[ch] - dh : H[ch] + dh;
                seenH[en.other] = true; stackH.push(en.other);
              });
            }
          }
          walkHeads(treeAdjB, true);
          walkHeads(adjBAll, false);
        })();
        normalBranches.forEach(function (b, bi) { b.lastQ = bq0[bi]; });
        /* QA48: multi-start Newton. Warm-start heads can land in a
         * spurious basin (pump branches at ~0 flow near shutoff where
         * the Jacobian degenerates — audit case e diverged to the
         * shutoff ceiling with residual stuck at the trunk flow), or
         * outside sibling branches' evaluable dH ranges entirely
         * (case f). Attempt Newton from several seeded head sets —
         * tree-walk clamped, all-branch clamped, mid-domain pump
         * flows, flat — and, for single-unknown circuits, fall back
         * to bracketed bisection on the (monotone) KCL residual. */
        function seedFlow48(bb48) {
          var hasPump48 = false, rated48 = 0;
          bb48.evalUids.forEach(function (uid48) {
            var rr48 = ctx.graph.resolved[uid48];
            if (rr48 && isPumpResolved(rr48) && rr48.type.kind === 'pump-curve') {
              hasPump48 = true;
              if (!(rated48 > 0)) rated48 = +rr48.values.ratedFlowM3h || 0;
            }
          });
          if (!hasPump48) return null;
          var domS48 = branchPumpDomain48(bb48, ctx), mag48;
          if (domS48.lo > 0) mag48 = isFinite(domS48.hi) ? Math.sqrt(domS48.lo * domS48.hi) : domS48.lo * 1.5;
          else if (rated48 > 0) mag48 = rated48;
          else if (isFinite(domS48.hi)) mag48 = domS48.hi / 2;
          else mag48 = scaleHint;
          return (bb48.pumpPref < 0 ? -1 : 1) * mag48;
        }
        var cap48 = Math.max(scaleHint, 1);
        normalBranches.forEach(function (bb48) {
          var dm48 = branchPumpDomain48(bb48, ctx);
          if (isFinite(dm48.hi)) cap48 = Math.max(cap48, dm48.hi);
        });
        cap48 *= 2;
        function walkCandidate48(flowFn48) {
          var Hc48 = Object.create(null);
          junctions.forEach(function (j) { Hc48[j] = 0; });
          var seenC48 = Object.create(null);
          islandRefs.forEach(function (rj) { seenC48[rj] = true; });
          var stackC48 = islandRefs.slice();
          while (stackC48.length) {
            var chC48 = stackC48.pop();
            (adjBAll[chC48] || []).forEach(function (en) {
              if (seenC48[en.other]) return;
              var bbC48 = normalBranches[en.bi];
              var qW48 = flowFn48(bbC48, en.bi);
              if (!Number.isFinite(qW48)) qW48 = 0;
              qW48 = Math.max(-cap48, Math.min(cap48, qW48));
              var lwC48 = netBranchLaw(bbC48, qW48, ctx, false);
              var dhC48 = lwC48.invalid ? 0 : lwC48.dropPa;
              Hc48[en.other] = bbC48.from === chC48 ? Hc48[chC48] - dhC48 : Hc48[chC48] + dhC48;
              seenC48[en.other] = true; stackC48.push(en.other);
            });
          }
          return Hc48;
        }
        var flatH48 = Object.create(null);
        junctions.forEach(function (j) { flatH48[j] = 0; });
        var step48Hint48 = 10000;
        normalBranches.forEach(function (bbh48) {
          var lwh48 = netBranchLaw(bbh48, clampFlowToDomain48(bbh48, ctx, 0), ctx, false);
          if (!lwh48.invalid) step48Hint48 = Math.max(step48Hint48, Math.abs(lwh48.dropPa));
        });
        var cand48 = [H,
          walkCandidate48(function (bb48, bi48) { return clampFlowToDomain48(bb48, ctx, bq0[bi48]); }),
          walkCandidate48(function (bb48, bi48) { var sf48 = seedFlow48(bb48); return sf48 == null ? bq0[bi48] : clampFlowToDomain48(bb48, ctx, sf48); }),
          flatH48];
        function attemptNewton48(H0_48) {
          /* QA49 (Ultra QA HIGH-1): branch.lastQ is shared mutable state —
           * accepted steps commit it (QA20-03 warm-start seeds), and
           * netSolveBranchFlow's root preference flips on its sign. A
           * FAILED attempt that drove a pump branch negative therefore
           * poisoned every later attempt and bisect48() (whose residual
           * jumped across the reverse-root discontinuity and locked
           * onto it). Snapshot on entry; restore on every failure exit
           * so attempts are isolated. */
          var snapQ48 = normalBranches.map(function (b) { return b.lastQ; });
          function fail48() {
            normalBranches.forEach(function (b, bi) { b.lastQ = snapQ48[bi]; });
            return null;
          }
          var HA48 = Object.create(null);
          junctions.forEach(function (j) { HA48[j] = H0_48[j] || 0; });
          var curA48 = residuals(HA48, true);
          if (!curA48.ok) return fail48();
          for (var itA48 = 0; itA48 < 100; itA48++) {
            var curMaxA48 = maxAbs(curA48.r);
            if (curMaxA48 <= tol) return { H: HA48, bq: curA48.bq };
            if (ctx.evals > 600000) return { budget: true };
            var nUA48 = unknowns.length, JA48 = [];
            for (var jiA48 = 0; jiA48 < nUA48; jiA48++) JA48.push(new Array(nUA48).fill(0));
            for (var biA48 = 0; biA48 < normalBranches.length; biA48++) {
              var bbA48 = normalBranches[biA48];
              var gpA48 = 0;
              if (bbA48.fixedQ == null) {
                var dvA48 = netBranchDeriv(bbA48, curA48.bq[biA48], ctx);
                if (Number.isFinite(dvA48) && dvA48 !== 0) gpA48 = 1 / dvA48;
                else if (dvA48 === 0) gpA48 = 1e9;
                if (gpA48 > 1e9) gpA48 = 1e9; else if (gpA48 < -1e9) gpA48 = -1e9;
              }
              var iuA48 = unkIdx[bbA48.from], ivA48 = unkIdx[bbA48.to];
              if (iuA48 != null) { JA48[iuA48][iuA48] += gpA48; if (ivA48 != null) JA48[iuA48][ivA48] -= gpA48; }
              if (ivA48 != null) { JA48[ivA48][ivA48] += gpA48; if (iuA48 != null) JA48[ivA48][iuA48] -= gpA48; }
            }
            var stepA48 = netSolveLinear(JA48, curA48.r.map(function (v) { return -v; }));
            if (!stepA48) return fail48();
            var lambdaA48 = 1, acceptedA48 = false;
            for (var lsA48 = 0; lsA48 <= 30; lsA48++) {
              var HnA48 = Object.create(null);
              junctions.forEach(function (j) { HnA48[j] = HA48[j]; });
              unknowns.forEach(function (u, ui) { HnA48[u] = HA48[u] + lambdaA48 * stepA48[ui]; });
              var rnA48 = residuals(HnA48, false);
              if (rnA48.ok && (maxAbs(rnA48.r) <= tol || maxAbs(rnA48.r) < curMaxA48 * (1 - 1e-12))) {
                HA48 = HnA48; curA48 = rnA48; acceptedA48 = true;
                normalBranches.forEach(function (bb3, bj3) { bb3.lastQ = rnA48.bq[bj3]; });
                break;
              }
              lambdaA48 /= 2;
            }
            if (!acceptedA48) return fail48();
          }
          return maxAbs(curA48.r) <= tol ? { H: HA48, bq: curA48.bq } : fail48();
        }
        function bisect48() {
          var u48 = unknowns[0];
          function rAt48(hv48) {
            var Ht48 = Object.create(null);
            junctions.forEach(function (j) { Ht48[j] = flatH48[j]; });
            Ht48[u48] = hv48;
            var rr48 = residuals(Ht48, false);
            return rr48.ok ? rr48.r[0] : NaN;
          }
          var center48 = cand48[2][u48] || 0, step48 = 10000;
          normalBranches.forEach(function (bb48) {
            var lw48 = netBranchLaw(bb48, clampFlowToDomain48(bb48, ctx, 0), ctx, false);
            if (!lw48.invalid) step48 = Math.max(step48, Math.abs(lw48.dropPa));
          });
          /* QA48: dense-then-expanding scan — feasible dH intervals can
           * be narrower than the pump head scale (step48), so a purely
           * geometric scan jumps clean over the evaluable region. */
          var pts48 = [];
          [center48, cand48[0][u48] || 0, cand48[1][u48] || 0, flatH48[u48] || 0].forEach(function (cv48) {
            pts48.push([cv48, rAt48(cv48)]);
          });
          var unit48 = step48 / 16;
          for (var k48 = 1; k48 <= 16 && ctx.evals <= 600000; k48++) {
            pts48.push([center48 + unit48 * k48, rAt48(center48 + unit48 * k48)]);
            pts48.push([center48 - unit48 * k48, rAt48(center48 - unit48 * k48)]);
          }
          for (var k2_48 = 1; k2_48 <= 24 && ctx.evals <= 600000; k2_48++) {
            var st48 = step48 * Math.pow(2, k2_48 - 1);
            pts48.push([center48 + st48, rAt48(center48 + st48)]);
            pts48.push([center48 - st48, rAt48(center48 - st48)]);
          }
          pts48.sort(function (a48, b48) { return a48[0] - b48[0]; });
          var lo48 = null, hi48 = null, rLo48 = 0;
          function findBracket48() {
            for (var pi48 = 0; pi48 + 1 < pts48.length && lo48 == null; pi48++) {
              var pa48 = pts48[pi48], pb48 = pts48[pi48 + 1];
              if (Number.isFinite(pa48[1]) && Number.isFinite(pb48[1]) && pa48[1] * pb48[1] <= 0) { lo48 = pa48[0]; hi48 = pb48[0]; rLo48 = pa48[1]; }
            }
          }
          findBracket48();
          /* QA55 (Ultra QA round 11 HIGH) + QA56 (round 12 follow-up):
           * the sign change can hide in a sliver between the last finite
           * scan point and the evaluability boundary (depicted minQ>0
           * parallel REV case: finite window [~-358k,-243k], root at
           * ~-343k, scan unit 23.6k sampled only r>0 points — root
           * 4.9 kPa past the first finite point). QA55 refined midpoints
           * around EVERY finite interval for 4 rounds (worst-case scan
           * 4.3 s on depicted refusals). QA56 refines only finite<->NaN
           * edges: binary-search each evaluability boundary, checking
           * every finite midpoint against the previous finite sample —
           * a root inside the sliver crosses sign within a few halvings,
           * and monotone finite-finite intervals need no refinement (a
           * sign change there is already bracketed). */
          if (lo48 == null) {
            var nPts56 = pts48.length;
            for (var ei56 = 0; ei56 + 1 < nPts56 && lo48 == null && ctx.evals <= 600000; ei56++) {
              var pa56 = pts48[ei56], pb56 = pts48[ei56 + 1];
              var finA56 = Number.isFinite(pa56[1]), finB56 = Number.isFinite(pb56[1]);
              if (finA56 === finB56 || pa56[0] === pb56[0]) continue;
              var xa56 = finA56 ? pa56[0] : pb56[0], ra56 = finA56 ? pa56[1] : pb56[1];
              var xb56 = finA56 ? pb56[0] : pa56[0];
              for (var it56 = 0; it56 < 50 && ctx.evals <= 600000; it56++) {
                if (Math.abs(xb56 - xa56) <= 1e-12 * Math.max(1, Math.abs(xa56))) break;
                var xm56 = (xa56 + xb56) / 2, rm56 = rAt48(xm56);
                if (Number.isFinite(rm56)) {
                  if (ra56 * rm56 <= 0) {
                    if (xa56 <= xm56) { lo48 = xa56; hi48 = xm56; rLo48 = ra56; }
                    else { lo48 = xm56; hi48 = xa56; rLo48 = rm56; }
                    break;
                  }
                  xa56 = xm56; ra56 = rm56; pts48.push([xm56, rm56]);
                } else xb56 = xm56;
              }
            }
            if (lo48 == null) { /* belt-and-braces: edge midpoints may bracket against other finite samples */
              pts48.sort(function (a48, b48) { return a48[0] - b48[0]; });
              findBracket48();
            }
          }
          if (lo48 == null) return null;
          for (var bi48 = 0; bi48 < 200 && ctx.evals <= 600000; bi48++) {
            var mid48 = (lo48 + hi48) / 2, rm48 = rAt48(mid48);
            if (rm48 === 0) { lo48 = hi48 = mid48; break; }
            if (!Number.isFinite(rm48)) { hi48 = mid48; continue; }
            if (rLo48 * rm48 <= 0) hi48 = mid48; else { lo48 = mid48; rLo48 = rm48; }
            /* QA49: stop on residual size, not just width — dR/dH can be
             * steep enough that a 1e-7-relative width still leaves the
             * residual above the acceptance threshold (minQ=5 parallel
             * depicted stalled at r=-2.7e-6 vs a 2e-6 gate). */
            if (Math.abs(rm48) <= 1e-11 * Math.max(1, scaleHint)) { lo48 = hi48 = mid48; break; }
            if (hi48 - lo48 <= 1e-10 * Math.max(1, Math.abs(mid48))) break;
          }
          var Hf48 = Object.create(null);
          junctions.forEach(function (j) { Hf48[j] = flatH48[j]; });
          Hf48[u48] = (lo48 + hi48) / 2;
          var fin48 = residuals(Hf48, true);
          return fin48.ok && maxAbs(fin48.r) <= Math.max(tol, 1e-7 * Math.max(1, scaleHint)) ? { H: Hf48, bq: fin48.bq } : null;
        }
        var solved48 = null;
        /* QA48: hydrostatic-fallback candidates can carry absurd magnitudes
         * (huge deltaH pathologies); attempts whose heads exceed a generous
         * band around the pump-head scale are skipped (the flat candidate
         * is always attempted). */
        var band48 = 40 * Math.max(step48Hint48 || 0, 0) + 50000;
        function inBand48(Hx48) {
          var okB48 = true;
          Object.keys(Hx48).forEach(function (jj48) { if (Math.abs(Hx48[jj48]) > band48) okB48 = false; });
          return okB48;
        }
        /* QA54 (Ultra QA CRITICAL, defence in depth): never accept a
         * converged solution in which a centrifugal-pump branch flows
         * AGAINST its pumpPref — such a root can only come from the
         * phantom H_pump(|Q|) reverse evaluation (or a genuinely
         * deadheaded pump, which must refuse + be diagnosed, QA52).
         * Decisive pumpPref selection (netSolveBranchFlow) already
         * prevents the lock-in; this validation catches any residue
         * (e.g. heads where the forward root was absent mid-path). */
        function pumpReverse54(bq54) {
          for (var bi54 = 0; bi54 < normalBranches.length; bi54++) {
            var bb54 = normalBranches[bi54];
            if (bb54.pumpPref && bb54.fixedQ == null && Number.isFinite(bq54[bi54]) &&
                bq54[bi54] * Math.sign(bb54.pumpPref) < -1e-9 * Math.max(1, scaleHint)) return true;
          }
          return false;
        }
        for (var ci48 = 0; ci48 < cand48.length && !solved48; ci48++) {
          if (ci48 < cand48.length - 1 && !inBand48(cand48[ci48])) continue;
          var snapBefore54 = normalBranches.map(function (b54) { return b54.lastQ; });
          var att48 = attemptNewton48(cand48[ci48]);
          if (att48 && att48.budget) { compErr = budgetMsg20; return; }
          if (att48 && ctx.fwdOnlyQ54 && pumpReverse54(att48.bq)) {
            normalBranches.forEach(function (b54, bi54) { b54.lastQ = snapBefore54[bi54]; });
            att48 = null; /* rejected phantom-root solution: try next candidate */
          }
          if (att48) solved48 = att48;
        }
        /* QA49/QA50 (HIGH-1): bisect scans residuals at many heads —
         * branch root preference must stay pumpPref-consistent across
         * the whole scan (a stale opposite-sign lastQ flips selection
         * to the reverse root mid-scan and the residual jumps
         * discontinuously). QA49 reset to clampFlowToDomain48(bq0),
         * but clampFlow preserves bq0's sign — and leaf elimination
         * can assign bq0 opposite pumpPref depending on spanning-tree
         * / input ordering (t1->P->t2 orientation), re-poisoning the
         * scan. QA50: reset to NaN — netSolveBranchFlow then always
         * honors pumpPref (Number.isFinite(lastQ) false) regardless
         * of orientation (audit counterfactual-verified). */
        if (!solved48 && unknowns.length === 1 && ctx.evals <= 600000) {
          normalBranches.forEach(function (b) { b.lastQ = NaN; });
          solved48 = bisect48();
          if (solved48 && ctx.fwdOnlyQ54 && pumpReverse54(solved48.bq)) solved48 = null; /* QA54: phantom-root bisection result rejected -> deadhead diagnosis path */
        }
        if (!solved48) {
          if (ctx.evals > 600000) { compErr = budgetMsg20; return; }
          var diag20 = null;
          for (var db20 = 0; db20 < normalBranches.length && !diag20; db20++) {
            var bb20 = normalBranches[db20];
            var lw20 = netBranchLaw(bb20, clampFlowToDomain48(bb20, ctx, Number.isFinite(bb20.lastQ) ? bb20.lastQ : 0), ctx, false);
            if (lw20.invalid) diag20 = 'branch (' + bb20.edges.map(function (e) { return e.id; }).join(', ') + ') could not be evaluated: ' + lw20.invalid;
          }
          /* QA52 (Ultra QA MEDIUM): parallel-pump deadhead identification.
           * A common non-convergence cause: a weak parallel pump whose
           * shutoff head is below the head its stronger sibling imposes
           * between the same junctions — it would have to run backward
           * (back-driven), which the forward pump laws refuse. Name it
           * instead of a generic non-convergence: group centrifugal-pump
           * branches by unordered junction pair; deliverable = head rise
           * along the pair at the branch's minimum forward (domain-edge)
           * flow; flag any branch weaker than the group's strongest
           * whose forward root vanishes at the strongest sibling's
           * imposed head difference. */
          var diagDead52 = null;
          if (!diag20) {
            var groups52 = {};
            normalBranches.forEach(function (bb52) {
              if (bb52.from === bb52.to || bb52.fixedQ != null) return;
              var pumpUid52 = null, rated52 = 0;
              (bb52.evalUids || []).forEach(function (uu52) {
                var rr52 = ctx.graph.resolved[uu52];
                if (!pumpUid52 && rr52 && isPumpResolved(rr52) && rr52.type.kind === 'pump-curve') {
                  pumpUid52 = uu52;
                  rated52 = +rr52.values.ratedFlowM3h || 0;
                }
              });
              if (!pumpUid52) return;
              var pair52 = JSON.stringify([bb52.from, bb52.to].sort());
              var AJ52 = JSON.parse(pair52)[0];
              /* QA52: deliverable measured in the pump's OWN direction at a
               * representative forward flow — domain edge when minQ>0
               * (shutoff end), else min(scaleHint, rated) so a small pump
               * is not probed far past its rated point. */
              var dom52 = branchPumpDomain48(bb52, ctx);
              var mag52 = dom52.lo > 0 ? dom52.lo : Math.max(scaleHint, 1);
              if (!(dom52.lo > 0) && rated52 > 0) mag52 = Math.min(mag52, rated52);
              if (isFinite(dom52.hi) && dom52.hi > 0) mag52 = Math.min(mag52, dom52.hi);
              var qEdge52 = clampFlowToDomain48(bb52, ctx, (bb52.pumpPref < 0 ? -1 : 1) * mag52);
              var law52 = netBranchLaw(bb52, qEdge52, ctx, false);
              if (law52.invalid || !qEdge52) return;
              var sgnQ52 = qEdge52 > 0 ? 1 : -1;
              var rise52 = -sgnQ52 * law52.dropPa; /* head rise in pump-push direction */
              var dropHi52 = null; /* QA53: branch drop along pump direction at max forward flow (runout boundary) */
              if (isFinite(dom52.hi)) {
                var lawHi52 = netBranchLaw(bb52, clampFlowToDomain48(bb52, ctx, sgnQ52 * dom52.hi), ctx, false);
                if (!lawHi52.invalid) dropHi52 = sgnQ52 * lawHi52.dropPa;
              }
              var dirAlong52 = ((bb52.from === AJ52 && qEdge52 > 0) || (bb52.from !== AJ52 && qEdge52 < 0)) ? 1 : -1; /* +1 pushes A->B */
              (groups52[pair52] = groups52[pair52] || []).push({ b: bb52, uid: pumpUid52, qEdge: qEdge52, rise: rise52, dirAlong: dirAlong52, dropHi: dropHi52, depE55: !!(dom52.lo > 0) });
            });
            /* QA53 (Ultra QA MEDIUM): compare only SAME-DIRECTION siblings
             * (an opposing pump aids a sibling forward past its range —
             * runout, never deadhead), and classify a null root by where
             * the imposed drop falls: below the weak branch's edge drop
             * (imposed rise beyond its shutoff) = deadhead; above its
             * max-flow drop = runout past the curve range; a reverse-sign
             * root = back-driven (deadhead family). */
            Object.keys(groups52).forEach(function (pk52) {
              if (diagDead52 || groups52[pk52].length < 2) return;
              var AJ52 = JSON.parse(pk52)[0];
              [1, -1].forEach(function (dir52) {
                if (diagDead52) return;
                var sub52 = groups52[pk52].filter(function (g52) { return g52.dirAlong === dir52; });
                if (sub52.length < 2) return;
                var strong52 = sub52[0];
                sub52.forEach(function (g52) { if (g52.rise > strong52.rise) strong52 = g52; });
                sub52.forEach(function (g52) {
                  if (diagDead52 || g52 === strong52 || !(g52.rise < strong52.rise - 1)) return;
                  var imposedAB52 = -strong52.dirAlong * strong52.rise; /* H_A - H_B imposed by strongest */
                  var imposedAlong52 = -strong52.rise; /* branch drop along the weak pump's own direction (same-dir subgroup) */
                  var dH52 = g52.b.from === AJ52 ? imposedAB52 : -imposedAB52;
                  var qq52 = netSolveBranchFlow(g52.b, dH52, ctx, scaleHint);
                  var rev52 = qq52 != null && g52.qEdge !== 0 && ((qq52 > 0) !== (g52.qEdge > 0));
                  var dead52 = rev52 || (qq52 == null && imposedAlong52 < -g52.rise - 1);
                  var runout52 = !dead52 && qq52 == null && g52.dropHi != null && imposedAlong52 > g52.dropHi + 1;
                  if (dead52) diagDead52 = 'pump ' + g52.uid + ' appears deadheaded/back-driven: its shutoff head is below the head imposed by parallel pump ' + strong52.uid + ' between the same junctions, so it cannot deliver forward flow there \u2014 resize the parallel pump ratings (or model a check valve)' + (g52.depE55 ? ' (comparison at depicted-curve domain-edge heads, not the operating head)' : ''); /* QA55: edge-head comparison caveat for minQ>0 depicted curves */
                  else if (runout52) diagDead52 = 'pump ' + g52.uid + ' appears driven past its curve range (runout) by parallel pump ' + strong52.uid + ' between the same junctions: the imposed head difference would require flow beyond its depicted/rated range \u2014 resize the parallel pump ratings';
                });
              });
            });
          }
          compErr = diag20 ? 'branch flow could not be evaluated during the network solve (circuit ' + compNodes.join(', ') + '): ' + diag20
            : diagDead52 ? 'network solve did not converge in circuit (' + compNodes.join(', ') + '): ' + diagDead52 + '.'
            : 'network solve did not converge in circuit (' + compNodes.join(', ') + ').';
          return;
        }
        H = solved48.H;
        var cur = { r: unknowns.map(function () { return 0; }), bq: solved48.bq, ok: true };
        junctions.forEach(function (j) { compHeads[j] = H[j]; });
        normalBranches.forEach(function (b, bi) { branchFlows.set(b, cur.bq[bi]); });
      }
      if (!unknowns.length) {
        /* QA20-01: every junction is an island datum (two self-contained loops joined only by a sole-bridge PD pump), so Newton never runs — branch flows must still be assigned (fixedQ pin; others from the branch law at flat datum heads). Previously branchFlows stayed empty here and reporting fabricated a fallback flow of 1 m³/h downstream. */
        var Hflat20 = Object.create(null);
        junctions.forEach(function (j) { Hflat20[j] = 0; if (compHeads[j] == null) compHeads[j] = 0; });
        var resFlat20 = residuals(Hflat20, true);
        if (!resFlat20.ok) { compErr = ctx.evals > 600000 ? budgetMsg20 : 'branch flow could not be evaluated during the network solve (circuit ' + compNodes.join(', ') + ').'; return; }
        normalBranches.forEach(function (b, bi) { branchFlows.set(b, b.fixedQ != null ? b.fixedQ : resFlat20.bq[bi]); });
      }
      /* Interior heads + detail capture, walking each branch from its
       * (now known) upstream junction head. PD jumps are distributed
       * so the branch endpoints reconcile exactly. */
      branches.forEach(function (b) {
        var Q = branchFlows.get(b);
        if (Q == null) { Q = b.fixedQ != null ? b.fixedQ : 0; branchFlows.set(b, Q); } /* QA20-01 safety net: never undefined into the branch law */
        var law = netBranchLaw(b, Q, ctx, true);
        if (law.invalid) { compErr = 'branch (' + b.edges.map(function (e) { return e.id; }).join(', ') + ') could not be evaluated at the solution: ' + law.invalid; return; }
        var det = law.detail, sgn2 = Q > 0 ? 1 : (Q < 0 ? -1 : 0);
        var elemDrop = Object.create(null), pdNodes = [];
        /* QA46 (Ultra QA HIGH-2): junction-end records are PER-LEG —
         * a self-cycle branch (b.from === b.to) carries two records
         * for the same tee uid (departure leg endLeg 0, arrival leg
         * endLeg 1). Keying drops by uid overwrote the departure leg
         * with the arrival leg and double-summed the survivor in
         * sumElem (PD jumps and interior heads inherited the error).
         * Drops are now keyed per leg, and sumElem sums the RECORDS
         * themselves. */
        function recDrop46(de) { return de.pump ? -de.dir * de.risePa : (de.skipped ? 0 : sgn2 * (de.lossPa || 0)); }
        det.elements.forEach(function (de) {
          if (de.pd) { pdNodes.push(de.uid); interiorDetail[de.uid] = { branch: b, Q: Q, de: de }; return; }
          elemDrop[de.junctionEnd ? (de.uid + '@leg' + de.endLeg) : de.uid] = recDrop46(de);
          if (de.junctionEnd) { (junctionEndDetail[de.uid] = junctionEndDetail[de.uid] || []).push({ branch: b, Q: Q, de: de }); return; } /* QA43: accumulate, never overwrite */
          interiorDetail[de.uid] = { branch: b, Q: Q, de: de };
        });
        var sumEdge = 0, sumElem = 0;
        det.pipes.forEach(function (pp) { sumEdge += sgn2 * pp.dropPa; });
        det.elements.forEach(function (de) { if (!de.pd) sumElem += recDrop46(de); });
        var headFrom = compHeads[b.from] != null ? compHeads[b.from] : 0;
        var headTo = compHeads[b.to] != null ? compHeads[b.to] : headFrom;
        if (pdNodes.length) {
          var jumpEach = ((headFrom - headTo) - sumEdge - sumElem) / pdNodes.length;
          pdNodes.forEach(function (u) { elemDrop[u] = jumpEach; });
        }
        var curH = headFrom;
        /* QA46 (HIGH-2b): the departure junction-end leg (endLeg 0)
         * drops the head BEFORE the first pipe on EVERY branch —
         * interior heads previously omitted it on non-cycle branches
         * (theta branch interiors sat one tee-leg too high). Pure-ring
         * cycle branches have no endLeg record: their start element
         * (interior-charged) sits between last and first edge. */
        var fromEndDrop46 = 0;
        det.elements.forEach(function (de) { if (de.junctionEnd && de.endLeg === 0 && !de.skipped) fromEndDrop46 = recDrop46(de); });
        if (fromEndDrop46) curH -= fromEndDrop46;
        else if (b.cycle) curH -= (elemDrop[b.from] || 0);
        /* QA48 (Ultra QA MEDIUM): pure-ring datum — the islandRef is an
         * ELEMENT pinned at 0 Pa on its traversal-entry face, but every
         * other element stores its downstream (flow-exit) face. Store the
         * ref element's downstream face too (exit face when Q>0, entry
         * face when Q<0), so heads[ref] matches the Formula.md F22
         * guarantee (audit: ring heads.P1 was suction 0 while its
         * discharge face is +112,488 Pa). Junction datums (branched
         * circuits) are untouched. */
        if (b.cycle && b.from === b.to && junctions.indexOf(b.from) < 0) {
          compHeads[b.from] = sgn2 < 0 ? headFrom : curH;
        }
        for (var si2 = 1; si2 < b.seq.length; si2++) {
          var node = b.seq[si2];
          var eDrop = sgn2 * (det.pipes[si2 - 1] ? det.pipes[si2 - 1].dropPa : 0);
          var isLast = si2 === b.seq.length - 1;
          if (!isLast) {
            var beforeElemH47 = curH - eDrop;
            curH = beforeElemH47 - (elemDrop[node] || 0);
            /* QA47 (Ultra QA MEDIUM): heads[uid] is canonicalized to the
             * element's DOWNSTREAM (flow-exit) face — traversal-exit
             * when Q>0, traversal-entry (beforeElemH) when Q<0 — so a
             * pump's reported head is its discharge-side head in the
             * solved flow direction regardless of arbitrary DFS branch
             * orientation. (Previously the same physical head flipped
             * suction/discharge with traversal sign.) */
            var storeH47 = sgn2 < 0 ? beforeElemH47 : curH;
            /* QA20-05: across a sole-bridge PD branch into another pressure-zone island the datum is independent — interior heads there stay unpopulated (null) instead of mixing two unrelated 0 Pa datums. */
            if (compHeads[node] == null && !(pdNodes.length && islandOf[b.from] !== islandOf[b.to])) compHeads[node] = storeH47;
          }
        }
      });
      if (compErr) return;
      compNodes.forEach(function (n) { if (compHeads[n] != null) heads[n] = compHeads[n]; });
      circuits.push({
        nodes: compNodes.slice(), junctions: junctions.slice(), reference: ref,
        index: ciC2, fluidId: circuitRecords[ciC2].params.fluidId || 'water',
        temperatureC: circuitRecords[ciC2].params.temperatureC, boundary: circuitRecords[ciC2].boundary,
        injections: Object.assign({}, inj),
        branches: branches.map(function (b) {
          return { from: b.from, to: b.to, loop: b.cycle, fixedFlowM3h: b.fixedQ,
            edges: b.edges.map(function (e) { return e.id; }), flowM3h: branchFlows.get(b) };
        })
      });
    });
    var unconsumedInj = Object.keys(injections).filter(function (k) { return byUid[k] && !consumedInj[k]; });
    if (unconsumedInj.length) {
      warnings.push('injections at ' + unconsumedInj.join(', ') + ' have no connected circuit to act on — ignored.');
    }
    if (compErr) return { ok: false, error: compErr, paramError: compErrParamC2, warnings: warnings };
    /* QA33 (Path B): with zero circuits the deferred invalid globals were never judged per-circuit — refuse them instead of returning ok:true with pipe.fluid.ok === false. */
    if (!circuits.length && deferredGlobalErrC2) return { ok: false, error: deferredGlobalErrC2, paramError: true, warnings: warnings };

    /* ---- Reporting: pipes (computeConnections at solved flows) ---- */
    var idSeen = Object.create(null), dupPipeIds = [];
    items.forEach(function (it) {
      if (!it || typeof it !== 'object' || it.id == null) return;
      if (idSeen[it.id]) { if (dupPipeIds.indexOf(it.id) < 0) dupPipeIds.push(it.id); }
      else idSeen[it.id] = true;
    });
    dupPipeIds.forEach(function (pid) {
      warnings.push('duplicate pipe id "' + pid + '" — connection ids should be unique; flows are reported per entry.');
    });
    var flowByConn = Object.create(null);
    var signedByIndex = new Array(items.length).fill(null);
    var absFlowByIndex = new Array(items.length).fill(null);
    var graphEdgeItemIdx = Object.create(null);
    graph.edges.forEach(function (e) {
      var stE = staticByItem.get(e.item);
      if (stE) graphEdgeItemIdx[stE.itemIndex] = true;
    });
    branchFlows.forEach(function (Q, b) {
      b.edges.forEach(function (item, eidx) {
        var stB = b.statics[eidx];
        var travFrom = b.seq[eidx];
        var s = (item.fromEl === travFrom && item.toEl === b.seq[eidx + 1]) ? 1 : -1;
        flowByConn[item.id] = Math.abs(Q);
        signedByIndex[stB.itemIndex] = s * Q;
        absFlowByIndex[stB.itemIndex] = Math.abs(Q);
      });
    });
    var pBase = {};
    Object.keys(params).forEach(function (k) { if (k !== 'circuits') pBase[k] = params[k]; }); /* QA29: circuits stripped once at the source for all reporting copies */
    var p2 = {};
    Object.keys(pBase).forEach(function (k) { p2[k] = pBase[k]; });
    p2.flowM3h = Number.isFinite(flowM3h) && flowM3h > 0 ? flowM3h : 1;
    function zeroFlowRecord(item) {
      /* Solved |Q| = 0: computeConnections requires flow > 0, so a
       * zero-flow graph edge is reported directly at exactly 0
       * (QA11-02: never substitute a fallback flow). */
      var stZ = staticByItem.get(item);
      return { id: item.id, skipped: false, flowM3h: 0, signedFlowM3h: 0,
        diameterMm: stZ ? stZ.diameterMm : defDia, estimatedDiameter: stZ ? stZ.estimated : false,
        lengthM: stZ ? stZ.lengthM : 0, bendWeight: item.points ? bendWeight(item.points) : 0,
        velocityMps: 0, reynolds: 0, frictionFactor: null, pressureDropPa: 0 };
    }
    var pipeResults, pipeWarnings = [];
    function collectPipeWarnings(list) {
      (list || []).forEach(function (w) {
        var dup = false;
        Object.keys(staticsWarned).forEach(function (pid) { if (w.indexOf(pid + ': no DN tag') === 0) dup = true; });
        if (!dup) pipeWarnings.push(w);
      });
    }
    if (!dupPipeIds.length) {
      /* Stage C2: report per circuit group with that circuit's fluid
       * params (single-circuit drawings = one group, bit-identical). */
      pipeResults = new Array(items.length);
      var pipeResErrC2 = null, pipeResErrParamC2 = false;
      var groupsC2 = Object.create(null);
      items.forEach(function (item, idx) {
        var gk = itemCircuitIdx[idx] != null ? itemCircuitIdx[idx] : -1;
        (groupsC2[gk] = groupsC2[gk] || []).push(idx);
      });
      Object.keys(groupsC2).forEach(function (gk) {
        if (pipeResErrC2) return;
        var idxs = groupsC2[gk];
        var ppG = {};
        if (+gk >= 0 && circuitRecords[+gk]) {
          var pcG = circuitRecords[+gk].params;
          Object.keys(pcG).forEach(function (k) { if (k.charAt(0) !== '_' && k !== 'circuits') ppG[k] = pcG[k]; }); /* internal _minorK/_bendK/_roughness/_defDia and the circuits table never leak into computeConnections (QA27) */
          ppG.flowM3h = Number.isFinite(safeNum(pcG.flowM3h)) && safeNum(pcG.flowM3h) > 0 ? safeNum(pcG.flowM3h) : p2.flowM3h;
        } else {
          Object.keys(pBase).forEach(function (k) { ppG[k] = pBase[k]; });
          ppG.flowM3h = p2.flowM3h;
          /* QA33 (Path A): unconnected items are excluded from the solver and marked skipped downstream — deferred invalid globals must not abort valid overriding circuits via this reporting group. */
          if (circuitsPresentC2 && deferredGlobalErrC2) {
            ppG.fluidId = 'water'; ppG.temperatureC = 20; delete ppG.glycolVolPct; delete ppG.pressurePa;
            ppG.minorK = 0; ppG.bendK = 0; delete ppG.roughnessMm; delete ppG.defaultDiameterMm;
          }
        }
        ppG.flowByConnection = flowByConn;
        var pipeResG = computeConnections(idxs.map(function (i2) { return items[i2]; }), ppG);
        if (!pipeResG.ok) { pipeResErrC2 = pipeResG.error; pipeResErrParamC2 = +gk >= 0; return; } /* QA33: a real circuit group's reporting refusal is a stated-parameter refusal */
        collectPipeWarnings(pipeResG.warnings);
        idxs.forEach(function (i2, j2) { pipeResults[i2] = pipeResG.results[j2]; });
      });
      if (pipeResErrC2) return { ok: false, error: pipeResErrC2, paramError: pipeResErrParamC2, warnings: warnings };
    } else {
      /* Duplicate ids: computeConnections keys flows by id, so report
       * each entry with its own solved flow (index-aligned). */
      pipeResults = items.map(function (item, idx) {
        if (graphEdgeItemIdx[idx] && absFlowByIndex[idx] === 0) return zeroFlowRecord(item);
        var pp = {};
        var pcIt = itemCircuitIdx[idx] != null && circuitRecords[itemCircuitIdx[idx]] ? circuitRecords[itemCircuitIdx[idx]].params : pBase;
        Object.keys(pcIt).forEach(function (k) { if (k.charAt(0) !== '_' && k !== 'circuits') pp[k] = pcIt[k]; }); /* QA27: circuits table not forwarded */
        /* QA36: same deferred-invalid sanitization as the grouped path for unconnected items (parity). */
        if (itemCircuitIdx[idx] == null && circuitsPresentC2 && deferredGlobalErrC2) {
          pp.fluidId = 'water'; pp.temperatureC = 20; delete pp.glycolVolPct; delete pp.pressurePa;
          pp.minorK = 0; pp.bendK = 0; delete pp.roughnessMm; delete pp.defaultDiameterMm;
        }
        pp.flowM3h = absFlowByIndex[idx] != null && absFlowByIndex[idx] > 0 ? absFlowByIndex[idx]
          : (Number.isFinite(safeNum(pcIt.flowM3h)) && safeNum(pcIt.flowM3h) > 0 ? safeNum(pcIt.flowM3h) : p2.flowM3h);
        pp.flowByConnection = null;
        var pr1 = computeConnections([item], pp);
        if (!pr1.ok) return { id: item && item.id, skipped: true, skipReason: pr1.error || 'pipe evaluation failed' };
        collectPipeWarnings(pr1.warnings);
        return pr1.results[0];
      });
    }
    var overrideIds = Object.create(null);
    var itemIdCount20 = Object.create(null);
    items.forEach(function (it20) { if (it20 && typeof it20 === 'object' && it20.id != null) itemIdCount20[it20.id] = (itemIdCount20[it20.id] || 0) + 1; });
    pipeResults.forEach(function (r, idx) {
      var item = items[idx];
      if (!item || typeof item !== 'object' || r.skipped) return;
      if (graphEdgeItemIdx[idx]) return;
      /* Computed by computeConnections but not part of the network
       * graph (self-loop / unknown or missing endpoint): the network
       * solver excludes it explicitly (QA9 deferred guards). */
      if (item.fromEl && item.fromEl === item.toEl && byUid[item.fromEl]) {
        r.skipped = true;
        r.skipReason = 'self-loop connection at ' + item.fromEl + ' — excluded from the network solver';
        delete r.flowM3h; delete r.pressureDropPa;
        warnings.push(item.id + ': self-loop connection at ' + item.fromEl + ' — excluded from the network solver.');
      } else {
        r.skipped = true;
        r.skipReason = 'connection endpoint element not found — excluded from the network solver';
        delete r.flowM3h; delete r.pressureDropPa;
        warnings.push(item.id + ': connection endpoint element not found — excluded from the network solver.');
      }
      if (itemIdCount20[item.id] === 1) overrideIds[item.id] = true; /* QA20-08: an excluded entry sharing a DUPLICATE id must not suppress the valid pipe's warnings */
    });
    /* Zero-flow graph edges: computeConnections needs flow > 0, so a
     * balanced bridge pipe entering as 'invalid pipe flow' is
     * re-reported at exactly 0 from the branch law inputs. */
    pipeResults.forEach(function (r, idx) {
      var item = items[idx];
      if (!item || typeof item !== 'object' || !r.skipped || r.skipReason !== 'invalid pipe flow') return;
      if (!graphEdgeItemIdx[idx] || signedByIndex[idx] !== 0) return;
      pipeResults[idx] = zeroFlowRecord(item);
    });
    var totalDp = 0, computedCount = 0;
    pipeResults.forEach(function (r, idx) {
      if (r.skipped) return;
      totalDp += r.pressureDropPa || 0;
      computedCount++;
      if (signedByIndex[idx] != null) r.signedFlowM3h = signedByIndex[idx];
    });
    var pipeWarningsF = pipeWarnings.filter(function (w) {
      var ids = Object.keys(overrideIds);
      for (var wi = 0; wi < ids.length; wi++) if (w.indexOf(ids[wi] + ':') === 0) return false;
      return true;
    });
    var velByIndexR = pipeResults.map(function (r) { return r.skipped ? null : r.velocityMps; });
    var fluidRepC2 = props;
    var firstSolvedRecC2 = circuits.length ? circuitRecords[circuits[0].index] : null; /* QA34: recorded index, QA28 parity */
    if (firstSolvedRecC2 && firstSolvedRecC2.props && firstSolvedRecC2.props.ok &&
        (circuits.length === 1 || !props.ok)) fluidRepC2 = firstSolvedRecC2.props; /* QA32 (C2-03): single-circuit pipe.fluid is that circuit's fluid; invalid global defers to the first solved circuit */
    var pipe = { ok: true, fluid: fluidRepC2, flowM3h: p2.flowM3h, results: pipeResults,
      totalPressureDropPa: totalDp, computedCount: computedCount, warnings: pipeWarningsF };

    /* ---- Reporting: components ---- */
    /* QA12: head-to-head plumbing detection — an edge joining two
     * discharge ports (or two suction ports) faces the pumps against
     * each other; the downstream pump is traversed backwards. */
    var hhAtEl = Object.create(null);
    var portCountAtEl = Object.create(null);
    graph.edges.forEach(function (e) {
      if (!isHydraulicSystemId(e.item && e.item.system)) return; /* QA20-07: electrical/steam/air lines are not plumbing — they neither count pump ports nor warn head-to-head */
      var pa = endpointPort(e.item, e.from), pb = endpointPort(e.item, e.to);
      if (pa) (portCountAtEl[e.from] = portCountAtEl[e.from] || Object.create(null))[pa] = ((portCountAtEl[e.from] || {})[pa] || 0) + 1;
      if (pb) (portCountAtEl[e.to] = portCountAtEl[e.to] || Object.create(null))[pb] = ((portCountAtEl[e.to] || {})[pb] || 0) + 1;
      if (pa && pa === pb && (pa === 'discharge' || pa === 'suction')) {
        hhAtEl[e.from] = pa; hhAtEl[e.to] = pa;
        warnings.push(e.from + ' ↔ ' + e.to + ': ' + pa + '-to-' + pa +
          ' connection (' + e.id + ') — head-to-head plumbing: the downstream pump is reversed and its rise subtracts (signed); the pumps fight, they do not add heads. Check the pump orientation.');
      }
    });
    var circuitIdxByUidC2 = Object.create(null);
    circuits.forEach(function (cc2) { cc2.nodes.forEach(function (n2) { if (circuitIdxByUidC2[n2] == null) circuitIdxByUidC2[n2] = cc2.index; }); }); /* QA28: key by recorded component index, not push position */
    var components = [], compDpTotal = 0, pumpRiseTotal = 0, pumpRiseAbsTotal = 0, hasPD = false; /* QA51/QA52: signed pumpRiseTotal feeds loop balances internally; REPORTED pumpRisePa = flow-direction net rise on single loops (loopSgn*signed, so pumpRisePa - losses = netPa and pumpRisePa/rhog = headM), unsigned gross sum off-loop */
    var compDpByCircuitC2 = [], pumpRiseByCircuitC2 = [], pumpRiseAbsByCircuitC2 = [], shaftByCircuitC2 = []; /* QA32: per-circuit accumulators (C2-02 summaries, C2b-01 PD judgement) */
    function addCircC2(arr, uid, v) { var cix = circuitIdxByUidC2[uid]; if (cix != null && Number.isFinite(v)) arr[cix] = (arr[cix] || 0) + v; }
    var pumpUidsW = [], pumpFlowsW = Object.create(null);
    els.forEach(function (el) {
      if (!el || typeof el !== 'object' || el.uid == null) return;
      var res = resolved[el.uid];
      if (!res) return;
      var entry = { uid: el.uid, typeId: res.type.id, kind: res.type.kind,
        label: el.tag || el.label || el.uid };
      var detRec = interiorDetail[el.uid];
      var jEndsRec = junctionEndDetail[el.uid];
      var jChargeable = jEndsRec ? jEndsRec.filter(function (jr) { return !jr.de.skipped; }) : null;
      if (jEndsRec && jEndsRec.length && jChargeable.length) {
        /* QA43 tee reporting, generalized by QA45 to any junction-end
         * equipment: reporting = the branch-end charges the law
         * actually applied (summed over incident branches), so headline
         * totals reconcile with pump rise instead of a re-evaluated
         * single-K component estimate. */
        var jSum = 0;
        jChargeable.forEach(function (jr) { jSum += jr.de.lossPa || 0; });
        entry.pressureDropPa = jSum;
        /* QA46 (LOW): flow/velocity of ONE leg beside a multi-leg sum
         * misreports (theta tee: summed Δp with trunk-only flow). Null
         * the scalars; per-leg values ride explicit arrays. */
        entry.flowM3h = null;
        entry.velocityMps = null;
        entry.junctionEndFlowsM3h = jChargeable.map(function (jr) { return Math.abs(jr.Q); });
        entry.junctionEndVelocitiesMps = jChargeable.map(function (jr) { return jr.de.vels && jr.de.vels.length ? jr.de.vels[0].velocityMps : null; });
        entry.junctionEndLosses = jChargeable.length;
        compDpTotal += jSum;
        addCircC2(compDpByCircuitC2, el.uid, jSum);
        components.push(entry);
        return;
      }
      if (jEndsRec && jEndsRec.length && !jChargeable.length) {
        entry.skipped = true;
        entry.skipReason = 'junction element (' + res.type.id + '): ' + (jEndsRec[0].de.skipReason || 'component could not be evaluated at a branch end') + ' — excluded from totals.';
        components.push(entry);
        warnings.push(el.uid + ' (' + res.type.id + '): ' + entry.skipReason);
        return;
      }
      if (!detRec && junctionSetAll[el.uid]) {
        entry.skipped = true;
        entry.skipReason = isPumpResolved(res)
          ? 'pump element at a network junction (degree ≠ 2 or carrying a stated injection) — its rise is not modelled by the network solver (C1b)'
          : (res.type.id === 'tee'
            ? 'junction element (tee) — branch-end tee losses are charged per incident branch (F17/QA43); this tee has no chargeable end at the solution (zero flow, K=0, or no incident pipe) — excluded from totals'
            : 'junction element (' + res.type.id + ') — whole-component loss is not modelled at a network junction (C1b deferral: per-leg charging would mis-scale a 2-port device, QA46); excluded from branch laws and totals — make it a two-connection run element (degree 2, no stated injection) to include it');
        components.push(entry);
        if (isPumpResolved(res)) {
          warnings.push(el.uid + ' (' + res.type.id + '): pump element sits at a network junction (degree ≠ 2 or carrying a stated injection) — its rise is not modelled by the network solver (C1b); make it a two-connection run element to include it and state no injection on it.');
        } else if (res.type.id !== 'tee') {
          warnings.push(el.uid + ' (' + res.type.id + '): ' + entry.skipReason + '.');
        }
        return;
      }
      if (!detRec) {
        entry.skipped = true;
        entry.skipReason = 'not connected to any computed pipe';
        components.push(entry);
        warnings.push(el.uid + ' (' + res.type.id + '): not connected to any computed pipe — excluded from totals.');
        return;
      }
      var de = detRec.de, aQ2 = Math.abs(detRec.Q);
      if (de.skipped) {
        entry.skipped = true;
        entry.skipReason = de.skipReason;
        components.push(entry);
        warnings.push(el.uid + ' (' + res.type.id + '): ' + de.skipReason + '.');
        return;
      }
      if (isPumpResolved(res) || !de.ev) {
        var velHere = de.velSi != null && de.velSi >= 0 && detRec.branch.statics[de.velSi]
          ? velByIndexR[detRec.branch.statics[de.velSi].itemIndex] : null;
        /* QA26: reported pump rise/power must use the pump's OWN circuit
         * density — the drawing-global props density under/over-reports
         * Δp = ρgH and shaft power whenever a circuit override changes
         * the fluid (flows were always solved per-circuit correctly). */
        var cciRep = circuitIdxByUidC2[el.uid];
        var rhoRep = cciRep != null && circuitRecords[cciRep] && circuitRecords[cciRep].props
          ? circuitRecords[cciRep].props.densityKgM3 : props.densityKgM3;
        var ev = EQUIP.evaluateComponent(res.type.id, res.values, {
          flowM3h: aQ2, densityKgM3: rhoRep,
          velocityMps: velHere });
        Object.keys(ev).forEach(function (k) { entry[k] = ev[k]; });
        if (ev.skipped) warnings.push(el.uid + ' (' + res.type.id + '): ' + ev.skipReason + '.');
        else if (res.type.kind === 'pump-pd') {
          hasPD = true;
          warnings.push(el.uid + ' (' + res.type.id + '): positive-displacement pump is a fixed-flow source (A14) — its pressure rise is set by the system and excluded from totals.');
        }
        if (!ev.skipped && isPumpResolved(res)) {
          pumpUidsW.push(el.uid);
          pumpFlowsW[el.uid] = aQ2;
          /* Signed rise (QA10/CRITICAL-3): a pump opposing the branch
           * traversal subtracts, exactly as in the branch law. */
          if (de.pump && !de.pd) pumpRiseTotal += de.dir * (ev.pressureRisePa || 0);
          if (de.pump && !de.pd) pumpRiseAbsTotal += Math.abs(ev.pressureRisePa || 0); /* QA51: unsigned reporting accumulator */
          if (de.pump && !de.pd) addCircC2(pumpRiseByCircuitC2, el.uid, de.dir * (ev.pressureRisePa || 0));
          if (de.pump && !de.pd) addCircC2(pumpRiseAbsByCircuitC2, el.uid, Math.abs(ev.pressureRisePa || 0)); /* QA51 */
          if (ev.shaftPowerKw != null) addCircC2(shaftByCircuitC2, el.uid, ev.shaftPowerKw);
        } else if (!ev.skipped) { compDpTotal += ev.pressureDropPa || 0; addCircC2(compDpByCircuitC2, el.uid, ev.pressureDropPa || 0); }
        if (de.pump && detRec.Q * de.dir < 0) {
          warnings.push(el.uid + ' (' + res.type.id + '): solution flow is opposite the pump discharge direction — the pump curve is evaluated at |Q| (reverse-flow operation is approximate in the network solver).');
        }
        if (de.pump && !ev.skipped) {
          var pc9 = portCountAtEl[el.uid] || {};
          if ((pc9.discharge || 0) >= 2 || (pc9.suction || 0) >= 2) {
            warnings.push(el.uid + ' (' + res.type.id + '): entered and left via the same named port (' +
              ((pc9.discharge || 0) >= 2 ? 'discharge' : 'suction') + ') — contradictory pump wiring; treated as reversed (rise subtracts). Reconnect suction→discharge.');
          }
          if (res.type.kind === 'pump-curve' && (res.values.curveSource || 'parametric') === 'parametric' &&
              typeof res.values.shutoffRatio === 'number' && res.values.shutoffRatio === 1) {
            warnings.push(el.uid + ' (' + res.type.id + '): flat pump curve (shutoff ratio 1.0) — constant head at every flow with no runout limit; the operating flow is set only by the system. Real centrifugal pumps curve down toward zero head (ratio > 1).');
          }
        }
      } else {
        Object.keys(de.ev).forEach(function (k) { entry[k] = de.ev[k]; });
        compDpTotal += de.ev.pressureDropPa || 0; addCircC2(compDpByCircuitC2, el.uid, de.ev.pressureDropPa || 0);
        if (de.vels && de.vels.length > 1) {
          var v0 = null, amb = false;
          de.vels.forEach(function (v) { if (v0 == null) v0 = v.velocityMps; else if (v.velocityMps !== v0) amb = true; });
          if (amb) {
            warnings.push(el.uid + ' (' + res.type.id + '): incident pipes have different velocities — velocity of pipe ' +
              de.velPipeId + ' used (deterministic); component loss is approximate.');
          }
        }
      }
      components.push(entry);
    });

    warnings = pipeWarningsF.concat(warnings);
    /* netPa is meaningful only around a single unbranched loop of
     * curve pumps (QA10/CRITICAL-3): branched networks sum every
     * pipe once, so rise−loss is not a balance; PD rises are
     * system-set. Report null otherwise — use heads/power flows. */
    var singleLoop = circuits.length === 1 && circuits[0].branches.length === 1 && circuits[0].branches[0].loop;
    var loopFlow = singleLoop ? circuits[0].branches[0].flowM3h : 0;
    var loopSgn = loopFlow > 0 ? 1 : (loopFlow < 0 ? -1 : 0);
    /* QA11-01: losses are unsigned magnitudes; sign them by the loop
     * flow direction so a reversed-traversal loop balances to ~0
     * instead of −2×losses. */
    var netPa = (singleLoop && !hasPD) ? (pumpRiseTotal - loopSgn * (totalDp + compDpTotal)) : null;
    /* QA52 (supersedes QA20-08 note): REPORTED totals.pumpRisePa is the flow-direction net rise on single loops (loopSgn * traversal-signed internal sum) — pumpRisePa - (pipeDpPa+componentDpPa) = netPa and pumpRisePa/rhog = headM by construction — and the unsigned gross pump-rise sum off-loop (where netPa/headM are null). The raw traversal-signed sum is internal only. */
    var headMOk = singleLoop && !hasPD; /* QA11-03: summed heads are meaningless off-loop */
    /* QA12: a PD pump's required rise is the system loss it works
     * against. On a single loop that is exactly the loop loss total;
     * exceeding the relief rating (ratedPressureRiseKpa) must warn —
     * previously the pump silently ran at any pressure with
     * pumpRisePa = 0 and no advisory. (Sole-bridge PD zones have
     * independent datums, so no required rise is judged there.) */
    circuits.forEach(function (ccPD) {
      if (!(ccPD.branches.length === 1 && ccPD.branches[0].loop)) return;
      var pdUidsLoop = pumpUidsW.filter(function (u) { var r9 = resolved[u]; return circuitIdxByUidC2[u] === ccPD.index && r9 && r9.type.kind === 'pump-pd'; });
      if (!pdUidsLoop.length) return;
      var pipeDpPD = 0;
      pipeResults.forEach(function (rPD, idxPD) { if (!rPD.skipped && itemCircuitIdx[idxPD] === ccPD.index) pipeDpPD += rPD.pressureDropPa || 0; });
      var compDpPD = compDpByCircuitC2[ccPD.index] || 0;
      var pumpRisePD = pumpRiseByCircuitC2[ccPD.index] || 0;
      var flowPD = ccPD.branches[0].flowM3h || 0;
      var loopSgnPD = flowPD > 0 ? 1 : (flowPD < 0 ? -1 : 0);
      if (pdUidsLoop.length === 1) {
        var pdRatedKpa = +resolved[pdUidsLoop[0]].values.ratedPressureRiseKpa;
        /* QA20-02/QA32: flow-direction required PD rise per circuit = loop losses − signed centrifugal rise. */
        var pdSigned20 = loopSgnPD !== 0 ? ((pipeDpPD + compDpPD) - loopSgnPD * pumpRisePD) : (pipeDpPD + compDpPD); /* QA33: FLOW-direction required rise — losses minus centrifugal rise along the flow (loopSgn × traversal-signed rise); the QA20 form flipped every verdict when flow ran against traversal */
        var pdRequiredPa = Math.abs(pdSigned20);
        if (pdSigned20 < -1) {
          warnings.push(pdUidsLoop[0] + ' (pump-pd): aiding centrifugal pump(s) exceed the loop losses at the fixed flow — the PD pump sees a reverse differential of ' + (pdRequiredPa / 1000).toFixed(1) +
            ' kPa (back-driven: it absorbs pressure instead of supplying it), so the relief rating is not engaged; check the pump arrangement and the PD pump reverse-differential tolerance. PD efficiency is not applied in solve mode (shaft power excluded).');
        } else if (Number.isFinite(pdRatedKpa) && pdRatedKpa > 0 && pdRequiredPa > pdRatedKpa * 1000) {
          warnings.push(pdUidsLoop[0] + ' (pump-pd): the system requires ' + (pdRequiredPa / 1000).toFixed(1) +
            ' kPa at the fixed flow, exceeding the rated pressure rise (relief rating) of ' + pdRatedKpa +
            ' kPa — a relief valve would lift; check the system resistance or the pump rating. PD efficiency is not applied in solve mode (shaft power excluded).');
        }
      } else {
        var pdSignedMulti20 = loopSgnPD !== 0 ? ((pipeDpPD + compDpPD) - loopSgnPD * pumpRisePD) : (pipeDpPD + compDpPD); /* QA33: same flow-direction form */
        var pdReqMulti20 = Math.abs(pdSignedMulti20);
        if (pdSignedMulti20 < -1) {
          warnings.push(pdUidsLoop.join(', ') + ' (pump-pd): multiple PD pumps share this loop and aiding centrifugal pump(s) exceed the loop losses at the fixed flow — combined reverse differential ' + (pdReqMulti20 / 1000).toFixed(1) + ' kPa (back-driven), split indeterminate; check the pump arrangement and reverse-differential tolerance. PD efficiency is not applied in solve mode (shaft power excluded).');
        } else {
          warnings.push(pdUidsLoop.join(', ') + ' (pump-pd): multiple PD pumps share this loop — their combined required rise is ' + (pdReqMulti20 / 1000).toFixed(1) + ' kPa at the fixed flow, but the split between them is indeterminate, so individual relief ratings are not judged. PD efficiency is not applied in solve mode (shaft power excluded).');
        }
      }
    });
    var totals = { pipeDpPa: totalDp, componentDpPa: compDpTotal,
      pumpRisePa: (singleLoop && !hasPD) ? loopSgn * pumpRiseTotal : pumpRiseAbsTotal, netPa: netPa }; /* QA52 HIGH: single-loop reports net flow-direction rise; off-loop unsigned gross */
    /* C2 review (M1): loop heads divide by the single circuit's RECORDED rhoG, never the mutable shared ctx — order-independent by construction (multi-circuit heads are null anyway). */
    var loopRhoG51 = singleLoop && circuits[0] && circuitRecords[circuits[0].index] && circuitRecords[circuits[0].index].props ? circuitRecords[circuits[0].index].props.densityKgM3 * EQUIP.G : ctx.rhoG; /* QA29: recorded index, parity with QA28 */
    var opPumps = pumpUidsW;
    /* QA47 (HIGH-2 related): on a single circuit whose pumps all carry
     * one common flow (series pumps), that flow IS the scalar operating
     * flow — previously null unless exactly one pump existed, leaving
     * circuitSummaries/pipe.flowM3h/headline stale. Multi-circuit or
     * unequal parallel pump flows stay null (per-pump flows ride
     * pumpFlows / summaries; the app renders those, never 0). */
    /* QA49 (Ultra QA HIGH-2): equal pump flows collapse to a scalar
     * operating flow ONLY for SERIES pumps — pumps sharing one branch
     * (interiorDetail branch identity). Identical parallel pumps carry
     * equal branch flows that are not the system total; collapsing
     * them reported half the real flow as flowM3h/totalFlowM3h/
     * headline. Parallel case: scalar stays null (per-pump flows ride
     * pumpFlows), totalFlowM3h is the pump-flow sum. */
    function sameBranch49(list49) {
      if (!list49.length) return false;
      var b0_49 = interiorDetail[list49[0]] && interiorDetail[list49[0]].branch;
      return !!b0_49 && list49.every(function (u49) { var d49 = interiorDetail[u49]; return d49 && d49.branch === b0_49; });
    }
    var opCommonFlow47 = null, opTotalFlow49 = null;
    if (opPumps.length && circuits.length === 1) {
      var f0_47 = pumpFlowsW[opPumps[0]];
      var eq47 = opPumps.every(function (u47) { return Math.abs((pumpFlowsW[u47] || NaN) - f0_47) <= 1e-9 * Math.max(1, Math.abs(f0_47)); });
      if (eq47 && sameBranch49(opPumps)) opCommonFlow47 = f0_47;
      /* QA50 (Ultra QA HIGH-2): blind pump-flow summation double-counts
       * series stages (booster in a common trunk, or 2 series pumps
       * per parallel branch: audit showed exact 2x totals). The total
       * is defined ONLY for a clean parallel bank: >=2 distinct pump
       * branches, every pump interior to one, all joining the same
       * junction pair, in a circuit with exactly those two junctions.
       * Total = one representative pump flow per distinct pump branch
       * (series pumps on a branch share its flow). Anything else
       * (booster / primary-secondary / mixed) -> null. */
      var groups49 = [], missing49 = false;
      opPumps.forEach(function (u49) {
        var d49 = interiorDetail[u49];
        if (!d49 || !d49.branch) { missing49 = true; return; }
        var g49 = null;
        groups49.forEach(function (gg49) { if (gg49.branch === d49.branch) g49 = gg49; });
        if (!g49) { g49 = { branch: d49.branch, rep: u49 }; groups49.push(g49); }
      });
      if (!missing49 && groups49.length >= 2 && circuits[0] && circuits[0].junctions && circuits[0].junctions.length === 2) {
        var pair49 = function (bb49) { return JSON.stringify([bb49.from, bb49.to].sort()); }; /* QA52 LOW: JSON keys — string joins collide on ids containing separators ('e1'+'e2' vs 'e1,e2') */
        var pair0_49 = pair49(groups49[0].branch);
        var clean49 = groups49[0].branch.from !== groups49[0].branch.to && groups49.every(function (gg49) {
          return gg49.branch.from !== gg49.branch.to && pair49(gg49.branch) === pair0_49;
        });
        if (clean49) {
          /* QA51 (Ultra QA HIGH): same-pair is not enough — (a) a trunk
           * booster occupying the third path between the pair makes
           * every path a pump branch (sum double-counts the booster),
           * and (b) opposing pumps between the pair sum magnitudes of
           * fighting flows. Require: all pump branches carry flow in
           * the SAME directed sense along the pair (branch-record
           * signed flows normalized to pair order), AND at least one
           * branch joining the pair is a non-pump return/load path.
           * Pump-branch identity matched by edge-id key. */
          var pairAB49 = [groups49[0].branch.from, groups49[0].branch.to].sort();
          var pumpKey49 = {};
          groups49.forEach(function (gg49) {
            var bb49 = gg49.branch;
            pumpKey49[JSON.stringify([pair49(bb49), (bb49.edges || []).map(function (e49) { return e49.id; }).sort()])] = true;
          });
          var sense49 = 0, senseOk49 = true, hasPassive49 = false;
          (circuits[0].branches || []).forEach(function (rec49) {
            if (pair49(rec49) !== pair0_49) return;
            var key49 = JSON.stringify([pair49(rec49), (rec49.edges || []).slice().sort()]);
            var along49 = rec49.from === pairAB49[0] ? (rec49.flowM3h || 0) : -(rec49.flowM3h || 0);
            if (pumpKey49[key49]) {
              var s49 = along49 > 1e-12 ? 1 : (along49 < -1e-12 ? -1 : 0);
              if (s49 === 0 || (sense49 && sense49 !== s49)) senseOk49 = false; else sense49 = s49;
            } else hasPassive49 = true;
          });
          if (senseOk49 && hasPassive49) opTotalFlow49 = groups49.reduce(function (acc49, gg49) { return acc49 + (pumpFlowsW[gg49.rep] || 0); }, 0);
        }
      }
    }
    var operatingPoint = {
      solved: opPumps.length > 0, topology: 'network', case: null,
      pumps: opPumps.slice(), pumpUid: opPumps.join(', '), pumpFlows: pumpFlowsW,
      source: opPumps.length ? 'network' : null,
      flowM3h: opCommonFlow47,
      totalFlowM3h: opCommonFlow47 != null ? opCommonFlow47 : opTotalFlow49,
      branchFlowsM3h: null,
      headM: headMOk ? loopSgn * pumpRiseTotal / loopRhoG51 : null,
      systemHeadM: headMOk ? (totalDp + compDpTotal) / loopRhoG51 : null,
      reason: opPumps.length ? null : 'no pump in the network — flows are set by the stated injections/boundary, there is no pump operating point to solve'
    };
    var circuitSummaries = circuits.map(function (cc) {
      var cci = cc.index; /* QA28: recorded component index keys circuitRecords */
      var rec = circuitRecords[cci] || {};
      var pumpsC = cc.nodes.filter(function (n) { return isPumpResolved(resolved[n]); });
      var pfC = {};
      pumpsC.forEach(function (u) { if (pumpFlowsW[u] != null) pfC[u] = pumpFlowsW[u]; });
      /* QA32 (C2-02): per-circuit totals (global totals remain the cross-circuit sums). netPa/headM follow the global single-loop conventions per circuit. */
      var pipeDpS = 0;
      pipeResults.forEach(function (rS, idxS) { if (!rS.skipped && itemCircuitIdx[idxS] === cci) pipeDpS += rS.pressureDropPa || 0; });
      var compDpS = compDpByCircuitC2[cci] || 0;
      var pumpRiseS = pumpRiseByCircuitC2[cci] || 0;
      var pumpRiseAbsS = pumpRiseAbsByCircuitC2[cci] || 0; /* QA52: unsigned reporting off-loop (netPa/headM below keep signed pumpRiseS; on-loop reporting is sgnS*pumpRiseS net) */
      var loopBrS = cc.branches.length === 1 && cc.branches[0].loop ? cc.branches[0] : null;
      var flowS = loopBrS ? (loopBrS.flowM3h || 0) : 0;
      var sgnS = flowS > 0 ? 1 : (flowS < 0 ? -1 : 0);
      var hasPDS = pumpUidsW.some(function (u) { return circuitIdxByUidC2[u] === cci && resolved[u] && resolved[u].type.kind === 'pump-pd'; });
      var rhoS = rec.props ? rec.props.densityKgM3 : props.densityKgM3;
      var loopOkS = !!loopBrS && !hasPDS;
      return { index: cci, nodes: cc.nodes, pumps: pumpsC, pumpFlows: pfC,
        flowM3h: (pumpsC.length >= 1 && sameBranch49(pumpsC) && pumpsC.every(function (u47) { return pumpFlowsW[u47] != null && Math.abs(pumpFlowsW[u47] - pumpFlowsW[pumpsC[0]]) <= 1e-9 * Math.max(1, Math.abs(pumpFlowsW[pumpsC[0]])); }) ? pumpFlowsW[pumpsC[0]] /* QA49 HIGH-2: same-branch (series) only — parallel equal flows stay null */
          : (cc.boundary === 'stated-flow' && rec.params && Number.isFinite(+rec.params.flowM3h) && +rec.params.flowM3h > 0 ? +rec.params.flowM3h : null)), /* QA37 pump-less stated-flow display; QA47: series pumps share one common flow */
        boundary: cc.boundary || null,
        /* QA37: named boundary nodes — Stage D coupling-port stub (no duty
         * math in C3): pump nodes for pump-circulation circuits, injection
         * nodes for stated-flow/imposed circuits. */
        boundaryNodes: pumpsC.concat(Object.keys(cc.injections || {}).filter(function (n3) { return pumpsC.indexOf(n3) < 0; })),
        pressurePa: rec.params && rec.params.pressurePa != null ? rec.params.pressurePa : null,
        branchCount: cc.branches.length,
        fluidId: (rec.params && rec.params.fluidId) || 'water',
        temperatureC: rec.params ? rec.params.temperatureC : undefined,
        glycolVolPct: rec.params && rec.params.glycolVolPct != null ? rec.params.glycolVolPct : null,
        densityKgM3: rhoS,
        pipeDpPa: pipeDpS, componentDpPa: compDpS, pumpRisePa: loopOkS ? sgnS * pumpRiseS : pumpRiseAbsS, /* QA52 HIGH: loop summaries report flow-direction net rise */
        netPa: loopOkS ? (pumpRiseS - sgnS * (pipeDpS + compDpS)) : null,
        headM: loopOkS ? sgnS * pumpRiseS / (rhoS * EQUIP.G) : null,
        systemHeadM: loopOkS ? (pipeDpS + compDpS) / (rhoS * EQUIP.G) : null,
        shaftPowerKw: shaftByCircuitC2[cci] || 0 };
    });
    /* QA53 LOW: multi-circuit totals.pumpRisePa reconciles with the per-circuit summaries it sits beside (sum of reported per-circuit values — net on loops) instead of switching convention to the unsigned gross. */
    if (circuits.length > 1) totals.pumpRisePa = circuitSummaries.reduce(function (acc53, cs53) { return acc53 + (cs53.pumpRisePa || 0); }, 0);
    if (circuitSummaries.length === 1 && circuitSummaries[0].flowM3h != null) pipe.flowM3h = circuitSummaries[0].flowM3h; /* QA38 (audit F3): single-circuit headline flow is the solved flow (pump-circulation/stated), never the unused stated slider value */
    return { ok: true, pipe: pipe, components: components, warnings: warnings,
      totals: totals, heads: heads, circuits: circuits, circuitSummaries: circuitSummaries,
      operatingPoint: operatingPoint };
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
    params = cleanParams(params);
    params.flowM3h = safeNum(params.flowM3h); /* downstream compares/arithmetic assume a number */
    items = safeArray(items);
    elements = safeArray(elements);
    /* Solve mode finds its own flow: a stated flow of 0 (slider at
     * rest) must not block it. The initial manual evaluation then
     * uses a pump rated flow (else 1 m³/h) as a display placeholder;
     * it is replaced by the solved evaluation on success. */
    var manualFlow = params.flowM3h;
    if (!(manualFlow > 0) && params.solveOperatingPoint) {
      manualFlow = 0;
      (Array.isArray(elements) ? elements : []).forEach(function (el) {
        if (manualFlow > 0) return;
        var r0 = EQUIP.valuesFor(el);
        if (r0 && isPumpResolved(r0)) { var rf = +r0.values.ratedFlowM3h; if (rf > 0) manualFlow = rf; }
      });
      if (!(manualFlow > 0)) manualFlow = 1;
    }
    /* QA37 (Stage C3): stated per-circuit overrides route nodally in both
     * modes, single-circuit included. QA38 (audit F8): only APPLICABLE
     * overrides count — an in-range index whose entry is a plain object
     * with at least one effective (non-undefined) key. No-op entries
     * ({0: undefined}, {99: {}}, malformed-only) never switch a drawing
     * off the bit-identical legacy path; inapplicable entries warn on
     * the legacy return exactly as computeNetwork warns them. */
    var circuitsStatedC2 = false;
    var circuitsIgnoredWarnC2 = [];
    (function scanCircuitsC2() {
      var raw = params.circuits;
      if (!raw || typeof raw !== 'object') return;
      var nCompC2 = buildNetworkGraph(items, elements).components.length;
      function applicableC2(entry) {
        return entry && typeof entry === 'object' && !Array.isArray(entry) &&
          Object.keys(entry).some(function (k) { return entry[k] !== undefined; });
      }
      if (Array.isArray(raw)) {
        raw.forEach(function (entry, i) {
          if (entry == null) return; /* sparse holes/null stay silent (P40-04) */
          if (!(entry && typeof entry === 'object' && !Array.isArray(entry)))
            circuitsIgnoredWarnC2.push('params.circuits[' + i + '] ignored — circuit entries must be override objects (QA27).');
          else if (i >= nCompC2) circuitsIgnoredWarnC2.push('params.circuits[' + i + '] ignored — drawing has ' + nCompC2 + ' circuit(s).');
          else if (applicableC2(entry)) circuitsStatedC2 = true;
        });
      } else {
        Object.keys(raw).forEach(function (k) {
          var nn = parseInt(k, 10);
          var entry = raw[k];
          if (!(String(nn) === k && entry && typeof entry === 'object' && !Array.isArray(entry)))
            circuitsIgnoredWarnC2.push('params.circuits[' + k + '] ignored — circuit keys must be integers naming an override object (QA26: non-integer keys and non-object entries are never silently dropped).');
          else if (nn < 0 || nn >= nCompC2) circuitsIgnoredWarnC2.push('params.circuits[' + nn + '] ignored — drawing has ' + nCompC2 + ' circuit(s).');
          else if (applicableC2(entry)) circuitsStatedC2 = true;
        });
      }
      if (circuitsStatedC2) circuitsIgnoredWarnC2 = []; /* routed path: computeNetwork warns inapplicable entries itself */
    })();
    var manual = evaluateAtFlow(items, elements, params, manualFlow);
    var origManualC2 = manual, usedSanManualC2 = false; /* QA34: sanitized placeholder provenance */
    if (!manual.ok && circuitsStatedC2) {
      /* QA33 (C2-03 parity in computeSystem): the legacy manual evaluation
       * is only a placeholder/routing probe on multi-circuit drawings —
       * invalid drawing-global parameters it cannot use must not block
       * valid per-circuit overrides. Retry on sanitized globals; the
       * nodal route judges the stated per-circuit parameters itself. */
      var pSan2 = {};
      Object.keys(params).forEach(function (k) { pSan2[k] = params[k]; });
      if (!(Number.isFinite(strictNum(pSan2.minorK)) && strictNum(pSan2.minorK) >= 0)) pSan2.minorK = 0;
      if (!(Number.isFinite(strictNum(pSan2.bendK)) && strictNum(pSan2.bendK) >= 0)) pSan2.bendK = 0;
      if (pSan2.roughnessMm != null && !(Number.isFinite(strictNum(pSan2.roughnessMm)) && strictNum(pSan2.roughnessMm) >= 0)) delete pSan2.roughnessMm;
      if (pSan2.defaultDiameterMm != null && !(Number.isFinite(strictNum(pSan2.defaultDiameterMm)) && strictNum(pSan2.defaultDiameterMm) > 0)) delete pSan2.defaultDiameterMm;
      var propsSan2 = FLUIDS.properties(pSan2.fluidId || 'water', { temperatureC: pSan2.temperatureC,
        concentration: pSan2.glycolVolPct != null ? strictNum(pSan2.glycolVolPct) / 100 : undefined,
        pressurePa: pSan2.pressurePa != null ? strictNum(pSan2.pressurePa) : undefined });
      if (!propsSan2.ok) { pSan2.fluidId = 'water'; pSan2.temperatureC = 20; delete pSan2.glycolVolPct; delete pSan2.pressurePa; }
      var manualSan2 = evaluateAtFlow(items, elements, pSan2, manualFlow);
      if (manualSan2.ok) { manual = manualSan2; usedSanManualC2 = true; }
    }
    if (!manual.ok) {
      return { ok: false, error: manual.error, pipe: manual.pipe, components: [], warnings: [], operatingPoint: null };
    }
    var operatingPoint = null, finalRes = manual, branchFlowsM3h = null;
    var topo = detectTopology(items, elements);
    /* Stage C1b shim (D5, STAGE-C-SCOPE §5): in MANUAL mode only, a
     * single-circuit branching topology the legacy patterns cannot
     * represent (mesh / segment / uneven parallel) routes to the
     * nodal network solver with the stated flow as its boundary.
     * Solve mode, supported patterns (series/theta) and the locked
     * bad-junction failure stay on the legacy paths bit-identical.
     * Stage C2: multi-circuit drawings route nodally in BOTH modes
     * (per-circuit boundaries/fluids); a nodal failure there falls
     * back with a warning (hard error only when injections stated). */
    var injSupplied20 = !params.solveOperatingPoint && params.injections && typeof params.injections === 'object' &&
      Object.keys(params.injections).some(function (k) { return params.injections[k] !== 0; });
    /* Only components with pipes (≥2 nodes) count as circuits for routing — unpiped spares never trigger phantom loops (A51). */
    var multiCircuitC2 = buildNetworkGraph(items, elements).components.filter(function (c) { return c.length >= 2; }).length > 1;
    /* QA45 (#4): a single-circuit pump-less CLOSED RING (every node
     * degree 2, no pump) must not take the legacy pattern path, which
     * imposes the stated flow uniformly around the ring — a
     * circulation with no head element to sustain it, silently
     * differing from the nodal split for the same drawing. Route it
     * nodally in both modes: the stated flow becomes the documented
     * first/last-element injection pair (warned by name). Pumped
     * rings keep the legacy series path bit-identical. */
    var pumplessRingC2 = false;
    (function () {
      var bgR2 = buildNetworkGraph(items, elements);
      var pipedR2 = bgR2.components.filter(function (c) { return c.length >= 2; });
      if (pipedR2.length !== 1) return;
      var compR2 = pipedR2[0];
      if (!compR2.every(function (n) { return ((bgR2.graph.adjacency[n] || []).length === 2); })) return;
      if (compR2.some(function (n) { return isPumpResolved(bgR2.graph.resolved[n]); })) return;
      pumplessRingC2 = true;
    })();
    if (pumplessRingC2 && !(params.flowM3h > 0)) pumplessRingC2 = false; /* QA47 (LOW): at stated flow 0 the nodal attempt can only fail for a missing boundary and fall through to the zero-flow refusal — skip the redundant work (solve flow>0 and manual stated>0 still route) */
    var multiNetWarnC2 = null;
    /* QA37 (Stage C3): stated per-circuit overrides now route nodally in
     * BOTH modes on single-circuit drawings too (the QA26 D5-not-applied
     * warning is retired — the app's per-circuit editing consumes
     * computeNetwork directly whenever circuits are stated). Plain
     * global drawings stay on the bit-identical legacy paths (D5).
     * A malformed non-object params.circuits still warns here when the
     * legacy path handles the drawing (NET warns identically). */
    var circuitsMalformedC2 = (params.circuits != null && typeof params.circuits !== 'object')
      ? 'params.circuits ignored — it must be an array or index-keyed object of per-circuit overrides.' : null;
    if (injSupplied20 || multiCircuitC2 || circuitsStatedC2 || pumplessRingC2 ||
        (!params.solveOperatingPoint && topo.unsupportedReason && topo.hasBranching && !topo.kind &&
          topo.unsupportedReason.indexOf('junction element') !== 0)) {
      var net1b = computeNetwork(items, elements, params);
      if (net1b.ok) {
        var issues1b = (EQUIP && EQUIP.systemIssues) ? EQUIP.systemIssues(elements, items) : [];
        var signs1b = Object.create(null);
        net1b.pipe.results.forEach(function (r) {
          if (!r.skipped && r.signedFlowM3h != null) signs1b[r.id] = r.signedFlowM3h < 0 ? -1 : 1;
        });
        return { ok: true, pipe: net1b.pipe, components: net1b.components,
          warnings: net1b.warnings.concat(issues1b.map(function (i) { return i.text; })),
          systemIssues: issues1b, blockingIssues: issues1b.filter(function (i) { return i.level === 'error'; }), /* QA45 (#5): structured blocking subset — completeness errors never hide inside ok:true */
          totals: net1b.totals,
          operatingPoint: params.solveOperatingPoint ? net1b.operatingPoint : null,
          circuitSummaries: net1b.circuitSummaries,
          branchFlowsM3h: null, flowSignsByConnection: signs1b };
      } else if (injSupplied20) {
        /* QA20-07: stated injections are an explicit network boundary — a failed nodal solve must surface, never silently degrade to legacy pattern flows with misleading totals. */
        return { ok: false, error: net1b.error || 'network solve failed', pipe: usedSanManualC2 ? origManualC2.pipe : manual.pipe, components: [], /* QA35: sanitized placeholder provenance */
          warnings: [(net1b.error || 'network solve failed') + ' — stated injections cannot be satisfied by the network solver; refusing silent fallback to pattern flows.'],
          operatingPoint: null, branchFlowsM3h: null, flowSignsByConnection: {} };
      } else if (net1b.error && (net1b.paramError === true || /^circuit \d+/.test(net1b.error))) {
        /* C2 review (M2) + QA30: invalid explicitly stated per-circuit params refuse by circuit name in computeSystem too — detected via the structured paramError flag (regex kept as backstop) — legacy fallback is only for solver/topology failures, never for stated-parameter refusals. */
        return { ok: false, error: net1b.error, pipe: usedSanManualC2 ? origManualC2.pipe : manual.pipe, components: [], warnings: [net1b.error], /* QA35: sanitized placeholder provenance */
          operatingPoint: null, branchFlowsM3h: null, flowSignsByConnection: {} };
      } else if (multiCircuitC2 || circuitsStatedC2 || pumplessRingC2) {
        multiNetWarnC2 = pumplessRingC2 && !multiCircuitC2 && !circuitsStatedC2
          ? 'pump-less closed-ring nodal solve failed (' + (net1b.error || 'network solve failed') + ') — falling back to legacy pattern handling; the stated flow is imposed uniformly and does not represent an injection-pair split.'
          : 'multi-circuit nodal solve failed (' + (net1b.error || 'network solve failed') + ') — falling back to legacy single-circuit handling; other circuits are not solved.';
        if (circuitsStatedC2 && !multiCircuitC2) multiNetWarnC2 += ' Stated per-circuit overrides were not applied — drawing-global parameters are used instead.';
        /* QA34: if the manual placeholder only succeeded on SANITIZED
         * defaults, the legacy fallback would report fabricated numbers —
         * refuse with the original manual error instead. */
        if (usedSanManualC2) {
          return { ok: false, error: origManualC2.error || 'drawing-global parameters are invalid', pipe: origManualC2.pipe, components: [],
            warnings: [multiNetWarnC2, origManualC2.error].filter(Boolean),
            operatingPoint: null, branchFlowsM3h: null, flowSignsByConnection: {} };
        }
      }
    }
    var density = manual.pipe.fluid.densityKgM3;
    var rhoG = density * EQUIP.G;
    var ctx = { graph: topo.graph, params: params, densityKgM3: density, rhoG: rhoG };
    /* QA12: a zero-length pipe ON a solved path (series path / theta
     * trunk or branch) is skipped by computeConnections and would
     * leave that path with phantom resistance (junction K only) —
     * name it and refuse the split/solve instead of silently
     * fabricating branch flows. Manual stated-flow evaluation off
     * path keeps its graceful skip semantics. */
    var zeroLenEdgeId = null;
    (function () {
      var resByIdZ = Object.create(null);
      (manual.pipe.results || []).forEach(function (r) { resByIdZ[r.id] = r; });
      var zPaths = [];
      if (topo.path) zPaths.push(topo.path);
      if (topo.trunk) zPaths.push(topo.trunk);
      (topo.branches || []).forEach(function (b) { zPaths.push(b); });
      for (var zi = 0; zi < zPaths.length && !zeroLenEdgeId; zi++) {
        var zEdges = zPaths[zi].edges || [];
        for (var zj = 0; zj < zEdges.length; zj++) {
          var zr = resByIdZ[zEdges[zj].id];
          if (zr && zr.skipped && zr.skipReason === 'route has no length') { zeroLenEdgeId = zEdges[zj].id; break; }
        }
      }
    })();
    function lossHeadOf(path, Q) { var ev = evaluatePath(path, Q, ctx); return ev.invalid ? NaN : ev.lossDpPa / rhoG; }
    function netHeadOf(path, Q) { var ev = evaluatePath(path, Q, ctx); return ev.invalid ? NaN : (ev.lossDpPa / rhoG - ev.pumpHeadM); }
    function bisectFn(fn, lo, hi) {
      var flo = fn(lo);
      if (flo === 0) return lo;
      /* QA round: sign comparison instead of flo*fm (the product
       * underflows to 0 for tiny-slope residuals like 1e-200·(q−0.8),
       * which mis-triggered the bracket update), an overflow-safe
       * midpoint, and a stop tolerance that scales with the bracket
       * — the old absolute 1e-9 floor stopped after one step on
       * 1e-8-scale flows, leaving residuals the finish check rejects. */
      function midOf(a, b) { var m = (a + b) / 2; return Number.isFinite(m) ? m : a / 2 + b / 2; }
      for (var iter = 0; iter < 100; iter++) {
        var mid = midOf(lo, hi), fm = fn(mid);
        if (!Number.isFinite(fm)) break;
        if (fm === 0) return mid;
        if ((flo < 0) !== (fm < 0)) hi = mid; else { lo = mid; flo = fm; }
        if (hi - lo <= Math.max(1e-15, Math.abs(mid) * 1e-12)) break;
      }
      return midOf(lo, hi);
    }
    /* Expand hi by doubling until fn(hi) <= 0, given fn(lo) > 0 finite
     * and fn decreasing through its root. Probes past the evaluable
     * domain (pump curve exhausted, branch junction head beyond a
     * pump's reach) return NaN — the old code treated that first NaN
     * as fatal, so ~1/3 of solvable operating points were reported
     * unsolved whenever a doubling step jumped over the curve end.
     * Step back inward instead: the crossing lies between the last
     * finite positive probe and the first NaN probe (BF-02/SIM-08).
     * Returns {lo, hi} with fn finite at both ends and opposite signs,
     * or {beyond: true} when fn stays positive up to the evaluable
     * boundary (genuinely no crossing inside the curve ranges). */
    function expandBracket(fn, lo, hi) {
      var guard = 0, lastQ = lo, q = hi, f = fn(q);
      while (Number.isFinite(f) && f > 0 && guard++ < 80) {
        lastQ = q;
        q = q * 2 + 1e-12;
        f = fn(q);
      }
      if (Number.isFinite(f) && f <= 0) return { lo: lastQ, hi: q };
      if (Number.isFinite(f)) return { beyond: true };
      var a = lastQ, b = q;
      for (var i2 = 0; i2 < 80; i2++) {
        var m = (a + b) / 2, fm = fn(m);
        if (!Number.isFinite(fm)) { b = m; continue; }
        if (fm <= 0) return { lo: a, hi: m };
        a = m;
        if (b - a <= Math.max(1e-15, Math.abs(a) * 1e-12)) break; /* QA round: relative stop, tiny-flow brackets included */
      }
      return { beyond: true };
    }
    function solveForLossHead(path, target) {
      if (!(target > 0)) return 0;
      var hi = 1, guard = 0;
      while (lossHeadOf(path, hi) < target && guard++ < 80) hi *= 2;
      /* QA round: if 80 doublings never reached the target (or the
       * path is unevaluable there), fail HONESTLY with NaN — the old
       * code bisected anyway and returned the bracket top as a
       * fabricated flow (manual passive-theta branch flows summed to
       * 6.9e7 against a stated 1e15 with no warning). */
      var lh = lossHeadOf(path, hi);
      if (!Number.isFinite(lh) || lh < target) return NaN;
      return bisectFn(function (q) { return lossHeadOf(path, q) - target; }, 0, hi);
    }
    function solveForNetHead(path, target) {
      var dom = pathPumpDomain(path, ctx);
      if (dom.invalid) return NaN;
      var lo = dom.lo, hi = dom.hi;
      var nlo = netHeadOf(path, lo);
      if (!Number.isFinite(nlo)) return NaN;
      /* netHead (loss - pump head) INCREASES with Q, so a root exists
       * iff nlo <= target <= netHead(hi). Outside that bracket there is
       * no operating flow inside the curve range (junction head below
       * the branch minimum, or beyond the depicted range): fail with
       * NaN instead of clamping to an endpoint — the old clamps silently
       * fabricated branch flows that flow-weighted residual checks
       * then masked (SIM-03). Never extrapolate a depicted curve. */
      if (target < nlo) return NaN;
      if (target === nlo) return lo;
      var residN = function (q) { return netHeadOf(path, q) - target; };
      if (hi === Infinity) {
        /* target - netHead decreases through 0; expand with step-back
         * past the curve end instead of giving up at the first NaN. */
        var brN = expandBracket(function (q) { return -residN(q); }, lo, Math.max(lo * 2, lo + 1));
        return brN && !brN.beyond ? bisectFn(residN, brN.lo, brN.hi) : NaN;
      }
      var nhi = netHeadOf(path, hi);
      if (!Number.isFinite(nhi)) {
        var brN2 = expandBracket(function (q) { return -residN(q); }, lo, hi);
        return brN2 && !brN2.beyond ? bisectFn(residN, brN2.lo, brN2.hi) : NaN;
      }
      if (target > nhi) return NaN;
      return bisectFn(residN, lo, hi);
    }
    /* Branch flows at a stated total (trunk) flow for theta topologies.
     * Junction head Hb = H_discharge − H_suction: trunk pumps supply
     * Hb = PumpTrunk − LossTrunk; parallel pumps must supply
     * PumpBranch − LossBranch = LossTrunk, i.e. LossBranch − PumpBranch
     * = −LossTrunk. Passive branches: LossBranch = Hb. (F16) */
    var thetaFlowsAt = function (Qtot) {
      var evT = evaluatePath(topo.trunk, Qtot, ctx);
      if (evT.invalid) return null;
      var Hb, flows;
      if (topo.case === 'parallel-pumps') {
        Hb = -evT.lossDpPa / rhoG;
        flows = topo.branches.map(function (b) { return solveForNetHead(b, Hb); });
      } else {
        Hb = evT.pumpHeadM - evT.lossDpPa / rhoG;
        flows = topo.branches.map(function (b) { return Hb <= 0 ? 0 : solveForLossHead(b, Hb); });
      }
      if (flows.some(function (f) { return !Number.isFinite(f); })) return null;
      return { flows: flows, junctionHeadM: Hb };
    };
    var flowMapForSeries = function (Q) {
      var m = Object.create(null);
      topo.path.edges.forEach(function (it) { m[it.id] = Q; });
      return m;
    };
    var flowMapForTheta = function (Qtot, flows) {
      var m = Object.create(null);
      topo.trunk.edges.forEach(function (it) { m[it.id] = Qtot; });
      topo.branches.forEach(function (b, bi) { b.edges.forEach(function (it) { m[it.id] = flows[bi]; }); });
      return m;
    };
    var finishSolved = function (totalQ, flowMap, topologyName, caseName, paths, flows, opts) {
      var fin = evaluateAtFlow(items, elements, params, totalQ, flowMap);
      if (!fin.ok) return { error: fin.error };
      var focusEdgeIds = Object.create(null), pumpUids = [], pumpFlows = Object.create(null);
      paths.forEach(function (path) {
        path.edges.forEach(function (it) { focusEdgeIds[it.id] = true; });
        path.evalUids.forEach(function (uid) {
          var r = topo.graph.resolved[uid];
          if (!isPumpResolved(r) || pumpUids.indexOf(uid) >= 0) return;
          pumpUids.push(uid);
          var f = totalQ;
          for (var k = 0; k < path.edges.length; k++) {
            var it2 = path.edges[k];
            if ((it2.fromEl === uid || it2.toEl === uid) && flowMap[it2.id] != null) { f = flowMap[it2.id]; break; }
          }
          pumpFlows[uid] = f;
        });
      });
      var focusNodes = Object.create(null);
      paths.forEach(function (path) {
        path.evalUids.forEach(function (n) { focusNodes[n] = true; });
      }); /* junction elements excluded: their loss is not in any path (F16) */
      function flowThrough(uid) {
        var f = null;
        (Array.isArray(items) ? items : []).forEach(function (it) {
          if (!it) return;
          if (f == null && (it.fromEl === uid || it.toEl === uid) && flowMap[it.id] != null) f = flowMap[it.id];
        });
        return f == null ? totalQ : f;
      }
      /* QA round: a focus pipe that could not be evaluated (Darcy
       * overflow at extreme flow) contributes nothing to equivLoss —
       * with pump head also 0 at a depicted endpoint that made the
       * residual check pass 0 = 0 and report a fabricated operating
       * point (and PD fixed-flow bypassed the residual entirely). */
      var badFocusPipe = null;
      fin.pipe.results.forEach(function (r) {
        if (!badFocusPipe && focusEdgeIds[r.id] && r.skipped && r.skipReason === 'invalid pipe inputs') badFocusPipe = r;
      });
      if (badFocusPipe) {
        return { error: 'pipe ' + badFocusPipe.id + ' could not be evaluated at the solved flow (invalid pipe inputs — flow/diameter/roughness out of computable range)' };
      }
      var equivPump = 0, equivLoss = 0;
      fin.pipe.results.forEach(function (r) {
        if (!r.skipped && focusEdgeIds[r.id]) equivLoss += r.pressureDropPa * (r.flowM3h / totalQ) / rhoG;
      });
      fin.components.forEach(function (c) {
        if (c.skipped || !focusNodes[c.uid]) return;
        var f2 = flowThrough(c.uid);
        if (c.kind === 'pump-curve' || c.kind === 'pump-pd') {
          if (c.pressureRisePa) equivPump += c.pressureRisePa * (f2 / totalQ) / rhoG;
        } else if (c.pressureDropPa) {
          equivLoss += c.pressureDropPa * (f2 / totalQ) / rhoG;
        }
      });
      if (flows && topologyName === 'parallel-section') {
        /* junction-end losses (in path losses, not in pipe/component results) */
        var velById = Object.create(null);
        fin.pipe.results.forEach(function (r) { if (!r.skipped) velById[r.id] = r.velocityMps; });
        paths.slice(1).forEach(function (path, bi) {
          var ends = [[path.seq[0], path.edges[0]], [path.seq[path.seq.length - 1], path.edges[path.edges.length - 1]]];
          ends.forEach(function (end) {
            var vj = velById[end[1].id];
            if (vj == null) return;
            var kj = junctionK(topo.graph.resolved[end[0]], endpointPort(end[1], end[0]));
            equivLoss += kj * vj * vj / 2 / EQUIP.G * (flows[bi] / totalQ);
          });
        });
      }
      var sources = pumpUids.map(function (uid) {
        var r2 = topo.graph.resolved[uid];
        return (opts && opts.pdFixedFlow) ? 'pd-fixed-flow'
          : (r2.type.kind === 'pump-pd' ? 'pd-constant' : (r2.values.curveSource || 'parametric'));
      });
      var pdFixedFlow = !!(opts && opts.pdFixedFlow);
      if (pdFixedFlow) equivPump = equivLoss; /* PD fixed flow: the system sets the pressure (A14) */
      /* QA12 follow-up: the same relief advisory as the nodal solver
       * (P25-02) on the manual-pattern PD series path — the Live UI
       * routes here, so a silent over-pressure would otherwise
       * persist in the app. equivLoss at the fixed flow IS the
       * required rise. */
      if (pdFixedFlow && pumpUids.length === 1) {
        var pdResM = topo.graph.resolved[pumpUids[0]];
        var pdRatedKpaM = pdResM ? +pdResM.values.ratedPressureRiseKpa : NaN;
        var pdReqPaM = equivLoss * rhoG;
        if (pdResM && pdResM.type.kind === 'pump-pd' && Number.isFinite(pdRatedKpaM) && pdRatedKpaM > 0 && pdReqPaM > pdRatedKpaM * 1000) {
          fin.warnings.push(pumpUids[0] + ' (pump-pd): the system requires ' + (pdReqPaM / 1000).toFixed(1) +
            ' kPa at the fixed flow, exceeding the rated pressure rise (relief rating) of ' + pdRatedKpaM +
            ' kPa — a relief valve would lift; check the system resistance or the pump rating. PD efficiency is not applied in solve mode (shaft power excluded).');
        }
      }
      if (!pdFixedFlow && (!Number.isFinite(equivPump) || !Number.isFinite(equivLoss) ||
          Math.abs(equivPump - equivLoss) > Math.max(1e-4, Math.abs(equivLoss) * 1e-6))) {
        return { error: 'solver residual too large (pump head ' + equivPump.toFixed(4) +
          ' m vs system head ' + equivLoss.toFixed(4) +
          ' m) — no operating point inside the pump curve ranges' };
      }
      /* Scope the RETURNED evaluation to the solved circuit (SIM-04):
       * disconnected circuits were evaluated at the solved flow as
       * display filler and polluted totals. Mark non-focus results
       * skipped and retotal over the focus circuit only. */
      var circuitNodes = Object.create(null);
      (topo.focusNodes || []).forEach(function (n) { circuitNodes[n] = true; });
      paths.forEach(function (path) { (path.evalUids || []).forEach(function (n) { circuitNodes[n] = true; }); });
      (topo.junctions || []).forEach(function (n) { circuitNodes[n] = true; });
      var scopedOut = 0;
      fin.pipe.results.forEach(function (r) {
        if (!r.skipped && !focusEdgeIds[r.id]) { r.skipped = true; r.skipReason = 'outside the solved circuit'; scopedOut++; }
      });
      fin.components.forEach(function (c) {
        if (!c.skipped && !circuitNodes[c.uid]) { c.skipped = true; c.skipReason = 'outside the solved circuit'; scopedOut++; }
      });
      if (scopedOut) {
        var junctionSetF = Object.create(null);
        (topo.junctions || []).forEach(function (j) { junctionSetF[j] = true; });
        var sPipe = 0, sComp = 0, sPump = 0, sCount = 0;
        fin.pipe.results.forEach(function (r) { if (!r.skipped) { sPipe += r.pressureDropPa || 0; sCount++; } });
        fin.components.forEach(function (c) {
          if (c.skipped || junctionSetF[c.uid]) return;
          if (c.kind === 'pump-curve' || c.kind === 'pump-pd') sPump += c.pressureRisePa || 0;
          else sComp += c.pressureDropPa || 0;
        });
        fin.totals = { pipeDpPa: sPipe, componentDpPa: sComp, pumpRisePa: sPump, netPa: sPump - sPipe - sComp };
        fin.pipe.totalPressureDropPa = sPipe;
        fin.pipe.computedCount = sCount;
        fin.warnings.push('solved-circuit totals only: ' + scopedOut + ' pipe/component result(s) outside the solved circuit marked skipped');
      }
      return { fin: fin, op: { solved: true, topology: topologyName, case: caseName || null,
        pumps: pumpUids, pumpUid: pumpUids.join(', '), pumpFlows: pumpFlows,
        source: sources.length && sources.every(function (s) { return s === sources[0]; }) ? sources[0] : 'mixed',
        flowM3h: totalQ, totalFlowM3h: totalQ, branchFlowsM3h: flows || null,
        headM: equivPump, systemHeadM: equivLoss } };
    };
    if (params.solveOperatingPoint) {
      operatingPoint = { solved: false, pumpUid: null, pumps: [], source: null, reason: null };
      function failWith(reason) { operatingPoint.reason = reason; }
      if (zeroLenEdgeId) {
        failWith('pipe ' + zeroLenEdgeId + ': route has no length (zero-length or missing route points) — a zero-resistance path cannot be solved for an operating point');
      } else if (topo.unsupportedReason) {
        failWith(topo.unsupportedReason);
        (Array.isArray(elements) ? elements : []).forEach(function (el) {
          if (!el) return;
          var r3 = topo.graph.resolved[el.uid];
          if (!operatingPoint.pumpUid && isPumpResolved(r3)) operatingPoint.pumpUid = el.uid;
        });
      } else if (topo.kind === 'series') {
        var spath = topo.path;
        var sPumps = spath.evalUids.filter(function (uid) { return isPumpResolved(topo.graph.resolved[uid]); });
        var sPdUids = sPumps.filter(function (uid) { return topo.graph.resolved[uid].type.kind === 'pump-pd'; });
        var sDom = pathPumpDomain(spath, ctx);
        if (!sPumps.length) {
          failWith('no pump in the circuit — add/assign a pump with a curve, or use Manual flow');
        } else if (sPdUids.length) {
          /* PD pumps impose flow (A14): operating point = rated flow,
           * head = whatever the system needs there. No bisection. */
          operatingPoint.pumpUid = sPumps.join(', ');
          if (sPdUids.length !== sPumps.length) {
            failWith('mixed centrifugal and positive-displacement pumps in one series circuit — not supported (PD pumps are fixed-flow, A14)');
          } else {
            var pdRated = sPdUids.map(function (uid) { return +topo.graph.resolved[uid].values.ratedFlowM3h; });
            if (pdRated.some(function (r) { return !(r > 0) || !Number.isFinite(r); })) {
              failWith('PD pump rated flow (displacement) not set — fixed-flow operating point undefined');
            } else if (pdRated.some(function (r) { return Math.abs(r - pdRated[0]) > 1e-9; })) {
              failWith('series PD pumps with different rated flows cannot share one circuit flow');
            } else {
              var pdQ = pdRated[0];
              var pdFin = finishSolved(pdQ, flowMapForSeries(pdQ), 'series-loop', null, [spath], null, { pdFixedFlow: true });
              if (pdFin.error) failWith('final evaluation at the PD fixed flow failed: ' + pdFin.error);
              else { finalRes = pdFin.fin; operatingPoint = pdFin.op; }
            }
          }
        } else if (sDom.invalid) {
          operatingPoint.pumpUid = sPumps.join(', ');
          failWith(sDom.invalid);
        } else if (sDom.lo > sDom.hi) {
          operatingPoint.pumpUid = sPumps.join(', ');
          failWith('pump curve flow ranges in the series circuit do not overlap');
        } else {
          operatingPoint.pumpUid = sPumps.join(', ');
          var sResid = function (Q) {
            var ev = evaluatePath(spath, Q, ctx);
            return ev.invalid ? NaN : ev.pumpHeadM - ev.lossDpPa / rhoG;
          };
          var slo = sDom.lo, shi = sDom.hi, sRoot = null;
          var sflo = sResid(slo);
          if (!Number.isFinite(sflo)) {
            failWith('cannot evaluate pump/system head at the low end of the pump curve (Q=' + slo + ' m³/h)');
          } else if (sflo < 0) {
            failWith('system head already exceeds pump head at the lowest available flow (Q=' + slo +
              ' m³/h) — operating point is below the pump curve range');
          } else if (sflo === 0) {
            sRoot = slo;
          } else {
            var sBr = null, sBeyond = false;
            if (shi === Infinity) {
              var brI = expandBracket(sResid, slo, Math.max(slo * 2, slo + 1));
              if (brI && !brI.beyond) sBr = brI; else sBeyond = true;
            } else {
              var sfhi = sResid(shi);
              if (Number.isFinite(sfhi) && sfhi > 0) sBeyond = true;
              else if (Number.isFinite(sfhi)) sBr = { lo: slo, hi: shi };
              else {
                var brF = expandBracket(sResid, slo, shi); /* NaN at the domain end: step back inside (BF-02) */
                if (brF && !brF.beyond) sBr = brF; else sBeyond = true;
              }
            }
            if (sBr) {
              sRoot = sResid(sBr.hi) === 0 ? sBr.hi : bisectFn(sResid, sBr.lo, sBr.hi);
            } else if (sBeyond) {
              var sSrcs = sPumps.map(function (uid) { return topo.graph.resolved[uid].values.curveSource || 'parametric'; });
              var sDepicted = sSrcs.every(function (s) { return s === 'points'; });
              failWith('operating point is beyond the ' + (sDepicted ? 'depicted' : 'available') +
                ' pump curve range (pump head still exceeds system head at Q=' +
                (shi === Infinity ? 'the highest evaluable flow' : shi + ' m³/h') +
                ') — not extrapolated');
            } else {
              failWith('cannot evaluate pump/system head at the high end of the pump curve');
            }
          }
          if (sRoot != null) {
            var sFin = finishSolved(sRoot, flowMapForSeries(sRoot), 'series-loop', null, [spath], null);
            if (sFin.error) failWith('final evaluation at the solved flow failed: ' + sFin.error);
            else { finalRes = sFin.fin; operatingPoint = sFin.op; }
          }
        }
      } else if (topo.kind === 'theta') {
        if (topo.case === 'passive') {
          failWith('no pump in the circuit — add/assign a pump with a curve, or use Manual flow');
        } else if (pdPumpUidsIn(topo).length) {
          failWith('positive-displacement pumps in parallel sections are not supported for operating-point solving (fixed-flow PD model is series-only, A14) — use Manual flow');
        } else if (topo.case === 'trunk-pumps') {
          var tDom = pathPumpDomain(topo.trunk, ctx);
          if (tDom.invalid) {
            failWith(tDom.invalid);
          } else {
            var tF = function (Q) { var r4 = thetaFlowsAt(Q); return r4 ? r4.flows[0] + r4.flows[1] - Q : NaN; };
            var tlo = tDom.lo, thi = tDom.hi, tRoot = null;
            var tflo = tF(tlo);
            if (!Number.isFinite(tflo)) {
              failWith('cannot evaluate trunk pump/branch heads at Q=' + tlo + ' m³/h');
            } else if (tflo < 0) {
              failWith('branch flows at the lowest available trunk flow (Q=' + tlo +
                ' m³/h) sum to less than the trunk flow — operating point is below the pump curve range');
            } else if (tflo === 0) {
              tRoot = tlo;
            } else {
              var tBr = null, tBeyond = false;
              if (thi === Infinity) {
                var brTI = expandBracket(tF, tlo, Math.max(tlo * 2, tlo + 1, 1));
                if (brTI && !brTI.beyond) tBr = brTI; else tBeyond = true;
              } else {
                var tfhi = tF(thi);
                if (Number.isFinite(tfhi) && tfhi > 0) tBeyond = true;
                else if (Number.isFinite(tfhi)) tBr = { lo: tlo, hi: thi };
                else {
                  var brTF = expandBracket(tF, tlo, thi); /* NaN at the domain end: step back inside (BF-02) */
                  if (brTF && !brTF.beyond) tBr = brTF; else tBeyond = true;
                }
              }
              if (tBr) {
                tRoot = tF(tBr.hi) === 0 ? tBr.hi : bisectFn(tF, tBr.lo, tBr.hi);
              } else if (tBeyond) {
                failWith('operating point is beyond the available trunk pump curve range (branch flows still exceed trunk flow at Q=' +
                  (thi === Infinity ? 'the highest evaluable flow' : thi + ' m³/h') + ') — not extrapolated');
              } else {
                failWith('cannot evaluate trunk pump/branch heads at the high end of the trunk pump curve');
              }
            }
            if (tRoot != null) {
              var tFlows = thetaFlowsAt(tRoot);
              var tFin = finishSolved(tRoot, flowMapForTheta(tRoot, tFlows.flows), 'parallel-section', 'trunk-pumps',
                [topo.trunk].concat(topo.branches), tFlows.flows);
              if (tFin.error) failWith('final evaluation at the solved flow failed: ' + tFin.error);
              else { finalRes = tFin.fin; operatingPoint = tFin.op; operatingPoint.junctionHeadM = tFlows.junctionHeadM; }
            }
          }
        } else if (topo.case === 'parallel-pumps') {
          /* QA round: solve in junction-head Hb instead of probing
           * total flow Q from 0. At Q=0, Hb=0 sits above a depicted
           * branch's evaluable net-head range whenever
           * lossBranch(maxQ) - H(maxQ) < 0, so the old pF(0) was NaN
           * and solvable circuits aborted before reaching the trunk
           * flows where Hb enters both branch curves (339/500 false
           * failures in the QA sweep). The root Hb must lie in the
           * intersection [max_i net_i(lo_i), min(0, min_i net_i(hi_i))]
           * (Hb = -LossTrunk <= 0 for the passive trunk), and
           * G(Hb) = sum of branch flows at Hb minus the trunk flow
           * that produces Hb increases through zero there. */
          var ppInvalid = null, ppHbLo = -Infinity, ppHbHi = 0;
          topo.branches.forEach(function (pb) {
            if (ppInvalid) return;
            var domPp = pathPumpDomain(pb, ctx);
            if (domPp.invalid) { ppInvalid = domPp.invalid; return; }
            var nloPp = netHeadOf(pb, domPp.lo);
            var nhiPp = domPp.hi === Infinity ? Infinity : netHeadOf(pb, domPp.hi);
            if (!Number.isFinite(nloPp) || (domPp.hi !== Infinity && !Number.isFinite(nhiPp))) {
              ppInvalid = 'pump curve cannot be evaluated at a branch range endpoint';
              return;
            }
            ppHbLo = Math.max(ppHbLo, nloPp);
            ppHbHi = Math.min(ppHbHi, nhiPp);
          });
          var ppG = function (hb) {
            var flowsPp = topo.branches.map(function (bb) { return solveForNetHead(bb, hb); });
            if (flowsPp.some(function (f) { return !Number.isFinite(f); })) return NaN;
            var qtPp = solveForLossHead(topo.trunk, -hb);
            if (!Number.isFinite(qtPp)) return NaN;
            return flowsPp.reduce(function (a2, f2) { return a2 + f2; }, 0) - qtPp;
          };
          var ppRootQ = null, ppRootFlows = null, ppRootHb = null;
          if (ppInvalid) {
            failWith(ppInvalid);
          } else if (!(ppHbLo <= ppHbHi)) {
            failWith('cannot evaluate parallel branch flows — operating point is beyond the depicted/available branch pump ranges (branch net-head ranges do not overlap), not extrapolated');
          } else {
            var ppBracket = null;
            var ppGlo = ppG(ppHbLo), ppGhi = ppG(ppHbHi);
            if (ppGlo === 0) ppBracket = [ppHbLo, ppHbLo];
            else if (ppGhi === 0) ppBracket = [ppHbHi, ppHbHi];
            else if (Number.isFinite(ppGlo) && Number.isFinite(ppGhi) && ppGlo < 0 && ppGhi > 0) {
              ppBracket = [ppHbLo, ppHbHi];
            } else if (Number.isFinite(ppGlo) && Number.isFinite(ppGhi)) {
              ppBracket = null; /* same sign at both ends: no root inside the intersection */
            } else {
              /* An endpoint is numerically unevaluable: scan the
               * interval for a finite sign-change bracket. */
              var ppPrevHb = null, ppPrevG = NaN;
              for (var ppI = 0; ppI <= 40 && !ppBracket; ppI++) {
                var ppHb = ppHbLo + (ppHbHi - ppHbLo) * (ppI / 40);
                var ppGv = ppG(ppHb);
                if (ppGv === 0) ppBracket = [ppHb, ppHb];
                else if (Number.isFinite(ppGv) && Number.isFinite(ppPrevG) && ((ppPrevG < 0) !== (ppGv < 0))) ppBracket = [ppPrevHb, ppHb];
                ppPrevHb = ppHb; ppPrevG = ppGv;
              }
            }
            if (!ppBracket) {
              failWith('cannot evaluate parallel branch flows within the depicted/available branch pump ranges — no mass-conserving operating point inside the pump curve ranges, not extrapolated');
            } else {
              ppRootHb = ppBracket[0] === ppBracket[1] ? ppBracket[0] : bisectFn(ppG, ppBracket[0], ppBracket[1]);
              ppRootFlows = topo.branches.map(function (bb) { return solveForNetHead(bb, ppRootHb); });
              ppRootQ = solveForLossHead(topo.trunk, -ppRootHb);
              if (!Number.isFinite(ppRootQ) || ppRootFlows.some(function (f) { return !Number.isFinite(f); })) {
                failWith('cannot evaluate parallel branch flows at the solved junction head');
                ppRootQ = null;
              }
            }
          }
          if (ppRootQ != null) {
            var ppFin = finishSolved(ppRootQ, flowMapForTheta(ppRootQ, ppRootFlows), 'parallel-section', 'parallel-pumps',
              [topo.trunk].concat(topo.branches), ppRootFlows);
            if (ppFin.error) failWith('final evaluation at the solved flow failed: ' + ppFin.error);
            else { finalRes = ppFin.fin; operatingPoint = ppFin.op; operatingPoint.junctionHeadM = ppRootHb; }
          }
        }
      }
      if (!operatingPoint.solved && operatingPoint.reason) {
        finalRes.warnings = finalRes.warnings.concat(
          (operatingPoint.pumpUid || 'pump') + ': operating point not solved — ' + operatingPoint.reason + '.');
      }
      if (operatingPoint.solved) {
        branchFlowsM3h = operatingPoint.branchFlowsM3h || null;
        var focusSet = Object.create(null);
        (topo.focusNodes || []).forEach(function (n) { focusSet[n] = true; });
        var outside = (Array.isArray(elements) ? elements : []).filter(function (el) {
          return !!el && topo.graph.resolved[el.uid] && !focusSet[el.uid];
        });
        if (outside.length) {
          finalRes.warnings = finalRes.warnings.concat(
            'operating point solved for the focus circuit only; components outside it are excluded from its system head');
        }
      }
    } else if (topo.kind === 'theta' && !topo.unsupportedReason) {
      /* Manual stated TOTAL flow: split between parallel branches by the
       * junction-head equality (passive branches) or the branch-net
       * equations (parallel pumps). Trunk edges carry the total. */
      var manualFlows = null, thetaSplitFailed = false, manualFlowWarning = null;
      if (pdPumpUidsIn(topo).length) {
        thetaSplitFailed = true;
        finalRes.warnings.push('positive-displacement pumps in a parallel section: branch split not modelled (fixed-flow PD is series-only, A14) — stated flow applied to every pipe');
      } else if (zeroLenEdgeId) {
        thetaSplitFailed = true;
        finalRes.warnings.push('pipe ' + zeroLenEdgeId + ': route has no length (zero-length or missing route points) — parallel branch without hydraulic resistance cannot be split; same stated flow applied to every pipe (mass not conserved)');
      } else if (topo.case === 'parallel-pumps') {
        var mf = thetaFlowsAt(params.flowM3h);
        if (mf) {
          var flowsConsistent = mf.flows.every(function (f, bi) {
            var evB = evaluatePath(topo.branches[bi], f, ctx);
            if (evB.invalid) return false;
            var netB = evB.lossDpPa / rhoG - evB.pumpHeadM;
            return Math.abs(netB - mf.junctionHeadM) <= Math.max(1e-4, Math.abs(mf.junctionHeadM) * 1e-6);
          });
          if (flowsConsistent) {
            /* Junction-head consistency alone does not conserve mass:
             * with pumps in both branches the branch flows are set by
             * the pumps (Hb from the passive trunk at the stated flow),
             * and their sum generally differs from the stated total —
             * three equations, two unknowns. Presenting those branch
             * flows under a stated total they do not sum to, with no
             * warning, was BF-03. Keep the stated flow on the trunk
             * (the one-path totals reconcile against it, A39) and the
             * pump-determined flows in the branches, but say loudly
             * that mass is not conserved at the junctions here. */
            var flowSum = mf.flows.reduce(function (a, f) { return a + f; }, 0);
            manualFlows = mf.flows;
            if (Math.abs(flowSum - params.flowM3h) > Math.max(1e-6, Math.abs(params.flowM3h) * 1e-6)) {
              /* carried into the replacing evaluation below (finalRes is
               * swapped for mFin, so pushing here would be lost — BF-03) */
              manualFlowWarning = 'parallel branch pumps determine their own flows (sum ' + flowSum.toFixed(3) +
                ' m³/h ≠ stated total ' + params.flowM3h + ' m³/h) — the stated flow cannot be honoured with pumps in both branches; trunk pipes show the stated flow, branches show the pump-determined flows (mass not conserved at the junctions) — use Solve for a mass-conserving operating point';
            }
          }
          else { thetaSplitFailed = true; finalRes.warnings.push('parallel branch flows cannot be determined within the pump curve ranges at the stated flow — same stated flow applied to every pipe (mass not conserved)'); }
        } else {
          thetaSplitFailed = true;
          finalRes.warnings.push('parallel branch flows cannot be evaluated at the stated flow — same stated flow applied to every pipe (mass not conserved)');
        }
      } else {
        var sumAt = function (Hb) {
          return topo.branches.reduce(function (acc, b) { return acc + solveForLossHead(b, Hb); }, 0);
        };
        var hbLo = 0, hbHi = 1, hbGuard = 0;
        while (sumAt(hbHi) < params.flowM3h && hbGuard++ < 80) hbHi *= 2;
        /* QA round: verify the bracket actually reached the stated
         * flow and the split conserves mass afterwards — exhausting
         * the doublings (extreme branch resistances) used to return
         * the bracket top as branch flows summing to a small fraction
         * of the stated total, with no warning at all. */
        var hbSumHi = sumAt(hbHi);
        if (!(hbSumHi >= params.flowM3h)) {
          thetaSplitFailed = true;
          finalRes.warnings.push('parallel branch flows cannot be determined at the stated flow within computable ranges (branch resistance too high / junction head search exhausted) — same stated flow applied to every pipe (mass not conserved)');
        } else {
          var hbRoot = bisectFn(function (h) { return sumAt(h) - params.flowM3h; }, hbLo, hbHi);
          var hbFlows = topo.branches.map(function (b) { return solveForLossHead(b, hbRoot); });
          var hbFlowSum = hbFlows.reduce(function (a3, f3) { return a3 + f3; }, 0);
          if (hbFlows.some(function (f3) { return !Number.isFinite(f3); }) ||
              Math.abs(hbFlowSum - params.flowM3h) > Math.max(1e-6, Math.abs(params.flowM3h) * 1e-6)) {
            thetaSplitFailed = true;
            finalRes.warnings.push('parallel branch flows cannot be determined at the stated flow (split residual too large) — same stated flow applied to every pipe (mass not conserved)');
          } else {
            manualFlows = hbFlows;
          }
        }
      }
      if (manualFlows) {
        var mFin = evaluateAtFlow(items, elements, params, params.flowM3h, flowMapForTheta(params.flowM3h, manualFlows));
        if (mFin.ok) {
          finalRes = mFin; branchFlowsM3h = manualFlows;
          if (manualFlowWarning) finalRes.warnings.push(manualFlowWarning);
        }
      }
    } else if (topo.unsupportedReason && topo.hasBranching) {
      finalRes.warnings = finalRes.warnings.concat(
        'branching topology not evaluated — same stated flow applied to every pipe (unsupported: ' + topo.unsupportedReason + ')');
    }
    /* Parallel-section totals describe ONE path (trunk + first
     * branch) so pipe/component/pump sums reconcile along a single
     * route (A39) — summing both branches double-counted heads. */
    var totalsOut = finalRes.totals;
    if (topo.kind === 'theta' && !topo.unsupportedReason && topo.trunk && topo.branches && topo.branches.length) {
      var pathPipeIds = Object.create(null), pathUids = Object.create(null);
      [topo.trunk, topo.branches[0]].forEach(function (path) {
        if (!path) return;
        (path.edges || []).forEach(function (e) {
          pathPipeIds[e.id] = true; pathUids[e.fromEl] = true; pathUids[e.toEl] = true;
        });
        (path.evalUids || []).forEach(function (u) { pathUids[u] = true; });
      });
      var junctionSet = Object.create(null);
      (topo.junctions || []).forEach(function (j) { junctionSet[j] = true; });
      var pipeDpPath = 0, compDpPath = 0, pumpRisePath = 0;
      finalRes.pipe.results.forEach(function (r) { if (!r.skipped && pathPipeIds[r.id]) pipeDpPath += r.pressureDropPa || 0; });
      finalRes.components.forEach(function (c) {
        /* Junction elements are excluded: the solver never charges their
         * whole-element evaluation — it charges branch-end junction
         * losses at the exact end edges (added below, as in
         * evaluatePath/finishSolved). Summing evaluateAtFlow tee drops
         * (lowest-id velocity source) broke reconciliation (SIM-01). */
        if (c.skipped || !pathUids[c.uid] || junctionSet[c.uid]) return;
        if (c.kind === 'pump-curve' || c.kind === 'pump-pd') pumpRisePath += c.pressureRisePa || 0;
        else compDpPath += c.pressureDropPa || 0;
      });
      var b0 = topo.branches[0];
      if (b0 && b0.applyJunctionLoss && b0.edges && b0.edges.length) {
        var velByIdT = Object.create(null);
        finalRes.pipe.results.forEach(function (r) { if (!r.skipped) velByIdT[r.id] = r.velocityMps; });
        [[b0.seq[0], b0.edges[0]], [b0.seq[b0.seq.length - 1], b0.edges[b0.edges.length - 1]]].forEach(function (end) {
          var vj = velByIdT[end[1].id];
          if (vj == null) return;
          var kj = junctionK(topo.graph.resolved[end[0]], endpointPort(end[1], end[0]));
          compDpPath += kj * density * vj * vj / 2;
        });
      }
      totalsOut = { pipeDpPa: pipeDpPath, componentDpPa: compDpPath, pumpRisePa: pumpRisePath,
        netPa: pumpRisePath - pipeDpPath - compDpPath };
      if (thetaSplitFailed) {
        finalRes.warnings.push('Parallel section: branch split not modelled at the stated flow — totals are one-path (trunk + first branch) sums with the stated flow on every pipe; they do not represent a mass-conserving split.');
      } else {
        finalRes.warnings.push('Parallel section: totals describe one path (trunk + first branch) so the net balance reconciles along that path.');
      }
    }
    if (!(params.flowM3h > 0) && params.solveOperatingPoint && operatingPoint && !operatingPoint.solved) {
      /* Solve failed at stated flow 0: the numbers on screen would be
       * the placeholder evaluation at a fabricated flow (SIM-07).
       * Report the zero-flow error (with the solve reason) instead. */
      var zeroRes = evaluateAtFlow(items, elements, params, params.flowM3h);
      var errText = (zeroRes.pipe && zeroRes.pipe.error) || zeroRes.error ||
        'Set a positive volumetric flow (m³/h) to run the live simulation.';
      if (operatingPoint.reason) errText += ' Pump operating point not solved: ' + operatingPoint.reason + '.';
      if (zeroRes.pipe) zeroRes.pipe.error = errText;
      return { ok: false, error: errText, pipe: zeroRes.pipe, components: [], warnings: [],
        operatingPoint: null, branchFlowsM3h: null, flowSignsByConnection: {} };
    }
    /* Whole-system completeness (A40): drawing-level gaps (chiller with
     * no tower, coils with no chiller, ...) ride along as warnings so
     * removing a critical component is visible live, even when the
     * hydraulics themselves still compute. */
    /* QA12 follow-up: head-to-head plumbing warning on the manual
     * path too (the nodal solver warns per edge in computeNetwork;
     * the C1b shim return above already carries those, so only the
     * pattern/manual return merges these). */
    var hhWarnsM = [];
    (Array.isArray(items) ? items : []).forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      if (!isHydraulicSystemId(it.system)) return; /* QA20-07: electrical/steam/air lines are not plumbing */
      var paM = endpointPort(it, it.fromEl), pbM = endpointPort(it, it.toEl);
      if (paM && paM === pbM && (paM === 'discharge' || paM === 'suction')) {
        hhWarnsM.push(it.fromEl + ' ↔ ' + it.toEl + ': ' + paM + '-to-' + paM +
          ' connection (' + it.id + ') — head-to-head plumbing: the downstream pump is reversed and its rise subtracts (signed); the pumps fight, they do not add heads. Check the pump orientation.');
      }
    });
    var completenessIssues = (EQUIP && EQUIP.systemIssues) ? EQUIP.systemIssues(elements, items) : [];
    return { ok: true, pipe: finalRes.pipe, components: finalRes.components,
      warnings: finalRes.warnings.concat(multiNetWarnC2 ? [multiNetWarnC2] : [], circuitsMalformedC2 ? [circuitsMalformedC2] : [], circuitsIgnoredWarnC2, hhWarnsM, completenessIssues.map(function (i) { return i.text; })), /* QA38: inapplicable circuits entries warn on the legacy path too */
      systemIssues: completenessIssues,
      blockingIssues: completenessIssues.filter(function (i) { return i.level === 'error'; }), /* QA45 (#5): structured blocking subset (both return paths) */
      totals: totalsOut, operatingPoint: operatingPoint, branchFlowsM3h: branchFlowsM3h,
      flowSignsByConnection: flowSignsForTopology(topo, items) };
  }

  function numOr(v, fallback) { return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback; } /* strict (QA12): unary + coerced ''/false/null to 0 and threw on Symbol; 0 is a valid stored K */

  var api = { parseDN: parseDN, polylineLength: polylineLength,
    computeConnections: computeConnections, computeSystem: computeSystem, detectTopology: detectTopology,
    /* QA38 (audit F8b): piped-circuit components for the app's Loop
     * picker — lets a fresh single-circuit drawing list "Loop 1"
     * before any override exists (legacy returns carry no summaries).
     * Order matches computeNetwork's component order (A51/D1). */
    circuitComponentsOf: function (items2, elements2) {
      var bg2 = buildNetworkGraph(items2 || [], elements2 || []);
      var ord2 = Object.create(null);
      (elements2 || []).forEach(function (el2, i2) { if (el2 && el2.uid != null && ord2[el2.uid] == null) ord2[el2.uid] = i2; });
      return bg2.components.map(function (nodes2) {
        var sorted2 = nodes2.slice().sort(function (a2, b2) { return (ord2[a2] != null ? ord2[a2] : 1e9) - (ord2[b2] != null ? ord2[b2] : 1e9); });
        var inSet2 = Object.create(null);
        sorted2.forEach(function (n2) { inSet2[n2] = true; });
        return { nodes: sorted2, branchCount: bg2.graph.edges.filter(function (e2) { return inSet2[e2.from] && inSet2[e2.to]; }).length };
      });
    },
    buildNetworkGraph: buildNetworkGraph, computeNetwork: computeNetwork,
    velocityByConnection: velocityByConnection, bendWeight: bendWeight,
    DEFAULT_DIAMETER_MM: DEFAULT_DIAMETER_MM, DEFAULT_SCALE_MM_PER_UNIT: DEFAULT_SCALE_MM_PER_UNIT };
  global.PID_SIM = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
