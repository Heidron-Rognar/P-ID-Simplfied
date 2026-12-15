/* P&ID Editor — SVG canvas with drag/drop, snap, pan/zoom, connections.
 * State: elements[], connections[], selection, view {x,y,zoom}.
 * Exposes window.PID_EDITOR with methods used by app.js (UI shell).
 */
(function (global) {
  'use strict';

  var SVGNS = 'http://www.w3.org/2000/svg';
  var SYM = global.PID_SYMBOLS, RT = global.PID_ROUTING;
  var SYSTEMS = [
    { id: 'process', name: 'Process', color: '#2563eb' },
    { id: 'steam', name: 'Steam', color: '#dc2626' },
    { id: 'cooling-water', name: 'Cooling water', color: '#0891b2' },
    { id: 'instrument-air', name: 'Instrument air', color: '#7c3aed' },
    { id: 'fuel-gas', name: 'Fuel gas', color: '#d97706' },
    { id: 'electrical', name: 'Electrical', color: '#ca8a04' },
    { id: 'drain', name: 'Drain / waste', color: '#16a34a' }
  ];
  var SYSTEM_MAP = {};
  SYSTEMS.forEach(function (s) { SYSTEM_MAP[s.id] = s; });

  function systemColor(system) {
    return SYSTEM_MAP[system] ? SYSTEM_MAP[system].color : '#111111';
  }

  function tintWhite(color, ratio) {
    var hex = color.replace('#', ''), n = parseInt(hex, 16);
    var r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    function c(v) { return Math.round(v + (255 - v) * ratio).toString(16).padStart(2, '0'); }
    return '#' + c(r) + c(g) + c(b);
  }

  function colorizeMarkup(markup, color) {
    var pale = tintWhite(color, 0.88);
    return markup
      .replace(/\bstroke=(['\"])(?!none|transparent)(.*?)\1/gi, function (_, quote) { return 'stroke=' + quote + color + quote; })
      .replace(/\bfill=(['\"])(#fff(?:fff)?|white)\1/gi, function (_, quote) { return 'fill=' + quote + pale + quote; })
      .replace(/(stroke\s*:\s*)(?!none|transparent)[^;\"']+/gi, '$1' + color)
      .replace(/(fill\s*:\s*)(#fff(?:fff)?|white)(?=\s*(?:;|$))/gi, '$1' + pale);
  }

  function parsePathPoints(path) {
    var values = String(path || '').match(/-?(?:\d+\.?\d*|\.\d+)/g) || [];
    var points = [];
    for (var i = 0; i + 1 < values.length; i += 2) {
      points.push({ x: +values[i], y: +values[i + 1] });
    }
    return points;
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
    this.selectedId = null;
    this.selectedIds = [];
    this.selectedConnId = null;
    this.selectedTextId = null;
    this.selectedTextIds = [];
    this.view = { x: 40, y: 40, zoom: 1 };
    this._uid = 1;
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
    this.onChange = opts.onChange || function () {};
    this.onSelect = opts.onSelect || function () {};
    this.onStatus = opts.onStatus || function () {};
    this._build();
    this.render();
  }

  /* ---------- DOM construction ---------- */
  Editor.prototype._build = function () {
    var svg = this.svg;
    svg.setAttribute('xmlns', SVGNS);
    svg.innerHTML =
      '<defs>' +
        '<pattern id="pid-grid" width="10" height="10" patternUnits="userSpaceOnUse">' +
          '<path d="M10 0 H0 V10" fill="none" stroke="#d7dde6" stroke-width="0.5"/></pattern>' +
        '<pattern id="pid-grid-major" width="50" height="50" patternUnits="userSpaceOnUse">' +
          '<path d="M50 0 H0 V50" fill="none" stroke="#b9c3d4" stroke-width="0.7"/></pattern>' +
        '<marker id="pid-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" markerUnits="userSpaceOnUse" orient="auto-start-reverse">' +
          '<path d="M0 0 L10 5 L0 10 z" fill="#111"/></marker>' +
      '</defs>' +
      '<g id="pid-viewport">' +
        '<rect id="pid-bg" x="-4000" y="-4000" width="8000" height="8000" fill="#fff"/>' +
        '<rect id="pid-gridrect" x="-4000" y="-4000" width="8000" height="8000" fill="url(#pid-grid)"/>' +
        '<rect id="pid-gridmajor" x="-4000" y="-4000" width="8000" height="8000" fill="url(#pid-grid-major)"/>' +
        '<g id="pid-conns"></g><g id="pid-els"></g><g id="pid-temp"></g>' +
      '</g>';
    this.viewport = svg.querySelector('#pid-viewport');
    this.elsG = svg.querySelector('#pid-els');
    this.connsG = svg.querySelector('#pid-conns');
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
  Editor.prototype.setZoom = function (z, cx, cy) {
    z = Math.min(4, Math.max(0.2, z));
    if (cx == null) { var r = this.svg.getBoundingClientRect(); cx = r.width / 2; cy = r.height / 2; }
    var w = this._toWorld({ clientX: cx + this.svg.getBoundingClientRect().left, clientY: cy + this.svg.getBoundingClientRect().top });
    this.view.x = cx - w.x * z; this.view.y = cy - w.y * z; this.view.zoom = z;
    this._applyView(); this.onChange();
  };
  Editor.prototype.zoomBy = function (f) { this.setZoom(this.view.zoom * f); };
  Editor.prototype.fit = function () {
    if (!this.elements.length && !this.texts.length) { this.view = { x: 40, y: 40, zoom: 1 }; this._applyView(); return; }
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    this.elements.forEach(function (el) {
      minX = Math.min(minX, el.x); minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.w); maxY = Math.max(maxY, el.y + el.h);
    });
    this.texts.forEach(function (item) {
      var size = item.fontSize || 16, width = Math.max(size, String(item.text || '').length * size * 0.62);
      minX = Math.min(minX, item.x); minY = Math.min(minY, item.y - size);
      maxX = Math.max(maxX, item.x + width); maxY = Math.max(maxY, item.y + size * 0.25);
    });
    this.connections.forEach(function (c) {
      if (!c.toEl && Number.isFinite(+c.endX) && Number.isFinite(+c.endY)) {
        minX = Math.min(minX, +c.endX); minY = Math.min(minY, +c.endY);
        maxX = Math.max(maxX, +c.endX); maxY = Math.max(maxY, +c.endY);
      }
    });
    var r = this.svg.getBoundingClientRect(), pad = 60;
    var z = Math.min((r.width - pad * 2) / (maxX - minX || 1), (r.height - pad * 2) / (maxY - minY || 1), 2);
    this.view.zoom = Math.max(0.2, z);
    this.view.x = (r.width - (maxX - minX) * this.view.zoom) / 2 - minX * this.view.zoom;
    this.view.y = (r.height - (maxY - minY) * this.view.zoom) / 2 - minY * this.view.zoom;
    this._applyView(); this.onChange();
  };

  /* ---------- model ---------- */
  Editor.prototype.addElement = function (symbolId, x, y, extra) {
    var sym = SYM.byId(symbolId); if (!sym) return null;
    this._pushUndo();
    var p = this._snapPt({ x: x, y: y });
    var el = { uid: 'el' + (this._uid++), symbolId: symbolId, x: p.x, y: p.y,
               rotation: 0, tag: '', label: sym.name, w: sym.w, h: sym.h };
    if (extra) for (var k in extra) el[k] = extra[k];
    this.elements.push(el);
    this.select(el.uid);
    this.render(); this.onChange();
    return el;
  };
  Editor.prototype.addText = function (x, y) {
    this._pushUndo();
    var p = this._snapPt({ x: x, y: y });
    var item = { id: 'txt' + (this._textUid++), x: p.x, y: p.y, text: 'Text', fontSize: 16, color: '#1f2937' };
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
  Editor.prototype.removeSelection = function () {
    if (this.selectedPort) return this.removePort(this.selectedPort.el, this.selectedPort.port);
    if (this.selectedConnId) { this.removeConnection(this.selectedConnId); return true; }
    var uids = this.selectedIds.slice(), textIds = this.selectedTextIds.slice();
    if (!uids.length && this.selectedId) uids = [this.selectedId];
    if (!textIds.length && this.selectedTextId) textIds = [this.selectedTextId];
    if (!uids.length && !textIds.length) return false;
    this._pushUndo();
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
    el.ports = this._editablePorts(el).filter(function (p) { return p.id !== portId; });
    if (this.selectedPort && this.selectedPort.el === uid && this.selectedPort.port === portId) this.selectedPort = null;
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.selectPort = function (uid, portId) {
    this.selectedId = uid; this.selectedIds = [uid]; this.selectedConnId = null; this.selectedPort = { el: uid, port: portId };
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onSelect();
  };
  Editor.prototype.removeElement = function (uid) {
    this._pushUndo();
    this.elements = this.elements.filter(function (e) { return e.uid !== uid; });
    this.connections = this.connections.filter(function (c) { return c.fromEl !== uid && c.toEl !== uid; });
    this.selectedIds = this.selectedIds.filter(function (id) { return id !== uid; });
    if (this.selectedId === uid) this.selectedId = this.selectedIds.length === 1 ? this.selectedIds[0] : null;
    if (this.selectedPort && this.selectedPort.el === uid) this.selectedPort = null;
    this.render(); this.onChange(); this.onSelect();
  };
  Editor.prototype.removeConnection = function (cid) {
    this._pushUndo();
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
    this._pushUndo();
    if (changes.label != null) c.label = String(changes.label);
    if (changes.reversed != null) c.reversed = !!changes.reversed;
    if (changes.arrowMode != null) c.arrowMode = changes.arrowMode;
    if (changes.system != null) c.system = changes.system || '';
    if (angle != null) {
      c.angle = angle;
      c.routeOffset = 0;
      delete c.routeShiftX; delete c.routeShiftY;
    }
    this.render(); this.onChange(); this.onSelect();
    return true;
  };
  Editor.prototype.duplicate = function (uid) {
    var el = this.getElement(uid); if (!el) return;
    var extra = { rotation: el.rotation, tag: el.tag, label: el.label, system: el.system };
    if (Array.isArray(el.ports)) extra.ports = el.ports.map(function (p) { return { id: p.id, x: p.x, y: p.y, dir: p.dir }; });
    var copy = this.addElement(el.symbolId, el.x + 20, el.y + 20, extra);
    return copy;
  };
  Editor.prototype.rotateSelected = function () {
    var el = this.getElement(this.selectedId); if (!el) return;
    this._pushUndo();
    el.rotation = ((el.rotation + 90) % 360);
    this.render(); this.onChange();
  };
  Editor.prototype.addConnection = function (fromEl, fromPort, toEl, toPort) {
    if (fromEl === toEl && fromPort === toPort) return;
    this._pushUndo();
    this.connections.push({ id: 'c' + (this._connUid++), fromEl: fromEl, fromPort: fromPort, toEl: toEl, toPort: toPort });
    this.render(); this.onChange();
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
    this.selectedId = uid; this.selectedIds = [uid]; this.selectedConnId = null; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onSelect();
  };
  Editor.prototype.selectMany = function (uids, textIds) {
    this.selectedIds = uids.slice(); this.selectedId = uids.length === 1 ? uids[0] : null;
    this.selectedTextIds = (textIds || []).slice(); this.selectedTextId = this.selectedTextIds.length === 1 && !uids.length ? this.selectedTextIds[0] : null;
    this.selectedConnId = null; this.selectedPort = null; this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.selectText = function (id) {
    this.selectedTextId = id; this.selectedTextIds = [id]; this.selectedId = null; this.selectedIds = [];
    this.selectedConnId = null; this.selectedPort = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.selectConn = function (cid) {
    this.selectedConnId = cid; this.selectedId = null; this.selectedIds = []; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = [];
    this.render(); this.onSelect();
  };
  Editor.prototype.clearSelection = function () {
    this.selectedId = null; this.selectedIds = []; this.selectedConnId = null; this.selectedPort = null;
    this.selectedTextId = null; this.selectedTextIds = []; this._pendingPort = null; this._wireDraw = null;
    this.render(); this.onSelect();
  };
  Editor.prototype.clearAll = function () {
    this._pushUndo();
    this.elements = []; this.connections = []; this.texts = []; this.clearSelection();
    this.render(); this.onChange();
  };

  /* ---------- undo / redo ---------- */
  Editor.prototype._snapshot = function () {
    return JSON.stringify({ elements: this.elements, connections: this.connections, texts: this.texts, uid: this._uid, connUid: this._connUid, textUid: this._textUid });
  };
  Editor.prototype._pushUndo = function () {
    this._undo.push(this._snapshot());
    if (this._undo.length > 60) this._undo.shift();
    this._redo = [];
  };
  Editor.prototype._restore = function (json) {
    var s = JSON.parse(json);
    this.elements = s.elements; this.connections = s.connections; this.texts = s.texts || [];
    this._uid = s.uid; this._connUid = s.connUid; this._textUid = s.textUid || 1;
    this.selectedId = null; this.selectedIds = []; this.selectedConnId = null; this.selectedTextId = null; this.selectedTextIds = []; this.selectedPort = null;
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
    return { app: 'P-ID-Simplfied', version: 1, elements: this.elements, connections: this.connections, texts: this.texts };
  };
  Editor.prototype.loadJSON = function (data) {
    this._pushUndo();
    this.elements = (data.elements || []).map(function (e) {
      var sym = SYM.byId(e.symbolId);
      var el = { uid: e.uid || ('el' + (this._uid++)), symbolId: e.symbolId, x: e.x, y: e.y,
                 rotation: e.rotation || 0, tag: e.tag || '', label: e.label || (sym ? sym.name : ''),
                 w: sym ? sym.w : (e.w || 80), h: sym ? sym.h : (e.h || 80) };
      if (Array.isArray(e.ports)) el.ports = e.ports.map(function (p) { return { id: String(p.id), x: +p.x, y: +p.y, dir: p.dir }; });
      if (SYSTEM_MAP[e.system]) el.system = e.system;
      return el;
    }, this);
    this.texts = (data.texts || []).map(function (item) {
      return { id: item.id || ('txt' + (this._textUid++)), x: +item.x || 0, y: +item.y || 0,
        text: String(item.text || ''), fontSize: Math.max(8, Math.min(96, +item.fontSize || 16)),
        color: /^#[0-9a-f]{6}$/i.test(item.color || '') ? item.color : '#1f2937' };
    }, this);
    this.connections = (data.connections || []).map(function (c) {
      var conn = { id: c.id || ('c' + (this._connUid++)), fromEl: c.fromEl, fromPort: c.fromPort,
                   toEl: c.toEl || null, toPort: c.toPort || null };
      if (c.label) conn.label = String(c.label);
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
      return conn;
    }, this);
    this._uid = Math.max(this._uid, this.elements.length + 1);
    this._textUid = Math.max(this._textUid, this.texts.reduce(function (next, item) { var n = parseInt(String(item.id).replace(/^txt/, ''), 10); return Number.isFinite(n) ? Math.max(next, n + 1) : next; }, 1));
    this.clearSelection(); this.fit();
  };

  /* ---------- rendering ---------- */
  Editor.prototype.render = function () {
    this._applyView();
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
      path.setAttribute('stroke', self.selectedConnId === c.id ? '#2563eb' : connColor);
      path.setAttribute('stroke-width', self.selectedConnId === c.id ? '3' : '2');
      path.setAttribute('data-conn', c.id);
      path.setAttribute('pointer-events', 'stroke');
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
      hit.setAttribute('fill', 'none'); hit.setAttribute('stroke', '#000'); hit.setAttribute('stroke-opacity', '0.001'); hit.setAttribute('stroke-width', '16');
      hit.setAttribute('pointer-events', 'stroke');
      hit.setAttribute('data-conn', c.id); hit.style.cursor = 'grab';
      self.connsG.appendChild(hit);
      if (c.label) {
        var mid = pts[Math.floor((pts.length - 1) / 2)];
        var label = document.createElementNS(SVGNS, 'text');
        label.setAttribute('x', mid.x); label.setAttribute('y', mid.y - 5);
        label.setAttribute('text-anchor', 'middle'); label.setAttribute('font-size', '11');
        label.setAttribute('font-family', 'sans-serif'); label.setAttribute('fill', '#1f2937');
        label.setAttribute('stroke', '#fff'); label.setAttribute('stroke-width', '3'); label.setAttribute('paint-order', 'stroke');
        label.setAttribute('pointer-events', 'none'); label.textContent = c.label;
        self.connsG.appendChild(label);
      }
      if (!c.toEl) {
        var handle = document.createElementNS(SVGNS, 'circle');
        handle.setAttribute('cx', end.x); handle.setAttribute('cy', end.y); handle.setAttribute('r', '6');
        handle.setAttribute('fill', '#fff'); handle.setAttribute('stroke', '#2563eb'); handle.setAttribute('stroke-width', '2');
        handle.setAttribute('data-freeconn', c.id); handle.setAttribute('class', 'pid-free-end');
        handle.setAttribute('aria-label', 'Drag to connect pipe end'); handle.style.cursor = 'grab';
        self.connsG.appendChild(handle);
      }
    });
    // elements
    this.elsG.innerHTML = '';
    this.elements.forEach(function (el) {
      var sym = SYM.byId(el.symbolId); if (!sym) return;
      var g = document.createElementNS(SVGNS, 'g');
      g.setAttribute('transform', 'translate(' + el.x + ' ' + el.y + ') rotate(' + (el.rotation || 0) + ' ' + (el.w / 2) + ' ' + (el.h / 2) + ')');
      g.setAttribute('data-uid', el.uid);
      g.setAttribute('class', 'pid-element' + (self.selectedIds.indexOf(el.uid) >= 0 ? ' selected' : ''));
      g.style.cursor = 'move';
      var inner = document.createElementNS(SVGNS, 'g');
      var symbolMarkup = el.system ? colorizeMarkup(sym.svg, systemColor(el.system)) : sym.svg;
      if (sym.scopeSvgIds) {
        // Imported libraries can define SVG ids (for example clip paths). Scope
        // them per placed element so duplicates cannot cross-reference each other.
        var idPrefix = el.uid + '-';
        symbolMarkup = symbolMarkup
          .replace(/\bid=(["'])([^"']+)\1/g, function (_, quote, id) { return 'id=' + quote + idPrefix + id + quote; })
          .replace(/url\(#([^)]+)\)/g, function (_, id) { return 'url(#' + idPrefix + id + ')'; });
      }
      inner.innerHTML = symbolMarkup;
      g.appendChild(inner);
      // selection box
      if (self.selectedIds.indexOf(el.uid) >= 0) {
        var rect = document.createElementNS(SVGNS, 'rect');
        rect.setAttribute('x', -4); rect.setAttribute('y', -4);
        rect.setAttribute('width', el.w + 8); rect.setAttribute('height', el.h + 8);
        rect.setAttribute('fill', 'none'); rect.setAttribute('stroke', '#2563eb');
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
        c.setAttribute('fill', portSelected ? '#f59e0b' : (self._pendingPort && self._pendingPort.el === el.uid && self._pendingPort.port === port.id ? '#2563eb' : '#fff'));
        c.setAttribute('stroke', '#2563eb'); c.setAttribute('stroke-width', '2');
        c.setAttribute('pointer-events', 'none');
        c.style.cursor = 'crosshair'; c.style.display = self.showPortMarkers ? '' : 'none'; c.classList.add('pid-port');
        g.appendChild(c);
      });
      self.elsG.appendChild(g);
      // tag / label under symbol (not rotated with it for readability)
      if (el.tag || el.label) {
        var t = document.createElementNS(SVGNS, 'text');
        t.setAttribute('x', el.x + el.w / 2); t.setAttribute('y', el.y + el.h + 16);
        t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', '11');
        t.setAttribute('font-family', 'sans-serif'); t.setAttribute('fill', el.system ? systemColor(el.system) : '#111');
        t.setAttribute('pointer-events', 'none');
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
        box.setAttribute('fill', 'none'); box.setAttribute('stroke', '#2563eb');
        box.setAttribute('stroke-width', '1.25'); box.setAttribute('stroke-dasharray', '4 3');
        box.setAttribute('pointer-events', 'none'); self.elsG.appendChild(box);
      }
      var node = document.createElementNS(SVGNS, 'text');
      node.setAttribute('x', item.x); node.setAttribute('y', item.y);
      node.setAttribute('font-size', size); node.setAttribute('font-family', 'sans-serif');
      node.setAttribute('fill', item.system ? systemColor(item.system) : (item.color || '#1f2937'));
      node.setAttribute('data-text-id', item.id); node.style.cursor = 'move';
      node.textContent = item.text || '';
      self.elsG.appendChild(node);
    });
  };

  /* ---------- pointer interaction ---------- */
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
    var textEl = e.target.closest ? e.target.closest('[data-text-id]') : null;
    var elG = e.target.closest ? e.target.closest('[data-uid]') : null;
    var w = this._toWorld(e);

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
      var routeDrag = this._routeDragInfo(connectionModel, connEl.getAttribute('d'), w) ||
        { angle: 90, axis: 'x', offset: connectionModel.routeOffset || 0 };
      this.selectConn(connectionId);
      this._drag = { type: 'conn-move', id: connectionId, start: w, before: connectionBefore,
        angle: routeDrag.angle, axis: routeDrag.axis, startOffset: routeDrag.offset, moved: false };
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
          this.selectedId = el.uid; this.selectedIds = [el.uid]; this.selectedConnId = null; this.selectedPort = null;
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
    if (!this._drag) return;
    var w = this._toWorld(e);
    if (this._drag.type === 'marquee') {
      this._drag.current = w;
      var x = Math.min(this._drag.start.x, w.x), y = Math.min(this._drag.start.y, w.y);
      this.tempG.innerHTML = '';
      var rect = document.createElementNS(SVGNS, 'rect');
      rect.setAttribute('x', x); rect.setAttribute('y', y);
      rect.setAttribute('width', Math.abs(w.x - this._drag.start.x)); rect.setAttribute('height', Math.abs(w.y - this._drag.start.y));
      rect.setAttribute('fill', 'rgba(37,99,235,.12)'); rect.setAttribute('stroke', '#2563eb');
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
      var routeDelta = this._drag.axis === 'y' ? w.y - this._drag.start.y : w.x - this._drag.start.x;
      if (this.snap) routeDelta = Math.round(routeDelta / this.gridSize) * this.gridSize;
      if (Math.abs(routeDelta) > 2) this._drag.moved = true;
      if (!this._drag.moved) return;
      routeConn.angle = this._drag.angle;
      routeConn.routeOffset = this._drag.startOffset + (this._drag.axis === 'y' ? routeDelta : -routeDelta);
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
    path.setAttribute('fill', 'none'); path.setAttribute('stroke', '#2563eb');
    path.setAttribute('stroke-width', '2'); path.setAttribute('stroke-dasharray', '6 4');
    this.tempG.appendChild(path);
    if (near) {
      var c = document.createElementNS(SVGNS, 'circle');
      c.setAttribute('cx', near.pos.x); c.setAttribute('cy', near.pos.y); c.setAttribute('r', 8);
      c.setAttribute('fill', 'none'); c.setAttribute('stroke', '#2563eb'); c.setAttribute('stroke-width', '2');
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

  Editor.prototype._onUp = function (e) {
    if (!this._drag) return;
    if (this._drag.type === 'marquee') {
      var endPoint = this._toWorld(e), startPoint = this._drag.start;
      var left = Math.min(startPoint.x, endPoint.x), right = Math.max(startPoint.x, endPoint.x);
      var top = Math.min(startPoint.y, endPoint.y), bottom = Math.max(startPoint.y, endPoint.y);
      this.tempG.innerHTML = '';
      if (Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y) > 5) {
        var selectedUids = this.elements.filter(function (el) { return el.x <= right && el.x + el.w >= left && el.y <= bottom && el.y + el.h >= top; }).map(function (el) { return el.uid; });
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
        this.onStatus('Floating pipe end created — drag its blue endpoint to a port to connect it.');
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
        this.onStatus('Orthogonal route segment moved; its endpoints remain attached.');
      }
      this.onSelect();
    } else if (this._drag.type === 'freeconn') {
      var c = this.connections.filter(function (item) { return item.id === this._drag.id; }, this)[0];
      if (c && this._drag.moved) {
        var rawEndWorld = this._toWorld(e);
        var endWorld = this._snapPt(rawEndWorld);
        var nearEnd = this._portFromEvent(e, rawEndWorld) || this._nearestPort(endWorld, 20);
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
        this.onStatus(nearEnd ? 'Floating pipe connected.' : 'Floating pipe endpoint moved.');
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
  Editor.prototype.exportSVG = function () {
    var clone = this.svg.cloneNode(true);
    clone.setAttribute('width', '1200'); clone.setAttribute('height', '800');
    // Keep exports presentation-clean: omit temporary wires and editor-only port handles.
    var temp = clone.querySelector('#pid-temp'); if (temp) temp.remove();
    clone.querySelectorAll('.pid-port, .pid-port-hit').forEach(function (port) { port.remove(); });
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  };

  Editor.SYSTEMS = SYSTEMS;
  Editor.colorizeMarkup = colorizeMarkup;
  global.PID_EDITOR = Editor;
  if (typeof module !== 'undefined' && module.exports) module.exports = Editor;
})(typeof window !== 'undefined' ? window : globalThis);
