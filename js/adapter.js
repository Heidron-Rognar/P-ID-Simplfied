/* Drawing adapter — Phase 4 slice 1 (PID_ADAPTER).
 *
 * Owns the ONE property registry (+ scheduler) for the current
 * drawing and keeps it in sync with the editor model. The canvas
 * and sim contain no dependency-engine logic; they talk to this
 * adapter (slice 1: port-property registration + lifecycle only —
 * inspector edits syncing through registry write paths and sim
 * reads land in later slices; see Assumptions A44).
 *
 * Property id scheme (B0-7, defined here):
 *   element:  el:<enc(uid)>
 *   port:     port:<enc(uid)>:<enc(portId)>
 *   scenario: scenario:<enc(name)>          (B0-5; reserved now,
 *                                            sim-bar registration is a
 *                                            later slice — until then the
 *                                            adapter would supply scenario
 *                                            inputs per run, never persist
 *                                            them in drawing JSON)
 * <enc> is encodeURIComponent, so uids/port ids containing ':' or
 * other separators cannot collide across namespaces, and parse is
 * the exact inverse. Ids are drawing-scoped: element uids repeat
 * across drawings (B0-6), which is why loadDrawing() CLEARS the
 * registry before registering the new drawing — never "mark the
 * previous drawing's values stale", they would resurrect under
 * recycled ids.
 *
 * Port properties (slice 1): one 'input' property per element port,
 * dataType 'any' (a port's quantity — temperature, flow, pressure —
 * is a Phase 5 module contract, not decided here), named by label
 * and carrying role/owner metadata. Chiller presets follow the
 * Research §5/§11 convention: `in` = CHWR (return), `out` = CHWS
 * (supply). Refresh is diff-based: properties whose meta is
 * unchanged keep their values across edits and undo/redo snapshot
 * restores (restore replaces the model; the registry resyncs to
 * the restored model, it does not replay edits).
 *
 * Pure and DOM-free (window.PID_ADAPTER / module.exports). The
 * editor is duck-typed: { elements, portsFor(el) }.
 */
