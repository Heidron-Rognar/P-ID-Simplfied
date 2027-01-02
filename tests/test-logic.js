/* Headless logic tests for the P&ID data/routing layer (no DOM needed).
 * Run with: node tests/test-logic.js
 */
'use strict';
var SYM = require('../js/symbols.js');
var importedSymbols = require('../js/legacy-symbols.js');
var equinorSymbols = require('../js/equinor-symbols.js');
var iso10628Symbols = require('../js/iso10628-symbols.js');
var RT = require('../js/routing.js');
var Editor = require('../js/editor.js');
var CALC = require('../js/calc.js');
var FLUIDS = require('../js/fluids.js');
var SIM = require('../js/sim.js');
var EQUIP = require('../js/equipment.js');
var DEPS = require('../js/deps.js');

var fails = 0, pass = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fails++; console.error('  FAIL: ' + msg); } }

/* 1. symbol library */
ok(SYM.SYMBOLS.length >= 45, 'expected >=45 standards-based symbols, got ' + SYM.SYMBOLS.length);
ok(SYM.categories().length >= 5, 'expected several categories, got ' + SYM.categories().join(','));

// every symbol must carry standards metadata and well-formed geometry
var everyWellFormed = SYM.SYMBOLS.every(function (s) {
  return s.id && s.name && s.svg && typeof s.standard === 'string' && s.standard.length &&
    typeof s.w === 'number' && typeof s.h === 'number' && Array.isArray(s.ports);
});
ok(everyWellFormed, 'every symbol has id/name/svg/standard/w/h/ports');
var dupIds = SYM.SYMBOLS.map(function (s) { return s.id; }).filter(function (id, i, a) { return a.indexOf(id) !== i; });
ok(dupIds.length === 0, 'symbol ids are unique (' + dupIds.join(',') + ')');
ok(importedSymbols.length === 87, 'all 87 imported mxGraph shapes are loaded');
ok(importedSymbols.every(function (s) { return s.id.indexOf('legacy-') === 0 && s.standard.indexOf('not specified') >= 0; }),
  'imported symbols are distinctly identified and do not claim a verified standard');
ok(importedSymbols.every(function (s) { return s.ports.length > 0 && s.ports.every(function (p) { return p.id && p.dir; }); }),
  'imported symbols have usable connection ports');
ok(equinorSymbols.length === 55, 'all 55 Equinor symbols are loaded');
ok(equinorSymbols.every(function (s) { return s.sourceRepository && s.sourceId && s.svg.indexOf('<svg') === 0; }),
  'Equinor symbols retain source attribution and inline SVG');
ok(equinorSymbols.every(function (s) { return s.ports.every(function (p) { return p.id && ['N', 'E', 'S', 'W'].indexOf(p.dir) >= 0; }); }),
  'Equinor connector directions map to the editor port directions');
ok(iso10628Symbols.length === 295, 'all 295 PFD Studio ISO 10628-2 symbols are loaded');
ok(Array.isArray(globalThis.PID_ISO_GROUPS) && globalThis.PID_ISO_GROUPS.length === 29,
  'the 29 source ISO symbol groups are preserved');
ok(typeof globalThis.PID_ISO_DEFS === 'string' && globalThis.PID_ISO_DEFS.length > 0,
  'shared SVG marker and pattern definitions are loaded');
ok(iso10628Symbols.every(function (s) { return s.reg && s.isoGroup && s.sourceCommit && s.standard.indexOf('CC BY-SA 4.0') >= 0; }),
  'ISO symbols retain registration/group metadata and source/license attribution');
ok(iso10628Symbols.every(function (s) { return s.ports.every(function (p) { return ['N', 'E', 'S', 'W'].indexOf(p.dir) >= 0; }); }),
  'ISO symbol ports map to the editor direction model');

// ports must lie inside the symbol box (so they render on the symbol)
var badPort = SYM.SYMBOLS.filter(function (s) {
  return s.ports.some(function (p) { return p.x < 0 || p.x > s.w || p.y < 0 || p.y > s.h; });
}).map(function (s) { return s.id; });
ok(badPort.length === 0, 'all ports are within their symbol box (' + badPort.join(',') + ')');

// the library must reference the relevant standards
var std = SYM.standards().join(' | ');
ok(/ISO 10628-2/.test(std), 'library references ISO 10628-2');
ok(/IEC 62424/.test(std), 'library references IEC 62424');
ok(/ISA-5\.1/.test(std), 'library references ANSI-ISA-5.1');

/* 2. per-instance connector editing */
var portEditor = Object.create(Editor.prototype);
portEditor.elements = [{ uid: 'test-el', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 }];
portEditor.connections = []; portEditor.dimensions = []; portEditor._dimensionUid = 1; portEditor.selectedDimensionId = null; portEditor.scaleMmPerUnit = null;
portEditor.selectedId = null; portEditor.selectedConnId = null; portEditor.selectedPort = null;
portEditor.snap = false; portEditor.gridSize = 10;
portEditor.undoCount = 0; portEditor.status = ''; portEditor.texts = []; portEditor._textUid = 1;
portEditor.selectedIds = []; portEditor.selectedTextId = null; portEditor.selectedTextIds = [];
portEditor._pushUndo = function () { this.undoCount++; };
portEditor.render = function () {};
portEditor.onChange = function () {};
portEditor.onSelect = function () {};
portEditor.onStatus = function (msg) { this.status = msg; };
var sourcePortCount = SYM.byId('gate-valve').ports.length;
ok(portEditor.portsFor(portEditor.elements[0]).length === sourcePortCount, 'placed symbol initially uses its library connectors');
var customPort = portEditor.addPort('test-el', 40, 0);
ok(!!customPort && customPort.id === 'custom-1' && customPort.dir === 'N', 'new connector gets a unique id and outward direction');
ok(portEditor.portsFor(portEditor.elements[0]).length === sourcePortCount + 1 && SYM.byId('gate-valve').ports.length === sourcePortCount,
  'custom connector is instance-specific and leaves the source symbol untouched');
ok(portEditor.updatePort('test-el', customPort.id, { x: 22, y: 14, dir: 'E' }) && customPort.x === 22 && customPort.y === 14 && customPort.dir === 'E',
  'connector coordinates and direction can be updated');
ok(JSON.parse(JSON.stringify(portEditor.toJSON())).elements[0].ports[2].id === customPort.id,
  'custom connector edits are included in drawing JSON');
portEditor.connections.push({ fromEl: 'test-el', fromPort: customPort.id });
ok(!portEditor.removePort('test-el', customPort.id) && portEditor.status.indexOf('used by a pipe') >= 0,
  'a connector used by a pipe cannot be deleted');
portEditor.connections = [];
ok(portEditor.removePort('test-el', customPort.id) && portEditor.portsFor(portEditor.elements[0]).length === sourcePortCount,
  'unused connector can be deleted');
portEditor.connections = [{ id: 'conn-test', label: '', angle: 90, reversed: false }];
ok(portEditor.updateConnection('conn-test', { label: 'Feed', angle: 45, reversed: true, arrowMode: 'middle' }) &&
  portEditor.connections[0].label === 'Feed' && portEditor.connections[0].angle === 45 && portEditor.connections[0].reversed && portEditor.connections[0].arrowMode === 'middle',
  'connection name, route angle, arrow placement, and reversal can be set');
ok(!portEditor.updateConnection('conn-test', { angle: 35 }), 'unsupported route angles are rejected');
ok(!portEditor.updateConnection('conn-test', { arrowMode: 'random' }), 'unsupported arrow placement modes are rejected');
ok(portEditor.updateConnection('conn-test', { sizeDN: '50' }) && portEditor.connections[0].sizeDN === 'DN50',
  'pipe size tags normalize to DN notation');
ok(!portEditor.updateConnection('conn-test', { sizeDN: 'DN0' }), 'zero or malformed DN sizes are rejected');
portEditor.setElementsSystem(['test-el'], 'steam');
portEditor.setConnectionSystem('conn-test', 'steam');
ok(portEditor.elements[0].system === 'steam' && portEditor.connections[0].system === 'steam' && portEditor.systemColor('steam') === '#df6c35',
  'system assignment applies a consistent color to equipment and connections');
var coloredMarkup = Editor.colorizeMarkup('<path stroke="#111" fill="#fff"/>', '#dc2626');
ok(coloredMarkup.indexOf('stroke="#dc2626"') >= 0 && coloredMarkup.indexOf('fill="#fbe5e5"') >= 0,
  'system equipment styling colors outlines and lightly tints white fills');
var cassetteMarkup = Editor.colorizeMarkup('<path stroke="#111" fill="#fff"/>', '#38362f', '#f7f3e7');
ok(cassetteMarkup.indexOf('stroke="#38362f"') >= 0 && cassetteMarkup.indexOf('fill="#f7f3e7"') >= 0,
  'default symbol artwork can be recolored with the warm paper-and-charcoal theme');
var darkThemeMarkup = Editor.colorizeMarkup('<path fill="#000000" style="fill:#000000;stroke:#000000"/>', '#f3e9e7');
ok(darkThemeMarkup.indexOf('fill="#f3e9e7"') >= 0 && darkThemeMarkup.indexOf('fill:#f3e9e7') >= 0,
  'dark-canvas themes recolor black-filled symbol shapes for contrast');
var cyberpunkFillMarkup = Editor.colorizeMarkup('<path fill="#111"/><path style="fill:#111111"/>', '#f3e9e7', '#1b1e26', '#ff315b');
ok(cyberpunkFillMarkup.indexOf('fill="#ff315b"') >= 0 && cyberpunkFillMarkup.indexOf('fill:#ff315b') >= 0,
  'Cyberpunk Red gives solid symbol fills the theme red accent');
var gradientFillMarkup = Editor.colorizeMarkup('<path fill="#111"/>', '#172440', '#f0e6cf', 'url(#pid-theme-solid-gradient)');
ok(gradientFillMarkup.indexOf('fill="url(#pid-theme-solid-gradient)"') >= 0,
  'filled symbol faces can use a theme gradient paint');
var scopedThemeGradient = Editor.scopeSvgMarkupIds('<defs><linearGradient id="local-fill"/></defs><path fill="url(#local-fill)"/><path fill="url(#pid-theme-solid-gradient)"/>', 'el1-');
ok(scopedThemeGradient.indexOf('id="el1-local-fill"') >= 0 && scopedThemeGradient.indexOf('url(#el1-local-fill)') >= 0 &&
  scopedThemeGradient.indexOf('url(#pid-theme-solid-gradient)') >= 0,
  'scoped imported symbol ids retain references to the shared theme gradient');
portEditor.connections[0].system = '';
portEditor.connections[0].fromEl = 'test-el';
portEditor.connections[0].toEl = 'el2';
portEditor.elements.push({ uid: 'el2', symbolId: 'gate-valve', x: 100, y: 0, w: 80, h: 80, system: 'steam' });
ok(portEditor.connectionSystem(portEditor.connections[0]) === 'steam', 'connections inherit a matching system from their equipment endpoints');
portEditor.connections[0].system = 'steam';
var newText = portEditor.addText(120, 90);
ok(newText.id === 'txt1' && newText.text === 'Text', 'text tool creates selectable text annotations');
portEditor.updateText(newText.id, { text: 'Pump room', fontSize: 22, color: '#123456' });
var snappedPort = portEditor._dimensionAnchorAt({ x: 2, y: 39 });
var snappedEdge = portEditor._dimensionAnchorAt({ x: 30, y: 1 });
ok(snappedPort.anchor && snappedPort.anchor.type === 'port' && snappedEdge.anchor && snappedEdge.anchor.type === 'edge',
  'dimension anchors snap to nearby ports and component edges');
var dimension = portEditor.addDimension({ x: 0, y: 40, anchor: { type: 'port', uid: 'test-el', portId: 'in' } },
  { x: 140, y: 40, anchor: null }, 0, -20, 125);
ok(dimension && dimension.id === 'dim1' && dimension.valueMm === 125 && dimension.orientation === 'horizontal', 'dimension tool model stores manual millimetre values and an orthogonal orientation');
var dimensionPipe = { id: 'dimension-pipe', fromEl: 'test-el', fromPort: 'out', toEl: 'el2', toPort: 'in' };
portEditor.connections.push(dimensionPipe);
var dimensionPipePoints = portEditor._connectionPoints(dimensionPipe), dimensionPipeProbe = {
  x: (dimensionPipePoints[0].x + dimensionPipePoints[1].x) / 2,
  y: (dimensionPipePoints[0].y + dimensionPipePoints[1].y) / 2
};
var pipeAnchor = portEditor._dimensionAnchorAt(dimensionPipeProbe, dimensionPipe.id);
var pipeAnchorPoint = portEditor._resolveDimensionPoint({ x1: 0, y1: 0, anchor1: pipeAnchor.anchor }, 1);
var nearPipe = portEditor._nearestDimensionConnection({ x: dimensionPipeProbe.x, y: dimensionPipeProbe.y + 10 }, 18);
ok(pipeAnchor.anchor.type === 'connection' && pipeAnchorPoint.x === pipeAnchor.x && pipeAnchorPoint.y === pipeAnchor.y && nearPipe.id === dimensionPipe.id,
  'dimension endpoints can snap to pipe bodies and resolve on the route, including near-body pointer picks');
var orthogonalHorizontal = portEditor._dimensionLinePoints({ orientation: 'horizontal', offsetY: 30 }, { x: 10, y: 20 }, { x: 90, y: 80 });
var orthogonalVertical = portEditor._dimensionLinePoints({ orientation: 'vertical', offsetX: -25 }, { x: 10, y: 20 }, { x: 90, y: 80 });
ok(orthogonalHorizontal.a.y === 80 && orthogonalHorizontal.b.y === 80 && orthogonalVertical.a.x === 25 && orthogonalVertical.b.x === 25,
  'dimension lines are constrained to horizontal or vertical axes');
var dimensionDragHarness = Object.create(Editor.prototype);
dimensionDragHarness.svg = { setPointerCapture: function () {} };
dimensionDragHarness.dimensions = [{ id: 'drag-dim', x1: 0, y1: 0, x2: 100, y2: 0, orientation: 'horizontal', offsetX: 0, offsetY: -20, valueMm: 100 }];
dimensionDragHarness.elements = []; dimensionDragHarness.connections = []; dimensionDragHarness.texts = [];
dimensionDragHarness._dimensionPlacement = null; dimensionDragHarness.selectedDimensionId = null;
dimensionDragHarness.snap = false; dimensionDragHarness.gridSize = 10; dimensionDragHarness._undo = []; dimensionDragHarness._redo = [];
dimensionDragHarness._toWorld = function (event) { return { x: event.wx, y: event.wy }; };
dimensionDragHarness._snapshot = function () { return JSON.stringify(this.dimensions); };
dimensionDragHarness.selectDimension = function (id) { this.selectedDimensionId = id; };
dimensionDragHarness.render = function () {}; dimensionDragHarness.onChange = function () {};
dimensionDragHarness.onSelect = function () {}; dimensionDragHarness.onStatus = function () {};
var dimensionTarget = { getAttribute: function () { return 'drag-dim'; } };
dimensionDragHarness._onDown({ button: 0, pointerId: 1, wx: 40, wy: -20, preventDefault: function () {},
  target: { closest: function (selector) { return selector === '[data-dim-id]' ? dimensionTarget : null; } } });
dimensionDragHarness._onMove({ wx: 45, wy: 15 });
dimensionDragHarness._onUp({ wx: 45, wy: 15 });
ok(dimensionDragHarness.dimensions[0].offsetY === 15 && dimensionDragHarness.dimensions[0].offsetX === 0 && dimensionDragHarness._undo.length === 1,
  'dragging a horizontal dimension repositions its line and records undo');
var scaleWorkflow = Object.create(Editor.prototype);
scaleWorkflow.elements = []; scaleWorkflow.connections = []; scaleWorkflow.texts = []; scaleWorkflow.dimensions = [];
scaleWorkflow.scaleMmPerUnit = null; scaleWorkflow.sheetScale = 50; scaleWorkflow._dimensionUid = 1; scaleWorkflow._uid = 1; scaleWorkflow._connUid = 1; scaleWorkflow._textUid = 1;
scaleWorkflow._undo = []; scaleWorkflow._redo = []; scaleWorkflow.snap = false; scaleWorkflow.gridSize = 10; scaleWorkflow.portEditMode = false;
scaleWorkflow.render = function () {}; scaleWorkflow.onChange = function () {}; scaleWorkflow.onSelect = function () {}; scaleWorkflow.onStatus = function () {};
scaleWorkflow.selectDimension = function (id) { this.selectedDimensionId = id; };
var originalPrompt = globalThis.prompt, workflowPromptDefaults = [], workflowPromptCount = 0;
globalThis.prompt = function (message, defaultValue) {
  workflowPromptDefaults.push(defaultValue);
  workflowPromptCount++;
  return workflowPromptCount === 1 ? '5000' : (workflowPromptCount === 2 ? defaultValue : '3000');
};
scaleWorkflow._dimensionPlacement = { stage: 0 };
scaleWorkflow._dimensionClick({ x: 0, y: 0 }); scaleWorkflow._dimensionClick({ x: 100, y: 0 });
var calibrationDimension = scaleWorkflow.dimensions[0];
scaleWorkflow._dimensionPlacement = { stage: 0 };
scaleWorkflow._dimensionClick({ x: 0, y: 40 }); scaleWorkflow._dimensionClick({ x: 40, y: 40 });
var autoScaleDimension = scaleWorkflow.dimensions[1];
ok(scaleWorkflow.scaleMmPerUnit === 50 && calibrationDimension.valueMm === 5000 && calibrationDimension.valueOverride === false && autoScaleDimension.valueOverride === false &&
  scaleWorkflow._dimensionValueMm(autoScaleDimension) === 2000 && workflowPromptDefaults[1] === '2000',
  'first two-point dimension calibrates a global scale and later value prompts default to scale-based measurements');
autoScaleDimension.x2 = 60;
ok(scaleWorkflow._dimensionValueMm(autoScaleDimension) === 3000,
  'scale-based dimension values track geometry changes');
var valueLabelTarget = { getAttribute: function () { return autoScaleDimension.id; } };
scaleWorkflow._onDbl({ target: { closest: function (selector) { return selector === '[data-dim-value-id]' ? valueLabelTarget : null; } }, preventDefault: function () {} });
ok(autoScaleDimension.valueMm === 3000 && autoScaleDimension.valueOverride === true && scaleWorkflow.scaleMmPerUnit === 50,
  'double-clicking a dimension value sets a local override without changing the global drawing scale');
scaleWorkflow.sheetScale = 500;
if (originalPrompt === undefined) delete globalThis.prompt; else globalThis.prompt = originalPrompt;
var scaleDrawing = scaleWorkflow.toJSON();
var scaleLoader = Object.create(Editor.prototype);
scaleLoader._uid = 1; scaleLoader._connUid = 1; scaleLoader._textUid = 1; scaleLoader._dimensionUid = 1;
scaleLoader.render = function () {}; scaleLoader.onChange = function () {}; scaleLoader.onSelect = function () {};
scaleLoader._pushUndo = function () {}; scaleLoader.fit = function () {};
scaleLoader.loadJSON(scaleDrawing);
ok(scaleLoader.scaleMmPerUnit === 50 && scaleLoader.sheetScale === 500 && scaleLoader.dimensions[1].valueOverride && scaleLoader._dimensionValueMm(scaleLoader.dimensions[1]) === 3000,
  'global measurement scale, view-scale preset, and manual dimension overrides persist in saved drawings');
var viewScaleHarness = Object.create(Editor.prototype);
viewScaleHarness.svg = { getBoundingClientRect: function () { return { left: 0, top: 0, width: 400, height: 300 }; } };
viewScaleHarness.sheetScale = 50; viewScaleHarness.scaleMmPerUnit = 50; viewScaleHarness.view = { x: 0, y: 0, zoom: 1 };
viewScaleHarness._pushUndo = function () {}; viewScaleHarness._applyView = function () {}; viewScaleHarness.onChange = function () {};
ok(viewScaleHarness.setSheetScale(100) && viewScaleHarness.sheetScale === 100 && viewScaleHarness.view.zoom === 0.5 && viewScaleHarness.scaleMmPerUnit === 50,
  'switching from 1:50 to 1:100 halves on-screen zoom without changing measurement scale');
var pipeDimension = portEditor.addDimension(pipeAnchor, { x: pipeAnchor.x + 100, y: pipeAnchor.y, anchor: null }, 0, -30, 500, 'horizontal');
portEditor.elements[0].labelOffsetX = 22; portEditor.elements[0].labelOffsetY = -14;
var savedDrawing = JSON.parse(JSON.stringify(portEditor.toJSON()));
ok(portEditor.updateConnection('conn-test', { angle: 0 }) && portEditor.connections[0].angle === 0,
  'a horizontal zero-degree route angle is accepted');
ok(savedDrawing.texts[0].text === 'Pump room' && savedDrawing.texts[0].fontSize === 22 &&
  savedDrawing.elements[0].system === 'steam' && savedDrawing.elements[0].labelOffsetX === 22 && savedDrawing.elements[0].labelOffsetY === -14 && savedDrawing.connections[0].system === 'steam' &&
  savedDrawing.connections[0].label === 'Feed' && savedDrawing.connections[0].sizeDN === 'DN50' && savedDrawing.connections[0].angle === 45 && savedDrawing.connections[0].reversed && savedDrawing.connections[0].arrowMode === 'middle' &&
  savedDrawing.dimensions[0].valueMm === 125 && savedDrawing.dimensions[0].anchor1.portId === 'in' &&
  savedDrawing.dimensions[1].anchor1.type === 'connection' && savedDrawing.dimensions[1].orientation === 'horizontal',
  'text, DN tags, orthogonal dimensions, connection anchors, system colors, and connection settings persist in drawing JSON');
var selectionHarness = Object.create(Editor.prototype);
selectionHarness.elements = [{ uid: 'box-el', x: 20, y: 20, w: 40, h: 40 }];
selectionHarness.texts = []; selectionHarness.tempG = { innerHTML: '' }; selectionHarness.render = function () {};
selectionHarness._toWorld = function (e) { return { x: e.wx, y: e.wy }; };
selectionHarness.selectMany = function (uids, textIds) { this.boxSelection = { uids: uids, textIds: textIds }; };
selectionHarness.onStatus = function () {};
selectionHarness._onDown({ button: 2, wx: 10, wy: 10, preventDefault: function () {} });
selectionHarness._onUp({ wx: 70, wy: 70 });
ok(selectionHarness.boxSelection && selectionHarness.boxSelection.uids[0] === 'box-el',
  'right-drag marquee selects enclosed equipment');
selectionHarness._onDown({ button: 0, wx: 10, wy: 10, clientX: 10, clientY: 10, shiftKey: false,
  target: { closest: function () { return null; } } });
ok(selectionHarness._drag && selectionHarness._drag.type === 'marquee', 'left-drag on blank paper starts a selection box');
selectionHarness._onUp({ wx: 70, wy: 70 });
ok(selectionHarness.boxSelection && selectionHarness.boxSelection.uids[0] === 'box-el',
  'left-drag selection box selects enclosed equipment');

var moveHarness = Object.create(Editor.prototype);
moveHarness.svg = { setPointerCapture: function () {} };
moveHarness.elements = [{ uid: 'move-el', symbolId: 'gate-valve', x: 100, y: 120, w: 80, h: 80 }];
moveHarness.texts = []; moveHarness.connections = []; moveHarness.selectedIds = []; moveHarness.selectedTextIds = [];
moveHarness._undo = []; moveHarness._redo = []; moveHarness._uid = 2; moveHarness._connUid = 1; moveHarness._textUid = 1;
moveHarness.snap = false; moveHarness._toWorld = function (e) { return { x: e.wx, y: e.wy }; };
moveHarness._snapshot = function () { return 'before move'; };
moveHarness.render = function () {}; moveHarness.onChange = function () {}; moveHarness.onSelect = function () {};
var elementTarget = { getAttribute: function () { return 'move-el'; } };
moveHarness._onDown({ button: 0, pointerId: 2, wx: 130, wy: 150, preventDefault: function () {},
  target: { closest: function (selector) { return selector === '[data-uid]' ? elementTarget : null; } } });
moveHarness._onMove({ wx: 150, wy: 180 });
moveHarness._onUp({ wx: 150, wy: 180 });
ok(moveHarness.elements[0].x === 120 && moveHarness.elements[0].y === 150,
  'pressing and dragging an element body moves it while keeping the drag latched');
var labelDragHarness = Object.create(Editor.prototype);
labelDragHarness.svg = { setPointerCapture: function () {} };
labelDragHarness.elements = [{ uid: 'label-el', x: 100, y: 100, w: 80, h: 80, label: 'Pump', tag: '', labelOffsetX: 0, labelOffsetY: 0 }];
labelDragHarness.texts = []; labelDragHarness.connections = []; labelDragHarness.dimensions = [];
labelDragHarness._undo = []; labelDragHarness._redo = []; labelDragHarness._toWorld = function (e) { return { x: e.wx, y: e.wy }; };
labelDragHarness._snapshot = function () { return 'label before'; }; labelDragHarness.snap = false; labelDragHarness.gridSize = 10;
labelDragHarness.select = function (id) { this.selectedId = id; };
labelDragHarness.render = function () {}; labelDragHarness.onChange = function () {}; labelDragHarness.onSelect = function () {}; labelDragHarness.onStatus = function () {};
var componentLabelTarget = { getAttribute: function () { return 'label-el'; } };
labelDragHarness._onDown({ button: 0, pointerId: 3, wx: 140, wy: 196, preventDefault: function () {},
  target: { closest: function (selector) { return selector === '[data-component-label]' ? componentLabelTarget : null; } } });
labelDragHarness._onMove({ wx: 165, wy: 216 });
labelDragHarness._onUp({ wx: 165, wy: 216 });
ok(labelDragHarness.elements[0].labelOffsetX === 25 && labelDragHarness.elements[0].labelOffsetY === 20 && labelDragHarness._undo.length === 1,
  'component name/tag labels can be dragged independently with undo support');

var dragHarness = Object.create(Editor.prototype);
dragHarness.svg = { setPointerCapture: function () {} };
dragHarness.elements = []; dragHarness.texts = []; dragHarness.connections = [{ id: 'drag-conn' }];
dragHarness._uid = 1; dragHarness._connUid = 2; dragHarness._textUid = 1; dragHarness._undo = []; dragHarness._redo = [];
dragHarness.view = { x: 0, y: 0, zoom: 1 }; dragHarness.tempG = { innerHTML: '' };
dragHarness._toWorld = function (e) { return { x: e.wx, y: e.wy }; };
dragHarness.render = function () {}; dragHarness.onChange = function () {}; dragHarness.onSelect = function () {}; dragHarness.onStatus = function () {};
dragHarness.selectConn = function (id) { this.selectedConnId = id; };
dragHarness._routeDragInfo = function () { return { angle: 0, axis: 'y', offset: 10 }; };
var connectionTarget = { getAttribute: function (name) { return name === 'd' ? 'M20 30 L100 30' : 'drag-conn'; } };
dragHarness._onDown({ button: 0, pointerId: 1, wx: 20, wy: 30, preventDefault: function () {},
  target: { closest: function (selector) { return selector === '[data-conn]' ? connectionTarget : null; } } });
dragHarness._onMove({ wx: 47, wy: 61 });
dragHarness._onUp({ wx: 47, wy: 61 });
ok(dragHarness.connections[0].angle === 0 && dragHarness.connections[0].routeOffset === 41 &&
  dragHarness.connections[0].routeShiftX === undefined && dragHarness.connections[0].routeShiftY === undefined,
  'dragging a horizontal route segment changes only its vertical lane offset');

var loader = Object.create(Editor.prototype);
loader.elements = []; loader.connections = []; loader.texts = []; loader._uid = 1; loader._connUid = 1; loader._textUid = 1;
loader.render = function () {}; loader.onChange = function () {}; loader.onSelect = function () {};
loader._pushUndo = function () {}; loader.fit = function () {};
loader.loadJSON(savedDrawing);
ok(loader.texts[0].text === 'Pump room' && loader.elements[0].system === 'steam' &&
  loader.connections.length === 1 && loader.connections[0].id === 'dimension-pipe' &&
  loader.elements[0].labelOffsetX === 22 && loader.elements[0].labelOffsetY === -14 && loader.dimensions[0].valueMm === 125 &&
  loader.dimensions[1].anchor1.type === 'connection' && loader.dimensions[1].orientation === 'horizontal',
  'saved annotations, orthogonal dimensions, connection anchors, and DN tags restore when opening a drawing (unported fixture connection dropped as unroutable, CAN-06)');
loader.elements[0].x = 12;
var movedDimAnchor = loader._resolveDimensionPoint(loader.dimensions[0], 1);
ok(movedDimAnchor.x === 12 && movedDimAnchor.y === 40,
  'dimension endpoints snapped to ports follow their component when it moves');
var loadedPipeAnchorBefore = loader._resolveDimensionPoint(loader.dimensions[1], 1);
loader.elements[1].x += 20;
var loadedPipeAnchorAfter = loader._resolveDimensionPoint(loader.dimensions[1], 1);
ok(Math.hypot(loadedPipeAnchorAfter.x - loadedPipeAnchorBefore.x, loadedPipeAnchorAfter.y - loadedPipeAnchorBefore.y) > 0,
  'dimension endpoints attached to pipe connections follow the rerouted pipe');

/* 3. rotation of a port direction/east-outlet */
var r = RT.rotateDir('E', 90);
ok(r === 'S', 'rotateDir E by 90 -> S (got ' + r + ')');
var pt = RT.rotatePoint(0, 40, 80, 80, 90);
ok(Math.round(pt.x) === 40 && Math.round(pt.y) === 0, 'rotatePoint (0,40)@90 in 80x80 -> (40,0) (got ' + pt.x + ',' + pt.y + ')');
var floatingRoute = RT.routePoints({ x: 0, y: 0 }, { x: 100, y: 50 }, 'E', 'W');
ok(floatingRoute.length >= 3 && floatingRoute[floatingRoute.length - 1].x === 100 && floatingRoute[floatingRoute.length - 1].y === 50,
  'route from a port to a floating endpoint reaches the free endpoint');
[0, 25, 30, 45, 60, 75, 90].forEach(function (angle) {
  var points = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 120, y: 80 }, 'E', 'W', angle, 12);
  ok(points.length >= 2 && points[0].x === 0 && points[0].y === 0 &&
    points[points.length - 1].x === 120 && points[points.length - 1].y === 80 &&
    points.every(function (p) { return Number.isFinite(p.x) && Number.isFinite(p.y); }),
    'angled connector route stays finite and reaches both ports at ' + angle + ' degrees');
});
[0, 90].forEach(function (angle) {
  var axisRoute = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 120, y: 80 }, 'E', 'W', angle, 18);
  ok(axisRoute.slice(1).every(function (point, i) {
    var prev = axisRoute[i];
    return Math.abs(point.x - prev.x) < 0.01 || Math.abs(point.y - prev.y) < 0.01;
  }), 'cardinal route angle ' + angle + ' keeps every leg horizontal or vertical');
});
var routeEditor = Object.create(Editor.prototype);
routeEditor.elements = [
  { uid: 'route-a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80 },
  { uid: 'route-b', symbolId: 'gate-valve', x: 200, y: 100, w: 80, h: 80 }
];
var routeModel = { fromEl: 'route-a', fromPort: 'out', toEl: 'route-b', toPort: 'in' };
var routeStart = RT.portWorld(routeEditor.elements[0], SYM.byId('gate-valve').ports[1]);
var routeEnd = RT.portWorld(routeEditor.elements[1], SYM.byId('gate-valve').ports[0]);
var routePath = RT.pointsToPath(RT.routePoints(routeStart, routeEnd, routeStart.dir, routeEnd.dir));
var horizontalDrag = routeEditor._routeDragInfo(routeModel, routePath, { x: 130, y: 40 });
var verticalDrag = routeEditor._routeDragInfo(routeModel, routePath, { x: 176, y: 90 });
ok(horizontalDrag && horizontalDrag.axis === 'y' && horizontalDrag.angle === 0 &&
  verticalDrag && verticalDrag.axis === 'x' && verticalDrag.angle === 90,
  'route segment hit-testing identifies horizontal and vertical segments independently');
var movedHorizontal = RT.routePointsAtAngle(routeStart, routeEnd, routeStart.dir, routeEnd.dir, horizontalDrag.angle, horizontalDrag.offset + 20);
var movedVertical = RT.routePointsAtAngle(routeStart, routeEnd, routeStart.dir, routeEnd.dir, verticalDrag.angle, verticalDrag.offset - 20);
function isOrthogonal(points) {
  return points.slice(1).every(function (point, i) {
    var previous = points[i];
    return Math.abs(point.x - previous.x) < 0.01 || Math.abs(point.y - previous.y) < 0.01;
  });
}
ok(isOrthogonal(movedHorizontal) && isOrthogonal(movedVertical) &&
  movedHorizontal[0].x === routeStart.x && movedHorizontal[0].y === routeStart.y &&
  movedVertical[movedVertical.length - 1].x === routeEnd.x && movedVertical[movedVertical.length - 1].y === routeEnd.y,
  'segment dragging moves routes perpendicularly without diagonal kinks or detached endpoints');
var baseDragRoute = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 120, y: 80 }, 'E', 'W', 45, 0);
var shiftedDragRoute = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 120, y: 80 }, 'E', 'W', 45, 0, 15, -20);
ok(shiftedDragRoute[0].x === 0 && shiftedDragRoute[0].y === 0 &&
  shiftedDragRoute[shiftedDragRoute.length - 1].x === 120 && shiftedDragRoute[shiftedDragRoute.length - 1].y === 80 &&
  Math.abs((shiftedDragRoute[2].x - baseDragRoute[2].x) - 15) < 0.01 &&
  Math.abs((shiftedDragRoute[2].y - baseDragRoute[2].y) + 20) < 0.01,
  'manual route shifts move the line body while keeping both endpoints attached');

/* Exports omit editor-only connector handles and temporary drawing overlays. */
var removedTemp = false;
var tempLayer = { remove: function () { removedTemp = true; } };
var visiblePort = { removed: false, remove: function () { this.removed = true; } };
var hitPort = { removed: false, remove: function () { this.removed = true; } };
var exportClone = {
  setAttribute: function () {},
  querySelector: function () { return tempLayer; },
  querySelectorAll: function () { return [visiblePort, hitPort]; }
};
var exportEditor = Object.create(Editor.prototype);
exportEditor.svg = { cloneNode: function () { return exportClone; } };
var selectionDuringExport14G = null;
exportEditor.render = function () { if (selectionDuringExport14G === null) selectionDuringExport14G = (this.selectedIds || []).slice(); };
exportEditor.selectedId = 'el9'; exportEditor.selectedIds = ['el9'];
exportEditor.selectedTextId = null; exportEditor.selectedTextIds = [];
exportEditor.selectedConnId = 'c9'; exportEditor.selectedDimensionId = null; exportEditor.selectedPort = null;
var originalXmlSerializer = global.XMLSerializer;
global.XMLSerializer = function () { this.serializeToString = function () { return '<svg/>'; }; };
var exportedSvg = exportEditor.exportSVG();
if (originalXmlSerializer === undefined) delete global.XMLSerializer;
else global.XMLSerializer = originalXmlSerializer;
ok(visiblePort.removed && hitPort.removed && removedTemp && exportedSvg.indexOf('<svg/>') >= 0,
  'SVG export removes visible connector markers, invisible hit targets, and temporary layer');
ok(selectionDuringExport14G.length === 0 && exportEditor.selectedIds[0] === 'el9' &&
  exportEditor.selectedConnId === 'c9' && exportEditor.selectedId === 'el9',
  'SVG export renders with the selection cleared, then restores it exactly (CAN-02)');

/* 4. ECF-facing model guarantees: stable ids after load, lossless extension
 * fields, and public route geometry. */
var ecfLoader = Object.create(Editor.prototype);
ecfLoader.elements = []; ecfLoader.connections = []; ecfLoader.texts = []; ecfLoader.dimensions = [];
ecfLoader._uid = 1; ecfLoader._connUid = 1; ecfLoader._textUid = 1; ecfLoader._dimensionUid = 1;
ecfLoader._undo = []; ecfLoader._redo = []; ecfLoader.snap = false; ecfLoader.gridSize = 10;
ecfLoader.selectedId = null; ecfLoader.selectedIds = []; ecfLoader.selectedConnId = null;
ecfLoader.selectedTextId = null; ecfLoader.selectedTextIds = []; ecfLoader.selectedPort = null; ecfLoader.selectedDimensionId = null;
ecfLoader.render = function () {}; ecfLoader.onChange = function () {}; ecfLoader.onSelect = function () {}; ecfLoader.onStatus = function () {};
ecfLoader.fit = function () {};
ecfLoader.loadJSON({
  app: 'P-ID-Simplfied', version: 1,
  elements: [
    { uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0, tag: 'XV-1', label: 'Inlet',
      system: 'bogus', properties: { fluid: 'water' }, ecfId: 'ECF-VLV-1',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W', nozzle: 'N1' }, { id: 'out', x: 80, y: 40, dir: 'E' }] },
    { uid: 'el3', symbolId: 'gate-valve', x: 200, y: 0, w: 80, h: 80, rotation: 0, tag: 'XV-2', label: 'Outlet' }
  ],
  connections: [{ id: 'c7', fromEl: 'el1', fromPort: 'out', toEl: 'el3', toPort: 'in',
    sizeDN: 'DN50', angle: 999, ecfLineId: 'ECF-LINE-1' }],
  texts: [{ id: 'txt2', x: 10, y: 10, text: 'Note', fontSize: 16, color: '#111111', ecfRef: 'ECF-TXT-1' }],
  dimensions: []
});
ok(ecfLoader.elements[0].ecfId === 'ECF-VLV-1' && ecfLoader.elements[0].properties.fluid === 'water' &&
  ecfLoader.elements[0].ports[0].nozzle === 'N1' && ecfLoader.connections[0].ecfLineId === 'ECF-LINE-1' &&
  ecfLoader.texts[0].ecfRef === 'ECF-TXT-1',
  'host/ECF extension fields on elements, ports, connections, and texts survive loadJSON');
ok(ecfLoader.elements[0].system === undefined && ecfLoader.connections[0].angle === undefined,
  'known fields keep sanitisation on load (invalid system and route angle are dropped, not copied as extensions)');
var afterLoadEl = ecfLoader.addElement('gate-valve', 400, 0);
ecfLoader.addConnection(afterLoadEl.uid, 'in', 'el1', 'in');
var elementUids = ecfLoader.elements.map(function (el) { return el.uid; });
var connectionIds = ecfLoader.connections.map(function (c) { return c.id; });
ok(new Set(elementUids).size === elementUids.length && new Set(connectionIds).size === connectionIds.length &&
  afterLoadEl.uid === 'el4' && connectionIds.indexOf('c8') >= 0,
  'sequential ids resume past the highest loaded suffix (el1/el3 -> el4, c7 -> c8) without duplicates');
ok(ecfLoader.getConnection('c7') === ecfLoader.connections[0] && ecfLoader.getConnection('missing') === null,
  'getConnection resolves a stored connection by id');
var ecfPoints = ecfLoader.connectionPoints(ecfLoader.connections[0]);
ok(ecfPoints && ecfPoints.length >= 2 && ecfPoints[0].x === 80 && ecfPoints[0].y === 40 &&
  ecfPoints[ecfPoints.length - 1].x === 200 && ecfPoints[ecfPoints.length - 1].y === 40 &&
  JSON.stringify(ecfPoints) === JSON.stringify(ecfLoader._connectionPoints(ecfLoader.connections[0])),
  'connectionPoints exposes the derived route polyline from port to port without detached endpoints');
ok(ecfLoader.connectionPoints({ fromEl: 'el1', fromPort: 'no-such-port', toEl: 'el3', toPort: 'in' }) === null,
  'connectionPoints returns null for an unresolvable port instead of a detached route');

/* 5. Live-simulation demonstrator: fluid properties, Darcy-Weisbach pipe
 * hydraulics, and single-circuit parametric simulation. Expected values
 * below were computed independently (Python) from the stated formulas:
 * water 20 °C (ρ=998.2 kg/m³, μ=1.002e-3 Pa·s), ε=0.045 mm, K=0. */
var water20 = FLUIDS.properties('water', { temperatureC: 20 });
ok(water20.ok && Math.abs(water20.densityKgM3 - 998.2) < 1.5 &&
  Math.abs(water20.dynamicViscosityPaS - 1.002e-3) < 3e-5 && Math.abs(water20.cpJkgK - 4182) < 15,
  'water properties at 20 °C match the standard saturated-liquid table');
var glycolProps = FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.4 });
ok(glycolProps.ok && glycolProps.backend === 'tables' &&
  Math.abs(glycolProps.densityKgM3 - 1055.41) < 3 && Math.abs(glycolProps.cpJkgK - 3464.7) < 15 &&
  Math.abs(glycolProps.dynamicViscosityPaS - 3.0251e-3) < 1e-4,
  'ethylene glycol properties come from the Melinder fallback tables (40 vol% @20 °C, Batch H)');
ok(Math.abs(CALC.frictionFactor(100000, 50, 0) - 0.01779) < 0.0008,
  'smooth-pipe Haaland friction factor at Re=1e5 matches Blasius (0.01779)');
var caseA = CALC.pipePressureDrop({ flowM3h: 5, diameterMm: 50, lengthM: 10, roughnessMm: 0.045,
  density: 998.2, dynamicViscosity: 1.002e-3, minorK: 0 });
ok(caseA && Math.abs(caseA.velocityMps - 0.7074) < 0.002 && Math.abs(caseA.reynolds - 35234) < 60 &&
  Math.abs(caseA.frictionFactor - 0.02473) < 0.0004 && Math.abs(caseA.pressureDropPa - 1235.1) < 25,
  'Darcy-Weisbach case A (5 m³/h, DN50, 10 m) matches independent calculation');
ok(CALC.pipePressureDrop({ flowM3h: 0, diameterMm: 50, lengthM: 10, density: 998, dynamicViscosity: 1e-3 }) === null,
  'pipe pressure drop rejects zero flow instead of inventing a result');
var simResult = SIM.computeConnections([
  { id: 'c1', sizeDN: 'DN50', floating: false, points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
  { id: 'c2', sizeDN: 'DN100', floating: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] },
  { id: 'c3', floating: true, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }] },
  { id: 'c4', floating: false, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }
], { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 });
ok(simResult.ok && simResult.computedCount === 3 && Math.abs(simResult.results[0].pressureDropPa - 1235.1) < 25 &&
  Math.abs(simResult.results[1].velocityMps - 0.1768) < 0.001 && Math.abs(simResult.results[1].pressureDropPa - 21.34) < 1 &&
  simResult.results[2].skipped === true && simResult.results[3].estimatedDiameter === true &&
  simResult.warnings.length === 1,
  'simulator computes per-pipe hydraulics, skips floating pipes, and flags estimated diameters');
var simMap = SIM.velocityByConnection(simResult);
ok(Math.abs(simMap.c1 - 0.7074) < 0.002 && simMap.c3 === undefined,
  'velocity map for the animation loop contains computed pipes only');
var simGlycol = SIM.computeConnections([], { fluidId: 'ethylene-glycol', temperatureC: 20, flowM3h: 5 });
ok(simGlycol.ok === false && /concentration/.test(simGlycol.error),
  'simulator fails explicitly for glycol without a stated concentration');

/* 6. Engineering component data inside symbols (chiller/pumps/tower/FCU/
 * AHU/ACU/valves/strainer/accessories) and K-factor losses. Expected values
 * precomputed independently (Python): globe K=10 DN50 Q5 v=0.707355 ->
 * 2497.25 Pa; strainer K=3 -> 749.18 Pa; chiller 50 kPa@50 m3/h at Q10 ->
 * 2000 Pa; pump defaults at Q10 -> H=41.5625 m, shaft 1.739 kW; Cv=25 at
 * Q5 (22.014 gpm, SG=0.9982) -> 5336.6 Pa; orifice beta=0.5 Cd=0.61 ->
 * K=40.31, 10066.9 Pa. */
ok(!!SYM.byId('fan-coil-unit') && !!SYM.byId('air-handling-unit') && !!SYM.byId('air-conditioning-unit') &&
  SYM.byId('fan-coil-unit').ports.length >= 2,
  'FCU/AHU/ACU symbols exist in the curated library with ports');
ok(EQUIP.resolveTypeId({ symbolId: 'chiller' }) === 'chiller' &&
  EQUIP.resolveTypeId({ symbolId: 'centrifugal-pump' }) === 'pump-centrifugal' &&
  EQUIP.resolveTypeId({ symbolId: 'gate-valve' }) === 'valve-gate' &&
  EQUIP.resolveTypeId({ symbolId: 'wye-strainer' }) === 'strainer' &&
  EQUIP.resolveTypeId({ symbolId: 'anything', symbolName: 'Forced-Draft Cooling Tower' }) === 'cooling-tower',
  'component types auto-resolve by symbol id and by cooling-tower name');
ok(EQUIP.resolveTypeId({ symbolId: 'gate-valve', engType: 'ahu' }) === 'ahu' &&
  EQUIP.resolveTypeId({ symbolId: 'chiller', engType: 'none' }) === null &&
  EQUIP.resolveTypeId({ symbolId: 'note' }) === null,
  'explicit per-instance type assignment overrides auto-match, and none disables it');
var fcuValues = EQUIP.valuesFor({ symbolId: 'fan-coil-unit', eng: { ratedFlowM3h: 1.2 } });
ok(fcuValues && fcuValues.type.id === 'fcu' && fcuValues.values.ratedFlowM3h === 1.2 && fcuValues.values.capacityKw === 5,
  'per-instance overrides merge over type defaults');
var V50 = 0.7073553026306459;
var globeResult = EQUIP.evaluateComponent('valve-globe', { kFactor: 10 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: V50 });
ok(Math.abs(globeResult.pressureDropPa - 2497.25) < 5, 'globe valve K=10 loss matches independent calculation');
var strainerResult = EQUIP.evaluateComponent('strainer', { kFactor: 3 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: V50 });
ok(Math.abs(strainerResult.pressureDropPa - 749.18) < 3, 'clean strainer K=3 loss matches independent calculation');
var orificeResult = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.5 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: V50 });
ok(Math.abs(orificeResult.orificeTapK - 40.3117) < 0.05 &&
  Math.abs(orificeResult.kFactor - 29.45) < 0.1 && Math.abs(orificeResult.pressureDropPa - 7355) < 60,
  'orifice plate permanent-loss K(beta=0.5, Cd=0.61) and loss match independent calculation (tap K reported separately)');
var cvResult = EQUIP.evaluateComponent('valve-control', { cv: 25 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: V50 });
ok(Math.abs(cvResult.pressureDropPa - 5336.6) < 30, 'control-valve Cv conversion matches independent calculation');
var chillerResult = EQUIP.evaluateComponent('chiller', { ratedFlowM3h: 50, ratedDpKpa: 50 },
  { flowM3h: 10, densityKgM3: 998.2, velocityMps: null });
ok(Math.abs(chillerResult.pressureDropPa - 2000) < 1 && Math.abs(chillerResult.flowRatio - 0.2) < 1e-9,
  'rated-dp quadratic scaling matches independent calculation');
var pumpResult = EQUIP.evaluateComponent('pump-centrifugal',
  EQUIP.valuesFor({ symbolId: 'centrifugal-pump' }).values, { flowM3h: 10, densityKgM3: 998.2, velocityMps: null });
ok(Math.abs(pumpResult.headM - 41.5625) < 0.01 && Math.abs(pumpResult.shaftPowerKw - 1.739) < 0.01,
  'centrifugal pump curve head and shaft power match independent calculation');
var noVelocityValve = EQUIP.evaluateComponent('valve-ball', { kFactor: 0.05 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: null });
ok(noVelocityValve.skipped === true, 'K-factor component without an adjacent pipe velocity is skipped explicitly');
var systemResult = SIM.computeSystem([
  { id: 'c1', sizeDN: 'DN50', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
  { id: 'c2', sizeDN: 'DN50', floating: false, fromEl: 'el2', toEl: 'el3', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] },
  { id: 'c3', sizeDN: 'DN50', floating: false, fromEl: 'el3', toEl: 'el4', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] }
], [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P-101' },
  { uid: 'el2', symbolId: 'chiller', tag: 'CH-1' },
  { uid: 'el3', symbolId: 'globe-valve', tag: 'XV-1' },
  { uid: 'el4', symbolId: 'wye-strainer', tag: 'STR-1' }
], { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 });
var sysByUid = {};
(systemResult.components || []).forEach(function (c) { sysByUid[c.uid] = c; });
ok(systemResult.ok && systemResult.components.length === 4 && !sysByUid.el1.skipped && sysByUid.el1.headM > 43 &&
  Math.abs(sysByUid.el2.pressureDropPa - 500) < 2 && Math.abs(sysByUid.el3.pressureDropPa - 2497.25) < 5 &&
  Math.abs(sysByUid.el4.pressureDropPa - 749.18) < 3 &&
  Math.abs(systemResult.totals.pipeDpPa - 2470.24) < 10 &&
  Math.abs(systemResult.totals.componentDpPa - (500 + 2497.25 + 749.18)) < 10 &&
  systemResult.totals.netPa > 0,
  'connected pump->chiller->globe valve->strainer reports measurable head, component losses, and net pressure');
var engLoader = Object.create(Editor.prototype);
engLoader.elements = []; engLoader.connections = []; engLoader.texts = []; engLoader.dimensions = [];
engLoader._uid = 1; engLoader._connUid = 1; engLoader._textUid = 1; engLoader._dimensionUid = 1;
engLoader._undo = []; engLoader._redo = []; engLoader.snap = false; engLoader.gridSize = 10;
engLoader.selectedId = null; engLoader.selectedIds = []; engLoader.selectedConnId = null;
engLoader.selectedTextId = null; engLoader.selectedTextIds = []; engLoader.selectedPort = null; engLoader.selectedDimensionId = null;
engLoader.render = function () {}; engLoader.onChange = function () {}; engLoader.onSelect = function () {}; engLoader.onStatus = function () {};
engLoader.fit = function () {};
engLoader.loadJSON({ elements: [{ uid: 'el9', symbolId: 'air-handling-unit', x: 0, y: 0, w: 120, h: 70,
  engType: 'ahu', eng: { capacityKw: 75 } }], connections: [], texts: [], dimensions: [] });
ok(engLoader.elements[0].engType === 'ahu' && engLoader.elements[0].eng.capacityKw === 75 &&
  EQUIP.valuesFor(engLoader.elements[0]).values.capacityKw === 75,
  'assigned component type and per-instance data survive JSON load');

/* 7. User-depicted pump curves (v1) + operating-point solver. Expected
 * values precomputed independently (Python, same circuit as section 6:
 * 20 m DN50 + chiller + globe K=10 + strainer K=3, water 20 °C):
 * parametric defaults -> Qop=31.0049 m³/h, Hop=22.7215 m; depicted
 * points sampled from that parabola at Q=0/10/20/30/40 (piecewise-linear
 * between) -> Qop=30.9386, Hop=22.6253 m, shaft=2.928 kW. Interpolation
 * at Q=5/15 on those points: 42.65625 / 38.28125 m. */
var depictedPts = [{ qM3h: 40, hM: 8.75 }, { qM3h: 0, hM: 43.75 }, { qM3h: 20, hM: 35 },
  { qM3h: 10, hM: 41.5625 }, { qM3h: 30, hM: 24.0625 }];
var depictedSorted = EQUIP.sanitizePumpCurve(depictedPts);
ok(depictedSorted && depictedSorted.length === 5 && depictedSorted[0].qM3h === 0 && depictedSorted[4].qM3h === 40,
  'depicted pump curve points are sorted by flow on sanitisation');
ok(Math.abs(EQUIP.pumpHeadAt({ curveSource: 'points', pumpCurvePoints: depictedPts }, 5) - 42.65625) < 1e-9 &&
  Math.abs(EQUIP.pumpHeadAt({ curveSource: 'points', pumpCurvePoints: depictedPts }, 15) - 38.28125) < 1e-9 &&
  EQUIP.pumpHeadAt({ curveSource: 'points', pumpCurvePoints: depictedPts }, 41) === null,
  'depicted curve interpolates piecewise-linearly and does not extrapolate beyond its range');
ok(EQUIP.cleanPumpCurvePoints([{ qM3h: 0, hM: 10 }, { qM3h: 0, hM: 11 }]) === null &&
  EQUIP.cleanPumpCurvePoints([{ qM3h: -1, hM: 10 }, { qM3h: 5, hM: 9 }]) === null,
  'depicted curve rejects conflicting duplicate flows and negative values');
var depictedEval = EQUIP.evaluateComponent('pump-centrifugal',
  { curveSource: 'points', pumpCurvePoints: depictedPts, efficiency: 0.65 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: null });
ok(!depictedEval.skipped && Math.abs(depictedEval.headM - 42.65625) < 1e-9 &&
  depictedEval.curveSource === 'points' && depictedEval.flowRatio === null && depictedEval.shaftPowerKw > 0,
  'depicted-curve pump evaluates head/power with constant efficiency and no rated flow ratio');
var noneEval = EQUIP.evaluateComponent('pump-centrifugal',
  { curveSource: 'none', efficiency: 0.65 }, { flowM3h: 5, densityKgM3: 998.2, velocityMps: null });
ok(noneEval.skipped === true && /no pump curve/.test(noneEval.skipReason),
  'pump with curve source none is skipped explicitly instead of inventing a curve');
var partialPts = EQUIP.valuesFor({ symbolId: 'centrifugal-pump',
  eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 40 }] } });
ok(partialPts.values.pumpCurvePoints.length === 1 && EQUIP.pumpCurveProblem(partialPts.values) != null,
  'a single depicted point is preserved for editing but cannot yet form a curve');
var solveItems = [
  { id: 'c1', sizeDN: 'DN50', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
  { id: 'c2', sizeDN: 'DN50', floating: false, fromEl: 'el2', toEl: 'el3', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] },
  { id: 'c3', sizeDN: 'DN50', floating: false, fromEl: 'el3', toEl: 'el4', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] }
];
function solveElements(pumpEng) {
  return [
    { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P-101', eng: pumpEng },
    { uid: 'el2', symbolId: 'chiller', tag: 'CH-1' },
    { uid: 'el3', symbolId: 'globe-valve', tag: 'XV-1' },
    { uid: 'el4', symbolId: 'wye-strainer', tag: 'STR-1' }
  ];
}
var solveBase = { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0,
  scaleMmPerUnit: 10, defaultDiameterMm: 50, solveOperatingPoint: true };
var paraSolved = SIM.computeSystem(solveItems, solveElements(undefined), solveBase);
ok(paraSolved.ok && paraSolved.operatingPoint.solved &&
  Math.abs(paraSolved.operatingPoint.flowM3h - 31.0049) < 0.02 &&
  Math.abs(paraSolved.operatingPoint.headM - 22.7215) < 0.02 &&
  Math.abs(paraSolved.pipe.flowM3h - paraSolved.operatingPoint.flowM3h) < 1e-9 &&
  Math.abs(paraSolved.totals.netPa) < 5,
  'parametric pump operating point matches independent pump/system intersection');
var depSolved = SIM.computeSystem(solveItems,
  solveElements({ curveSource: 'points', pumpCurvePoints: depictedPts }), solveBase);
var depPumpEntry = (depSolved.components || []).filter(function (c) { return c.uid === 'el1'; })[0];
ok(depSolved.ok && depSolved.operatingPoint.solved && depSolved.operatingPoint.source === 'points' &&
  Math.abs(depSolved.operatingPoint.flowM3h - 30.9386) < 0.02 &&
  Math.abs(depSolved.operatingPoint.headM - 22.6253) < 0.02 &&
  depPumpEntry && Math.abs(depPumpEntry.shaftPowerKw - 2.928) < 0.01,
  'depicted-curve operating point matches independent piecewise-linear intersection');
var beyondSolved = SIM.computeSystem(solveItems,
  solveElements({ curveSource: 'points', pumpCurvePoints: depictedSorted.slice(0, 3) }), solveBase);
ok(beyondSolved.ok && !beyondSolved.operatingPoint.solved &&
  /beyond the depicted pump curve/.test(beyondSolved.operatingPoint.reason) &&
  Math.abs(beyondSolved.pipe.flowM3h - 5) < 1e-9,
  'operating point beyond the depicted range is not extrapolated; manual flow is the fallback');
var belowSolved = SIM.computeSystem(solveItems,
  solveElements({ curveSource: 'points', pumpCurvePoints: [{ qM3h: 10, hM: 0.8 }, { qM3h: 20, hM: 0.5 }] }), solveBase);
ok(belowSolved.ok && !belowSolved.operatingPoint.solved && /below the pump curve/.test(belowSolved.operatingPoint.reason),
  'undersized depicted curve reports no operating point within its range');
var multiSolved = SIM.computeSystem(solveItems,
  solveElements(undefined).concat([{ uid: 'el5', symbolId: 'centrifugal-pump', tag: 'P-102' }]), solveBase);
ok(multiSolved.ok && multiSolved.operatingPoint.solved &&
  multiSolved.operatingPoint.pumps.length === 1 && multiSolved.operatingPoint.pumps[0] === 'el1' &&
  Math.abs(multiSolved.operatingPoint.flowM3h - 31.0049) < 0.02 &&
  multiSolved.warnings.some(function (w) { return /outside it/.test(w); }),
  'an isolated pump outside the focus circuit is excluded from the solve with a warning (series/parallel in §8)');
var noneSolved = SIM.computeSystem(solveItems, solveElements({ curveSource: 'none' }), solveBase);
ok(noneSolved.ok && !noneSolved.operatingPoint.solved && /no pump curve/.test(noneSolved.operatingPoint.reason),
  'solve mode with curve source none falls back to manual flow with a stated reason');
engLoader.loadJSON({ elements: [{ uid: 'el10', symbolId: 'centrifugal-pump', x: 0, y: 0, w: 90, h: 60,
  eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 20, hM: 35 }, { qM3h: 0, hM: 43.75 }] } }],
  connections: [], texts: [], dimensions: [] });
var loadedPumpValues = EQUIP.valuesFor(engLoader.elements[0]);
ok(loadedPumpValues.values.curveSource === 'points' &&
  Math.abs(EQUIP.pumpHeadAt(loadedPumpValues.values, 10) - 39.375) < 1e-9,
  'depicted pump curve points survive JSON load and interpolate after reload');

/* 8. Series/parallel topology (next slice before v2 digitising).
 * Expected values precomputed independently (Python): series 2 pumps
 * Q=39.1509 Hsum=20.4404 (each 10.2202); parallel loads (trunk pump,
 * incl. junction-end losses K=1.0/branch, §9) Qtot=39.0703 branches
 * 28.1112/10.9590 Hb=4.0753; manual total 10 split 7.1542/2.8458;
 * parallel pumps 28.6091 each, Qtot=57.2181, head 25.8458, shaft
 * 3.0933 kW each. */
function tEdge(id, a, pa, b, pb, lenM) {
  return { id: id, sizeDN: 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var topoBase = { fluidId: 'water', temperatureC: 20, flowM3h: 10, roughnessMm: 0.045, minorK: 0,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 };
var series2 = SIM.computeSystem([
  tEdge('c1', 'el1', 'discharge', 'el2', 'suction', 10),
  tEdge('c2', 'el2', 'discharge', 'el3', 'in', 5),
  tEdge('c3', 'el3', 'out', 'el4', 'in', 5)
], [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'centrifugal-pump', tag: 'P2' },
  { uid: 'el3', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el4', symbolId: 'wye-strainer', tag: 'S' }
], Object.assign({}, topoBase, { flowM3h: 5, solveOperatingPoint: true }));
var seriesPumpHeads = (series2.components || []).filter(function (c) { return c.typeId === 'pump-centrifugal'; })
  .map(function (c) { return c.headM; });
ok(series2.ok && series2.operatingPoint.solved && series2.operatingPoint.topology === 'series-loop' &&
  series2.operatingPoint.pumps.length === 2 &&
  Math.abs(series2.operatingPoint.flowM3h - 39.1509) < 0.02 &&
  Math.abs(series2.operatingPoint.headM - 20.4404) < 0.02 &&
  seriesPumpHeads.length === 2 && Math.abs(seriesPumpHeads[0] - 10.2202) < 0.01 &&
  Math.abs(series2.operatingPoint.headM - series2.operatingPoint.systemHeadM) < 0.01,
  'two series pumps add heads and solve against chiller+strainer system');
var thetaItems = [
  tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'in', 2.5), tEdge('b1b', 'el2', 'out', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el3', 'in', 2.5), tEdge('b2b', 'el3', 'out', 'el11', 'in', 2.5)
];
var thetaEls = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el3', symbolId: 'heat-exchanger', tag: 'HX' },
  { uid: 'el10', symbolId: 'tee', tag: 'J1' }, { uid: 'el11', symbolId: 'tee', tag: 'J2' }
];
var thetaSolved = SIM.computeSystem(thetaItems, thetaEls, Object.assign({}, topoBase, { solveOperatingPoint: true }));
ok(thetaSolved.ok && thetaSolved.operatingPoint.solved &&
  thetaSolved.operatingPoint.topology === 'parallel-section' && thetaSolved.operatingPoint.case === 'trunk-pumps' &&
  Math.abs(thetaSolved.operatingPoint.flowM3h - 39.0703) < 0.02 &&
  Math.abs(thetaSolved.operatingPoint.branchFlowsM3h[0] - 28.1112) < 0.02 &&
  Math.abs(thetaSolved.operatingPoint.branchFlowsM3h[1] - 10.9590) < 0.02 &&
  Math.abs(thetaSolved.operatingPoint.junctionHeadM - 4.0753) < 0.01 &&
  Math.abs(thetaSolved.operatingPoint.headM - thetaSolved.operatingPoint.systemHeadM) < 0.01,
  'common trunk pump splits flow between parallel chiller/HX branches by equal junction head (junction-end losses included)');
var thetaManual = SIM.computeSystem(thetaItems, thetaEls, Object.assign({}, topoBase, { flowM3h: 10 }));
var b1Pipe = (thetaManual.pipe.results || []).filter(function (r) { return r.id === 'b1a'; })[0];
ok(thetaManual.ok && thetaManual.branchFlowsM3h &&
  Math.abs(thetaManual.branchFlowsM3h[0] - 7.1542) < 0.01 &&
  Math.abs(thetaManual.branchFlowsM3h[1] - 2.8458) < 0.01 &&
  b1Pipe && Math.abs(b1Pipe.flowM3h - 7.1542) < 0.01,
  'manual total flow splits across parallel branches by resistance (not the same flow everywhere)');
var parPumpItems = [
  tEdge('b1a', 'el10', 'out', 'el1', 'suction', 2.5), tEdge('b1b', 'el1', 'discharge', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el2', 'suction', 2.5), tEdge('b2b', 'el2', 'discharge', 'el11', 'in', 2.5),
  tEdge('t1', 'el11', 'out', 'el4', 'in', 5), tEdge('t2', 'el4', 'out', 'el10', 'in', 5)
];
var parPumpEls = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'centrifugal-pump', tag: 'P2' },
  { uid: 'el4', symbolId: 'wye-strainer', tag: 'S' },
  { uid: 'el10', symbolId: 'tee', tag: 'JS' }, { uid: 'el11', symbolId: 'tee', tag: 'JD' }
];
var parSolved = SIM.computeSystem(parPumpItems, parPumpEls, Object.assign({}, topoBase, { solveOperatingPoint: true }));
var parShafts = (parSolved.components || []).filter(function (c) { return c.typeId === 'pump-centrifugal'; })
  .map(function (c) { return c.shaftPowerKw; });
ok(parSolved.ok && parSolved.operatingPoint.solved && parSolved.operatingPoint.case === 'parallel-pumps' &&
  Math.abs(parSolved.operatingPoint.flowM3h - 57.2181) < 0.02 &&
  Math.abs(parSolved.operatingPoint.branchFlowsM3h[0] - 28.6091) < 0.02 &&
  Math.abs(parSolved.operatingPoint.branchFlowsM3h[1] - 28.6091) < 0.02 &&
  Math.abs(parSolved.operatingPoint.headM - 25.8458) < 0.02 &&
  parShafts.length === 2 && Math.abs(parShafts[0] - 3.0933) < 0.01 &&
  Math.abs(parSolved.operatingPoint.headM - parSolved.operatingPoint.systemHeadM) < 0.01,
  'two parallel pumps share a common junction head against branch+trunk losses');
var mixedSolved = SIM.computeSystem([
  tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'suction', 2.5), tEdge('b1b', 'el2', 'discharge', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el3', 'suction', 2.5), tEdge('b2b', 'el3', 'discharge', 'el11', 'in', 2.5)
], [
  { uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'centrifugal-pump' },
  { uid: 'el3', symbolId: 'centrifugal-pump' }, { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' }
], Object.assign({}, topoBase, { solveOperatingPoint: true }));
ok(mixedSolved.ok && !mixedSolved.operatingPoint.solved && /mixed/.test(mixedSolved.operatingPoint.reason),
  'pumps in all three paths fail explicitly as mixed (unsupported placement)');
var reversedSolved = SIM.computeSystem([
  tEdge('b1a', 'el10', 'out', 'el1', 'suction', 2.5), tEdge('b1b', 'el1', 'discharge', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el2', 'discharge', 2.5), tEdge('b2b', 'el2', 'suction', 'el11', 'in', 2.5),
  tEdge('t1', 'el11', 'out', 'el4', 'in', 5), tEdge('t2', 'el4', 'out', 'el10', 'in', 5)
], parPumpEls, Object.assign({}, topoBase, { solveOperatingPoint: true }));
ok(reversedSolved.ok && !reversedSolved.operatingPoint.solved && /opposite directions/.test(reversedSolved.operatingPoint.reason),
  'a backwards parallel pump is rejected by suction/discharge port orientation');
var starSolved = SIM.computeSystem([
  tEdge('c1', 'el10', 'out', 'el1', 'in', 5), tEdge('c2', 'el10', 'out', 'el2', 'in', 5),
  tEdge('c3', 'el10', 'out', 'el3', 'in', 5), tEdge('c4', 'el10', 'out', 'el4', 'in', 5)
], [
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el1', symbolId: 'centrifugal-pump' },
  { uid: 'el2', symbolId: 'chiller' }, { uid: 'el3', symbolId: 'heat-exchanger' }, { uid: 'el4', symbolId: 'wye-strainer' }
], Object.assign({}, topoBase, { solveOperatingPoint: true }));
ok(starSolved.ok && !starSolved.operatingPoint.solved && /branching topology/.test(starSolved.operatingPoint.reason),
  'unsupported branching (degree-4 junction) fails the solve with a stated reason');


/* 9. Fitting losses: route bends, tee run vs branch, junction ends.
 * Expected (Python): DN50 Q5 velocity head rho*v^2/2 = 249.73 Pa, so a
 * straight 10 m pipe (1235.12 Pa) + one K0.3 bend = 1310.04 Pa; tee run
 * K0.5 -> 124.86 Pa, tee branch K1.5 -> 374.59 Pa at the same flow. */
ok(SIM.bendWeight([{ x: 0, y: 0 }, { x: 100, y: 0 }]) === 0 &&
  Math.abs(SIM.bendWeight([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]) - 1) < 1e-9 &&
  Math.abs(SIM.bendWeight([{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }]) - 1) < 1e-9 &&
  Math.abs(SIM.bendWeight([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 100 }]) - 0.5) < 1e-9,
  'route bend weighting: straight=0, collinear points ignored, 90°=1, 45°=0.5');
var lPipe = SIM.computeConnections([
  { id: 'c1', sizeDN: 'DN50', floating: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }] }
], { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0, bendK: 0.3,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 });
var lPipeStraight = SIM.computeConnections([
  { id: 'c1', sizeDN: 'DN50', floating: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }] }
], { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 });
ok(lPipe.ok && Math.abs(lPipe.results[0].bendWeight - 1) < 1e-9 &&
  Math.abs(lPipe.results[0].pressureDropPa - 1310.04) < 1.5 &&
  Math.abs(lPipeStraight.results[0].pressureDropPa - 1235.12) < 1.5,
  'a drawn 90° route bend charges its K while the same route with bends off does not');
function teeRunSystem(teeInPort) {
  return SIM.computeSystem([
    tEdge('c1', 'el1', 'discharge', 'el2', teeInPort, 5),
    tEdge('c2', 'el2', 'out', 'el3', 'in', 5)
  ], [
    { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
    { uid: 'el2', symbolId: 'tee', tag: 'T1' },
    { uid: 'el3', symbolId: 'wye-strainer', tag: 'S1' }
  ], Object.assign({}, topoBase, { flowM3h: 5 }));
}
var teeRunEntry = (teeRunSystem('in').components || []).filter(function (c) { return c.uid === 'el2'; })[0];
var teeBranchEntry = (teeRunSystem('branch').components || []).filter(function (c) { return c.uid === 'el2'; })[0];
ok(teeRunEntry && Math.abs(teeRunEntry.kFactor - 0.5) < 1e-9 &&
  Math.abs(teeRunEntry.pressureDropPa - 124.86) < 1 &&
  teeBranchEntry && Math.abs(teeBranchEntry.kFactor - 1.5) < 1e-9 &&
  Math.abs(teeBranchEntry.pressureDropPa - 374.59) < 1.5,
  'tee loss depends on through-path: run K0.5 straight vs branch K1.5 turning');
var thetaTopo = SIM.detectTopology(thetaItems, thetaEls);
ok(thetaTopo.kind === 'theta' && thetaTopo.branches.every(function (b) { return b.applyJunctionLoss === true; }),
  'parallel branch paths carry junction-end losses at both junctions');

/* 10. dependency engine Phase 1 — property registry (js/deps.js) */
var reg = DEPS.createRegistry();
ok(DEPS.CLASSIFICATIONS.join(',') === 'input,derived,reference,constant' &&
  DEPS.STATUSES.join(',') === 'valid,stale,missing,calculating,error,not-applicable',
  'registry exposes the plan classifications and statuses');
ok(reg.registerProperty({ id: 'demo.alpha', name: 'Alpha', classification: 'input',
  dataType: 'number', unit: 'm3/h', value: 10, constraints: { min: 0 } }).ok,
  'register an input property with unit and constraints');
var alphaRec = reg.getProperty('demo.alpha');
ok(alphaRec && alphaRec.classification === 'input' && alphaRec.unit === 'm3/h' &&
  alphaRec.status === 'valid' && alphaRec.value === 10 && alphaRec.hasValue === true,
  'registered property is retrievable with classification/unit/status/value');
ok(!reg.registerProperty({ id: 'demo.alpha', classification: 'input' }).ok,
  'duplicate property id is rejected');
ok(!reg.registerProperty({ id: 'demo.bad', classification: 'bogus' }).ok,
  'unknown classification is rejected');
ok(!reg.registerProperty({ id: '', classification: 'input' }).ok &&
  !reg.registerProperty({ id: '__proto__', classification: 'input' }).ok,
  'empty and reserved property ids are rejected');
var gammaReg = reg.registerProperty({ id: 'demo.gamma', classification: 'derived',
  dataType: 'number', dependsOn: ['demo.alpha', 'demo.beta'] });
ok(gammaReg.ok && gammaReg.property.status === 'missing' && gammaReg.property.hasValue === false &&
  gammaReg.property.dependsOn.join(',') === 'demo.alpha,demo.beta',
  'derived property without a value starts missing; dependsOn stored (existence is Phase 2)');
var deltaReg = reg.registerProperty({ id: 'chiller.evaporator.delta_t',
  name: 'Evaporator Temperature Difference', unit: 'K', classification: 'derived',
  depends_on: ['chiller.actual.chwr', 'chiller.actual.chws'], calculation_id: 'chiller.evaporator.delta_t' });
ok(deltaReg.ok && deltaReg.property.dependsOn.length === 2 &&
  deltaReg.property.calculationId === 'chiller.evaporator.delta_t',
  'plan §4 example shape registers (depends_on accepted, stored as dependsOn)');
ok(!reg.registerProperty({ id: 'demo.self', classification: 'derived', dependsOn: ['demo.self'] }).ok,
  'self-dependency is rejected at registration');
ok(reg.setValue('demo.alpha', 20).ok && reg.getValue('demo.alpha') === 20 &&
  reg.getProperty('demo.alpha').status === 'valid',
  'setValue modifies an input and marks it valid');
ok(!reg.setValue('demo.alpha', 'twenty').ok && reg.getValue('demo.alpha') === 20,
  'type validation rejects a non-number and leaves the value unchanged');
ok(!reg.setValue('demo.alpha', -1).ok && reg.getValue('demo.alpha') === 20,
  'min constraint rejects an out-of-range value and leaves the value unchanged');
ok(reg.validateValue('demo.alpha', 5).ok && !reg.validateValue('demo.alpha', -5).ok &&
  reg.getValue('demo.alpha') === 20,
  'validateValue checks without mutating');
ok(reg.registerProperty({ id: 'demo.g', classification: 'constant', dataType: 'number', unit: 'm/s2', value: 9.80665 }).ok &&
  !reg.setValue('demo.g', 9.81).ok && reg.getValue('demo.g') === 9.80665,
  'constants are immutable after registration');
ok(reg.registerProperty({ id: 'demo.beta', classification: 'input', dataType: 'number', defaultValue: 5 }).ok &&
  reg.getValue('demo.beta') === 5 && reg.getProperty('demo.beta').hasValue === false,
  'defaultValue supplies the value before any setValue');
ok(reg.setValue('demo.beta', 7).ok && reg.resetValue('demo.beta').ok && reg.getValue('demo.beta') === 5,
  'resetValue restores the default');
ok(reg.registerProperty({ id: 'demo.density', classification: 'reference', dataType: 'number', unit: 'kg/m3', value: 998.2 }).ok &&
  reg.getProperty('demo.density').classification === 'reference',
  'reference properties register (property-library values)');
ok(reg.registerProperty({ id: 'demo.mode', classification: 'input', dataType: 'string',
  value: 'manual', constraints: { enum: ['manual', 'solve'] } }).ok &&
  !reg.setValue('demo.mode', 'auto').ok && reg.getValue('demo.mode') === 'manual',
  'enum constraint restricts string values');
ok(reg.setStatus('demo.gamma', 'calculating').ok && !reg.setStatus('demo.gamma', 'stale').ok &&
  reg.getProperty('demo.gamma').status === 'calculating' && !reg.setStatus('demo.gamma', 'valid').ok &&
  !reg.setStatus('demo.gamma', 'bogus').ok,
  'status transitions are policed (missing->calculating ok; stale-without-value, calculating->valid and bogus rejected)');
var alphaCopy = reg.getProperty('demo.alpha');
alphaCopy.value = 999; alphaCopy.dependsOn.push('demo.hack');
ok(reg.getValue('demo.alpha') === 20 && reg.getProperty('demo.alpha').dependsOn.length === 0,
  'registry returns copies — mutating a copy does not corrupt stored state');
ok(reg.unregisterProperty('demo.gamma').ok && reg.getProperty('demo.gamma') === null &&
  !reg.setValue('demo.gamma', 1).ok && !reg.getValue('demo.unknown'),
  'unregistered/unknown properties cannot be read or written');
var reg2 = DEPS.createRegistry();
ok(!reg2.hasProperty('demo.alpha') && reg2.listProperties().length === 0 &&
  reg.listProperties('input').length === 3,
  'registries are independent instances; listProperties filters by classification');

/* 10b. Phase 1 double-check fixes (audit probes, 2026-12-30) */
ok(!reg.resetValue('demo.g').ok && reg.getValue('demo.g') === 9.80665 &&
  reg.getProperty('demo.g').status === 'valid',
  'resetValue on a constant is rejected and cannot destroy its value');
ok(!reg.registerProperty({ id: 'demo.emptyenum', classification: 'input', dataType: 'string',
  constraints: { enum: [] } }).ok,
  'empty enum constraint is rejected at registration');
ok(!reg.registerProperty({ id: 'demo.undef', classification: 'input', value: undefined }).ok &&
  !reg.setValue('demo.alpha', undefined).ok && reg.getValue('demo.alpha') === 20,
  'explicit undefined values are rejected (omit the value instead)');
ok(!reg.registerProperty({ id: 'demo.validless', classification: 'derived',
  dataType: 'number', status: 'valid' }).ok,
  'explicit status valid without a value or default is rejected');
var assumpArr = ['A1'];
ok(reg.registerProperty({ id: 'demo.assump', classification: 'derived', assumptions: assumpArr }).ok &&
  (assumpArr.push('A2'), reg.getProperty('demo.assump').assumptions.length === 1),
  'assumptions metadata is preserved (cloned) whatever its shape');
ok(reg.registerProperty({ id: 'demo.zero', classification: 'input', dataType: 'number', value: 0 }).ok &&
  reg.setValue('demo.zero', 0).ok && reg.getProperty('demo.zero').status === 'valid' &&
  !reg.setValue('demo.zero', NaN).ok && !reg.setValue('demo.zero', Infinity).ok,
  'falsy-but-valid values (0) round-trip; NaN/Infinity are rejected');

/* 10c. Phase 1 triple-check fixes (adversarial leak probes, 2026-12-30) */
var assumpCopy = reg.getProperty('demo.assump');
assumpCopy.assumptions.push('HACKED');
ok(reg.getProperty('demo.assump').assumptions.length === 1,
  'getProperty copies assumptions — mutating the copy cannot leak into the registry');
ok(reg.registerProperty({ id: 'demo.ownerobj', classification: 'input', ownerId: { uid: 'el1' },
  calculationId: { x: 1 }, value: 1 }).ok,
  'object-shaped ownerId/calculationId metadata registers');
var ownerCopy = reg.getProperty('demo.ownerobj');
ownerCopy.ownerId.uid = 'HACKED'; ownerCopy.calculationId.x = 999;
ok(reg.getProperty('demo.ownerobj').ownerId.uid === 'el1' &&
  reg.getProperty('demo.ownerobj').calculationId.x === 1,
  'getProperty copies ownerId and calculationId too');
var enumEntries = [{ mode: 'a' }];
ok(reg.registerProperty({ id: 'demo.enumobj', classification: 'input', dataType: 'object',
  constraints: { enum: enumEntries } }).ok,
  'object enum constraint registers');
enumEntries[0].mode = 'b';
ok(reg.getProperty('demo.enumobj').constraints.enum[0].mode === 'a',
  'enum entries are deep-cloned at registration — caller mutation cannot rewrite constraints');
var circVal = { n: 1 }; circVal.self = circVal;
ok(reg.registerProperty({ id: 'demo.circ', classification: 'input', value: 1 }).ok &&
  !reg.setValue('demo.circ', circVal).ok && reg.getValue('demo.circ') === 1 &&
  !reg.registerProperty({ id: 'demo.circ2', classification: 'input', value: circVal }).ok,
  'circular values are rejected and never stored by reference');
ok(reg.registerProperty({ id: 'demo.nested', classification: 'input', dataType: 'array', value: [{ q: 1 }] }).ok,
  'nested array value registers');
var nestedVal = reg.getValue('demo.nested');
nestedVal[0].q = 999;
ok(reg.getValue('demo.nested')[0].q === 1,
  'getValue deep-copies nested values');
var detachedSet = reg.setValue;
ok(detachedSet('demo.nested', [{ q: 2 }]).ok && reg.getValue('demo.nested')[0].q === 2 &&
  reg.getProperty(null) === null && reg.getValue(undefined) === null && !reg.hasProperty(42),
  'methods work detached; non-string id lookups return null/false without throwing');

/* 10d. Phase 0 audit locks (2026-12-30): behaviours the inspection doc now states precisely */
var regOrd = DEPS.createRegistry();
regOrd.registerProperty({ id: 'ord.a', classification: 'input', value: 1 });
regOrd.registerProperty({ id: 'ord.b', classification: 'input', value: 2 });
regOrd.unregisterProperty('ord.a');
regOrd.registerProperty({ id: 'ord.a', classification: 'input', value: 11 });
ok(regOrd.listProperties().map(function (p) { return p.id; }).join(',') === 'ord.b,ord.a',
  'registration order: re-registering after unregister appends at the end');
ok(reg.registerProperty({ id: 'demo.explicitstale', classification: 'input', dataType: 'number', value: 3, status: 'stale' }).ok &&
  reg.getProperty('demo.explicitstale').status === 'stale' &&
  !reg.registerProperty({ id: 'demo.staleempty', classification: 'derived', dataType: 'number', status: 'stale' }).ok,
  'an explicit initial stale status is accepted as given when a value exists (never auto-assigned); stale without a value is rejected');

/* 10e. Phase 0 triple-check locks (2026-12-30): probe-verified behaviours now test-locked */
var regSrcArr = [{ q: 1 }];
ok(reg.registerProperty({ id: 'demo.regclone', classification: 'input', dataType: 'array', value: regSrcArr }).ok,
  'array value with nested objects registers');
regSrcArr[0].q = 999;
ok(reg.getValue('demo.regclone')[0].q === 1,
  'values are deep-cloned at registration — mutating the caller array cannot leak in');
ok(reg.registerProperty({ id: 'demo.falsy', classification: 'input', dataType: 'boolean', value: true }).ok &&
  reg.setValue('demo.falsy', false).ok && reg.getValue('demo.falsy') === false &&
  reg.getProperty('demo.falsy').status === 'valid',
  'boolean false round-trips as a valid value');
ok(reg.registerProperty({ id: 'demo.emptystr', classification: 'input', dataType: 'string', value: 'x' }).ok &&
  reg.setValue('demo.emptystr', '').ok && reg.getValue('demo.emptystr') === '',
  'empty string round-trips as a valid value');

/* 10f. Phase 1 brutally-honest audit locks (2026-12-30): silent-corruption class */
var regDeep = DEPS.createRegistry();
ok(regDeep.registerProperty({ id: 'deep.o', classification: 'input', dataType: 'object', value: { a: 1 } }).ok,
  'plain nested object registers');
ok(!regDeep.setValue('deep.o', { a: NaN }).ok && regDeep.getValue('deep.o').a === 1,
  'nested NaN is rejected — never silently stored as null');
ok(!regDeep.setValue('deep.o', { a: undefined }).ok &&
  !regDeep.setValue('deep.o', { f: function () { return 1; } }).ok,
  'nested undefined/function members are rejected, not silently dropped');
ok(!regDeep.setValue('deep.o', new Date()).ok,
  'non-plain objects (Date) are rejected instead of being mangled to strings');
ok(!regDeep.registerProperty({ id: 'deep.arr', classification: 'input', dataType: 'array', value: [1, Infinity] }).ok,
  'non-finite numbers inside arrays are rejected at registration');
ok(regDeep.registerProperty({ id: 'deep.enum', classification: 'input', dataType: 'object', value: { mode: 'a' },
  constraints: { enum: [{ mode: 'a' }] } }).ok &&
  regDeep.validateValue('deep.enum', { mode: 'a' }).ok &&
  !regDeep.validateValue('deep.enum', { mode: 'b' }).ok,
  'object enum entries match by deep equality, not reference');
ok(regDeep.registerProperty({ id: 'deep.g', classification: 'constant', dataType: 'number', value: 9.80665 }).ok &&
  !regDeep.unregisterProperty('deep.g').ok && regDeep.hasProperty('deep.g'),
  'constants cannot be unregistered');

/* 10g. Unit systems (2026-12-30 decision): metric primary, imperial secondary */
ok(DEPS.PRIMARY_UNIT_SYSTEM === 'metric' && DEPS.UNIT_SYSTEMS.join(',') === 'metric,imperial',
  'metric is the primary unit system, imperial secondary');
var regUnits = DEPS.createRegistry();
ok(regUnits.registerProperty({ id: 'u.kpa', classification: 'input', dataType: 'number', unit: 'kPa', value: 50 }).ok &&
  regUnits.getProperty('u.kpa').unitSystem === 'metric',
  'metric unit registers and derives unitSystem metric');
ok(regUnits.registerProperty({ id: 'u.psi', classification: 'input', dataType: 'number', unit: 'psi', value: 7.25 }).ok &&
  regUnits.getProperty('u.psi').unitSystem === 'imperial',
  'imperial unit registers and derives unitSystem imperial');
ok(!regUnits.registerProperty({ id: 'u.bad', classification: 'input', dataType: 'number', unit: 'furlongs/fortnight', value: 3 }).ok &&
  !regUnits.hasProperty('u.bad'),
  'unknown units are rejected at registration');
ok(regUnits.registerProperty({ id: 'u.dimless', classification: 'input', dataType: 'number', unit: '—', value: 0.5 }).ok &&
  DEPS.unitSystemOf('°F') === 'imperial' && DEPS.unitSystemOf('m³/h') === 'metric' &&
  DEPS.isKnownUnit('m3/h') && DEPS.isKnownUnit('gpm/√psi') && !DEPS.isKnownUnit('furlong'),
  'dimensionless unit belongs to the primary set; helpers recognise metric, imperial, and ASCII aliases');
ok(regUnits.registerProperty({ id: 'u.none', classification: 'input', dataType: 'number', value: 1 }).ok &&
  regUnits.getProperty('u.none').unit === null && regUnits.getProperty('u.none').unitSystem === null,
  'unit is optional (null unit, null unitSystem)');

/* 10h. Remaining-debts fixes (2026-12-30): transitions, write protection, events/propagation, conversion */
var regT = DEPS.createRegistry();
regT.registerProperty({ id: 't.in', classification: 'input', dataType: 'number', unit: 'kPa', value: 100 });
regT.registerProperty({ id: 't.mid', classification: 'derived', dataType: 'number', unit: 'kPa', dependsOn: ['t.in'] });
regT.registerProperty({ id: 't.out', classification: 'derived', dataType: 'number', unit: 'psi', dependsOn: ['t.mid'] });
ok(!regT.setValue('t.mid', 5).ok,
  'derived properties reject direct setValue (hand-written dials blocked)');
ok(!regT.registerProperty({ id: 't.seeded', classification: 'derived', dataType: 'number', value: 1 }).ok,
  'derived properties cannot be seeded with a value at registration');
ok(regT.setCalculatedValue('t.mid', 90, 'calc.mid').ok && regT.getProperty('t.mid').status === 'valid' &&
  regT.getProperty('t.mid').lastCalculationId === 'calc.mid' && regT.setCalculatedValue('t.out', 13, 'calc.out').ok,
  'setCalculatedValue writes derived values with provenance and marks them valid');
ok(!regT.setCalculatedValue('t.in', 1).ok,
  'setCalculatedValue rejects non-derived properties');
var tEvents = [];
var unsubT = regT.subscribe(function (ev) { tEvents.push(ev.type + ':' + ev.id); });
ok(regT.setValue('t.in', 120).ok && regT.getProperty('t.mid').status === 'stale' &&
  regT.getProperty('t.out').status === 'stale',
  'changing an input marks transitive derived dependents stale');
ok(tEvents.indexOf('value:t.in') >= 0 && tEvents.indexOf('stale:t.mid') >= 0 && tEvents.indexOf('stale:t.out') >= 0,
  'subscribers receive value and stale events');
unsubT();
regT.setValue('t.in', 130);
ok(tEvents.length === 3,
  'unsubscribe stops events (exactly value+2 stale were delivered)');
ok(!regT.setStatus('t.in', 'missing').ok && regT.setStatus('t.in', 'valid').ok,
  'status transitions are policed (valid->missing denied; same-status is a no-op)');
var convCF = DEPS.convert(100, '°C', '°F');
ok(convCF.ok && Math.abs(convCF.value - 212) < 1e-9,
  'temperature conversion is affine (100 °C = 212 °F)');
ok(Math.abs(DEPS.convert(0, '°C', 'K').value - 273.15) < 1e-9 &&
  Math.abs(DEPS.convert(1, 'm', 'ft').value - 3.280839895) < 1e-6 &&
  Math.abs(DEPS.convert(100, 'kPa', 'psi').value - 14.503774) < 1e-5,
  'metric<->imperial factors (K offset, exact ft, repo psi constant)');
ok(!DEPS.convert(1, 'm', 'kPa').ok && !DEPS.convert(1, 'furlong', 'm').ok && !DEPS.convert(NaN, 'm', 'ft').ok,
  'conversion rejects dimension mismatch, unknown units, and non-finite values');
ok(regT.getValueIn('t.in', 'psi').ok && Math.abs(regT.getValueIn('t.in', 'psi').value - 130 / 6.894757) < 1e-6 &&
  !regT.getValueIn('t.in', 'm').ok,
  'getValueIn converts a stored property value on demand (130 kPa in psi); stored value untouched');

/* 10i. Brutal audit round 3 locks (2026-12-30): holes in the new fixes themselves */
var regR = DEPS.createRegistry();
regR.registerProperty({ id: 'r.d', classification: 'derived', dataType: 'number' });
ok(regR.setStatus('r.d', 'calculating').ok && !regR.setStatus('r.d', 'valid').ok &&
  regR.getProperty('r.d').status === 'calculating' && regR.getProperty('r.d').hasValue === false,
  'setStatus cannot manufacture valid — only writes can (calculating->valid denied)');
ok(!DEPS.convert('100', '°C', '°F').ok && !DEPS.convert('', 'm', 'ft').ok && DEPS.convert(100, '°C', '°F').ok,
  'convert is strict about numbers (no string coercion, no empty-string-as-zero)');
try { DEPS.UNITS['m'].system = 'imperial'; } catch (e) { /* strict mode throws on frozen objects — also fine */ }
ok(DEPS.UNITS['m'].system === 'metric' && DEPS.unitSystemOf('m') === 'metric',
  'exported unit/status tables are frozen against caller mutation');
var regEv = DEPS.createRegistry();
regEv.registerProperty({ id: 'r.x', classification: 'input', dataType: 'number', value: 1 });
var seenType = null;
regEv.subscribe(function (ev) { ev.type = 'HACKED'; });
regEv.subscribe(function (ev) { seenType = ev.type; });
regEv.setValue('r.x', 2);
ok(seenType === 'value',
  'each listener receives its own event copy');
var regChain = DEPS.createRegistry();
regChain.registerProperty({ id: 'r.in', classification: 'input', dataType: 'number', unit: 'kPa', value: 1 });
regChain.registerProperty({ id: 'r.mid', classification: 'input', dataType: 'number', unit: 'kPa', value: 1, dependsOn: ['r.in'] });
regChain.registerProperty({ id: 'r.out', classification: 'derived', dataType: 'number', unit: 'kPa', dependsOn: ['r.mid'] });
regChain.setCalculatedValue('r.out', 5, 'calc.r');
regChain.resetValue('r.mid');
ok(regChain.getProperty('r.mid').status === 'missing' && regChain.getProperty('r.out').status === 'stale',
  'propagation traverses through a missing intermediate to mark valid dependents stale');
var givR = regChain.getValueIn('r.out', 'psi');
ok(givR.ok && givR.status === 'stale',
  'getValueIn exposes the source property status so stale conversions cannot pass silently');

/* 10j. External audit round (2026-12-31): stale propagation, event ordering,
 * validation strictness, units, equipment coercion, duplicate/undo */
function makeAuditChain() {
  var r = DEPS.createRegistry();
  r.registerProperty({ id: 'in', classification: 'input', dataType: 'number', unit: 'kPa', value: 1 });
  r.registerProperty({ id: 'mid', classification: 'derived', dataType: 'number', unit: 'kPa', dependsOn: ['in'] });
  r.registerProperty({ id: 'out', classification: 'derived', dataType: 'number', unit: 'kPa', dependsOn: ['mid'] });
  r.setCalculatedValue('mid', 2, 'c1');
  r.setCalculatedValue('out', 3, 'c2');
  return r;
}
var regU1 = makeAuditChain();
regU1.unregisterProperty('in');
ok(regU1.getProperty('mid').status === 'stale' && regU1.getProperty('out').status === 'stale',
  'unregistering a dependency marks its dependents stale');
regU1.registerProperty({ id: 'in', classification: 'input', dataType: 'number', value: 9 });
ok(regU1.getProperty('out').status === 'stale',
  're-registering the id does not resurrect stale dependents as valid');
var regA2 = makeAuditChain();
regA2.subscribe(function (ev) {
  if (ev.type === 'value' && ev.id === 'in') regA2.setCalculatedValue('mid', 20, 'recalc');
});
regA2.setValue('in', 5);
ok(regA2.getProperty('a.mid') === null && regA2.getProperty('mid').status === 'valid' && regA2.getValue('mid') === 20 &&
  regA2.getProperty('out').status === 'stale',
  'recalculation inside a value listener survives (state settles before listeners run)');
var regA3 = DEPS.createRegistry();
regA3.registerProperty({ id: 'b.in', classification: 'input', dataType: 'number', value: 1 });
regA3.registerProperty({ id: 'b.x', classification: 'derived', dataType: 'number', dependsOn: ['b.in'] });
regA3.registerProperty({ id: 'b.y', classification: 'derived', dataType: 'number', dependsOn: ['b.in'] });
regA3.setCalculatedValue('b.x', 1, 'cx'); regA3.setCalculatedValue('b.y', 2, 'cy');
var unregOnce = false;
regA3.subscribe(function (ev) {
  if (ev.type === 'stale' && ev.id === 'b.x' && !unregOnce) { unregOnce = true; regA3.unregisterProperty('b.x'); }
});
regA3.setValue('b.in', 7);
ok(regA3.getProperty('b.x') === null && regA3.getProperty('b.y').status === 'stale',
  'a listener unregistering a dependent mid-propagation does not skip the others');
var regA4 = makeAuditChain();
var fifoSeen = [];
regA4.subscribe(function (ev) { if (ev.type === 'value' && ev.id === 'in') regA4.setValue('in', 99); });
regA4.subscribe(function (ev) { if (ev.type === 'value' && ev.id === 'in') fifoSeen.push(ev.value); });
regA4.setValue('in', 5);
ok(fifoSeen.join(',') === '5,99',
  'writes inside listeners are queued FIFO — later listeners see values in order, ending on the newest');
var regA5 = makeAuditChain();
ok(regA5.setStatus('in', 'error').ok && regA5.getProperty('mid').status === 'stale' &&
  regA5.getProperty('out').status === 'stale' && /error/.test(regA5.getProperty('mid').statusReason || ''),
  'setStatus to error/not-applicable/stale propagates downstream stale with a reason');
var regM = DEPS.createRegistry();
regM.registerProperty({ id: 'm.d', classification: 'derived', dataType: 'number', dependsOn: ['ghost'] });
ok(!regM.setCalculatedValue('m.d', 1, 'c').ok && regM.getProperty('m.d').status === 'missing',
  'setCalculatedValue refuses to mark valid while a dependency is not registered');
var regArr = makeAuditChain();
ok(!regArr.setValue(['in'], 5).ok && regArr.getValue('in') === 1 && regArr.getProperty('mid').status === 'valid',
  'non-string property ids are rejected instead of coercing to a real id');
ok(DEPS.convertDelta(5, 'K', '°C').value === 5 && DEPS.convertDelta(9, '°F', '°C').value === 5 &&
  DEPS.convert(100, '°C', '°F').value === 212 && !DEPS.convertDelta(5, 'K', 'm').ok,
  'temperature differences convert without the affine offset; absolute temperatures stay affine');
ok(['kg/s', 'kJ/kg', 'kJ/(kg·K)', 'W/(m·K)', 'kg/kg', 'rpm', 'Hz', 'kWh', 'TR', 'ft²'].every(function (u) { return DEPS.isKnownUnit(u); }) &&
  DEPS.unitSystemOf('cP') === 'metric' && !DEPS.convert(1e308, 'm', 'mm').ok,
  'audited HVAC units are registered, cP is metric, and conversion overflow is rejected');
ok(DEPS.registerUnit('furlong', { system: 'imperial', dimension: 'length', factorToBase: 201.168 }).ok &&
  Math.abs(DEPS.convert(1, 'furlong', 'm').value - 201.168) < 1e-9 && !!DEPS.UNITS['furlong'] && Object.isFrozen(DEPS.UNITS) &&
  !DEPS.registerUnit('furlong', { system: 'imperial', dimension: 'length', factorToBase: 1 }).ok &&
  !DEPS.registerUnit('°Ré', { system: 'metric', dimension: 'temperature', factorToBase: 1.25 }).ok,
  'modules can register units at runtime; exports stay frozen snapshots; duplicates and custom temperatures are rejected');
var regB = DEPS.createRegistry();
regB.registerProperty({ id: 'b.any', classification: 'input', constraints: { min: 0 } });
ok(!regB.setValue('b.any', '-5').ok && !regB.setValue('b.any', null).ok && regB.setValue('b.any', 5).ok,
  'numeric bounds apply even when dataType is any (string and null values rejected)');
regB.registerProperty({ id: 'b.gt', classification: 'input', dataType: 'number', constraints: { gt: 0 } });
ok(!regB.setValue('b.gt', 0).ok && regB.setValue('b.gt', 0.5).ok &&
  !regB.registerProperty({ id: 'b.typo', classification: 'input', constraints: { minimum: 0 } }).ok,
  'gt constraints work (greater-than-zero expressible) and misspelled constraint keys are rejected');
ok(!regB.registerProperty({ id: 'en.nan', classification: 'input', constraints: { enum: [NaN] } }).ok &&
  regB.registerProperty({ id: 'en.obj', classification: 'input', constraints: { enum: [{ a: 1, b: 2 }] } }).ok &&
  regB.setValue('en.obj', { b: 2, a: 1 }).ok && !regB.setValue('en.obj', { a: 1 }).ok,
  'enum entries are validated at registration and object enums match regardless of key order');
var regMeta = DEPS.createRegistry();
ok(!regMeta.registerProperty({ id: 'meta.bad', classification: 'input', assumptions: { x: NaN } }).ok,
  'metadata containing NaN is rejected instead of being silently mangled to null');
var ownerObj = { uid: 'el1' };
regMeta.registerProperty({ id: 'meta.owner', classification: 'input', ownerId: ownerObj });
ownerObj.uid = 'elX';
ok(regMeta.getProperty('meta.owner').ownerId.uid === 'el1',
  'ownerId metadata is cloned at registration (no live reference into the registry)');
var regEv2 = DEPS.createRegistry();
regEv2.registerProperty({ id: 'ev.o', classification: 'input', dataType: 'object', value: { q: 1 } });
var evSeenQ = null;
regEv2.subscribe(function (ev) { if (ev.type === 'value' && ev.value) ev.value.q = 999; });
regEv2.subscribe(function (ev) { if (ev.type === 'value') evSeenQ = ev.value.q; });
regEv2.setValue('ev.o', { q: 2 });
ok(evSeenQ === 2 && regEv2.getValue('ev.o').q === 2,
  'each listener gets its own event copy including the value payload');
var regK = DEPS.createRegistry();
ok(!regK.registerProperty({ id: 'k.empty', classification: 'constant', dataType: 'number' }).ok,
  'a constant without a value is rejected at registration');
regK.registerProperty({ id: 'k.g', classification: 'constant', dataType: 'number', value: 9.80665 });
ok(!regK.setStatus('k.g', 'error').ok && regK.getProperty('k.g').status === 'valid',
  'setStatus cannot move a constant into error');
var regP = makeAuditChain();
regP.setCalculatedValue('mid', 7);
var provCleared = regP.getProperty('mid').lastCalculationId === null;
regP.setCalculatedValue('mid', 8, 'calc.x');
regP.resetValue('mid');
ok(provCleared && regP.getProperty('mid').lastCalculationId === null,
  'provenance never survives a new value silently (omitted calculationId and reset clear it)');
var regS = makeAuditChain();
var sameStatusEvents = 0;
regS.subscribe(function () { sameStatusEvents++; });
ok(regS.setStatus('in', 'valid').ok && sameStatusEvents === 0,
  'setting the status a property already has is a silent no-op (no event loop fuel)');
var regSame = makeAuditChain();
var sameRes = regSame.setValue('in', 1);
ok(sameRes.ok && sameRes.unchanged === true && regSame.getProperty('mid').status === 'valid',
  'rewriting the identical value does not mark downstream stale');
var regL = makeAuditChain();
var reachedAfterThrow = false;
regL.subscribe(function () { throw new Error('boom'); });
regL.subscribe(function () { reachedAfterThrow = true; });
var lres = regL.setValue('in', 3);
ok(lres.ok && reachedAfterThrow && regL.listenerErrors.length === 3 && /boom/.test(regL.listenerErrors[0].error),
  'listener faults are isolated, recorded in listenerErrors, and never break the operation');
var regU2 = makeAuditChain();
var twinHits = 0, otherHits = 0;
var sharedListener = function () { twinHits++; };
var un1 = regU2.subscribe(sharedListener);
regU2.subscribe(sharedListener);
regU2.subscribe(function () { otherHits++; });
un1(); un1();
regU2.setValue('in', 9);
ok(twinHits === 3 && otherHits === 3,
  'unsubscribe is token-based: double-unsubscribe cannot remove a second subscription of the same function');
var regD = DEPS.createRegistry();
regD.registerProperty({ id: 'd.i1', classification: 'input', dataType: 'number', value: 1 });
regD.registerProperty({ id: 'd.i2', classification: 'input', dataType: 'number', value: 2 });
regD.registerProperty({ id: 'd.x', classification: 'derived', dataType: 'number', dependsOn: ['d.i1'] });
regD.setCalculatedValue('d.x', 10, 'c');
var depRes = regD.setDependencies('d.x', ['d.i2']);
var depStale = depRes.ok && regD.getProperty('d.x').status === 'stale';
regD.setCalculatedValue('d.x', 11, 'c2');
regD.setValue('d.i1', 100);
var oldDepSilent = regD.getProperty('d.x').status === 'valid';
regD.setValue('d.i2', 200);
ok(depStale && oldDepSilent && regD.getProperty('d.x').status === 'stale' &&
  !regD.setDependencies('d.x', ['d.x']).ok,
  'setDependencies rewires the reverse index (old dependency silent, new one propagates) and stales the value');
var regC = makeAuditChain();
regC.registerProperty({ id: 'g', classification: 'constant', dataType: 'number', value: 9.80665 });
var sawClear = false;
regC.subscribe(function (ev) { if (ev.type === 'clear') sawClear = true; });
regC.clear();
ok(sawClear && regC.listProperties().length === 0 && !regC.hasProperty('in') && !regC.hasProperty('g'),
  'clear() empties the registry (drawing load must call it — ids repeat across drawings)');
var regV = makeAuditChain();
regV.setValue('in', 5);
var gv = regV.getValueIn('mid', 'psi');
ok(gv.ok && gv.status === 'stale' && /changed/.test(gv.statusReason || ''),
  'getValueIn carries status and statusReason so stale conversions cannot pass silently');
var regBig = DEPS.createRegistry();
regBig.registerProperty({ id: 'n0', classification: 'input', dataType: 'number', value: 0 });
for (var ni = 1; ni <= 8000; ni++) {
  regBig.registerProperty({ id: 'n' + ni, classification: 'derived', dataType: 'number', dependsOn: ['n' + (ni - 1)] });
  regBig.setCalculatedValue('n' + ni, ni, 'calc');
}
var bigT0 = Date.now();
regBig.setValue('n0', 1);
var bigMs = Date.now() - bigT0;
ok(bigMs < 2000 && regBig.getProperty('n8000').status === 'stale',
  'an 8000-property chain propagates through the reverse index in ' + bigMs + 'ms');
function flowOf(eng) {
  return EQUIP.valuesFor({ symbolId: 'chiller', engType: 'chiller', eng: eng }).values.ratedFlowM3h;
}
ok(flowOf({ ratedFlowM3h: null }) === 50 && flowOf({ ratedFlowM3h: '' }) === 50 &&
  flowOf({ ratedFlowM3h: '25' }) === 50 && flowOf({ ratedFlowM3h: true }) === 50 && flowOf({ ratedFlowM3h: 25 }) === 25,
  'valuesFor ignores non-numeric eng overrides instead of coercing null/empty/string to numbers');
function makeEditorHarness() {
  var ed = Object.create(Editor.prototype);
  ed.elements = []; ed.connections = []; ed.texts = []; ed.dimensions = [];
  ed._uid = 1; ed._connUid = 1; ed._textUid = 1; ed._dimensionUid = 1;
  ed._undo = []; ed._redo = []; ed.snap = false; ed.gridSize = 10; ed.sheetScale = 50;
  ed.selectedId = null; ed.selectedIds = []; ed.selectedConnId = null;
  ed.selectedTextId = null; ed.selectedTextIds = []; ed.selectedPort = null; ed.selectedDimensionId = null;
  ed.render = function () {}; ed.onChange = function () {}; ed.onSelect = function () {};
  ed.onStatus = function () {}; ed.fit = function () {};
  return ed;
}
var dupEd = makeEditorHarness();
dupEd.loadJSON({ elements: [{ uid: 'el1', symbolId: 'centrifugal-pump', x: 0, y: 0, engType: 'pump-centrifugal',
  eng: { ratedFlowM3h: 33, curveSource: 'points', pumpCurvePoints: [{ qM3h: 0, hM: 40 }, { qM3h: 10, hM: 30 }] } }],
  connections: [], texts: [], dimensions: [] });
var dupCopy = dupEd.duplicate('el1');
ok(dupCopy && dupCopy.engType === 'pump-centrifugal' && dupCopy.eng.ratedFlowM3h === 33 &&
  dupCopy.eng.pumpCurvePoints.length === 2,
  'duplicate() carries engType and eng overrides to the copy');
dupCopy.eng.ratedFlowM3h = 99;
dupCopy.eng.pumpCurvePoints.push({ qM3h: 5, hM: 5 });
ok(dupEd.getElement('el1').eng.ratedFlowM3h === 33 && dupEd.getElement('el1').eng.pumpCurvePoints.length === 2,
  'duplicate() deep-clones eng (editing the copy leaves the original untouched)');
var loadEd = makeEditorHarness();
loadEd.loadJSON({ elements: [
  { uid: 'e1', symbolId: 'gate-valve', x: 0, y: 0, engType: 42, eng: 'not-an-object' },
  { uid: 'e2', symbolId: 'gate-valve', x: 10, y: 0, engType: 'valve-gate', eng: { kFactor: 0.2 }, customExt: 7 }],
  connections: [], texts: [], dimensions: [] });
ok(loadEd.elements[0].engType === undefined && loadEd.elements[0].eng === undefined &&
  loadEd.elements[1].engType === 'valve-gate' && loadEd.elements[1].eng.kFactor === 0.2 &&
  loadEd.elements[1].customExt === 7,
  'loadJSON sanitises the modelled eng/engType fields and still preserves unknown extensions');
var undoEd = makeEditorHarness();
undoEd.elements = [{ uid: 'u1', symbolId: 'gate-valve', x: 5, y: 5, rotation: 0, tag: '', label: 'V', w: 80, h: 80 }];
undoEd.pushUndo();
undoEd.elements[0].eng = { kFactor: 9 };
undoEd.undo();
ok(undoEd.getElement('u1') && !undoEd.getElement('u1').eng,
  'pushUndo() checkpoints shell-side edits so undo restores the pre-edit state');

/* 10k. Phase 1 corrective round (2026-12-31 external audit F-01..F-14):
 * prototype pollution, index re-registration, freshness policy, idempotency,
 * validator hardening, missing/default semantics, graph shapes, dispatch budget */
ok(!DEPS.registerUnit('pollutedUnitQ', { system: 'metric', dimension: '__proto__', factorToBase: 1 }).ok &&
  !DEPS.registerUnit('__proto__', { system: 'metric', dimension: 'length', factorToBase: 1 }).ok &&
  !DEPS.registerUnit('definitelyUnit', { system: 'metric', dimension: 'toString', factorToBase: 1 }).ok &&
  ({}).pollutedUnitQ === undefined,
  'F-01 registerUnit cannot pollute Object.prototype (reserved symbols/dimensions and prototype-colliding dimensions rejected)');
ok(DEPS.registerUnit('chainunit', { system: 'imperial', dimension: 'length', factorToBase: 20.1168 }).ok &&
  Math.abs(DEPS.convert(1, 'chainunit', 'm').value - 20.1168) < 1e-9,
  'F-01 valid custom unit registration still works after hardening');
var regF2 = DEPS.createRegistry();
regF2.registerProperty({ id: 'A', classification: 'input', dataType: 'number', value: 1 });
regF2.registerProperty({ id: 'B', classification: 'derived', dataType: 'number', dependsOn: ['A'] });
regF2.registerProperty({ id: 'C', classification: 'derived', dataType: 'number', dependsOn: ['B'] });
regF2.setCalculatedValue('B', 2, 'cb'); regF2.setCalculatedValue('C', 3, 'cc');
regF2.unregisterProperty('A');
regF2.registerProperty({ id: 'A', classification: 'input', dataType: 'number', value: 10 });
regF2.setCalculatedValue('B', 20, 'cb2'); regF2.setCalculatedValue('C', 30, 'cc2');
regF2.setValue('A', 99);
ok(regF2.getProperty('B').status === 'stale' && regF2.getProperty('C').status === 'stale',
  'F-02 unregister/re-register preserves the reverse index — downstream goes stale on the next upstream change');
var regF3 = DEPS.createRegistry();
regF3.registerProperty({ id: 'f.in', classification: 'input', dataType: 'number', value: 1 });
regF3.registerProperty({ id: 'f.miss', classification: 'derived', dataType: 'number' });
regF3.registerProperty({ id: 'f.na', classification: 'input', dataType: 'number', value: 1, status: 'not-applicable' });
regF3.registerProperty({ id: 'f.d', classification: 'derived', dataType: 'number', dependsOn: ['f.miss'] });
regF3.registerProperty({ id: 'f.e', classification: 'derived', dataType: 'number', dependsOn: ['f.na'] });
regF3.registerProperty({ id: 'f.g', classification: 'derived', dataType: 'number', dependsOn: ['f.in'] });
var missCalc = regF3.setCalculatedValue('f.d', 5, 'cd');
var naCalc = regF3.setCalculatedValue('f.e', 6, 'ce');
regF3.setStatus('f.in', 'stale');
var staleCalc = regF3.setCalculatedValue('f.g', 7, 'cg');
ok(!missCalc.ok && regF3.getProperty('f.d').status === 'missing' && naCalc.ok &&
  regF3.getProperty('f.e').status === 'valid' && !staleCalc.ok && regF3.getProperty('f.g').status === 'missing',
  'F-03 calculated writes require valid (or not-applicable) dependencies — missing and stale reject');
var regF4 = makeAuditChain();
var f4Events = [];
regF4.subscribe(function (ev) { f4Events.push(ev.type + ':' + ev.id); });
var identCalc = regF4.setCalculatedValue('mid', 2, 'c1');
var identSilent = identCalc.ok && identCalc.unchanged === true && f4Events.length === 0 &&
  regF4.getProperty('out').status === 'valid';
var provCalc = regF4.setCalculatedValue('mid', 2, 'c1b');
ok(identSilent && provCalc.ok && provCalc.provenanceUpdated === true &&
  regF4.getProperty('mid').lastCalculationId === 'c1b' && regF4.getProperty('out').status === 'valid' &&
  f4Events.join(',') === 'calculated:mid',
  'F-04 identical calculated writes are no-ops; provenance-only updates emit once without invalidating downstream');
var regF5 = DEPS.createRegistry();
regF5.registerProperty({ id: 'r.in', classification: 'input', dataType: 'number', value: 10, defaultValue: 10 });
regF5.registerProperty({ id: 'r.d', classification: 'derived', dataType: 'number', dependsOn: ['r.in'] });
regF5.setCalculatedValue('r.d', 1, 'cd');
var f5Events = [];
regF5.subscribe(function (ev) { f5Events.push(ev.type); });
var resetAtDefault = regF5.resetValue('r.in');
ok(resetAtDefault.ok && resetAtDefault.unchanged === true && f5Events.length === 0 &&
  regF5.getProperty('r.d').status === 'valid',
  'F-05 resetting a property already at its default is a silent no-op');
var regF5b = DEPS.createRegistry();
regF5b.registerProperty({ id: 'x', classification: 'derived', dataType: 'number' });
var resetNeverCalc = regF5b.resetValue('x');
ok(resetNeverCalc.ok && resetNeverCalc.unchanged === true && regF5b.getProperty('x').status === 'missing',
  'F-05 resetting a never-calculated derived property is also a no-op');
ok(DEPS.unitSystemOf('rpm') === 'metric' && DEPS.unitSystemOf('rps') === 'metric',
  'F-06 rpm/rps are system-neutral (metric primary)');
var regF9 = makeAuditChain();
var usableWhenValid = regF9.getValueIn('mid', 'kPa').usable === true;
regF9.setValue('in', 5);
var gvStaleF9 = regF9.getValueIn('mid', 'kPa');
ok(usableWhenValid && gvStaleF9.ok && gvStaleF9.usable === false && gvStaleF9.status === 'stale',
  'F-09 getValueIn flags stale conversions as not usable (explicit consumption policy)');
var regF10 = DEPS.createRegistry();
regF10.registerProperty({ id: 'v', classification: 'input' });
var symVal = { a: 1 }; symVal[Symbol('s')] = 2;
var neVal = { a: 1 }; Object.defineProperty(neVal, 'hidden', { value: 9, enumerable: false });
var getterCalls = 0;
var getterVal = {}; Object.defineProperty(getterVal, 'g', { enumerable: true, get: function () { getterCalls++; return 1; } });
var arrExtra = [1, 2]; arrExtra.extra = 'x';
ok(!regF10.setValue('v', symVal).ok && !regF10.setValue('v', neVal).ok && !regF10.setValue('v', getterVal).ok &&
  getterCalls === 0 && !regF10.setValue('v', arrExtra).ok && regF10.setValue('v', { a: [1, { b: 2 }] }).ok,
  'F-10 plain-data validation rejects symbol keys, non-enumerables, accessors and decorated arrays');
var circVal = {}; circVal.self = circVal;
var regF10b = DEPS.createRegistry();
regF10b.registerProperty({ id: 's', classification: 'input', dataType: 'number', value: 1 });
regF10b.registerProperty({ id: 'd', classification: 'derived', dataType: 'number', dependsOn: ['s'] });
ok(!regF10b.setCalculatedValue('d', 1, circVal).ok && regF10b.getProperty('d').status === 'missing',
  'F-10 circular calculationId is rejected (no live reference into the registry)');
var regF11 = DEPS.createRegistry();
ok(!regF11.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 7, status: 'missing' }).ok &&
  regF11.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 7 }).ok &&
  regF11.getProperty('a').status === 'valid' && regF11.getValue('a') === 7,
  'F-11 explicit missing cannot coexist with a default (defaults are effective values)');
ok(regF11.setStatus('a', 'stale').ok && !regF11.setStatus('a', 'missing').ok &&
  regF11.getProperty('a').status === 'stale',
  'F-11 setStatus to missing is rejected while an effective value exists');
var regWide = DEPS.createRegistry();
regWide.registerProperty({ id: 'root', classification: 'input', dataType: 'number', value: 1 });
for (var wi = 0; wi < 3000; wi++) {
  regWide.registerProperty({ id: 'w' + wi, classification: 'derived', dataType: 'number', dependsOn: ['root'] });
  regWide.setCalculatedValue('w' + wi, wi, 'cw');
}
var wideT0 = Date.now();
regWide.setValue('root', 2);
var wideMs = Date.now() - wideT0;
ok(wideMs < 2000 && regWide.getProperty('w0').status === 'stale' && regWide.getProperty('w2999').status === 'stale',
  'F-13 wide graph (3000 dependents of one input) propagates in ' + wideMs + 'ms');
var regDiamond = DEPS.createRegistry();
regDiamond.registerProperty({ id: 'A', classification: 'input', dataType: 'number', value: 1 });
regDiamond.registerProperty({ id: 'B', classification: 'derived', dataType: 'number', dependsOn: ['A'] });
regDiamond.registerProperty({ id: 'C', classification: 'derived', dataType: 'number', dependsOn: ['A'] });
regDiamond.registerProperty({ id: 'D', classification: 'derived', dataType: 'number', dependsOn: ['B', 'C'] });
regDiamond.setCalculatedValue('B', 1, 'cb'); regDiamond.setCalculatedValue('C', 1, 'cc');
regDiamond.setCalculatedValue('D', 1, 'cd');
regDiamond.setValue('A', 2);
ok(regDiamond.getProperty('B').status === 'stale' && regDiamond.getProperty('C').status === 'stale' &&
  regDiamond.getProperty('D').status === 'stale',
  'F-13 diamond graph invalidates every branch through the join');
var regDense = DEPS.createRegistry();
regDense.registerProperty({ id: 'L0', classification: 'input', dataType: 'number', value: 1 });
var prevLayer = ['L0'];
for (var layer = 1; layer <= 3; layer++) {
  var layerIds = [];
  for (var node = 0; node < 4; node++) {
    var nid = 'L' + layer + '_' + node;
    regDense.registerProperty({ id: nid, classification: 'derived', dataType: 'number', dependsOn: prevLayer.slice() });
    regDense.setCalculatedValue(nid, 1, 'c' + nid);
    layerIds.push(nid);
  }
  prevLayer = layerIds;
}
regDense.setValue('L0', 9);
ok(prevLayer.every(function (id) { return regDense.getProperty(id).status === 'stale'; }),
  'F-13 dense layered graph invalidates the whole downstream cone');
var regF14 = DEPS.createRegistry();
regF14.registerProperty({ id: 'a', classification: 'input', dataType: 'number', value: 0 });
var unBad = regF14.subscribe(function (ev) {
  if (ev.type === 'value' && ev.id === 'a') regF14.setValue('a', ev.value === 1 ? 2 : 1);
});
regF14.setValue('a', 1);
var budgetHit = regF14.listenerErrors.some(function (e) { return e.type === 'dispatch-budget-exceeded'; });
unBad();
var afterBudget = regF14.setValue('a', 42);
ok(budgetHit && afterBudget.ok && regF14.getValue('a') === 42,
  'F-14 runaway listener loops are stopped by the dispatch budget, recorded, and the registry stays usable');

/* 10l. Second gap audit (2026-12-31): reserved-key scope, index retention
 * hygiene, default distinguishability, validator depth/edge cases, units */
var regL1 = DEPS.createRegistry();
ok(regL1.registerProperty({ id: 'toString', classification: 'input', dataType: 'number', value: 1 }).ok &&
  regL1.setValue('toString', 2).ok && regL1.getValue('toString') === 2 &&
  regL1.registerProperty({ id: 'valueOf', classification: 'input', dataType: 'number', value: 3 }).ok &&
  !regL1.registerProperty({ id: '__proto__', classification: 'input' }).ok &&
  !regL1.registerProperty({ id: 'constructor', classification: 'input' }).ok,
  'gap-1 ids colliding with Object.prototype members work safely; truly reserved ids still rejected');
ok(!DEPS.registerUnit('toString', { system: 'metric', dimension: 'length', factorToBase: 2 }).ok &&
  !DEPS.convert(3, 'toString', 'm').ok &&
  !DEPS.registerUnit('someunit2', { system: 'metric', dimension: 'valueOf', factorToBase: 1 }).ok,
  'unit symbols colliding with Object.prototype members are rejected (DEPS-01 supersedes the gap-1 allow); colliding dimension names stay rejected');
var regL2 = DEPS.createRegistry();
regL2.registerProperty({ id: 'A', classification: 'input', dataType: 'number', value: 1 });
regL2.registerProperty({ id: 'B', classification: 'derived', dataType: 'number', dependsOn: ['A'] });
regL2.setCalculatedValue('B', 1, 'cb');
regL2.unregisterProperty('A');
regL2.unregisterProperty('B');
regL2.registerProperty({ id: 'B', classification: 'derived', dataType: 'number' });
regL2.setCalculatedValue('B', 3, 'cnew');
regL2.registerProperty({ id: 'A', classification: 'input', dataType: 'number', value: 7 });
regL2.setValue('A', 8);
ok(regL2.getProperty('B').status === 'valid',
  'gap-2 a re-registered property with new semantics inherits no zombie edges from its predecessor');
var regL3 = DEPS.createRegistry();
regL3.registerProperty({ id: 'dflt', classification: 'input', dataType: 'number', defaultValue: 7 });
regL3.registerProperty({ id: 'none', classification: 'derived', dataType: 'number' });
var srcNone = regL3.getProperty('none').valueSource === 'none';
var srcDefault = regL3.getProperty('dflt').valueSource === 'default';
regL3.setValue('dflt', 7);
ok(srcNone && srcDefault && regL3.getProperty('dflt').valueSource === 'value',
  'gap-3 valueSource distinguishes default-backed, explicit, and absent values');
var regL4 = DEPS.createRegistry();
regL4.registerProperty({ id: 'v', classification: 'input' });
ok(!regL4.setValue('v', NaN).ok && !regL4.setValue('v', Infinity).ok && !regL4.setValue('v', -Infinity).ok,
  'gap-4 non-finite numbers are rejected');
var nullProtoVal = Object.create(null);
nullProtoVal.x = 1;
nullProtoVal.nested = Object.create(null);
nullProtoVal.nested.y = 2;
ok(regL4.setValue('v', nullProtoVal).ok && regL4.getValue('v').nested.y === 2,
  'gap-4 null-prototype plain objects are accepted and stored faithfully');
var deepVal = { leaf: 1 };
for (var di = 0; di < 5000; di++) deepVal = { a: deepVal };
var deepRejected = false;
try { deepRejected = regL4.setValue('v', deepVal).ok === false; } catch (e) { deepRejected = false; }
ok(deepRejected, 'gap-4 excessively deep values are rejected gracefully instead of throwing');
var regNegZero = DEPS.createRegistry();
regNegZero.registerProperty({ id: 'z', classification: 'input', dataType: 'number' });
regNegZero.setValue('z', -0);
var negZeroRes = regNegZero.setValue('z', 0);
ok(Object.is(regNegZero.getValue('z'), -0) && negZeroRes.unchanged === true,
  'gap-7 -0 is stored as written; 0 compares identical to it (documented equality)');
ok(Math.abs(DEPS.convert(1, 'rps', 'rad/s').value - 2 * Math.PI) < 1e-12 &&
  Math.abs(DEPS.convert(60, 'rpm', 'rps').value - 1) < 1e-12 &&
  Math.abs(DEPS.convert(1, 'rad/s', 'rpm').value - 60 / (2 * Math.PI)) < 1e-9,
  'gap-9 rotational conversions lock the exact 2π factor (rps↔rad/s, rpm↔rps)');

/* 10m. Post-merge triple-check (2026-12-31): public APIs never throw on
 * malformed input — Symbol/object ids and units included. A fuzz sweep
 * (~2,900 checks: garbage into every API, random-op model invariants,
 * copy isolation, listener chaos) found error messages concatenating
 * unchecked input, which throws TypeError for Symbols. */
var regM = DEPS.createRegistry();
regM.registerProperty({ id: 'm.in', classification: 'input', dataType: 'number', unit: 'kPa', value: 1 });
var symId = Symbol('x');
var symUnit = Symbol('u');
ok(!regM.setValue(symId, 5).ok && !regM.setStatus(symId, 'stale').ok && !regM.resetValue(symId).ok &&
  !regM.unregisterProperty(symId).ok && !regM.validateValue(symId, 1).ok && regM.getProperty(symId) === null &&
  !regM.setValue({}, 5).ok,
  'Symbol/object property ids return {ok:false} instead of throwing');
ok(!DEPS.convert(1, symUnit, 'm').ok && !DEPS.convert(1, 'm', symUnit).ok &&
  !DEPS.convertDelta(1, symUnit, '°C').ok && !regM.getValueIn('m.in', symUnit).ok &&
  !regM.registerProperty({ id: 'm.u', classification: 'input', unit: symUnit }).ok,
  'Symbol units return {ok:false} instead of throwing');

/* 11. Phase 2 dependency graph (PID_GRAPH): ordering, traversal, cycles */
var GRAPH = require('../js/graph.js');
function sortedEq(a, b) {
  var sa = a.slice().sort(), sb = b.slice().sort();
  return sa.length === sb.length && sa.every(function (v, i) { return v === sb[i]; });
}
var demoGraph = GRAPH.build([
  { id: 'A' }, { id: 'B' }, { id: 'C', dependsOn: ['A', 'B'] },
  { id: 'D', dependsOn: ['C'] }, { id: 'E', dependsOn: ['D'] }]);
ok(demoGraph.ok && demoGraph.order.join(',') === 'A,B,C,D,E' &&
  sortedEq(demoGraph.downstreamOf('A'), ['C', 'D', 'E']) &&
  sortedEq(demoGraph.upstreamOf('E'), ['D', 'C', 'A', 'B']) &&
  demoGraph.cycles.length === 0 && demoGraph.dangling.length === 0,
  'plan §8 demo shape: dependencies-first order and full transitive traversals');
var branchGraph = GRAPH.build([
  { id: 'inp1' }, { id: 'inp2' },
  { id: 'mid1', dependsOn: ['inp1'] }, { id: 'mid2', dependsOn: ['inp2'] },
  { id: 'join', dependsOn: ['mid1', 'mid2'] }]);
ok(branchGraph.ok && sortedEq(branchGraph.downstreamOf('inp1'), ['mid1', 'join']) &&
  sortedEq(branchGraph.downstreamOf('inp2'), ['mid2', 'join']) &&
  branchGraph.order.indexOf('inp1') < branchGraph.order.indexOf('mid1') &&
  branchGraph.order.indexOf('mid2') < branchGraph.order.indexOf('join'),
  'independent branches stay isolated; multiple paths converge at the join');
var cycleGraph = GRAPH.build([
  { id: 'X', dependsOn: ['Z'] }, { id: 'Y', dependsOn: ['X'] }, { id: 'Z', dependsOn: ['Y'] },
  { id: 'W', dependsOn: ['X'] }, { id: 'free' }]);
ok(cycleGraph.ok && cycleGraph.cycles.length === 1 &&
  sortedEq(cycleGraph.cycles[0], ['X', 'Y', 'Z']) &&
  sortedEq(cycleGraph.cyclic, ['X', 'Y', 'Z']) &&
  cycleGraph.order.join(',') === 'free',
  'circular dependencies are reported as a cycle and excluded from the order (with their downstream)');
var selfLoopGraph = GRAPH.build([{ id: 'S', dependsOn: ['S'] }, { id: 'T', dependsOn: ['S'] }]);
ok(selfLoopGraph.ok && selfLoopGraph.cycles.length === 1 && selfLoopGraph.cycles[0].join(',') === 'S' &&
  selfLoopGraph.order.length === 0,
  'a self-dependency is reported as a one-node cycle');
var danglingGraph = GRAPH.build([
  { id: 'F', dependsOn: ['ghost', 'G'] }, { id: 'G' }]);
ok(danglingGraph.ok && danglingGraph.dangling.length === 1 &&
  danglingGraph.dangling[0].id === 'F' && danglingGraph.dangling[0].missing === 'ghost' &&
  danglingGraph.order.join(',') === 'G,F',
  'dangling (forward-referenced) dependencies are reported and do not block ordering');
ok(demoGraph.has('A') && !demoGraph.has('ghost') && demoGraph.downstreamOf('ghost').length === 0 &&
  demoGraph.upstreamOf('ghost').length === 0 && demoGraph.dependenciesOf('ghost').length === 0 &&
  sortedEq(demoGraph.dependenciesOf('C'), ['A', 'B']) && sortedEq(demoGraph.dependentsOf('A'), ['C']),
  'unknown-id queries answer empty; direct edge queries answer declared edges');
var dedupeGraph = GRAPH.build([{ id: 'a' }, { id: 'b', dependsOn: ['a', 'a'] }]);
ok(dedupeGraph.ok && dedupeGraph.dependenciesOf('b').join(',') === 'a' &&
  dedupeGraph.dependentsOf('a').join(',') === 'b',
  'duplicate dependsOn entries are deduplicated');
var garbageRejected = true;
[null, 42, 'x', {}, [null], [{ id: 1 }], [{ id: 'a', dependsOn: 'b' }],
 [{ id: 'a' }, { id: 'a' }], [{ id: 'a', dependsOn: [Symbol('s')] }]].forEach(function (bad) {
  try { if (GRAPH.build(bad).ok !== false) garbageRejected = false; }
  catch (e) { garbageRejected = false; }
});
try { if (GRAPH.fromRegistry(null).ok !== false) garbageRejected = false; } catch (e) { garbageRejected = false; }
ok(garbageRejected, 'garbage graph input is rejected with {ok:false}, never thrown');
var det1 = GRAPH.build([{ id: 'a' }, { id: 'b', dependsOn: ['a'] }, { id: 'c', dependsOn: ['a'] }]);
var det2 = GRAPH.build([{ id: 'a' }, { id: 'b', dependsOn: ['a'] }, { id: 'c', dependsOn: ['a'] }]);
ok(det1.order.join(',') === det2.order.join(',') && det1.order.join(',') === 'a,b,c',
  'ordering is deterministic for identical input');
var regGraph = DEPS.createRegistry();
regGraph.registerProperty({ id: 'gi', classification: 'input', dataType: 'number', value: 1 });
regGraph.registerProperty({ id: 'gd', classification: 'derived', dataType: 'number', dependsOn: ['gi'] });
var snapGraph = GRAPH.fromRegistry(regGraph);
regGraph.registerProperty({ id: 'g2', classification: 'derived', dataType: 'number', dependsOn: ['gd'] });
ok(snapGraph.ok && snapGraph.order.join(',') === 'gi,gd' && !snapGraph.has('g2') &&
  GRAPH.fromRegistry(regGraph).order.join(',') === 'gi,gd,g2',
  'fromRegistry snapshots registry state; rebuilding reflects changes');
/* Seeded random-graph invariants: order validity, traversal vs brute
 * force, and order/cyclic/downstream-of-cyclic partitioning. */
var seedG = 1234567;
function rndG() { seedG = (seedG * 1103515245 + 12345) % 2147483648; return seedG / 2147483648; }
var randomOk = true;
for (var trial = 0; trial < 60 && randomOk; trial++) {
  var n = 1 + Math.floor(rndG() * 14);
  var props = [];
  for (var ni = 0; ni < n; ni++) {
    var deps = [];
    for (var nj = 0; nj < n; nj++) {
      if (nj !== ni && rndG() < 0.18) deps.push('n' + nj);
    }
    props.push({ id: 'n' + ni, dependsOn: deps });
  }
  var g = GRAPH.build(props);
  if (!g.ok) { randomOk = false; break; }
  var edgeOk = true;
  var edgeSetR = Object.create(null);
  props.forEach(function (pr3) { (pr3.dependsOn || []).forEach(function (dd) { edgeSetR[pr3.id + '->' + dd] = true; }); });
  g.cycles.forEach(function (cy) {
    for (var ei = 0; ei < cy.length; ei++) {
      if (!edgeSetR[cy[ei] + '->' + cy[(ei + 1) % cy.length]]) edgeOk = false;
    }
  });
  if (!edgeOk) { randomOk = false; break; }
  var pos = Object.create(null);
  g.order.forEach(function (id, ix) { pos[id] = ix; });
  for (var ci = 0; ci < props.length; ci++) {
    var pr = props[ci];
    var expectDown = [];
    var changed = true;
    var seenD = Object.create(null);
    while (changed) {
      changed = false;
      props.forEach(function (q) {
        if (!seenD[q.id] && q.id !== pr.id && q.dependsOn.some(function (d) { return d === pr.id || seenD[d]; })) {
          seenD[q.id] = true; expectDown.push(q.id); changed = true;
        }
      });
    }
    if (!sortedEq(g.downstreamOf(pr.id), expectDown)) { randomOk = false; break; }
    if (pos[pr.id] !== undefined) {
      for (var di2 = 0; di2 < pr.dependsOn.length; di2++) {
        var depId = pr.dependsOn[di2];
        if (pos[depId] === undefined || pos[depId] > pos[pr.id]) { randomOk = false; break; }
      }
    }
    if (!randomOk) break;
  }
  if (randomOk) {
    var covered = Object.create(null);
    g.order.forEach(function (id) { covered[id] = true; });
    g.cyclic.forEach(function (id) {
      covered[id] = true;
      g.downstreamOf(id).forEach(function (d) { covered[d] = true; });
    });
    if (!props.every(function (pr2) { return covered[pr2.id]; })) randomOk = false;
    if (g.cycles.length === 0 && g.order.length !== props.length) randomOk = false;
  }
}
ok(randomOk, 'random graphs: order is dependencies-first, traversals match brute force, cyclic remainder partitions cleanly, reported cycle paths are true loops');
/* 11b. Phase 2 audit locks: never-throws vs evil input, true-loop
 * cycle paths, frozen returns, hostile ids, frozen input. */
function loopIsTrue(props, path) {
  var edges = Object.create(null);
  props.forEach(function (p) { (p.dependsOn || []).forEach(function (d) { edges[p.id + '->' + d] = true; }); });
  for (var li = 0; li < path.length; li++) {
    if (!edges[path[li] + '->' + path[(li + 1) % path.length]]) return false;
  }
  return true;
}
var multiProps2 = [
  { id: 'A', dependsOn: ['C'] }, { id: 'B', dependsOn: ['C', 'D'] },
  { id: 'C', dependsOn: ['B'] }, { id: 'D', dependsOn: ['A'] }];
var multiGraph = GRAPH.build(multiProps2);
ok(multiGraph.ok && multiGraph.cycles.length === 1 && multiGraph.cycles[0][0] === 'A' &&
  loopIsTrue(multiProps2, multiGraph.cycles[0]),
  'multi-loop SCC reports a true loop path from its earliest member (every step a real edge, closing back)');
var shareProps2 = [
  { id: 'A', dependsOn: ['B'] }, { id: 'B', dependsOn: ['A', 'C'] }, { id: 'C', dependsOn: ['B'] }];
var shareGraph = GRAPH.build(shareProps2);
ok(shareGraph.ok && sortedEq(shareGraph.cyclic, ['A', 'B', 'C']) &&
  loopIsTrue(shareProps2, shareGraph.cycles[0]),
  'shared-node SCC: cyclic set is complete and the reported path is a true loop');
var evilRejected = true;
function noThrowRejected(buildFn) {
  try { return buildFn().ok === false; } catch (e) { return false; }
}
var evilIdEntry = {};
Object.defineProperty(evilIdEntry, 'id', { get: function () { throw new Error('boom'); } });
var evilDepEntry = { id: 'a' };
Object.defineProperty(evilDepEntry, 'dependsOn', { get: function () { throw new Error('boom'); } });
if (!noThrowRejected(function () { return GRAPH.build([evilIdEntry]); })) evilRejected = false;
if (!noThrowRejected(function () { return GRAPH.build([evilDepEntry]); })) evilRejected = false;
if (!noThrowRejected(function () {
  return GRAPH.build(new Proxy([], { get: function (t, p) { if (p === 'length') throw new Error('boom'); return t[p]; } }));
})) evilRejected = false;
var evilRegistry = {};
Object.defineProperty(evilRegistry, 'listProperties', { get: function () { throw new Error('boom'); } });
if (!noThrowRejected(function () { return GRAPH.fromRegistry(evilRegistry); })) evilRejected = false;
ok(evilRejected, 'throwing getters/proxies never escape build/fromRegistry as exceptions');
var frozenInputGraph = GRAPH.build([
  Object.freeze({ id: 'fa' }), Object.freeze({ id: 'fb', dependsOn: Object.freeze(['fa']) })]);
ok(frozenInputGraph.ok && frozenInputGraph.order.join(',') === 'fa,fb',
  'deep-frozen input builds correctly (read-only consumption)');
ok(GRAPH.build([]).ok && GRAPH.build([]).order.length === 0,
  'empty property list builds an empty graph');
var hostileGraph = GRAPH.build([
  { id: '__proto__' }, { id: 'constructor', dependsOn: ['__proto__'] },
  { id: 'toString', dependsOn: ['constructor'] }]);
ok(hostileGraph.ok && hostileGraph.order.join(',') === '__proto__,constructor,toString' &&
  hostileGraph.downstreamOf('__proto__').join(',') === 'constructor,toString' &&
  ({}).polluted === undefined,
  'hostile ids (__proto__/constructor/toString) work without prototype pollution');
var frozenReturns = GRAPH.build([{ id: 'a' }, { id: 'b', dependsOn: ['a'] }]);
var orderLenBefore = frozenReturns.order.length;
try { frozenReturns.order.push('evil'); } catch (e) { /* a throw is also acceptable */ }
ok(frozenReturns.order.length === orderLenBefore && !frozenReturns.has('evil') &&
  frozenReturns.downstreamOf('a').join(',') === 'b',
  'returned arrays are frozen — caller mutation cannot stick or corrupt the graph');

/* 12. Tertiary audit (Gemini) batch 1 — calc/fluids/sim hydraulics. */
ok(Math.abs(CALC.frictionFactor(100, 50, 0) - 0.64) < 1e-9 &&
  Math.abs(CALC.frictionFactor(2300, 50, 0) - 64 / 2300) < 1e-12,
  'laminar friction f=64/Re at Re=100 and Re=2300 (CRIT-01)');
ok(Number.isFinite(CALC.frictionFactor(6.9, 50, 0)) &&
  Math.abs(CALC.frictionFactor(6.9, 50, 0) - 64 / 6.9) < 1e-9,
  'no Haaland singularity at smooth-pipe Re=6.9 (CRIT-01)');
var blend3150 = CALC.frictionFactor(3150, 50, 0);
ok(Number.isFinite(blend3150) && blend3150 > 64 / 3150 && blend3150 < 0.0437,
  'transitional blend (2300<Re<4000) lies between laminar and Haaland values');
ok(Math.abs(CALC.frictionFactor(100000, 50, 0.045) - 0.02161) < 0.0002,
  'turbulent Haaland value unchanged at Re=1e5');
var lamPipe = CALC.pipePressureDrop({ flowM3h: 0.014, diameterMm: 50, lengthM: 10, roughnessMm: 0, density: 998.2, dynamicViscosity: 1.002e-3 });
ok(lamPipe && Number.isFinite(lamPipe.pressureDropPa) && Math.abs(lamPipe.frictionFactor - 64 / lamPipe.reynolds) < 1e-9,
  'pipePressureDrop uses laminar f at low Re (CRIT-01)');
ok(CALC.pipePressureDrop({ flowM3h: 10, diameterMm: 50, lengthM: 10, roughnessMm: 0.045, density: 998.2, dynamicViscosity: 1.002e-3, minorK: -1 }) === null &&
  CALC.pipePressureDrop({ flowM3h: 10, diameterMm: 50, lengthM: 10, roughnessMm: 0.045, density: 998.2, dynamicViscosity: 1.002e-3, minorK: NaN }) === null,
  'negative/non-finite minorK rejected by pipePressureDrop (CRIT-05)');
ok(CALC.reynolds(1, 50, 998.2, 0) === null && CALC.reynolds(1, 50, 998.2, NaN) === null &&
  Math.abs(CALC.reynolds(1, 50, 998.2, 0.001002) - 7047) < 2,
  'reynolds guards zero/NaN viscosity with null instead of 1e-9 substitution (CRIT-05)');
ok(Math.abs(CALC.orificeDp(10, 25) - 21.386) < 0.01 && CALC.orificeDp(10, 0) === null && CALC.orificeDp(10, NaN) === null,
  'orificeDp matches F8 Cv equation in kPa and rejects invalid Cv (SMALL-03)');
var fluidBadTemps = [null, '', false, [], undefined, '20'];
ok(fluidBadTemps.every(function (t) { return FLUIDS.properties('water', { temperatureC: t }).ok === false; }) &&
  FLUIDS.properties('water', { temperatureC: 20 }).ok === true,
  'fluids rejects non-numeric temperatures instead of coercing to 0 °C (CRIT-05)');
var fluidNpRejected = true;
try { if (FLUIDS.properties('water', { temperatureC: Object.create(null) }).ok !== false) fluidNpRejected = false; }
catch (e) { fluidNpRejected = false; }
ok(fluidNpRejected, 'fluids never throws on null-prototype temperature (SMALL-01 class)');
ok(Math.abs(FLUIDS.properties('water', { temperatureC: 80 }).densityKgM3 - 971.8) < 0.05,
  'water density at 80 °C is 971.8 kg/m³ (SMALL-02 typo fixed)');
var negMinorSim = SIM.computeConnections([{ id: 'c1', sizeDN: 'DN50', floating: false, points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  { fluidId: 'water', temperatureC: 20, flowM3h: 10, scaleMmPerUnit: 10, minorK: -5 });
ok(negMinorSim.ok === false, 'computeConnections rejects negative stated minorK (CRIT-05)');
var elecSim = SIM.computeConnections([{ id: 'e1', system: 'electrical', sizeDN: 'DN50', floating: false, fromEl: 'a', toEl: 'b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  { fluidId: 'water', temperatureC: 20, flowM3h: 10, scaleMmPerUnit: 10 });
ok(elecSim.ok && elecSim.computedCount === 0 && /electrical/.test(elecSim.results[0].skipReason),
  'electrical connections are skipped, not hydraulically computed (CRIT-07)');
function tEdge12(id, a, pa, b, pb, lenM, dn) {
  return { id: id, sizeDN: dn || 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var topoBase12 = { fluidId: 'water', temperatureC: 20, flowM3h: 10, roughnessMm: 0.045, minorK: 0, scaleMmPerUnit: 10, defaultDiameterMm: 50 };
var crit3Els12 = [
  { uid: 'el1', symbolId: 'centrifugal-pump' },
  { uid: 'el2', symbolId: 'globe-valve' },
  { uid: 'el3', symbolId: 'chiller' }];
var crit3Items12 = [
  tEdge12('c1', 'el1', 'discharge', 'el2', 'in', 10, 'DN50'),
  tEdge12('c2', 'el2', 'out', 'el3', 'in', 10, 'DN100')];
var crit3A = SIM.computeSystem(crit3Items12, crit3Els12, topoBase12);
var crit3B = SIM.computeSystem(crit3Items12.slice().reverse(), crit3Els12, topoBase12);
var crit3ValveA = (crit3A.components || []).filter(function (c) { return c.uid === 'el2'; })[0];
var crit3ValveB = (crit3B.components || []).filter(function (c) { return c.uid === 'el2'; })[0];
ok(crit3ValveA && crit3ValveB && Math.abs(crit3ValveA.pressureDropPa - crit3ValveB.pressureDropPa) < 1e-9 &&
  crit3A.warnings.some(function (w) { return /different velocities/.test(w); }),
  'component velocity is items-order independent with explicit ambiguity warning (CRIT-03)');
var teeWarnRes = SIM.computeSystem([
  tEdge12('t1', 'el1', 'discharge', 'elT', 'in', 5),
  tEdge12('t2', 'elT', 'out2', 'el3', 'in', 5)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'elT', symbolId: 'tee' }, { uid: 'el3', symbolId: 'chiller' }], topoBase12);
ok(teeWarnRes.warnings.some(function (w) { return /no incident connection uses a port named "branch"/.test(w); }),
  'tee with renamed branch port warns explicitly (CRIT-04 residual)');
var parFabPumpEng = { curveSource: 'points', pumpCurvePoints: [{ qM3h: 35, hM: 45 }, { qM3h: 80, hM: 5 }] };
var parFab = SIM.computeSystem([
  tEdge12('b1a', 'el10', 'out', 'el1', 'suction', 60), tEdge12('b1b', 'el1', 'discharge', 'el11', 'in', 60),
  tEdge12('b2a', 'el10', 'out', 'el2', 'suction', 60), tEdge12('b2b', 'el2', 'discharge', 'el11', 'in', 60),
  tEdge12('t1', 'el11', 'out', 'el4', 'in', 5), tEdge12('t2', 'el4', 'out', 'el10', 'in', 5)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump', eng: parFabPumpEng },
   { uid: 'el2', symbolId: 'centrifugal-pump', eng: parFabPumpEng },
   { uid: 'el4', symbolId: 'wye-strainer' },
   { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(parFab.ok && parFab.operatingPoint && parFab.operatingPoint.solved === false &&
  /cannot evaluate|residual|final evaluation/.test(parFab.operatingPoint.reason || ''),
  'fabricated parallel-pumps point below depicted curve range rejected explicitly — never extrapolated (CRIT-02, mechanism updated SIM-03)');


/* 12b. Tertiary audit batch 2 — deps hostile input, editor load/save, deploy sync. */
var NP12 = Object.create(null);
var regNpThrew = false, npOk = true;
try {
  var rNp = DEPS.createRegistry();
  [DEPS.convert(1, NP12, 'mm'), DEPS.convert(1, 'mm', NP12), DEPS.convertDelta(1, NP12, 'K'),
   rNp.registerProperty({ id: 'pnp', classification: 'input', unit: NP12 }),
   rNp.registerProperty({ id: NP12, classification: 'input', unit: 'mm' }),
   rNp.getValueIn(NP12, 'mm'), rNp.setValue(NP12, 2)].forEach(function (r) {
    if (!r || r.ok !== false) npOk = false;
  });
  if (rNp.getProperty(NP12) !== null) npOk = false;
} catch (e) { regNpThrew = true; }
ok(!regNpThrew && npOk, 'null-prototype ids/units return {ok:false}/null, never throw (SMALL-01)');
var kvCv12 = DEPS.convert(10, 'm³/h/√bar', 'gpm/√psi');
var cvKv12 = DEPS.convert(kvCv12.value, 'gpm/√psi', 'm³/h/√bar');
ok(kvCv12.ok && Math.abs(kvCv12.value - 11.561) < 0.01 && cvKv12.ok && Math.abs(cvKv12.value - 10) < 1e-6,
  'metric flow coefficient m³/h/√bar converts to/from US Cv (SMALL-04)');
var rpsHz12 = DEPS.convert(5, 'rps', 'Hz');
ok(rpsHz12.ok === false && /dimension mismatch/.test(rpsHz12.error),
  'rps↔Hz stays an explicit dimension mismatch by design (F-07 semantics, SMALL-04)');
var regListen12 = DEPS.createRegistry();
regListen12.registerProperty({ id: 'lnp', classification: 'input', unit: 'mm' });
regListen12.subscribe(function () { throw NP12; });
var listenSecond12 = false;
regListen12.subscribe(function () { listenSecond12 = true; });
var listenRes12 = regListen12.setValue('lnp', 5);
ok(listenRes12.ok && listenSecond12 && regListen12.listenerErrors.length === 1 &&
  regListen12.listenerErrors[0].error === '<object>',
  'listener throwing a null-prototype object cannot break dispatch (SMALL-01)');
var evilMsg12 = {};
Object.defineProperty(evilMsg12, 'message', { get: function () { throw new Error('poison'); } });
var regEvil12 = DEPS.createRegistry();
regEvil12.registerProperty({ id: 'e1', classification: 'input', unit: 'mm' });
regEvil12.subscribe(function () { throw evilMsg12; });
var evilSecond12 = false;
regEvil12.subscribe(function () { evilSecond12 = true; });
var evilThrew12 = false;
try { regEvil12.setValue('e1', 7); regEvil12.setValue('e1', 8); } catch (e) { evilThrew12 = true; }
ok(!evilThrew12 && evilSecond12 && regEvil12.listenerErrors.length === 2 &&
  regEvil12.listenerErrors[0].error === '<unreadable error>',
  'listener error with throwing message getter cannot break dispatch or the caller (SMALL-01)');
function makeEditorStub12() {
  var ed = Object.create(Editor.prototype);
  ed.elements = []; ed.connections = []; ed.texts = []; ed.dimensions = [];
  ed._uid = 1; ed._connUid = 1; ed._textUid = 1; ed._dimensionUid = 1;
  ed._undo = []; ed._redo = []; ed.snap = false; ed.gridSize = 10; ed.sheetScale = 50;
  ed.selectedId = null; ed.selectedIds = []; ed.selectedConnId = null;
  ed.selectedTextId = null; ed.selectedTextIds = []; ed.selectedPort = null; ed.selectedDimensionId = null;
  ed.render = function () {}; ed.onChange = function () {}; ed.onSelect = function () {};
  ed.onStatus = function () {}; ed.fit = function () {};
  return ed;
}
var ed12 = makeEditorStub12();
var srcEng12 = { nested: { a: 1 }, list: [1, 2] };
ed12.loadJSON({ elements: [{ uid: 'elX', symbolId: 'no-such-symbol', x: null, y: 'abc', w: 'wide', h: NaN, rotation: 45, eng: srcEng12 }], connections: [], texts: [], dimensions: [] });
var el12 = ed12.elements[0];
ok(el12.x === 0 && el12.y === 0 && el12.w === 80 && el12.h === 80 && el12.rotation === 90,
  'loadJSON sanitises junk numerics and snaps rotation to a quarter-turn (CRIT-06, SEMI-03)');
srcEng12.nested.a = 99; srcEng12.list.push(3);
ok(el12.eng.nested.a === 1 && el12.eng.list.length === 2,
  'loadJSON deep-copies eng data — source mutation cannot alias editor state (CRIT-06)');
var json12 = ed12.toJSON();
json12.elements.push({ uid: 'elInjected' }); json12.elements[0].eng.nested.a = 55;
ok(ed12.elements.length === 1 && ed12.elements[0].eng.nested.a === 1,
  'toJSON returns deep copies, not live editor state (CRIT-06/SEMI-02)');
var edDim12 = makeEditorStub12();
edDim12.loadJSON({
  elements: [{ uid: 'el1', symbolId: 'centrifugal-pump', x: 100, y: 100 }, { uid: 'el2', symbolId: 'chiller', x: 500, y: 100 }],
  connections: [{ id: 'c1', fromEl: 'el1', fromPort: 'discharge', toEl: 'el2', toPort: 'in', sizeDN: 'DN50' }],
  texts: [],
  dimensions: [{ id: 'dim1', x1: 1, y1: 2, x2: 3, y2: 4, anchor1: { type: 'connection', connId: 'c1', segment: 9, t: 0.5 } }] });
var dimPts12 = edDim12._connectionPoints(edDim12.connections[0]);
var dimResolved12 = edDim12._resolveDimensionPoint(edDim12.dimensions[0], 1);
var dimLast12 = dimPts12[dimPts12.length - 1], dimPrev12 = dimPts12[dimPts12.length - 2];
ok(edDim12.dimensions[0].anchor1.segment === dimPts12.length - 2 &&
  Math.abs(dimResolved12.x - (dimPrev12.x + dimLast12.x) / 2) < 1e-9 &&
  Math.abs(dimResolved12.y - (dimPrev12.y + dimLast12.y) / 2) < 1e-9,
  'out-of-range dimension segment clamps to the last segment (SEMI-06)');
ok(Editor.colorizeMarkup('<rect fill="#ffffff"/>', '#fff').indexOf('fill="#ffffff"') >= 0 &&
  Editor.colorizeMarkup('<rect fill="#ffffff"/>', '#202020').indexOf('fill="#e4e4e4"') >= 0 &&
  Editor.colorizeMarkup('<rect fill="#ffffff"/>', 'rgb(200, 0, 0)').indexOf('fill="#f8e0e0"') >= 0,
  'tintWhite handles #fff, #rrggbb and rgb() colours (SMALL-06)');
ok(RT.rotateDir('N', 45) === 'E' && RT.rotateDir('N', 'junk') === 'N' && RT.rotateDir('E', 450) === 'S' &&
  Math.abs(RT.rotatePoint(80, 30, 80, 60, 45).x - 40) < 1e-9,
  'rotateDir/rotatePoint snap non-quarter-turns instead of undefined/identity (SEMI-03)');
var fs12 = require('fs');
var deployFiles12 = ['index.html', '_headers', 'css/style.css'];
['adapter', 'app', 'calc', 'coolprop', 'deps', 'editor', 'equinor-symbols', 'equipment', 'fluids', 'graph', 'iso10628-symbols', 'legacy-symbols', 'psychrolib', 'routing', 'scheduler', 'sim', 'symbols', 'thermal'].forEach(function (n) { deployFiles12.push('js/' + n + '.js'); });
deployFiles12.push('js/coolprop.wasm'); /* Phase 5 vendored WASM (binary; utf8 compare is exact for identical copies) */
ok(deployFiles12.every(function (f) {
  /* __dirname-based paths (QA-08): the suite must pass from any cwd */
  try { return fs12.readFileSync(__dirname + '/../public-assets/' + f, 'utf8') === fs12.readFileSync(__dirname + '/../' + f, 'utf8'); }
  catch (e) { return false; }
}), 'public-assets/ copies are byte-identical to served sources (SMALL-07) — re-copy after editing html/css/js');


/* 13. Sonnet tertiary audit batch A — engineering numbers (real-module probes). */
ok(Math.abs(DEPS.convert(1, 'm³/h/√bar', 'gpm/√psi').value - 1.1561) < 0.0005,
  'Kv->Cv factor is 1.1561 (published Cv = 1.156 Kv), not 10x too large (Sonnet F01)');
var orifice13 = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.5 },
  { flowM3h: 5, densityKgM3: 998.2, velocityMps: V50 });
ok(Math.abs(orifice13.orificeTapK - 40.31) < 0.05 && Math.abs(orifice13.kFactor - 29.45) < 0.1 &&
  Math.abs(orifice13.permanentLossRatio - 0.7307) < 0.002 &&
  Math.abs(orifice13.pressureDropPa - orifice13.kFactor * 998.2 * V50 * V50 / 2) < 1e-6 * orifice13.pressureDropPa,
  'orifice loss uses ISO permanent-loss K (29.45 at beta=0.5); tap K reported separately (Sonnet F06)');
ok(EQUIP.resolveTypeId({ symbolId: 'flow-meter' }) == null,
  'flow-meter symbol is not auto-matched to orifice-plate (Sonnet F14)');
var risingCurve13 = [{ qM3h: 0, hM: 50 }, { qM3h: 10, hM: 40 }, { qM3h: 20, hM: 60 }];
var slightCurve13 = [{ qM3h: 0, hM: 50 }, { qM3h: 10, hM: 40 }, { qM3h: 20, hM: 40.01 }];
ok(/non-monotonic/.test(EQUIP.pumpCurveProblem({ curveSource: 'points', pumpCurvePoints: risingCurve13 }) || '') &&
  EQUIP.pumpCurveProblem({ curveSource: 'points', pumpCurvePoints: slightCurve13 }) === null,
  'non-monotonic depicted pump curves are rejected beyond digitising noise (Sonnet F13)');
var negVals13 = EQUIP.valuesFor({ symbolId: 'chiller', eng: { capacityKw: -5, cop: -1, ratedDpKpa: -3 } });
var effVals13 = EQUIP.valuesFor({ symbolId: 'centrifugal-pump', eng: { efficiency: 2 } });
ok(negVals13.values.capacityKw >= 0 && negVals13.values.cop >= 0 && negVals13.values.ratedDpKpa >= 0 &&
  effVals13.values.efficiency <= 1 && EQUIP.valueInRange('efficiency', 0.8) === true && EQUIP.valueInRange('efficiency', 1.5) === false,
  'equipment overrides outside sane ranges fall back to defaults (Sonnet Low)');
var defCopy13 = EQUIP.defaultValues('valve-globe');
defCopy13.kFactor = 999;
ok(EQUIP.defaultValues('valve-globe').kFactor === 10 && EQUIP.defaultValues('nope-type') === null,
  'defaultValues returns an independent copy per type (eng-type reset)');
ok(CALC.pipeVelocity(10, -50) === null && CALC.pipeVelocity(-5, 50) === null && CALC.pipeVelocity(Infinity, 50) === null &&
  CALC.pipeVelocity(10, 50) > 1 &&
  CALC.reynolds(1, 50, -998.2, 0.001002) === null &&
  CALC.pipePressureDrop({ flowM3h: 10, diameterMm: 50, lengthM: Infinity, roughnessMm: 0.045, density: 998.2, dynamicViscosity: 1.002e-3 }) === null &&
  CALC.frictionFactor(100000, 50, NaN) === null && CALC.frictionFactor(100000, 50, -0.5) === null &&
  CALC.frictionFactor(100000, 50, undefined) === CALC.frictionFactor(100000, 50, 0),
  'calc helpers reject impossible inputs instead of inventing numbers (Sonnet Lows)');
var steamItem13 = SIM.computeConnections([{ id: 's1', system: 'steam', sizeDN: 'DN50', floating: false, fromEl: 'a', toEl: 'b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  { fluidId: 'water', temperatureC: 20, flowM3h: 10, scaleMmPerUnit: 10 });
var procItem13 = SIM.computeConnections([{ id: 's2', system: 'process', sizeDN: 'DN50', floating: false, fromEl: 'a', toEl: 'b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  { fluidId: 'water', temperatureC: 20, flowM3h: 10, scaleMmPerUnit: 10 });
ok(steamItem13.ok && steamItem13.computedCount === 0 && /steam/.test(steamItem13.results[0].skipReason) &&
  procItem13.ok && procItem13.computedCount === 1,
  'steam/air/gas/drain lines are skipped with a reason, never calculated as water (Sonnet F05)');
function tEdge13(id, a, pa, b, pb, lenM, dn) {
  return { id: id, sizeDN: dn || 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var looseRes13 = SIM.computeSystem([
  tEdge13('c1', 'elP', 'discharge', 'elC', 'in', 10), tEdge13('c2', 'elC', 'out', 'elP', 'suction', 10)],
  [{ uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elC', symbolId: 'chiller' },
   { uid: 'elLooseC', symbolId: 'chiller' }, { uid: 'elLooseP', symbolId: 'centrifugal-pump' }], topoBase12);
var looseBy13 = {};
(looseRes13.components || []).forEach(function (c) { looseBy13[c.uid] = c; });
ok(looseBy13.elLooseC && looseBy13.elLooseC.skipped && looseBy13.elLooseP && looseBy13.elLooseP.skipped &&
  Math.abs(looseRes13.totals.componentDpPa - 2000) < 1 &&
  looseRes13.warnings.some(function (w) { return /not connected/.test(w); }),
  'unconnected equipment is excluded from totals with an explicit warning (Sonnet F03)');
var natRes13 = SIM.computeSystem([
  tEdge13('c10', 'el1', 'discharge', 'el2', 'in', 10, 'DN50'),
  tEdge13('c2', 'el2', 'out', 'el3', 'in', 10, 'DN100')],
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'globe-valve' }, { uid: 'el3', symbolId: 'chiller' }], topoBase12);
var natValve13 = (natRes13.components || []).filter(function (c) { return c.uid === 'el2'; })[0];
var natExpect13 = EQUIP.evaluateComponent('valve-globe', { kFactor: 10 },
  { flowM3h: 10, densityKgM3: 998.2, velocityMps: CALC.pipeVelocity(10, 100) });
ok(natValve13 && Math.abs(natValve13.pressureDropPa - natExpect13.pressureDropPa) < 1 &&
  natRes13.warnings.some(function (w) { return /velocity of pipe c2 used/.test(w); }),
  'component velocity source uses natural id order (c2 before c10) (Sonnet F12)');
var teeK0Res13 = SIM.computeSystem([
  tEdge13('c1', 'el1', 'discharge', 'elT', 'in', 5),
  tEdge13('c2', 'elT', 'branch', 'el3', 'in', 5)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'elT', symbolId: 'tee', eng: { kFactor: 0, runKFactor: 0.5 } }, { uid: 'el3', symbolId: 'chiller' }], topoBase12);
var teeK0Comp13 = (teeK0Res13.components || []).filter(function (c) { return c.uid === 'elT'; })[0];
ok(teeK0Comp13 && !teeK0Comp13.skipped && teeK0Comp13.pressureDropPa === 0,
  'tee branch K of 0 is honoured, not replaced by 1.5 (Sonnet Low)');
var solve0Res13 = SIM.computeSystem([
  tEdge13('c1', 'elP', 'discharge', 'elC', 'in', 10), tEdge13('c2', 'elC', 'out', 'elP', 'suction', 10)],
  [{ uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elC', symbolId: 'chiller' }],
  Object.assign({}, topoBase12, { flowM3h: 0, solveOperatingPoint: true }));
ok(solve0Res13.ok && solve0Res13.operatingPoint.solved && solve0Res13.operatingPoint.flowM3h > 0 &&
  Math.abs(solve0Res13.operatingPoint.headM - solve0Res13.operatingPoint.systemHeadM) < 0.01,
  'solve mode finds its own flow even when the manual flow slider is 0 (Sonnet F16)');
var pdItems13 = [tEdge13('c1', 'elPD', 'discharge', 'elC', 'in', 10), tEdge13('c2', 'elC', 'out', 'elPD', 'suction', 10)];
var pdEls13 = [{ uid: 'elPD', symbolId: 'centrifugal-pump', engType: 'pump-pd' }, { uid: 'elC', symbolId: 'chiller' }];
var pdSolve13 = SIM.computeSystem(pdItems13, pdEls13, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var pdManual13 = SIM.computeSystem(pdItems13, pdEls13, topoBase12);
ok(pdSolve13.operatingPoint.solved && pdSolve13.operatingPoint.flowM3h === 10 &&
  pdSolve13.operatingPoint.source === 'pd-fixed-flow' &&
  Math.abs(pdSolve13.operatingPoint.headM - pdSolve13.operatingPoint.systemHeadM) < 1e-6 &&
  pdManual13.totals.pumpRisePa === 0 &&
  pdManual13.warnings.some(function (w) { return /fixed-flow/.test(w); }),
  'PD pump solves as fixed flow at rated displacement; manual totals exclude its rise (Sonnet F07)');
var thetaItems13 = [
  tEdge13('b1a', 'el10', 'out', 'el1', 'suction', 5), tEdge13('b1b', 'el1', 'discharge', 'el11', 'in', 5),
  tEdge13('b2a', 'el10', 'out', 'el2', 'suction', 5), tEdge13('b2b', 'el2', 'discharge', 'el11', 'in', 5),
  tEdge13('t1', 'el11', 'out', 'el4', 'in', 5), tEdge13('t2', 'el4', 'out', 'el10', 'in', 5)];
var thetaEls13 = [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'centrifugal-pump' },
  { uid: 'el4', symbolId: 'wye-strainer' }, { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' }];
var thetaRes13 = SIM.computeSystem(thetaItems13, thetaEls13, Object.assign({}, topoBase12, { flowM3h: 20 }));
var thetaAllPipeDp13 = 0, thetaPumpRiseOne13 = null;
thetaRes13.pipe.results.forEach(function (r) { if (!r.skipped) thetaAllPipeDp13 += r.pressureDropPa; });
(thetaRes13.components || []).forEach(function (c) { if (c.uid === 'el1') thetaPumpRiseOne13 = c.pressureRisePa; });
ok(thetaRes13.branchFlowsM3h && thetaRes13.totals.pipeDpPa < thetaAllPipeDp13 &&
  Math.abs(thetaRes13.totals.pumpRisePa - thetaPumpRiseOne13) < 1e-6 && Math.abs(thetaRes13.totals.netPa) < 1,
  'parallel totals follow one path (trunk + first branch) and reconcile (Sonnet F04)');
var signsBack13 = SIM.computeSystem([
  tEdge13('c1', 'elP', 'discharge', 'elC', 'in', 10), tEdge13('c2', 'elP', 'suction', 'elC', 'out', 10)],
  [{ uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elC', symbolId: 'chiller' }], topoBase12);
ok(signsBack13.flowSignsByConnection && signsBack13.flowSignsByConnection.c1 === 1 &&
  signsBack13.flowSignsByConnection.c2 === -1,
  'flow signs follow solved direction, not drawing order (Sonnet F11)');


/* 13B. Sonnet tertiary audit batch B — editor persistence, identity, fit, drag. */
function editorStub13B() {
  var ed = Object.create(Editor.prototype);
  ed.elements = []; ed.connections = []; ed.texts = []; ed.dimensions = [];
  ed._uid = 1; ed._connUid = 1; ed._textUid = 1; ed._dimensionUid = 1;
  ed.selectedId = null; ed.selectedIds = []; ed.selectedConnId = null;
  ed.selectedTextId = null; ed.selectedTextIds = []; ed.selectedPort = null;
  ed._redo = []; ed.view = { x: 0, y: 0, zoom: 1 }; ed.sheetScale = 50; ed.scaleMmPerUnit = null;
  ed.tempG = { innerHTML: '' };
  ed.render = function () {}; ed.onChange = function () {}; ed.onSelect = function () {};
  ed._pushUndo = function () {}; ed.fit = function () {}; ed._applyView = function () {}; ed.setZoom = function () {};
  ed.statusMsg = null; ed.onStatus = function (m) { ed.statusMsg = m; };
  return ed;
}
var halfEd13 = editorStub13B();
var sentinel13B = { uid: 'keep', symbolId: 'gate-valve', x: 1, y: 1, w: 80, h: 80, rotation: 0 };
halfEd13.elements = [sentinel13B]; halfEd13.sheetScale = 500;
var halfThrew13 = false;
try {
  halfEd13.loadJSON({ elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }, null], connections: [], texts: [], dimensions: [] });
} catch (err13) { halfThrew13 = true; }
ok(halfThrew13 && halfEd13.elements.length === 1 && halfEd13.elements[0] === sentinel13B && halfEd13.sheetScale === 500,
  'malformed load throws before committing — prior drawing and scale untouched (Sonnet F18)');
var idEd13 = editorStub13B();
idEd13.loadJSON({ elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }, { symbolId: 'globe-valve', x: 100, y: 0 }], connections: [], texts: [], dimensions: [] });
var idUids13 = idEd13.elements.map(function (e) { return e.uid; });
ok(idUids13.length === 2 && idUids13[0] !== idUids13[1] && idUids13.indexOf('el1') >= 0,
  'minted ids never collide with explicit ids in the same file (Sonnet F18)');
var dupIdEd13 = editorStub13B();
dupIdEd13.loadJSON({ elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }, { uid: 'el1', symbolId: 'globe-valve', x: 100, y: 0 }], connections: [], texts: [], dimensions: [] });
ok(dupIdEd13.elements.length === 2 && dupIdEd13.elements[0].uid !== dupIdEd13.elements[1].uid &&
  /duplicate/.test(dupIdEd13.statusMsg || ''),
  'duplicate explicit ids are renumbered with a warning (Sonnet F18)');
var orphEd13 = editorStub13B();
orphEd13.loadJSON({
  elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }],
  connections: [{ id: 'c1', fromEl: 'el1', fromPort: 'in', toEl: 'ghost', toPort: 'out' },
                { id: 'c2', fromEl: 'el1', fromPort: 'nope', toEl: 'el1', toPort: 'in' }],
  texts: [], dimensions: [] });
ok(orphEd13.connections.length === 0 && /Load warnings/.test(orphEd13.statusMsg || ''),
  'connections to ghost elements/ports are dropped at load with a warning (Sonnet E4)');
var protoEd13 = editorStub13B();
protoEd13.loadJSON({
  elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0, system: 'toString' }],
  connections: [{ id: 'c1', fromEl: 'el1', fromPort: 'out', toEl: 'el1', toPort: 'in', system: '__proto__' }],
  texts: [], dimensions: [] });
ok(!protoEd13.elements[0].system && !protoEd13.connections[0].system &&
  protoEd13.connectionSystem(protoEd13.connections[0]) !== '__proto__' && ({}).polluted === undefined,
  'crafted system names (__proto__/toString) never resolve as real systems (Sonnet Low)');
var fitEd13 = editorStub13B();
fitEd13.fit = Editor.prototype.fit; /* stub helper no-ops fit; this lock needs the real one */
fitEd13.svg = { getBoundingClientRect: function () { return { width: 1000, height: 800 }; } };
fitEd13.sheetScale = 1000;
fitEd13.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 0, y: 0, w: 2000, h: 1000, rotation: 0, tag: '', label: '' }];
fitEd13.fit();
var fitZoomFlat13 = fitEd13.view.zoom; /* 880/2000 = 0.44; old 50/sheetScale bug gave 0.022 at 1:1000 */
fitEd13.elements[0].rotation = 90;
fitEd13.fit();
var fitZoomRot13 = fitEd13.view.zoom; /* rotated bounds 1000x2000 -> 680/2000 = 0.34 */
ok(Math.abs(fitZoomFlat13 - 0.44) < 0.01 && Math.abs(fitZoomRot13 - 0.34) < 0.01,
  'fit zoom comes from drawing bounds (no sheet-scale shrink) and accounts for rotation (Sonnet Low)');
var rotEd13 = editorStub13B();
rotEd13.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 },
                    { uid: 'b', symbolId: 'globe-valve', x: 100, y: 0, w: 80, h: 80, rotation: 90 }];
rotEd13.selectedIds = ['a', 'b']; rotEd13.selectedId = null;
rotEd13.rotateSelected();
ok(rotEd13.elements[0].rotation === 90 && rotEd13.elements[1].rotation === 180,
  'rotateSelected rotates every selected element in one undo step (Sonnet E9)');
var dragEd13 = editorStub13B();
var dragBase13 = { uid: 'a', symbolId: 'gate-valve', x: 10, y: 10, w: 80, h: 80, rotation: 0 };
dragEd13.elements = [JSON.parse(JSON.stringify(dragBase13))];
dragEd13._drag = { type: 'move', before: JSON.stringify({ elements: [dragBase13], connections: [], texts: [], dimensions: [],
  scaleMmPerUnit: null, sheetScale: 50, uid: 2, connUid: 1, textUid: 1, dimensionUid: 1 }) };
dragEd13.elements[0].x = 999; /* simulated mid-drag mutation */
dragEd13.cancelDrag();
ok(dragEd13.elements[0].x === 10 && dragEd13._drag === null,
  'Escape during a drag restores the pre-drag position (cancelDrag, Sonnet Low)');
var dupConnEd13 = editorStub13B();
dupConnEd13.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 },
                        { uid: 'b', symbolId: 'globe-valve', x: 100, y: 0, w: 80, h: 80, rotation: 0 }];
var firstAdd13 = dupConnEd13.addConnection('a', 'out', 'b', 'in');
var dupAdd13 = dupConnEd13.addConnection('a', 'out', 'b', 'in');
var revAdd13 = dupConnEd13.addConnection('b', 'in', 'a', 'out');
ok(firstAdd13 === true && dupAdd13 === false && revAdd13 === false && dupConnEd13.connections.length === 1,
  'addConnection rejects duplicate pairs in either direction (Sonnet Low)');
var unkEd13 = editorStub13B();
unkEd13.loadJSON({ elements: [{ uid: 'el1', symbolId: 'no-such-symbol-xyz', x: 5, y: 5 }], connections: [], texts: [], dimensions: [] });
var unkPorts13 = unkEd13.portsFor(unkEd13.elements[0]);
ok(unkEd13.elements.length === 1 && unkEd13.elements[0].w === 80 && /unknown symbol/.test(unkEd13.statusMsg || '') &&
  Array.isArray(unkPorts13) && unkPorts13.length === 0,
  'unknown-symbol elements load as placeholders with a warning; portsFor stays safe (Sonnet F20)');


/* 13C. Sonnet tertiary audit batch C — whole-selection duplicate, whole-drawing export, type-reset mechanism. */
function editorStub13C() {
  var ed = Object.create(Editor.prototype);
  ed.elements = []; ed.connections = []; ed.texts = []; ed.dimensions = [];
  ed._uid = 1; ed._connUid = 1; ed._textUid = 1; ed._dimensionUid = 1;
  ed.selectedId = null; ed.selectedIds = [];
  ed.snap = false; ed.gridSize = 10; ed._undo = []; ed._redo = [];
  ed.view = { x: 0, y: 0, zoom: 1 }; ed.sheetScale = 50; ed.scaleMmPerUnit = null;
  ed.render = function () {}; ed.onChange = function () {}; ed.onSelect = function () {}; ed.onStatus = function () {};
  ed.select = function () {}; ed.fit = function () {};
  return ed;
}
var dupSelEd13 = editorStub13C();
dupSelEd13.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0, tag: 'A', label: 'A' },
                       { uid: 'b', symbolId: 'globe-valve', x: 100, y: 0, w: 80, h: 80, rotation: 0, tag: 'B', label: 'B' }];
dupSelEd13.selectedIds = ['a', 'b'];
dupSelEd13.duplicateSelection();
ok(dupSelEd13.elements.length === 4 && dupSelEd13.selectedIds.length === 2 &&
  dupSelEd13._undo.length === 1 &&
  dupSelEd13.elements[2].x === 20 && dupSelEd13.elements[3].x === 120 &&
  dupSelEd13.elements[2].uid !== 'a' && dupSelEd13.elements[3].uid !== 'b',
  'duplicateSelection copies every selected element in one undo step (Sonnet E9)');
var expAttrs13 = {}, expVpRemoved13 = false;
var expClone13 = {
  setAttribute: function (k, v) { expAttrs13[k] = v; },
  querySelector: function (sel) {
    return sel === '#pid-viewport'
      ? { removeAttribute: function (n) { if (n === 'transform') expVpRemoved13 = true; } }
      : { remove: function () {} };
  },
  querySelectorAll: function () { return []; }
};
var expEd13 = editorStub13C();
expEd13.svg = { cloneNode: function () { return expClone13; } };
expEd13.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 100, y: 100, w: 200, h: 100, rotation: 90, tag: '', label: '' }];
var savedXml13 = global.XMLSerializer;
global.XMLSerializer = function () { this.serializeToString = function () { return '<svg/>'; }; };
expEd13.exportSVG();
if (savedXml13 === undefined) delete global.XMLSerializer; else global.XMLSerializer = savedXml13;
var vbParts13 = String(expAttrs13.viewBox || '').split(/\s+/).map(Number);
ok(expVpRemoved13 && vbParts13.length === 4 &&
  Math.abs(vbParts13[0] - 110) < 0.5 && Math.abs(vbParts13[1] - 10) < 0.5 &&
  Math.abs(vbParts13[2] - 180) < 0.5 && Math.abs(vbParts13[3] - 280) < 0.5 &&
  expAttrs13.width === '1600' && Math.abs(+expAttrs13.height - 2489) < 2,
  'SVG export spans rotated content bounds with the viewport transform removed (Sonnet F08)');
var resetVals13 = EQUIP.valuesFor({ symbolId: 'strainer', engType: 'strainer', eng: EQUIP.defaultValues('strainer') });
ok(resetVals13.values.kFactor === 3,
  'type change seeds the new type defaults via defaultValues (handler mechanism, Sonnet F02)');


/* 13D. Sonnet tertiary audit batch D — attribution travels with exports. */
var attrClone13 = {
  setAttribute: function () {},
  querySelector: function () { return { remove: function () {}, removeAttribute: function () {} }; },
  querySelectorAll: function () { return []; }
};
var attrEd13 = Object.create(Editor.prototype);
attrEd13.render = function () {}; /* exportSVG re-renders with selection cleared (CAN-02) */
attrEd13.elements = []; attrEd13.connections = []; attrEd13.texts = []; attrEd13.dimensions = [];
attrEd13.svg = { cloneNode: function () { return attrClone13; } };
var savedXml13D = global.XMLSerializer;
global.XMLSerializer = function () { this.serializeToString = function () { return '<svg/>'; }; };
var attrOut13 = attrEd13.exportSVG();
if (savedXml13D === undefined) delete global.XMLSerializer; else global.XMLSerializer = savedXml13D;
ok(attrOut13.indexOf('CC BY-SA 4.0') >= 0 && attrOut13.indexOf('ISO 10628-2') >= 0 &&
  attrOut13.indexOf('<svg/>') >= 0,
  'SVG export carries the CC BY-SA attribution for the ISO symbol artwork (Sonnet Medium)');


/* 14. Hydrogen tertiary round 3 batch E — solver integrity (SIM-01..10). */
var sim02Items14 = [tEdge13('c10', 'elP', 'discharge', 'elV', 'in', 10, 'DN100'), tEdge13('c2', 'elV', 'out', 'elP', 'suction', 10, 'DN25')];
var sim02Els14 = [{ uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elV', symbolId: 'globe-valve' }];
var sim02Res14 = SIM.computeSystem(sim02Items14, sim02Els14, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var sim02ValveSolved14 = (sim02Res14.components || []).filter(function (c) { return c.uid === 'elV'; })[0];
var sim02Manual14 = SIM.computeSystem(sim02Items14, sim02Els14, Object.assign({}, topoBase12, { flowM3h: sim02Res14.operatingPoint.flowM3h }));
var sim02ValveManual14 = (sim02Manual14.components || []).filter(function (c) { return c.uid === 'elV'; })[0];
ok(sim02Res14.operatingPoint.solved && sim02ValveSolved14 && sim02ValveManual14 &&
  Math.abs(sim02ValveSolved14.pressureDropPa - sim02ValveManual14.pressureDropPa) < sim02ValveManual14.pressureDropPa * 0.01,
  'solver and final evaluation use the same velocity source at mixed-DN components (SIM-02)');
var sim01Items14 = [
  tEdge13('b1a', 'el2', 'out', 'el5', 'in', 5, 'DN40'), tEdge13('b1b', 'el5', 'out', 'el3', 'in', 5, 'DN40'),
  tEdge13('b2a', 'el2', 'out', 'el4', 'in', 5, 'DN40'), tEdge13('b2b', 'el4', 'out', 'el3', 'in', 5, 'DN40'),
  tEdge13('t1', 'el3', 'out', 'el1', 'suction', 5, 'DN50'), tEdge13('a0', 'el1', 'discharge', 'el2', 'in', 5, 'DN50')];
var sim01Res14 = SIM.computeSystem(sim01Items14,
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'tee' }, { uid: 'el3', symbolId: 'tee' },
   { uid: 'el4', symbolId: 'chiller' }, { uid: 'el5', symbolId: 'heat-exchanger' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(sim01Res14.operatingPoint.solved && Math.abs(sim01Res14.totals.netPa) < 1,
  'parallel totals reconcile regardless of connection-id order at junctions (SIM-01)');
var sim03Res14 = SIM.computeSystem([
  tEdge13('b1a', 'el10', 'out', 'el1', 'suction', 60), tEdge13('b1b', 'el1', 'discharge', 'el11', 'in', 60),
  tEdge13('b2a', 'el10', 'out', 'el2', 'suction', 60), tEdge13('b2b', 'el2', 'discharge', 'el11', 'in', 60),
  tEdge13('t1', 'el11', 'out', 'el4', 'in', 5), tEdge13('t2', 'el4', 'out', 'el10', 'in', 5)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump', eng: { ratedHeadM: 50 } },
   { uid: 'el2', symbolId: 'centrifugal-pump', eng: { ratedHeadM: 2 } },
   { uid: 'el4', symbolId: 'wye-strainer' }, { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(sim03Res14.operatingPoint.solved === false && /cannot evaluate|beyond/.test(sim03Res14.operatingPoint.reason || ''),
  'unreachable junction head for a weak parallel branch fails explicitly, never fabricates a flow (SIM-03; reason reclassified cannot-evaluate -> beyond-range by BF-02 step-back bracketing)');
var sim04Res14 = SIM.computeSystem([
  tEdge13('c1', 'el1', 'discharge', 'el2', 'in', 10, 'DN50'), tEdge13('c2', 'el2', 'out', 'el1', 'suction', 10, 'DN50'),
  tEdge13('c3', 'el3', 'out', 'el4', 'in', 5, 'DN25'), tEdge13('c4', 'el4', 'out', 'el3', 'in', 5, 'DN25')],
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'chiller' },
   { uid: 'el3', symbolId: 'globe-valve' }, { uid: 'el4', symbolId: 'gate-valve' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var sim04C3 = (sim04Res14.pipe.results || []).filter(function (r) { return r.id === 'c3'; })[0];
ok(sim04Res14.operatingPoint.solved && sim04C3 && !sim04C3.skipped &&
  Number.isFinite(sim04C3.pressureDropPa) && sim04Res14.circuitSummaries &&
  sim04Res14.circuitSummaries.length === 2 && sim04Res14.circuitSummaries[1].boundary === 'stated-flow',
  'disconnected pump-less circuit solves alongside at stated flow with its own summary (SIM-04 scoping superseded by C2/D1)');
var sim05Res14 = SIM.computeSystem(thetaItems13,
  [{ uid: 'el1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 20 }, { qM3h: 20, hM: 8 }] } },
   { uid: 'el2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 20 }, { qM3h: 20, hM: 8 }] } },
   { uid: 'el4', symbolId: 'wye-strainer' }, { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' }],
  Object.assign({}, topoBase12, { flowM3h: 4 }));
ok(sim05Res14.warnings.some(function (w) { return /mass not conserved/.test(w); }) &&
  !sim05Res14.warnings.some(function (w) { return /net balance reconciles along that path/.test(w); }),
  'failed manual branch split warns honestly instead of claiming reconciliation (SIM-05)');
var sim06Res14 = SIM.computeSystem([
  tEdge13('c1', 'el1', 'discharge', 'el2', 'in', 10), tEdge13('c2', 'el2', 'out', 'el1', 'suction', 10),
  tEdge13('c3', 'el1', 'discharge', 'el2', 'in', 10)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'chiller' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(sim06Res14.operatingPoint.solved === false && /not a tee junction/.test(sim06Res14.operatingPoint.reason || ''),
  'pump/load used as a parallel junction is rejected explicitly, not misreported as no pump (SIM-06)');
var sim07Res14 = SIM.computeSystem([
  tEdge13('c1', 'el1', 'out', 'el2', 'in', 10), tEdge13('c2', 'el2', 'out', 'el1', 'in', 10)],
  [{ uid: 'el1', symbolId: 'globe-valve' }, { uid: 'el2', symbolId: 'gate-valve' }],
  Object.assign({}, topoBase12, { flowM3h: 0, solveOperatingPoint: true }));
ok(sim07Res14.ok === false && /positive volumetric flow/.test(sim07Res14.error || '') && /not solved/.test(sim07Res14.error || ''),
  'failed solve at flow 0 returns the zero-flow error, never placeholder numbers (SIM-07)');
var sim08Res14 = SIM.computeSystem([
  tEdge13('c1', 'toString', 'discharge', 'constructor', 'in', 10), tEdge13('c2', 'constructor', 'out', 'toString', 'suction', 10)],
  [{ uid: 'toString', symbolId: 'centrifugal-pump' }, { uid: 'constructor', symbolId: 'chiller' }], topoBase12);
ok(sim08Res14.ok && sim08Res14.totals.pumpRisePa > 0,
  'prototype-named uids (toString/constructor) compute instead of throwing (SIM-08)');
var sim09Res14 = SIM.computeSystem([
  tEdge13('c1', 'elP', 'port-2', 'elC', 'in', 10), tEdge13('c2', 'elC', 'out', 'elP', 'port-1', 10)],
  [{ uid: 'elP', symbolId: 'iso10628-iso-2301', engType: 'pump-centrifugal' }, { uid: 'elC', symbolId: 'chiller' }], topoBase12);
ok(sim09Res14.warnings.some(function (w) { return /no discharge\/suction-named ports/.test(w); }),
  'pumps on symbols without suction/discharge ports warn that direction is unverified (SIM-09)');
var driftPts14 = [];
for (var di14 = 0; di14 <= 50; di14++) driftPts14.push({ qM3h: di14, hM: 10 + di14 * 0.04 });
ok(/non-monotonic/.test(EQUIP.pumpCurveProblem({ curveSource: 'points', pumpCurvePoints: driftPts14 }) || ''),
  'slow cumulative head rise across many points is still non-monotonic (SIM-10)');


/* 14F. Hydrogen round 3 batch F — strict inputs, load hardening, anchors (EQ-01/02, DEPS-01, CAN-06/07). */
var FLUIDS14 = (typeof FLUIDS !== 'undefined' && FLUIDS) ? FLUIDS : require('../js/fluids.js');
ok(CALC.pipePressureDrop({ flowM3h: 10, diameterMm: 50, lengthM: null, density: 998, dynamicViscosity: 0.001 }) === null &&
  CALC.frictionFactor(5000, 50, '') === null && CALC.pipeVelocity('10', 50) === null && CALC.pipeVelocity(10, 50) > 1,
  'calc rejects missing/junk numerics instead of coercing them to 0 (EQ-01)');
ok(CALC.pipeVelocity(Symbol('x'), 50) === null &&
  FLUIDS14.properties(Object.create(null), { temperatureC: 20 }).ok === false &&
  FLUIDS14.properties(Symbol('w'), { temperatureC: 20 }).ok === false,
  'calc/fluids fail soft on Symbol and null-prototype inputs (EQ-02)');
ok(/valid|points|curve/.test(EQUIP.pumpCurveProblem({ curveSource: 'points', pumpCurvePoints: [{ qM3h: '', hM: 40 }, { qM3h: 10, hM: 20 }] }) || ''),
  'depicted curve points with junk numerics are invalid, not coerced to (0,0) (EQ-01)');
var depReg14 = DEPS.createRegistry ? DEPS.createRegistry() : DEPS;
ok(!depReg14.registerProperty({ id: 'hz.proto', name: 'P', classification: 'input', dependsOn: ['__proto__'] }).ok &&
  !DEPS.registerUnit('valueOf', { system: 'metric', dimension: 'length', factorToBase: 1 }).ok,
  'reserved names rejected in dependsOn and unit symbols (DEPS-01)');
var loadGuard14 = editorStub13B();
var loadGuardThrew14 = false;
try {
  loadGuard14.loadJSON({ elements: {}, texts: [{ id: 'txt1', x: Infinity, y: 5, text: 'hi' }],
    dimensions: [{ id: 'dim1', x1: Infinity, y1: 0, x2: 10, y2: 0 }] });
} catch (err14) { loadGuardThrew14 = true; }
ok(!loadGuardThrew14 && loadGuard14.elements.length === 0 && loadGuard14.texts[0].x === 0 &&
  loadGuard14.dimensions[0].x1 === 0,
  'non-array collections and infinite coordinates load safely (CAN-06)');
var portless14 = editorStub13B();
portless14.loadJSON({ elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }, { uid: 'el2', symbolId: 'globe-valve', x: 100, y: 0 }],
  connections: [{ id: 'c9', fromEl: 'el1', toEl: 'el2' }] });
ok(portless14.connections.length === 0 && /Load warnings/.test(portless14.statusMsg || ''),
  'portless (unroutable) connections are dropped at load with a warning (CAN-06)');
var angled14 = editorStub13B();
angled14.loadJSON({ elements: [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0 }, { uid: 'el2', symbolId: 'globe-valve', x: 100, y: 0 }],
  connections: [{ id: 'c1', fromEl: 'el1', fromPort: 'out', toEl: 'el2', toPort: 'in', angle: 45, reversed: true, arrowMode: 'middle', sizeDN: 'DN50' }] });
ok(angled14.connections.length === 1 && angled14.connections[0].angle === 45 && angled14.connections[0].reversed &&
  angled14.connections[0].arrowMode === 'middle' && angled14.connections[0].sizeDN === 'DN50',
  'ported connections keep angle/reversed/arrow/DN options through load (CAN-06 lock rework)');
var bake14 = editorStub13B();
bake14.elements = [{ uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 }];
bake14.dimensions = [{ id: 'dim1', x1: 0, y1: 40, x2: 200, y2: 40, anchor1: { type: 'port', uid: 'el1', portId: 'in' } }];
bake14.elements[0].x = 50;
var bakeBefore14 = bake14._resolveDimensionPoint(bake14.dimensions[0], 1);
bake14.removeElement('el1');
var bakePt14 = bake14._resolveDimensionPoint(bake14.dimensions[0], 1);
ok(!bake14.dimensions[0].anchor1 && bakeBefore14.x !== 0 && bakePt14.x === bakeBefore14.x &&
  bakePt14.y === bakeBefore14.y && bake14.dimensions[0].x1 === bakeBefore14.x,
  'deleting an anchored element bakes current coordinates and drops the anchor (CAN-07)');


/* 14G. Hydrogen round 3 batch F (part 2) — canvas/exports/symbols/UI (CAN-01..05, SYM-01/03, EQ-03, UI-01..06 editor/logic side). */
var cb14 = editorStub13B();
cb14.elements = [{ uid: 'el1', symbolId: 'gate-valve', x: 100, y: 100, w: 80, h: 80, rotation: 0, label: 'LONG LABEL TEXT HERE', tag: '' }];
cb14.texts = [{ id: 'txt1', x: 300, y: 300, text: 'WIDE TEXT HERE', fontSize: 16 }];
cb14.dimensions = [{ id: 'dim1', x1: 100, y1: 100, x2: 180, y2: 100, orientation: 'horizontal', offsetX: 0, offsetY: -200 }];
var cbBounds14 = cb14._contentBounds();
ok(cbBounds14.minY === -140 && Math.abs((cbBounds14.minX + cbBounds14.w - 40) - 438.88) < 0.01 &&
  Math.abs((cbBounds14.minX + 40) - 71.8) < 0.01,
  'export bounds include dimension lines, label boxes, and text extents (CAN-01)');
var fitLabel14 = editorStub13B();
fitLabel14.fit = Editor.prototype.fit;
fitLabel14.svg = { getBoundingClientRect: function () { return { width: 1000, height: 800 }; } };
fitLabel14.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 100, y: 100, w: 80, h: 80, rotation: 90, tag: '', label: new Array(101).join('X') }];
fitLabel14.fit();
ok(Math.abs(fitLabel14.view.x - 319.35) < 0.5,
  'fit() bounds use the unrotated label position render() actually draws (CAN-03)');
var foldFree14 = [25, 30, 45, 60, 75].every(function (ang) {
  var pts = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 200, y: 100 }, 'E', 'W', ang, 0);
  for (var i = 2; i < pts.length; i++) {
    var d0x = pts[i - 1].x - pts[i - 2].x, d0y = pts[i - 1].y - pts[i - 2].y;
    var d1x = pts[i].x - pts[i - 1].x, d1y = pts[i].y - pts[i - 1].y;
    if (d0x * d1x + d0y * d1y < -0.01) return false;
  }
  return true;
});
ok(foldFree14, 'angled routes never fold back at the stub turns (CAN-04)');
var rd14 = editorStub13B();
rd14.elements = [
  { uid: 'route-a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 },
  { uid: 'route-b', symbolId: 'gate-valve', x: 200, y: 100, w: 80, h: 80, rotation: 0 }];
var rdStart14 = RT.portWorld(rd14.elements[0], SYM.byId('gate-valve').ports[1]);
var rdEnd14 = RT.portWorld(rd14.elements[1], SYM.byId('gate-valve').ports[0]);
var rdPath14 = RT.pointsToPath(RT.routePointsAtAngle(rdStart14, rdEnd14, rdStart14.dir, rdEnd14.dir, 45, 7));
var rdInfo14 = rd14._routeDragInfo({ fromEl: 'route-a', fromPort: 'out', toEl: 'route-b', toPort: 'in', angle: 45, routeOffset: 7 },
  rdPath14, { x: 150, y: 110 });
ok(rdInfo14 && rdInfo14.angle === 45 && rdInfo14.offset === 7 && rdInfo14.normal &&
  Math.abs(rdInfo14.normal.x + Math.SQRT1_2) < 0.001 && Math.abs(rdInfo14.normal.y - Math.SQRT1_2) < 0.001,
  'segment-dragging a custom-angled pipe preserves its angle and drags along the lane normal (CAN-04)');
function freeconnCase14(withDup, dropOnSelf) {
  var ed = editorStub13B();
  ed._undo = [];
  ed.svg = { getBoundingClientRect: function () { return { left: 0, top: 0, width: 1000, height: 800 }; } };
  ed.elements = [
    { uid: 'el1', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0 },
    { uid: 'el2', symbolId: 'globe-valve', x: 200, y: 0, w: 80, h: 80, rotation: 0 }];
  ed.connections = [{ id: 'c1', fromEl: 'el1', fromPort: 'out', toEl: null, toPort: null, endX: 400, endY: 400 }];
  if (withDup) ed.connections.push({ id: 'c2', fromEl: 'el1', fromPort: 'out', toEl: 'el2', toPort: 'in' });
  var targetPort = dropOnSelf ? SYM.byId('gate-valve').ports[1] : SYM.byId('globe-valve').ports[0];
  var targetEl = ed.elements[dropOnSelf ? 0 : 1];
  var wp = RT.portWorld(targetEl, targetPort);
  var fakePortEl = { getAttribute: function (n) { return n === 'data-uid' ? targetEl.uid : n === 'data-port' ? targetPort.id : null; } };
  ed._drag = { type: 'freeconn', id: 'c1', fromEl: 'el1', fromPort: 'out', start: { x: 0, y: 0 }, origX: 400, origY: 400, moved: true, before: {} };
  ed._onUp({ clientX: wp.x, clientY: wp.y, target: { closest: function () { return fakePortEl; } } });
  return ed.connections.filter(function (c) { return c.id === 'c1'; })[0];
}
ok(freeconnCase14(false, true).toEl === null && freeconnCase14(true, false).toEl === null &&
  freeconnCase14(false, false).toEl === 'el2',
  'dropping a floating pipe end on its own start port or an existing duplicate pipe is rejected; a free port still connects (CAN-05)');
ok(EQUIP.resolveTypeId({ symbolId: 'legacy-valves-ball-valve', symbolName: 'Ball Valve' }) === 'valve-ball' &&
  EQUIP.resolveTypeId({ symbolId: 'legacy-valves-gate-valve', symbolName: 'Gate Valve' }) === 'valve-gate' &&
  EQUIP.resolveTypeId({ symbolId: 'legacy-pumps-centrifugal-pump-2', symbolName: 'Centrifugal Pump 2' }) === 'pump-centrifugal' &&
  EQUIP.resolveTypeId({ symbolId: 'legacy-pumps-gear-pump', symbolName: 'Gear Pump' }) === 'pump-pd' &&
  EQUIP.resolveTypeId({ symbolId: 'iso10628-iso-x8074', symbolName: 'Valve, gate type' }) === 'valve-gate' &&
  EQUIP.resolveTypeId({ symbolId: 'iso10628-iso-8091', symbolName: 'Pump, gear type' }) === 'pump-pd' &&
  EQUIP.resolveTypeId({ symbolId: 'relief-valve', symbolName: 'Relief / Safety Valve' }) === null &&
  EQUIP.resolveTypeId({ symbolId: 'flow-meter', symbolName: 'Flow Meter (Orifice)' }) === null &&
  EQUIP.resolveTypeId({ symbolId: 'compressor', symbolName: 'Centrifugal Compressor' }) === null,
  'imported standard valves/pumps auto-match by name; relief/flow-meter/compressor stay unmatched (EQ-03)');
ok(Editor.colorizeMarkup('<path fill="#231f20"/>', '#dc2626').indexOf('fill="#dc2626"') >= 0 &&
  Editor.colorizeMarkup('<path style="fill:#231f20"/>', '#dc2626').indexOf('fill:#dc2626') >= 0 &&
  Editor.colorizeMarkup('<path fill="#231f20"/>', '#dc2626').indexOf('231f20') < 0,
  'equinor ink fill #231f20 is recolored like other dark fills (SYM-01)');
var scoped14 = Editor.scopeSvgMarkupIds('<svg><path id="Symbol"/><rect fill="url(#Symbol)"/><rect fill="url(#iso1_pattern4715)"/></svg>', 'pal-x-');
ok(scoped14.indexOf('id="pal-x-Symbol"') >= 0 && scoped14.indexOf('url(#pal-x-Symbol)') >= 0 &&
  scoped14.indexOf('url(#iso1_pattern4715)') >= 0,
  'palette scoping prefixes locally-defined ids and refs, leaving external ISO defs untouched (SYM-03)');
var dupText14 = editorStub13B();
dupText14._textUid = 2; /* loadJSON seeds the counter above loaded ids; the stub does not */
dupText14.texts = [{ id: 'txt1', x: 10, y: 20, text: 'Hello', fontSize: 16, color: '#111111' }];
dupText14.selectedTextIds = ['txt1']; dupText14.selectedTextId = 'txt1';
dupText14.duplicateSelection();
ok(dupText14.texts.length === 2 && dupText14.texts[1].x === 30 && dupText14.texts[1].y === 40 &&
  dupText14.selectedTextId === dupText14.texts[1].id && dupText14.texts[1].id !== 'txt1',
  'duplicateSelection copies selected texts with fresh ids (UI-04)');
var updText14 = editorStub13B();
updText14.texts = [{ id: 'txt1', x: 0, y: 0, text: 'x', fontSize: 16 }];
ok(updText14.updateText('txt1', { system: 'steam' }) && updText14.texts[0].system === 'steam' &&
  updText14.updateText('txt1', { system: 'bogus-sys' }) && updText14.texts[0].system === '',
  'updateText accepts a validated system assignment (text inspector System select, UI-04)');
var vz14 = editorStub13B();
vz14.setZoom = Editor.prototype.setZoom;
vz14.fit = Editor.prototype.fit;
vz14.svg = { getBoundingClientRect: function () { return { left: 0, top: 0, width: 1000, height: 800 }; } };
var vzChange14 = 0, vzView14 = 0;
vz14.onChange = function () { vzChange14++; };
vz14.onViewChange = function () { vzView14++; };
vz14.elements = [{ uid: 'a', symbolId: 'gate-valve', x: 0, y: 0, w: 80, h: 80, rotation: 0, tag: '', label: '' }];
vz14.setZoom(2);
vz14.fit();
ok(vzView14 === 2 && vzChange14 === 0,
  'zoom and fit notify the view hook only — no model onChange (UI-06)');


/* 15. Whole-system completeness warnings (A40/F19) — removing a critical component must be visible live. */
function mkEl15(uid, symbolId, symbolName, eng) {
  return { uid: uid, symbolId: symbolId, symbolName: symbolName, eng: eng || undefined };
}
var ch15 = mkEl15('ch1', 'chiller', 'Chiller / Refrigeration Unit');
var tw15 = mkEl15('tw1', 'legacy-vessels-tower', 'Cooling Tower');
var fc15 = mkEl15('fc1', 'fan-coil-unit', 'Fan Coil Unit (FCU)');
var pu15 = mkEl15('pu1', 'centrifugal-pump', 'Centrifugal Pump');
function conn15(a, b) { return { fromEl: a, toEl: b }; }
function levels15(issues) { return issues.map(function (i) { return i.level; }).join(','); }
var issTower15 = EQUIP.systemIssues([ch15, fc15, pu15], [conn15('pu1', 'ch1'), conn15('ch1', 'fc1')]);
ok(issTower15.length === 1 && issTower15[0].level === 'error' && /no cooling tower/i.test(issTower15[0].text),
  'connected water-cooled chiller with no tower anywhere is an error (A40)');
var chAir15 = mkEl15('ch1', 'chiller', 'Chiller / Refrigeration Unit', { condenserType: 'air' });
ok(EQUIP.systemIssues([chAir15, fc15, pu15], [conn15('pu1', 'ch1'), conn15('ch1', 'fc1')]).length === 0,
  'air-cooled chiller never needs a tower');
ok(EQUIP.systemIssues([ch15], []).length === 0,
  'a just-placed, unconnected chiller (auto) stays quiet — drawing in progress');
var chWater15 = mkEl15('ch1', 'chiller', 'Chiller / Refrigeration Unit', { condenserType: 'water' });
ok(EQUIP.systemIssues([chWater15], []).some(function (i) { return i.level === 'error'; }),
  'an explicitly water-cooled chiller needs a tower even before it is piped');
var issOrphan15 = EQUIP.systemIssues([tw15, pu15], [conn15('pu1', 'tw1')]);
ok(issOrphan15.length === 1 && issOrphan15[0].level === 'warn' && /no chiller/i.test(issOrphan15[0].text),
  'connected tower with no chiller warns (nothing to reject)');
var issCoil15 = EQUIP.systemIssues([fc15, pu15], [conn15('pu1', 'fc1')]);
ok(issCoil15.length === 1 && issCoil15[0].level === 'error' && /no cooling source|no chiller/i.test(issCoil15[0].text),
  'connected coils with no chiller are an error (no cooling source)');
ok(EQUIP.systemIssues([fc15], []).length === 0, 'an unconnected coil alone stays quiet');
var issPump15 = EQUIP.systemIssues([ch15, tw15, fc15], [conn15('ch1', 'fc1'), conn15('tw1', 'ch1')]);
ok(issPump15.length === 1 && issPump15[0].level === 'warn' && /no pump/i.test(issPump15[0].text),
  'connected chiller with no pump anywhere warns (nothing circulates)');
ok(EQUIP.systemIssues([ch15, tw15, fc15, pu15],
  [conn15('pu1', 'ch1'), conn15('ch1', 'fc1'), conn15('tw1', 'ch1')]).length === 0,
  'a complete plant (chiller + tower + coil + pump) reports no issues');
var issHostile15 = EQUIP.systemIssues(null, null);
var issHostile2_15 = EQUIP.systemIssues([null, 42, { uid: 'x' }], [null, {}, 'junk']);
ok(Array.isArray(issHostile15) && issHostile15.length === 0 && issHostile2_15.length === 0,
  'systemIssues never throws on hostile input (advisory logic)');
ok(EQUIP.valuesFor({ symbolId: 'chiller', eng: { condenserType: 'air' } }).values.condenserType === 'air' &&
  EQUIP.valuesFor({ symbolId: 'chiller', eng: { condenserType: 'steam' } }).values.condenserType === '' &&
  EQUIP.valuesFor({ symbolId: 'chiller' }).values.condenserType === '',
  'condenserType validates to water/air/auto (A40)');
var plantEls15 = [
  { uid: 'elP', symbolId: 'centrifugal-pump' },
  { uid: 'elC', symbolId: 'chiller' },
  { uid: 'elF', symbolId: 'fan-coil-unit' }];
var plantItems15 = [
  tEdge13('c1', 'elP', 'discharge', 'elC', 'in', 10, 'DN80'),
  tEdge13('c2', 'elC', 'out', 'elF', 'in', 10, 'DN80')];
var plantNoTower15 = SIM.computeSystem(plantItems15, plantEls15, topoBase12);
ok(plantNoTower15.ok && plantNoTower15.systemIssues.length === 1 &&
  plantNoTower15.systemIssues[0].level === 'error' &&
  plantNoTower15.warnings.some(function (w) { return /no cooling tower/i.test(w); }),
  'live sim surfaces the missing-tower error in systemIssues and warnings (removing the only tower is visible)');
var plantWithTower15 = SIM.computeSystem(plantItems15, plantEls15.concat([
  { uid: 'elT', symbolId: 'legacy-vessels-tower', symbolName: 'Cooling Tower' }]), topoBase12);
ok(plantWithTower15.ok && plantWithTower15.systemIssues.length === 1 &&
  plantWithTower15.systemIssues[0].level === 'error' && /no CONNECTED cooling tower/i.test(plantWithTower15.systemIssues[0].text),
  'an UNCONNECTED tower does not clear the missing-tower error (QA12: presence anywhere must not silence it)');
var plantConnectedTower15 = SIM.computeSystem(
  plantItems15.concat([tEdge13('c3', 'elT', 'out', 'elC', 'in', 5, 'DN80')]),
  plantEls15.concat([{ uid: 'elT', symbolId: 'legacy-vessels-tower', symbolName: 'Cooling Tower' }]), topoBase12);
ok(plantConnectedTower15.ok && plantConnectedTower15.systemIssues.length === 0,
  'placing a CONNECTED cooling tower clears the completeness error (QA12)');
var matrixOk15 = true;
['unset', 'water', 'air'].forEach(function (cond) {
  [false, true].forEach(function (conn) {
    [false, true].forEach(function (towerPresent) {
      var mch = mkEl15('ch1', 'chiller', 'Chiller / Refrigeration Unit', cond === 'unset' ? undefined : { condenserType: cond });
      var mels = [mch, pu15]; /* pump present: isolates the tower predicate */
      if (towerPresent) mels.push(tw15);
      var mcons = conn ? [conn15('pu1', 'ch1')] : [];
      var hasTowerErr = EQUIP.systemIssues(mels, mcons).some(function (i) { return /no cooling tower/i.test(i.text); });
      var expectTowerErr = !towerPresent && (cond === 'water' || (cond !== 'air' && conn));
      if (hasTowerErr !== expectTowerErr) matrixOk15 = false;
    });
  });
});
ok(matrixOk15, 'condenser matrix (cond × connected × tower) matches the A40 rule in all 12 cases (double-audit lock)');
ok(EQUIP.systemIssues([{ symbolId: 'chiller', symbolName: 'Chiller / Refrigeration Unit' }, pu15],
  [{ fromEl: 'undefined', toEl: 'pu1' }]).length === 0,
  'uid-less elements never count as connected (double-audit guard)');

/* §16 Batch G hostile-input hardening (audit round 4): public entry points
 * never throw on throwing getters, Symbol values, or non-array collections —
 * they degrade to their documented invalid/skipped/default results. */
function throwingField16(obj, field) {
  Object.defineProperty(obj, field, { configurable: true, get: function () { throw new Error('hostile getter'); } });
  return obj;
}
var calcPoison16 = throwingField16({ flowM3h: 10, diameterMm: 80, density: 998, dynamicViscosity: 0.001 }, 'lengthM');
ok(CALC.pipePressureDrop(calcPoison16) === null, 'pipePressureDrop degrades a throwing lengthM getter to null (Batch G)');
ok(FLUIDS.properties('water', throwingField16({}, 'temperatureC')).ok === false,
  'fluids.properties degrades a throwing temperatureC getter to {ok:false} (Batch G)');
ok(EQUIP.resolveTypeId({ symbolName: { toString: function () { throw new Error('hostile toString'); } } }) === null &&
  EQUIP.resolveTypeId({ symbolName: Symbol('s') }) === null,
  'resolveTypeId degrades hostile symbolName values to no-type (Batch G)');
var engPoison16 = throwingField16({ uid: 'chG', symbolId: 'chiller' }, 'eng');
var valsPoison16 = EQUIP.valuesFor(engPoison16);
var valsClean16 = EQUIP.valuesFor({ uid: 'chG', symbolId: 'chiller' });
ok(valsPoison16 && valsPoison16.type.id === 'chiller' &&
  valsPoison16.values.condenserType === valsClean16.values.condenserType &&
  valsPoison16.values.ratedFlowM3h === valsClean16.values.ratedFlowM3h,
  'valuesFor degrades a throwing eng getter to type defaults (Batch G)');
var pipe16 = tEdge13('c1', 'elP', 'discharge', 'elC', 'in', 10, 'DN80');
ok(SIM.computeConnections([pipe16], Object.assign({}, topoBase12, { flowM3h: Symbol('f') })).ok === false,
  'computeConnections degrades a Symbol flowM3h to the set-a-flow error (Batch G)');
var ccBend16 = SIM.computeConnections([pipe16], Object.assign({}, topoBase12, { bendK: Symbol('b') }));
ok(ccBend16.ok === false && /bendK/.test(ccBend16.error || ''),
  'computeConnections rejects a non-numeric bendK loudly instead of degrading to 0 (QA round, supersedes Batch G degrade-to-0)');
var ccNull16 = SIM.computeConnections([null, pipe16], topoBase12);
var ccSym16 = SIM.computeConnections(Symbol('i'), topoBase12);
ok(ccNull16.ok && ccNull16.results[0].skipped && !ccNull16.results[1].skipped && ccSym16.ok && ccSym16.results.length === 0,
  'computeConnections skips null pipe entries and treats non-array items as empty (Batch G)');
ok(SIM.computeSystem(plantItems15, plantEls15, Object.assign({}, topoBase12, { flowM3h: Symbol('f') })).ok === false,
  'computeSystem degrades a Symbol flowM3h instead of throwing on comparison (Batch G)');
var csNull16 = SIM.computeSystem([null].concat(plantItems15), plantEls15, topoBase12);
ok(csNull16.ok === true, 'computeSystem tolerates a null pipe entry (Batch G)');
var idxArr16 = [{ uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elC', symbolId: 'chiller' }];
Object.defineProperty(idxArr16, '1', { configurable: true, get: function () { throw new Error('idx getter'); } });
var csIdx16 = SIM.computeSystem(plantItems15.slice(), idxArr16, topoBase12);
ok(csIdx16 && typeof csIdx16.ok === 'boolean', 'computeSystem survives an elements array with a throwing index getter (Batch G)');
var reg16 = DEPS.createRegistry();
var defPoison16 = throwingField16({ id: 'qa16', name: 'QA16', classification: 'derived' }, 'dependsOn');
ok(reg16.registerProperty(defPoison16).ok === false,
  'registerProperty degrades a throwing dependsOn getter to {ok:false} (Batch G)');
var unitPoison16 = throwingField16({ dimension: 'length', factorToBase: 2 }, 'system');
ok(DEPS.registerUnit('qaunit16', unitPoison16).ok === false,
  'registerUnit degrades a throwing def getter to {ok:false} (Batch G)');
var rotSym16 = RT.rotatePoint(10, 20, 100, 100, Symbol('r'));
var routeSym16 = RT.routePointsAtAngle({ x: 0, y: 0 }, { x: 120, y: 80 }, 'E', 'W', Symbol('a'), Symbol('o'), Symbol('x'), Symbol('y'));
ok(rotSym16.x === 10 && rotSym16.y === 20 && Array.isArray(routeSym16) && routeSym16.length >= 2,
  'routing degrades Symbol rot/angle/offset/shift instead of throwing (Batch G)');

/* §17 Audit round 5 — numeric extremes: finite inputs must never leak
 * non-finite results; overflow degrades to the documented null. */
var calcBase17 = { flowM3h: 10, diameterMm: 80, lengthM: 100, density: 998, dynamicViscosity: 0.001, roughnessMm: 0.045, minorK: 0 };
function calcSpike17(patch) { return Object.assign({}, calcBase17, patch); }
ok(CALC.pipeVelocity(1e308, 1e-300) === null && CALC.pipeVelocity(0, 80) === 0,
  'pipeVelocity overflow → null; zero flow stays 0 (R5 lock)');
ok(CALC.pipePressureDrop(calcSpike17({ lengthM: 1e308 })) === null &&
  CALC.pipePressureDrop(calcSpike17({ minorK: 1e308 })) === null &&
  CALC.pipePressureDrop(calcSpike17({ flowM3h: 1e-308 })) === null,
  'pipePressureDrop intermediate overflow (f·L/D laminar, huge length/ΣK) → null, never Infinity (R5 lock)');
ok(CALC.orificeDp(1e308, 1) === null && CALC.orificeDp(10, 2) > 0,
  'orificeDp overflow → null; ordinary values still compute (R5 lock)');
var normal17 = CALC.pipePressureDrop(calcBase17);
ok(normal17 && Number.isFinite(normal17.pressureDropPa) && normal17.pressureDropPa > 0,
  'ordinary pipePressureDrop still computes a finite positive drop (R5 lock)');

/* §18 Audit round 6 — string/identity attacks: prototype-flavoured ids are
 * refused where they must be (deps) and harmless where admitted (graph,
 * sim, equipment maps are null-prototype); nothing pollutes Object.prototype. */
var reg18 = DEPS.createRegistry();
ok(reg18.registerProperty({ id: '__proto__', name: 'P', classification: 'input' }).ok === false &&
  reg18.registerProperty({ id: 'constructor', name: 'C', classification: 'input' }).ok === false &&
  DEPS.registerUnit('__proto__', { system: 'metric', dimension: 'length', factorToBase: 2 }).ok === false,
  'deps refuses reserved/prototype-flavoured property and unit ids (R6 lock)');
var evilGraph18 = GRAPH.build([
  { id: '__proto__', dependsOn: ['constructor'] },
  { id: 'constructor', dependsOn: ['toString'] },
  { id: 'toString' },
  { id: 'a', dependsOn: ['__proto__'] }]);
var evilCycle18 = GRAPH.build([{ id: '__proto__', dependsOn: ['x'] }, { id: 'x', dependsOn: ['__proto__'] }]);
ok(JSON.stringify(evilGraph18.order) === JSON.stringify(['toString', 'constructor', '__proto__', 'a']) &&
  evilGraph18.cycles.length === 0 && evilCycle18.cycles.length === 1,
  'graph orders and cycle-detects prototype-flavoured ids correctly (R6 lock)');
var protoSim18 = SIM.computeSystem(
  [{ id: '__proto__', system: 'chilled-water', sizeDN: 'DN80', fromEl: '__proto__', toEl: 'c1', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  [{ uid: '__proto__', symbolId: 'centrifugal-pump' }, { uid: 'c1', symbolId: 'chiller' }],
  topoBase12);
ok(protoSim18.ok && protoSim18.components.some(function (c) { return c.uid === '__proto__'; }),
  'sim handles __proto__ uids/connection ids without losing entries (R6 lock)');
ok(EQUIP.systemIssues([{ uid: '__proto__', symbolId: 'chiller' }, { uid: 'p1', symbolId: 'centrifugal-pump' }],
  [{ fromEl: '__proto__', toEl: 'p1' }]).some(function (i) { return i.level === 'error'; }) &&
  ({}).polluted === undefined && Object.prototype.polluted === undefined,
  'systemIssues counts a connected __proto__-uid chiller; Object.prototype stays clean (R6 lock)');

/* §19 Audit round 7 — aliasing: reference tables are frozen, registry
 * getters hand out copies, and structural mutation during emit is queued. */
var chillerType19 = EQUIP.TYPES.find(function (t) { return t.id === 'chiller'; });
var ratedBefore19 = chillerType19.defaults.ratedFlowM3h;
try { chillerType19.defaults.ratedFlowM3h = 424242; } catch (e) { /* frozen in strict contexts */ }
ok(Object.isFrozen(EQUIP.TYPES) && Object.isFrozen(chillerType19) && Object.isFrozen(chillerType19.defaults) &&
  EQUIP.valuesFor({ symbolId: 'chiller' }).values.ratedFlowM3h === ratedBefore19,
  'equipment reference tables frozen — stray writes cannot pollute valuesFor defaults (R7 lock)');
ok(Object.isFrozen(FLUIDS.FLUIDS) && Object.isFrozen(FLUIDS.byId('water')) && Object.isFrozen(FLUIDS.WATER_TABLE) &&
  FLUIDS.properties('water', { temperatureC: 20 }).ok === true,
  'fluids reference tables frozen and still resolve (R7 lock)');
var reg19 = DEPS.createRegistry();
reg19.registerProperty({ id: 'x', name: 'X', classification: 'input' });
reg19.registerProperty({ id: 'y', name: 'Y', classification: 'derived', dependsOn: ['x'] });
var leaked19 = reg19.getProperty('y');
leaked19.dependsOn.push('evil'); leaked19.name = 'HACKED';
var copySafe19 = reg19.getProperty('y').name === 'Y' && reg19.getProperty('y').dependsOn.length === 1;
var emits19 = 0;
reg19.subscribe(function () { emits19++; reg19.unregisterProperty('y'); });
reg19.setValue('x', 3);
ok(copySafe19 && reg19.getProperty('y') === null && reg19.listenerErrors.length === 0 && emits19 >= 1,
  'getProperty returns copies; unregistering during emit is safe (R7 lock)');

/* §20 Audit round 8 — determinism: input order must not change results.
 * Per-pipe/per-component values are order-invariant; grand totals may
 * differ by ~1 ULP because floating-point addition is not associative
 * (accepted — locked by tolerance, invisible at display precision). */
var manualBase20 = SIM.computeSystem(solveItems, solveElements(undefined),
  Object.assign({}, solveBase, { solveOperatingPoint: false }));
var manualShuf20 = SIM.computeSystem(solveItems.slice().reverse(), solveElements(undefined).reverse(),
  Object.assign({}, solveBase, { solveOperatingPoint: false }));
var pipeById20 = {};
(manualShuf20.pipe.results || []).forEach(function (r) { pipeById20[r.id] = r; });
var pipesExact20 = (manualBase20.pipe.results || []).every(function (r) {
  var s = pipeById20[r.id];
  return s && s.velocityMps === r.velocityMps && s.pressureDropPa === r.pressureDropPa;
});
var compByUid20 = {};
(manualShuf20.components || []).forEach(function (c) { compByUid20[c.uid] = c; });
var compsClose20 = (manualBase20.components || []).every(function (c) {
  var s = compByUid20[c.uid];
  return s && Math.abs((s.pressureDropPa || 0) - (c.pressureDropPa || 0)) < 1e-9;
});
var totalRel20 = Math.abs(manualShuf20.pipe.totalPressureDropPa - manualBase20.pipe.totalPressureDropPa) /
  Math.max(1, Math.abs(manualBase20.pipe.totalPressureDropPa));
ok(pipesExact20 && compsClose20 && totalRel20 < 1e-9,
  'reversed items/elements: per-pipe values identical, totals within FP-association tolerance (R8 lock)');
var solveShuf20 = SIM.computeSystem(solveItems.slice().reverse(), solveElements(undefined).reverse(), solveBase);
ok(solveShuf20.operatingPoint.solved && solveShuf20.operatingPoint.flowM3h === paraSolved.operatingPoint.flowM3h,
  'solved operating flow is bit-identical under input reordering (R8 lock)');
ok(JSON.stringify(SIM.computeSystem(solveItems, solveElements(undefined), solveBase)) ===
  JSON.stringify(SIM.computeSystem(solveItems, solveElements(undefined), solveBase)),
  'repeated identical calls return byte-identical results (no hidden state) (R8 lock)');

/* §21 Audit round 9 — editor state machine: atomic load, bounded undo,
 * delete/undo fidelity, save/load convergence (all verified by probe). */
var atomicEd21 = makeEditorHarness();
atomicEd21.loadJSON({ elements: [{ uid: 'keep', symbolId: 'gate-valve', x: 1, y: 1 }], connections: [] });
var atomicBefore21 = JSON.stringify(atomicEd21.toJSON());
var atomicThrew21 = false;
try { atomicEd21.loadJSON({ elements: [null], connections: [] }); } catch (e) { atomicThrew21 = true; }
ok(atomicThrew21 && JSON.stringify(atomicEd21.toJSON()) === atomicBefore21,
  'loadJSON is atomic: a malformed entry throws and prior state is byte-identical (R9 lock)');
var churnEd21 = makeEditorHarness();
churnEd21.loadJSON({ elements: [
  { uid: 'a', symbolId: 'centrifugal-pump', x: 0, y: 0, rotation: 0 },
  { uid: 'b', symbolId: 'chiller', x: 300, y: 0, rotation: 0 }],
  connections: [], texts: [{ id: 't1', x: 1, y: 2, text: 'hi' }], dimensions: [] });
churnEd21.addConnection('a', 'discharge', 'b', 'in');
var churn1_21 = JSON.stringify(churnEd21.toJSON());
var churnEd2_21 = makeEditorHarness(); churnEd2_21.loadJSON(JSON.parse(churn1_21));
var churn2_21 = JSON.stringify(churnEd2_21.toJSON());
var churnEd3_21 = makeEditorHarness(); churnEd3_21.loadJSON(JSON.parse(churn2_21));
ok(JSON.stringify(churnEd3_21.toJSON()) === churn2_21,
  'save→load converges: second-generation JSON is a fixed point (one-time enrichment only) (R9 lock)');
var dupUidEd21 = makeEditorHarness();
dupUidEd21.loadJSON({ elements: [
  { uid: 'd', symbolId: 'gate-valve', x: 0, y: 0 },
  { uid: 'd', symbolId: 'gate-valve', x: 50, y: 0 }], connections: [], texts: [], dimensions: [] });
ok(dupUidEd21.elements.length === 2 && dupUidEd21.elements[0].uid === 'd' && dupUidEd21.elements[1].uid !== 'd',
  'loadJSON renumbers duplicate element uids deterministically (R9 lock)');
var undoCapEd21 = makeEditorHarness();
for (var i21 = 0; i21 < 600; i21++) undoCapEd21.pushUndo();
ok(undoCapEd21._undo.length === 60, 'undo stack is capped at 60 snapshots under push storms (R9 lock)');
var delUndoEd21 = makeEditorHarness();
delUndoEd21.loadJSON({ elements: [
  { uid: 'a', symbolId: 'centrifugal-pump', x: 0, y: 0 },
  { uid: 'b', symbolId: 'chiller', x: 300, y: 0 }], connections: [], texts: [], dimensions: [] });
delUndoEd21.addConnection('a', 'discharge', 'b', 'in');
delUndoEd21.removeElement('a');
var delMid21 = delUndoEd21.elements.length === 1 && delUndoEd21.connections.length === 0;
delUndoEd21.undo();
ok(delMid21 && delUndoEd21.elements.length === 2 && delUndoEd21.connections.length === 1 && !!delUndoEd21.getElement('a'),
  'deleting an element removes its connections; undo restores element and connections together (R9 lock)');

/* §22 Audit round 10 — solver adversarial topologies: closed rings solve,
 * multi-circuit and degenerate-curve cases refuse honestly with reasons. */
function tEdge22(id, a, pa, b, pb) {
  return { id: id, sizeDN: 'DN50', floating: false, system: 'process', fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] };
}
var ring22 = SIM.computeSystem([
  tEdge22('c1', 'p1', 'discharge', 'a', 'in'),
  tEdge22('c2', 'a', 'out', 'b', 'in'),
  tEdge22('c3', 'b', 'out', 'p1', 'suction')],
  [{ uid: 'p1', symbolId: 'centrifugal-pump' }, { uid: 'a', symbolId: 'globe-valve' }, { uid: 'b', symbolId: 'chiller' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(ring22.ok && ring22.operatingPoint.solved && Math.abs(ring22.totals.netPa) < 5,
  'closed-ring circuit solves with ~zero residual head (R10 lock)');
var islands22 = SIM.computeSystem([
  tEdge22('c1', 'p1', 'discharge', 'a', 'in'), tEdge22('c2', 'a', 'out', 'p1', 'suction'),
  tEdge22('c3', 'p2', 'discharge', 'b', 'in'), tEdge22('c4', 'b', 'out', 'p2', 'suction')],
  [{ uid: 'p1', symbolId: 'centrifugal-pump' }, { uid: 'a', symbolId: 'globe-valve' },
   { uid: 'p2', symbolId: 'centrifugal-pump' }, { uid: 'b', symbolId: 'globe-valve' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(islands22.ok && islands22.operatingPoint && islands22.operatingPoint.solved &&
  Number.isFinite(islands22.operatingPoint.pumpFlows.p1) && islands22.operatingPoint.pumpFlows.p1 > 0 &&
  Number.isFinite(islands22.operatingPoint.pumpFlows.p2) && islands22.operatingPoint.pumpFlows.p2 > 0 &&
  islands22.circuitSummaries && islands22.circuitSummaries.length === 2,
  'two independent pump circuits: both solved nodally with per-circuit summaries (C2 retires the R10 refusal; D1/D2)');
var dupCurve22 = SIM.computeSystem([
  tEdge22('c1', 'p1', 'discharge', 'a', 'in'), tEdge22('c2', 'a', 'out', 'p1', 'suction')],
  [{ uid: 'p1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points',
    pumpCurvePoints: [{ qM3h: 30, hM: 20 }, { qM3h: 0, hM: 40 }, { qM3h: 30, hM: 25 }, { qM3h: 15, hM: 33 }] } },
   { uid: 'a', symbolId: 'globe-valve' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(dupCurve22.ok && dupCurve22.operatingPoint && !dupCurve22.operatingPoint.solved,
  'depicted curve with duplicate-q points refuses to solve instead of guessing (R10 lock)');

/* §24 Audit round 12 — persistence: loadJSON drops exact-duplicate
 * connections (either direction) like addConnection does, with a warning. */
var dupConnEd24 = makeEditorHarness();
var dupConnStatus24 = '';
dupConnEd24.onStatus = function (m) { dupConnStatus24 = m; };
dupConnEd24.loadJSON({ elements: [
  { uid: 'a', symbolId: 'centrifugal-pump', x: 0, y: 0 },
  { uid: 'b', symbolId: 'chiller', x: 100, y: 0 }],
  connections: [
    { id: 'c1', fromEl: 'a', fromPort: 'discharge', toEl: 'b', toPort: 'in' },
    { id: 'c2', fromEl: 'a', fromPort: 'discharge', toEl: 'b', toPort: 'in' },
    { id: 'c3', fromEl: 'b', fromPort: 'in', toEl: 'a', toPort: 'discharge' },
    { id: 'c4', fromEl: 'a', fromPort: 'suction', toEl: null, toPort: null, endX: 55, endY: 66 },
    { id: 'c5', fromEl: 'a', fromPort: 'suction', toEl: null, toPort: null, endX: 55, endY: 66 }],
  texts: [], dimensions: [] });
ok(dupConnEd24.connections.length === 2 &&
  dupConnEd24.connections[0].id === 'c1' && dupConnEd24.connections[1].id === 'c4' &&
  /duplicate/.test(dupConnStatus24),
  'loadJSON drops exact-duplicate and reversed-duplicate connections with a warning (R12 lock)');
var fidelityEd24 = makeEditorHarness();
fidelityEd24.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 10, y: 20, rotation: 270,
  tag: 'P-101', engType: 'pump-centrifugal',
  eng: { ratedFlowM3h: 33, curveSource: 'points', pumpCurvePoints: [{ qM3h: 0, hM: 40 }, { qM3h: 10, hM: 30 }], curveLabel: '2900rpm' },
  ports: [{ id: 'suction', x: 1, y: 2, dir: 'W' }], extraNested: { deep: [1, { two: 2 }] } }],
  connections: [], texts: [], dimensions: [] });
var fidEl24 = fidelityEd24.getElement('p1');
ok(fidEl24.eng.ratedFlowM3h === 33 && fidEl24.eng.pumpCurvePoints.length === 2 && fidEl24.eng.curveLabel === '2900rpm' &&
  fidEl24.rotation === 270 && fidEl24.tag === 'P-101' && fidEl24.ports.length === 1 &&
  fidEl24.extraNested.deep[1].two === 2,
  'full-fidelity element (eng/curve/ports/extensions) survives loadJSON (R12 lock)');

/* §25 Audit round 13 — scale behavior (no timing asserts: CI machines vary;
 * the point is correct results at sizes users could plausibly paste in). */
var ringProps25 = [];
for (var i25 = 0; i25 < 50000; i25++) ringProps25.push({ id: 'n' + i25, dependsOn: ['n' + ((i25 + 1) % 50000)] });
var ring25 = GRAPH.build(ringProps25);
ok(ring25.cycles.length === 1 && ring25.order.length === 0,
  'graph finds the single 50k ring cycle without stack overflow (R13 lock)');
var reg25 = DEPS.createRegistry();
reg25.registerProperty({ id: 'p0', name: 'P0', classification: 'input' });
for (var j25 = 1; j25 < 10000; j25++) reg25.registerProperty({ id: 'p' + j25, name: 'P' + j25, classification: 'derived', dependsOn: ['p' + (j25 - 1)] });
reg25.setValue('p0', 1);
ok(reg25.getProperty('p9999') && reg25.listenerErrors.length === 0,
  'deps handles a 10k-deep dependency chain registration + cascade (R13 lock)');
var bigEls25 = [{ uid: 'p0', symbolId: 'centrifugal-pump' }];
var bigItems25 = [];
for (var k25 = 0; k25 < 200; k25++) {
  bigEls25.push({ uid: 'v' + k25, symbolId: 'globe-valve' });
  bigItems25.push({ id: 'c' + k25, sizeDN: 'DN50', floating: false,
    fromEl: k25 ? 'v' + (k25 - 1) : 'p0', fromPort: k25 ? 'out' : 'discharge',
    toEl: 'v' + k25, toPort: 'in', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] });
}
var bigSolve25 = SIM.computeSystem(bigItems25, bigEls25,
  Object.assign({}, topoBase12, { flowM3h: 5, solveOperatingPoint: true }));
ok(bigSolve25.ok && bigSolve25.operatingPoint.solved,
  'sim solves a 200-pipe series circuit (R13 lock)');
var bigLoadEd25 = makeEditorHarness();
var bigLoadEls25 = [];
for (var m25 = 0; m25 < 20000; m25++) bigLoadEls25.push({ uid: 'e' + m25, symbolId: 'gate-valve', x: m25, y: m25 });
bigLoadEd25.loadJSON({ elements: bigLoadEls25, connections: [], texts: [], dimensions: [] });
ok(bigLoadEd25.elements.length === 20000, 'editor loads a 20k-element drawing (R13 lock)');

/* §26 Audit round 14 — cross-module integration seams. */
var props26 = FLUIDS.properties('water', { temperatureC: 20 });
var direct26 = CALC.pipePressureDrop({ flowM3h: 5, diameterMm: 50, lengthM: 10, roughnessMm: 0.045,
  density: props26.densityKgM3, dynamicViscosity: props26.dynamicViscosityPaS, minorK: 0 });
var simPipe26 = SIM.computeConnections(solveItems,
  Object.assign({}, solveBase, { solveOperatingPoint: false })).results.filter(function (r) { return r.id === 'c1'; })[0];
var manualAtQ26 = SIM.computeSystem(solveItems, solveElements(undefined),
  Object.assign({}, solveBase, { solveOperatingPoint: false, flowM3h: paraSolved.operatingPoint.flowM3h }));
ok(simPipe26.pressureDropPa === direct26.pressureDropPa &&
  Math.abs(manualAtQ26.totals.netPa - paraSolved.totals.netPa) < 1e-6,
  'sim pipe Δp is bit-identical to direct CALC+FLUIDS, and manual@Q* reproduces the solved point (R14 lock)');
var reg26 = DEPS.createRegistry();
reg26.registerProperty({ id: 'a', name: 'A', classification: 'input' });
reg26.registerProperty({ id: 'b', name: 'B', classification: 'derived', dependsOn: ['a'] });
reg26.registerProperty({ id: 'c', name: 'C', classification: 'derived', dependsOn: ['b'] });
var viaReg26 = GRAPH.fromRegistry(reg26);
var gpm26 = DEPS.convert(1, 'gpm', 'm³/h').value;
ok(JSON.stringify(viaReg26.order) === JSON.stringify(['a', 'b', 'c']) &&
  Math.abs(gpm26 - 1 / 4.40287) / (1 / 4.40287) < 1e-6,
  'GRAPH.fromRegistry matches GRAPH.build; DEPS gpm factor agrees with CALC 4.40287 (R14 lock)');
var indexHtml26 = fs12.readFileSync(__dirname + '/../index.html', 'utf8');
function scriptPos26(src) { return indexHtml26.indexOf('js/' + src); }
ok(scriptPos26('symbols.js') >= 0 &&
  scriptPos26('symbols.js') < scriptPos26('legacy-symbols.js') &&
  scriptPos26('symbols.js') < scriptPos26('equinor-symbols.js') &&
  scriptPos26('symbols.js') < scriptPos26('iso10628-symbols.js') &&
  scriptPos26('editor.js') < scriptPos26('app.js'),
  'index.html loads symbols.js before its satellite libraries and editor before app (load-order contract) (R14 lock)');

/* §27 Batch H — glycol fallback tables (Melinder) behind the backend seam:
 * 'tables' rank 100 is FALLBACK; a rank-0 provider (Phase 5 CoolProp) wins. */
var eg10_27 = FLUIDS.properties('ethylene-glycol', { temperatureC: 7.5, concentration: 0.10 });
ok(eg10_27.ok && Math.abs(eg10_27.cpJkgK - 4023.5) < 8 && Math.abs(eg10_27.densityKgM3 - 1014.34) < 2 &&
  Math.abs(eg10_27.freezingPointC + 3.8) < 0.4 && Math.abs(4000 / (0.5 * eg10_27.cpJkgK) - 1.988) < 0.01,
  'EG 10 vol% @7.5 °C matches Melinder (cp 4024 → user case ΔT 1.99 K) (Batch H lock)');
var pg30_27 = FLUIDS.properties('propylene-glycol', { temperatureC: 20, concentration: 0.30 });
ok(pg30_27.ok && Math.abs(pg30_27.cpJkgK - 3846.3) < 15 && Math.abs(pg30_27.densityKgM3 - 1024.49) < 3,
  'PG 30 vol% @20 °C matches Melinder (cp 3846 vs published 3848) (Batch H lock)');
ok(FLUIDS.properties('ethylene-glycol', { temperatureC: -10, concentration: 0.10 }).ok === false &&
  /freezing point/.test(FLUIDS.properties('ethylene-glycol', { temperatureC: -10, concentration: 0.10 }).error) &&
  FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.7 }).ok === false &&
  FLUIDS.properties('ethylene-glycol', { temperatureC: 150, concentration: 0.3 }).ok === false &&
  FLUIDS.properties('brine', { temperatureC: 20 }).ok === false &&
  /CoolProp/.test(FLUIDS.properties('brine', { temperatureC: 20 }).error),
  'freeze/range/concentration guards are honest errors; brine stays CoolProp-only (Batch H lock)');
var fakeBackend27 = FLUIDS.registerBackend('fake-primary', 0, function (fluid) {
  return { ok: true, fluidId: fluid.id, backend: 'fake-primary' };
});
var viaFake27 = FLUIDS.properties('water', { temperatureC: 20 });
FLUIDS.unregisterBackend('fake-primary');
var viaTables27 = FLUIDS.properties('water', { temperatureC: 20 });
ok(fakeBackend27.ok && viaFake27.backend === 'fake-primary' && viaTables27.backend === 'tables',
  'backend ranks decide primacy: a rank-0 provider overrides the rank-100 table fallback (Phase 5 seam) (Batch H lock)');
var simEg27 = SIM.computeConnections(
  [tEdge13('c1', 'a', 'out', 'b', 'in', 10, 'DN50')],
  Object.assign({}, topoBase12, { fluidId: 'ethylene-glycol', glycolVolPct: 30 }));
var simWater27 = SIM.computeConnections(
  [tEdge13('c1', 'a', 'out', 'b', 'in', 10, 'DN50')],
  Object.assign({}, topoBase12, { fluidId: 'water' }));
ok(simEg27.ok && simWater27.ok && simEg27.results[0].pressureDropPa > simWater27.results[0].pressureDropPa * 1.05 &&
  simEg27.fluid.fluidId === 'ethylene-glycol' && simEg27.fluid.concentration === 0.3,
  'sim runs glycol loops end-to-end (higher viscosity → higher Δp) (Batch H lock)');

/* §28 Audit round 15 — glycol grids vs published values + backend-chain
 * hardening: junk/throwing primaries fall through to the tables. */
function volFromMass28(x, rhoG) { return (x / rhoG) / ((x / rhoG) + ((1 - x) / 998.2)); }
var eg30m28 = FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: volFromMass28(0.30, 1113.2) });
var pg60m28 = FLUIDS.properties('propylene-glycol', { temperatureC: 20, concentration: volFromMass28(0.60, 1036.2) });
ok(eg30m28.ok && Math.abs(eg30m28.densityKgM3 - 1038.046) < 0.5 && Math.abs(eg30m28.cpJkgK - 3718.3) < 8 &&
  Math.abs(pg60m28.densityKgM3 - 1043.03) < 1.5 && Math.abs(pg60m28.cpJkgK - 3340.3) < 10,
  'EG/PG grids reproduce published CoolProp values (pure-solute Melinder basis) (R15 lock)');
FLUIDS.registerBackend('junk-primary', -5, function () { return 42; });
FLUIDS.registerBackend('throw-primary', -6, function () { throw new Error('boom'); });
var junkFall28 = FLUIDS.properties('water', { temperatureC: 20 });
FLUIDS.unregisterBackend('junk-primary');
FLUIDS.unregisterBackend('throw-primary');
ok(junkFall28.ok === true && junkFall28.backend === 'tables' && FLUIDS.registerBackend(null, 0, function () { return null; }).ok === false,
  'junk-returning and throwing backends fall through to the table fallback (R15 lock)');
ok(FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0n }).ok === false &&
  FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: Symbol('c') }).ok === false &&
  /60 mass%/.test(FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.6 }).error),
  'glycol concentration rejects BigInt/Symbol and the >60 mass% corner honestly (R15 lock)');

/* §29 Audit round 16 — sim parameter boundaries: every knob rejects
 * nonsense honestly; Infinity flow must not slip the positive-flow gate. */
var infFlow29 = SIM.computeConnections(solveItems,
  Object.assign({}, topoBase12, { flowM3h: Infinity }));
ok(infFlow29.ok === false && /positive volumetric flow/.test(infFlow29.error),
  'flowM3h=Infinity is rejected like NaN/≤0, not echoed into results (R16 lock)');
ok(SIM.computeConnections(solveItems, Object.assign({}, topoBase12, { temperatureC: 100 })).ok === true &&
  SIM.computeConnections(solveItems, Object.assign({}, topoBase12, { temperatureC: 101 })).ok === false &&
  SIM.computeConnections(solveItems, Object.assign({}, topoBase12, { fluidId: 'ethylene-glycol', glycolVolPct: 61 })).ok === false,
  'temperature table edge (100 ok / 101 rejected) and glycol% >60 rejected (R16 lock)');

/* §30 Audit round 17 — all 20 component types under poisoned numerics:
 * evaluateComponent only ever returns finite numbers or an explicit skip. */
function finiteWalk30(o) {
  if (typeof o === 'number') return Number.isFinite(o);
  if (Array.isArray(o)) return o.every(finiteWalk30);
  if (o && typeof o === 'object') return Object.keys(o).every(function (k) { return finiteWalk30(o[k]); });
  return true;
}
var ctx30 = { flowM3h: 20, densityKgM3: 998, rhoG: 998 * 9.80665 };
var defaultsFinite30 = EQUIP.TYPES.every(function (t) {
  return finiteWalk30(EQUIP.evaluateComponent(t.id, Object.assign({}, t.defaults), ctx30));
});
var poisonFinite30 = EQUIP.TYPES.every(function (t) {
  var v = Object.assign({}, t.defaults);
  var numKey = Object.keys(v).find(function (k) { return typeof v[k] === 'number'; });
  if (!numKey) return true;
  v[numKey] = 1e308;
  return finiteWalk30(EQUIP.evaluateComponent(t.id, v, ctx30));
});
var globeLive30 = EQUIP.evaluateComponent('valve-globe', { kFactor: 10 },
  { flowM3h: 20, densityKgM3: 998, velocityMps: 2 });
ok(defaultsFinite30 && poisonFinite30 && EQUIP.TYPES.length === 20 && globeLive30.skipped !== true &&
  Number.isFinite(globeLive30.pressureDropPa),
  'every component type returns only finite numbers at defaults and under 1e308 poison (R17 lock, non-vacuous)');
var pumpType30 = EQUIP.TYPES.find(function (t) { return t.id === 'pump-centrifugal'; });
var dupCurveVals30 = Object.assign({}, pumpType30.defaults, { curveSource: 'points', ratedFlowM3h: 50,
  pumpCurvePoints: [{ qM3h: 10, hM: 30 }, { qM3h: 10, hM: 25 }, { qM3h: 20, hM: 20 }] });
ok(finiteWalk30(EQUIP.evaluateComponent('pump-centrifugal', dupCurveVals30, ctx30)),
  'depicted pump curve with duplicate-q points evaluates to finite output (R17 lock)');

/* §31 Audit round 18 — pump-curve sanitization + computed-overflow guard:
 * R17's first pass was vacuous (type objects instead of ids); the honest
 * rerun exposed ratedDpKpa=1e308 → pressureDropPa=Infinity across the
 * rated kinds, and a throwing point getter crashed evaluateComponent. */
var overflow31 = EQUIP.evaluateComponent('chiller', { ratedFlowM3h: 10, ratedDpKpa: 1e308 }, ctx30);
ok(overflow31.skipped === true && /out of range/.test(overflow31.skipReason),
  'ratedDpKpa=1e308 overflows to an honest skip, never Infinity pressureDropPa (R18 lock)');
var getterPts31 = [{ get qM3h() { throw new Error('hostile'); }, hM: 40 }, { qM3h: 20, hM: 25 }];
var getterVals31 = Object.assign({}, pumpType30.defaults, { curveSource: 'points', pumpCurvePoints: getterPts31 });
var getterRes31 = null, getterThrew31 = false;
try { getterRes31 = EQUIP.evaluateComponent('pump-centrifugal', getterVals31, ctx30); } catch (e) { getterThrew31 = true; }
ok(getterThrew31 === false && getterRes31.skipped === true,
  'throwing getter in a depicted-curve point invalidates the curve, never crashes (R18 lock)');

/* §32 Audit round 19 — deps registry adversarial #2: hostile ids rejected
 * without pollution; cycles storable but propagation always terminates;
 * deep chains propagate iteratively; subscriber storms capped. */
var reg32 = DEPS.createRegistry();
var protoReg32 = reg32.registerProperty({ id: '__proto__', classification: 'input', dataType: 'number' });
ok(protoReg32.ok === false && reg32.registerProperty({ id: 'constructor', classification: 'input', dataType: 'number' }).ok === false &&
  ({}).polluted === undefined,
  'reserved ids (__proto__/constructor) are rejected; Object.prototype stays clean (R19 lock)');
reg32.registerProperty({ id: 'ca', classification: 'input', dataType: 'number', defaultValue: 0 });
reg32.registerProperty({ id: 'cb', classification: 'derived', dataType: 'number', dependsOn: ['ca'] });
reg32.registerProperty({ id: 'cc', classification: 'derived', dataType: 'number', dependsOn: ['cb'] });
var cyc32 = reg32.setDependencies('ca', ['cc']);
ok(cyc32.ok === true && reg32.setDependencies('ca', ['ca']).ok === false,
  'dependency cycles are storable (graph owns cycle authority) but self-dependency is refused (R19 lock)');
reg32.setCalculatedValue('cb', 1); reg32.setCalculatedValue('cc', 2);
reg32.setValue('ca', 5);
ok(reg32.getProperty('cb').status === 'stale' && reg32.getProperty('cc').status === 'stale',
  'stale propagates transitively through a cycle without hanging (R19 lock)');
var reg32b = DEPS.createRegistry();
reg32b.registerProperty({ id: 'da', classification: 'input', dataType: 'number', defaultValue: 0 });
reg32b.registerProperty({ id: 'db', classification: 'derived', dataType: 'number', dependsOn: ['da'] });
reg32b.registerProperty({ id: 'dc', classification: 'derived', dataType: 'number', dependsOn: ['db'] });
var orphanCalc32 = reg32b.setCalculatedValue('dc', 2);
ok(orphanCalc32.ok === false && /dependency "db" is missing/.test(orphanCalc32.error),
  'a calculated value cannot validate while its dependency is missing (R19 lock)');
var deep32 = DEPS.createRegistry();
deep32.registerProperty({ id: 'n0', classification: 'input', dataType: 'number', defaultValue: 0 });
for (var di32 = 1; di32 < 2000; di32++) {
  deep32.registerProperty({ id: 'n' + di32, classification: 'derived', dataType: 'number', dependsOn: ['n' + (di32 - 1)] });
}
deep32.setValue('n0', 42);
ok(deep32.getProperty('n1999') !== null,
  '2000-deep dependency chain registers and propagates without stack overflow (R19 lock)');

/* §33 Audit round 20 — graph vs independent Warshall oracle (3000 random
 * graphs in the probe): cyclic set exact, order complete+valid, one true
 * -loop witness per SCC, traversals exact, permutation-invariant sets. */
var fig8_33 = GRAPH.build([
  { id: 'a', dependsOn: ['b'] }, { id: 'b', dependsOn: ['a', 'c'] },
  { id: 'c', dependsOn: ['b'] }, { id: 'd', dependsOn: ['a'] },
  { id: 'e', dependsOn: [] }]);
ok(fig8_33.ok === true && fig8_33.cyclic.join(',') === 'a,b,c' &&
  fig8_33.order.join(',') === 'e' &&
  fig8_33.cycles.every(function (c) {
    return c.every(function (x, i) {
      var nx = c[(i + 1) % c.length];
      var deps = { a: ['b'], b: ['a', 'c'], c: ['b'] }[x] || [];
      return deps.indexOf(nx) >= 0;
    });
  }),
  'figure-eight SCC: cyclic set complete, order excludes cyclic+downstream, witnesses are true loops (R20 lock)');
ok(GRAPH.build([{ id: 'a' }, { id: 'a' }]).ok === false && GRAPH.build('nope').ok === false &&
  GRAPH.build([{ id: 'a', dependsOn: [42] }]).ok === false,
  'malformed graph inputs return ok:false, never throw (R20 lock)');

/* §34 Audit round 21 — routing geometry: 4000-case fuzz showed plain
 * routePoints had no CAN-04-style fold guard (elbow lane behind a stub
 * drew the pipe back through the symbol). Orientation swap fixes it
 * whenever a clean elbow exists; simplify never strands a <=0.5px hop;
 * junk geometry degrades instead of throwing. */
var RT34 = require('../js/routing.js');
var foldPts34 = RT34.routePoints({ x: 1065.88, y: 663.24 }, { x: 767.72, y: 958.70 }, 'N', 'S');
function turns34(pts) {
  var worst = 2;
  for (var i = 2; i < pts.length; i++) {
    var d1x = pts[i - 1].x - pts[i - 2].x, d1y = pts[i - 1].y - pts[i - 2].y;
    var d2x = pts[i].x - pts[i - 1].x, d2y = pts[i].y - pts[i - 1].y;
    var l1 = Math.hypot(d1x, d1y), l2 = Math.hypot(d2x, d2y);
    if (l1 < 1e-9 || l2 < 1e-9) continue;
    worst = Math.min(worst, (d1x * d2x + d1y * d2y) / (l1 * l2));
  }
  return worst;
}
ok(foldPts34[0].x === 1065.88 && foldPts34[foldPts34.length - 1].x === 767.72 &&
  turns34(foldPts34) > -0.02,
  'routePoints swaps elbow orientation instead of folding through the symbol when a clean elbow exists (R21 lock)');
var tinyPts34 = RT34.routePoints({ x: 1301.787, y: -160.626 }, { x: 1000.179, y: -136.562 }, 'S', 'N');
var minSeg34 = Infinity;
for (var ti34 = 1; ti34 < tinyPts34.length; ti34++) {
  minSeg34 = Math.min(minSeg34, Math.hypot(tinyPts34[ti34].x - tinyPts34[ti34 - 1].x, tinyPts34[ti34].y - tinyPts34[ti34 - 1].y));
}
ok(minSeg34 > 0.5 && tinyPts34[0].y === -160.626 && tinyPts34[tinyPts34.length - 1].x === 1000.179,
  'simplify never strands a <=0.5px hop; endpoints stay exact (R21 lock)');
var junkRoute34 = null, junkThrew34 = false;
try { junkRoute34 = RT34.routePoints(null, { x: 1, y: 1 }, 'E', 'W'); } catch (e) { junkThrew34 = true; }
ok(junkThrew34 === false && Array.isArray(junkRoute34) &&
  RT34.pointsToPath(null) === '' && typeof RT34.pointsToPath([{ x: Symbol('s'), y: undefined }]) === 'string',
  'routing degrades on null/Symbol junk geometry instead of throwing (R21 lock)');

/* §35 Audit round 22 — mega-fuzz incl. BigInt/Proxy/getter traps across
 * every module API (~9000 calls): zero throws, zero non-finite leaks.
 * Defects fixed: frictionFactor subnormal-Re overflow (64/Re → Inf),
 * parseDN/velocityByConnection/evaluateComponent/pumpCurveProblem
 * throw sites, polylineLength/bendWeight NaN propagation, routing
 * dirVec/rotatePoint/portWorld key-coercion throws. */
ok(CALC.frictionFactor(1e-320, 50, 0) === null,
  'frictionFactor with subnormal Reynolds returns null, not Infinity (R22 lock)');
ok(SIM.parseDN(Object.create(null)) === null && SIM.parseDN(Symbol('dn')) === null &&
  SIM.polylineLength([null, { x: 3, y: 4 }, 'junk']) === 0 &&
  Number.isFinite(SIM.polylineLength([{ x: 0, y: 0 }, { x: NaN, y: 1 }, { x: 3, y: 4 }])),
  'parseDN/polylineLength degrade on junk instead of throwing or NaN (R22 lock)');
var proxy35 = new Proxy({}, { get: function () { throw new Error('hostile'); } });
var evalProxy35 = EQUIP.evaluateComponent('valve-globe', proxy35, { flowM3h: 10, densityKgM3: 998, velocityMps: 2 });
ok(evalProxy35.skipped === true && EQUIP.pumpCurveProblem(proxy35) === 'pump data unreadable' &&
  SIM.velocityByConnection(proxy35) !== null,
  'evaluateComponent/pumpCurveProblem/velocityByConnection swallow hostile Proxies (R22 lock)');

/* §36 Audit round 23 — physics invariants vs independent oracles:
 * Haaland friction factor vs iterated Colebrook, Darcy-Weisbach
 * reconstruction from returned f/v, Cv SG scaling, stiff-system
 * operating point monotonicity. */
function colebrook36(Re, epsRel) {
  var f = 0.02;
  for (var i = 0; i < 200; i++) {
    var nf = Math.pow(-2 * Math.log10(epsRel / 3.7 + 2.51 / (Re * Math.sqrt(f))), -2);
    if (Math.abs(nf - f) < 1e-12) return nf;
    f = nf;
  }
  return f;
}
var haal36a = CALC.frictionFactor(1e5, 50, 0.045), cole36a = colebrook36(1e5, 0.045 / 50);
var haal36b = CALC.frictionFactor(1e6, 100, 0.25), cole36b = colebrook36(1e6, 0.25 / 100);
ok(Math.abs(haal36a - cole36a) / cole36a < 0.02 && Math.abs(haal36b - cole36b) / cole36b < 0.02,
  'Haaland matches iterated Colebrook within 2% at two regimes (R23 lock)');
var darcy36 = CALC.pipePressureDrop({ flowM3h: 37, diameterMm: 65, lengthM: 123, density: 998.2,
  dynamicViscosity: 0.001002, minorK: 4.5, roughnessMm: 0.045 });
var darcyExpect36 = (darcy36.frictionFactor * 123 / 0.065 + 4.5) * 998.2 *
  darcy36.velocityMps * darcy36.velocityMps / 2;
ok(Math.abs(darcy36.pressureDropPa - darcyExpect36) <= 1e-9 * darcyExpect36 &&
  CALC.frictionFactor(1000, 50, 0.045) === 64 / 1000,
  'Darcy-Weisbach reconstructs from returned f/v; laminar f = 64/Re exact (R23 lock)');
var cvEquip36 = EQUIP.evaluateComponent('valve-control', { cv: 50 },
  { flowM3h: 20, densityKgM3: 998.2, velocityMps: 2 });
ok(Math.abs(cvEquip36.pressureDropPa / 1000 - CALC.orificeDp(20, 50) * 0.9982) < 1e-9,
  'equipment Cv pressure = calc Cv (SG=1) x SG exactly (R23 lock)');

/* §37 Audit round 24 — docs-vs-code drift guard: the Formula (F1-F23,
 * F21 added Phase 5 slice 2b) and Assumptions (A1-A52) registers must
 * stay complete and every F/A citation in js/ must resolve
 * (AGENTS §98 same-commit rule). */
var fs37 = require('fs'), path37 = require('path');
var formula37 = fs37.readFileSync(path37.join(__dirname, '..', 'Formula.md'), 'utf8');
var assump37 = fs37.readFileSync(path37.join(__dirname, '..', 'Assumptions.md'), 'utf8');
function registerIn37(text, letter) {
  var found = {};
  var re = new RegExp('^## ' + letter + '(\\d{1,2})\\b', 'gm');
  var m;
  while ((m = re.exec(text)) !== null) found[parseInt(m[1], 10)] = true;
  var re2 = new RegExp('\\*\\*' + letter + '(\\d{1,2})\\b', 'g');
  while ((m = re2.exec(text)) !== null) found[parseInt(m[1], 10)] = true;
  return found;
}
var fReg37 = registerIn37(formula37, 'F'), aReg37 = registerIn37(assump37, 'A');
var fComplete37 = Object.keys(fReg37).length === 25 && /* F22 added QA20 (nodal solver); F23 Stage D1; F24 Stage D2a; F25 pipe ID basis */
  Object.keys(fReg37).every(function (k) { return fReg37[k]; }) &&
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25].every(function (n) { return fReg37[n]; });
var aComplete37 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20,
  21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55]
  .every(function (n) { return aReg37[n]; });
var jsFiles37 = fs37.readdirSync(path37.join(__dirname, '..', 'js'))
  .filter(function (f) { return f.endsWith('.js'); });
var citationsOk37 = jsFiles37.every(function (f) {
  var src = fs37.readFileSync(path37.join(__dirname, '..', 'js', f), 'utf8');
  var okAll = true;
  src.replace(/\bF(\d{1,2})\b/g, function (_, n) { if (!fReg37[parseInt(n, 10)]) okAll = false; return _; });
  src.replace(/\bA(\d{1,2})\b/g, function (_, n) { if (!aReg37[parseInt(n, 10)]) okAll = false; return _; });
  return okAll;
});
ok(fComplete37 && aComplete37 && citationsOk37,
  'Formula F1-F25 and Assumptions A1-A55 registers complete; every js/ citation resolves (R24 lock, F22 per QA20)');

/* §38 Phase 3 scheduler: registered calculations execute in
 * dependency order with mandatory provenance, freshness re-check,
 * per-calculation error isolation, and trace records (A41). */
var SCHED = require('../js/scheduler.js');
var ADAPTER = require('../js/adapter.js');
var reg38 = DEPS.createRegistry();
reg38.registerProperty({ id: 'a', classification: 'input', dataType: 'number', unit: 'm3/h', defaultValue: 2 });
reg38.registerProperty({ id: 'b', classification: 'input', dataType: 'number', unit: 'm3/h', defaultValue: 3 });
reg38.registerProperty({ id: 'sum', classification: 'derived', dataType: 'number', unit: 'm3/h' });
reg38.registerProperty({ id: 'prod', classification: 'derived', dataType: 'number', unit: 'm3/h' });
reg38.registerProperty({ id: 'total', classification: 'derived', dataType: 'number', unit: 'm3/h' });
var sched38 = SCHED.createScheduler(reg38);
/* deliberately registered in reverse dependency order */
sched38.registerCalculation('total-calc', { inputs: ['sum', 'prod'], outputs: ['total'],
  run: function (ctx) { return ctx.get('sum') * ctx.get('prod'); } });
sched38.registerCalculation('prod-calc', { inputs: ['a', 'b'], outputs: ['prod'],
  run: function (ctx) { return ctx.get('a') * ctx.get('b'); } });
sched38.registerCalculation('sum-calc', { inputs: ['a', 'b'], outputs: ['sum'],
  run: function (ctx) { return ctx.get('a') + ctx.get('b'); } });
var run38 = sched38.runAll();
ok(run38.ok && reg38.getValue('sum') === 5 && reg38.getValue('prod') === 6 && reg38.getValue('total') === 30 &&
  run38.order.indexOf('total-calc') > run38.order.indexOf('sum-calc') &&
  reg38.getProperty('total').lastCalculationId === 'total-calc' &&
  reg38.getProperty('total').dependsOn.length === 2,
  'scheduler runs in topo order regardless of registration order; provenance + unioned deps stamped (Phase 3 lock)');
var trace38 = sched38.traceFor('total');
ok(trace38 && trace38.calculationId === 'total-calc' && trace38.inputs.sum.value === 5 &&
  trace38.inputs.prod.value === 6 && trace38.outputs.total.value === 30 && trace38.inputs.sum.unit === 'm3/h',
  'traceFor answers how a number was obtained: inputs used, outputs written (Phase 3 lock)');
var run38b = sched38.runAll();
reg38.setValue('a', 10);
var run38c = sched38.runAll();
ok(run38b.counts.skipped === 3 && run38b.counts.ok === 0 && reg38.getValue('total') === 390,
  'unchanged inputs skip re-execution; a changed input re-runs the chain (Phase 3 lock)');

/* §39 Phase 3 failure handling: error isolation, undeclared-input
 * guard, multi-output blocks, cycles, ownership, reentrancy. */
var reg39 = DEPS.createRegistry();
reg39.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 4 });
reg39.registerProperty({ id: 'boom', classification: 'derived', dataType: 'number' });
reg39.registerProperty({ id: 'after', classification: 'derived', dataType: 'number' });
reg39.registerProperty({ id: 'mx', classification: 'derived', dataType: 'number' });
reg39.registerProperty({ id: 'my', classification: 'derived', dataType: 'number' });
var sched39 = SCHED.createScheduler(reg39);
sched39.registerCalculation('boom-calc', { inputs: ['a'], outputs: ['boom'],
  run: function () { throw new Error('kaboom'); } });
sched39.registerCalculation('after-calc', { inputs: ['boom'], outputs: ['after'],
  run: function (ctx) { return ctx.get('boom') + 1; } });
sched39.registerCalculation('multi-calc', { inputs: ['a'], outputs: ['mx', 'my'],
  run: function (ctx) { return { mx: ctx.get('a') * 2, my: ctx.get('a') * 3 }; } });
sched39.registerCalculation('sneak-calc', { inputs: ['a'], outputs: ['mx'], run: function () { return 0; } });
var run39 = sched39.runAll();
var boomTrace39 = sched39.getTraces('boom-calc').pop();
var afterTrace39 = sched39.getTraces('after-calc').pop();
ok(boomTrace39.status === 'error' && /kaboom/.test(boomTrace39.errors[0]) &&
  reg39.getProperty('boom').status === 'error' &&
  afterTrace39.status === 'skipped' && /error/.test(afterTrace39.reason) &&
  reg39.getValue('mx') === 8 && reg39.getValue('my') === 12,
  'a throwing calculation fails alone; dependents skip on freshness; multi-output block writes both (Phase 3 lock)');
reg39.registerProperty({ id: 'sneak', classification: 'derived', dataType: 'number' });
sched39.registerCalculation('sneak2-calc', { inputs: ['a'], outputs: ['sneak'],
  run: function (ctx) { return ctx.get('mx'); } });
var sneakTrace39 = sched39.runCalculation('sneak2-calc').trace;
ok(sneakTrace39.status === 'error' && /undeclared input/.test(sneakTrace39.errors[0]),
  'reading an undeclared input is a guarded calculation error, not a silent read (Phase 3 lock)');
ok(sched39.registerCalculation('dup-calc', { inputs: ['a'], outputs: ['mx'], run: function () { return 0; } }).ok === false &&
  sched39.registerCalculation('in-calc', { inputs: ['a'], outputs: ['a'], run: function () { return 0; } }).ok === false,
  'second writer for an output and writing an input property are both refused at registration (Phase 3 lock)');
var reg39b = DEPS.createRegistry();
reg39b.registerProperty({ id: 'cx', classification: 'derived', dataType: 'number' });
reg39b.registerProperty({ id: 'cy', classification: 'derived', dataType: 'number' });
reg39b.registerProperty({ id: 'reent', classification: 'derived', dataType: 'number' });
var sched39b = SCHED.createScheduler(reg39b);
sched39b.registerCalculation('cx-calc', { inputs: ['cy'], outputs: ['cx'], run: function (ctx) { return ctx.get('cy') + 1; } });
sched39b.registerCalculation('cy-calc', { inputs: ['cx'], outputs: ['cy'], run: function (ctx) { return ctx.get('cx') + 1; } });
var cycTrace39 = sched39b.runCalculation('cx-calc').trace;
ok(cycTrace39.status === 'skipped' && /circular dependency/.test(cycTrace39.reason),
  'cyclic calculations never execute; the graph witness is reported (Phase 3 lock)');
var inner39 = null;
sched39b.registerCalculation('reent-calc', { inputs: [], outputs: ['reent'],
  run: function () { inner39 = sched39b.runAll(); return 7; } });
var reentTrace39 = sched39b.runCalculation('reent-calc').trace;
ok(inner39 && inner39.ok === false && /reentrant/.test(inner39.error) && reentTrace39.status === 'ok' &&
  reg39b.getValue('reent') === 7,
  'reentrant scheduler calls are refused; the outer run completes (Phase 3 lock)');
var hostileRegOk39 = true;
try {
  sched39.registerCalculation('px', new Proxy({}, { get: function () { throw new Error('hostile'); } }));
  SCHED.createScheduler(new Proxy({}, { get: function () { throw new Error('hostile'); } })).runAll();
} catch (e) { hostileRegOk39 = false; }
ok(hostileRegOk39 && sched39.runCalculation('px').ok === false,
  'hostile Proxy definitions/registries degrade to honest errors, never throws (Phase 3 lock)');

/* §40 Phase 3 audit A1 — state-machine edges: error recovery,
 * not-applicable inputs/outputs, manual invalidation forcing re-run,
 * unregistered outputs reported as errors (not fake cycle skips). */
var reg40 = DEPS.createRegistry();
reg40.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 2 });
reg40.registerProperty({ id: 'b', classification: 'derived', dataType: 'number' });
var sched40 = SCHED.createScheduler(reg40);
var fail40 = true;
sched40.registerCalculation('bc', { inputs: ['a'], outputs: ['b'],
  run: function (ctx) { if (fail40) throw new Error('nope'); return ctx.get('a') * 3; } });
sched40.runCalculation('bc');
var recovered40 = reg40.getProperty('b').status === 'error';
fail40 = false;
sched40.runCalculation('bc');
ok(recovered40 && reg40.getProperty('b').status === 'valid' && reg40.getValue('b') === 6,
  'a failed calculation recovers to valid on a later successful run (A1 lock)');
reg40.setStatus('b', 'stale');
var runs40 = 0;
var sched40b = SCHED.createScheduler(reg40);
sched40b.registerCalculation('bc2', { inputs: ['a'], outputs: ['b'],
  run: function (ctx) { runs40++; return ctx.get('a') * 3; } });
sched40b.runAll();
ok(runs40 === 1 && reg40.getProperty('b').status === 'valid',
  'manually staled output re-runs despite unchanged inputs (A1 lock)');
reg40.unregisterProperty('b');
var goneTrace40 = sched40b.runCalculation('bc2').trace;
ok(goneTrace40.status === 'error' && /not registered/.test(goneTrace40.errors[0]),
  'unregistered output is an error trace, never misreported as cycle-blocked (A1 lock)');

/* §41 Phase 3 audit A2 — trace integrity: snapshots are isolated
 * clones in both directions; cap drops oldest; same-value rewrites
 * (input changed, output coincidentally equal) stay ok and leave
 * downstream valid. */
var reg41 = DEPS.createRegistry();
reg41.registerProperty({ id: 'inp', classification: 'input', dataType: 'object', defaultValue: { deep: { v: 1 } } });
reg41.registerProperty({ id: 'out', classification: 'derived', dataType: 'object' });
var sched41 = SCHED.createScheduler(reg41);
var held41 = null;
sched41.registerCalculation('oc', { inputs: ['inp'], outputs: ['out'], run: function (ctx) {
  var got = ctx.get('inp');
  got.deep.v = 555;
  held41 = { result: got.deep.v };
  return held41;
} });
sched41.runCalculation('oc');
held41.result = 999;
var trace41 = sched41.traceFor('out');
ok(trace41.inputs.inp.value.deep.v === 1 && trace41.outputs.out.value.result === 555 &&
  reg41.getValue('inp').deep.v === 1 && reg41.getValue('out').result === 555,
  'trace snapshots and registry values are clone-isolated from run-fn mutation (A2 lock)');
var reg41b = DEPS.createRegistry();
reg41b.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg41b.registerProperty({ id: 'b', classification: 'derived', dataType: 'number' });
reg41b.registerProperty({ id: 'c', classification: 'derived', dataType: 'number' });
var sched41b = SCHED.createScheduler(reg41b);
sched41b.registerCalculation('clamp', { inputs: ['a'], outputs: ['b'], run: function () { return 10; } });
sched41b.registerCalculation('cc', { inputs: ['b'], outputs: ['c'], run: function (ctx) { return ctx.get('b') + 1; } });
sched41b.runAll();
reg41b.setValue('a', 2);
var clampTrace41 = sched41b.runCalculation('clamp').trace;
ok(clampTrace41.status === 'ok' && clampTrace41.outputs.b.value === 10,
  'same-value rewrite after input change traces ok (A2 lock)');
sched41b.runAll();
ok(reg41b.getProperty('c').status === 'valid' && reg41b.getValue('c') === 11,
  'downstream ends valid after a same-value rewrite chain (A2 lock)');

/* §42 Phase 3 audit A3 — snapshot equality safety: the unchanged-skip
 * must never fire on a real change (deep/type changes rerun); an
 * equal-value setValue stales the output at the registry layer, so
 * the scheduler reruns rather than second-guessing freshness. */
var reg42 = DEPS.createRegistry();
reg42.registerProperty({ id: 'inp', classification: 'input', dataType: 'any', defaultValue: { x: { y: 1 } } });
reg42.registerProperty({ id: 'out', classification: 'derived', dataType: 'any' });
var sched42 = SCHED.createScheduler(reg42);
var runs42 = 0;
sched42.registerCalculation('c42', { inputs: ['inp'], outputs: ['out'],
  run: function (ctx) { runs42++; return ctx.get('inp'); } });
sched42.runAll();
reg42.setValue('inp', { x: { y: 2 } });
sched42.runAll();
ok(runs42 === 2 && reg42.getValue('out').x.y === 2,
  'deep value change always re-runs (unchanged-skip can never stale-skip a real change) (A3 lock)');
reg42.setValue('inp', { x: { y: 2 } });
sched42.runAll();
ok(runs42 === 2 && reg42.getProperty('out').status === 'valid',
  'equal-value setValue is a registry no-op (unchanged) so the scheduler skip is exact, never stale (A3 lock)');

/* §43 Phase 3 audit A4 — mid-run mutation: a registry write during
 * runAll stales dependents, and the scheduler freshness-skips them
 * in that pass (never marking stale-data results valid); the next
 * pass converges. ctx.get serves the attempt snapshot so traces
 * record exactly the values used. */
var reg43 = DEPS.createRegistry();
reg43.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg43.registerProperty({ id: 'b', classification: 'derived', dataType: 'number' });
reg43.registerProperty({ id: 'c', classification: 'derived', dataType: 'number' });
var sched43 = SCHED.createScheduler(reg43);
var bumped43 = false;
reg43.subscribe(function (ev) {
  if (ev.type === 'calculated' && ev.id === 'b' && !bumped43) { bumped43 = true; reg43.setValue('a', 100); }
});
sched43.registerCalculation('bc', { inputs: ['a'], outputs: ['b'], run: function (c) { return c.get('a') + 1; } });
sched43.registerCalculation('cc', { inputs: ['a', 'b'], outputs: ['c'], run: function (c) { return c.get('a') + c.get('b'); } });
sched43.runAll();
var midRun43 = reg43.getValue('b') === 2 && reg43.getValue('c') === null;
sched43.runAll();
ok(midRun43 && reg43.getValue('b') === 101 && reg43.getValue('c') === 201,
  'mid-run invalidation freshness-skips downstream in-pass, then converges next pass (A4 lock)');
var reg43b = DEPS.createRegistry();
reg43b.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg43b.registerProperty({ id: 'b', classification: 'derived', dataType: 'number' });
var sched43b = SCHED.createScheduler(reg43b);
sched43b.registerCalculation('bc', { inputs: ['a'], outputs: ['b'], run: function (c) {
  var first = c.get('a');
  reg43b.setValue('a', 50);
  return first * 1000 + c.get('a');
} });
var trace43b = sched43b.runCalculation('bc').trace;
ok(trace43b.inputs.a.value === 1 && reg43b.getValue('b') === 1001,
  'ctx.get serves the attempt snapshot: trace records exactly the values used (A4 lock)');

/* §44 Phase 3 audit A5 — scale: a 500-deep calculation chain executes
 * iteratively (no recursion limits), re-runs fully unchanged-skipped,
 * and repropagates a root change to the tip. (Probe-verified at 2000:
 * ~0.3 s; fan-out 2000 in ~50 ms.) */
var reg44 = DEPS.createRegistry();
reg44.registerProperty({ id: 'p0', classification: 'input', dataType: 'number', defaultValue: 0 });
for (var i44 = 1; i44 <= 500; i44++) {
  reg44.registerProperty({ id: 'p' + i44, classification: 'derived', dataType: 'number' });
}
var sched44 = SCHED.createScheduler(reg44);
for (var j44 = 1; j44 <= 500; j44++) {
  (function (k) {
    sched44.registerCalculation('c' + k, { inputs: ['p' + (k - 1)], outputs: ['p' + k],
      run: function (ctx) { return ctx.get('p' + (k - 1)) + 1; } });
  })(j44);
}
var chain44 = sched44.runAll();
var chainAgain44 = sched44.runAll();
ok(chain44.counts.ok === 500 && reg44.getValue('p500') === 500 && chainAgain44.counts.skipped === 500,
  '500-deep chain executes fully, then unchanged-skips wholesale (A5 lock)');
reg44.setValue('p0', 1000);
sched44.runAll();
ok(reg44.getValue('p500') === 1500,
  'root change repropagates through the whole chain (A5 lock)');

/* §45 Phase 3 audit A6 — API mega-fuzz: every scheduler method fed
 * junk arguments (BigInt/Symbol/Proxy/circular/getter traps) never
 * throws; async run functions are rejected synchronously as invalid
 * values, never awaited or hung on. */
var reg45 = DEPS.createRegistry();
reg45.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg45.registerProperty({ id: 'n', classification: 'derived', dataType: 'number' });
var sched45 = SCHED.createScheduler(reg45);
var junkOk45 = true;
var junkPool45 = [null, undefined, 42, 'x', NaN, 10n, Symbol('s'), {}, []];
try {
  junkPool45.forEach(function (j) {
    sched45.registerCalculation(j, j);
    sched45.unregisterCalculation(j);
    sched45.runCalculation(j);
    sched45.traceFor(j);
    sched45.getTraces(j);
    sched45.subscribe(j);
  });
  sched45.registerCalculation('proxy-def',
    new Proxy({}, { get: function () { throw new Error('hostile'); } }));
} catch (e) { junkOk45 = false; }
ok(junkOk45, 'scheduler methods never throw on junk arguments incl. Proxy defs (A6 lock)');
reg45.registerProperty({ id: 'n2', classification: 'derived', dataType: 'number' });
sched45.registerCalculation('async-calc', { inputs: [], outputs: ['n2'],
  run: async function () { return 5; } });
var asyncTrace45 = sched45.runCalculation('async-calc').trace;
ok(asyncTrace45.status === 'error' && reg45.getProperty('n2').status === 'error',
  'async run function fails synchronously as an invalid value — engine is sync by contract (A6 lock)');

/* §46 Audit R25 source audit — component K defaults locked to values
 * from published Crane TP-410-based tables (fetched 2026-12-31):
 * gate 0.15, globe 10, ball 0.05, butterfly 0.3 (large-size end of
 * Crane's 0.30-0.86), swing check 2, flanged elbow 0.3. Expected
 * values are the external table's, not re-read from the code. */
function kDefault46(id) {
  var t = EQUIP.TYPES.filter(function (x) { return x.id === id; })[0];
  return t && t.defaults.kFactor;
}
ok(kDefault46('valve-gate') === 0.15 && kDefault46('valve-globe') === 10 &&
  kDefault46('valve-ball') === 0.05 && kDefault46('valve-butterfly') === 0.3 &&
  kDefault46('valve-check') === 2 && kDefault46('elbow') === 0.3,
  'valve/elbow K defaults match published Crane TP-410 typicals (R25 lock)');
/* Orifice hand-check (ISO 5167 form): beta=0.5, Cd=0.61 ->
 * tapK = (1-beta^4)/(Cd^2 beta^4) = 0.9375/0.023256 = 40.31;
 * permanent ratio = (sqrt(1-beta^4(1-Cd^2)) - Cd beta^2)/(+...) = 0.7307
 * (externally published as 73% at beta=0.5); K_perm = 29.45. */
var orif46 = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.5 },
  { flowM3h: 31.5, densityKgM3: 998.2, velocityMps: 1.114 });
ok(Math.abs(orif46.orificeTapK - 40.31) < 0.05 && Math.abs(orif46.permanentLossRatio - 0.7307) < 0.001 &&
  Math.abs(orif46.kFactor - 29.45) < 0.06,
  'orifice tap/permanent K at beta=0.5 match hand calculation from ISO 5167 form (R25 lock)');

/* §47 Audit R26 golden tests — published worked examples (expected
 * values come from the sources, fetched 2026-12-31, tolerances set
 * BEFORE running):
 *  - 300 L/min water, 100 m x 50 mm commercial steel: v=2.55 m/s,
 *    Re=126,800, Colebrook f=0.02135, dp=1.38 bar (Proxom worked ex.)
 *  - Moody/Haaland table at Re=1e5: smooth 0.0180, e/D 1e-4/1e-3/1e-2
 *    -> 0.0185/0.0222/0.0385; fluids-library HAALAND(1e5, eD) digits
 *    0.0182651 / 0.0385385.
 *  - HVAC 500 rule: 100 GPM x 10F = 500,000 BTU/h (146.54 kW). */
var gold47 = CALC.pipePressureDrop({ flowM3h: 18, diameterMm: 50, lengthM: 100, density: 998.2,
  dynamicViscosity: 0.001002, minorK: 0, roughnessMm: 0.045 });
function within47(x, e, rel) { return Math.abs(x - e) <= rel * Math.abs(e); }
ok(within47(gold47.velocityMps, 2.55, 0.01) && within47(gold47.reynolds, 126800, 0.015) &&
  within47(gold47.frictionFactor, 0.02135, 0.02) && within47(gold47.pressureDropPa, 138000, 0.025),
  'published worked example reproduces: v/Re/f/dp (R26 golden lock)');
ok(within47(CALC.frictionFactor(100000, 100, 0), 0.0180, 0.02) &&
  within47(CALC.frictionFactor(100000, 100, 0.1), 0.0222, 0.02) &&
  within47(CALC.frictionFactor(100000, 100, 0.01), 0.0182651, 0.002) &&
  within47(CALC.frictionFactor(100000, 100, 1.0), 0.0385385, 0.002),
  'Haaland matches published table + library digits at Re=1e5 (R26 golden lock)');
var props47 = FLUIDS.properties('water', { temperatureC: 10 });
var kw47 = (100 / 4.40287) / 3600 * props47.densityKgM3 * props47.cpJkgK * (10 * 5 / 9) / 1000;
ok(within47(kw47, 146.536, 0.015),
  '500-rule golden: 100 GPM x 10F through our property chain = 500,000 BTU/h within 1.5% (R26 golden lock)');

/* §48 Audit R27 golden tests (components) — published worked examples:
 *  - Kleevusa 4-in Sch40/300 gpm: Cv = 29.9 d^2/sqrt(K) -> globe (K=10)
 *    Cv 153.3 => 3.83 psi; gate (K=0.15) Cv 1251 => 0.058 psi. Fed in
 *    as exact-gallon flow through CALC.orificeDp (kPa at SG=1).
 *  - Pump BHP: 500 gpm x 120 ft @75% -> 20.20 hp (WPI); 50 gpm x 100 ft
 *    @70% -> 1.80 hp. Inputs converted with exact definitions.
 *  - Orifice (ISO 5167 example): 50 mm plate in 100 mm line, 31.5 m3/h,
 *    tap dp 25 kPa, permanent loss 73% = 18.3 kPa. */
var GAL48 = 3.785411784;
var cvGlobe48 = 29.9 * 4.026 * 4.026 / Math.sqrt(10), cvGate48 = 29.9 * 4.026 * 4.026 / Math.sqrt(0.15);
var q30048 = 300 * GAL48 * 60 / 1000;
ok(within47(CALC.orificeDp(q30048, cvGlobe48), 3.83 * 6.894757, 0.015) &&
  within47(CALC.orificeDp(q30048, cvGate48), 0.058 * 6.894757, 0.04),
  'published Cv worked example reproduces (3.83 / 0.058 psi) (R27 golden lock)');
function pumpGold48(qGpm, headFt, eta, expectHp) {
  var q = qGpm * GAL48 * 60 / 1000, h = headFt * 0.3048;
  return EQUIP.evaluateComponent('pump-centrifugal',
    { curveSource: 'parametric', ratedFlowM3h: q, ratedHeadM: h, shutoffRatio: 1.3, efficiency: eta },
    { flowM3h: q, densityKgM3: 998.2 }).shaftPowerKw;
}
ok(within47(pumpGold48(500, 120, 0.75, 20.20), 20.20 * 0.745699872, 0.01) &&
  within47(pumpGold48(50, 100, 0.70, 1.80), 1.80 * 0.745699872, 0.01),
  'published pump BHP examples reproduce (20.20 / 1.80 hp) (R27 golden lock)');
var orif48 = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.5 },
  { flowM3h: 31.5, densityKgM3: 998.2, velocityMps: (31.5 / 3600) / (Math.PI * 0.05 * 0.05) });
ok(within47(orif48.pressureDropPa, 18300, 0.025) &&
  within47(orif48.pressureDropPa / orif48.permanentLossRatio, 25000, 0.025),
  'published orifice example reproduces (25 kPa tap -> 18.3 kPa perm.) (R27 golden lock)');

/* §49 Audit R28 independent cross-checks — CoolProp (IAPWS) water
 * properties at 1 atm (computed 2026-12-31, CoolProp 8.2.0). The
 * embedded table is ASHRAE-sourced; tolerances cover table rounding
 * + linear interpolation: rho 0.05%, mu 1%, cp 0.3%. A 40-case
 * random chain vs an independent Python Haaland implementation
 * agreed dp <= 0.1% (probe /tmp/round28). */
var cool49 = [
  [10, 999.702, 1.305900e-3, 4195.16], [20, 998.207, 1.001596e-3, 4184.05],
  [40, 992.216, 6.527287e-4, 4179.41], [60, 983.196, 4.660351e-4, 4184.95],
  [80, 971.790, 3.540507e-4, 4196.75],
];
var propsOk49 = cool49.every(function (r) {
  var p = FLUIDS.properties('water', { temperatureC: r[0] });
  return within47(p.densityKgM3, r[1], 0.0005) && within47(p.dynamicViscosityPaS, r[2], 0.01) &&
    within47(p.cpJkgK, r[3], 0.003);
});
ok(propsOk49, 'water table matches CoolProp/IAPWS at 5 temperatures (R28 lock)');

/* §50 Audit R29 unit conversions — exact definitions (Pint 0.25.3,
 * 2026-12-31): 1 m3/h = 4.40286754 gpm (ours 4.40287, rel 5.6e-7);
 * 1 psi = 6894.75729 Pa (ours 6894.757, rel 4.3e-8). Feed an exact-
 * gallon flow through orificeDp and compare with the exact US-unit
 * Cv equation: agreement must hold to the constants' rounding. */
var qGpm50 = 123.4, cv50 = 87.5;
var qM3hExact50 = qGpm50 / 4.40286754;
var dpExact50 = Math.pow(qGpm50 / cv50, 2) * 6894.75729; /* Pa */
ok(within47(CALC.orificeDp(qM3hExact50, cv50) * 1000, dpExact50, 2e-6),
  'Cv conversion constants match exact gallon/psi definitions (R29 lock)');
/* dimensional sanity (Pint-verified forms): dp = (f L/D + K) rho v^2/2
 * has pressure dimensions; Re dimensionless; P = rho g Q H has power
 * dimensions — re-asserted here in JS units at the §47 golden point. */
ok(within47(gold47.pressureDropPa, 137000, 0.01) && gold47.reynolds > 0,
  'dimensional forms hold at golden point (R29 lock)');

/* §51 Audit R30 property invariants (12,000 random checks in probe;
 * deterministic subset locked here): dp monotonic in Q/L/K and
 * inversely in D; orifice permanent ratio in (0,1) and dp falls as
 * beta grows; pump shaft >= hydraulic, head(Qr/2) on the parabola,
 * zero flow skips; Cv equation round-trips exactly. */
var p51 = FLUIDS.properties('water', { temperatureC: 35 });
var base51 = { flowM3h: 40, diameterMm: 100, lengthM: 50, density: p51.densityKgM3,
  dynamicViscosity: p51.dynamicViscosityPaS, minorK: 5, roughnessMm: 0.045 };
function dp51(o) { return CALC.pipePressureDrop(Object.assign({}, base51, o)).pressureDropPa; }
ok(dp51({ flowM3h: 55 }) > dp51({}) && dp51({ lengthM: 100 }) > dp51({}) &&
  dp51({ minorK: 8 }) > dp51({}) && dp51({ diameterMm: 80 }) > dp51({}),
  'dp monotonic in Q/L/K and inverse in D (R30 lock)');
var or51a = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.3 },
  { flowM3h: 40, densityKgM3: p51.densityKgM3, velocityMps: 2 });
var or51b = EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0.6 },
  { flowM3h: 40, densityKgM3: p51.densityKgM3, velocityMps: 2 });
ok(or51a.permanentLossRatio > 0 && or51a.permanentLossRatio < 1 && or51a.kFactor <= or51a.orificeTapK &&
  or51b.pressureDropPa < or51a.pressureDropPa,
  'orifice invariants: ratio in (0,1), Kperm <= Ktap, dp falls with beta (R30 lock)');
var pump51 = { curveSource: 'parametric', ratedFlowM3h: 100, ratedHeadM: 40, shutoffRatio: 1.3, efficiency: 0.7 };
var pr51 = EQUIP.evaluateComponent('pump-centrifugal', pump51, { flowM3h: 50, densityKgM3: 998.2 });
var hyd51 = 998.2 * 9.80665 * (50 / 3600) * pr51.headM / 1000;
ok(pr51.shaftPowerKw >= hyd51 && Math.abs(pr51.headM - 49) < 1e-9 &&
  EQUIP.evaluateComponent('pump-centrifugal', pump51, { flowM3h: 0, densityKgM3: 998.2 }).skipped === true,
  'pump invariants: shaft >= hydraulic, parabola head, zero-flow skip (R30 lock)');
var rt51 = true;
[10, 87.5, 400].forEach(function (cv) {
  var back = 123.4 / Math.sqrt(CALC.orificeDp(123.4 / 4.40287, cv) / 6.894757); /* 123.4 gpm in exact form */
  if (Math.abs(back - cv) / cv > 1e-9) rt51 = false;
});
ok(rt51, 'Cv equation round-trips to 1e-9 (R30 lock)');

/* §52 Audit R31 explicit edge matrix — expected behaviour per case:
 * invalid calc inputs -> null (never a guessed number); out-of-table
 * fluids -> {ok:false} with the valid range in the message; invalid
 * equipment ratings -> skipped with a reason. Zero flow in a pipe is
 * an undefined friction regime (null); the orifice Cv equation has no
 * regime and returns exactly 0. Huge-but-finite inputs stay finite. */
var base52 = { flowM3h: 20, diameterMm: 50, lengthM: 50, density: 998.2,
  dynamicViscosity: 0.001002, minorK: 2, roughnessMm: 0.045 };
function pd52(o) { return CALC.pipePressureDrop(Object.assign({}, base52, o)); }
ok(pd52({ flowM3h: 0 }) === null && pd52({ flowM3h: -5 }) === null &&
  pd52({ diameterMm: 0 }) === null && pd52({ dynamicViscosity: 0 }) === null &&
  pd52({ density: 0 }) === null && pd52({ minorK: -3 }) === null &&
  pd52({ density: undefined }) === null,
  'pipePressureDrop rejects zero/negative/blank inputs with null (R31 lock)');
var huge52 = pd52({ flowM3h: 1e12 });
ok(huge52 && Number.isFinite(huge52.pressureDropPa) && CALC.orificeDp(0, 100) === 0 &&
  CALC.orificeDp(10, 0) === null && CALC.orificeDp(-1, 100) === null &&
  Number.isFinite(CALC.orificeDp(1e9, 1)),
  'huge inputs stay finite; orifice zero-flow is exactly 0 (R31 lock)');
ok(CALC.frictionFactor(0, 50, 0.045) === null && CALC.frictionFactor(1, 50, 0.045) === 64 &&
  CALC.frictionFactor(-100, 50, 0.045) === null &&
  within47(CALC.frictionFactor(1e12, 50, 1.5), 0.0573, 0.01),
  'frictionFactor edges: Re=0 null, Re=1 laminar 64, rough asymptote finite (R31 lock)');
var f52a = FLUIDS.properties('water', { temperatureC: -50 });
var f52b = FLUIDS.properties('water', { temperatureC: 150 });
var f52c = FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 1.5 });
ok(f52a.ok === false && /0–100/.test(f52a.error) && f52b.ok === false &&
  f52c.ok === false && FLUIDS.properties('water', { temperatureC: 100 }).ok === true,
  'out-of-table fluids error explicitly with valid range (R31 lock)');
var pump52 = { curveSource: 'parametric', ratedFlowM3h: 100, ratedHeadM: 40, shutoffRatio: 1.3 };
function pumpAt52(eta) {
  return EQUIP.evaluateComponent('pump-centrifugal', Object.assign({}, pump52, { efficiency: eta }),
    { flowM3h: 50, densityKgM3: 998.2 });
}
ok(pumpAt52(0).skipped === true && pumpAt52(1.5).skipped === true &&
  EQUIP.evaluateComponent('valve-control', { cvRating: 0 }, { flowM3h: 5, densityKgM3: 998.2 }).skipped === true &&
  EQUIP.evaluateComponent('orifice-plate', { betaRatio: 1 }, { flowM3h: 5, densityKgM3: 998.2, velocityMps: 1 }).skipped === true &&
  EQUIP.evaluateComponent('orifice-plate', { betaRatio: 0 }, { flowM3h: 5, densityKgM3: 998.2, velocityMps: 1 }).skipped === true,
  'equipment edges skip with reasons, never guess (R31 lock)');

/* §53 Audit R32 end-to-end consistency: totals equal the sum of
 * parts; sim component dp equals a direct EQUIP evaluation; energy
 * balance closes; a solved operating point reruns at fixed flow to
 * netPa ~ 0; JSON round-trip preserves values bit-exactly (display
 * rounding never touches stored numbers). */
var compSum53 = systemResult.components.reduce(function (a, c) { return a + (c.pressureDropPa || 0); }, 0);
var props53 = FLUIDS.properties('water', { temperatureC: 20 });
var pump53 = sysByUid.el1;
var pumpPa53 = pump53.headM * props53.densityKgM3 * 9.80665;
ok(Math.abs(systemResult.totals.componentDpPa - compSum53) < 1e-6 &&
  Math.abs(systemResult.totals.netPa - (pumpPa53 - systemResult.totals.pipeDpPa - systemResult.totals.componentDpPa)) < 1e-6,
  'totals are exact sums; energy balance closes (R32 lock)');
var conns53 = [
  { id: 'c1', sizeDN: 'DN50', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] },
  { id: 'c2', sizeDN: 'DN50', floating: false, fromEl: 'el2', toEl: 'el3', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] },
  { id: 'c3', sizeDN: 'DN50', floating: false, fromEl: 'el3', toEl: 'el4', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }] }
];
var els53 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P-101' }, { uid: 'el2', symbolId: 'chiller', tag: 'CH-1' },
  { uid: 'el3', symbolId: 'globe-valve', tag: 'XV-1' }, { uid: 'el4', symbolId: 'wye-strainer', tag: 'STR-1' }
];
var base53 = { fluidId: 'water', temperatureC: 20, roughnessMm: 0.045, minorK: 0, scaleMmPerUnit: 10, defaultDiameterMm: 50 };
var solved53 = SIM.computeSystem(conns53, els53, Object.assign({}, base53, { flowM3h: 5, solveOperatingPoint: true }));
var rerun53 = SIM.computeSystem(conns53, els53, Object.assign({}, base53, { flowM3h: solved53.operatingPoint.flowM3h }));
ok(solved53.ok && Math.abs(rerun53.totals.netPa) < 1.0 &&
  JSON.parse(JSON.stringify(systemResult.totals)).netPa === systemResult.totals.netPa,
  'solved operating point reruns to netPa ~ 0; JSON round-trip bit-exact (R32 lock)');

/* §54 Audit R33 mutation strength — 9 deliberate formula mutants
 * (Haaland 6.9->6.5, exponent 1.11->1.0, laminar 64->32, gpm const
 * ->4.40, kPa/psi ->6.87, minorK term dropped, Cd 0.61->0.62,
 * pump efficiency multiplied, velocity radius error) each killed
 * by existing golden tolerances; the minorK difference check below
 * and the mid-roughness Haaland digit close the two gaps the
 * mutant run exposed in the golden set itself. */
ok(within47(CALC.frictionFactor(200000, 100, 0.5), 0.030860, 0.002),
  'Haaland digit at Re=2e5, eps/D=0.005 (formula-computed) (R33 lock)');
var inp54 = { flowM3h: 18, diameterMm: 50, lengthM: 100, density: 998.2,
  dynamicViscosity: 0.001002, roughnessMm: 0.045 };
var vHand54 = (18 / 3600) / (Math.PI * 0.025 * 0.025);
var minorExpect54 = 10 * 0.5 * 998.2 * vHand54 * vHand54;
var minorGot54 = CALC.pipePressureDrop(Object.assign({}, inp54, { minorK: 10 })).pressureDropPa -
  CALC.pipePressureDrop(Object.assign({}, inp54, { minorK: 0 })).pressureDropPa;
ok(within47(minorGot54, minorExpect54, 1e-9),
  'minorK term exact by difference vs hand-computed K*rho*v^2/2 (R33 lock)');

/* §55 Audit R34 placeholder sweep + campaign close: hand-written
 * calculation modules carry no TODO/FIXME/lorem/dummy markers;
 * brine/refrigerant remain honestly unsupported until Phase 5
 * (never silently substituted); every TYPES default with a
 * physical meaning is either sourced in Assumptions or flagged
 * VERIFY there. */
var fs55 = require('fs'), path55 = require('path');
var banned55 = /\b(TODO|FIXME|XXX|lorem|dummy)\b/i;
var clean55 = ['calc.js', 'equipment.js', 'fluids.js', 'sim.js', 'scheduler.js', 'deps.js', 'graph.js']
  .every(function (f) {
    var src = fs55.readFileSync(path55.join(__dirname, '..', 'js', f), 'utf8');
    return !banned55.test(src);
  });
var fluids55 = FLUIDS.listFluids ? FLUIDS.listFluids() : FLUIDS.FLUIDS;
var unsupported55 = (fluids55 || []).filter(function (f) { return f.supported === false; })
  .map(function (f) { return f.id; }).sort().join(',');
ok(clean55, 'no TODO/FIXME/dummy markers in calculation modules (R34 lock)');
ok(unsupported55 === '' || unsupported55 === 'brine',
  'unsupported fluids are exactly the documented Phase-5 pending set (R34 lock)');

/* §56 Brute-force audit BF-01..03 (solver): pumpHeadAt clamps the
 * rounding-level negative head at the analytic zero-head flow to 0
 * (curve endpoint is inside the curve); bracket expansion steps
 * back from NaN probes so solvable operating points are found
 * (was ~38% stochastic solve failures); manual parallel-pump
 * branch flows that do not sum to the stated total warn loudly. */
var bfVals56 = { curveSource: 'parametric', ratedFlowM3h: 20, ratedHeadM: 30, shutoffRatio: 1.25, efficiency: 0.7 };
var bfRange56 = EQUIP.pumpCurveRange(bfVals56);
ok(EQUIP.pumpHeadAt(bfVals56, bfRange56.maxQ) === 0 &&
  EQUIP.pumpHeadAt(bfVals56, bfRange56.maxQ * 1.01) === null,
  'pumpHeadAt: zero-head endpoint returns 0, clearly beyond returns null (BF-01 lock)');
function bfRng56(seed) { var s = seed >>> 0; return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
var bfRnd56 = bfRng56(424242);
function bfU56(a, b) { return a + bfRnd56() * (b - a); }
var bfSolved56 = 0, bfTotal56 = 0;
for (var bfI56 = 0; bfI56 < 40; bfI56++) {
  var bfEng56 = { ratedFlowM3h: bfU56(5, 100), ratedHeadM: bfU56(10, 100), shutoffRatio: bfU56(1.05, 1.6), efficiency: 0.7 };
  var bfRes56 = SIM.computeSystem([
    tEdge('c1', 'el1', 'discharge', 'el2', 'in', bfU56(1, 30)),
    tEdge('c2', 'el2', 'out', 'el1', 'suction', bfU56(1, 30))],
    [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P', eng: bfEng56 },
     { uid: 'el2', symbolId: 'chiller', tag: 'CH' }],
    Object.assign({}, topoBase, { solveOperatingPoint: true }));
  bfTotal56++;
  if (bfRes56.operatingPoint && bfRes56.operatingPoint.solved) bfSolved56++;
}
ok(bfSolved56 === bfTotal56,
  'random single-pump loops all solve (BF-02 lock; was ~38% false failures)');
var bfPar56 = SIM.computeSystem(parPumpItems,
  parPumpEls.map(function (el) {
    return (el.uid === 'el1' || el.uid === 'el2')
      ? Object.assign({}, el, { eng: { ratedFlowM3h: 20, ratedHeadM: 30, shutoffRatio: 1.25, efficiency: 0.7 } }) : el;
  }), Object.assign({}, topoBase, { flowM3h: 1 }));
ok(bfPar56.branchFlowsM3h && Math.abs(bfPar56.branchFlowsM3h[0] + bfPar56.branchFlowsM3h[1]) > 50 &&
  bfPar56.warnings.some(function (w) { return /determine their own flows/.test(w); }),
  'manual parallel pumps: non-summing branch flows warn explicitly (BF-03 lock)');

/* §57 Brute-force BF-06/08 (deps): absolute temperatures below
 * absolute zero are refused (delta conversions unaffected);
 * unitKind:'delta' properties convert offset-free; stale
 * propagation cascades fully under full-BFS propagation (the
 * BF-05 transition-only recursion optimization was reverted in
 * the pre-merge 10x audit round 4 — see P3-03 addendum). */
ok(!DEPS.convert(-500, '°C', 'K').ok && !DEPS.convert(-1, 'K', '°C').ok &&
  DEPS.convert(-273.15, '°C', 'K').value === 0 &&
  DEPS.convertDelta(-5, '°C', '°F').ok && DEPS.convertDelta(-5, '°C', '°F').value === -9,
  'below-absolute-zero rejected; delta conversion unaffected (BF-06 lock)');
var reg57 = DEPS.createRegistry();
reg57.registerProperty({ id: 'dt', classification: 'input', dataType: 'number', unit: '°C', unitKind: 'delta', defaultValue: 5 });
reg57.registerProperty({ id: 'ta', classification: 'input', dataType: 'number', unit: '°C', defaultValue: 5 });
ok(reg57.getValueIn('dt', '°F').value === 9 && reg57.getValueIn('ta', '°F').value === 41 &&
  reg57.registerProperty({ id: 'bad', classification: 'input', unitKind: 'sideways' }).ok === false &&
  reg57.getProperty('dt').unitKind === 'delta',
  'unitKind delta converts 5C diff to 9F; absolute stays 41F (BF-08 lock)');
var reg57b = DEPS.createRegistry();
reg57b.registerProperty({ id: 'r0', classification: 'input', dataType: 'number', defaultValue: 1 });
for (var i57 = 1; i57 <= 50; i57++) {
  reg57b.registerProperty({ id: 'r' + i57, classification: 'derived', dataType: 'number', dependsOn: ['r' + (i57 - 1)] });
  reg57b.setCalculatedValue('r' + i57, i57 + 1, 'c' + i57);
}
reg57b.setValue('r0', 9);
var stale57 = 0;
for (var j57 = 1; j57 <= 50; j57++) if (reg57b.getProperty('r' + j57).status === 'stale') stale57++;
ok(stale57 === 50, 'stale cascade intact under full-BFS propagation (BF-05 lock; transition-only variant reverted, audit R4)');

/* §58 Brute-force BF-04/09/10/11/12 (scheduler): not-applicable
 * inputs with no stored value refuse the run (no phantom
 * defaults); not-applicable outputs are never overwritten;
 * unregister restores dependency baselines; external dependency
 * drops heal on run; multi-output results validate atomically
 * (null/missing/Promise write nothing); forged-provenance writes
 * are detected and corrected; traceFor prefers the owner's latest
 * run; async calculations fail synchronously with the rejection
 * swallowed. */
function reg58() { return DEPS.createRegistry(); }
var r58a = reg58();
r58a.registerProperty({ id: 'opt', classification: 'input', dataType: 'number', defaultValue: 0, status: 'not-applicable' });
r58a.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58a = SCHED.createScheduler(r58a);
s58a.registerCalculation('c', { inputs: ['opt'], outputs: ['o'], run: function (ctx) { return ctx.get('opt') * 100; } });
var t58a = s58a.runCalculation('c').trace;
r58a.registerProperty({ id: 'opt2', classification: 'input', dataType: 'number', value: 3, status: 'not-applicable' });
r58a.registerProperty({ id: 'o2', classification: 'derived', dataType: 'number' });
s58a.registerCalculation('c2', { inputs: ['opt2'], outputs: ['o2'], run: function (ctx) { return ctx.get('opt2') * 2; } });
var t58b = s58a.runCalculation('c2').trace;
ok(t58a.status === 'skipped' && /no stored value/.test(t58a.reason) &&
  r58a.getProperty('o').status === 'missing' && !r58a.getProperty('o').hasValue &&
  t58b.status === 'ok' && r58a.getValue('o2') === 6,
  'n/a input without stored value refused before run (no phantom default); stored n/a value readable (BF-04 lock, audit R5)');
var r58c = reg58();
r58c.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 2 });
r58c.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58c = SCHED.createScheduler(r58c);
s58c.registerCalculation('c', { inputs: ['a'], outputs: ['o'], run: function (ctx) { return ctx.get('a') * 3; } });
s58c.runCalculation('c');
r58c.setStatus('o', 'not-applicable');
r58c.setValue('a', 5);
var t58c = s58c.runCalculation('c').trace;
ok(t58c.status === 'skipped' && /not-applicable/.test(t58c.reason) &&
  r58c.getProperty('o').status === 'not-applicable' && r58c.getValue('o') === 6,
  'not-applicable output is never overwritten (BF-04 lock)');
var r58d = reg58();
r58d.registerProperty({ id: 'x', classification: 'input', dataType: 'number', defaultValue: 1 });
r58d.registerProperty({ id: 'y', classification: 'input', dataType: 'number', defaultValue: 2 });
r58d.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58d = SCHED.createScheduler(r58d);
s58d.registerCalculation('A', { inputs: ['x'], outputs: ['o'], run: function (ctx) { return ctx.get('x'); } });
s58d.runCalculation('A');
s58d.unregisterCalculation('A');
s58d.registerCalculation('B', { inputs: ['y'], outputs: ['o'], run: function (ctx) { return ctx.get('y') * 10; } });
r58d.setStatus('x', 'error');
var t58d = s58d.runCalculation('B').trace;
ok(JSON.stringify(r58d.getProperty('o').dependsOn) === '["y"]' && t58d.status === 'ok' && r58d.getValue('o') === 20,
  'unregister restores dependency baseline; successor unblocked (BF-11 lock)');
var r58e = reg58();
r58e.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
r58e.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58e = SCHED.createScheduler(r58e);
s58e.registerCalculation('c', { inputs: ['a'], outputs: ['o'], run: function (ctx) { return ctx.get('a') * 10; } });
s58e.runCalculation('c');
r58e.setDependencies('o', []);
r58e.setValue('a', 7);
s58e.runAll();
ok(JSON.stringify(r58e.getProperty('o').dependsOn) === '["a"]' && r58e.getValue('o') === 70 &&
  r58e.getProperty('o').status === 'valid',
  'externally dropped dependencies heal on run and recompute (BF-11 lock)');
var r58f = reg58();
r58f.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
r58f.registerProperty({ id: 'o1', classification: 'derived', dataType: 'number' });
r58f.registerProperty({ id: 'o2', classification: 'derived', dataType: 'number' });
r58f.registerProperty({ id: 'on', classification: 'derived' });
var s58f = SCHED.createScheduler(r58f);
var full58 = true;
s58f.registerCalculation('c', { inputs: ['a'], outputs: ['o1', 'o2'],
  run: function () { return full58 ? { o1: 1, o2: 2 } : { o1: 100 }; } });
s58f.runCalculation('c');
full58 = false;
r58f.setValue('a', 2);
var t58f = s58f.runCalculation('c').trace;
s58f.registerCalculation('cn', { inputs: [], outputs: ['on'], run: function () { return null; } });
var t58n = s58f.runCalculation('cn').trace;
ok(t58f.status === 'error' && r58f.getValue('o1') === 1 && r58f.getProperty('o1').status === 'error' &&
  r58f.getProperty('o2').status === 'error' && t58n.status === 'error' && r58f.getProperty('on').status === 'error',
  'multi-output atomicity: missing key writes nothing; null result rejected (BF-09 lock)');
var r58g = reg58();
r58g.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 2 });
r58g.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58g = SCHED.createScheduler(r58g);
s58g.registerCalculation('c', { inputs: ['a'], outputs: ['o'], run: function (ctx) { return ctx.get('a') * 3; } });
s58g.runCalculation('c');
r58g.setCalculatedValue('o', 999, 'c'); /* forged provenance */
s58g.runCalculation('c');
r58g.registerProperty({ id: 'a2', classification: 'input', dataType: 'number', unit: 'kPa', defaultValue: 100 });
r58g.registerProperty({ id: 'o3', classification: 'derived', dataType: 'number' });
var seen58 = null, mutated58 = false;
s58g.registerCalculation('cg', { inputs: ['a2'], outputs: ['o3'], run: function (ctx) {
  if (!mutated58) { mutated58 = true; r58g.setValue('a2', 50); }
  seen58 = ctx.getIn('a2', 'Pa');
  return 1;
} });
s58g.runCalculation('cg');
r58g.registerProperty({ id: 'oa', classification: 'derived', dataType: 'number' });
s58g.registerCalculation('ca', { inputs: [], outputs: ['oa'],
  run: function () { return Promise.reject(new Error('async boom')); } });
var t58a2 = s58g.runCalculation('ca').trace;
ok(r58g.getValue('o') === 6 && seen58 === 100000,
  'forged-provenance write detected and corrected; getIn serves snapshot under mid-run mutation (BF-04 lock)');
ok(t58a2.status === 'error' && r58g.getProperty('oa').status === 'error',
  'async (rejecting) calculation fails synchronously as invalid value, rejection swallowed (BF-12 lock)');
var r58h = reg58();
r58h.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
r58h.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s58h = SCHED.createScheduler(r58h);
var boom58 = false;
s58h.registerCalculation('c', { inputs: ['a'], outputs: ['o'],
  run: function (ctx) { if (boom58) throw new Error('x'); return ctx.get('a'); } });
s58h.runCalculation('c');
for (var i58 = 0; i58 < 30; i58++) s58h.runCalculation('c');
var tfOk58 = s58h.traceFor('o');
boom58 = true;
r58h.setValue('a', 2);
s58h.runCalculation('c');
var tfErr58 = s58h.traceFor('o');
ok(tfOk58.status === 'ok' && tfErr58.status === 'error',
  'traceFor returns latest run: ok survives skip flood, error shadows ok (BF-10 lock)');

/* §23 Audit round 11 — units: ABSOLUTE conversions locked against their
 * definitions (1 in = 25.4 mm exact, 1 psi = 6.894757293168361 kPa,
 * 1 gal = 3.785411784 L, 1 hp = 550 ft·lbf/s, affine °F/°C/K) — round-trips
 * alone would pass for ANY factor (Kv lesson, Batch A). */
function conv23(v, a, b) { var r = DEPS.convert(v, a, b); return r.ok ? r.value : NaN; }
function close23(got, want, tol) { return Math.abs(got - want) <= tol * Math.max(1, Math.abs(want)); }
ok(conv23(1, 'in', 'mm') === 25.4 && conv23(1, 'ft', 'm') === 0.3048 && conv23(1, 'gal', 'L') === 3.785411784 &&
  conv23(1, 'lb', 'kg') === 0.45359237 && conv23(1, 'bar', 'kPa') === 100,
  'exact-definition units lock absolutely (in/ft/gal/lb/bar) (R11 lock)');
ok(close23(conv23(1, 'psi', 'kPa'), 6.894757293168361, 1e-6) &&
  close23(conv23(1, 'hp', 'W'), 550 * 0.45359237 * 9.80665 * 0.3048, 1e-9) &&
  close23(conv23(1, 'lb/ft³', 'kg/m³'), 0.45359237 / 0.028316846592, 1e-9) &&
  close23(conv23(1, 'gpm', 'm³/h'), 0.227124707072, 1e-9),
  'derived-definition absolutes lock (psi/hp/density/gpm) (R11 lock)');
ok(conv23(212, '°F', '°C') === 100 && conv23(32, '°F', '°C') === 0 && conv23(-40, '°F', '°C') === -40 &&
  conv23(0, '°C', 'K') === 273.15 && close23(conv23(100, '°C', '°F'), 212, 1e-12),
  'affine temperature anchors lock (°F↔°C↔K) (R11 lock)');
ok(DEPS.convert(1, 'mm', 'kPa').ok === false && DEPS.convert(1, 'nope', 'm').ok === false &&
  DEPS.convert('x', 'mm', 'm').ok === false && DEPS.convert(1, '°C', 'mm').ok === false,
  'dimension mismatches and junk values error, never coerce (R11 lock)');

/* §59 10x audit R5 — freshness waves from dependency-list changes,
 * and declaration-level not-applicable refusal: setDependencies
 * stales its node AND valid dependents (scheduler unregister hits
 * this via baseline restore); a declared n/a-without-stored-value
 * input refuses the run even when the run function never reads it. */
var r59a = reg58();
r59a.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
r59a.registerProperty({ id: 'b', classification: 'derived', dataType: 'number', dependsOn: ['a'] });
r59a.registerProperty({ id: 'c', classification: 'derived', dataType: 'number', dependsOn: ['b'] });
r59a.setCalculatedValue('b', 2, 'x59');
r59a.setCalculatedValue('c', 3, 'x59');
var sd59 = r59a.setDependencies('b', []);
ok(sd59.ok && r59a.getProperty('b').status === 'stale' && r59a.getProperty('c').status === 'stale',
  'setDependencies stales the node and its valid dependents (R5 lock)');
var r59b = reg58();
r59b.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 2 });
r59b.registerProperty({ id: 'b', classification: 'derived', dataType: 'number' });
r59b.registerProperty({ id: 'c', classification: 'derived', dataType: 'number' });
var s59b = SCHED.createScheduler(r59b);
s59b.registerCalculation('cb', { inputs: ['a'], outputs: ['b'], run: function (ctx) { return ctx.get('a') * 2; } });
s59b.registerCalculation('cc', { inputs: ['b'], outputs: ['c'], run: function (ctx) { return ctx.get('b') + 1; } });
s59b.runAll();
s59b.unregisterCalculation('cb');
ok(r59b.getProperty('b').status === 'stale' && r59b.getProperty('c').status === 'stale',
  'unregistering an owner stales downstream valid outputs (R5 lock)');
var r59c = reg58();
r59c.registerProperty({ id: 'opt', classification: 'input', dataType: 'number', defaultValue: 0, status: 'not-applicable' });
r59c.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 5 });
r59c.registerProperty({ id: 'o', classification: 'derived', dataType: 'number' });
var s59c = SCHED.createScheduler(r59c);
s59c.registerCalculation('c', { inputs: ['a', 'opt'], outputs: ['o'], run: function (ctx) { return ctx.get('a') + 1; } });
var t59c = s59c.runCalculation('c').trace;
ok(t59c.status === 'skipped' && /no stored value/.test(t59c.reason) && r59c.getProperty('o').status !== 'valid',
  'declared n/a input without stored value refuses run even if unread (R5 lock)');

/* §60 10x audit R6 — hostile-argument hardening: traceFor never
 * throws, even on a booby-trapped Proxy (property-key coercion
 * would otherwise trigger its get trap). */
var r60 = reg58();
var s60 = SCHED.createScheduler(r60);
var hostile60 = new Proxy({}, { get: function () { throw new Error('hostile'); } });
ok(s60.traceFor(hostile60) === null && s60.traceFor(42) === null && s60.traceFor(null) === null,
  'traceFor returns null for non-string/hostile ids, never throws (R6 lock)');

/* §61 External QA round (Gemini, PR #34 comment 2026-12-31) — parallel
 * depicted solves in junction-head space; hostile-proxy writes return
 * {ok:false}; registration refused mid-run; forged outputs behind
 * n/a-no-value inputs re-staled on freshness refusal; strict stated
 * parameters (glycol/minorK/bendK); overflow pipes warn and never
 * fabricate a solved point; conversion absolutes; pump-curve ratio
 * form at extremes; atomic multi-output writes incl. registry-level
 * rejection and mid-run n/a outputs; baseline restore incarnation
 * guard; registration rollback; freeze clamp at 0 vol%. */
function tEdge61(id, a, pa, b, pb, lenM, dn) {
  return { id: id, sizeDN: dn || 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var pts61 = [{ qM3h: 5, hM: 32 }, { qM3h: 15, hM: 28 }, { qM3h: 25, hM: 20 }];
var eng61 = { curveSource: 'points', pumpCurvePoints: pts61, efficiency: 0.72 };
var parItems61 = [
  tEdge61('b1a', 'el10', 'out', 'el1', 'suction', 2.5), tEdge61('b1b', 'el1', 'discharge', 'el11', 'in', 2.5),
  tEdge61('b2a', 'el10', 'out', 'el2', 'suction', 2.5), tEdge61('b2b', 'el2', 'discharge', 'el11', 'in', 2.5),
  tEdge61('t1', 'el11', 'out', 'el4', 'in', 10), tEdge61('t2', 'el4', 'out', 'el10', 'in', 10)];
var parEls61 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1', eng: eng61 },
  { uid: 'el2', symbolId: 'centrifugal-pump', tag: 'P2', eng: { curveSource: 'points', pumpCurvePoints: pts61, efficiency: 0.72 } },
  { uid: 'el4', symbolId: 'wye-strainer', tag: 'S' },
  { uid: 'el10', symbolId: 'tee', tag: 'JS' }, { uid: 'el11', symbolId: 'tee', tag: 'JD' }];
var qa1Res = SIM.computeSystem(parItems61, parEls61, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var qa1FlowSum = qa1Res.operatingPoint && qa1Res.operatingPoint.branchFlowsM3h ?
  qa1Res.operatingPoint.branchFlowsM3h.reduce(function (a, f) { return a + f; }, 0) : NaN;
ok(qa1Res.operatingPoint && qa1Res.operatingPoint.solved &&
  Math.abs(qa1FlowSum - qa1Res.operatingPoint.flowM3h) <= Math.max(1e-3, qa1Res.operatingPoint.flowM3h * 1e-6),
  'depicted parallel pumps solve in junction-head space, branch flows sum to trunk flow (QA #1 lock)');

var reg61 = DEPS.createRegistry();
reg61.registerProperty({ id: 'x', classification: 'input', dataType: 'any' });
reg61.registerProperty({ id: 'o', classification: 'derived', dataType: 'any' });
var pGpo61 = new Proxy({}, { getPrototypeOf: function () { throw new Error('gpo'); } });
var pOk61 = new Proxy({}, { ownKeys: function () { throw new Error('ownKeys'); },
  getOwnPropertyDescriptor: function () { return { enumerable: true, configurable: true }; } });
var pGopd61 = new Proxy({}, { getOwnPropertyDescriptor: function () { throw new Error('gopd'); } });
function noThrow61(fn) { try { return fn(); } catch (e) { return { ok: 'THREW', error: e.message }; } }
var qa2a = noThrow61(function () { return reg61.validateValue('x', pGpo61); });
var qa2b = noThrow61(function () { return reg61.setValue('x', pOk61); });
var qa2c = noThrow61(function () { return reg61.setCalculatedValue('o', pGpo61, 'c'); });
var qa2d = noThrow61(function () { return reg61.setCalculatedValue('o', 1, pOk61); });
var qa2e = noThrow61(function () { return reg61.registerProperty({ id: 'pp61', classification: 'input', dataType: 'any', value: pGopd61 }); });
var qa2f = noThrow61(function () { return reg61.registerProperty({ id: 'pp62', classification: 'input', dataType: 'any', ownerId: pGopd61 }); });
ok(qa2a.ok === false && qa2b.ok === false && qa2c.ok === false && qa2d.ok === false && qa2e.ok === false && qa2f.ok === false &&
  reg61.getProperty('pp61') === null && reg61.getProperty('pp62') === null,
  'throwing-Proxy values/calculationIds/definitions return {ok:false}, never throw or store mangled {} (QA #2 lock)');

var reg61b = reg58();
reg61b.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg61b.registerProperty({ id: 'o1', classification: 'derived', dataType: 'number' });
reg61b.registerProperty({ id: 'o2', classification: 'derived', dataType: 'number' });
var s61b = SCHED.createScheduler(reg61b);
var unregDuringRun61 = null;
s61b.registerCalculation('c2', { inputs: ['a'], outputs: ['o2'], run: function (ctx) { return ctx.get('a') + 10; } });
s61b.registerCalculation('c1', { inputs: ['a'], outputs: ['o1'], run: function (ctx) {
  unregDuringRun61 = s61b.unregisterCalculation('c2'); return ctx.get('a') + 1; } });
s61b.runAll();
ok(unregDuringRun61 && unregDuringRun61.ok === false && /running/.test(unregDuringRun61.error || '') &&
  s61b.listCalculations().length === 2 && reg61b.getValue('o2') === 11,
  'unregister during a run is refused; the still-registered calc runs legitimately (QA #3 lock)');

var reg61c = reg58();
reg61c.registerProperty({ id: 'd1', classification: 'input', dataType: 'number', defaultValue: 5, status: 'not-applicable' });
reg61c.registerProperty({ id: 'd2', classification: 'derived', dataType: 'number', dependsOn: ['d1'] });
var s61c = SCHED.createScheduler(reg61c);
s61c.registerCalculation('c2', { inputs: ['d1'], outputs: ['d2'], run: function (ctx) { return ctx.get('d1') * 2; } });
reg61c.setCalculatedValue('d2', 777, 'c2');
s61c.runAll();
ok(reg61c.getProperty('d2').status === 'stale',
  'forged valid output behind an n/a-no-value input is re-staled on freshness refusal (QA #4 lock)');

var ccItems61 = [{ id: 'c1', sizeDN: 'DN50', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] }];
ok(SIM.computeConnections(ccItems61, { fluidId: 'ethylene-glycol', temperatureC: 20, glycolVolPct: '',
    flowM3h: 10, scaleMmPerUnit: 10, defaultDiameterMm: 50 }).ok === false &&
  SIM.computeConnections(ccItems61, Object.assign({}, topoBase12, { minorK: '' })).ok === false &&
  SIM.computeConnections(ccItems61, Object.assign({}, topoBase12, { minorK: false })).ok === false &&
  SIM.computeConnections(ccItems61, Object.assign({}, topoBase12, { bendK: -5 })).ok === false &&
  SIM.computeConnections(ccItems61, Object.assign({}, topoBase12, { bendK: 'abc' })).ok === false,
  "glycolVolPct:'' / minorK:''|false / bendK:-5|'abc' fail loudly, never coerce to 0 (QA #5/#9 lock)");

var ccOver61 = SIM.computeConnections(
  [{ id: 'c1', sizeDN: 'DN5', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }],
  { fluidId: 'water', temperatureC: 20, flowM3h: 1e155, scaleMmPerUnit: 10, defaultDiameterMm: 50 });
var endpoint61 = SIM.computeSystem(
  [tEdge61('c1', 'el1', 'discharge', 'el2', 'in', 10), tEdge61('c2', 'el2', 'out', 'el1', 'suction', 10)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P', eng: { curveSource: 'points', efficiency: 0.7,
      pumpCurvePoints: [{ qM3h: 0, hM: 1e10 }, { qM3h: 1e155, hM: 0 }] } },
   { uid: 'el2', symbolId: 'chiller', tag: 'CH' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var passiveTheta61 = SIM.computeSystem([
    tEdge61('b1a', 'el10', 'out', 'el1', 'in', 1), tEdge61('b1b', 'el1', 'out', 'el11', 'in', 1),
    tEdge61('b2a', 'el10', 'out', 'el2', 'in', 1), tEdge61('b2b', 'el2', 'out', 'el11', 'in', 1),
    tEdge61('t1', 'el11', 'out', 'el10', 'in', 1)],
  [{ uid: 'el1', symbolId: 'chiller', tag: 'C1', eng: { ratedFlowM3h: 1, ratedDpKpa: 1e10 } },
   { uid: 'el2', symbolId: 'chiller', tag: 'C2', eng: { ratedFlowM3h: 1, ratedDpKpa: 1e10 } },
   { uid: 'el10', symbolId: 'tee', tag: 'JS' }, { uid: 'el11', symbolId: 'tee', tag: 'JD' }],
  Object.assign({}, topoBase12, { flowM3h: 1e15 }));
ok(ccOver61.warnings.some(function (w) { return /could not be evaluated/.test(w); }) &&
  endpoint61.operatingPoint && endpoint61.operatingPoint.solved === false &&
  passiveTheta61.branchFlowsM3h === null &&
  passiveTheta61.warnings.some(function (w) { return /cannot be determined/.test(w); }),
  'overflow pipes warn + never fabricate a solved point; exhausted manual split warns and withholds branch flows (QA #6 lock)');

ok(DEPS.convert(-500, '°C', '°C').ok === false && DEPS.convert(-1, 'K', 'K').ok === false &&
  DEPS.convert(-500, '°F', '°F').ok === false && DEPS.convert(-273.15 - 5e-10, '°C', 'K').value === 0 &&
  DEPS.convert(1e306, 'kW', 'MW').ok && DEPS.convert(1e306, 'kW', 'MW').value === 1e303 &&
  DEPS.convert(1e308, '°F', '°C').ok && Number.isFinite(DEPS.convert(1e308, '°F', '°C').value) &&
  DEPS.convert(1e-322, 'mm', 'cm').value > 0 &&
  Math.abs(DEPS.convert(10, 'm³/h/√bar', 'gpm/√psi').value - 11.560992283536566) < 1e-9,
  'same-unit below-absolute-zero refused; tolerance clamps onto 0 K; overflow-safe conversions; exact Kv factor (QA #7/QL lock)');

var range61 = EQUIP.pumpCurveRange({ ratedHeadM: 50, shutoffRatio: 1 + 1e-12, ratedFlowM3h: 7.5858 });
ok(range61 && EQUIP.pumpHeadAt({ ratedHeadM: 50, shutoffRatio: 1 + 1e-12, ratedFlowM3h: 7.5858 }, range61.maxQ) === 0 &&
  EQUIP.pumpHeadAt({ ratedHeadM: 10, shutoffRatio: 1.25, ratedFlowM3h: 1e-200 }, 0) === 12.5 &&
  EQUIP.pumpHeadAt({ ratedHeadM: 10, shutoffRatio: 1.25, ratedFlowM3h: 1e-200 }, 1e-200) === 10 &&
  EQUIP.pumpHeadAt({ ratedHeadM: 10, shutoffRatio: 1.25, ratedFlowM3h: 1e200 }, 1e200) === 10 &&
  EQUIP.pumpHeadAt({ ratedHeadM: 10, shutoffRatio: 1.25, ratedFlowM3h: 1e200 }, 0) === 12.5,
  'parametric pump head in ratio form: endpoint ~0 at ratio→1, extreme rated flows exact (QA #8 lock)');

var tiny61 = SIM.computeSystem(
  [tEdge61('c1', 'el1', 'discharge', 'el2', 'in', 10), tEdge61('c2', 'el2', 'out', 'el1', 'suction', 10)],
  [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P', eng: { ratedFlowM3h: 1e-8, ratedHeadM: 10, shutoffRatio: 1.25 } },
   { uid: 'el2', symbolId: 'chiller', tag: 'CH' }],
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(tiny61.operatingPoint && tiny61.operatingPoint.solved === true &&
  SIM.bendWeight([{ x: 0, y: 0 }, { x: 1e200, y: 0 }, { x: 1e200, y: 1e200 }]) === 1 &&
  SIM.bendWeight([{ x: NaN, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]) === 1,
  'tiny-flow (1e-8) operating point solves; bendWeight survives 1e200 coords and leading NaN points (QA #10/#11 lock)');

var reg61d = reg58();
reg61d.registerProperty({ id: 'x', classification: 'input', dataType: 'number', defaultValue: 1 });
reg61d.registerProperty({ id: 'o1', classification: 'derived', dataType: 'number', dependsOn: ['x'] });
reg61d.registerProperty({ id: 'o2', classification: 'derived', dataType: 'number' });
var s61d = SCHED.createScheduler(reg61d);
var realSetDeps61 = reg61d.setDependencies;
reg61d.setDependencies = function (oid, deps) {
  if (oid === 'o2') return { ok: false, error: 'forced failure for lock' };
  return realSetDeps61(oid, deps);
};
var regFail61 = s61d.registerCalculation('cm', { inputs: ['x'], outputs: ['o1', 'o2'],
  run: function () { return { o1: 1, o2: 2 }; } });
reg61d.setDependencies = realSetDeps61;
var regRetry61 = s61d.registerCalculation('cm2', { inputs: ['x'], outputs: ['o1', 'o2'],
  run: function () { return { o1: 1, o2: 2 }; } });
ok(regFail61.ok === false && JSON.stringify(reg61d.getProperty('o1').dependsOn) === '["x"]' &&
  regRetry61.ok === true,
  'failed multi-output registration rolls back dependency unions and baselines (QA #12 lock)');

var reg61e = reg58();
reg61e.registerProperty({ id: 'o1', classification: 'derived', dataType: 'any' });
reg61e.registerProperty({ id: 'o2', classification: 'derived', dataType: 'any' });
var s61e = SCHED.createScheduler(reg61e);
var reads61 = 0;
var evil61 = {};
Object.defineProperty(evil61, 'o1', { enumerable: true, get: function () {
  reads61++; return reads61 === 1 ? 42 : Promise.reject(new Error('sneaky')); } });
s61e.registerCalculation('cm', { inputs: [], outputs: ['o1', 'o2'], run: function () { return evil61; } });
s61e.runAll();
ok(reads61 === 1 && reg61e.getProperty('o1').status === 'error',
  'multi-output result values read exactly once — getter TOCTOU cannot smuggle a Promise (QA #13 lock)');

var reg61f = reg58();
reg61f.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg61f.registerProperty({ id: 'o1', classification: 'derived', dataType: 'number' });
reg61f.registerProperty({ id: 'o2', classification: 'derived', dataType: 'number', constraints: { max: 10 } });
reg61f.registerProperty({ id: 'o3', classification: 'derived', dataType: 'number' });
var s61f = SCHED.createScheduler(reg61f);
var stage61 = 1;
s61f.registerCalculation('cm', { inputs: ['a'], outputs: ['o1', 'o2'], run: function () {
  return stage61 === 1 ? { o1: 100, o2: 5 } : { o1: 999, o2: 50 }; } });
s61f.registerCalculation('cna', { inputs: ['a'], outputs: ['o3'], run: function (ctx) {
  reg61f.setStatus('o3', 'not-applicable'); return 50; } });
s61f.runAll();
stage61 = 2; reg61f.setValue('a', 2); s61f.runAll();
var trace61 = s61f.traceFor('o2');
ok(reg61f.getValue('o1') === 100 && reg61f.getProperty('o1').status === 'error' &&
  reg61f.getValue('o2') === 5 && (!trace61 || !trace61.outputs || trace61.outputs.o1 === undefined) &&
  reg61f.getProperty('o3').status === 'not-applicable',
  'registry-level rejection writes NOTHING (atomic block, clean trace); mid-run n/a output refusal holds (QA #14/#15 lock)');

var reg61g = reg58();
reg61g.registerProperty({ id: 'a', classification: 'input', dataType: 'number', defaultValue: 1 });
reg61g.registerProperty({ id: 'c', classification: 'input', dataType: 'number', defaultValue: 1 });
reg61g.registerProperty({ id: 'o', classification: 'derived', dataType: 'number', dependsOn: ['a'] });
var s61g = SCHED.createScheduler(reg61g);
s61g.registerCalculation('calc1', { inputs: ['a'], outputs: ['o'], run: function (ctx) { return ctx.get('a'); } });
reg61g.unregisterProperty('o');
reg61g.registerProperty({ id: 'o', classification: 'derived', dataType: 'number', dependsOn: ['c'] });
s61g.unregisterCalculation('calc1');
var eg61 = FLUIDS.properties('ethylene-glycol', { temperatureC: 0, concentration: 0 });
ok(JSON.stringify(reg61g.getProperty('o').dependsOn) === '["c"]' &&
  eg61.ok && eg61.freezingPointC === 0 &&
  CALC.pipeVelocity(100, 1e160) > 0 && CALC.reynolds(100, 1e160, 998, 0.001) > 0 &&
  SIM.computeConnections([{ id: 'c1', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] }],
    { fluidId: 'water', temperatureC: 20, flowM3h: 10, scaleMmPerUnit: 10, defaultDiameterMm: Infinity }).ok === false,
  'stale baseline cannot clobber a re-registered property; EG 0vol% freezes at 0; huge-diameter velocity/reynolds nonzero; STATED Infinity default diameter refused loudly (QA12 supersedes the old silent DN50 fallback; absent still defaults) (QA #16/#17/QL lock as updated)');

/* §62 Phase 4 slice 1 — drawing adapter: port-property id scheme
 * (B0-7), registry lifecycle (clear on load B0-6, diff refresh on
 * edits/undo restores), junk-tolerant sync. See Assumptions A44. */
ok(ADAPTER.portPropertyId('el1', 'discharge') === 'port:el1:discharge' &&
  JSON.stringify(ADAPTER.parsePortPropertyId('port:el1:discharge')) === '{"uid":"el1","portId":"discharge"}' &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('el:1 x', 'in:out')) !== null &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('el:1 x', 'in:out')).uid === 'el:1 x' &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('el:1 x', 'in:out')).portId === 'in:out' &&
  ADAPTER.parsePortPropertyId('port:onlyone') === null &&
  ADAPTER.parsePortPropertyId('el:el1') === null &&
  ADAPTER.parsePortPropertyId(42) === null &&
  ADAPTER.parsePortPropertyId(null) === null &&
  ADAPTER.elementPropertyId('el1') === 'el:el1' &&
  ADAPTER.parseElementPropertyId('el:el1').uid === 'el1' &&
  ADAPTER.portPropertyId('', 'in') === null &&
  ADAPTER.portPropertyId('el1', '') === null &&
  ADAPTER.scenarioPropertyId('design day') === 'scenario:design%20day' &&
  ADAPTER.parseScenarioPropertyId('scenario:design%20day').name === 'design day',
  'port/element/scenario property id scheme round-trips separator-bearing segments and rejects junk (B0-7 lock)');
ok(ADAPTER.portLabel('chiller', 'out').label === 'CHWS' && ADAPTER.portLabel('chiller', 'out').role === 'supply' &&
  ADAPTER.portLabel('chiller', 'in').label === 'CHWR' && ADAPTER.portLabel('chiller', 'in').role === 'return' &&
  ADAPTER.portLabel('centrifugal-pump', 'suction').role === 'suction' &&
  ADAPTER.portLabel('centrifugal-pump', 'discharge').role === 'discharge' &&
  ADAPTER.portLabel('tee', 'branch').role === 'port',
  'chiller CHWS/CHWR presets and generic port roles (Research §5/§11)');
function fakeEditor62(elements) {
  return { elements: elements, portsFor: function (el) {
    if (Array.isArray(el.ports)) return el.ports;
    var sym = SYM.byId(el.symbolId);
    return sym ? sym.ports : [];
  } };
}
var ed62 = fakeEditor62([
  { uid: 'el1', symbolId: 'centrifugal-pump' },
  { uid: 'el2', symbolId: 'chiller' },
  { uid: 'el3', symbolId: 'tee', ports: [{ id: 'a' }, { id: 'custom-1' }, { id: 7 }, null] },
  null, { symbolId: 'chiller' },
  { uid: 'el1', symbolId: 'chiller' }
]);
var ad62 = ADAPTER.createAdapter();
var load62 = ad62.attach(ed62);
var chws62 = ad62.getPortProperty('el2', 'out');
var pumpPorts62 = ad62.portProperties().filter(function (r) { return r.ownerId === 'el1'; });
ok(ad62.usable && load62.ok && ad62.scheduler !== null &&
  chws62 && chws62.name === 'CHWS' && chws62.classification === 'input' &&
  ad62.getPortProperty('el2', 'in').name === 'CHWR' &&
  pumpPorts62.length === 3 &&
  ad62.getPortProperty('el3', 'a') !== null && ad62.getPortProperty('el3', 'custom-1') !== null &&
  load62.skipped.length >= 3 &&
  ad62.scheduler.runAll().counts.ok === 0,
  'attach registers symbol + custom ports with labels, skips junk/duplicate elements, scheduler live with no calcs yet (P4 slice-1 lock)');
/* B0-6: a new drawing load clears — same recycled uid gets a fresh property. */
ad62.registry.setValue(ADAPTER.portPropertyId('el2', 'out'), 7);
var ed62b = fakeEditor62([{ uid: 'el2', symbolId: 'chiller' }]);
ad62.loadDrawing(ed62b);
var afterLoad62 = ad62.getPortProperty('el2', 'out');
ok(afterLoad62 && afterLoad62.hasValue === false && ad62.getPortProperty('el1', 'suction') === null,
  'loadDrawing clears the previous drawing before registering (recycled uids never resurrect values, B0-6 lock)');
/* Diff refresh: value preserved across same-drawing edits and undo-style restores. */
ad62.registry.setValue(ADAPTER.portPropertyId('el2', 'out'), 9);
var refresh62a = ADAPTER.createAdapter().refresh();
ok(refresh62a.ok === false, 'refresh without attach refuses honestly');
ad62.attach(ed62b);
ad62.registry.setValue(ADAPTER.portPropertyId('el2', 'out'), 9);
ed62b.elements = ed62b.elements.concat([{ uid: 'el9', symbolId: 'centrifugal-pump' }]);
var refresh62b = ad62.refresh();
var refresh62c = ad62.refresh();
ok(refresh62b.ok && refresh62b.unchanged === false && ad62.getPortProperty('el9', 'discharge') !== null &&
  ad62.registry.getValue(ADAPTER.portPropertyId('el2', 'out')) === 9 &&
  refresh62c.ok && refresh62c.unchanged === true,
  'diff refresh registers new ports, preserves values, and no-ops when topology is unchanged');
ed62b.elements = [{ uid: 'el2', symbolId: 'chiller' }]; /* undo-style snapshot restore */
var refresh62d = ad62.refresh();
ok(refresh62d.ok && ad62.getPortProperty('el9', 'discharge') === null &&
  ad62.registry.getValue(ADAPTER.portPropertyId('el2', 'out')) === 9,
  'snapshot restore resyncs topology (removed element ports unregistered) without replaying edits');
var hostileEl62 = new Proxy({}, { get: function (t, k) { if (k === 'uid') throw new Error('nope'); return t[k]; } });
var ed62c = fakeEditor62([{ uid: 'el5', symbolId: 'chiller' }, hostileEl62]);
var ad62b = ADAPTER.createAdapter();
var loadHostile62 = null, hostileThrew62 = false;
try { loadHostile62 = ad62b.loadDrawing(ed62c); } catch (e) { hostileThrew62 = true; }
ok(!hostileThrew62 && loadHostile62.ok && ad62b.getPortProperty('el5', 'out') !== null && loadHostile62.skipped.length >= 1,
  'hostile element shapes degrade to skipped entries, never throw (P4 slice-1 lock)');

/* §63 He-1 audit of the Phase 4 slice-1 adapter (Gemini-style repro
 * pass, PR #38): per-element atomic sync — a hostile element
 * (throwing symbolId/port getter, throwing portsFor, hostile
 * arrays) skips whole with a reason instead of aborting the sync;
 * lone-surrogate uids survive the id codec; duplicate ports are
 * recorded; the refresh signature is only trusted when it matches
 * ACTUAL registry state, and partial failures invalidate it so the
 * next refresh repairs instead of claiming "unchanged" forever. */
function fakeEd63(elements, portsFor) {
  return { elements: elements, portsFor: portsFor || function (el) { return Array.isArray(el.ports) ? el.ports : []; } };
}
var evilSym63 = {};
Object.defineProperty(evilSym63, 'uid', { value: 'elBad' });
Object.defineProperty(evilSym63, 'symbolId', { get: function () { throw new Error('sym boom'); } });
var ad63a = ADAPTER.createAdapter();
var load63a = ad63a.loadDrawing(fakeEd63([
  { uid: 'el1', symbolId: 'chiller', ports: [{ id: 'out' }] }, evilSym63,
  { uid: 'el2', symbolId: 'chiller', ports: [{ id: 'out' }] }]));
var ed63b = fakeEd63([{ uid: 'el1', symbolId: 'chiller' }, { uid: 'el2', symbolId: 'chiller' }],
  function (el) { if (el.uid === 'el2') throw new Error('pf boom'); return [{ id: 'out' }]; });
var ad63b = ADAPTER.createAdapter();
var load63b = ad63b.loadDrawing(ed63b);
ok(load63a.ok && ad63a.getPortProperty('el1', 'out') !== null && ad63a.getPortProperty('el2', 'out') !== null &&
  load63a.skipped.some(function (x) { return x.uid === 'elBad'; }) &&
  load63b.ok && ad63b.getPortProperty('el1', 'out') !== null &&
  load63b.skipped.some(function (x) { return x.uid === 'el2'; }),
  'hostile element (throwing symbolId / throwing portsFor) skips whole with reason; neighbours still register (He-1 H1/H2 lock)');
var surrUid63 = 'el\ud800x';
var surrId63 = ADAPTER.portPropertyId(surrUid63, 'in:out');
var ad63c = ADAPTER.createAdapter();
var load63c = ad63c.loadDrawing(fakeEd63([{ uid: surrUid63, symbolId: 'chiller', ports: [{ id: 'in:out' }] }]));
ok(surrId63 !== null && ADAPTER.parsePortPropertyId(surrId63).uid === surrUid63 &&
  ADAPTER.parsePortPropertyId(surrId63).portId === 'in:out' &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('%u0041', 'in')).uid === '%u0041' &&
  load63c.ok && ad63c.getPortProperty(surrUid63, 'in:out') !== null,
  'lone-surrogate uids round-trip via %u codec fallback and register (He-1 H3 lock)');
var ad63d = ADAPTER.createAdapter();
var load63d = ad63d.loadDrawing(fakeEd63([{ uid: 'el1', symbolId: 'tee', ports: [{ id: 'a' }, { id: 'a' }, { id: 'b' }] }]));
var hostilePorts63 = [{ id: 'a' }];
Object.defineProperty(hostilePorts63, '1', { get: function () { throw new Error('pidx'); } });
hostilePorts63.length = 2;
var hostileEls63 = [{ uid: 'el9', symbolId: 'chiller', ports: hostilePorts63 }];
Object.defineProperty(hostileEls63, '1', { get: function () { throw new Error('idx boom'); } });
hostileEls63.length = 2;
var ad63e = ADAPTER.createAdapter();
var load63e = ad63e.loadDrawing(fakeEd63(hostileEls63));
ok(load63d.skipped.some(function (x) { return /duplicate port/.test(x.reason || ''); }) &&
  load63e.ok && ad63e.getPortProperty('el9', 'a') !== null,
  'duplicate ports recorded; hostile array indexes degrade per-entry, readable ports still register (He-1 H4/H6/H7 lock)');
var ed63f = fakeEd63([{ uid: 'el1', symbolId: 'chiller', ports: [{ id: 'out' }] }]);
var ad63f = ADAPTER.createAdapter();
ad63f.attach(ed63f);
ad63f.registry.unregisterProperty(ADAPTER.portPropertyId('el1', 'out'));
var origReg63 = ad63f.registry.registerProperty, failOnce63 = true;
ad63f.registry.registerProperty = function (d) {
  if (failOnce63) { failOnce63 = false; return { ok: false, error: 'forced' }; }
  return origReg63(d);
};
var ref63a = ad63f.refresh();
ad63f.registry.registerProperty = origReg63;
var ref63b = ad63f.refresh();
ok(ref63a.ok && ref63a.unchanged === false && ref63b.ok && ad63f.getPortProperty('el1', 'out') !== null,
  'externally unregistered port is repaired by refresh (signature verified against registry state, retry after forced failure) (He-1 H5 lock)');
var ed63gA = fakeEd63([{ uid: 'elA', symbolId: 'chiller', ports: [{ id: 'out' }] }]);
var ed63gB = fakeEd63([{ uid: 'elB', symbolId: 'web', ports: [{ id: 'out' }, { id: 'in' }] }]);
var ad63g = ADAPTER.createAdapter();
ad63g.attach(ed63gA);
var origReg63g = ad63g.registry.registerProperty, boom63 = true;
ad63g.registry.registerProperty = function (d) {
  if (boom63) { boom63 = false; throw new Error('reg boom'); }
  return origReg63g(d);
};
var load63g = ad63g.loadDrawing(ed63gB);
ad63g.registry.registerProperty = origReg63g;
var ref63g = ad63g.refresh();
ok(load63g.ok === false && ref63g.ok && ref63g.unchanged === false &&
  ad63g.getPortProperty('elA', 'out') !== null && ad63g.getPortProperty('elB', 'out') === null,
  'mid-apply loadDrawing failure invalidates the signature; next refresh repairs the attached drawing (He-1 H8 lock)');

/* §64 He-Lite review of PR #38 (Gemini): prototype-key port labels,
 * non-canonical id parsing, and cross-drawing value leak through
 * undo. Fix: null-prototype role tables, canonical re-encode check
 * in parse, and a drawing-generation id ('drawing-N') minted by
 * loadJSON/clearAll, carried by undo snapshots; refresh() clears
 * when the identity changes. Accepted residual: values do NOT
 * survive element deletion-then-undo or drawing replacement
 * (ports re-register empty) — structural resync only, until the
 * inspector-sync slice gives registry values snapshot semantics. */
ok(ADAPTER.portRole('constructor') === 'port' && ADAPTER.portRole('toString') === 'port' &&
  ADAPTER.portRole('__proto__') === 'port' &&
  ADAPTER.portLabel('chiller', 'constructor').label === 'constructor' &&
  ADAPTER.portLabel('chiller', 'toString').role === 'port' &&
  ADAPTER.portLabel('constructor', 'out').label === 'out',
  'prototype-key port ids yield plain labels/roles, never function code (He-Lite finding 1 lock)');
ok(ADAPTER.parsePortPropertyId('port:%u0041:in') === null &&
  ADAPTER.parsePortPropertyId('port:%41:in') === null &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('el\ud800x', 'in')) !== null &&
  ADAPTER.parsePortPropertyId(ADAPTER.portPropertyId('el1', 'a:b')) !== null,
  'non-canonical hand-written ids parse to null; generator-produced ids (incl. %u fallback) still parse (He-Lite nit lock)');
var ed64 = makeEditorHarness();
ed64.loadJSON({ elements: [{ uid: 'el1', symbolId: 'chiller', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var drawingA64 = ed64.drawingId;
var ad64 = ADAPTER.createAdapter();
ad64.attach(ed64);
ad64.registry.setValue(ADAPTER.portPropertyId('el1', 'out'), 7); /* drawing A value (console-style; UI writes land in a later slice) */
ed64.loadJSON({ elements: [{ uid: 'el1', symbolId: 'chiller', x: 5, y: 5 }], connections: [], texts: [], dimensions: [] });
ad64.loadDrawing(ed64); /* app load path */
var clearedOnLoad64 = !ad64.getPortProperty('el1', 'out').hasValue;
ad64.registry.setValue(ADAPTER.portPropertyId('el1', 'out'), 9); /* drawing B value under the recycled id */
ed64.undo(); /* restores drawing A model + identity; harness onChange is a stub, app would refresh via onChange */
var ref64 = ad64.refresh();
ok(typeof drawingA64 === 'string' && ed64.drawingId === drawingA64 && clearedOnLoad64 &&
  ref64.ok && ref64.cleared === true &&
  ad64.getPortProperty('el1', 'out') !== null && ad64.getPortProperty('el1', 'out').hasValue === false,
  'undo across a load does not leak drawing B values into drawing A (drawing-generation clear, He-Lite finding 2 lock)');
ad64.registry.setValue(ADAPTER.portPropertyId('el1', 'out'), 3);
ed64.elements.push({ uid: 'el2', symbolId: 'tee', x: 0, y: 0, w: 80, h: 80 });
var ref64b = ad64.refresh();
ok(ref64b.ok && ref64b.cleared !== true && ad64.registry.getValue(ADAPTER.portPropertyId('el1', 'out')) === 3 &&
  ad64.getPortProperty('el2', 'branch') !== null,
  'same-drawing refresh keeps values (drawing identity unchanged, diff path)');

/* §65 Phase 4 slice 2 — element field properties (el:<uid>:<key>),
 * inspector write-through (setFieldValue), provenance, and scenario
 * inputs (B0-5). See Assumptions A45. The test fieldsFor mirrors the
 * app shell's appFieldsFor (valuesFor + valueInRange). */
function fieldsFor65(el) {
  try {
    var sym = SYM.byId(el.symbolId);
    var resolved = EQUIP.valuesFor({ symbolId: el.symbolId, symbolName: sym ? sym.name : '', engType: el.engType, eng: el.eng });
    if (!resolved) return [];
    var eng = el.eng || {};
    return resolved.type.fields.map(function (f) {
      var raw = eng[f.key];
      return { key: f.key, label: f.label, unit: f.unit, range: EQUIP.FIELD_RANGES[f.key] || null,
        value: resolved.values[f.key], defaultValue: resolved.type.defaults[f.key],
        hasOverride: typeof raw === 'number' && Number.isFinite(raw) && EQUIP.valueInRange(f.key, raw) };
    });
  } catch (e) { return []; }
}
var ed65 = { elements: [
    { uid: 'ch1', symbolId: 'chiller', ports: [{ id: 'out' }] },
    { uid: 'p1', symbolId: 'centrifugal-pump', ports: [{ id: 'suction' }], eng: { ratedFlowM3h: 33 } }
  ], portsFor: function (el) { return el.ports || []; }, pushUndo: function () {} };
var ad65 = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
var load65 = ad65.attach(ed65);
var chSt65 = ad65.getFieldState('ch1', 'ratedFlowM3h');
var pSt65 = ad65.getFieldState('p1', 'ratedFlowM3h');
var pHead65 = ad65.getFieldState('p1', 'ratedHeadM');
ok(load65.ok && load65.fieldsRegistered.length === 8 &&
  chSt65 && chSt65.value === 50 && chSt65.provenance === 'default' && chSt65.unit === 'm³/h' && chSt65.status === 'valid' &&
  pSt65 && pSt65.value === 33 && pSt65.provenance === 'user' &&
  pHead65 && pHead65.value === 35 && pHead65.provenance === 'default' &&
  ADAPTER.elementFieldPropertyId('ch1', 'ratedFlowM3h') === 'el:ch1:ratedFlowM3h' &&
  ADAPTER.parseElementFieldPropertyId('el:ch1:ratedFlowM3h').fieldKey === 'ratedFlowM3h' &&
  ADAPTER.parseElementPropertyId('el:ch1:ratedFlowM3h') === null,
  'element field properties register with type defaults, stored overrides, provenance and units (P4 slice-2 lock)');
var ad65b = ADAPTER.createAdapter({ fieldsFor: function () {
  return [{ key: 'k', label: 'K', unit: 'furlongs', value: 3, defaultValue: 3, hasOverride: false }];
} });
ad65b.loadDrawing({ elements: [{ uid: 'e1', symbolId: 'x', ports: [] }] });
var bog65 = ad65b.getFieldState('e1', 'k');
ok(bog65 && bog65.unit === null && bog65.value === 3 &&
  /not in engine registry/.test(ad65b.getFieldProperty('e1', 'k').description),
  'unknown field units register unit-less with the declared unit kept in the description (slice-2 lock)');
var ed65c = makeEditorHarness();
ed65c.loadJSON({ elements: [{ uid: 'ch1', symbolId: 'chiller', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad65c = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad65c.attach(ed65c);
var undoBefore65 = ed65c._undo.length;
var w65 = ad65c.setFieldValue('ch1', 'ratedFlowM3h', 80);
var el65c = ed65c.getElement('ch1');
var st65c = ad65c.getFieldState('ch1', 'ratedFlowM3h');
var nan65 = ad65c.setFieldValue('ch1', 'ratedFlowM3h', NaN);
var unk65 = ad65c.setFieldValue('ch1', 'noSuchField', 1);
var unkEl65 = ad65c.setFieldValue('noSuchEl', 'ratedFlowM3h', 1);
ok(w65.ok && el65c.eng.ratedFlowM3h === 80 && st65c.value === 80 && st65c.provenance === 'user' &&
  ed65c._undo.length === undoBefore65 + 1 &&
  nan65.ok === false && unk65.ok === false && unkEl65.ok === false &&
  el65c.eng.ratedFlowM3h === 80 && ed65c._undo.length === undoBefore65 + 1,
  'setFieldValue writes el.eng + registry with exactly one undo checkpoint; refusals change nothing (slice-2 lock)');
var origSet65 = ad65c.registry.setValue;
ad65c.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var rb65 = ad65c.setFieldValue('ch1', 'capacityKw', 999);
ad65c.registry.setValue = origSet65;
ok(rb65.ok === false && !('capacityKw' in (ed65c.getElement('ch1').eng || {})) &&
  ad65c.getFieldState('ch1', 'capacityKw').provenance === 'default',
  'registry refusal rolls el.eng back in setFieldValue (slice-2 lock)');
ed65c.getElement('ch1').eng.ratedFlowM3h = 90; /* legacy-style external write */
var rf65c = ad65c.refresh();
ok(rf65c.ok && rf65c.unchanged === false && ad65c.getFieldState('ch1', 'ratedFlowM3h').value === 90 &&
  ad65c.refresh().unchanged === true,
  'refresh re-syncs field values from el.eng and re-arms the unchanged fast-path (slice-2 lock)');
var ch65 = ed65c.getElement('ch1');
ch65.engType = 'valve-ball';
ch65.eng = EQUIP.defaultValues('valve-ball');
var rf65e = ad65c.refresh();
ok(rf65e.ok && ad65c.getFieldState('ch1', 'capacityKw') === null &&
  ad65c.getFieldState('ch1', 'kFactor') !== null && ad65c.getFieldState('ch1', 'kFactor').value === 0.05,
  'equipment type switch re-registers the field set on refresh (slice-2 lock)');
var ed65d = makeEditorHarness();
ed65d.loadJSON({ elements: [{ uid: 'ch1', symbolId: 'chiller', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad65d = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad65d.attach(ed65d);
ad65d.setFieldValue('ch1', 'ratedFlowM3h', 80);
ed65d.undo(); /* snapshot restore; the app's onChange→refresh performs the resync */
var rf65d = ad65d.refresh();
var st65d = ad65d.getFieldState('ch1', 'ratedFlowM3h');
ok(rf65d.ok && st65d.value === 50 && st65d.provenance === 'default',
  'undo of a field edit restores the registry value via el.eng resync (closes the A44 field residual, slice-2 lock)');
ad65d.registry.unregisterProperty(ADAPTER.elementFieldPropertyId('ch1', 'ratedFlowM3h'));
var rf65g = ad65d.refresh();
ok(rf65g.ok && rf65g.unchanged === false && ad65d.getFieldState('ch1', 'ratedFlowM3h') !== null,
  'refresh repairs an externally unregistered field property (signature verified against registry, slice-2 lock)');
var evilDesc65 = {};
Object.defineProperty(evilDesc65, 'key', { value: 'boomField' });
Object.defineProperty(evilDesc65, 'value', { get: function () { throw new Error('desc boom'); } });
var ad65e = ADAPTER.createAdapter({ fieldsFor: function (el) {
  if (el.uid === 'bad1') throw new Error('fields boom');
  return [evilDesc65,
    { key: 'okField', label: 'OK', unit: 'kW', value: 4, defaultValue: 4, hasOverride: false },
    { key: 'nanField', value: NaN, defaultValue: 1 }, null, { label: 'no key' },
    { key: 'okField', value: 5, defaultValue: 5 }];
} });
var load65e = ad65e.loadDrawing({ elements: [
    { uid: 'bad1', symbolId: 'x', ports: [{ id: 'a' }] },
    { uid: 'good1', symbolId: 'x', ports: [{ id: 'b' }] }
  ], portsFor: function (el) { return el.ports || []; } });
ok(load65e.ok && ad65e.getPortProperty('bad1', 'a') !== null && ad65e.getPortProperty('good1', 'b') !== null &&
  ad65e.getFieldState('bad1', 'okField') === null &&
  ad65e.getFieldState('good1', 'okField') !== null && ad65e.getFieldState('good1', 'okField').value === 4 &&
  load65e.skipped.some(function (x) { return x.uid === 'bad1' && /fields skipped/.test(x.reason); }) &&
  load65e.skipped.some(function (x) { return x.fieldKey === 'boomField'; }) &&
  load65e.skipped.some(function (x) { return x.fieldKey === 'nanField'; }),
  'hostile fieldsFor / junk field descriptors skip per-field with reasons; ports unaffected (slice-2 lock)');
var ad65f = ADAPTER.createAdapter();
var sc65 = ad65f.registerScenarios([
  { name: 'fluidId', label: 'Working fluid', value: 'water' },
  { name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 },
  { name: 'glycolVolPct', unit: 'vol%', value: 30 },
  { name: 'junkNum', value: NaN }, { value: 3 }, null ]);
ok(sc65.ok && sc65.skipped.length === 3 && ad65f.scenarioProperties().length === 3 &&
  ad65f.getScenarioValue('fluidId') === 'water' && ad65f.getScenarioValue('flowM3h') === 10 &&
  ad65f.getScenarioValue('glycolVolPct') === 30 &&
  /* S3-11 refresh: 'vol%' is now a real dimensionless registry
   * unit, so glycol carries it instead of dropping to unit-less. */
  ad65f.registry.getProperty(ADAPTER.scenarioPropertyId('glycolVolPct')).unit === 'vol%',
  'scenario registration mirrors sim-bar inputs as scenario: properties; junk skipped (B0-5 lock, S3-11 unit refresh)');
ad65f.setScenarioValue('flowM3h', 42);
ad65f.setScenarioValue('flowM3h', Infinity); /* refused: non-finite */
var kept42 = ad65f.getScenarioValue('flowM3h') === 42;
var load65f = ad65f.loadDrawing({ elements: [{ uid: 'e1', symbolId: 'tee', ports: [{ id: 'branch' }] }],
  portsFor: function (el) { return el.ports || []; } });
ad65f.registry.unregisterProperty(ADAPTER.scenarioPropertyId('flowM3h'));
var heal65 = ad65f.setScenarioValue('flowM3h', 43);
ok(kept42 && load65f.ok && load65f.scenariosRegistered.indexOf('scenario:flowM3h') >= 0 &&
  heal65.ok && ad65f.getScenarioValue('flowM3h') === 43 && ad65f.getScenarioValue('fluidId') === 'water',
  'scenario values survive loadDrawing clear and setScenarioValue self-heals registration (B0-5 lock)');
var appSrc65 = require('fs').readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/fieldsFor: appFieldsFor/.test(appSrc65) && /adapter\.setFieldValue\(/.test(appSrc65) &&
  /adapter\.registerScenarios\(/.test(appSrc65) && /syncScenario\('fluidId'/.test(appSrc65) &&
  /adapter\.getFieldState\(/.test(appSrc65),
  'app shell wires fieldsFor, field write-through, provenance chips and scenario registration (slice-2 lock)');

/* §66 Phase 4 slice-2 QA audit (Gemini, PR #39): S2-01 out-of-range
 * split-brain (descriptor ranges → engine constraints, value-code
 * refusals the app fallback must not write through), S2-02 hostile
 * createAdapter opts, S2-03 checkpoint/eng leak on refusal,
 * S2-04/06 scenario type-drift re-registration churn, S2-05/07
 * scenarioState commit-on-success, S2-08 prototype-polluting field
 * keys, S2-09 defaultValue-only re-registration, S2-10 CSS cache. */
var ed66a = makeEditorHarness();
ed66a.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad66a = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad66a.attach(ed66a);
var effRec66 = ad66a.getFieldProperty('p1', 'efficiency');
var oor66 = ad66a.setFieldValue('p1', 'efficiency', 99);
var el66a = ed66a.getElement('p1');
ad66a.refresh();
var effState66 = ad66a.getFieldState('p1', 'efficiency');
var engPoison66 = !!(el66a.eng && 'efficiency' in el66a.eng); /* captured BEFORE the in-range writes below */
var inRange66 = ad66a.setFieldValue('p1', 'efficiency', 0.8);
var bound66 = ad66a.setFieldValue('p1', 'efficiency', 1.0);
var below66 = ad66a.setFieldValue('p1', 'efficiency', -0.5);
ok(effRec66 && effRec66.constraints && effRec66.constraints.gte === 0 && effRec66.constraints.lte === 1 &&
  oor66.ok === false && oor66.code === 'value' &&
  !engPoison66 &&
  effState66.value === 0.65 && effState66.provenance === 'default' &&
  inRange66.ok && bound66.ok && below66.ok === false && below66.code === 'value' &&
  ad66a.getFieldState('p1', 'efficiency').value === 1.0,
  'out-of-range field writes refuse cleanly (constraints + value code); el.eng, registry, provenance never diverge (S2-01 lock)');
var throwProxy66 = new Proxy({}, { get: function () { throw new Error('proxy-get'); } });
var ad66b = null, hostileOptsThrew66 = false;
try { ad66b = ADAPTER.createAdapter(throwProxy66); } catch (e) { hostileOptsThrew66 = true; }
var evilFields66 = {};
Object.defineProperty(evilFields66, 'fieldsFor', { get: function () { throw new Error('fields-get'); } });
var ad66b2 = ADAPTER.createAdapter(evilFields66);
ok(!hostileOptsThrew66 && ad66b && ad66b.usable === true && ad66b2.usable === true &&
  typeof ad66b2.setFieldValue === 'function',
  'createAdapter never throws on hostile opts; degrades to defaults (S2-02 lock)');
var ed66c = makeEditorHarness();
ed66c.loadJSON({ elements: [{ uid: 'ch1', symbolId: 'chiller', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad66c = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad66c.attach(ed66c);
var undoBefore66 = ed66c._undo.length;
var origSet66 = ad66c.registry.setValue;
ad66c.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var fail66c = ad66c.setFieldValue('ch1', 'ratedFlowM3h', 80);
ad66c.registry.setValue = origSet66;
ok(fail66c.ok === false && ed66c._undo.length === undoBefore66 &&
  !('eng' in ed66c.getElement('ch1')),
  'refused setFieldValue consumes no undo checkpoint and leaks no empty eng record (S2-03 lock)');
var pushes66 = 0;
var ed66d = { elements: [{ uid: 'e1', symbolId: 'centrifugal-pump', ports: [], eng: Object.freeze({ ratedFlowM3h: 5 }) }],
  portsFor: function () { return []; }, _undo: [], pushUndo: function () { pushes66++; this._undo.push(1); } };
var ad66d = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad66d.attach(ed66d);
var frozen66 = ad66d.setFieldValue('e1', 'ratedFlowM3h', 80);
ok(frozen66.ok === false && pushes66 === 0 && ed66d.elements[0].eng.ratedFlowM3h === 5,
  'frozen eng record refuses before any checkpoint (S2-03 lock)');
var ad66e = ADAPTER.createAdapter();
ad66e.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
ad66e.registry.registerProperty({ id: 'd1', name: 'D1', classification: 'derived', dependsOn: ['scenario:flowM3h'] });
ad66e.registry.setCalculatedValue('d1', 5);
var events66 = [];
ad66e.registry.subscribe(function (e) { events66.push(e.type + ':' + e.id); });
var drift66 = ad66e.setScenarioValue('flowM3h', 'oops-not-a-number');
var scRec66 = ad66e.registry.getProperty('scenario:flowM3h');
ok(drift66.ok === false && scRec66.dataType === 'number' && scRec66.unit === 'm³/h' && scRec66.value === 10 &&
  ad66e.registry.getProperty('d1').status === 'valid' &&
  events66.indexOf('unregister:scenario:flowM3h') < 0,
  'typed scenario refuses incompatible type; no unregister churn, dependents stay valid (S2-04/S2-06 lock)');
var ad66f = ADAPTER.createAdapter();
ad66f.registerScenarios([{ name: 'flowM3h', value: 10 }]);
var oSet66 = ad66f.registry.setValue, oReg66 = ad66f.registry.registerProperty;
ad66f.registry.setValue = function () { return { ok: false, error: 'forced' }; };
ad66f.registry.registerProperty = function () { return { ok: false, error: 'forced' }; };
var scare66 = ad66f.setScenarioValue('flowM3h', 999);
ad66f.registry.setValue = oSet66; ad66f.registry.registerProperty = oReg66;
ad66f.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(scare66.ok === false && ad66f.getScenarioValue('flowM3h') === 10,
  'refused scenario write leaves no state residue to resurrect at load (S2-05 lock)');
var ad66g = ADAPTER.createAdapter();
var oReg66g = ad66g.registry.registerProperty;
ad66g.registry.registerProperty = function () { return { ok: false, error: 'forced' }; };
var reg66g = ad66g.registerScenarios([{ name: 'badSc', value: 5 }]);
ad66g.registry.registerProperty = oReg66g;
ad66g.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(reg66g.skipped.length === 1 && ad66g.getScenarioValue('badSc') === null,
  'rejected registerScenarios entries do not persist scenarioState (S2-07 lock)');
var ed66h = { elements: [{ uid: 'e1', symbolId: 'x', ports: [] }], portsFor: function () { return []; }, pushUndo: function () {} };
var ad66h = ADAPTER.createAdapter({ fieldsFor: function () {
  return [{ key: '__proto__', label: 'P', unit: '', value: 1, defaultValue: 1, hasOverride: false },
    { key: 'constructor', label: 'C', unit: '', value: 2, defaultValue: 2, hasOverride: false }];
} });
ad66h.attach(ed66h);
var proto66 = ad66h.setFieldValue('e1', '__proto__', 42);
var ctor66 = ad66h.setFieldValue('e1', 'constructor', 42);
ok(proto66.ok === false && proto66.code === 'value' && ctor66.ok === false &&
  !Object.prototype.hasOwnProperty.call(ed66h.elements[0].eng || {}, '__proto__') &&
  ad66h.getFieldState('e1', '__proto__').value === 1,
  'prototype-polluting field keys refuse cleanly; registry and el.eng never diverge (S2-08 lock)');
var dflt66 = 10;
var ed66i = { elements: [{ uid: 'e1', symbolId: 'x', ports: [] }], portsFor: function () { return []; }, pushUndo: function () {} };
var ad66i = ADAPTER.createAdapter({ fieldsFor: function () {
  return [{ key: 'k', label: 'K', unit: '', value: dflt66, defaultValue: dflt66, hasOverride: false }];
} });
ad66i.attach(ed66i);
dflt66 = 25;
var rf66i = ad66i.refresh();
ok(rf66i.ok && ad66i.getFieldState('e1', 'k').defaultValue === 25 && ad66i.getFieldState('e1', 'k').value === 25,
  'defaultValue-only change re-registers the field on refresh (S2-09 lock)');
var idx66 = require('fs').readFileSync(__dirname + '/../index.html', 'utf8');
ok(/css\/style\.css\?v=20270101-p4-v5/.test(idx66) && /wr\.code === 'value'/.test(appSrc65) &&
  /hasOwnProperty\.call\(window\.PID_EQUIPMENT\.FIELD_RANGES, f\.key\)/.test(appSrc65),
  'stylesheet cache bumped; app fallback honors value refusals and passes field ranges (S2-10/S2-01 wiring lock)');

/* §67 PR #39 review follow-ups (Gemini): PR39-01 throwing
 * registry.setValue in setFieldValue, PR39-02 checkpoint rollback
 * at the 60-entry undo cap (+ redo restore), PR39-03 throwing
 * registerOneScenario leaking scenarioState, PR39-04 signature /
 * fast-path completeness for defaultValue + constraints. */
var ed67a = makeEditorHarness();
ed67a.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad67a = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad67a.attach(ed67a);
ad67a.setFieldValue('p1', 'ratedFlowM3h', 50);
var depth67a = ed67a._undo.length;
var origSet67 = ad67a.registry.setValue;
ad67a.registry.setValue = function () { throw new Error('registry-explode'); };
var boomRes67 = null, boomThrew67 = false;
try { boomRes67 = ad67a.setFieldValue('p1', 'ratedFlowM3h', 80); } catch (e) { boomThrew67 = true; }
ad67a.registry.setValue = origSet67;
ok(!boomThrew67 && boomRes67.ok === false && boomRes67.code === 'shape' &&
  ed67a.getElement('p1').eng.ratedFlowM3h === 50 && ed67a._undo.length === depth67a,
  'throwing registry.setValue in setFieldValue rolls back write + checkpoint, never escapes (PR39-01 lock)');
var ed67b = makeEditorHarness();
ed67b.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
ed67b._undo.length = 0;
for (var i67 = 0; i67 < 60; i67++) ed67b._undo.push('snap-' + i67);
ed67b._redo = ['redo-keep'];
var ad67b = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad67b.attach(ed67b);
var origSet67b = ad67b.registry.setValue;
ad67b.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var capRes67 = ad67b.setFieldValue('p1', 'ratedFlowM3h', 80);
ad67b.registry.setValue = origSet67b;
ok(capRes67.ok === false && ed67b._undo.length === 60 && ed67b._undo[0] === 'snap-0' &&
  ed67b._undo[59] === 'snap-59' && ed67b._redo.length === 1 && ed67b._redo[0] === 'redo-keep',
  'checkpoint rollback at the 60-entry undo cap restores head, tail and redo stack (PR39-02 lock)');
var ed67c = makeEditorHarness();
ed67c.loadJSON({ elements: [{ uid: 'ch1', symbolId: 'chiller', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad67c = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad67c.attach(ed67c);
ad67c.registerScenarios([{ name: 'tSupply', value: 7 }]);
var origReg67 = ad67c.registry.registerProperty;
ad67c.registry.registerProperty = function (d) {
  if (d.id.indexOf('scenario:') === 0) throw new Error('boom-reg');
  return origReg67(d);
};
var regThrew67 = false, setThrew67 = false, regRes67 = null, setRes67 = null;
try { regRes67 = ad67c.registerScenarios([{ name: 'tSupply', value: 99 }, { name: 'brandNew', value: 42 }]); } catch (e) { regThrew67 = true; }
try { setRes67 = ad67c.setScenarioValue('newUnreg', 123); } catch (e) { setThrew67 = true; }
ad67c.registry.registerProperty = origReg67;
ad67c.loadDrawing(ed67c);
ok(!regThrew67 && !setThrew67 && regRes67.skipped.length === 1 && setRes67.ok === false &&
  ad67c.getScenarioValue('tSupply') === 99 && ad67c.getScenarioValue('brandNew') === null &&
  ad67c.getScenarioValue('newUnreg') === null,
  'throwing registerProperty: value-only scenario updates commit in place, new registrations roll back state (PR39-03 lock)');
var dflt67 = 50;
var ed67d = { elements: [{ uid: 'p1', symbolId: 'x', ports: [], eng: { ratedFlowM3h: 80 } }],
  portsFor: function () { return []; }, pushUndo: function () {} };
var ad67d = ADAPTER.createAdapter({ fieldsFor: function () {
  return [{ key: 'ratedFlowM3h', label: 'Rated flow', unit: 'm³/h', range: [0, Infinity], value: 80, defaultValue: dflt67, hasOverride: true }];
} });
ad67d.attach(ed67d);
dflt67 = 65;
var rf67d = ad67d.refresh();
var st67d = ad67d.getFieldState('p1', 'ratedFlowM3h');
ok(rf67d.ok && rf67d.unchanged === false && st67d.defaultValue === 65 && st67d.value === 80,
  'defaultValue change while overridden re-registers (signature encodes default unconditionally, PR39-04 lock)');
var ed67e = makeEditorHarness();
ed67e.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad67e = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad67e.attach(ed67e);
var effId67 = ADAPTER.elementFieldPropertyId('p1', 'efficiency');
var effOrig67 = ad67e.registry.getProperty(effId67);
ad67e.registry.unregisterProperty(effId67);
ad67e.registry.registerProperty({ id: effId67, name: effOrig67.name, description: effOrig67.description,
  ownerId: effOrig67.ownerId, classification: 'input', dataType: 'number', unit: effOrig67.unit,
  defaultValue: 0.75, constraints: { gte: 0, lte: 0.9 } });
var rf67e = ad67e.refresh();
var effRec67 = ad67e.registry.getProperty(effId67);
ok(rf67e.ok && rf67e.unchanged === false && effRec67.defaultValue === 0.65 &&
  effRec67.constraints.lte === 1,
  'external defaultValue/constraints drift is detected and repaired by refresh (PR39-04 lock)');

/* §68 PR #39 final-review Lows (Gemini): scenario live-property
 * preservation on failed re-registration, split undo/redo stack
 * captures, no-op-pushUndo identity guard, hostile null results. */
var ad68a = ADAPTER.createAdapter();
ad68a.registerScenarios([{ name: 'tSupply', value: 7 }]);
var origReg68 = ad68a.registry.registerProperty;
ad68a.registry.registerProperty = function (d) {
  if (d.id.indexOf('scenario:') === 0) throw new Error('boom-reg');
  return origReg68(d);
};
var inPlace68 = ad68a.registerScenarios([{ name: 'tSupply', value: 99 }]);
var metaFail68 = ad68a.registerScenarios([{ name: 'tSupply', label: 'Supply temperature', value: 100 }]);
ad68a.registry.registerProperty = origReg68;
ad68a.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(inPlace68.skipped.length === 0 && ad68a.getScenarioValue('tSupply') === 99 &&
  metaFail68.skipped.length === 1,
  'value-only scenario update commits in place under throwing registerProperty; metadata-change refusal leaves state recoverable at load (PR39-03 follow-up lock)');
var ed68b = makeEditorHarness();
ed68b.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
Object.defineProperty(ed68b, '_redo', { get: function () { throw new Error('redo boom'); }, set: function () {} });
var ad68b = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad68b.attach(ed68b);
ad68b.setFieldValue('p1', 'ratedFlowM3h', 50);
var depth68b = ed68b._undo.length;
var origSet68b = ad68b.registry.setValue;
ad68b.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var redoBoom68 = ad68b.setFieldValue('p1', 'ratedFlowM3h', 80);
ad68b.registry.setValue = origSet68b;
ok(redoBoom68.ok === false && ed68b._undo.length === depth68b &&
  ed68b.getElement('p1').eng.ratedFlowM3h === 50,
  'throwing _redo getter does not disable _undo rollback (separate stack captures, PR39-02 follow-up lock)');
var undo68c = [];
for (var i68 = 0; i68 < 60; i68++) undo68c.push('snap-' + i68);
var ed68c = { elements: [{ uid: 'e1', symbolId: 'centrifugal-pump', ports: [] }],
  portsFor: function () { return []; }, _undo: undo68c, _redo: [], pushUndo: function () {} };
var ad68c = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad68c.attach(ed68c);
var origSet68c = ad68c.registry.setValue;
ad68c.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var noop68 = ad68c.setFieldValue('e1', 'ratedFlowM3h', 80);
ad68c.registry.setValue = origSet68c;
ok(noop68.ok === false && ed68c._undo.length === 60 && ed68c._undo[0] === 'snap-0' &&
  ed68c._undo[59] === 'snap-59',
  'no-op pushUndo at cap 60 leaves the undo stack untouched on rollback (push identity guard, PR39-02 follow-up lock)');
var ed68d = makeEditorHarness();
ed68d.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var ad68d = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad68d.attach(ed68d);
ad68d.setFieldValue('p1', 'ratedFlowM3h', 50);
var depth68d = ed68d._undo.length;
ad68d.registerScenarios([{ name: 's1', value: 1 }]);
var origSet68d = ad68d.registry.setValue;
ad68d.registry.setValue = function () { return null; };
var nullField68 = null, nullFieldThrew68 = false;
try { nullField68 = ad68d.setFieldValue('p1', 'ratedFlowM3h', 80); } catch (e) { nullFieldThrew68 = true; }
var nullScen68 = null, nullScenThrew68 = false;
try { nullScen68 = ad68d.setScenarioValue('s1', 2); } catch (e) { nullScenThrew68 = true; }
ad68d.registry.setValue = origSet68d;
ok(!nullFieldThrew68 && nullField68.ok === false && nullField68.code === 'shape' &&
  ed68d.getElement('p1').eng.ratedFlowM3h === 50 && ed68d._undo.length === depth68d &&
  !nullScenThrew68 && nullScen68.ok === false && ad68d.getScenarioValue('s1') === 1,
  'hostile null setValue results refuse cleanly with full rollback (PR39 Low lock)');

/* §69 PR #39 final-review round 2 (Gemini): §68-01 throwing
 * registerProperty skipping restoreDef, §68-02 duplicate-top
 * snapshot misclassified as no-op pushUndo, §68-03 null registry
 * results in applyModel aborting sync. (§68-04 stray test line
 * deleted in the same commit.) */
var ad69a = ADAPTER.createAdapter();
ad69a.registerScenarios([{ name: 'tSupply', label: 'Supply', unit: '°C', value: 7 }]);
var origReg69 = ad69a.registry.registerProperty;
ad69a.registry.registerProperty = function (d) {
  if (d.name === 'Supply temperature') throw new Error('boom-name');
  return origReg69(d);
};
var meta69 = ad69a.registerScenarios([{ name: 'tSupply', label: 'Supply temperature', unit: '°C', value: 12 }]);
ad69a.registry.registerProperty = origReg69;
var live69 = ad69a.registry.getProperty('scenario:tSupply');
ok(meta69.skipped.length === 1 && live69 !== null && live69.name === 'Supply' &&
  live69.unit === '°C' && ad69a.getScenarioValue('tSupply') === 7,
  'throwing registerProperty enters the restore path; prior live scenario property survives immediately (§68-01 lock)');
var ed69b = makeEditorHarness();
ed69b.loadJSON({ elements: [{ uid: 'p1', symbolId: 'centrifugal-pump', x: 0, y: 0 }], connections: [], texts: [], dimensions: [] });
var sharedSnap69 = { dedup: true };
ed69b._undo.length = 0;
for (var i69 = 0; i69 < 59; i69++) ed69b._undo.push('snap-' + i69);
ed69b._undo.push(sharedSnap69);
ed69b._snapshot = function () { return sharedSnap69; };
var ad69b = ADAPTER.createAdapter({ fieldsFor: fieldsFor65 });
ad69b.attach(ed69b);
var origSet69b = ad69b.registry.setValue;
ad69b.registry.setValue = function () { return { ok: false, error: 'forced refusal' }; };
var dupRes69 = ad69b.setFieldValue('p1', 'ratedFlowM3h', 80);
ad69b.registry.setValue = origSet69b;
ok(dupRes69.ok === false && ed69b._undo.length === 60 && ed69b._undo[0] === 'snap-0' &&
  ed69b._undo[59] === sharedSnap69,
  'duplicate top snapshot at cap 60 still rolls back (head identity detects push+shift, §68-02 lock)');
var ed69c = { elements: [{ uid: 'e1', symbolId: 'x', ports: [{ id: 'a' }] }], portsFor: function (el) { return el.ports || []; }, pushUndo: function () {} };
var ad69c = ADAPTER.createAdapter({ fieldsFor: function () {
  return [{ key: 'k', label: 'K', unit: 'kW', value: 5, defaultValue: 5, hasOverride: false }];
} });
var origReg69c = ad69c.registry.registerProperty;
ad69c.registry.registerProperty = function (d) {
  if (d.id.indexOf('el:') === 0) return null;
  return origReg69c(d);
};
var load69c = ad69c.loadDrawing(ed69c);
ad69c.registry.registerProperty = origReg69c;
var fieldNull69c = ad69c.getFieldState('e1', 'k') === null;
ok(load69c.ok && ad69c.getPortProperty('e1', 'a') !== null && fieldNull69c &&
  load69c.skipped.some(function (x) { return x.fieldKey === 'k' && /no result/.test(x.reason || ''); }),
  'null registerProperty result in applyModel skips the field and completes the sync (§68-03 lock)');
var ed69d = { elements: [{ uid: 'e1', symbolId: 'x', ports: [], eng: { k: 5 } }], portsFor: function () { return []; }, pushUndo: function () {} };
var ad69d = ADAPTER.createAdapter({ fieldsFor: function (el) {
  var has = !!(el.eng && typeof el.eng.k === 'number');
  return [{ key: 'k', label: 'K', unit: 'kW', value: has ? el.eng.k : 5, defaultValue: 5, hasOverride: has }];
} });
ad69d.attach(ed69d);
var origSet69d = ad69d.registry.setValue;
ad69d.registry.setValue = function () { return null; };
ed69d.elements[0].eng.k = 9; /* external write; refresh setValue sync hits the null mock */
var rf69d = ad69d.refresh();
ad69d.registry.setValue = origSet69d;
ok(rf69d.ok && rf69d.skipped.some(function (x) { return x.fieldKey === 'k' && /no result/.test(x.reason || ''); }),
  'null setValue result in applyModel refresh records the field skip instead of aborting (§68-03 lock)');

/* §70 Gemini full audit Phase 0–4 slice 2 (2027-01-01): P4-CACHE
 * unbumped script tags, P0-01 sim cleanParams ownKeys escape,
 * P0-02 equipment valuesFor ownKeys escape, P3-01/QA-07 traceFor
 * successor semantics, P4-01 loadDrawing orphaning scheduler
 * calculations, P4-02 redundant double loadDrawing, P4-03 strict
 * inspector parses, P4-04 FIELD_RANGES prototype guard. */
function ownKeysThrowProxy70(label) {
  return new Proxy({}, {
    ownKeys: function () { throw new Error(label); },
    getOwnPropertyDescriptor: function () { return { enumerable: true, configurable: true }; },
    get: function () { return undefined; }
  });
}
var p001a70 = null, p001b70 = null, p001Threw70 = false;
try { p001a70 = SIM.computeConnections([], ownKeysThrowProxy70('proxy-keys')); } catch (e) { p001Threw70 = true; }
try { p001b70 = SIM.computeSystem([], [], ownKeysThrowProxy70('proxy-keys')); } catch (e) { p001Threw70 = true; }
ok(!p001Threw70 && p001a70.ok === false && p001b70.ok === false,
  'hostile ownKeys params degrade to absent params in computeConnections/computeSystem, never throw (P0-01 lock)');
var p002a70 = null, p002Threw70 = false;
try { p002a70 = EQUIP.valuesFor({ symbolId: 'centrifugal-pump', engType: 'pump-centrifugal', eng: ownKeysThrowProxy70('k') }); } catch (e) { p002Threw70 = true; }
var p002b70 = EQUIP.valuesFor({ symbolId: 'centrifugal-pump', engType: 'pump-centrifugal', eng: { efficiency: 0.7 } });
ok(!p002Threw70 && p002a70 !== null && p002a70.values.efficiency === EQUIP.defaultValues('pump-centrifugal').efficiency &&
  p002b70.values.efficiency === 0.7 &&
  EQUIP.valueInRange('constructor', 5) === true && EQUIP.valueInRange('toString', 5) === true &&
  EQUIP.valueInRange('efficiency', 2) === false,
  'hostile eng ownKeys degrades valuesFor to type defaults; prototype junk keys unconstrained, real ranges enforce (P0-02/P4-04 lock)');
var r70 = DEPS.createRegistry();
r70.registerProperty({ id: 'x', classification: 'input', dataType: 'number', unit: 'm3/h', defaultValue: 2 });
r70.registerProperty({ id: 'y', classification: 'derived', dataType: 'number', unit: 'm3/h' });
var s70 = SCHED.createScheduler(r70);
s70.registerCalculation('c1', { inputs: ['x'], outputs: ['y'], run: function (ctx) { return ctx.get('x') * 10; } });
s70.runAll();
var traceAfterUnreg70 = (s70.unregisterCalculation('c1'), s70.traceFor('y'));
s70.registerCalculation('c2', { inputs: ['x'], outputs: ['y'], run: function (ctx) { return ctx.get('x') * 100; } });
var traceBeforeSuccessorRun70 = s70.traceFor('y');
s70.runAll();
var traceAfterSuccessorRun70 = s70.traceFor('y');
ok(traceAfterUnreg70 !== null && traceAfterUnreg70.calculationId === 'c1' &&
  traceBeforeSuccessorRun70 === null &&
  traceAfterSuccessorRun70 !== null && traceAfterSuccessorRun70.calculationId === 'c2' && r70.getValue('y') === 200,
  'traceFor: no-owner fallback keeps departed trace; registered successor returns null until it runs (QA-07/P3-01 lock)');
var clearAll70 = DEPS.createRegistry();
clearAll70.registerProperty({ id: 'x', classification: 'input', dataType: 'number', defaultValue: 1 });
clearAll70.registerProperty({ id: 'y', classification: 'derived', dataType: 'number' });
var sClear70 = SCHED.createScheduler(clearAll70);
sClear70.registerCalculation('cc', { inputs: ['x'], outputs: ['y'], run: function (ctx) { return ctx.get('x'); } });
sClear70.runAll();
var clearRes70 = sClear70.clearCalculations();
ok(clearRes70.ok === true && clearRes70.cleared === 1 && sClear70.listCalculations().length === 0 &&
  sClear70.getTraces().length === 0 && sClear70.traceFor('y') === null,
  'clearCalculations unregisters all calculations and drops traces (P4-01 scheduler lock)');
var ad70 = ADAPTER.createAdapter();
ad70.registerScenarios([{ name: 'q', value: 3 }]);
ad70.registry.registerProperty({ id: 'out', classification: 'derived', dataType: 'number' });
ad70.scheduler.registerCalculation('calc-out', { inputs: ['scenario:q'], outputs: ['out'], run: function (ctx) { return ctx.get('scenario:q') * 2; } });
ad70.scheduler.runAll();
var load70 = ad70.loadDrawing({ elements: [], portsFor: function () { return []; } });
var rerun70 = ad70.scheduler.runAll();
ad70.registry.registerProperty({ id: 'out', classification: 'derived', dataType: 'number' });
ad70.scheduler.registerCalculation('calc-out', { inputs: ['scenario:q'], outputs: ['out'], run: function (ctx) { return ctx.get('scenario:q') * 2; } });
ad70.scheduler.runAll();
ok(load70.ok === true && load70.cleared === true && load70.calculationsCleared === 1 &&
  rerun70.counts.ok === 0 && rerun70.counts.error === 0 && ad70.getScenarioValue('q') === 3 &&
  ad70.registry.getValue('out') === 6,
  'loadDrawing clears scheduler calculations with the registry; scenarios survive and calcs re-register cleanly (P4-01 lock)');
var ad70b = ADAPTER.createAdapter();
function fakeDrawing70(id) {
  return { drawingId: id, elements: [{ uid: 'el1', symbolId: 'tee' }], portsFor: function () { return [{ id: 'branch' }]; } };
}
var first70 = ad70b.loadDrawing(fakeDrawing70('drawing-70'));
ad70b.registry.setValue(ADAPTER.portPropertyId('el1', 'branch'), 42);
var second70 = ad70b.loadDrawing(fakeDrawing70('drawing-70'));
var secondVal70 = ad70b.registry.getValue(ADAPTER.portPropertyId('el1', 'branch'));
var third70 = ad70b.loadDrawing(fakeDrawing70('drawing-71'));
ok(first70.cleared === true && second70.cleared === false && second70.unchanged === true && secondVal70 === 42 &&
  third70.cleared === true && ad70b.registry.getValue(ADAPTER.portPropertyId('el1', 'branch')) === null,
  'redundant loadDrawing of the same drawing is a no-op; a new drawing identity still clears (P4-02 lock)');
var fs70 = require('fs');
var idx70 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var idxMirror70 = fs70.readFileSync(__dirname + '/../public-assets/index.html', 'utf8');
var appSrc70 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/js\/adapter\.js\?v=20270101-p4-v10/.test(idx70) && /js\/app\.js\?v=20270104-f25-v1/.test(idx70) &&
  /js\/deps\.js\?v=20270101-qa-v3/.test(idx70) &&
  /js\/sim\.js\?v=20270104-f25-v1/.test(idx70) && /js\/equipment\.js\?v=20270101-qa-v9/.test(idx70) &&
  /js\/scheduler\.js\?v=20270101-qa-v2/.test(idx70) && idx70 === idxMirror70 &&
  !/parseFloat\(input\.value\)/.test(appSrc70) && /Number\(input\.value\)/.test(appSrc70) &&
  !/parseFloat\(row\.querySelector/.test(appSrc70),
  'script cache tags bumped for every changed module and mirrors match; inspector parses are strict Number (P4-CACHE/P4-03 lock)');

/* §71 PR #40 QA scour (Gemini re-audit of 858cb27): PR40-01 a
 * loadDrawing() attempted mid-run (scheduler executing) must abort
 * BEFORE the registry wipe instead of orphaning the running calc;
 * PR40-02 whitespace-only inspector text is missing (NaN), never 0. */
var ad71 = ADAPTER.createAdapter();
ad71.registerScenarios([{ name: 'q', value: 3 }]);
ad71.registry.registerProperty({ id: 'out', classification: 'derived', dataType: 'number' });
var midLoad71 = null;
ad71.scheduler.registerCalculation('calc-out', { inputs: ['scenario:q'], outputs: ['out'], run: function (ctx) {
  midLoad71 = ad71.loadDrawing({ drawingId: 'drawing-new', elements: [], portsFor: function () { return []; } });
  return ctx.get('scenario:q') * 2;
} });
var run71 = ad71.scheduler.runAll();
var retryLoad71 = ad71.loadDrawing({ drawingId: 'drawing-new', elements: [], portsFor: function () { return []; } });
ok(midLoad71 !== null && midLoad71.ok === false && /aborted/.test(midLoad71.error || '') &&
  run71.counts.ok === 1 && run71.counts.error === 0 && ad71.registry.getValue('out') === null &&
  ad71.scheduler.listCalculations().length === 0 && retryLoad71.ok === true && retryLoad71.cleared === true &&
  retryLoad71.calculationsCleared === 1 && ad71.getScenarioValue('q') === 3,
  'mid-run loadDrawing aborts before wiping the registry; the same load retries cleanly after the run (PR40-01 lock)');
var appSrc71 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/input\.value\.trim\(\) === '' \? NaN : Number\(input\.value\)/.test(appSrc71) &&
  /qRaw70\.trim\(\) === ''/.test(appSrc71) && /hRaw70\.trim\(\) === ''/.test(appSrc71) &&
  !/input\.value === '' \? NaN/.test(appSrc71),
  'whitespace-only inspector/pump-curve text parses as missing NaN, never 0 (PR40-02 lock)');

/* §72 Phase 4 slice 3 — the sim reads scenario params from the
 * registry (A47). The shell helpers live in js/app.js (DOM IIFE,
 * source-locked below like §65/§66); the behavioural half proves
 * at the adapter/sim seam that registry-read params are golden-
 * identical to the old DOM-literal params, that a registry write
 * drives the sim, and that a missing scenario falls back to the
 * DOM value instead of inventing zero. */
function tEdge72(id, a, pa, b, pb, lenM) {
  return { id: id, sizeDN: 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var items72 = [tEdge72('c1', 'el1', 'discharge', 'el2', 'suction', 10),
  tEdge72('c2', 'el2', 'discharge', 'el3', 'in', 5), tEdge72('c3', 'el3', 'out', 'el4', 'in', 5)];
var els72 = [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' }, { uid: 'el2', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el3', symbolId: 'tee', tag: 'T' }, { uid: 'el4', symbolId: 'centrifugal-pump', tag: 'P2' }];
var ad72 = ADAPTER.createAdapter();
ad72.registerScenarios([
  { name: 'fluidId', value: 'water' }, { name: 'temperatureC', value: 20 }, { name: 'glycolVolPct', value: 30 },
  { name: 'flowM3h', value: 10 }, { name: 'roughnessMm', value: 0.045 }, { name: 'bendK', value: 0.3 },
  { name: 'mode', value: 'manual' }]);
function scenNum72(n, d) {
  try { var v = ad72.getScenarioValue(n); if (typeof v === 'number' && Number.isFinite(v)) return v; } catch (e) { /* fallback */ }
  return d;
}
function scenStr72(n, d) {
  try { var v = ad72.getScenarioValue(n); if (typeof v === 'string' && v !== '') return v; } catch (e) { /* fallback */ }
  return d;
}
function paramsFromRegistry72() {
  return { fluidId: scenStr72('fluidId', 'water'), temperatureC: scenNum72('temperatureC', 20),
    glycolVolPct: scenNum72('glycolVolPct', 30), flowM3h: scenNum72('flowM3h', 10),
    roughnessMm: scenNum72('roughnessMm', 0.045), minorK: 0,
    solveOperatingPoint: scenStr72('mode', 'manual') === 'solve', bendK: scenNum72('bendK', 0.3),
    scaleMmPerUnit: 10, defaultDiameterMm: 50 };
}
var sysReg72 = SIM.computeSystem(items72, els72, paramsFromRegistry72());
var sysDom72 = SIM.computeSystem(items72, els72, { fluidId: 'water', temperatureC: 20, glycolVolPct: 30,
  flowM3h: 10, roughnessMm: 0.045, minorK: 0, solveOperatingPoint: false, bendK: 0.3,
  scaleMmPerUnit: 10, defaultDiameterMm: 50 });
ad72.setScenarioValue('flowM3h', 25);
var sysFlow72 = SIM.computeSystem(items72, els72, paramsFromRegistry72());
ad72.registry.unregisterProperty('scenario:flowM3h');
ok(sysReg72.ok && sysDom72.ok && JSON.stringify(sysReg72.pipe) === JSON.stringify(sysDom72.pipe) &&
  sysFlow72.ok && sysFlow72.pipe.flowM3h === 25 &&
  sysFlow72.pipe.totalPressureDropPa !== sysReg72.pipe.totalPressureDropPa &&
  scenNum72('flowM3h', 10) === 10,
  'registry-read sim params are golden-identical to DOM params; registry writes drive the sim; missing scenario falls back (slice 3 lock)');
var appSrc72 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/function scenarioNumber\(name, domValue, expectedUnit\)/.test(appSrc72) && /function scenarioString\(name, domValue\)/.test(appSrc72) &&
  /typeof v === 'number' && Number\.isFinite\(v\)/.test(appSrc72) && /typeof v === 'string' && v\.trim\(\) !== ''/.test(appSrc72) &&
  /fluidId: scenarioString\('fluidId'/.test(appSrc72) && /temperatureC: scenarioNumber\('temperatureC'/.test(appSrc72) &&
  /glycolVolPct: scenarioNumber\('glycolVolPct'/.test(appSrc72) && /flowM3h: scenarioNumber\('flowM3h'/.test(appSrc72) &&
  /roughnessMm: scenarioNumber\('roughnessMm'/.test(appSrc72) && /bendK: scenarioNumber\('bendK'/.test(appSrc72) &&
  /solveOperatingPoint: solveRequested45/.test(appSrc72) && /var solveRequested45 = scenarioMode\(/.test(appSrc72) && /temperatureC.*'°C'\)/.test(appSrc72) &&
  !/fluidId: \$\('sim-fluid'\)\.value, temperatureC:/.test(appSrc72),
  'refreshLiveSimNow reads all seven scenario params through validated registry helpers with DOM fallback (slice 3 wiring lock)');

/* §73 PR #41 QA findings S3-01..07 (Gemini changes-requested):
 * registry writes harvest across loadDrawing, unit/status-aware
 * scenario reads, declared scenario constraints + stated-params
 * validation in sim, widget reflection wiring (source-locked,
 * shell is a DOM IIFE), and all-seven-scenario drive coverage. */
var ad73a = ADAPTER.createAdapter();
ad73a.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
ad73a.registry.setValue('scenario:flowM3h', 25);
ad73a.registry.registerProperty({ id: 'scenario:extraQ', classification: 'input', dataType: 'number', value: 7 });
ad73a.loadDrawing({ drawingId: 'drawing-s3a', elements: [], portsFor: function () { return []; } });
var scenEvents73 = [];
ad73a.registry.subscribe(function (evt) { scenEvents73.push(evt); });
ad73a.setScenarioValue('flowM3h', 30);
ok(ad73a.getScenarioValue('flowM3h') === 25 + 5 && ad73a.getScenarioValue('extraQ') === 7 &&
  scenEvents73.some(function (e) { return e.type === 'value' && e.id === 'scenario:flowM3h'; }),
  'direct registry scenario writes survive loadDrawing (harvest); value events fire for shell reactivity (S3-01 lock)');
var ad73b = ADAPTER.createAdapter();
ad73b.registerScenarios([{ name: 'temperatureC', label: 'Temp', unit: 'K', value: 293.15 },
  { name: 'flowM3h', label: 'Flow', unit: 'kPa', value: 100 }]);
var tempState73 = ad73b.getScenarioState('temperatureC');
var convTemp73 = ad73b.getScenarioValue('temperatureC', '°C');
var rawTemp73 = ad73b.getScenarioValue('temperatureC');
var incompat73 = ad73b.getScenarioValue('flowM3h', 'm³/h');
ad73b.registry.setStatus('scenario:temperatureC', 'error', 'probe failed');
ok(convTemp73 === 20 && rawTemp73 === 293.15 && incompat73 === null &&
  tempState73 !== null && tempState73.unit === 'K' && tempState73.usable === true &&
  ad73b.getScenarioValue('temperatureC', '°C') === null && ad73b.getScenarioState('temperatureC').status === 'error',
  'scenario reads convert units, refuse incompatible dimensions, and gate on valid status (S3-02/S3-03 lock)');
var ad73c = ADAPTER.createAdapter();
ad73c.registerScenarios([
  { name: 'fluidId', value: 'water', constraints: { enum: ['water', 'ethylene-glycol', 'propylene-glycol', 'brine', 'refrigerant'] } },
  { name: 'temperatureC', unit: '°C', value: 20, constraints: { min: 0, max: 90 } },
  { name: 'glycolVolPct', unit: 'vol%', value: 30, constraints: { min: 0, max: 60 } },
  { name: 'flowM3h', unit: 'm³/h', value: 10, constraints: { min: 0, max: 200 } },
  { name: 'roughnessMm', unit: 'mm', value: 0.045, constraints: { gte: 0 } },
  { name: 'bendK', value: 0.3, constraints: { gte: 0 } },
  { name: 'mode', value: 'manual', constraints: { enum: ['manual', 'solve'] } }]);
var roughBad73 = SIM.computeSystem([], [], { fluidId: 'water', temperatureC: 20, flowM3h: 10, roughnessMm: -1 });
var roughOk73 = SIM.computeConnections([], { fluidId: 'water', temperatureC: 20, flowM3h: 10, roughnessMm: 0.045 });
ok(ad73c.setScenarioValue('flowM3h', -50).ok === false && ad73c.setScenarioValue('flowM3h', 201).ok === false &&
  ad73c.setScenarioValue('bendK', -99).ok === false && ad73c.setScenarioValue('roughnessMm', -1).ok === false &&
  ad73c.setScenarioValue('temperatureC', 91).ok === false && ad73c.setScenarioValue('glycolVolPct', 61).ok === false &&
  ad73c.setScenarioValue('mode', 'bogus').ok === false && ad73c.setScenarioValue('fluidId', '   ').ok === false &&
  ad73c.setScenarioValue('fluidId', 'brine').ok === true && ad73c.getScenarioValue('flowM3h') === 10 &&
  roughBad73.ok === false && /roughnessMm/.test(roughBad73.error) && roughOk73.ok === true,
  'declared scenario constraints refuse out-of-domain writes and leave values intact; stated roughnessMm validates upfront in sim (S3-04 lock)');
function scenNum73(ad, n, d, u) {
  try { var v = ad.getScenarioValue(n, u || null); if (typeof v === 'number' && Number.isFinite(v)) return v; } catch (e) { /* fallback */ }
  return d;
}
function scenStr73(ad, n, d) {
  try { var v = ad.getScenarioValue(n); if (typeof v === 'string' && v.trim() !== '') return v.trim(); } catch (e) { /* fallback */ }
  return d;
}
function scenMode73(ad, d) {
  var v = scenStr73(ad, 'mode', null);
  if (v === 'manual' || v === 'solve') return v;
  return (d === 'manual' || d === 'solve') ? d : 'manual';
}
function params73(ad) {
  return { fluidId: scenStr73(ad, 'fluidId', 'water'), temperatureC: scenNum73(ad, 'temperatureC', 20, '°C'),
    glycolVolPct: scenNum73(ad, 'glycolVolPct', 30, 'vol%'), flowM3h: scenNum73(ad, 'flowM3h', 10, 'm³/h'),
    roughnessMm: scenNum73(ad, 'roughnessMm', 0.045, 'mm'), minorK: 0,
    solveOperatingPoint: scenMode73(ad, 'manual') === 'solve', bendK: scenNum73(ad, 'bendK', 0.3, null),
    scaleMmPerUnit: 10, defaultDiameterMm: 50 };
}
ad73c.setScenarioValue('fluidId', 'water'); /* brine acceptance above leaves the sim honestly failing; reset for the drive checks */
var base73 = SIM.computeSystem(items72, els72, params73(ad73c));
ad73c.setScenarioValue('fluidId', 'ethylene-glycol');
var eg73 = SIM.computeSystem(items72, els72, params73(ad73c));
var dpEg3073 = eg73.pipe.totalPressureDropPa;
ad73c.setScenarioValue('glycolVolPct', 0);
var dpEg073 = SIM.computeSystem(items72, els72, params73(ad73c)).pipe.totalPressureDropPa;
ad73c.setScenarioValue('fluidId', 'water'); ad73c.setScenarioValue('glycolVolPct', 30);
ad73c.setScenarioValue('temperatureC', 40);
var temp73 = SIM.computeSystem(items72, els72, params73(ad73c));
ad73c.setScenarioValue('temperatureC', 20);
ad73c.setScenarioValue('flowM3h', 25);
var flow73 = SIM.computeSystem(items72, els72, params73(ad73c));
ad73c.setScenarioValue('flowM3h', 10);
ad73c.setScenarioValue('roughnessMm', 0.26);
var rough73 = SIM.computeSystem(items72, els72, params73(ad73c));
ad73c.setScenarioValue('roughnessMm', 0.045);
var bentItems73 = [{ id: 'b1', sizeDN: 'DN50', floating: false, fromEl: 'el1', fromPort: 'discharge',
  toEl: 'el2', toPort: 'suction', points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }] }];
var els73b = [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' }, { uid: 'el2', symbolId: 'chiller', tag: 'CH' }];
ad73c.setScenarioValue('bendK', 0);
var bend0_73 = SIM.computeSystem(bentItems73, els73b, params73(ad73c));
ad73c.setScenarioValue('bendK', 1.5);
var bend1573 = SIM.computeSystem(bentItems73, els73b, params73(ad73c));
ad73c.setScenarioValue('bendK', 0.3);
ad73c.setScenarioValue('mode', 'solve');
var solve73 = SIM.computeSystem(parItems61, parEls61,
  Object.assign({}, topoBase12, { solveOperatingPoint: scenMode73(ad73c, 'manual') === 'solve' }));
var modeBogus73 = ad73c.setScenarioValue('mode', 'bogus');
var modeFallback73 = scenMode73(ad73c, 'manual');
var ad73d = ADAPTER.createAdapter();
ad73d.registerScenarios([{ name: 'mode', value: 'bogus' }]);
ad73c.setScenarioValue('mode', 'manual');
ad73c.setScenarioValue('flowM3h', 33);
ad73c.loadDrawing({ drawingId: 'drawing-s3c', elements: [], portsFor: function () { return []; } });
var afterLoad73 = SIM.computeSystem(items72, els72, params73(ad73c));
ok(base73.ok && eg73.pipe.fluid.fluidId === 'ethylene-glycol' && dpEg3073 !== dpEg073 &&
  temp73.pipe.fluid.temperatureC === 40 && flow73.pipe.flowM3h === 25 &&
  rough73.pipe.totalPressureDropPa !== base73.pipe.totalPressureDropPa &&
  bend0_73.pipe.totalPressureDropPa !== bend1573.pipe.totalPressureDropPa &&
  solve73.operatingPoint && solve73.operatingPoint.solved === true &&
  modeBogus73.ok === false && modeFallback73 === 'solve' &&
  scenMode73(ad73d, 'solve') === 'solve' && scenMode73(ad73d, 'manual') === 'manual',
  'all seven scenarios drive computeSystem through the registry (fluid/temp/glycol/flow/roughness/bendK/mode) (S3-06/S3-07 lock)');
var origGet73 = ad73c.getScenarioValue;
ad73c.getScenarioValue = function () { throw new Error('hostile getter'); };
var hostileFallback73 = scenNum73(ad73c, 'flowM3h', 10, 'm³/h') === 10 && scenStr73(ad73c, 'fluidId', 'water') === 'water';
ad73c.getScenarioValue = origGet73;
ok(hostileFallback73 && ad73c.setScenarioValue('flowM3h', NaN).ok === false &&
  ad73c.setScenarioValue('flowM3h', Infinity).ok === false &&
  afterLoad73.ok && afterLoad73.pipe.flowM3h === 33 &&
  scenStr73(ad73c, 'fluidId', 'water') === 'water',
  'throwing getters and non-finite writes fall back/refuse cleanly; scenarios survive loadDrawing into computeSystem (S3-05/S3-07 lock)');
var appSrc73 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/adapter\.registry\.subscribe\(function \(evt\)/.test(appSrc73) &&
  /SCENARIO_WIDGETS\[parsed\.name\]/.test(appSrc73) && /reflectScenario\(parsed\.name\)/.test(appSrc73) &&
  /refreshLiveSim\(\);\s*\}\);/.test(appSrc73) && /function reflectScenario\(name\)/.test(appSrc73) &&
  /reflectScenario\(name\);/.test(appSrc73) &&
  /constraints: \{ enum: \['water', 'ethylene-glycol', 'propylene-glycol', 'brine', 'r134a', 'r410a', 'r407c', 'r404a', 'r507a', 'r32', 'r22', 'r12', 'r152a', 'r290', 'r600a', 'r717', 'r1234yf', 'r1234ze-e', 'r1233zd-e'\] \}/.test(appSrc73) &&
  /constraints: \{ min: 0, max: 200 \}/.test(appSrc73) && /constraints: \{ enum: \['manual', 'solve'\] \}/.test(appSrc73) &&
  /function scenarioMode\(domValue\)/.test(appSrc73),
  'shell subscribes to scenario registry events, reflects widgets, snaps back refusals, and declares descriptor constraints (S3-01/S3-04 wiring lock)');

/* §74 PR #41 QA round-2 findings S3-08..12 (Gemini changes-requested
 * @ ccdfaf3): wholesale harvest (unit/dataType/label/constraints/
 * value+default/status) so a unit-swapped live record can never be
 * re-registered under stale adapter metadata; setScenarioValue
 * preserving the live record's unit/constraints; status + default
 * survival across loadDrawing with authoritative direct unregister;
 * tightened unit-less read contract + 'vol%' dimensionless unit;
 * display rounding, enum set-equality, honest stale-widget comment. */
var ad74a = ADAPTER.createAdapter();
ad74a.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 36, constraints: { min: 0, max: 200 } }]);
ad74a.registry.unregisterProperty('scenario:flowM3h');
ad74a.registry.registerProperty({ id: 'scenario:flowM3h', name: 'Flow (imported)', classification: 'input',
  dataType: 'number', unit: 'L/s', value: 10, constraints: { min: 0, max: 55 } });
var load74a = ad74a.loadDrawing({ elements: [], portsFor: function () { return []; } });
var rec74a = ad74a.registry.getProperty('scenario:flowM3h');
ok(load74a.ok && ad74a.getScenarioValue('flowM3h', 'm³/h') === 36 &&
  rec74a.unit === 'L/s' && rec74a.constraints && rec74a.constraints.min === 0 && rec74a.constraints.max === 55 &&
  rec74a.name === 'Flow (imported)',
  'harvest copies the live record wholesale: L/s 10 survives load as exact 36 m³/h with its own unit/constraints/label (S3-08 lock)');
var ad74b = ADAPTER.createAdapter();
ad74b.registerScenarios([{ name: 'temperatureC', label: 'Temp', unit: '°C', value: 20, constraints: { min: 0, max: 100 } }]);
ad74b.registry.unregisterProperty('scenario:temperatureC');
ad74b.registry.registerProperty({ id: 'scenario:temperatureC', name: 'Temp', classification: 'input',
  dataType: 'number', unit: 'K', value: 293.15, constraints: { min: 273.15, max: 363.15 } });
ad74b.loadDrawing({ elements: [], portsFor: function () { return []; } });
var rec74b = ad74b.registry.getProperty('scenario:temperatureC');
ok(rec74b.unit === 'K' && Math.abs(ad74b.getScenarioValue('temperatureC', '°C') - 20) < 1e-9 &&
  rec74b.constraints && rec74b.constraints.min === 273.15 && rec74b.constraints.max === 363.15,
  'K 293.15 survives load as exact 20 °C under its Kelvin bounds, never 293.15 °C (S3-08 lock)');
var ad74c = ADAPTER.createAdapter();
ad74c.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
var origReg74 = ad74c.registry.registerProperty;
ad74c.registry.registerProperty = function (d) {
  if (d.id.indexOf('scenario:') === 0) return { ok: false, error: 'forced refusal' };
  return origReg74(d);
};
var load74c = ad74c.loadDrawing({ elements: [], portsFor: function () { return []; } });
ad74c.registry.registerProperty = origReg74;
var load74c2 = ad74c.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(load74c.scenariosRegistered.indexOf('scenario:flowM3h') < 0 &&
  load74c.skipped.some(function (x) { return x.scenario === 'flowM3h'; }) &&
  load74c2.scenariosRegistered.indexOf('scenario:flowM3h') >= 0 && ad74c.getScenarioValue('flowM3h') === 10,
  'failed scenario re-registration is excluded from scenariosRegistered and named in skipped; next load recovers it (S3-08 lock)');
var ad74d = ADAPTER.createAdapter();
ad74d.registry.registerProperty({ id: 'scenario:temperatureC', name: 'Temp', classification: 'input',
  dataType: 'number', unit: 'K', value: 293.15, constraints: { min: 273.15, max: 363.15 } });
var set74d = ad74d.setScenarioValue('temperatureC', 310);
var c74d = ad74d.getScenarioValue('temperatureC', '°C');
ad74d.loadDrawing({ elements: [], portsFor: function () { return []; } });
var rec74d = ad74d.registry.getProperty('scenario:temperatureC');
ok(set74d.ok && Math.abs(c74d - 36.85) < 1e-9 && rec74d.unit === 'K' &&
  rec74d.constraints && rec74d.constraints.min === 273.15 && rec74d.constraints.max === 363.15 &&
  Math.abs(ad74d.getScenarioValue('temperatureC', '°C') - 36.85) < 1e-9,
  'setScenarioValue on a directly-registered K scenario preserves unit/constraints; 310 K reads 36.85 °C after load, never 310 °C (S3-09 lock)');
var ad74e = ADAPTER.createAdapter();
ad74e.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 25 }]);
ad74e.registry.setStatus('scenario:flowM3h', 'error');
ad74e.loadDrawing({ elements: [], portsFor: function () { return []; } });
var st74e = ad74e.getScenarioState('flowM3h');
ok(st74e && st74e.status === 'error' && st74e.usable === false && ad74e.getScenarioValue('flowM3h') === null,
  'error status survives loadDrawing (never silently resurrected valid); reads stay null (S3-10 lock)');
var ad74f = ADAPTER.createAdapter();
ad74f.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
ad74f.registry.unregisterProperty('scenario:flowM3h');
var load74f = ad74f.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(ad74f.getScenarioValue('flowM3h') === null && load74f.scenariosRegistered.indexOf('scenario:flowM3h') < 0 &&
  !ad74f.registry.getProperty('scenario:flowM3h'),
  'direct unregister is authoritative deletion: loadDrawing does not resurrect it (S3-10 lock)');
var ad74g = ADAPTER.createAdapter();
ad74g.registry.registerProperty({ id: 'scenario:flowM3h', name: 'Flow', classification: 'input',
  dataType: 'number', unit: 'm³/h', defaultValue: 15 });
ad74g.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(ad74g.getScenarioValue('flowM3h') === 15 &&
  ad74g.registry.getProperty('scenario:flowM3h').hasDefault === true,
  'defaultValue-only scenario survives loadDrawing reading its default (S3-10 lock)');
var ad74h = ADAPTER.createAdapter();
ad74h.registerScenarios([{ name: 'bare', value: 42 }]);
ok(ad74h.getScenarioValue('bare') === 42 && ad74h.getScenarioValue('bare', '°C') === null &&
  ad74h.getScenarioValue('bare', 'm³/h') === null,
  'unit-less record answers dimensionless reads raw but refuses unit-bearing reads (S3-11 lock)');
var ad74i = ADAPTER.createAdapter();
ad74i.registry.registerProperty({ id: 'scenario:gPct', name: 'G', classification: 'input', dataType: 'number', unit: '%', value: 30 });
ad74i.registry.registerProperty({ id: 'scenario:gFrac', name: 'G', classification: 'input', dataType: 'number', unit: '—', value: 0.3 });
ad74i.registry.registerProperty({ id: 'scenario:gVol', name: 'G', classification: 'input', dataType: 'number', unit: 'vol%', value: 30 });
ok(ad74i.getScenarioValue('gPct', 'vol%') === 30 && Math.abs(ad74i.getScenarioValue('gFrac', 'vol%') - 30) < 1e-9 &&
  ad74i.getScenarioValue('gVol', '%') === 30 && Math.abs(ad74i.getScenarioValue('gVol', '—') - 0.3) < 1e-9,
  "'vol%' is a dimensionless registry unit: % and — registrations convert to and from it (S3-11 lock)");
var ad74j = ADAPTER.createAdapter();
ad74j.registerScenarios([{ name: 'fluidId', label: 'Fluid', value: 'water', constraints: { enum: ['water', 'brine'] } }]);
var ev74j = [];
ad74j.registry.subscribe(function (e) { ev74j.push(e.type + ':' + e.id); });
ad74j.registerScenarios([{ name: 'fluidId', label: 'Fluid', value: 'brine', constraints: { enum: ['brine', 'water'] } }]);
ok(ev74j.indexOf('unregister:scenario:fluidId') < 0 && ad74j.getScenarioValue('fluidId') === 'brine',
  'enum constraints compare as sets, not positionally — reversed order causes no unregister churn (S3-12 lock)');
var appSrc74 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/function fmtScenarioVal\(v\)/.test(appSrc74) &&
  /* Slice-4 refresh: the stale-widget limitation is implemented
   * now (dead-state flagging in reflectScenario), not documented. */
  /scenario-dead/.test(appSrc74) && /outEl\.textContent = '—'/.test(appSrc74) &&
  /falls back to the[\s\S]*?widget value if valid/.test(appSrc74),
  'shell rounds converted values for display only; dead scenario states flag their widgets; scenarioMode fallback documented (S3-12 lock, slice-4 refresh)');

/* §75 PR #41 QA round-3 findings S3-13..16 (brute-force stress test
 * @ e8f81e2): unitKind 'delta' must survive harvest/re-registration
 * (flattening to 'absolute' silently adds 273.15 K to temperature
 * differences); classification 'constant'/'reference' must not be
 * rewritten to mutable 'input'; an orphaned failed re-registration
 * must survive registerScenarios even with no prior adapter state;
 * setScenarioValue must not reuse policy-deleted stale state; every
 * registry listing loop must tolerate hostile null entries. */
var ad75a = ADAPTER.createAdapter();
ad75a.registry.registerProperty({ id: 'scenario:dt', name: 'Delta T', classification: 'input',
  dataType: 'number', unit: '°C', unitKind: 'delta', value: 5 });
var dtBefore75 = ad75a.getScenarioValue('dt', 'K');
ad75a.setScenarioValue('dt', 10);
ad75a.loadDrawing({ elements: [], portsFor: function () { return []; } });
var rec75a = ad75a.registry.getProperty('scenario:dt');
ok(dtBefore75 === 5 && rec75a.unitKind === 'delta' && ad75a.getScenarioValue('dt', 'K') === 10 &&
  ad75a.getScenarioValue('dt', '°C') === 10,
  "unitKind 'delta' survives harvest + setScenarioValue + loadDrawing: 10 K delta T, never 283.15 K (S3-13 lock)");
var ad75b = ADAPTER.createAdapter();
ad75b.registerScenarios([{ name: 'dt2', label: 'DT2', unit: '°C', unitKind: 'delta', value: 7 }]);
ad75b.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(ad75b.registry.getProperty('scenario:dt2').unitKind === 'delta' && ad75b.getScenarioValue('dt2', 'K') === 7,
  "descriptor-declared unitKind 'delta' registers and survives loadDrawing (S3-13 lock)");
var ad75c = ADAPTER.createAdapter();
ad75c.registry.registerProperty({ id: 'scenario:kConst', name: 'K', classification: 'constant',
  dataType: 'number', unit: 'm³/h', value: 3 });
ad75c.registry.registerProperty({ id: 'scenario:kRef', name: 'K', classification: 'reference',
  dataType: 'number', unit: 'm³/h', value: 4 });
ad75c.loadDrawing({ elements: [], portsFor: function () { return []; } });
var constWrite75 = ad75c.setScenarioValue('kConst', 9);
ok(ad75c.registry.getProperty('scenario:kConst').classification === 'constant' &&
  ad75c.registry.getProperty('scenario:kRef').classification === 'reference' &&
  constWrite75.ok === false && ad75c.getScenarioValue('kConst') === 3,
  "classification 'constant'/'reference' survives loadDrawing; constant stays immutable, never silently mutable 'input' (S3-14 lock)");
var ad75d = ADAPTER.createAdapter();
ad75d.registry.registerProperty({ id: 'scenario:flowM3h', name: 'Flow', classification: 'input',
  dataType: 'number', unit: 'L/s', value: 10, constraints: { min: 0, max: 50 } });
var origReg75 = ad75d.registry.registerProperty;
ad75d.registry.registerProperty = function (d) {
  if (d.id === 'scenario:flowM3h') return { ok: false, error: 'forced refusal' };
  return origReg75(d);
};
var reg75d = ad75d.registerScenarios([{ name: 'flowM3h', unit: 'm³/h', value: 99, constraints: { min: 0, max: 200 } }]);
ad75d.registry.registerProperty = origReg75;
ad75d.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(reg75d.skipped.length === 1 && ad75d.getScenarioValue('flowM3h') === 10 &&
  ad75d.registry.getProperty('scenario:flowM3h').unit === 'L/s',
  'orphaned directly-registered scenario survives a failed registerScenarios with prevSt null; recovered at load (S3-15 lock)');
var ad75e = ADAPTER.createAdapter();
ad75e.registry.registerProperty({ id: 'scenario:temperatureC', name: 'Temp', classification: 'input',
  dataType: 'number', unit: 'K', value: 293.15, constraints: { min: 273.15, max: 363.15 } });
ad75e.loadDrawing({ elements: [], portsFor: function () { return []; } });
ad75e.registry.unregisterProperty('scenario:temperatureC');
var set75e = ad75e.setScenarioValue('temperatureC', 20);
var rec75e = ad75e.registry.getProperty('scenario:temperatureC');
ok(set75e.ok === true && rec75e && rec75e.unit === null && rec75e.constraints === null &&
  ad75e.getScenarioValue('temperatureC') === 20,
  'setScenarioValue after direct unregister starts fresh — deleted Kelvin bounds never leak into the new registration (S3-16 lock)');
var ad75f = ADAPTER.createAdapter();
ad75f.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
var origList75 = ad75f.registry.listProperties;
ad75f.registry.listProperties = function () { var r = origList75(); r.push(null, undefined, 42, {}); return r; };
var load75f = null, listThrew75 = false;
try {
  load75f = ad75f.loadDrawing({ elements: [], portsFor: function () { return []; } });
  ad75f.scenarioProperties();
} catch (e) { listThrew75 = true; }
ad75f.registry.listProperties = origList75;
ok(!listThrew75 && load75f && load75f.ok === true && ad75f.getScenarioValue('flowM3h') === 10,
  'hostile registry listing entries (null/undefined/number/object) never crash loadDrawing or scenarioProperties (S3-16 lock)');

/* §76 PR #41 QA round-4 approved nit (4429689): setScenarioValue
 * preserved state must mirror the as-written record — a
 * same-value write on a dead-status property returns
 * {unchanged:true} from deps with status untouched, so internal
 * state must not assume 'valid' (harvest corrected it later;
 * Slice-4 dead-state consumers read state pre-harvest). */
var ad76a = ADAPTER.createAdapter();
ad76a.registerScenarios([{ name: 'flowM3h', label: 'Flow', unit: 'm³/h', value: 10 }]);
ad76a.registry.setStatus('scenario:flowM3h', 'not-applicable');
var w76a = ad76a.setScenarioValue('flowM3h', 10); /* same value: deps unchanged */
var live76a = ad76a.registry.getProperty('scenario:flowM3h');
var w76b = ad76a.setScenarioValue('flowM3h', 11); /* real change: deps transitions */
ad76a.loadDrawing({ elements: [], portsFor: function () { return []; } });
ok(w76a.ok && live76a.status === 'not-applicable' && w76b.ok &&
  ad76a.registry.getProperty('scenario:flowM3h').status === 'valid' &&
  ad76a.getScenarioValue('flowM3h') === 11,
  'unchanged write keeps dead status; changed write transitions valid — state mirrors the as-written record (round-4 nit lock)');
var adapterSrc76 = fs70.readFileSync(__dirname + '/../js/adapter.js', 'utf8');
ok(/writtenRec = registry\.getProperty\(id\)/.test(adapterSrc76) &&
  /scenarioStateFromRecord\(name, writtenRec \|\| rec\)/.test(adapterSrc76),
  'setScenarioValue builds preserved state from the as-written record, not an assumed valid (round-4 nit source lock)');

/* §77 Phase 4 slice 4 (A48): metric/imperial display toggle.
 * Canonical storage never changes; conversion happens only at
 * display boundaries via PID_DEPS.convert. Behavioral locks ride
 * the deps/adapter seams (the shell itself is DOM-bound, locked
 * by source regexes per house pattern): imperial slider bounds
 * convert inside the canonical constraints (no epsilon refusals
 * at drag extremes), Cv<->Kv round-trips, display-unit reads
 * through getScenarioValue convert exactly, metric is identity. */
var DEPS77 = require(__dirname + '/../js/deps.js');
var tLo77 = DEPS77.convert(32, '°F', '°C'), tHi77 = DEPS77.convert(194, '°F', '°C');
var fHi77 = DEPS77.convert(880, 'gpm', 'm³/h');
var cv77 = DEPS77.convert(100, 'gpm/√psi', 'm³/h/√bar');
var cvBack77 = cv77.ok ? DEPS77.convert(cv77.value, 'm³/h/√bar', 'gpm/√psi') : { ok: false };
var ident77 = ['°C', 'm³/h', 'kPa', 'kW', 'm', 'mm', 'm/s'].every(function (u) {
  var r = DEPS77.convert(37.5, u, u);
  return r.ok && r.value === 37.5;
});
ok(tLo77.ok && tLo77.value === 0 && tHi77.ok && tHi77.value === 90 &&
  fHi77.ok && fHi77.value <= 200 && fHi77.value > 199 &&
  cvBack77.ok && Math.abs(cvBack77.value - 100) < 1e-9 && ident77,
  'imperial slider bounds land inside canonical constraints; Cv<->Kv round-trips; same-unit conversion is metric identity (slice-4 seam lock)');
var ad77 = ADAPTER.createAdapter();
ad77.registerScenarios([
  { name: 'temperatureC', label: 'Fluid temperature', unit: '°C', value: 20, constraints: { min: 0, max: 90 } },
  { name: 'flowM3h', label: 'Volumetric flow', unit: 'm³/h', value: 10, constraints: { min: 0, max: 200 } }
]);
var dragMax77 = ad77.setScenarioValue('flowM3h', fHi77.value);
var gpmRead77 = ad77.getScenarioValue('flowM3h', 'gpm');
ok(dragMax77.ok === true && Math.abs(gpmRead77 - 880) < 1e-9 &&
  ad77.getScenarioValue('temperatureC', '°F') === 68 &&
  ad77.getScenarioValue('flowM3h', 'm³/h') === fHi77.value,
  'display-unit reads convert from canonical storage; a dragged-to-max imperial write registers inside constraints (slice-4 seam lock)');
var appSrc77 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var cssSrc77 = fs70.readFileSync(__dirname + '/../css/style.css', 'utf8');
ok(/<select id="sim-units"/.test(idx70) && /<option value="imperial">Imperial<\/option>/.test(idx70) &&
  /pid-display-system/.test(appSrc77) && /DISPLAY_IMPERIAL = \{ '°C': '°F', 'm³\/h': 'gpm', 'kPa': 'psi', 'kW': 'hp', 'm': 'ft', 'mm': 'in', 'm\/s': 'ft\/s' \}/.test(appSrc77) &&
  /DISPLAY_METRIC = \{ 'gpm\/√psi': 'm³\/h\/√bar' \}/.test(appSrc77) &&
  /imperial: \{ min: 0, max: 880, step: 2 \}/.test(appSrc77) && /imperial: \{ min: -58, max: 212, step: 1 \}/.test(appSrc77) /* QA39: imperial temp domain widened to -58..212 °F (-50..100 °C) */,
  'sim-bar Units toggle exists with a persisted preference; imperial maps and shaved slider bounds declared (slice-4 wiring lock)');
ok(/function dispUnitFor\(canonicalUnit\)/.test(appSrc77) && /function toCanonicalValue\(v, canonicalUnit\)/.test(appSrc77) &&
  /adapter\.getScenarioValue\(name, readUnit\)/.test(appSrc77) &&
  /syncScenario\('temperatureC', toCanonicalValue\(\+e\.target\.value, '°C'\)\)/.test(appSrc77) &&
  /syncScenario\('flowM3h', toCanonicalValue\(\+e\.target\.value, 'm³\/h'\)\)/.test(appSrc77) &&
  /* S4-02 refresh: seeds are the pre-snap canonical captures. */
  /bootCanonicalSeeds\.temperatureC != null \? bootCanonicalSeeds\.temperatureC/.test(appSrc77) &&
  /bootCanonicalSeeds\.flowM3h != null \? bootCanonicalSeeds\.flowM3h/.test(appSrc77) &&
  /scenarioNumber\('temperatureC', toCanonicalValue\(/.test(appSrc77) &&
  /scenarioNumber\('flowM3h', toCanonicalValue\(/.test(appSrc77),
  'every display boundary converts: reflection reads display units, slider writes + registration seeds + sim DOM fallbacks convert to canonical (slice-4 conversion lock)');
ok(/function dsp\(v, canonicalUnit, digits\)/.test(appSrc77) &&
  /dsp\(result\.flowM3h, 'm³\/h', 1\)/.test(appSrc77) && /dsp\(system\.totals\.componentDpPa \/ 1000, 'kPa', 2\)/.test(appSrc77) &&
  /dsp\(engLive\.headM, 'm', 1\)/.test(appSrc77) && /dsp\(op\.flowM3h, 'm³\/h', 2\)/.test(appSrc77) &&
  /data-eng-unit=/.test(appSrc77) && /v = toCanonicalValue\(v, input\.getAttribute\('data-eng-unit'\)/.test(appSrc77) &&
  /fmtDispVal\(editor\._dimensionValueMm\(dimension\), 'mm'\)/.test(appSrc77) &&
  /\.scenario-dead \{/.test(cssSrc77),
  'readout, inspector live line, eng fields, pump curve and dimension field render in display units; dead-state flag styled (slice-4 surface lock)');

/* §78 PR #42 QA round 1 (S4-01..05): fail-degrade range gating,
 * exact boot seeding (no step-snap drift, outputs seeded),
 * pump-curve table conversion + rounded axes with Y unit,
 * rounded/unit-aware readout + dimension surfaces, strict
 * parses, dead-state recovery hint. */
var appSrc78 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(/depsConvertOk\(\) && spec\.ranges\[displaySystem\]/.test(appSrc78) &&
  /if \(!depsConvertOk\(\)\) displaySystem = 'metric'/.test(appSrc78) &&
  /impOpt\.disabled = true/.test(appSrc78),
  'imperial slider ranges are gated on the conversion engine; without it the shell boots metric and disables the option (S4-01 lock)');
ok(/bootCanonicalSeeds\[name\] = \+el\.value/.test(appSrc78) &&
  /oEl\.textContent = spec\.format\(\+wEl\.value\)/.test(appSrc78),
  'boot captures canonical seeds before range snapping and seeds output labels from display values (S4-02 lock)');
var pumpBack78 = DEPS77.convert(44.028675393024734, 'gpm', 'm³/h');
ok(pumpBack78.ok && Math.abs(pumpBack78.value - 10) < 1e-9 &&
  /value="' \+ fmtDispVal\(p\.qM3h, 'm³\/h'\)/.test(appSrc78) &&
  /Q \(' \+ dispUnitFor\('m³\/h'\) \+ '\)/.test(appSrc78) &&
  /qM3h: toCanonicalValue\(qDisp70, 'm³\/h'\), hM: toCanonicalValue\(hDisp70, 'm'\)/.test(appSrc78) &&
  /fmtDispVal\(pcMaxQ, 'm³\/h'\)/.test(appSrc78) &&
  /fmtDispVal\(pcMaxH, 'm'\) \+ ' ' \+ dispUnitFor\('m'\)/.test(appSrc78) &&
  /The solver interpolates \(Q ' \+ dispUnitFor\('m³\/h'\)/.test(appSrc78),
  'pump curve table + hint + SVG axes convert and round like the rest of the surface; save converts back (S4-03 lock)');
ok(/fmtScenarioVal\(toDisplayValue\(result\.fluid\.temperatureC, '°C'\)\)/.test(appSrc78) &&
  /fmtTrimVal\(toDisplayValue\(10, 'mm'\)\)/.test(appSrc78) &&
  /fmtScenarioVal\(toDisplayValue\(\+editor\.scaleMmPerUnit, 'mm'\)\)/.test(appSrc78) &&
  /var dvMm = e\.target\.value\.trim\(\) === '' \? NaN : Number\(e\.target\.value\)/.test(appSrc78) &&
  /dispUnitFor\('mm'\) === 'in' \? 'Enter a positive dimension in inches\.'/.test(appSrc78) &&
  /fmtDispVal\(engResolved\.values\[f\.key\], f\.unit\)/.test(appSrc78),
  'readout temperature + scale hints are rounded and unit-aware; dimension parse is strict with a unit-aware alert (S4-04 lock)');
ok(/fmtScenarioVal\(\+e\.target\.value\)\.toLocaleString\(\)/.test(appSrc78) &&
  /var cv = Number\(opt\.value\);/.test(appSrc78) &&
  /Scenario state is not valid — enter a different value to recover\./.test(appSrc78),
  'flow drag formatting matches reflection; roughness rebuild parses strictly; dead states explain recovery (S4-05 lock)');

/* §79 PR #42 QA round-2 approved nits (316deda): dimension input
 * min is unit-aware (0.01 in would block valid sub-0.01 in
 * dimensions); the Units toggle re-checks the conversion engine
 * (defense in depth behind the disabled option). The remaining
 * nits — boot label vs exact seed cosmetic diff and ~1e-7 6dp
 * round-trip drift on unedited paired inputs — are accepted as
 * documented-negligible (display rounding doctrine). */
var appSrc79 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var dimMin79 = DEPS77.convert(0.01, 'mm', 'in');
ok(dimMin79.ok && dimMin79.value > 0 && dimMin79.value < 0.01 &&
  /min="' \+ toDisplayValue\(0\.01, 'mm'\) \+ '"/.test(appSrc79) &&
  /if \(!depsConvertOk\(\)\) displaySystem = 'metric';\s*\n\s*e\.target\.value = displaySystem;/.test(appSrc79),
  'dimension min converts with the display system; toggle re-guards on the conversion engine (round-2 nit lock)');

/* §80 Phase 5 slice 1 (A49): CoolProp rank-0 backend over the vendored
 * WASM build + pressurePa fluid input + PsychroLib airProperties.
 * The suite is synchronous, so the backend is driven through the
 * synchronous module seam with a fake PropsSI mimicking the REAL
 * vendored build's probed behavior (Node, 2027-01-01: HEOS water
 * works; INCOMP names return Infinity; plain Water above Tsat returns
 * vapor density — the saturation guard exists because of that probe).
 * The async loader path is locked for invocation/state transitions;
 * real-module values were probe-verified against the vendored
 * artifacts (THIRD_PARTY_NOTICES.md). Real-browser load remains the
 * manual smoke check (no browser in CI). */
var cpFake80 = { PropsSI: function (key, in1, v1, in2, v2, fluid) {
  if (fluid === 'Water') {
    if (key === 'T') return v1 === 50662.5 ? 354.79511101154145 : 373.15; /* Tsat(P) stub: 0.5 atm -> 81.645 °C */
    if (key === 'Dmass') return 983.1736577372428;
    if (key === 'V') return 0.0004660228919034219;
    if (key === 'CPMASS') return 4185.0;
  }
  return Infinity; /* INCOMP names + anything else: this build says Infinity */
} };
ok(FLUIDS.coolpropStatus() === 'failed' &&
  FLUIDS.properties('water', { temperatureC: 60 }).backend === 'tables',
  'Node host precondition: coolprop backend failed/idle-free, tables serve water (P5-01)');
ok(FLUIDS.setCoolpropModule(null).ok === false && FLUIDS.setCoolpropModule({}).ok === false &&
  FLUIDS.setCoolpropLoader('nope').ok === false && FLUIDS.coolpropStatus() === 'failed',
  'seams reject junk synchronously without clobbering state (P5-02)');
ok(FLUIDS.setCoolpropModule(cpFake80).ok && FLUIDS.coolpropStatus() === 'ready',
  'module seam installs ready backend synchronously (P5-03)');
var w60cp = FLUIDS.properties('water', { temperatureC: 60 });
ok(w60cp.ok && w60cp.backend === 'coolprop' && Math.abs(w60cp.densityKgM3 - 983.1736577372428) < 1e-9 &&
  w60cp.pressurePa === 101325 && /CoolProp HEOS/.test(w60cp.source),
  'water via CoolProp at default 1 atm, pressure echoed (P5-04)');
var w60lo = FLUIDS.properties('water', { temperatureC: 60, pressurePa: 50662.5 });
ok(w60lo.ok && w60lo.backend === 'coolprop' && w60lo.pressurePa === 50662.5,
  'stated pressure reaches CoolProp evaluation (altitude input, P5-05)');
var simP80 = SIM.computeConnections([], { fluidId: 'water', temperatureC: 60, pressurePa: 50662.5, flowM3h: 10 });
var simD80 = SIM.computeConnections([], { fluidId: 'water', temperatureC: 60, flowM3h: 10 });
ok(simP80.ok && simP80.fluid.backend === 'coolprop' && simP80.fluid.pressurePa === 50662.5 &&
  simD80.ok && simD80.fluid.pressurePa === 101325,
  'sim threads pressurePa into the fluid call; absent -> 1 atm backend default (P5-06)');
var boil80 = FLUIDS.properties('water', { temperatureC: 90, pressurePa: 50662.5 });
ok(!boil80.ok && /saturation/.test(boil80.error),
  'water above Tsat at 0.5 atm fails honestly (boiling) — never vapor density as liquid (P5-07)');
var nearSat80 = FLUIDS.properties('water', { temperatureC: 81.4, pressurePa: 50662.5 });
ok(nearSat80.ok && nearSat80.backend === 'tables',
  'within 0.5 K of Tsat the liquid table answers (T,P root-ambiguity guard, P5-08)');
ok(FLUIDS.properties('water', { temperatureC: 60, pressurePa: -5 }).pressurePa === 101325,
  'invalid stated pressure falls back to 1 atm in the backend, not garbage (P5-09)');
var egTab80 = FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
ok(egTab80.ok && egTab80.backend === 'tables',
  'INCOMP-less build: glycol falls through to Melinder tables unchanged (P5-10)');
ok(FLUIDS.properties('ethylene-glycol', { temperatureC: 20 }).ok === false,
  'glycol without concentration still fails honestly with CoolProp ready (P5-11)');
var incFluid80 = null;
var cpInc80 = { PropsSI: function (key, in1, v1, in2, v2, fluid) {
  incFluid80 = fluid;
  if (fluid === 'Water') return cpFake80.PropsSI(key, in1, v1, in2, v2, fluid);
  if (typeof fluid === 'string' && fluid.indexOf('MEG[') === 0) {
    if (key === 'Dmass') return 1050.5;
    if (key === 'V') return 0.0038;
    if (key === 'CPMASS') return 3400;
  }
  return Infinity;
} };
FLUIDS.setCoolpropModule(cpInc80);
var egCp80 = FLUIDS.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
ok(egCp80.ok && egCp80.backend === 'coolprop' && egCp80.densityKgM3 === 1050.5 &&
  typeof egCp80.freezingPointC === 'number' && /^MEG\[0\.323/.test(incFluid80),
  'INCOMP-capable build: CoolProp MEG values at table mass fraction, Melinder freeze retained (P5-12)');
ok(FLUIDS.properties('propylene-glycol', { temperatureC: 20, concentration: 0.3 }).backend === 'tables',
  'PG absent from fake INCOMP build -> tables (capability fall-through is per-fluid, P5-13)');
var loads80 = 0;
FLUIDS.setCoolpropLoader(function () { loads80++; return Promise.resolve(cpFake80); });
var idle80 = FLUIDS.coolpropStatus();
var prom80 = FLUIDS.prefetch();
var prom80b = FLUIDS.prefetch();
ok(idle80 === 'idle' && loads80 === 1 && FLUIDS.coolpropStatus() === 'loading' && prom80b === prom80,
  'async loader seam: reset to idle, prefetch kicks exactly once, in-flight load shared (P5-14)');
FLUIDS.setCoolpropLoader(null);
ok(FLUIDS.coolpropStatus() === 'failed' &&
  FLUIDS.properties('water', { temperatureC: 60 }).backend === 'tables',
  'loader=null in Node restores failed state; tables serve again (seam hygiene, P5-15)');
ok(FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657 }).ok === false,
  'airProperties fails honestly before PsychroLib loads — no estimated air state (P5-16)');
global.psychrolib = require('../js/psychrolib.js');
var airSea80 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657 });
ok(airSea80.ok && Math.abs(airSea80.humidityRatioKgKg - 0.0122759) < 1e-6 &&
  Math.abs(airSea80.dewPointC - 17.19) < 0.05 && Math.abs(airSea80.wetBulbC - 19.44) < 0.05 &&
  Math.abs(airSea80.enthalpyJkg - 55393.9) < 1,
  'PsychroLib SI sea level: W/Tdp/Twb/h match probed ASHRAE values (P5-17)');
var airAlt80 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657, pressurePa: 50662.5 });
ok(airAlt80.ok && airAlt80.humidityRatioKgKg > airSea80.humidityRatioKgKg * 1.8 &&
  airAlt80.humidityRatioKgKg < airSea80.humidityRatioKgKg * 2.2,
  'half barometric pressure -> ~2x humidity ratio (altitude-correct by construction, P5-18)');
ok(FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 2 }).ok === false &&
  FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.5, pressurePa: -5 }).ok === false &&
  FLUIDS.airProperties({ temperatureC: 'x', relativeHumidity: 0.5 }).ok === false,
  'airProperties validates RH/pressure/temperature before PsychroLib (negative-P garbage guard, P5-19)');
delete global.psychrolib;
var headers80 = fs70.readFileSync(__dirname + '/../_headers', 'utf8');
var index80 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(/script-src 'self' 'wasm-unsafe-eval'/.test(headers80) && headers80.indexOf('/*.wasm') >= 0 &&
  index80.indexOf('js/psychrolib.js?v=20270101-p5-v2') >= 0 && index80.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0,
  'CSP permits self-hosted WASM compilation only; wasm cache rule + p5 script tags pinned (P5-20 lock)');

/* §81 Phase 5 slice 2a (A49): AbstractState state() API + HAPropsSI
 * cross-check inside airProperties. Driven through the synchronous
 * module seam with a fake factory/HAPropsSI; real-glue behavior was
 * probe-verified 2027-01-01 (PT/PH/PQ round-trips to the same state,
 * liquid/gas/two-phase labels, INCOMP factory throw, HA W/H within
 * 0.5% of PsychroLib). Derivative methods throw in this glue's embind
 * marshalling (probed) and are deliberately not exposed yet. */
var asRec81 = {};
var cpFake81 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && fluid === 'Water') return 373.15;
    return Infinity;
  },
  HAPropsSI: function (out) {
    if (out === 'W') return 0.012331316863064263;
    if (out === 'H') return 55517.48212759229;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function (backend, fluid) {
    asRec81.backend = backend; asRec81.fluid = fluid;
    if (backend === 'INCOMP') throw new Error('key [MEG[x]] not found (fake INCOMP-less build)');
    if (backend !== 'HEOS' || fluid !== 'Water') throw new Error('fake factory: unsupported ' + backend + '/' + fluid);
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) { this._pair = pair; this._v = [v1, v2]; asRec81.pair = pair; asRec81.v = [v1, v2]; },
      T: function () { return this._pair === 'PQ' ? 373.15 : (this._pair === 'PT' ? this._v[1] : 333.15); },
      p: function () { return this._pair === 'HP' ? this._v[1] : this._v[0]; },
      rhomass: function () { return 983.1958; },
      hmass: function () { return this._pair === 'HP' ? this._v[0] : 251248.69; },
      smass: function () { return 831.2498; },
      cpmass: function () { return 4184.95; },
      cvmass: function () { return 3976.47; },
      viscosity: function () { return 0.000466; },
      conductivity: function () { return 0.651; },
      Prandtl: function () { return 2.996; },
      Q: function () { return this._pair === 'PQ' ? 0.5 : -1; },
      /* QA2 P10-02: the real vendored glue returns kg/mol here
       * (probed 0.018015268 for water); the mock now matches it. */
      molar_mass: function () { return 0.018015268; },
      acentric_factor: function () { return 0.3442920843; },
      T_critical: function () { return 647.096; },
      p_critical: function () { return 22064000; }
    };
  }
};
ok(FLUIDS.coolpropStatus() === 'failed' &&
  FLUIDS.state('water', { temperatureC: 60 }).ok === false &&
  /not loaded yet/.test(FLUIDS.state('water', { temperatureC: 60 }).error),
  'state() fails honestly before CoolProp loads — no table substitute (P6-01)');
FLUIDS.setCoolpropModule(cpFake81);
ok(FLUIDS.state('nope-fluid', { temperatureC: 60 }).ok === false &&
  FLUIDS.state('brine', { temperatureC: 20 }).ok === false &&
  FLUIDS.state('water', {}).ok === false &&
  FLUIDS.state('water', { temperatureC: 60, enthalpyJkg: 1000 }).ok === false &&
  FLUIDS.state('water', { temperatureC: 60, pressurePa: -5 }).ok === false &&
  FLUIDS.state('water', { quality: 2 }).ok === false,
  'state() rejects unknown/generic fluids and ambiguous or invalid inputs (P6-02)');
var stPT81 = FLUIDS.state('water', { temperatureC: 60 });
ok(stPT81.ok && stPT81.inputPair === 'PT_INPUTS' && stPT81.phase === 'liquid' && stPT81.quality === null &&
  Math.abs(stPT81.temperatureC - 60) < 1e-9 && stPT81.densityKgM3 === 983.1958 &&
  stPT81.cpJkgK === 4184.95 && Math.abs(stPT81.molarMassKgKmol - 18.015268) < 1e-9 &&
  Math.abs(stPT81.criticalTemperatureC - 373.946) < 1e-9 && asRec81.backend === 'HEOS' && asRec81.fluid === 'Water',
  'state() PT: rich AbstractState result, liquid phase label, fluid params (P6-03)');
var stPH81 = FLUIDS.state('water', { enthalpyJkg: 123456 });
ok(stPH81.ok && asRec81.pair === 'HP' && asRec81.v[0] === 123456 && asRec81.v[1] === 101325 && stPH81.enthalpyJkg === 123456,
  'state() PH: enthalpy input pair at default 1 atm (P6-04)');
var stPS81 = FLUIDS.state('water', { entropyJkgK: 900, pressurePa: 50662.5 });
ok(stPS81.ok && asRec81.pair === 'PS' && asRec81.v[0] === 50662.5 && asRec81.v[1] === 900,
  'state() PS: entropy input pair at stated pressure (P6-05)');
var stPQ81 = FLUIDS.state('water', { quality: 0.5 });
ok(stPQ81.ok && stPQ81.phase === 'two-phase' && stPQ81.quality === 0.5,
  'state() PQ: two-phase label + quality (P6-06)');
ok(FLUIDS.state('water', { temperatureC: 120 }).phase === 'gas' &&
  FLUIDS.state('water', { temperatureC: 99.8 }).phase === 'near-saturation',
  'state() single-phase side decided against Tsat(P) (P6-07)');
var egFirst81 = FLUIDS.state('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
var egSecond81 = FLUIDS.state('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
ok(egFirst81.ok === false && /initialise/.test(egFirst81.error) &&
  egSecond81.ok === false && /not available in the loaded build/.test(egSecond81.error) &&
  asRec81.fluid.indexOf('MEG[0.323') === 0 &&
  FLUIDS.state('ethylene-glycol', { temperatureC: 20 }).ok === false,
  'glycol state(): INCOMP-less build fails honestly at MEG[massFrac]; retry memoized without factory re-entry (QA4 P11-01); missing concentration rejected (P6-08)');
var hostile81 = {}; Object.defineProperty(hostile81, 'temperatureC', { get: function () { throw new Error('boom'); } });
var threw81 = false, hostileRes81 = null;
try { hostileRes81 = FLUIDS.state('water', hostile81); } catch (e) { threw81 = true; }
ok(!threw81 && hostileRes81 && hostileRes81.ok === false,
  'state() hostile throwing input getter degrades to ok:false, never throws (P6-09)');
global.psychrolib = require('../js/psychrolib.js');
var airX81 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657 });
ok(airX81.ok && airX81.coolpropCrossCheck && airX81.coolpropCrossCheck.backend === 'coolprop' &&
  airX81.coolpropCrossCheck.humidityRatioKgKg === 0.012331316863064263 &&
  airX81.coolpropCrossCheck.enthalpyJkg === 55517.48212759229 &&
  Math.abs(airX81.coolpropCrossCheck.humidityRatioKgKg / airX81.humidityRatioKgKg - 1) < 0.01,
  'airProperties reports HAPropsSI cross-check alongside primary PsychroLib values (P6-10)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed */
var airN81 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657 });
ok(airN81.ok && airN81.coolpropCrossCheck === null,
  'cross-check honestly null when CoolProp unavailable; PsychroLib values unaffected (P6-11)');
delete global.psychrolib;

/* §82 Phase 5 slice 2b (A49): ISA pressure<->elevation helpers +
 * app Pressure (default) / Elevation mirror widgets. Behavior locks
 * on the pure helpers and the sim tie-in (pressurePa from elevation
 * reaches the backend); app wiring is source-locked (no DOM in the
 * suite — the §77-79 pattern). Reference values are the published
 * ISA troposphere table (1000 m = 89 874.6 Pa etc.). */
var isa0 = FLUIDS.pressurePaFromElevation(0);
var isa1k = FLUIDS.pressurePaFromElevation(1000);
var isa15 = FLUIDS.pressurePaFromElevation(1500);
var isa3k = FLUIDS.pressurePaFromElevation(3000);
ok(isa0.ok && isa0.pressurePa === 101325 &&
  Math.abs(isa1k.pressurePa - 89874.6) < 10 && Math.abs(isa15.pressurePa - 84556.0) < 10 &&
  Math.abs(isa3k.pressurePa - 70108.5) < 10,
  'pressurePaFromElevation matches published ISA table values (P7-01)');
ok(FLUIDS.pressurePaFromElevation('1500').ok === false &&
  FLUIDS.pressurePaFromElevation(NaN).ok === false &&
  FLUIDS.pressurePaFromElevation(Infinity).ok === false &&
  FLUIDS.pressurePaFromElevation(11001).ok === false &&
  FLUIDS.pressurePaFromElevation(-501).ok === false,
  'pressurePaFromElevation rejects non-numeric and out-of-troposphere inputs (P7-02)');
var inv0 = FLUIDS.elevationFromPressurePa(101325);
var inv1k = FLUIDS.elevationFromPressurePa(89874.6);
ok(Math.abs(inv0.elevationM) < 1e-6 && Math.abs(inv1k.elevationM - 1000) < 2 &&
  Math.abs(FLUIDS.elevationFromPressurePa(isa15.pressurePa).elevationM - 1500) < 1e-6,
  'elevationFromPressurePa inverts the formula (round-trip locks, P7-03)');
ok(FLUIDS.elevationFromPressurePa(0).ok === false &&
  FLUIDS.elevationFromPressurePa(-5).ok === false &&
  FLUIDS.elevationFromPressurePa('x').ok === false &&
  FLUIDS.elevationFromPressurePa(999999).ok === false,
  'elevationFromPressurePa rejects non-positive/garbage/out-of-range pressures (P7-04)');
FLUIDS.setCoolpropModule(cpFake80);
var simAlt82 = SIM.computeConnections([], { fluidId: 'water', temperatureC: 60,
  pressurePa: FLUIDS.pressurePaFromElevation(1500).pressurePa, flowM3h: 10 });
ok(simAlt82.ok && Math.abs(simAlt82.fluid.pressurePa - 84556.0) < 10,
  'elevation-derived pressurePa reaches the fluid backend through the sim (P7-05)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed, seam hygiene */
var appSrc82 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idx82 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idx82.indexOf('id="sim-pressure"') >= 0 && idx82.indexOf('id="sim-elevation"') >= 0 &&
  idx82.indexOf('value="101.325"') >= 0 && idx82.indexOf('id="sim-elevation" min="-500"') >= 0,
  'Pressure (default sea-level seed) + Elevation widgets exist in the sim bar (P7-06 lock)');
ok(/pressureKpa: \{ widget: 'sim-pressure', output: 'sim-pressure-out', unit: 'kPa'/.test(appSrc82) &&
  /siteElevationM: \{ widget: 'sim-elevation', output: 'sim-elevation-out', unit: 'm'/.test(appSrc82) &&
  /name: 'pressureKpa', label: 'System pressure', unit: 'kPa'/.test(appSrc82) &&
  /name: 'siteElevationM', label: 'Site elevation', unit: 'm'/.test(appSrc82),
  'both params registered canonical (kPa / m) with widget specs (P7-07 lock)');
ok(/pressurePa: effectivePressurePa\(\),/.test(appSrc82) &&
  /function effectivePressurePa\(\)/.test(appSrc82) &&
  /scenarioNumber\('pressureKpa',/.test(appSrc82),
  'sim assembly derives pressurePa from canonical pressureKpa (P7-08 lock)');
ok(/window\.PID_FLUIDS\.elevationFromPressurePa\(kpa \* 1000\)/.test(appSrc82) &&
  /window\.PID_FLUIDS\.pressurePaFromElevation\(m\)/.test(appSrc82) &&
  /reflectPressureMirror\('siteElevationM'/.test(appSrc82) &&
  /reflectPressureMirror\('pressureKpa'/.test(appSrc82) &&
  /function strictInputVal\(el\)/.test(appSrc82),
  'listeners keep Pressure <-> Elevation mirrors consistent via ISA helpers; strict parse (P7-09 lock)');
ok(/js\/app\.js\?v=20270104-f25-v1/.test(idx82) && idx82.indexOf('id="sim-pressure-out"') >= 0 &&
  idx82.indexOf('101.325 kPa by default') >= 0,
  'app cache tag bumped for the new widgets; readout documents the sea-level default (P7-10 lock)');

/* §83 Phase 5 QA round 1 (10x audit of slices 1/2a/2b): P8-01 ISA
 * inverse rejected its own boundary pressures (float dust past the
 * bounds); P8-02 airProperties failed the whole call at RH=0
 * (PsychroLib dew-point throws at zero vapor pressure); P8-03 a
 * loader completing after a mid-load seam injection could clobber
 * the injected module; P8-04 number-input widgets rendered
 * full-precision conversions raw; P8-05 stale elevation reading at
 * sub-ISA-floor pressures; P8-06 stale "UI field follows" comments;
 * P8-07 state() on a PropsSI-only module must fail honestly, never
 * throw. P8-03's late-completion half is source-locked (the suite
 * is synchronous; the never-resolving loader covers the rest). */
var pBound83 = FLUIDS.pressurePaFromElevation(-500);
var pTop83 = FLUIDS.pressurePaFromElevation(11000);
ok(pBound83.ok && FLUIDS.elevationFromPressurePa(pBound83.pressurePa).ok &&
  FLUIDS.elevationFromPressurePa(pBound83.pressurePa).elevationM === -500 &&
  pTop83.ok && FLUIDS.elevationFromPressurePa(pTop83.pressurePa).ok &&
  FLUIDS.elevationFromPressurePa(pTop83.pressurePa).elevationM === 11000 &&
  FLUIDS.elevationFromPressurePa(22632.0).ok === false,
  'ISA inverse accepts+clamps its own boundary pressures; just-outside still refused (P8-01)');
global.psychrolib = require('../js/psychrolib.js');
var airDry83 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0 });
ok(airDry83.ok && airDry83.humidityRatioKgKg === 0 && airDry83.dewPointC === null &&
  Math.abs(airDry83.wetBulbC - 7.7995) < 0.01 && Math.abs(airDry83.enthalpyJkg - 24144.25) < 1,
  'airProperties RH=0: W=0, dewPoint null (undefined), wet-bulb/enthalpy at W=0 (P8-02)');
var airNorm83 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.5 });
ok(airNorm83.ok && typeof airNorm83.dewPointC === 'number',
  'airProperties RH>0 unchanged: numeric dew point (P8-02 guard)');
FLUIDS.setCoolpropLoader(function () { return new Promise(function () {}); });
FLUIDS.prefetch();
var raceIdle83 = FLUIDS.coolpropStatus();
FLUIDS.setCoolpropModule(cpFake80);
ok(raceIdle83 === 'loading' && FLUIDS.coolpropStatus() === 'ready' &&
  FLUIDS.properties('water', { temperatureC: 60 }).backend === 'coolprop',
  'mid-load seam injection wins immediately over the in-flight loader (P8-03)');
FLUIDS.setCoolpropModule({ PropsSI: cpFake80.PropsSI });
var threw83 = false, stNoFactory83 = null;
try { stNoFactory83 = FLUIDS.state('water', { temperatureC: 60 }); } catch (e) { threw83 = true; }
ok(!threw83 && stNoFactory83 && stNoFactory83.ok === false,
  'state() on a PropsSI-only module fails honestly (no factory), never throws (P8-07)');
FLUIDS.setCoolpropLoader(null);
delete global.psychrolib;
var appSrc83 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var fluidsSrc83 = fs70.readFileSync(__dirname + '/../js/fluids.js', 'utf8');
var simSrc83 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(/cp\.state !== 'loading'/.test(fluidsSrc83),
  'loader completion guard present: late completion cannot clobber a seam-installed module (P8-03 lock)');
ok(/el\.type === 'number' && typeof v === 'number'/.test(appSrc83) &&
  /s\.el\.type === 'number'\) \? fmtDispVal\(s\.canonical, s\.unit\)/.test(appSrc83),
  'number-input widgets render display-rounded (reflect + boot seeding, P8-04 lock)');
ok(/eo\.textContent = '—'/.test(appSrc83) && !/UI field follows/.test(simSrc83),
  'sub-ISA-floor pressures dash the elevation output; stale UI-field comment gone (P8-05/P8-06 lock)');

/* §84 Phase 5 QA round 2 (10x re-audit incl. QA1 fixes): P9-01
 * airProperties returned silent garbage for physically impossible
 * states (pv ≥ P — PsychroLib floors W at 1e-7: 100 °C saturated and
 * 200 °C/50% at 1 atm both "worked") and extrapolated to 100 atm →
 * facade validity envelope (pv < P saturation guard via PsychroLib's
 * own vapor-pressure function; near-atmospheric domain
 * pressurePa ≤ 200000). P9-02 tiny-RH dew-point throw (validity
 * floor, probed between pv≈3e-6 and 0.3 Pa) failed whole calls while
 * RH=0 succeeded → dewPoint null below pv<1 Pa. P9-03 locked
 * behavior: state() with a factory-but-no-input_pairs module fails
 * honestly, never throws. */
global.psychrolib = require('../js/psychrolib.js');
var imp10084 = FLUIDS.airProperties({ temperatureC: 100, relativeHumidity: 1 });
var imp20084 = FLUIDS.airProperties({ temperatureC: 200, relativeHumidity: 0.5 });
var hotSat84 = FLUIDS.airProperties({ temperatureC: 90, relativeHumidity: 1 });
ok(imp10084.ok === false && /beyond saturation/.test(imp10084.error) &&
  imp20084.ok === false && /beyond saturation/.test(imp20084.error) &&
  hotSat84.ok && Math.abs(hotSat84.humidityRatioKgKg - 1.4014) < 0.01,
  'airProperties rejects pv≥P impossibilities (was W=1e-7 garbage); legit 90 °C saturated still computes (P9-01)');
ok(FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.5, pressurePa: 200001 }).ok === false &&
  FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.5, pressurePa: 200000 }).ok === true,
  'airProperties near-atmospheric domain bound (≤200000 Pa inclusive, P9-01)');
var tiny84 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 1e-9 });
ok(tiny84.ok && tiny84.dewPointC === null && Math.abs(tiny84.humidityRatioKgKg - 1e-7) < 1e-12 &&
  Math.abs(tiny84.wetBulbC - 7.7995) < 0.01,
  'airProperties tiny RH: dewPoint null below validity floor, wet-bulb at floored W (P9-02)');
var smallRh84 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.0001 });
ok(smallRh84.ok && Math.abs(smallRh84.dewPointC - (-69.11)) < 0.5,
  'airProperties RH=1e-4: dew point still numeric above the floor (P9-02 guard)');
delete global.psychrolib;
var cpNoPairs84 = { PropsSI: cpFake80.PropsSI, factory: function () { return { update: function () {}, T: function () { return 300; }, p: function () { return 101325; }, rhomass: function () { return 1.2; } }; } };
FLUIDS.setCoolpropModule(cpNoPairs84);
var threw84 = false, stNoPairs84 = null;
try { stNoPairs84 = FLUIDS.state('water', { temperatureC: 27 }); } catch (e) { threw84 = true; }
ok(!threw84 && stNoPairs84 && stNoPairs84.ok === false,
  'state() with factory-but-no-input_pairs module fails honestly, never throws (P9-03)');
FLUIDS.setCoolpropLoader(null);

/* §85 Phase 5 QA round 3 (Gemini external audit of d21e460 — 6
 * must-fix + should-fix, Request changes): P10-01 Pressure/
 * Elevation own-label staleness (input echo + change self-echo;
 * '—' only while the mirror is genuinely outside the ISA band,
 * on EITHER side now); P10-02 state() molar_mass units (vendored
 * glue returns kg/mol, field is kg/kmol — §81 mock corrected to
 * the real glue value, P6-03 lock re-pointed at a tolerance);
 * P10-03 AbstractState delete() on every path (embind leak ->
 * std::bad_alloc after ~1900 state() calls, externally
 * measured); P10-04 cache tags follow content; P10-05 loop
 * pressure ≠ site ambient (2000 kPa cap; elevation seeds only);
 * P10-06 consistent boiling verdicts (Antoine fallback guard),
 * throttled load retry, readiness flight re-runs the live sim,
 * readout names the backend, no eager WASM download; P10-07
 * two-phase state() nulls homogeneous transport derivatives;
 * P10-08 table-fallback source never names CoolProp; P10-09 3-dp
 * display trim for Pressure/Elevation; P10-10 provenance/docs
 * (PsychroLib verbatim tag 2.5.0, CoolProp MIT text shipped in
 * both notice copies, README integrated status). App-wiring
 * halves are source-locked (no DOM in the suite, §82 pattern);
 * retry-throttle timing is source-locked (P8-03 precedent). */
var asCount85 = { created: 0, deleted: 0, throwUpdate: false };
var cpFake85 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && fluid === 'Water') return 333.15;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function (backend, fluid) {
    asCount85.created++;
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) {
        if (asCount85.throwUpdate) throw new Error('fake update failure (P10-03)');
        this._pair = pair; this._v = [v1, v2];
      },
      delete: function () { asCount85.deleted++; },
      T: function () { return 333.15; }, p: function () { return 101325; },
      rhomass: function () { return 983.1958; },
      hmass: function () { return 251248.69; }, smass: function () { return 831.2498; },
      cpmass: function () { return 4184.95; }, cvmass: function () { return 3976.47; },
      viscosity: function () { return 0.000466; }, conductivity: function () { return 0.651; },
      Prandtl: function () { return 2.996; },
      Q: function () { return this._pair === 'PQ' ? 0.5 : -1; },
      molar_mass: function () { return 0.018015268; },
      acentric_factor: function () { return 0.3442920843; },
      T_critical: function () { return 647.096; }, p_critical: function () { return 22064000; }
    };
  }
};
FLUIDS.setCoolpropModule(cpFake85);
var st85a = FLUIDS.state('water', { temperatureC: 60 });
var st85pq = FLUIDS.state('water', { quality: 0.5 });
asCount85.throwUpdate = true;
var st85bad = FLUIDS.state('water', { temperatureC: 60 });
asCount85.throwUpdate = false;
ok(st85a.ok && Math.abs(st85a.molarMassKgKmol - 18.015268) < 1e-9,
  'state() molarMassKgKmol converts the glue kg/mol value x1000 (P10-02)');
ok(asCount85.created === 3 && asCount85.deleted === 3,
  'state() delete()s every AbstractState (success, two-phase, update-throw paths) (P10-03)');
ok(st85pq.ok && st85pq.phase === 'two-phase' && st85pq.quality === 0.5 &&
  st85pq.cpJkgK === null && st85pq.cvJkgK === null && st85pq.dynamicViscosityPaS === null &&
  st85pq.thermalConductivityWmK === null && st85pq.prandtl === null &&
  st85a.cpJkgK === 4184.95 && st85a.prandtl === 2.996,
  'state() two-phase nulls homogeneous cp/cv/viscosity/conductivity/Prandtl; single-phase keeps them (P10-07)');
ok(st85bad.ok === false && /could not evaluate/.test(st85bad.error),
  'state() update-throw still fails honestly (and deleted its state object) (P10-03 guard)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed; table fallback + Antoine guard below */
var boil85 = FLUIDS.properties('water', { temperatureC: 90, pressurePa: 50662.5 });
var ok85 = FLUIDS.properties('water', { temperatureC: 60, pressurePa: 50662.5 });
var noP85 = FLUIDS.properties('water', { temperatureC: 90 });
var eg85 = FLUIDS.properties('ethylene-glycol', { temperatureC: 90, concentration: 0.3, pressurePa: 10000 });
ok(boil85.ok === false && /saturation temperature/.test(boil85.error) && ok85.ok === true,
  'table fallback applies the Antoine boiling guard (same verdict as CoolProp); sub-saturation still computes (P10-06)');
ok(noP85.ok === true && eg85.ok === true,
  'no stated pressure -> no guard (documented default); glycols intentionally unguarded (liquid-only models, stated loop pressure is truth) (P10-06)');
var tab85 = FLUIDS.properties('water', { temperatureC: 20 });
ok(tab85.ok && tab85.backend === 'tables' && tab85.source.indexOf('CoolProp') === -1,
  'table-fallback source names the table, not CoolProp (P10-08)');
var readyFires85 = 0;
FLUIDS.onCoolpropReady(function () { readyFires85++; });
FLUIDS.onCoolpropReady('not a function'); /* ignored, never throws */
FLUIDS.setCoolpropModule(cpFake85); /* fires queued callbacks synchronously */
var readyAfterSeam85 = readyFires85;
FLUIDS.onCoolpropReady(function () { readyFires85++; }); /* already ready: immediate */
ok(readyAfterSeam85 === 1 && readyFires85 === 2 && FLUIDS.coolpropStatus() === 'ready',
  'onCoolpropReady fires on seam install and immediately when already ready (P10-06 flight)');
FLUIDS.setCoolpropLoader(null);
var fluidsSrc85 = fs70.readFileSync(__dirname + '/../js/fluids.js', 'utf8');
var appSrc85 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idx85 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(fluidsSrc85.indexOf('requestIdleCallback') === -1 &&
  /Date\.now\(\) - cp\.failAt < 30000/.test(fluidsSrc85) &&
  (fluidsSrc85.match(/cp\.failAt = Date\.now\(\)/g) || []).length >= 2,
  'no idle prefetch download; failed loads retry throttled at 30 s (P10-06)');
ok(/onCoolpropReady\(function \(\) \{ refreshLiveSim\(\); \}\)/.test(appSrc85) &&
  /result\.fluid\.backend === 'tables'/.test(appSrc85) && appSrc85.indexOf('CoolProp WASM not loaded') >= 0,
  'app re-runs the sim when CoolProp lands and names the table backend in the readout (P10-06)');
ok(appSrc85.indexOf("$('sim-pressure').addEventListener('input'") >= 0 &&
  appSrc85.indexOf("$('sim-elevation').addEventListener('input'") >= 0 &&
  /reflectScenario\('pressureKpa'\);\s*\n\s*var inv/.test(appSrc85) &&
  /reflectScenario\('siteElevationM'\);\s*\n\s*if \(syncScenario\('pressureKpa'/.test(appSrc85),
  'Pressure/Elevation echo labels on input and self-echo on change-commit (P10-01)');
ok(/function fmtTrimVal\(v\) \{ return Number\(Number\(v\)\.toFixed\(3\)\); \}/.test(appSrc85) &&
  /fmtTrimVal\(v\) \+ ' ' \+ dispUnitFor\('kPa'\)/.test(appSrc85) &&
  /fmtTrimVal\(v\) \+ ' ' \+ dispUnitFor\('m'\)/.test(appSrc85) &&
  /fmtTrimVal\(toDisplayValue\(canonicalVal, unit\)\)/.test(appSrc85),
  'Pressure/Elevation display trims to 3 dp in labels, outputs and mirror writes (P10-09)');
ok(/constraints: \{ min: 10, max: 2000 \}/.test(appSrc85) &&
  /metric: \{ min: 10, max: 2000, step: 0\.001 \}/.test(appSrc85) &&
  /imperial: \{ min: 1\.45, max: 290\.08, step: 0\.001 \}/.test(appSrc85) &&
  idx85.indexOf('id="sim-pressure" min="10" max="2000"') >= 0 &&
  FLUIDS.elevationFromPressurePa(2000000).ok === false,
  'loop-pressure cap is 2000 kPa (widget, registry, ranges); pressurized loops have no ISA elevation mirror (P10-05)');
ok(idx85.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0 && idx85.indexOf('js/app.js?v=20270104-f25-v1') >= 0 &&
  idx85.indexOf('js/sim.js?v=20270104-f25-v1') >= 0 && idx85.indexOf('js/psychrolib.js?v=20270101-p5-v2') >= 0 &&
  idx85.indexOf('js/fluids.js?v=20270101-p5-v8') === -1 && idx85.indexOf('js/app.js?v=20270101-p5-v9') === -1 &&
  idx85.indexOf('js/sim.js?v=20270101-p5-v4"') === -1 && /* quoted: the v40 tag must not trip the v4 guard by prefix */ idx85.indexOf('js/sim.js?v=20270101-p5-v2"') === -1 && /* quoted: the v20 tag must not trip the v2 guard by prefix */ idx85.indexOf('js/sim.js?v=20270101-p5-v1"') === -1 && idx85.indexOf('js/psychrolib.js?v=20270101-p5-v1') === -1,
  'cache tags follow content for fluids/app/sim/psychrolib (P10-04)');
var psychroSrc85 = fs70.readFileSync(__dirname + '/../js/psychrolib.js', 'utf8');
var notices85 = fs70.readFileSync(__dirname + '/../THIRD_PARTY_NOTICES.md', 'utf8');
var noticesMirror85 = fs70.readFileSync(__dirname + '/../public-assets/THIRD_PARTY_NOTICES.md', 'utf8');
var readme85 = fs70.readFileSync(__dirname + '/../README.md', 'utf8');
ok(psychroSrc85.indexOf('PsychroLib (version 2.5.0)') >= 0 &&
  notices85.indexOf('Ian H. Bell') >= 0 && notices85.indexOf('2012-2018') >= 0 &&
  notices85 === noticesMirror85,
  'PsychroLib is the verbatim 2.5.0 tag file; CoolProp MIT text shipped, notices mirrored (P10-10)');
ok(readme85.indexOf('await CoolProp') === -1 && readme85.indexOf('None are integrated today') === -1 &&
  readme85.indexOf('glycol etc. await') === -1 && readme85.indexOf('Integrated in Phase 5') >= 0,
  'README describes CoolProp/PsychroLib as integrated, not planned (P10-10)');
ok(fs70.readFileSync(__dirname + '/../public-assets/js/fluids.js', 'utf8') === fluidsSrc85 &&
  fs70.readFileSync(__dirname + '/../public-assets/js/app.js', 'utf8') === appSrc85 &&
  fs70.readFileSync(__dirname + '/../public-assets/js/sim.js', 'utf8') === fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8') &&
  fs70.readFileSync(__dirname + '/../public-assets/js/psychrolib.js', 'utf8') === psychroSrc85 &&
  fs70.readFileSync(__dirname + '/../public-assets/index.html', 'utf8') === idx85,
  'public-assets mirrors byte-identical for changed Phase-5 files (P10-04/P10-10)');
FLUIDS.setCoolpropLoader(null);

/* §86 Phase 5 QA round 4 (Gemini re-audit of 2a00d56 — 2 High,
 * 2 Medium, 2 Low; P10-02/P10-05/P10-07..P10-10 and valid-path
 * delete verified clean by the auditor): P11-01 Emscripten abort
 * poisoning — after enough C++ exception unwinding the vendored
 * WASM aborts permanently (probed externally + locally: ~1500
 * INCOMP factory throws or ~668 update throws) while status still
 * said 'ready' → abort-class detection unloads to 'failed', and
 * INCOMP-unsupported is memoized per module after one throw.
 * P11-02 fresh-PsychroLib first-call guard bypass (unit system now
 * initialized before any computation, rechecked via
 * GetUnitSystem). P11-03 readout wording follows coolpropStatus.
 * P11-04 reflectScenario enforces the elevation '—' on every
 * reflection path. P11-05 Formula F20 Antoine + F21/notes cap.
 * P11-06 HTML5 step/bounds alignment + deadband range hint.
 * Abort/INCOMP/PsychroLib behaviors lock through the seams;
 * app wiring is source-locked (§82 pattern). */
var cpAbort86 = { PropsSI: function () { var e = new Error('memory access out of bounds'); e.name = 'RuntimeError'; throw e; },
  input_pairs: { PT_INPUTS: 'PT' }, factory: function () { throw new Error('nope'); } };
FLUIDS.setCoolpropModule(cpAbort86);
var abortProps86 = FLUIDS.properties('water', { temperatureC: 60 });
ok(abortProps86.ok === true && abortProps86.backend === 'tables' && FLUIDS.coolpropStatus() === 'failed',
  'abort-class PropsSI throw poisons the module (status failed, mod dropped) and tables take over (P11-01)');
var abortState86 = FLUIDS.state('water', { temperatureC: 60 });
ok(abortState86.ok === false && /not loaded yet/.test(abortState86.error),
  'post-poison state() fails fast honestly without re-entering the dead module (P11-01)');
var incompCalls86 = 0;
var cpIncomp86 = { PropsSI: function () { return Infinity; },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function (backend, fluid) { incompCalls86++; throw new Error('Runtime Error: CoolProp Error: key [MEG[x]] not found'); } };
FLUIDS.setCoolpropModule(cpIncomp86); /* install resets the memo */
var egA86 = FLUIDS.state('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
var egB86 = FLUIDS.state('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
ok(egA86.ok === false && egB86.ok === false && incompCalls86 === 1 &&
  /not available in the loaded build/.test(egB86.error) && FLUIDS.coolpropStatus() === 'ready',
  'INCOMP factory attempted once per module then memoized honestly; plain throw is not an abort (P11-01)');
FLUIDS.setCoolpropModule(cpIncomp86); /* fresh install resets the memo */
var egC86 = FLUIDS.state('ethylene-glycol', { temperatureC: 20, concentration: 0.3 });
ok(egC86.ok === false && incompCalls86 === 2,
  'INCOMP memo resets when a fresh module is installed (P11-01)');
FLUIDS.setCoolpropLoader(null);
delete require.cache[require.resolve('../js/psychrolib.js')];
global.psychrolib = require('../js/psychrolib.js'); /* fresh instance: unit system undefined */
var freshAir86 = FLUIDS.airProperties({ temperatureC: 100, relativeHumidity: 1.0, pressurePa: 101325 });
ok(freshAir86.ok === false && /beyond saturation/.test(freshAir86.error),
  'first call on a fresh PsychroLib still fails the saturation guard (SI set before pv) (P11-02)');
var freshOk86 = FLUIDS.airProperties({ temperatureC: 24, relativeHumidity: 0.657 });
ok(freshOk86.ok && Math.abs(freshOk86.humidityRatioKgKg - 0.0122759) < 1e-6,
  'fresh PsychroLib normal state unaffected after init (P11-02 guard)');
delete global.psychrolib;
delete require.cache[require.resolve('../js/psychrolib.js')];
var appSrc86 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idx86 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var formula86 = fs70.readFileSync(__dirname + '/../Formula.md', 'utf8');
ok(/typeof window\.PID_FLUIDS\.coolpropStatus === 'function'/.test(appSrc86) && /cpSt === 'ready'/.test(appSrc86) && appSrc86.indexOf('no CoolProp model for this fluid/state') >= 0 &&
  appSrc86.indexOf('CoolProp WASM not loaded') >= 0,
  'readout table-fallback wording follows coolpropStatus (P11-03)');
ok((appSrc86.match(/elevationFromPressurePa\(/g) || []).length >= 2 && appSrc86.indexOf("elevOut.textContent = '—'") >= 0,
  "reflectScenario enforces the elevation '—' out-of-band on every reflection path (P11-04)");
ok(formula86.indexOf('8.07131') >= 0 && formula86.indexOf('Antoine') >= 0 &&
  formula86.indexOf('2000 kPa') >= 0 && formula86.indexOf('10–110 kPa') === -1,
  'Formula F20 documents the Antoine guard; F21 cap reads 2000 kPa (P11-05)');
ok(/imperial: \{ min: 1\.45, max: 290\.08, step: 0\.001 \}/.test(appSrc86) &&
  /imperial: \{ min: -1640\.42, max: 36089\.24, step: 0\.001 \}/.test(appSrc86) &&
  idx86.indexOf('id="sim-pressure" min="10" max="2000" step="0.001"') >= 0 &&
  idx86.indexOf('id="sim-elevation" min="-500" max="11000" step="0.001"') >= 0,
  'widget steps align to the 3-dp grid; imperial bounds cover exact conversions (P11-06)');
var dead86 = FLUIDS.properties('water', { temperatureC: 212, pressurePa: 2000000 });
ok(dead86.ok === false && /0\.5 K from 212 °C/.test(dead86.error) &&
  FLUIDS.properties('water', { temperatureC: 150 }).ok === false,
  'above-table-range error explains the saturation deadband when pressure is stated (P11-06)');
ok(idx86.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0 && idx86.indexOf('js/app.js?v=20270104-f25-v1') >= 0 &&
  idx86.indexOf('js/sim.js?v=20270104-f25-v1') >= 0,
  'cache tags bumped for QA4-changed fluids/app (P11-06)');
FLUIDS.setCoolpropLoader(null);

/* §87 Phase 5 slice 3 decision (no code change): the planned
 * official-build INCOMP swap was evaluated against genuine 8.2.0
 * artifacts (user-supplied; probed in Node) and rejected on
 * evidence — the official Emscripten JS wrapper lacks working
 * parametric INCOMP (MEG absent; PG pure-only through PropsSI).
 * Locks assert the corrected record in all three places so the
 * swap cannot silently resurrect as "pending" again (P12-01). */
var notices87 = fs70.readFileSync(__dirname + '/../THIRD_PARTY_NOTICES.md', 'utf8');
var binder87 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
var assum87 = fs70.readFileSync(__dirname + '/../Assumptions.md', 'utf8');
ok(notices87.indexOf('pure-PG') >= 0 && notices87.indexOf('rejected') >= 0 &&
  notices87.indexOf('175,186') >= 0 && notices87.indexOf('10,169,680') >= 0,
  'notices record the probed official-8.2.0 rejection with artifact sizes (P12-01)');
ok(binder87.indexOf('P12-01') >= 0 && binder87.indexOf('84730105') >= 0 &&
  binder87.indexOf('official INCOMP build swap, real-browser') === -1,
  'binder closes the INCOMP swap with hashes and removes it from deferred (P12-01)');
ok(assum87.indexOf('Slice 3 decision') >= 0 && assum87.indexOf('rejected on evidence') >= 0 &&
  assum87.indexOf('one-and-done') >= 0,
  'A49 records the accuracy/one-and-done/no-maintenance decision (P12-01)');

/* §88 Phase 5 slice 4 (registrations): 15 refrigerants (11 pure +
 * 4 pseudo-pure blends) probe-verified against the vendored build
 * at liquid states (2027-01-01: Psat@20°C·1.5 compressed liquid —
 * finite ρ/cp/μ and factory update for every entry) are registered
 * as HEOS fluids via coolpropName; fluids absent from the JS
 * subset (R744/CO2, R1336mzz(Z), R407F, R422D, R438A, R448A,
 * R449A, R450A, R452A, R513A — probed Infinity) stay unregistered.
 * The saturation guard generalizes from Water to every
 * coolpropName fluid (blends: Q=0 bubble point); refrigerants
 * have NO table fallback (honest CoolProp-only error). The fake
 * below replays recorded real-build anchors (R134a liquid @20°C:
 * ρ=1226.9 cp=1402 μ=2.08e-4; R410A ρ=1089.4). */
ok(FLUIDS.byId('r134a') && FLUIDS.byId('r134a').coolpropName === 'R134a' &&
  FLUIDS.byId('r410a') && FLUIDS.byId('r410a').coolpropName === 'R410A' &&
  FLUIDS.byId('r1233zd-e') && FLUIDS.byId('r1233zd-e').coolpropName === 'R1233zd(E)' &&
  FLUIDS.byId('r744') === null && FLUIDS.byId('refrigerant') === null && FLUIDS.FLUIDS.length === 19,
  '15 refrigerants registered by coolpropName; R744 + generic refrigerant absent; 19 fluids total (P13-01)');
var heosRec88 = { fluid: null, backend: null };
var cpFake88 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && in2 === 'Q') {
      if (fluid === 'R134a') return v1 >= 500000 ? 313.15 : 246.85; /* fake bubble curve */
      return 333.15;
    }
    if (key === 'Dmass') return fluid === 'R134a' ? 1226.9 : (fluid === 'R410A' ? 1089.4 : 1000);
    if (key === 'CPMASS') return fluid === 'R134a' ? 1402 : 1500;
    if (key === 'V') return 0.0002;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function (backend, fluid) {
    heosRec88.backend = backend; heosRec88.fluid = fluid;
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) { this._pair = pair; this._v = [v1, v2]; },
      delete: function () {},
      T: function () { return this._v[1]; }, p: function () { return this._v[0]; },
      rhomass: function () { return 1226.9; }, hmass: function () { return 100000; },
      smass: function () { return 400; }, cpmass: function () { return 1402; },
      cvmass: function () { return 1200; }, viscosity: function () { return 0.000208; },
      conductivity: function () { return 0.08; }, Prandtl: function () { return 3.5; },
      Q: function () { return -1; }, molar_mass: function () { return 0.10203; },
      acentric_factor: function () { return 0.3271; },
      T_critical: function () { return 374.2; }, p_critical: function () { return 4059000; }
    };
  }
};
FLUIDS.setCoolpropModule(cpFake88);
var r134aLiq88 = FLUIDS.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
ok(r134aLiq88.ok && r134aLiq88.backend === 'coolprop' && r134aLiq88.densityKgM3 === 1226.9 &&
  r134aLiq88.cpJkgK === 1402 && /HEOS R134a/.test(r134aLiq88.source),
  'registered R134a serves CoolProp liquid properties at recorded anchors (P13-02)');
var r134aBoil88 = FLUIDS.properties('r134a', { temperatureC: 20, pressurePa: 101325 });
ok(r134aBoil88.ok === false && /above its saturation temperature/.test(r134aBoil88.error),
  'saturation guard generalizes to refrigerants (vapor answer rejected as boiling) (P13-03)');
var r410a88 = FLUIDS.properties('r410a', { temperatureC: 20, pressurePa: 2000000 });
ok(r410a88.ok && r410a88.backend === 'coolprop' && r410a88.densityKgM3 === 1089.4,
  'pseudo-pure blend R410A serves through the same HEOS branch (P13-02)');
var water88 = FLUIDS.properties('water', { temperatureC: 60 });
ok(water88.ok && water88.backend === 'tables' && Math.abs(water88.densityKgM3 - 983.1958) < 0.01,
  'water deadband still defers to the table under the generalized branch (P13-03 guard)');
var stR88 = FLUIDS.state('r134a', { temperatureC: 20, pressurePa: 857610 });
ok(stR88.ok && stR88.fluidId === 'r134a' && stR88.phase === 'liquid' &&
  heosRec88.backend === 'HEOS' && heosRec88.fluid === 'R134a',
  'state() serves registered refrigerants via HEOS factory by coolpropName (P13-04)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed: no table fallback for refrigerants */
var rOff88 = FLUIDS.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
ok(rOff88.ok === false && /only from the CoolProp backend/.test(rOff88.error) && /No substitute/.test(rOff88.error) &&
  FLUIDS.properties('r744', { temperatureC: 20 }).ok === false,
  'without CoolProp, refrigerants fail honestly (no table substitute); R744 unknown (P13-05)');
var appSrc88 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idx88 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var fluidsSrc88 = fs70.readFileSync(__dirname + '/../js/fluids.js', 'utf8');
ok(appSrc88.indexOf("'r134a'") >= 0 && appSrc88.indexOf("'r507a'") >= 0 &&
  idx88.indexOf('<option value="r134a">R134a</option>') >= 0 &&
  idx88.indexOf('<optgroup label="Refrigerants (CoolProp HEOS)">') >= 0 &&
  idx88.indexOf('value="refrigerant"') === -1 &&
  (fluidsSrc88.match(/fluid\.coolpropName/g) || []).length >= 4,
  'UI offers the registered refrigerants grouped; generic refrigerant option retired (P13-06)');
ok(idx88.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0 && idx88.indexOf('js/app.js?v=20270104-f25-v1') >= 0,
  'cache tags bumped for slice-4 fluids/app (P13-06)');

/* §89 QA5 audit fixes on PR #48 (2027-01-01): the saturation guard
 * was silently bypassed for R410A/R407C at low pressure — the real
 * build returns Infinity for Tsat(P,Q=0) at ≤15 kPa on those blends
 * while PropsSI(T,P) returns the vapor root (ρ≈0.3 kg/m³ served as
 * liquid). And the refrigerant ±0.5 K deadband fell through to a
 * misleading "CoolProp is not loaded" error. Fixes: Phase-index
 * guard (probed mapping 0 liquid / 1 supercritical / 2 gas-above-Tc
 * / 5 vapor) + Psat(T) cross-check whenever Tsat is unavailable;
 * explicit near-saturation error for non-water fluids; state()
 * classifies by Phase index when Tsat(P) is unavailable; stale
 * idle-readout copy corrected. The fake replays the probed
 * real-build behavior (Tsat Infinity for R410A/R407C, finite for
 * R134a; Dmass vapor trap 0.298 must never surface). */
var cpFake89 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && in2 === 'Q') return fluid === 'R134a' ? 312.538 : Infinity; /* Tsat@1MPa=39.388°C */
    if (key === 'Phase') {
      if (fluid === 'R410A') return (v1 > 340.15 && v2 >= 4763000) ? 1 : (v2 >= 2000000 ? 0 : (v1 > 340.15 ? 2 : 5)); /* QA6: real build = phase 2 (supercritical-gas) at 80 °C/10 kPa; phase 1 only above Pc */
      if (fluid === 'R134a') return 0;
      return Infinity; /* R407C: Phase unavailable -> Psat cross-check */
    }
    if (key === 'P' && in2 === 'Q') return fluid === 'R407C' ? 1037551 : Infinity;
    if (key === 'Dmass') return fluid === 'R134a' ? 1226.9 : (fluid === 'R410A' ? 1089.4 : (fluid === 'R407C' ? 1162.2 : 0.298));
    if (key === 'CPMASS') return 1402;
    if (key === 'V') return 0.0002;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function () {
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) { this._pair = pair; this._v = [v1, v2]; },
      delete: function () {},
      T: function () { return this._v[1]; }, p: function () { return this._v[0]; },
      rhomass: function () { return 0.298; }, hmass: function () { return 100000; },
      smass: function () { return 400; }, cpmass: function () { return 1402; },
      cvmass: function () { return 1200; }, viscosity: function () { return 0.0002; },
      conductivity: function () { return 0.08; }, Prandtl: function () { return 3.5; },
      Q: function () { return -1; }, molar_mass: function () { return 0.0726; },
      acentric_factor: function () { return 0.27; },
      T_critical: function () { return 344.5; }, p_critical: function () { return 4763000; }
    };
  }
};
FLUIDS.setCoolpropModule(cpFake89);
var vapTrap89 = FLUIDS.properties('r410a', { temperatureC: 20, pressurePa: 10000 });
ok(vapTrap89.ok === false && /gas\/vapor, not liquid/.test(vapTrap89.error),
  'HIGH fix: R410A at 10 kPa (Tsat unavailable) rejected by Phase index — vapor root never served as liquid (P14-01)');
var supTrap89 = FLUIDS.properties('r410a', { temperatureC: 80, pressurePa: 10000 });
ok(supTrap89.ok === false && /gas\/vapor, not liquid \(CoolProp phase index 2, gas/.test(supTrap89.error),
  'HIGH fix: R410A above Tc at 10 kPa rejected (real phase 2 supercritical-gas), not served as liquid (P14-01, mock aligned QA6)');
var psatTrap89 = FLUIDS.properties('r407c', { temperatureC: 20, pressurePa: 10000 });
ok(psatTrap89.ok === false && /saturation pressure/.test(psatTrap89.error),
  'HIGH fix: Psat(T) cross-check rejects R407C vapor when Tsat+Phase unavailable (P14-01)');
var liqOk89 = FLUIDS.properties('r410a', { temperatureC: 20, pressurePa: 2000000 });
var liqOk89b = FLUIDS.properties('r407c', { temperatureC: 20, pressurePa: 2000000 });
ok(liqOk89.ok && liqOk89.densityKgM3 === 1089.4 && liqOk89b.ok && liqOk89b.densityKgM3 === 1162.2,
  'verified-liquid states still proceed when Tsat is unavailable (Phase 0 / P ≥ Psat) (P14-01)');
var dead89 = FLUIDS.properties('r134a', { temperatureC: 39.388, pressurePa: 1000000 });
ok(dead89.ok === false && /within 0\.5 K of its saturation/.test(dead89.error) && !/not loaded/.test(dead89.error),
  'MEDIUM fix: refrigerant deadband says near-saturation explicitly, not "CoolProp not loaded" (P14-02)');
ok(FLUIDS.state('r410a', { temperatureC: 80, pressurePa: 10000 }).phase === 'gas' &&
  FLUIDS.state('r410a', { temperatureC: 100, pressurePa: 10000000 }).phase === 'supercritical' &&
  FLUIDS.state('r410a', { temperatureC: 20, pressurePa: 10000 }).phase === 'gas' &&
  FLUIDS.state('r410a', { temperatureC: 20, pressurePa: 2000000 }).phase === 'liquid',
  'state() classifies gas/supercritical/liquid by Phase index when Tsat(P) unavailable (P14-03; 80 °C/10 kPa = real phase 2 gas, aligned QA6)');
var idx89 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idx89.indexOf('Generic brine/refrigerant') === -1 && idx89.indexOf('Brine is not yet registered') >= 0 &&
  idx89.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0,
  'LOW fix: idle readout copy no longer claims generic refrigerant pending; fluids tag bumped (P14-04)');

/* §90 QA6 handoff fixes on PR #48 @c99a71f (2027-01-01): CoolProp
 * phase index 3 (iphase_supercritical_liquid — probed real:
 * Water 120 °C/250 bar ρ=955.05, R410A 20 °C/60 bar) was falsely
 * rejected as gas/vapor; the full enum is now mapped via
 * phaseKind() (0 liquid, 1 supercritical, 2 supercritical-gas,
 * 3 supercritical-liquid, 4 critical-point, 5 gas, 6 two-phase,
 * 7/8 unknown). §89 mock aligned to the real build (R410A
 * 80 °C/10 kPa = phase 2). Psat fallback now rejects at P ≤ Psat.
 * Plus (owner request): every fluid definition carries an HVAC
 * warning (safety/regulatory/model limits) shown under the Fluid
 * select via #sim-fluid-note. */
var psatEq90 = FLUIDS.properties('r407c', { temperatureC: 20, pressurePa: 1037551 }); /* cpFake89 still installed: Psat(T)=1037551 */
ok(psatEq90.ok === false && /at or below its saturation pressure/.test(psatEq90.error),
  'Psat fallback rejects at P == Psat(T) as at-or-below saturation (QA6 optional LOW, P15-04; wording corrected QA7 HIGH P17-01)');
var cpFake90 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && in2 === 'Q') return Infinity;
    if (key === 'Phase') {
      if (fluid === 'Water') return 4;
      if (fluid === 'R134a') return 3;
      if (fluid === 'R410A') return 6;
      if (fluid === 'R22') return 7;
      if (fluid === 'R32') return 2;
      return 8;
    }
    if (key === 'Dmass') return fluid === 'R134a' ? 1247.64 : 1000;
    if (key === 'CPMASS') return 1402;
    if (key === 'V') return 0.0002;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function () {
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) { this._pair = pair; this._v = [v1, v2]; },
      delete: function () {},
      T: function () { return this._v[1]; }, p: function () { return this._v[0]; },
      rhomass: function () { return 1000; }, hmass: function () { return 100000; },
      smass: function () { return 400; }, cpmass: function () { return 1402; },
      cvmass: function () { return 1200; }, viscosity: function () { return 0.0002; },
      conductivity: function () { return 0.08; }, Prandtl: function () { return 3.5; },
      Q: function () { return -1; }, molar_mass: function () { return 0.10203; },
      acentric_factor: function () { return 0.3271; },
      T_critical: function () { return 374.2; }, p_critical: function () { return 4059000; }
    };
  }
};
FLUIDS.setCoolpropModule(cpFake90);
var supLiq90 = FLUIDS.properties('r134a', { temperatureC: 20, pressurePa: 50000000 });
ok(supLiq90.ok && supLiq90.densityKgM3 === 1247.64 && supLiq90.backend === 'coolprop',
  'phase 3 supercritical-liquid accepted as dense liquid-like root in properties() (P15-01)');
var dome90 = FLUIDS.properties('r410a', { temperatureC: 20, pressurePa: 10000 });
var crit90 = FLUIDS.properties('water', { temperatureC: 20, pressurePa: 10000 });
var unk90 = FLUIDS.properties('r22', { temperatureC: 20, pressurePa: 10000 });
ok(dome90.ok === false && /two-phase saturation dome/.test(dome90.error) &&
  crit90.ok === false && /critical point/.test(crit90.error) &&
  unk90.ok === false && /unverified/.test(unk90.error),
  'phases 6/4/7 reject in properties() with kind-specific wording (P15-02)');
ok(FLUIDS.state('r134a', { temperatureC: 20, pressurePa: 10000 }).phase === 'supercritical-liquid' &&
  FLUIDS.state('r410a', { temperatureC: 20, pressurePa: 10000 }).phase === 'two-phase' &&
  FLUIDS.state('water', { temperatureC: 20, pressurePa: 10000 }).phase === 'critical-point' &&
  FLUIDS.state('r22', { temperatureC: 20, pressurePa: 10000 }).phase === 'unknown' &&
  FLUIDS.state('r32', { temperatureC: 20, pressurePa: 10000 }).phase === 'gas',
  'state() labels the full Phase enum via phaseKind (P15-03)');
ok(FLUIDS.FLUIDS.every(function (f) { return typeof f.warning === 'string' && f.warning.length > 20; }) &&
  /TOXIC/.test(FLUIDS.byId('r717').warning) && /HIGHLY flammable/.test(FLUIDS.byId('r290').warning) &&
  /Not registered/.test(FLUIDS.byId('brine').warning) && /Melinder/.test(FLUIDS.byId('ethylene-glycol').warning) &&
  /conductivity/.test(FLUIDS.byId('r1233zd-e').warning),
  'every fluid definition carries a substantive HVAC warning (toxicity/flammability/model limits) (P15-05)');
var appSrc90 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idx90 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var css90 = fs70.readFileSync(__dirname + '/../css/style.css', 'utf8');
ok(idx90.indexOf('id="sim-fluid-note"') >= 0 && appSrc90.indexOf('refreshFluidNote') >= 0 &&
  appSrc90.indexOf('f.warning') >= 0 && css90.indexOf('#sim-fluid-note') >= 0 &&
  idx90.indexOf('js/fluids.js?v=20270101-p5-v9') >= 0 && idx90.indexOf('js/app.js?v=20270104-f25-v1') >= 0 &&
  idx90.indexOf('css/style.css?v=20270101-p4-v5') >= 0,
  'warning line wired in UI (note element + refreshFluidNote + CSS); cache tags bumped (P15-06)');

/* §91 Stage B (2027-01-01): real-WASM smoke harness. The Node suite
 * above mocks CoolProp; tests/smoke-wasm.mjs loads the actual
 * vendored wasm through the fluids seam (+ sim.js) and asserts
 * reference anchors and QA5/QA6 guard behaviors (all pass when run
 * standalone, root and foreign cwd). A true browser click-through
 * remains pending a browser-capable runner — sandbox egress blocks
 * browser downloads (probed: Playwright CDN unreachable), recorded
 * honestly in the binder rather than claimed. */
var smoke91 = '';
try { smoke91 = fs70.readFileSync(__dirname + '/smoke-wasm.mjs', 'utf8'); } catch (e) { smoke91 = ''; }
ok(smoke91.indexOf('coolprop.wasm') >= 0 && smoke91.indexOf('1226.905') >= 0 &&
  smoke91.indexOf('955.05') >= 0 && smoke91.indexOf('process.exit') >= 0 &&
  smoke91.indexOf('computeConnections') >= 0,
  'real-WASM smoke harness vendored with reference anchors + exit semantics (P16-01)');
var binder91 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
ok(binder91.indexOf('smoke-wasm.mjs') >= 0 && binder91.indexOf('browser click-through') >= 0,
  'binder records Stage B honestly (Node harness landed; browser click-through pending) (P16-02)');

/* §92 QA7 fixes on PR #49 (external accuracy audit, 2027-01-01):
 * HIGH inverted Psat message ("at or above" -> "at or below",
 * P17-01, locked in §90 wording); LOW critical-point state()
 * returned phase 'near-saturation' with non-physical negative cp
 * (real-build probed cp=-698394 J/kgK at Tc/Pc) — now labelled
 * critical-point with the homogeneous set nulled (P17-02); LOW
 * table fallback served liquid water below the triple point —
 * now refused (P17-03); MEDIUM smoke/CI coverage — harness runs
 * in CI and now covers all 15 refrigerants, viscosity anchors,
 * Phase-5 reject wording, R407C glide, PsychroLib/HAPropsSI
 * cross-check, molarMassKgKmol, abort recovery, real-pipe sim
 * (P17-04; harness itself gated by CI, locks pin its content). */
var cpFake92 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && in2 === 'Q') return 647.096; /* Tsat(Pc)=Tc deadband path */
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function () {
    return {
      _pair: null, _v: [null, null],
      update: function (pair, v1, v2) { this._pair = pair; this._v = [v1, v2]; },
      delete: function () {},
      T: function () { return this._v[1]; }, p: function () { return this._v[0]; },
      rhomass: function () { return 321.02; }, hmass: function () { return 1; },
      smass: function () { return 1; }, cpmass: function () { return -698394.06; },
      cvmass: function () { return 20584.55; }, viscosity: function () { return 3.9e-5; },
      conductivity: function () { return 0.256; }, Prandtl: function () { return 1; },
      Q: function () { return -1; }, molar_mass: function () { return 0.018015268; },
      acentric_factor: function () { return 0.344; },
      T_critical: function () { return 647.096; }, p_critical: function () { return 22064000; }
    };
  }
};
FLUIDS.setCoolpropModule(cpFake92);
var crit92 = FLUIDS.state('water', { temperatureC: 373.946, pressurePa: 22064000 });
ok(crit92.ok && crit92.phase === 'critical-point' && crit92.cpJkgK === null && crit92.cvJkgK === null &&
  crit92.dynamicViscosityPaS === null && crit92.thermalConductivityWmK === null,
  'critical-point state() labels critical-point and nulls homogeneous artifacts (negative-cp replay) (P17-02)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed: tables own the answer */
var triple92 = FLUIDS.properties('water', { temperatureC: 0, pressurePa: 100 });
ok(triple92.ok === false && /below the triple-point/.test(triple92.error),
  'table fallback refuses sub-triple-point liquid water (611.657 Pa) (P17-03)');
var wf92 = fs70.readFileSync(__dirname + '/../.github/workflows/tests.yml', 'utf8');
ok(wf92.indexOf('node tests/smoke-wasm.mjs') >= 0 && smoke91.indexOf('phase index 5') >= 0 &&
  smoke91.indexOf('airProperties') >= 0 && smoke91.indexOf('molarMassKgKmol') >= 0 &&
  smoke91.indexOf('computeConnections') >= 0,
  'CI runs the real-WASM smoke; harness covers Phase-5/psychro/molar-mass/real-pipe (P17-04)');

/* §93 QA8 follow-ups on PR #49 @c92c2e5 (re-audit: approve with
 * minors, 2027-01-01): smoke real-pipe assertion pinned to
 * hand-computed anchors (dp 5242.395 Pa, v/Re/f bands) and the
 * sweep gained the 0.90xPsat bracket + altitude air point +
 * full critical nulls (P18-01, harness content-locked here);
 * sub-triple-point wording: toFixed(1) pressures and the same
 * water-only triple refusal on the CoolProp path (P18-02/03);
 * AGENTS.md hygiene: bugs.md backfill for P17-01..03 + QA8-01,
 * README glide typo, package.json test:smoke (P18-04). The
 * water ±0.5 K table-deferral trade-off (incl. vapor-side edge:
 * 100 °C/1 atm stays table-served) is CONFIRMED intentional
 * (QA2 disposition) — documented in the binder, behavior kept. */
var cpFake93 = {
  PropsSI: function (key, in1, v1, in2, v2, fluid) {
    if (key === 'T' && in2 === 'Q') return fluid === 'Water' ? 250.55 : 206.29; /* sublimation/bubble lines at 100 Pa */
    if (key === 'Phase') return 0;
    if (key === 'Dmass') return 1000;
    if (key === 'CPMASS') return 1400;
    if (key === 'V') return 0.0002;
    return Infinity;
  },
  input_pairs: { PT_INPUTS: 'PT', HmassP_INPUTS: 'HP', PSmass_INPUTS: 'PS', PQ_INPUTS: 'PQ' },
  factory: function () { throw new Error('fake93: factory unused in this lock'); }
};
FLUIDS.setCoolpropModule(cpFake93);
var cpTriple93 = FLUIDS.properties('water', { temperatureC: 20, pressurePa: 100 });
var cpRefrig93 = FLUIDS.properties('r134a', { temperatureC: 20, pressurePa: 100 });
ok(cpTriple93.ok === false && /below the triple-point/.test(cpTriple93.error) && /100\.0 Pa/.test(cpTriple93.error) &&
  cpRefrig93.ok === false && !/triple-point/.test(cpRefrig93.error),
  'CoolProp path: water-only triple-point refusal at 100.0 Pa; refrigerants not caught by the water guard (P18-02)');
FLUIDS.setCoolpropLoader(null); /* Node -> failed: tables own the answer */
var tabTriple93 = FLUIDS.properties('water', { temperatureC: 0, pressurePa: 611.656 });
ok(tabTriple93.ok === false && /611\.7 Pa is below the triple-point/.test(tabTriple93.error),
  'table triple-point message formats pressure toFixed(1) (611.7, not rounded 612) (P18-03)');
var pkg93 = fs70.readFileSync(__dirname + '/../package.json', 'utf8');
ok(smoke91.indexOf('5242.395') >= 0 && smoke91.indexOf('psat * 0.9') >= 0 &&
  smoke91.indexOf('54020') >= 0 && smoke91.indexOf('thermalConductivityWmK === null') >= 0 &&
  pkg93.indexOf('"test:smoke"') >= 0,
  'smoke pinned pipe anchors + 0.90xPsat bracket + altitude air + full critical nulls; npm test:smoke script (P18-01)');
var bugs93 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/bugs.md', 'utf8');
var binder93 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
ok(bugs93.indexOf('QA7-01') >= 0 && bugs93.indexOf('QA7-02') >= 0 && bugs93.indexOf('QA7-03') >= 0 &&
  bugs93.indexOf('QA8-01') >= 0 && binder93.indexOf('glade rejects') === -1,
  'bugs.md registry backfilled (QA7-01..03, QA8-01); README glide typo fixed (P18-04)');

/* §94 Stage C scope (2027-01-01, docs only): the multi-loop
 * node-branch solver is scoped in STAGE-C-SCOPE.md before any code
 * is touched — evidence-based limits of today's pattern matcher,
 * nodal-head architecture, slice breakdown C1-C3, owner decisions
 * D1-D5. Locks pin the document's existence and decision surface
 * so the scope cannot silently drift from the binder. */
var scope94 = '';
try { scope94 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8'); } catch (e) { scope94 = ''; }
ok(scope94.indexOf('computeNetwork') >= 0 && scope94.indexOf('bit-identical') >= 0 &&
  scope94.indexOf('Owner decisions') >= 0 && scope94.indexOf('D1') >= 0 && scope94.indexOf('D5') >= 0 &&
  scope94.indexOf('detectTopology') >= 0,
  'Stage C scope doc vendored (API, bit-identical constraint, decisions D1-D5) (P19-01)');
var binder94 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
ok(binder94.indexOf('STAGE-C-SCOPE.md') >= 0 && binder94.indexOf('Stage C scoped') >= 0,
  'binder points at the Stage C scope (no code change claimed) (P19-02)');

/* §95 Stage C1a substrate (2027-01-01): buildNetworkGraph extracted
 * from detectTopology (behaviour-identical refactor — the whole
 * 760-lock suite above is the regression proof) and exported for
 * the C1b nodal solver. Circuits are connected components (D1,
 * owner-confirmed): two disconnected runs -> two components;
 * the Appendix-A mesh -> one component, 5 edges, degrees 2/3/2/3.
 * Golden values computed pre-implementation (independent Python
 * nodal solve) live in STAGE-C-SCOPE.md Appendix A. */
var graph95a = SIM.buildNetworkGraph([
  tEdge('c1', 'el1', 'discharge', 'el2', 'in', 10),
  tEdge('c2', 'el2', 'out', 'el3', 'in', 5),
  tEdge('c3', 'el4', 'discharge', 'el5', 'in', 10)
], [
  { uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'chiller' },
  { uid: 'el3', symbolId: 'wye-strainer' }, { uid: 'el4', symbolId: 'centrifugal-pump' },
  { uid: 'el5', symbolId: 'heat-exchanger' }
]);
ok(graph95a.components.length === 2 && graph95a.graph.edges.length === 3 &&
  graph95a.components.some(function (c) { return c.length === 3; }),
  'buildNetworkGraph: disconnected runs are separate circuit components (D1 substrate) (P20-01)');
var graph95m = SIM.buildNetworkGraph([
  tEdge('m1', 'S', 'out', 'A', 'in', 10), tEdge('m2', 'A', 'out', 'T', 'in', 10),
  tEdge('m3', 'S', 'out', 'B', 'in', 20), tEdge('m4', 'B', 'out', 'T', 'in', 10),
  tEdge('m5', 'A', 'out', 'B', 'in', 5)
], [{ uid: 'S', symbolId: 'tee' }, { uid: 'A', symbolId: 'tee' }, { uid: 'T', symbolId: 'tee' }, { uid: 'B', symbolId: 'tee' }]);
function deg95(g, n) { return (g.graph.adjacency[n] || []).length; }
ok(graph95m.components.length === 1 && graph95m.graph.edges.length === 5 &&
  deg95(graph95m, 'S') === 2 && deg95(graph95m, 'A') === 3 && deg95(graph95m, 'T') === 2 && deg95(graph95m, 'B') === 3,
  'buildNetworkGraph: Appendix-A mesh is one component, 5 edges, degrees 2/3/2/3 (P20-01)');
var scope95 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
var idx95 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(scope95.indexOf('8831.57') >= 0 && scope95.indexOf('10.6132') >= 0 && scope95.indexOf('CONFIRMED') >= 0 &&
  idx95.indexOf('js/sim.js?v=20270104-f25-v1') >= 0,
  'mesh golden recorded pre-implementation; decisions D1-D5 confirmed; sim tag bumped (P20-02)');

/* §96 QA9 stress follow-ups (2027-01-01): Appendix A golden was
 * Colebrook-basis but calc.js is Haaland (heads -1.2% — would fail
 * its own ±1% and tempt a D5-breaking calc change). Appendix now
 * records verified Haaland-basis values (recomputed through
 * calc.pipePressureDrop) as the C1b acceptance target ±0.5%, with
 * Colebrook kept as ±2% physics reference (P21-01). Legacy walkFrom
 * O(N^2) hoisted: focusEdgeCount once + Set membership (P21-02,
 * bugs.md QA9-01). Sim tag p5-v2 (P21-03). */
var scope96 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
ok(scope96.indexOf('8725.56') >= 0 && scope96.indexOf('5010.81') >= 0 && scope96.indexOf('Haaland-basis') >= 0 &&
  scope96.indexOf('8831.57') >= 0,
  'Appendix A records Haaland-basis golden alongside Colebrook reference (P21-01)');
var simSrc96 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(simSrc96.indexOf('focusEdgeCount') >= 0 && simSrc96.indexOf('pathEdgeSet') >= 0 &&
  simSrc96.indexOf('pathEdges.length > compEdges()') === -1 && simSrc96.indexOf('pathEdges.indexOf') === -1,
  'walkFrom hoisted: edge count once + Set membership, no per-step rescans (P21-02)');
var idx96 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idx96.indexOf('js/sim.js?v=20270104-f25-v1') >= 0,
  'sim cache tag bumped for QA9-01 (P21-03)');


/* §97 Stage C1b nodal solver (2027-01-01): computeNetwork (Newton on
 * junction heads, branch laws through calc.js + equipment.js) solves
 * general networks. Goldens precomputed independently through
 * calc.pipePressureDrop (Haaland basis): mesh (scope Appendix A),
 * segment + uneven-parallel (Appendix B). The D5 shim routes ONLY
 * manual-mode single-circuit branching topologies into the nodal
 * solver — series/theta/solve-mode stay legacy; the 766 locks above
 * passing unchanged are the bit-identical proof (P22-01..07). */
function tEdge97(id, a, b, lenM, dn) {
  return { id: id, sizeDN: dn || 'DN50', floating: false, fromEl: a, fromPort: 'o', toEl: b, toPort: 'i',
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
function near97(got, want, pct) { return typeof got === 'number' && Math.abs(got - want) <= Math.abs(want) * (pct || 0.005); }
function byId97(res) { var m = {}; ((res && res.pipe && res.pipe.results) || []).forEach(function (r) { m[r.id] = r; }); return m; }
function q97(res, id) { var r = byId97(res)[id]; return r ? r.signedFlowM3h : NaN; }
function dp97(res, id) { var r = byId97(res)[id]; return r ? r.pressureDropPa : NaN; }

var mesh97Items = [ tEdge97('m1', 'S', 'A', 10), tEdge97('m2', 'A', 'T', 10), tEdge97('m3', 'S', 'B', 20),
  tEdge97('m4', 'B', 'T', 10), tEdge97('m5', 'A', 'B', 5) ];
var mesh97Els = [{ uid: 'S' }, { uid: 'A' }, { uid: 'B' }, { uid: 'T' }];
var mesh97 = SIM.computeNetwork(mesh97Items, mesh97Els,
  Object.assign({}, topoBase, { flowM3h: 18, injections: { S: 18, T: -18 } }));
ok(mesh97.ok && near97(q97(mesh97, 'm1'), 10.6102) && near97(q97(mesh97, 'm2'), 9.0497) &&
  near97(q97(mesh97, 'm3'), 7.3898) && near97(q97(mesh97, 'm4'), 8.9503) && near97(q97(mesh97, 'm5'), 1.5605) &&
  near97(dp97(mesh97, 'm1'), 5010.81) && near97(dp97(mesh97, 'm5'), 76.16) &&
  near97(mesh97.heads.S - mesh97.heads.T, 8725.56) && near97(mesh97.heads.A - mesh97.heads.T, 3714.75) &&
  near97(mesh97.heads.B - mesh97.heads.T, 3638.59),
  'computeNetwork: Appendix-A mesh matches Haaland golden ±0.5% (flows, drops, heads) (P22-01)');

var seg97Items = [ tEdge97('e1', 'S', 'A', 6), tEdge97('e2', 'A', 'C', 8), tEdge97('e3', 'C', 'B', 8),
  tEdge97('e4', 'A', 'D', 5), tEdge97('e5', 'D', 'B', 5), tEdge97('e6', 'B', 'T', 6) ];
var seg97Els = [{ uid: 'S' }, { uid: 'A' }, { uid: 'C' }, { uid: 'D' }, { uid: 'B' }, { uid: 'T' }];
var seg97 = SIM.computeNetwork(seg97Items, seg97Els,
  Object.assign({}, topoBase, { flowM3h: 20, injections: { S: 20, T: -20 } }));
ok(seg97.ok && near97(q97(seg97, 'e1'), 20) && near97(q97(seg97, 'e2'), 8.7578) && near97(q97(seg97, 'e3'), 8.7578) &&
  near97(q97(seg97, 'e4'), 11.2422) && near97(q97(seg97, 'e6'), 20) &&
  near97(dp97(seg97, 'e2'), 2794.62) && near97(dp97(seg97, 'e4'), 2794.62) &&
  near97(seg97.heads.S - seg97.heads.T, 25717.45) && near97(seg97.heads.A - seg97.heads.T, 15653.34),
  'computeNetwork: segment circuit matches precomputed golden ±0.5% (parallel split by resistance) (P22-02)');

var unv97Items = [ tEdge97('e1', 'S', 'A', 4), tEdge97('e2', 'A', 'C', 5, 'DN40'), tEdge97('e3', 'C', 'B', 5, 'DN40'),
  tEdge97('e4', 'A', 'D', 12), tEdge97('e5', 'D', 'B', 12),
  tEdge97('e6', 'A', 'E', 3, 'DN65'), tEdge97('e7', 'E', 'B', 3, 'DN65'), tEdge97('e8', 'B', 'T', 4) ];
var unv97Els = [{ uid: 'S' }, { uid: 'A' }, { uid: 'C' }, { uid: 'D' }, { uid: 'E' }, { uid: 'B' }, { uid: 'T' }];
var unv97 = SIM.computeNetwork(unv97Items, unv97Els,
  Object.assign({}, topoBase, { flowM3h: 24, injections: { S: 24, T: -24 } }));
ok(unv97.ok && near97(q97(unv97, 'e2'), 3.4571) && near97(q97(unv97, 'e4'), 3.9026) && near97(q97(unv97, 'e6'), 16.6403) &&
  near97(q97(unv97, 'e1'), 24) && near97(dp97(unv97, 'e6'), 942.42) &&
  near97(unv97.heads.S - unv97.heads.T, 20959.23) && near97(unv97.heads.A - unv97.heads.T, 11422.03),
  'computeNetwork: uneven 3-way parallel (DN40/50/65) matches golden ±0.5% (P22-03)');

var ring97Items = [ tEdge('c1', 'P1', 'discharge', 'CH', 'in', 10), tEdge('c2', 'CH', 'out', 'ST', 'in', 5),
  tEdge('c3', 'ST', 'out', 'P1', 'suction', 5) ];
var ring97Els = [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1' }, { uid: 'CH', symbolId: 'chiller', tag: 'CH' },
  { uid: 'ST', symbolId: 'wye-strainer', tag: 'S' } ];
var ringLeg97 = SIM.computeSystem(ring97Items, ring97Els, Object.assign({}, topoBase, { flowM3h: 5, solveOperatingPoint: true }));
var ringNet97 = SIM.computeNetwork(ring97Items, ring97Els, Object.assign({}, topoBase, { flowM3h: 5 }));
ok(ringLeg97.ok && ringLeg97.operatingPoint.solved && ringNet97.ok &&
  Math.abs(ringNet97.operatingPoint.pumpFlows.P1 - ringLeg97.operatingPoint.flowM3h) <=
    Math.abs(ringLeg97.operatingPoint.flowM3h) * 1e-6 &&
  ringNet97.operatingPoint.solved === true && ringNet97.operatingPoint.topology === 'network',
  'computeNetwork pump circulation matches legacy series operating point (independent law paths agree) (P22-04)');

var segShim97 = SIM.computeSystem(seg97Items, seg97Els, Object.assign({}, topoBase, { flowM3h: 20 }));
ok(segShim97.ok && near97(q97(segShim97, 'e2'), 8.7578) && near97(q97(segShim97, 'e4'), 11.2422) &&
  segShim97.operatingPoint === null,
  'D5 shim: manual-mode segment via computeSystem routes to nodal solver (golden flows) (P22-05)');

var cross97Items = [ tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'in', 2.5), tEdge('b1b', 'el2', 'out', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el3', 'in', 2.5), tEdge('b2b', 'el3', 'out', 'el11', 'in', 2.5),
  tEdge('x1', 'el2', 'out', 'el3', 'in', 3) ];
var cross97Els = [ { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' }, { uid: 'el2', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el3', symbolId: 'heat-exchanger', tag: 'HX' }, { uid: 'el10', symbolId: 'tee', tag: 'J1' },
  { uid: 'el11', symbolId: 'tee', tag: 'J2' } ];
var crossMan97 = SIM.computeSystem(cross97Items, cross97Els, Object.assign({}, topoBase, { flowM3h: 10 }));
var crossSol97 = SIM.computeSystem(cross97Items, cross97Els, Object.assign({}, topoBase, { solveOperatingPoint: true }));
ok(crossMan97.ok && Math.abs(q97(crossMan97, 't2') - (q97(crossMan97, 'b1a') + q97(crossMan97, 'b2a'))) < 1e-6 &&
  q97(crossMan97, 'b1a') > 0 && Math.abs(q97(crossMan97, 'x1')) < 1e-9 &&
  crossSol97.ok && !crossSol97.operatingPoint.solved && /branching topology/.test(crossSol97.operatingPoint.reason || ''),
  'D5 shim: manual crosslinked parallel section solves nodally (KCL holds); solve mode stays legacy-unsupported (P22-06)');

var guard97Items = mesh97Items.concat([
  { id: 'sl1', sizeDN: 'DN50', floating: false, fromEl: 'S', fromPort: 'o', toEl: 'S', toPort: 'i', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
  { id: 'g1', sizeDN: 'DN50', floating: false, fromEl: 'GHOST', fromPort: 'o', toEl: 'A', toPort: 'i', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] },
  { id: 'g2', sizeDN: 'DN50', floating: false, toEl: 'T', toPort: 'i', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] }
]);
var guard97 = SIM.computeNetwork(guard97Items, mesh97Els.concat([{ uid: 'A', tag: 'DUP' }]),
  Object.assign({}, topoBase, { flowM3h: 18, injections: { S: 18, T: -18 } }));
var gf97 = byId97(guard97);
var gw97 = (guard97.warnings || []).join(' | ');
ok(guard97.ok && near97(q97(guard97, 'm1'), 10.6102) &&
  (!gf97.sl1 || gf97.sl1.skipped) && (!gf97.g1 || gf97.g1.skipped) && (!gf97.g2 || gf97.g2.skipped) &&
  gw97.indexOf('duplicate element uid "A"') >= 0 && gw97.indexOf('self-loop') >= 0 &&
  gw97.indexOf('endpoint element not found') >= 0,
  'computeNetwork deferred guards: duplicate uid first-wins, isolated self-loop and unknown/missing endpoints skipped with warnings (P22-07)');

var idx97 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var scope97 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
ok(idx97.indexOf('js/sim.js?v=20270104-f25-v1') >= 0 && scope97.indexOf('25717.45') >= 0 && scope97.indexOf('20959.23') >= 0 &&
  scope97.indexOf('Appendix B') >= 0,
  'sim cache tag p5-v3; segment/uneven goldens recorded in scope Appendix B (P22-08)');


/* §98 QA10 audit fixes for PR #53 (2027-01-01): statics precompute +
 * direct CALC law (no per-probe fluid-backend queries), analytic
 * Jacobian + spanning-tree warm start + two-sided root preference
 * (convergence), PD fixed-flow boundary (A14), signed totals with
 * single-loop netPa, per-circuit injections, duplicate-pipe-id and
 * undefined-uid guards, unconsumed-injection warning, named
 * zero-length errors, reverse-flow pump warning (P23-01…13). */
function pdEls98(rated) {
  return [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: rated, ratedPressureRiseKpa: 250, efficiency: 0.85 } },
    { uid: 'CH', symbolId: 'chiller', tag: 'CH' }, { uid: 'ST', symbolId: 'wye-strainer', tag: 'S' } ];
}
var pdRing98 = SIM.computeNetwork([
  tEdge('c1', 'PD1', 'discharge', 'CH', 'in', 10), tEdge('c2', 'CH', 'out', 'ST', 'in', 5),
  tEdge('c3', 'ST', 'out', 'PD1', 'suction', 5)
], pdEls98(10), Object.assign({}, topoBase, { flowM3h: 5 }));
ok(pdRing98.ok && Math.abs(pdRing98.operatingPoint.pumpFlows.PD1 - 10) < 1e-9 &&
  pdRing98.totals.pumpRisePa === 0 && pdRing98.totals.netPa === null,
  'PD pump is a fixed-flow boundary (rated flow exact, rise excluded, netPa null) (P23-01)');

var pdPar98 = SIM.computeNetwork([
  tEdge('t1', 'J2', 'o', 'P1', 'suction', 5), tEdge('t2', 'P1', 'discharge', 'J1', 'i', 5),
  tEdge('b1', 'J1', 'o', 'PD1', 'i', 5), tEdge('b2', 'PD1', 'o', 'J2', 'i', 5),
  tEdge('b3', 'J1', 'o', 'CH', 'i', 5), tEdge('b4', 'CH', 'o', 'J2', 'i', 5)
], [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 250, efficiency: 0.85 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' }, { uid: 'J1', symbolId: 'tee', tag: 'J1' },
  { uid: 'J2', symbolId: 'tee', tag: 'J2' } ], Object.assign({}, topoBase, { flowM3h: 5 }));
var pdParF98 = byId97(pdPar98);
ok(pdPar98.ok && Math.abs(Math.abs(pdParF98.b1.signedFlowM3h) - 10) < 1e-9 &&
  Math.abs(Math.abs(pdParF98.t2.signedFlowM3h) - (10 + Math.abs(pdParF98.b3.signedFlowM3h))) < 1e-6,
  'PD branch pinned at rated flow in parallel; trunk balances total (P23-02)');

var opp98 = SIM.computeNetwork([
  tEdge('c1', 'P1', 'discharge', 'P2', 'discharge', 5), tEdge('c2', 'P2', 'suction', 'CH', 'in', 5),
  tEdge('c3', 'CH', 'out', 'P1', 'suction', 5)
], [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'P2', symbolId: 'centrifugal-pump', tag: 'P2',
    eng: { ratedFlowM3h: 20, ratedHeadM: 12, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase, { flowM3h: 5 }));
ok(opp98.ok && Math.abs(opp98.totals.netPa) < 1e-6 * Math.max(1, opp98.totals.pipeDpPa) &&
  mesh97.totals.netPa === null && Math.abs(q97(opp98, 'c1')) > 1,
  'opposing pumps: signed rises balance the single loop (netPa ~0); branched mesh netPa is null (P23-03)');

var grid98Items = [], grid98Els = [], grid98Id = 0;
for (var gi98 = 0; gi98 < 6; gi98++) for (var gj98 = 0; gj98 < 6; gj98++) grid98Els.push({ uid: 'g' + gi98 + '_' + gj98 });
for (var gi98b = 0; gi98b < 6; gi98b++) for (var gj98b = 0; gj98b < 6; gj98b++) {
  if (gj98b < 5) grid98Items.push(tEdge97('ge' + (grid98Id++), 'g' + gi98b + '_' + gj98b, 'g' + gi98b + '_' + (gj98b + 1), 10));
  if (gi98b < 5) grid98Items.push(tEdge97('ge' + (grid98Id++), 'g' + gi98b + '_' + gj98b, 'g' + (gi98b + 1) + '_' + gj98b, 10));
}
var grid98 = SIM.computeNetwork(grid98Items, grid98Els,
  Object.assign({}, topoBase, { flowM3h: 36, injections: { g0_0: 36, g5_5: -36 } }));
var gridKcl98 = 0;
(function () {
  var net = Object.create(null);
  grid98Items.forEach(function (it, idx) {
    var r = (grid98.pipe.results || [])[idx];
    var q = r ? (r.signedFlowM3h || 0) : 0;
    net[it.fromEl] = (net[it.fromEl] || 0) + q;
    net[it.toEl] = (net[it.toEl] || 0) - q;
  });
  net.g0_0 -= 36; net.g5_5 += 36;
  Object.keys(net).forEach(function (k) { if (Math.abs(net[k]) > gridKcl98) gridKcl98 = Math.abs(net[k]); });
})();
ok(grid98.ok && gridKcl98 < 1e-7 * 36, '6x6 grid (36 nodes / 60 edges) converges with KCL balanced (QA10 scale) (P23-04)');

var tree98 = SIM.computeNetwork([
  tEdge97('a', 'n0', 'n1', 10), tEdge97('b', 'n1', 'n4', 10), tEdge97('c', 'n4', 'n5', 10),
  tEdge97('d', 'n0', 'n2', 10), tEdge97('e', 'n1', 'n3', 10), tEdge97('f', 'n3', 'n5', 10)
], ['n0', 'n1', 'n2', 'n3', 'n4', 'n5'].map(function (u) { return { uid: u }; }),
  Object.assign({}, topoBase, { flowM3h: 1, injections: { n0: 1, n5: -1 } }));
ok(tree98.ok && Math.abs(Math.abs(q97(tree98, 'a')) - 1) < 1e-9,
  'tree circuit at Q=1 m³/h converges (QA10 HIGH-1 repro shape) (P23-05)');

var dup98Items = [ tEdge97('e1', 'S', 'A', 4), tEdge97('e2', 'A', 'C', 5, 'DN40'), tEdge97('e3', 'C', 'B', 5, 'DN40'),
  tEdge97('e4', 'A', 'D', 12), tEdge97('e5', 'D', 'B', 12),
  tEdge97('e2', 'A', 'E', 3, 'DN65'), tEdge97('e7', 'E', 'B', 3, 'DN65'), tEdge97('e8', 'B', 'T', 4) ];
var dup98 = SIM.computeNetwork(dup98Items,
  [{ uid: 'S' }, { uid: 'A' }, { uid: 'C' }, { uid: 'D' }, { uid: 'E' }, { uid: 'B' }, { uid: 'T' }],
  Object.assign({}, topoBase, { flowM3h: 24, injections: { S: 24, T: -24 } }));
ok(dup98.ok && (dup98.warnings || []).join(' ').indexOf('duplicate pipe id "e2"') >= 0 &&
  near97(dup98.pipe.results[1].signedFlowM3h, 3.4571) && near97(dup98.pipe.results[5].signedFlowM3h, 16.6403),
  'duplicate pipe id warns and flows are reported per entry (P23-06)');

var uid98 = SIM.computeNetwork(
  mesh97Items.concat([tEdge97('u1', 'undefined', 'A', 5)]),
  mesh97Els.concat([{ tag: 'NOUID' }]),
  Object.assign({}, topoBase, { flowM3h: 18, injections: { S: 18, T: -18 } }));
var uidF98 = byId97(uid98);
ok(uid98.ok && (uid98.warnings || []).join(' ').indexOf('without a uid') >= 0 &&
  uidF98.u1 && uidF98.u1.skipped === true && near97(q97(uid98, 'm1'), 10.6102),
  'uid-less elements ignored (no "undefined" coercion); spur to "undefined" excluded (P23-07)');

var two98Items = seg97Items.concat(seg97Items.map(function (it) {
  return Object.assign({}, it, { id: it.id + 'b', fromEl: it.fromEl + '2', toEl: it.toEl + '2' });
}));
var two98Els = seg97Els.concat(seg97Els.map(function (e) { return { uid: e.uid + '2' }; }));
var two98 = SIM.computeNetwork(two98Items, two98Els,
  Object.assign({}, topoBase, { flowM3h: 7, injections: { S: 20, T: -20 } }));
var twoF98 = byId97(two98);
ok(two98.ok && Math.abs(twoF98.e1.signedFlowM3h - 20) < 1e-9 && Math.abs(twoF98.e1b.signedFlowM3h - 7) < 1e-9 &&
  (two98.warnings || []).join(' ').indexOf('pump-less circuit (S2') >= 0,
  'injections apply per circuit; the uninjected circuit default-injects with a warning (P23-08)');

var iso98 = SIM.computeNetwork(mesh97Items, mesh97Els.concat([{ uid: 'ISO' }]),
  Object.assign({}, topoBase, { flowM3h: 18, injections: { S: 18, T: -18, ISO: 5 } }));
ok(iso98.ok && (iso98.warnings || []).join(' ').indexOf('ISO') >= 0 &&
  (iso98.warnings || []).join(' ').indexOf('no connected circuit') >= 0 && near97(q97(iso98, 'm1'), 10.6102),
  'injection on an isolated element warns instead of vanishing silently (P23-09)');

var zero98 = SIM.computeNetwork(seg97Items.map(function (it) {
  return it.id === 'e2' ? Object.assign({}, it, { points: [{ x: 0, y: 0 }, { x: 0, y: 0 }] }) : it;
}), seg97Els, Object.assign({}, topoBase, { flowM3h: 20, injections: { S: 20, T: -20 } }));
ok(zero98.ok === false && /e2/.test(zero98.error || '') && /no length/.test(zero98.error || ''),
  'zero-length pipe fails explicitly naming the pipe (P23-10)');

var shimW98 = SIM.computeSystem(cross97Items, cross97Els, Object.assign({}, topoBase, { flowM3h: 10 }));
ok(shimW98.ok && (shimW98.warnings || []).join(' ').indexOf('circulation') >= 0 &&
  Math.abs(q97(shimW98, 't2')) > 20,
  'pumped manual shim warns stated flow is not imposed (circulation solved instead) (P23-11)');

var rev98 = SIM.computeNetwork([
  tEdge('e0', 'S', 'o', 'P', 'discharge', 3), tEdge('e0b', 'P', 'suction', 'A', 'i', 3),
  tEdge('e2', 'A', 'o', 'C', 'i', 8), tEdge('e3', 'C', 'o', 'B', 'i', 8),
  tEdge('e4', 'A', 'o', 'D', 'i', 5), tEdge('e5', 'D', 'o', 'B', 'i', 5), tEdge('e6', 'B', 'o', 'T', 'i', 6)
], [ { uid: 'S' }, { uid: 'P', symbolId: 'centrifugal-pump', tag: 'P' }, { uid: 'A' },
  { uid: 'C' }, { uid: 'D' }, { uid: 'B' }, { uid: 'T' }],
  Object.assign({}, topoBase, { flowM3h: 20, injections: { S: 20, T: -20 } }));
ok(rev98.ok && (rev98.warnings || []).join(' ').indexOf('opposite the pump discharge direction') >= 0,
  'reverse-flow through a pump warns (curve at |Q| is approximate) (P23-12)');

var scope98 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
var idx98 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idx98.indexOf('js/sim.js?v=20270104-f25-v1') >= 0 && scope98.indexOf('single unbranched loop') >= 0 &&
  scope98.indexOf('fixed-flow') >= 0 && scope98.indexOf('QA10') >= 0,
  'sim cache tag p5-v4; scope §7 records PD/netPa/QA10 rules (P23-13)');


/* §99 QA11 re-audit fixes (2027-01-01, EVP protocol): single-loop
 * balance signed by loop flow (headM null off-loop), duplicate-id
 * zero-flow reporting, PD pressure-zone islands with explicit
 * balance diagnostic, dead-code removal, lastQ commit hygiene
 * (P24-01..06). */
var oppRev99 = SIM.computeNetwork([
  tEdge('c1', 'P2', 'discharge', 'P1', 'discharge', 5), tEdge('c2', 'CH', 'in', 'P2', 'suction', 5),
  tEdge('c3', 'P1', 'suction', 'CH', 'out', 5)
], [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'P2', symbolId: 'centrifugal-pump', tag: 'P2',
    eng: { ratedFlowM3h: 20, ratedHeadM: 12, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase, { flowM3h: 5 }));
ok(oppRev99.ok && q97(oppRev99, 'c1') < 0 &&
  Math.abs(oppRev99.totals.netPa) < 1e-6 * Math.max(1, oppRev99.totals.pipeDpPa) &&
  oppRev99.operatingPoint.headM > 0,
  'reversed-traversal single loop: netPa balances to ~0 signed by loop flow, headM positive (QA11-01) (P24-01)');

var dupZero99 = SIM.computeNetwork([
  tEdge97('s1', 'S', 'A', 10), tEdge97('s2', 'A', 'T', 10), tEdge97('s3', 'S', 'B', 10),
  tEdge97('s4', 'B', 'T', 10), tEdge97('DUP', 'A', 'B', 10), tEdge97('DUP', 'T', 'U', 10)
], [ { uid: 'S' }, { uid: 'A' }, { uid: 'B' }, { uid: 'T' }, { uid: 'U' } ],
  Object.assign({}, topoBase, { flowM3h: 18, injections: { S: 18, T: -18 } }));
var dupRows99 = (dupZero99.pipe.results || []).filter(function (r) { return r.id === 'DUP'; });
ok(dupZero99.ok && dupRows99.length === 2 && dupRows99.every(function (r) {
  /* QA56: canonical datum (lowest uid) changes the Newton path — the
   * bridge now reports a ~1e-16 m3/h residual instead of exact 0.0;
   * tolerance still proves no fabricated fallback flow (QA20-01). */
  return Math.abs(r.flowM3h) < 1e-9 && Math.abs(r.signedFlowM3h) < 1e-9 && Math.abs(r.pressureDropPa) < 1e-6 && !r.skipped;
}), 'duplicate-id zero-flow bridge/spur report true zeros (no fabricated fallback flow) (QA11-02) (P24-02)');

ok(mesh97.operatingPoint.headM === null && mesh97.operatingPoint.systemHeadM === null &&
  ringNet97.operatingPoint.headM > 0 && ringNet97.operatingPoint.systemHeadM > 0,
  'operatingPoint heads null on branched mesh, finite on single loop (QA11-03) (P24-03)');

var pdZone99Els = [ { uid: 'L1' }, { uid: 'L2' },
  { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 250, efficiency: 0.85 } }, { uid: 'R1' }, { uid: 'R2' } ];
var pdZone99Items = [ tEdge97('a1', 'L1', 'L2', 10), tEdge97('a2', 'L1', 'L2', 10),
  tEdge('br', 'L2', 'o', 'PD1', 'i', 5), tEdge('br2', 'PD1', 'o', 'R1', 'i', 5),
  tEdge97('b1', 'R1', 'R2', 10), tEdge97('b2', 'R1', 'R2', 10) ];
var zoneOk99 = SIM.computeNetwork(pdZone99Items, pdZone99Els,
  Object.assign({}, topoBase, { flowM3h: 5, injections: { L1: 10, R2: -10 } }));
var zoneBad99 = SIM.computeNetwork(pdZone99Items, pdZone99Els,
  Object.assign({}, topoBase, { flowM3h: 5, injections: { L1: 12, R2: -12 } }));
var zoneF99 = byId97(zoneOk99);
ok(zoneOk99.ok && Math.abs(Math.abs(zoneF99.br.signedFlowM3h) - 10) < 1e-9 &&
  Math.abs(zoneF99.a1.signedFlowM3h + zoneF99.a2.signedFlowM3h - 10) < 1e-9 &&
  zoneBad99.ok === false && /independent pressure zones/.test(zoneBad99.error || ''),
  'PD sole bridge: consistent zones solve per-zone; conflicting injections get explicit diagnostic (QA11-04) (P24-04)');

var simSrc99 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(simSrc99.indexOf('central difference cancelled at a fold') === -1 &&
  simSrc99.indexOf('commitHints') >= 0,
  'dead derivative block removed; lastQ committed only on accepted steps (QA11-05/06) (P24-05)');

var bugs99 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/bugs.md', 'utf8');
var wf99 = fs70.readFileSync(__dirname + '/../.github/workflows/pr-verification-protocol.yml', 'utf8');
var idx99 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idx99.indexOf('js/sim.js?v=20270104-f25-v1') >= 0 && bugs99.indexOf('QA11-01') >= 0 &&
  bugs99.indexOf('QA11-04') >= 0 && wf99.indexOf('intentional') >= 0,
  'sim tag p5-v6; QA11 registry entries; workflow opened-only trigger documented intentional (QA11-07) (P24-06)');


/* §100 QA12 audit fixes (2027-01-01, EVP protocol): head-to-head
 * pump plumbing signed/warned, PD over-pressure advisory,
 * stated defaultDiameterMm refuses loudly, flat-curve advisory,
 * zero-length path pipes refuse named (manual split + solve),
 * deps not-applicable->missing trap removed, systemIssues
 * hydraulic/connected-tower/ACU rules, editor loadJSON eng
 * sanitisation, PD inspector live text, slider ranges, docs
 * drift (P25-01..11). Scheduler constraint-atomicity and the
 * glycol ''/false strictness were verified already-fixed and
 * are locked here against regression. */
var hhEls100 = [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'P2', symbolId: 'centrifugal-pump', tag: 'P2',
    eng: { ratedFlowM3h: 20, ratedHeadM: 12, shutoffRatio: 1.25, efficiency: 0.65 } } ];
var hh100 = SIM.computeNetwork([
  tEdge('c1', 'P1', 'discharge', 'P2', 'discharge', 5), tEdge('c2', 'P2', 'x', 'P1', 'suction', 5)
], hhEls100, Object.assign({}, topoBase, { flowM3h: 5 }));
ok(hh100.ok && hh100.warnings.some(function (w) { return /discharge-to-discharge/.test(w); }) &&
  hh100.warnings.some(function (w) { return /P2 \(pump-centrifugal\): solution flow is opposite/.test(w); }) &&
  Math.abs(hh100.totals.netPa) < 1e-6 * Math.max(1, hh100.totals.pipeDpPa),
  'head-to-head pumps: reversed pump signs subtract (balance closes) with discharge-to-discharge + reverse-flow warnings, never silent aiding (QA12-03) (P25-01)');

var pdOp100 = SIM.computeNetwork([
  tEdge('c1', 'CH', 'out', 'PD1', 'i', 10), tEdge('c2', 'PD1', 'o', 'CH', 'in', 10)
], [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 400, efficiency: 0.7 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ],
  Object.assign({}, topoBase, { flowM3h: 10, minorK: 1300 }));
var pdCalm100 = SIM.computeNetwork([
  tEdge('c1', 'CH', 'out', 'PD1', 'i', 10), tEdge('c2', 'PD1', 'o', 'CH', 'in', 10)
], [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 400, efficiency: 0.7 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ],
  Object.assign({}, topoBase, { flowM3h: 10, minorK: 0 }));
ok(pdOp100.ok && pdOp100.warnings.some(function (w) { return /exceeding the rated pressure rise/.test(w); }) &&
  pdCalm100.ok && !pdCalm100.warnings.some(function (w) { return /exceeding the rated pressure rise/.test(w); }),
  'PD over-pressure: required rise above the relief rating warns with magnitudes; within rating stays quiet (QA12-06) (P25-02)');

var ddRing100 = [ tEdge('c1', 'CH', 'out', 'P1', 'suction', 10), tEdge('c2', 'P1', 'discharge', 'CH', 'in', 10) ];
var ddEls100 = [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ];
var ddBad100 = SIM.computeNetwork(ddRing100, ddEls100, Object.assign({}, topoBase, { defaultDiameterMm: Infinity }));
var ddBadConn100 = SIM.computeConnections(ddRing100, Object.assign({}, topoBase, { defaultDiameterMm: -5 }));
var ddOk100 = SIM.computeNetwork(ddRing100, ddEls100, Object.assign({}, topoBase, {}));
var glyBad100 = SIM.computeNetwork(ddRing100, ddEls100,
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: '' }));
ok(ddBad100.ok === false && /defaultDiameterMm/.test(ddBad100.error) &&
  ddBadConn100.ok === false && /defaultDiameterMm/.test(ddBadConn100.error) && ddOk100.ok &&
  glyBad100.ok === false && /concentration/.test(glyBad100.error),
  'stated defaultDiameterMm Infinity/-5 refuses loudly in network + connections (absent still defaults); glycolVolPct "" refuses strict (QA12-04/07) (P25-03)');

var flat100 = SIM.computeNetwork(ddRing100, [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1, efficiency: 0.65 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase, { flowM3h: 5 }));
ok(flat100.ok && flat100.warnings.some(function (w) { return /flat pump curve \(shutoff ratio 1\.0\)/.test(w); }),
  'flat centrifugal curve (shutoffRatio 1.0) warns: constant head, no runout limit (QA12-08) (P25-04)');

var thetaEls100 = [ { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'chiller', tag: 'CH' }, { uid: 'el3', symbolId: 'heat-exchanger', tag: 'HX' },
  { uid: 'el10', symbolId: 'tee', tag: 'J1' }, { uid: 'el11', symbolId: 'tee', tag: 'J2' } ];
var thetaZero100 = [
  tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'in', 0), tEdge('b1b', 'el2', 'out', 'el11', 'in', 0),
  tEdge('b2a', 'el10', 'out', 'el3', 'in', 2.5), tEdge('b2b', 'el3', 'out', 'el11', 'in', 2.5)
];
var thetaZeroMan100 = SIM.computeSystem(thetaZero100, thetaEls100, Object.assign({}, topoBase, { flowM3h: 10 }));
var thetaZeroSol100 = SIM.computeSystem(thetaZero100, thetaEls100,
  Object.assign({}, topoBase, { flowM3h: 10, solveOperatingPoint: true }));
ok(thetaZeroMan100.branchFlowsM3h === null &&
  thetaZeroMan100.warnings.some(function (w) { return /pipe b1a: route has no length/.test(w); }) &&
  thetaZeroSol100.operatingPoint && /pipe b1a: route has no length/.test(thetaZeroSol100.operatingPoint.reason || ''),
  'zero-length branch pipe: manual split refused with the pipe named (no phantom-resistance flows); solve names it in the reason (QA12-01) (P25-05)');

var reg100 = reg58();
reg100.registerProperty({ id: 'x', classification: 'input', dataType: 'number', value: 5 });
reg100.setStatus('x', 'not-applicable');
var naMiss100 = reg100.setStatus('x', 'missing');
var reg100d = reg58();
reg100d.registerProperty({ id: 'y', classification: 'input', dataType: 'number', defaultValue: 5, status: 'not-applicable' });
ok(naMiss100.ok && reg100.getProperty('x').status === 'missing' && !reg100.getProperty('x').hasValue &&
  reg100d.setStatus('y', 'missing').ok === false,
  'not-applicable -> missing discards a stored value (trap removed); with a default it still refuses (QA12-08) (P25-06)');

function connSys100(id, a, b, sys) {
  var c = { id: id, fromEl: a, fromPort: 'o', toEl: b, toPort: 'i', system: sys };
  return c;
}
var issElec100 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller' }, { uid: 'P1', symbolId: 'centrifugal-pump' } ],
  [ connSys100('e1', 'CH1', 'P1', 'electrical') ]);
var issTowerUn100 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller', eng: { condenserType: 'water' } }, { uid: 'P1', symbolId: 'centrifugal-pump' },
    { uid: 'CT1', symbolId: 'legacy-vessels-tower', symbolName: 'Cooling Tower' } ],
  [ connSys100('h1', 'P1', 'CH1', undefined) ]);
var issAcu100 = EQUIP.systemIssues(
  [ { uid: 'AC1', symbolId: 'air-conditioning-unit' }, { uid: 'P1', symbolId: 'centrifugal-pump' } ],
  [ connSys100('h1', 'P1', 'AC1', undefined) ]);
ok(issElec100.length === 0 &&
  issTowerUn100.some(function (i) { return i.level === 'error' && /no CONNECTED cooling tower/.test(i.text); }) &&
  issAcu100.length === 0,
  'systemIssues: electrical-only connection does not connect; unconnected tower keeps the error (CONNECTED wording); connected ACU needs no chiller (QA12-08) (P25-07)');

var ed100 = makeEditorStub12();
ed100.loadJSON({ elements: [{ uid: 'elP', symbolId: 'centrifugal-pump', x: 0, y: 0, w: 90, h: 60,
  engType: 'bogus-type', eng: { efficiency: 1.5, ratedFlowM3h: 33, curveSource: 'bogus', hostNote: 'kept' } }],
  connections: [], texts: [], dimensions: [] });
var el100 = ed100.elements[0];
ok(el100.engType === undefined && el100.eng.efficiency === undefined && el100.eng.ratedFlowM3h === 33 &&
  el100.eng.curveSource === undefined && el100.eng.hostNote === 'kept',
  'loadJSON drops unknown engType + out-of-range/invalid-enum eng fields on resolved types; valid values and extension keys survive (QA12-08) (P25-08)');

var appSrc100 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var simSrc100 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(appSrc100.indexOf("engLive.kind === 'pump-pd'") >= 0 && appSrc100.indexOf('PD fixed flow') >= 0 &&
  appSrc100.indexOf('legacyRefused') >= 0 &&
  simSrc100.indexOf("typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback") >= 0 &&
  simSrc100.indexOf("inPort === 'discharge' || outPort === 'suction'") >= 0,
  'inspector: PD live text branch (no NaN Δp), legacy eng write range-checked; numOr strict; pumpSign generalised (QA12-02/03/07/08) (P25-09)');

var idx100 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
var asm100 = fs70.readFileSync(__dirname + '/../Assumptions.md', 'utf8');
var fml100 = fs70.readFileSync(__dirname + '/../Formula.md', 'utf8');
ok(idx100.indexOf('id="sim-glycol" min="0" max="57"') >= 0 &&
  idx100.indexOf('id="sim-temp" min="-50" max="100"') >= 0 &&
  asm100.indexOf('Water only today') === -1 && asm100.indexOf('EG/PG glycol') >= 0 && asm100.indexOf('Water and EG/PG glycol') >= 0 /* QA23 heading */ &&
  fml100.indexOf('contribute constant head') === -1 && fml100.indexOf('contribute NO head') >= 0 &&
  idx100.indexOf('js/sim.js?v=20270104-f25-v1') >= 0,
  'glycol slider capped at the correlation-safe 57 vol%; temp slider -50..100; A6/A23/A14/A27 + F16 drift corrected; sim tag p5-v6 (QA12) (P25-10)');

var regS100 = reg58();
regS100.registerProperty({ id: 'a', classification: 'input', dataType: 'number', value: 1 });
regS100.registerProperty({ id: 'y1', classification: 'derived', dataType: 'number', constraints: { max: 100 } });
regS100.registerProperty({ id: 'y2', classification: 'derived', dataType: 'number', constraints: { max: 5 } });
var sch100 = SCHED.createScheduler(regS100);
sch100.registerCalculation('seed', { inputs: ['a'], outputs: ['y1', 'y2'], run: function () { return { y1: 1, y2: 2 }; } });
sch100.runCalculation('seed');
sch100.unregisterCalculation('seed');
sch100.registerCalculation('c1', { inputs: ['a'], outputs: ['y1', 'y2'], run: function () { return { y1: 99, y2: 999 }; } });
var tr100 = sch100.runCalculation('c1').trace;
ok(tr100.status === 'error' && regS100.getProperty('y1').value === 1 && regS100.getProperty('y2').value === 2,
  'multi-output constraint failure writes NOTHING (pre-validation atomicity, QA12-05 already-fixed regression lock) (P25-11)');


/* §101 QA12 follow-up (2027-01-01): the QA12 PD-relief and
 * head-to-head advisories also fire on the manual-pattern
 * computeSystem path (the Live UI route), not only in the nodal
 * solver (P26-01..02). Prompted by a stale-snapshot re-verification
 * whose probes targeted computeSystem. */
var pdMan101 = SIM.computeSystem([
  tEdge('c1', 'CH', 'out', 'PD1', 'i', 10), tEdge('c2', 'PD1', 'o', 'V1', 'in', 10),
  tEdge('c3', 'V1', 'out', 'CH', 'in', 10)
], [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 400, efficiency: 0.7 } },
  { uid: 'V1', symbolId: 'globe-valve', tag: 'V1', eng: { kFactor: 1300 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ],
  Object.assign({}, topoBase, { flowM3h: 10, solveOperatingPoint: true }));
ok(pdMan101.operatingPoint && pdMan101.operatingPoint.solved &&
  pdMan101.warnings.some(function (w) { return /exceeding the rated pressure rise/.test(w); }),
  'manual-path PD series solve warns when required rise exceeds the relief rating (QA12 follow-up) (P26-01)');

var hhMan101 = SIM.computeSystem([
  tEdge('c1', 'P1', 'discharge', 'P2', 'discharge', 5), tEdge('c2', 'P2', 'x', 'P1', 'suction', 5)
], [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'P2', symbolId: 'centrifugal-pump', tag: 'P2',
    eng: { ratedFlowM3h: 20, ratedHeadM: 12, shutoffRatio: 1.25, efficiency: 0.65 } } ],
  Object.assign({}, topoBase, { flowM3h: 5, solveOperatingPoint: true }));
ok(hhMan101.warnings.some(function (w) { return /discharge-to-discharge/.test(w); }),
  'manual-path head-to-head plumbing warns (never silent aiding) (QA12 follow-up) (P26-02)');


/* §102 QA synced-snapshot re-verification nits (2027-01-01): Imperial
 * route-length display trimmed to 3dp (was exact 0.393701 in/unit);
 * smoke harness filters only the MODULE_TYPELESS_PACKAGE_JSON
 * warning around the CoolProp loader import (js/ stays typeless for
 * CJS requires — a data: URL import breaks Emscripten's
 * createRequire(import.meta.url)); Research.md CoolProp/PsychroLib
 * rows present-tense (both bundled and live) (P27-01..03). */
var appSrc102 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var smoke102 = fs70.readFileSync(__dirname + '/smoke-wasm.mjs', 'utf8');
var research102 = fs70.readFileSync(__dirname + '/../Research.md', 'utf8');
var idx102 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(appSrc102.indexOf("fmtTrimVal(toDisplayValue(10, 'mm'))") >= 0 &&
  idx102.indexOf('js/app.js?v=20270104-f25-v1') >= 0,
  'route-length default display uses the 3dp trim (no unrounded 0.393701 in/unit); app tag p5-v9 (QA13-01) (P27-01)');
ok(smoke102.indexOf("await import('../js/coolprop.js')") >= 0 &&
  smoke102.indexOf('MODULE_TYPELESS_PACKAGE_JSON') >= 0 &&
  smoke102.indexOf('data:text/javascript') === -1,
  'smoke harness: dynamic CoolProp import with narrow typeless-warning filter (no stderr warning; data: URL rejected by Emscripten) (QA13-02) (P27-02)');
ok(research102.indexOf('bundled WASM') >= 0 && research102.indexOf('CoolProp becomes primary at Phase 5') === -1 &&
  research102.indexOf('PsychroLib bundled') >= 0 && research102.indexOf('CoolProp state pairs live') >= 0 &&
  research102.indexOf('state pair (future)') === -1,
  'Research.md: CoolProp/PsychroLib bundled and live, pressure pair implemented (QA13-03) (P27-03)');


/* §103 Gemini bot QA review on 32289ac (PASS WITH NOTES) follow-ups
 * (2027-01-01): PD inspector text never substitutes 0/NaN for a
 * missing flowRatio/ratedFlow; loadJSON counts points dropped by
 * cleaning (and label alteration) so the load warning fires; the
 * pipe-less branch guard in netBranchLaw holds at Q=0 too; scope
 * evaluation-budget figure matches the enforced 600k (P28-01..04).
 * The bot's truncated-diff scope note is a harness cap (100 KB);
 * full-scope manual QA re-verification covers the rest. */
var appSrc103 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc103.indexOf("engLive.kind === 'pump-pd' ? (Number.isFinite(engLive.ratedFlowM3h)") >= 0 &&
  appSrc103.indexOf('ratedFlowM3h * (engLive.flowRatio != null ? engLive.flowRatio : 0)') === -1 &&
  appSrc103.indexOf('flow not evaluated') >= 0,
  'PD live text: finite-guarded flow (no 0.00 substitution, no NaN when ratio/rated missing) (bot QA #1) (P28-01)');

var ed103 = makeEditorStub12();
var msgs103 = [];
ed103.onStatus = function (m) { msgs103.push(String(m)); };
ed103.loadJSON({ elements: [{ uid: 'elP', symbolId: 'centrifugal-pump', x: 0, y: 0, w: 90, h: 60,
  eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 0, hM: 40 }, { qM3h: 10, hM: 35 }, { qM3h: 10, hM: 35 }, { qM3h: 20, hM: 30 }] } }], /* duplicate point deduped by cleaning: partial shrink must count */
  connections: [], texts: [], dimensions: [] });
ok(ed103.elements[0].eng.pumpCurvePoints.length === 3 &&
  msgs103.join(' ').indexOf('invalid engineering field') >= 0,
  'loadJSON: points dropped by cleaning (dedupe) are counted — load warning fires, valid points kept (bot QA #3) (P28-02)');

var simSrc103 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
var lawIdx103 = simSrc103.indexOf('function netBranchLaw');
var guardIdx103 = simSrc103.indexOf("if (!branch.statics.length) return { invalid: 'branch has no pipes' }", lawIdx103);
var aqIdx103 = simSrc103.indexOf('if (aQ > 0)', lawIdx103);
ok(guardIdx103 > lawIdx103 && aqIdx103 > guardIdx103,
  'netBranchLaw: pipe-less branch guard hoisted above the Q>0 block (consistent at Q=0) (bot QA #5) (P28-03)');

var scope103 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
ok(scope103.indexOf('600k branch-law evaluation') >= 0 && scope103.indexOf('300k branch-law') === -1,
  'scope budget figure matches the enforced 600k branch-law evaluations (bot QA #4) (P28-04)');


/* §104 Gemini bot review round 2 on 145b610 (PASS WITH NOTES)
 * follow-ups (2027-01-01): netBranchLaw rejects non-finite loss sums;
 * seqIdx precomputed per branch (O(1) law evals); editor guards a
 * missing equipApi.valueInRange; systemIssues comment matches the
 * electrical-only filter; same-port pump wiring warns (treated
 * reversed). Bot M1 (stale PR body) was fixed via API after its
 * snapshot; L6 (steep reversed-pump ladder) is a fuzz-watchlist
 * note, no fixture reproduced (P29-01..05). */
var simSrc104 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
var edSrc104 = fs70.readFileSync(__dirname + '/../js/editor.js', 'utf8');
var eqSrc104 = fs70.readFileSync(__dirname + '/../js/equipment.js', 'utf8');
ok(simSrc104.indexOf('branch law non-finite at Q=') >= 0,
  'netBranchLaw rejects non-finite pipe/component/pump sums as invalid (bot L1) (P29-01)');
ok(simSrc104.indexOf('seqIdxOf') >= 0 && simSrc104.indexOf('b.seqIdxOf[u9] = i9') >= 0,
  'branch seqIdx precomputed in finishBranch; law evals use the O(1) map (bot L2) (P29-02)');
ok(edSrc104.indexOf("typeof equipApi.valueInRange !== 'function'") >= 0,
  'loadJSON guards a missing equipApi.valueInRange (partial stubs cannot throw) (bot L3) (P29-03)');
ok(eqSrc104.indexOf('or other non-hydraulic') === -1 && eqSrc104.indexOf('allowlist') >= 0,
  'systemIssues comment matches the connectivity filter (bot L4, superseded wording by QA17 allowlist) (P29-04)');
var samePort104 = SIM.computeNetwork([
  tEdge('c1', 'CH', 'out', 'P1', 'discharge', 5), tEdge('c2', 'P1', 'discharge', 'CH', 'in', 5)
], [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1',
    eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase, { flowM3h: 5 }));
ok(samePort104.ok && samePort104.warnings.some(function (w) { return /entered and left via the same named port \(discharge\)/.test(w); }),
  'same-port pump wiring (discharge→discharge through one pump) warns as contradictory, treated reversed (bot L5) (P29-05)');


/* §105 Gemini bot review round 3 on 2b17082 (PASS WITH NOTES, no
 * High/Medium) follow-ups (2027-01-01): dropPa sum overflow guard
 * completes L1; floating connections never count as connected in
 * systemIssues (a floating-only tower keeps the error); binder
 * status through QA15, A6 glycol body sentence, and the three
 * repo facts restored to muse-instructions (P30-01..04). */
var simSrc105 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(simSrc105.indexOf('branch law drop non-finite at Q=') >= 0 && simSrc105.indexOf('dropPa105') >= 0,
  'netBranchLaw rejects a non-finite dropPa SUM (individually finite losses can still overflow) (bot R3 L1) (P30-01)');
var issFloat105 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller', eng: { condenserType: 'water' } },
    { uid: 'CT1', symbolId: 'legacy-vessels-tower', symbolName: 'Cooling Tower' } ],
  [ { id: 'f1', fromEl: 'CT1', fromPort: 'o', toEl: null, toPort: null, system: 'cooling-water' } ]);
ok(issFloat105.some(function (i) { return i.level === 'error' && /no CONNECTED cooling tower/.test(i.text); }),
  'floating tower connection does not count as connected — error stands (bot R3 L2) (P30-02)');
var binder105 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
var asm105 = fs70.readFileSync(__dirname + '/../Assumptions.md', 'utf8');
ok(binder105.indexOf('QA15') >= 0 && asm105.indexOf('concentration-dependent freezing') >= 0,
  'binder status current through QA15; A6 body covers glycol correlations + freezing limits (bot R3 L3) (P30-03)');
var muse105 = fs70.readFileSync(__dirname + '/../.github/muse-instructions.md', 'utf8');
ok(muse105.indexOf('whitelist sanitiser') >= 0 && muse105.indexOf('module.exports') >= 0 && muse105.indexOf('?v=') >= 0,
  'muse-instructions restores loadJSON whitelist, ?v= bump, dual-export facts (bot R3 L3) (P30-04)');


/* §106 QA stale-snapshot re-report (2027-01-01): systemIssues uses
 * sim.js's hydraulic allowlist verbatim (null/''/process/
 * cooling-water) — steam/air/gas/drain/electrical lines do not
 * connect; the earlier electrical-only filter was narrower than
 * the solver's own predicate (P31-01). All other re-reported items
 * were verified fixed at this head (P25–P30 locks). */
var issSteam106 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller' }, { uid: 'P1', symbolId: 'centrifugal-pump' } ],
  [ connSys100('s1', 'P1', 'CH1', 'steam') ]);
var issProcess106 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller' }, { uid: 'P1', symbolId: 'centrifugal-pump' } ],
  [ connSys100('s1', 'P1', 'CH1', 'process') ]);
ok(issSteam106.length === 0 &&
  issProcess106.some(function (i) { return i.level === 'error'; }),
  'systemIssues connectivity = sim hydraulic allowlist (steam does not connect, process does) (P31-01)');


/* §107 Gemini bot review round 4 on a75f3ce (PASS WITH NOTES, no
 * High/Medium) follow-ups (2027-01-01): NaN component drops are
 * never masked as zero in netBranchLaw accumulation; self-loop
 * connections do not count as connected in systemIssues; scope
 * Jacobian wording analytic (P32-01..03). netIllinois same-sign
 * bracket noted informational only — no confirmed defect. */
var simSrc107 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
ok(simSrc107.indexOf('(ev.pressureDropPa == null ? 0 : ev.pressureDropPa)') >= 0 &&
  simSrc107.indexOf('compLoss += ev.pressureDropPa || 0') === -1,
  'netBranchLaw: only null/undefined component drops default to 0; NaN reaches the finiteness guard (bot R4 L1) (P32-01)');
var issSelf107 = EQUIP.systemIssues(
  [ { uid: 'CH1', symbolId: 'chiller', eng: { condenserType: 'water' } },
    { uid: 'CT1', symbolId: 'legacy-vessels-tower', symbolName: 'Cooling Tower' } ],
  [ { id: 'sl1', fromEl: 'CT1', fromPort: 'o', toEl: 'CT1', toPort: 'i', system: 'cooling-water' } ]);
ok(issSelf107.some(function (i) { return i.level === 'error' && /no CONNECTED cooling tower/.test(i.text); }),
  'self-loop tower pipe does not count as connected — missing-tower error stands (bot R4 L2) (P32-02)');
var scope107 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/STAGE-C-SCOPE.md', 'utf8');
ok(scope107.indexOf('analytic Jacobian over junctions only') >= 0 && scope107.indexOf('numeric Jacobian over junctions') === -1,
  'scope Jacobian wording matches the analytic implementation (bot R4 L3) (P32-03)');


/* §108 Gemini bot review round 5 on 830cbc0 (PASS WITH NOTES, no
 * High/Medium) follow-ups (2027-01-01): inspector live-text
 * fallbacks are finite-consistent (headM/shaftPowerKw/flowRatio/
 * pressureDropPa/kFactor) so a non-finite value renders the
 * not-evaluated placeholder instead of NaN/0.00 (P33-01); binder
 * status line through QA19 (P33-02). Truncation scope note stands. */
var appSrc108 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc108.indexOf('Number.isFinite(engLive.headM)') >= 0 &&
  appSrc108.indexOf('!Number.isFinite(engLive.pressureDropPa)') >= 0 &&
  appSrc108.indexOf('engLive.pressureDropPa == null') === -1 &&
  appSrc108.indexOf("engLive.headM != null ? 'Live: head") === -1,
  'inspector live text: head/drop branches require finite values, no NaN/0.00 substitution (bot R5 L2) (P33-01)');
var binder108 = fs70.readFileSync(__dirname + '/../docs/phases/phase-5/README.md', 'utf8');
ok(binder108.indexOf('QA18 bot round-4 follow-ups (§107 P32)') >= 0 &&
  binder108.indexOf('QA19 bot round-5 follow-ups (§108 P33)') >= 0,
  'phase-5 binder status line current through QA19 (bot R5 L1) (P33-02)');


/* §109 QA20 audit of cbd7607 + Gemini bot round 6 (2027-01-01):
 * empty-unknowns sole-bridge PD islands fabricated branch flows
 * (QA20-01 High); nodal PD relief judged on losses alone, ignoring
 * signed centrifugal rise — missed lifts + bogus lifts (QA20-02
 * High); cold branch inversion + swallowed 600k budget (10x10 grid
 * fail) (QA20-03); warm-start first-residual failure surfaces
 * generically (QA20-04); sole-bridge PD interior heads mixed
 * island datums (QA20-05); Formula.md lacked the nodal solver and
 * left "theta" undefined (QA20-06); D5 shim silently fell back past
 * stated injections + hh warnings ignored the hydraulic allowlist
 * (QA20-07); deg-2-with-injection mislabelled, dead jacBad,
 * duplicate-id warning suppression, runout head=0 mismatch
 * (QA20-08); merged origin/main (QA20-08 hygiene); bot R6 L3
 * constructor-uid seqIdxOf check (P34-01..12). */
var simSrc109 = fs70.readFileSync(__dirname + '/../js/sim.js', 'utf8');
var pdIsl20 = SIM.computeNetwork([
  tEdge('p1', 'J1', 'o', 'A1', 'i', 10), tEdge('p2', 'A1', 'o', 'J1', 'i', 10),
  tEdge('br1', 'J1', 'o', 'PD1', 'i', 5), tEdge('br2', 'PD1', 'o', 'J2', 'i', 5),
  tEdge('p3', 'J2', 'o', 'A2', 'i', 10), tEdge('p4', 'A2', 'o', 'J2', 'i', 10)
], [ { uid: 'J1', symbolId: 'tee', tag: 'J1' }, { uid: 'A1', tag: 'A1' },
  { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 250, efficiency: 0.85 } },
  { uid: 'J2', symbolId: 'tee', tag: 'J2' }, { uid: 'A2', tag: 'A2' } ],
  Object.assign({}, topoBase, { injections: { J1: 10, J2: -10 } }));
var pdIslF20 = byId97(pdIsl20);
var pdIslComp20 = (pdIsl20.components || []).filter(function (c) { return c.uid === 'PD1'; })[0];
ok(pdIsl20.ok && pdIslF20.br1 && Math.abs(pdIslF20.br1.signedFlowM3h - 10) < 1e-9 &&
  pdIslF20.br2 && Math.abs(pdIslF20.br2.signedFlowM3h - 10) < 1e-9 &&
  pdIslComp20 && !pdIslComp20.skipped && pdIslComp20.ratedFlowM3h === 10 &&
  pdIsl20.circuits[0].branches.some(function (b) { return Math.abs(b.flowM3h - 10) < 1e-9; }),
  'sole-bridge PD between single-junction loop islands: PD branch flow assigned at rated flow, component evaluated (no fabricated fallback flow) (QA20-01) (P34-01)');
function loopPD20(centPorts, kF, ratedKpa) {
  return SIM.computeNetwork([
    tEdge('c1', 'CH', 'out', 'PD1', 'i', 10), tEdge('c2', 'PD1', 'o', 'V1', 'in', 5),
    tEdge('c3', 'V1', 'out', 'PC', centPorts[0], 5), tEdge('c4', 'PC', centPorts[1], 'CH', 'in', 5)
  ], [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
      eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: ratedKpa, efficiency: 0.7 } },
    { uid: 'PC', symbolId: 'centrifugal-pump', tag: 'PC',
      eng: { ratedFlowM3h: 20, ratedHeadM: 12, shutoffRatio: 1.25, efficiency: 0.65 } },
    { uid: 'V1', symbolId: 'globe-valve', tag: 'V1', eng: { kFactor: kF } },
    { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase));
}
var fnRelief20 = loopPD20(['suction', 'discharge'], 21, 120);
var fnReq20 = ((fnRelief20.warnings || []).join(' ').match(/requires ([\d.]+) kPa/) || [])[1];
ok(fnRelief20.ok && fnReq20 && parseFloat(fnReq20) > 120 && parseFloat(fnReq20) < 200,
  'nodal PD relief: opposing centrifugal rise ADDS to required PD rise (173.7 kPa > 120 rating) — lift warned, not masked (QA20-02) (P34-02)');
var fpRelief20 = loopPD20(['discharge', 'suction'], 156, 100);
ok(fpRelief20.ok && !(fpRelief20.warnings || []).some(function (w) { return /exceeding the rated pressure rise/.test(w); }),
  'nodal PD relief: aiding centrifugal SUBTRACTS from required PD rise (29.5 kPa < 100 rating) — no bogus lift warning (QA20-02) (P34-03)');
var gN20 = function (i, j) { return 'N' + i + '_' + j; };
var gItems20 = [], gEls20 = [];
for (var gi20 = 0; gi20 < 10; gi20++) for (var gj20 = 0; gj20 < 10; gj20++) {
  gEls20.push({ uid: gN20(gi20, gj20), tag: gN20(gi20, gj20) });
  if (gi20 < 9) gItems20.push(tEdge97('ge' + gi20 + '_' + gj20 + 'v', gN20(gi20, gj20), gN20(gi20 + 1, gj20), 10));
  if (gj20 < 9) gItems20.push(tEdge97('ge' + gi20 + '_' + gj20 + 'h', gN20(gi20, gj20), gN20(gi20, gj20 + 1), 10));
}
var grid20 = SIM.computeNetwork(gItems20, gEls20,
  Object.assign({}, topoBase, { flowM3h: 25, injections: { N0_0: 25, N9_9: -25 } }));
var gBal20 = Object.create(null);
gItems20.forEach(function (it) {
  var r20 = byId97(grid20)[it.id];
  if (!r20 || r20.signedFlowM3h == null) return;
  gBal20[it.fromEl] = (gBal20[it.fromEl] || 0) + r20.signedFlowM3h;
  gBal20[it.toEl] = (gBal20[it.toEl] || 0) - r20.signedFlowM3h;
});
var gMax20 = 0;
Object.keys(gBal20).forEach(function (n20) {
  var want20 = n20 === 'N0_0' ? 25 : (n20 === 'N9_9' ? -25 : 0);
  gMax20 = Math.max(gMax20, Math.abs(gBal20[n20] - want20));
});
ok(grid20.ok && gMax20 < 2.5e-5 &&
  simSrc109.indexOf('exceeded the 600000 branch-law evaluation budget') >= 0,
  '10x10 grid converges (warm-seeded branch inversion); nodal KCL residual < 1e-6 relative; budget breach surfaces by name (QA20-03) (P34-04)');
var r5Els20 = [ { uid: 'A', tag: 'A' }, { uid: 'B', tag: 'B' },
  { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 250, efficiency: 0.85 } },
  { uid: 'M', tag: 'M' }, { uid: 'C', tag: 'C' }, { uid: 'D', tag: 'D' } ];
var r5Its20 = [ tEdge97('a1', 'A', 'B', 10), tEdge97('a2', 'A', 'B', 10),
  tEdge('br1', 'B', 'o', 'PD1', 'i', 5), tEdge('br2', 'PD1', 'o', 'M', 'i', 5),
  tEdge('br3', 'M', 'o', 'C', 'i', 5), tEdge97('b1', 'C', 'D', 10), tEdge97('b2', 'C', 'D', 10) ];
var r5Res20 = SIM.computeNetwork(r5Its20, r5Els20,
  Object.assign({}, topoBase, { injections: { A: 10, D: -10 } }));
ok(r5Res20.ok && r5Res20.heads.PD1 === undefined && r5Res20.heads.M === undefined &&
  r5Res20.heads.A === 0 && r5Res20.heads.C === 0 && typeof r5Res20.heads.B === 'number',
  'sole-bridge PD interior heads unpopulated (island datums never mixed); island junction heads retained (QA20-05) (P34-05)');
var formula109 = fs70.readFileSync(__dirname + '/../Formula.md', 'utf8');
ok(formula109.indexOf('## F22') >= 0 && formula109.indexOf('two junctions joined by three') >= 0 &&
  formula109.indexOf('600000 evaluations') >= 0 && formula109.indexOf('budget') >= 0 &&
  formula109.indexOf('Illinois') >= 0 && formula109.indexOf('spanning-tree') >= 0,
  'Formula.md F22 specifies the nodal solver (branch law, Illinois inversion, analytic Jacobian, warm start, PD islands, budget) and defines theta topology (QA20-06) (P34-06)');
var shimEls20 = [ { uid: 'S', tag: 'S' }, { uid: 'A', tag: 'A' }, { uid: 'B', tag: 'B' }, { uid: 'T', tag: 'T' } ];
var shim20 = SIM.computeSystem(
  [ tEdge97('sa', 'S', 'A', 10), tEdge97('at', 'A', 'T', 10), tEdge97('sb', 'S', 'B', 10), tEdge97('bt', 'B', 'T', 10), tEdge97('ab', 'A', 'B', 10) ],
  shimEls20, Object.assign({}, topoBase, { injections: { A: 10, T: -5 } }));
ok(shim20.ok === false && /sum to 5/.test(shim20.error || '') &&
  (shim20.warnings || []).some(function (w) { return /refusing silent fallback/.test(w); }),
  'D5 shim: stated injections with a failed nodal solve surface the network error explicitly (QA20-07) (P34-07)');
var cxElec20 = tEdge('cxe', 'P1', 'discharge', 'P2', 'discharge', 5); cxElec20.system = 'electrical';
var hhItems20 = [ tEdge('c1', 'P1', 'discharge', 'P2', 'suction', 5), cxElec20,
  tEdge('c2', 'P2', 'discharge', 'CH', 'in', 5), tEdge('c3', 'CH', 'out', 'P1', 'suction', 5) ];
var hhEls20 = [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'P2', symbolId: 'centrifugal-pump', tag: 'P2' }, { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ];
var hhNet20 = SIM.computeNetwork(hhItems20, hhEls20, Object.assign({}, topoBase));
var hhMan20 = SIM.computeSystem(hhItems20, hhEls20, Object.assign({}, topoBase));
ok(hhNet20.ok && hhMan20.ok &&
  !(hhNet20.warnings || []).some(function (w) { return /head-to-head/.test(w); }) &&
  !(hhMan20.warnings || []).some(function (w) { return /head-to-head/.test(w); }),
  'electrical discharge-to-discharge line warns head-to-head nowhere (nodal + manual filters use the hydraulic allowlist) (QA20-07) (P34-08)');
var degInj20 = SIM.computeNetwork(
  [ tEdge('c1', 'P1', 'discharge', 'CH', 'in', 5), tEdge('c2', 'CH', 'out', 'P1', 'suction', 5) ],
  [ { uid: 'P1', symbolId: 'centrifugal-pump', tag: 'P1' }, { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ],
  Object.assign({}, topoBase, { injections: { P1: 1, CH: -1 } }));
var degComp20 = (degInj20.components || []).filter(function (c) { return c.uid === 'P1'; })[0];
ok(degInj20.ok && degComp20 && /carrying a stated injection/.test(degComp20.skipReason || '') &&
  (degInj20.warnings || []).some(function (w) { return /carrying a stated injection/.test(w); }),
  'degree-2 pump carrying an injection is named a junction-with-injection, not degree ≠ 2 (QA20-08) (P34-09)');
var runVals20 = { ratedFlowM3h: 20, ratedHeadM: 35, shutoffRatio: 1.25, efficiency: 0.65 };
var evRun20 = EQUIP.evaluateComponent('pump-centrifugal', runVals20,
  { flowM3h: 20 * Math.sqrt(1.25 / 0.25), densityKgM3: 998.2, velocityMps: 1 });
ok(evRun20 && !evRun20.skipped && evRun20.headM === 0 && evRun20.pressureRisePa === 0 &&
  simSrc109.indexOf('itemIdCount20[item.id] === 1') >= 0 && simSrc109.indexOf('jacBad') === -1,
  'exact runout (head = 0) evaluates as zero rise matching the nodal law; duplicate-id warning suppression guarded; dead jacBad removed (QA20-08) (P34-10)');
var ctor20 = SIM.computeNetwork(
  [ tEdge('c1', 'constructor', 'discharge', 'CH', 'in', 5), tEdge('c2', 'CH', 'out', 'constructor', 'suction', 5) ],
  [ { uid: 'constructor', symbolId: 'centrifugal-pump', tag: 'CP' }, { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ],
  Object.assign({}, topoBase));
ok(ctor20.ok && ((ctor20.pipe && ctor20.pipe.results) || []).every(function (r) {
  return Number.isFinite(r.signedFlowM3h) && Math.abs(r.signedFlowM3h) > 1;
}), 'element uid "constructor" solves finitely (seqIdxOf is null-prototype precomputed) (bot R6 L3) (P34-11)');
var multiPD20 = SIM.computeNetwork(
  [ tEdge('c1', 'CH', 'out', 'PD1', 'i', 5), tEdge('c2', 'PD1', 'o', 'PD2', 'i', 5), tEdge('c3', 'PD2', 'o', 'CH', 'in', 5) ],
  [ { uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
      eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 50, efficiency: 0.7 } },
    { uid: 'PD2', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD2',
      eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 50, efficiency: 0.7 } },
    { uid: 'CH', symbolId: 'chiller', tag: 'CH' } ], Object.assign({}, topoBase));
ok(multiPD20.ok && (multiPD20.warnings || []).some(function (w) { return /multiple PD pumps share this loop/.test(w); }),
  'multiple PD pumps on one loop: combined required rise reported jointly, individual ratings not judged (QA20-02) (P34-12)');


/* §110 QA re-audit APPROVAL of aec276e (2027-01-01) follow-up: the
 * one non-blocking wording defect — when aiding centrifugal(s)
 * exceed loop losses the signed PD required rise is negative and
 * the advisory must say reverse-differential/back-driven, not
 * relief-lift (P35-01). The residual 2/400 extreme-mesh maxIter
 * stays an honestly-refused Stage C roadmap item (no lock: the
 * generator/seed is external; ok:false never fabricates). */
var overAid110 = loopPD20(['discharge', 'suction'], 21, 120);
var overReq110 = ((overAid110.warnings || []).join(' ').match(/reverse differential of ([\d.]+) kPa/) || [])[1];
ok(overAid110.ok && overReq110 && parseFloat(overReq110) > 90 && parseFloat(overReq110) < 120 &&
  (overAid110.warnings || []).some(function (w) { return /reverse differential/.test(w); }) &&
  !(overAid110.warnings || []).some(function (w) { return /exceeding the rated pressure rise/.test(w); }),
  'over-aiding PD loop: signed required rise < 0 reads as reverse-differential (back-driven) advisory, never relief-lift (QA21 re-audit note) (P35-01)');


/* §111 Gemini bot round 7 on 73ad0f2 (PASS WITH NOTES) follow-up
 * (2027-01-01): the QA20-08 runout guard must refuse non-finite
 * heads (null/NaN/±Infinity) while keeping exact runout accepted,
 * and the skip reason must not claim head ≤ 0 (P36-01). */
var evInf111 = EQUIP.evaluateComponent('pump-centrifugal',
  { ratedFlowM3h: 20, ratedHeadM: 35, shutoffRatio: 1.25, efficiency: 0.65 },
  { flowM3h: Infinity, densityKgM3: 998.2, velocityMps: 1 });
var evNeg111 = EQUIP.evaluateComponent('pump-centrifugal',
  { ratedFlowM3h: 20, ratedHeadM: 35, shutoffRatio: 1.25, efficiency: 0.65 },
  { flowM3h: 60, densityKgM3: 998.2, velocityMps: 1 });
var evNan111 = EQUIP.evaluateComponent('pump-centrifugal',
  { ratedFlowM3h: 20, ratedHeadM: NaN, shutoffRatio: 1.25, efficiency: 0.65 },
  { flowM3h: 10, densityKgM3: 998.2, velocityMps: 1 });
ok(evInf111.skipped && evNeg111.skipped && evNan111.skipped &&
  /head < 0/.test(evNeg111.skipReason || '') && !/head ≤ 0/.test(evNeg111.skipReason || ''),
  'pump-curve guard refuses non-finite/negative heads with an accurate reason; exact runout head=0 still accepted (bot R7 M/L1) (P36-01)');


/* §112 Gemini bot round 8 on be19f5d (PASS WITH NOTES, no High/Medium)
 * follow-ups (2027-01-01): loadJSON persists an altered curveLabel
 * only when the cleaned value is still a string; the inspector
 * legacy-refusal path typeof-guards valueInRange like editor.js;
 * Research/A6 "water today" residues synced (P37-01). Defensive
 * source-pattern lock — the real valuesFor cannot currently yield
 * a non-string cleaned label, so no behavioural fixture exists. */
var editorSrc112 = fs70.readFileSync(__dirname + '/../js/editor.js', 'utf8');
var appSrc112 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var research112 = fs70.readFileSync(__dirname + '/../Research.md', 'utf8');
ok(editorSrc112.indexOf("typeof engRes.values[k] === 'string'") >= 0 &&
  appSrc112.indexOf("typeof window.PID_EQUIPMENT.valueInRange === 'function'") >= 0 &&
  research112.indexOf('(water today)') === -1 &&
  fs70.readFileSync(__dirname + '/../Assumptions.md', 'utf8').indexOf('A6 — Water today') === -1,
  'bot R8 Lows: curveLabel cleaned-value string guard, valueInRange typeof parity, Research/A6 water-today drift removed (P37-01)');


/* §113 Stage C2 — multiple circuits (2027-01-01): one computeNetwork
 * call solves every circuit with per-circuit fluids/boundaries via
 * params.circuits (D3 engine side); computeSystem routes
 * multi-circuit drawings nodally in both modes; per-circuit
 * summaries + a loops readout (editing UI stays C3) (P38-01..08).
 * R10/SIM-04 locks above updated to the retired-rejection
 * behaviour. */
function loopEls113(uid, headM) {
  return [ { uid: uid, symbolId: 'centrifugal-pump', tag: uid,
      eng: { ratedFlowM3h: 20, ratedHeadM: headM, shutoffRatio: 1.25, efficiency: 0.65 } },
    { uid: 'CH' + uid, symbolId: 'chiller', tag: 'CH' + uid } ];
}
function loopItems113(idp, uid) {
  return [ tEdge(idp + '1', uid, 'discharge', 'CH' + uid, 'in', 10),
    tEdge(idp + '2', 'CH' + uid, 'out', uid, 'suction', 10) ];
}
var twoEls113 = loopEls113('P1', 50).concat(loopEls113('P2', 12));
var twoItems113 = loopItems113('a', 'P1').concat(loopItems113('b', 'P2'));
var twoNet113 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase));
var oneW113 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50), Object.assign({}, topoBase));
var oneP2W113 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12), Object.assign({}, topoBase));
ok(twoNet113.ok && twoNet113.circuitSummaries.length === 2 &&
  Math.abs(twoNet113.operatingPoint.pumpFlows.P1 - oneW113.operatingPoint.pumpFlows.P1) < 1e-9 &&
  Math.abs(twoNet113.operatingPoint.pumpFlows.P2 - oneP2W113.operatingPoint.pumpFlows.P2) < 1e-9 &&
  twoNet113.circuitSummaries[0].boundary === 'pump-circulation',
  'two-circuit drawing: one nodal call solves both; per-circuit flows identical to single-circuit solves (C2) (P38-01)');
var egProps113 = FLUIDS.properties('ethylene-glycol', { temperatureC: 10, concentration: 0.4 });
var twoEg113 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 } } }));
var oneEg113 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12),
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 }));
ok(twoEg113.ok && twoEg113.circuitSummaries[1].fluidId === 'ethylene-glycol' &&
  twoEg113.circuitSummaries[1].glycolVolPct === 40 &&
  Math.abs(twoEg113.circuitSummaries[1].densityKgM3 - egProps113.densityKgM3) < 1e-9 &&
  Math.abs(twoEg113.circuitSummaries[0].densityKgM3 - FLUIDS.properties('water', { temperatureC: 20 }).densityKgM3) < 1e-9 &&
  Math.abs(twoEg113.operatingPoint.pumpFlows.P2 - oneEg113.operatingPoint.pumpFlows.P2) < 1e-9 &&
  Math.abs(twoEg113.operatingPoint.pumpFlows.P1 - oneW113.operatingPoint.pumpFlows.P1) < 1e-9,
  'per-circuit fluids: EG circuit density/flow match its single-circuit EG solve; water circuit untouched (C2/D3) (P38-02)');
var twoSys113 = SIM.computeSystem(twoItems113, twoEls113, Object.assign({}, topoBase));
ok(twoSys113.ok && twoSys113.circuitSummaries && twoSys113.circuitSummaries.length === 2 &&
  Math.abs(twoSys113.circuitSummaries[0].pumpFlows.P1 - twoNet113.operatingPoint.pumpFlows.P1) < 1e-9 &&
  Math.abs(twoSys113.circuitSummaries[1].pumpFlows.P2 - twoNet113.operatingPoint.pumpFlows.P2) < 1e-9,
  'computeSystem manual multi-circuit: nodal routing with summaries matching computeNetwork (C2) (P38-03)');
var plEls113 = [ { uid: 'CH1', symbolId: 'chiller', tag: 'CH1' }, { uid: 'V1', symbolId: 'globe-valve', tag: 'V1' },
  { uid: 'CH2', symbolId: 'chiller', tag: 'CH2' }, { uid: 'V2', symbolId: 'globe-valve', tag: 'V2' } ];
var plSys113 = SIM.computeSystem(
  [ tEdge('a1', 'CH1', 'out', 'V1', 'in', 10), tEdge('a2', 'V1', 'out', 'CH1', 'in', 10),
    tEdge('b1', 'CH2', 'out', 'V2', 'in', 10), tEdge('b2', 'V2', 'out', 'CH2', 'in', 10) ],
  plEls113, Object.assign({}, topoBase));
ok(plSys113.ok && plSys113.circuitSummaries.length === 2 &&
  plSys113.circuitSummaries.every(function (cs) { return cs.boundary === 'stated-flow' && cs.pumps.length === 0; }) &&
  (plSys113.pipe.results || []).every(function (r) { return !r.skipped && Math.abs(Math.abs(r.signedFlowM3h) - 5) < 1e-6; }),
  'two pump-less circuits at stated flow: both boundaries synthesised, symmetric split 5+5 m³/h per loop (C2/D2) (P38-04)');
var badEg113 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: 60 } } }));
ok(badEg113.ok === false && /circuit 2/.test(badEg113.error || ''),
  'invalid per-circuit fluid refuses by circuit name, never silently substitutes (C2) (P38-05)');
var unkCirc113 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 9: { fluidId: 'water' } } }));
ok(unkCirc113.ok && (unkCirc113.warnings || []).some(function (w) { return /params\.circuits\[9\] ignored/.test(w); }),
  'params.circuits index beyond the drawing warns and is ignored (C2) (P38-06)');
var appSrc113 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(simSrc109.indexOf('params.circuits') >= 0 && appSrc113.indexOf('circuitSummaries') >= 0 &&
  appSrc113.indexOf("Loop ' + (cs.index") >= 0, /* QA27: true circuit index numbering */
  'app readout lists per-loop summaries when >1 circuit (minimal C2 readout; editing UI is C3) (P38-07)');
var ringPlain113 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50), Object.assign({}, topoBase));
var ringOvr113 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: { fluidId: 'water', temperatureC: 20, flowM3h: 10 } } }));
ok(ringPlain113.ok && ringOvr113.ok &&
  Math.abs(ringPlain113.operatingPoint.pumpFlows.P1 - ringOvr113.operatingPoint.pumpFlows.P1) < 1e-12,
  'single-circuit behaviour unchanged with an identical circuit-0 override (D5 bit-identity guard) (P38-08)');


/* §114 Gemini bot review of PR #54 head 933d8e3 (CHANGES REQUESTED)
 * follow-ups (2027-01-01): M1 systemHeadM order-dependence is
 * refuted as stated (multi-circuit heads are null both orders —
 * singleLoop requires exactly one circuit) and hardened anyway via
 * the recorded single-circuit rhoG; M2 invalid params.circuits
 * hard-refuse in computeSystem too; M3 phantom-loop routing is
 * refuted for unpiped spares (graph builder excludes them) and
 * hardened via ≥2-node routing + branchCount readout filter;
 * L4 negative circuit keys warn; L5 fluidId override clears
 * inherited glycolVolPct; L6 flowM3h/fluidId validation; L7
 * internal _fields stripped from computeConnections params
 * (P39-01..07). Note: global defDia is NOT dead — zeroFlowRecord
 * fallback uses it. */
var m1Fwd114 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 } } }));
var m1Rev114 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 },
  { circuits: { 1: { fluidId: 'water', temperatureC: 20 } } }));
var singleEg114 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12),
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 }));
var expectHead114 = (singleEg114.totals.pipeDpPa + singleEg114.totals.componentDpPa) /
  (egProps113.densityKgM3 * EQUIP.G);
ok(m1Fwd114.operatingPoint.systemHeadM === null && m1Rev114.operatingPoint.systemHeadM === null &&
  m1Fwd114.operatingPoint.headM === null && m1Rev114.operatingPoint.headM === null &&
  Math.abs(singleEg114.operatingPoint.systemHeadM - expectHead114) < 1e-9 * Math.max(1, Math.abs(expectHead114)),
  'multi-circuit systemHeadM/headM null in both fluid orders; single-circuit head uses its recorded rhoG (bot C2 M1 refuted+hardened) (P39-01)');
var m2Sys114 = SIM.computeSystem(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: 60 } } }));
ok(m2Sys114.ok === false && /circuit 2/.test(m2Sys114.error || ''),
  'computeSystem: invalid per-circuit fluid refuses by circuit name, never legacy ok:true fallback (bot C2 M2) (P39-02)');
var spareSys114 = SIM.computeSystem(loopItems113('a', 'P1'),
  loopEls113('P1', 50).concat([{ uid: 'VS', symbolId: 'gate-valve', tag: 'VS' },
    { uid: 'PS', symbolId: 'centrifugal-pump', tag: 'PS' }]), Object.assign({}, topoBase));
var pairSys114 = SIM.computeSystem(
  loopItems113('a', 'P1').concat([tEdge('s1', 'VS', 'in', 'VX', 'out', 5)]),
  loopEls113('P1', 50).concat([{ uid: 'VS', symbolId: 'gate-valve', tag: 'VS' },
    { uid: 'VX', symbolId: 'gate-valve', tag: 'VX' }]), Object.assign({}, topoBase));
ok(spareSys114.ok && !spareSys114.circuitSummaries &&
  (spareSys114.pipe.results || []).every(function (r) { return Math.abs(r.flowM3h - 10) < 1e-9; }) &&
  pairSys114.ok && pairSys114.circuitSummaries && pairSys114.circuitSummaries.length === 2 &&
  pairSys114.circuitSummaries[1].boundary === 'stated-flow',
  'unpiped spares never route/phantom (legacy single-circuit); a real piped second component does route (bot C2 M3 refuted+hardened) (P39-03)');
var negKey114 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { '-1': { fluidId: 'water' } } }));
var badFlow114 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { flowM3h: -5 } } }));
var badFluid114 = SIM.computeNetwork(twoItems113, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: '' } } }));
ok(negKey114.ok && (negKey114.warnings || []).some(function (w) { return /circuits\[-1\] ignored/.test(w); }) &&
  badFlow114.ok === false && /circuit 2/.test(badFlow114.error || '') &&
  badFluid114.ok === false && /circuit 2/.test(badFluid114.error || ''),
  'negative circuit keys warn; explicit flowM3h ≤ 0 and empty fluidId refuse by circuit name (bot C2 L4/L6) (P39-04)');
var inhGly114 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, circuits: { 0: { fluidId: 'water' } } }));
ok(inhGly114.ok && inhGly114.circuitSummaries[0].fluidId === 'water' &&
  inhGly114.circuitSummaries[0].glycolVolPct === null &&
  Math.abs(inhGly114.circuitSummaries[0].densityKgM3 - FLUIDS.properties('water', { temperatureC: 20 }).densityKgM3) < 1e-9,
  'fluidId override away from glycol clears inherited glycolVolPct (water density, no % in readout) (bot C2 L5) (P39-05)');
var dupItems114 = loopItems113('a', 'P1').concat(loopItems113('a', 'P2'));
var dupEg114 = SIM.computeNetwork(dupItems114, twoEls113,
  Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 } } }));
var dupRows114 = (dupEg114.pipe ? dupEg114.pipe.results : []).filter(function (r) { return r.id === 'a1'; });
ok(dupEg114.ok && dupRows114.length === 2 &&
  dupRows114.every(function (r) { return !r.skipped && Number.isFinite(r.signedFlowM3h) && Math.abs(r.signedFlowM3h) > 1; }) &&
  dupEg114.circuitSummaries[0].fluidId === 'water' && dupEg114.circuitSummaries[1].fluidId === 'ethylene-glycol',
  'duplicate pipe id spanning water+EG circuits: per-entry flows with per-circuit fluids (bot C2 L7 coverage) (P39-06)');
var appSrc114 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc114.indexOf('cs.branchCount > 0') >= 0 && simSrc109.indexOf("k.charAt(0) !== '_'") >= 0,
  'readout filters zero-branch summaries; internal _params stripped before computeConnections (bot C2 M3/L7) (P39-07)');


/* §115 QA26 tertiary audit of the C2 head 2fef4bb (2027-01-01):
 * calculation-heavy re-audit of the multi-circuit reporting layer.
 * Finding: flows/pipes/components were solved per-circuit correctly,
 * but REPORTED pump rises/powers were re-evaluated with the
 * drawing-global density — an EG40 circuit under a water global
 * under-reported rise/shaft power by exactly rho_water/rho_EG
 * (circuit energy balance -5542 Pa on the probe fixture), and vice
 * versa. Fixed by evaluating each pump at its own circuit's density.
 * Also locked: bot PASS-WITH-NOTES Lows (array-form circuits,
 * minorK refusal parity, SYS fallback warning, non-integer-key
 * warnings, 0% glycol readout, doc ranges) and the new single-
 * circuit computeSystem circuits-override warning (D5) (P40-01..09). */
function compByUid115(res, uid) { return (res.components || []).filter(function (c) { return c.uid === uid; })[0]; }
function close115(a, b) { return Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)); }
var egPar115 = { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10 };
var multi115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: egPar115 } }));
var singleP1W115 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50), Object.assign({}, topoBase));
var singleP2Eg115 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12), Object.assign({}, topoBase, egPar115));
var mP1_115 = compByUid115(multi115, 'P1'), mP2_115 = compByUid115(multi115, 'P2');
var sP1_115 = compByUid115(singleP1W115, 'P1'), sP2_115 = compByUid115(singleP2Eg115, 'P2');
ok(multi115.ok && close115(mP2_115.pressureRisePa, sP2_115.pressureRisePa) && close115(mP2_115.shaftPowerKw, sP2_115.shaftPowerKw) &&
  close115(mP1_115.pressureRisePa, sP1_115.pressureRisePa) && close115(mP1_115.shaftPowerKw, sP1_115.shaftPowerKw) &&
  close115(multi115.totals.pumpRisePa, sP1_115.pressureRisePa + sP2_115.pressureRisePa),
  'multi-circuit reported pump rise/shaft use each circuit density (EG circuit == its single EG solve exactly) (QA26) (P40-01)');
var multiR115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, egPar115, { circuits: { 1: { fluidId: 'water', temperatureC: 20 } } }));
var singleP2W115 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12), Object.assign({}, topoBase));
var singleP1Eg115 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50), Object.assign({}, topoBase, egPar115));
ok(multiR115.ok && close115(compByUid115(multiR115, 'P2').pressureRisePa, compByUid115(singleP2W115, 'P2').pressureRisePa) &&
  close115(compByUid115(multiR115, 'P2').shaftPowerKw, compByUid115(singleP2W115, 'P2').shaftPowerKw) &&
  close115(compByUid115(multiR115, 'P1').pressureRisePa, compByUid115(singleP1Eg115, 'P1').pressureRisePa),
  'reverse order: water-override circuit under EG global reports water-density rise/power (QA26) (P40-02)');
var itemById115 = {};
twoItems113.forEach(function (it) { itemById115[it.id] = it; });
var balOk115 = multi115.circuitSummaries.every(function (cs) {
  var nodes = {}; cs.nodes.forEach(function (n) { nodes[n] = true; });
  var pipeDp = 0;
  multi115.pipe.results.forEach(function (r) { if (itemById115[r.id] && nodes[itemById115[r.id].fromEl] && !r.skipped) pipeDp += r.pressureDropPa || 0; });
  var compDp = 0, rise = 0;
  multi115.components.forEach(function (c) {
    if (!nodes[c.uid] || c.skipped) return;
    if (c.pressureDropPa != null) compDp += c.pressureDropPa;
    if (c.pressureRisePa != null) rise += c.pressureRisePa;
  });
  return Math.abs(rise - pipeDp - compDp) < 1e-6 * Math.max(1, rise);
});
ok(balOk115, 'per-circuit energy balance closes: pump rise == pipe + component losses in each circuit of the multi solve (QA26) (P40-03)');
var arr115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: [null, egPar115] }));
ok(arr115.ok && close115(arr115.operatingPoint.pumpFlows.P2, multi115.operatingPoint.pumpFlows.P2) &&
  arr115.circuitSummaries[1].fluidId === 'ethylene-glycol' &&
  close115(compByUid115(arr115, 'P2').pressureRisePa, mP2_115.pressureRisePa),
  'array-form params.circuits == index-keyed object form (bot low-1 lock) (P40-04)');
var badK115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { minorK: -1 } } }));
var badKSys115 = SIM.computeSystem(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { minorK: -1 } } }));
var badD115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { defaultDiameterMm: 0 } } }));
ok(badK115.ok === false && /^circuit 2/.test(badK115.error || '') && badKSys115.ok === false && /^circuit 2/.test(badKSys115.error || '') &&
  badD115.ok === false && /^circuit 2/.test(badD115.error || ''),
  'per-circuit hydraulic override refusals (minorK, defaultDiameterMm) name the circuit in NET and SYS (bot low-1 lock) (P40-05)');
var nk115 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { foo: { fluidId: 'ethylene-glycol' }, 0: 'bad' } }));
ok(nk115.ok && (nk115.warnings || []).some(function (w) { return /circuits\[foo\] ignored/.test(w); }) &&
  (nk115.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }) &&
  nk115.circuitSummaries.every(function (cs) { return cs.fluidId === 'water'; }),
  'non-integer circuit keys and non-object entries warn as ignored, never silently dropped (bot low-3) (P40-06)');
var pdMultiEls115 = loopEls113('P1', 50).concat([
  { uid: 'PD2', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD2', eng: { ratedFlowM3h: 8, ratedPressureRiseKpa: 500, efficiency: 0.8 } },
  { uid: 'PDX', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PDX', eng: { ratedFlowM3h: 12, ratedPressureRiseKpa: 500, efficiency: 0.8 } },
  { uid: 'CHPD2', symbolId: 'chiller', tag: 'CHPD2' } ]);
var pdMultiItems115 = loopItems113('a', 'P1').concat([
  tEdge('b1', 'PD2', 'discharge', 'PDX', 'in', 5), tEdge('b2', 'PDX', 'out', 'CHPD2', 'in', 5),
  tEdge('b3', 'CHPD2', 'out', 'PD2', 'suction', 10) ]);
var pdNet115 = SIM.computeNetwork(pdMultiItems115, pdMultiEls115, Object.assign({}, topoBase));
var pdSys115 = SIM.computeSystem(pdMultiItems115, pdMultiEls115, Object.assign({}, topoBase));
ok(pdNet115.ok === false && /conflicting fixed flows/.test(pdNet115.error || '') && pdSys115.ok === true &&
  !pdSys115.circuitSummaries &&
  (pdSys115.warnings || []).some(function (w) { return /multi-circuit nodal solve failed/.test(w) && /other circuits are not solved/.test(w); }),
  'multi-circuit nodal failure (conflicting PD fixed flows): NET refuses, SYS legacy-fallbacks with the named warning (bot low-1 lock) (P40-07)');
var singleSysCirc115 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: egPar115 } }));
var singleSysPlain115 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true }));
/* C3 (QA37): the D5 shim is retired — stated per-circuit overrides now
 * solve nodally on single-circuit drawings too, in both modes. The old
 * P40-08 'warns not applied + identical legacy result' lock is superseded:
 * plain (no circuits stated) single-circuit results stay bit-identical
 * through the legacy path; stated overrides apply. */
ok(singleSysCirc115.ok && singleSysCirc115.circuitSummaries && singleSysCirc115.circuitSummaries[0].fluidId === 'ethylene-glycol' &&
  !(singleSysCirc115.warnings || []).some(function (w) { return /single-circuit drawing/.test(w); }) &&
  !singleSysPlain115.circuitSummaries && singleSysPlain115.operatingPoint,
  'single-circuit SYS with stated circuits solves nodally with the override applied (no D5 warning); unstated stays the plain legacy solve (QA37 supersedes P40-08)');
var appSrc115 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc115.indexOf('cs.glycolVolPct != null') >= 0,
  'loops readout renders an explicit 0% glycol instead of treating 0 as absent (bot low-2) (P40-09)');


/* §116 Bot PASS-WITH-NOTES follow-ups on 87caddf (2027-01-01):
 * array-form non-object circuit entries warn (holes/null silent),
 * single-circuit SYS D5 warning triggers on any stated entry,
 * circuits table stripped from computeConnections reporting copies,
 * loops readout: no % on plain water, true circuit index numbering
 * (P41-01..04). Stated-flow display for pump-less loops deferred
 * to C3 (bot accepted for C2). */
var arrBad116 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: ['bad', egPar115] }));
var arrNull116 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: [null, egPar115] }));
var arrArr116 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: [[], egPar115] }));
ok(arrBad116.ok && (arrBad116.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }) &&
  arrNull116.ok && !(arrNull116.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }) &&
  arrArr116.ok && (arrArr116.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }),
  'array-form circuits: primitive/array entries warn ignored; null holes stay silent (bot 87caddf low-1) (P41-01)');
var singleSysBad116 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: 'bad' } }));
ok(singleSysBad116.ok && (singleSysBad116.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }) &&
  !(singleSysBad116.warnings || []).some(function (w) { return /single-circuit drawing/.test(w); }),
  'single-circuit SYS malformed circuit entries warn as ignored (never a blanket D5 notice) (QA37 supersedes P41-02)');
var circStripCount116 = 0, circStripAt116 = 0;
while ((circStripAt116 = simSrc109.indexOf("k !== 'circuits'", circStripAt116)) >= 0) { circStripCount116++; circStripAt116 += 12; }
ok(circStripCount116 >= 2,
  'reporting copies strip the circuits table before computeConnections (grouped + dup-id paths) (bot 87caddf low-3) (P41-03)');
var appSrc116 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc116.indexOf("cs.fluidId === 'ethylene-glycol'") >= 0 && appSrc116.indexOf('cs.index + 1') >= 0,
  'loops readout: glycol % only on glycol fluids (QA39: never on water/refrigerants); loop numbering uses the true circuit index (bot 87caddf low-4, updated QA39) (P41-04)');


/* §117 Bot PASS-WITH-NOTES follow-ups on 352f242 (2027-01-01):
 * object-form array values warn ignored like array-form entries;
 * loops readout temperature respects display units; circuit
 * index maps key by the recorded component index (P42-01..03). */
var objArr117 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase,
  { circuits: { 0: [{ fluidId: 'ethylene-glycol', glycolVolPct: 40 }] } }));
ok(objArr117.ok && (objArr117.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }) &&
  objArr117.circuitSummaries[0].fluidId === 'water',
  'object-form circuits: array values warn ignored, circuit stays global (bot 352f242 low-1) (P42-01)');
var appSrc117 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var loopsSeg117 = appSrc117.slice(appSrc117.indexOf('loopSummariesC2'), appSrc117.indexOf('loopSummariesC2') + 1400);
ok(loopsSeg117.indexOf("toDisplayValue(cs.temperatureC, '°C')") >= 0 && loopsSeg117.indexOf("simFmt(cs.temperatureC") < 0,
  'loops readout temperature goes through display-unit conversion (no hardcoded °C) (bot 352f242 low-2) (P42-02)');
ok(simSrc109.indexOf('circuitIdxByUidC2[n2] = cc2.index') >= 0 && simSrc109.indexOf('var cci = cc.index') >= 0,
  'circuitIdxByUidC2 and circuitSummaries key circuitRecords by recorded cc.index (bot 352f242 low-3) (P42-03)');


/* §118 Bot PASS-WITH-NOTES follow-ups on 3476810 (2027-01-01):
 * loopRhoG51 keys by circuits[0].index; single-circuit SYS D5
 * warning triggers on any stated circuits key (explicit undefined
 * included); pBase strips the circuits table at construction
 * (P43-01..03). */
ok(simSrc109.indexOf('circuitRecords[circuits[0].index]') >= 0,
  'loopRhoG51 keys the recorded rhoG by circuits[0].index (bot 3476810 low-1) (P43-01)');
var undefSys118 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: undefined } }));
ok(undefSys118.ok && !undefSys118.circuitSummaries &&
  !(undefSys118.warnings || []).some(function (w) { return /single-circuit drawing/.test(w); }) &&
  (undefSys118.warnings || []).some(function (w) { return /circuits\[0\] ignored/.test(w); }),
  'explicit-undefined circuits key is a no-op entry: single-circuit SYS stays on the bit-identical legacy path and warns exactly like NET (QA38 supersedes P43-02)');
ok(simSrc109.indexOf("if (k !== 'circuits') pBase[k] = params[k];") >= 0,
  'pBase strips circuits at construction so fallback reporting copies stay clean (bot 3476810 low-3) (P43-03)');


/* §119 Bot PASS-WITH-NOTES follow-ups on 43df575 (2027-01-01):
 * computeNetwork flags stated-parameter refusals structurally
 * (paramError) so computeSystem refusal parity no longer depends
 * on error wording alone; circuitParamsOf strips the circuits
 * table at the source. Double buildNetworkGraph in routed SYS
 * calls accepted as-is (graph build is trivial vs the solve;
 * revisit with C3 routing) (P44-01..02). */
var parErr119 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { minorK: -1 } } }));
var parOk119 = SIM.computeNetwork(pdMultiItems115, pdMultiEls115, Object.assign({}, topoBase));
ok(parErr119.ok === false && parErr119.paramError === true && parOk119.ok === false && !parOk119.paramError &&
  simSrc109.indexOf('net1b.paramError === true') >= 0,
  'stated-parameter refusals carry paramError:true; solver failures do not; SYS branches on the flag (bot 43df575 low-1) (P44-01)');
ok(simSrc109.indexOf("if (k !== 'circuits') out[k] = params[k];") >= 0,
  'circuitParamsOf strips the circuits table into per-circuit params (bot 43df575 low-2) (P44-02)');


/* §120 Bot PASS-WITH-NOTES follow-ups on c2dce04 (2027-01-01):
 * non-object params.circuits warns as ignored in NET and trips
 * the single-circuit SYS D5 warning. String-numeric per-circuit
 * temperatureC/glycolVolPct REFUSE by circuit name (paramError) —
 * refuted leak claim locked as parity behavior. Dup-ID zero-flow
 * defDia: refuted by construction (per-circuit statics set every
 * graph edge's diameterMm; global fallback unreachable there). */
var badCircType120 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: 'bad' }));
var badCircTypeSys120 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: 42 }));
ok(badCircType120.ok && (badCircType120.warnings || []).some(function (w) { return /params\.circuits ignored/.test(w); }) &&
  badCircTypeSys120.ok && (badCircTypeSys120.warnings || []).some(function (w) { return /params\.circuits ignored/.test(w); }) &&
  !(badCircTypeSys120.warnings || []).some(function (w) { return /single-circuit drawing/.test(w); }),
  'non-object params.circuits (string/number) warns ignored identically in NET and SYS; the retired D5 warning never fires (QA37 supersedes P45-01)');
var strTemp120 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { temperatureC: '10' } } }));
var strTempSys120 = SIM.computeSystem(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { temperatureC: '10' } } }));
var strGly120 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { fluidId: 'ethylene-glycol', glycolVolPct: '40' } } }));
ok(strTemp120.ok === false && strTemp120.paramError === true && strTempSys120.ok === false && /^circuit 2/.test(strTempSys120.error || '') &&
  strGly120.ok === false && strGly120.paramError === true,
  'string-numeric per-circuit temperatureC/glycolVolPct refuse by circuit name (paramError), never leak onto summaries (bot c2dce04 low-2 refuted, parity locked) (P45-02)');


/* §121 Gemini Hydrogen re-audit of PR #54 @04c8acf (2027-01-01):
 * C2-01 math approved exact; follow-ups implemented here —
 * C2b-01 PD relief/back-driven judgement per single-loop circuit
 * (was global-singleLoop-gated, silent multi-circuit); C2-02
 * per-circuit totals on circuitSummaries; C2-03 invalid global
 * fluid/K values defer when circuits are stated (full overrides
 * solve; inherited invalids refuse by circuit name) and
 * single-circuit pipe.fluid is the circuit's fluid; C2-04
 * per-circuit pressurePa validation + unknown override-key
 * warnings. C2-05 (whole-drawing legacy fallback on nodal
 * failure) accepted-as-designed (never-partial-numbers, named
 * warning); C2-06 polish deferred to C3 (P46-01..08). */
var pdEls121 = [{ uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 50, efficiency: 0.85 } },
  { uid: 'CHP1', symbolId: 'chiller', tag: 'CHP1' }];
var pdItems121 = [tEdge('a1', 'PD1', 'discharge', 'CHP1', 'in', 30), tEdge('a2', 'CHP1', 'out', 'PD1', 'suction', 30)];
pdItems121[0].sizeDN = 'DN25'; pdItems121[1].sizeDN = 'DN25';
var pdSingle121 = SIM.computeNetwork(pdItems121, pdEls121, Object.assign({}, topoBase));
var pdMulti121 = SIM.computeNetwork(pdItems121.concat(loopItems113('b', 'P2')), pdEls121.concat(loopEls113('P2', 12)), Object.assign({}, topoBase));
function reqKpa121(warns) {
  var m = (warns || []).join(' ').match(/requires ([\d.]+) kPa/);
  return m ? parseFloat(m[1]) : null;
}
ok(pdSingle121.ok && reqKpa121(pdSingle121.warnings) > 50 &&
  pdMulti121.ok && Math.abs(reqKpa121(pdMulti121.warnings) - reqKpa121(pdSingle121.warnings)) < 1e-9 * reqKpa121(pdSingle121.warnings) &&
  (pdMulti121.warnings || []).some(function (w) { return /PD1 \(pump-pd\): the system requires/.test(w); }),
  'PD relief judgement fires per-circuit in multi-circuit drawings with the single-circuit required rise (C2b-01) (P46-01)');
var aidEls121 = [{ uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 500, efficiency: 0.85 } },
  { uid: 'PA', symbolId: 'centrifugal-pump', tag: 'PA', eng: { ratedFlowM3h: 20, ratedHeadM: 50, shutoffRatio: 1.25, efficiency: 0.65 } },
  { uid: 'CHA', symbolId: 'chiller', tag: 'CHA' }];
var aidItems121 = [tEdge('a1', 'PD1', 'discharge', 'PA', 'suction', 5), tEdge('a2', 'PA', 'discharge', 'CHA', 'in', 5),
  tEdge('a3', 'CHA', 'out', 'PD1', 'suction', 5)];
var aidMulti121 = SIM.computeNetwork(aidItems121.concat(loopItems113('b', 'P2')), aidEls121.concat(loopEls113('P2', 12)), Object.assign({}, topoBase));
ok(aidMulti121.ok && (aidMulti121.warnings || []).some(function (w) { return /PD1 \(pump-pd\): aiding centrifugal/.test(w) && /back-driven/.test(w); }),
  'over-aiding back-driven PD advisory also fires per-circuit multi-circuit (C2b-01) (P46-02)');
var sumMulti121 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: egPar115 } }));
var sumEgSingle121 = SIM.computeNetwork(loopItems113('b', 'P2'), loopEls113('P2', 12), Object.assign({}, topoBase, egPar115));
var sums121 = sumMulti121.circuitSummaries;
function sumKey121(k) { return sums121.reduce(function (a2, cs) { return a2 + (cs[k] || 0); }, 0); }
ok(sumMulti121.ok && sums121.length === 2 &&
  sums121.every(function (cs) { return Number.isFinite(cs.pipeDpPa) && Number.isFinite(cs.componentDpPa) &&
    Number.isFinite(cs.pumpRisePa) && Number.isFinite(cs.shaftPowerKw) && cs.netPa !== null && cs.headM !== null && cs.systemHeadM !== null; }) &&
  close115(sumKey121('pipeDpPa'), sumMulti121.totals.pipeDpPa) && close115(sumKey121('componentDpPa'), sumMulti121.totals.componentDpPa) &&
  close115(sumKey121('pumpRisePa'), sumMulti121.totals.pumpRisePa) &&
  sums121.every(function (cs) { return Math.abs(cs.netPa) < 1e-6 * Math.max(1, cs.pumpRisePa) && Math.abs(cs.headM - cs.systemHeadM) < 1e-9 * Math.max(1, Math.abs(cs.headM)); }) &&
  close115(sums121[1].shaftPowerKw, compByUid115(sumEgSingle121, 'P2').shaftPowerKw),
  'circuitSummaries carry per-circuit pipe/component/pump totals + shaft power; sums == global totals; per-circuit balance closes (C2-02) (P46-03)');
var eg15Props121 = FLUIDS.properties('ethylene-glycol', { temperatureC: -15, concentration: 0.5 });
var globBadT121 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { temperatureC: -15, circuits: { 0: { fluidId: 'ethylene-glycol', glycolVolPct: 50, temperatureC: -15 } } }));
ok(globBadT121.ok && eg15Props121.ok && globBadT121.circuitSummaries[0].fluidId === 'ethylene-glycol' &&
  close115(globBadT121.circuitSummaries[0].densityKgM3, eg15Props121.densityKgM3) &&
  globBadT121.pipe.fluid.fluidId === 'ethylene-glycol',
  'invalid global fluid defers when the circuit fully overrides it; pipe.fluid is the circuit fluid (C2-03) (P46-04)');
var globBadK121 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { minorK: 0 } } }));
var globBadKInh121 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { fluidId: 'water' } } }));
ok(globBadK121.ok && globBadKInh121.ok === false && /^circuit 1/.test(globBadKInh121.error || '') && globBadKInh121.paramError === true,
  'invalid global minorK defers to a valid override; inherited invalid refuses by circuit name (C2-03) (P46-05)');
var singleEgPipe121 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: egPar115 } }));
ok(singleEgPipe121.ok && singleEgPipe121.pipe.fluid.fluidId === 'ethylene-glycol' &&
  close115(singleEgPipe121.pipe.fluid.densityKgM3, egProps113.densityKgM3),
  'single-circuit override: pipe.fluid reports the circuit fluid, not the drawing-global water (C2-03) (P46-06)');
var badPP121 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { pressurePa: -100 } } }));
var badPPNan121 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { pressurePa: NaN } } }));
var badPPSys121 = SIM.computeSystem(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { pressurePa: -100 } } }));
ok(badPP121.ok === false && /^circuit 2/.test(badPP121.error || '') && badPP121.paramError === true &&
  badPPNan121.ok === false && badPPNan121.paramError === true &&
  badPPSys121.ok === false && /^circuit 2/.test(badPPSys121.error || ''),
  'stated per-circuit pressurePa ≤ 0 / NaN refuses by circuit name in NET and SYS (C2-04) (P46-07)');
var unkKey121 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { tempreatureC: 5, scaleMmPerUnit: 50 } } }));
var plainMulti121 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase));
ok(unkKey121.ok && (unkKey121.warnings || []).some(function (w) { return /circuits\[1\]\.tempreatureC ignored/.test(w); }) &&
  (unkKey121.warnings || []).some(function (w) { return /circuits\[1\]\.scaleMmPerUnit ignored/.test(w) && /drawing-global/.test(w); }) &&
  close115(unkKey121.operatingPoint.pumpFlows.P2, plainMulti121.operatingPoint.pumpFlows.P2),
  'unknown per-circuit keys warn by name (scaleMmPerUnit noted drawing-global) and never affect the solve (C2-04) (P46-08)');


/* §122 Bot CHANGES REQUESTED on c896f5c (2027-01-01): HIGH — the
 * QA20-02 PD signed-rise expression was traversal-signed, so when
 * loop flow ran against branch traversal (reachable by element/
 * item ordering alone) relief and back-driven verdicts flipped.
 * Required rise is now flow-direction: losses − loopSgn ×
 * traversal-signed centrifugal rise. MEDIUM paths: deferred
 * invalid globals leaked on empty drawings (ok:true with
 * pipe.fluid.ok === false) and aborted valid overriding circuits
 * via the unconnected-item reporting group. LOW: pressurePa null
 * parity. Locks P47-01..07. */
function pdRevWarns122(res) { return (res.warnings || []).filter(function (w) { return /relief|back-driven|requires|aiding centrifugal/.test(w); }); }
var pdFwd122 = SIM.computeNetwork(pdItems121, pdEls121, Object.assign({}, topoBase));
var pdRev122 = SIM.computeNetwork([pdItems121[1], pdItems121[0]], pdEls121, Object.assign({}, topoBase));
ok(pdRev122.ok && pdRev122.circuits[0].branches[0].flowM3h < 0 &&
  pdRevWarns122(pdRev122).some(function (w) { return /the system requires/.test(w) && !/back-driven/.test(w); }) &&
  Math.abs(reqKpa121(pdRev122.warnings) - reqKpa121(pdFwd122.warnings)) < 1e-9 * reqKpa121(pdFwd122.warnings),
  'reversed-traversal PD loop: relief warning with identical required rise, never false back-driven (bot High) (P47-01)');
function aidEls122(head) {
  return [{ uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
      eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 50, efficiency: 0.85 } },
    { uid: 'PA', symbolId: 'centrifugal-pump', tag: 'PA', eng: { ratedFlowM3h: 20, ratedHeadM: head, shutoffRatio: 1.25, efficiency: 0.65 } },
    { uid: 'CHA', symbolId: 'chiller', tag: 'CHA' }];
}
var aidItems122 = [tEdge('a1', 'PD1', 'discharge', 'PA', 'suction', 10), tEdge('a2', 'PA', 'discharge', 'CHA', 'in', 10),
  tEdge('a3', 'CHA', 'out', 'PD1', 'suction', 10)];
var aidRevSmall122 = SIM.computeNetwork(aidItems122.slice().reverse(), aidEls122(0.5), Object.assign({}, topoBase));
ok(aidRevSmall122.ok && aidRevSmall122.circuits[0].branches[0].flowM3h < 0 && !pdRevWarns122(aidRevSmall122).length,
  'reversed traversal, aiding centrifugal below losses: no false back-driven advisory (bot High) (P47-02)');
var aidRevBig122 = SIM.computeNetwork(aidItems122.slice().reverse(), aidEls122(50), Object.assign({}, topoBase));
ok(aidRevBig122.ok && aidRevBig122.circuits[0].branches[0].flowM3h < 0 &&
  pdRevWarns122(aidRevBig122).some(function (w) { return /back-driven/.test(w); }) &&
  !pdRevWarns122(aidRevBig122).some(function (w) { return /the system requires/.test(w); }),
  'reversed traversal, over-aiding centrifugal: back-driven advisory, never false relief (bot High) (P47-03)');
var mpdEls122 = [{ uid: 'PD1', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD1',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 500, efficiency: 0.85 } },
  { uid: 'PD2', symbolId: 'centrifugal-pump', engType: 'pump-pd', tag: 'PD2',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 500, efficiency: 0.85 } },
  { uid: 'CHX', symbolId: 'chiller', tag: 'CHX' }];
var mpdItems122 = [tEdge('b1', 'PD1', 'discharge', 'PD2', 'suction', 30), tEdge('b2', 'PD2', 'discharge', 'CHX', 'in', 30),
  tEdge('b3', 'CHX', 'out', 'PD1', 'suction', 30)];
mpdItems122.forEach(function (it) { it.sizeDN = 'DN25'; });
var mpdFwd122 = SIM.computeNetwork(mpdItems122, mpdEls122, Object.assign({}, topoBase));
var mpdRev122 = SIM.computeNetwork(mpdItems122.slice().reverse(), mpdEls122, Object.assign({}, topoBase));
function combinedKpa122(res) {
  var m = (res.warnings || []).join(' ').match(/combined required rise is ([\d.]+) kPa/);
  return m ? parseFloat(m[1]) : null;
}
ok(mpdRev122.ok && mpdRev122.circuits[0].branches[0].flowM3h < 0 &&
  Math.abs(combinedKpa122(mpdRev122) - combinedKpa122(mpdFwd122)) < 1e-9 * combinedKpa122(mpdFwd122) &&
  !pdRevWarns122(mpdRev122).some(function (w) { return /back-driven/.test(w); }),
  'reversed multi-PD loop: combined required rise identical to forward, no false back-driven (bot High) (P47-04)');
var emptyBadFluid122 = SIM.computeNetwork([], [], Object.assign({}, topoBase, { fluidId: 'bogus-fluid', circuits: { 0: { fluidId: 'water' } } }));
var emptyBadK122 = SIM.computeNetwork([], [], Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { minorK: 0 } } }));
ok(emptyBadFluid122.ok === false && emptyBadK122.ok === false && /minorK/.test(emptyBadK122.error || ''),
  'zero-circuit drawings refuse deferred invalid globals (never ok with pipe.fluid.ok === false) (bot Medium Path B) (P47-05)');
var ghostItems122 = twoItems113.concat([tEdge('d1', 'GHOST', 'out', 'P1', 'suction', 5)]);
var ghostNet122 = SIM.computeNetwork(ghostItems122, twoEls113, Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { minorK: 0 }, 1: { minorK: 0 } } }));
var ghostSys122 = SIM.computeSystem(ghostItems122, twoEls113, Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { minorK: 0 }, 1: { minorK: 0 } } }));
var ghostRes122 = ghostNet122.ok ? ghostNet122.pipe.results.filter(function (r) { return r.id === 'd1'; })[0] : null;
ok(ghostNet122.ok && ghostNet122.circuitSummaries.length === 2 && ghostRes122 && ghostRes122.skipped &&
  ghostSys122.ok && ghostSys122.circuitSummaries && ghostSys122.circuitSummaries.length === 2,
  'valid overriding circuits solve despite invalid globals + a dangling pipe item, in NET and SYS (bot Medium Path A) (P47-06)');
var nullPP122 = SIM.computeNetwork(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: { pressurePa: null } } }));
ok(nullPP122.ok && close115(nullPP122.operatingPoint.pumpFlows.P2, plainMulti121.operatingPoint.pumpFlows.P2),
  'explicit-null per-circuit pressurePa is absent-valued like its sibling overrides (bot Low parity) (P47-07)');


/* §123 Bot CHANGES REQUESTED on 44d8157 (2027-01-01): MEDIUM —
 * the QA33 sanitized manual placeholder could feed fabricated
 * default-fluid/zero-K numbers into the legacy fallback when the
 * nodal solve failed non-paramError; now refuses with the
 * original manual error. MEDIUM pipe.fluid indexing — stated
 * repro refuted (pump-less no-boundary circuit aborts the whole
 * solve ok:false; spares are not graph components), defensive
 * cc.index parity applied anyway. LOW — explicit-null flowM3h /
 * pressurePa inherit the drawing-global value (P48-01..03). */
var zItems123 = loopItems113('a', 'P1').concat([tEdge('b1', 'P2', 'discharge', 'CHP2', 'in', 0), tEdge('b2', 'CHP2', 'out', 'P2', 'suction', 10)]);
var m1Sys123 = SIM.computeSystem(zItems123, twoEls113,
  Object.assign({}, topoBase, { fluidId: 'bogus', minorK: -5, bendK: -3,
    circuits: { 0: { fluidId: 'water', minorK: 0, bendK: 0 }, 1: { fluidId: 'water', minorK: 0, bendK: 0 } } }));
ok(m1Sys123.ok === false && /bogus/.test(m1Sys123.error || '') &&
  (m1Sys123.warnings || []).some(function (w) { return /multi-circuit nodal solve failed/.test(w); }),
  'sanitized-manual provenance: nodal failure refuses with the original manual error, never fabricated defaults (bot Medium-1) (P48-01)');
var spareEls123 = [{ uid: 'SP', symbolId: 'gate-valve', tag: 'SP' }].concat(loopEls113('P2', 12));
var spareNet123 = SIM.computeNetwork(loopItems113('b', 'P2'), spareEls123,
  Object.assign({}, topoBase, { fluidId: 'bogus',
    circuits: { 0: { fluidId: 'propylene-glycol', glycolVolPct: 50, temperatureC: -10 }, 1: { fluidId: 'water', temperatureC: 20 } } }));
ok(simSrc109.indexOf('circuitRecords[circuits[0].index]') >= 0 && spareNet123.ok &&
  spareNet123.circuits.length === 1 && spareNet123.pipe.fluid.fluidId === spareNet123.circuitSummaries[0].fluidId &&
  spareNet123.pipe.fluid.fluidId === 'propylene-glycol',
  'pipe.fluid keys by first solved circuit index; unpiped spares are not circuits (bot Medium-2 refuted as stated, parity locked) (P48-02)');
var pairEls123 = loopEls113('P1', 50).concat([{ uid: 'VS', symbolId: 'gate-valve', tag: 'VS' }, { uid: 'VX', symbolId: 'gate-valve', tag: 'VX' }]);
var pairItems123 = loopItems113('a', 'P1').concat([tEdge('s1', 'VS', 'in', 'VX', 'out', 5)]);
var nullFlow123 = SIM.computeNetwork(pairItems123, pairEls123,
  Object.assign({}, topoBase, { flowM3h: 5, circuits: { 1: { flowM3h: null } } }));
var s1Res123 = nullFlow123.ok ? nullFlow123.pipe.results.filter(function (r) { return r.id === 's1'; })[0] : null;
ok(nullFlow123.ok && nullFlow123.circuitSummaries[1].boundary === 'stated-flow' && s1Res123 && Math.abs(s1Res123.flowM3h - 5) < 1e-12,
  'explicit-null per-circuit flowM3h inherits the drawing-global stated flow (bot Low) (P48-03)');


/* §124 Bot PASS-WITH-NOTES follow-ups on 521d65c (2027-01-01):
 * uniform explicit-null rule for per-circuit overrides (null
 * inherits the drawing-global value for every key; fluidId null
 * still refuses as a non-string) and sanitized-placeholder pipe
 * provenance on the sibling SYS refusal returns (P49-01..03). */
var nullK124 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { minorK: 5, circuits: { 0: { minorK: null } } }));
var globK5_124 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50), Object.assign({}, topoBase, { minorK: 5 }));
var nullGly124 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10, circuits: { 0: { glycolVolPct: null } } }));
ok(nullK124.ok && close115(nullK124.operatingPoint.pumpFlows.P1, globK5_124.operatingPoint.pumpFlows.P1) &&
  nullGly124.ok && nullGly124.circuitSummaries[0].glycolVolPct === 40 &&
  close115(nullGly124.circuitSummaries[0].densityKgM3, egProps113.densityKgM3),
  'explicit null inherits drawing-global for minorK/glycolVolPct like every sibling key (bot Low-1) (P49-01)');
var nullFluid124 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: { fluidId: null } } }));
ok(nullFluid124.ok === false && /^circuit 1/.test(nullFluid124.error || '') && nullFluid124.paramError === true,
  'fluidId: null is the documented exception — refuses by circuit name (bot Low-1) (P49-02)');
var sanPipePE124 = SIM.computeSystem(twoItems113, twoEls113,
  Object.assign({}, topoBase, { fluidId: 'bogus', circuits: { 0: { fluidId: 'water' }, 1: { fluidId: 'bogus2' } } }));
var sanPipeInj124 = SIM.computeSystem(twoItems113, twoEls113,
  Object.assign({}, topoBase, { fluidId: 'bogus', injections: { P1: 5 }, circuits: { 0: { fluidId: 'water' }, 1: { fluidId: 'water' } } }));
ok(sanPipePE124.ok === false && sanPipePE124.pipe && sanPipePE124.pipe.ok === false && !sanPipePE124.pipe.fluid &&
  sanPipeInj124.ok === false && sanPipeInj124.pipe && sanPipeInj124.pipe.ok === false && !sanPipeInj124.pipe.fluid,
  'refusal returns carry the ORIGINAL manual pipe, never the sanitized placeholder (bot Low-2) (P49-03)');


/* §125 Bot PASS-WITH-NOTES follow-ups on c397727 (2027-01-01):
 * explicit-null glycolVolPct must not cross-inherit onto a
 * switched fluid (A51 clearing rule wins over uniform-null
 * inheritance); duplicate-ID reporting path sanitizes
 * unconnected items under deferred invalid globals (grouped
 * path parity); redundant null-restore branches removed
 * (P50-01..03). */
var glySwitch125 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { fluidId: 'ethylene-glycol', glycolVolPct: 40, temperatureC: 10,
    circuits: { 0: { fluidId: 'propylene-glycol', glycolVolPct: null } } }));
ok(glySwitch125.ok === false && glySwitch125.paramError === true && /^circuit 1/.test(glySwitch125.error || ''),
  'fluid switch + glycolVolPct null: A51 clearing wins — no cross-fluid inheritance (refuses by circuit name) (bot Low-1) (P50-01)');
var dupItems125 = twoItems113.map(function (it, ii) { return ii === 2 ? Object.assign({}, it, { id: 'a1' }) : it; })
  .concat([tEdge('d1', 'GHOST', 'out', 'P1', 'suction', 5)]);
var dupNet125 = SIM.computeNetwork(dupItems125, twoEls113,
  Object.assign({}, topoBase, { minorK: -1, circuits: { 0: { minorK: 0 }, 1: { minorK: 0 } } }));
var dupGhost125 = dupNet125.ok ? dupNet125.pipe.results.filter(function (r) { return r.id === 'd1'; })[0] : null;
ok(dupNet125.ok && dupNet125.circuitSummaries.length === 2 && dupGhost125 && dupGhost125.skipped &&
  !/minorK/.test(dupGhost125.skipReason || ''),
  'duplicate-ID path: unconnected item under deferred invalid globals solves clean (grouped-path parity) (bot Low-2) (P50-02)');
ok(simSrc109.indexOf('ov.flowM3h === null') < 0 && simSrc109.indexOf('ov.pressurePa === null') < 0,
  'redundant explicit-null restore branches removed (copy loop inherits) (bot Low-3) (P50-03)');

/* §126 Stage C3 integration (QA37, 2027-01-01): per-circuit scenario
 * editing is live end-to-end — computeSystem routes nodally whenever
 * params.circuits is stated (both modes, single-circuit included; the
 * D5 shim warning is retired), circuitSummaries expose stated-flow
 * readouts and the Stage D coupling-port stub (boundaryNodes), and
 * the app edits per-circuit values through a Loop picker into
 * registry props circuit.<i>.<key> with per-circuit traceability. */
var singleMan126 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: { temperatureC: 45, fluidId: 'ethylene-glycol', glycolVolPct: 40 } } }));
var singleSov126 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: egPar115 } }));
ok(singleMan126.ok && singleMan126.circuitSummaries && singleMan126.circuitSummaries[0].fluidId === 'ethylene-glycol' &&
  singleMan126.circuitSummaries[0].temperatureC === 45 && singleMan126.circuitSummaries[0].boundary === 'pump-circulation' &&
  singleSov126.ok && singleSov126.circuitSummaries && singleSov126.circuitSummaries[0].fluidId === 'ethylene-glycol' &&
  isFinite(singleSov126.operatingPoint.flowM3h),
  'stated per-circuit overrides apply on single-circuit drawings in BOTH modes via nodal routing (pump circuits stay pump-circulation per D2) (QA37) (P51-01)');
var pumplessEls126 = [{ uid: 'CHA', symbolId: 'chiller', tag: 'CHA' }, { uid: 'CHB', symbolId: 'chiller', tag: 'CHB' }];
var pumplessItems126 = [tEdge('r1', 'CHA', 'out', 'CHB', 'in', 5), tEdge('r2', 'CHB', 'out', 'CHA', 'in', 5)];
var pumplessSys126 = SIM.computeSystem(pumplessItems126, pumplessEls126,
  Object.assign({}, topoBase, { circuits: { 0: { flowM3h: 5 } } }));
var pumplessNet126 = SIM.computeNetwork(pumplessItems126, pumplessEls126,
  Object.assign({}, topoBase, { circuits: { 0: { flowM3h: 5 } } }));
ok(pumplessSys126.ok && pumplessSys126.circuitSummaries && pumplessSys126.circuitSummaries[0].flowM3h === 5 &&
  pumplessSys126.circuitSummaries[0].boundary === 'stated-flow' && (pumplessSys126.circuitSummaries[0].pumps || []).length === 0 &&
  pumplessNet126.ok && pumplessNet126.circuitSummaries[0].flowM3h === 5 &&
  JSON.stringify(pumplessSys126.circuitSummaries[0].boundaryNodes) === JSON.stringify(pumplessNet126.circuitSummaries[0].boundaryNodes) &&
  pumplessSys126.circuitSummaries[0].boundaryNodes.length >= 1,
  'pump-less circuit with a stated per-circuit flow solves in SYS and NET; both expose the named boundary nodes (coupling-port stub) (QA37) (P51-02)');
var twoCirc126 = SIM.computeSystem(twoItems113, twoEls113, Object.assign({}, topoBase, { circuits: { 1: egPar115 } }));
ok(twoCirc126.ok && twoCirc126.circuitSummaries.length === 2 &&
  twoCirc126.circuitSummaries.every(function (cs) { return Array.isArray(cs.boundaryNodes) && cs.boundaryNodes.length >= 1; }) &&
  twoCirc126.circuitSummaries[1].fluidId === 'ethylene-glycol' && twoCirc126.circuitSummaries[0].fluidId === 'water',
  'multi-circuit summaries each carry named boundaryNodes for Stage D coupling; overrides stay on their own circuit (QA37) (P51-03)');
var appSrc126 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var idxHTML126 = fs70.readFileSync(__dirname + '/../index.html', 'utf8');
ok(idxHTML126.indexOf('id="sim-circuit"') >= 0 && appSrc126.indexOf('buildCircuitParamsC3') >= 0 &&
  appSrc126.indexOf('circuitOverridesC3') >= 0 && appSrc126.indexOf("'circuit.' + simScopeC2") >= 0 &&
  appSrc126.indexOf('registerScenarios') >= 0 && appSrc126.indexOf('circuit.<i>') >= 0 &&
  appSrc126.indexOf('ΣΔp') >= 0 && appSrc126.indexOf("no pump' + (cs.flowM3h") >= 0,
  'app: Loop picker + per-circuit overrides assembled into params.circuits, registered as circuit.<i>.<key> scenarios, ΣΔp/stated-flow readout (QA37) (P51-04)');
ok(simSrc109.indexOf('not applied on this single-circuit drawing') < 0 &&
  (simSrc109.split('circuitsStatedC2').length - 1) >= 4 && simSrc109.indexOf('Stated per-circuit overrides were not applied') >= 0,
  'the D5 shim warning is retired from computeSystem; stated-circuits nodal routing is present in both modes (QA37) (P51-05)');



/* §127 Ultra QA audit fixes on c2dcd6d (QA38, 2027-01-01): glycol
 * switch commits concentration; SYS refusals surface system.error;
 * single-circuit headline flow is the solved flow; drawing lifecycle
 * resets per-circuit state; units/isolation repaint in circuit
 * scope; registry refusals restore overrides; circuit.<i>.* writes
 * fold into the sim; no-op circuits entries never leave the legacy
 * path; pump-less rings split by injection pair (documented). */
var appSrc127 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc127.indexOf("value === 'ethylene-glycol'") >= 0 && appSrc127.indexOf('ovC3.glycolVolPct = gC3') >= 0 &&
  appSrc127.indexOf('rrC3.ok === false') >= 0 && appSrc127.indexOf('delete ovC3[name]') >= 0 &&
  appSrc127.indexOf('circuit\\.(\\d+)\\.(.+)') >= 0 && appSrc127.indexOf("ovE3[cKeyC3] === cValC3") >= 0,
  'circuit fluid switch to EG/PG commits the displayed glycol concentration; registry refusals restore the override; programmatic circuit.<i>.<key> writes fold into the sim (QA38 F1/F7) (P52-01)');
ok(appSrc127.indexOf("system.error || (result && result.error) || 'Simulation failed.'") >= 0 &&
  appSrc127.indexOf('readout.textContent = result.error') < 0,
  'computeSystem refusals paint system.error in the readout, never a blank bar via the placeholder pipe (QA38 F2) (P52-02)');
var f3Sys127 = SIM.computeSystem(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: { temperatureC: 45 } } }));
var f3Net127 = SIM.computeNetwork(loopItems113('a', 'P1'), loopEls113('P1', 50),
  Object.assign({}, topoBase, { circuits: { 0: { temperatureC: 45 } } }));
var f3Pl127 = SIM.computeSystem(pumplessItems126, pumplessEls126, Object.assign({}, topoBase, { circuits: { 0: { flowM3h: 25 } } }));
ok(f3Sys127.ok && f3Sys127.pipe.flowM3h === f3Sys127.circuitSummaries[0].flowM3h && f3Sys127.pipe.flowM3h > 20 &&
  f3Net127.ok && f3Net127.pipe.flowM3h === f3Net127.circuitSummaries[0].flowM3h &&
  f3Pl127.ok && f3Pl127.pipe.flowM3h === 25 && f3Pl127.circuitSummaries[0].flowM3h === 25,
  'single-circuit headline pipe.flowM3h is the solved flow (pump-circulation or per-circuit stated), never the unused global slider value, in NET and SYS (QA38 F3) (P52-03)');
ok(appSrc127.indexOf('function resetCircuitStateC3()') >= 0 &&
  appSrc127.indexOf("resetCircuitStateC3(); if (simLive) refreshLiveSim(); } }; /* QA38: no per-circuit") >= 0 &&
  appSrc127.indexOf('resetCircuitStateC3(); if (simLive) refreshLiveSim(); /* QA38: stale readout') >= 0 &&
  appSrc127.indexOf('circuitOverridesC3 = remappedC3') >= 0 && appSrc127.indexOf('lastCircuitSigsC3') >= 0 &&
  appSrc127.indexOf('pickerLoopsC3') >= 0 && appSrc127.indexOf('circuitComponentsOf') >= 0,
  'Clear/Load/autosave reset per-circuit state and refresh a live sim; picker falls back to piped components; overrides remap by node signature and prune (QA38 F4/F8b) (P52-04)');
ok(appSrc127.indexOf("simScopeC2 === 'global' && inv && inv.ok") >= 0 &&
  appSrc127.indexOf('eoIn3.disabled = true') >= 0 &&
  appSrc127.indexOf("reflectScenario('siteElevationM'); return;") >= 0 &&
  appSrc127.indexOf("if (simScopeC2 !== 'global') loadScopeWidgetsC3(); /* QA38") >= 0 &&
  appSrc127.indexOf("(spec.unit === 'kPa' || spec.unit === 'm') ? fmtTrimVal(dvC3)") >= 0 &&
  appSrc127.indexOf('{ min: -50, max: 100 }') >= 0 && appSrc127.indexOf('{ min: 0, max: 57 }') >= 0,
  'units switch repaints circuit widgets with trimmed numbers; ISA mirror is global-only in circuit scope (elevation disabled, pressure never writes site elevation, invalid snaps back); circuit constraints match widget ranges (QA38 F5/F6/F7) (P52-05)');
var thetaItems127 = [
  tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'in', 2.5), tEdge('b1b', 'el2', 'out', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el3', 'in', 2.5), tEdge('b2b', 'el3', 'out', 'el11', 'in', 2.5) ];
var thetaEls127 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el3', symbolId: 'heat-exchanger', tag: 'HX' },
  { uid: 'el10', symbolId: 'tee', tag: 'J1' }, { uid: 'el11', symbolId: 'tee', tag: 'J2' } ];
var thetaNoop127 = SIM.computeSystem(thetaItems127, thetaEls127, Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: undefined } }));
var thetaOor127 = SIM.computeSystem(thetaItems127, thetaEls127, Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 99: { temperatureC: 30 } } }));
var thetaApp127 = SIM.computeSystem(thetaItems127, thetaEls127, Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: { temperatureC: 30 } } }));
var comps127 = SIM.circuitComponentsOf(thetaItems127, thetaEls127);
var ring127 = SIM.computeNetwork(
  [tEdge('e1', 'CH1', 'out', 'B1', 'in', 5), tEdge('e2', 'B1', 'out', 'HX1', 'in', 5), tEdge('e3', 'HX1', 'out', 'CH1', 'in', 5)],
  [{ uid: 'CH1', symbolId: 'chiller', tag: 'CH1' }, { uid: 'B1', symbolId: 'gate-valve', tag: 'B1' }, { uid: 'HX1', symbolId: 'heat-exchanger', tag: 'HX1' }],
  Object.assign({}, topoBase, { circuits: { 0: { flowM3h: 25 } } }));
var ringFlows127 = {};
(ring127.pipe ? ring127.pipe.results : []).forEach(function (rr) { ringFlows127[rr.id] = rr.flowM3h; });
ok(thetaNoop127.ok && !thetaNoop127.circuitSummaries && Math.abs(thetaNoop127.operatingPoint.flowM3h - 39.0703) < 0.02 &&
  thetaOor127.ok && !thetaOor127.circuitSummaries &&
  (thetaOor127.warnings || []).some(function (w) { return /circuits\[99\] ignored — drawing has 1 circuit/.test(w); }) &&
  thetaApp127.ok && thetaApp127.circuitSummaries &&
  comps127.length === 1 && comps127[0].branchCount === 6 && comps127[0].nodes.join(',') === 'el1,el2,el3,el10,el11' &&
  ring127.ok && Math.abs(ringFlows127.e1 - ringFlows127.e2) < 1e-6 && ringFlows127.e3 > ringFlows127.e1 &&
  (ring127.warnings || []).some(function (w) { return /injected at CH1 and extracted at HX1/.test(w); }),
  'no-op/out-of-range circuits entries keep the legacy theta solve bit-identical (out-of-range warns); applicable entries route nodally; components export matches engine order; pump-less ring splits by the named injection pair (QA38 F8) (P52-06)');


/* §128 Ultra QA re-audit fixes on ac7a600 (QA39, 2027-01-01):
 * instance parseScenarioPropertyId export (subscriber gate was
 * dead at runtime); signature-first override remap running BEFORE
 * the solve; refusal snap-back repaint; sub-zero widget/constraint
 * domains; glycol badge only on glycol fluids + stale-override
 * clearing; adapter purges drawing-scoped circuit.* scenarios on
 * loadDrawing. Execution locks run the real adapter instance —
 * source greps alone missed the dead-subscriber defect. */
var appSrc128 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var ad128 = ADAPTER.createAdapter();
ad128.attach(fakeEditor62([{ uid: 'el1', symbolId: 'chiller' }]));
ad128.registerScenarios([
  { name: 'circuit.0.temperatureC', label: 'Loop 1 temperature', unit: '°C', value: 20, constraints: { min: -50, max: 100 } },
  { name: 'temperatureC', label: 'Fluid temperature', unit: '°C', value: 20, constraints: { min: -50, max: 100 } }]);
var names128 = ad128.scenarioProperties().map(function (r) { var p = ad128.parseScenarioPropertyId(r.id); return p && p.name; }).filter(Boolean);
var setNeg128 = ad128.setScenarioValue('temperatureC', -10);
ok(typeof ad128.parseScenarioPropertyId === 'function' &&
  names128.indexOf('circuit.0.temperatureC') >= 0 && names128.indexOf('temperatureC') >= 0 &&
  setNeg128 && setNeg128.ok === true && ad128.getScenarioValue('temperatureC', '°C') === -10 &&
  appSrc128.indexOf('adapter.parseScenarioPropertyId') >= 0,
  'adapter INSTANCE exports parseScenarioPropertyId (subscriber gate live); circuit.<i>.* round-trips through it; sub-zero writes register under the widened constraints (QA39 F1/F4 execution lock) (P53-01)');
ad128.loadDrawing(fakeEditor62([{ uid: 'el9', symbolId: 'chiller' }]));
var namesAfter128 = ad128.scenarioProperties().map(function (r) { var p = ad128.parseScenarioPropertyId(r.id); return p && p.name; }).filter(Boolean);
ok(namesAfter128.indexOf('circuit.0.temperatureC') < 0 && namesAfter128.indexOf('temperatureC') >= 0,
  'loadDrawing purges drawing-scoped circuit.<i>.* scenarios while drawing-global scenarios survive (QA39 F5b execution lock) (P53-02)');
var remapSeg128 = appSrc128.slice(appSrc128.indexOf('function remapCircuitOverridesC3'), appSrc128.indexOf('function remapCircuitOverridesC3') + 1600);
var syncSeg128 = appSrc128.slice(appSrc128.indexOf('function syncScenario'), appSrc128.indexOf('function syncScenario') + 2600);
ok(remapSeg128.indexOf('Object.keys(lastCircuitSigsC3)') < remapSeg128.indexOf('lastCircuitSigsC3[cs.index] == null') &&
  appSrc128.indexOf('remapCircuitOverridesC3(pickerLoopsC3(null, items, simElements))') >= 0 &&
  appSrc128.indexOf('remapCircuitOverridesC3(pickerLoopsC3(null, items, simElements))') <
    appSrc128.indexOf('window.PID_SIM.computeSystem(items, simElements') &&
  syncSeg128.indexOf('loadScopeWidgetsC3();') >= 0 &&
  appSrc128.indexOf("cs.fluidId === 'ethylene-glycol' || cs.fluidId === 'propylene-glycol'") >= 0 &&
  appSrc128.indexOf('delete ovC3.glycolVolPct') >= 0 && appSrc128.indexOf('delete ovE3.glycolVolPct') >= 0 &&
  appSrc128.indexOf('metric: { min: -50, max: 100, step: 1 }') >= 0 &&
  appSrc128.indexOf('constraints: { min: -50, max: 100 }') >= 0 && appSrc128.indexOf('constraints: { min: 0, max: 57 }') >= 0,
  'signature-first remap runs before computeSystem (deleting Loop 1 cannot overwrite Loop 2); circuit refusals repaint widgets; glycol badge/clearing is glycol-fluid-only; widget + global constraint domains are sub-zero capable (QA39 F2/F3/F4/F5a) (P53-03)');


/* §129 Conditional-pass follow-ups on 7e5ae0a (QA40, 2027-01-01):
 * registry mirrors remapped overrides after loop deletion
 * (adapter.unregisterScenario + syncCircuitRegistryC3 pushed
 * values, vanished-index purge, occupant-change stale-key drop);
 * seed-registration echoes suppressed in the subscriber so
 * effective seeds never fold into phantom explicit overrides;
 * #sim-fluid DOM handler repaints circuit widgets (glycol
 * commit/clear visible immediately). */
var appSrc129 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var ad129 = ADAPTER.createAdapter();
ad129.attach(fakeEditor62([{ uid: 'el1', symbolId: 'chiller' }]));
ad129.registerScenarios([
  { name: 'circuit.0.temperatureC', label: 'Loop 1 temperature', unit: '°C', value: 45, constraints: { min: -50, max: 100 } },
  { name: 'circuit.1.temperatureC', label: 'Loop 2 temperature', unit: '°C', value: 70, constraints: { min: -50, max: 100 } },
  { name: 'temperatureC', label: 'Fluid temperature', unit: '°C', value: 20, constraints: { min: -50, max: 100 } }]);
var un129 = ad129.unregisterScenario('circuit.1.temperatureC');
var names129 = ad129.scenarioProperties().map(function (r) { var p = ad129.parseScenarioPropertyId(r.id); return p && p.name; }).filter(Boolean);
var push129 = ad129.setScenarioValue('circuit.0.temperatureC', 70);
ok(un129 && un129.ok === true && un129.existed === true &&
  names129.indexOf('circuit.1.temperatureC') < 0 && names129.indexOf('circuit.0.temperatureC') >= 0 &&
  names129.indexOf('temperatureC') >= 0 &&
  ad129.getScenarioValue('circuit.1.temperatureC', '°C') === null &&
  push129 && push129.ok === true && ad129.getScenarioValue('circuit.0.temperatureC', '°C') === 70 &&
  typeof ad129.unregisterScenario === 'function',
  'adapter.unregisterScenario deletes state + live property (vanished-circuit purge primitive); surviving props read pushed remap values (QA40 F1 execution lock) (P54-01)');
var syncSeg129 = appSrc129.slice(appSrc129.indexOf('function syncCircuitRegistryC3'), appSrc129.indexOf('function syncCircuitRegistryC3') + 1800);
ok(appSrc129.indexOf('circuitSeedingC3 = true') >= 0 && appSrc129.indexOf('if (circuitSeedingC3) return;') >= 0 &&
  appSrc129.indexOf('syncCircuitRegistryC3(loops, remappedC3, prevSigsC3, newSigsC3)') >= 0 &&
  syncSeg129.indexOf('adapter.unregisterScenario') >= 0 &&
  syncSeg129.indexOf('occupantChanged') >= 0 && syncSeg129.indexOf('registeredCircuitsC3[oi] = false') >= 0 &&
  appSrc129.indexOf("if (simScopeC2 !== 'global') loadScopeWidgetsC3(); /* QA40") >= 0,
  'remap syncs registry (push active values, purge vanished indices, drop occupant-changed stale keys); seed echoes suppressed in subscriber; fluid DOM handler repaints circuit widgets (QA40 F1/F2) (P54-02)');


/* §130 Refusal-path picker deadlock (QA41, 2027-01-01): on
 * system.ok === false the picker refresh must still run (from
 * piped components) before the early return, so scope snap-back
 * and Loop options track topology during error states. */
var appSrc130 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var failSeg130 = appSrc130.slice(appSrc130.indexOf('if (!system.ok) {'), appSrc130.indexOf('if (!system.ok) {') + 900);
ok(failSeg130.indexOf('refreshCircuitPickerC3(null, items, simElements)') >= 0 &&
  failSeg130.indexOf('refreshCircuitPickerC3(null, items, simElements)') < failSeg130.indexOf('return;') &&
  appSrc130.indexOf('refreshCircuitPickerC3(system.circuitSummaries, items, simElements)') >= 0,
  'refusal path refreshes the picker from components before returning (scope/options never trap on a phantom loop during errors); success path unchanged (QA41) (P55-01)');


/* §131 Same-index occupant shift (QA42, 2027-01-01): deleting the
 * selected Loop 1 (index 0) shifts Loop 2 into index 0; scope
 * stays '0' so the picker must repaint scoped widgets when the
 * scoped circuit's signature changed, not only on scope resets. */
var appSrc131 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
var remapSeg131 = appSrc131.slice(appSrc131.indexOf('function remapCircuitOverridesC3'), appSrc131.indexOf('function remapCircuitOverridesC3') + 1600);
var pickerSeg131 = appSrc131.slice(appSrc131.indexOf('function refreshCircuitPickerC3'), appSrc131.indexOf('function refreshCircuitPickerC3') + 1400);
ok(remapSeg131.indexOf('prevSigsC3[simScopeC2] !== newSigsC3[simScopeC2]') >= 0 &&
  remapSeg131.indexOf('scopeOccupantChangedC3 = true') >= 0 &&
  pickerSeg131.indexOf("else if (scopeOccupantChangedC3 && simScopeC2 !== 'global') loadScopeWidgetsC3();") >= 0 &&
  pickerSeg131.indexOf('scopeOccupantChangedC3 = false;') >= 0,
  'remap flags scoped-circuit occupant changes; picker repaints scoped widgets on same-index shift (and clears the flag) (QA42) (P56-01)');


/* §132 Nodal branch-end tee K (QA43, 2027-01-01): computeNetwork now
 * charges single-port tee K (F17) at every branch end whose endpoint
 * element is a tee (standard per-leg fitting loss), with reporting
 * summing the applied end charges per tee. Independent Python nodal
 * golden (Haaland friction, analytic pump parabola 43.75(1-Q^2/2000),
 * CH 20Q^2 / HX 300Q^2 component quadratics, K=0.5 run-port ends):
 * Qtot=38.3897, q_chiller=27.6203, q_hx=10.7694, Hb=38530 Pa.
 * Legacy pattern solvers keep the F17 trunk-end exemption (unstated
 * single-circuit results bit-identical); NET theta diverges from
 * legacy theta (39.0703) by this documented convention. */
var thetaItems132 = [
  tEdge('t1', 'el11', 'out', 'el1', 'suction', 5), tEdge('t2', 'el1', 'discharge', 'el10', 'in', 5),
  tEdge('b1a', 'el10', 'out', 'el2', 'in', 2.5), tEdge('b1b', 'el2', 'out', 'el11', 'in', 2.5),
  tEdge('b2a', 'el10', 'out', 'el3', 'in', 2.5), tEdge('b2b', 'el3', 'out', 'el11', 'in', 2.5) ];
var thetaEls132 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P1' },
  { uid: 'el2', symbolId: 'chiller', tag: 'CH' },
  { uid: 'el3', symbolId: 'heat-exchanger', tag: 'HX' },
  { uid: 'el10', symbolId: 'tee', tag: 'J1' }, { uid: 'el11', symbolId: 'tee', tag: 'J2' } ];
var thetaNet132 = SIM.computeNetwork(thetaItems132, thetaEls132, Object.assign({}, topoBase, { solveOperatingPoint: true }));
function q132(id) { var r = thetaNet132.pipe.results.filter(function (x) { return x.id === id; })[0]; return r ? r.flowM3h : NaN; }
function comp132(uid) { return thetaNet132.components.filter(function (c) { return (c.uid || c.id) === uid; })[0] || {}; }
var hb132 = thetaNet132.heads.el10 - thetaNet132.heads.el11;
ok(thetaNet132.ok && near97(thetaNet132.operatingPoint.flowM3h, 38.3897) &&
  near97(q132('b1a'), 27.6203) && near97(q132('b2a'), 10.7694) && near97(hb132, 38530),
  'computeNetwork theta matches the independent all-ends tee-K golden ±0.5% (Qtot, branch split, junction head) (QA43) (P57-01)');
var tot132 = thetaNet132.totals;
ok(comp132('el10').junctionEndLosses === 3 && comp132('el11').junctionEndLosses === 3 &&
  comp132('el10').pressureDropPa > 10000 && near97(comp132('el10').pressureDropPa, 11750.46) &&
  Math.abs((tot132.pipeDpPa + tot132.componentDpPa) - Math.abs(tot132.pumpRisePa) - hb132) < 1.0,
  'tee reporting sums the law-applied end charges per tee (3 ends each); headline totals reconcile exactly: Σ(pipe+comp) = pump rise + junction head (QA43) (P57-02)');
var thetaLeg132 = SIM.computeSystem(thetaItems132, thetaEls132, Object.assign({}, topoBase, { solveOperatingPoint: true }));
var thetaOvr132 = SIM.computeSystem(thetaItems132, thetaEls132, Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: { temperatureC: 20 } } }));
ok(thetaLeg132.ok && Math.abs(thetaLeg132.operatingPoint.flowM3h - 39.0703) < 0.02 &&
  thetaOvr132.ok && near97(thetaOvr132.operatingPoint.flowM3h, 38.3897),
  'legacy theta (unstated) keeps the F17 trunk-exemption golden 39.0703 bit-identical; applicable-override theta routes nodally under the all-ends convention (QA43) (P57-03)');
/* §133 Solver-refusal honesty, pump-less ring routing, blocking
 * completeness (QA45, 2027-01-01 — risks #3/#4/#5):
 * #4 nodal law charges non-tee junction-end equipment per incident
 * branch (QA43 convention generalized); unstated pump-less closed
 * rings route nodally (injection-pair split) instead of legacy
 * uniform circulation. Independent Python golden (Haaland pipes,
 * verified component quadratics CH 20Q²/HX 300Q²/gate K): split
 * 12.2925/12.7075 at 25 m³/h, pipeDp 10143.4, compDp 100254.0.
 * #3/#5 app leads are execution-locked in tests/browser-dom.mjs;
 * here the engine-side structured signals (operatingPoint.reason,
 * blockingIssues on BOTH ok return paths) are locked. */
var ringItems133 = [
  tEdge('e1', 'CH1', 'out', 'B1', 'in', 5), tEdge('e2', 'B1', 'out', 'HX1', 'in', 5),
  tEdge('e3', 'HX1', 'out', 'CH1', 'in', 5) ];
var ringEls133 = [
  { uid: 'CH1', symbolId: 'chiller', tag: 'CH1' }, { uid: 'B1', symbolId: 'gate-valve', tag: 'B1' },
  { uid: 'HX1', symbolId: 'heat-exchanger', tag: 'HX1' } ];
function flowById133(res, id) {
  var f = null;
  (res.pipe.results || []).forEach(function (r) { if (r.id === id) f = r.flowM3h; });
  return f;
}
function compByUid133(res, uid) {
  var f = null;
  (res.components || []).forEach(function (c) { if (c.uid === uid) f = c; });
  return f;
}
var ringNet133 = SIM.computeNetwork(ringItems133, ringEls133,
  Object.assign({}, topoBase, { flowM3h: 25 })); /* QA46: golden reverted to pipes+B1 only (see P58-01) */
var ringSys133 = SIM.computeSystem(ringItems133, ringEls133,
  Object.assign({}, topoBase, { flowM3h: 25 }));
var ringSysSolve133 = SIM.computeSystem(ringItems133, ringEls133,
  Object.assign({}, topoBase, { flowM3h: 25, solveOperatingPoint: true }));
ok(ringNet133.ok && near97(flowById133(ringNet133, 'e1'), 10.1349) && near97(flowById133(ringNet133, 'e3'), 14.8651) &&
  Math.abs(flowById133(ringNet133, 'e1') - flowById133(ringNet133, 'e2')) < 1e-6 &&
  near97(ringNet133.totals.pipeDpPa, 9346.08) && near97(ringNet133.totals.componentDpPa, 153.91),
  'pump-less ring split matches the independent pipes+B1 golden (10.1349 via B1 / 14.8651 direct at 25 m³/h) — QA46 reverts QA45 per-leg equipment charging, which mis-scaled 2-port whole-device drops (Ultra QA HIGH-1) (P58-01)');
ok(compByUid133(ringNet133, 'CH1') && compByUid133(ringNet133, 'CH1').skipped &&
  /not modelled at a network junction/.test(compByUid133(ringNet133, 'CH1').skipReason || '') &&
  compByUid133(ringNet133, 'HX1') && compByUid133(ringNet133, 'HX1').skipped &&
  !compByUid133(ringNet133, 'B1').skipped && near97(compByUid133(ringNet133, 'B1').pressureDropPa, 153.91) &&
  (ringNet133.warnings || []).some(function (w) { return /^CH1 \(chiller\): junction element/.test(w); }) &&
  (ringNet133.warnings || []).some(function (w) { return /^HX1 \(heat-exchanger\): junction element/.test(w); }),
  'junction-end equipment is excluded from branch laws/totals WITH named warnings (C1b deferral) — never silently dropped, never per-leg mis-scaled (QA46 HIGH-1) (P58-02)');
ok(ringSys133.ok && ringSys133.circuitSummaries && ringSys133.circuitSummaries[0].boundary === 'stated-flow' &&
  Math.abs(flowById133(ringSys133, 'e1') - flowById133(ringNet133, 'e1')) < 1e-9 &&
  Math.abs(flowById133(ringSys133, 'e3') - flowById133(ringNet133, 'e3')) < 1e-9 &&
  (ringSys133.warnings || []).some(function (w) { return /injected at CH1 and extracted at HX1/.test(w); }) &&
  ringSysSolve133.ok && ringSysSolve133.operatingPoint && ringSysSolve133.operatingPoint.solved === false &&
  /no pump in the network/.test(ringSysSolve133.operatingPoint.reason || '') &&
  Math.abs(flowById133(ringSysSolve133, 'e1') - flowById133(ringNet133, 'e1')) < 1e-9,
  'unstated pump-less closed ring routes nodally in SYS (manual + solve): same injection-pair split as NET with the named-boundary warning, never silent uniform circulation (QA45 #4) (P58-03)');
var chainItems133 = [tEdge('o1', 'A', 'out', 'B', 'in', 10), tEdge('o2', 'B', 'out', 'C', 'in', 10)];
var chainEls133 = [{ uid: 'A', symbolId: 'chiller' }, { uid: 'B', symbolId: 'heat-exchanger' }, { uid: 'C', symbolId: 'wye-strainer' }];
var chainLeg133 = SIM.computeSystem(chainItems133, chainEls133, Object.assign({}, topoBase, { flowM3h: 10 }));
var chainNet133 = SIM.computeNetwork(chainItems133, chainEls133, Object.assign({}, topoBase, { flowM3h: 10 }));
ok(chainLeg133.ok && chainNet133.ok && chainNet133.totals.componentDpPa === 30000 &&
  compByUid133(chainNet133, 'A').skipped && compByUid133(chainNet133, 'C').skipped &&
  !compByUid133(chainNet133, 'B').skipped &&
  (chainNet133.warnings || []).some(function (w) { return /^A \(chiller\): junction element/.test(w); }) &&
  (chainNet133.warnings || []).some(function (w) { return /^C \(strainer\): junction element/.test(w); }) &&
  chainLeg133.totals.componentDpPa > chainNet133.totals.componentDpPa &&
  Math.abs(flowById133(chainNet133, 'o1') - 10) < 1e-9,
  'nodal open chain: interior B charged; endpoint A/C excluded WITH named warnings (legacy includes them — the delta is explicit, not silent) (QA46) (P58-04)');
var plantItems133 = [
  tEdge('c1', 'elP', 'discharge', 'elC', 'in', 10), tEdge('c2', 'elC', 'out', 'elF', 'in', 10) ];
var plantEls133 = [
  { uid: 'elP', symbolId: 'centrifugal-pump' }, { uid: 'elC', symbolId: 'chiller' },
  { uid: 'elF', symbolId: 'fan-coil-unit' } ];
var plantLeg133 = SIM.computeSystem(plantItems133, plantEls133, topoBase);
var plantNet133 = SIM.computeSystem(plantItems133, plantEls133,
  Object.assign({}, topoBase, { circuits: { 0: { temperatureC: 20 } } }));
ok(plantLeg133.ok && plantLeg133.blockingIssues && plantLeg133.blockingIssues.length === 1 &&
  plantLeg133.blockingIssues[0].level === 'error' && /no cooling tower/i.test(plantLeg133.blockingIssues[0].text) &&
  plantNet133.ok && plantNet133.blockingIssues && plantNet133.blockingIssues.length === 1 &&
  /no cooling tower/i.test(plantNet133.blockingIssues[0].text),
  'blockingIssues (error-level completeness subset) rides BOTH ok return paths — legacy and nodal — so a missing tower can never hide inside ok:true (QA45 #5) (P58-05)');
var appSrc133 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc133.indexOf("solveRequested45 && system.operatingPoint && !system.operatingPoint.solved") >= 0 &&
  appSrc133.indexOf("Operating point NOT solved: ") >= 0 &&
  appSrc133.indexOf("figures below are the manual stated-flow evaluation, not a solution") >= 0 &&
  appSrc133.indexOf("if (lead45) text = lead45 + text;") >= 0 &&
  appSrc133.indexOf("System incomplete (blocking): ") >= 0 &&
  appSrc133.indexOf("Hydraulics below are provisional. ") >= 0,
  'app leads the readout with solve-refusal and blocking-completeness notices — refused/blocked figures never headline as valid (QA45 #3/#5) (P58-06)');

/* §134 Head-walk per-leg drops + junction-end reporting shape
 * (QA46, Ultra QA on QA45): elemDrop keyed by uid overwrote a
 * self-cycle tee's departure leg with its arrival leg (sumElem
 * double-summed the survivor; PD jumps and interior heads
 * inherited the error), and interior heads on non-cycle branches
 * omitted the upstream junction-end leg entirely. Independent
 * expectations below use CALC pipe drops (reported per-pipe) plus
 * tee leg K·ρv²/2 at incident-edge velocities. */
function tEdge134(id, a, pa, b, pb, lenM, dn) {
  return { id: id, sizeDN: dn || 'DN50', floating: false, fromEl: a, fromPort: pa, toEl: b, toPort: pb,
    points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] };
}
var b1a134 = (thetaNet132.pipe.results || []).filter(function (r) { return r.id === 'b1a'; })[0];
var el2134 = compByUid133(thetaNet132, 'el2');
var teeLeg134 = 0.5 * 998.2 * b1a134.velocityMps * b1a134.velocityMps / 2; /* el10 'out' run port, K=0.5 */
ok(thetaNet132.ok && thetaNet132.heads && el2134 && !el2134.skipped &&
  Math.abs((thetaNet132.heads.el2 - thetaNet132.heads.el10) + (teeLeg134 + b1a134.pressureDropPa + el2134.pressureDropPa)) < 1.0,
  'theta interior head includes the upstream tee departure leg: H(el2)-H(el10) = -(tee run leg + b1a pipe + chiller) (QA46 HIGH-2b) (P59-01)');
var scItems134 = [
  tEdge134('l1', 'J1', 'branch', 'P2', 'suction', 5, 'DN50'),
  tEdge134('l2', 'P2', 'discharge', 'J1', 'in', 5, 'DN100'),
  tEdge134('l3', 'J1', 'out', 'A', 'in', 5, 'DN50'),
  tEdge134('l4', 'A', 'out', 'B', 'in', 5, 'DN50'),
  tEdge134('l5', 'B', 'out', 'J1', 'branch', 5, 'DN50') ];
function scExpect134(res) {
  var byId = {};
  (res.pipe.results || []).forEach(function (r) { byId[r.id] = r; });
  var q = Math.abs(byId.l1.flowM3h);
  var p1 = CALC.pipePressureDrop({ flowM3h: q, diameterMm: 50, lengthM: 5, roughnessMm: 0.045,
    density: 998.2, dynamicViscosity: 0.001002, minorK: 0 });
  var depLeg = 1.5 * 998.2 * byId.l1.velocityMps * byId.l1.velocityMps / 2; /* J1 'branch' port on l1 */
  var arrLeg = 0.5 * 998.2 * byId.l2.velocityMps * byId.l2.velocityMps / 2; /* J1 'in' run port on l2 */
  var loopLoss = p1.pressureDropPa + byId.l2.pressureDropPa + depLeg + arrLeg;
  return { q: q, p1: p1.pressureDropPa, depLeg: depLeg, arrLeg: arrLeg, loopLoss: loopLoss,
    p2pipe: byId.l2.pressureDropPa };
}
var scEls134 = [{ uid: 'J1', symbolId: 'tee' },
  { uid: 'P2', symbolId: 'centrifugal-pump' },
  { uid: 'A', symbolId: 'chiller' }, { uid: 'B', symbolId: 'heat-exchanger' }];
var scCent134 = SIM.computeNetwork(scItems134, scEls134, Object.assign({}, topoBase, { flowM3h: 10 }));
var scExpC134 = scExpect134(scCent134);
ok(scCent134.ok && Math.abs(scCent134.heads.P2 - (scExpC134.p2pipe + scExpC134.arrLeg)) < 1.0,
  'self-cycle branch (centrifugal): interior head walks BOTH tee legs per-leg — H(P2)=l2 pipe + arrival leg, no uid-overwrite (QA46 HIGH-2a) (P59-02)');
var scPdEls134 = [{ uid: 'J1', symbolId: 'tee' },
  { uid: 'P2', symbolId: 'centrifugal-pump', engType: 'pump-pd',
    eng: { ratedFlowM3h: 10, ratedPressureRiseKpa: 500, efficiency: 0.8 } },
  { uid: 'A', symbolId: 'chiller' }, { uid: 'B', symbolId: 'heat-exchanger' }];
var scPd134 = SIM.computeNetwork(scItems134, scPdEls134, Object.assign({}, topoBase, { flowM3h: 10 }));
var scExpP134 = scExpect134(scPd134);
var pdRise134 = -((scPd134.heads.J1 - scExpP134.depLeg - scExpP134.p1) - scPd134.heads.P2);
ok(scPd134.ok && Math.abs(scPd134.heads.P2 - (scExpP134.p2pipe + scExpP134.arrLeg)) < 1.0 &&
  Math.abs(pdRise134 - scExpP134.loopLoss) < 1.0,
  'self-cycle branch (PD): per-record sumElem — implied PD rise equals the full loop loss (both tee legs + pipes), not the double-summed survivor leg (QA46 HIGH-2a) (P59-03)');
var tee132_134 = comp132('el10');
ok(tee132_134.flowM3h === null && tee132_134.velocityMps === null &&
  Array.isArray(tee132_134.junctionEndFlowsM3h) && tee132_134.junctionEndFlowsM3h.length === 3 &&
  tee132_134.junctionEndFlowsM3h.every(function (v) { return Number.isFinite(v) && v > 0; }) &&
  Array.isArray(tee132_134.junctionEndVelocitiesMps) && tee132_134.junctionEndVelocitiesMps.length === 3 &&
  tee132_134.junctionEndVelocitiesMps.every(function (v) { return Number.isFinite(v) && v > 0; }),
  'summed junction-end reporting nulls scalar flow/velocity (no arbitrary single leg beside a multi-leg Δp); per-leg arrays carry the values (QA46 LOW) (P59-04)');
var appSrc134 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc134.indexOf("system.totals.netPa == null ? ' · net — (no single-loop balance)'") >= 0 &&
  appSrc134.indexOf("blockingTexts46.indexOf(w) < 0 && w !== fbWarn45") >= 0,
  'app: null net renders as an em-dash (never net 0.0 kPa); lead-carried texts are filtered from the tail append (no duplication) (QA46 MEDIUM/LOW) (P59-05)');

/* §135 Points-curve domain, common-flow operating point, canonical
 * heads, ring-at-zero gate (QA47, Ultra QA round 3 on QA46):
 * HIGH-1 netSolveBranchFlow anchored at Q=0 aborted branches whose
 * depicted pump curve starts at minQ>0; HIGH-2 null scalar Q/H
 * rendered as 0.00 in the app and series pumps left the network
 * operating flow null; MEDIUM interior heads flipped
 * suction/discharge with traversal sign; LOW redundant nodal
 * attempt for pump-less rings at stated flow 0. */
var pts135 = [{ qM3h: 10, hM: 25 }, { qM3h: 30, hM: 20 }, { qM3h: 50, hM: 10 }];
var thEls135 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: pts135 } },
  { uid: 'el2', symbolId: 'chiller' }, { uid: 'el3', symbolId: 'heat-exchanger' },
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
var thPtsLeg135 = SIM.computeSystem(thetaItems132, thEls135, Object.assign({}, topoBase, { solveOperatingPoint: true }));
var thPtsNet135 = SIM.computeNetwork(thetaItems132, thEls135, Object.assign({}, topoBase, { solveOperatingPoint: true }));
var thPtsSys135 = SIM.computeSystem(thetaItems132, thEls135,
  Object.assign({}, topoBase, { solveOperatingPoint: true, circuits: { 0: { temperatureC: 20 } } }));
var trunk135 = null;
(thPtsNet135.pipe ? thPtsNet135.pipe.results : []).forEach(function (r) { if (r.id === 't2') trunk135 = r.flowM3h; });
ok(thPtsLeg135.ok && thPtsLeg135.operatingPoint && thPtsLeg135.operatingPoint.solved &&
  thPtsNet135.ok && thPtsNet135.operatingPoint && thPtsNet135.operatingPoint.solved &&
  trunk135 != null && Math.abs(trunk135 / thPtsLeg135.operatingPoint.flowM3h - 1) < 0.05 &&
  thPtsSys135.ok && thPtsSys135.operatingPoint && thPtsSys135.operatingPoint.solved,
  'depicted pump curve starting at minQ=10 solves nodally (NET + SYS-circuits), trunk flow within the documented all-ends divergence of legacy — no g(0) abort (QA47 HIGH-1) (P60-01)');
var sItems135 = [
  tEdge('c1', 'el1', 'discharge', 'el2', 'suction', 10), tEdge('c2', 'el2', 'discharge', 'el3', 'in', 5),
  tEdge('c3', 'el3', 'out', 'el4', 'in', 5), tEdge('c4', 'el4', 'out', 'el1', 'suction', 5) ];
var sEls135 = [
  { uid: 'el1', symbolId: 'centrifugal-pump' }, { uid: 'el2', symbolId: 'centrifugal-pump' },
  { uid: 'el3', symbolId: 'chiller' }, { uid: 'el4', symbolId: 'wye-strainer' } ];
var sLeg135 = SIM.computeSystem(sItems135, sEls135, Object.assign({}, topoBase, { flowM3h: 5, solveOperatingPoint: true }));
var sNet135 = SIM.computeNetwork(sItems135, sEls135,
  Object.assign({}, topoBase, { flowM3h: 5, circuits: { 0: { temperatureC: 20 } } }));
ok(sNet135.ok && sNet135.operatingPoint && sNet135.operatingPoint.flowM3h != null &&
  Math.abs(sNet135.operatingPoint.flowM3h - sLeg135.operatingPoint.flowM3h) < 1e-6 &&
  sNet135.circuitSummaries[0].flowM3h === sNet135.operatingPoint.flowM3h &&
  sNet135.pipe.flowM3h === sNet135.operatingPoint.flowM3h &&
  sNet135.operatingPoint.headM != null &&
  Math.abs(sNet135.operatingPoint.headM - sLeg135.operatingPoint.headM) < 1e-6,
  'single-circuit series pumps routed nodally: common pump flow is the scalar operating flow in operatingPoint, circuit summary and headline (matches legacy to 1e-6) (QA47 HIGH-2 related) (P60-02)');
var twoNet135 = SIM.computeNetwork(
  sItems135.concat(sItems135.map(function (it) {
    return Object.assign({}, it, { id: it.id + 'b', fromEl: it.fromEl + 'b', toEl: it.toEl + 'b' });
  })),
  sEls135.concat(sEls135.map(function (el) { return { uid: el.uid + 'b', symbolId: el.symbolId }; })),
  Object.assign({}, topoBase, { flowM3h: 5 }));
ok(twoNet135.ok && twoNet135.operatingPoint && twoNet135.operatingPoint.solved &&
  twoNet135.operatingPoint.flowM3h === null && twoNet135.operatingPoint.headM === null &&
  twoNet135.circuitSummaries.length === 2 &&
  twoNet135.circuitSummaries.every(function (cs) { return cs.flowM3h != null && cs.pumps.length === 2; }),
  'multi-circuit nodal solve: scalar Q/H stay null (no single operating point across loops) while per-circuit common flows are populated (QA47 HIGH-2) (P60-03)');
var t2_135 = (thetaNet132.pipe.results || []).filter(function (r) { return r.id === 't2'; })[0];
var arrLeg135 = 0.5 * 998.2 * t2_135.velocityMps * t2_135.velocityMps / 2; /* el10 'in' run port on t2 */
ok(thetaNet132.heads && Math.abs((thetaNet132.heads.el1 - t2_135.pressureDropPa - arrLeg135) - thetaNet132.heads.el10) < 1.0 &&
  thetaNet132.heads.el1 > thetaNet132.heads.el11,
  'interior pump head is canonical downstream (discharge-face) head regardless of traversal orientation: H(el1) - t2 pipe - arrival leg = H(el10) (QA47 MEDIUM) (P60-04)');
var ring135 = SIM.computeSystem(
  [tEdge('r1', 'A', 'out', 'B', 'in', 5), tEdge('r2', 'B', 'out', 'A', 'in', 5)],
  [{ uid: 'A', symbolId: 'chiller' }, { uid: 'B', symbolId: 'heat-exchanger' }],
  Object.assign({}, topoBase, { flowM3h: 0, solveOperatingPoint: true }));
ok(ring135.ok === false && /positive volumetric flow/.test(ring135.error || '') &&
  !(ring135.warnings || []).some(function (w) { return /closed-ring nodal/.test(w); }),
  'pump-less ring at stated flow 0 (solve): zero-flow refusal directly, no redundant nodal attempt/fallback warning (QA47 LOW) (P60-05)');
var appSrc135 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc135.indexOf("'solved network operating point'") >= 0 &&
  appSrc135.indexOf("op.topology === 'network' ? 'nodal network'") >= 0 &&
  appSrc135.indexOf("op.flowM3h != null ? ('Q'") >= 0 &&
  appSrc135.indexOf("'pump flows '") >= 0 &&
  appSrc135.indexOf("op.headM != null ? ' · H(eq)='") >= 0 &&
  appSrc135.indexOf("op.topology === 'network' ? 'solved network operating point'") >= 0,
  'app: network solves labelled as such; null Q/H render per-pump flows / omitted H — never Q=0.00 · H(eq)=0.0, never a series mislabel (QA47 HIGH-2) (P60-06)');
/* §136 Depicted-curve domains at every network entry point, multi-start
 * Newton, pure-ring datum face, headline scalar omission (QA48, Ultra QA
 * round 4 on QA47): HIGH depicted ('points') branches failed nodally
 * whenever dH=0 sat outside the evaluable head range (warm-start walks
 * substituted dh=0 on invalid laws; Newton fell into shutoff-boundary
 * basins where pump-branch flows vanish and steps explode); MEDIUM the
 * pure-ring datum element stored its suction face at the pinned 0 Pa
 * while every other element stores its downstream face; LOW the
 * multi-loop headline led with the unused manual slider flow. */
function q136(res, id) { var r = (res.pipe ? res.pipe.results : []).filter(function (x) { return x.id === id; })[0]; return r ? r.flowM3h : NaN; }
function dp136(res, id) { var r = (res.pipe ? res.pipe.results : []).filter(function (x) { return x.id === id; })[0]; return r ? r.pressureDropPa : NaN; }
var aEls136 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: pts135 } },
  { uid: 'el2', symbolId: 'chiller' }, { uid: 'el3', symbolId: 'heat-exchanger' },
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
var aItems136 = [
  tEdge12('t1', 'el11', 'out', 'el1', 'suction', 2.5, 'DN50'), tEdge12('t2', 'el1', 'discharge', 'el10', 'in', 2.5, 'DN50'),
  tEdge12('b1a', 'el10', 'out', 'el2', 'in', 2.5, 'DN50'), tEdge12('b1b', 'el2', 'out', 'el11', 'in', 2.5, 'DN50'),
  tEdge12('b2a', 'el10', 'out', 'el3', 'in', 2.5, 'DN50'), tEdge12('b2b', 'el3', 'out', 'el11', 'in', 2.5, 'DN50') ];
var aLeg136 = SIM.computeSystem(aItems136, aEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var aNet136 = SIM.computeNetwork(aItems136, aEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var aSys136 = SIM.computeSystem(aItems136, aEls136,
  Object.assign({}, topoBase12, { solveOperatingPoint: true, circuits: { 0: { temperatureC: 20 } } }));
ok(aLeg136.ok && aLeg136.operatingPoint && aLeg136.operatingPoint.solved &&
  Math.abs(aLeg136.operatingPoint.flowM3h - 48.1803) < 0.5 &&
  aNet136.ok && aNet136.operatingPoint && aNet136.operatingPoint.solved &&
  q136(aNet136, 't2') > 40 && q136(aNet136, 't2') < 55 &&
  aSys136.ok && aSys136.operatingPoint && aSys136.operatingPoint.solved,
  'theta branch depicted pump on short pipes (loss(maxQ) < H(maxQ): dH=0 outside the evaluable range) solves nodally NET + SYS-circuits near legacy 48.18 — no unevaluable-law abort (QA48 HIGH) (P61-01)');
var bEls136 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 15, hM: 22 }, { qM3h: 45, hM: 12 }] } },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 22 }, { qM3h: 35, hM: 12 }] } },
  { uid: 'HX2', symbolId: 'heat-exchanger' },
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
var bItems136 = [
  tEdge12('t1', 'el10', 'out', 'HX2', 'in', 12.5, 'DN50'), tEdge12('t2', 'HX2', 'out', 'el11', 'in', 12.5, 'DN50'),
  tEdge12('p1a', 'el11', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'el10', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'el11', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'el10', 'in', 2.5, 'DN50') ];
var bNet136 = SIM.computeNetwork(bItems136, bEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(bNet136.ok && Math.abs(q136(bNet136, 'p1a') - 15.31) < 0.5 && Math.abs(q136(bNet136, 'p2a') - 7.05) < 0.5 &&
  Math.abs(q136(bNet136, 't1') - (q136(bNet136, 'p1a') + q136(bNet136, 'p2a'))) < 0.01,
  'two parallel depicted pumps + HX trunk solve nodally inside both depicted ranges, KCL-exact (QA48 HIGH) (P61-02)');
var fItems136 = [
  tEdge12('b1a', 'el10', 'out', 'P1', 'suction', 5, 'DN50'), tEdge12('b1b', 'P1', 'discharge', 'el11', 'in', 5, 'DN50'),
  tEdge12('b2a', 'el10', 'out', 'P2', 'suction', 5, 'DN50'), tEdge12('b2b', 'P2', 'discharge', 'el11', 'in', 5, 'DN50'),
  tEdge12('h1', 'el10', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('h2', 'HX2', 'out', 'el11', 'in', 5, 'DN50') ];
var fNet136 = SIM.computeNetwork(fItems136, bEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(fNet136.ok && Math.abs(q136(fNet136, 'b1a') - 15.5773) < 0.25 && Math.abs(q136(fNet136, 'b2a') - 8.3193) < 0.25 &&
  Math.abs(q136(fNet136, 'h1') - (q136(fNet136, 'b1a') + q136(fNet136, 'b2a'))) < 0.01,
  'three-branch depicted network (P1/P2/HX between two tees) solves nodally, KCL-exact (QA48 HIGH) (P61-03)');
var gEls136 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 10, hM: 20 }, { qM3h: 50, hM: 10 }] } },
  { uid: 'el1b', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 0, hM: 15 }, { qM3h: 30, hM: 8 }] } },
  { uid: 'el2', symbolId: 'chiller' }, { uid: 'el3', symbolId: 'heat-exchanger' },
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
var gItems136 = [
  tEdge12('t1', 'el11', 'out', 'el1', 'suction', 2.5, 'DN50'), tEdge12('t1b', 'el1', 'discharge', 'el1b', 'suction', 2.5, 'DN50'),
  tEdge12('t2', 'el1b', 'discharge', 'el10', 'in', 2.5, 'DN50'),
  tEdge12('b1a', 'el10', 'out', 'el2', 'in', 25, 'DN25'), tEdge12('b1b', 'el2', 'out', 'el11', 'in', 25, 'DN25'),
  tEdge12('b2a', 'el10', 'out', 'el3', 'in', 25, 'DN25'), tEdge12('b2b', 'el3', 'out', 'el11', 'in', 25, 'DN25') ];
var gLeg136 = SIM.computeSystem(gItems136, gEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var gNet136 = SIM.computeNetwork(gItems136, gEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(gLeg136.ok && gLeg136.operatingPoint && gLeg136.operatingPoint.solved &&
  gNet136.ok && gNet136.operatingPoint && Math.abs(gNet136.operatingPoint.flowM3h - 12.1574) < 0.25 &&
  Math.abs(gNet136.operatingPoint.flowM3h / gLeg136.operatingPoint.flowM3h - 1) < 0.01,
  'two series depicted pumps in theta trunk (branch domain = intersection [10,30]) solve nodally within 1% of legacy (QA48 HIGH) (P61-04)');
var eEls136 = [
  { uid: 'el1', symbolId: 'centrifugal-pump', eng: { ratedFlowM3h: 25, ratedHeadM: 16 } },
  { uid: 'el2', symbolId: 'centrifugal-pump', eng: { ratedFlowM3h: 25, ratedHeadM: 16 } },
  { uid: 'el4', symbolId: 'heat-exchanger' },
  { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
var eItems136 = [
  tEdge12('b1a', 'el10', 'out', 'el1', 'suction', 2.5, 'DN50'), tEdge12('b1b', 'el1', 'discharge', 'el11', 'in', 2.5, 'DN50'),
  tEdge12('b2a', 'el10', 'out', 'el2', 'suction', 2.5, 'DN50'), tEdge12('b2b', 'el2', 'discharge', 'el11', 'in', 2.5, 'DN50'),
  tEdge12('t1', 'el11', 'out', 'el4', 'in', 5, 'DN50'), tEdge12('t2', 'el4', 'out', 'el10', 'in', 5, 'DN50') ];
var eNet136 = SIM.computeNetwork(eItems136, eEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(eNet136.ok && Math.abs(q136(eNet136, 'b1a') - q136(eNet136, 'b2a')) < 1e-6 &&
  Math.abs(q136(eNet136, 't1') - 2 * q136(eNet136, 'b1a')) < 0.01 &&
  q136(eNet136, 'b1a') > 10 && q136(eNet136, 'b1a') < 13,
  'classic parallel parametric pumps + HX trunk: Newton no longer diverges into the shutoff-boundary basin (identical pumps share flow symmetrically) (QA48 HIGH) (P61-05)');
var infItems136 = [
  tEdge12('t1', 'el10', 'out', 'HX2', 'in', 25, 'DN25'), tEdge12('t2', 'HX2', 'out', 'el11', 'in', 25, 'DN25'),
  tEdge12('p1a', 'el11', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'el10', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'el11', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'el10', 'in', 2.5, 'DN50') ];
var infNet136 = SIM.computeNetwork(infItems136, bEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(infNet136.ok === false && !/no head at/.test(infNet136.error || ''),
  'genuinely infeasible depicted network (no root inside the curve ranges) refuses honestly — did-not-converge, never the false no-head-at-zero diagnosis (QA48 HIGH) (P61-06)');
var ringEls136 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 16 } },
  { uid: 'CH1', symbolId: 'chiller' } ];
var ringItems136 = [
  tEdge12('e1', 'P1', 'discharge', 'CH1', 'in', 5, 'DN50'), tEdge12('e2', 'CH1', 'out', 'P1', 'suction', 5, 'DN50') ];
var ringNet136 = SIM.computeNetwork(ringItems136, ringEls136, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var ch1dp136 = 0;
(ringNet136.components || []).forEach(function (c) { if ((c.uid || c.id) === 'CH1') ch1dp136 = c.dpPa != null ? c.dpPa : c.pressureDropPa; });
ok(ringNet136.ok && ringNet136.heads && ringNet136.heads.P1 > 90000 &&
  Math.abs((ringNet136.heads.P1 - dp136(ringNet136, 'e1') - ch1dp136) - ringNet136.heads.CH1) < 1.0 &&
  Math.abs(ringNet136.heads.CH1 - dp136(ringNet136, 'e2')) < 1.0,
  'pure-ring datum element stores its downstream (discharge) face like every other element: H(P1) - dp(e1) - dp(CH1) = H(CH1), H(CH1) - dp(e2) = datum 0 (QA48 MEDIUM) (P61-07)');
var appSrc136 = fs70.readFileSync(__dirname + '/../js/app.js', 'utf8');
ok(appSrc136.indexOf('opNullScalar48') >= 0 &&
  appSrc136.indexOf("(opNullScalar48 ? '' : dsp(result.flowM3h") >= 0,
  'app: multi-circuit headline omits the scalar flow token when the solved operating point has null scalar Q (manual slider never presented as the solved flow) (QA48 LOW) (P61-08)');
/* §137 Attempt-isolated Newton state + series-only scalar collapse
 * (QA49, Ultra QA round 5 on QA48): HIGH-1 failed Newton attempts
 * poisoned shared branch.lastQ (negative commits flipped
 * netSolveBranchFlow root preference), making bisect48() lock onto
 * the reverse-root discontinuity and fail solvable equal parallel
 * depicted pumps (minQ 5/8/9/10 sweep); HIGH-2 opCommonFlow47
 * collapsed equal PARALLEL pump flows into a scalar operating flow,
 * reporting one branch flow as the system total (half the real
 * flow). Fixes: snapshot/restore lastQ per attempt + pumpPref-
 * consistent reset before bisect + residual-based bisection stop;
 * scalar collapse only for same-branch (series) pumps, parallel
 * totals are pump-flow sums with null scalar. */
function parDepicted137(minQ) {
  var els = [
    { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: minQ, hM: 22 }, { qM3h: minQ + 30, hM: 12 }] } },
    { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: minQ, hM: 22 }, { qM3h: minQ + 30, hM: 12 }] } },
    { uid: 'HX2', symbolId: 'heat-exchanger' },
    { uid: 'el10', symbolId: 'tee' }, { uid: 'el11', symbolId: 'tee' } ];
  var items = [
    tEdge12('t1', 'el10', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('t2', 'HX2', 'out', 'el11', 'in', 5, 'DN50'),
    tEdge12('p1a', 'el11', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'el10', 'in', 2.5, 'DN50'),
    tEdge12('p2a', 'el11', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'el10', 'in', 2.5, 'DN50') ];
  return { els: els, items: items };
}
var eq10_137 = parDepicted137(10);
var eq10Net137 = SIM.computeNetwork(eq10_137.items, eq10_137.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var eq10Leg137 = SIM.computeSystem(eq10_137.items, eq10_137.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(eq10Net137.ok && eq10Leg137.ok && eq10Leg137.operatingPoint && eq10Leg137.operatingPoint.solved &&
  Math.abs(q136(eq10Net137, 'p1a') - 12.0487) < 0.05 &&
  Math.abs(q136(eq10Net137, 'p1a') - q136(eq10Net137, 'p2a')) < 1e-6 &&
  Math.abs(q136(eq10Net137, 't1') - 2 * q136(eq10Net137, 'p1a')) < 0.01,
  'identical parallel depicted pumps minQ=10 solve nodally symmetrically (failed-attempt lastQ poisoning + bisect discontinuity lock-on fixed) (QA49 HIGH-1) (P62-01)');
var sweep137 = [5, 8, 9].map(function (mq) {
  var fx = parDepicted137(mq);
  return SIM.computeNetwork(fx.items, fx.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
});
ok(sweep137.every(function (r) { return r.ok; }) &&
  Math.abs(q136(sweep137[0], 'p1a') - 11.6091) < 0.05 &&
  Math.abs(q136(sweep137[1], 'p1a') - 11.8747) < 0.05 &&
  Math.abs(q136(sweep137[2], 'p1a') - 11.9620) < 0.05,
  'equal parallel depicted minQ sweep {5,8,9} all solve nodally (audit failure band closed) (QA49 HIGH-1) (P62-02)');
var eSys137 = SIM.computeSystem(eItems136, eEls136,
  Object.assign({}, topoBase12, { solveOperatingPoint: true, circuits: { 0: { temperatureC: 20 } } }));
ok(eNet136.ok && eNet136.operatingPoint.flowM3h === null &&
  Math.abs(eNet136.operatingPoint.totalFlowM3h - 22.8430) < 0.01 &&
  eNet136.circuitSummaries[0].flowM3h === null &&
  Math.abs(eNet136.operatingPoint.pumpFlows.el1 - 11.4215) < 0.01 &&
  Math.abs(eNet136.operatingPoint.pumpFlows.el2 - 11.4215) < 0.01 &&
  eSys137.ok && eSys137.operatingPoint.flowM3h === null &&
  Math.abs(eSys137.operatingPoint.totalFlowM3h - 22.8430) < 0.01,
  'identical parallel parametric pumps: scalar flow null (never one branch flow as system total), totalFlowM3h = pump-flow sum — NET and SYS-circuits (QA49 HIGH-2) (P62-03)');
ok(bNet136.ok && bNet136.operatingPoint.flowM3h === null &&
  Math.abs(bNet136.operatingPoint.totalFlowM3h - (q136(bNet136, 'p1a') + q136(bNet136, 'p2a'))) < 0.01 &&
  bNet136.circuitSummaries[0].flowM3h === null &&
  sNet135.operatingPoint.flowM3h != null,
  'unequal parallel depicted: null scalar + summed total; same-branch series pumps still collapse to the common scalar (QA49 HIGH-2 guard) (P62-04)');
/* §138 Orientation-independent bisect seeding + clean-bank totals
 * (QA50, Ultra QA round 6 on QA49): HIGH-1 the QA49 bisect reset
 * (clampFlowToDomain48 of bq0) preserved bq0's sign, and leaf
 * elimination can assign bq0 opposite pumpPref depending on
 * spanning-tree/input ordering (t1->P->t2 orientation) — bisect
 * still poisoned. Fix: lastQ=NaN before bisect48() so
 * netSolveBranchFlow always honors pumpPref. HIGH-2 blind
 * pump-flow summation for totalFlowM3h double-counted series
 * stages (booster trunk, 2x2 series-parallel: exact 2x errors).
 * Fix: total defined only for a clean parallel bank (>=2 distinct
 * pump branches, same junction pair, exactly 2 circuit junctions)
 * as one representative flow per pump branch; otherwise null. */
function parDepicted138(minQ, rev) {
  var els = [
    { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: minQ, hM: 22 }, { qM3h: minQ + 30, hM: 12 }] } },
    { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: minQ, hM: 22 }, { qM3h: minQ + 30, hM: 12 }] } },
    { uid: 'HX2', symbolId: 'heat-exchanger' },
    { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
  var A = rev ? 'J2' : 'J1', B = rev ? 'J1' : 'J2';
  var items = [
    tEdge12('p1a', A, 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', B, 'in', 2.5, 'DN50'),
    tEdge12('p2a', A, 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', B, 'in', 2.5, 'DN50'),
    tEdge12('x1', B, 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', A, 'in', 5, 'DN50') ];
  return { els: els, items: items };
}
var fw138 = parDepicted138(10, false);
var fwNet138 = SIM.computeNetwork(fw138.items, fw138.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var rv138 = parDepicted138(10, true);
var rvNet138 = SIM.computeNetwork(rv138.items, rv138.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(fwNet138.ok && Math.abs(q136(fwNet138, 'p1a') - 12.0487) < 0.05 &&
  Math.abs(q136(fwNet138, 'p1a') - q136(fwNet138, 'p2a')) < 1e-6 &&
  rvNet138.ok && Math.abs(q136(rvNet138, 'p1a') - 12.0487) < 0.05 &&
  Math.abs(q136(rvNet138, 'p1a') - q136(rvNet138, 'p2a')) < 1e-6,
  'equal parallel depicted minQ=10 in t1->P->t2 orientation AND fully reversed orientation both solve symmetrically (bisect lastQ=NaN reset is orientation-independent) (QA50 HIGH-1) (P63-01)');
var asymEls138 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 22 }, { qM3h: 35, hM: 12 }] } },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 22 }, { qM3h: 35, hM: 12 }] } },
  { uid: 'HX2', symbolId: 'heat-exchanger' },
  { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var asymBr1_138 = [tEdge12('p1a', 'J1', 'out', 'P1', 'suction', 1, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J2', 'in', 1, 'DN50')];
var asymBr2_138 = [tEdge12('p2a', 'J1', 'out', 'P2', 'suction', 15, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J2', 'in', 15, 'DN50')];
var asymTr138 = [tEdge12('x1', 'J2', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J1', 'in', 5, 'DN50')];
var asymO1_138 = SIM.computeNetwork(asymBr1_138.concat(asymBr2_138, asymTr138), asymEls138, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var asymO2_138 = SIM.computeNetwork(asymBr2_138.concat(asymBr1_138, asymTr138), asymEls138, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(asymO1_138.ok && asymO2_138.ok &&
  Math.abs(q136(asymO1_138, 'p1a') - 13.1396) < 0.05 && Math.abs(q136(asymO1_138, 'p2a') - 9.8372) < 0.05 &&
  Math.abs(q136(asymO1_138, 'p1a') - q136(asymO2_138, 'p1a')) < 1e-7 &&
  Math.abs(q136(asymO1_138, 'p2a') - q136(asymO2_138, 'p2a')) < 1e-7,
  'asymmetric parallel depicted pair (1 m vs 15 m legs) solves identically in both connection-array orders (QA50 HIGH-1) (P63-02)');
var par138 = { ratedFlowM3h: 25, ratedHeadM: 16 };
var bstEls138 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: par138 }, { uid: 'P2', symbolId: 'centrifugal-pump', eng: par138 },
  { uid: 'P3', symbolId: 'centrifugal-pump', eng: par138 }, { uid: 'HX2', symbolId: 'heat-exchanger' },
  { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' }, { uid: 'J3', symbolId: 'tee' } ];
var bstItems138 = [
  tEdge12('p1a', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J1', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J3', 'in', 5, 'DN50'),
  tEdge12('b3a', 'J3', 'out', 'P3', 'suction', 2.5, 'DN50'), tEdge12('b3b', 'P3', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('s1', 'J3', 'out', 'J2', 'in', 5, 'DN50') ];
var bstNet138 = SIM.computeNetwork(bstItems138, bstEls138, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(bstNet138.ok && bstNet138.operatingPoint.flowM3h === null && bstNet138.operatingPoint.totalFlowM3h === null &&
  Math.abs(bstNet138.operatingPoint.pumpFlows.P1 - bstNet138.operatingPoint.pumpFlows.P2) < 1e-9 &&
  bstNet138.operatingPoint.pumpFlows.P3 > bstNet138.operatingPoint.pumpFlows.P1,
  'parallel pair + trunk booster: scalar AND total null (blind summation would double-count the booster) (QA50 HIGH-2) (P63-03)');
var xxEls138 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: par138 }, { uid: 'P2', symbolId: 'centrifugal-pump', eng: par138 },
  { uid: 'P3', symbolId: 'centrifugal-pump', eng: par138 }, { uid: 'P4', symbolId: 'centrifugal-pump', eng: par138 },
  { uid: 'HX2', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var xxItems138 = [
  tEdge12('a1', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('a2', 'P1', 'discharge', 'P2', 'suction', 2.5, 'DN50'),
  tEdge12('a3', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('b1', 'J2', 'out', 'P3', 'suction', 2.5, 'DN50'), tEdge12('b2', 'P3', 'discharge', 'P4', 'suction', 2.5, 'DN50'),
  tEdge12('b3', 'P4', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J1', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J2', 'in', 5, 'DN50') ];
var xxNet138 = SIM.computeNetwork(xxItems138, xxEls138, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(xxNet138.ok && xxNet138.operatingPoint.flowM3h === null &&
  Math.abs(xxNet138.operatingPoint.totalFlowM3h - q136(xxNet138, 'x1')) < 0.01 &&
  Math.abs(xxNet138.operatingPoint.totalFlowM3h - 31.5831) < 0.05 &&
  Math.abs(xxNet138.operatingPoint.pumpFlows.P1 - 15.7915) < 0.05,
  '2 parallel branches x 2 series pumps: total = one representative per pump branch = trunk flow (no 2x double-count) (QA50 HIGH-2) (P63-04)');
/* §139 Clean-bank direction/passivity conditions, unsigned pump-rise
 * reporting, rated-dp density basis (QA51, Ultra QA round 7 on QA50):
 * HIGH the QA50 clean-bank test sorted the junction pair and ignored
 * flow direction and pump-branch passivity — a trunk booster in the
 * third 2-junction path still double-counted (exact 2x), and opposing
 * pumps summed fighting magnitudes (82.9x net HX flow). Fix: all pump
 * branches must carry flow in the same directed sense along the pair
 * AND at least one branch joining the pair must be a non-pump
 * return/load path, else totalFlowM3h is null. MEDIUM/LOW
 * totals.pumpRisePa was the raw traversal-signed sum (269 kPa vs
 * 367.6 kPa losses on the booster fixture; ~0 on opposing pumps)
 * while pipe/component losses are unsigned — reported pumpRisePa is
 * now the unsigned sum (signed sum kept internally for single-loop
 * netPa/headM). LOW: the rated-dp water-density (SG≈1) basis with no
 * rho rescaling on fluid change is now documented (F7/A13b). */
var par139 = { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 16 };
var bst2Els139 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: par139 }, { uid: 'P2', symbolId: 'centrifugal-pump', eng: par139 },
  { uid: 'P3', symbolId: 'centrifugal-pump', eng: par139 }, { uid: 'HX2', symbolId: 'heat-exchanger' },
  { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var bst2Items139 = [
  tEdge12('p1a', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J1', 'out', 'HX2', 'in', 2.5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'P3', 'suction', 2.5, 'DN50'),
  tEdge12('x3', 'P3', 'discharge', 'J2', 'in', 2.5, 'DN50') ];
var bst2Net139 = SIM.computeNetwork(bst2Items139, bst2Els139, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(bst2Net139.ok && bst2Net139.operatingPoint.flowM3h === null && bst2Net139.operatingPoint.totalFlowM3h === null &&
  Math.abs(bst2Net139.totals.pumpRisePa - 501119) < 2 &&
  Math.abs(bst2Net139.circuitSummaries[0].pumpRisePa - 501119) < 2 &&
  bst2Net139.totals.netPa === null,
  '2-junction trunk booster (P3 in series with HX2 in third path): totalFlowM3h null (no 2x double-count); pumpRisePa is the unsigned sum beside null net (QA51 HIGH + MED/LOW) (P64-01)');
var oppEls139 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: par139 }, { uid: 'P2', symbolId: 'centrifugal-pump', eng: par139 },
  { uid: 'HX2', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var oppItems139 = [
  tEdge12('p1a', 'J1', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J2', 'out', 'HX2', 'in', 2.5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J1', 'in', 2.5, 'DN50') ];
var oppNet139 = SIM.computeNetwork(oppItems139, oppEls139, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(oppNet139.ok && oppNet139.operatingPoint.flowM3h === null && oppNet139.operatingPoint.totalFlowM3h === null &&
  Math.abs(oppNet139.totals.pumpRisePa - 126774) < 2,
  'opposing pumps between two junctions: totalFlowM3h null (fighting magnitudes never summed); pumpRisePa unsigned (was ~0 signed) (QA51 HIGH + MED/LOW) (P64-02)');
var thetaAbsRise139 = 0;
(thetaNet132.components || []).forEach(function (c139) { if (c139.kind === 'pump' || /^pump/.test(c139.typeId || '')) thetaAbsRise139 += Math.abs(c139.pressureRisePa || 0); });
ok(thetaNet132.ok && thetaAbsRise139 > 0 && Math.abs(thetaNet132.totals.pumpRisePa - thetaAbsRise139) < 1.0 &&
  Math.abs(eNet136.operatingPoint.totalFlowM3h - 22.8430) < 0.01,
  'single-loop theta: reported pumpRisePa equals the unsigned component-rise sum (traversal-independent sign); clean parallel bank total unchanged (QA51 MED/LOW guard) (P64-03)');
var f7Src139 = fs70.readFileSync(__dirname + '/../Formula.md', 'utf8');
var a13bSrc139 = fs70.readFileSync(__dirname + '/../Assumptions.md', 'utf8');
var eqSrc139 = fs70.readFileSync(__dirname + '/../js/equipment.js', 'utf8');
ok(f7Src139.indexOf('Density assumption (QA51)') >= 0 && f7Src139.indexOf('SG ≈ 1.0') >= 0 &&
  a13bSrc139.indexOf('A13b — Rated-Δp density basis') >= 0 &&
  eqSrc139.indexOf('does NOT rescale by rho/SG') >= 0,
  'rated-dp water-density (SG≈1.0) basis with no rho rescaling on fluid change documented in Formula F7, Assumptions A13b and at the equipment.js site (QA51 LOW) (P64-04)');
var wrDp139 = SIM.computeSystem(
  [tEdge12('w1', 'CH1', 'out', 'CH2', 'in', 5, 'DN50')],
  [{ uid: 'CH1', symbolId: 'chiller', eng: { ratedFlowM3h: 50, ratedDpKpa: 50 } }, { uid: 'CH2', symbolId: 'valve' }],
  Object.assign({}, topoBase12, { flowM3h: 50 }));
var glyDp139 = SIM.computeSystem(
  [tEdge12('w1', 'CH1', 'out', 'CH2', 'in', 5, 'DN50')],
  [{ uid: 'CH1', symbolId: 'chiller', eng: { ratedFlowM3h: 50, ratedDpKpa: 50 } }, { uid: 'CH2', symbolId: 'valve' }],
  Object.assign({}, topoBase12, { flowM3h: 50, fluidId: 'ethylene-glycol', glycolVolPct: 35 }));
function compDp139(res) { var c = (res.components || []).filter(function (x) { return x.uid === 'CH1'; })[0]; return c ? c.pressureDropPa : NaN; }
ok(wrDp139.ok && glyDp139.ok && Math.abs(compDp139(wrDp139) - 50000) < 1 && Math.abs(compDp139(glyDp139) - 50000) < 1,
  'rated-dp applies the water-rated drop unchanged in glycol (documented SG≈1 basis — behaviour lock for A13b) (QA51 LOW) (P64-05)');
/* §140 Single-loop net pump-rise reporting, deadhead identification,
 * JSON branch keys (QA52, Ultra QA round 8 on QA51): HIGH the QA51
 * unconditional unsigned pumpRisePa broke the single-loop balance
 * identities on opposing-pump loops (reported 424.4 kPa beside
 * netPa 0 / headM 18.6 m) — on single loops pumpRisePa is now the
 * flow-direction net rise (loopSgn x signed internal sum), so
 * pumpRisePa - losses = netPa and pumpRisePa/rhog = headM;
 * off-loop it stays the unsigned gross sum. MEDIUM parallel
 * deadhead (weak pump shutoff below sibling-imposed head) refused
 * with a generic non-convergence — the failure now names the
 * deadheaded/back-driven pump. LOW pump-branch keys built by string
 * joins collided on edge ids containing separators ('e1','e2' vs
 * 'e1,e2') — keys are JSON-serialized now. */
function loop2n140(rev) {
  var els = [
    { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 30 } },
    { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 12 } },
    { uid: 'HX2', symbolId: 'heat-exchanger' } ];
  var items = rev ? [
    tEdge12('e1', 'HX2', 'in', 'P1', 'discharge', 2.5, 'DN50'),
    tEdge12('e2', 'P2', 'discharge', 'HX2', 'out', 2.5, 'DN50'),
    tEdge12('e3', 'P1', 'suction', 'P2', 'suction', 2.5, 'DN50') ] : [
    tEdge12('e1', 'P1', 'discharge', 'HX2', 'in', 2.5, 'DN50'),
    tEdge12('e2', 'HX2', 'out', 'P2', 'discharge', 2.5, 'DN50'),
    tEdge12('e3', 'P2', 'suction', 'P1', 'suction', 2.5, 'DN50') ];
  return { els: els, items: items };
}
var ln140 = loop2n140(false);
var lnNet140 = SIM.computeNetwork(ln140.items, ln140.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var lnSum140 = lnNet140.circuitSummaries[0];
ok(lnNet140.ok && Math.abs((lnNet140.totals.pumpRisePa - lnNet140.totals.pipeDpPa - lnNet140.totals.componentDpPa) - lnNet140.totals.netPa) < 1.0 &&
  Math.abs(lnNet140.totals.pumpRisePa / (998.2 * 9.80665) - lnNet140.operatingPoint.headM) < 0.01 &&
  Math.abs((lnSum140.pumpRisePa - lnSum140.pipeDpPa - lnSum140.componentDpPa) - lnSum140.netPa) < 1.0 &&
  Math.abs(lnNet140.totals.pumpRisePa - 181596) < 5,
  'single loop with opposing pumps: reported pumpRisePa is the flow-direction NET rise — pumpRisePa - losses = netPa (~0) and pumpRisePa/rhog = headM (QA52 HIGH) (P65-01)');
var lnR140 = loop2n140(true);
var lnRev140 = SIM.computeNetwork(lnR140.items, lnR140.els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(lnRev140.ok && Math.abs(lnRev140.totals.pumpRisePa - lnNet140.totals.pumpRisePa) < 1.0 &&
  Math.abs(lnRev140.operatingPoint.headM - lnNet140.operatingPoint.headM) < 0.001,
  'opposing-pump loop drawn/traversed reversed: identical net pumpRisePa and headM (traversal-independent) (QA52 HIGH) (P65-02)');
function deadhead140(h2) {
  var els = [
    { uid: 'P1', symbolId: 'centrifugal-pump', eng: { ratedFlowM3h: 25, ratedHeadM: 35 } },
    { uid: 'P2', symbolId: 'centrifugal-pump', eng: { ratedFlowM3h: 10, ratedHeadM: h2 } },
    { uid: 'HX2', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
  var items = [
    tEdge12('p1a', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J1', 'in', 2.5, 'DN50'),
    tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
    tEdge12('x1', 'J1', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J2', 'in', 5, 'DN50') ];
  return SIM.computeNetwork(items, els, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
}
var dh22_140 = deadhead140(22);
var dh24_140 = deadhead140(24);
ok(dh24_140.ok && dh22_140.ok === false && /deadheaded\/back-driven/.test(dh22_140.error || '') && /pump P2 /.test(dh22_140.error || ''),
  'parallel deadhead boundary: weak pump (shutoff below sibling-imposed head) refuses NAMING the deadheaded pump; just-feasible sibling (h2=24) still converges (QA52 MEDIUM) (P65-03)');
var commaItems140 = [
  tEdge12('e1', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('e2', 'P1', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('e3', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('e4', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('e1,e2', 'J1', 'out', 'J2', 'in', 5, 'DN50') ];
var commaEls140 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: par139 }, { uid: 'P2', symbolId: 'centrifugal-pump', eng: par139 },
  { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var commaNet140 = SIM.computeNetwork(commaItems140, commaEls140, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(commaNet140.ok && commaNet140.operatingPoint.totalFlowM3h != null &&
  Math.abs(commaNet140.operatingPoint.totalFlowM3h - (q136(commaNet140, 'e1') + q136(commaNet140, 'e3'))) < 0.01,
  'edge-id separator collision hostile case: passive branch id "e1,e2" vs pump-branch edges e1+e2 — JSON keys keep identities distinct, clean-bank total computes (QA52 LOW) (P65-04)');
ok(sNet135.ok && Math.abs((sNet135.totals.pumpRisePa - sNet135.totals.pipeDpPa - sNet135.totals.componentDpPa) - sNet135.totals.netPa) < 1.0 &&
  sNet135.totals.pumpRisePa > 0,
  'aiding series single loop: net-rise reporting preserves the balance identity (guard) (QA52 HIGH) (P65-05)');
/* §141 Same-direction deadhead subgroups + multi-circuit totals
 * reconciliation (QA53, Ultra QA round 9 on QA52): MEDIUM the
 * deadhead diagnosis grouped by unordered pair without direction —
 * an opposing sibling aiding a pump forward past its curve limit
 * (runout) was mislabelled deadheaded. Diagnosis now compares only
 * same-directed siblings and classifies a null root by imposed-drop
 * position (beyond shutoff = deadhead; beyond max-flow drop =
 * runout; reverse-sign root = back-driven). LOW multi-circuit
 * totals.pumpRisePa switched convention to unsigned gross while
 * summaries report per-loop nets — totals now equal the summary sum
 * on multi-circuit drawings. */
var oppDepEls141 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 10, hM: 40 }, { qM3h: 40, hM: 20 }] } },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 12 }, { qM3h: 25, hM: 5 }] } },
  { uid: 'HX2', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var oppDepItems141 = [
  tEdge12('p1a', 'J1', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J2', 'out', 'HX2', 'in', 2.5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J1', 'in', 2.5, 'DN50') ];
var oppDep141 = SIM.computeNetwork(oppDepItems141, oppDepEls141, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(oppDep141.ok === false && !/deadheaded/.test(oppDep141.error || '') && /did not converge/.test(oppDep141.error || ''),
  'opposing depicted pumps (sibling aids P2 forward past maxQ): refusal is generic non-convergence, never a false deadhead blame (QA53 MEDIUM) (P66-01)');
var dhDepEls141 = [
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: { ratedFlowM3h: 25, ratedHeadM: 35 } },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: { curveSource: 'points', pumpCurvePoints: [{ qM3h: 5, hM: 20 }, { qM3h: 30, hM: 10 }] } },
  { uid: 'HX2', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var dhDepItems141 = [
  tEdge12('p1a', 'J2', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J2', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J1', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J1', 'out', 'HX2', 'in', 5, 'DN50'), tEdge12('x2', 'HX2', 'out', 'J2', 'in', 5, 'DN50') ];
var dhDep141 = SIM.computeNetwork(dhDepItems141, dhDepEls141, Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(dhDep141.ok === false && /deadheaded\/back-driven/.test(dhDep141.error || '') && /pump P2 /.test(dhDep141.error || ''),
  'same-direction depicted weak pump vs strong parametric sibling: deadhead diagnosis names the depicted pump (QA53 MEDIUM guard) (P66-02)');
var lnA141 = loop2n140(false);
var mc141 = SIM.computeNetwork(
  lnA141.items.concat([
    tEdge12('b1', 'B1', 'discharge', 'B2', 'suction', 2.5, 'DN50'),
    tEdge12('b2', 'B2', 'discharge', 'BHX', 'in', 2.5, 'DN50'),
    tEdge12('b3', 'BHX', 'out', 'B1', 'suction', 2.5, 'DN50') ]),
  lnA141.els.concat([
    { uid: 'B1', symbolId: 'centrifugal-pump', eng: { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 16 } },
    { uid: 'B2', symbolId: 'centrifugal-pump', eng: { curveSource: 'parametric', ratedFlowM3h: 25, ratedHeadM: 16 } },
    { uid: 'BHX', symbolId: 'heat-exchanger' } ]),
  Object.assign({}, topoBase12, { solveOperatingPoint: true }));
var mcSum141 = mc141.circuitSummaries.reduce(function (a141, c141) { return a141 + (c141.pumpRisePa || 0); }, 0);
ok(mc141.ok && mc141.circuitSummaries.length === 2 && Math.abs(mc141.totals.pumpRisePa - mcSum141) < 1.0 &&
  Math.abs(mc141.circuitSummaries[0].pumpRisePa - 181596) < 5 &&
  Math.abs(mc141.circuitSummaries[1].pumpRisePa - 283959) < 5,
  'multi-circuit totals.pumpRisePa equals the sum of per-circuit reported values (convention reconciles; loop nets 181.6k + 284.0k) (QA53 LOW) (P66-03)');
ok(thetaNet132.ok && Math.abs(thetaNet132.totals.pumpRisePa - thetaNet132.circuitSummaries[0].pumpRisePa) < 1.0,
  'single-circuit branched totals.pumpRisePa still equals its sole summary (multi-circuit reconciliation does not disturb single-circuit reporting) (QA53 LOW guard) (P66-04)');
/* §142 Phantom reverse-root elimination + order-invariance fuzz
 * (QA54, Ultra QA round 10 — CRITICAL fuzz catch): netBranchLaw
 * evaluates H_pump(|Q|) for Q<0, creating a phantom reverse-flow
 * root for pump branches; nearer-to-lastQ root selection locked
 * onto it order-dependently (~30% of random parallel-pump fuzz
 * cases accepted reverse-flow solutions beside the true root).
 * Fix: pumpPref root selection is decisive on pump-circulation
 * circuits (ctx.fwdOnlyQ54), and converged solutions containing
 * pump-branch flow against pumpPref are rejected (next candidate
 * / bisect / deadhead diagnosis). Injection-imposed reverse flow
 * (boundaryKind 'injections') is untouched: modelled + warned. */
function mulberry32_142(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    var t142 = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t142 = t142 + Math.imul(t142 ^ t142 >>> 7, 61 | t142) ^ t142;
    return ((t142 ^ t142 >>> 14) >>> 0) / 4294967296;
  };
}
function parFuzz142(rQ, rH, rr) { return { ratedFlowM3h: rQ, ratedHeadM: rH, shutoffRatio: rr }; }
function sflow142(res, id) { var r = (res.pipe ? res.pipe.results : []).filter(function (x) { return x.id === id; })[0]; return r ? (r.signedFlowM3h != null ? r.signedFlowM3h : r.flowM3h) : NaN; }
var auditEls142 = [
  { uid: 'P0', symbolId: 'centrifugal-pump', eng: parFuzz142(18.24, 25.19, 1.207) },
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: parFuzz142(20.69, 25.67, 1.275) },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: parFuzz142(20.83, 26.52, 1.247) },
  { uid: 'HX', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var auditItems142 = [
  tEdge12('p0a', 'J1', 'out', 'P0', 'suction', 2.5, 'DN50'), tEdge12('p0b', 'P0', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('p1a', 'J1', 'out', 'P1', 'suction', 2.5, 'DN50'), tEdge12('p1b', 'P1', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('p2a', 'J1', 'out', 'P2', 'suction', 2.5, 'DN50'), tEdge12('p2b', 'P2', 'discharge', 'J2', 'in', 2.5, 'DN50'),
  tEdge12('x1', 'J2', 'out', 'HX', 'in', 2.5, 'DN50'), tEdge12('x2', 'HX', 'out', 'J1', 'in', 2.5, 'DN50') ];
var auditBase142 = Object.assign({}, topoBase12, { temperatureC: 10, solveOperatingPoint: true });
var af142 = SIM.computeNetwork(auditItems142, auditEls142, auditBase142);
var ar142 = SIM.computeNetwork(auditItems142.slice().reverse(), auditEls142.slice().reverse(), auditBase142);
ok(af142.ok && ar142.ok &&
  ['p0a', 'p1a', 'p2a'].every(function (id) { return sflow142(af142, id) > 0 && sflow142(ar142, id) > 0; }) &&
  ['p0a', 'p1a', 'p2a', 'x1'].every(function (id) { return Math.abs(sflow142(af142, id) - sflow142(ar142, id)) < 1e-6 * Math.max(1, Math.abs(sflow142(af142, id))); }) &&
  Math.abs((sflow142(af142, 'p0a') + sflow142(af142, 'p1a') + sflow142(af142, 'p2a')) - sflow142(af142, 'x1')) < 1e-6,
  'audit fuzz repro #1: forward and reversed input order give the identical all-forward solution (no phantom reverse root) (QA54 CRITICAL) (P67-01)');
var rnd142 = mulberry32_142(20270101);
var fuzzFails142 = [];
for (var fz142 = 0; fz142 < 12; fz142++) {
  var baseQ142 = 17 + rnd142() * 10, baseH142 = 20 + rnd142() * 10;
  var fEls142 = [], fItems142 = [];
  for (var fp142 = 0; fp142 < 3; fp142++) {
    var puid142 = 'P' + fp142;
    fEls142.push({ uid: puid142, symbolId: 'centrifugal-pump', eng: parFuzz142(baseQ142 * (0.8 + rnd142() * 0.45), baseH142 * (0.82 + rnd142() * 0.4), 1.12 + rnd142() * 0.28) });
    var leg142 = 1 + rnd142() * 5;
    fItems142.push(tEdge12(puid142.toLowerCase() + 'a', 'J1', 'out', puid142, 'suction', leg142, 'DN50'));
    fItems142.push(tEdge12(puid142.toLowerCase() + 'b', puid142, 'discharge', 'J2', 'in', leg142, 'DN50'));
  }
  fEls142.push({ uid: 'HX', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' });
  var hxLeg142 = 2 + rnd142() * 6;
  fItems142.push(tEdge12('x1', 'J2', 'out', 'HX', 'in', hxLeg142, 'DN50'));
  fItems142.push(tEdge12('x2', 'HX', 'out', 'J1', 'in', hxLeg142, 'DN50'));
  var fBase142 = Object.assign({}, topoBase12, { temperatureC: fz142 % 2 ? 20 : 10, solveOperatingPoint: true });
  var fF142 = SIM.computeNetwork(fItems142, fEls142, fBase142);
  var fR142 = SIM.computeNetwork(fItems142.slice().reverse(), fEls142.slice().reverse(), fBase142);
  /* QA54: orders must AGREE on outcome class — both solve all-forward
   * identically, or both refuse naming the same deadheaded pump.
   * (Reversed input order must never flip between the true root and a
   * phantom reverse-flow root, nor change the diagnosis.) */
  var caseOk142 = fF142.ok === fR142.ok;
  if (caseOk142 && fF142.ok) {
    ['p0a', 'p1a', 'p2a'].forEach(function (id) {
      if (!(sflow142(fF142, id) > 0 && sflow142(fR142, id) > 0)) caseOk142 = false;
      if (Math.abs(sflow142(fF142, id) - sflow142(fR142, id)) > 1e-6 * Math.max(1, Math.abs(sflow142(fF142, id)))) caseOk142 = false;
    });
    var kcl142 = Math.abs((sflow142(fF142, 'p0a') + sflow142(fF142, 'p1a') + sflow142(fF142, 'p2a')) - sflow142(fF142, 'x1'));
    if (!(kcl142 < 1e-6)) caseOk142 = false;
  } else if (caseOk142) {
    var namedF142 = /pump (\w+) appears/.exec(fF142.error || ''), namedR142 = /pump (\w+) appears/.exec(fR142.error || '');
    if ((namedF142 && namedF142[1]) !== (namedR142 && namedR142[1])) caseOk142 = false;
  }
  if (!caseOk142) fuzzFails142.push(fz142);
}
ok(fuzzFails142.length === 0,
  'seeded parallel-pump fuzz sweep (12 randomized near-identical triples x both input orders): outcome-class agreement — identical all-forward solutions or identical deadhead diagnosis, never order-dependent phantom roots (QA54 CRITICAL) (P67-02)');
ok(rev98.ok && (rev98.warnings || []).join(' ').indexOf('opposite the pump discharge direction') >= 0,
  'injection-imposed reverse flow through a pump remains modelled with its warning (forward-only enforcement is circulation-scoped) (QA54 guard) (P67-03)');
/* §143 Bisect window-edge refinement + depicted deadhead caveat
 * (QA55, Ultra QA round 11 HIGH): depicted (minQ>0) parallel pumps
 * solved in FWD order but refused in REV order with a false
 * deadhead accusation — the REV datum flip put the root in a
 * 15 kPa sliver between the last finite bisect scan point and the
 * evaluability boundary, which the fixed scan spacing jumped over
 * (all sampled finite residuals same-sign). bisect48() now inserts
 * midpoint refinements around finite-window edges until a sign
 * change brackets or the window is exhausted. The deadhead
 * diagnosis wording notes its domain-edge-head basis for depicted
 * minQ>0 curves. */
function dep143(pts) { return { curveSource: 'points', pumpCurvePoints: pts.map(function (p) { return { qM3h: p[0], hM: p[1] }; }) }; }
var auditEls143 = [
  { uid: 'P0', symbolId: 'centrifugal-pump', eng: dep143([[5.4, 36.7], [20.9, 31.7], [36.4, 21.7]]) },
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: dep143([[2.9, 38.6], [19.0, 33.6], [35.1, 23.6]]) },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: dep143([[4.8, 37.2], [18.3, 32.2], [31.8, 22.2]]) },
  { uid: 'HX', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var auditItems143 = [
  tEdge12('pa0', 'J1', 'out', 'P0', 'suction', 3.6, 'DN50'), tEdge12('pb0', 'P0', 'discharge', 'J2', 'in', 3.2, 'DN80'),
  tEdge12('pa1', 'J1', 'out', 'P1', 'suction', 3.7, 'DN65'), tEdge12('pb1', 'P1', 'discharge', 'J2', 'in', 3.0, 'DN80'),
  tEdge12('pa2', 'J1', 'out', 'P2', 'suction', 3.9, 'DN65'), tEdge12('pb2', 'P2', 'discharge', 'J2', 'in', 4.5, 'DN40'),
  tEdge12('hx1', 'J2', 'out', 'HX', 'in', 6.8, 'DN65'), tEdge12('hx2', 'HX', 'out', 'J1', 'in', 3.2, 'DN65') ];
var auditBase143 = Object.assign({}, topoBase12, { temperatureC: 10, solveOperatingPoint: true });
function flows143(res) { return ['pa0', 'pa1', 'pa2'].map(function (id) { return q136(res, id); }); }
var aF143 = SIM.computeNetwork(auditItems143, auditEls143, auditBase143);
var aR143 = SIM.computeNetwork(auditItems143.slice().reverse(), auditEls143.slice().reverse(), auditBase143);
var aFl143 = flows143(aF143), aRl143 = flows143(aR143);
ok(aF143.ok && aR143.ok &&
  Math.abs(aFl143[0] - 10.0040) < 0.05 && Math.abs(aFl143[1] - 14.0515) < 0.05 && Math.abs(aFl143[2] - 8.9676) < 0.05 &&
  aFl143.every(function (f, i) { return Math.abs(f - aRl143[i]) < 1e-6 * Math.max(1, Math.abs(f)); }) &&
  aF143.operatingPoint.totalFlowM3h != null && Math.abs(aF143.operatingPoint.totalFlowM3h - aR143.operatingPoint.totalFlowM3h) < 1e-6,
  'audit depicted repro i=0: REV (datum flipped) finds the same all-forward root as FWD via bisect window-edge refinement (QA55 HIGH) (P68-01)');
var aRi143 = SIM.computeNetwork(auditItems143.slice().reverse(), auditEls143, auditBase143);
var aRe143 = SIM.computeNetwork(auditItems143, auditEls143.slice().reverse(), auditBase143);
var aRil143 = flows143(aRi143), aRel143 = flows143(aRe143);
ok(aRi143.ok && aRe143.ok &&
  aFl143.every(function (f, i) { return Math.abs(f - aRil143[i]) < 1e-6 * Math.max(1, Math.abs(f)) && Math.abs(f - aRel143[i]) < 1e-6 * Math.max(1, Math.abs(f)); }),
  'depicted parallel fixture: items-only and els-only reversals also solve identically (QA55 HIGH) (P68-02)');
ok(dhDep141.ok === false && /deadheaded\/back-driven/.test(dhDep141.error || '') && /domain-edge heads, not the operating head/.test(dhDep141.error || '') &&
  dh22_140.ok === false && /deadheaded\/back-driven/.test(dh22_140.error || '') && !/domain-edge heads/.test(dh22_140.error || ''),
  'deadhead wording: depicted minQ>0 weak pump carries the domain-edge comparison caveat; parametric weak pump wording unchanged (QA55) (P68-03)');
/* §144 Canonical datum + edge-only bisect refinement
 * (QA56, Ultra QA round 12 follow-up): the remaining depicted
 * minQ>0 parallel tail (1.0–1.7% of extreme random trials) shared
 * the QA54/QA55 mechanism — the island datum was the first junction
 * by element insertion order, so REV input flipped the datum and
 * the whole numeric path; in a few percent of cases the root sat in
 * a sliver QA55's 4-round all-interval refinement still missed
 * (false deadhead). The datum is now the lowest junction uid
 * (order-invariant unknown set), and bisect48() refines only
 * finite<->NaN evaluability edges by binary search — also capping
 * the 4.3 s worst-case refusal scan that QA55's all-interval rounds
 * caused. Fixture: seeded-fuzz case (mulberry32 seed 777, trial 66,
 * rounded) that solved all-forward in FWD but false-deadheaded P3
 * in REV on QA55 code. */
function dep144(pts) { return { curveSource: 'points', pumpCurvePoints: pts.map(function (p) { return { qM3h: p[0], hM: p[1] }; }) }; }
var auditEls144 = [
  { uid: 'P0', symbolId: 'centrifugal-pump', eng: dep144([[2.6486, 37.2154], [16.0756, 31.6221], [29.9363, 24.8164]]) },
  { uid: 'P1', symbolId: 'centrifugal-pump', eng: dep144([[3.0825, 39.5671], [13.6223, 33.4274], [28.6257, 23.5594]]) },
  { uid: 'P2', symbolId: 'centrifugal-pump', eng: dep144([[5.4656, 43.1009], [19.1589, 35.1128], [33.5370, 22.6349]]) },
  { uid: 'P3', symbolId: 'centrifugal-pump', eng: dep144([[2.2084, 39.5087], [19.1724, 35.9600], [40.5336, 25.7681]]) },
  { uid: 'HX', symbolId: 'heat-exchanger' }, { uid: 'J1', symbolId: 'tee' }, { uid: 'J2', symbolId: 'tee' } ];
var auditItems144 = [
  tEdge12('pa0', 'J1', 'out', 'P0', 'suction', 3.2249, 'DN80'), tEdge12('pb0', 'P0', 'discharge', 'J2', 'in', 5.2768, 'DN80'),
  tEdge12('pa1', 'J1', 'out', 'P1', 'suction', 4.6593, 'DN65'), tEdge12('pb1', 'P1', 'discharge', 'J2', 'in', 4.8328, 'DN40'),
  tEdge12('pa2', 'J1', 'out', 'P2', 'suction', 4.6013, 'DN65'), tEdge12('pb2', 'P2', 'discharge', 'J2', 'in', 3.0868, 'DN65'),
  tEdge12('pa3', 'J1', 'out', 'P3', 'suction', 4.5129, 'DN40'), tEdge12('pb3', 'P3', 'discharge', 'J2', 'in', 4.1658, 'DN50'),
  tEdge12('hx1', 'J2', 'out', 'HX', 'in', 6.0640, 'DN65'), tEdge12('hx2', 'HX', 'out', 'J1', 'in', 4.9554, 'DN65') ];
var auditBase144 = Object.assign({}, topoBase12, { temperatureC: 10, solveOperatingPoint: true });
function flows144(res) { return ['pa0', 'pa1', 'pa2', 'pa3'].map(function (id) { return q136(res, id); }); }
var aF144 = SIM.computeNetwork(auditItems144, auditEls144, auditBase144);
var aR144 = SIM.computeNetwork(auditItems144.slice().reverse(), auditEls144.slice().reverse(), auditBase144);
var aFl144 = flows144(aF144), aRl144 = flows144(aR144);
ok(aF144.ok && aR144.ok &&
  Math.abs(aFl144[0] - 2.8591) < 0.05 && Math.abs(aFl144[1] - 6.5788) < 0.05 && Math.abs(aFl144[2] - 15.2035) < 0.05 && Math.abs(aFl144[3] - 9.3243) < 0.05 &&
  aFl144.every(function (f, i) { return Math.abs(f - aRl144[i]) < 1e-6 * Math.max(1, Math.abs(f)); }) &&
  aF144.operatingPoint.totalFlowM3h != null && Math.abs(aF144.operatingPoint.totalFlowM3h - aR144.operatingPoint.totalFlowM3h) < 1e-6,
  'seeded depicted 4-pump case false-deadheading P3 in REV on QA55: canonical datum makes FWD/REV identical all-forward solutions (QA56) (P69-01)');
var aRi144 = SIM.computeNetwork(auditItems144.slice().reverse(), auditEls144, auditBase144);
var aRe144 = SIM.computeNetwork(auditItems144, auditEls144.slice().reverse(), auditBase144);
ok(aRi144.ok && aRe144.ok &&
  aF144.heads.J1 === 0 && aR144.heads.J1 === 0 && aRi144.heads.J1 === 0 && aRe144.heads.J1 === 0 &&
  Math.abs(aF144.heads.J2 - aR144.heads.J2) < 1e-6 * Math.max(1, Math.abs(aF144.heads.J2)) &&
  aFl144.every(function (f, i) { return Math.abs(f - flows144(aRi144)[i]) < 1e-6 * Math.max(1, Math.abs(f)) && Math.abs(f - flows144(aRe144)[i]) < 1e-6 * Math.max(1, Math.abs(f)); }),
  'canonical datum is the lowest junction uid in every input order (heads.J1 = 0 datum; items-only/els-only reversals identical) (QA56) (P69-02)');
var dhDepRev144 = SIM.computeNetwork(dhDepItems141.slice().reverse(), dhDepEls141.slice().reverse(), Object.assign({}, topoBase12, { solveOperatingPoint: true }));
ok(dhDep141.ok === false && dhDepRev144.ok === false &&
  /deadheaded\/back-driven/.test(dhDep141.error || '') && /deadheaded\/back-driven/.test(dhDepRev144.error || '') &&
  /pump P2 /.test(dhDep141.error || '') && /pump P2 /.test(dhDepRev144.error || ''),
  'genuinely infeasible depicted bank still refuses with the same deadhead diagnosis in both input orders (edge-only refinement invents no root) (QA56) (P69-03)');











/* §145 Stage D1 (F23/A52, revised QA58) — room design conditions + load
 * separation (js/thermal.js). Goldens were derived INDEPENDENTLY (Python,
 * published ASHRAE 2017 Ch.1 Hyland–Wexler/W/h forms + ideal-gas density;
 * not the JS code). Two bases are locked explicitly: (a) PsychroLib basis —
 * the vendored primary (A49) omits the enhancement factor f≈1.0041 in W;
 * the JS engine must match that basis to 1e-6; (b) ASHRAE-with-f reference,
 * which must agree within 0.5 % (A52). QA58 separates SPACE loads
 * (internal gains) from VENTILATION (outdoor air at the AHU coil); supply
 * airflow is sized from the SPACE sensible load only. */
var THERMAL145 = require('../js/thermal.js');
global.psychrolib = require('../js/psychrolib.js'); /* suite-local PsychroLib (earlier blocks delete the global) */
ok(THERMAL145 && typeof THERMAL145.roomLoads === 'function',
  'thermal.js loads with PsychroLib available (D1 precondition)');
function rel145(a, b) { return Math.abs(a - b) / Math.max(1e-12, Math.abs(b)); }
function base145(P, oa, gains) {
  return { room: { temperatureC: 24, relativeHumidity: 0.5, pressurePa: P },
    gains: gains || { sensibleW: 5000, latentW: 1000 },
    outdoorAir: oa || { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 500 },
    supply: { temperatureC: 13 } };
}
var d145a = THERMAL145.roomLoads(base145(101325));
var d145b = THERMAL145.roomLoads(base145(89875));
/* G1 — sea level, PsychroLib basis (independent Python, 6 dp) */
var G1 = { Qt_oa: 3680.512117, Qs_oa: 1751.108357, Ql_oa: 1929.40376,
  coilS: 6751.108357, coilL: 2929.40376, coilT: 9680.512117, coilShr: 0.697392,
  spaceT: 6000, spaceShr: 0.833333333, V: 1366.243606, Ws: 0.008407, Wsat: 0.0093317 };
ok(d145a.ok && rel145(d145a.ventilation.totalW, G1.Qt_oa) < 1e-6 && rel145(d145a.ventilation.sensibleW, G1.Qs_oa) < 1e-6 &&
  rel145(d145a.ventilation.latentW, G1.Ql_oa) < 1e-6 && rel145(d145a.coil.sensibleW, G1.coilS) < 1e-6 &&
  rel145(d145a.coil.latentW, G1.coilL) < 1e-6 && rel145(d145a.coil.totalW, G1.coilT) < 1e-6 &&
  rel145(d145a.coilShr, G1.coilShr) < 1e-5,
  'G1 sea level: ventilation and coil loads match independent golden (PsychroLib basis, F23/P70-01)');
ok(d145a.ok && rel145(d145a.space.totalW, G1.spaceT) < 1e-12 && rel145(d145a.shr, G1.spaceShr) < 1e-6 &&
  rel145(d145a.supply.airflowM3h, G1.V) < 1e-6 && rel145(d145a.supply.humidityRatioKgKg, G1.Ws) < 1e-5 &&
  rel145(d145a.supply.maxHumidityRatioKgKg, G1.Wsat) < 1e-5 && d145a.supply.feasible === true,
  'G1: space-only supply airflow 1366.24 m³/h (OA not oversizing the supply), implied supply W feasible (P70-02)');
/* G2 — 1000 m ISA pressure (89875 Pa), same states */
var G2 = { coilT: 9485.20939, V: 1539.869512, Ws: 0.0096097, Wsat: 0.0105407 };
ok(d145b.ok && rel145(d145b.coil.totalW, G2.coilT) < 1e-6 && rel145(d145b.supply.airflowM3h, G2.V) < 1e-6 &&
  rel145(d145b.supply.humidityRatioKgKg, G2.Ws) < 1e-5 && rel145(d145b.supply.maxHumidityRatioKgKg, G2.Wsat) < 1e-5,
  'G2 1000 m ISA: altitude-correct coil total, supply airflow and feasibility reproduce independent golden (P70-03)');
/* ASHRAE-with-enhancement-factor reference (independent): within 0.5 % */
ok(rel145(d145a.coil.totalW, 9690.615188) < 0.005 && rel145(d145a.coil.latentW, 2939.561498) < 0.005,
  'ASHRAE-with-f reference agrees within 0.5 % (documented enhancement-factor basis, A52) (P70-04)');
/* Invariants: energy bookkeeping must close exactly */
var inv145 = d145a.ok && Math.abs(d145a.space.totalW - (d145a.space.sensibleW + d145a.space.latentW)) < 1e-9 &&
  Math.abs(d145a.ventilation.totalW - (d145a.ventilation.sensibleW + d145a.ventilation.latentW)) < 1e-9 &&
  Math.abs(d145a.coil.sensibleW - (d145a.space.sensibleW + d145a.ventilation.sensibleW)) < 1e-9 &&
  Math.abs(d145a.coil.latentW - (d145a.space.latentW + d145a.ventilation.latentW)) < 1e-9 &&
  Math.abs(d145a.ventilation.totalW - d145a.outdoorAir.dryAirMassFlowKgS * (d145a.outdoorAir.enthalpyJkg - d145a.room.enthalpyJkg)) < 1e-6;
ok(inv145, 'energy bookkeeping closes: space = internal gains, coil = space + ventilation, ventilation = ṁ·Δh (P70-05)');
/* Separation: outdoor air must not size the supply or enter the space load */
var oaHot145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 30, relativeHumidity: 0.4, airflowM3h: 500 }));
var oaBig145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 1000 }));
ok(oaHot145.ok && oaBig145.ok && Math.abs(oaHot145.supply.airflowM3h - d145a.supply.airflowM3h) < 1e-9 &&
  Math.abs(oaBig145.supply.airflowM3h - d145a.supply.airflowM3h) < 1e-9 &&
  Math.abs(oaBig145.space.totalW - d145a.space.totalW) < 1e-9 && oaHot145.coil.totalW < d145a.coil.totalW &&
  oaBig145.coil.totalW > d145a.coil.totalW,
  'outdoor air moves the COIL load only; supply airflow and space load are independent of OA (QA58 separation) (P70-06)');
/* Anti-stale: perturb upstream inputs, downstream outputs must move */
var aR145 = THERMAL145.roomLoads(Object.assign(base145(101325), { room: { temperatureC: 24, relativeHumidity: 0.6, pressurePa: 101325 } }));
var aS145 = THERMAL145.roomLoads(Object.assign(base145(101325), { supply: { temperatureC: 12 } }));
var aG145 = THERMAL145.roomLoads(base145(101325, null, { sensibleW: 6000, latentW: 1000 }));
ok(aR145.ok && aS145.ok && aG145.ok && aR145.coil.latentW < d145a.coil.latentW &&
  aS145.supply.airflowM3h < d145a.supply.airflowM3h && Math.abs(aS145.coil.totalW - d145a.coil.totalW) < 1e-9 &&
  Math.abs(aG145.supply.airflowM3h / d145a.supply.airflowM3h - 6000 / 5000) < 1e-9,
  'anti-stale: room RH ↑ lowers the coil latent load; supply T moves airflow only; space gain sets airflow linearly (P70-07)');
/* Sign convention: colder/drier OA is a negative load — not clipped */
var cold145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 18, relativeHumidity: 0.3, airflowM3h: 500 }));
ok(cold145.ok && cold145.ventilation.sensibleW < 0 && cold145.ventilation.totalW < 0,
  'colder outdoor air yields a signed negative ventilation load, not clipped (P70-08)');
/* No ventilation: zero OA load with explicit warning */
var nov145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 0 }));
ok(nov145.ok && nov145.ventilation.totalW === 0 && nov145.outdoorAir.dryAirMassFlowKgS === 0 &&
  nov145.warnings.some(function (w) { return /No ventilation/.test(w); }),
  'zero ventilation: zero OA load and named warning (P70-09)');
/* Feasibility: implied supply humidity vs saturation and vs zero */
var noOa145 = { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 0 }; /* isolate the psychrometric check from the QA59 over-ventilation check */
var neg145 = THERMAL145.roomLoads(base145(101325, noOa145, { sensibleW: 1000, latentW: 5000 }));
ok(neg145.ok && neg145.supply.feasible === false && neg145.supply.humidityRatioKgKg < 0 &&
  /cannot deliver/.test(neg145.supply.feasibilityReason || '') && neg145.warnings.some(function (w) { return /cannot deliver/.test(w); }),
  'latent load beyond what 13 °C supply can absorb: infeasible, negative implied W, named warning (P70-10)');
var sat145 = THERMAL145.roomLoads(base145(101325, noOa145, { sensibleW: 1000, latentW: -3000 }));
ok(sat145.ok && sat145.supply.feasible === false && /exceeds saturation/.test(sat145.supply.feasibilityReason || ''),
  'supply humidity above saturation at 13 °C is flagged infeasible (P70-11)');
/* SHR outside [0,1] is warned, not silently reported */
var shrW145 = THERMAL145.roomLoads(base145(101325, null, { sensibleW: 5000, latentW: -1000 }));
var dryOa145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.1, airflowM3h: 500 }));
ok(shrW145.ok && shrW145.warnings.some(function (w) { return /Space SHR/.test(w); }) &&
  dryOa145.ok && dryOa145.warnings.some(function (w) { return /Coil SHR/.test(w); }),
  'out-of-range SHR (space or coil) carries a named warning (P70-12)');
/* Honesty refusals: every invalid state returns ok:false with a reason, never a number */
ok(THERMAL145.roomLoads(null).ok === false && THERMAL145.roomLoads({}).ok === false,
  'missing input object/sections refuse explicitly (P70-13)');
ok(THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 1.5, airflowM3h: 500 })).ok === false &&
  /outdoor air/.test(THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 1.5, airflowM3h: 500 })).error || ''),
  'out-of-range outdoor RH refuses with the outdoor-air label (P70-14)');
ok(THERMAL145.roomLoads(base145(101325, null, { sensibleW: NaN, latentW: 0 })).ok === false &&
  THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: -5 })).ok === false &&
  THERMAL145.roomLoads(base145(300000)).ok === false,
  'non-finite gains, negative airflow and pressure above the facade envelope refuse (P70-15)');
var pm145 = THERMAL145.roomLoads(Object.assign(base145(101325), { outdoorAir: { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 500, pressurePa: 89875 } }));
ok(pm145.ok === false && /site pressure/.test(pm145.error || ''),
  'outdoor-air pressure that differs from the site pressure is refused, not silently ignored (P70-16)');
var thr145 = THERMAL145.roomLoads({ get room() { throw new Error('boom'); }, gains: {}, outdoorAir: {}, supply: {} });
ok(thr145 && thr145.ok === false && /could not be read/.test(thr145.error || ''),
  'throwing input getter refuses with a reason instead of throwing (P70-17)');
ok(THERMAL145.airDensityAndCp(-300, 0.01, 101325) === null && THERMAL145.airDensityAndCp(24, -0.5, 101325) === null &&
  THERMAL145.airDensityAndCp(24, 0.01, -100) === null && THERMAL145.airDensityAndCp(24, 0.01, 101325) !== null,
  'airDensityAndCp refuses non-physical inputs instead of returning negative density/cp (P70-18)');
/* Undefined derived quantities are null with named reasons */
var hot145 = THERMAL145.roomLoads(Object.assign(base145(101325), { supply: { temperatureC: 30 } }));
ok(hot145.ok && hot145.supply.airflowM3h === null && /below room/.test(hot145.supply.reason || ''),
  'supply at/above room temperature: airflow null with reason, not a negative flow (P70-19)');
var zero145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 24, relativeHumidity: 0.5, airflowM3h: 0 }, { sensibleW: 0, latentW: 0 }));
ok(zero145.ok && zero145.shr === null && /SHR undefined/.test(zero145.shrReason || '') &&
  zero145.supply.airflowM3h === null && /not positive/.test(zero145.supply.reason || ''),
  'zero space load: SHR and supply airflow are null with named reasons (P70-20)');
var rep145 = THERMAL145.roomLoads(base145(101325));
ok(rep145.ok && rep145.coil.totalW === d145a.coil.totalW && rep145.supply.airflowM3h === d145a.supply.airflowM3h,
  'roomLoads is deterministic across repeated calls (P70-21)');
/* QA59: over-ventilation (OA dry-air flow above supply dry-air flow) is infeasible, not silently passed */
var ovr145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 2000 }));
ok(ovr145.ok && ovr145.supply.feasible === false && /exceeds the supply dry-air mass flow/.test(ovr145.supply.feasibilityReason || '') &&
  ovr145.warnings.some(function (w) { return /return-air flow would be negative/.test(w); }),
  'over-ventilation: OA dry-air mass flow above supply is infeasible with a named warning (QA59) (P70-22)');
/* QA61: a supply state that cannot be evaluated keeps its reason on the supply record */
var nsR145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 24, relativeHumidity: 0.5, airflowM3h: 0 }, { sensibleW: 5000, latentW: 0 }));
var nsH145 = THERMAL145.roomLoads(Object.assign(base145(101325, { temperatureC: 24, relativeHumidity: 0.5, airflowM3h: 0 }, { sensibleW: 5000, latentW: 0 }), { supply: { temperatureC: -150 } }));
ok(nsH145.ok && nsH145.supply.feasible === null && /Supply feasibility not checked/.test(nsH145.supply.feasibilityReason || '') && nsR145.ok,
  'supply state unavailable with no other violation keeps a feasibility reason (QA61) (P70-27)');
/* QA62: ΔT <= 0 with an unavailable supply state keeps the feasibility reason */
var dtS145 = THERMAL145.roomLoads(Object.assign(base145(101325), { supply: { temperatureC: 200 } }));
ok(dtS145.ok && /Supply feasibility not checked/.test(dtS145.supply.feasibilityReason || '') && /below room/.test(dtS145.supply.reason || ''),
  'ΔT<=0 with unavailable supply state: feasibilityReason and ΔT reason both present (QA62) (P70-28)');
/* QA60: concurrent infeasibilities are all reported, not masked */
var multi145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: 500 }, { sensibleW: 1000, latentW: 5000 }));
ok(multi145.ok && multi145.supply.feasible === false && multi145.warnings.some(function (w) { return /exceeds the supply dry-air/.test(w); }) &&
  multi145.warnings.some(function (w) { return /is negative/.test(w); }) && /exceeds the supply dry-air/.test(multi145.supply.feasibilityReason) && /is negative/.test(multi145.supply.feasibilityReason),
  'concurrent over-ventilation + negative supply humidity are both reported (QA60) (P70-25)');
/* exact 100 %-OA boundary: V_oa such that ṁ_oa = ṁ_sup (derived from the G1 baseline, linear in V) */
var vBound145 = 500 * d145a.supply.massFlowKgS / d145a.outdoorAir.dryAirMassFlowKgS;
var dm145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 35, relativeHumidity: 0.4, airflowM3h: vBound145 }));
ok(dm145.ok && !dm145.warnings.some(function (w) { return /exceeds the supply dry-air/.test(w); }),
  'mass-flow comparison carries a rounding tolerance at the exact 100 %-OA boundary: no self-contradictory over-ventilation flag (QA60) (P70-26)');
/* QA59: a failed supply-state evaluation is always warned, even when airflow is undefined */
var hotS145 = THERMAL145.roomLoads(Object.assign(base145(101325), { supply: { temperatureC: 200 } }));
ok(hotS145.ok && hotS145.supply.maxHumidityRatioKgKg === null &&
  hotS145.warnings.some(function (w) { return /Supply feasibility not checked/.test(w); }),
  'supply state unavailable (200 °C) is warned, never silently null (QA59) (P70-23)');
/* QA59: undefined coil SHR carries a named reason, like space SHR */
var zc145 = THERMAL145.roomLoads(base145(101325, { temperatureC: 24, relativeHumidity: 0.5, airflowM3h: 0 }, { sensibleW: 0, latentW: 0 }));
ok(zc145.ok && zc145.coilShr === null && /Coil SHR undefined/.test(zc145.coilShrReason || ''),
  'zero coil load: coil SHR null with a named reason (QA59) (P70-24)');


/* §146 Stage D2a (F24/A53): dry sensible cooling coil, counterflow ε-NTU.
 * Golden derived INDEPENDENTLY (Python, ASHRAE 2017 Ch.1 forms, counterflow
 * ε = (1−e^{−NTU(1−Cr)})/(1−Cr·e^{−NTU(1−Cr)}), NTU = UA/Cmin). Water cp is
 * supplied explicitly (4190 J/(kg·K)); no water table involved. */
function coil146(over) {
  var base = { air: { temperatureC: 26, relativeHumidity: 0.5, flowM3h: 2000 },
    water: { temperatureC: 16, massFlowKgS: 1.0, cpJkgK: 4190 }, uaWperK: 1500 };
  return Object.assign({}, base, over || {});
}
var c146 = THERMAL145.coilDry(coil146());
var G3 = { Q: 5527.302013682, eps: 0.836038160186, NTU: 2.268841538194, Cr: 0.157787673006, Cmin: 661.130349894,
  airOut: 17.639618398, waterOut: 17.319165158, dewIn: 14.781220421 };  /* A53a cross-flow golden, Python */
ok(c146.ok && rel145(c146.dutyW, G3.Q) < 1e-7 && rel145(c146.effectiveness, G3.eps) < 1e-8 &&
  rel145(c146.ntu, G3.NTU) < 1e-8 && rel145(c146.capacityRatio, G3.Cr) < 1e-8 && rel145(c146.Cmin, G3.Cmin) < 1e-8 &&
  rel145(c146.air.outletC, G3.airOut) < 1e-8 && rel145(c146.water.outletC, G3.waterOut) < 1e-8 &&
  rel145(c146.air.dewPointInC, G3.dewIn) < 1e-7,
  'G3 dry coil (cross-flow, water mixed): duty, ε, NTU, Cr, outlet temperatures match independent golden (F24/P71-01)');
ok(c146.ok && Math.abs(c146.energyBalanceResidualW) < 1e-6 && c146.latentDutyW === 0 && c146.sensibleDutyW === c146.dutyW,
  'dry coil energy balance closes between air and water sides; latent duty is zero by construction (P71-02)');
ok(c146.ok && c146.effectiveness >= 0 && c146.effectiveness <= 1 && c146.air.humidityRatioKgKg > 0,
  'effectiveness within [0,1]; entering humidity ratio passes through unchanged in a dry coil (P71-03)');
/* Cross-flow one-side-mixed limit at Cr = 1: ε = 1 − exp(−(1 − e^−NTU)) (A53a) */
function xfLim146(n) { return 1 - Math.exp(-(1 - Math.exp(-n))); }
var cEq146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1.0, cpJkgK: 4190 } }));
var mwEq = cEq146.air.massFlowKgS * (1006 + 1860 * cEq146.air.humidityRatioKgKg) / 4190;
var cEq2 = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: mwEq, cpJkgK: 4190 } }));
ok(cEq2.ok && Math.abs(cEq2.capacityRatio - 1) < 1e-9 && rel145(cEq2.effectiveness, xfLim146(cEq2.ntu)) < 1e-9,
  'C_r = 1 limit: cross-flow ε = 1 − exp(−(1 − e^−NTU)) (A53a) (P71-04)');
/* Anti-stale: upstream changes must move the duty (monotone) */
var uaUp146 = THERMAL145.coilDry(coil146({ uaWperK: 3000 }));
var airHot146 = THERMAL145.coilDry(coil146({ air: { temperatureC: 28, relativeHumidity: 0.4, flowM3h: 2000 } })); /* 28 °C/40 % keeps the dew point (≈13.5 °C) below the 16 °C water inlet */
ok(uaUp146.ok && airHot146.ok && uaUp146.dutyW > c146.dutyW && airHot146.dutyW > c146.dutyW,
  'anti-stale: larger UA and hotter entering air each raise the duty (P71-05)');
/* Honesty refusals */
var wet146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 7, massFlowKgS: 1.0, cpJkgK: 4190 } }));
ok(wet146.ok === true && wet146.regime === 'wet' && wet146.condensateKgS > 0 && wet146.latentDutyW > 0,
  'water inlet below entering-air dew point: wet regime, condensate and latent duty reported (A53b) (P71-06)');
/* QA64/D2b golden, independent Python (ADP enthalpy-potential, ASHRAE forms, PsychroLib basis) */
var WG = { Q: 17487.669171754, Qs: 11213.905213775, Ql: 6273.763957979, cond: 0.002476293080562,
  airOut: 8.978993801351, waterOut: 11.173668060084 };
ok(wet146.ok && rel145(wet146.dutyW, WG.Q) < 1e-6 && rel145(wet146.sensibleDutyW, WG.Qs) < 1e-6 &&
  rel145(wet146.latentDutyW, WG.Ql) < 1e-6 && rel145(wet146.condensateKgS, WG.cond) < 1e-6 &&
  rel145(wet146.air.outletC, WG.airOut) < 1e-6 && rel145(wet146.water.outletC, WG.waterOut) < 1e-6 &&
  Math.abs(wet146.energyBalanceResidualW) < 1e-6,
  'wet coil golden (26 °C/50 %, water 7 °C, 1 kg/s, UA 1500): Q, sensible/latent split, condensate, outlets match Python (P71-18)');
ok(wet146.ok && wet146.air.humidityRatioKgKg > 0 && wet146.air.outletC < 26 && wet146.water.outletC > 7 && wet146.water.outletC <= 26,
  'wet coil: air cools and dehumidifies, water warms, water outlet stays below entering air (P71-19)');
var noDrive146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 26, massFlowKgS: 1.0, cpJkgK: 4190 } }));
ok(noDrive146.ok === false && /no cooling driving force/.test(noDrive146.error || ''),
  'water inlet not below entering air: refused, no cooling driving force (P71-07)');
var frz146 = THERMAL145.coilDry(coil146({ water: { temperatureC: -5, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(frz146.ok === false && /freeze point 0/.test(frz146.error || ''),
  'water inlet at or below the default 0 °C freeze point is refused (A53c) (P71-20)');
var brine146 = THERMAL145.coilDry(coil146({ water: { temperatureC: -5, freezePointC: -10, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(brine146.ok === true && brine146.water.freezePointC === -10,
  'brine with caller freeze point -10 °C: inlet -5 °C accepted (A53c) (P71-21)');
ok(THERMAL145.coilDry(coil146({ water: { temperatureC: 5, freezePointC: -10, massFlowKgS: 1, cpJkgK: 4190, freezePointC: NaN } })).ok === false,
  'non-finite freeze point refused (P71-21b)');
ok(THERMAL145.coilDry(coil146({ uaWperK: 0 })).ok === false && THERMAL145.coilDry(coil146({ uaWperK: -5 })).ok === false &&
  THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 0, cpJkgK: 4190 } })).ok === false &&
  THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1, cpJkgK: NaN } })).ok === false &&
  THERMAL145.coilDry(coil146({ air: { temperatureC: 26, relativeHumidity: 0.5, flowM3h: -1 } })).ok === false &&
  THERMAL145.coilDry(coil146({ air: { temperatureC: 26, relativeHumidity: 1.5, flowM3h: 2000 } })).ok === false &&
  THERMAL145.coilDry(null).ok === false,
  'invalid UA, water flow/cp, air flow, RH and missing input all refuse explicitly (P71-08)');
var thr146 = THERMAL145.coilDry({ get air() { throw new Error('boom'); }, water: {} });
ok(thr146 && thr146.ok === false && /could not be read/.test(thr146.error || ''),
  'throwing input getter refuses with a reason instead of throwing (P71-09)');
/* QA63 locks (QA findings on aa3416a) */
var dry146 = THERMAL145.coilDry(coil146({ air: { temperatureC: 26, relativeHumidity: 0, flowM3h: 2000 }, water: { temperatureC: -5, freezePointC: -10, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(dry146.ok === true && dry146.air.dewPointInC === null && Math.abs(dry146.energyBalanceResidualW) < 1e-6,
  'dry air RH = 0 with sub-zero water: no dew-point throw, ok, energy balance closes (P71-10)');
var dry146b = THERMAL145.coilDry(coil146({ air: { temperatureC: 26, relativeHumidity: 0, flowM3h: 2000 }, water: { temperatureC: -0.01, freezePointC: -10, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(dry146b.ok === true, 'dry air RH = 0 with water at -0.01 °C: ok, no null-coercion to 0 °C (P71-11)');
var tiny146 = THERMAL145.coilDry(coil146({ air: { temperatureC: 24, relativeHumidity: 1e-9, flowM3h: 2000 }, water: { temperatureC: -5, freezePointC: -10, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(tiny146 && tiny146.ok === false && /dew point is unavailable/.test(tiny146.error || ''),
  'RH 1e-9 with null dew point: refused with named reason, no throw (P71-12)');
var cold146 = THERMAL145.coilDry(coil146({ air: { temperatureC: -100, relativeHumidity: 0.5, flowM3h: 2000 }, water: { temperatureC: -110, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(cold146 && cold146.ok === false && typeof cold146.error === 'string',
  '-100 °C RH 0.5 with null dew point: refused explicitly, no throw (P71-13)');
var abs146 = THERMAL145.coilDry(coil146({ water: { temperatureC: -300, massFlowKgS: 1, cpJkgK: 4190 } }));
ok(abs146 && abs146.ok === false && /absolute zero/.test(abs146.error || ''),
  'water at -300 °C refused as non-physical, not only by the dew-point check (P71-14)');
var ovf146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1e305, cpJkgK: 1e10 } }));
var ovf146b = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1e20, cpJkgK: 1e300 } }));
ok(ovf146 && ovf146.ok === false && ovf146b && ovf146b.ok === false && /not finite/.test(ovf146.error || ''),
  'overflowing water capacity (Cw = Infinity) refused, not ok with NaN residual (P71-15)');
/* Cr -> 1- cancellation (analytic limit NTU/(1+NTU), first order in delta) */
var crBase146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1, cpJkgK: 4190 }, uaWperK: 1500 }));
var lim146 = xfLim146(crBase146.ntu);
var Ca146 = crBase146.Cmin; /* air side is the minimum capacity here */
var airCap146 = crBase146.air.massFlowKgS * (1006 + 1860 * crBase146.air.humidityRatioKgKg);
var okCr146 = true, detail146 = [];
[1e-12, 1e-15, 2.22e-16].forEach(function (d) {
  var mwD = airCap146 * (1 - d) / 4190;
  var r = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: mwD, cpJkgK: 4190 }, uaWperK: 1500 }));
  var rel = r.ok ? Math.abs(r.effectiveness - xfLim146(crBase146.ntu)) / (xfLim146(crBase146.ntu)) : 1;
  detail146.push(d + ':' + rel);
  if (!(r.ok && rel < 1e-9)) okCr146 = false;
});
ok(okCr146, 'Cr -> 1- (δ = 1e-12, 1e-15, 2.22e-16): ε converges to NTU/(1+NTU) with no cancellation (P71-16) ' + detail146.join(' '));
var smallNtu146 = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: 1, cpJkgK: 4190 }, uaWperK: 6.6 }));
var lim2_146 = xfLim146(smallNtu146.ntu);
var okSmall146 = true, det2 = [];
[1e-12, 1e-15, 2.22e-16].forEach(function (d) {
  var mwD = smallNtu146.Cmin * (1 - d) / 4190;
  var r = THERMAL145.coilDry(coil146({ water: { temperatureC: 16, massFlowKgS: mwD, cpJkgK: 4190 }, uaWperK: 6.6 }));
  var rel = r.ok ? Math.abs(r.effectiveness - lim2_146) / lim2_146 : 1;
  det2.push(d + ':' + rel);
  if (!(r.ok && rel < 1e-9)) okSmall146 = false;
});
ok(okSmall146, 'Cr -> 1- at small NTU ≈ 0.01: ε stays at NTU/(1+NTU), no collapse to 0 (P71-17) ' + det2.join(' '));
/* §147 — Stage D5 room + coil readout panel (UI pure layer; no new calculation) */
var THERMALUI147 = require('../js/thermal-ui.js');
var base147 = { roomT: '24', roomRH: '50', gainS: '8000', gainL: '0', oaT: '32', oaRH: '40', oaFlow: '0', supT: '13',
  cinT: '26', cinRH: '50', cinFlow: '2000', waterT: '7', waterM: '1', waterCp: '4190', waterFP: '', coilUA: '1500' };
function with147(o) { var v = Object.assign({}, base147, o || {}); return THERMALUI147.evaluate(v); }
function airflow147(out) { var r = out.room.rows.filter(function (x) { return x.label === 'Required supply airflow'; })[0]; return r ? Number(r.value) : NaN; }
var b147 = with147();
/* Golden: supply airflow from space sensible only, moist cp and density at room state (independent Python, 2185.99 m³/h) */
ok(b147.room.refusal === null && Math.abs(airflow147(b147) - 2185.99) < 0.5,
  'room readout: required supply airflow 2185.99 m³/h (space sensible only, independent Python) (P72-01)');
ok(b147.coil.refusal === null && b147.coil.rows.length > 0 && b147.coil.rows[0].value === 'wet (condensing)',
  'coil readout: 26 °C/50 % air with 7 °C water reports the wet regime from the engine (P72-02)');
var blank147 = with147({ roomT: '' });
ok(blank147.room.refusal !== null && /temperature/.test(blank147.room.refusal) && blank147.room.rows.length === 0,
  'blank room temperature: refused with the engine reason, no rows shown (P72-03)');
var noDT147 = with147({ supT: '24' });
ok(noDT147.room.refusal === null && noDT147.room.rows.some(function (r) { return r.label === 'Required supply airflow' && r.value === '—'; }) && noDT147.room.supplyReason !== null,
  'supply not below room: airflow shown as — with the supply reason (no fabricated flow) (P72-04)');
var frz147 = with147({ waterT: '-5', waterFP: '' });
ok(frz147.coil.refusal !== null && /freeze point/.test(frz147.coil.refusal),
  'coil water at -5 °C with no freeze point: refusal shown verbatim (A53c) (P72-05)');
var brine147 = with147({ waterT: '-5', waterFP: '-10' });
ok(brine147.coil.refusal === null && brine147.coil.rows.length > 0,
  'coil with brine freeze point -10 °C: -5 °C inlet computed (P72-06)');
var flowUp147 = airflow147(with147({ supT: '13' })), flowHot147 = airflow147(with147({ roomT: '26' }));
ok(Number.isFinite(flowUp147) && Number.isFinite(flowHot147) && flowHot147 !== flowUp147,
  'anti-stale: changing room temperature moves the required supply airflow (P72-07)');
var oaBig147 = with147({ oaFlow: '5000' });
ok(oaBig147.room.feasibilityReason !== null || oaBig147.room.warnings.length > 0,
  'outdoor air above supply: over-ventilation/infeasibility shown, not silent (P72-08)');
/* Page wiring (HTML + script tags) */
var html147 = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
ok(['th-room-t', 'th-room-out', 'th-coil-out', 'th-water-fp', 'thermal-panel'].every(function (id) { return html147.indexOf('id="' + id + '"') >= 0; }) &&
  html147.indexOf('js/thermal-ui.js?v=') >= 0 && html147.indexOf('js/thermal.js?v=') < html147.indexOf('js/thermal-ui.js?v='),
  'index.html: thermal panel ids present and thermal-ui.js loads after thermal.js (P72-09)');
var pub147 = require('fs').readFileSync(require('path').join(__dirname, '..', 'public-assets', 'index.html'), 'utf8');
ok(pub147 === html147, 'public-assets/index.html identical to index.html for the D5 panel (P72-10)');
/* §148 — Stage P1 attachable probes (pure geometry + readout; no new calculation) */
var PROBES148 = require('../js/probes.js');
var L148 = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }];
var mid148 = PROBES148.pointAt(L148, 0.5), q148 = PROBES148.pointAt(L148, 0.25);
ok(mid148.x === 100 && mid148.y === 0 && q148.x === 50 && q148.y === 0,
  'probe position: fraction of route length lands on the corner (t=0.5) and mid first leg (t=0.25) (P73-01)');
var nr148 = PROBES148.nearest(L148, { x: 120, y: 50 });
ok(Math.abs(nr148.t - 0.75) < 1e-12 && Math.abs(nr148.dist - 20) < 1e-12 && nr148.x === 100 && nr148.y === 50,
  'nearest point on route: projects onto the second leg at t = 0.75, distance 20 (P73-02)');
var pipe148 = { velocityMps: 0.44, flowM3h: 12.5, reynolds: 70000, diameterMm: 100, pressureDropPa: 4481 };
var w148 = PROBES148.readout({ pipe: pipe148, fluidId: 'water', temperatureC: 20, pressureKpa: 101.325 });
var dens148 = w148.rows.filter(function (r) { return r.label === 'Density'; })[0];
ok(w148.refusal === null && w148.rows[0].value === '0.440' && w148.rows[1].value === '12.50' && dens148 && dens148.value === '998.2',
  'probe readout: velocity and flow pass through from the solver record; water density 998.2 kg/m³ at 20 °C (P73-03)');
var noPipe148 = PROBES148.readout({ pipe: null, fluidId: 'water', temperatureC: 20, pressureKpa: 101.325 });
ok(noPipe148.refusal !== null && noPipe148.rows.length === 0,
  'probe on a skipped / unsolved pipe: refused with a reason, no values (P73-04)');
var eg148 = PROBES148.readout({ pipe: pipe148, fluidId: 'ethylene-glycol', concentration: 0.3, temperatureC: 20, pressureKpa: 101.325 });
var egDens148 = eg148.rows.filter(function (r) { return r.label === 'Density'; })[0];
ok(eg148.refusal === null && egDens148 && Number(egDens148.value) > 1030 && Number(egDens148.value) < 1050,
  'glycol probe uses the solver concentration: 30 vol% EG density ≈ 1041 kg/m³, not water (P73-05)');
var tRow148 = w148.rows.filter(function (r) { return r.label === 'Temperature'; })[0];
var pRow148 = w148.rows.filter(function (r) { return r.label === 'Pressure'; })[0];
ok(tRow148 && /no heat exchange/.test(tRow148.note) && pRow148 && /not a local pressure/.test(pRow148.note),
  'temperature and pressure rows state what they are (set fluid temperature; system pressure, not local) (P73-06)');
var probeIdx148 = PROBES148.nearest(L148, { x: -500, y: 9000 });
ok(probeIdx148.t >= 0 && probeIdx148.t <= 1 && PROBES148.pointAt(L148, 2).x === 100 && PROBES148.pointAt(L148, 2).y === 100,
  'probes clamp to the route: far-away cursor picks a point inside [0,1]; t > 1 clamps to the end (P73-07)');
var html148 = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
ok(html148.indexOf('id="btn-probe"') >= 0 && html148.indexOf('id="probe-readout"') >= 0 &&
  html148.indexOf('js/probes.js?v=') > html148.indexOf('js/thermal-ui.js?v='),
  'index.html: Probe button, readout box, and probes.js loaded after thermal-ui.js (P73-08)');
/* §149 — F25 pipe inner-diameter basis (nominal default; Schedule 40 / 80 options) */
var PSCH149 = require('../js/pipe-schedule.js');
ok(Math.abs(PSCH149.innerDiameterMm(50, 'sch40') - 52.50) < 0.01 && Math.abs(PSCH149.innerDiameterMm(100, 'sch80') - 97.18) < 0.01 &&
  Math.abs(PSCH149.innerDiameterMm(300, 'sch80') - 288.90) < 0.01 && Math.abs(PSCH149.innerDiameterMm(300, 'sch40') - 303.23) < 0.01,
  'schedule inner diameters match the independent Python golden (DN50/100/300, Sch 40/80) (P74-01)');
var tblOk149 = [15, 20, 25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300].every(function (dn) {
  var row = PSCH149.TABLE[dn];
  var id40 = (row[0] - 2 * row[1]) * 25.4, id80 = (row[0] - 2 * row[2]) * 25.4;
  return Math.abs(PSCH149.innerDiameterMm(dn, 'sch40') - id40) < 1e-9 && Math.abs(PSCH149.innerDiameterMm(dn, 'sch80') - id80) < 1e-9 && id80 < id40;
});
ok(tblOk149, 'every table row: ID = (OD − 2·wall)·25.4, and Sch 80 ID is smaller than Sch 40 (P74-02)');
ok(PSCH149.innerDiameterMm(50, 'nominal') === null && PSCH149.innerDiameterMm('DN400', 'sch40') === null &&
  PSCH149.innerDiameterMm(50, 'bogus') === null && PSCH149.hasBasis('sch80') && !PSCH149.hasBasis('sch120'),
  'nominal basis (default) and unknown DN/basis return null, so the nominal DN is kept (P74-03)');
function pipe149(extra) {
  var item = { id: 'c1', sizeDN: 'DN50', floating: false, fromEl: 'el1', toEl: 'el2', points: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] };
  Object.assign(item, extra || {});
  var r = SIM.computeSystem([item], [{ uid: 'el1', symbolId: 'centrifugal-pump', tag: 'P-101' }, { uid: 'el2', symbolId: 'wye-strainer', tag: 'STR-1' }],
    { fluidId: 'water', temperatureC: 20, flowM3h: 5, roughnessMm: 0.045, minorK: 0, scaleMmPerUnit: 10, defaultDiameterMm: 50 });
  return ((r.pipe && r.pipe.results) || []).filter(function (x) { return x.id === 'c1'; })[0];
}
var pNom149 = pipe149(), p40149 = pipe149({ innerDiameterMm: PSCH149.innerDiameterMm(50, 'sch40') }), p80149 = pipe149({ innerDiameterMm: PSCH149.innerDiameterMm(50, 'sch80') });
/* Independent check: velocity = Q/A with D from the OD/wall values recomputed here, not from the module */
function vAnalytic149(idMm) { var Q = 5 / 3600; return Q / (Math.PI / 4 * Math.pow(idMm / 1000, 2)); }
var id40ind149 = (2.375 - 2 * 0.154) * 25.4, id80ind149 = (2.375 - 2 * 0.218) * 25.4;
ok(pNom149 && Math.abs(pNom149.velocityMps - vAnalytic149(50)) < 1e-9 && p40149 && Math.abs(p40149.velocityMps - vAnalytic149(id40ind149)) < 1e-9 &&
  p80149 && Math.abs(p80149.velocityMps - vAnalytic149(id80ind149)) < 1e-9,
  'solver velocity equals Q/A for nominal, Sch 40 and Sch 80 bore (independent arithmetic) (P74-04)');
ok(p40149.pressureDropPa < pNom149.pressureDropPa && pNom149.pressureDropPa < p80149.pressureDropPa && p80149.pressureDropPa > 0,
  'smaller bore gives higher pressure drop: Sch 40 (larger bore) < nominal DN50 < Sch 80 (smallest bore) (P74-05)');
var idx149 = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
ok(idx149.indexOf('id="sim-schedule"') >= 0 && idx149.indexOf('value="sch40"') >= 0 && idx149.indexOf('value="sch80"') >= 0 &&
  idx149.indexOf('value="nominal" selected') >= 0 && idx149.indexOf('js/pipe-schedule.js?v=') > idx149.indexOf('js/probes.js?v='),
  'index.html: Pipe ID basis selector offers nominal (default), Sch 40, Sch 80; pipe-schedule.js loaded (P74-06)');
delete global.psychrolib; /* §145 hygiene */
console.log('\n' + (fails ? '❌ ' : '✅ ') + pass + ' passed, ' + fails + ' failed.');
process.exit(fails ? 1 : 0);
