/* Drawing adapter — Phase 4 slices 1–3 + QA hardening (PID_ADAPTER).
 * (Slice 4's display toggle lives shell-side in js/app.js.)
 *
 * Owns the ONE property registry (+ scheduler) for the current
 * drawing and keeps it in sync with the editor model. The canvas
 * and sim contain no dependency-engine logic; they talk to this
 * adapter (slice 1: port-property registration + lifecycle;
 * slice 2: element field properties + inspector write-through +
 * scenario registration — see Assumptions A44/A45; slice 3: the
 * sim reads scenario params through the registry).
 *
 * Property id scheme (B0-7, defined here):
 *   element:  el:<enc(uid)>
 *   element field: el:<enc(uid)>:<enc(fieldKey)>   (slice 2)
 *   port:     port:<enc(uid)>:<enc(portId)>
 *   scenario: scenario:<enc(name)>          (B0-5; app-level sim
 *                                            inputs, slice 2. They
 *                                            survive drawing loads —
 *                                            only drawing-scoped
 *                                            properties clear)
 * <enc> is encodeURIComponent, so uids/port ids containing ':' or
 * other separators cannot collide across namespaces, and parse is
 * the exact inverse. Ids are drawing-scoped: element uids repeat
 * across drawings (B0-6), which is why loadDrawing() CLEARS the
 * registry before registering the new drawing — never "mark the
 * previous drawing's values stale", they would resurrect under
 * recycled ids.
 *
 * Element field properties (slice 2, A45): one 'input' property per
 * numeric engineering field of each element's resolved equipment
 * type (descriptors supplied by the shell's fieldsFor callback,
 * range-filtered through PID_EQUIPMENT.valuesFor), seeded with the
 * type default and the stored el.eng override when one exists.
 * Provenance = 'user' when a stored override differs from the
 * default, else 'default'. Inspector edits write through
 * setFieldValue() (el.eng + registry, one undo checkpoint); undo
 * restores values because refresh re-syncs fields from el.eng —
 * unlike ports, whose values still re-register empty (A44 residual).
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
  function elementFieldPropertyId(uid, fieldKey) { return namespacedId('el', [uid, fieldKey]); }
  function parseElementFieldPropertyId(id) {
    var s = parseNamespaced(id, 'el', 2);
    return s ? { uid: s[0], fieldKey: s[1] } : null;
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
    /* Hostile opts (throwing Proxies/getters) degrade to defaults —
     * option reads must never throw out of the constructor (S2-02). */
    function optGet(key) {
      try { return opts ? opts[key] : undefined; } catch (e) { return undefined; }
    }
    var deps = null;
    try { deps = optGet('deps') || depsApi(); } catch (e) { deps = null; }
    var registry = null, scheduler = null, usable = false;
    try {
      if (deps && typeof deps.createRegistry === 'function') {
        registry = deps.createRegistry();
        usable = !!registry;
      }
    } catch (e) { registry = null; usable = false; }
    if (usable) {
      try {
        var schApi = optGet('scheduler') || schedulerApi();
        if (schApi && typeof schApi.createScheduler === 'function') {
          scheduler = schApi.createScheduler(registry);
        }
      } catch (e) { scheduler = null; } /* registry sync still works without a scheduler */
    }

    var optsFieldsFor = typeof optGet('fieldsFor') === 'function' ? optGet('fieldsFor') : null;
    /* Scenario state (B0-5, slice 2): name -> {label, unit, dataType,
     * value}. App-level (sim-bar) — deliberately NOT cleared by
     * loadDrawing; loadDrawing re-registers these after its clear().
     * Never persisted into drawing JSON. */
    var scenarioState = Object.create(null);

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

    function fail(error, code) {
      return code ? { ok: false, error: error, code: code } : { ok: false, error: error };
    }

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

    /* Engine-known unit or null: field units the engine's unit
     * registry does not know ('vol%', exotic units) register
     * unit-less instead of failing registration; the declared unit
     * stays visible in the description. */
    function knownUnit(unit) {
      if (typeof unit !== 'string' || !unit) return null;
      try {
        var units = deps && deps.UNITS;
        if (units && Object.prototype.hasOwnProperty.call(units, unit)) return unit;
      } catch (e) { /* fall through */ }
      return null;
    }

    /* S3-13/S3-14 validators: only registry-legal values pass;
     * anything else reads as "unspecified" (inherit/default). */
    function validScenarioUnitKind(unitKind) {
      return (unitKind === 'absolute' || unitKind === 'delta') ? unitKind : null;
    }
    function validScenarioClassification(classification) {
      return (classification === 'input' || classification === 'derived' ||
              classification === 'reference' || classification === 'constant') ? classification : null;
    }

    /* Desired port + field properties for a drawing's elements.
     * Junk entries (non-objects, missing/duplicate uids, throwing
     * getters, ports without string ids) are skipped with reasons,
     * never thrown. Per-element atomicity (He-1 audit H1/H2/H7): a
     * hostile element (throwing symbolId getter, throwing portsFor,
     * hostile ports array) is skipped whole with a reason — it can
     * no longer abort the sync or leave half its ports registered.
     * Fields (slice 2) are collected in a separate pass after the
     * element's ports merge, so a throwing fieldsFor or a single
     * junk descriptor skips fields only, never ports (and a hostile
     * element skips fields without fieldsFor ever being called). */
    function desiredModel(elements, portsFor, fieldsFor) {
      var portDefs = Object.create(null), fieldDefs = Object.create(null), skipped = [];
      var seenUid = Object.create(null);
      safeList(elements).forEach(function (el, idx) {
        var uid = null;
        var symbolId = '';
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
          symbolId = safeString(el.symbolId);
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
            if (tempIds[id] || portDefs[id]) {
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
        tempDefs.forEach(function (d) { portDefs[d.id] = d; });
        if (typeof fieldsFor === 'function' && uid) {
          collectFields(el, uid, symbolId, fieldsFor, fieldDefs, skipped);
        }
      });
      var portRows = Object.keys(portDefs).sort().map(function (id) {
        var d = portDefs[id];
        return [d.id, d.name, d.description, d.ownerId];
      });
      var fieldRows = Object.keys(fieldDefs).sort().map(function (id) {
        var d = fieldDefs[id];
        /* Values ride along (slice 2): an eng-field edit — or an
         * undo restoring one — changes topology not at all, but
         * refresh must still re-sync the registry value. The
         * unchanged fast-path may only fire when effective inputs
         * are unchanged too. */
        /* d.value AND d.defaultValue ride along unconditionally
         * (PR39-04): encoding only the effective value hid
         * defaultValue-only changes while an override was active. */
        return [d.id, d.name, d.description, d.ownerId, d.registerUnit || '',
          JSON.stringify(d.constraints || null),
          d.value, d.defaultValue, d.hasOverride ? 1 : 0];
      });
      var signature = JSON.stringify({ p: portRows, f: fieldRows });
      return { portDefs: portDefs, fieldDefs: fieldDefs, skipped: skipped, signature: signature };
    }

    /* Field descriptors come from the shell's fieldsFor(el) callback:
     * [{key, label, unit, value (effective), defaultValue, hasOverride}].
     * The adapter validates defensively — junk descriptors skip with
     * reasons, never throw, never block the element's ports. */
    /* Descriptor range [lo, hi] (either bound may be infinite) maps
     * to engine constraints {gte, lte} with infinite bounds omitted
     * (the engine requires finite bounds). Junk ranges degrade to
     * no constraints — the field still registers and range policing
     * stays with the shell's valuesFor filtering keyed by field. */
    function constraintsFromRange(range) {
      try {
        if (!Array.isArray(range) || range.length !== 2) return null;
        var lo = range[0], hi = range[1];
        if (typeof lo !== 'number' || typeof hi !== 'number') return null;
        if (Number.isNaN(lo) || Number.isNaN(hi) || lo > hi) return null;
        var cons = {};
        if (Number.isFinite(lo)) cons.gte = lo;
        if (Number.isFinite(hi)) cons.lte = hi;
        return Object.keys(cons).length ? cons : null;
      } catch (e) { return null; }
    }

    function collectFields(el, uid, symbolId, fieldsFor, fieldDefs, skipped) {
      var rawFields;
      try { rawFields = fieldsFor(el); } catch (e) {
        skipped.push({ uid: uid, reason: 'element "' + uid + '" fields could not be read (' +
          (e && e.message ? e.message : e) + '); fields skipped' });
        return;
      }
      if (rawFields == null) return;
      if (!Array.isArray(rawFields)) {
        skipped.push({ uid: uid, reason: 'element "' + uid + '" fields are not an array; fields skipped' });
        return;
      }
      safeList(rawFields).forEach(function (fd) {
        var key = null;
        try {
          if (!fd || typeof fd !== 'object') {
            skipped.push({ uid: uid, reason: 'element "' + uid + '" has a non-object field descriptor' });
            return;
          }
          key = fd.key;
          if (typeof key !== 'string' || !key) {
            skipped.push({ uid: uid, reason: 'element "' + uid + '" has a field without a string key' });
            return;
          }
          var value = fd.value;
          var dflt = fd.defaultValue;
          if (typeof value !== 'number' || !Number.isFinite(value) ||
              typeof dflt !== 'number' || !Number.isFinite(dflt)) {
            skipped.push({ uid: uid, fieldKey: key, reason: 'field "' + key + '" of "' + uid +
              '" has no finite effective/default value; skipped' });
            return;
          }
          var id = elementFieldPropertyId(uid, key);
          if (!id) {
            skipped.push({ uid: uid, fieldKey: key, reason: 'field id could not be encoded' });
            return;
          }
          if (fieldDefs[id]) {
            skipped.push({ uid: uid, fieldKey: key, reason: 'duplicate field key "' + key + '" on element "' + uid + '"' });
            return;
          }
          var label = (typeof fd.label === 'string' && fd.label) ? fd.label : key;
          var unit = (typeof fd.unit === 'string' && fd.unit) ? fd.unit : '';
          var regUnit = knownUnit(unit);
          fieldDefs[id] = {
            id: id, uid: uid, fieldKey: key, symbolId: symbolId,
            name: label, unit: unit, registerUnit: regUnit,
            constraints: constraintsFromRange(fd.range),
            value: value, defaultValue: dflt, hasOverride: fd.hasOverride === true,
            description: 'Input ' + key + ' of ' + uid + (symbolId ? ' (' + symbolId + ')' : '') +
              ' — ' + label + (unit ? ' [' + unit + ']' : '') +
              (unit && !regUnit ? ' (unit not in engine registry)' : ''),
            ownerId: uid
          };
        } catch (e) {
          skipped.push({ uid: uid, fieldKey: key, reason: 'field ' + (key ? '"' + key + '"' : '(unreadable)') +
            ' of "' + uid + '" could not be read (' + (e && e.message ? e.message : e) + '); skipped' });
        }
      });
    }

    function fieldsForOf(fieldsFor) {
      if (typeof fieldsFor === 'function') return fieldsFor;
      return optsFieldsFor;
    }

    function portsForOf(drawing, portsFor) {
      if (typeof portsFor === 'function') return portsFor;
      if (drawing && typeof drawing.portsFor === 'function') {
        var src = drawing;
        return function (el) { return src.portsFor(el); }; /* method call: keeps `this` */
      }
      return null;
    }

    /* S3-01b/S3-08/S3-10: harvest live scenario records before a
     * clearFirst wipe, at full fidelity. Direct registry writes
     * (setValue, replaced unit/constraints, setStatus) bypass
     * scenarioState; copying only .value silently corrupts units
     * (10 L/s harvested under a stale m3/h state), drops
     * constraints, resurrects error/stale statuses as valid, and
     * loses defaultValue-only scenarios. So the live record wins
     * WHOLESALE: label/unit/dataType/value+hasValue/
     * defaultValue+hasDefault/constraints/status/statusReason.
     * A name with NO live record was directly unregistered —
     * the registry is authoritative, so its preserved state is
     * deleted rather than resurrected at the next load.
     * (statusReason rides along in state but cannot be restored
     * through the registry registration API, which has no reason
     * field — status itself is restored via def.status.) */
    function scenarioStateFromRecord(name, rec) {
      return {
        label: (typeof rec.name === 'string' && rec.name) ? rec.name : name,
        unit: rec.unit || null,
        dataType: rec.dataType || 'any',
        value: rec.hasValue ? rec.value : null,
        hasValue: !!rec.hasValue,
        defaultValue: rec.hasDefault ? rec.defaultValue : null,
        hasDefault: !!rec.hasDefault,
        constraints: cloneScenarioConstraints(rec.constraints),
        status: rec.status || null,
        statusReason: rec.statusReason || null,
        /* S3-13/S3-14: unitKind ('delta' temperature differences
         * must never flatten to 'absolute' — a silent +273.15 K
         * corruption) and classification ('constant'/'reference'
         * must not silently become mutable 'input') ride along
         * with every other wholesale field. */
        unitKind: rec.unitKind || null,
        classification: (typeof rec.classification === 'string' && rec.classification) ? rec.classification : null
      };
    }

    function harvestScenarioValues() {
      var names = Object.keys(scenarioState);
      try {
        registry.listProperties().forEach(function (rec) {
          if (!rec || typeof rec.id !== 'string') return;
          var parsed = parseScenarioPropertyId(rec.id);
          if (parsed && parsed.name && names.indexOf(parsed.name) < 0) names.push(parsed.name);
        });
      } catch (e) { /* hostile registry listing: preserved state stands */ }
      names.forEach(function (name) {
        var id = scenarioPropertyId(name);
        if (!id) return;
        var rec = null;
        try { rec = registry.getProperty(id); } catch (e) { rec = null; }
        if (!rec) {
          /* Direct unregister is authoritative deletion — the
           * registry is the source of truth, so a deliberately
           * unregistered scenario is NOT resurrected. The one
           * exception: state the adapter itself orphaned during a
           * failed re-registration (registerOneScenarioImpl
           * unregistered, the replacement refused, the restore
           * refused) — that state is recoverable at load by
           * design (PR39-03), not a policy deletion. */
          if (!(scenarioState[name] && scenarioState[name].orphaned)) delete scenarioState[name];
          return;
        }
        scenarioState[name] = scenarioStateFromRecord(name, rec);
      });
    }

    /* Scenario ids actually live in the registry right now —
     * loadDrawing must never claim a failed re-registration as
     * registered (S3-08 silent-failure reporting). */
    function liveScenarioIds() {
      var out = [];
      Object.keys(scenarioState).forEach(function (name) {
        var id = scenarioPropertyId(name);
        if (!id) return;
        var rec = null;
        try { rec = registry.getProperty(id); } catch (e) { rec = null; }
        if (rec) out.push(id);
      });
      return out;
    }

    function applyModel(desired, clearFirst, skipped) {
      var failures = 0;
      if (clearFirst) {
        harvestScenarioValues();
        /* QA39 (audit F5b): per-circuit scenario props (circuit.<i>.<key>, Stage C3) are drawing-scoped — purge them so a previous drawing's circuit registrations never re-register onto the new sheet. Drawing-global scenarios survive by design (B0-5, below). */
        Object.keys(scenarioState).forEach(function (nmPurge) { if (/^circuit\.\d+\./.test(nmPurge)) delete scenarioState[nmPurge]; });
        registry.clear();
        /* Scenario inputs are app-level (B0-5): re-register them
         * with their preserved values so a drawing load never
         * loses sim-bar state. Failures count like any other. */
        Object.keys(scenarioState).forEach(function (name) {
          if (!registerOneScenario(name)) {
            failures++;
            /* Honest reporting (S3-08): a failed re-registration is
             * named in skipped — never silently absent. The loss is
             * adapter-caused (this load's clear destroyed the live
             * record), so the state is marked orphaned: the next
             * harvest must not read it as a policy deletion and
             * discard it (PR39-03 recoverability). */
            if (scenarioState[name]) scenarioState[name].orphaned = true;
            skipped.push({ scenario: name, reason: 'scenario "' + name + '" could not be re-registered' });
          }
        });
      }
      /* Unregister adapter-owned drawing properties (port:/el-field:)
       * no longer desired. Scenario properties are never swept —
       * they are app state, not drawing state. */
      registry.listProperties().forEach(function (rec) {
        if (!rec || typeof rec.id !== 'string') return; /* hostile listing entry (S3-16) */
        if ((parsePortPropertyId(rec.id) && !desired.portDefs[rec.id]) ||
            (parseElementFieldPropertyId(rec.id) && !desired.fieldDefs[rec.id])) {
          registry.unregisterProperty(rec.id);
        }
      });
      Object.keys(desired.portDefs).forEach(function (id) {
        var def = desired.portDefs[id];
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
          if (!r || !r.ok) { failures++; skipped.push({ uid: def.uid, portId: def.portId, reason: r && r.error ? r.error : 'no result' }); }
        }
      });
      Object.keys(desired.fieldDefs).forEach(function (id) {
        var def = desired.fieldDefs[id];
        var existing = registry.getProperty(id);
        if (existing && (existing.name !== def.name || existing.description !== def.description ||
            existing.ownerId !== def.ownerId || (existing.unit || null) !== def.registerUnit ||
            (existing.hasDefault ? existing.defaultValue : null) !== def.defaultValue ||
            JSON.stringify(existing.constraints || null) !== JSON.stringify(def.constraints || null))) {
          registry.unregisterProperty(id);
          existing = null;
        }
        if (!existing) {
          var regDef = {
            id: id, name: def.name, description: def.description, ownerId: def.ownerId,
            classification: 'input', dataType: 'number', defaultValue: def.defaultValue
          };
          if (def.registerUnit) regDef.unit = def.registerUnit;
          if (def.constraints) regDef.constraints = def.constraints;
          if (def.hasOverride) regDef.value = def.value;
          var rf = registry.registerProperty(regDef);
          if (!rf || !rf.ok) { failures++; skipped.push({ uid: def.uid, fieldKey: def.fieldKey, reason: rf && rf.error ? rf.error : 'no result' }); }
        } else if (def.hasOverride) {
          if (!existing.hasValue || existing.value !== def.value) {
            var rs = registry.setValue(id, def.value);
            if (!rs || !rs.ok) { failures++; skipped.push({ uid: def.uid, fieldKey: def.fieldKey, reason: rs && rs.error ? rs.error : 'no result' }); }
          }
        } else if (existing.hasValue && existing.value !== existing.defaultValue) {
          /* Stored override removed (undo / type switch): fall back
           * to the type default with 'default' provenance. */
          var rr = registry.resetValue(id);
          if (!rr || !rr.ok) { failures++; skipped.push({ uid: def.uid, fieldKey: def.fieldKey, reason: rr && rr.error ? rr.error : 'no result' }); }
        }
      });
      return failures;
    }

    /* The signature caches DESIRED state; verify it against ACTUAL
     * registry state before trusting the unchanged fast-path, so an
     * externally unregistered property (or a partially-applied
     * earlier sync) is repaired by the next refresh (He-1 H5/H8).
     * Slice 2 adds field VALUES to the check: setFieldValue and
     * legacy el.eng writes move registry values outside refresh, so
     * a signature armed before such a write cannot see the drift —
     * e.g. setFieldValue(80) then undo would otherwise reproduce
     * the pre-write signature while the registry still holds 80. */
    function signatureMatchesRegistryState(desired) {
      var portsNow = [], fieldsNow = [];
      registry.listProperties().forEach(function (rec) {
        if (!rec || typeof rec.id !== 'string') return; /* hostile listing entry (S3-16) */
        if (parsePortPropertyId(rec.id)) portsNow.push(rec.id);
        else if (parseElementFieldPropertyId(rec.id)) fieldsNow.push(rec.id);
      });
      portsNow.sort();
      fieldsNow.sort();
      /* Scenario properties deliberately excluded: app-level state,
       * re-registered on clear and self-healed by setScenarioValue. */
      if (JSON.stringify(portsNow) !== JSON.stringify(Object.keys(desired.portDefs).sort()) ||
          JSON.stringify(fieldsNow) !== JSON.stringify(Object.keys(desired.fieldDefs).sort())) return false;
      var ok = true;
      Object.keys(desired.fieldDefs).forEach(function (id) {
        if (!ok) return;
        var def = desired.fieldDefs[id];
        var rec = registry.getProperty(id);
        if (!rec) { ok = false; return; }
        if (!rec.hasDefault || rec.defaultValue !== def.defaultValue) { ok = false; return; }
        if (JSON.stringify(rec.constraints || null) !== JSON.stringify(def.constraints || null)) { ok = false; return; }
        if (def.hasOverride) {
          if (!rec.hasValue || rec.value !== def.value) ok = false;
        } else if (rec.hasValue && rec.value !== rec.defaultValue) {
          ok = false;
        }
      });
      return ok;
    }

    /* New drawing lifecycle (B0-6): clear EVERYTHING first, then
     * register this drawing's port properties. Call after every
     * loadJSON / new-sheet path in the shell. */
    function loadDrawing(drawing, portsFor, fieldsFor) {
      if (!usable) return fail('adapter has no usable registry');
      try {
        var desired = desiredModel(drawing && drawing.elements, portsForOf(drawing, portsFor), fieldsForOf(fieldsFor));
        var skipped = desired.skipped.slice();
        var did = editorDrawingId(drawing);
        /* Redundant-load fast-path (P4-02): the shell calls
         * loadDrawing after loadJSON AND the editor onChange chain
         * may already have refreshed this exact drawing. If the
         * identity + signature match what is actually in the
         * registry, a second clear+register pass would be pure
         * churn (and must not wipe calculations registered for
         * this drawing in between). Different identity or drifted
         * registry state still takes the full clear below. */
        if (did && did === lastDrawingId && desired.signature === lastSignature &&
            signatureMatchesRegistryState(desired)) {
          return { ok: true, cleared: false, unchanged: true,
            registered: Object.keys(desired.portDefs),
            fieldsRegistered: Object.keys(desired.fieldDefs),
            scenariosRegistered: liveScenarioIds(),
            calculationsCleared: 0,
            skipped: skipped };
        }
        /* P4-01: applyModel(clearFirst) wipes the registry, which
         * orphans every registered calculation (their outputs
         * vanish; runAll then errors per calc). Calculations are
         * drawing-scoped: clear them (and their traces) BEFORE
         * the registry clear; owners re-register after the load.
         * Scenario inputs are app-level and survive (below);
         * calculations deliberately do not. */
        var calculationsCleared = 0;
        if (scheduler && typeof scheduler.clearCalculations === 'function') {
          var cr = null;
          try { cr = scheduler.clearCalculations(); } catch (e) { cr = null; }
          if (cr && cr.ok) calculationsCleared = cr.cleared || 0;
          else {
            /* PR40-01: a refused clear (scheduler mid-run) must
             * abort the load BEFORE the registry wipe — clearing
             * the registry under a running calculation orphans it
             * mid-flight. Nothing has been mutated yet: invalidate
             * the signature so the next sync retries the load, and
             * keep lastDrawingId so refresh() still sees the
             * identity change once execution finishes. */
            lastSignature = null;
            return fail('adapter loadDrawing aborted: scheduler calculations not cleared: ' +
              (cr && cr.error ? cr.error : 'no result'));
          }
        }
        var failures = applyModel(desired, true, skipped);
        /* Only a fully-applied sync may claim the signature (He-1
         * H5/H8): after a partial failure the signature must not
         * suppress the next refresh's repair pass. */
        lastSignature = failures ? null : desired.signature;
        lastDrawingId = did;
        return { ok: true, cleared: true, registered: Object.keys(desired.portDefs),
          fieldsRegistered: Object.keys(desired.fieldDefs),
          scenariosRegistered: liveScenarioIds(),
          calculationsCleared: calculationsCleared,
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
        var desired = desiredModel(attachedEditor.elements, portsForOf(attachedEditor, null), fieldsForOf(null));
        if (desired.signature === lastSignature && signatureMatchesRegistryState(desired)) {
          return { ok: true, unchanged: true, registered: Object.keys(desired.portDefs),
            fieldsRegistered: Object.keys(desired.fieldDefs), skipped: desired.skipped };
        }
        var skipped = desired.skipped.slice();
        var failures = applyModel(desired, false, skipped);
        lastSignature = failures ? null : desired.signature;
        if (did) lastDrawingId = did;
        return { ok: true, unchanged: false, registered: Object.keys(desired.portDefs),
          fieldsRegistered: Object.keys(desired.fieldDefs), skipped: skipped };
      } catch (e) {
        lastSignature = null;
        lastDrawingId = null;
        return fail('adapter refresh failed: ' + (e && e.message ? e.message : e));
      }
    }

    /* ---------- scenario inputs (B0-5, slice 2) ---------- */
    function scenarioDataTypeOf(value) {
      if (typeof value === 'number') return 'number';
      if (typeof value === 'string') return 'string';
      return 'any';
    }

    /* Scenario constraints (S3-04): plain-data copy of the bounds/
     * enum a descriptor declares, or null. The registry validates
     * the shape at registration; this only detaches the caller's
     * object so later mutation cannot rewrite preserved state. */
    function cloneScenarioConstraints(c) {
      if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
      var out = {};
      ['min', 'max', 'gt', 'gte', 'lt', 'lte'].forEach(function (k) { if (c[k] != null) out[k] = c[k]; });
      if (Array.isArray(c.enum)) out.enum = c.enum.slice();
      return Object.keys(out).length ? out : null;
    }

    function scenarioConstraintsEqual(a, b) {
      var ca = cloneScenarioConstraints(a), cb = cloneScenarioConstraints(b);
      if (ca === null || cb === null) return ca === cb;
      var keys = ['min', 'max', 'gt', 'gte', 'lt', 'lte'];
      for (var i = 0; i < keys.length; i++) {
        if ((ca[keys[i]] == null ? null : ca[keys[i]]) !== (cb[keys[i]] == null ? null : cb[keys[i]])) return false;
      }
      var ea = ca.enum || null, eb = cb.enum || null;
      if (ea === null || eb === null) return ea === eb;
      if (ea.length !== eb.length) return false;
      /* Set-equality, not positional (S3-12): ['a','b'] and
       * ['b','a'] are the same constraint — positional compare
       * churned re-registrations for free. */
      var rest = eb.slice();
      for (var j = 0; j < ea.length; j++) {
        var ix = rest.indexOf(ea[j]);
        if (ix < 0) return false;
        rest.splice(ix, 1);
      }
      return true;
    }
    function scenarioValueOk(value) {
      return (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'string';
    }

    /* (Re)register one scenario property from preserved state.
     * Returns false on refusal (callers count sync failures). */
    function registerOneScenario(name) {
      try { return registerOneScenarioImpl(name); } catch (e) { return false; }
    }
    function registerOneScenarioImpl(name) {
      var st = scenarioState[name];
      if (!st) return false;
      var id = scenarioPropertyId(name);
      if (!id) return false;
      var knownU = knownUnit(st.unit);
      /* Full-fidelity state (S3-08/S3-10): hasValue/hasDefault and
       * status ride along; legacy state without them reads as a
       * plain value registration. */
      var stHasValue = st.hasValue != null ? !!st.hasValue : true;
      var stHasDefault = !!st.hasDefault;
      var existingRec = registry.getProperty(id);
      /* S3-13/S3-14: unitKind/classification — a descriptor that
       * does not specify them inherits from the live record
       * (unspecified means preserve, never flatten 'delta' →
       * 'absolute' or 'constant' → mutable 'input'); a descriptor
       * that specifies them is authoritative. */
      var stUnitKind = validScenarioUnitKind(st.unitKind) ||
        (existingRec ? validScenarioUnitKind(existingRec.unitKind) : null);
      var stClass = validScenarioClassification(st.classification) ||
        (existingRec ? validScenarioClassification(existingRec.classification) : null);
      if (existingRec && existingRec.name === (st.label || name) &&
          existingRec.dataType === st.dataType && (existingRec.unit || null) === knownU &&
          (existingRec.unitKind || 'absolute') === (stUnitKind || 'absolute') &&
          (existingRec.classification || 'input') === (stClass || 'input') &&
          scenarioConstraintsEqual(existingRec.constraints, st.constraints) &&
          !!existingRec.hasDefault === stHasDefault &&
          (!stHasDefault || JSON.stringify(existingRec.defaultValue) === JSON.stringify(st.defaultValue))) {
        /* Metadata + default already match: reconcile value and
         * status in place (never unregister a live property for a
         * value change — PR39-03). */
        var cur = existingRec;
        try {
          if (stHasValue) {
            if (!(cur.hasValue && cur.value === st.value)) {
              var sv = registry.setValue(id, st.value);
              if (!sv || !sv.ok) return false;
              cur = registry.getProperty(id);
            }
          } else if (cur.hasValue) {
            var rv = registry.resetValue(id);
            if (!rv || !rv.ok) return false;
            cur = registry.getProperty(id);
          }
        } catch (e) { return false; }
        var wantStatus = st.status || null;
        if (wantStatus && cur && cur.status !== wantStatus && wantStatus !== 'valid') {
          var stR = null;
          try { stR = registry.setStatus(id, wantStatus); } catch (e) { stR = null; }
          if (stR && stR.ok) cur = registry.getProperty(id);
        }
        cur = registry.getProperty(id);
        if (cur && (!wantStatus || cur.status === wantStatus)) { st.orphaned = false; return true; }
        /* Desired `valid` over a dead status, or a transition the
         * policed table refused: fall through to a fresh
         * registration, which lands the harvested status directly
         * via def.status. */
      }
      var selfUnregistered = false;
      if (existingRec) { registry.unregisterProperty(id); selfUnregistered = true; }
      var regDef = {
        id: id, name: st.label || name,
        description: 'Scenario input ' + name + ' (app-level, B0-5)',
        ownerId: 'scenario', classification: stClass || 'input', dataType: st.dataType
      };
      if (knownU) regDef.unit = knownU;
      if (stUnitKind) regDef.unitKind = stUnitKind;
      if (st.constraints) regDef.constraints = cloneScenarioConstraints(st.constraints);
      if (stHasDefault) regDef.defaultValue = st.defaultValue;
      if (stHasValue) regDef.value = st.value;
      if (st.status) regDef.status = st.status;
      var r = null;
      try { r = registry.registerProperty(regDef); } catch (e) { r = null; }
      if (r && r.ok) { st.orphaned = false; return true; }
      /* Registration refused after unregister: best-effort restore
       * of the prior live property at full fidelity. */
      if (existingRec) {
        try {
          var restoreDef = {
            id: id, name: existingRec.name, description: existingRec.description,
            ownerId: existingRec.ownerId,
            classification: validScenarioClassification(existingRec.classification) || 'input',
            dataType: existingRec.dataType
          };
          if (existingRec.unit) restoreDef.unit = existingRec.unit;
          if (validScenarioUnitKind(existingRec.unitKind)) restoreDef.unitKind = existingRec.unitKind;
          if (existingRec.constraints) restoreDef.constraints = existingRec.constraints;
          if (existingRec.hasDefault) restoreDef.defaultValue = existingRec.defaultValue;
          if (existingRec.hasValue) restoreDef.value = existingRec.value;
          if (existingRec.status) restoreDef.status = existingRec.status;
          registry.registerProperty(restoreDef);
        } catch (e) { /* best effort */ }
      }
      /* The adapter itself destroyed the live record and neither
       * the replacement nor the restore landed: preserve the
       * pre-failure record as orphaned state so loadDrawing can
       * recover it (PR39-03) instead of the harvest treating it
       * as a policy deletion. */
      if (selfUnregistered && existingRec) {
        var stillLive = null;
        try { stillLive = registry.getProperty(id); } catch (e) { stillLive = null; }
        if (!stillLive) {
          var restamp = scenarioStateFromRecord(name, existingRec);
          restamp.orphaned = true;
          scenarioState[name] = restamp;
        } else {
          st.orphaned = false;
        }
      }
      return false;
    }

    /* Register (or update) scenario inputs: [{name, label?, unit?, value}].
     * Values must be finite numbers or strings; junk entries skip with
     * reasons. Re-registering a name replaces its preserved state;
     * loadDrawing re-registers all of them after its clear. */
    function registerScenarios(list) {
      if (!usable) return fail('adapter has no usable registry');
      if (!Array.isArray(list)) return fail('registerScenarios needs an array of descriptors');
      var registered = [], skipped = [];
      safeList(list).forEach(function (desc) {
        var name = null;
        try {
          if (!desc || typeof desc !== 'object') {
            skipped.push({ reason: 'scenario descriptor is not an object' });
            return;
          }
          name = desc.name;
          if (typeof name !== 'string' || !name) {
            skipped.push({ reason: 'scenario descriptor has no string name' });
            return;
          }
          var value = desc.value;
          if (!scenarioValueOk(value)) {
            skipped.push({ name: name, reason: 'scenario "' + name + '" value must be a finite number or a string' });
            return;
          }
          var prevSt = scenarioState[name] || null;
          scenarioState[name] = {
            label: (typeof desc.label === 'string' && desc.label) ? desc.label : name,
            unit: (typeof desc.unit === 'string' && desc.unit) ? desc.unit : null,
            dataType: scenarioDataTypeOf(value),
            value: value,
            hasValue: true,
            defaultValue: null,
            hasDefault: false,
            constraints: cloneScenarioConstraints(desc.constraints),
            status: null,
            statusReason: null,
            unitKind: validScenarioUnitKind(desc.unitKind),
            classification: validScenarioClassification(desc.classification)
          };
          if (registerOneScenario(name)) {
            registered.push(scenarioPropertyId(name));
          } else {
            /* State commits only on success (S2-07): a refused
             * registration must not resurrect at the next load. */
            var failedSt = scenarioState[name];
            /* …unless the failure itself orphaned the prior live
             * record (adapter unregistered, replacement refused):
             * that state stays load-recoverable (PR39-03) — even
             * when there was no adapter state before the call
             * (prevSt null, directly-registered record): the
             * orphan stamp IS the preserved state (S3-15). */
            if (prevSt) scenarioState[name] = prevSt;
            else if (!(failedSt && failedSt.orphaned)) delete scenarioState[name];
            if (failedSt && failedSt.orphaned && scenarioState[name]) scenarioState[name].orphaned = true;
            skipped.push({ name: name, reason: 'scenario "' + name + '" could not be registered' });
          }
        } catch (e) {
          skipped.push({ name: name, reason: 'scenario ' + (name ? '"' + name + '"' : '(unreadable)') +
            ' could not be read (' + (e && e.message ? e.message : e) + ')' });
        }
      });
      return { ok: true, registered: registered, skipped: skipped };
    }

    /* Write one scenario value (sim-bar edits). Typed scenarios
     * refuse incompatible types outright (S2-04): silently
     * re-registering number→string (unit and all) would strand
     * downstream dependents on a stale binding (S2-06) — the
     * unregister/re-register churn is gone from this path.
     * Preserved state commits ONLY on success (S2-05), so a refused
     * write can never resurrect at the next loadDrawing. An
     * unregistered scenario self-heals by seeding its registration
     * with the value's own type. */
    /* QA40 (audit F1): delete a scenario registration outright (state +
     * live property) — the app uses it to prune circuit.<i>.* props
     * whose circuit vanished or whose index changed occupant, so the
     * registry never advertises a deleted circuit's values. */
    function unregisterScenario(name) {
      if (!usable) return fail('adapter has no usable registry');
      if (typeof name !== 'string' || !name) return fail('unregisterScenario needs a scenario name');
      var existed = !!scenarioState[name];
      delete scenarioState[name];
      var id = scenarioPropertyId(name);
      if (id) {
        try {
          if ((registry.hasProperty ? registry.hasProperty(id) : registry.getProperty(id))) registry.unregisterProperty(id);
        } catch (e) { /* registry already clean */ }
      }
      return { ok: true, existed: existed };
    }

    function setScenarioValue(name, value) {
      if (!usable) return fail('adapter has no usable registry');
      if (typeof name !== 'string' || !name) return fail('setScenarioValue needs a scenario name');
      if (!scenarioValueOk(value)) return fail('scenario "' + name + '" value must be a finite number or a string');
      var id = scenarioPropertyId(name);
      if (!id) return fail('scenario name could not be encoded');
      var prevState = scenarioState[name] || null;
      var rec = registry.getProperty(id);
      if (rec) {
        var wantType = scenarioDataTypeOf(value);
        if (rec.dataType !== 'any' && rec.dataType !== wantType) {
          return fail('scenario "' + name + '" is registered as ' + rec.dataType +
            ' — refusing a ' + wantType + ' value');
        }
        var r;
        try { r = registry.setValue(id, value); }
        catch (e) { r = { ok: false, error: (e && e.message ? e.message : e) }; }
        if (!r || !r.ok) return fail('scenario "' + name + '" value rejected (' + (r && r.error ? r.error : 'no result') + ')');
        /* S3-09: preserved state mirrors the LIVE record (unit/
         * constraints/label/default from rec), never a stale
         * prevState — otherwise a later loadDrawing silently
         * re-registers the new value under the old unit/bounds.
         * The write itself landed `valid`, so state status does. */
        /* Mirror the record AS WRITTEN (round-4 nit, QA-approved
         * follow-up): a same-value write on a dead-status property
         * returns {unchanged:true} with status untouched — internal
         * state must claim the record's actual status, not assume
         * 'valid'. The written record rides on the result; fall
         * back to a fresh read, then to the pre-write snapshot. */
        var writtenRec = null;
        try { writtenRec = registry.getProperty(id); } catch (e) { writtenRec = null; }
        if (!writtenRec && r && r.property) writtenRec = r.property;
        var liveState = scenarioStateFromRecord(name, writtenRec || rec);
        liveState.value = value;
        liveState.hasValue = true;
        if (!writtenRec) { liveState.status = 'valid'; liveState.statusReason = null; }
        scenarioState[name] = liveState;
        return { ok: true };
      }
      /* S3-16: prior state is reused only when it is orphaned
       * (adapter-caused loss awaiting recovery). A merely stale
       * state — e.g. the record was directly unregistered, an
       * authoritative deletion the next harvest would discard —
       * must not leak its unit/bounds into a fresh registration. */
      var reuse = (prevState && prevState.orphaned) ? prevState : null;
      var st = {
        label: reuse ? reuse.label : name,
        unit: reuse ? reuse.unit : null,
        dataType: scenarioDataTypeOf(value),
        value: value,
        hasValue: true,
        defaultValue: reuse ? reuse.defaultValue : null,
        hasDefault: reuse ? !!reuse.hasDefault : false,
        constraints: reuse ? (reuse.constraints || null) : null,
        status: 'valid',
        statusReason: null,
        unitKind: reuse ? validScenarioUnitKind(reuse.unitKind) : null,
        classification: reuse ? validScenarioClassification(reuse.classification) : null
      };
      scenarioState[name] = st;
      if (!registerOneScenario(name)) {
        /* Roll back to the reused orphan only; a stale non-orphaned
         * prevState was already policy-deleted conceptually (S3-16). */
        if (reuse) scenarioState[name] = reuse; else delete scenarioState[name];
        return fail('scenario "' + name + '" could not be registered');
      }
      return { ok: true, registered: true };
    }

    /* Scenario read (S3-02/S3-03/S3-11): only a `valid` property
     * with an effective value answers — error/stale/missing/
     * not-applicable read as null so callers fall back explicitly
     * instead of driving calculations off a dead value. With an
     * expectedUnit, the record must carry a unit: same unit reads
     * raw, a different unit converts through the registry
     * (getValueIn, itself status-gated), an incompatible dimension
     * OR a unit-less record reads as null — a unit-bearing caller
     * never silently treats a unit-less number as its unit (the
     * 293.15-with-no-unit-read-as-°C corruption). Callers with
     * genuinely dimensionless scenarios pass no expectedUnit and
     * read raw. `vol%` is a registry unit (dimensionless, F18), so
     * glycolVolPct carries a unit like every other numeric. */
    function getScenarioValue(name, expectedUnit) {
      if (!usable || typeof name !== 'string' || !name) return null;
      var id = scenarioPropertyId(name);
      var rec = id ? registry.getProperty(id) : null;
      if (!rec || rec.status !== 'valid') return null;
      if (!rec.hasValue && !rec.hasDefault) return null;
      if (typeof expectedUnit === 'string' && expectedUnit) {
        if (!rec.unit) return null;
        if (rec.unit !== expectedUnit) {
          try {
            var gv = (typeof registry.getValueIn === 'function') ? registry.getValueIn(id, expectedUnit) : null;
            return (gv && gv.ok && gv.usable) ? gv.value : null;
          } catch (e) { return null; }
        }
      }
      return rec.hasValue ? rec.value : rec.defaultValue;
    }

    /* Explicit state for callers that must distinguish "no such
     * scenario" from "scenario present but not usable" (unit
     * toggle/slice 4): a copy {name,id,status,statusReason,unit,
     * value,hasValue,usable} in the property's own unit, or null. */
    function getScenarioState(name) {
      if (!usable || typeof name !== 'string' || !name) return null;
      var id = scenarioPropertyId(name);
      var rec = id ? registry.getProperty(id) : null;
      if (!rec) return null;
      var hasEff = !!(rec.hasValue || rec.hasDefault);
      return {
        name: name, id: id, status: rec.status, statusReason: rec.statusReason || null,
        unit: rec.unit || null,
        value: hasEff ? (rec.hasValue ? rec.value : rec.defaultValue) : null,
        hasValue: hasEff,
        usable: rec.status === 'valid' && hasEff
      };
    }

    function scenarioProperties() {
      if (!usable) return [];
      return registry.listProperties().filter(function (rec) { return !!rec && typeof rec.id === 'string' && !!parseScenarioPropertyId(rec.id); });
    }

    /* ---------- element field properties (slice 2) ---------- */
    function findElement(uid) {
      if (!attachedEditor) return null;
      var els;
      try { els = attachedEditor.elements; } catch (e) { return null; }
      var list = safeList(els);
      for (var i = 0; i < list.length; i++) {
        var el = list[i];
        try { if (el && typeof el === 'object' && el.uid === uid) return el; } catch (e) { /* skip hostile entry */ }
      }
      return null;
    }

    function getFieldProperty(uid, fieldKey) {
      if (!usable) return null;
      var id = elementFieldPropertyId(uid, fieldKey);
      return id ? registry.getProperty(id) : null;
    }

    function fieldProperties() {
      if (!usable) return [];
      return registry.listProperties().filter(function (rec) { return !!rec && typeof rec.id === 'string' && !!parseElementFieldPropertyId(rec.id); });
    }

    /* Registry-backed view of one field for UI display: effective
     * value, provenance ('user' = stored override differing from the
     * type default, else 'default' — A45), status, unit. */
    function getFieldState(uid, fieldKey) {
      if (!usable) return null;
      var id = elementFieldPropertyId(uid, fieldKey);
      if (!id) return null;
      var rec = registry.getProperty(id);
      if (!rec) return null;
      var provenance = (rec.hasValue && !(rec.hasDefault && rec.value === rec.defaultValue)) ? 'user' : 'default';
      return {
        id: id, uid: uid, fieldKey: fieldKey,
        value: rec.hasValue ? rec.value : rec.defaultValue,
        hasValue: rec.hasValue,
        defaultValue: rec.hasDefault ? rec.defaultValue : null,
        provenance: provenance,
        status: rec.status,
        unit: rec.unit
      };
    }

    /* Engine constraint check mirroring deps.constraintProblem
     * (min/max/gt/gte/lt/lte), used to refuse out-of-range writes
     * BEFORE any checkpoint or mutation (S2-01). */
    function constraintViolation(value, cons) {
      if (!cons || typeof cons !== 'object') return null;
      if (cons.min != null && value < cons.min) return 'value is below the minimum (' + cons.min + ')';
      if (cons.max != null && value > cons.max) return 'value is above the maximum (' + cons.max + ')';
      if (cons.gt != null && !(value > cons.gt)) return 'value must be greater than ' + cons.gt;
      if (cons.gte != null && value < cons.gte) return 'value must be at least ' + cons.gte;
      if (cons.lt != null && !(value < cons.lt)) return 'value must be less than ' + cons.lt;
      if (cons.lte != null && value > cons.lte) return 'value must be at most ' + cons.lte;
      return null;
    }

    /* Prototype-polluting keys can never be written to el.eng
     * faithfully (`eng['__proto__'] = 42` is a silent no-op), so
     * the registry would diverge from storage (S2-08). */
    var UNSAFE_FIELD_KEYS = Object.create(null);
    UNSAFE_FIELD_KEYS['__proto__'] = true;
    UNSAFE_FIELD_KEYS['constructor'] = true;
    UNSAFE_FIELD_KEYS['prototype'] = true;

    /* Inspector write path (A45 addendum, S2-01/S2-03/S2-08): ALL
     * validation (finite, engine constraints from the registered
     * property, unsafe keys, element/eng shape incl. frozen)
     * happens BEFORE the single undo checkpoint; el.eng and the
     * registry property then move together, and any late failure
     * rolls back BOTH the write (including a newly created el.eng
     * object) and the checkpoint — a refused edit consumes no undo
     * step and leaves no residue. Refusals carry a code:
     * 'value' = value-domain (non-finite, out of range, unsafe key)
     * — the shell must NOT fall back to a direct el.eng write for
     * these, or it would persist a poison value the registry/sim
     * ignore; 'shape' = structural, where the legacy fallback is
     * the resilient choice. Does not run the scheduler (no
     * calculations consume fields yet; deps-level staleness on
     * setValue covers future dependents). */
    function setFieldValue(uid, fieldKey, value) {
      if (!usable) return fail('adapter has no usable registry', 'shape');
      if (!attachedEditor) return fail('adapter is not attached to an editor', 'shape');
      if (typeof uid !== 'string' || !uid || typeof fieldKey !== 'string' || !fieldKey) {
        return fail('setFieldValue needs an element uid and a field key', 'shape');
      }
      if (UNSAFE_FIELD_KEYS[fieldKey]) {
        return fail('field key "' + fieldKey + '" cannot be written to the element record', 'value');
      }
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return fail('field value must be a finite number', 'value');
      }
      var id = elementFieldPropertyId(uid, fieldKey);
      if (!id) return fail('field id could not be encoded', 'value');
      var rec = registry.getProperty(id);
      if (!rec) return fail('field "' + fieldKey + '" of "' + uid + '" is not registered', 'shape');
      var viol = constraintViolation(value, rec.constraints);
      if (viol) return fail('field "' + fieldKey + '": ' + viol, 'value');
      var el = findElement(uid);
      if (!el) return fail('unknown element "' + uid + '"', 'shape');
      var prevEng = null, prevHas = false, prevVal = undefined;
      try {
        prevEng = el.eng;
        if (prevEng != null && (typeof prevEng !== 'object' || Array.isArray(prevEng))) {
          return fail('element "' + uid + '" eng record is not an object', 'shape');
        }
        if (prevEng && Object.isFrozen(prevEng)) {
          return fail('element "' + uid + '" eng record is frozen', 'shape');
        }
        if (prevEng) {
          prevHas = Object.prototype.hasOwnProperty.call(prevEng, fieldKey);
          if (prevHas) prevVal = prevEng[fieldKey];
        }
      } catch (e) {
        return fail('element "' + uid + '" could not be read (' + (e && e.message ? e.message : e) + ')', 'shape');
      }
      var undoStack = null, undoDepthBefore = null, undoHead = null, hasUndoHead = false;
      var undoTopBefore = undefined, hasUndoTop = false;
      var prevRedoStack = null, hasPrevRedo = false;
      /* Separate captures (PR39-02 follow-up): a hostile _redo
       * getter must not disable _undo rollback, and vice versa. */
      try {
        if (Array.isArray(attachedEditor._undo)) {
          undoStack = attachedEditor._undo;
          undoDepthBefore = undoStack.length;
          /* At the editor's 60-entry cap, _pushUndo pushes then
           * shifts the oldest out (length unchanged) — save the
           * head so rollback can restore it (PR39-02). */
          if (undoDepthBefore >= 60) { undoHead = undoStack[0]; hasUndoHead = true; }
          if (undoDepthBefore > 0) { undoTopBefore = undoStack[undoDepthBefore - 1]; hasUndoTop = true; }
        }
      } catch (e) { undoStack = null; undoDepthBefore = null; }
      try {
        if (Array.isArray(attachedEditor._redo)) {
          prevRedoStack = attachedEditor._redo.slice(); /* copy: survives in-place clears */
          hasPrevRedo = true;
        }
      } catch (e) { prevRedoStack = null; hasPrevRedo = false; }
      try {
        if (typeof attachedEditor.pushUndo === 'function') attachedEditor.pushUndo();
      } catch (e) {
        return fail('undo checkpoint failed (' + (e && e.message ? e.message : e) + ')', 'shape');
      }
      function rollbackCheckpoint() {
        try {
          var rolledBack = false;
          if (undoStack && undoDepthBefore !== null) {
            if (undoStack.length === undoDepthBefore + 1) {
              undoStack.pop();
              rolledBack = true;
            } else if (hasUndoHead && undoStack.length === undoDepthBefore &&
                (!hasUndoTop || undoStack[undoStack.length - 1] !== undoTopBefore ||
                 undoStack[0] !== undoHead)) {
              /* push+shift at cap: our snapshot is on top, the
               * oldest entry was dropped — restore both. Head+top
               * identity checks distinguish this from a no-op
               * pushUndo (both unchanged), which must not pop; a
               * duplicate top snapshot alone is not a no-op (§68-02). */
              undoStack.pop();
              undoStack.unshift(undoHead);
              rolledBack = true;
            }
          }
          if (rolledBack && hasPrevRedo) attachedEditor._redo = prevRedoStack;
        } catch (e) { /* best effort (duck-typed stacks only) */ }
      }
      var createdEng = false;
      try {
        if (!prevEng) { el.eng = {}; createdEng = true; }
        el.eng[fieldKey] = value;
      } catch (e) {
        if (createdEng) { try { delete el.eng; } catch (e2) { /* best effort */ } }
        rollbackCheckpoint();
        return fail('element "' + uid + '" eng could not be written (' + (e && e.message ? e.message : e) + ')', 'shape');
      }
      var r;
      try { r = registry.setValue(id, value); }
      catch (e) { r = { ok: false, error: (e && e.message ? e.message : e) }; }
      if (!r || !r.ok) {
        try {
          if (createdEng) delete el.eng;
          else if (prevHas) el.eng[fieldKey] = prevVal;
          else delete el.eng[fieldKey];
        } catch (e) { /* best-effort rollback */ }
        rollbackCheckpoint();
        return fail('registry refused the value (' + (r && r.error ? r.error : 'no result') + ')', 'shape');
      }
      return { ok: true, property: r.property };
    }

    function attach(editor) {
      if (!editor || typeof editor !== 'object') return fail('attach needs an editor-like object');
      attachedEditor = editor;
      return loadDrawing(editor);
    }
    function detach() { attachedEditor = null; lastSignature = null; lastDrawingId = null; }

    function portProperties() {
      if (!usable) return [];
      return registry.listProperties().filter(function (rec) { return !!rec && typeof rec.id === 'string' && !!parsePortPropertyId(rec.id); });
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
      getPortProperty: getPortProperty,
      fieldProperties: fieldProperties,
      getFieldProperty: getFieldProperty,
      getFieldState: getFieldState,
      setFieldValue: setFieldValue,
      registerScenarios: registerScenarios,
      unregisterScenario: unregisterScenario,
      setScenarioValue: setScenarioValue,
      getScenarioValue: getScenarioValue,
      getScenarioState: getScenarioState,
      scenarioProperties: scenarioProperties,
      parseScenarioPropertyId: parseScenarioPropertyId /* QA39 (audit F1): the app's registry.subscribe gate checks this on the instance — without it no scenario reactivity was ever attached */
    };
  }

  var api = {
    createAdapter: createAdapter,
    elementPropertyId: elementPropertyId,
    elementFieldPropertyId: elementFieldPropertyId,
    portPropertyId: portPropertyId,
    scenarioPropertyId: scenarioPropertyId,
    parseElementPropertyId: parseElementPropertyId,
    parseElementFieldPropertyId: parseElementFieldPropertyId,
    parsePortPropertyId: parsePortPropertyId,
    parseScenarioPropertyId: parseScenarioPropertyId,
    portRole: portRole,
    portLabel: portLabel
  };
  global.PID_ADAPTER = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