(function (global) {
  'use strict';

  var DEPSMOD = null;
  function depsApi() {
    if (global.PID_DEPS) return global.PID_DEPS;
    if (!DEPSMOD && typeof module !== 'undefined' && module.exports) {
      try { DEPSMOD = require('./deps.js'); } catch (e) { DEPSMOD = null; }
    }
    return DEPSMOD;
  }
  var SCHEDMOD = null;
  function schedulerApi() {
    if (global.PID_SCHEDULER) return global.PID_SCHEDULER;
    if (!SCHEDMOD && typeof module !== 'undefined' && module.exports) {
      try { SCHEDMOD = require('./scheduler.js'); } catch (e) { SCHEDMOD = null; }
    }
    return SCHEDMOD;
  }

  function encSeg(v) {
    if (typeof v !== 'string' || !v) return null;
    try { return encodeURIComponent(v); } catch (e) {
      /* Lone surrogates (reachable via JSON "\ud800" in a loaded uid)
       * make encodeURIComponent throw URIError (He-1 audit H3).
       * Fall back to %uXXXX per code unit — exact inverse in decSeg. */
      var out = '';
      for (var i = 0; i < v.length; i++) {
        var ch = v.charAt(i);
        if (/[A-Za-z0-9\-._~]/.test(ch)) out += ch;
        else out += '%u' + ('0000' + v.charCodeAt(i).toString(16).toUpperCase()).slice(-4);
      }
      return out;
    }
  }
  function decSeg(v) {
    try { var d = decodeURIComponent(v); return d ? d : null; } catch (e) {
      if (v.indexOf('%u') < 0 && v.indexOf('%U') < 0) return null;
      var out = '', i = 0;
      while (i < v.length) {
        if (v.charAt(i) === '%') {
          if (v.charAt(i + 1) !== 'u' && v.charAt(i + 1) !== 'U') return null;
          var hex = v.slice(i + 2, i + 6);
          if (!/^[0-9A-Fa-f]{4}$/.test(hex)) return null;
          out += String.fromCharCode(parseInt(hex, 16));
          i += 6;
        } else { out += v.charAt(i); i++; }
      }
      return out ? out : null;
    }
  }
  function namespacedId(prefix, segments) {
    var out = prefix;
    for (var i = 0; i < segments.length; i++) {
      var e = encSeg(segments[i]);
      if (e === null) return null;
      out += ':' + e;
    }
    return out;
  }
  function parseNamespaced(id, prefix, count) {
    if (typeof id !== 'string') return null;
    var parts = id.split(':');
    if (parts.length !== count + 1 || parts[0] !== prefix) return null;
    var segs = [];
    for (var i = 1; i < parts.length; i++) {
      var d = decSeg(parts[i]);
      if (d === null) return null;
      /* Canonical form only (He-Lite nit): 'port:%u0041:x' decodes to
       * uid 'A' but is not an id encSeg would ever produce — junk
       * hand-written ids parse to null, generated ids always pass. */
      if (encSeg(d) !== parts[i]) return null;
      segs.push(d);
    }
    return segs;
  }

  function elementPropertyId(uid) { return namespacedId('el', [uid]); }
  function portPropertyId(uid, portId) { return namespacedId('port', [uid, portId]); }
  function scenarioPropertyId(name) { return namespacedId('scenario', [name]); }
  function parseElementPropertyId(id) {
    var s = parseNamespaced(id, 'el', 1);
    return s ? { uid: s[0] } : null;
  }
  function parsePortPropertyId(id) {
    var s = parseNamespaced(id, 'port', 2);
    return s ? { uid: s[0], portId: s[1] } : null;
  }
  function parseScenarioPropertyId(id) {
    var s = parseNamespaced(id, 'scenario', 1);
    return s ? { name: s[0] } : null;
  }

  /* Port role/label conventions (Research §5/§11). Generic names map
   * to a role; the chiller evaporator-side ports carry the CHWS/CHWR
   * labels (out = supply leaving the evaporator, in = return). */
  /* Null-prototype tables (He-Lite finding 1): with plain object
   * literals, port ids like 'constructor'/'toString' resolve through
   * Object.prototype and produce function-code roles/labels. */
  var PORT_ROLES = Object.assign(Object.create(null), {
    suction: 'suction', discharge: 'discharge', supply: 'supply', return: 'return',
    inlet: 'inlet', outlet: 'outlet', in: 'inlet', out: 'outlet'
  });
  var CHILLER_PORT_PRESETS = Object.assign(Object.create(null), {
    in: { label: 'CHWR', role: 'return' },
    out: { label: 'CHWS', role: 'supply' }
  });
  function portRole(portId) { return PORT_ROLES[portId] || 'port'; }
  function portLabel(symbolId, portId) {
    if (symbolId === 'chiller' && CHILLER_PORT_PRESETS[portId]) {
      var p = CHILLER_PORT_PRESETS[portId];
      return { label: p.label, role: p.role };
    }
    return { label: portId, role: portRole(portId) };
  }

  function safeString(v) { try { return typeof v === 'string' ? v : ''; } catch (e) { return ''; } }

  function createAdapter(opts) {
    opts = opts || {};
    var deps = opts.deps || depsApi();
    var registry = null, scheduler = null, usable = false;
    try {
      if (deps && typeof deps.createRegistry === 'function') {
        registry = deps.createRegistry();
        usable = !!registry;
      }
    } catch (e) { registry = null; usable = false; }
    if (usable) {
      try {
        var schApi = opts.scheduler || schedulerApi();
        if (schApi && typeof schApi.createScheduler === 'function') {
          scheduler = schApi.createScheduler(registry);
        }
      } catch (e) { scheduler = null; } /* registry sync still works without a scheduler */
    }

    var attachedEditor = null;
    var lastSignature = null;
    var lastDrawingId = null;

    /* Editor drawing-generation id ('drawing-N', Phase 4 A44
     * addendum): changes on loadJSON/clearAll and is carried by
     * undo snapshots, so refresh() can tell "same drawing edited"
     * from "a different drawing restored" even when port ids and
     * meta are identical — the latter must CLEAR, or values set
     * under drawing B leak into drawing A through the undo stack
     * (He-Lite finding 2). Editors without the field (tests, old
     * shells) simply never trigger the clear path. */
    function editorDrawingId(ed) {
      try {
        var v = ed ? ed.drawingId : null;
        return (typeof v === 'string' && v) ? v : null;
      } catch (e) { return null; }
    }

    function fail(error) { return { ok: false, error: error }; }

    /* Hostile arrays (throwing index getters / length) degrade to
     * per-index nulls instead of aborting the whole sync (He-1 H6/H7). */
    function safeList(arr) {
      var out = [];
      if (!Array.isArray(arr)) return out;
      var len = 0;
      try { len = arr.length; } catch (e) { return out; }
      if (typeof len !== 'number' || !Number.isFinite(len) || len < 0) return out;
      if (len > 100000) len = 100000;
      for (var i = 0; i < len; i++) {
        try { out.push(arr[i]); } catch (e) { out.push(null); }
      }
      return out;
    }

    /* Desired port properties for a drawing's elements. Junk entries
     * (non-objects, missing/duplicate uids, throwing getters, ports
     * without string ids) are skipped with reasons, never thrown.
     * Per-element atomicity (He-1 audit H1/H2/H7): a hostile element
     * (throwing symbolId getter, throwing portsFor, hostile ports
     * array) is skipped whole with a reason — it can no longer abort
     * the sync or leave half its ports registered. */
    function desiredPorts(elements, portsFor) {
      var defs = Object.create(null), skipped = [];
      var seenUid = Object.create(null);
      safeList(elements).forEach(function (el, idx) {
        var uid = null;
        var tempDefs = [];
        var tempIds = Object.create(null);
        try {
          uid = el && typeof el === 'object' ? el.uid : null;
          if (typeof uid !== 'string' || !uid) {
            skipped.push({ reason: 'element ' + idx + ' has no string uid' });
            return;
          }
          if (seenUid[uid]) {
            skipped.push({ uid: uid, reason: 'duplicate element uid "' + uid + '"' });
            return;
          }
          seenUid[uid] = true;
          var symbolId = safeString(el.symbolId);
          var rawPorts = typeof portsFor === 'function' ? portsFor(el) : el.ports;
          if (rawPorts == null) rawPorts = [];
          else if (!Array.isArray(rawPorts)) {
            skipped.push({ uid: uid, reason: 'element "' + uid + '" ports are not an array' });
            rawPorts = [];
          }
          safeList(rawPorts).forEach(function (port) {
            var pid = null;
            try { pid = port && typeof port === 'object' ? port.id : null; } catch (e) { pid = null; }
            if (typeof pid !== 'string' || !pid) {
              skipped.push({ uid: uid, reason: 'element "' + uid + '" has a port without a string id' });
              return;
            }
            var id = portPropertyId(uid, pid);
            if (!id) {
              skipped.push({ uid: uid, portId: pid, reason: 'port id could not be encoded' });
              return;
            }
            if (tempIds[id] || defs[id]) {
              skipped.push({ uid: uid, portId: pid, reason: 'duplicate port id "' + pid + '" on element "' + uid + '"' });
              return;
            }
            tempIds[id] = true;
            var meta = portLabel(symbolId, pid);
            tempDefs.push({
              id: id, uid: uid, portId: pid, symbolId: symbolId,
              name: meta.label, role: meta.role,
              description: 'Port ' + pid + ' of ' + uid + (symbolId ? ' (' + symbolId + ')' : '') + ' — role: ' + meta.role,
              ownerId: uid
            });
          });
        } catch (e) {
          skipped.push({ uid: uid, reason: 'element ' + (uid ? '"' + uid + '"' : idx) +
            ' could not be read (' + (e && e.message ? e.message : e) + '); skipped whole' });
          return;
        }
        tempDefs.forEach(function (d) { defs[d.id] = d; });
      });
      var signature = JSON.stringify(Object.keys(defs).sort().map(function (id) {
        var d = defs[id];
        return [d.id, d.name, d.description, d.ownerId];
      }));
      return { defs: defs, skipped: skipped, signature: signature };
    }

    function portsForOf(drawing, portsFor) {
      if (typeof portsFor === 'function') return portsFor;
      if (drawing && typeof drawing.portsFor === 'function') {
        var src = drawing;
        return function (el) { return src.portsFor(el); }; /* method call: keeps `this` */
      }
      return null;
    }

    function applyDefs(desired, clearFirst, skipped) {
      var failures = 0;
      if (clearFirst) registry.clear();
      /* Unregister adapter-owned (port:) properties no longer desired.
       * Other namespaces (future scenario/element props) are not
       * touched by refresh; loadDrawing's clear() already reset all. */
      registry.listProperties().forEach(function (rec) {
        if (parsePortPropertyId(rec.id) && !desired.defs[rec.id]) {
          registry.unregisterProperty(rec.id);
        }
      });
      Object.keys(desired.defs).forEach(function (id) {
        var def = desired.defs[id];
        var existing = registry.getProperty(id);
        if (existing && (existing.name !== def.name || existing.description !== def.description ||
            existing.ownerId !== def.ownerId)) {
          registry.unregisterProperty(id);
          existing = null;
        }
        if (!existing) {
          var r = registry.registerProperty({
            id: id, name: def.name, description: def.description, ownerId: def.ownerId,
            classification: 'input', dataType: 'any'
          });
          if (!r.ok) { failures++; skipped.push({ uid: def.uid, portId: def.portId, reason: r.error }); }
        }
      });
      return failures;
    }

    /* The signature caches DESIRED state; verify it against ACTUAL
     * registry state before trusting the unchanged fast-path, so an
     * externally unregistered property (or a partially-applied
     * earlier sync) is repaired by the next refresh (He-1 H5/H8). */
    function signatureMatchesRegistry(desired) {
      var current = registry.listProperties()
        .filter(function (rec) { return !!parsePortPropertyId(rec.id); })
        .map(function (rec) { return rec.id; }).sort();
      var want = Object.keys(desired.defs).sort();
      return JSON.stringify(current) === JSON.stringify(want);
    }

    /* New drawing lifecycle (B0-6): clear EVERYTHING first, then
     * register this drawing's port properties. Call after every
     * loadJSON / new-sheet path in the shell. */
    function loadDrawing(drawing, portsFor) {
      if (!usable) return fail('adapter has no usable registry');
      try {
        var desired = desiredPorts(drawing && drawing.elements, portsForOf(drawing, portsFor));
        var skipped = desired.skipped.slice();
        var failures = applyDefs(desired, true, skipped);
        /* Only a fully-applied sync may claim the signature (He-1
         * H5/H8): after a partial failure the signature must not
         * suppress the next refresh's repair pass. */
        lastSignature = failures ? null : desired.signature;
        lastDrawingId = editorDrawingId(drawing);
        return { ok: true, cleared: true, registered: Object.keys(desired.defs),
          skipped: skipped };
      } catch (e) {
        lastSignature = null;
        lastDrawingId = null;
        return fail('adapter loadDrawing failed: ' + (e && e.message ? e.message : e));
      }
    }

    /* Same-drawing resync (edits, undo/redo snapshot restores):
     * diff-based and signature-guarded: the desired set and its
     * sorted signature are recomputed on every refresh, so a drag
     * burst costs O(ports) work per onChange (measured ~4.5 ms at
     * 1,000 elements, He-Lite) but produces zero registry churn
     * when topology is unchanged. */
    function refresh() {
      if (!usable) return fail('adapter has no usable registry');
      if (!attachedEditor) return fail('adapter is not attached to an editor');
      /* Runs inside the editor's onChange chain — must never throw
       * into an editor mutation (QA-hardening rule for shell hooks). */
      try {
        var did = editorDrawingId(attachedEditor);
        if (did && lastDrawingId && did !== lastDrawingId) {
          /* Drawing identity changed under us (load or undo/redo
           * across a load): clear-then-register, never diff. */
          return loadDrawing(attachedEditor);
        }
        if (did && !lastDrawingId) lastDrawingId = did;
        var desired = desiredPorts(attachedEditor.elements, portsForOf(attachedEditor, null));
        if (desired.signature === lastSignature && signatureMatchesRegistry(desired)) {
          return { ok: true, unchanged: true, registered: Object.keys(desired.defs), skipped: desired.skipped };
        }
        var skipped = desired.skipped.slice();
        var failures = applyDefs(desired, false, skipped);
        lastSignature = failures ? null : desired.signature;
        if (did) lastDrawingId = did;
        return { ok: true, unchanged: false, registered: Object.keys(desired.defs), skipped: skipped };
      } catch (e) {
        lastSignature = null;
        lastDrawingId = null;
        return fail('adapter refresh failed: ' + (e && e.message ? e.message : e));
      }
    }

    function attach(editor) {
      if (!editor || typeof editor !== 'object') return fail('attach needs an editor-like object');
      attachedEditor = editor;
      return loadDrawing(editor);
    }
    function detach() { attachedEditor = null; lastSignature = null; lastDrawingId = null; }

    function portProperties() {
      if (!usable) return [];
      return registry.listProperties().filter(function (rec) { return !!parsePortPropertyId(rec.id); });
    }
    function getPortProperty(uid, portId) {
      if (!usable) return null;
      var id = portPropertyId(uid, portId);
      return id ? registry.getProperty(id) : null;
    }

    return {
      usable: usable,
      registry: registry,
      scheduler: scheduler,
      loadDrawing: loadDrawing,
      refresh: refresh,
      attach: attach,
      detach: detach,
      portProperties: portProperties,
      getPortProperty: getPortProperty
    };
  }

  var api = {
    createAdapter: createAdapter,
    elementPropertyId: elementPropertyId,
    portPropertyId: portPropertyId,
    scenarioPropertyId: scenarioPropertyId,
    parseElementPropertyId: parseElementPropertyId,
    parsePortPropertyId: parsePortPropertyId,
    parseScenarioPropertyId: parseScenarioPropertyId,
    portRole: portRole,
    portLabel: portLabel
  };
  global.PID_ADAPTER = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
