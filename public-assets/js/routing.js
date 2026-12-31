/* Orthogonal (Manhattan) pipe routing for P&ID connections.
 * routePoints(start, end, startDir, endDir) -> [{x,y}, ...]
 * Ports stub out a short distance along their outward normal, then the
 * two stubs are joined with a single elbow (mid-point routing).
 */
(function (global) {
  'use strict';

  var DIRS = { N: { x: 0, y: -1 }, E: { x: 1, y: 0 }, S: { x: 0, y: 1 }, W: { x: -1, y: 0 } };
  var STUB = 24;

  function dirVec(dir) { return DIRS[dir] || DIRS.E; }

  function rotateDir(dir, rot) {
    var order = ['N', 'E', 'S', 'W'];
    var i = order.indexOf(dir);
    if (i < 0) return dir;
    /* Manhattan routing only knows quarter-turns: snap any other
     * angle to the nearest one instead of returning undefined. */
    var steps = Number.isFinite(+rot) ? Math.round(+rot / 90) : 0;
    return order[(i + ((steps % 4) + 4) % 4) % 4];
  }

  function rotatePoint(px, py, w, h, rot) {
    // Rotate point (px,py) inside a w×h box by rot degrees about its centre.
    var rotN; try { rotN = +rot; } catch (e) { rotN = NaN; }
    var cx = w / 2, cy = h / 2, dx = px - cx, dy = py - cy, r = Number.isFinite(rotN) ? ((Math.round(rotN / 90) * 90) % 360 + 360) % 360 : 0; /* quarter-turns only */
    if (r === 0) return { x: px, y: py };
    if (r === 90) return { x: cx - dy, y: cy + dx };
    if (r === 180) return { x: cx - dx, y: cy - dy };
    if (r === 270) return { x: cx + dy, y: cy - dx };
    return { x: px, y: py };
  }

  function portWorld(el, port) {
    var p = rotatePoint(port.x, port.y, el.w, el.h, el.rotation || 0);
    return { x: el.x + p.x, y: el.y + p.y, dir: rotateDir(port.dir, el.rotation || 0) };
  }

  function routePoints(start, end, startDir, endDir) {
    var sv = dirVec(startDir), ev = dirVec(endDir);
    var sStub = { x: start.x + sv.x * STUB, y: start.y + sv.y * STUB };
    var eStub = { x: end.x + ev.x * STUB, y: end.y + ev.y * STUB };
    var pts = [{ x: start.x, y: start.y }, sStub];

    if (Math.abs(sStub.x - eStub.x) < 0.5 || Math.abs(sStub.y - eStub.y) < 0.5) {
      pts.push(eStub);
    } else {
      // Prefer a vertical segment first when the start port is vertical,
      // otherwise horizontal first — keeps elbows tidy in both cases.
      var mid;
      if (sv.y !== 0) mid = { x: sStub.x, y: eStub.y };
      else mid = { x: eStub.x, y: sStub.y };
      pts.push(mid, eStub);
    }
    pts.push({ x: end.x, y: end.y });
    return simplify(pts);
  }

  function simplify(pts) {
    var out = [];
    pts.forEach(function (p) {
      var last = out[out.length - 1];
      if (!last || Math.abs(last.x - p.x) > 0.5 || Math.abs(last.y - p.y) > 0.5) out.push(p);
    });
    // Remove collinear middle points
    var clean = [];
    for (var i = 0; i < out.length; i++) {
      var prev = clean[clean.length - 1], next = out[i + 1];
      if (prev && next && ((prev.x === out[i].x && out[i].x === next.x) || (prev.y === out[i].y && out[i].y === next.y))) continue;
      clean.push(out[i]);
    }
    return clean;
  }

  function routePointsAtAngle(start, end, startDir, endDir, angle, offset, shiftX, shiftY) {
    function sn(v) { try { return +v; } catch (e) { return NaN; } } /* +Symbol degrades, never crashes */
    var sv = dirVec(startDir), ev = dirVec(endDir);
    var sStub = { x: start.x + sv.x * STUB, y: start.y + sv.y * STUB };
    var eStub = { x: end.x + ev.x * STUB, y: end.y + ev.y * STUB };
    var degrees = Number.isFinite(sn(angle)) ? Math.max(0, Math.min(90, sn(angle))) : 90;
    var theta = degrees * Math.PI / 180;
    var vx = Math.cos(theta), vy = Math.sin(theta), nx = -vy, ny = vx;
    var qs = sStub.x * nx + sStub.y * ny, qe = eStub.x * nx + eStub.y * ny;
    var lane = (qs + qe) / 2 + (sn(offset) || 0);
    var us = sStub.x * vx + sStub.y * vy, ue = eStub.x * vx + eStub.y * vy;
    var sx = sn(shiftX) || 0, sy = sn(shiftY) || 0;
    /* Fold-back guard (CAN-04): the stub->lane turn must not reverse
     * (>90deg). When the lane lies 'behind' a stub direction, slide
     * that junction forward along the lane just enough to make the
     * turn <= 90deg, clamped so the lane segment never inverts.
     * Shifts are excluded so routeShift translation stays exact. */
    var au = us, bu = ue;
    var svDotV = sv.x * vx + sv.y * vy;
    if (svDotV > 0.05) {
      var startDelta = -(lane - qs) * (sv.x * nx + sv.y * ny) / svDotV;
      if (startDelta > 0) au = us + Math.min(startDelta, Math.max(0, ue - us));
    }
    var wv = { x: -ev.x, y: -ev.y };
    var vDotW = vx * wv.x + vy * wv.y;
    if (vDotW > 0.05) {
      var buMax = ((eStub.x - lane * nx) * wv.x + (eStub.y - lane * ny) * wv.y) / vDotW;
      bu = Math.max(au, Math.min(ue, buMax));
    }
    var a = { x: au * vx + lane * nx + sx, y: au * vy + lane * ny + sy };
    var b = { x: bu * vx + lane * nx + sx, y: bu * vy + lane * ny + sy };
    return simplify([{ x: start.x, y: start.y }, sStub, a, b, eStub, { x: end.x, y: end.y }]);
  }

  function pointsToPath(pts) {
    if (!pts.length) return '';
    return 'M' + pts.map(function (p) { return p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' L');
  }

  var api = { DIRS: DIRS, rotateDir: rotateDir, rotatePoint: rotatePoint, portWorld: portWorld,
    routePoints: routePoints, routePointsAtAngle: routePointsAtAngle, pointsToPath: pointsToPath };
  global.PID_ROUTING = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
