/* Calculation scheduler + traceability — Phase 3 (PID_SCHEDULER).
 *
 * Pure and DOM-free (window.PID_SCHEDULER / module.exports), like
 * deps.js and graph.js. A calculation is a registered, pure function
 * over declared property inputs producing declared property outputs:
 *
 *   var sched = PID_SCHEDULER.createScheduler(registry);
 *   sched.registerCalculation('pump-duty', {
 *     inputs: ['flow', 'head'], outputs: ['duty'],
 *     run: function (ctx) { return ctx.get('flow') * ctx.get('head'); }
 *   });
 *   sched.runAll();
 *
 * Execution is scheduled in dependency order (PID_GRAPH topological
 * order over the registry's declared dependencies). Before a
 * calculation runs, the scheduler re-checks that every input is
 * fresh — valid or not-applicable (Assumptions A36) — and refuses to
 * run on stale/missing/error inputs; the registry's
 * setCalculatedValue freshness enforcement is defence in depth.
 * Writes go ONLY through registry.setCalculatedValue carrying the
 * registered calculation id, so every scheduled result is
 * provenanced (lastCalculationId); manual writes stay null (F-12).
 *
 * One scheduler per registry is the intended use: output ownership
 * is enforced within a scheduler, so two schedulers on one registry
 * write last-writer-wins (the registry still enforces freshness and
 * provenance, but single-writer guarantees no longer hold).
 *
 * Per-calculation error isolation: a throwing run function, an
 * invalid returned value, or an undeclared-input read fails only
 * that calculation (outputs marked error where writable); dependent
 * calculations then skip on freshness. Coupled solves (e.g. the
 * operating-point bisection) register as ONE multi-output
 * calculation block — never as fake DAG edges between their
 * mutually-dependent outputs.
 *
 * Trace records answer "how was this number obtained?": calculation
 * id, a logical sequence number, the input values/units/statuses
 * actually used, the outputs written, and any errors. A calculation
 * whose inputs are snapshot-identical to its last successful run
 * (and whose outputs are still valid under its provenance) is
 * skipped as unchanged — run functions must therefore be pure
 * functions of their declared inputs. See Assumptions A41.
 */
