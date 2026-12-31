/* Universal Engineering Dependency Engine — Phase 1: Property Registry.
 *
 * Pure and DOM-free (window.PID_DEPS / module.exports), like calc.js and
 * fluids.js. Implements the registry subsystem of
 * DEPENDENCY_ENGINE_PLAN.md §3.1 (see also
 * docs/dependency-engine-phase0-inspection.md):
 *
 *   - property registration with unique ID, name/description, owner,
 *     data type, engineering unit and classification
 *     (input / derived / reference / constant — plan §2; a stored
 *     default is a user-editable Input, never automatically Constant)
 *   - values + defaults, per-property validation (data type, deep
 *     plain-data shape, and min/max/enum constraints; constants
 *     cannot be changed, reset, or unregistered)
 *   - units: metric is the primary unit system, imperial secondary
 *     (project decision, Assumptions.md A34). A property's unit must
 *     be in the curated UNITS table; its unitSystem is derived from
 *     the table. Values are stored in the declared unit — conversion
 *     and display-system handling belong to later phases.
 *   - statuses (valid / stale / missing / calculating / error /
 *     not-applicable); a derived property registered without a value
 *     starts 'missing' — 'stale' is reserved for invalidation of a
 *     previously valid value (Phase 2/3)
 *   - upstream dependency declarations (dependsOn; the plan §4 JSON
 *     spelling depends_on is accepted on registration) stored as
 *     metadata — graph traversal/cycles are Phase 2, scheduling and
 *     traceability are Phase 3
 *
 * The core is deliberately generic: IDs are opaque strings chosen by
 * the caller (the Phase 4 app adapter will namespace them per element
 * owner), and no HVAC knowledge lives here (plan §9). Mutations
 * return {ok:true, …} or {ok:false, error} in the repo idiom
 * (cf. PID_FLUIDS.properties); getters return copies or null.
 */
