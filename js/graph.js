/* Dependency graph — Phase 2 (PID_GRAPH).
 *
 * Pure, DOM-free, read-only analysis over property dependency metadata:
 * topological ordering, cycle reporting, upstream/downstream traversal,
 * and dangling-dependency reporting. It consumes plain property-like
 * records ({id, dependsOn}) — e.g. PID_DEPS registry listProperties()
 * copies — and never mutates them. The registry stays the authority on
 * values and invalidation (Phase 1); this module only answers questions
 * about shape ("what depends on what, in what order, what is circular,
 * what is missing"). Calculation execution is Phase 3.
 *
 * Conventions:
 * - Deterministic: ready sets are seeded in input order (stable FIFO);
 *   traversals and cycle reports follow input/declared order.
 * - `order` lists acyclic nodes dependencies-first; nodes in cycles —
 *   and everything downstream of a cycle — are excluded and reported
 *   via `cycles` / `cyclic`.
 * - Dangling dependencies (dependsOn ids not in the set, allowed by
 *   the Phase 1 registry as forward references) do not block ordering;
 *   they are reported in `dangling`.
 * - Garbage input returns {ok:false, error}; build never throws.
 */
(function (global) {
  'use strict';

  function isNonEmptyString(v) { return typeof v === 'string' && v.length > 0; }

  function build(properties) {
    try {
      return buildGraph(properties);
    } catch (e) {
      var msg;
      try { msg = String(e && e.message ? e.message : e); }
      catch (e2) { msg = 'unprintable error'; }
      return { ok: false, error: 'build: invalid input (' + msg + ')' };
    }
  }

  function buildGraph(properties) {
    if (!Array.isArray(properties)) {
      return { ok: false, error: 'build: properties must be an array of {id, dependsOn}' };
    }
    var ids = [];
    var indexOf = Object.create(null);
    var depsOf = Object.create(null);        /* id -> declared deps (deduped, declared order) */
    var dependentsOf = Object.create(null);  /* id -> [dependent ids, input order] */
    var i, j;
    for (i = 0; i < properties.length; i++) {
      var p = properties[i];
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        return { ok: false, error: 'build: entry ' + i + ' must be an object with id and dependsOn' };
      }
      if (!isNonEmptyString(p.id)) {
        return { ok: false, error: 'build: entry ' + i + ' has no valid id (non-empty string required)' };
      }
      if (indexOf[p.id] !== undefined) {
        return { ok: false, error: 'build: duplicate property id "' + p.id + '"' };
      }
      var declared = p.dependsOn == null ? [] : p.dependsOn;
      if (!Array.isArray(declared)) {
        return { ok: false, error: 'build: dependsOn of "' + p.id + '" must be an array of property ids' };
      }
      var deps = [];
      var seenDep = Object.create(null);
      for (j = 0; j < declared.length; j++) {
        if (!isNonEmptyString(declared[j])) {
          return { ok: false, error: 'build: dependsOn of "' + p.id + '" entry ' + j + ' must be a non-empty string' };
        }
        if (!seenDep[declared[j]]) { seenDep[declared[j]] = true; deps.push(declared[j]); }
      }
      indexOf[p.id] = ids.length;
      ids.push(p.id);
      depsOf[p.id] = deps;
      dependentsOf[p.id] = [];
    }
    /* Reverse edges (registered deps only) + dangling report. */
    var dangling = [];
    ids.forEach(function (id) {
      depsOf[id].forEach(function (d) {
        if (dependentsOf[d]) dependentsOf[d].push(id);
        else dangling.push({ id: id, missing: d });
      });
    });

    /* ---- Cycles: Kosaraju SCCs (iterative; deep chains cannot overflow) ---- */
    function registeredDeps(id) {
      return depsOf[id].filter(function (d) { return dependentsOf[d] !== undefined; });
    }
    var visited = Object.create(null);
    var finish = [];
    ids.forEach(function (root) {
      if (visited[root]) return;
      var stack = [{ id: root, deps: registeredDeps(root), childIdx: 0 }];
      visited[root] = true;
      while (stack.length) {
        var frame = stack[stack.length - 1];
        if (frame.childIdx < frame.deps.length) {
          var nb = frame.deps[frame.childIdx++];
          if (!visited[nb]) {
            visited[nb] = true;
            stack.push({ id: nb, deps: registeredDeps(nb), childIdx: 0 });
          }
        } else {
          finish.push(frame.id);
          stack.pop();
        }
      }
    });
    var assigned = Object.create(null);
    var cycles = [];
    var cyclicSet = Object.create(null);
    for (var fi = finish.length - 1; fi >= 0; fi--) {
      var seed = finish[fi];
      if (assigned[seed]) continue;
      var comp = [];
      var stack2 = [seed];
      assigned[seed] = true;
      while (stack2.length) {
        var cur = stack2.pop();
        comp.push(cur);
        dependentsOf[cur].forEach(function (dep) {
          if (!assigned[dep]) { assigned[dep] = true; stack2.push(dep); }
        });
      }
      var isCycle = comp.length > 1 || registeredDeps(comp[0]).indexOf(comp[0]) >= 0;
      if (isCycle) {
        comp.forEach(function (id) { cyclicSet[id] = true; });
        cycles.push(cyclePath(comp));
      }
    }
    /* Deterministic: cycles ordered by first member's input position;
     * each cycle path starts at its earliest-input member. */
    cycles.sort(function (a, b) { return indexOf[a[0]] - indexOf[b[0]]; });
    var cyclic = ids.filter(function (id) { return cyclicSet[id]; });

    function cyclePath(comp) {
      var inComp = Object.create(null);
      comp.forEach(function (id) { inComp[id] = true; });
      comp.sort(function (a, b) { return indexOf[a] - indexOf[b]; });
      if (comp.length === 1) return comp.slice();
      /* True-loop extraction: DFS from the earliest member along
       * in-component dependsOn edges (declared order); the first node
       * (in DFS preorder) holding an edge back to the start closes a
       * real loop via its DFS-tree path. Guaranteed to exist in an SCC. */
      function inCompDeps(id) {
        return registeredDeps(id).filter(function (d) { return inComp[d]; });
      }
      var start = comp[0];
      var parent = Object.create(null);
      var seenC = Object.create(null);
      var preorder = [start];
      seenC[start] = true;
      var stack3 = [{ id: start, deps: inCompDeps(start), idx: 0 }];
      while (stack3.length) {
        var fr = stack3[stack3.length - 1];
        if (fr.idx >= fr.deps.length) { stack3.pop(); continue; }
        var nx = fr.deps[fr.idx++];
        if (!seenC[nx]) {
          seenC[nx] = true;
          parent[nx] = fr.id;
          preorder.push(nx);
          stack3.push({ id: nx, deps: inCompDeps(nx), idx: 0 });
        }
      }
      for (var pi = 0; pi < preorder.length; pi++) {
        var cand = preorder[pi];
        if (registeredDeps(cand).indexOf(start) >= 0) {
          var rev = [];
          var walk = cand;
          while (walk !== undefined) {
            rev.push(walk);
            if (walk === start) break;
            walk = parent[walk];
          }
          rev.reverse();
          return rev;
        }
      }
      return comp.slice(); /* unreachable for a true SCC; safe fallback */
    }

    /* ---- Topological order: Kahn, input-order tie-break ---- */
    var indegree = Object.create(null);
    ids.forEach(function (id) { indegree[id] = registeredDeps(id).length; });
    var queue = ids.filter(function (id) { return indegree[id] === 0; });
    var order = [];
    var qhead = 0;
    while (qhead < queue.length) {
      var cur2 = queue[qhead++];
      order.push(cur2);
      dependentsOf[cur2].forEach(function (dep) {
        indegree[dep]--;
        if (indegree[dep] === 0) queue.push(dep);
      });
    }
    /* Nodes never emitted are in cycles or downstream of cycles. */

    function traverse(startId, edgesOf) {
      if (!isNonEmptyString(startId) || dependentsOf[startId] === undefined) return [];
      var seenSet = Object.create(null);
      var out = [];
      var tq = [startId];
      var thead = 0;
      seenSet[startId] = true;
      while (thead < tq.length) {
        var cur3 = tq[thead++];
        edgesOf(cur3).forEach(function (nx) {
          if (!seenSet[nx]) { seenSet[nx] = true; out.push(nx); tq.push(nx); }
        });
      }
      return out;
    }

    return {
      ok: true,
      ids: Object.freeze(ids.slice()),
      order: Object.freeze(order),
      cycles: Object.freeze(cycles.map(function (c) { return Object.freeze(c); })),
      cyclic: Object.freeze(cyclic),
      dangling: Object.freeze(dangling.map(function (d) { return Object.freeze(d); })),
      has: function (id) { return typeof id === 'string' && dependentsOf[id] !== undefined; },
      dependenciesOf: function (id) {
        return (typeof id === 'string' && depsOf[id]) ? depsOf[id].slice() : [];
      },
      dependentsOf: function (id) {
        return (typeof id === 'string' && dependentsOf[id]) ? dependentsOf[id].slice() : [];
      },
      upstreamOf: function (id) { return traverse(id, registeredDeps); },
      downstreamOf: function (id) {
        return traverse(id, function (x) { return dependentsOf[x] || []; });
      }
    };
  }

  /* Convenience: build directly from a Phase 1 registry (or anything
   * exposing listProperties()). The graph is a snapshot — rebuild after
   * registry changes (cheap at current scales; Phase 4 may subscribe
   * to registry events to invalidate instead). */
  function fromRegistry(registry) {
    var props;
    try {
      if (!registry || typeof registry.listProperties !== 'function') {
        return { ok: false, error: 'fromRegistry: expected a registry with listProperties()' };
      }
      props = registry.listProperties();
    } catch (e) {
      var msg;
      try { msg = String(e && e.message ? e.message : e); }
      catch (e2) { msg = 'unprintable error'; }
      return { ok: false, error: 'fromRegistry: listProperties() threw: ' + msg };
    }
    return build(props);
  }

  var api = { build: build, fromRegistry: fromRegistry };
  global.PID_GRAPH = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
