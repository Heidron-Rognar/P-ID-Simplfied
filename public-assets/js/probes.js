/* Stage P1 — attachable probes on pipe connections (readout only).
 * A probe sits at a fraction t (0..1 of the drawn route length) on a connection.
 * Pure: geometry + readout rows. Values come from the solver's per-pipe record
 * (velocity, flow, Re, Δp, nominal diameter) and from PID_FLUIDS.properties.
 * Honesty: pressure is the SYSTEM pressure input, not a local pressure (the
 * local pressure profile is Stage P2); temperature is the set fluid temperature
 * (no heat exchange is modelled along a pipe). Dual-export (repo convention). */
(function (global) {
  'use strict';

  var FLUIDS = global.PID_FLUIDS || (typeof require === 'function' ? require('./fluids.js') : null);

  function fmt(x, dp) {
    if (x === null || x === undefined || typeof x !== 'number' || !isFinite(x)) return '—';
    return x.toFixed(dp === undefined ? 0 : dp);
  }

  /* Cumulative arc length at each vertex of a polyline. */
  function cumulative(points) {
    var acc = [0];
    for (var i = 1; i < points.length; i++) {
      acc.push(acc[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
    }
    return acc;
  }

  /* Point at fraction t (clamped to [0,1]) of the polyline's length. */
  function pointAt(points, t) {
    if (!Array.isArray(points) || points.length === 0) return null;
    if (points.length === 1) return { x: points[0].x, y: points[0].y };
    var acc = cumulative(points), total = acc[acc.length - 1];
    if (!(total > 0)) return { x: points[0].x, y: points[0].y };
    var target = Math.min(1, Math.max(0, t)) * total;
    for (var i = 1; i < points.length; i++) {
      if (target <= acc[i] || i === points.length - 1) {
        var seg = acc[i] - acc[i - 1];
        var u = seg > 0 ? (target - acc[i - 1]) / seg : 0;
        return { x: points[i - 1].x + u * (points[i].x - points[i - 1].x), y: points[i - 1].y + u * (points[i].y - points[i - 1].y) };
      }
    }
    return null;
  }

  /* Nearest point on the polyline to w: returns {t, x, y, dist}. */
  function nearest(points, w) {
    if (!Array.isArray(points) || points.length === 0) return null;
    var acc = cumulative(points), total = acc[acc.length - 1];
    var best = null;
    for (var i = 1; i < points.length; i++) {
      var a = points[i - 1], b = points[i];
      var dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
      var u = len2 > 0 ? ((w.x - a.x) * dx + (w.y - a.y) * dy) / len2 : 0;
      u = Math.min(1, Math.max(0, u));
      var px = a.x + u * dx, py = a.y + u * dy, d = Math.hypot(w.x - px, w.y - py);
      if (best === null || d < best.dist) {
        var arc = acc[i - 1] + u * Math.hypot(dx, dy);
        best = { t: total > 0 ? arc / total : 0, x: px, y: py, dist: d };
      }
    }
    return best;
  }

  /* Readout rows for one probe. ctx = {
   *   pipe:        solver per-pipe record {velocityMps, flowM3h, reynolds, pressureDropPa, diameterMm} or null,
   *   fluidId, concentration (volume fraction, glycol only), temperatureC, pressureKpa } */
  function readout(ctx) {
    var rows = [];
    var p = ctx && ctx.pipe;
    if (!p) return { refusal: 'Probe is not on a computed pipe (skipped, unsolved, or Live sim is off).', rows: [] };
    rows.push({ label: 'Velocity', value: fmt(p.velocityMps, 3), unit: 'm/s' });
    rows.push({ label: 'Flow', value: fmt(p.flowM3h, 2), unit: 'm³/h' });
    rows.push({ label: 'Reynolds number', value: fmt(p.reynolds, 0), unit: '' });
    rows.push({ label: 'Nominal diameter (solver basis)', value: fmt(p.diameterMm, 0), unit: 'mm' });
    rows.push({ label: 'Temperature', value: fmt(ctx.temperatureC, 1), unit: '°C',
      note: 'set fluid temperature; no heat exchange modelled along the pipe' });
    rows.push({ label: 'Pressure', value: fmt(ctx.pressureKpa, 3), unit: 'kPa',
      note: 'system pressure input, not a local pressure (local profile is Stage P2)' });
    var props = null, propRefusal = null;
    if (FLUIDS && FLUIDS.properties && ctx.fluidId) {
      var st = { temperatureC: ctx.temperatureC, pressurePa: ctx.pressureKpa * 1000 };
      if (ctx.concentration !== undefined && ctx.concentration !== null) st.concentration = ctx.concentration;
      props = FLUIDS.properties(ctx.fluidId, st);
      if (!props || !props.ok) propRefusal = (props && props.error) || 'Fluid properties unavailable.';
    }
    if (props && props.ok) {
      rows.push({ label: 'Density', value: fmt(props.densityKgM3, 1), unit: 'kg/m³' });
      rows.push({ label: 'Dynamic viscosity', value: props.dynamicViscosityPaS === undefined ? '—' : (props.dynamicViscosityPaS * 1000).toFixed(3), unit: 'mPa·s' });
      rows.push({ label: 'Specific heat', value: fmt(props.cpJkgK, 0), unit: 'J/(kg·K)' });
    }
    return { refusal: propRefusal ? 'Fluid properties: ' + propRefusal : null, rows: rows };
  }

  var api = { cumulative: cumulative, pointAt: pointAt, nearest: nearest, readout: readout, fmt: fmt };
  global.PID_PROBES = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
