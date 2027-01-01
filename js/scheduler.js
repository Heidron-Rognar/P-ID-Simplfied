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
 *
 * Unit contract (BF-04/BF-07): ctx.get returns the attempt-snapshot
 * value in the property's OWN unit — no conversion. ctx.getIn(pid,
 * unit) converts from the snapshot (temperature-difference inputs
 * convert offset-free). Arithmetic mixing units must use getIn
 * explicitly; the scheduler cannot verify a calc author's intent,
 * and the trace records the units actually read. A declared input
 * that is not-applicable with no stored value refuses the run
 * before it starts (and ctx.get guards reads defensively) — the
 * scheduler never invents a value from a default.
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

  var DEPSMOD = null;
  function depsApi() {
    /* Unit converter for snapshot-based ctx.getIn (BF-04): resolved
     * lazily exactly like the graph module, so load order cannot
     * break the scheduler and a missing deps module degrades to an
     * honest per-calculation error, never a throw. */
    if (global.PID_DEPS) return global.PID_DEPS;
    if (!DEPSMOD && typeof module !== 'undefined' && module.exports) {
      try { DEPSMOD = require('./deps.js'); } catch (e) { DEPSMOD = null; }
    }
    return DEPSMOD;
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
    var baselineDeps = Object.create(null); /* output id -> dependsOn before its owner's union (BF-11) */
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
      /* Cap policy (BF-10): skipped traces never evict the ok/error
       * traces that answer "how was this value obtained" — evict the
       * oldest skipped trace first, then the oldest overall. The
       * total stays bounded at MAX_TRACES either way. */
      while (traces.length > MAX_TRACES) {
        var si = -1;
        for (var i2 = 0; i2 < traces.length; i2++) {
          if (traces[i2].status === 'skipped') { si = i2; break; }
        }
        traces.splice(si >= 0 ? si : 0, 1);
      }
      notify(trace);
      return clonePlain(trace);
    }

    function registerCalculation(id, def) {
      try { return registerCalculationImpl(id, def); }
      catch (e) { return fail('calculation "' + safeLabel(id) + '" could not be registered: ' + safeMessage(e)); } /* hostile defs degrade, never throw */
    }

    function registerCalculationImpl(id, def) {
      if (!usable) return fail('scheduler has no valid registry');
      /* QA round: registration changes mid-run are refused (like
       * reentrant runAll/runCalculation) — an unregister fired from
       * inside another calculation's run() used to leave the deleted
       * calculation executing later in the same runAll, writing
       * provenance for a calculation that no longer exists. */
      if (running) return fail('scheduler is already running (registration changes refused during execution)');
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
       * calculation actually reads. Union, never replace. The
       * pre-union baseline is remembered per output so unregistering
       * restores exactly the dependencies that predate this
       * calculation (BF-11: stale inputs from a replaced calculation
       * otherwise block or cycle-block its successor forever). */
      var pendingDeps = outputs.map(function (o) {
        var cur = registry.getProperty(o);
        return { output: o, prior: (cur.dependsOn || []).slice(),
          union: dedupeStrings((cur.dependsOn || []).concat(inputs)),
          hadBaseline: baselineDeps[o] !== undefined };
      });
      var appliedDeps = [];
      for (i = 0; i < outputs.length; i++) {
        var pend = pendingDeps[i];
        if (!pend.hadBaseline) baselineDeps[pend.output] = pend.prior.slice();
        var res = registry.setDependencies(pend.output, pend.union);
        if (!res || !res.ok) {
          /* QA round: roll back earlier outputs' dependency unions
           * and clear baselines captured by this failed registration —
           * a refused calculation must leave no mutation behind. */
          appliedDeps.forEach(function (pd) {
            try { registry.setDependencies(pd.output, pd.prior.slice()); } catch (e) { /* best effort */ }
            if (!pd.hadBaseline) delete baselineDeps[pd.output];
          });
          if (!pend.hadBaseline) delete baselineDeps[pend.output];
          return fail('calculation "' + id + '": could not declare dependencies of "' + pend.output + '": ' + (res && res.error));
        }
        appliedDeps.push(pend);
      }
      var calc = { id: id, inputs: inputs, outputs: outputs, run: def.run, lastSnapshot: null, lastOutputs: null };
      calcs.push(calc);
      calcById[id] = calc;
      outputs.forEach(function (o) { outputOwner[o] = id; });
      return { ok: true, calculation: { id: id, inputs: inputs.slice(), outputs: outputs.slice() } };
    }

    function unregisterCalculation(id) {
      if (!usable) return fail('scheduler has no valid registry');
      if (running) return fail('scheduler is already running (registration changes refused during execution)');
      var calc = (typeof id === 'string' && calcById[id]) || null;
      if (!calc) return fail('unknown calculation "' + safeLabel(id) + '"');
      calcs = calcs.filter(function (c) { return c !== calc; });
      delete calcById[id];
      calc.outputs.forEach(function (o) {
        delete outputOwner[o];
        /* Restore the pre-registration dependency baseline (BF-11):
         * this calculation's inputs stop being declared deps, so a
         * successor calculation is not blocked/cycled by inputs it
         * never reads. Existing values keep their provenance
         * (lastCalculationId) as history. */
        if (baselineDeps[o] !== undefined) {
          /* Restore only when the current dependency list is still
           * exactly this calculation's union (baseline + inputs).
           * If the property was unregistered and re-registered (or
           * externally rewired) meanwhile, the stale baseline belongs
           * to a previous incarnation and restoring it would clobber
           * the live property's dependencies (QA round). */
          var recNow = null;
          try { recNow = registry.getProperty(o); } catch (e) { recNow = null; }
          if (recNow) {
            var expectedDeps = dedupeStrings(baselineDeps[o].concat(calc.inputs));
            var curDepsNow = recNow.dependsOn || [];
            var intactUnion = curDepsNow.length === expectedDeps.length &&
              expectedDeps.every(function (d) { return curDepsNow.indexOf(d) >= 0; });
            if (intactUnion) {
              try { registry.setDependencies(o, baselineDeps[o].slice()); } catch (e) { /* property may be gone; unregistration already succeeded */ }
            }
          }
          delete baselineDeps[o];
        }
      });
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
          unitKind: rec ? (rec.unitKind || 'absolute') : 'absolute',
          hasValue: rec ? !!rec.hasValue : false, /* stored value (a defaultValue does not count — BF-04) */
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
      /* QA round: a freshness refusal must not leave this
       * calculation's outputs sitting 'valid' behind bad inputs —
       * an outside write carrying this calculation's id (forged
       * provenance) onto an output whose declared input is
       * not-applicable-with-no-stored-value otherwise survives
       * runAll untouched, because registry stale-propagation only
       * fires on transitions. Re-stale owned valid outputs whose
       * provenance is this calculation (or manual/null). */
      function staleForgedOutputs() {
        calc.outputs.forEach(function (o) {
          try {
            var orecF = registry.getProperty(o);
            if (orecF && orecF.status === 'valid' &&
                (orecF.lastCalculationId === calc.id || orecF.lastCalculationId == null)) {
              registry.setStatus(o, 'stale');
            }
          } catch (e) { /* trace already records the refusal */ }
        });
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
          if (graph.cyclicSet && graph.cyclicSet[calc.outputs[ci]]) { cyclicOut = calc.outputs[ci]; break; }
        }
      }
      if (cyclicOut) {
        var cyc = null;
        (graph.cycles || []).forEach(function (c) { if (!cyc && c.indexOf(cyclicOut) >= 0) cyc = c; });
        var label = cyc ? cyc.join(' → ') + ' → ' + cyc[0] : cyclicOut;
        return finish('skipped', 'circular dependency: ' + label);
      }
      if (graph && graph.pos && calc.outputs.every(function (o) { return graph.pos[o] === undefined; })) {
        return finish('skipped', 'blocked by a circular dependency upstream');
      }
      /* 2. Freshness re-check (A36): inputs must be valid/not-applicable. */
      for (var ii = 0; ii < calc.inputs.length; ii++) {
        var irec = registry.getProperty(calc.inputs[ii]);
        if (!irec) { staleForgedOutputs(); return finish('skipped', 'input "' + calc.inputs[ii] + '" is not registered'); }
        if (irec.status !== 'valid' && irec.status !== 'not-applicable') {
          staleForgedOutputs();
          return finish('skipped', 'input "' + calc.inputs[ii] + '" is ' + irec.status);
        }
        /* BF-04 at declaration level (10x audit R5): a declared
         * input that is not-applicable with no stored value can
         * never satisfy this calculation's contract — refuse
         * before running, even if the run function would not read
         * it. The ctx.get read guard remains as defence in depth
         * for inputs mutated mid-run. */
        if (irec.status === 'not-applicable' && !irec.hasValue) {
          staleForgedOutputs();
          return finish('skipped', 'input "' + calc.inputs[ii] + '" is not-applicable with no stored value');
        }
      }
      /* 2b. A not-applicable output is never overwritten (BF-04):
       * silently replacing an explicit not-applicable with a valid
       * number would invent a result the model declared absent. */
      for (var oi = 0; oi < calc.outputs.length; oi++) {
        var orecN = registry.getProperty(calc.outputs[oi]);
        if (orecN && orecN.status === 'not-applicable') {
          return finish('skipped', 'output "' + calc.outputs[oi] + '" is not-applicable');
        }
      }
      /* 3. Unchanged-skip: identical inputs + outputs still valid under
       * this calculation's provenance AND still holding the values
       * this calculation last wrote (BF-04: an outside write carrying
       * this calculation's id must not masquerade as its own result —
       * value mismatch forces a corrective re-run). */
      var snapKey = stableStringify(trace.inputs);
      if (calc.lastSnapshot === snapKey && calc.lastOutputs) {
        var outsValid = calc.outputs.every(function (o) {
          var orec = registry.getProperty(o);
          return orec && orec.status === 'valid' && orec.lastCalculationId === calc.id &&
            calc.lastOutputs[o] === stableStringify(registry.getValue(o));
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
           * violating run function mutates the registry mid-run. */
          var snapIn = trace.inputs[pid];
          /* BF-04: a not-applicable input with no STORED value must
           * not be read as its defaultValue — that silently computes
           * on a placeholder and saves the result as valid. A stored
           * value under not-applicable remains readable (explicit
           * data); an unstored one is a guarded error. */
          if (snapIn.status === 'not-applicable' && !snapIn.hasValue) {
            throw new Error('calculation "' + calc.id + '" read input "' + safeLabel(pid) +
              '" which is not-applicable and has no stored value');
          }
          return clonePlain(snapIn.value);
        },
        getIn: function (pid, unit) {
          if (!inputsSet[pid]) throw new Error('calculation "' + calc.id + '" requested undeclared input "' + safeLabel(pid) + '"');
          /* BF-04: convert FROM THE SNAPSHOT, never the live
           * registry — mid-run writes cannot make the trace and the
           * values actually used disagree (A4 closed for getIn too;
           * previously this delegated to registry.getValueIn live).
           * Returns the converted number; conversion problems are
           * guarded calculation errors (throws). */
          var snapIn2 = trace.inputs[pid];
          if (snapIn2.status === 'not-applicable' && !snapIn2.hasValue) {
            throw new Error('calculation "' + calc.id + '" read input "' + safeLabel(pid) +
              '" which is not-applicable and has no stored value');
          }
          var api2 = depsApi();
          if (!api2 || typeof api2.convert !== 'function') {
            throw new Error('calculation "' + calc.id + '" cannot convert input "' + safeLabel(pid) + '": unit converter unavailable');
          }
          var conv = snapIn2.unitKind === 'delta'
            ? api2.convertDelta(snapIn2.value, snapIn2.unit, unit)
            : api2.convert(snapIn2.value, snapIn2.unit, unit);
          if (!conv.ok) {
            throw new Error('cannot convert input "' + safeLabel(pid) + '" from ' + snapIn2.unit + ': ' + conv.error);
          }
          return conv.value;
        }
      };
      var result, runError = null;
      try { result = calc.run(ctx); } catch (e) { runError = e; }
      var errors = [];
      if (runError) {
        errors.push(safeMessage(runError));
      } else {
        /* 5. Normalize + validate BEFORE any write (BF-09): a
         * multi-output calculation is atomic — a missing or invalid
         * output fails the whole block with nothing written, never a
         * half-new/half-old pair. Null/undefined/non-finite results
         * are not values any dataType can hold, and a Promise is not
         * a synchronous result: swallow its rejection so it can
         * never surface as an unhandled rejection (BF-12). */
        var values = Object.create(null);
        function swallowThenable(v) {
          try { v.then(function () {}, function () {}); } catch (e) { /* already failing honestly */ }
        }
        function resultProblem(o, v) {
          if (v === null || v === undefined) {
            return 'returned ' + (v === null ? 'null' : 'undefined') + ' for output "' + o + '"';
          }
          if (typeof v === 'number' && !Number.isFinite(v)) {
            return 'returned a non-finite number for output "' + o + '"';
          }
          if (v && (typeof v === 'object' || typeof v === 'function') && typeof v.then === 'function') {
            swallowThenable(v);
            return 'returned a Promise for output "' + o + '" (async run functions are not supported)';
          }
          return null;
        }
        if (calc.outputs.length === 1) {
          var singleProblem = resultProblem(calc.outputs[0], result);
          if (singleProblem) errors.push(singleProblem); else values[calc.outputs[0]] = result;
        } else if (result && typeof result === 'object' && !Array.isArray(result) && typeof result.then !== 'function') {
          calc.outputs.forEach(function (o) {
            if (Object.prototype.hasOwnProperty.call(result, o)) {
              var rv = result[o]; /* QA round: read ONCE — a second read could return a Promise that bypasses swallowThenable */
              var pv = resultProblem(o, rv);
              if (pv) errors.push(pv); else values[o] = rv;
            } else {
              errors.push('multi-output calculation "' + calc.id + '" did not return output "' + o + '"');
            }
          });
        } else {
          if (result && typeof result.then === 'function') swallowThenable(result);
          errors.push('multi-output calculation "' + calc.id + '" must return an object keyed by output id');
        }
        /* 6a. Pre-validate against the registry contract BEFORE any
         * write (QA round): value constraints/type, dependency
         * freshness, output existence, and the not-applicable output
         * rule RE-CHECKED after the run (an impure run() can set its
         * own output not-applicable mid-run; step 2b ran before it).
         * Without this, a registry-level rejection on a later output
         * left earlier outputs holding new values — a half-new block
         * marked error, trace included. */
        if (!errors.length) {
          calc.outputs.forEach(function (o) {
            var recPre = null;
            try { recPre = registry.getProperty(o); } catch (e) { recPre = null; }
            if (!recPre) { errors.push('output "' + o + '" is not registered'); return; }
            if (recPre.status === 'not-applicable') {
              errors.push('output "' + o + '" is not-applicable (set during the run) — refusing to overwrite it with a calculated value');
              return;
            }
            if (typeof registry.validateValue === 'function') {
              var chkPre = registry.validateValue(o, values[o]);
              if (!chkPre || !chkPre.ok) {
                errors.push('writing "' + o + '": ' + (chkPre && chkPre.error ? chkPre.error : 'validation failed'));
              }
            }
            (recPre.dependsOn || []).forEach(function (depId) {
              var depRecPre = registry.getProperty(depId);
              if (!depRecPre) errors.push('writing "' + o + '": dependency "' + depId + '" is not registered');
              else if (depRecPre.status !== 'valid' && depRecPre.status !== 'not-applicable') {
                errors.push('writing "' + o + '": dependency "' + depId + '" is ' + depRecPre.status);
              }
            });
          });
        }
        /* 6. Write through the registry contract (freshness + validation
         * + provenance all enforced there) — only once every output
         * has validated. Prior values are snapshotted so a failed
         * write mid-block rolls earlier outputs back (best effort:
         * a previous absence cannot be un-written, but the error
         * marking below still applies to the whole block). */
        if (!errors.length) {
          var prevSnapshots = Object.create(null);
          calc.outputs.forEach(function (o) {
            var r0 = registry.getProperty(o);
            prevSnapshots[o] = r0 ? { hasValue: !!r0.hasValue, value: clonePlain(r0.value) } : null;
          });
          var writtenOutputs = [];
          calc.outputs.forEach(function (o) {
            var w = registry.setCalculatedValue(o, values[o], calc.id);
            if (!w || !w.ok) {
              errors.push('writing "' + o + '": ' + (w && w.error ? w.error : 'unknown write failure'));
            } else {
              writtenOutputs.push(o);
              var orec2 = registry.getProperty(o);
              trace.outputs[o] = { value: clonePlain(values[o]), unit: orec2 ? orec2.unit : null };
              if (w.unchanged) trace.unchanged = true;
            }
          });
          if (errors.length) {
            writtenOutputs.forEach(function (o) {
              var pv = prevSnapshots[o];
              if (pv && pv.hasValue) {
                try {
                  var rb = registry.setCalculatedValue(o, clonePlain(pv.value), calc.id);
                  if (rb && rb.ok) delete trace.outputs[o];
                } catch (e) { /* best-effort rollback */ }
              }
            });
          }
        }
        if (!errors.length) {
          /* Remember exactly what was written so the unchanged-skip
           * can detect later forged writes (BF-04). */
          calc.lastOutputs = {};
          calc.outputs.forEach(function (o) { calc.lastOutputs[o] = stableStringify(values[o]); });
        }
      }
      trace.errors = errors;
      if (errors.length) {
        /* BF-09: on any failure the whole block is in error —
         * outputs already written in this attempt are marked too,
         * so no consumer can read a half-updated pair as valid. */
        calc.outputs.forEach(function (o) {
          try { registry.setStatus(o, 'error'); } catch (e) { /* trace already records the failure */ }
        });
        return finish('error', null);
      }
      calc.lastSnapshot = snapKey;
      return finish('ok', null);
    }

    /* Re-assert scheduler-declared dependencies (BF-11): external
     * setDependencies calls or property re-registration can drop
     * them, after which input changes would no longer stale the
     * outputs and stale results could sit 'valid'. Healing before
     * the graph build keeps ordering and freshness truthful. */
    function healDeps() {
      calcs.forEach(function (calc) {
        calc.outputs.forEach(function (o) {
          var rec = null;
          try { rec = registry.getProperty(o); } catch (e) { rec = null; }
          if (!rec) return;
          var cur = rec.dependsOn || [];
          var missing = calc.inputs.some(function (pid) { return cur.indexOf(pid) < 0; });
          if (missing) {
            try { registry.setDependencies(o, dedupeStrings(cur.concat(calc.inputs))); }
            catch (e) { /* a hostile registry fails the attempt honestly later */ }
          }
        });
      });
    }

    function buildGraph() {
      var G = graphApi();
      if (!G) return { graph: null, error: 'dependency graph module (PID_GRAPH) is not available' };
      var g = G.build(registry.listProperties());
      if (!g.ok) return { graph: null, error: g.error };
      /* Lookup maps (BF-13): per-attempt indexOf scans over order/
       * cyclic made long chains quadratic; attempts now do O(1)
       * position/cycle membership tests. */
      var pos = Object.create(null);
      (g.order || []).forEach(function (pid, idx) { pos[pid] = idx; });
      var cyclicSet = Object.create(null);
      (g.cyclic || []).forEach(function (pid) { cyclicSet[pid] = true; });
      g.pos = pos;
      g.cyclicSet = cyclicSet;
      return { graph: g };
    }

    function runAll() {
      if (!usable) return fail('scheduler has no valid registry');
      if (running) return fail('scheduler is already running (reentrant execution refused)');
      healDeps();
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
          /* Defence in depth (QA round): never execute a calculation
           * that is no longer the registered incarnation for its id. */
          if (calcById[entry.calc.id] !== entry.calc) return;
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
      healDeps();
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
      if (typeof propertyId !== 'string') return null; /* ids are strings; coercing a hostile object as a key could throw (audit R6) */
      /* The owning calculation's latest RUN (ok/error) wins (BF-10):
       * after a failed run the honest answer is the error trace, not
       * an older ok trace; a later unchanged-skip did not produce the
       * current value, so it never shadows the run that did.
       * Properties with no owning calculation fall back to any trace
       * that wrote them. */
      var owner = outputOwner[propertyId];
      var i, t;
      if (owner !== undefined) {
        for (i = traces.length - 1; i >= 0; i--) {
          t = traces[i];
          if (t.calculationId === owner && t.status !== 'skipped') return clonePlain(t);
        }
        for (i = traces.length - 1; i >= 0; i--) {
          if (traces[i].calculationId === owner) return clonePlain(traces[i]);
        }
        /* Registered successor has not run yet: its honest answer
         * is null, never the departed owner's trace (QA-07 — the
         * BF-10 fallback below applies only with NO current owner;
         * with no owner the value's provenance still names the
         * departed calc, so its trace stays truthful). */
        return null;
      }
      for (i = traces.length - 1; i >= 0; i--) {
        if (Object.prototype.hasOwnProperty.call(traces[i].outputs, propertyId)) return clonePlain(traces[i]);
      }
      return null;
    }
    function clearTraces() { traces = []; seq = 0; }

    /* Bulk teardown for drawing loads (adapter P4-01): unregister
     * every calculation (baseline restore per calc, as usual) and
     * drop all traces — the registry they wrote into is about to
     * be cleared, so keeping calcs/traces would orphan both.
     * Listeners survive (app-level, like scenario inputs);
     * calculation owners re-register after the load. */
    function clearCalculations() {
      if (!usable) return fail('scheduler has no valid registry');
      if (running) return fail('scheduler is already running (registration changes refused during execution)');
      var cleared = 0;
      calcs.slice().forEach(function (calc) {
        var r = unregisterCalculation(calc.id);
        if (r && r.ok) cleared++;
      });
      if (calcs.length) {
        return { ok: false, error: 'clearCalculations: ' + calcs.length + ' calculation(s) could not be unregistered', cleared: cleared };
      }
      traces = []; seq = 0;
      return { ok: true, cleared: cleared };
    }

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
      clearCalculations: clearCalculations,
      subscribe: subscribe
    };
  }

  var api = { createScheduler: createScheduler };
  global.PID_SCHEDULER = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
