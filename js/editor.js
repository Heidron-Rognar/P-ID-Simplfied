/* P&ID Editor — SVG canvas with drag/drop, snap, pan/zoom, connections.
 * State: elements[], connections[], selection, view {x,y,zoom}.
 * Exposes window.PID_EDITOR with methods used by app.js (UI shell).
 */
(function (global) {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var THEME = { ink: '#38362f', paper: '#f7f3e7', grid: '#e3ddca', gridMajor: '#c4baa1',
    gold: '#e3a523', orange: '#ef7d32', accent: '#d9951e', solid: '#38362f', solidSecondary: '#38362f', fontDiagram: 'Arial, sans-serif' };
  var SYM = global.PID_SYMBOLS, RT = global.PID_ROUTING;
  var SYSTEMS = [
    { id: 'process', name: 'Process', color: '#d9951e' },
    { id: 'steam', name: 'Steam', color: '#df6c35' },
    { id: 'cooling-water', name: 'Cooling water', color: '#788c87' },
    { id: 'instrument-air', name: 'Instrument air', color: '#988354' },
    { id: 'fuel-gas', name: 'Fuel gas', color: '#bf5634' },
    { id: 'electrical', name: 'Electrical', color: '#e7b332' },
    { id: 'drain', name: 'Drain / waste', color: '#6f795b' }
  ];
  var SYSTEM_MAP = Object.create(null); /* null-prototype: crafted names like 'toString'/'__proto__' must miss */
  SYSTEMS.forEach(function (s) { SYSTEM_MAP[s.id] = s; });

  function syncThemePalette() {
    if (!global.document || !global.getComputedStyle) return;
    var style = global.getComputedStyle(global.document.body);
    function read(name, current) { return style.getPropertyValue(name).trim() || current; }
    THEME.ink = read('--diagram-ink', read('--ink', THEME.ink)); THEME.paper = read('--canvas-paper', THEME.paper);
    THEME.grid = read('--canvas-grid', THEME.grid); THEME.gridMajor = read('--canvas-grid-major', THEME.gridMajor);
    THEME.gold = read('--accent', THEME.gold); THEME.orange = read('--orange', THEME.orange); THEME.accent = read('--accent', THEME.accent);
    THEME.fontDiagram = read('--font-diagram', THEME.fontDiagram); THEME.solid = read('--symbol-solid', THEME.accent);
    THEME.solidSecondary = read('--symbol-solid-secondary', THEME.solid);
    SYSTEMS.forEach(function (system) { system.color = read('--system-' + system.id, system.color); });
  }

  function systemColor(system) {
    return SYSTEM_MAP[system] ? SYSTEM_MAP[system].color : THEME.ink;
  }

  function tintWhite(color, ratio) {
    /* Accept #rgb, #rrggbb and rgb(r,g,b). Anything else is returned
     * unchanged: previously parseInt() on '#fff'/'rgb(...)' silently
     * produced a grey-blue tint of the wrong colour entirely. */
    var hex = typeof color === 'string' ? color.replace(/^#/, '').trim() : '';
    if (/^[0-9a-fA-F]{3}$/.test(hex)) hex = hex.replace(/./g, function (ch) { return ch + ch; });
    function tintChannel(v) { return Math.round(v + (255 - v) * ratio).toString(16).padStart(2, '0'); }
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      var n = parseInt(hex, 16);
      return '#' + tintChannel((n >> 16) & 255) + tintChannel((n >> 8) & 255) + tintChannel(n & 255);
    }
    var rgb = typeof color === 'string' && color.match(/^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i);
    if (rgb) return '#' + tintChannel(+rgb[1]) + tintChannel(+rgb[2]) + tintChannel(+rgb[3]);
    return color;
  }

  function colorizeMarkup(markup, color, paleOverride, solidOverride) {
    var pale = paleOverride || tintWhite(color, 0.88);
    var solid = solidOverride || color;
    return markup
      .replace(/\bstroke=(['\"])(?!none|transparent)(.*?)\1/gi, function (_, quote) { return 'stroke=' + quote + color + quote; })
      .replace(/\bfill=(['\"])(#fff(?:fff)?|white)\1/gi, function (_, quote) { return 'fill=' + quote + pale + quote; })
      .replace(/\bfill=(['\"])(#(?:000(?:000)?|111(?:111)?|231f20)|black)\1/gi, function (_, quote) { return 'fill=' + quote + solid + quote; }) /* #231f20 = equinor ink fill (SYM-01) */
      .replace(/(stroke\s*:\s*)(?!none|transparent)[^;\"']+/gi, '$1' + color)
      .replace(/(fill\s*:\s*)(#fff(?:fff)?|white)(?=\s*(?:;|["']|$))/gi, '$1' + pale)
      .replace(/(fill\s*:\s*)(#(?:000(?:000)?|111(?:111)?|231f20)|black)(?=\s*(?:;|["']|$))/gi, '$1' + solid);
  }

  function scopeSvgMarkupIds(markup, prefix) {
    var localIds = Object.create(null);
    return markup
      .replace(/\bid=(["'])([^"']+)\1/g, function (_, quote, id) {
        localIds[id] = true;
        return 'id=' + quote + prefix + id + quote;
      })
      .replace(/url\(#([^)]+)\)/g, function (reference, id) {
        return localIds[id] ? 'url(#' + prefix + id + ')' : reference;
      });
  }

  function parsePathPoints(path) {
    var values = String(path || '').match(/-?(?:\d+\.?\d*|\.\d+)/g) || [];
    var points = [];
    for (var i = 0; i + 1 < values.length; i += 2) {
      points.push({ x: +values[i], y: +values[i + 1] });
    }
    return points;
  }
  function polylineMidpoint(points) {
    var lengths = [], total = 0;
    for (var i = 1; i < points.length; i++) {
      var length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
      lengths.push(length); total += length;
    }
    var half = total / 2;
    for (var j = 0; j < lengths.length; j++) {
      if (half <= lengths[j] || j === lengths.length - 1) {
        var ratio = lengths[j] ? half / lengths[j] : 0;
        return { x: points[j].x + (points[j + 1].x - points[j].x) * ratio,
          y: points[j].y + (points[j + 1].y - points[j].y) * ratio };
      }
      half -= lengths[j];
    }
    return points[0] || { x: 0, y: 0 };
  }

  function normalizeDN(value) {
    var raw = String(value == null ? '' : value).trim().toUpperCase().replace(/^DN\s*/, '');
    if (!raw) return '';
    if (!/^\d+$/.test(raw) || +raw < 1) return null;
    return 'DN' + String(parseInt(raw, 10));
  }
  /* Copy fields that loadJSON does not model (for example ECF properties a
   * host application attaches) so a save/load round-trip is lossless for
   * extension data. Known fields keep their sanitised values above, and
   * prototype-polluting keys are never copied. */
  /* Deep copy for extension/eng data: live references meant mutating
   * the loaded source object (or a toJSON() result) silently mutated
   * the drawing. Editor state is JSON-safe by design (undo snapshots
   * are JSON), so a round-trip copy is exact for modelled data. */
  function deepCopyValue(value) {
    if (value === null || typeof value !== 'object') return value;
    try { return JSON.parse(JSON.stringify(value)); }
    catch (e) { return value; } /* non-JSON-safe extension data: keep the reference */
  }

  /* Manhattan routing + quarter-turn UI: rotation is always a
   * multiple of 90°. Hand-edited files may say otherwise — snap on
   * load so ports/connections never silently misplace. */
  function snapRotation(value) {
    var r = +value;
    if (!Number.isFinite(r)) return 0;
    return ((Math.round(r / 90) * 90) % 360 + 360) % 360;
  }

  function copyUnknownFields(source, target, handled) {
    if (!source || typeof source !== 'object') return;
    Object.keys(source).forEach(function (key) {
      if (handled[key] || key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      target[key] = deepCopyValue(source[key]);
    });
  }

  function sanitizeDimensionAnchor(anchor) {
    if (!anchor || typeof anchor !== 'object') return null;
    if (anchor.type === 'connection' && typeof anchor.connId === 'string' && Number.isInteger(+anchor.segment) && +anchor.segment >= 0 && Number.isFinite(+anchor.t)) {
      return { type: 'connection', connId: anchor.connId, segment: +anchor.segment, t: Math.max(0, Math.min(1, +anchor.t)) };
    }
    if (typeof anchor.uid !== 'string') return null;
    if (anchor.type === 'port' && typeof anchor.portId === 'string') return { type: 'port', uid: anchor.uid, portId: anchor.portId };
    if (anchor.type === 'edge' && Number.isInteger(+anchor.edge) && +anchor.edge >= 0 && +anchor.edge <= 3 && Number.isFinite(+anchor.t)) {
      return { type: 'edge', uid: anchor.uid, edge: +anchor.edge, t: Math.max(0, Math.min(1, +anchor.t)) };
    }
    return null;
  }

  function Editor(svgEl, opts) {
    opts = opts || {};
    this.svg = svgEl;
    this.gridSize = opts.gridSize || 10;
    this.snap = opts.snap !== false;
    this.showGrid = opts.showGrid !== false;
    this.showPortMarkers = true;
    this.elements = [];
    this.connections = [];
    this.texts = [];
    this.dimensions = [];
    this.sheetScale = 50;
    this.themeName = 'cassette';
    this.scaleMmPerUnit = null;
    this.selectedDimensionId = null;
    this._dimensionUid = 1;
    this._dimensionPlacement = null;
    this._dimensionHoverConnId = null;
    this._dimensionValueClickId = null;
    this._dnPlacement = false;
    this.probes = []; this._probePlacement = false; this._probeUid = 1; this.onProbesChanged = null; /* P1 probes (readout only, not saved) */
    this.selectedId = null;
    this.selectedIds = [];
    this.selectedConnId = null;
    this.selectedTextId = null;
    this.selectedTextIds = [];
    this.view = { x: 40, y: 40, zoom: 1 };
    this._uid = 1;
    this._drawingSeq = 0;
    this.drawingId = 'drawing-0'; /* Phase 4 (A44): generation id, new per load/clear, carried by undo snapshots */
    this._connUid = 1;
    this._textUid = 1;
    this._undo = [];
    this._redo = [];
    this._drag = null;        // {type:'move'|'pan'|'conn', ...}
    this._pendingPort = null; // click-click connection mode
    this._wireDraw = null;    // double-clicked port awaiting a free pipe endpoint
    this._placement = null;   // symbolId awaiting click-to-place
    this._textPlacement = false;
    this.portEditMode = false;
    this.addPortMode = false;
    this.selectedPort = null; // { el, port }
    this.flowArrows = false;
    this.flowArrowSize = 4;
    this.simFlow = false;        // live-simulation flow animation (presentation only)
    this.simVelocities = {};     // connection id -> velocity m/s (visual speed ∝ this)
    this.onChange = opts.onChange || function () {};
    this.onSelect = opts.onSelect || function () {};
    this.onStatus = opts.onStatus || function () {};
    this.onViewChange = opts.onViewChange || null; /* view-only (zoom/fit) notifications (UI-06) */
    this._build();
    this.render();
  }

  /* ---------- DOM construction ---------- */
  Editor.prototype._build = function () {
    var svg = this.svg;
    svg.setAttribute('xmlns', SVGNS);
    svg.innerHTML =
      '<defs>' +
        '<pattern id="pid-grid" width="20" height="20" patternUnits="userSpaceOnUse">' +
          '<path d="M20 0 H0 V20" fill="none" stroke="' + THEME.grid + '" stroke-width="0.45"/></pattern>' +
        '<pattern id="pid-grid-major" width="100" height="100" patternUnits="userSpaceOnUse">' +
          '<path d="M100 0 H0 V100" fill="none" stroke="' + THEME.gridMajor + '" stroke-width="0.65"/></pattern>' +
        '<linearGradient id="pid-theme-solid-gradient" x1="0%" y1="0%" x2="0%" y2="100%">' +
          '<stop offset="0%" stop-color="' + THEME.solidSecondary + '"/><stop offset="100%" stop-color="' + THEME.solid + '"/></linearGradient>' +
        '<marker id="pid-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" markerUnits="userSpaceOnUse" orient="auto-start-reverse">' +
          '<path d="M0 0 L10 5 L0 10 z" fill="' + THEME.ink + '"/></marker>' +
      '</defs>' +
      '<g id="pid-viewport">' +
        '<rect id="pid-bg" x="-4000" y="-4000" width="8000" height="8000" fill="' + THEME.paper + '"/>' +
        '<rect id="pid-gridrect" x="-4000" y="-4000" width="8000" height="8000" fill="url(#pid-grid)"/>' +
        '<rect id="pid-gridmajor" x="-4000" y="-4000" width="8000" height="8000" fill="url(#pid-grid-major)"/>' +
        '<g id="pid-conns"></g><g id="pid-els"></g><g id="pid-dims"></g><g id="pid-temp"></g>' +
      '</g>';
    this.viewport = svg.querySelector('#pid-viewport');
    this.elsG = svg.querySelector('#pid-els');
    this.connsG = svg.querySelector('#pid-conns');
    this.probesG = svg.ownerDocument.createElementNS(SVGNS, 'g');
    this.probesG.setAttribute('id', 'pid-probes');
    this.connsG.parentNode.appendChild(this.probesG);
    this.dimsG = svg.querySelector('#pid-dims');
    this.tempG = svg.querySelector('#pid-temp');
    this.gridRect = svg.querySelector('#pid-gridrect');
    this.gridMajor = svg.querySelector('#pid-gridmajor');
    if (global.PID_ISO_DEFS) svg.querySelector('defs').insertAdjacentHTML('beforeend', global.PID_ISO_DEFS);
    this._bind();
  };

  Editor.prototype._bind = function () {
    var self = this, svg = this.svg;
    svg.addEventListener('pointerdown', function (e) { self._onDown(e); });
    window.addEventListener('pointermove', function (e) { self._onMove(e); });
    svg.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    window.addEventListener('pointerup', function (e) { self._onUp(e); });
    /* pointercancel (touch interrupted, browser gesture takeover):
     * abort the drag and restore pre-drag state instead of leaving
     * the drawing stuck mid-drag (Batch B cancelDrag). */
    window.addEventListener('pointercancel', function () { self.cancelDrag(); });
    svg.addEventListener('wheel', function (e) { self._onWheel(e); }, { passive: false });
    svg.addEventListener('dblclick', function (e) { self._onDbl(e); });
    svg.addEventListener('dragover', function (e) { e.preventDefault(); });
    svg.addEventListener('drop', function (e) {
      e.preventDefault();
      var id = e.dataTransfer.getData('application/x-pid-symbol') || e.dataTransfer.getData('text/plain');
      if (id && SYM.byId(id)) {
        var w = self._toWorld(e);
        self.addElement(id, w.x - SYM.byId(id).w / 2, w.y - SYM.byId(id).h / 2);
      }
    });
  };

  /* ---------- coordinate helpers ---------- */
  Editor.prototype._toWorld = function (e) {
    var r = this.svg.getBoundingClientRect();
    return { x: (e.clientX - r.left - this.view.x) / this.view.zoom,
             y: (e.clientY - r.top - this.view.y) / this.view.zoom };
  };
  Editor.prototype._snapPt = function (p) {
    if (!this.snap) return p;
    return { x: Math.round(p.x / this.gridSize) * this.gridSize,
             y: Math.round(p.y / this.gridSize) * this.gridSize };
  };
  Editor.prototype._applyView = function () {
    this.viewport.setAttribute('transform', 'translate(' + this.view.x + ' ' + this.view.y + ') scale(' + this.view.zoom + ')');
    this.gridRect.style.display = this.showGrid ? '' : 'none';
    this.gridMajor.style.display = this.showGrid ? '' : 'none';
  };
  Editor.prototype.setFlowArrows = function (enabled) {
    this.flowArrows = !!enabled;
    this.render();
  };
  Editor.prototype.setPortMarkers = function (enabled) {
    this.showPortMarkers = !!enabled;
    this.render();
  };
  /* Live-simulation presentation: dashed animated flow on connections.
   * Velocities come from PID_SIM via the shell; the canvas itself does no
   * engineering — it only renders dashes whose animation speed (driven by
   * the shell's animation loop) is proportional to the given velocity. */
  Editor.prototype.setSimFlow = function (enabled, velocities) {
    this.simFlow = !!enabled;
    this.simVelocities = velocities || {};
    this.render();
  };
  Editor.prototype.setFlowArrowSize = function (size) {
    this.flowArrowSize = Math.max(2, Math.min(10, +size || 4));
    this.svg.querySelectorAll('marker[id^="pid-arrow"]').forEach(function (marker) {
      marker.setAttribute('markerWidth', this.flowArrowSize);
      marker.setAttribute('markerHeight', this.flowArrowSize);
    }, this);
    this.render();
  };
  Editor.prototype.systemColor = function (system) { return systemColor(system); };
  Editor.prototype.connectionSystem = function (conn) {
    if (conn && SYSTEM_MAP[conn.system]) return conn.system;
    var from = conn && this.getElement(conn.fromEl), to = conn && conn.toEl && this.getElement(conn.toEl);
    if (from && to && from.system && to.system) return from.system === to.system ? from.system : '';
    return (from && from.system) || (to && to.system) || '';
  };
  Editor.prototype._arrowMarker = function (color) {
    var id = 'pid-arrow-' + color.replace('#', '').toLowerCase();
    var marker = this.svg.querySelector('#' + id);
    if (!marker) {
      marker = document.createElementNS(SVGNS, 'marker');
      marker.setAttribute('id', id); marker.setAttribute('viewBox', '0 0 10 10');
      marker.setAttribute('refX', '9'); marker.setAttribute('refY', '5');
      marker.setAttribute('markerWidth', this.flowArrowSize); marker.setAttribute('markerHeight', this.flowArrowSize);
      marker.setAttribute('markerUnits', 'userSpaceOnUse'); marker.setAttribute('orient', 'auto-start-reverse');
      var arrow = document.createElementNS(SVGNS, 'path');
      arrow.setAttribute('d', 'M0 0 L10 5 L0 10 z'); arrow.setAttribute('fill', color);
      marker.appendChild(arrow); this.svg.querySelector('defs').appendChild(marker);
    }
    return id;
  };
  Editor.prototype.setSheetScale = function (scale) {
    scale = +scale;
    if ([50, 100, 500, 1000].indexOf(scale) < 0 || scale === this.sheetScale) return false;
    var oldScale = this.sheetScale || 50;
    this._pushUndo();
    this.sheetScale = scale;
    this.setZoom(this.view.zoom * oldScale / scale);
    return true;
  };
  Editor.prototype.setTheme = function (themeName) {
    if (['cassette', 'cyberpunk', 'amber', 'green', 'retro', 'vhs1986'].indexOf(themeName) < 0) return false;
    this.themeName = themeName;
    if (global.document && global.document.body) global.document.body.setAttribute('data-theme', themeName);
    syncThemePalette();
    var minorGrid = this.svg.querySelector('#pid-grid path'), majorGrid = this.svg.querySelector('#pid-grid-major path');
    var background = this.svg.querySelector('#pid-bg'), arrow = this.svg.querySelector('#pid-arrow path');
    var solidStops = this.svg.querySelectorAll('#pid-theme-solid-gradient stop');
    if (solidStops.length > 1) {
      solidStops[0].setAttribute('stop-color', THEME.solidSecondary);
      solidStops[1].setAttribute('stop-color', THEME.solid);
    }
    if (minorGrid) minorGrid.setAttribute('stroke', THEME.grid);
    if (majorGrid) majorGrid.setAttribute('stroke', THEME.gridMajor);
    if (background) background.setAttribute('fill', THEME.paper);
    if (arrow) arrow.setAttribute('fill', THEME.ink);
    this.render();
    return true;
  };
  Editor.prototype.setZoom = function (z, cx, cy) {
    z = Math.min(20, Math.max(0.05, z));
    if (cx == null) { var r = this.svg.getBoundingClientRect(); cx = r.width / 2; cy = r.height / 2; }
    var w = this._toWorld({ clientX: cx + this.svg.getBoundingClientRect().left, clientY: cy + this.svg.getBoundingClientRect().top });
    this.view.x = cx - w.x * z; this.view.y = cy - w.y * z; this.view.zoom = z;
    this._applyView(); this._viewChanged();
  };
  Editor.prototype.zoomBy = function (f) { this.setZoom(this.view.zoom * f); };
  /* View-only changes (zoom/fit) notify onViewChange when the host
   * provides one, so they never trigger model work (sim recompute,
   * autosave, inspector rebuild) — UI-06. Hosts without the hook keep
   * the historical onChange behaviour. */
  Editor.prototype._viewChanged = function () {
    if (typeof this.onViewChange === 'function') this.onViewChange();
    else if (typeof this.onChange === 'function') this.onChange();
  };

  /* World-space corners of an element box, rotation-aware (a 90°
   * rotated 200×100 symbol occupies 100×200 in world space). */
  Editor.prototype._rotatedCorners = function (el) {
    var w = el.w || 0, h = el.h || 0, rot = el.rotation || 0;
    return [[0, 0], [w, 0], [w, h], [0, h]].map(function (c) {
      var p = RT.rotatePoint(c[0], c[1], w, h, rot);
      return { x: el.x + p.x, y: el.y + p.y };
    });
  };

  Editor.prototype.fit = function () {
    if (!this.elements.length && !this.texts.length && !this.dimensions.length) { this.view = { x: 40, y: 40, zoom: 1 }; this._applyView(); return; }
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9, self = this;
    this.elements.forEach(function (el) {
      self._rotatedCorners(el).forEach(function (p) {
        minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
      });
      if (el.tag || el.label) {
        var labelText = (el.tag ? el.tag + '  ' : '') + (el.label || '');
        /* render() draws the label UNROTATED under the box (into elsG),
         * so fit bounds must use the same unrotated position (CAN-03). */
        var labelX = el.x + el.w / 2 + (el.labelOffsetX || 0);
        var labelY = el.y + el.h + 16 + (el.labelOffsetY || 0);
        var labelWidth = Math.max(11, labelText.length * 11 * 0.62);
        minX = Math.min(minX, labelX - labelWidth / 2); maxX = Math.max(maxX, labelX + labelWidth / 2);
        minY = Math.min(minY, labelY - 11); maxY = Math.max(maxY, labelY + 3);
      }
    });
    this.texts.forEach(function (item) {
      var size = item.fontSize || 16, width = Math.max(size, String(item.text || '').length * size * 0.62);
      minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - size);
      maxX = Math.max(maxX, item.x + width); maxY = Math.max(maxY, item.y + size * 0.25);
    });
    this.dimensions.forEach(function (dimension) {
      var a = self._resolveDimensionPoint(dimension, 1), b = self._resolveDimensionPoint(dimension, 2);
      var line = self._dimensionLinePoints(dimension, a, b);
      minX = Math.min(minX, a.x, b.x, line.a.x, line.b.x);
      minY = Math.min(minY, a.y, b.y, line.a.y, line.b.y);
      maxX = Math.max(maxX, a.x, b.x, line.a.x, line.b.x);
      maxY = Math.max(maxY, a.y, b.y, line.a.y, line.b.y);
    });
    this.connections.forEach(function (c) {
      if (!c.toEl && Number.isFinite(+c.endX) && Number.isFinite(+c.endY)) {
        minX = Math.min(minX, +c.endX); minY = Math.min(minY, +c.endY);
        maxX = Math.max(maxX, +c.endX); maxY = Math.max(maxY, +c.endY);
      }
    });
    var r = this.svg.getBoundingClientRect(), pad = 60;
    /* Fit means fit: zoom comes straight from drawing bounds vs the
     * viewport. (A 50/sheetScale multiplier shrank drawings to 5%
     * at 1:1000 — sheet scale is a print concept, not a viewport.) */
    var z = Math.min((r.width - pad * 2) / (maxX - minX || 1), (r.height - pad * 2) / (maxY - minY || 1), 2);
    this.view.zoom = Math.min(20, Math.max(0.05, z));
    this.view.x = (r.width - (maxX - minX) * this.view.zoom) / 2 - minX * this.view.zoom;
    this.view.y = (r.height - (maxY - minY) * this.view.zoom) / 2 - minY * this.view.zoom;
    this._applyView(); this._viewChanged();
  };

  /* ---------- model ---------- */
  /* Create + append an element without undo/render/select side
   * effects (addElement and duplicateSelection share this core). */
  Editor.prototype._insertElement = function (symbolId, x, y, extra) {
    var sym = SYM.byId(symbolId); if (!sym) return null;
    var p = this._snapPt({ x: x, y: y });
    var el = { uid: 'el' + (this._uid++), symbolId: symbolId, x: p.x, y: p.y,
               rotation: 0, tag: '', label: sym.name, labelOffsetX: 0, labelOffsetY: 0, w: sym.w, h: sym.h };
    if (extra) for (var k in extra) el[k] = extra[k];
    this.elements.push(el);
    return el;
  };

  Editor.prototype.addElement = function (symbolId, x, y, extra) {
    if (!SYM.byId(symbolId)) return null;
    this._pushUndo();
    var el = this._insertElement(symbolId, x, y, extra);
    this.select(el.uid);
    this.render(); this.onChange();
    return el;
  };
  Editor.prototype.getDimension = function (id) {
    for (var i = 0; i < this.dimensions.length; i++) if (this.dimensions[i].id === id) return this.dimensions[i];
    return null;
  };
  Editor.prototype._connectionPoints = function (connection) {
    var from = this.getElement(connection.fromEl);
    if (!from) return null;
    var fromPort = this.portsFor(from).filter(function (port) { return port.id === connection.fromPort; })[0];
    if (!fromPort) return null;
    var start = RT.portWorld(from, fromPort), end, endDirection;
    if (connection.toEl) {
      var to = this.getElement(connection.toEl);
      if (!to) return null;
      var toPort = this.portsFor(to).filter(function (port) { return port.id === connection.toPort; })[0];
      if (!toPort) return null;
      end = RT.portWorld(to, toPort); endDirection = end.dir;
    } else {
      end = { x: connection.endX, y: connection.endY }; endDirection = 'W';
    }
    var hasOverride = connection.angle != null || connection.routeOffset != null || connection.routeShiftX != null || connection.routeShiftY != null;
    return hasOverride ? RT.routePointsAtAngle(start, end, start.dir, endDirection, connection.angle == null ? 90 : connection.angle,
      connection.routeOffset, connection.routeShiftX, connection.routeShiftY) : RT.routePoints(start, end, start.dir, endDirection);
  };
  Editor.prototype.getConnection = function (cid) {
    for (var i = 0; i < this.connections.length; i++) if (this.connections[i].id === cid) return this.connections[i];
    return null;
  };
  /* Public route geometry for a connection, for ECF/export consumers: the
   * stored connection holds endpoint references plus route overrides, and
   * the actual polyline is derived here via PID_ROUTING. Returns null when
   * an endpoint element or port cannot be resolved. */
  Editor.prototype.connectionPoints = function (connection) {
    return this._connectionPoints(connection);
  };
  Editor.prototype._dimensionLinePoints = function (dimension, a, b) {
    var orientation = dimension.orientation || (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'horizontal' : 'vertical');
    if (orientation === 'horizontal') {
      var y = (a.y + b.y) / 2 + (dimension.offsetY || 0);
      return { a: { x: a.x, y: y }, b: { x: b.x, y: y } };
    }
    var x = (a.x + b.x) / 2 + (dimension.offsetX || 0);
    return { a: { x: x, y: a.y }, b: { x: x, y: b.y } };
  };
  Editor.prototype._dimensionCorners = function (el) {
    var self = this;
    return [[0, 0], [el.w, 0], [el.w, el.h], [0, el.h]].map(function (point) {
      var rotated = RT.rotatePoint(point[0], point[1], el.w, el.h, el.rotation || 0);
      return { x: el.x + rotated.x, y: el.y + rotated.y };
    });
  };
  Editor.prototype._dimensionConnectionAnchorAt = function (connectionId, world) {
    var connection = this.connections.filter(function (item) { return item.id === connectionId; })[0];
    var points = connection && this._connectionPoints(connection), best = null;
    if (!points || points.length < 2) return null;
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y;
      var lengthSq = dx * dx + dy * dy;
      if (lengthSq < 0.01) continue;
      var t = Math.max(0, Math.min(1, ((world.x - a.x) * dx + (world.y - a.y) * dy) / lengthSq));
      var point = { x: a.x + dx * t, y: a.y + dy * t };
      var distance = Math.hypot(world.x - point.x, world.y - point.y);
      if (!best || distance < best.distance) best = { x: point.x, y: point.y, distance: distance,
        anchor: { type: 'connection', connId: connectionId, segment: i, t: t } };
    }
    return best ? { x: best.x, y: best.y, distance: best.distance, anchor: best.anchor } : null;
  };
  Editor.prototype._nearestDimensionConnection = function (world, maxDistance) {
    var best = null, self = this;
    this.connections.forEach(function (connection) {
      var candidate = self._dimensionConnectionAnchorAt(connection.id, world);
      if (candidate && candidate.distance <= maxDistance && (!best || candidate.distance < best.distance)) {
        best = { id: connection.id, point: candidate, distance: candidate.distance };
      }
    });
    return best;
  };
  Editor.prototype._dimensionAnchorAt = function (world, connectionId) {
    if (connectionId) {
      var connectionAnchor = this._dimensionConnectionAnchorAt(connectionId, world);
      if (connectionAnchor) return connectionAnchor;
    }
    var bestPort = null, bestPortDistance = 14, self = this;
    this.elements.forEach(function (el) {
      self.portsFor(el).forEach(function (port) {
        var pos = RT.portWorld(el, port), distance = Math.hypot(world.x - pos.x, world.y - pos.y);
        if (distance <= bestPortDistance) {
          bestPortDistance = distance;
          bestPort = { x: pos.x, y: pos.y, anchor: { type: 'port', uid: el.uid, portId: port.id } };
        }
      });
    });
    if (bestPort) return bestPort;

    var bestEdge = null, bestEdgeDistance = 14;
    this.elements.forEach(function (el) {
      var corners = self._dimensionCorners(el);
      for (var i = 0; i < corners.length; i++) {
        var a = corners[i], b = corners[(i + 1) % corners.length];
        var dx = b.x - a.x, dy = b.y - a.y, lengthSq = dx * dx + dy * dy;
        var t = lengthSq ? Math.max(0, Math.min(1, ((world.x - a.x) * dx + (world.y - a.y) * dy) / lengthSq)) : 0;
        var point = { x: a.x + t * dx, y: a.y + t * dy };
        var distance = Math.hypot(world.x - point.x, world.y - point.y);
        if (distance <= bestEdgeDistance) {
          bestEdgeDistance = distance;
          bestEdge = { x: point.x, y: point.y, anchor: { type: 'edge', uid: el.uid, edge: i, t: t } };
        }
      }
    });
    if (bestEdge) return bestEdge;
    var snapped = this._snapPt(world);
    return { x: snapped.x, y: snapped.y, anchor: null };
  };
  Editor.prototype._resolveDimensionPoint = function (dimension, end) {
    var xKey = end === 1 ? 'x1' : 'x2', yKey = end === 1 ? 'y1' : 'y2';
    var anchor = dimension[end === 1 ? 'anchor1' : 'anchor2'];
    if (!anchor) return { x: dimension[xKey], y: dimension[yKey] };
    if (anchor.type === 'connection') {
      var connection = this.connections.filter(function (item) { return item.id === anchor.connId; })[0];
      var points = connection && this._connectionPoints(connection);
      if (points && points.length >= 2 && Number.isFinite(anchor.segment)) {
        /* Routes change length when ports move: clamp an out-of-range
         * segment to the last segment instead of silently detaching
         * to stored coordinates, and persist the clamp. */
        anchor.segment = Math.max(0, Math.min(Math.floor(anchor.segment), points.length - 2));
      }
      var p0 = points && points[anchor.segment], p1 = points && points[anchor.segment + 1];
      if (p0 && p1) return { x: p0.x + (p1.x - p0.x) * anchor.t, y: p0.y + (p1.y - p0.y) * anchor.t };
      return { x: dimension[xKey], y: dimension[yKey] };
    }
    var el = this.getElement(anchor.uid); if (!el) return { x: dimension[xKey], y: dimension[yKey] };
    if (anchor.type === 'port') {
      var port = this.portsFor(el).filter(function (item) { return item.id === anchor.portId; })[0];
      if (port) return RT.portWorld(el, port);
    } else if (anchor.type === 'edge') {
      var corners = this._dimensionCorners(el), a = corners[anchor.edge], b = corners[(anchor.edge + 1) % corners.length];
      if (a && b) return { x: a.x + (b.x - a.x) * anchor.t, y: a.y + (b.y - a.y) * anchor.t };
    }
    return { x: dimension[xKey], y: dimension[yKey] };
  };
  Editor.prototype._dimensionValueMm = function (dimension) {
    if (dimension.valueOverride !== false || !(Number.isFinite(+this.scaleMmPerUnit) && +this.scaleMmPerUnit > 0)) return +dimension.valueMm || 0;
    var a = this._resolveDimensionPoint(dimension, 1), b = this._resolveDimensionPoint(dimension, 2);
    var orientation = dimension.orientation || (Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'horizontal' : 'vertical');
    var span = orientation === 'horizontal' ? Math.abs(b.x - a.x) : Math.abs(b.y - a.y);
    return Math.round(span * this.scaleMmPerUnit * 100) / 100;
  };
  Editor.prototype.addDimension = function (anchor1, anchor2, offsetX, offsetY, valueMm, orientation, valueOverride, calibrationScale) {
    var value = +valueMm;
    if (!anchor1 || !anchor2 || !Number.isFinite(value) || value <= 0 || Math.hypot(anchor2.x - anchor1.x, anchor2.y - anchor1.y) < 1) return null;
    orientation = orientation === 'vertical' ? 'vertical' : (orientation === 'horizontal' ? 'horizontal' :
      (Math.abs(anchor2.x - anchor1.x) >= Math.abs(anchor2.y - anchor1.y) ? 'horizontal' : 'vertical'));
    this._pushUndo();
    if (Number.isFinite(+calibrationScale) && +calibrationScale > 0) this.scaleMmPerUnit = +calibrationScale;
    var dimension = { id: 'dim' + (this._dimensionUid++), x1: anchor1.x, y1: anchor1.y, x2: anchor2.x, y2: anchor2.y,
      orientation: orientation, offsetX: +offsetX || 0, offsetY: +offsetY || 0, valueMm: value,
      valueOverride: valueOverride !== false };
    if (anchor1.anchor) dimension.anchor1 = anchor1.anchor;
    if (anchor2.anchor) dimension.anchor2 = anchor2.anchor;
    this.dimensions.push(dimension);
    this.selectDimension(dimension.id);
    this.render(); this.onChange();
    return dimension;
  };
  Editor.prototype.updateDimension = function (id, changes) {
    var dimension = this.getDimension(id); if (!dimension) return false;
    var value = +changes.valueMm;
    if (!Number.isFinite(value) || value <= 0) return false;
    this._pushUndo(); dimension.valueMm = value; dimension.valueOverride = true;
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.removeDimension = function (id) {
    this._pushUndo();
    this.dimensions = this.dimensions.filter(function (dimension) { return dimension.id !== id; });
    if (this.selectedDimensionId === id) this.selectedDimensionId = null;
    this.render(); this.onChange(); this.onSelect();
  };
  Editor.prototype.selectDimension = function (id) {
    this.selectedDimensionId = id;
    this.selectedId = null; this.selectedIds = []; this.selectedConnId = null; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = []; this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.addText = function (x, y) {
    this._pushUndo();
    var p = this._snapPt({ x: x, y: y });
    var item = { id: 'txt' + (this._textUid++), x: p.x, y: p.y, text: 'Text', fontSize: 16, color: THEME.ink };
    this.texts.push(item);
    this.selectText(item.id);
    this.render(); this.onChange();
    return item;
  };
  Editor.prototype.getText = function (id) {
    for (var i = 0; i < this.texts.length; i++) if (this.texts[i].id === id) return this.texts[i];
    return null;
  };
  Editor.prototype.updateText = function (id, changes) {
    var item = this.getText(id); if (!item) return false;
    this._pushUndo();
    if (changes.text != null) item.text = String(changes.text);
    if (changes.fontSize != null) item.fontSize = Math.max(8, Math.min(96, +changes.fontSize || 16));
    if (changes.color && /^#[0-9a-f]{6}$/i.test(changes.color)) item.color = changes.color;
    if (changes.system != null) item.system = (changes.system && SYSTEM_MAP[changes.system]) ? changes.system : ''; /* inspector System select (UI-04) */
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.removeText = function (id) {
    this._pushUndo();
    this.texts = this.texts.filter(function (item) { return item.id !== id; });
    this.selectedTextIds = this.selectedTextIds.filter(function (itemId) { return itemId !== id; });
    if (this.selectedTextId === id) this.selectedTextId = this.selectedTextIds.length === 1 ? this.selectedTextIds[0] : null;
    this.render(); this.onChange(); this.onSelect();
  };
  /* Bake resolved coordinates into a dimension endpoint and drop its
   * anchor when the anchored element/connection/port is about to be
   * deleted — otherwise the endpoint snaps back to stale creation-time
   * coordinates (CAN-07). */
  Editor.prototype._bakeDimensionAnchors = function (isRemovedAnchor) {
    var self = this;
    (this.dimensions || []).forEach(function (dim) {
      [1, 2].forEach(function (end) {
        var key = end === 1 ? 'anchor1' : 'anchor2';
        var anchor = dim[key];
        if (!anchor || !isRemovedAnchor(anchor)) return;
        var p = self._resolveDimensionPoint(dim, end);
        if (end === 1) { dim.x1 = p.x; dim.y1 = p.y; } else { dim.x2 = p.x; dim.y2 = p.y; }
        delete dim[key];
      });
    });
  };

  Editor.prototype.removeSelection = function () {
    if (this.selectedPort) return this.removePort(this.selectedPort.el, this.selectedPort.port);
    if (this.selectedDimensionId) { this.removeDimension(this.selectedDimensionId); return true; }
    if (this.selectedConnId) { this.removeConnection(this.selectedConnId); return true; }
    var uids = this.selectedIds.slice(), textIds = this.selectedTextIds.slice();
    if (!uids.length && this.selectedId) uids = [this.selectedId];
    if (!textIds.length && this.selectedTextId) textIds = [this.selectedTextId];
    if (!uids.length && !textIds.length) return false;
    this._pushUndo();
    var removedConnIds = this.connections.filter(function (c) { return uids.indexOf(c.fromEl) >= 0 || uids.indexOf(c.toEl) >= 0; })
      .map(function (c) { return c.id; });
    this._bakeDimensionAnchors(function (a) {
      return uids.indexOf(a.uid) >= 0 || (a.type === 'connection' && removedConnIds.indexOf(a.connId) >= 0);
    });
    this.elements = this.elements.filter(function (el) { return uids.indexOf(el.uid) < 0; });
    this.connections = this.connections.filter(function (c) { return uids.indexOf(c.fromEl) < 0 && uids.indexOf(c.toEl) < 0; });
    this.texts = this.texts.filter(function (item) { return textIds.indexOf(item.id) < 0; });
    this.selectedId = null; this.selectedIds = []; this.selectedTextId = null; this.selectedTextIds = [];
    this.selectedPort = null; this.selectedConnId = null;
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.setElementsSystem = function (uids, system) {
    var valid = !system || !!SYSTEM_MAP[system];
    if (!valid) return false;
    this._pushUndo();
    var self = this;
    uids.forEach(function (uid) { var el = self.getElement(uid); if (el) el.system = system || ''; });
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.setConnectionSystem = function (cid, system) {
    if (system && !SYSTEM_MAP[system]) return false;
    return this.updateConnection(cid, { system: system || '' });
  };
  Editor.prototype.getElement = function (uid) {
    for (var i = 0; i < this.elements.length; i++) if (this.elements[i].uid === uid) return this.elements[i];
    return null;
  };
  Editor.prototype.portsFor = function (el) {
    var sym = el && SYM.byId(el.symbolId);
    if (!sym) return [];
    return Array.isArray(el.ports) ? el.ports : sym.ports;
  };
  Editor.prototype._editablePorts = function (el) {
    if (!Array.isArray(el.ports)) {
      el.ports = this.portsFor(el).map(function (p) { return { id: p.id, x: p.x, y: p.y, dir: p.dir }; });
    }
    return el.ports;
  };
  Editor.prototype._portDirectionAt = function (x, y, w, h) {
    var distances = [{ d: Math.abs(x), dir: 'W' }, { d: Math.abs(w - x), dir: 'E' },
      { d: Math.abs(y), dir: 'N' }, { d: Math.abs(h - y), dir: 'S' }];
    distances.sort(function (a, b) { return a.d - b.d; });
    return distances[0].dir;
  };
  Editor.prototype.addPort = function (uid, x, y) {
    var el = this.getElement(uid); if (!el) return null;
    this._pushUndo();
    var ports = this._editablePorts(el), n = 1, id;
    do { id = 'custom-' + n++; } while (ports.some(function (p) { return p.id === id; }));
    var point = this._snapPt({ x: Math.max(0, Math.min(el.w, x)), y: Math.max(0, Math.min(el.h, y)) });
    point.x = Math.max(0, Math.min(el.w, point.x)); point.y = Math.max(0, Math.min(el.h, point.y));
    var port = { id: id, x: point.x, y: point.y, dir: this._portDirectionAt(point.x, point.y, el.w, el.h) };
    ports.push(port);
    this.selectedPort = { el: uid, port: id }; this.selectedId = uid; this.selectedIds = [uid]; this.selectedConnId = null;
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onChange(); this.onSelect();
    return port;
  };
  Editor.prototype.updatePort = function (uid, portId, changes) {
    var el = this.getElement(uid); if (!el) return false;
    var port = this.portsFor(el).filter(function (p) { return p.id === portId; })[0];
    if (!port) return false;
    this._pushUndo();
    var ports = this._editablePorts(el);
    port = ports.filter(function (p) { return p.id === portId; })[0];
    if (changes.x != null) port.x = Math.max(0, Math.min(el.w, +changes.x || 0));
    if (changes.y != null) port.y = Math.max(0, Math.min(el.h, +changes.y || 0));
    if (changes.dir && ['N', 'E', 'S', 'W'].indexOf(changes.dir) >= 0) port.dir = changes.dir;
    this.render(); this.onChange();
    return true;
  };
  Editor.prototype.removePort = function (uid, portId) {
    var connected = this.connections.some(function (c) {
      return (c.fromEl === uid && c.fromPort === portId) || (c.toEl === uid && c.toPort === portId);
    });
    if (connected) {
      this.onStatus('Cannot delete a connector used by a pipe. Delete or reconnect that pipe first.');
      return false;
    }
    var el = this.getElement(uid); if (!el) return false;
    this._pushUndo();
    this._bakeDimensionAnchors(function (a) { return a.type === 'port' && a.uid === uid && a.portId === portId; });
    el.ports = this._editablePorts(el).filter(function (p) { return p.id !== portId; });
    if (this.selectedPort && this.selectedPort.el === uid && this.selectedPort.port === portId) this.selectedPort = null;
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.selectPort = function (uid, portId) {
    this.selectedId = uid; this.selectedIds = [uid]; this.selectedConnId = null; this.selectedPort = { el: uid, port: portId }; this.selectedDimensionId = null;
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onSelect();
  };
  Editor.prototype.removeElement = function (uid) {
    this._pushUndo();
    var removedConnIdsE = this.connections.filter(function (c) { return c.fromEl === uid || c.toEl === uid; })
      .map(function (c) { return c.id; });
    this._bakeDimensionAnchors(function (a) {
      return a.uid === uid || (a.type === 'connection' && removedConnIdsE.indexOf(a.connId) >= 0);
    });
    this.elements = this.elements.filter(function (e) { return e.uid !== uid; });
    this.connections = this.connections.filter(function (c) { return c.fromEl !== uid && c.toEl !== uid; });
    this.selectedIds = this.selectedIds.filter(function (id) { return id !== uid; });
    if (this.selectedId === uid) this.selectedId = this.selectedIds.length === 1 ? this.selectedIds[0] : null;
    if (this.selectedPort && this.selectedPort.el === uid) this.selectedPort = null;
    this.render(); this.onChange(); this.onSelect();
  };
  Editor.prototype.removeConnection = function (cid) {
    this._pushUndo();
    this._bakeDimensionAnchors(function (a) { return a.type === 'connection' && a.connId === cid; });
    this.connections = this.connections.filter(function (c) { return c.id !== cid; });
    if (this.selectedConnId === cid) this.selectedConnId = null;
    this.render(); this.onChange(); this.onSelect();
  };
  Editor.prototype.updateConnection = function (cid, changes) {
    var c = this.connections.filter(function (item) { return item.id === cid; })[0];
    if (!c) return false;
    var angle = changes.angle == null ? null : +changes.angle;
    if (angle != null && [0, 25, 30, 45, 60, 75, 90].indexOf(angle) < 0) return false;
    if (changes.system && !SYSTEM_MAP[changes.system]) return false;
    if (changes.arrowMode != null && ['end', 'start', 'both', 'middle', 'none'].indexOf(changes.arrowMode) < 0) return false;
    var sizeDN = changes.sizeDN == null ? null : normalizeDN(changes.sizeDN);
    if (sizeDN === null && changes.sizeDN != null) return false;
    this._pushUndo();
    if (changes.label != null) c.label = String(changes.label);
    if (changes.reversed != null) c.reversed = !!changes.reversed;
    if (changes.arrowMode != null) c.arrowMode = changes.arrowMode;
    if (changes.system != null) c.system = changes.system || '';
    if (sizeDN != null) { if (sizeDN) c.sizeDN = sizeDN; else delete c.sizeDN; }
    if (angle != null) {
      c.angle = angle;
      c.routeOffset = 0;
      delete c.routeShiftX; delete c.routeShiftY;
    }
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype._duplicateExtra = function (el) {
    var extra = { rotation: el.rotation, tag: el.tag, label: el.label, labelOffsetX: el.labelOffsetX || 0,
      labelOffsetY: el.labelOffsetY || 0, system: el.system };
    if (el.engType != null) extra.engType = el.engType;
    if (el.eng && typeof el.eng === 'object') extra.eng = JSON.parse(JSON.stringify(el.eng));
    if (Array.isArray(el.ports)) extra.ports = el.ports.map(function (p) { return { id: p.id, x: p.x, y: p.y, dir: p.dir }; });
    return extra;
  };

  Editor.prototype.duplicate = function (uid) {
    var el = this.getElement(uid); if (!el) return;
    return this.addElement(el.symbolId, el.x + 20, el.y + 20, this._duplicateExtra(el));
  };

  /* Duplicate every selected element under ONE undo step (toolbar /
   * Ctrl+D act on the whole selection, like rotateSelected). */
  Editor.prototype.duplicateSelection = function () {
    var uids = this.selectedIds && this.selectedIds.length ? this.selectedIds.slice()
      : (this.selectedId ? [this.selectedId] : []);
    var textIds = this.selectedTextIds && this.selectedTextIds.length ? this.selectedTextIds.slice()
      : (this.selectedTextId ? [this.selectedTextId] : []);
    if (!uids.length && !textIds.length) return null;
    this._pushUndo();
    var self = this, last = null, newUids = [], newTextIds = [];
    uids.forEach(function (uid) {
      var el = self.getElement(uid); if (!el) return;
      var copy = self._insertElement(el.symbolId, el.x + 20, el.y + 20, self._duplicateExtra(el));
      if (copy) { last = copy; newUids.push(copy.uid); }
    });
    /* Texts duplicate too (UI-04): same +20,+20 offset, fresh ids. */
    textIds.forEach(function (tid) {
      var item = self.getText(tid); if (!item) return;
      var copyText = Object.assign({}, item, { id: 'txt' + (self._textUid++), x: item.x + 20, y: item.y + 20 });
      self.texts.push(copyText);
      newTextIds.push(copyText.id);
      if (!last) last = copyText;
    });
    if (newUids.length) {
      this.selectedIds = newUids;
      this.selectedId = newUids.length === 1 ? newUids[0] : null;
    }
    if (newTextIds.length) {
      this.selectedTextIds = newTextIds;
      this.selectedTextId = newTextIds.length === 1 ? newTextIds[0] : null;
    }
    this.render(); this.onChange();
    return last;
  };
  Editor.prototype.rotateSelected = function () {
    var uids = this.selectedIds && this.selectedIds.length ? this.selectedIds.slice()
      : (this.selectedId ? [this.selectedId] : []);
    if (!uids.length) return;
    this._pushUndo();
    var self = this;
    uids.forEach(function (uid) {
      var el = self.getElement(uid);
      if (el) el.rotation = ((el.rotation + 90) % 360);
    });
    this.render(); this.onChange();
  };
  Editor.prototype.addConnection = function (fromEl, fromPort, toEl, toPort) {
    if (fromEl === toEl && fromPort === toPort) return false;
    /* Reject exact duplicates in either direction BEFORE pushing
     * undo: stacked identical pipes render as one line but corrupt
     * topology detection and double-charge lengths in sim. */
    var dup = this.connections.some(function (c) {
      return (c.fromEl === fromEl && c.fromPort === fromPort && c.toEl === toEl && c.toPort === toPort) ||
             (c.fromEl === toEl && c.fromPort === toPort && c.toEl === fromEl && c.toPort === fromPort);
    });
    if (dup) return false;
    this._pushUndo();
    this.connections.push({ id: 'c' + (this._connUid++), fromEl: fromEl, fromPort: fromPort, toEl: toEl, toPort: toPort });
    this.render(); this.onChange();
    return true;
  };
  Editor.prototype.addFloatingConnection = function (fromEl, fromPort, x, y) {
    this._pushUndo();
    var p = this._snapPt({ x: x, y: y });
    var c = { id: 'c' + (this._connUid++), fromEl: fromEl, fromPort: fromPort,
              toEl: null, toPort: null, endX: p.x, endY: p.y };
    this.connections.push(c);
    this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onChange();
    return c;
  };
  Editor.prototype.select = function (uid) {
    this.selectedId = uid; this.selectedIds = [uid]; this.selectedConnId = null; this.selectedPort = null; this.selectedDimensionId = null;
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onSelect();
  };
  Editor.prototype.selectMany = function (uids, textIds) {
    this.selectedIds = uids.slice(); this.selectedId = uids.length === 1 ? uids[0] : null;
    this.selectedTextIds = (textIds || []).slice(); this.selectedTextId = this.selectedTextIds.length === 1 && !uids.length ? this.selectedTextIds[0] : null;
    this.selectedConnId = null; this.selectedPort = null; this.selectedDimensionId = null; this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.selectText = function (id) {
    this.selectedTextId = id; this.selectedTextIds = [id]; this.selectedId = null; this.selectedIds = [];
    this.selectedConnId = null; this.selectedPort = null; this.selectedDimensionId = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.selectConn = function (cid) {
    this.selectedConnId = cid; this.selectedId = null; this.selectedIds = []; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = []; this.selectedDimensionId = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.clearSelection = function () {
    this.selectedId = null; this.selectedIds = []; this.selectedConnId = null; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = []; this.selectedDimensionId = null; this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.clearAll = function () {
    var oldSheetScale = this.sheetScale || 50;
    this._pushUndo();
    this.elements = []; this.connections = []; this.texts = []; this.dimensions = []; this.scaleMmPerUnit = null; this.sheetScale = 50;
    this._newDrawingId();
    if (oldSheetScale !== 50) this.setZoom(this.view.zoom * oldSheetScale / 50);
    this.clearSelection();
    this.render(); this.onChange();
  };

  /* ---------- undo / redo ---------- */
  /* New drawing generation (Phase 4, A44): loadJSON/clearAll mint a
   * fresh id; snapshots carry the sequence so undo/redo restores the
   * identity too. The adapter clears its registry when the id
   * changes under refresh() — same-id ports in a different drawing
   * must never inherit values across an undo (He-Lite finding 2). */
  Editor.prototype._newDrawingId = function () {
    this._drawingSeq = (typeof this._drawingSeq === 'number' && Number.isFinite(this._drawingSeq)) ? this._drawingSeq + 1 : 1;
    this.drawingId = 'drawing-' + this._drawingSeq;
    return this.drawingId;
  };
  Editor.prototype._snapshot = function () {
    return JSON.stringify({ elements: this.elements, connections: this.connections, texts: this.texts, dimensions: this.dimensions || [],
      scaleMmPerUnit: this.scaleMmPerUnit || null, sheetScale: this.sheetScale || 50,
      uid: this._uid, connUid: this._connUid, textUid: this._textUid, dimensionUid: this._dimensionUid || 1,
      drawingSeq: this._drawingSeq || 0 });
  };
  Editor.prototype._pushUndo = function () {
    this._undo.push(this._snapshot());
    if (this._undo.length > 60) this._undo.shift();
    this._redo = [];
  };

  /* Public undo checkpoint for shell-side edits (inspector fields,
   * arrow-key nudges) that mutate element state outside editor
   * methods. Call BEFORE mutating so undo restores the prior state. */
  Editor.prototype.pushUndo = function () { this._pushUndo(); };
  Editor.prototype._restore = function (json) {
    var s = JSON.parse(json), oldSheetScale = this.sheetScale || 50;
    this.elements = s.elements; this.connections = s.connections; this.texts = s.texts || []; this.dimensions = s.dimensions || [];
    this.sheetScale = [50, 100, 500, 1000].indexOf(+s.sheetScale) >= 0 ? +s.sheetScale : 50;
    this.scaleMmPerUnit = Number.isFinite(+s.scaleMmPerUnit) && +s.scaleMmPerUnit > 0 ? +s.scaleMmPerUnit : null;
    this._uid = s.uid; this._connUid = s.connUid; this._textUid = s.textUid || 1; this._dimensionUid = s.dimensionUid || 1;
    this._drawingSeq = (typeof s.drawingSeq === 'number' && Number.isFinite(s.drawingSeq)) ? s.drawingSeq : 0;
    this.drawingId = 'drawing-' + this._drawingSeq;
    this.selectedId = null; this.selectedIds = []; this.selectedConnId = null; this.selectedTextId = null; this.selectedTextIds = []; this.selectedPort = null; this.selectedDimensionId = null;
    if (oldSheetScale !== this.sheetScale) this.setZoom(this.view.zoom * oldSheetScale / this.sheetScale);
    this.render(); this.onChange(); this.onSelect();
  };
  Editor.prototype.undo = function () {
    if (!this._undo.length) return;
    this._redo.push(this._snapshot());
    this._restore(this._undo.pop());
  };
  Editor.prototype.redo = function () {
    if (!this._redo.length) return;
    this._undo.push(this._snapshot());
    this._restore(this._redo.pop());
  };

  /* ---------- serialisation ---------- */
  Editor.prototype.toJSON = function () {
    /* Deep copies: callers (save/export) must not alias live editor
     * state — pushing into the returned arrays previously grew the
     * drawing. (Undo uses _snapshot(), not toJSON, so this is safe.) */
    return { app: 'P-ID-Simplfied', version: 1, elements: deepCopyValue(this.elements), connections: deepCopyValue(this.connections),
      texts: deepCopyValue(this.texts), dimensions: deepCopyValue(this.dimensions || []),
      scaleMmPerUnit: this.scaleMmPerUnit || null, sheetScale: this.sheetScale || 50 };
  };
  Editor.prototype.loadJSON = function (data) {
    /* Build-then-swap (Sonnet F18): every collection is mapped into
     * locals first — with id counters seeded past the highest explicit
     * suffix in the file — and committed to `this` only when the whole
     * drawing built cleanly. A malformed entry (e.g. null) therefore
     * throws BEFORE any state (drawing, scale, undo, counters) moves.
     * Duplicate ids are renumbered deterministically; connections to
     * missing elements/ports are dropped with a status warning. */
    data = data || {};
    /* Non-array collections load as empty instead of throwing raw
     * TypeErrors from .map/.forEach on objects (CAN-06). */
    var srcElements = Array.isArray(data.elements) ? data.elements : [];
    var srcConnections = Array.isArray(data.connections) ? data.connections : [];
    var srcTexts = Array.isArray(data.texts) ? data.texts : [];
    var srcDimensions = Array.isArray(data.dimensions) ? data.dimensions : [];
    var warnings = [];
    function suffixOf(id, prefix) {
      var n = parseInt(String(id).replace(new RegExp('^' + prefix), ''), 10);
      return Number.isFinite(n) ? n : 0;
    }
    function scanMax(items, prefix) {
      var m = 0;
      (items || []).forEach(function (it) {
        if (it && typeof it === 'object') {
          if (typeof it.uid === 'string') m = Math.max(m, suffixOf(it.uid, prefix));
          if (typeof it.id === 'string') m = Math.max(m, suffixOf(it.id, prefix));
        }
      });
      return m;
    }
    var counters = {
      el: Math.max(this._uid || 1, scanMax(srcElements, 'el') + 1),
      c: Math.max(this._connUid || 1, scanMax(srcConnections, 'c') + 1),
      txt: Math.max(this._textUid || 1, scanMax(srcTexts, 'txt') + 1),
      dim: Math.max(this._dimensionUid || 1, scanMax(srcDimensions, 'dim') + 1)
    };
    var seenIds = { el: Object.create(null), c: Object.create(null), txt: Object.create(null), dim: Object.create(null) };
    function mintId(kind, preferred) {
      if (typeof preferred === 'string' && preferred) {
        if (!seenIds[kind][preferred]) { seenIds[kind][preferred] = true; return preferred; }
        warnings.push('duplicate ' + kind + ' id "' + preferred + '" renumbered');
      }
      var id;
      do { id = kind + (counters[kind]++); } while (seenIds[kind][id]);
      seenIds[kind][id] = true;
      return id;
    }
    var warnedUnknownSymbol = Object.create(null);
    var newElements = srcElements.map(function (e) {
      var sym = SYM.byId(e.symbolId);
      var uid = mintId('el', e.uid);
      if (!sym && !warnedUnknownSymbol[String(e.symbolId)]) {
        warnedUnknownSymbol[String(e.symbolId)] = true;
        warnings.push('unknown symbol "' + String(e.symbolId) + '" — element ' + uid + ' shown as placeholder');
      }
      var el = { uid: uid, symbolId: e.symbolId,
                 x: Number.isFinite(+e.x) ? +e.x : 0, y: Number.isFinite(+e.y) ? +e.y : 0,
                 rotation: snapRotation(e.rotation), tag: e.tag || '', label: e.label || (sym ? sym.name : ''),
                 labelOffsetX: Number.isFinite(+e.labelOffsetX) ? +e.labelOffsetX : 0,
                 labelOffsetY: Number.isFinite(+e.labelOffsetY) ? +e.labelOffsetY : 0,
                 w: sym ? sym.w : (Number.isFinite(+e.w) && +e.w > 0 ? +e.w : 80),
                 h: sym ? sym.h : (Number.isFinite(+e.h) && +e.h > 0 ? +e.h : 80) };
      if (Array.isArray(e.ports)) el.ports = e.ports.map(function (p) {
        var port = { id: String(p.id), x: Number.isFinite(+p.x) ? +p.x : 0, y: Number.isFinite(+p.y) ? +p.y : 0,
          dir: ['N', 'E', 'S', 'W'].indexOf(p.dir) >= 0 ? p.dir : 'E' };
        copyUnknownFields(p, port, { id: 1, x: 1, y: 1, dir: 1 });
        return port;
      });
      if (SYSTEM_MAP[e.system]) el.system = e.system;
      if (typeof e.engType === 'string' && e.engType) el.engType = e.engType;
      if (e.eng && typeof e.eng === 'object' && !Array.isArray(e.eng)) el.eng = deepCopyValue(e.eng);
      /* QA12: engineering payloads are sanitised on load with the
       * same acceptance rules valuesFor applies at read time —
       * unknown component types drop (symbol default stands),
       * out-of-range/non-finite numeric fields and invalid enum
       * fields (curveSource, condenserType) drop, depicted curve
       * points are replaced by their cleaned form. (Host/ECF
       * extension fields live at element level, untouched.) */
      var equipApi = global.PID_EQUIPMENT || null;
      if (equipApi && equipApi.valuesFor) {
        if (el.engType && equipApi.byId && !equipApi.byId(el.engType)) {
          warnings.push('element ' + uid + ': unknown component type "' + el.engType + '" dropped on load');
          delete el.engType;
        }
        if (el.eng) {
          var engRes = null;
          try { engRes = equipApi.valuesFor(el); } catch (err2) { engRes = null; }
          /* Only a RESOLVED type's known fields are policed; unknown
           * eng keys are host/extension data and survive verbatim
           * (deep-copied above), as do payloads on symbols with no
           * engineering type (inert at runtime). */
          if (engRes) {
            var engDropped = 0;
            Object.keys(el.eng).forEach(function (k) {
              var v = el.eng[k];
              if (!Object.prototype.hasOwnProperty.call(engRes.values, k)) return; /* extension key: keep */
              if (k === 'pumpCurvePoints') {
                if (engRes.values.pumpCurvePoints && engRes.values.pumpCurvePoints.length) {
                  el.eng[k] = engRes.values.pumpCurvePoints;
                  /* bot QA: points dropped by cleaning count as dropped fields (warning fires) */
                  if (Array.isArray(v) && engRes.values.pumpCurvePoints.length < v.length) engDropped += v.length - engRes.values.pumpCurvePoints.length;
                } else { delete el.eng[k]; engDropped++; }
                return;
              }
              if (k === 'curveSource' || k === 'condenserType' || k === 'curveLabel') {
                if (v === engRes.values[k]) return;
                if (k === 'curveLabel' && typeof v === 'string' && typeof engRes.values[k] === 'string') { el.eng[k] = engRes.values[k]; engDropped++; return; } /* altered by valuesFor (slice): not silent; bot R8: never persist a non-string cleaned label */
                delete el.eng[k]; engDropped++;
                return;
              }
              if (!(typeof v === 'number' && Number.isFinite(v) &&
                  (typeof equipApi.valueInRange !== 'function' || equipApi.valueInRange(k, v)))) { /* Bot QA L3: partial-quick stubs may lack valueInRange */
                delete el.eng[k]; engDropped++;
              }
            });
            if (engDropped) warnings.push('element ' + uid + ': ' + engDropped + ' invalid engineering field(s) dropped/altered on load');
          }
        }
      }
      copyUnknownFields(e, el, { uid: 1, symbolId: 1, x: 1, y: 1, rotation: 1, tag: 1, label: 1,
        labelOffsetX: 1, labelOffsetY: 1, w: 1, h: 1, ports: 1, system: 1, engType: 1, eng: 1 });
      return el;
    });
    var newTexts = srcTexts.map(function (item) {
      var text = { id: mintId('txt', item.id),
        x: Number.isFinite(+item.x) ? +item.x : 0, y: Number.isFinite(+item.y) ? +item.y : 0,
        text: String(item.text || ''), fontSize: Math.max(8, Math.min(96, Number.isFinite(+item.fontSize) ? +item.fontSize : 16)),
        color: /^#[0-9a-f]{6}$/i.test(item.color || '') ? item.color : THEME.ink };
      copyUnknownFields(item, text, { id: 1, x: 1, y: 1, text: 1, fontSize: 1, color: 1 });
      return text;
    });
    var newDimensions = srcDimensions.map(function (d) {
      var dimension = { id: mintId('dim', d.id),
        x1: Number.isFinite(+d.x1) ? +d.x1 : 0, y1: Number.isFinite(+d.y1) ? +d.y1 : 0,
        x2: Number.isFinite(+d.x2) ? +d.x2 : 0, y2: Number.isFinite(+d.y2) ? +d.y2 : 0,
        orientation: d.orientation === 'vertical' ? 'vertical' : (d.orientation === 'horizontal' ? 'horizontal' : null),
        offsetX: Number.isFinite(+d.offsetX) ? +d.offsetX : 0, offsetY: Number.isFinite(+d.offsetY) ? +d.offsetY : 0,
        valueMm: Number.isFinite(+d.valueMm) && +d.valueMm > 0 ? +d.valueMm : 0,
        valueOverride: d.valueOverride === false ? false : true };
      var anchor1 = sanitizeDimensionAnchor(d.anchor1), anchor2 = sanitizeDimensionAnchor(d.anchor2);
      if (anchor1) dimension.anchor1 = anchor1;
      if (anchor2) dimension.anchor2 = anchor2;
      copyUnknownFields(d, dimension, { id: 1, x1: 1, y1: 1, x2: 1, y2: 1, orientation: 1,
        offsetX: 1, offsetY: 1, valueMm: 1, valueOverride: 1, anchor1: 1, anchor2: 1 });
      return dimension;
    });
    var newConnections = srcConnections.map(function (c) {
      var conn = { id: mintId('c', c.id), fromEl: c.fromEl, fromPort: c.fromPort,
                   toEl: c.toEl || null, toPort: c.toPort || null };
      if (c.label) conn.label = String(c.label);
      var sizeDN = normalizeDN(c.sizeDN);
      if (sizeDN) conn.sizeDN = sizeDN;
      if (SYSTEM_MAP[c.system]) conn.system = c.system;
      if ([0, 25, 30, 45, 60, 75, 90].indexOf(+c.angle) >= 0) conn.angle = +c.angle;
      if (Number.isFinite(+c.routeOffset)) conn.routeOffset = +c.routeOffset;
      if (Number.isFinite(+c.routeShiftX)) conn.routeShiftX = +c.routeShiftX;
      if (Number.isFinite(+c.routeShiftY)) conn.routeShiftY = +c.routeShiftY;
      if (c.reversed) conn.reversed = true;
      if (['end', 'start', 'both', 'middle', 'none'].indexOf(c.arrowMode) >= 0) conn.arrowMode = c.arrowMode;
      if (c.toEl == null && Number.isFinite(+c.endX) && Number.isFinite(+c.endY)) {
        conn.endX = +c.endX; conn.endY = +c.endY;
      }
      copyUnknownFields(c, conn, { id: 1, fromEl: 1, fromPort: 1, toEl: 1, toPort: 1, label: 1,
        sizeDN: 1, system: 1, angle: 1, routeOffset: 1, routeShiftX: 1, routeShiftY: 1,
        reversed: 1, arrowMode: 1, endX: 1, endY: 1 });
      return conn;
    });
    /* Orphan connections (missing element or port) cannot be drawn or
     * selected but used to linger and pollute counts/sim inputs —
     * drop them with a warning instead (forward references within the
     * same file are fine: elements are already built above). */
    var elByUid = Object.create(null);
    newElements.forEach(function (el) { elByUid[el.uid] = el; });
    function portExists(el, portId) {
      if (!el || typeof portId !== 'string') return false;
      var ports = Array.isArray(el.ports) ? el.ports : (SYM.byId(el.symbolId) ? SYM.byId(el.symbolId).ports : []);
      return ports.some(function (p) { return p.id === portId; });
    }
    var keptConnections = [];
    /* Exact-duplicate connections (either direction) are dropped like
     * addConnection drops them: stacked identical pipes double-charge
     * lengths in sim (R12). */
    var seenConnKeys = Object.create(null);
    function connKey(c) {
      var a = JSON.stringify([c.fromEl, c.fromPort, c.toEl, c.toPort]);
      var b = JSON.stringify([c.toEl, c.toPort, c.fromEl, c.fromPort]);
      return a < b ? a : b;
    }
    newConnections.forEach(function (c) {
      var from = elByUid[c.fromEl];
      if (!from) { warnings.push('dropped connection ' + c.id + ' (source element missing)'); return; }
      if (c.toEl == null) {
        if (typeof c.fromPort !== 'string' || !portExists(from, c.fromPort)) {
          warnings.push('dropped connection ' + c.id + ' (floating end has no source port)');
        } else if (Number.isFinite(c.endX) && Number.isFinite(c.endY)) {
          var fkey = JSON.stringify([c.fromEl, c.fromPort, c.endX, c.endY]);
          if (seenConnKeys[fkey]) warnings.push('dropped duplicate connection ' + c.id);
          else { seenConnKeys[fkey] = true; keptConnections.push(c); }
        }
        else warnings.push('dropped connection ' + c.id + ' (floating end has no coordinates)');
        return;
      }
      var to = elByUid[c.toEl];
      if (!to) { warnings.push('dropped connection ' + c.id + ' (target element missing)'); return; }
      /* Stored port ids must exist on both elements. A connection
       * without port ids cannot be routed or drawn (_connectionPoints
       * returns null), so it is dropped as a zombie rather than kept
       * invisibly (CAN-06) — previously kept 'verbatim' for legacy
       * files, which made it undrawable and unsimulatable. */
      if (typeof c.fromPort !== 'string' || !portExists(from, c.fromPort) ||
          typeof c.toPort !== 'string' || !portExists(to, c.toPort)) {
        warnings.push('dropped connection ' + c.id + ' (port missing on an element)');
        return;
      }
      var key = connKey(c);
      if (seenConnKeys[key]) { warnings.push('dropped duplicate connection ' + c.id); return; }
      seenConnKeys[key] = true;
      keptConnections.push(c);
    });
    /* Commit: one undo checkpoint for the whole load, then swap. */
    this._pushUndo();
    this.sheetScale = [50, 100, 500, 1000].indexOf(+data.sheetScale) >= 0 ? +data.sheetScale : 50;
    this.scaleMmPerUnit = Number.isFinite(+data.scaleMmPerUnit) && +data.scaleMmPerUnit > 0 ? +data.scaleMmPerUnit : null;
    this.elements = newElements;
    this.texts = newTexts;
    this.dimensions = newDimensions;
    this.connections = keptConnections;
    this._uid = counters.el;
    this._newDrawingId();
    this._connUid = counters.c;
    this._textUid = counters.txt;
    this._dimensionUid = counters.dim;
    this.clearSelection(); this.fit();
    if (warnings.length && typeof this.onStatus === 'function') {
      this.onStatus('Load warnings: ' + warnings.slice(0, 3).join('; ') +
        (warnings.length > 3 ? ' (+' + (warnings.length - 3) + ' more)' : ''));
    }
  };

  /* ---------- rendering ---------- */
  Editor.prototype.addProbe = function (connId, t) {
    var id = 'p' + (this._probeUid++);
    this.probes.push({ id: id, connId: connId, t: t });
    this.render(); if (this.onProbesChanged) this.onProbesChanged();
    return id;
  };
  Editor.prototype.removeProbe = function (id) {
    this.probes = this.probes.filter(function (p) { return p.id !== id; });
    this.render(); if (this.onProbesChanged) this.onProbesChanged();
  };
  Editor.prototype._renderProbes = function () {
    var PR = global.PID_PROBES || (typeof require === 'function' ? require('./probes.js') : null);
    var g = this.probesG; if (!g || !PR) return;
    g.innerHTML = '';
    var self = this;
    this.probes.forEach(function (probe, idx) {
      var conn = self.getConnection(probe.connId);
      if (!conn) return;
      var pt = PR.pointAt(self.connectionPoints(conn), probe.t);
      if (!pt) return;
      var pg = document.createElementNS(SVGNS, 'g');
      pg.setAttribute('data-probe', probe.id);
      pg.setAttribute('class', 'pid-probe');
      var c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', pt.x); c.setAttribute('cy', pt.y); c.setAttribute('r', 6);
      c.setAttribute('fill', '#fff7e0'); c.setAttribute('stroke', '#b03a2e'); c.setAttribute('stroke-width', 2);
      pg.appendChild(c);
      var t = document.createElementNS(SVGNS, 'text');
      t.setAttribute('x', pt.x + 9); t.setAttribute('y', pt.y - 7); t.setAttribute('font-size', 12);
      t.setAttribute('fill', '#b03a2e'); t.textContent = 'P' + (idx + 1);
      pg.appendChild(t);
      g.appendChild(pg);
    });
  };
  Editor.prototype.render = function () {
    this._applyView();
    this._renderProbes();
    var self = this;
    // connections
    this.connsG.innerHTML = '';
    this.connections.forEach(function (c) {
      var a = self.getElement(c.fromEl);
      if (!a) return;
      var portA = self.portsFor(a).filter(function (p) { return p.id === c.fromPort; })[0];
      if (!portA) return;
      var wa = RT.portWorld(a, portA), end, pts;
      if (c.toEl) {
        var b = self.getElement(c.toEl);
        if (!b) return;
        var portB = self.portsFor(b).filter(function (p) { return p.id === c.toPort; })[0];
        if (!portB) return;
        end = RT.portWorld(b, portB);
        var hasRouteOverride = c.angle != null || c.routeOffset != null || c.routeShiftX != null || c.routeShiftY != null;
        pts = hasRouteOverride ? RT.routePointsAtAngle(wa, end, wa.dir, end.dir, c.angle == null ? 90 : c.angle, c.routeOffset, c.routeShiftX, c.routeShiftY) : RT.routePoints(wa, end, wa.dir, end.dir);
      } else {
        end = { x: c.endX, y: c.endY };
        var hasRouteOverride = c.angle != null || c.routeOffset != null || c.routeShiftX != null || c.routeShiftY != null;
        pts = hasRouteOverride ? RT.routePointsAtAngle(wa, end, wa.dir, 'W', c.angle == null ? 90 : c.angle, c.routeOffset, c.routeShiftX, c.routeShiftY) : RT.routePoints(wa, end, wa.dir, 'W');
      }
      var path = document.createElementNS(SVGNS, 'path');
      path.setAttribute('d', RT.pointsToPath(pts));
      path.setAttribute('fill', 'none');
      var connColor = systemColor(self.connectionSystem(c));
      var dimensionHover = self._dimensionPlacement && self._dimensionPlacement.stage < 2 && self._dimensionHoverConnId === c.id;
      path.setAttribute('stroke', self.selectedConnId === c.id || dimensionHover ? THEME.orange : connColor);
      path.setAttribute('stroke-width', self.selectedConnId === c.id || dimensionHover ? '3' : '2');
      path.setAttribute('data-conn', c.id);
      path.setAttribute('pointer-events', 'stroke');
      if (self.simFlow) {
        path.setAttribute('class', 'pid-sim-flow');
        path.setAttribute('stroke-dasharray', '12 10');
        var simV = self.simVelocities[c.id];
        path.setAttribute('data-sim-velocity', simV == null ? '0' : String(simV));
      }
      var markerId = self.flowArrows ? self._arrowMarker(connColor) : null;
      var arrowMode = c.arrowMode || 'end';
      var atStart = arrowMode === 'start' || arrowMode === 'both';
      var atEnd = arrowMode === 'end' || arrowMode === 'both';
      if (c.reversed) { var swapArrow = atStart; atStart = atEnd; atEnd = swapArrow; }
      if (self.flowArrows && markerId && arrowMode !== 'none' && arrowMode !== 'middle') {
        if (atStart) path.setAttribute('marker-start', 'url(#' + markerId + ')');
        if (atEnd) path.setAttribute('marker-end', 'url(#' + markerId + ')');
      }
      path.style.cursor = 'grab';
      self.connsG.appendChild(path);
      if (self.flowArrows && markerId && arrowMode === 'middle' && pts.length > 1) {
        var lengths = [], totalLength = 0;
        for (var pi = 1; pi < pts.length; pi++) {
          var segLength = Math.hypot(pts[pi].x - pts[pi - 1].x, pts[pi].y - pts[pi - 1].y);
          lengths.push(segLength); totalLength += segLength;
        }
        var halfLength = totalLength / 2, segIndex = 0;
        while (segIndex < lengths.length - 1 && halfLength > lengths[segIndex]) { halfLength -= lengths[segIndex]; segIndex++; }
        var p0 = pts[segIndex], p1 = pts[segIndex + 1], seg = lengths[segIndex] || 1;
        var ratio = halfLength / seg, mx = p0.x + (p1.x - p0.x) * ratio, my = p0.y + (p1.y - p0.y) * ratio;
        var dx = (p1.x - p0.x) / seg, dy = (p1.y - p0.y) / seg;
        var middleArrow = document.createElementNS(SVGNS, 'path');
        middleArrow.setAttribute('d', c.reversed ? 'M' + (mx + dx * 8) + ' ' + (my + dy * 8) + ' L' + (mx - dx * 8) + ' ' + (my - dy * 8) : 'M' + (mx - dx * 8) + ' ' + (my - dy * 8) + ' L' + (mx + dx * 8) + ' ' + (my + dy * 8));
        middleArrow.setAttribute('fill', 'none'); middleArrow.setAttribute('stroke', 'none');
        middleArrow.setAttribute('marker-end', 'url(#' + markerId + ')'); middleArrow.setAttribute('pointer-events', 'none');
        self.connsG.appendChild(middleArrow);
      }
      // fat invisible hit-area
      var hit = document.createElementNS(SVGNS, 'path');
      hit.setAttribute('d', RT.pointsToPath(pts));
      hit.setAttribute('fill', 'none'); hit.setAttribute('stroke', '#000'); hit.setAttribute('stroke-opacity', '0.001');
      hit.setAttribute('stroke-width', self._dimensionPlacement && self._dimensionPlacement.stage < 2 ? '24' : '16');
      hit.setAttribute('pointer-events', 'stroke');
      hit.setAttribute('data-conn', c.id); hit.style.cursor = 'grab';
      self.connsG.appendChild(hit);
      var pipeText = [c.sizeDN, c.label].filter(Boolean).join(' · ');
      if (pipeText) {
        var mid = polylineMidpoint(pts);
        var label = document.createElementNS(SVGNS, 'text');
        label.setAttribute('x', mid.x); label.setAttribute('y', mid.y - 5);
        label.setAttribute('text-anchor', 'middle'); label.setAttribute('font-size', '11');
        label.setAttribute('font-family', THEME.fontDiagram); label.setAttribute('fill', THEME.ink);
        label.setAttribute('stroke', THEME.paper); label.setAttribute('stroke-width', '3'); label.setAttribute('paint-order', 'stroke');
        label.setAttribute('pointer-events', 'none'); label.textContent = pipeText;
        self.connsG.appendChild(label);
      }
      if (!c.toEl) {
        var handle = document.createElementNS(SVGNS, 'circle');
        handle.setAttribute('cx', end.x); handle.setAttribute('cy', end.y); handle.setAttribute('r', '6');
        handle.setAttribute('fill', THEME.paper); handle.setAttribute('stroke', THEME.orange); handle.setAttribute('stroke-width', '2');
        handle.setAttribute('data-freeconn', c.id); handle.setAttribute('class', 'pid-free-end');
        handle.setAttribute('aria-label', 'Drag to connect pipe end'); handle.style.cursor = 'grab';
        self.connsG.appendChild(handle);
      }
    });
    // elements
    this.elsG.innerHTML = '';
    this.elements.forEach(function (el) {
      var sym = SYM.byId(el.symbolId);
      if (!sym) {
        /* Unknown symbol (file from another library version): draw a
         * labelled placeholder so the element stays visible and
         * selectable instead of silently vanishing. */
        var pg = document.createElementNS(SVGNS, 'g');
        pg.setAttribute('transform', 'translate(' + el.x + ' ' + el.y + ') rotate(' + (el.rotation || 0) + ' ' + ((el.w || 80) / 2) + ' ' + ((el.h || 80) / 2) + ')');
        pg.setAttribute('data-uid', el.uid);
        pg.setAttribute('class', 'pid-element pid-unknown-symbol' + (self.selectedIds.indexOf(el.uid) >= 0 ? ' selected' : ''));
        pg.style.cursor = 'move';
        var pbox = document.createElementNS(SVGNS, 'rect');
        pbox.setAttribute('x', 0); pbox.setAttribute('y', 0);
        pbox.setAttribute('width', el.w || 80); pbox.setAttribute('height', el.h || 80);
        pbox.setAttribute('fill', 'none'); pbox.setAttribute('stroke', THEME.orange);
        pbox.setAttribute('stroke-dasharray', '6 4'); pbox.setAttribute('stroke-width', '1.5');
        pg.appendChild(pbox);
        var pcap = document.createElementNS(SVGNS, 'text');
        pcap.setAttribute('x', (el.w || 80) / 2); pcap.setAttribute('y', (el.h || 80) / 2 + 4);
        pcap.setAttribute('text-anchor', 'middle'); pcap.setAttribute('fill', THEME.ink);
        pcap.setAttribute('font-size', '14');
        pcap.textContent = '?';
        pg.appendChild(pcap);
        self.elsG.appendChild(pg);
        return;
      }
      var g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('transform', 'translate(' + el.x + ' ' + el.y + ') rotate(' + (el.rotation || 0) + ' ' + (el.w / 2) + ' ' + (el.h / 2) + ')');
      g.setAttribute('data-uid', el.uid);
      g.setAttribute('class', 'pid-element' + (self.selectedIds.indexOf(el.uid) >= 0 ? ' selected' : ''));
      g.style.cursor = 'move';
      var inner = document.createElementNS(SVGNS, 'g');
      var elementColor = el.system ? systemColor(el.system) : THEME.ink;
      var symbolMarkup = colorizeMarkup(sym.svg, elementColor, THEME.paper, 'url(#pid-theme-solid-gradient)');
      if (sym.scopeSvgIds) {
        // Imported libraries can define SVG ids (for example clip paths). Scope
        // them per placed element so duplicates cannot cross-reference each other.
        symbolMarkup = scopeSvgMarkupIds(symbolMarkup, el.uid + '-');
      }
      inner.innerHTML = symbolMarkup;
      g.appendChild(inner);
      // selection box
      if (self.selectedIds.indexOf(el.uid) >= 0) {
        var rect = document.createElementNS(SVGNS, 'rect');
        rect.setAttribute('x', -4); rect.setAttribute('y', -4);
        rect.setAttribute('width', el.w + 8); rect.setAttribute('height', el.h + 8);
        rect.setAttribute('fill', 'none'); rect.setAttribute('stroke', THEME.orange);
        rect.setAttribute('stroke-width', '1.5'); rect.setAttribute('stroke-dasharray', '5 3');
        rect.setAttribute('pointer-events', 'none');
        g.appendChild(rect);
      }
      // Ports get a larger invisible hit target so a near-miss on the symbol body
      // still selects the exact connector instead of moving the whole element.
      self.portsFor(el).forEach(function (port) {
        var hit = document.createElementNS(SVGNS, 'circle');
        hit.setAttribute('cx', port.x); hit.setAttribute('cy', port.y); hit.setAttribute('r', 11);
        hit.setAttribute('fill', 'transparent'); hit.setAttribute('stroke', 'transparent');
        hit.setAttribute('pointer-events', 'all');
        hit.setAttribute('data-port', port.id); hit.setAttribute('data-uid', el.uid);
        hit.setAttribute('aria-label', 'Connect at ' + port.id + ' port');
        hit.style.cursor = self.portEditMode ? 'move' : 'crosshair'; hit.classList.add('pid-port-hit');
        g.appendChild(hit);

        var c = document.createElementNS(SVGNS, 'circle');
        c.setAttribute('cx', port.x); c.setAttribute('cy', port.y); c.setAttribute('r', 5);
        var portSelected = self.selectedPort && self.selectedPort.el === el.uid && self.selectedPort.port === port.id;
        c.setAttribute('fill', portSelected ? THEME.orange : (self._pendingPort && self._pendingPort.el === el.uid && self._pendingPort.port === port.id ? THEME.gold : THEME.paper));
        c.setAttribute('stroke', THEME.orange); c.setAttribute('stroke-width', '2');
        c.setAttribute('pointer-events', 'none');
        c.style.cursor = 'crosshair'; c.style.display = self.showPortMarkers ? '' : 'none'; c.classList.add('pid-port');
        g.appendChild(c);
      });
      self.elsG.appendChild(g);
      // tag / label under symbol (not rotated with it for readability)
      if (el.tag || el.label) {
        var t = document.createElementNS(SVGNS, 'text');
        t.setAttribute('x', el.x + el.w / 2 + (el.labelOffsetX || 0)); t.setAttribute('y', el.y + el.h + 16 + (el.labelOffsetY || 0));
        t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '11');
        t.setAttribute('font-family', THEME.fontDiagram); t.setAttribute('fill', el.system ? systemColor(el.system) : THEME.ink);
        t.setAttribute('stroke', THEME.paper); t.setAttribute('stroke-width', '3'); t.setAttribute('paint-order', 'stroke');
        t.setAttribute('pointer-events', 'all'); t.setAttribute('data-component-label', el.uid); t.style.cursor = 'move';
        t.textContent = (el.tag ? el.tag + '  ' : '') + (el.label || '');
        self.elsG.appendChild(t);
      }
    });
    this.texts.forEach(function (item) {
      var size = item.fontSize || 16;
      var width = Math.max(size, String(item.text || '').length * size * 0.62);
      if (self.selectedTextIds.indexOf(item.id) >= 0) {
        var box = document.createElementNS(SVGNS, 'rect');
        box.setAttribute('x', item.x - 3); box.setAttribute('y', item.y - size - 2);
        box.setAttribute('width', width + 6); box.setAttribute('height', size + 5);
        box.setAttribute('fill', 'none'); box.setAttribute('stroke', THEME.orange);
        box.setAttribute('stroke-width', '1.25'); box.setAttribute('stroke-dasharray', '4 3');
        box.setAttribute('pointer-events', 'none'); self.elsG.appendChild(box);
      }
      var node = document.createElementNS(SVGNS, 'text');
      node.setAttribute('x', item.x); node.setAttribute('y', item.y);
      node.setAttribute('font-size', size); node.setAttribute('font-family', THEME.fontDiagram);
      node.setAttribute('fill', item.system ? systemColor(item.system) : (item.color || THEME.ink));
      node.setAttribute('data-text-id', item.id); node.style.cursor = 'move';
      node.textContent = item.text || '';
      self.elsG.appendChild(node);
    });
    this.dimsG.innerHTML = '';
    this.dimensions.forEach(function (dimension) {
      var a = self._resolveDimensionPoint(dimension, 1), b = self._resolveDimensionPoint(dimension, 2);
      var linePoints = self._dimensionLinePoints(dimension, a, b), da = linePoints.a, db = linePoints.b;
      var dx = db.x - da.x, dy = db.y - da.y, length = Math.hypot(dx, dy);
      if (length < 0.1) return;
      var ux = dx / length, uy = dy / length, nx = -uy, ny = ux;
      var color = self.selectedDimensionId === dimension.id ? THEME.orange : THEME.ink;
      var group = document.createElementNS(SVGNS, 'g');
      group.setAttribute('data-dim-id', dimension.id); group.setAttribute('class', 'pid-dimension');
      group.style.cursor = 'pointer';
      var linePath = document.createElementNS(SVGNS, 'path');
      linePath.setAttribute('d', 'M' + a.x + ' ' + a.y + ' L' + da.x + ' ' + da.y + ' M' + b.x + ' ' + b.y + ' L' + db.x + ' ' + db.y + ' M' + da.x + ' ' + da.y + ' L' + db.x + ' ' + db.y);
      linePath.setAttribute('fill', 'none'); linePath.setAttribute('stroke', color); linePath.setAttribute('stroke-width', '1.25');
      linePath.setAttribute('pointer-events', 'none'); group.appendChild(linePath);
      var arrows = document.createElementNS(SVGNS, 'path');
      var arrowSize = 7, arrowWidth = 3;
      var startBase = { x: da.x + ux * arrowSize, y: da.y + uy * arrowSize };
      var endBase = { x: db.x - ux * arrowSize, y: db.y - uy * arrowSize };
      arrows.setAttribute('d', 'M' + da.x + ' ' + da.y + ' L' + (startBase.x + nx * arrowWidth) + ' ' + (startBase.y + ny * arrowWidth) + ' L' + (startBase.x - nx * arrowWidth) + ' ' + (startBase.y - ny * arrowWidth) + ' Z ' +
        'M' + db.x + ' ' + db.y + ' L' + (endBase.x + nx * arrowWidth) + ' ' + (endBase.y + ny * arrowWidth) + ' L' + (endBase.x - nx * arrowWidth) + ' ' + (endBase.y - ny * arrowWidth) + ' Z');
      arrows.setAttribute('fill', color); arrows.setAttribute('stroke', color); arrows.setAttribute('pointer-events', 'none'); group.appendChild(arrows);
      var label = document.createElementNS(SVGNS, 'text');
      label.setAttribute('x', (da.x + db.x) / 2 + nx * 5); label.setAttribute('y', (da.y + db.y) / 2 + ny * 5);
      label.setAttribute('text-anchor', 'middle'); label.setAttribute('font-size', '12'); label.setAttribute('font-family', THEME.fontDiagram);
      label.setAttribute('fill', color); label.setAttribute('stroke', THEME.paper); label.setAttribute('stroke-width', '4'); label.setAttribute('paint-order', 'stroke');
      label.setAttribute('data-dim-value-id', dimension.id); label.setAttribute('pointer-events', 'all');
      label.style.cursor = 'text'; label.textContent = String(self._dimensionValueMm(dimension)) + ' mm'; group.appendChild(label);
      var hit = document.createElementNS(SVGNS, 'path');
      hit.setAttribute('d', 'M' + da.x + ' ' + da.y + ' L' + db.x + ' ' + db.y);
      hit.setAttribute('fill', 'none'); hit.setAttribute('stroke', '#000'); hit.setAttribute('stroke-opacity', '0.001');
      hit.setAttribute('stroke-width', '14'); hit.setAttribute('pointer-events', 'stroke'); group.appendChild(hit);
      self.dimsG.appendChild(group);
    });
  };

  /* ---------- pointer interaction ---------- */
  Editor.prototype._dimensionClick = function (world, connectionId) {
    var placement = this._dimensionPlacement;
    if (!placement) return;
    var nearbyConnection = !connectionId && this._nearestDimensionConnection(world, 18);
    connectionId = connectionId || (nearbyConnection && nearbyConnection.id);
    if (placement.stage === 0) {
      placement.first = this._dimensionAnchorAt(world, connectionId); placement.stage = 1;
      this.onStatus('Dimension: choose the second point. Hover a pipe to highlight it, then click it or another point.');
      return;
    }

    var a = placement.first, b = this._dimensionAnchorAt(world, connectionId);
    var dx = b.x - a.x, dy = b.y - a.y;
    if (Math.hypot(dx, dy) < 1) {
      this.onStatus('Choose a different second point for the dimension.'); return;
    }
    var orientation = Math.abs(dx) >= Math.abs(dy) ? 'horizontal' : 'vertical';
    var span = orientation === 'horizontal' ? Math.abs(dx) : Math.abs(dy);
    if (span < 1) { this.onStatus('Choose points with measurable horizontal or vertical separation.'); return; }
    var hasScale = Number.isFinite(+this.scaleMmPerUnit) && +this.scaleMmPerUnit > 0;
    var suggestedValue = hasScale ? Math.round(span * this.scaleMmPerUnit * 100) / 100 : null;
    var promptText = hasScale
      ? 'Dimension value in millimetres (mm). Drawing scale stays unchanged:'
      : 'Set drawing scale: enter the real distance between these points in millimetres (mm):';
    var entered = global.prompt ? global.prompt(promptText, hasScale ? String(suggestedValue) : '') : null;
    if (entered == null) {
      this._dimensionPlacement = null; this._dimensionHoverConnId = null; this.render(); this.onStatus('Dimension cancelled.'); return;
    }
    var rawValue = String(entered).trim().replace(/,/g, ''), value = +rawValue;
    if (!/^\d+(?:\.\d+)?$/.test(rawValue) || !Number.isFinite(value) || value <= 0) {
      this.onStatus('Enter a positive dimension value in millimetres.');
      this._dimensionPlacement = null; this._dimensionHoverConnId = null; this.render(); return;
    }

    var calibrationScale = hasScale ? null : value / span;
    var valueOverride = hasScale && Math.abs(value - suggestedValue) > Math.max(0.01, suggestedValue * 1e-6);
    var offset = -24;
    this._dimensionPlacement = null;
    this._dimensionHoverConnId = null;
    this.addDimension(a, b, orientation === 'vertical' ? offset : 0, orientation === 'horizontal' ? offset : 0,
      value, orientation, valueOverride, calibrationScale);
    if (!hasScale) this.onStatus('Drawing scale set globally to ' + Math.round(calibrationScale * 10000) / 10000 + ' mm per canvas unit. Later dimensions use this scale; double-click a value to override it.');
    else this.onStatus('Dimension added using the drawing scale. Double-click its value to edit it.');
  };

  Editor.prototype._routeDragInfo = function (conn, pathData, worldPoint) {
    var points = parsePathPoints(pathData), best = null;
    if (points.length < 2) return null;
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i], b = points[i + 1], dx = b.x - a.x, dy = b.y - a.y;
      var lengthSq = dx * dx + dy * dy;
      if (lengthSq < 1) continue;
      var horizontal = Math.abs(dx) >= Math.abs(dy);
      var t = Math.max(0, Math.min(1, ((worldPoint.x - a.x) * dx + (worldPoint.y - a.y) * dy) / lengthSq));
      var px = a.x + t * dx, py = a.y + t * dy;
      var distance = Math.hypot(worldPoint.x - px, worldPoint.y - py);
      if (!best || distance < best.distance) best = { horizontal: horizontal, coord: horizontal ? (a.y + b.y) / 2 : (a.x + b.x) / 2, distance: distance };
    }
    if (!best) return null;
    var from = this.getElement(conn.fromEl);
    var fromPort = from && this.portsFor(from).filter(function (p) { return p.id === conn.fromPort; })[0];
    if (!fromPort) return null;
    var start = RT.portWorld(from, fromPort), end, endDir = 'W';
    if (conn.toEl) {
      var to = this.getElement(conn.toEl);
      var toPort = to && this.portsFor(to).filter(function (p) { return p.id === conn.toPort; })[0];
      if (!toPort) return null;
      end = RT.portWorld(to, toPort); endDir = end.dir;
    } else end = { x: conn.endX, y: conn.endY };

    /* Custom-angle routes (inspector 25/30/45/60/75): segment drag moves
     * the lane offset along the lane normal and PRESERVES the angle —
     * it must never snap to 0/90 (CAN-04). */
    if (conn.angle != null && +conn.angle !== 0 && +conn.angle !== 90) {
      var radC = (+conn.angle) * Math.PI / 180;
      return { angle: +conn.angle, axis: null,
        normal: { x: -Math.sin(radC), y: Math.cos(radC) },
        offset: Number.isFinite(+conn.routeOffset) ? +conn.routeOffset : 0 };
    }

    var angle = best.horizontal ? 0 : 90;
    var base = RT.routePointsAtAngle(start, end, start.dir, endDir, angle, 0, 0, 0);
    var laneCoord = null, laneLength = -1;
    for (var j = 1; j < base.length - 2; j++) {
      var p0 = base[j], p1 = base[j + 1];
      var segmentLength = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      var laneMatches = best.horizontal ? Math.abs(p1.y - p0.y) < 0.5 : Math.abs(p1.x - p0.x) < 0.5;
      if (laneMatches && segmentLength > laneLength) {
        laneLength = segmentLength;
        laneCoord = best.horizontal ? (p0.y + p1.y) / 2 : (p0.x + p1.x) / 2;
      }
    }
    if (laneCoord == null) laneCoord = best.coord;
    return { angle: angle, axis: best.horizontal ? 'y' : 'x',
      offset: best.horizontal ? best.coord - laneCoord : laneCoord - best.coord };
  };

  Editor.prototype._onDown = function (e) {
    if (e.pointerId != null && this.svg.setPointerCapture) {
      try { this.svg.setPointerCapture(e.pointerId); } catch (ignore) { /* capture is optional */ }
    }
    if (e.button === 1) {
      e.preventDefault();
      this._drag = { type: 'pan', startClient: { x: e.clientX, y: e.clientY }, viewX: this.view.x, viewY: this.view.y };
      return;
    }
    if (e.button === 2) {
      e.preventDefault();
      var rightStart = this._toWorld(e);
      this.tempG.innerHTML = '';
      this._drag = { type: 'marquee', button: 2, start: rightStart, current: rightStart };
      return;
    }
    if (e.button !== 0) return;
    var freeConnEl = e.target.closest ? e.target.closest('[data-freeconn]') : null;
    var portEl = e.target.closest ? e.target.closest('[data-port]') : null;
    var connEl = e.target.closest ? e.target.closest('[data-conn]') : null;
    var dimEl = e.target.closest ? e.target.closest('[data-dim-id]') : null;
    var dimValueEl = e.target.closest ? e.target.closest('[data-dim-value-id]') : null;
    this._dimensionValueClickId = dimValueEl ? dimValueEl.getAttribute('data-dim-value-id') : null;
    var componentLabelEl = e.target.closest ? e.target.closest('[data-component-label]') : null;
    var textEl = e.target.closest ? e.target.closest('[data-text-id]') : null;
    var elG = e.target.closest ? e.target.closest('[data-uid]') : null;
    var w = this._toWorld(e);

    if (this._dimensionPlacement) {
      this._dimensionValueClickId = null;
      e.preventDefault(); this._dimensionClick(w, connEl && connEl.getAttribute('data-conn')); return;
    }
    if (this._probePlacement) {
      e.preventDefault();
      var PRp = global.PID_PROBES || (typeof require === 'function' ? require('./probes.js') : null);
      var probeHit = e.target.closest ? e.target.closest('[data-probe]') : null;
      if (probeHit) { this.removeProbe(probeHit.getAttribute('data-probe')); this.onStatus('Probe removed.'); return; }
      if (!connEl) { this.onStatus('Probe tool: click a pipe connection to attach a probe (click a probe to remove it, Escape to finish).'); return; }
      var probeConn = this.getConnection(connEl.getAttribute('data-conn'));
      var near = probeConn && PRp ? PRp.nearest(this.connectionPoints(probeConn), w) : null;
      if (near) { this.addProbe(probeConn.id, near.t); this.onStatus('Probe attached. Turn on Live sim to read it. Click more pipes, or Escape to finish.'); }
      return;
    }
    if (this._dnPlacement) {
      e.preventDefault();
      if (!connEl) { this.onStatus('DN size tool: click a pipe connection to assign its nominal size.'); return; }
      var sizeConnection = this.connections.filter(function (item) { return item.id === connEl.getAttribute('data-conn'); })[0];
      if (sizeConnection) {
        var enteredDN = global.prompt ? global.prompt('Nominal pipe size (DN), e.g. DN50:', sizeConnection.sizeDN || 'DN50') : null;
        if (enteredDN != null) {
          var normalized = normalizeDN(enteredDN);
          if (normalized === null || !normalized) {
            if (global.alert) global.alert('Enter a positive whole-number DN size, such as DN50.');
          } else this.updateConnection(sizeConnection.id, { sizeDN: normalized });
        }
      }
      this._dnPlacement = false; this.onStatus('DN size tag tool finished.'); return;
    }
    if (dimEl) {
      var dimensionId = dimEl.getAttribute('data-dim-id'), dimension = this.getDimension(dimensionId);
      if (dimension) {
        var dimensionBefore = this._snapshot();
        var dimensionA = this._resolveDimensionPoint(dimension, 1), dimensionB = this._resolveDimensionPoint(dimension, 2);
        var dimensionOrientation = dimension.orientation || (Math.abs(dimensionB.x - dimensionA.x) >= Math.abs(dimensionB.y - dimensionA.y) ? 'horizontal' : 'vertical');
        this.selectDimension(dimensionId);
        this._drag = { type: 'dimension-move', id: dimensionId, start: w,
          origOffsetX: dimension.offsetX || 0, origOffsetY: dimension.offsetY || 0,
          orientation: dimensionOrientation, before: dimensionBefore, moved: false };
      }
      return;
    }
    if (componentLabelEl && !this.portEditMode && !this._placement && !this._textPlacement && !this._wireDraw && !this._pendingPort) {
      var labelUid = componentLabelEl.getAttribute('data-component-label'), labelOwner = this.getElement(labelUid);
      if (labelOwner) {
        e.preventDefault();
        var labelBefore = this._snapshot();
        this.select(labelUid);
        this._drag = { type: 'component-label-move', uid: labelUid, start: w,
          origOffsetX: labelOwner.labelOffsetX || 0, origOffsetY: labelOwner.labelOffsetY || 0,
          before: labelBefore, moved: false };
      }
      return;
    }

    // click-to-place mode
    if (this._placement) {
      var sym = SYM.byId(this._placement);
      this.addElement(sym.id, w.x - sym.w / 2, w.y - sym.h / 2);
      if (!e.shiftKey) this._placement = null;
      return;
    }
    if (this._textPlacement) {
      this.addText(w.x, w.y);
      this._textPlacement = false;
      this.onStatus('Text added. Edit its contents in the inspector.');
      return;
    }
    if (textEl) {
      var textId = textEl.getAttribute('data-text-id'), textItem = this.getText(textId);
      if (textItem) {
        var textBefore = this._snapshot();
        if (this.selectedIds.length + this.selectedTextIds.length > 1 && this.selectedTextIds.indexOf(textId) >= 0) {
          var textOriginals = this.selectedTextIds.map(function (id) { var selectedText = this.getText(id); return selectedText && { id: id, x: selectedText.x, y: selectedText.y }; }, this).filter(Boolean);
          var elementOriginals = this.selectedIds.map(function (uid) { var selected = this.getElement(uid); return selected && { uid: uid, x: selected.x, y: selected.y }; }, this).filter(Boolean);
          this._drag = { type: 'move-many', uids: this.selectedIds.slice(), textIds: this.selectedTextIds.slice(), originals: elementOriginals, textOriginals: textOriginals, start: w, before: textBefore, moved: false };
        } else {
          this.selectText(textId);
          this._drag = { type: 'text-move', id: textId, start: w, origX: textItem.x, origY: textItem.y, before: textBefore, moved: false };
        }
        return;
      }
    }
    // Connector editing is per-symbol-instance; source-library ports remain unchanged.
    if (this.portEditMode && elG) {
      var owner = this.getElement(elG.getAttribute('data-uid'));
      if (owner) {
        if (this.addPortMode) {
          var local = RT.rotatePoint(w.x - owner.x, w.y - owner.y, owner.w, owner.h, (360 - (owner.rotation || 0)) % 360);
          this.addPort(owner.uid, local.x, local.y);
          this.addPortMode = false;
          this.onSelect();
          this.onStatus('Connector added. Drag a connector to move it, or select one in the inspector to change its direction or delete it.');
          return;
        }
        if (portEl && portEl.getAttribute('data-uid') === owner.uid) {
          var portId = portEl.getAttribute('data-port'), beforePorts = this._snapshot();
          this.selectPort(owner.uid, portId);
          this._drag = { type: 'port-move', uid: owner.uid, port: portId, before: beforePorts, start: w, moved: false };
          return;
        }
        this.select(owner.uid);
        return;
      }
    }
    // Drag a floating endpoint to reposition it or snap it onto a port.
    if (freeConnEl) {
      var cid = freeConnEl.getAttribute('data-freeconn');
      var floating = this.connections.filter(function (c) { return c.id === cid; })[0];
      if (!floating) return;
      var before = this._snapshot();
      this.selectConn(cid);
      this._drag = { type: 'freeconn', id: cid, fromEl: floating.fromEl, fromPort: floating.fromPort,
                     start: w, origX: floating.endX, origY: floating.endY, before: before, moved: false };
      return;
    }
    // A double-clicked port starts a line that can end on empty sheet or another port.
    if (this._wireDraw) {
      if (portEl) {
        var targetUid = portEl.getAttribute('data-uid'), targetPid = portEl.getAttribute('data-port');
        if (this._wireDraw.el !== targetUid || this._wireDraw.port !== targetPid) {
          this.addConnection(this._wireDraw.el, this._wireDraw.port, targetUid, targetPid);
        }
        this._wireDraw = null; this._pendingPort = null; this.tempG.innerHTML = '';
        this.render(); this.onStatus('Connection completed.');
        return;
      }
      this._drag = { type: 'wire-draw', fromEl: this._wireDraw.el, fromPort: this._wireDraw.port, start: w };
      this._drawTempConn(w);
      return;
    }
    // port: start / complete a regular connection
    if (portEl) {
      var uid = portEl.getAttribute('data-uid'), pid = portEl.getAttribute('data-port');
      if (this._pendingPort) {
        if (this._pendingPort.el === uid && this._pendingPort.port === pid) {
          // Let the browser deliver dblclick before redrawing (which would detach its target).
          var self = this, samePort = { el: uid, port: pid };
          setTimeout(function () {
            if (!self._wireDraw && self._pendingPort && self._pendingPort.el === samePort.el && self._pendingPort.port === samePort.port) {
              self._pendingPort = null; self.render();
            }
          }, 300);
          return;
        }
        this.addConnection(this._pendingPort.el, this._pendingPort.port, uid, pid);
        this._pendingPort = null; this.render();
        return;
      }
      this._pendingPort = { el: uid, port: pid };
      this._drag = { type: 'conn', fromEl: uid, fromPort: pid, start: w };
      this.render();
      return;
    }
    if (connEl) {
      e.preventDefault();
      var connectionId = connEl.getAttribute('data-conn');
      var connectionModel = this.connections.filter(function (item) { return item.id === connectionId; })[0];
      if (!connectionModel) return;
      var connectionBefore = this._snapshot();
      var routeDrag = this._routeDragInfo(connectionModel, connEl.getAttribute('d'), w) || (function () {
        var fa = connectionModel.angle != null ? +connectionModel.angle : 90;
        var fr = fa * Math.PI / 180, fCustom = fa !== 0 && fa !== 90;
        return { angle: fa, axis: fa === 0 ? 'y' : 'x',
          normal: fCustom ? { x: -Math.sin(fr), y: Math.cos(fr) } : null,
          offset: connectionModel.routeOffset || 0 };
      })();
      this.selectConn(connectionId);
      this._drag = { type: 'conn-move', id: connectionId, start: w, before: connectionBefore,
        angle: routeDrag.angle, axis: routeDrag.axis, normal: routeDrag.normal || null,
        startOffset: routeDrag.offset, moved: false };
      e.preventDefault();
      return;
    }
    if (elG) {
      var el = this.getElement(elG.getAttribute('data-uid'));
      if (el) {
        e.preventDefault();
        if (this.selectedIds.length + this.selectedTextIds.length > 1 && this.selectedIds.indexOf(el.uid) >= 0) {
          var originals = this.selectedIds.map(function (uid) { var selected = this.getElement(uid); return selected && { uid: uid, x: selected.x, y: selected.y }; }, this).filter(Boolean);
          var textOriginals = this.selectedTextIds.map(function (id) { var selectedText = this.getText(id); return selectedText && { id: id, x: selectedText.x, y: selectedText.y }; }, this).filter(Boolean);
          this._drag = { type: 'move-many', uids: this.selectedIds.slice(), textIds: this.selectedTextIds.slice(), originals: originals, textOriginals: textOriginals, start: w, before: this._snapshot(), moved: false };
        } else {
          var beforeMove = this._snapshot();
          this.selectedId = el.uid; this.selectedIds = [el.uid]; this.selectedConnId = null; this.selectedPort = null; this.selectedDimensionId = null;
          this.selectedTextId = null; this.selectedTextIds = [];
          this._drag = { type: 'move', uid: el.uid, start: w, origX: el.x, origY: el.y, before: beforeMove, moved: false };
          this.render(); this.onSelect();
        }
        return;
      }
    }
    // Left-drag on blank sheet box-selects; middle mouse is reserved for panning.
    this._drag = { type: 'marquee', button: 0, start: w, current: w };
    this.tempG.innerHTML = '';
  };

  Editor.prototype._onMove = function (e) {
    if (this._dimensionPlacement && this._dimensionPlacement.stage < 2) {
      var hoverTarget = e.target && e.target.closest ? e.target.closest('[data-conn]') : null;
      var hoveredId = hoverTarget ? hoverTarget.getAttribute('data-conn') : null;
      if (!hoveredId) {
        var nearbyConnection = this._nearestDimensionConnection(this._toWorld(e), 18);
        hoveredId = nearbyConnection ? nearbyConnection.id : null;
      }
      if (hoveredId !== this._dimensionHoverConnId) {
        this._dimensionHoverConnId = hoveredId;
        this.render();
      }
    }
    if (!this._drag) return;
    var w = this._toWorld(e);
    if (this._drag.type === 'component-label-move') {
      var labelOwner = this.getElement(this._drag.uid); if (!labelOwner) return;
      var labelBaseX = labelOwner.x + labelOwner.w / 2, labelBaseY = labelOwner.y + labelOwner.h + 16;
      var labelX = labelBaseX + this._drag.origOffsetX + w.x - this._drag.start.x;
      var labelY = labelBaseY + this._drag.origOffsetY + w.y - this._drag.start.y;
      var snappedLabel = this._snapPt({ x: labelX, y: labelY });
      if (Math.hypot(snappedLabel.x - labelBaseX - this._drag.origOffsetX, snappedLabel.y - labelBaseY - this._drag.origOffsetY) > 1) this._drag.moved = true;
      labelOwner.labelOffsetX = snappedLabel.x - labelBaseX;
      labelOwner.labelOffsetY = snappedLabel.y - labelBaseY;
      this.render(); this.onChange();
    } else if (this._drag.type === 'dimension-move') {
      var movingDimension = this.getDimension(this._drag.id); if (!movingDimension) return;
      var dimensionDelta = this._drag.orientation === 'horizontal' ? w.y - this._drag.start.y : w.x - this._drag.start.x;
      if (this.snap) dimensionDelta = Math.round(dimensionDelta / this.gridSize) * this.gridSize;
      if (Math.abs(dimensionDelta) > 1) this._drag.moved = true;
      movingDimension.orientation = this._drag.orientation;
      if (this._drag.orientation === 'horizontal') {
        movingDimension.offsetX = this._drag.origOffsetX;
        movingDimension.offsetY = this._drag.origOffsetY + dimensionDelta;
      } else {
        movingDimension.offsetX = this._drag.origOffsetX + dimensionDelta;
        movingDimension.offsetY = this._drag.origOffsetY;
      }
      this.render(); this.onChange();
    } else if (this._drag.type === 'marquee') {
      this._drag.current = w;
      var x = Math.min(this._drag.start.x, w.x), y = Math.min(this._drag.start.y, w.y);
      this.tempG.innerHTML = '';
      var rect = document.createElementNS(SVGNS, 'rect');
      rect.setAttribute('x', x); rect.setAttribute('y', y);
      rect.setAttribute('width', Math.abs(w.x - this._drag.start.x)); rect.setAttribute('height', Math.abs(w.y - this._drag.start.y));
      rect.setAttribute('fill', 'rgba(227,165,35,.18)'); rect.setAttribute('stroke', THEME.orange);
      rect.setAttribute('stroke-dasharray', '5 3'); rect.setAttribute('pointer-events', 'none');
      this.tempG.appendChild(rect);
    } else if (this._drag.type === 'text-move') {
      var movingText = this.getText(this._drag.id); if (!movingText) return;
      var textPoint = this._snapPt({ x: this._drag.origX + w.x - this._drag.start.x, y: this._drag.origY + w.y - this._drag.start.y });
      if (Math.hypot(textPoint.x - this._drag.origX, textPoint.y - this._drag.origY) > 1) this._drag.moved = true;
      movingText.x = textPoint.x; movingText.y = textPoint.y;
      this.render(); this.onChange();
    } else if (this._drag.type === 'move-many') {
      var dxMany = w.x - this._drag.start.x, dyMany = w.y - this._drag.start.y, selfMany = this;
      if (Math.abs(dxMany) + Math.abs(dyMany) > 1) this._drag.moved = true;
      this._drag.originals.forEach(function (o) {
        var item = selfMany.getElement(o.uid); if (!item) return;
        var p = selfMany._snapPt({ x: o.x + dxMany, y: o.y + dyMany });
        item.x = p.x; item.y = p.y;
      });
      (this._drag.textOriginals || []).forEach(function (o) {
        var item = selfMany.getText(o.id); if (!item) return;
        var p = selfMany._snapPt({ x: o.x + dxMany, y: o.y + dyMany });
        item.x = p.x; item.y = p.y;
      });
      this.render(); this.onChange();
    } else if (this._drag.type === 'move') {
      var el = this.getElement(this._drag.uid); if (!el) return;
      var dx = w.x - this._drag.start.x, dy = w.y - this._drag.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 1) this._drag.moved = true;
      var p = this._snapPt({ x: this._drag.origX + dx, y: this._drag.origY + dy });
      el.x = p.x; el.y = p.y;
      this.render(); this.onChange();
    } else if (this._drag.type === 'pan') {
      this.view.x = this._drag.viewX + (e.clientX - this._drag.startClient.x);
      this.view.y = this._drag.viewY + (e.clientY - this._drag.startClient.y);
      this._applyView();
    } else if (this._drag.type === 'conn' || this._drag.type === 'wire-draw') {
      this._drawTempConn(w);
    } else if (this._drag.type === 'conn-move') {
      var routeConn = this.connections.filter(function (item) { return item.id === this._drag.id; }, this)[0];
      if (!routeConn) return;
      /* Custom-angle drags project the pointer delta onto the lane
       * normal; orthogonal drags keep the axis convention. Either way
       * _drag.angle is the connection's own angle, so a custom angle is
       * preserved instead of snapped to 0/90 (CAN-04). */
      var routeDelta = this._drag.normal
        ? (w.x - this._drag.start.x) * this._drag.normal.x + (w.y - this._drag.start.y) * this._drag.normal.y
        : (this._drag.axis === 'y' ? w.y - this._drag.start.y : w.x - this._drag.start.x);
      if (this.snap) routeDelta = Math.round(routeDelta / this.gridSize) * this.gridSize;
      if (Math.abs(routeDelta) > 2) this._drag.moved = true;
      if (!this._drag.moved) return;
      routeConn.angle = this._drag.angle;
      routeConn.routeOffset = this._drag.startOffset + ((this._drag.normal || this._drag.axis === 'y') ? routeDelta : -routeDelta);
      delete routeConn.routeShiftX; delete routeConn.routeShiftY;
      this.render(); this.onChange();
    } else if (this._drag.type === 'port-move') {
      var portOwner = this.getElement(this._drag.uid); if (!portOwner) return;
      var local = RT.rotatePoint(w.x - portOwner.x, w.y - portOwner.y, portOwner.w, portOwner.h,
        (360 - (portOwner.rotation || 0)) % 360);
      var point = this._snapPt({ x: local.x, y: local.y });
      point.x = Math.max(0, Math.min(portOwner.w, point.x)); point.y = Math.max(0, Math.min(portOwner.h, point.y));
      var movingPort = this._editablePorts(portOwner).filter(function (p) { return p.id === this._drag.port; }, this)[0];
      if (!movingPort) return;
      if (Math.hypot(point.x - movingPort.x, point.y - movingPort.y) > 0.5) this._drag.moved = true;
      movingPort.x = point.x; movingPort.y = point.y;
      movingPort.dir = this._portDirectionAt(point.x, point.y, portOwner.w, portOwner.h);
      this.render(); this.onChange();
    } else if (this._drag.type === 'freeconn') {
      var c = this.connections.filter(function (item) { return item.id === this._drag.id; }, this)[0];
      if (!c) return;
      var dx = w.x - this._drag.start.x, dy = w.y - this._drag.start.y;
      if (Math.abs(dx) + Math.abs(dy) > 1) this._drag.moved = true;
      var p = this._snapPt({ x: this._drag.origX + dx, y: this._drag.origY + dy });
      var near = this._nearestPort(p, 20);
      this._drag.snapTarget = near;
      c.endX = near ? near.pos.x : p.x; c.endY = near ? near.pos.y : p.y;
      this.render();
    }
  };

  Editor.prototype._drawTempConn = function (w) {
    var a = this.getElement(this._drag.fromEl); if (!a) return;
    var fromPort = this._drag.fromPort;
    var port = this.portsFor(a).filter(function (p) { return p.id === fromPort; })[0];
    if (!port) return;
    var wa = RT.portWorld(a, port);
    // snap to a nearby free port for seamless connection
    var near = this._nearestPort(w, 20);
    var end = near ? near.pos : w;
    var endDir = near ? near.dir : 'W';
    var pts = RT.routePoints(wa, end, wa.dir, endDir);
    this.tempG.innerHTML = '';
    var path = document.createElementNS(SVGNS, 'path');
    path.setAttribute('d', RT.pointsToPath(pts));
    path.setAttribute('fill', 'none'); path.setAttribute('stroke', THEME.orange);
    path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-dasharray', '6 4');
    this.tempG.appendChild(path);
    if (near) {
      var c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', near.pos.x); c.setAttribute('cy', near.pos.y); c.setAttribute('r', 8);
      c.setAttribute('fill', 'none'); c.setAttribute('stroke', THEME.orange); c.setAttribute('stroke-width', '2');
      this.tempG.appendChild(c);
    }
  };

  Editor.prototype._portFromEvent = function (e, worldPoint) {
    var portEl = e.target && e.target.closest ? e.target.closest('[data-port]') : null;
    if (!portEl) return null;
    var uid = portEl.getAttribute('data-uid'), portId = portEl.getAttribute('data-port');
    var el = this.getElement(uid);
    var port = el && this.portsFor(el).filter(function (p) { return p.id === portId; })[0];
    if (!port) return null;
    var pos = RT.portWorld(el, port), w = worldPoint || this._toWorld(e);
    // Ignore a captured pointerup target if the pointer actually ended elsewhere.
    if (Math.hypot(pos.x - w.x, pos.y - w.y) > 14) return null;
    return { el: uid, port: portId, pos: pos, dir: pos.dir };
  };

  Editor.prototype._nearestPort = function (w, maxDist) {
    var best = null, bestD = maxDist;
    var self = this;
    this.elements.forEach(function (el) {
      if (!SYM.byId(el.symbolId)) return;
      self.portsFor(el).forEach(function (port) {
        if (self._drag && el.uid === self._drag.fromEl && port.id === self._drag.fromPort) return;
        var wp = RT.portWorld(el, port);
        var d = Math.hypot(wp.x - w.x, wp.y - w.y);
        if (d < bestD) { bestD = d; best = { el: el.uid, port: port.id, pos: { x: wp.x, y: wp.y }, dir: wp.dir }; }
      });
    });
    return best;
  };

  /* Cancel an in-progress drag (Escape): restore the pre-drag
   * snapshot. _onUp pushes the undo entry only on drop, so without
   * this the object stays moved with no undo. Pan restores the view;
   * drags without a snapshot (marquee) just clear. */
  Editor.prototype.cancelDrag = function () {
    var drag = this._drag;
    if (!drag) return;
    this._drag = null;
    if (this.tempG) this.tempG.innerHTML = '';
    if (drag.type === 'pan') {
      this.view.x = drag.viewX; this.view.y = drag.viewY; this._applyView();
      return;
    }
    if (drag.before) {
      this._redo = [];
      this._restore(drag.before);
    } else {
      this.render();
    }
  };

  Editor.prototype._onUp = function (e) {
    if (!this._drag) return;
    if (this._drag.type === 'component-label-move') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
        this.onStatus('Component label moved.');
      }
      this.onSelect();
    } else if (this._drag.type === 'dimension-move') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
        this.onStatus('Dimension moved.');
      }
      this.onSelect();
    } else if (this._drag.type === 'marquee') {
      var endPoint = this._toWorld(e), startPoint = this._drag.start;
      var left = Math.min(startPoint.x, endPoint.x), right = Math.max(startPoint.x, endPoint.x);
      var top = Math.min(startPoint.y, endPoint.y), bottom = Math.max(startPoint.y, endPoint.y);
      this.tempG.innerHTML = '';
      if (Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y) > 5) {
        var selectedUids = this.elements.filter(function (el) {
          var cs = this._rotatedCorners(el);
          var xs = cs.map(function (p) { return p.x; }), ys = cs.map(function (p) { return p.y; });
          return Math.max.apply(null, xs) >= left && Math.min.apply(null, xs) <= right &&
                 Math.max.apply(null, ys) >= top && Math.min.apply(null, ys) <= bottom;
        }, this).map(function (el) { return el.uid; });
        var selectedTextIds = this.texts.filter(function (item) {
          var size = item.fontSize || 16, width = Math.max(size, String(item.text || '').length * size * 0.62);
          return item.x <= right && item.x + width >= left && item.y >= top && item.y - size <= bottom;
        }).map(function (item) { return item.id; });
        this.selectMany(selectedUids, selectedTextIds);
        this.onStatus(selectedUids.length + selectedTextIds.length + ' object(s) selected.');
      } else if (this._drag.button === 0) {
        this.clearSelection();
      }
    } else if (this._drag.type === 'text-move') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
      }
      this.onSelect();
    } else if (this._drag.type === 'move-many') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
      }
      this.onSelect();
    } else if (this._drag.type === 'conn' || this._drag.type === 'wire-draw') {
      var w = this._toWorld(e);
      var near = this._portFromEvent(e, w) || this._nearestPort(w, 20);
      if (near) {
        this.addConnection(this._drag.fromEl, this._drag.fromPort, near.el, near.port);
        this._pendingPort = null; this._wireDraw = null;
      } else if (this._drag.type === 'wire-draw' ||
                 Math.hypot(w.x - this._drag.start.x, w.y - this._drag.start.y) > 5) {
        this.addFloatingConnection(this._drag.fromEl, this._drag.fromPort, w.x, w.y);
        this.onStatus('Floating pipe end created — drag its highlighted endpoint to a port to connect it.');
      } else {
        // A simple click on a port keeps click-click connection mode available.
        this.onStatus('Port selected — click another port to connect, or double-click to draw a floating pipe end.');
      }
      this.tempG.innerHTML = '';
    } else if (this._drag.type === 'port-move') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
        this.onStatus('Connector moved; connected pipes follow its new position.');
      }
      this.onSelect();
    } else if (this._drag.type === 'conn-move') {
      if (this._drag.moved) {
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
        this.onStatus(this._drag.normal ? 'Angled route lane moved; its endpoints remain attached.' : 'Orthogonal route segment moved; its endpoints remain attached.');
      }
      this.onSelect();
    } else if (this._drag.type === 'freeconn') {
      var c = this.connections.filter(function (item) { return item.id === this._drag.id; }, this)[0];
      if (c && this._drag.moved) {
        var rawEndWorld = this._toWorld(e);
        var endWorld = this._snapPt(rawEndWorld);
        var nearEnd = this._portFromEvent(e, rawEndWorld) || this._nearestPort(endWorld, 20);
        /* CAN-05: _nearestPort skips the source port but _portFromEvent
         * (exact hit under the cursor) does not. Dropping back onto the
         * starting port, or duplicating an existing pipe, is rejected —
         * the end stays floating where it was dropped. */
        var rejectedSelf = false, rejectedDup = false;
        if (nearEnd && nearEnd.el === c.fromEl && nearEnd.port === c.fromPort) { rejectedSelf = true; nearEnd = null; }
        else if (nearEnd && this.connections.some(function (o) {
          return o.id !== c.id && o.toEl &&
            ((o.fromEl === c.fromEl && o.fromPort === c.fromPort && o.toEl === nearEnd.el && o.toPort === nearEnd.port) ||
             (o.fromEl === nearEnd.el && o.fromPort === nearEnd.port && o.toEl === c.fromEl && o.toPort === c.fromPort));
        })) { rejectedDup = true; nearEnd = null; }
        if (nearEnd) {
          c.toEl = nearEnd.el; c.toPort = nearEnd.port;
          delete c.endX; delete c.endY;
        } else {
          c.endX = endWorld.x; c.endY = endWorld.y;
        }
        this._undo.push(this._drag.before);
        if (this._undo.length > 60) this._undo.shift();
        this._redo = [];
        this.onChange();
        this.onStatus(rejectedSelf ? 'Pipe end dropped back on its own start port — left floating.'
          : rejectedDup ? 'That pipe already exists — left the end floating.'
          : nearEnd ? 'Floating pipe connected.' : 'Floating pipe endpoint moved.');
      }
    } else if (this._drag.type === 'move' && this._drag.moved) {
      this._undo.push(this._drag.before);
      if (this._undo.length > 60) this._undo.shift();
      this._redo = [];
      this.onChange();
    }
    this._drag = null;
    this.render();
  };

  Editor.prototype._onWheel = function (e) {
    e.preventDefault();
    var r = this.svg.getBoundingClientRect();
    var cx = e.clientX - r.left, cy = e.clientY - r.top;
    var factor = e.deltaY < 0 ? 1.1 : 0.9;
    this.setZoom(this.view.zoom * factor, cx, cy);
  };

  Editor.prototype._onDbl = function (e) {
    if (this.portEditMode) { e.preventDefault(); return; }
    var dimensionValueEl = e.target.closest ? e.target.closest('[data-dim-value-id]') : null;
    var dimensionValueId = dimensionValueEl ? dimensionValueEl.getAttribute('data-dim-value-id') : this._dimensionValueClickId;
    this._dimensionValueClickId = null;
    if (dimensionValueId) {
      e.preventDefault();
      var dimension = this.getDimension(dimensionValueId);
      if (!dimension) return;
      var currentValue = this._dimensionValueMm(dimension);
      var enteredValue = global.prompt ? global.prompt('Edit dimension value in millimetres (mm):', String(currentValue)) : null;
      if (enteredValue != null) {
        var rawValue = String(enteredValue).trim().replace(/,/g, ''), value = +rawValue;
        if (/^\d+(?:\.\d+)?$/.test(rawValue) && Number.isFinite(value) && value > 0) this.updateDimension(dimension.id, { valueMm: value });
        else if (global.alert) global.alert('Enter a positive dimension value in millimetres.');
      }
      return;
    }
    var portEl = e.target.closest ? e.target.closest('[data-port]') : null;
    if (portEl) {
      this._wireDraw = { el: portEl.getAttribute('data-uid'), port: portEl.getAttribute('data-port') };
      this._pendingPort = { el: this._wireDraw.el, port: this._wireDraw.port };
      this._drag = null; this.tempG.innerHTML = '';
      this.render();
      this.onStatus('Pipe drawing: click or drag on the sheet to place a floating end, or click another port to connect. Press Esc to cancel.');
      e.preventDefault();
      return;
    }
    var elG = e.target.closest ? e.target.closest('[data-uid]') : null;
    if (elG) this.select(elG.getAttribute('data-uid'));
  };

  /* ---------- export ---------- */
  /* Content bounds over elements (rotation-aware), routed connection
   * points and texts. Export/print fit the whole drawing, not the
   * current viewport (Sonnet F08). */
  Editor.prototype._contentBounds = function () {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, any = false;
    function eat(x, y) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      any = true;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    var self = this;
    (this.elements || []).forEach(function (el) {
      self._rotatedCorners(el).forEach(function (p) { eat(p.x, p.y); });
      /* Label box exactly where render() draws it: unrotated, centred
       * under the box (CAN-01/CAN-03). */
      if (el.tag || el.label) {
        var labelText = (el.tag ? el.tag + '  ' : '') + (el.label || '');
        var labelX = el.x + el.w / 2 + (el.labelOffsetX || 0);
        var labelY = el.y + el.h + 16 + (el.labelOffsetY || 0);
        var labelWidth = Math.max(11, labelText.length * 11 * 0.62);
        eat(labelX - labelWidth / 2, labelY - 11); eat(labelX + labelWidth / 2, labelY + 3);
      }
    });
    if (typeof this._connectionPoints === 'function') {
      (this.connections || []).forEach(function (c) {
        var pts = null;
        try { pts = self._connectionPoints(c); } catch (err) { pts = null; }
        (pts || []).forEach(function (p) { eat(p.x, p.y); });
      });
    }
    (this.texts || []).forEach(function (item) {
      var size = item.fontSize || 16, width = Math.max(size, String(item.text || '').length * size * 0.62);
      eat(item.x, item.y - size); eat(item.x + width, item.y + size * 0.25);
    });
    /* Dimensions: endpoints + offset line (CAN-01 — an offset dimension
     * above the drawing was previously cropped out of exports). */
    (this.dimensions || []).forEach(function (dimension) {
      var a = self._resolveDimensionPoint(dimension, 1), b = self._resolveDimensionPoint(dimension, 2);
      var line = self._dimensionLinePoints(dimension, a, b);
      eat(a.x, a.y); eat(b.x, b.y); eat(line.a.x, line.a.y); eat(line.b.x, line.b.y);
    });
    if (!any) return { minX: -40, minY: -40, w: 1280, h: 880 };
    var pad = 40;
    return { minX: minX - pad, minY: minY - pad, w: (maxX - minX) + pad * 2, h: (maxY - minY) + pad * 2 };
  };

  Editor.prototype.exportSVG = function () {
    /* Clean export (CAN-02): selection boxes/highlights are editor-only
     * artwork drawn without classes, so clear the selection, render,
     * clone, then restore the exact prior selection. */
    var savedSelection = { selectedId: this.selectedId, selectedIds: this.selectedIds,
      selectedTextId: this.selectedTextId, selectedTextIds: this.selectedTextIds,
      selectedConnId: this.selectedConnId, selectedDimensionId: this.selectedDimensionId,
      selectedPort: this.selectedPort };
    this.selectedId = null; this.selectedIds = [];
    this.selectedTextId = null; this.selectedTextIds = [];
    this.selectedConnId = null; this.selectedDimensionId = null; this.selectedPort = null;
    var exported;
    try {
    this.render();
    var clone = this.svg.cloneNode(true);
    /* Whole-drawing export (F08): drop the live viewport transform
     * and span the content bounds; width/height keep the aspect so
     * PNG rasterisation matches instead of stretching to 1600x1067. */
    var bb = this._contentBounds();
    var vp = clone.querySelector('#pid-viewport');
    if (vp && vp.removeAttribute) vp.removeAttribute('transform');
    clone.setAttribute('viewBox', bb.minX + ' ' + bb.minY + ' ' + bb.w + ' ' + bb.h);
    clone.setAttribute('width', '1600');
    clone.setAttribute('height', String(Math.max(1, Math.round(1600 * bb.h / bb.w))));
    // Keep exports presentation-clean: omit temporary wires and editor-only port handles.
    var temp = clone.querySelector('#pid-temp'); if (temp) temp.remove();
    clone.querySelectorAll('.pid-port, .pid-port-hit').forEach(function (port) { port.remove(); });
    clone.querySelectorAll('.pid-sim-flow').forEach(function (simPath) {
      if (!simPath.removeAttribute) return;
      simPath.removeAttribute('class'); simPath.removeAttribute('stroke-dasharray');
      simPath.removeAttribute('stroke-dashoffset'); simPath.removeAttribute('data-sim-velocity');
    });
    clone.querySelectorAll('text').forEach(function (text) {
      if (text && typeof text.setAttribute === 'function') text.setAttribute('font-family', THEME.fontDiagram);
    });
    /* CC BY-SA attribution travels with exported artwork (issue:
     * ISO symbols are redistributed derivatives — credit must not
     * be stripped by export). */
    exported = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<!-- Contains ISO 10628-2 symbol artwork derived from the CC BY-SA 4.0 dataset "ISO 10628-2:2012 Symbols" (Steven Baltakatei Sandoval, PFD Studio adaptation). Licence: https://creativecommons.org/licenses/by-sa/4.0/ — Not affiliated with ISO or PFD Studio. -->\n' +
      new XMLSerializer().serializeToString(clone);
    } finally {
      this.selectedId = savedSelection.selectedId; this.selectedIds = savedSelection.selectedIds;
      this.selectedTextId = savedSelection.selectedTextId; this.selectedTextIds = savedSelection.selectedTextIds;
      this.selectedConnId = savedSelection.selectedConnId;
      this.selectedDimensionId = savedSelection.selectedDimensionId;
      this.selectedPort = savedSelection.selectedPort;
      this.render();
    }
    return exported;
  };

  Editor.SYSTEMS = SYSTEMS;
  Editor.colorizeMarkup = colorizeMarkup;
  Editor.scopeSvgMarkupIds = scopeSvgMarkupIds;
  global.PID_EDITOR = Editor;
  if (typeof module !== 'undefined' && module.exports) module.exports = Editor;
})(typeof window !== 'undefined' ? window : globalThis);