(function (global) {
  'use strict';

  var CLASSIFICATIONS = ['input', 'derived', 'reference', 'constant'];
  var STATUSES = ['valid', 'stale', 'missing', 'calculating', 'error', 'not-applicable'];
  var DATA_TYPES = ['number', 'string', 'boolean', 'array', 'object', 'any'];
  var PRIMARY_UNIT_SYSTEM = 'metric';
  var UNIT_SYSTEMS = ['metric', 'imperial'];
  /* Curated unit table (Phase 1): symbol -> {system, dimension}.
   * Metric primary, imperial secondary. Includes the exact unit
   * strings already used by PID_EQUIPMENT fields ('m³/h', 'kW',
   * 'kPa', '—', 'gpm/√psi', …) plus ASCII aliases ('m3/h', 'kg/m3').
   * Dimension is metadata for later conversion work; registration
   * validates membership and derives unitSystem. Dimensionless
   * units ('—', '%') belong to the primary (metric) set. */
  var UNITS = {
    'mm': { system: 'metric', dimension: 'length' }, 'cm': { system: 'metric', dimension: 'length' },
    'm': { system: 'metric', dimension: 'length' },
    'm²': { system: 'metric', dimension: 'area' }, 'm2': { system: 'metric', dimension: 'area' },
    'm³': { system: 'metric', dimension: 'volume' }, 'm3': { system: 'metric', dimension: 'volume' },
    'L': { system: 'metric', dimension: 'volume' },
    'm³/h': { system: 'metric', dimension: 'flow' }, 'm3/h': { system: 'metric', dimension: 'flow' },
    'm³/s': { system: 'metric', dimension: 'flow' }, 'L/s': { system: 'metric', dimension: 'flow' },
    'L/min': { system: 'metric', dimension: 'flow' },
    'm/s': { system: 'metric', dimension: 'velocity' },
    'Pa': { system: 'metric', dimension: 'pressure' }, 'kPa': { system: 'metric', dimension: 'pressure' },
    'MPa': { system: 'metric', dimension: 'pressure' }, 'bar': { system: 'metric', dimension: 'pressure' },
    'mbar': { system: 'metric', dimension: 'pressure' },
    '°C': { system: 'metric', dimension: 'temperature' }, 'K': { system: 'metric', dimension: 'temperature' },
    'W': { system: 'metric', dimension: 'power' }, 'kW': { system: 'metric', dimension: 'power' },
    'MW': { system: 'metric', dimension: 'power' },
    'kJ': { system: 'metric', dimension: 'energy' }, 'MJ': { system: 'metric', dimension: 'energy' },
    'kg': { system: 'metric', dimension: 'mass' },
    'kg/m³': { system: 'metric', dimension: 'density' }, 'kg/m3': { system: 'metric', dimension: 'density' },
    'Pa·s': { system: 'metric', dimension: 'viscosity-dynamic' },
    'mPa·s': { system: 'metric', dimension: 'viscosity-dynamic' },
    'm²/s': { system: 'metric', dimension: 'viscosity-kinematic' },
    'm2/s': { system: 'metric', dimension: 'viscosity-kinematic' },
    'm/s²': { system: 'metric', dimension: 'acceleration' },
    'm/s2': { system: 'metric', dimension: 'acceleration' },
    '°': { system: 'metric', dimension: 'angle' },
    '—': { system: 'metric', dimension: 'dimensionless' },
    '%': { system: 'metric', dimension: 'dimensionless' },
    'in': { system: 'imperial', dimension: 'length' }, 'ft': { system: 'imperial', dimension: 'length' },
    'ft³': { system: 'imperial', dimension: 'volume' }, 'ft3': { system: 'imperial', dimension: 'volume' },
    'gal': { system: 'imperial', dimension: 'volume' },
    'gpm': { system: 'imperial', dimension: 'flow' },
    'ft³/min': { system: 'imperial', dimension: 'flow' }, 'CFM': { system: 'imperial', dimension: 'flow' },
    'ft/s': { system: 'imperial', dimension: 'velocity' },
    'psi': { system: 'imperial', dimension: 'pressure' },
    '°F': { system: 'imperial', dimension: 'temperature' },
    'hp': { system: 'imperial', dimension: 'power' }, 'BTU/h': { system: 'imperial', dimension: 'power' },
    'lb': { system: 'imperial', dimension: 'mass' },
    'lb/ft³': { system: 'imperial', dimension: 'density' },
    'cP': { system: 'imperial', dimension: 'viscosity-dynamic' },
    'gpm/√psi': { system: 'imperial', dimension: 'flow-coefficient' }
  };

  function isKnownUnit(unit) {
    return typeof unit === 'string' && Object.prototype.hasOwnProperty.call(UNITS, unit);
  }

  function unitSystemOf(unit) { return isKnownUnit(unit) ? UNITS[unit].system : null; }
  var RESERVED_IDS = { '__proto__': 1, 'constructor': 1, 'prototype': 1 };

  function isNonEmptyString(v) { return typeof v === 'string' && v.length > 0; }

  function clone(v) {
    if (v === null || typeof v !== 'object') return v;
    try { return JSON.parse(JSON.stringify(v)); } catch (e) { return v; }
  }

  function typeProblem(value, dataType) {
    var t = dataType || 'any';
    if (t === 'any') return null;
    if (t === 'number') return (typeof value === 'number' && Number.isFinite(value)) ? null
      : 'expected a finite number';
    if (t === 'string') return typeof value === 'string' ? null : 'expected a string';
    if (t === 'boolean') return typeof value === 'boolean' ? null : 'expected a boolean';
    if (t === 'array') return Array.isArray(value) ? null : 'expected an array';
    if (t === 'object') return (value !== null && typeof value === 'object' && !Array.isArray(value)) ? null
      : 'expected an object';
    return 'unknown data type';
  }

  function enumHas(enumArr, value) {
    if (enumArr.indexOf(value) >= 0) return true;
    if (value !== null && typeof value === 'object') {
      var sv = JSON.stringify(value);
      return enumArr.some(function (e) {
        return e !== null && typeof e === 'object' && JSON.stringify(e) === sv;
      });
    }
    return false;
  }

  function constraintProblem(value, constraints) {
    if (!constraints) return null;
    if (Array.isArray(constraints.enum) && !enumHas(constraints.enum, value)) {
      return 'value is not one of the allowed enum values';
    }
    if (typeof value === 'number') {
      if (constraints.min != null && value < constraints.min) return 'value is below the minimum (' + constraints.min + ')';
      if (constraints.max != null && value > constraints.max) return 'value is above the maximum (' + constraints.max + ')';
    }
    return null;
  }

  /* Deep plain-data shape: the registry stores values by JSON-cloning,
   * so anything JSON cannot represent faithfully (non-finite numbers,
   * undefined/function/symbol/bigint members, class instances such as
   * Date, circular structures, sparse holes) is rejected here instead
   * of being silently mangled into nulls, dropped keys, or strings. */
  function plainDataProblem(value, seen) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? null : 'numbers must be finite';
    if (Array.isArray(value)) {
      if (seen.indexOf(value) >= 0) return 'circular references are not allowed';
      seen.push(value);
      for (var i = 0; i < value.length; i++) {
        var ap = plainDataProblem(value[i], seen);
        if (ap) { seen.pop(); return ap; }
      }
      seen.pop();
      return null;
    }
    if (typeof value === 'object') {
      var proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return 'objects must be plain data';
      if (seen.indexOf(value) >= 0) return 'circular references are not allowed';
      seen.push(value);
      var keys = Object.keys(value);
      for (var j = 0; j < keys.length; j++) {
        var op = plainDataProblem(value[keys[j]], seen);
        if (op) { seen.pop(); return op; }
      }
      seen.pop();
      return null;
    }
    return 'unsupported value type: ' + typeof value;
  }

  function valueProblem(value, dataType, constraints) {
    if (value === undefined) return 'value must not be undefined (omit it instead)';
    var plainProblem = plainDataProblem(value, []);
    if (plainProblem) return plainProblem;
    return typeProblem(value, dataType) || constraintProblem(value, constraints);
  }

  /* One independent registry. The Phase 4 adapter will own one per
   * drawing/app; tests create throwaway instances. */
  function createRegistry() {
    var props = Object.create(null);
    var order = [];

    function copyOf(rec) {
      if (!rec) return null;
      return {
        id: rec.id, name: rec.name, description: rec.description, ownerId: clone(rec.ownerId),
        dataType: rec.dataType, unit: rec.unit, unitSystem: rec.unitSystem, classification: rec.classification,
        value: clone(rec.value), defaultValue: clone(rec.defaultValue),
        hasValue: rec.hasValue, hasDefault: rec.hasDefault,
        constraints: clone(rec.constraints), dependsOn: rec.dependsOn.slice(),
        calculationId: clone(rec.calculationId), assumptions: clone(rec.assumptions),
        references: clone(rec.references), status: rec.status
      };
    }

    function registerProperty(def) {
      if (!def || typeof def !== 'object') return { ok: false, error: 'property definition must be an object' };
      var id = def.id;
      if (!isNonEmptyString(id)) return { ok: false, error: 'property id must be a non-empty string' };
      if (RESERVED_IDS[id]) return { ok: false, error: 'property id "' + id + '" is reserved' };
      if (props[id]) return { ok: false, error: 'property "' + id + '" is already registered' };
      if (CLASSIFICATIONS.indexOf(def.classification) < 0) {
        return { ok: false, error: 'classification must be one of ' + CLASSIFICATIONS.join(', ') };
      }
      var dataType = def.dataType || 'any';
      if (DATA_TYPES.indexOf(dataType) < 0) {
        return { ok: false, error: 'dataType must be one of ' + DATA_TYPES.join(', ') };
      }
      var unit = def.unit != null ? def.unit : null;
      if (unit !== null && !isKnownUnit(unit)) {
        return { ok: false, error: 'unknown unit "' + unit + '" (metric primary, imperial secondary — see PID_DEPS.UNITS)' };
      }
      var dependsOn = def.dependsOn != null ? def.dependsOn : def.depends_on;
      var deps = [];
      if (dependsOn != null) {
        if (!Array.isArray(dependsOn)) return { ok: false, error: 'dependsOn must be an array of property ids' };
        for (var i = 0; i < dependsOn.length; i++) {
          if (!isNonEmptyString(dependsOn[i])) return { ok: false, error: 'dependsOn entries must be non-empty strings' };
          if (dependsOn[i] === id) return { ok: false, error: 'property "' + id + '" cannot depend on itself' };
          if (deps.indexOf(dependsOn[i]) < 0) deps.push(dependsOn[i]);
        }
      }
      var constraints = null;
      if (def.constraints != null) {
        if (typeof def.constraints !== 'object' || Array.isArray(def.constraints)) {
          return { ok: false, error: 'constraints must be an object (min/max/enum)' };
        }
        constraints = {};
        if (def.constraints.min != null) {
          if (typeof def.constraints.min !== 'number' || !Number.isFinite(+def.constraints.min)) {
            return { ok: false, error: 'constraint min must be a finite number' };
          }
          constraints.min = +def.constraints.min;
        }
        if (def.constraints.max != null) {
          if (typeof def.constraints.max !== 'number' || !Number.isFinite(+def.constraints.max)) {
            return { ok: false, error: 'constraint max must be a finite number' };
          }
          constraints.max = +def.constraints.max;
        }
        if (constraints.min != null && constraints.max != null && constraints.min > constraints.max) {
          return { ok: false, error: 'constraint min is greater than max' };
        }
        if (def.constraints.enum != null) {
          if (!Array.isArray(def.constraints.enum)) return { ok: false, error: 'constraint enum must be an array' };
          if (def.constraints.enum.length === 0) return { ok: false, error: 'constraint enum must not be empty' };
          constraints.enum = clone(def.constraints.enum);
        }
      }
      var status = def.status;
      if (status != null && STATUSES.indexOf(status) < 0) {
        return { ok: false, error: 'status must be one of ' + STATUSES.join(', ') };
      }
      var hasValue = Object.prototype.hasOwnProperty.call(def, 'value');
      var hasDefault = Object.prototype.hasOwnProperty.call(def, 'defaultValue');
      if (status === 'valid' && !hasValue && !hasDefault) {
        return { ok: false, error: 'status "valid" requires a value or a defaultValue' };
      }
      if (hasValue) {
        var vp = valueProblem(def.value, dataType, constraints);
        if (vp) return { ok: false, error: 'invalid value for "' + id + '": ' + vp };
      }
      if (hasDefault) {
        var dp = valueProblem(def.defaultValue, dataType, constraints);
        if (dp) return { ok: false, error: 'invalid defaultValue for "' + id + '": ' + dp };
      }
      var rec = {
        id: id,
        name: isNonEmptyString(def.name) ? def.name : id,
        description: typeof def.description === 'string' ? def.description : '',
        ownerId: def.ownerId != null ? def.ownerId : null,
        dataType: dataType,
        unit: unit,
        unitSystem: unit ? UNITS[unit].system : null,
        classification: def.classification,
        value: hasValue ? clone(def.value) : null,
        defaultValue: hasDefault ? clone(def.defaultValue) : null,
        hasValue: hasValue,
        hasDefault: hasDefault,
        constraints: constraints,
        dependsOn: deps,
        calculationId: def.calculationId != null ? def.calculationId
          : (def.calculation_id != null ? def.calculation_id : null),
        assumptions: def.assumptions != null ? clone(def.assumptions) : null,
        references: def.references != null ? clone(def.references) : null,
        status: status || ((hasValue || hasDefault) ? 'valid' : 'missing')
      };
      props[id] = rec;
      order.push(id);
      return { ok: true, property: copyOf(rec) };
    }

    function getProperty(id) {
      return props[id] ? copyOf(props[id]) : null;
    }

    function hasProperty(id) { return !!props[id]; }

    function getValue(id) {
      var rec = props[id];
      if (!rec) return null;
      if (rec.hasValue) return clone(rec.value);
      return rec.hasDefault ? clone(rec.defaultValue) : null;
    }

    function validateValue(id, value) {
      var rec = props[id];
      if (!rec) return { ok: false, error: 'unknown property "' + id + '"' };
      var problem = valueProblem(value, rec.dataType, rec.constraints);
      return problem ? { ok: false, error: 'invalid value for "' + id + '": ' + problem } : { ok: true };
    }

    function setValue(id, value) {
      var rec = props[id];
      if (!rec) return { ok: false, error: 'unknown property "' + id + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be changed' };
      }
      var check = validateValue(id, value);
      if (!check.ok) return check;
      rec.value = clone(value);
      rec.hasValue = true;
      rec.status = 'valid';
      return { ok: true, property: copyOf(rec) };
    }

    function setStatus(id, status) {
      var rec = props[id];
      if (!rec) return { ok: false, error: 'unknown property "' + id + '"' };
      if (STATUSES.indexOf(status) < 0) {
        return { ok: false, error: 'status must be one of ' + STATUSES.join(', ') };
      }
      rec.status = status;
      return { ok: true, property: copyOf(rec) };
    }

    function resetValue(id) {
      var rec = props[id];
      if (!rec) return { ok: false, error: 'unknown property "' + id + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be reset' };
      }
      rec.value = rec.hasDefault ? clone(rec.defaultValue) : null;
      rec.hasValue = rec.hasDefault;
      rec.status = rec.hasDefault ? 'valid' : 'missing';
      return { ok: true, property: copyOf(rec) };
    }

    function unregisterProperty(id) {
      if (!props[id]) return { ok: false, error: 'unknown property "' + id + '"' };
      if (props[id].classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be unregistered' };
      }
      delete props[id];
      order.splice(order.indexOf(id), 1);
      return { ok: true };
    }

    function listProperties(classification) {
      return order.filter(function (id) {
        return classification == null || props[id].classification === classification;
      }).map(function (id) { return copyOf(props[id]); });
    }

    return {
      registerProperty: registerProperty,
      getProperty: getProperty,
      hasProperty: hasProperty,
      getValue: getValue,
      setValue: setValue,
      setStatus: setStatus,
      validateValue: validateValue,
      resetValue: resetValue,
      unregisterProperty: unregisterProperty,
      listProperties: listProperties
    };
  }

  var api = {
    createRegistry: createRegistry,
    CLASSIFICATIONS: CLASSIFICATIONS,
    STATUSES: STATUSES,
    DATA_TYPES: DATA_TYPES,
    PRIMARY_UNIT_SYSTEM: PRIMARY_UNIT_SYSTEM,
    UNIT_SYSTEMS: UNIT_SYSTEMS,
    UNITS: UNITS,
    isKnownUnit: isKnownUnit,
    unitSystemOf: unitSystemOf
  };
  global.PID_DEPS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