(function (global) {
  'use strict';

  var GRAPH = null; /* resolved lazily so script load order cannot break us */
  function graphApi() {
    if (global.PID_GRAPH) return global.PID_GRAPH;
    if (!GRAPH && typeof module !== 'undefined' && module.exports) {
      try { GRAPH = require('./graph.js'); } catch (e) { GRAPH = null; }
    }
    return GRAPH;
  }

  var MAX_TRACES = 2000;
  var REGISTRY_METHODS = ['getProperty', 'hasProperty', 'getValue', 'getValueIn',
    'setCalculatedValue', 'setStatus', 'setDependencies', 'listProperties'];

  function isNonEmptyString(v) { return typeof v === 'string' && v.length > 0; }
  function safeLabel(v) {
    try { return typeof v === 'string' ? v : String(v); } catch (e) { return '?'; }
  }
  function safeMessage(e) {
    try { return String(e && e.message ? e.message : e); } catch (e2) { return 'unprintable error'; }
  }
  function clonePlain(v) {
    if (v === undefined) return undefined;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }
  function stableStringify(v) {
    if (v === null || typeof v !== 'object') {
      var s = JSON.stringify(v);
      return s === undefined ? 'undefined' : s;
    }
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    var keys = Object.keys(v).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + stableStringify(v[k]); }).join(',') + '}';
  }
  function dedupeStrings(arr) {
    var out = [], seen = Object.create(null);
    arr.forEach(function (x) { if (!seen[x]) { seen[x] = true; out.push(x); } });
    return out;
  }

  function createScheduler(registry) {
    var usable = false;
    try {
      usable = !!registry && typeof registry === 'object' &&
        REGISTRY_METHODS.every(function (m) { return typeof registry[m] === 'function'; });
    } catch (e) { usable = false; } /* a hostile registry object degrades to unusable, never throws */
    var calcs = [];           /* registration order */
    var calcById = Object.create(null);
    var outputOwner = Object.create(null); /* property id -> calculation id */
    var traces = [];
    var seq = 0;
    var running = false;
    var listeners = [];

    function fail(error) { return { ok: false, error: error }; }

    function notify(trace) {
      listeners.slice().forEach(function (fn) {
        try { fn(clonePlain(trace)); } catch (e) { /* listener faults never break scheduling */ }
      });
    }
    function record(trace) {
      traces.push(trace);
      while (traces.length > MAX_TRACES) traces.shift();
      notify(trace);
      return clonePlain(trace);
    }

    function registerCalculation(id, def) {
      try { return registerCalculationImpl(id, def); }
      catch (e) { return fail('calculation "' + safeLabel(id) + '" could not be registered: ' + safeMessage(e)); } /* hostile defs degrade, never throw */
    }

    function registerCalculationImpl(id, def) {
      if (!usable) return fail('scheduler has no valid registry');
      if (!isNonEmptyString(id)) return fail('calculation id must be a non-empty string');
      if (calcById[id]) return fail('calculation "' + id + '" is already registered');
      if (!def || typeof def !== 'object') return fail('calculation "' + safeLabel(id) + '" needs a definition {inputs, outputs, run}');
      if (typeof def.run !== 'function') return fail('calculation "' + id + '" needs a run function');
      var inputs = def.inputs == null ? [] : def.inputs;
      var outputs = def.outputs == null ? [] : def.outputs;
      if (!Array.isArray(inputs)) return fail('calculation "' + id + '": inputs must be an array of property ids');
      if (!Array.isArray(outputs) || outputs.length === 0) return fail('calculation "' + id + '": outputs must be a non-empty array of property ids');
      var i;
      for (i = 0; i < inputs.length; i++) {
        if (!isNonEmptyString(inputs[i])) return fail('calculation "' + id + '": input ' + i + ' must be a non-empty string');
      }
      for (i = 0; i < outputs.length; i++) {
        if (!isNonEmptyString(outputs[i])) return fail('calculation "' + id + '": output ' + i + ' must be a non-empty string');
      }
      inputs = dedupeStrings(inputs);
      outputs = dedupeStrings(outputs);
      for (i = 0; i < inputs.length; i++) {
        if (!registry.hasProperty(inputs[i])) return fail('calculation "' + id + '": input "' + inputs[i] + '" is not a registered property');
        if (outputs.indexOf(inputs[i]) >= 0) return fail('calculation "' + id + '": "' + inputs[i] + '" cannot be both input and output');
      }
      for (i = 0; i < outputs.length; i++) {
        var rec = registry.getProperty(outputs[i]);
        if (!rec) return fail('calculation "' + id + '": output "' + outputs[i] + '" is not a registered property');
        if (rec.classification !== 'derived') {
          return fail('calculation "' + id + '": output "' + outputs[i] + '" is ' + rec.classification +
            ' — scheduled calculations write derived properties only');
        }
        if (outputOwner[outputs[i]]) {
          return fail('calculation "' + id + '": output "' + outputs[i] + '" is already written by calculation "' + outputOwner[outputs[i]] + '"');
        }
      }
      /* Keep declared dependencies truthful: the graph (and therefore
       * scheduling order + registry freshness) must see every input a
       * calculation actually reads. Union, never replace. */
      for (i = 0; i < outputs.length; i++) {
        var cur = registry.getProperty(outputs[i]);
        var union = dedupeStrings((cur.dependsOn || []).concat(inputs));
        var res = registry.setDependencies(outputs[i], union);
        if (!res || !res.ok) return fail('calculation "' + id + '": could not declare dependencies of "' + outputs[i] + '": ' + (res && res.error));
      }
      var calc = { id: id, inputs: inputs, outputs: outputs, run: def.run, lastSnapshot: null };
      calcs.push(calc);
      calcById[id] = calc;
      outputs.forEach(function (o) { outputOwner[o] = id; });
      return { ok: true, calculation: { id: id, inputs: inputs.slice(), outputs: outputs.slice() } };
    }

    function unregisterCalculation(id) {
      if (!usable) return fail('scheduler has no valid registry');
      var calc = (typeof id === 'string' && calcById[id]) || null;
      if (!calc) return fail('unknown calculation "' + safeLabel(id) + '"');
      calcs = calcs.filter(function (c) { return c !== calc; });
      delete calcById[id];
      calc.outputs.forEach(function (o) { delete outputOwner[o]; });
      /* Dependency declarations stay (they remain true), and existing
       * values keep their provenance (lastCalculationId) as history. */
      return { ok: true };
    }

    function listCalculations() {
      return calcs.map(function (c) { return { id: c.id, inputs: c.inputs.slice(), outputs: c.outputs.slice() }; });
    }

    function snapshotInputs(calc) {
      var snap = {};
      calc.inputs.forEach(function (pid) {
        var rec = registry.getProperty(pid);
        snap[pid] = {
          value: clonePlain(registry.getValue(pid)),
          unit: rec ? rec.unit : null,
          status: rec ? rec.status : null
        };
      });
      return snap;
    }

    function attemptSafe(calc, graph) {
      try { return attempt(calc, graph); }
      catch (e) {
        /* A registry that throws mid-attempt fails only this calculation. */
        return record({
          seq: ++seq, calculationId: calc.id, status: 'error', reason: null,
          inputs: {}, outputs: {}, errors: ['scheduler internal failure: ' + safeMessage(e)], unchanged: false
        });
      }
    }

    function attempt(calc, graph) {
      var trace = {
        seq: ++seq, calculationId: calc.id, status: 'skipped', reason: null,
        inputs: snapshotInputs(calc), outputs: {}, errors: [], unchanged: false
      };
      function finish(status, reason) {
        trace.status = status;
        trace.reason = reason || null;
        return record(trace);
      }
      /* 0. Outputs unregistered since registration can never be
       * written — an error trace, distinct from a cycle skip
       * (audit A1: the not-in-order check below would otherwise
       * misreport a missing output as cycle-blocked). */
      var missingOut = [];
      calc.outputs.forEach(function (o) { if (!registry.getProperty(o)) missingOut.push(o); });
      if (missingOut.length) {
        missingOut.forEach(function (o) { trace.errors.push('output "' + o + '" is not registered'); });
        calc.outputs.forEach(function (o) {
          if (registry.getProperty(o)) registry.setStatus(o, 'error');
        });
        return finish('error', null);
      }
      /* 1. Circular dependencies can never execute (graph authority). */
      var cyclicOut = null;
      if (graph) {
        for (var ci = 0; ci < calc.outputs.length; ci++) {
          if (graph.cyclic.indexOf(calc.outputs[ci]) >= 0) { cyclicOut = calc.outputs[ci]; break; }
        }
      }
      if (cyclicOut) {
        var cyc = null;
        (graph.cycles || []).forEach(function (c) { if (!cyc && c.indexOf(cyclicOut) >= 0) cyc = c; });
        var label = cyc ? cyc.join(' → ') + ' → ' + cyc[0] : cyclicOut;
        return finish('skipped', 'circular dependency: ' + label);
      }
      if (graph && calc.outputs.every(function (o) { return graph.order.indexOf(o) < 0; })) {
        return finish('skipped', 'blocked by a circular dependency upstream');
      }
      /* 2. Freshness re-check (A36): inputs must be valid/not-applicable. */
      for (var ii = 0; ii < calc.inputs.length; ii++) {
        var irec = registry.getProperty(calc.inputs[ii]);
        if (!irec) return finish('skipped', 'input "' + calc.inputs[ii] + '" is not registered');
        if (irec.status !== 'valid' && irec.status !== 'not-applicable') {
          return finish('skipped', 'input "' + calc.inputs[ii] + '" is ' + irec.status);
        }
      }
      /* 3. Unchanged-skip: identical inputs + outputs still valid under
       * this calculation's provenance means re-running cannot change
       * anything (run functions are pure functions of declared inputs). */
      var snapKey = stableStringify(trace.inputs);
      if (calc.lastSnapshot === snapKey) {
        var outsValid = calc.outputs.every(function (o) {
          var orec = registry.getProperty(o);
          return orec && orec.status === 'valid' && orec.lastCalculationId === calc.id;
        });
        if (outsValid) return finish('skipped', 'inputs unchanged since last successful run');
      }
      /* 4. Run with declared-input reads. Outputs are intentionally
       * NOT marked 'calculating' first (audit A2): execution is
       * synchronous, so no observer can act on the intermediate
       * status, and churn would only defeat the registry's
       * idempotent-write path where it applies. The trace is the
       * run's observability surface; statuses change on write/error. */
      var inputsSet = Object.create(null);
      calc.inputs.forEach(function (pid) { inputsSet[pid] = true; });
      var ctx = {
        calculationId: calc.id,
        inputs: calc.inputs.slice(),
        outputs: calc.outputs.slice(),
        get: function (pid) {
          if (!inputsSet[pid]) throw new Error('calculation "' + calc.id + '" requested undeclared input "' + safeLabel(pid) + '"');
          /* Serve the attempt snapshot (audit A4): the trace then
           * records exactly the values used, even if a purity-
           * violating run function mutates the registry mid-run.
           * (getIn below delegates to the registry's live converter.) */
          return clonePlain(trace.inputs[pid].value);
        },
        getIn: function (pid, unit) {
          if (!inputsSet[pid]) throw new Error('calculation "' + calc.id + '" requested undeclared input "' + safeLabel(pid) + '"');
          return registry.getValueIn(pid, unit);
        }
      };
      var result, runError = null;
      try { result = calc.run(ctx); } catch (e) { runError = e; }
      var errors = [];
      if (runError) {
        errors.push(safeMessage(runError));
      } else {
        /* 5. Normalize the result into per-output values. */
        var values = Object.create(null);
        if (calc.outputs.length === 1) {
          values[calc.outputs[0]] = result;
        } else if (result && typeof result === 'object' && !Array.isArray(result)) {
          calc.outputs.forEach(function (o) {
            if (Object.prototype.hasOwnProperty.call(result, o)) values[o] = result[o];
            else errors.push('multi-output calculation "' + calc.id + '" did not return output "' + o + '"');
          });
        } else {
          errors.push('multi-output calculation "' + calc.id + '" must return an object keyed by output id');
        }
        /* 6. Write through the registry contract (freshness + validation
         * + provenance all enforced there). */
        calc.outputs.forEach(function (o) {
          if (!Object.prototype.hasOwnProperty.call(values, o)) return;
          var w = registry.setCalculatedValue(o, values[o], calc.id);
          if (!w || !w.ok) {
            errors.push('writing "' + o + '": ' + (w && w.error ? w.error : 'unknown write failure'));
          } else {
            var orec2 = registry.getProperty(o);
            trace.outputs[o] = { value: clonePlain(values[o]), unit: orec2 ? orec2.unit : null };
            if (w.unchanged) trace.unchanged = true;
          }
        });
      }
      trace.errors = errors;
      if (errors.length) {
        calc.outputs.forEach(function (o) {
          if (!Object.prototype.hasOwnProperty.call(trace.outputs, o)) registry.setStatus(o, 'error');
        });
        return finish('error', null);
      }
      calc.lastSnapshot = snapKey;
      return finish('ok', null);
    }

    function buildGraph() {
      var G = graphApi();
      if (!G) return { graph: null, error: 'dependency graph module (PID_GRAPH) is not available' };
      var g = G.build(registry.listProperties());
      if (!g.ok) return { graph: null, error: g.error };
      return { graph: g };
    }

    function runAll() {
      if (!usable) return fail('scheduler has no valid registry');
      if (running) return fail('scheduler is already running (reentrant execution refused)');
      var bg = buildGraph();
      if (!bg.graph) return fail(bg.error);
      var graph = bg.graph;
      var pos = Object.create(null);
      graph.order.forEach(function (pid, idx) { pos[pid] = idx; });
      var ordered = calcs.map(function (calc, idx) {
        var key = Infinity;
        calc.outputs.forEach(function (o) { if (pos[o] !== undefined && pos[o] < key) key = pos[o]; });
        return { calc: calc, key: key, idx: idx };
      }).sort(function (a, b) { return (a.key - b.key) || (a.idx - b.idx); });
      running = true;
      var results = [], counts = { ok: 0, error: 0, skipped: 0 };
      try {
        ordered.forEach(function (entry) {
          var t = attemptSafe(entry.calc, graph);
          results.push(t);
          counts[t.status] = (counts[t.status] || 0) + 1;
        });
      } finally { running = false; }
      return { ok: true, order: results.map(function (t) { return t.calculationId; }), results: results, counts: counts };
    }

    function runCalculation(id) {
      if (!usable) return fail('scheduler has no valid registry');
      if (running) return fail('scheduler is already running (reentrant execution refused)');
      var calc = (typeof id === 'string' && calcById[id]) || null;
      if (!calc) return fail('unknown calculation "' + safeLabel(id) + '"');
      var bg = buildGraph();
      if (!bg.graph) return fail(bg.error);
      running = true;
      try { return { ok: true, trace: attemptSafe(calc, bg.graph) }; }
      finally { running = false; }
    }

    function getTraces(calculationId) {
      var list = traces.filter(function (t) {
        return calculationId == null || t.calculationId === calculationId;
      });
      return list.map(function (t) { return clonePlain(t); });
    }
    function traceFor(propertyId) {
      for (var i = traces.length - 1; i >= 0; i--) {
        if (Object.prototype.hasOwnProperty.call(traces[i].outputs, propertyId)) {
          return clonePlain(traces[i]);
        }
      }
      return null;
    }
    function clearTraces() { traces = []; seq = 0; }

    function subscribe(listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.push(listener);
      var active = true;
      return function () {
        if (!active) return;
        active = false;
        listeners = listeners.filter(function (fn) { return fn !== listener; });
      };
    }

    return {
      registerCalculation: registerCalculation,
      unregisterCalculation: unregisterCalculation,
      listCalculations: listCalculations,
      runAll: runAll,
      runCalculation: runCalculation,
      getTraces: getTraces,
      traceFor: traceFor,
      clearTraces: clearTraces,
      subscribe: subscribe
    };
  }

  var api = { createScheduler: createScheduler };
  global.PID_SCHEDULER = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
