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
 *     not-applicable) with policed transitions (STATUS_TRANSITIONS;
 *     same-status is a no-op): a derived property starts 'missing',
 *     'stale' is reserved for invalidation of a previously valid
 *     value; writes (setValue / setCalculatedValue) are the
 *     legitimate paths back to 'valid'
 *   - write protection: derived properties reject direct setValue
 *     and cannot be seeded with a value/default at registration —
 *     only setCalculatedValue (the scheduler's write path, Phase 3)
 *     may write them, recording provenance in lastCalculationId
 *   - change events + propagation: subscribe(listener) receives
 *     register/value/calculated/status/reset/dependencies/clear/
 *     unregister/stale events via a FIFO queue with per-listener
 *     copies; state changes and stale propagation complete before
 *     listeners run, so a recalculation inside a listener is not
 *     overwritten. Registry-level stale propagation only — graph
 *     ordering/cycle reporting (Phase 2) and calculation execution
 *     (Phase 3) remain later work
 *   - unit conversion: convert(value, fromUnit, toUnit) via
 *     per-dimension base-unit factors (temperature affine); values
 *     stay stored in their declared unit, conversion is on demand
 *     (Formula.md F18, Assumptions.md A35)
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
    'm³/h/√bar': { system: 'metric', dimension: 'flow-coefficient' },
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
    'vol%': { system: 'metric', dimension: 'dimensionless' },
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
    'cP': { system: 'metric', dimension: 'viscosity-dynamic' },
    'gpm/√psi': { system: 'imperial', dimension: 'flow-coefficient' },
    'kg/s': { system: 'metric', dimension: 'mass-flow' },
    'g/s': { system: 'metric', dimension: 'mass-flow' },
    'lb/s': { system: 'imperial', dimension: 'mass-flow' },
    'J/kg': { system: 'metric', dimension: 'specific-energy' },
    'kJ/kg': { system: 'metric', dimension: 'specific-energy' },
    'BTU/lb': { system: 'imperial', dimension: 'specific-energy' },
    'J/(kg·K)': { system: 'metric', dimension: 'specific-heat' },
    'kJ/(kg·K)': { system: 'metric', dimension: 'specific-heat' },
    'BTU/(lb·°F)': { system: 'imperial', dimension: 'specific-heat' },
    'W/(m·K)': { system: 'metric', dimension: 'thermal-conductivity' },
    'BTU/(h·ft·°F)': { system: 'imperial', dimension: 'thermal-conductivity' },
    'kg/kg': { system: 'metric', dimension: 'dimensionless' },
    'lb/lb': { system: 'imperial', dimension: 'dimensionless' },
    'rad/s': { system: 'metric', dimension: 'rotational-speed' },
    'rpm': { system: 'metric', dimension: 'rotational-speed' },
    'rps': { system: 'metric', dimension: 'rotational-speed' },
    'Hz': { system: 'metric', dimension: 'frequency' },
    'kHz': { system: 'metric', dimension: 'frequency' },
    'Wh': { system: 'metric', dimension: 'energy' },
    'kWh': { system: 'metric', dimension: 'energy' },
    'BTU': { system: 'imperial', dimension: 'energy' },
    'TR': { system: 'imperial', dimension: 'power' },
    'ft²': { system: 'imperial', dimension: 'area' },
    'ft2': { system: 'imperial', dimension: 'area' }
  };

  function isKnownUnit(unit) {
    return typeof unit === 'string' && Object.prototype.hasOwnProperty.call(UNITS, unit);
  }

  /* Guarded stringifier for error messages: bare String() itself
   * throws on null-prototype objects (no toString/valueOf) — hostile
   * input must produce an {ok:false}, never an exception. */
  function safeLabel(value) {
    try { return String(value); }
    catch (e) { return '<' + typeof value + '>'; }
  }

  /* Listener-error text: reading .message can itself throw (hostile
   * getter) — that must never escape the catch handler, break
   * dispatch for later listeners, or reach the mutating caller. */
  function safeErrorMessage(err) {
    try { var m = err && err.message; return safeLabel(m ? m : err); }
    catch (ignored) { return '<unreadable error>'; }
  }

  function unitSystemOf(unit) { return isKnownUnit(unit) ? UNITS[unit].system : null; }

  /* Allowed setStatus transitions (same-status is a no-op). Writes via
   * setValue/setCalculatedValue set 'valid' directly and are not
   * policed by this table. */
  var STATUS_TRANSITIONS = {
    'missing': ['calculating', 'error', 'not-applicable'],
    'calculating': ['stale', 'error', 'missing', 'not-applicable'],
    'valid': ['stale', 'calculating', 'error', 'not-applicable'],
    'stale': ['calculating', 'error', 'missing', 'not-applicable'],
    'error': ['calculating', 'missing', 'not-applicable'],
    'not-applicable': ['missing']
  };

  /* Unit conversion via per-dimension base-unit factors: converted =
   * value * factor[from] / factor[to]; temperature is affine via
   * Celsius (no factor). Exact defining constants: 1 in = 25.4 mm,
   * 1 ft = 0.3048 m, 1 gal (US liquid) = 3.785411784 L, 1 lb =
   * 0.45359237 kg; psi uses this repo's established 6894.757 Pa
   * (cf. js/equipment.js); hp and BTU/h use their conventional
   * exact watt equivalents. See Formula.md F18 / Assumptions.md A35. */
  var UNIT_FACTORS = {
    'length': { 'mm': 0.001, 'cm': 0.01, 'm': 1, 'in': 0.0254, 'ft': 0.3048 },
    'area': { 'm²': 1, 'm2': 1, 'ft²': 0.3048 * 0.3048, 'ft2': 0.3048 * 0.3048 },
    'volume': { 'm³': 1, 'm3': 1, 'L': 0.001, 'ft³': 0.028316846592, 'ft3': 0.028316846592, 'gal': 0.003785411784 },
    'flow': { 'm³/s': 1, 'm³/h': 1 / 3600, 'm3/h': 1 / 3600, 'L/s': 0.001, 'L/min': 0.001 / 60, 'gpm': 0.003785411784 / 60, 'ft³/min': 0.028316846592 / 60, 'CFM': 0.028316846592 / 60 },
    'velocity': { 'm/s': 1, 'ft/s': 0.3048 },
    'pressure': { 'Pa': 1, 'kPa': 1000, 'MPa': 1e6, 'bar': 100000, 'mbar': 100, 'psi': 6894.757 },
    'power': { 'W': 1, 'kW': 1000, 'MW': 1e6, 'hp': 745.6998715822702, 'BTU/h': 1055.05585 / 3600, 'TR': 12000 * 1055.05585 / 3600 },
    'energy': { 'kJ': 1000, 'MJ': 1e6, 'Wh': 3600, 'kWh': 3.6e6, 'BTU': 1055.05585 },
    'mass': { 'kg': 1, 'lb': 0.45359237 },
    'density': { 'kg/m³': 1, 'kg/m3': 1, 'lb/ft³': 0.45359237 / 0.028316846592 },
    'viscosity-dynamic': { 'Pa·s': 1, 'mPa·s': 0.001, 'cP': 0.001 },
    'viscosity-kinematic': { 'm²/s': 1, 'm2/s': 1 },
    'acceleration': { 'm/s²': 1, 'm/s2': 1 },
    'angle': { '°': 1 },
    'dimensionless': { '—': 1, '%': 0.01, 'vol%': 0.01, 'kg/kg': 1, 'lb/lb': 1 },
    /* Metric flow coefficient: m³/h/√bar. Factor vs US Cv, from the
     * exact definitions (1 gal = 3.785411784 L; 1 psi =
     * 6.894757293168361 kPa, so 1 bar = 14.503773773… psi):
     * 1 m³/h/√bar = (1000/3.785411784/60) gpm/√bar
     *             = 4.40286754 / √14.503773773 gpm/√psi
     *             = 1.1560992283536566 gpm/√psi (published Kv→Cv ≈ 1.156).
     * An earlier 11.559837 value put 0.1450377 (= 14.50377/100) under
     * the root — 10× too large; caught by tertiary audit round 2
     * (Sonnet F01). The QA round then tightened the last digits from
     * the rounded 14.5038 psi/bar to the exact-definition value. */
    'flow-coefficient': { 'm³/h/√bar': 1.1560992283536566, 'gpm/√psi': 1 },
    /* Rotational speed dimension is distinct from frequency (F-07):
     * Hz counts cycles/s; rps counts revolutions/s. No auto-equivalence. */
    'mass-flow': { 'kg/s': 1, 'g/s': 0.001, 'lb/s': 0.45359237 },
    'specific-energy': { 'J/kg': 1, 'kJ/kg': 1000, 'BTU/lb': 1055.05585 / 0.45359237 },
    'specific-heat': { 'J/(kg·K)': 1, 'kJ/(kg·K)': 1000, 'BTU/(lb·°F)': 1055.05585 / (0.45359237 * 5 / 9) },
    'thermal-conductivity': { 'W/(m·K)': 1, 'BTU/(h·ft·°F)': (1055.05585 / 3600) / (0.3048 * 5 / 9) },
    'rotational-speed': { 'rad/s': 1 / (2 * Math.PI), 'rpm': 1 / 60, 'rps': 1 },
    'frequency': { 'Hz': 1, 'kHz': 1000 }
  };

  function convert(value, fromUnit, toUnit) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { ok: false, error: 'convert: value must be a finite number' };
    }
    var v = value;
    if (!isKnownUnit(fromUnit)) return { ok: false, error: 'convert: unknown from-unit "' + safeLabel(fromUnit) + '"' };
    if (!isKnownUnit(toUnit)) return { ok: false, error: 'convert: unknown to-unit "' + safeLabel(toUnit) + '"' };
    var dim = UNITS[fromUnit].dimension;
    if (UNITS[toUnit].dimension !== dim) {
      return { ok: false, error: 'convert: dimension mismatch (' + safeLabel(fromUnit) + ' is ' + dim + ', ' + safeLabel(toUnit) + ' is ' + UNITS[toUnit].dimension + ')' };
    }
    if (dim === 'temperature') {
      /* Divide before multiplying so huge °F inputs do not overflow
       * the intermediate (1e308 °F ≈ 5.6e307 °C is finite, QA round). */
      var c = fromUnit === '°C' ? v : (fromUnit === 'K' ? v - 273.15 : (v - 32) / 9 * 5);
      /* Absolute temperatures below absolute zero are unphysical
       * input, never a convertible value (BF-06) — including the
       * same-unit shortcut (QA round: convert(-500,'°C','°C') used to
       * slip through while cross-unit refused). The 1e-9 tolerance
       * absorbs float landing exactly on -273.15, and values inside
       * the tolerance clamp ONTO absolute zero so a converted
       * temperature is never fractionally below it (no negative K). */
      if (c < -273.15 - 1e-9) return { ok: false, error: 'convert: temperature below absolute zero' };
      var clamped = c < -273.15;
      if (clamped) c = -273.15;
      if (fromUnit === toUnit) {
        return { ok: true, value: clamped ? (fromUnit === 'K' ? 0 : (fromUnit === '°C' ? -273.15 : -459.67)) : v,
          fromUnit: fromUnit, toUnit: toUnit };
      }
      var out = toUnit === '°C' ? c : (toUnit === 'K' ? c + 273.15 : c * 9 / 5 + 32);
      if (!Number.isFinite(out)) out = toUnit === '°F' ? c / 5 * 9 + 32 : out; /* scaled retry: c*9 may overflow while c*1.8 fits */
      if (!Number.isFinite(out)) return { ok: false, error: 'convert: result overflow' };
      return { ok: true, value: out, fromUnit: fromUnit, toUnit: toUnit };
    }
    if (fromUnit === toUnit) return { ok: true, value: v, fromUnit: fromUnit, toUnit: toUnit };
    var factors = UNIT_FACTORS[dim];
    if (!factors || factors[fromUnit] == null || factors[toUnit] == null) {
      return { ok: false, error: 'convert: no factor for dimension "' + dim + '"' };
    }
    var converted = v * factors[fromUnit] / factors[toUnit];
    /* Retry through the precomputed ratio when the direct order
     * over/underflows an intermediate whose true result is finite
     * (1e306 kW→MW, 1e-322 mm→cm subnormal, QA round). The direct
     * order stays primary so ordinary conversions keep their exact
     * historic rounding. */
    if (!Number.isFinite(converted) || (converted === 0 && v !== 0)) {
      var alt = v * (factors[fromUnit] / factors[toUnit]);
      if (Number.isFinite(alt) && (converted === 0 && alt !== 0 || !Number.isFinite(converted))) converted = alt;
    }
    if (!Number.isFinite(converted)) return { ok: false, error: 'convert: result overflow' };
    return { ok: true, value: converted, fromUnit: fromUnit, toUnit: toUnit };
  }
  /* Temperature differences convert without the affine offset:
   * a 5 K difference is a 5 °C difference (and a 9 °F difference). */
  function convertDelta(value, fromUnit, toUnit) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return { ok: false, error: 'convertDelta: value must be a finite number' };
    }
    if (!isKnownUnit(fromUnit)) return { ok: false, error: 'convertDelta: unknown from-unit "' + safeLabel(fromUnit) + '"' };
    if (!isKnownUnit(toUnit)) return { ok: false, error: 'convertDelta: unknown to-unit "' + safeLabel(toUnit) + '"' };
    if (fromUnit === toUnit) return { ok: true, value: value, fromUnit: fromUnit, toUnit: toUnit };
    var dim = UNITS[fromUnit].dimension;
    if (UNITS[toUnit].dimension !== dim) {
      return { ok: false, error: 'convertDelta: dimension mismatch (' + safeLabel(fromUnit) + ' is ' + dim + ', ' + safeLabel(toUnit) + ' is ' + UNITS[toUnit].dimension + ')' };
    }
    if (dim === 'temperature') {
      /* Direct order first (historic rounding); scaled retry when an
       * intermediate overflows a finite true result (QA round). */
      var cDelta = fromUnit === '°F' ? value * 5 / 9 : value;
      if (fromUnit === '°F' && !Number.isFinite(cDelta)) cDelta = value / 9 * 5;
      var outD = toUnit === '°F' ? cDelta * 9 / 5 : cDelta;
      if (toUnit === '°F' && !Number.isFinite(outD)) {
        var cD2 = fromUnit === '°F' ? value / 9 * 5 : value;
        outD = cD2 / 5 * 9;
      }
      if (!Number.isFinite(outD)) return { ok: false, error: 'convertDelta: result overflow' };
      return { ok: true, value: outD, fromUnit: fromUnit, toUnit: toUnit };
    }
    return convert(value, fromUnit, toUnit);
  }

  /* Extension point (plan §1/§5): engineering modules may register
   * additional units at runtime instead of editing this core module.
   * The definition entry is frozen; the container stays extensible
   * through this function only. Custom temperature units are refused
   * (affine conversion needs core support). */
  function registerUnit(symbol, def) {
    try { return registerUnitImpl(symbol, def); } catch (e) {
      return { ok: false, error: 'registerUnit: definition could not be read (' + safeErrorMessage(e) + ')' };
    }
  }

  function registerUnitImpl(symbol, def) {
    if (!isNonEmptyString(symbol)) return { ok: false, error: 'registerUnit: symbol must be a non-empty string' };
    if (RESERVED_IDS[symbol]) return { ok: false, error: 'registerUnit: unit symbol "' + symbol + '" is reserved' };
    if (symbol in Object.prototype) return { ok: false, error: 'registerUnit: unit symbol "' + symbol + '" collides with Object.prototype members' }; /* e.g. toString/valueOf would clobber snapshots (DEPS-01) */
    if (isKnownUnit(symbol)) return { ok: false, error: 'registerUnit: unit "' + symbol + '" is already registered' };
    def = def || {};
    if (UNIT_SYSTEMS.indexOf(def.system) < 0) {
      return { ok: false, error: 'registerUnit: system must be one of ' + UNIT_SYSTEMS.join(', ') };
    }
    if (!isNonEmptyString(def.dimension)) return { ok: false, error: 'registerUnit: dimension must be a non-empty string' };
    if (RESERVED_IDS[def.dimension]) {
      return { ok: false, error: 'registerUnit: dimension name "' + def.dimension + '" is reserved' };
    }
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(def.dimension)) {
      return { ok: false, error: 'registerUnit: dimension must be a plain identifier (letters, digits, "-" or "_", starting with a letter)' };
    }
    if (!Object.prototype.hasOwnProperty.call(UNIT_FACTORS, def.dimension) && def.dimension in Object.prototype) {
      return { ok: false, error: 'registerUnit: dimension name "' + def.dimension + '" collides with Object.prototype members' };
    }
    if (def.dimension === 'temperature') {
      return { ok: false, error: 'registerUnit: custom temperature units are not supported (affine conversion needs core support)' };
    }
    if (typeof def.factorToBase !== 'number' || !Number.isFinite(def.factorToBase) || !(def.factorToBase > 0)) {
      return { ok: false, error: 'registerUnit: factorToBase must be a finite number > 0' };
    }
    UNITS[symbol] = Object.freeze({ system: def.system, dimension: def.dimension });
    if (!UNIT_FACTORS[def.dimension]) UNIT_FACTORS[def.dimension] = Object.create(null);
    UNIT_FACTORS[def.dimension][symbol] = def.factorToBase;
    if (api) { api.UNITS = unitsSnapshot(); api.UNIT_FACTORS = factorsSnapshot(); }
    return { ok: true, unit: symbol, system: def.system, dimension: def.dimension };
  }

  var RESERVED_IDS = Object.create(null);
  RESERVED_IDS['__proto__'] = 1;
  RESERVED_IDS['constructor'] = 1;
  RESERVED_IDS['prototype'] = 1;

  function isNonEmptyString(v) { return typeof v === 'string' && v.length > 0; }

  function clone(v) {
    if (v === null || typeof v !== 'object') return v;
    /* No silent fallback to the original reference (QA round): every
     * value stored through the public API passed plainDataProblem
     * first, so a JSON failure here means hostile/uninspectable data
     * — let it throw to the caller's wrapper ({ok:false}) instead of
     * storing a live proxy the registry cannot copy or persist. */
    return JSON.parse(JSON.stringify(v));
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

  /* Key-order-independent stringification for plain data, used for
   * enum matching and identical-value detection. */
  function stableStringify(v) {
    /* -0 compares equal to 0 (documented equality, gap-7 lock): -0
     * does not survive JSON persistence or snapshot cloning, so
     * in-memory distinctness would drift across save/load. */
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) {
      return JSON.stringify(k) + ':' + stableStringify(v[k]);
    }).join(',') + '}';
  }

  function valuesEqual(a, b) { return stableStringify(a) === stableStringify(b); }

  function enumHas(enumArr, value) {
    if (enumArr.indexOf(value) >= 0) return true;
    if (value !== null && typeof value === 'object') {
      var sv = stableStringify(value);
      return enumArr.some(function (e) {
        return e !== null && typeof e === 'object' && stableStringify(e) === sv;
      });
    }
    return false;
  }

  function constraintProblem(value, constraints) {
    if (!constraints) return null;
    if (Array.isArray(constraints.enum) && !enumHas(constraints.enum, value)) {
      return 'value is not one of the allowed enum values';
    }
    var hasBound = constraints.min != null || constraints.max != null || constraints.gt != null ||
      constraints.gte != null || constraints.lt != null || constraints.lte != null;
    if (hasBound && typeof value !== 'number') {
      return 'value must be a number when numeric constraints are declared';
    }
    if (typeof value === 'number') {
      if (constraints.min != null && value < constraints.min) return 'value is below the minimum (' + constraints.min + ')';
      if (constraints.max != null && value > constraints.max) return 'value is above the maximum (' + constraints.max + ')';
      if (constraints.gt != null && !(value > constraints.gt)) return 'value must be greater than ' + constraints.gt;
      if (constraints.gte != null && value < constraints.gte) return 'value must be at least ' + constraints.gte;
      if (constraints.lt != null && !(value < constraints.lt)) return 'value must be less than ' + constraints.lt;
      if (constraints.lte != null && value > constraints.lte) return 'value must be at most ' + constraints.lte;
    }
    return null;
  }

  /* Deep plain-data shape: the registry stores values by JSON-cloning,
   * so anything JSON cannot represent faithfully (non-finite numbers,
   * undefined/function/symbol/bigint members, class instances such as
   * Date, circular structures, sparse holes) is rejected here instead
   * of being silently mangled into nulls, dropped keys, or strings. */
  /* Hostile values (throwing Proxies, revoked proxies) must produce a
   * problem string, never an escaping exception (QA round): the impl
   * walks traps freely and the wrapper converts any throw into a
   * rejection. Public mutators additionally wrap their whole body. */
  function plainDataProblem(value, seen, depth) {
    try { return plainDataProblemImpl(value, seen, depth); }
    catch (e) { return 'value could not be inspected (' + safeErrorMessage(e) + ')'; }
  }
  function plainDataProblemImpl(value, seen, depth) {
    depth = depth || 0;
    if (depth > 100) return 'value nested too deeply (max 100 levels)';
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return null;
    if (typeof value === 'number') return Number.isFinite(value) ? null : 'numbers must be finite';
    if (Array.isArray(value)) {
      if (seen.indexOf(value) >= 0) return 'circular references are not allowed';
      if (Object.getOwnPropertySymbols(value).length > 0) return 'symbol-keyed properties are not supported';
      if (Object.keys(value).length !== value.length) return 'arrays must be dense and carry no extra properties';
      seen.push(value);
      for (var i = 0; i < value.length; i++) {
        var ap = plainDataProblem(value[i], seen, depth + 1);
        if (ap) { seen.pop(); return ap; }
      }
      seen.pop();
      return null;
    }
    if (typeof value === 'object') {
      var proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) return 'objects must be plain data';
      /* Probe one absent key's descriptor: getOwnPropertyDescriptors
       * below only consults listed keys, so an empty-keyed Proxy with
       * a throwing getOwnPropertyDescriptor trap otherwise passes as
       * {} and is stored mangled (QA round). Ordinary objects answer
       * undefined harmlessly. */
      Object.getOwnPropertyDescriptor(value, '__pid_probe__');
      if (seen.indexOf(value) >= 0) return 'circular references are not allowed';
      if (Object.getOwnPropertySymbols(value).length > 0) return 'symbol-keyed properties are not supported';
      var descriptors = Object.getOwnPropertyDescriptors(value);
      var dkeys = Object.keys(descriptors);
      for (var di = 0; di < dkeys.length; di++) {
        var kd = descriptors[dkeys[di]];
        if (!('value' in kd)) return 'accessor properties are not supported (data properties only)';
        if (!kd.enumerable) return 'non-enumerable properties are not supported';
      }
      seen.push(value);
      var keys = Object.keys(value);
      for (var j = 0; j < keys.length; j++) {
        var op = plainDataProblem(value[keys[j]], seen, depth + 1);
        if (op) { seen.pop(); return op; }
      }
      seen.pop();
      return null;
    }
    return 'unsupported value type: ' + typeof value;
  }

  function valueProblem(value, dataType, constraints) {
    try {
      if (value === undefined) return 'value must not be undefined (omit it instead)';
      var plainProblem = plainDataProblem(value, []);
      if (plainProblem) return plainProblem;
      return typeProblem(value, dataType) || constraintProblem(value, constraints);
    } catch (e) { return 'value could not be validated (' + safeErrorMessage(e) + ')'; }
  }

  /* One independent registry. The Phase 4 adapter will own one per
   * drawing/app; tests create throwaway instances. */
  function createRegistry() {
    var props = Object.create(null);
    var order = [];
    var listeners = [];
    var dependents = Object.create(null); /* reverse dependsOn index: id -> [dependent ids] */
    var eventQueue = [];
    var dispatching = false;
    var listenerErrors = [];
    var MAX_EVENTS_PER_FLUSH = 10000;

    function copyOf(rec) {
      if (!rec) return null;
      return {
        id: rec.id, name: rec.name, description: rec.description, ownerId: clone(rec.ownerId),
        dataType: rec.dataType, unit: rec.unit, unitKind: rec.unitKind || 'absolute',
        unitSystem: rec.unitSystem, classification: rec.classification,
        value: clone(rec.value), defaultValue: clone(rec.defaultValue),
        hasValue: rec.hasValue, hasDefault: rec.hasDefault,
        valueSource: rec.hasValue ? 'value' : (rec.hasDefault ? 'default' : 'none'),
        constraints: clone(rec.constraints), dependsOn: rec.dependsOn.slice(),
        calculationId: clone(rec.calculationId), lastCalculationId: clone(rec.lastCalculationId),
        assumptions: clone(rec.assumptions),
        references: clone(rec.references), status: rec.status, statusReason: rec.statusReason
      };
    }

    /* Events are queued and dispatched only after the calling
     * operation (including stale propagation) has fully mutated
     * registry state, so a listener that recalculates in response
     * to a value event is never overwritten by stale marking that
     * belonged to the triggering write. Writes made inside
     * listeners are appended to the same FIFO queue and delivered
     * after the current event, in order. Each listener receives
     * its own copy of the event. Listener faults are isolated and
     * recorded in registry.listenerErrors. */
    function emit(event) { eventQueue.push(event); }

    function eventCopyForListener(evt) {
      var copy = Object.assign({}, evt);
      if ('value' in copy) copy.value = clone(copy.value);
      if ('dependsOn' in copy) copy.dependsOn = copy.dependsOn.slice();
      return copy;
    }

    function flushEvents() {
      if (dispatching) return;
      dispatching = true;
      var delivered = 0;
      try {
        while (eventQueue.length) {
          if (delivered >= MAX_EVENTS_PER_FLUSH) {
            var dropped = eventQueue.length;
            eventQueue.length = 0;
            listenerErrors.push({ type: 'dispatch-budget-exceeded', id: null, dropped: dropped,
              error: 'event dispatch budget (' + MAX_EVENTS_PER_FLUSH + ') exceeded; ' + dropped +
                ' queued event(s) dropped — a listener is likely writing on every event' });
            break;
          }
          delivered++;
          var evt = eventQueue.shift();
          var targets = listeners.slice();
          for (var i = 0; i < targets.length; i++) {
            var entry = targets[i];
            if (listeners.indexOf(entry) < 0) continue; /* unsubscribed mid-dispatch */
            try {
              entry.fn(eventCopyForListener(evt));
            } catch (e) {
              listenerErrors.push({ type: evt.type, id: evt.id, error: safeErrorMessage(e) });
              if (listenerErrors.length > 100) listenerErrors.shift();
            }
          }
        }
      } finally {
        dispatching = false;
      }
    }

    /* Mark transitive derived dependents (reverse dependsOn index,
     * BFS with a visited set so declared cycles cannot loop) stale
     * when they currently hold a valid/calculating value. A
     * never-calculated dependent has nothing to be stale about and
     * keeps its missing status; traversal still continues through
     * it. Ordering/cycle reporting proper are Phase 2; scheduling
     * is Phase 3. */
    /* Full BFS over dependents, through every node regardless of
     * classification or status (BF-05 history): an earlier
     * "transition-only recursion" optimization was reverted in the
     * pre-merge 10x audit (round 4) after a randomized fuzz found
     * valid values surviving a dependency change behind a stale
     * intermediate via a not-applicable bridge node
     * (valid <- not-applicable <- stale <- changed). Exact
     * equivalence with the original unconditional walk is restored.
     * Accepted cost: O(downstream) per write, i.e. quadratic over
     * a long calc chain (measured ~1.2 s for 4000 registry-only
     * writes, vs ~10 ms optimized) — real models are orders of
     * magnitude smaller, and a silently-valid stale value is the
     * failure mode this registry exists to prevent. Note the one
     * pre-existing hole that is NOT here: setStatus to 'missing'
     * never propagated (original behavior, unchanged) — a valid
     * dependent behind a node manually set missing can survive. */
    function propagateStale(changedId, reason) {
      var visited = Object.create(null);
      visited[changedId] = true;
      var queue = [changedId];
      var queueHead = 0;
      var why = reason || ('dependency "' + changedId + '" changed');
      while (queueHead < queue.length) {
        var cur = queue[queueHead++];
        var downs = dependents[cur] || [];
        for (var i = 0; i < downs.length; i++) {
          var depId = downs[i];
          if (visited[depId]) continue;
          visited[depId] = true;
          queue.push(depId);
          var rec = props[depId];
          if (!rec) continue;
          if (rec.classification === 'derived' && rec.hasValue &&
              (rec.status === 'valid' || rec.status === 'calculating')) {
            rec.status = 'stale';
            rec.statusReason = why;
            emit({ type: 'stale', id: depId, cause: changedId, status: rec.status, reason: why });
          }
        }
      }
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return function () {};
      var entry = { fn: listener };
      listeners.push(entry);
      var active = true;
      return function () {
        if (!active) return; /* double-unsubscribe is a no-op */
        active = false;
        var i = listeners.indexOf(entry);
        if (i >= 0) listeners.splice(i, 1);
      };
    }

    function registerProperty(def) {
      try { return registerPropertyImpl(def); } catch (e) {
        return { ok: false, error: 'property definition could not be read (' + safeErrorMessage(e) + ')' };
      }
    }

    function registerPropertyImpl(def) {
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
      /* unitKind marks temperature-difference quantities: values
       * convert offset-free via convertDelta (a 5 K/°C difference is
       * 9 °F, never the absolute-temperature 41 °F — BF-08).
       * Default 'absolute' preserves prior behaviour. */
      var unitKind = def.unitKind != null ? def.unitKind : 'absolute';
      if (unitKind !== 'absolute' && unitKind !== 'delta') {
        return { ok: false, error: 'unitKind must be "absolute" or "delta"' };
      }
      var unit = def.unit != null ? def.unit : null;
      if (unit !== null && !isKnownUnit(unit)) {
        return { ok: false, error: 'unknown unit "' + safeLabel(unit) + '" (metric primary, imperial secondary — see PID_DEPS.UNITS)' };
      }
      var dependsOn = def.dependsOn != null ? def.dependsOn : def.depends_on;
      var deps = [];
      if (dependsOn != null) {
        if (!Array.isArray(dependsOn)) return { ok: false, error: 'dependsOn must be an array of property ids' };
        for (var i = 0; i < dependsOn.length; i++) {
          if (!isNonEmptyString(dependsOn[i])) return { ok: false, error: 'dependsOn entries must be non-empty strings' };
          if (RESERVED_IDS[dependsOn[i]]) return { ok: false, error: 'dependsOn entry "' + dependsOn[i] + '" is reserved' };
          if (dependsOn[i] === id) return { ok: false, error: 'property "' + id + '" cannot depend on itself' };
          if (deps.indexOf(dependsOn[i]) < 0) deps.push(dependsOn[i]);
        }
      }
      var constraints = null;
      if (def.constraints != null) {
        if (typeof def.constraints !== 'object' || Array.isArray(def.constraints)) {
          return { ok: false, error: 'constraints must be an object (min/max/gt/gte/lt/lte/enum)' };
        }
        var allowedKeys = ['min', 'max', 'gt', 'gte', 'lt', 'lte', 'enum'];
        var ckeys = Object.keys(def.constraints);
        for (var ci = 0; ci < ckeys.length; ci++) {
          if (allowedKeys.indexOf(ckeys[ci]) < 0) {
            return { ok: false, error: 'unknown constraint "' + ckeys[ci] + '" (allowed: ' + allowedKeys.join(', ') + ')' };
          }
        }
        constraints = {};
        var boundKeys = ['min', 'max', 'gt', 'gte', 'lt', 'lte'];
        for (var bi = 0; bi < boundKeys.length; bi++) {
          var bk = boundKeys[bi];
          if (def.constraints[bk] != null) {
            if (typeof def.constraints[bk] !== 'number' || !Number.isFinite(def.constraints[bk])) {
              return { ok: false, error: 'constraint ' + bk + ' must be a finite number' };
            }
            constraints[bk] = def.constraints[bk];
          }
        }
        if (constraints.min != null && constraints.max != null && constraints.min > constraints.max) {
          return { ok: false, error: 'constraint min is greater than max' };
        }
        if (constraints.gt != null && constraints.lt != null && constraints.gt >= constraints.lt) {
          return { ok: false, error: 'constraint gt must be less than lt' };
        }
        if (constraints.gte != null && constraints.lte != null && constraints.gte > constraints.lte) {
          return { ok: false, error: 'constraint gte must not exceed lte' };
        }
        if (def.constraints.enum != null) {
          if (!Array.isArray(def.constraints.enum)) return { ok: false, error: 'constraint enum must be an array' };
          if (def.constraints.enum.length === 0) return { ok: false, error: 'constraint enum must not be empty' };
          for (var ei = 0; ei < def.constraints.enum.length; ei++) {
            var eprob = plainDataProblem(def.constraints.enum[ei], []);
            if (eprob) return { ok: false, error: 'constraint enum entry ' + ei + ' is invalid: ' + eprob };
          }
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
      if (def.classification === 'derived' && (hasValue || hasDefault)) {
        return { ok: false, error: 'derived properties cannot be seeded with a value/defaultValue at registration — they are produced by calculations (setCalculatedValue)' };
      }
      if (def.classification === 'constant' && !hasValue && !hasDefault) {
        return { ok: false, error: 'constant properties must declare a value or defaultValue at registration (a constant with no value is meaningless)' };
      }
      if (status === 'stale' && !hasValue && !hasDefault) {
        return { ok: false, error: 'status "stale" requires a value or defaultValue to be stale about' };
      }
      if (status === 'missing' && (hasValue || hasDefault)) {
        return { ok: false, error: 'status "missing" cannot be combined with a value/defaultValue (a default is an effective value; omit the status or the default)' };
      }
      var metaToCheck = { ownerId: def.ownerId, assumptions: def.assumptions, references: def.references };
      if (def.calculationId != null) metaToCheck.calculationId = def.calculationId;
      else if (def.calculation_id != null) metaToCheck.calculationId = def.calculation_id;
      var metaKeys = Object.keys(metaToCheck);
      for (var mi = 0; mi < metaKeys.length; mi++) {
        var mv = metaToCheck[metaKeys[mi]];
        if (mv != null) {
          var mp = plainDataProblem(mv, []);
          if (mp) return { ok: false, error: 'property "' + id + '" field ' + metaKeys[mi] + ' must be plain data: ' + mp };
        }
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
        ownerId: def.ownerId != null ? clone(def.ownerId) : null,
        dataType: dataType,
        unit: unit,
        unitKind: unitKind,
        unitSystem: unit ? UNITS[unit].system : null,
        classification: def.classification,
        value: hasValue ? clone(def.value) : null,
        defaultValue: hasDefault ? clone(def.defaultValue) : null,
        hasValue: hasValue,
        hasDefault: hasDefault,
        constraints: constraints,
        dependsOn: deps,
        calculationId: def.calculationId != null ? clone(def.calculationId)
          : (def.calculation_id != null ? clone(def.calculation_id) : null),
        lastCalculationId: null,
        statusReason: null,
        assumptions: def.assumptions != null ? clone(def.assumptions) : null,
        references: def.references != null ? clone(def.references) : null,
        status: status || ((hasValue || hasDefault) ? 'valid' : 'missing')
      };
      props[id] = rec;
      order.push(id);
      deps.forEach(function (d) {
        if (!dependents[d]) dependents[d] = [];
        if (dependents[d].indexOf(id) < 0) dependents[d].push(id);
      });
      emit({ type: 'register', id: id, status: rec.status });
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    function getProperty(id) {
      return (typeof id === 'string' && props[id]) ? copyOf(props[id]) : null;
    }

    function hasProperty(id) { return typeof id === 'string' && !!props[id]; }

    function getValue(id) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return null;
      if (rec.hasValue) return clone(rec.value);
      return rec.hasDefault ? clone(rec.defaultValue) : null;
    }

    /* Current effective value of a property converted into targetUnit
     * (on-demand; stored values are never rewritten). */
    function getValueIn(id, targetUnit) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (!rec.hasValue && !rec.hasDefault) return { ok: false, error: 'property "' + id + '" has no value to convert' };
      if (!rec.unit) return { ok: false, error: 'property "' + id + '" declares no unit to convert from' };
      var v = rec.hasValue ? rec.value : rec.defaultValue;
      var conv = rec.unitKind === 'delta' ? convertDelta(v, rec.unit, targetUnit) : convert(v, rec.unit, targetUnit);
      if (!conv.ok) return { ok: false, error: 'cannot convert "' + id + '" from ' + rec.unit + ': ' + conv.error };
      return { ok: true, value: conv.value, unit: targetUnit, fromUnit: rec.unit, status: rec.status, statusReason: rec.statusReason, usable: rec.status === 'valid' };
    }

    function validateValue(id, value) {
      try { return validateValueImpl(id, value); }
      catch (e) { return { ok: false, error: 'value could not be validated (' + safeErrorMessage(e) + ')' }; }
    }

    function validateValueImpl(id, value) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      var problem = valueProblem(value, rec.dataType, rec.constraints);
      return problem ? { ok: false, error: 'invalid value for "' + id + '": ' + problem } : { ok: true };
    }

    function setValue(id, value) {
      try { return setValueImpl(id, value); }
      catch (e) { return { ok: false, error: 'value for "' + safeLabel(id) + '" could not be stored (' + safeErrorMessage(e) + ')' }; }
    }

    function setValueImpl(id, value) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be changed' };
      }
      if (rec.classification === 'derived') {
        return { ok: false, error: 'property "' + id + '" is derived — write it with setCalculatedValue (direct setValue is reserved for inputs/references)' };
      }
      var check = validateValue(id, value);
      if (!check.ok) return check;
      if (rec.hasValue && valuesEqual(rec.value, value)) {
        return { ok: true, property: copyOf(rec), unchanged: true };
      }
      rec.value = clone(value);
      rec.hasValue = true;
      rec.status = 'valid';
      rec.statusReason = null;
      rec.lastCalculationId = null;
      emit({ type: 'value', id: id, value: clone(rec.value), status: rec.status });
      propagateStale(id);
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    /* Privileged write path for calculation outputs (the Phase 3
     * scheduler calls this). Only derived properties may be written
     * this way; provenance is recorded in lastCalculationId and
     * staleness propagates to dependents. */
    function setCalculatedValue(id, value, calculationId) {
      try { return setCalculatedValueImpl(id, value, calculationId); }
      catch (e) { return { ok: false, error: 'calculated value for "' + safeLabel(id) + '" could not be stored (' + safeErrorMessage(e) + ')' }; }
    }

    function setCalculatedValueImpl(id, value, calculationId) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (rec.classification !== 'derived') {
        return { ok: false, error: 'property "' + id + '" is ' + rec.classification + ' — setCalculatedValue writes derived properties only' };
      }
      /* Freshness policy (Phase 1 corrective round): a calculated
       * result may only be marked valid on top of dependencies that
       * are themselves valid (or not-applicable — the scheduler's
       * signal that the dependency does not apply to this result).
       * Stale/missing/calculating/error dependencies reject the
       * write, so outdated inputs can never silently produce a
       * valid-looking output. Existence is checked first. */
      for (var i = 0; i < rec.dependsOn.length; i++) {
        var depRec = props[rec.dependsOn[i]];
        if (!depRec) {
          return { ok: false, error: 'cannot mark "' + id + '" valid: dependency "' + rec.dependsOn[i] + '" is not registered' };
        }
        if (depRec.status !== 'valid' && depRec.status !== 'not-applicable') {
          return { ok: false, error: 'cannot mark "' + id + '" valid: dependency "' + depRec.id + '" is ' + depRec.status + ' (dependencies must be valid, or not-applicable)' };
        }
      }
      if (calculationId != null) {
        var calcProblem = plainDataProblem(calculationId, []);
        if (calcProblem) return { ok: false, error: 'calculationId for "' + id + '" must be plain data: ' + calcProblem };
      }
      var newCalcId = calculationId != null ? clone(calculationId) : null;
      var check = validateValue(id, value);
      if (!check.ok) return check;
      /* Idempotency: rewriting the identical value onto an already
       * valid property is a no-op (no events, no stale wave). Same
       * value with new provenance updates lastCalculationId and
       * emits one calculated event, but does not invalidate
       * downstream results, which the unchanged value cannot
       * affect. A stale property re-written with the same value
       * takes the normal path and becomes valid again. */
      if (rec.hasValue && rec.status === 'valid' && valuesEqual(rec.value, value)) {
        if (valuesEqual(rec.lastCalculationId, newCalcId)) {
          return { ok: true, property: copyOf(rec), unchanged: true };
        }
        rec.lastCalculationId = newCalcId;
        emit({ type: 'calculated', id: id, value: clone(rec.value), status: rec.status, calculationId: clone(rec.lastCalculationId) });
        flushEvents();
        return { ok: true, property: copyOf(rec), provenanceUpdated: true };
      }
      rec.value = clone(value);
      rec.hasValue = true;
      rec.status = 'valid';
      rec.statusReason = null;
      rec.lastCalculationId = newCalcId;
      emit({ type: 'calculated', id: id, value: clone(rec.value), status: rec.status, calculationId: clone(rec.lastCalculationId) });
      propagateStale(id);
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    function setStatus(id, status) {
      try { return setStatusImpl(id, status); }
      catch (e) { return { ok: false, error: 'status for "' + safeLabel(id) + '" could not be set (' + safeErrorMessage(e) + ')' }; }
    }

    function setStatusImpl(id, status) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (STATUSES.indexOf(status) < 0) {
        return { ok: false, error: 'status must be one of ' + STATUSES.join(', ') };
      }
      if (status === rec.status) {
        return { ok: true, property: copyOf(rec) }; /* no-op: no event, so listeners cannot loop on it */
      }
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant — its status cannot be changed via setStatus' };
      }
      if (STATUS_TRANSITIONS[rec.status].indexOf(status) < 0) {
        return { ok: false, error: 'invalid status transition for "' + id + '": ' + rec.status + ' -> ' + status + ' (allowed: ' + STATUS_TRANSITIONS[rec.status].join(', ') + '; writes via setValue/setCalculatedValue may set valid directly)' };
      }
      if (status === 'stale' && !rec.hasValue && !rec.hasDefault) {
        return { ok: false, error: 'property "' + id + '" has no value to mark stale (status stays ' + rec.status + ')' };
      }
      if (status === 'missing' && (rec.hasValue || rec.hasDefault)) {
        /* QA12 trap fix: a not-applicable property holding a stored
         * value (no default) could never return to missing — the
         * transition table allows it but this guard refused, trapping
         * it until a reset landed it on some other status. Leaving
         * not-applicable for missing now discards the stored value
         * explicitly. With a default the guard still refuses (the
         * effective value remains; resetValue -> valid is correct). */
        if (rec.status === 'not-applicable' && rec.hasValue && !rec.hasDefault) {
          rec.value = null; rec.hasValue = false; rec.valueSource = 'none';
        } else {
          return { ok: false, error: 'property "' + id + '" has an effective value to mark missing over (status stays ' + rec.status + ')' };
        }
      }
      rec.status = status;
      if (status === 'valid') rec.statusReason = null;
      emit({ type: 'status', id: id, status: rec.status });
      if (status === 'stale' || status === 'error' || status === 'not-applicable') {
        propagateStale(id, 'dependency "' + id + '" is ' + status);
      }
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    function resetValue(id) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be reset' };
      }
      var targetHasValue = rec.hasDefault;
      var targetStatus = rec.hasDefault ? 'valid' : 'missing';
      if (rec.hasValue === targetHasValue && rec.status === targetStatus &&
          (!targetHasValue || valuesEqual(rec.value, rec.defaultValue))) {
        return { ok: true, property: copyOf(rec), unchanged: true };
      }
      rec.value = rec.hasDefault ? clone(rec.defaultValue) : null;
      rec.hasValue = rec.hasDefault;
      rec.status = rec.hasDefault ? 'valid' : 'missing';
      rec.lastCalculationId = null;
      rec.statusReason = null;
      emit({ type: 'reset', id: id, value: clone(rec.value), status: rec.status });
      propagateStale(id);
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    function unregisterProperty(id) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant and cannot be unregistered' };
      }
      emit({ type: 'unregister', id: id });
      propagateStale(id, 'dependency "' + id + '" was unregistered');
      rec.dependsOn.forEach(function (d) {
        var arr = dependents[d];
        if (arr) {
          var ix = arr.indexOf(id);
          if (ix >= 0) arr.splice(ix, 1);
          if (arr.length === 0 && !props[d]) delete dependents[d];
        }
      });
      /* dependents[id] is intentionally retained: registered
       * properties may still declare id in dependsOn, and if id is
       * re-registered the reverse index must already be correct
       * (entries are removed when the dependent unregisters or
       * rewires via setDependencies, and by clear()). */
      delete props[id];
      order.splice(order.indexOf(id), 1);
      flushEvents();
      return { ok: true };
    }

    /* Replace a property's dependsOn after registration (topology
     * changes such as rearranging pumps in series/parallel). The
     * reverse index is rewired; a derived property holding a value
     * is marked stale because the value may have been computed
     * from the old dependency set. */
    function setDependencies(id, newDeps) {
      try { return setDependenciesImpl(id, newDeps); }
      catch (e) { return { ok: false, error: 'dependencies for "' + safeLabel(id) + '" could not be set (' + safeErrorMessage(e) + ')' }; }
    }

    function setDependenciesImpl(id, newDeps) {
      var rec = (typeof id === 'string' && props[id]) ? props[id] : null;
      if (!rec) return { ok: false, error: 'unknown property "' + safeLabel(id) + '"' };
      if (rec.classification === 'constant') {
        return { ok: false, error: 'property "' + id + '" is a constant — its dependencies cannot change' };
      }
      if (!Array.isArray(newDeps)) {
        return { ok: false, error: 'setDependencies: dependencies must be an array of property ids' };
      }
      var deps = [];
      for (var i = 0; i < newDeps.length; i++) {
        if (!isNonEmptyString(newDeps[i])) return { ok: false, error: 'setDependencies: entries must be non-empty strings' };
        if (RESERVED_IDS[newDeps[i]]) return { ok: false, error: 'setDependencies: entry "' + newDeps[i] + '" is reserved' };
        if (newDeps[i] === id) return { ok: false, error: 'property "' + id + '" cannot depend on itself' };
        if (deps.indexOf(newDeps[i]) < 0) deps.push(newDeps[i]);
      }
      /* Identical dependency set (QA low): nothing changed, so no
       * event and no self-staling wave — the stored value was
       * computed from exactly these dependencies. */
      if (deps.length === rec.dependsOn.length &&
          deps.every(function (d) { return rec.dependsOn.indexOf(d) >= 0; })) {
        return { ok: true, property: copyOf(rec), unchanged: true };
      }
      rec.dependsOn.forEach(function (d) {
        var arr = dependents[d];
        if (arr) {
          var ix = arr.indexOf(id);
          if (ix >= 0) arr.splice(ix, 1);
          if (arr.length === 0 && !props[d]) delete dependents[d];
        }
      });
      deps.forEach(function (d) {
        if (!dependents[d]) dependents[d] = [];
        if (dependents[d].indexOf(id) < 0) dependents[d].push(id);
      });
      rec.dependsOn = deps;
      emit({ type: 'dependencies', id: id, dependsOn: deps.slice() });
      if (rec.classification === 'derived' && rec.hasValue && rec.status === 'valid') {
        rec.status = 'stale';
        rec.statusReason = 'dependencies changed';
        emit({ type: 'stale', id: id, cause: id, status: rec.status, reason: 'dependencies changed' });
        /* The wave must continue downstream: a valid dependent
         * behind this newly-stale node would otherwise keep
         * claiming freshness (10x audit round 5 — every other
         * self-staling path already propagates; this one forgot.
         * Scheduler unregisterCalculation reaches it via baseline
         * restore). */
        propagateStale(id);
      }
      flushEvents();
      return { ok: true, property: copyOf(rec) };
    }

    /* Remove every registered property (including constants).
     * Drawing load must call this: element ids repeat across
     * drawings, so values from the previous drawing must never
     * survive into the next one under the same ids. */
    function clear() {
      props = Object.create(null);
      order = [];
      dependents = Object.create(null);
      emit({ type: 'clear' });
      flushEvents();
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
      setCalculatedValue: setCalculatedValue,
      getValueIn: getValueIn,
      subscribe: subscribe,
      resetValue: resetValue,
      unregisterProperty: unregisterProperty,
      listProperties: listProperties,
      setDependencies: setDependencies,
      clear: clear,
      listenerErrors: listenerErrors
    };
  }

  /* Exported lookup tables are frozen reference data, not
   * caller-editable state. The authoritative UNITS / UNIT_FACTORS
   * tables are module-private and change only through
   * registerUnit(), which publishes fresh frozen snapshots as
   * PID_DEPS.UNITS / PID_DEPS.UNIT_FACTORS. */
  Object.keys(UNITS).forEach(function (u) { Object.freeze(UNITS[u]); });
  Object.keys(STATUS_TRANSITIONS).forEach(function (s) { Object.freeze(STATUS_TRANSITIONS[s]); });
  Object.freeze(STATUS_TRANSITIONS);
  [CLASSIFICATIONS, STATUSES, DATA_TYPES, UNIT_SYSTEMS].forEach(function (arr) { Object.freeze(arr); });

  function unitsSnapshot() {
    var snap = {};
    Object.keys(UNITS).forEach(function (u) { snap[u] = UNITS[u]; });
    return Object.freeze(snap);
  }

  function factorsSnapshot() {
    var snap = {};
    Object.keys(UNIT_FACTORS).forEach(function (d) { snap[d] = Object.freeze(Object.assign({}, UNIT_FACTORS[d])); });
    return Object.freeze(snap);
  }

  var api = {
    createRegistry: createRegistry,
    CLASSIFICATIONS: CLASSIFICATIONS,
    STATUSES: STATUSES,
    DATA_TYPES: DATA_TYPES,
    PRIMARY_UNIT_SYSTEM: PRIMARY_UNIT_SYSTEM,
    UNIT_SYSTEMS: UNIT_SYSTEMS,
    UNITS: unitsSnapshot(),
    isKnownUnit: isKnownUnit,
    unitSystemOf: unitSystemOf,
    STATUS_TRANSITIONS: STATUS_TRANSITIONS,
    UNIT_FACTORS: factorsSnapshot(),
    convert: convert,
    convertDelta: convertDelta,
    registerUnit: registerUnit
  };
  global.PID_DEPS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
