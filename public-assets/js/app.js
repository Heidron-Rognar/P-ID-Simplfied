/* App shell — palette, toolbar, inspector, status bar, file I/O. */
(function () {
  'use strict';

  var SYM = window.PID_SYMBOLS;
  var adapter = null; /* Phase 4 slice 1: dependency-engine adapter, created below */
  var editor = new window.PID_EDITOR(document.getElementById('canvas'), {
    onChange: function () { updateStatus(); if (!editor._placement) clearPalettePlacing(); scheduleAutosave();
      if (adapter) adapter.refresh(); },
    onViewChange: function () { updateStatusText(); }, /* zoom/fit: status text only — no sim/autosave churn (UI-06) */
    onSelect: renderInspector,
    onStatus: setStatus
  });
  var themeNames = ['cassette', 'cyberpunk', 'amber', 'green', 'retro', 'vhs1986'];
  var storedTheme = null;
  try { storedTheme = localStorage.getItem('pid-theme'); } catch (ignore) { /* storage is optional */ }
  editor.setTheme(themeNames.indexOf(storedTheme) >= 0 ? storedTheme : 'cassette');
  /* Slice 4 (A48): display unit system — a UI preference only.
   * Canonical storage (registry scenarios, el.eng, sim inputs)
   * stays in its declared units; widgets/inspector/readout
   * convert at the display boundary. Persisted like the theme;
   * invalid/absent storage reads metric (primary, A34). */
  var displaySystem = 'metric';
  try {
    var storedUnits = localStorage.getItem('pid-display-system');
    if (storedUnits === 'imperial' || storedUnits === 'metric') displaySystem = storedUnits;
  } catch (ignore) { /* storage is optional */ }
  /* Phase 4 slices 1-2 (A44/A45): one registry+scheduler per
   * drawing, owned by PID_ADAPTER. attach() registers the initial
   * drawing's port + field properties; onChange refresh keeps them
   * diff-synced through edits and undo/redo restores; every
   * loadJSON path below calls loadDrawing() (clear-then-register,
   * B0-6). Failure-degraded: the editor/sim keep working exactly
   * as before if the engine modules are unavailable. */
  /* Field descriptors for the adapter (slice 2): the same
   * range-filtered resolution the inspector renders, so registry
   * values are exactly the primary inputs the sim consumes. */
  function appFieldsFor(el) {
    try {
      var sym = SYM && SYM.byId ? SYM.byId(el.symbolId) : null;
      var resolved = window.PID_EQUIPMENT.valuesFor({
        symbolId: el.symbolId, symbolName: sym ? sym.name : '',
        engType: el.engType, eng: el.eng });
      if (!resolved) return [];
      var eng = el.eng || {};
      return resolved.type.fields.map(function (f) {
        var raw = eng[f.key];
        return {
          key: f.key, label: f.label, unit: f.unit,
          range: Object.prototype.hasOwnProperty.call(window.PID_EQUIPMENT.FIELD_RANGES, f.key) ? window.PID_EQUIPMENT.FIELD_RANGES[f.key] : null,
          value: resolved.values[f.key],
          defaultValue: resolved.type.defaults[f.key],
          hasOverride: typeof raw === 'number' && Number.isFinite(raw) &&
            window.PID_EQUIPMENT.valueInRange(f.key, raw)
        };
      });
    } catch (e) { return []; } /* hostile element records resolve to no fields */
  }
  try {
    if (window.PID_ADAPTER) {
      adapter = window.PID_ADAPTER.createAdapter({ fieldsFor: appFieldsFor });
      if (adapter && adapter.usable) { adapter.attach(editor); window.PID_ADAPTER_INSTANCE = adapter; }
      else adapter = null;
    }
  } catch (err) { adapter = null; }
  $('theme-select').value = editor.themeName;

  /* ---------- palette ---------- */
  var palette = document.getElementById('palette');
  var search = document.getElementById('search');
  var stdFilter = document.getElementById('std-filter');
  var componentFilter = document.getElementById('component-filter');

  function componentType(symbol) {
    var category = (symbol.category || '').toLowerCase();
    var text = [symbol.id, symbol.name, symbol.category, symbol.keywords, symbol.desc].join(' ').toLowerCase();
    if (category.indexOf('instrument') >= 0 || /measur|meter|gauge|transmitter|indicator|sensor|analy[sz]er|detector|thermometer|manometer|pressure tap|flow meter|level switch/.test(text)) return 'measuring';
    if (/pump|pomp|centrifugal|positive displacement/.test(text)) return 'pumps';
    if (/valve|damper|gate valve|check valve|butterfly/.test(text)) return 'valves';
    if (/heat exchanger|exchanger|cooler|heater|condenser|reboiler|boiler/.test(text)) return 'heat-exchangers';
    if (/compressor|blower|fan|turbine/.test(text)) return 'compressors';
    if (/vessel|tank|separator|drum|column|reactor|silo|reservoir|basin|hopper/.test(text)) return 'vessels';
    if (/piping|pipe|fitting|elbow|tee|reducer|flange|blind|orifice plate|line break/.test(text) || category.indexOf('piping') >= 0) return 'piping';
    return 'other';
  }

  function buildComponentFilter() {
    var current = componentFilter.value || 'All';
    var options = [
      ['All', 'All components'], ['pumps', 'Pumps'], ['measuring', 'Measuring devices / instruments'],
      ['valves', 'Valves'], ['heat-exchangers', 'Heat exchangers'], ['vessels', 'Vessels / tanks'],
      ['compressors', 'Compressors / fans'], ['piping', 'Piping / fittings'], ['other', 'Other components']
    ];
    componentFilter.innerHTML = options.map(function (option) {
      return '<option value="' + option[0] + '">' + option[1] + '</option>';
    }).join('');
    componentFilter.value = options.some(function (option) { return option[0] === current; }) ? current : 'All';
  }
  componentFilter.addEventListener('change', function () { buildPalette(); });

  function buildStdFilter() {
    var cur = stdFilter.value || 'All';
    var opts = ['All'].concat(SYM.standards());
    stdFilter.innerHTML = opts.map(function (s) {
      return '<option value="' + s + '"' + (s === cur ? ' selected' : '') + '>' + (s === 'All' ? 'All standards' : s) + '</option>';
    }).join('');
  }
  stdFilter.addEventListener('change', function () { buildPalette(); });

  function buildPalette() {
    palette.innerHTML = '';
    var q = (search.value || '').toLowerCase();
    var themeStyles = window.getComputedStyle(document.body);
    var themeInk = themeStyles.getPropertyValue('--diagram-ink').trim() || themeStyles.getPropertyValue('--ink').trim() || '#38362f';
    var themePaper = themeStyles.getPropertyValue('--canvas-paper').trim() || '#f7f3e7';
    var themeSolid = themeStyles.getPropertyValue('--symbol-solid').trim() || themeInk;
    var themeSolidSecondary = themeStyles.getPropertyValue('--symbol-solid-secondary').trim() || themeSolid;
    var grid = document.createElement('div');
    grid.className = 'palette-grid';
    SYM.SYMBOLS.forEach(function (s) {
      if (stdFilter.value !== 'All' && s.standard !== stdFilter.value) return;
      if (componentFilter.value !== 'All' && componentType(s) !== componentFilter.value) return;
      if (q && [s.name, s.id, s.reg, s.isoGroup, s.category, s.standard, s.desc, s.keywords].join(' ').toLowerCase().indexOf(q) < 0) return; /* desc/keywords searchable (DOC-01) */
      var item = document.createElement('div');
      item.className = 'palette-item';
      item.draggable = true;
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute('aria-label', s.name + ' — press Enter to place on the sheet');
      item.title = s.name + ' — ' + s.desc + '\nDrag onto the sheet, or click to place.';
      var paletteGradientId = 'pid-palette-solid-' + s.id.replace(/[^A-Za-z0-9_-]/g, '-');
      var themedSymbol = window.PID_EDITOR.colorizeMarkup(s.svg, themeInk, themePaper, 'url(#' + paletteGradientId + ')');
      /* Scope locally-defined SVG ids (SYM-03): 54 equinor symbols define
       * id="Symbol", colliding across palette items in one document.
       * External refs (PID_ISO_DEFS patterns) are untouched by the scoper
       * and resolve from the canvas defs, exactly as on the sheet. */
      if (s.scopeSvgIds && window.PID_EDITOR.scopeSvgMarkupIds) {
        themedSymbol = window.PID_EDITOR.scopeSvgMarkupIds(themedSymbol, 'pal-' + s.id.replace(/[^A-Za-z0-9_-]/g, '-') + '-');
      }
      item.innerHTML =
        '<svg viewBox="0 0 ' + s.w + ' ' + s.h + '" width="52" height="52" aria-hidden="true">' +
          '<defs><linearGradient id="' + paletteGradientId + '" x1="0%" y1="0%" x2="0%" y2="100%">' +
            '<stop offset="0%" stop-color="' + themeSolidSecondary + '"/><stop offset="100%" stop-color="' + themeSolid + '"/>' +
          '</linearGradient></defs>' + themedSymbol + '</svg>' +
        '<span>' + escapeHtml(s.name) + '</span>';
      item.addEventListener('dragstart', function (e) {
        e.dataTransfer.setData('application/x-pid-symbol', s.id);
        e.dataTransfer.setData('text/plain', s.id);
        e.dataTransfer.effectAllowed = 'copy';
      });
      function activatePaletteItem() {
        editor._textPlacement = false; editor._dimensionPlacement = null; editor._dnPlacement = false;
        editor._placement = editor._placement === s.id ? null : s.id;
        document.querySelectorAll('.palette-item').forEach(function (n) { n.classList.remove('placing'); });
        if (editor._placement) {
          item.classList.add('placing');
          setStatus('Placing "' + s.name + '" — click the sheet to drop it (Shift-click for multiple, Esc to cancel).');
        } else setStatus('Placement cancelled.');
      }
      item.addEventListener('click', activatePaletteItem);
      item.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activatePaletteItem(); }
      });
      grid.appendChild(item);
    });
    if (!grid.children.length) grid.innerHTML = '<p class="empty">No symbols match.</p>';
    palette.appendChild(grid);
  }
  /* The .placing highlight must never outlive editor._placement (UI-03):
   * cleared on canvas placement (via onChange), tool switches below,
   * palette toggle, and Escape. Shift-placement keeps it (by design). */
  function clearPalettePlacing() {
    document.querySelectorAll('.palette-item.placing').forEach(function (n) { n.classList.remove('placing'); });
  }
  search.addEventListener('input', buildPalette);
  buildStdFilter();
  buildComponentFilter();
  buildPalette();

  var settingsWrap = document.querySelector('.settings-control');
  var settingsMenu = $('settings-menu');
  function closeSettingsMenu() {
    settingsMenu.hidden = true;
    $('btn-settings').setAttribute('aria-expanded', 'false');
  }
  $('btn-settings').addEventListener('click', function () {
    settingsMenu.hidden = !settingsMenu.hidden;
    $('btn-settings').setAttribute('aria-expanded', String(!settingsMenu.hidden));
  });
  document.addEventListener('pointerdown', function (e) {
    if (!settingsWrap.contains(e.target)) closeSettingsMenu();
  });
  $('theme-select').addEventListener('change', function (e) {
    if (editor.setTheme(e.target.value)) {
      try { localStorage.setItem('pid-theme', editor.themeName); } catch (ignore) { /* storage is optional */ }
      buildPalette();
      renderInspector();
      setStatus('Theme changed to ' + e.target.options[e.target.selectedIndex].text + '.');
    }
  });

  /* ---------- toolbar ---------- */
  function $(id) { return document.getElementById(id); }
  function download(name, content, type) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type: type || 'application/octet-stream' }));
    a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  /* Autosave (Sonnet F09): the drawing is kept in browser storage
   * (debounced) and restored on startup, so a refresh or crash no
   * longer loses the sheet. No beforeunload prompt — autosave
   * covers it. Storage failures (private mode/quota) are silent. */
  var AUTOSAVE_KEY = 'pid-autosave-v1';
  var autosaveTimer = null;
  function scheduleAutosave() {
    if (autosaveTimer) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(function () {
      autosaveTimer = null;
      try { localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(editor.toJSON())); } catch (err) { /* storage optional */ }
    }, 500);
  }
  function deleteSelection() { editor.removeSelection(); }

  $('btn-undo').onclick = function () { editor.undo(); };
  $('btn-redo').onclick = function () { editor.redo(); };
  $('btn-rotate').onclick = function () { editor.rotateSelected(); };
  $('btn-duplicate').onclick = function () { editor.duplicateSelection(); };
  $('btn-delete').onclick = deleteSelection;
  $('btn-text').onclick = function () {
    editor._placement = null; clearPalettePlacing(); editor._dimensionPlacement = null; editor._dimensionHoverConnId = null; editor._dnPlacement = false;
    editor.render(); editor._textPlacement = !editor._textPlacement;
    setStatus(editor._textPlacement ? 'Click the sheet to place text, then edit it in the inspector.' : 'Text placement cancelled.');
  };
  $('btn-dimension').onclick = function () {
    editor._placement = null; clearPalettePlacing(); editor._textPlacement = false; editor._dnPlacement = false;
    editor._dimensionPlacement = editor._dimensionPlacement ? null : { stage: 0 };
    editor._dimensionHoverConnId = null; editor.render();
    setStatus(editor._dimensionPlacement ? 'Dimension tool: click the first point.' : 'Dimension tool cancelled.');
  };
  $('btn-probe').onclick = function () {
    editor._placement = null; clearPalettePlacing(); editor._textPlacement = false; editor._dimensionPlacement = null; editor._dnPlacement = false;
    editor.render(); editor._probePlacement = !editor._probePlacement;
    $('btn-probe').classList.toggle('tool-active', !!editor._probePlacement);
    setStatus(editor._probePlacement ? 'Probe tool: click a pipe connection to attach a probe.' : 'Probe tool finished.');
  };
  editor.onProbesChanged = function () { refreshLiveSim(); renderProbeReadout(lastProbeResult); };
  $('btn-dn-tag').onclick = function () {
    editor._placement = null; clearPalettePlacing(); editor._textPlacement = false; editor._dimensionPlacement = null; editor._dimensionHoverConnId = null;
    editor.render(); editor._dnPlacement = !editor._dnPlacement;
    setStatus(editor._dnPlacement ? 'DN size tool: click a pipe connection to assign its nominal size.' : 'DN size tool cancelled.');
  };
  $('btn-zoom-in').onclick = function () { editor.zoomBy(1.25); };
  $('btn-zoom-out').onclick = function () { editor.zoomBy(0.8); };
  $('btn-fit').onclick = function () { editor.fit(); };
  $('scale-select').addEventListener('change', function (e) {
    if (editor.setSheetScale(+e.target.value)) setStatus('On-screen drawing scale changed to 1:' + editor.sheetScale + '; dimension values and geometry are unchanged.');
  });
  $('btn-clear').onclick = function () { if (confirm('Clear the whole sheet?')) { editor.clearAll(); if (adapter) adapter.loadDrawing(editor); resetCircuitStateC3(); if (simLive) refreshLiveSim(); } }; /* QA38: no per-circuit state leaks onto the blank sheet */
  $('btn-export-svg').onclick = function () { closeSettingsMenu(); download('pid-drawing.svg', editor.exportSVG(), 'image/svg+xml'); };
  $('btn-export-png').onclick = function () {
    closeSettingsMenu();
    var svgText = editor.exportSVG();
    var img = new Image();
    img.onerror = function () { setStatus('PNG export failed — the rasteriser rejected the SVG. Try SVG export instead.'); };
    img.onload = function () {
      /* Rasterise at the SVG's own size (content bounds, F08) —
       * never stretch to a fixed 1600x1067 canvas. */
      var w = img.naturalWidth || 1600, h = img.naturalHeight || 1067;
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      c.toBlob(function (b) {
        if (!b) { setStatus('PNG export failed.'); return; }
        var url = URL.createObjectURL(b);
        var a = document.createElement('a');
        a.href = url; a.download = 'pid-drawing.png'; a.click();
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      });
    };
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
  };
  $('btn-export-pdf').onclick = function () {
    closeSettingsMenu();
    setStatus('In the print dialog, choose “Save as PDF” to export the sheet.');
    window.print();
  };
  /* Print the whole drawing, not the current pan/zoom (F08):
   * fit before printing, restore the user's view afterwards. */
  var viewBeforePrint = null;
  window.addEventListener('beforeprint', function () {
    viewBeforePrint = { x: editor.view.x, y: editor.view.y, zoom: editor.view.zoom };
    editor.fit();
  });
  window.addEventListener('afterprint', function () {
    if (!viewBeforePrint) return;
    editor.view.x = viewBeforePrint.x; editor.view.y = viewBeforePrint.y; editor.view.zoom = viewBeforePrint.zoom;
    viewBeforePrint = null;
    editor._applyView();
  });
  $('btn-save').onclick = function () { closeSettingsMenu(); download('pid-drawing.json', JSON.stringify(editor.toJSON(), null, 2), 'application/json'); };
  $('btn-load').onclick = function () { closeSettingsMenu(); $('file-load').click(); };
  $('file-load').addEventListener('change', function (e) {
    var f = e.target.files[0]; if (!f) return;
    f.text().then(function (txt) {
      try { editor.loadJSON(JSON.parse(txt)); if (adapter) adapter.loadDrawing(editor); resetCircuitStateC3(); if (simLive) refreshLiveSim(); /* QA38: stale readout/picker from the previous drawing must never survive a load */ setStatus('Loaded "' + f.name + '".'); }
      catch (err) { alert('Could not parse that file: ' + err.message); }
    });
    e.target.value = '';
  });
  $('chk-snap').addEventListener('change', function (e) { editor.snap = e.target.checked; });
  $('chk-ports').addEventListener('change', function (e) { editor.setPortMarkers(e.target.checked); });
  $('chk-grid').addEventListener('change', function (e) { editor.showGrid = e.target.checked; editor.render(); });
  $('chk-arrow').addEventListener('change', function (e) {
    editor.setFlowArrows(e.target.checked);
  });
  $('arrow-size').addEventListener('input', function (e) { editor.setFlowArrowSize(e.target.value); });

  /* ---------- live simulation demonstrator (Phase 1-2 slice) ---------- */
  var simLive = false, simRaf = null, simLastTs = 0, simOffsets = {}, simVelocities = {}, simFlowSigns = {}, lastSystem = null;
  /* Stage C3: per-circuit scenario editing. simScopeC2 is 'global' or a
   * circuit index (string); widgets edit circuitOverridesC3[idx] (canonical
   * units, mirrored into registry props circuit.<i>.<key> for
   * traceability) while a loop is selected. */
  var simScopeC2 = 'global';
  var circuitOverridesC3 = Object.create(null);
  var registeredCircuitsC3 = Object.create(null);
  var lastSummariesC3 = [];
  var lastCircuitSigsC3 = Object.create(null); /* index -> sorted-node signature, for override remapping when circuits appear/vanish/shift */
  var circuitSeedingC3 = false; /* QA40: true while ensureCircuitScenariosC3 registers seeds — registration echoes must not fold into overrides */
  var scopeOccupantChangedC3 = false; /* QA42: set by the remap when the scoped circuit's node signature changes (same index, new loop) — picker repaints scoped widgets */
  var CIRCUIT_EDITABLE_C3 = ['fluidId', 'temperatureC', 'glycolVolPct', 'flowM3h', 'pressureKpa', 'roughnessMm', 'bendK'];
  var reducedMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var SIM_IDLE_TEXT = $('sim-readout').textContent;
  function simFmt(n, digits) { return Number(n).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits }); }
  /* Slice 4 display conversion (A48): canonical → display and
   * back through PID_DEPS.convert. Everything fail-degrades to
   * the raw value, and without the conversion engine the display
   * unit itself stays canonical — labels never lie about units.
   * Dimensionless units (vol%, —, K factors) have no entry and
   * pass through identically in both systems. */
  var DISPLAY_IMPERIAL = { '°C': '°F', 'm³/h': 'gpm', 'kPa': 'psi', 'kW': 'hp', 'm': 'ft', 'mm': 'in', 'm/s': 'ft/s' };
  var DISPLAY_METRIC = { 'gpm/√psi': 'm³/h/√bar' }; /* canonical Cv shown as Kv when metric */
  function depsConvertOk() {
    try { return !!(window.PID_DEPS && window.PID_DEPS.convert); } catch (e) { return false; }
  }
  function dispUnitFor(canonicalUnit) {
    if (!canonicalUnit || !depsConvertOk()) return canonicalUnit;
    if (displaySystem === 'imperial') return DISPLAY_IMPERIAL[canonicalUnit] || canonicalUnit;
    return DISPLAY_METRIC[canonicalUnit] || canonicalUnit;
  }
  function dispConvert(v, fromUnit, toUnit) {
    if (typeof v !== 'number' || !Number.isFinite(v) || !fromUnit || !toUnit || fromUnit === toUnit) return v;
    try {
      var r = window.PID_DEPS.convert(v, fromUnit, toUnit);
      if (r && r.ok && Number.isFinite(r.value)) return r.value;
    } catch (e) { /* fall through to raw */ }
    return v;
  }
  function toDisplayValue(v, canonicalUnit) { return dispConvert(v, canonicalUnit, dispUnitFor(canonicalUnit)); }
  function toCanonicalValue(v, canonicalUnit) { return dispConvert(v, dispUnitFor(canonicalUnit), canonicalUnit); }
  /* Formatted readout fragment in the display unit (metric mode
   * is the identity conversion + simFmt, so legacy text renders
   * byte-identically). */
  function dsp(v, canonicalUnit, digits) {
    return simFmt(toDisplayValue(v, canonicalUnit), digits) + ' ' + dispUnitFor(canonicalUnit);
  }
  /* Display-rounded converted value for inputs/labels (S4-03/04):
   * full-precision conversions (21.62444138605754) never render
   * raw; non-numbers pass through untouched. Rounding is
   * display-only (fmtScenarioVal doctrine, S3-12) — canonical
   * storage is unaffected unless the user edits the field. */
  function fmtDispVal(v, canonicalUnit) {
    return (typeof v === 'number' && Number.isFinite(v)) ? fmtScenarioVal(toDisplayValue(v, canonicalUnit)) : v;
  }
  /* Coalesce bursts (drag pointermove fires onChange per move)
   * into one compute per animation frame instead of per event. */
  var simRefreshQueued = false;
  /* Slice 3 read path: the sim reads scenario params from the
   * registry (adapter.getScenarioValue) — the notebook is
   * authoritative since the flip. Failure-degraded: a missing
   * adapter, a missing/invalid registry value, or a throwing
   * getter falls back to the DOM widget value, exactly as the
   * sim read before. Validation is strict about type: a number
   * scenario must hand back a finite number, a string scenario
   * a non-empty string — anything else is treated as absent
   * (missing is not zero, and a stale default is never invented). */
  function scenarioNumber(name, domValue, expectedUnit) {
    if (adapter && adapter.getScenarioValue) {
      try {
        var v = adapter.getScenarioValue(name, expectedUnit || null);
        if (typeof v === 'number' && Number.isFinite(v)) return v;
      } catch (e) { /* registry path unavailable: DOM fallback below */ }
    }
    return domValue;
  }
  function scenarioString(name, domValue) {
    if (adapter && adapter.getScenarioValue) {
      try {
        var v = adapter.getScenarioValue(name);
        if (typeof v === 'string' && v.trim() !== '') return v.trim();
      } catch (e) { /* registry path unavailable: DOM fallback below */ }
    }
    return domValue;
  }
  /* Mode is an enum, not free text (S3-06): a valid registry
   * mode wins; a bogus/absent registry mode falls back to the
   * widget value if valid, else manual — never a silent
   * fall-through of an unknown string into the solve check. */
  function scenarioMode(domValue) {
    var v = scenarioString('mode', null);
    if (v === 'manual' || v === 'solve') return v;
    return (domValue === 'manual' || domValue === 'solve') ? domValue : 'manual';
  }
  /* Strict number-input parse (Phase 5 slice 2b): empty is absent,
   * never 0; garbage is NaN, never coerced. */
  function strictInputVal(el) {
    if (!el) return NaN;
    var raw = '';
    try { raw = el.value; } catch (e) { return NaN; }
    if (typeof raw !== 'string' || raw.trim() === '') return NaN;
    var v = Number(raw);
    return Number.isFinite(v) ? v : NaN;
  }
  /* Phase 5 slice 2b: effective absolute LOOP pressure for the fluid
   * backend. Canonical truth is pressureKpa (the DEFAULT mode —
   * direct pressure entry, owner decision 2027-01-01); siteElevationM
   * is its ISA AMBIENT mirror, kept consistent by the widget
   * listeners (QA2 P10-05: ambient ≠ loop pressure — elevation only
   * seeds the pressure field with the ISA value at that height;
   * pressurized loops state their pressure directly, cap 2000 kPa).
   * Registry value wins; the DOM fallback is the strictly-parsed
   * pressure widget. Invalid/absent -> undefined, and fluids.js
   * then applies its documented 1 atm default (never a coerced 0). */
  function effectivePressurePa() {
    var pk = scenarioNumber('pressureKpa',
      toCanonicalValue(strictInputVal($('sim-pressure')), 'kPa'), 'kPa');
    return (typeof pk === 'number' && Number.isFinite(pk) && pk > 0) ? pk * 1000 : undefined;
  }
  var lastProbeResult = null;
  function renderProbeReadout(result) {
    var box = $('probe-readout');
    if (!box) return;
    var probes = editor.probes || [];
    if (!probes.length) { box.innerHTML = '<p class="hint">No probes. Press Probe, then click a pipe. Probes need Live sim on.</p>'; return; }
    if (!simLive) { box.innerHTML = '<p class="hint">Turn on Live sim to read the probes.</p>'; return; }
    var PRr = window.PID_PROBES;
    if (!PRr) { box.innerHTML = '<p class="hint">Probe readout unavailable.</p>'; return; }
    var byId = {};
    ((result && result.results) || []).forEach(function (r) { byId[r.id] = r; });
    var fluidId = $('sim-fluid') ? $('sim-fluid').value : null;
    var isGlycol = /glycol/.test(fluidId || '');
    var conc = isGlycol && $('sim-glycol') ? (+$('sim-glycol').value) / 100 : null;
    var tC = $('sim-temp') ? toCanonicalValue(+$('sim-temp').value, '°C') : null;
    var pKpa = null;
    try { pKpa = toCanonicalValue(strictInputVal($('sim-pressure')), 'kPa'); } catch (err) { pKpa = null; }
    box.innerHTML = probes.map(function (probe, idx) {
      var conn = editor.getConnection(probe.connId);
      var ro = PRr.readout({ pipe: byId[probe.connId] || null, fluidId: fluidId, concentration: conc, temperatureC: tC, pressureKpa: pKpa });
      var head = '<h4>P' + (idx + 1) + (conn ? '' : ' (connection removed)') + '</h4>';
      if (ro.refusal) return head + '<p class="hint">' + escapeHtml(ro.refusal) + '</p>';
      return head + '<table class="probe-table">' + ro.rows.map(function (r) {
        return '<tr><th>' + escapeHtml(r.label) + '</th><td>' + escapeHtml(r.value) + ' ' + escapeHtml(r.unit) + (r.note ? '<br><small>' + escapeHtml(r.note) + '</small>' : '') + '</td></tr>';
      }).join('') + '</table>';
    }).join('');
  }
  function refreshLiveSim() {
    if (!simLive || simRefreshQueued) return;
    simRefreshQueued = true;
    requestAnimationFrame(function () { simRefreshQueued = false; refreshLiveSimNow(); });
  }
  function buildCircuitParamsC3() {
    var out = null;
    Object.keys(circuitOverridesC3).forEach(function (idx) {
      var ov = circuitOverridesC3[idx];
      if (!ov) return;
      var entry = {};
      if (ov.fluidId !== undefined) entry.fluidId = ov.fluidId;
      if (ov.temperatureC !== undefined) entry.temperatureC = ov.temperatureC;
      if (ov.glycolVolPct !== undefined) entry.glycolVolPct = ov.glycolVolPct;
      if (ov.flowM3h !== undefined) entry.flowM3h = ov.flowM3h;
      if (ov.roughnessMm !== undefined) entry.roughnessMm = ov.roughnessMm;
      if (ov.bendK !== undefined) entry.bendK = ov.bendK;
      if (ov.pressureKpa !== undefined) entry.pressurePa = ov.pressureKpa * 1000;
      if (Object.keys(entry).length) { (out = out || {})[idx] = entry; }
    });
    return out || undefined;
  }
  function globalScenarioCanonicalC3(name) {
    var spec = SCENARIO_WIDGETS[name] || {};
    var v = null;
    if (adapter && adapter.getScenarioValue) { try { v = adapter.getScenarioValue(name, spec.unit || null); } catch (e) { v = null; } }
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && v) return v;
    switch (name) {
      case 'fluidId': return $('sim-fluid') ? $('sim-fluid').value : 'water';
      case 'temperatureC': return toCanonicalValue($('sim-temp') ? +$('sim-temp').value : 20, '°C');
      case 'glycolVolPct': return $('sim-glycol') ? +$('sim-glycol').value : 30;
      case 'flowM3h': return toCanonicalValue($('sim-flow') ? +$('sim-flow').value : 10, 'm³/h');
      case 'pressureKpa': { var pk3 = effectivePressurePa(); return pk3 != null ? pk3 / 1000 : 101.325; }
      case 'roughnessMm': return $('sim-rough') ? +$('sim-rough').value : 0.045;
      case 'bendK': return $('sim-bendk') ? +$('sim-bendk').value : 0.3;
    }
    return v;
  }
  function ensureCircuitScenariosC3(indices) {
    if (!adapter || !adapter.registerScenarios) return;
    var descs = [];
    (indices || []).forEach(function (idx) {
      if (registeredCircuitsC3[idx]) return;
      registeredCircuitsC3[idx] = true;
      var pfx = 'circuit.' + idx + '.';
      var ov = circuitOverridesC3[idx] || {};
      function seed3(nm, fb) { var v = ov[nm] !== undefined ? ov[nm] : globalScenarioCanonicalC3(nm); return (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v) ? v : fb; }
      descs.push(
        { name: pfx + 'fluidId', label: 'Loop ' + (+idx + 1) + ' working fluid', value: seed3('fluidId', 'water'),
          constraints: { enum: ['water', 'ethylene-glycol', 'propylene-glycol', 'brine', 'r134a', 'r410a', 'r407c', 'r404a', 'r507a', 'r32', 'r22', 'r12', 'r152a', 'r290', 'r600a', 'r717', 'r1234yf', 'r1234ze-e', 'r1233zd-e'] } },
        { name: pfx + 'temperatureC', label: 'Loop ' + (+idx + 1) + ' fluid temperature', unit: '°C', value: seed3('temperatureC', 20), constraints: { min: -50, max: 100 } }, /* QA38: align with the #sim-temp widget range (-50..100) so sub-zero loops are editable */
        { name: pfx + 'glycolVolPct', label: 'Loop ' + (+idx + 1) + ' glycol concentration', unit: 'vol%', value: seed3('glycolVolPct', 30), constraints: { min: 0, max: 57 } }, /* QA38: align with #sim-glycol max (57 vol% ≈ 60 mass% EG limit) */
        { name: pfx + 'flowM3h', label: 'Loop ' + (+idx + 1) + ' volumetric flow', unit: 'm³/h', value: seed3('flowM3h', 10), constraints: { min: 0, max: 200 } },
        { name: pfx + 'pressureKpa', label: 'Loop ' + (+idx + 1) + ' system pressure', unit: 'kPa', value: seed3('pressureKpa', 101.325), constraints: { min: 10, max: 2000 } },
        { name: pfx + 'roughnessMm', label: 'Loop ' + (+idx + 1) + ' pipe roughness', unit: 'mm', value: seed3('roughnessMm', 0.045), constraints: { gte: 0 } },
        { name: pfx + 'bendK', label: 'Loop ' + (+idx + 1) + ' bend loss coefficient', value: seed3('bendK', 0.3), constraints: { gte: 0 } }
      );
    });
    if (descs.length) { circuitSeedingC3 = true; try { adapter.registerScenarios(descs); } catch (e) {} circuitSeedingC3 = false; } /* QA40: registration emits subscriber events synchronously — suppress folding seed echoes into circuitOverridesC3 */
  }
  function loadScopeWidgetsC3() {
    if (simScopeC2 === 'global') {
      var elevG3 = $('sim-elevation');
      if (elevG3) elevG3.disabled = false; /* QA38: elevation is a drawing-global (site) control */
      Object.keys(SCENARIO_WIDGETS).forEach(reflectScenario);
      return;
    }
    var idx = simScopeC2;
    var ov = circuitOverridesC3[idx] || {};
    var cs = null;
    (lastSummariesC3 || []).forEach(function (s) { if (String(s.index) === String(idx)) cs = s; });
    var eff = {
      fluidId: ov.fluidId !== undefined ? ov.fluidId : (cs ? cs.fluidId : globalScenarioCanonicalC3('fluidId')),
      temperatureC: ov.temperatureC !== undefined ? ov.temperatureC : (cs && cs.temperatureC != null ? cs.temperatureC : globalScenarioCanonicalC3('temperatureC')),
      glycolVolPct: ov.glycolVolPct !== undefined ? ov.glycolVolPct : (cs && cs.glycolVolPct != null ? cs.glycolVolPct : globalScenarioCanonicalC3('glycolVolPct')),
      flowM3h: ov.flowM3h !== undefined ? ov.flowM3h : (cs && cs.flowM3h != null ? cs.flowM3h : globalScenarioCanonicalC3('flowM3h')),
      pressureKpa: ov.pressureKpa !== undefined ? ov.pressureKpa : (cs && cs.pressurePa != null ? cs.pressurePa / 1000 : globalScenarioCanonicalC3('pressureKpa')),
      roughnessMm: ov.roughnessMm !== undefined ? ov.roughnessMm : globalScenarioCanonicalC3('roughnessMm'),
      bendK: ov.bendK !== undefined ? ov.bendK : globalScenarioCanonicalC3('bendK')
    };
    Object.keys(SCENARIO_WIDGETS).forEach(function (name) {
      if (!(name in eff)) return;
      var spec = SCENARIO_WIDGETS[name];
      var el = spec.widget ? $(spec.widget) : null;
      if (!el) return;
      var cv = eff[name];
      var dvC3 = spec.canonicalWidget ? cv : (spec.unit ? toDisplayValue(cv, spec.unit) : cv);
      /* QA38 (audit F5): mirror reflectScenario's number formatting so
       * converted values never land raw in step-validated inputs. */
      el.value = (el.type === 'number' && typeof dvC3 === 'number' && Number.isFinite(dvC3)) ?
        String((spec.unit === 'kPa' || spec.unit === 'm') ? fmtTrimVal(dvC3) : fmtScenarioVal(dvC3)) : String(dvC3);
      el.classList.remove('scenario-dead');
      var outEl = spec.output ? $(spec.output) : null;
      if (outEl) { outEl.textContent = spec.format ? spec.format(spec.unit && !spec.canonicalWidget ? toDisplayValue(cv, spec.unit) : cv) : ''; outEl.classList.remove('scenario-dead'); }
    });
    /* Elevation is the drawing-global ISA ambient mirror, not a per-circuit
     * loop pressure — disable the control and blank its readout in
     * circuit scope (pressure is truth; QA38 audit F6). */
    var eoIn3 = $('sim-elevation');
    if (eoIn3) eoIn3.disabled = true;
    var eo3 = $('sim-elevation-out');
    if (eo3) eo3.textContent = '—';
    refreshFluidNote();
  }
  function pickerLoopsC3(summaries, items, elements) {
    var loops = (summaries || []).filter(function (cs) { return cs.branchCount > 0; });
    if (loops.length) return loops;
    /* QA38 (audit F8b): legacy single-circuit returns carry no summaries,
     * so derive picker entries from the piped components — a fresh
     * one-loop drawing lists "Loop 1" before any override exists. */
    if (window.PID_SIM && window.PID_SIM.circuitComponentsOf) {
      try {
        return window.PID_SIM.circuitComponentsOf(items || [], elements || []).map(function (cc3, i3) {
          return { index: i3, nodes: cc3.nodes, branchCount: cc3.branchCount };
        }).filter(function (cs) { return cs.branchCount > 0; });
      } catch (e) { return []; }
    }
    return [];
  }
  function remapCircuitOverridesC3(loops) {
    /* QA38/QA39 (audit F4/F2): remap overrides by node-set signature so
     * indices that shift when a loop is deleted keep their values, and
     * prune circuits that no longer exist. Signature matching runs
     * FIRST (QA39: an index-first pass copied a deleted Loop 1's
     * overrides onto the surviving loop that shifted into index 0);
     * the index fallback applies only to indices never recorded. */
    var remappedC3 = Object.create(null), newSigsC3 = Object.create(null);
    loops.forEach(function (cs) { newSigsC3[cs.index] = (cs.nodes || []).slice().sort().join('|'); });
    loops.forEach(function (cs) {
      var sigC3 = newSigsC3[cs.index];
      Object.keys(lastCircuitSigsC3).forEach(function (oldIdx) {
        if (lastCircuitSigsC3[oldIdx] === sigC3 && circuitOverridesC3[oldIdx] && remappedC3[cs.index] == null) remappedC3[cs.index] = circuitOverridesC3[oldIdx];
      });
    });
    loops.forEach(function (cs) {
      if (remappedC3[cs.index] != null) return;
      if (lastCircuitSigsC3[cs.index] == null && circuitOverridesC3[cs.index]) remappedC3[cs.index] = circuitOverridesC3[cs.index];
    });
    var prevSigsC3 = lastCircuitSigsC3;
    if (simScopeC2 !== 'global' && prevSigsC3[simScopeC2] !== newSigsC3[simScopeC2]) scopeOccupantChangedC3 = true; /* QA42: scoped index changed occupant (or vanished) — widgets must repaint even when the index still exists */
    circuitOverridesC3 = remappedC3;
    lastCircuitSigsC3 = newSigsC3;
    syncCircuitRegistryC3(loops, remappedC3, prevSigsC3, newSigsC3); /* QA40: registry mirrors the remapped overrides (no deleted-circuit values linger) */
  }
  function syncCircuitRegistryC3(loops, ovMap, prevSigs, newSigs) {
    /* QA40 (audit F1): after a remap, push active override values into
     * circuit.<i>.* props, unregister props of vanished circuits, and
     * drop stale keys at indices whose occupant changed (signature
     * changed) — a deleted loop's values never survive at its index.
     * Steady-state indices are untouched apart from value pushes (own
     * echoes no-op in the subscriber). */
    if (!adapter || !adapter.unregisterScenario || !adapter.setScenarioValue) return;
    var liveIdx = Object.create(null);
    loops.forEach(function (cs) { liveIdx[cs.index] = true; });
    Object.keys(prevSigs || {}).forEach(function (oi) {
      if (liveIdx[oi]) return;
      CIRCUIT_EDITABLE_C3.forEach(function (k) { try { adapter.unregisterScenario('circuit.' + oi + '.' + k); } catch (e) {} });
      registeredCircuitsC3[oi] = false;
    });
    loops.forEach(function (cs) {
      var ov = ovMap[cs.index] || {};
      var occupantChanged = !prevSigs || prevSigs[cs.index] !== newSigs[cs.index];
      CIRCUIT_EDITABLE_C3.forEach(function (k) {
        var nm = 'circuit.' + cs.index + '.' + k;
        if (ov[k] !== undefined) { try { adapter.setScenarioValue(nm, ov[k]); } catch (e) {} }
        else if (occupantChanged) {
          var st = null;
          try { st = adapter.getScenarioState ? adapter.getScenarioState(nm) : null; } catch (e) { st = null; }
          if (st) { try { adapter.unregisterScenario(nm); } catch (e) {} registeredCircuitsC3[cs.index] = false; }
        }
      });
    });
  }
  function refreshCircuitPickerC3(summaries, items, elements) {
    var loops = pickerLoopsC3(summaries, items, elements);
    remapCircuitOverridesC3(loops);
    lastSummariesC3 = loops;
    ensureCircuitScenariosC3(loops.map(function (cs) { return cs.index; }));
    var sel = $('sim-circuit');
    if (!sel) return;
    var cur = sel.value;
    sel.innerHTML = '';
    function addOpt3(v, txt) { var o = document.createElement('option'); o.value = v; o.textContent = txt; sel.appendChild(o); }
    addOpt3('global', 'All loops (global)');
    loops.forEach(function (cs) { addOpt3(String(cs.index), 'Loop ' + (cs.index + 1)); });
    var want = cur && (cur === 'global' || loops.some(function (cs) { return String(cs.index) === cur; })) ? cur : 'global';
    sel.value = want;
    if (simScopeC2 !== want) { simScopeC2 = want; loadScopeWidgetsC3(); }
    else if (scopeOccupantChangedC3 && simScopeC2 !== 'global') loadScopeWidgetsC3(); /* QA42: same index, new occupant — repaint the surviving loop's effective values instead of the deleted loop's stale widgets */
    scopeOccupantChangedC3 = false;
  }
  function resetCircuitStateC3() {
    /* QA38 (audit F4): a new/blank drawing starts from global scope —
     * per-circuit overrides, registrations and signatures never leak
     * across Clear / Load / autosave restore. Registry circuit props
     * re-seed on the next solve (registerScenarios overwrites state). */
    circuitOverridesC3 = Object.create(null);
    registeredCircuitsC3 = Object.create(null);
    lastSummariesC3 = [];
    lastCircuitSigsC3 = Object.create(null);
    simScopeC2 = 'global';
    var selR = $('sim-circuit');
    if (selR) selR.innerHTML = '<option value="global" selected>All loops (global)</option>';
    var elevR = $('sim-elevation');
    if (elevR) elevR.disabled = false;
  }
  function refreshLiveSimNow() {
    if (!simLive) return;
    var scaleDefault = !(Number.isFinite(+editor.scaleMmPerUnit) && +editor.scaleMmPerUnit > 0);
    var PSch = window.PID_PIPE_SCHEDULE, basisSch = $('sim-schedule') ? $('sim-schedule').value : 'nominal';
    var missingSch = [];
    var items = editor.connections.map(function (c) {
      var innerSch = (PSch && basisSch !== 'nominal') ? PSch.innerDiameterMm(c.sizeDN, basisSch) : null;
      if (PSch && basisSch !== 'nominal' && innerSch === null) missingSch.push(c.sizeDN || 'untagged');
      return { id: c.id, sizeDN: c.sizeDN, floating: !c.toEl, fromEl: c.fromEl, toEl: c.toEl, system: c.system,
        fromPort: c.fromPort, toPort: c.toPort, points: editor.connectionPoints(c),
        innerDiameterMm: innerSch === null ? undefined : innerSch };
    });
    if (missingSch.length) setStatus('Pipe basis ' + basisSch + ': no table entry for ' + missingSch.join(', ') + ' — nominal DN used for those pipes.');
    var simElements = editor.elements.map(function (el) {
      var sym = SYM.byId(el.symbolId);
      return { uid: el.uid, symbolId: el.symbolId, symbolName: sym ? sym.name : '', engType: el.engType,
        eng: el.eng, tag: el.tag, label: el.label };
    });
    remapCircuitOverridesC3(pickerLoopsC3(null, items, simElements)); /* QA39: remap BEFORE the solve so a deletion this turn already carries the surviving circuits' own overrides */
    var solveRequested45 = scenarioMode($('sim-mode') ? $('sim-mode').value : 'manual') === 'solve'; /* QA45 (#3): a refused operating-point solve must lead the readout, not trail it */
    var system = window.PID_SIM.computeSystem(items, simElements, {
      fluidId: scenarioString('fluidId', $('sim-fluid').value),
      /* Slice 4: the temp/flow sliders are display-valued, so
       * their DOM fallback converts to canonical first (a dead
       * registry must never feed gpm/°F readings into the metric
       * sim). Glycol (vol% in both systems) and roughness
       * (canonical option values) read raw. */
      temperatureC: scenarioNumber('temperatureC', toCanonicalValue($('sim-temp') ? +$('sim-temp').value : 20, '°C'), '°C'),
      glycolVolPct: scenarioNumber('glycolVolPct', $('sim-glycol') ? +$('sim-glycol').value : 30, 'vol%'),
      flowM3h: scenarioNumber('flowM3h', toCanonicalValue($('sim-flow') ? +$('sim-flow').value : 10, 'm³/h'), 'm³/h'),
      roughnessMm: scenarioNumber('roughnessMm', +$('sim-rough').value, 'mm'), minorK: 0,
      solveOperatingPoint: solveRequested45,
      bendK: scenarioNumber('bendK', $('sim-bendk') ? +$('sim-bendk').value : 0.3),
      pressurePa: effectivePressurePa(),
      circuits: buildCircuitParamsC3(), /* Stage C3: per-circuit overrides (undefined on plain global drawings) */
      scaleMmPerUnit: scaleDefault ? window.PID_SIM.DEFAULT_SCALE_MM_PER_UNIT : editor.scaleMmPerUnit,
      defaultDiameterMm: window.PID_SIM.DEFAULT_DIAMETER_MM
    });
    lastSystem = system.ok ? system : null;
    var result = system.pipe;
    var readout = $('sim-readout');
    if (!system.ok) {
      simVelocities = {}; simFlowSigns = {};
      editor.setSimFlow(true, simVelocities);
      readout.textContent = system.error || (result && result.error) || 'Simulation failed.'; /* QA38 (audit F2): computeSystem refusals carry system.error; pipe may be a sanitized-manual placeholder with no error */
      readout.classList.add('sim-error');
      refreshCircuitPickerC3(null, items, simElements); /* QA41 (audit): picker/scope/registrations track current topology even when the solve refuses — summaries are absent on failure, components fallback supplies them; a vanished selected index snaps scope back to global so the user can always recover by editing the surviving loop */
      return;
    }
    readout.classList.remove('sim-error');
    var blockingIssues45 = (system.blockingIssues && system.blockingIssues.length) ? system.blockingIssues
      : (system.systemIssues || []).filter(function (i) { return i.level === 'error'; }); /* QA45 (#5): structured blocking subset, systemIssues fallback */
    if (blockingIssues45.length) {
      readout.classList.add('sim-error'); /* e.g. chiller without a tower: hydraulics ran, system cannot */
    }
    refreshCircuitPickerC3(system.circuitSummaries, items, simElements); /* Stage C3 + QA38: circuit picker + per-circuit registry groups (component fallback for legacy returns) */
    simVelocities = window.PID_SIM.velocityByConnection(result);
    lastProbeResult = result; renderProbeReadout(result); /* P1 probes */
    simFlowSigns = system.flowSignsByConnection || {};
    editor.setSimFlow(true, simVelocities);
    var velocities = result.results.filter(function (r) { return !r.skipped; }).map(function (r) { return r.velocityMps; });
    var skipped = result.results.filter(function (r) { return r.skipped; }).length;
    /* QA48 (Ultra QA LOW): in a multi-circuit/network solve with no single
     * scalar Q, result.flowM3h still carries the manual slider value
     * (sim.js overwrites it only for single-circuit solves) — leading the
     * headline with it presented the slider as the solved flow. Omit the
     * scalar; the ⚙ segment below lists the per-pump solved flows. */
    var opNullScalar48 = !!(system.operatingPoint && system.operatingPoint.solved && system.operatingPoint.flowM3h == null);
    var text = (opNullScalar48 ? '' : dsp(result.flowM3h, 'm³/h', 1) + ' · ') + result.fluid.fluidId + ' ' +
      fmtScenarioVal(toDisplayValue(result.fluid.temperatureC, '°C')) + ' ' + dispUnitFor('°C') +
      ' · ΣΔp ' + dsp(result.totalPressureDropPa / 1000, 'kPa', 2) + ' over ' + result.computedCount +
      ' pipe(s)' + (velocities.length ? ' · v ' + simFmt(toDisplayValue(Math.min.apply(null, velocities), 'm/s'), 2) + '–' +
        simFmt(toDisplayValue(Math.max.apply(null, velocities), 'm/s'), 2) + ' ' + dispUnitFor('m/s') : '') +
      (scaleDefault ? ' · route length at default ' + fmtTrimVal(toDisplayValue(10, 'mm')) + ' ' + dispUnitFor('mm') + '/unit (calibrate with a dimension)' : ''); /* QA13: 3dp display trim — fmtScenarioVal printed the exact mm->in factor unrounded (0.393701) */
    var selected = result.results.filter(function (r) { return r.id === editor.selectedConnId && !r.skipped; })[0];
    if (selected) {
      text += ' · selected ' + selected.id + ': DN' + selected.diameterMm + (selected.estimatedDiameter ? '*' : '') +
        ' L=' + dsp(selected.lengthM, 'm', 1) + (selected.bendWeight > 0 ? ' bends=' + simFmt(selected.bendWeight, 1) : '') + ' v=' + dsp(selected.velocityMps, 'm/s', 2) + ' Re=' +
        Math.round(selected.reynolds).toLocaleString() + ' Δp=' + dsp(selected.pressureDropPa / 1000, 'kPa', 2);
    }
    if (result.warnings.length) text += ' · ⚠ ' + result.warnings.join(' ');
    /* QA2 P10-06: name the property backend honestly — table-fallback
     * numbers must never pass as CoolProp results. */
    if (result.fluid && result.fluid.backend === 'tables') {
      /* QA3 MEDIUM-1: "not loaded" is only honest when it isn't —
       * with CoolProp ready, tables serving means no CoolProp model
       * exists for this fluid/state (glycol INCOMP, deadband, …). */
      var cpSt = (window.PID_FLUIDS && typeof window.PID_FLUIDS.coolpropStatus === 'function') ? window.PID_FLUIDS.coolpropStatus() : 'unavailable';
      text += (cpSt === 'ready')
        ? ' · fluid properties from tables (CoolProp loaded; no CoolProp model for this fluid/state)'
        : ' · fluid properties from tables (CoolProp WASM not loaded)';
    }
    if (skipped) text += ' · ' + skipped + ' floating/incomplete pipe(s) skipped.';
    var computedComponents = system.components.filter(function (c) { return !c.skipped; });
    if (system.components.length) {
      text += ' · components ΣΔp ' + dsp(system.totals.componentDpPa / 1000, 'kPa', 2) + ' (' +
        computedComponents.length + ' live)';
      if (system.totals.pumpRisePa > 0) text += ' · pump rise ' + dsp(system.totals.pumpRisePa / 1000, 'kPa', 1);
      text += system.totals.netPa == null ? ' · net — (no single-loop balance)' : ' · net ' + dsp(system.totals.netPa / 1000, 'kPa', 1); /* QA46 (LOW): null net (branched/PD networks) rendered as 0.0 kPa via null/1000===0 */
    }
    if (system.operatingPoint && system.operatingPoint.solved) {
      var op = system.operatingPoint;
      var opLabel = op.topology === 'parallel-section' ? 'solved parallel-section operating point'
        : op.topology === 'network' ? 'solved network operating point' /* QA47 (HIGH-2): nodal multi-pump/multi-loop solves are networks, not a series point — never mislabelled */
        : (op.pumps && op.pumps.length > 1 ? 'solved series operating point (' + op.pumps.length + ' pumps)' : 'solved operating point');
      var opSource = op.topology === 'network' ? 'nodal network' : op.source === 'points' ? 'depicted curve' : op.source === 'mixed' ? 'mixed pump curves'
        : op.source === 'pd-fixed-flow' ? 'PD fixed flow' : op.source === 'pd-constant' ? 'PD constant rise' : 'parametric curve'; /* APP-01: PD model is fixed-flow (A14); 'pd-fixed-flow' must not fall through to 'parametric curve' */
      /* QA47 (HIGH-2): flowM3h/headM are null when no single scalar Q/H
       * exists (multi-loop / unequal parallel pumps) — dsp(null) used
       * to print Q=0.00 · H(eq)=0.0. Render per-pump flows instead. */
      var opFlowText47 = op.flowM3h != null ? ('Q' + (op.topology === 'parallel-section' ? ' total ' : '=') + dsp(op.flowM3h, 'm³/h', 2))
        : (op.pumpFlows ? 'pump flows ' + Object.keys(op.pumpFlows).map(function (u47) { return u47 + ' ' + dsp(op.pumpFlows[u47], 'm³/h', 2); }).join(', ') : 'Q —');
      text += ' · ⚙ ' + opLabel + ': ' + opFlowText47 +
        (op.headM != null ? ' · H(eq)=' + dsp(op.headM, 'm', 1) : '') +
        (op.branchFlowsM3h ? ' · branches ' + op.branchFlowsM3h.map(function (f) { return dsp(f, 'm³/h', 2); }).join(' / ') : '') +
        ' (' + opSource + ')';
    } else if (system.branchFlowsM3h) {
      text += ' · parallel branches: ' + system.branchFlowsM3h.map(function (f) { return dsp(f, 'm³/h', 2); }).join(' / ');
    }
    var loopSummariesC2 = (system.circuitSummaries || []).filter(function (cs) { return cs.branchCount > 0; });
    if (loopSummariesC2.length > 1) {
      /* Stage C2: per-loop readout (no per-circuit editing UI until C3). */
      text += ' · loops: ' + loopSummariesC2.map(function (cs, csi) {
        var fl = cs.pumps && cs.pumps.length ? cs.pumps.map(function (u) {
          return Number.isFinite(cs.pumpFlows[u]) ? u + ' ' + dsp(cs.pumpFlows[u], 'm³/h', 2) : u + ' —';
        }).join(', ') : ('no pump' + (cs.flowM3h != null ? ' · stated ' + dsp(cs.flowM3h, 'm³/h', 2) : '')); /* C3: pump-less stated-flow display */
        var fluidLbl = cs.fluidId + ((cs.fluidId === 'ethylene-glycol' || cs.fluidId === 'propylene-glycol') && cs.glycolVolPct != null ? ' ' + simFmt(cs.glycolVolPct, 0) + '%' : '') + /* QA26/QA27 + QA39: explicit 0% renders on glycol fluids; never a % badge on water/refrigerants */
          (cs.temperatureC != null ? ' ' + fmtScenarioVal(toDisplayValue(cs.temperatureC, '°C')) + ' ' + dispUnitFor('°C') : ''); /* QA28: temperature in active display units, like the main readout */
        return 'Loop ' + (cs.index != null ? cs.index + 1 : csi + 1) + ' (' + fluidLbl + '): ' + fl + ' · ΣΔp ' + dsp(((cs.pipeDpPa || 0) + (cs.componentDpPa || 0)) / 1000, 'kPa', 1) + ' · ' + cs.boundary; /* QA27 index + C3 per-loop totals from circuitSummaries */
      }).join(' | ');
    } else if (loopSummariesC2.length === 1 && loopSummariesC2[0].boundary) {
      text += ' · ' + loopSummariesC2[0].boundary; /* QA38 (audit F3): single-loop boundary kind is visible (headline flow is the solved flow) */
    }
    var fbWarn45 = (system.warnings || []).filter(function (w) { return /falling back to legacy/.test(w); })[0]; /* QA46: hoisted — the lead below carries it, the tail must not repeat it */
    var blockingTexts46 = blockingIssues45.map(function (i) { return i.text; });
    var componentWarnings = system.warnings.slice(result.warnings.length).filter(function (w) {
      return blockingTexts46.indexOf(w) < 0 && w !== fbWarn45; /* QA46 (MEDIUM): blocking/fallback texts lead the readout — never duplicated at the tail */
    });
    if (componentWarnings.length) text += ' · ⚠ ' + componentWarnings.join(' ');
    /* QA45 (#3/#5): refusals and blocking completeness gaps LEAD the
     * readout — solved/manual figures must never headline over a
     * refused solve or a blocking system gap (previously both were
     * buried at the tail while headline flows read as valid). */
    var lead45 = '';
    if (blockingIssues45.length) {
      lead45 += '⚠ System incomplete (blocking): ' + blockingIssues45.map(function (i) { return i.text; }).join(' ') + ' Hydraulics below are provisional. ';
    }
    if (solveRequested45 && system.operatingPoint && !system.operatingPoint.solved) {
      lead45 += '⚠ Operating point NOT solved: ' + (system.operatingPoint.reason || 'no operating point inside the pump curve ranges') + ' — figures below are the manual stated-flow evaluation, not a solution. ';
      readout.classList.add('sim-error');
    }
    if (fbWarn45) {
      lead45 += '⚠ ' + fbWarn45 + ' ';
      readout.classList.add('sim-error');
    }
    if (lead45) text = lead45 + text;
    readout.textContent = text;
    /* UI-06: never rebuild the inspector while the user is typing in it —
     * replacing its DOM would drop the focused field (and its text). */
    var inspectorHasFocus = document.activeElement && document.activeElement.closest &&
      document.activeElement.closest('#inspector');
    if (editor.selectedId && !inspectorHasFocus) renderInspector();
  }
  function simTick(ts) {
    if (!simLive) return;
    var dt = simLastTs ? Math.min(0.1, (ts - simLastTs) / 1000) : 0;
    simLastTs = ts;
    editor.svg.querySelectorAll('.pid-sim-flow').forEach(function (path) {
      var id = path.getAttribute('data-conn');
      var conn = editor.getConnection(id);
      var v = simVelocities[id] || 0;
      /* Solved direction (topology traversal, A39) beats drawing
       * order; the manual reverse-arrow is only the fallback. */
      var dir = simFlowSigns[id] != null ? simFlowSigns[id] : (conn && conn.reversed ? -1 : 1);
      if (!reducedMotion) simOffsets[id] = (simOffsets[id] || 0) - dir * v * dt * 48; /* 48 px per (m/s·s): visual scale only */
      path.style.strokeDashoffset = simOffsets[id] || 0;
    });
    simRaf = requestAnimationFrame(simTick);
  }
  $('btn-sim-toggle').addEventListener('click', function () {
    simLive = !simLive;
    this.setAttribute('aria-pressed', String(simLive));
    this.textContent = simLive ? '⏸ Live sim' : '▶ Live sim';
    if (simLive) {
      refreshLiveSim();
      simLastTs = 0;
      simRaf = requestAnimationFrame(simTick);
      setStatus('Live sim on. Manual flow: stated total flow (split across supported parallel branches). Solve with pump: operating point for series pumps or a parallel section (trunk or branch pumps).');
    } else {
      if (simRaf) cancelAnimationFrame(simRaf);
      simRaf = null;
      lastSystem = null;
      editor.setSimFlow(false, {});
      var readout = $('sim-readout');
      readout.textContent = SIM_IDLE_TEXT;
      readout.classList.remove('sim-error');
      setStatus('Live sim off.');
    }
  });
  /* Scenario inputs (B0-5, slice 2): sim-bar state mirrored into
   * the registry as scenario: properties. Writes ride along on the
   * existing listeners; since slice 3 refreshLiveSimNow reads
   * these registry values back (DOM fallback when the registry
   * path is unavailable/invalid). minorK is a hardcoded 0 in
   * refreshLiveSimNow (no UI input), not registered. */
  /* Registry → widget reflection (slice 3 follow-up, S3-01):
   * programmatic registry writes must show up in the sim-bar
   * widgets + output labels, and a refused widget edit snaps
   * back to the registry value instead of split-braining. */
  /* Display rounding only (S3-12): converted values like
   * 300 K → 26.850000000000023 °C read clean in labels; the
   * registry and sim keep full precision. */
  function fmtScenarioVal(v) { return Number(Number(v).toFixed(6)); }
  /* QA2 (P8-04 completion): Pressure/Elevation display trim — 3 dp
   * is far beyond widget step precision (0.1 kPa / 1 m) and stops
   * 6-dp conversions (988.499853 m) clipping in the number fields
   * and output labels. Display-only, like fmtScenarioVal. */
  function fmtTrimVal(v) { return Number(Number(v).toFixed(3)); }
  /* Slice 4: `unit` is the CANONICAL (registry) unit. Sliders are
   * display-valued — their min/max/step switch per system
   * (imperial bounds are exact conversions of the canonical
   * widget domain, flow's max shaved inside 200 m³/h so a
   * dragged-to-max write can never epsilon-refuse). Selects keep
   * canonical option values; only their labels convert. */
  var SCENARIO_WIDGETS = {
    fluidId: { widget: 'sim-fluid' },
    temperatureC: { widget: 'sim-temp', output: 'sim-temp-out', unit: '°C',
      ranges: { metric: { min: -50, max: 100, step: 1 }, imperial: { min: -58, max: 212, step: 1 } }, /* QA39 (audit F4): widget domain matches index.html (-50..100 °C = -58..212 °F) so sub-zero loops are enterable in both systems */
      format: function (v) { return fmtScenarioVal(v) + ' ' + dispUnitFor('°C'); } },
    glycolVolPct: { widget: 'sim-glycol', output: 'sim-glycol-out', unit: 'vol%',
      format: function (v) { return fmtScenarioVal(v) + ' ' + dispUnitFor('vol%'); } },
    flowM3h: { widget: 'sim-flow', output: 'sim-flow-out', unit: 'm³/h',
      ranges: { metric: { min: 0, max: 200, step: 0.5 }, imperial: { min: 0, max: 880, step: 2 } },
      format: function (v) { return fmtScenarioVal(v).toLocaleString() + ' ' + dispUnitFor('m³/h'); } },
    pressureKpa: { widget: 'sim-pressure', output: 'sim-pressure-out', unit: 'kPa',
      /* QA2 P10-05: range is the LOOP pressure range (10–2000 kPa ≈
       * hydronic practice), not the ISA ambient band — the old 110 kPa
       * cap silently refused ordinary pressurized-loop pressures.
       * QA3 (LOW-2): step 0.001 puts the 101.325 seed and every 3-dp
       * trimmed write on-grid (no stepMismatch); imperial bounds are
       * the exact conversions of the metric bounds, widened to cover
       * them (no rangeUnderflow/Overflow at the extremes). */
      ranges: { metric: { min: 10, max: 2000, step: 0.001 }, imperial: { min: 1.45, max: 290.08, step: 0.001 } },
      format: function (v) { return fmtTrimVal(v) + ' ' + dispUnitFor('kPa'); } },
    siteElevationM: { widget: 'sim-elevation', output: 'sim-elevation-out', unit: 'm',
      ranges: { metric: { min: -500, max: 11000, step: 0.001 }, imperial: { min: -1640.42, max: 36089.24, step: 0.001 } },
      format: function (v) { return fmtTrimVal(v) + ' ' + dispUnitFor('m'); } },
    roughnessMm: { widget: 'sim-rough', unit: 'mm', canonicalWidget: true },
    bendK: { widget: 'sim-bendk' },
    mode: { widget: 'sim-mode' }
  };
  /* Per-fluid HVAC warning line (QA6, owner request): every fluid
   * definition in js/fluids.js carries a warning (safety/regulatory/
   * model limits for HVAC P&ID use); show the selected fluid's here.
   * Reads the select's own value, so user changes, registry
   * reflections and boot all paint the same text. */
  function refreshFluidNote() {
    var noteEl = $('sim-fluid-note');
    if (!noteEl) return;
    var sel = $('sim-fluid');
    var f = (sel && window.PID_FLUIDS && typeof window.PID_FLUIDS.byId === 'function') ? window.PID_FLUIDS.byId(sel.value) : null;
    noteEl.textContent = (f && f.warning) ? ('⚠ ' + f.name + ': ' + f.warning) : '';
  }
  function reflectScenario(name) {
    var spec = SCENARIO_WIDGETS[name];
    if (!spec) return;
    if (simScopeC2 !== 'global') { loadScopeWidgetsC3(); return; } /* QA38: circuit scope repaints from the circuit's effective values — global registry echoes never overwrite them, and invalid inputs snap back (audit F5/F6) */
    if (!adapter || !adapter.getScenarioValue) return;
    if (name === 'fluidId') refreshFluidNote();
    /* Display-unit read (slice 4): the registry converts from the
     * scenario's canonical unit to what the widget shows. Selects
     * with canonical option values (roughness) read canonical. */
    var readUnit = spec.canonicalWidget ? (spec.unit || null) : (spec.unit ? dispUnitFor(spec.unit) : null);
    var v = null;
    try { v = adapter.getScenarioValue(name, readUnit); } catch (e) { return; }
    var outEl = spec.output ? $(spec.output) : null;
    var widgetEl = $(spec.widget);
    if (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v))) {
      /* Dead state (S3-12, closed here): flag visibly — output
       * blanks to '—' in danger color, widget dims — but the
       * widget VALUE is kept: it remains the sim's DOM fallback
       * truth and stays editable, so typing recovers the sync. */
      if (outEl) { outEl.textContent = '—'; outEl.classList.add('scenario-dead'); }
      if (widgetEl) widgetEl.classList.add('scenario-dead');
      /* Recovery hint (S4-05): a changed value clears the dead
       * state; re-submitting the identical value does not (deps
       * {unchanged:true} contract) — say so where users look. */
      var deadTitle = 'Scenario state is not valid — enter a different value to recover.';
      if (widgetEl) widgetEl.title = deadTitle;
      if (outEl) outEl.title = deadTitle;
      return;
    }
    if (outEl) { outEl.classList.remove('scenario-dead'); if (outEl.title === 'Scenario state is not valid — enter a different value to recover.') outEl.title = ''; }
    if (widgetEl) { widgetEl.classList.remove('scenario-dead'); if (widgetEl.title === 'Scenario state is not valid — enter a different value to recover.') widgetEl.title = ''; }
    var el = widgetEl;
    if (el) {
      /* P8-04: number inputs show display-rounded values — a reflected
       * full-precision conversion (84.55600000000001) never renders raw
       * into Pressure/Elevation. Sliders/selects keep exact handling. */
      /* QA2: Pressure/Elevation number widgets trim to 3 dp — a
       * 6-dp conversion (988.499853 m) clipped in the field. */
      var sv = (el.type === 'number' && typeof v === 'number' && Number.isFinite(v)) ? String((spec.unit === 'kPa' || spec.unit === 'm') ? fmtTrimVal(v) : fmtScenarioVal(v)) : String(v);
      /* Selects: only land on a real option (a converted value
       * with no matching option would blank the widget). */
      var isSelect = el.tagName === 'SELECT';
      var hasOption = true;
      if (isSelect && el.options) {
        hasOption = false;
        for (var oi = 0; oi < el.options.length; oi++) { if (el.options[oi].value === sv) { hasOption = true; break; } }
      }
      if (hasOption) el.value = sv;
    }
    if (spec.output) {
      var out = $(spec.output);
      if (out) out.textContent = spec.format ? spec.format(v) : String(v);
    }
    /* QA3 (Gemini MEDIUM-2): keep the elevation mirror honest on
     * EVERY reflection path — while the effective LOOP pressure is
     * outside the ISA band the elevation output reads '—' (never the
     * stored metres beside a pressurized-loop pressure), and a
     * pressure reflection back in-band repaints the mirror. Covers
     * units switches and programmatic registry writes, which bypass
     * the widget listeners' own dash handling. */
    if ((name === 'siteElevationM' || name === 'pressureKpa') && window.PID_FLUIDS &&
        typeof window.PID_FLUIDS.elevationFromPressurePa === 'function') {
      var pkDisp = null, pkKpa = null;
      var elevOut = $('sim-elevation-out');
      try { pkDisp = adapter.getScenarioValue('pressureKpa', dispUnitFor('kPa')); } catch (e) { pkDisp = null; }
      if (typeof pkDisp === 'number' && Number.isFinite(pkDisp)) pkKpa = toCanonicalValue(pkDisp, 'kPa');
      if (elevOut && typeof pkKpa === 'number' && Number.isFinite(pkKpa)) {
        var invNow = null;
        try { invNow = window.PID_FLUIDS.elevationFromPressurePa(pkKpa * 1000); } catch (e) { invNow = null; }
        if (!invNow || !invNow.ok) elevOut.textContent = '—';
        else if (name === 'pressureKpa') reflectScenario('siteElevationM');
      }
    }
  }
  function syncScenario(name, value) {
    if (simScopeC2 !== 'global' && CIRCUIT_EDITABLE_C3.indexOf(name) >= 0) {
      var ovC3 = circuitOverridesC3[simScopeC2] || (circuitOverridesC3[simScopeC2] = {});
      var hadC3 = name in ovC3, prevC3 = ovC3[name];
      ovC3[name] = value;
      if (adapter && adapter.setScenarioValue) {
        var rrC3 = null;
        try { rrC3 = adapter.setScenarioValue('circuit.' + simScopeC2 + '.' + name, value); } catch (e) { rrC3 = null; }
        if (rrC3 && rrC3.ok === false) { /* QA38 (audit F7): registry refusal (constraints/type) restores the override — the sim never solves with a value the registry rejected */
          if (hadC3) ovC3[name] = prevC3; else delete ovC3[name];
          loadScopeWidgetsC3(); /* QA39 (audit F3): snap the widget back to the effective value — never leave refused text on screen */
          return false;
        }
      }
      if (name === 'fluidId' && (value === 'ethylene-glycol' || value === 'propylene-glycol') && ovC3.glycolVolPct == null) {
        /* QA38 (audit F1, CRITICAL): switching a loop to glycol without
         * a stated concentration must not strip the inherited one (A51
         * clearing makes EG/PG refuse without concentration) — commit
         * the displayed concentration into this circuit's override. */
        var gC3 = globalScenarioCanonicalC3('glycolVolPct');
        if (typeof gC3 === 'number' && Number.isFinite(gC3)) {
          ovC3.glycolVolPct = gC3;
          if (adapter && adapter.setScenarioValue) { try { adapter.setScenarioValue('circuit.' + simScopeC2 + '.glycolVolPct', gC3); } catch (e) {} }
        }
      } else if (name === 'fluidId' && ovC3.glycolVolPct != null && value !== 'ethylene-glycol' && value !== 'propylene-glycol') {
        delete ovC3.glycolVolPct; /* QA39 (audit F5a): no stale glycol % rides onto water/refrigerant loops */
      }
      return true;
    }
    if (!(adapter && adapter.setScenarioValue)) return true; /* no registry: DOM stays authoritative */
    var r = null;
    try { r = adapter.setScenarioValue(name, value); } catch (e) { r = null; }
    if (r && r.ok) return true;
    /* Refused (constraint/type): snap the widget back to the
     * registry value — never let DOM and registry disagree
     * silently about what the sim is using (S3-04). */
    reflectScenario(name);
    return false;
  }
  /* Slice 4: apply the active system's slider ranges + roughness
   * labels. Option values stay canonical (mm); only text converts. */
  function applyWidgetRanges() {
    Object.keys(SCENARIO_WIDGETS).forEach(function (name) {
      var spec = SCENARIO_WIDGETS[name];
      if (!spec.ranges) return;
      var el = $(spec.widget);
      if (!el) return;
      /* S4-01: imperial ranges only when conversion actually
       * works — otherwise canonical ranges/labels stay honest
       * (32..194 with °C labels would clamp and refuse silently). */
      var rg = (depsConvertOk() && spec.ranges[displaySystem]) ? spec.ranges[displaySystem] : spec.ranges.metric;
      el.min = rg.min; el.max = rg.max; el.step = rg.step;
    });
    var rough = $('sim-rough');
    if (rough && rough.options) {
      for (var i = 0; i < rough.options.length; i++) {
        var opt = rough.options[i];
        var cv = Number(opt.value);
        if (!Number.isFinite(cv)) continue;
        var prefix = (opt.textContent || '').split('·')[0].replace(/\s+$/, '');
        opt.textContent = prefix + ' · ' + fmtScenarioVal(toDisplayValue(cv, 'mm')) + ' ' + dispUnitFor('mm');
      }
    }
  }
  /* Boot order matters: the HTML widget values are metric
   * defaults. Capture them as canonical, apply the persisted
   * system's ranges, then re-express the values for display —
   * all before scenario registration below reads the widgets. */
  /* S4-02: canonical boot seeds captured BEFORE range snapping —
   * registration below consumes these exact values, never the
   * step-snapped slider readings (10 m³/h must not drift to
   * 9.9935 via a 44 gpm snap). */
  var bootCanonicalSeeds = {};
  (function seedWidgetsForDisplay() {
    if (!depsConvertOk()) displaySystem = 'metric'; /* S4-01: no engine, no imperial */
    var seeds = [];
    Object.keys(SCENARIO_WIDGETS).forEach(function (name) {
      var spec = SCENARIO_WIDGETS[name];
      if (!spec.ranges || !spec.unit) return;
      var el = $(spec.widget);
      if (el) {
        seeds.push({ el: el, canonical: +el.value, unit: spec.unit });
        bootCanonicalSeeds[name] = +el.value;
      }
    });
    applyWidgetRanges();
    /* P8-04: number inputs boot display-rounded (sliders keep the
     * full-precision conversion they step-snap from). */
    seeds.forEach(function (s) { s.el.value = (s.el.type === 'number') ? fmtDispVal(s.canonical, s.unit) : toDisplayValue(s.canonical, s.unit); });
    /* Output labels follow the seeded display values immediately
     * (no stale metric text beside an imperial slider). */
    Object.keys(SCENARIO_WIDGETS).forEach(function (name) {
      var spec = SCENARIO_WIDGETS[name];
      if (!spec.output || !spec.format) return;
      var wEl = $(spec.widget), oEl = $(spec.output);
      if (wEl && oEl) oEl.textContent = spec.format(+wEl.value);
    });
    var unitsSel = $('sim-units');
    if (unitsSel) {
      unitsSel.value = displaySystem;
      var impOpt = unitsSel.querySelector ? unitsSel.querySelector('option[value="imperial"]') : null;
      if (impOpt && !depsConvertOk()) impOpt.disabled = true;
    }
  })();
  if (adapter && adapter.registerScenarios) {
    try {
      /* Constraints mirror the widget domains (S3-04): numeric
       * bounds are the range/select limits in index.html; enums
       * are the select options (fluidId includes brine/
       * refrigerant — the registry accepts the selection and
       * fluids.js keeps failing it explicitly, as before). */
      adapter.registerScenarios([
        { name: 'fluidId', label: 'Working fluid', value: $('sim-fluid').value,
          constraints: { enum: ['water', 'ethylene-glycol', 'propylene-glycol', 'brine', 'r134a', 'r410a', 'r407c', 'r404a', 'r507a', 'r32', 'r22', 'r12', 'r152a', 'r290', 'r600a', 'r717', 'r1234yf', 'r1234ze-e', 'r1233zd-e'] } },
        { name: 'temperatureC', label: 'Fluid temperature', unit: '°C',
          value: bootCanonicalSeeds.temperatureC != null ? bootCanonicalSeeds.temperatureC : toCanonicalValue(+$('sim-temp').value, '°C'),
          constraints: { min: -50, max: 100 } }, /* QA39: align with the widget domain (sub-zero capable) */
        { name: 'glycolVolPct', label: 'Glycol concentration', unit: 'vol%', value: $('sim-glycol') ? +$('sim-glycol').value : 30,
          constraints: { min: 0, max: 57 } }, /* QA39: align with #sim-glycol max (57 vol% ≈ 60 mass% EG limit) */
        { name: 'flowM3h', label: 'Volumetric flow', unit: 'm³/h',
          value: bootCanonicalSeeds.flowM3h != null ? bootCanonicalSeeds.flowM3h : toCanonicalValue(+$('sim-flow').value, 'm³/h'),
          constraints: { min: 0, max: 200 } },
        { name: 'roughnessMm', label: 'Pipe roughness', unit: 'mm', value: +$('sim-rough').value,
          constraints: { gte: 0 } },
        { name: 'bendK', label: 'Route bend loss coefficient', value: $('sim-bendk') ? +$('sim-bendk').value : 0.3,
          constraints: { gte: 0 } },
        { name: 'pressureKpa', label: 'System pressure', unit: 'kPa',
          value: bootCanonicalSeeds.pressureKpa != null ? bootCanonicalSeeds.pressureKpa : 101.325,
          constraints: { min: 10, max: 2000 } },
        { name: 'siteElevationM', label: 'Site elevation', unit: 'm',
          value: bootCanonicalSeeds.siteElevationM != null ? bootCanonicalSeeds.siteElevationM : 0,
          constraints: { min: -500, max: 11000 } },
        { name: 'mode', label: 'Simulation mode', value: $('sim-mode') ? $('sim-mode').value : 'manual',
          constraints: { enum: ['manual', 'solve'] } }
      ]);
    } catch (e) { /* scenario registration is best-effort; refreshLiveSimNow keeps its DOM fallback */ }
  }
  /* Reactivity (S3-01): any scenario write path — widget sync,
   * programmatic setScenarioValue, direct registry writes —
   * reflects into the sim-bar widgets and re-runs the live sim.
   * Registry events dispatch after state settles, and widget
   * reflection fires no input events, so this cannot loop.
   * Progressive enhancement: without a subscribable registry
   * the widget listeners below still drive everything. */
  if (adapter && adapter.registry && typeof adapter.registry.subscribe === 'function' && adapter.parseScenarioPropertyId) {
    try {
      adapter.registry.subscribe(function (evt) {
        if (!evt || typeof evt.id !== 'string') return;
        var parsed = null;
        try { parsed = adapter.parseScenarioPropertyId(evt.id); } catch (e) { return; }
        if (!parsed) return;
        var cmC3 = /^circuit\.(\d+)\.(.+)$/.exec(parsed.name);
        if (cmC3 && CIRCUIT_EDITABLE_C3.indexOf(cmC3[2]) >= 0) {
          if (circuitSeedingC3) return; /* QA40: seed-registration echo — effective values, not user overrides; never fold */
          /* QA38 (audit F7): programmatic circuit.<i>.<key> writes are
           * first-class — fold them into the override the sim solves
           * with (own-write echoes are no-ops: value already current). */
          var cIdxC3 = cmC3[1], cKeyC3 = cmC3[2];
          var cUnitC3 = ({ temperatureC: '°C', glycolVolPct: 'vol%', flowM3h: 'm³/h', pressureKpa: 'kPa', roughnessMm: 'mm' })[cKeyC3] || null;
          var cValC3 = null;
          try { cValC3 = adapter.getScenarioValue(parsed.name, cUnitC3); } catch (e) { cValC3 = null; }
          if (cValC3 == null) return;
          var ovE3 = circuitOverridesC3[cIdxC3] || (circuitOverridesC3[cIdxC3] = {});
          if (ovE3[cKeyC3] === cValC3) return;
          ovE3[cKeyC3] = cValC3;
          if (cKeyC3 === 'fluidId' && cValC3 !== 'ethylene-glycol' && cValC3 !== 'propylene-glycol') delete ovE3.glycolVolPct; /* QA39: non-glycol switch drops any stale glycol override */
          if (cKeyC3 === 'fluidId' && (cValC3 === 'ethylene-glycol' || cValC3 === 'propylene-glycol') && ovE3.glycolVolPct == null) {
            var gE3 = null;
            try { gE3 = adapter.getScenarioValue('circuit.' + cIdxC3 + '.glycolVolPct', 'vol%'); } catch (e) { gE3 = null; }
            if (!(typeof gE3 === 'number' && Number.isFinite(gE3))) gE3 = globalScenarioCanonicalC3('glycolVolPct');
            if (typeof gE3 === 'number' && Number.isFinite(gE3)) ovE3.glycolVolPct = gE3;
          }
          ensureCircuitScenariosC3([cIdxC3]);
          if (String(simScopeC2) === String(cIdxC3)) loadScopeWidgetsC3();
          refreshLiveSim();
          return;
        }
        if (!SCENARIO_WIDGETS[parsed.name]) return;
        reflectScenario(parsed.name);
        refreshLiveSim();
      });
    } catch (e) { /* subscription unavailable: widget listeners remain authoritative */ }
  }
  /* QA2 P10-06: when the CoolProp WASM finishes loading (kicked by
   * the first properties() call), re-run the live sim so numbers
   * upgrade from the tables — no reload, no manual nudge. */
  if (window.PID_FLUIDS && typeof window.PID_FLUIDS.onCoolpropReady === 'function') {
    try { window.PID_FLUIDS.onCoolpropReady(function () { refreshLiveSim(); }); } catch (e) { /* hookup is progressive enhancement */ }
  }
  /* Slice 4: sliders are display-valued — label shows the raw
   * display reading; the registry only ever sees canonical. */
  if ($('sim-schedule')) $('sim-schedule').addEventListener('change', function () { refreshLiveSim(); });
  $('sim-temp').addEventListener('input', function (e) {
    $('sim-temp-out').textContent = fmtScenarioVal(+e.target.value) + ' ' + dispUnitFor('°C');
    syncScenario('temperatureC', toCanonicalValue(+e.target.value, '°C')); refreshLiveSim();
  });
  $('sim-flow').addEventListener('input', function (e) {
    $('sim-flow-out').textContent = fmtScenarioVal(+e.target.value).toLocaleString() + ' ' + dispUnitFor('m³/h');
    syncScenario('flowM3h', toCanonicalValue(+e.target.value, 'm³/h')); refreshLiveSim();
  });
  if ($('sim-units')) $('sim-units').addEventListener('change', function (e) {
    displaySystem = e.target.value === 'imperial' ? 'imperial' : 'metric';
    /* Defense in depth (round-2 nit): never imperial without the
     * conversion engine, even if the option is somehow enabled. */
    if (!depsConvertOk()) displaySystem = 'metric';
    e.target.value = displaySystem;
    try { localStorage.setItem('pid-display-system', displaySystem); } catch (ignore) { /* storage is optional */ }
    applyWidgetRanges();
    Object.keys(SCENARIO_WIDGETS).forEach(reflectScenario);
    if (simScopeC2 !== 'global') loadScopeWidgetsC3(); /* QA38 (audit F5): repaint circuit widgets in the new display units */
    refreshLiveSim();
    renderInspector();
  });
  $('sim-fluid').addEventListener('change', function (e) { syncScenario('fluidId', e.target.value); refreshFluidNote(); if (simScopeC2 !== 'global') loadScopeWidgetsC3(); /* QA40 (audit F2): glycol commit/clear repaints #sim-glycol in circuit scope */ refreshLiveSim(); });
  if ($('sim-circuit')) $('sim-circuit').addEventListener('change', function (e) {
    simScopeC2 = e.target.value;
    loadScopeWidgetsC3();
    refreshLiveSim();
  }); /* Stage C3: per-circuit editing scope */
  refreshFluidNote(); /* boot: paint the default fluid's warning immediately */
  if ($('sim-glycol')) $('sim-glycol').addEventListener('input', function (e) {
    $('sim-glycol-out').textContent = e.target.value + ' vol%';
    syncScenario('glycolVolPct', +e.target.value); refreshLiveSim();
  });
  $('sim-rough').addEventListener('change', function (e) { syncScenario('roughnessMm', +e.target.value); refreshLiveSim(); });
  if ($('sim-mode')) $('sim-mode').addEventListener('change', function (e) { syncScenario('mode', e.target.value); refreshLiveSim(); });
  if ($('sim-bendk')) $('sim-bendk').addEventListener('change', function (e) { syncScenario('bendK', +e.target.value); refreshLiveSim(); });
  /* Phase 5 slice 2b: Pressure (default mode) <-> Elevation mirrors.
   * Strict parse (empty is NOT 0 — §79 doctrine); invalid edits snap
   * back. A valid edit syncs its own param, recomputes the mirror
   * through the ISA helpers in fluids.js, syncs that too, and
   * re-reflects the mirror widget display-rounded. If the mirror
   * conversion is out of the ISA range, the edited field still
   * syncs and the mirror widget simply re-reflects its stored value. */
  function reflectPressureMirror(name, canonicalVal, unit) {
    reflectScenario(name);
    var spec = SCENARIO_WIDGETS[name];
    var el = spec ? $(spec.widget) : null;
    if (el && typeof canonicalVal === 'number' && Number.isFinite(canonicalVal)) {
      el.value = String(fmtTrimVal(toDisplayValue(canonicalVal, unit)));
    }
  }
  /* QA2 P10-01: live label echo on input (the sliders already do
   * this; these number fields only updated on change, and the edited
   * field's own label depended solely on the registry-subscribe
   * echo — when it didn't fire, the label, or a stale '—' left by an
   * out-of-ISA-range mirror, persisted after the value was valid
   * again). Input repaints only the label; change commits. */
  if ($('sim-pressure')) $('sim-pressure').addEventListener('input', function (e) {
    var disp = strictInputVal(e.target);
    var out = $('sim-pressure-out');
    if (!out) return;
    if (typeof disp === 'number' && Number.isFinite(disp)) {
      out.textContent = fmtTrimVal(disp) + ' ' + dispUnitFor('kPa');
      out.classList.remove('scenario-dead');
    }
  });
  if ($('sim-elevation')) $('sim-elevation').addEventListener('input', function (e) {
    var disp = strictInputVal(e.target);
    var out = $('sim-elevation-out');
    if (!out) return;
    if (typeof disp === 'number' && Number.isFinite(disp)) {
      out.textContent = fmtTrimVal(disp) + ' ' + dispUnitFor('m');
      out.classList.remove('scenario-dead');
    }
  });
  if ($('sim-pressure')) $('sim-pressure').addEventListener('change', function (e) {
    var disp = strictInputVal(e.target);
    if (!(typeof disp === 'number' && Number.isFinite(disp))) { reflectScenario('pressureKpa'); return; }
    var kpa = toCanonicalValue(disp, 'kPa');
    if (!syncScenario('pressureKpa', kpa)) return; /* refused: syncScenario already snapped back */
    /* P10-01 self-echo: refresh the EDITED field's own label/widget
     * unconditionally — never rely on the subscribe echo alone. */
    reflectScenario('pressureKpa');
    var inv = (window.PID_FLUIDS && window.PID_FLUIDS.elevationFromPressurePa) ?
      window.PID_FLUIDS.elevationFromPressurePa(kpa * 1000) : null;
    if (simScopeC2 === 'global' && inv && inv.ok && syncScenario('siteElevationM', inv.elevationM)) { /* QA38 (audit F6): the ISA elevation mirror is drawing-global — a per-circuit pressure never writes siteElevationM */
      reflectPressureMirror('siteElevationM', inv.elevationM, 'm');
    } else {
      /* P8-05 extended (QA2): pressures outside the ISA troposphere
       * band (~22.6–107.5 kPa — below the floor OR pressurized-loop
       * pressures above it) have no in-range elevation mirror —
       * show '—' instead of a stale metre reading beside the new
       * pressure. The stored elevation param is untouched; the
       * loop pressure remains truth. A later in-band pressure (or
       * an elevation edit) re-reflects a real value here. */
      var eo = $('sim-elevation-out');
      if (eo) eo.textContent = '—';
    }
    refreshLiveSim();
  });
  if ($('sim-elevation')) $('sim-elevation').addEventListener('change', function (e) {
    var disp = strictInputVal(e.target);
    if (!(typeof disp === 'number' && Number.isFinite(disp))) { reflectScenario('siteElevationM'); return; }
    if (simScopeC2 !== 'global') { reflectScenario('siteElevationM'); return; } /* QA38: elevation edits are global-scope only (input disabled in circuit scope; programmatic edits snap back) */
    var m = toCanonicalValue(disp, 'm');
    var conv = (window.PID_FLUIDS && window.PID_FLUIDS.pressurePaFromElevation) ?
      window.PID_FLUIDS.pressurePaFromElevation(m) : null;
    if (!conv || !conv.ok) { reflectScenario('siteElevationM'); return; }
    if (!syncScenario('siteElevationM', m)) return;
    /* P10-01 self-echo (see the pressure listener). */
    reflectScenario('siteElevationM');
    if (syncScenario('pressureKpa', conv.pressurePa / 1000)) {
      reflectPressureMirror('pressureKpa', conv.pressurePa / 1000, 'kPa');
    }
    refreshLiveSim();
  });

  /* ---------- inspector ---------- */
  function systemSelectMarkup(id, current, emptyLabel) {
    var systems = window.PID_EDITOR.SYSTEMS;
    return '<label>System<select id="' + id + '"><option value=""' + (!current ? ' selected' : '') + '>' + (emptyLabel || 'Unassigned') + '</option>' +
      systems.map(function (system) { return '<option value="' + system.id + '" style="color:' + system.color + '"' + (current === system.id ? ' selected' : '') + '>' + system.name + '</option>'; }).join('') +
      '</select></label>';
  }
  function renderInspector() {
    var box = $('inspector');
    var hasSelection = !!(editor.selectedId || editor.selectedConnId || editor.selectedTextId || editor.selectedDimensionId ||
      editor.selectedIds.length || editor.selectedTextIds.length);
    document.body.classList.toggle('has-selection', hasSelection);
    if (!hasSelection) { box.innerHTML = ''; return; }
    var el = editor.getElement(editor.selectedId);
    if (editor.selectedConnId) {
      var selectedConn = editor.connections.filter(function (c) { return c.id === editor.selectedConnId; })[0];
      if (!selectedConn) { box.innerHTML = '<h3>Pipe Connection</h3><p class="hint">This connection is no longer available.</p>'; return; }
      box.innerHTML = '<h3>Arrow Connection</h3><p class="hint">Drag a route segment to move it only up/down or left/right; bends stay orthogonal and endpoints stay attached. Arrowheads are shown when Flow arrows is enabled.</p>' +
        '<label>Name / tag <input id="insp-conn-label" value="' + escapeHtml(selectedConn.label || '') + '" placeholder="e.g. Feed water"></label>' +
        '<label>Nominal pipe size <input id="insp-conn-dn" value="' + escapeHtml(selectedConn.sizeDN || '') + '" placeholder="DN50" aria-label="Nominal pipe size in DN"></label>' +
        '<label>Arrow placement <select id="insp-conn-arrow">' +
          [['end', 'Arrow at end'], ['start', 'Arrow at start'], ['both', 'Arrows at both ends'], ['middle', 'Arrow in the middle'], ['none', 'No arrow']].map(function (option) {
            return '<option value="' + option[0] + '"' + ((selectedConn.arrowMode || 'end') === option[0] ? ' selected' : '') + '>' + option[1] + '</option>';
          }).join('') + '</select></label>' +
        '<label>Route angle <select id="insp-conn-angle">' + [[0, '0° · Horizontal'], [25, '25°'], [30, '30°'], [45, '45°'], [60, '60°'], [75, '75°'], [90, '90° · Vertical']].map(function (option) {
          return '<option value="' + option[0] + '"' + ((selectedConn.angle == null ? 90 : selectedConn.angle) === option[0] ? ' selected' : '') + '>' + option[1] + '</option>';
        }).join('') + '</select></label>' +
        systemSelectMarkup('insp-conn-system', selectedConn.system, 'Auto / inherit') +
        '<label class="checkbox-label"><input id="insp-conn-reverse" type="checkbox"' + (selectedConn.reversed ? ' checked' : '') + '> Reverse arrow direction</label>' +
        '<p class="hint">Reverse changes the marker direction when Flow arrows are on.</p>' +
        '<button id="insp-del-conn" class="danger">Delete connection</button>';
      $('insp-conn-label').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { label: e.target.value.trim() }); });
      $('insp-conn-dn').addEventListener('change', function (e) {
        if (!editor.updateConnection(selectedConn.id, { sizeDN: e.target.value })) {
          alert('Enter a positive whole-number DN size, such as DN50.'); renderInspector();
        }
      });
      $('insp-conn-arrow').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { arrowMode: e.target.value }); });
      $('insp-conn-angle').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { angle: +e.target.value }); });
      $('insp-conn-system').addEventListener('change', function (e) { editor.setConnectionSystem(selectedConn.id, e.target.value); });
      $('insp-conn-reverse').addEventListener('change', function (e) { editor.updateConnection(selectedConn.id, { reversed: e.target.checked }); });
      $('insp-del-conn').onclick = function () { editor.removeConnection(selectedConn.id); };
      return;
    }
    if (editor.selectedDimensionId) {
      var dimension = editor.getDimension(editor.selectedDimensionId);
      if (!dimension) { box.innerHTML = '<h3>Dimension</h3><p class="hint">This dimension is no longer available.</p>'; return; }
      var scaleHint = Number.isFinite(+editor.scaleMmPerUnit) && +editor.scaleMmPerUnit > 0
        ? 'Drawing scale: 1 canvas unit = ' + fmtScenarioVal(toDisplayValue(+editor.scaleMmPerUnit, 'mm')) + ' ' + dispUnitFor('mm') + '. ' + (dimension.valueOverride === false ? 'This value follows the scale.' : 'This value is a manual override.')
        : 'No drawing scale is set. The first dimension calibrates it.';
      box.innerHTML = '<h3>Dimension</h3><p class="hint">' + scaleHint + ' Double-click the canvas value to edit it; anchored endpoints follow their objects.</p>' +
        '<label>Value (' + dispUnitFor('mm') + ') <input id="insp-dimension-mm" type="number" min="' + toDisplayValue(0.01, 'mm') + '" step="any" value="' + fmtDispVal(editor._dimensionValueMm(dimension), 'mm') + '"></label>' +
        '<button id="insp-delete-dimension" class="danger">Delete dimension</button>';
      $('insp-dimension-mm').addEventListener('change', function (e) {
        /* Strict parse (P4-03): '' -> NaN, never 0; display ->
         * canonical before the editor sees the value (S4-04). */
        var dvMm = e.target.value.trim() === '' ? NaN : Number(e.target.value);
        if (!editor.updateDimension(dimension.id, { valueMm: String(toCanonicalValue(dvMm, 'mm')) })) {
          alert(dispUnitFor('mm') === 'in' ? 'Enter a positive dimension in inches.' : 'Enter a positive dimension in millimetres.'); renderInspector();
        }
      });
      $('insp-delete-dimension').onclick = function () { editor.removeDimension(dimension.id); };
      return;
    }
    var selectedCount = editor.selectedIds.length + editor.selectedTextIds.length;
    if (selectedCount > 1) {
      var firstSystem = editor.selectedIds.length ? (editor.getElement(editor.selectedIds[0]).system || '') : '';
      var sameSystem = editor.selectedIds.every(function (uid) { return (editor.getElement(uid).system || '') === firstSystem; });
      box.innerHTML = '<h3>' + selectedCount + ' selected</h3><p class="hint">Drag any selected symbol to move the group together.</p>' +
        (editor.selectedIds.length ? systemSelectMarkup('insp-multi-system', sameSystem ? firstSystem : '') : '') +
        '<button id="insp-delete-selected" class="danger">Delete selected</button>';
      if (editor.selectedIds.length) $('insp-multi-system').addEventListener('change', function (e) { editor.setElementsSystem(editor.selectedIds, e.target.value); });
      $('insp-delete-selected').onclick = deleteSelection;
      return;
    }
    if (editor.selectedTextId) {
      var textItem = editor.getText(editor.selectedTextId);
      if (!textItem) return;
      box.innerHTML = '<h3>Text</h3><label>Text content<textarea id="insp-text-content" rows="4">' + escapeHtml(textItem.text) + '</textarea></label>' +
        '<label>Font size <input id="insp-text-size" type="number" min="8" max="96" value="' + textItem.fontSize + '"></label>' +
        '<label>Text color <input id="insp-text-color" type="color" value="' + (textItem.color || '#38362f') + '"></label>' +
        '<label>System ' + systemSelectMarkup('insp-text-system', textItem.system || '', 'None / theme ink') + '</label>' +
        '<button id="insp-delete-text" class="danger">Delete text</button>';
      $('insp-text-content').addEventListener('change', function (e) { editor.updateText(textItem.id, { text: e.target.value }); });
      $('insp-text-size').addEventListener('change', function (e) { editor.updateText(textItem.id, { fontSize: +e.target.value }); });
      $('insp-text-color').addEventListener('change', function (e) { editor.updateText(textItem.id, { color: e.target.value }); });
      $('insp-text-system').addEventListener('change', function (e) { editor.updateText(textItem.id, { system: e.target.value }); });
      $('insp-delete-text').onclick = function () { editor.removeText(textItem.id); };
      return;
    }
    if (!el) {
      box.innerHTML = '<h3>Inspector</h3><p class="hint">Select a symbol or text to edit it. Left-drag blank paper or right-drag anywhere to box-select; middle-drag to pan.</p>';
      return;
    }
    var sym = SYM.byId(el.symbolId);
    var ports = editor.portsFor(el);
    var selectedPort = editor.selectedPort && editor.selectedPort.el === el.uid ? ports.filter(function (p) { return p.id === editor.selectedPort.port; })[0] : null;
    var portRows = ports.map(function (p) {
      var used = editor.connections.some(function (c) { return (c.fromEl === el.uid && c.fromPort === p.id) || (c.toEl === el.uid && c.toPort === p.id); });
      return '<button type="button" class="port-row' + (selectedPort === p ? ' active' : '') + '" data-inspect-port="' + escapeHtml(p.id) + '">' +
        '<span>' + escapeHtml(p.id) + '</span><small>' + p.dir + ' · ' + Math.round(p.x) + ',' + Math.round(p.y) + (used ? ' · connected' : '') + '</small></button>';
    }).join('');
    var portControls = selectedPort ? '<div class="port-fields">' +
      '<label>Connector X <input id="insp-port-x" type="number" min="0" max="' + el.w + '" value="' + selectedPort.x + '"></label>' +
      '<label>Connector Y <input id="insp-port-y" type="number" min="0" max="' + el.h + '" value="' + selectedPort.y + '"></label>' +
      '<label>Direction <select id="insp-port-dir">' + ['N', 'E', 'S', 'W'].map(function (d) { return '<option value="' + d + '"' + (selectedPort.dir === d ? ' selected' : '') + '>' + d + '</option>'; }).join('') + '</select></label>' +
      '<button id="insp-port-del" class="danger" type="button">Delete connector</button></div>' : '';
    var engResolved = window.PID_EQUIPMENT.valuesFor({ symbolId: el.symbolId, symbolName: sym ? sym.name : '', engType: el.engType, eng: el.eng });
    var engTypeOptions = '<option value="auto"' + (!el.engType ? ' selected' : '') + '>Auto by symbol</option>' +
      window.PID_EQUIPMENT.TYPES.map(function (t) {
        return '<option value="' + t.id + '"' + (el.engType === t.id ? ' selected' : '') + '>' + escapeHtml(t.label) + '</option>';
      }).join('') + '<option value="none"' + (el.engType === 'none' ? ' selected' : '') + '>None</option>';
    var engLive = lastSystem ? lastSystem.components.filter(function (c) { return c.uid === el.uid; })[0] : null;
    var engLiveText = '';
    if (engLive) {
      engLiveText = engLive.skipped ? 'Live: — (' + escapeHtml(engLive.skipReason || '') + ')'
        : (engLive.kind === 'pump-pd' ? (Number.isFinite(engLive.ratedFlowM3h) && engLive.flowRatio != null && Number.isFinite(engLive.flowRatio)
            ? 'Live: PD fixed flow ' + dsp(engLive.ratedFlowM3h * engLive.flowRatio, 'm³/h', 2) +
              ' · rise set by system · flow ' + Math.round(engLive.flowRatio * 100) + '% of rated'
            : 'Live: PD fixed flow · rise set by system (flow not evaluated)') /* bot QA: never substitute 0/NaN for a missing ratio */
          : (Number.isFinite(engLive.headM) ? 'Live: head ' + dsp(engLive.headM, 'm', 1) +
            (Number.isFinite(engLive.shaftPowerKw) ? ' · shaft ' + dsp(engLive.shaftPowerKw, 'kW', 2) : '') /* bot R5: never render 0/NaN shaft */ +
            (Number.isFinite(engLive.flowRatio) ? ' · flow ' + Math.round(engLive.flowRatio * 100) + '% of rated' : '')
          : (!Number.isFinite(engLive.pressureDropPa) ? 'Live: — (no live value for this component)'
            : 'Live: Δp ' + dsp(engLive.pressureDropPa / 1000, 'kPa', 2) +
            (Number.isFinite(engLive.kFactor) ? ' (K=' + simFmt(engLive.kFactor, 2) + ')' : '') +
            (Number.isFinite(engLive.flowRatio) ? ' · flow ' + Math.round(engLive.flowRatio * 100) + '% of rated' : ''))));
    }
    var engFieldList = engResolved ? engResolved.type.fields : [];
    var pumpCurveEditor = '';
    if (engResolved && engResolved.type.id === 'pump-centrifugal') {
      var pcValues = engResolved.values;
      var pcSource = pcValues.curveSource || 'parametric';
      if (pcSource === 'points') engFieldList = engFieldList.filter(function (f) { return f.key === 'efficiency'; });
      if (pcSource === 'none') engFieldList = [];
      var pcPoints = pcValues.pumpCurvePoints || [];
      var pcMaxQ = 10, pcMaxH = 10;
      pcPoints.forEach(function (p) { pcMaxQ = Math.max(pcMaxQ, p.qM3h); pcMaxH = Math.max(pcMaxH, p.hM); });
      pcMaxQ = Math.ceil(pcMaxQ * 1.15); pcMaxH = Math.ceil(pcMaxH * 1.15);
      var PC = { l: 30, t: 10, w: 220, h: 116 };
      function pcX(q) { return PC.l + q / pcMaxQ * PC.w; }
      function pcY(h) { return PC.t + PC.h - h / pcMaxH * PC.h; }
      var pcSvg = '';
      if (pcSource === 'points') {
        var grid = '';
        [0, 0.5, 1].forEach(function (fr) {
          grid += '<line class="pump-curve-grid" x1="' + pcX(pcMaxQ * fr) + '" y1="' + PC.t + '" x2="' + pcX(pcMaxQ * fr) + '" y2="' + (PC.t + PC.h) + '"/>' +
            '<line class="pump-curve-grid" x1="' + PC.l + '" y1="' + pcY(pcMaxH * fr) + '" x2="' + (PC.l + PC.w) + '" y2="' + pcY(pcMaxH * fr) + '"/>';
        });
        var poly = pcPoints.length >= 2 ? '<polyline id="insp-pump-curve-line" class="pump-curve-line" points="' +
          pcPoints.map(function (p) { return pcX(p.qM3h).toFixed(1) + ',' + pcY(p.hM).toFixed(1); }).join(' ') + '"/>' : '';
        var dots = pcPoints.map(function (p, i) {
          return '<circle class="pump-curve-point" data-idx="' + i + '" cx="' + pcX(p.qM3h) + '" cy="' + pcY(p.hM) + '" r="4.5"><title>Q=' + fmtDispVal(p.qM3h, 'm³/h') + ' ' + dispUnitFor('m³/h') + ' · H=' + fmtDispVal(p.hM, 'm') + ' ' + dispUnitFor('m') + '</title></circle>';
        }).join('');
        var opMark = '';
        var opQ = null, opH = null;
        if (lastSystem && lastSystem.operatingPoint && lastSystem.operatingPoint.solved &&
            ((lastSystem.operatingPoint.pumps || []).indexOf(el.uid) >= 0 || lastSystem.operatingPoint.pumpUid === el.uid)) {
          var solvedOp = lastSystem.operatingPoint;
          opQ = solvedOp.pumpFlows && solvedOp.pumpFlows[el.uid] != null ? solvedOp.pumpFlows[el.uid] : solvedOp.flowM3h;
          opH = engLive && engLive.headM != null ? engLive.headM : solvedOp.headM;
        } else if (engLive && !engLive.skipped && engLive.headM != null && lastSystem) {
          opQ = lastSystem.pipe.flowM3h; opH = engLive.headM;
        }
        if (opQ != null && opQ <= pcMaxQ && opH != null && opH <= pcMaxH) {
          opMark = '<g class="pump-curve-op"><circle cx="' + pcX(opQ) + '" cy="' + pcY(opH) + '" r="6"><title>Operating point Q=' + dsp(opQ, 'm³/h', 2) + ' · H=' + dsp(opH, 'm', 1) + '</title></circle>' +
            '<line x1="' + (pcX(opQ) - 9) + '" y1="' + pcY(opH) + '" x2="' + (pcX(opQ) + 9) + '" y2="' + pcY(opH) + '"/>' +
            '<line x1="' + pcX(opQ) + '" y1="' + (pcY(opH) - 9) + '" x2="' + pcX(opQ) + '" y2="' + (pcY(opH) + 9) + '"/></g>';
        }
        pcSvg = '<svg id="insp-pump-curve-svg" class="pump-curve-svg" viewBox="0 0 260 150" data-qmax="' + pcMaxQ + '" data-hmax="' + pcMaxH + '" role="img" aria-label="Depicted pump curve editor">' + grid +
          '<rect class="pump-curve-frame" x="' + PC.l + '" y="' + PC.t + '" width="' + PC.w + '" height="' + PC.h + '"/>' + poly + dots + opMark +
          '<text x="' + (PC.l + PC.w) + '" y="' + (PC.t + PC.h + 14) + '" text-anchor="end">' + fmtDispVal(pcMaxQ, 'm³/h') + ' ' + dispUnitFor('m³/h') + '</text>' +
          '<text x="' + (PC.l - 3) + '" y="' + (PC.t + 8) + '" text-anchor="end">' + fmtDispVal(pcMaxH, 'm') + ' ' + dispUnitFor('m') + '</text>' +
          '<text x="' + (PC.l - 3) + '" y="' + (PC.t + PC.h) + '" text-anchor="end">0</text></svg>';
      }
      var pcRows = pcPoints.map(function (p, i) {
        return '<div class="pump-curve-row"><label>Q (' + dispUnitFor('m³/h') + ') <input class="pump-curve-q" type="number" step="any" data-idx="' + i + '" value="' + fmtDispVal(p.qM3h, 'm³/h') + '"></label>' +
          '<label>H (' + dispUnitFor('m') + ') <input class="pump-curve-h" type="number" step="any" data-idx="' + i + '" value="' + fmtDispVal(p.hM, 'm') + '"></label>' +
          '<button type="button" class="pump-curve-del" data-idx="' + i + '" aria-label="Delete curve point">×</button></div>';
      }).join('');
      pumpCurveEditor = '<label>Pump curve source<select id="insp-pump-source">' +
        '<option value="parametric"' + (pcSource === 'parametric' ? ' selected' : '') + '>Parametric (rated point, fallback)</option>' +
        '<option value="points"' + (pcSource === 'points' ? ' selected' : '') + '>My depicted curve (points below)</option>' +
        '<option value="none"' + (pcSource === 'none' ? ' selected' : '') + '>None (manual flow only)</option></select></label>' +
        (pcSource === 'parametric' ? '<p class="hint">No datasheet curve? The rated-point fields above define the fallback curve. Switch to “My depicted curve” to plot your own.</p>' : '') +
        (pcSource === 'none' ? '<p class="hint">No pump curve: this pump cannot solve an operating point. Manual flow still applies.</p>' : '') +
        (pcSource === 'points' ? '<label>Curve label (speed / trim as depicted)<input id="insp-pump-curve-label" type="text" placeholder="e.g. 2900 rpm · trim 200 mm" value="' + escapeHtml(pcValues.curveLabel || '') + '"></label>' +
          '<p class="hint">Click the chart to add a point, drag points to adjust, × deletes. Table and chart are the same data. The solver interpolates (Q ' + dispUnitFor('m³/h') + ', H ' + dispUnitFor('m') + ') and never extrapolates beyond your points.</p>' +
          pcSvg + pcRows +
          '<div class="row"><button id="insp-pump-curve-add" type="button">+ Add point</button></div>' : '');
    }
    var condenserEditor = '';
    if (engResolved && engResolved.type.id === 'chiller') {
      var condVal = engResolved.values.condenserType || '';
      condenserEditor = '<label>Condenser type<select id="insp-condenser-type">' +
        '<option value=""' + (condVal === '' ? ' selected' : '') + '>Water-cooled (auto)</option>' +
        '<option value="water"' + (condVal === 'water' ? ' selected' : '') + '>Water-cooled</option>' +
        '<option value="air"' + (condVal === 'air' ? ' selected' : '') + '>Air-cooled (no tower needed)</option></select></label>' +
        '<p class="hint">Water-cooled chillers need a cooling tower in the drawing; the live status bar and sim readout warn when one is missing.</p>';
    }
    var engFields = engResolved ? engFieldList.map(function (f) {
      /* Registry provenance/status chip (slice 2, A45): shown only
       * when the adapter is live and the field is registered —
       * without the engine the inspector renders exactly as before. */
      var prov = '';
      if (adapter && adapter.getFieldState) {
        var fst = adapter.getFieldState(el.uid, f.key);
        if (fst) {
          prov = '<span class="eng-prov">' + (fst.provenance === 'user' ? 'user override' : 'type default') +
            (fst.status !== 'valid' ? ' · ' + escapeHtml(fst.status) : '') + '</span>';
        }
      }
      /* Slice 4: the input shows the DISPLAY value; its canonical
       * unit rides along (data-eng-unit) so the change handler
       * converts back before any write path sees the number. */
      return '<label>' + escapeHtml(f.label) + ' (' + dispUnitFor(f.unit) + ')<input class="insp-eng-field" type="number" step="any" data-eng-key="' + f.key +
        '" data-eng-unit="' + escapeHtml(f.unit || '') + '" value="' + fmtDispVal(engResolved.values[f.key], f.unit) + '">' + prov + '</label>';
    }).join('') : '<p class="hint">No component data for this symbol yet — assign a type above to inspect live Δp/head/power when connected.</p>';
    var engEditor = '<section class="eng-editor"><h4>Engineering data</h4>' +
      '<label>Component type<select id="insp-eng-type">' + engTypeOptions + '</select></label>' +
      (engResolved ? '<p class="hint">' + escapeHtml(engResolved.type.label) + ' — defaults are typical starting values; edit per placed unit. Formulas: Formula.md · Assumptions: Assumptions.md.</p>' : '') +
      engFields +
      condenserEditor +
      pumpCurveEditor +
      (engLiveText ? '<p class="hint eng-live">' + engLiveText + '</p>' : '<p class="hint">Press ▶ Live sim and connect this component to a completed pipe to see live values.</p>') +
      '</section>';
    var portEditor = '<section class="connector-editor"><h4>Connectors · ' + ports.length + '</h4>' +
      '<p class="hint">Custom changes affect this placed symbol only. Turn on edit mode to drag connectors; adding one arms a click on the symbol.</p>' +
      '<div class="row"><button id="insp-port-mode" type="button" aria-pressed="' + editor.portEditMode + '">' + (editor.portEditMode ? 'Finish editing' : 'Edit connectors') + '</button>' +
      '<button id="insp-port-add" type="button"' + (editor.addPortMode ? ' class="active"' : '') + '>+ Add</button></div>' +
      (editor.addPortMode ? '<p class="hint connector-prompt">Click the symbol to place the new connector.</p>' : '') +
      '<div class="connector-list">' + (portRows || '<p class="hint">No connectors on this symbol.</p>') + '</div>' + portControls + '</section>';
    box.innerHTML =
      '<h3>' + (sym ? escapeHtml(sym.name) : 'Unknown symbol') + '</h3><p class="hint">' + (sym ? escapeHtml(sym.desc) : 'Symbol "' + escapeHtml(el.symbolId) + '" is not in the loaded libraries — shown as a placeholder.') + '</p>' +
      systemSelectMarkup('insp-system', el.system) +
      '<label>Tag <input id="insp-tag" value="' + escapeHtml(el.tag) + '" placeholder="e.g. P-101"></label>' +
      '<label>Label <input id="insp-label" value="' + escapeHtml(el.label) + '"></label>' +
      '<p class="hint">Drag the component name/tag on the canvas to move it clear of pipe lines.</p>' +
      '<label>Rotation <select id="insp-rot">' +
        [0, 90, 180, 270].map(function (r) { return '<option value="' + r + '"' + (el.rotation === r ? ' selected' : '') + '>' + r + '°</option>'; }).join('') +
      '</select></label>' +
      '<label>X <input id="insp-x" type="number" value="' + el.x + '"></label>' +
      '<label>Y <input id="insp-y" type="number" value="' + el.y + '"></label>' +
      engEditor +
      portEditor +
      '<div class="row"><button id="insp-rot-btn">Rotate 90°</button><button id="insp-dup">Duplicate</button></div>' +
      '<button id="insp-del" class="danger">Delete symbol</button>';
    $('insp-system').addEventListener('change', function (e) { editor.setElementsSystem([el.uid], e.target.value); });
    $('insp-eng-type').addEventListener('change', function (e) {
      editor.pushUndo();
      var typeId = e.target.value;
      if (typeId === 'auto') { delete el.engType; delete el.eng; }
      else if (typeId === 'none') { el.engType = 'none'; delete el.eng; }
      else {
        el.engType = typeId;
        /* A new type starts from ITS defaults: never inherit the
         * previous type's stored values (Sonnet F02). */
        el.eng = window.PID_EQUIPMENT.defaultValues(typeId) || {};
      }
      editor.render(); editor.onChange(); refreshLiveSim(); renderInspector();
    });
    box.querySelectorAll('.insp-eng-field').forEach(function (input) {
      input.addEventListener('change', function () {
        /* Strict parse (P4-03/PR40-02): Number rejects trailing
         * junk ('100abc' -> NaN) where parseFloat would accept
         * 100; empty/whitespace-only is NaN, never 0 — missing
         * is not zero (Number('   ') === 0 unguarded). */
        var v = input.value.trim() === '' ? NaN : Number(input.value);
        if (!Number.isFinite(v)) { renderInspector(); return; }
        /* Display → canonical before every write path (registry
         * write-through and the legacy el.eng fallback alike). */
        v = toCanonicalValue(v, input.getAttribute('data-eng-unit') || '');
        var key = input.getAttribute('data-eng-key');
        /* Registry write path first (slice 2, A45): the adapter
         * checkpoints undo and moves el.eng + the field property
         * together. Structural refusals fall back to the legacy
         * direct write; VALUE refusals (out of range, unsafe key —
         * S2-01) must not, or a poison value would persist in
         * el.eng while registry/sim ignore it. The re-render below
         * shows the effective value either way. */
        var written = false;
        var valueRefused = false;
        if (adapter && adapter.setFieldValue) {
          var wr = adapter.setFieldValue(el.uid, key, v);
          written = !!(wr && wr.ok);
          valueRefused = !!(wr && !wr.ok && wr.code === 'value');
        }
        /* QA12: the legacy fallback must honour the same range rule
         * as the registry path — an out-of-range value must not
         * persist silently in el.eng only to fall back to defaults
         * (invisible data loss). Refused values are not written; the
         * re-render below shows the effective value. */
        var legacyRefused = !written && !valueRefused && window.PID_EQUIPMENT &&
          typeof window.PID_EQUIPMENT.valueInRange === 'function' && !window.PID_EQUIPMENT.valueInRange(key, v); /* bot R8: typeof-parity with editor.js stub guard */
        if (!written && !valueRefused && !legacyRefused) {
          editor.pushUndo();
          if (!el.eng) el.eng = {};
          el.eng[key] = v;
        }
        editor.render(); editor.onChange(); refreshLiveSim(); renderInspector();
      });
    });
    var condSel = $('insp-condenser-type');
    if (condSel) condSel.addEventListener('change', function (e) {
      editor.pushUndo();
      if (!el.eng) el.eng = {};
      el.eng.condenserType = (e.target.value === 'air' || e.target.value === 'water') ? e.target.value : '';
      editor.render(); editor.onChange(); refreshLiveSim(); renderInspector();
    });
    if (engResolved && engResolved.type.id === 'pump-centrifugal') {
      var pcRound = function (x) { return Math.round(x * 100) / 100; };
      var pcCurrentPoints = function () {
        return (engResolved.values.pumpCurvePoints || []).map(function (p) { return { qM3h: p.qM3h, hM: p.hM }; });
      };
      var pcSavePoints = function (pts) {
        var cleaned = window.PID_EQUIPMENT.cleanPumpCurvePoints(pts);
        if (!cleaned) {
          setStatus('Pump curve points rejected — every point needs flow ≥ 0 and head ≥ 0 (finite numbers), with one head per flow value. Previous curve kept.');
          renderInspector(); return;
        }
        editor.pushUndo();
        if (!el.eng) el.eng = {};
        el.eng.curveSource = 'points';
        el.eng.pumpCurvePoints = cleaned;
        editor.onChange(); refreshLiveSim(); renderInspector();
      };
      var pcSourceSel = $('insp-pump-source');
      if (pcSourceSel) pcSourceSel.addEventListener('change', function (e) {
        editor.pushUndo();
        if (!el.eng) el.eng = {};
        el.eng.curveSource = e.target.value;
        if (e.target.value === 'points') {
          var cur = window.PID_EQUIPMENT.cleanPumpCurvePoints(el.eng.pumpCurvePoints);
          if (!cur || cur.length < 2) {
            var v = engResolved.values;
            var para = { curveSource: 'parametric', ratedFlowM3h: v.ratedFlowM3h, ratedHeadM: v.ratedHeadM, shutoffRatio: v.shutoffRatio };
            var seed = [0, 0.5, 1, 1.5, 2].map(function (f) {
              var q = v.ratedFlowM3h * f;
              var h = window.PID_EQUIPMENT.pumpHeadAt(para, q);
              return { qM3h: pcRound(q), hM: h == null ? NaN : pcRound(h) };
            }).filter(function (p) { return Number.isFinite(p.hM); });
            el.eng.pumpCurvePoints = window.PID_EQUIPMENT.cleanPumpCurvePoints(seed) || seed;
          }
        }
        editor.onChange(); refreshLiveSim(); renderInspector();
      });
      var pcLabel = $('insp-pump-curve-label');
      if (pcLabel) pcLabel.addEventListener('change', function () {
        editor.pushUndo();
        if (!el.eng) el.eng = {};
        el.eng.curveLabel = pcLabel.value.trim().slice(0, 80);
        editor.onChange();
      });
      box.querySelectorAll('.pump-curve-row').forEach(function (row) {
        var idx = +row.querySelector('input').getAttribute('data-idx');
        row.querySelectorAll('input').forEach(function (input) {
          input.addEventListener('change', function () {
            var pts = pcCurrentPoints();
            /* Strict parse, same rule as insp-eng-field (P4-03):
             * '' -> NaN (refused below), trailing junk -> NaN. */
            var qRaw70 = row.querySelector('.pump-curve-q').value;
            var hRaw70 = row.querySelector('.pump-curve-h').value;
            var qDisp70 = qRaw70.trim() === '' ? NaN : Number(qRaw70);
            var hDisp70 = hRaw70.trim() === '' ? NaN : Number(hRaw70);
            if (!Number.isFinite(qDisp70) || !Number.isFinite(hDisp70)) { renderInspector(); return; }
            /* Table inputs are display-valued (S4-03): canonical
             * curve points only ever store m³/h + m. */
            pts[idx] = { qM3h: toCanonicalValue(qDisp70, 'm³/h'), hM: toCanonicalValue(hDisp70, 'm') };
            pcSavePoints(pts);
          });
        });
        row.querySelector('.pump-curve-del').addEventListener('click', function () {
          var pts = pcCurrentPoints();
          pts.splice(idx, 1);
          pcSavePoints(pts);
        });
      });
      var pcAdd = $('insp-pump-curve-add');
      if (pcAdd) pcAdd.addEventListener('click', function () {
        var pts = pcCurrentPoints();
        var svg0 = $('insp-pump-curve-svg');
        var qMax = svg0 ? parseFloat(svg0.getAttribute('data-qmax')) : 10;
        var hMax = svg0 ? parseFloat(svg0.getAttribute('data-hmax')) : 10;
        /* Pick an UNUSED flow (UI-05): midpoint of the largest gap between
         * existing flows (0..qMax). The old fixed qMax/2 collided with an
         * existing point and the whole add was silently rejected. */
        var takenQ = {};
        pts.forEach(function (p) { if (Number.isFinite(p.qM3h)) takenQ[pcRound(p.qM3h)] = true; });
        var qBounds = [0, qMax];
        pts.forEach(function (p) { if (Number.isFinite(p.qM3h)) qBounds.push(p.qM3h); });
        qBounds.sort(function (a, b) { return a - b; });
        var qNew = pcRound(qMax * 0.5), qBestGap = -1;
        for (var qi = 0; qi + 1 < qBounds.length; qi++) {
          var qGap = qBounds[qi + 1] - qBounds[qi];
          if (qGap > qBestGap) { qBestGap = qGap; qNew = pcRound((qBounds[qi] + qBounds[qi + 1]) / 2); }
        }
        var qGuard = 0;
        while (takenQ[qNew] && qGuard++ < 100) qNew = pcRound(qNew + Math.max(0.01, qMax * 0.01));
        pts.push({ qM3h: qNew, hM: pcRound(hMax * 0.5) });
        pcSavePoints(pts);
      });
      var pcSvgEl = $('insp-pump-curve-svg');
      if (pcSvgEl) {
        var pcPlot = { l: 30, t: 10, w: 220, h: 116 };
        var pcQMax = parseFloat(pcSvgEl.getAttribute('data-qmax')), pcHMax = parseFloat(pcSvgEl.getAttribute('data-hmax'));
        var pcDragIdx = -1, pcDragPt = null;
        var pcToData = function (evt) {
          var r = pcSvgEl.getBoundingClientRect();
          var vx = (evt.clientX - r.left) * 260 / r.width, vy = (evt.clientY - r.top) * 150 / r.height;
          return { q: Math.max(0, (vx - pcPlot.l) / pcPlot.w * pcQMax), h: Math.max(0, (pcPlot.t + pcPlot.h - vy) / pcPlot.h * pcHMax) };
        };
        pcSvgEl.addEventListener('pointerdown', function (e) {
          var d = pcToData(e);
          var ptEl = e.target && e.target.closest ? e.target.closest('.pump-curve-point') : null;
          if (ptEl) {
            pcDragIdx = +ptEl.getAttribute('data-idx');
            pcDragPt = d;
            if (pcSvgEl.setPointerCapture) { try { pcSvgEl.setPointerCapture(e.pointerId); } catch (err) {} }
            e.preventDefault();
          } else {
            var pts = pcCurrentPoints();
            pts.push({ qM3h: pcRound(d.q), hM: pcRound(d.h) });
            pcSavePoints(pts);
          }
        });
        pcSvgEl.addEventListener('pointermove', function (e) {
          if (pcDragIdx < 0) return;
          pcDragPt = pcToData(e);
          var circle = pcSvgEl.querySelector('.pump-curve-point[data-idx="' + pcDragIdx + '"]');
          if (circle) {
            circle.setAttribute('cx', pcPlot.l + pcDragPt.q / pcQMax * pcPlot.w);
            circle.setAttribute('cy', pcPlot.t + pcPlot.h - pcDragPt.h / pcHMax * pcPlot.h);
          }
          var line = $('insp-pump-curve-line');
          if (line) {
            var pts = pcCurrentPoints();
            pts[pcDragIdx] = { qM3h: pcDragPt.q, hM: pcDragPt.h };
            pts.sort(function (a, b) { return a.qM3h - b.qM3h; });
            line.setAttribute('points', pts.map(function (p) {
              return (pcPlot.l + p.qM3h / pcQMax * pcPlot.w).toFixed(1) + ',' + (pcPlot.t + pcPlot.h - p.hM / pcHMax * pcPlot.h).toFixed(1);
            }).join(' '));
          }
        });
        var pcEndDrag = function () {
          if (pcDragIdx < 0 || !pcDragPt) return;
          var pts = pcCurrentPoints();
          pts[pcDragIdx] = { qM3h: pcRound(pcDragPt.q), hM: pcRound(pcDragPt.h) };
          pcDragIdx = -1; pcDragPt = null;
          pcSavePoints(pts);
        };
        pcSvgEl.addEventListener('pointerup', pcEndDrag);
        pcSvgEl.addEventListener('pointercancel', pcEndDrag);
      }
    }
    $('insp-tag').addEventListener('change', function (e) { editor.pushUndo(); el.tag = e.target.value.trim(); editor.render(); editor.onChange(); });
    $('insp-label').addEventListener('change', function (e) { editor.pushUndo(); el.label = e.target.value.trim(); editor.render(); editor.onChange(); });
    $('insp-rot').addEventListener('change', function (e) { editor.pushUndo(); el.rotation = +e.target.value; editor.render(); editor.onChange(); });
    $('insp-x').addEventListener('change', function (e) { editor.pushUndo(); el.x = +e.target.value || 0; editor.render(); editor.onChange(); });
    $('insp-y').addEventListener('change', function (e) { editor.pushUndo(); el.y = +e.target.value || 0; editor.render(); editor.onChange(); });
    $('insp-port-mode').onclick = function () {
      editor.portEditMode = !editor.portEditMode; editor.addPortMode = false;
      editor.render(); renderInspector();
      setStatus(editor.portEditMode ? 'Connector editing enabled: drag a highlighted connector to move it.' : 'Connector editing finished.');
    };
    $('insp-port-add').onclick = function () {
      editor.portEditMode = true; editor.addPortMode = true;
      editor.render(); renderInspector();
      setStatus('Click the selected symbol where the new connector should go.');
    };
    box.querySelectorAll('[data-inspect-port]').forEach(function (button) {
      button.onclick = function () { editor.selectPort(el.uid, button.getAttribute('data-inspect-port')); };
    });
    if (selectedPort) {
      $('insp-port-x').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { x: +e.target.value }); renderInspector();
      });
      $('insp-port-y').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { y: +e.target.value }); renderInspector();
      });
      $('insp-port-dir').addEventListener('change', function (e) {
        editor.updatePort(el.uid, selectedPort.id, { dir: e.target.value }); renderInspector();
      });
      $('insp-port-del').onclick = function () { editor.removePort(el.uid, selectedPort.id); };
    }
    $('insp-rot-btn').onclick = function () { editor.rotateSelected(); renderInspector(); };
    $('insp-dup').onclick = function () { editor.duplicate(el.uid); };
    $('insp-del').onclick = function () { editor.removeElement(el.uid); };
  }
  function escapeHtml(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }

  /* ---------- status / keyboard ---------- */
  function setStatus(msg) {
    $('status-msg').textContent = msg;
    $('btn-dimension').classList.toggle('tool-active', !!editor._dimensionPlacement);
    $('btn-dn-tag').classList.toggle('tool-active', !!editor._dnPlacement);
  }
  /* Whole-system completeness summary for the status bar (A40) — runs
   * on every model/view change so removing a critical component (the
   * only cooling tower, say) flags immediately, live sim or not. */
  function systemIssueSummary() {
    var issues = [];
    try {
      var simEls = editor.elements.map(function (el) {
        var sym = SYM.byId(el.symbolId);
        return { uid: el.uid, symbolId: el.symbolId, symbolName: sym ? sym.name : '', engType: el.engType, eng: el.eng };
      });
      issues = window.PID_EQUIPMENT.systemIssues(simEls, editor.connections);
    } catch (ignore) { issues = []; }
    var errs = issues.filter(function (i) { return i.level === 'error'; }).length;
    if (errs) return ' · ⚠ system incomplete (' + errs + ' blocking)';
    if (issues.length) return ' · ⚠ ' + issues.length + ' system warning(s)';
    return '';
  }
  function updateStatusText() {
    $('status-info').textContent =
      editor.elements.length + ' symbols · ' + editor.connections.length + ' pipes · ' + editor.dimensions.length + ' dimensions · ' + editor.texts.length + ' text · 1:' + editor.sheetScale + ' · zoom ' + Math.round(editor.view.zoom * 100) + '%' + systemIssueSummary();
    if ($('scale-select')) $('scale-select').value = String(editor.sheetScale);
  }
  function updateStatus() {
    updateStatusText();
    if (simLive) refreshLiveSim();
  }
  document.getElementById('canvas').addEventListener('pointermove', function (e) {
    var w = editor._toWorld(e);
    $('status-coords').textContent = 'x ' + Math.round(w.x) + ', y ' + Math.round(w.y);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !settingsMenu.hidden) { closeSettingsMenu(); e.preventDefault(); return; }
    var tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    if (e.key === 'Escape') { editor._placement = null; editor._textPlacement = false; editor._dimensionPlacement = null; editor._dimensionHoverConnId = null; editor._dnPlacement = false; editor._wireDraw = null; editor.cancelDrag(); editor.clearSelection(); document.querySelectorAll('.palette-item').forEach(function (n) { n.classList.remove('placing'); }); setStatus('Action cancelled.'); }
    else if ((e.key === 'Delete' || e.key === 'Backspace')) deleteSelection();
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) editor.redo(); else editor.undo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); editor.redo(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') { e.preventDefault(); editor.duplicateSelection(); }
    else if (!e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'r') editor.rotateSelected();
    else if (!e.ctrlKey && !e.metaKey && (e.key === '+' || e.key === '=')) editor.zoomBy(1.2);
    else if (!e.ctrlKey && !e.metaKey && e.key === '-') editor.zoomBy(0.8);
    else if (!e.ctrlKey && !e.metaKey && e.key.startsWith('Arrow')) {
      var uids = editor.selectedIds && editor.selectedIds.length ? editor.selectedIds : (editor.selectedId ? [editor.selectedId] : []);
      var textIds = editor.selectedTextIds && editor.selectedTextIds.length ? editor.selectedTextIds : (editor.selectedTextId ? [editor.selectedTextId] : []);
      if (!uids.length && !textIds.length) return;
      e.preventDefault();
      var step = e.shiftKey ? 1 : 10;
      editor.pushUndo();
      uids.forEach(function (uid) {
        var el = editor.getElement(uid); if (!el) return;
        if (e.key === 'ArrowLeft') el.x -= step;
        if (e.key === 'ArrowRight') el.x += step;
        if (e.key === 'ArrowUp') el.y -= step;
        if (e.key === 'ArrowDown') el.y += step;
      });
      /* Texts nudge too (UI-04) — same single undo step. */
      textIds.forEach(function (tid) {
        var ti = editor.getText(tid); if (!ti) return;
        if (e.key === 'ArrowLeft') ti.x -= step;
        if (e.key === 'ArrowRight') ti.x += step;
        if (e.key === 'ArrowUp') ti.y -= step;
        if (e.key === 'ArrowDown') ti.y += step;
      });
      editor.render(); editor.onChange();
    }
  });

  // Restore the autosaved drawing if one exists (Sonnet F09);
  // otherwise start blank. A corrupted autosave is discarded.
  renderInspector();
  var restoredAutosave = false;
  try {
    var autosaveText = localStorage.getItem(AUTOSAVE_KEY);
    if (autosaveText) {
      editor.loadJSON(JSON.parse(autosaveText));
      if (adapter) adapter.loadDrawing(editor); /* B0-6: new drawing, clear first */
      resetCircuitStateC3(); /* QA38: restored drawing starts in global scope */
      restoredAutosave = editor.elements.length > 0 || editor.connections.length > 0 ||
        editor.texts.length > 0 || editor.dimensions.length > 0;
    }
  } catch (err) { restoredAutosave = false; }
  if (restoredAutosave) setStatus('Restored your autosaved drawing from browser storage. Use Clear sheet to start over.');
  else setStatus('Blank sheet — add symbols or text. Left-drag blank paper to select; middle-drag to pan.');
  updateStatus();
})();
