/* Headless logic tests for the P&ID data/routing layer (no DOM needed).
 * Run with: node tests/test-logic.js
 */
'use strict';
var SYM = require('../js/symbols.js');
var importedSymbols = require('../js/legacy-symbols.js');
var equinorSymbols = require('../js/equinor-symbols.js');
var iso10628Symbols = require('../js/iso10628-symbols.js');
var RT = require('../js/routing.js');
var SAMPLE = require('../js/sample.js');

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

/* 2. sample loads and all ports resolve */
var data = SAMPLE.sampleData();
ok(data.elements.length >= 12, 'sample has elements');
ok(data.connections.length >= 10, 'sample has connections');

// give elements the w/h the editor would, so portWorld works
data.elements.forEach(function (e) { var s = SYM.byId(e.symbolId); e.w = s.w; e.h = s.h; });
var byUid = {};
data.elements.forEach(function (e) { byUid[e.uid] = e; });

data.connections.forEach(function (c) {
  var a = byUid[c.fromEl], b = byUid[c.toEl];
  ok(!!a, 'conn ' + c.fromEl + '->' + c.toEl + ' references existing fromEl');
  ok(!!b, 'conn ' + c.fromEl + '->' + c.toEl + ' references existing toEl');
  if (!a || !b) return;
  var pa = SYM.byId(a.symbolId).ports.filter(function (p) { return p.id === c.fromPort; })[0];
  var pb = SYM.byId(b.symbolId).ports.filter(function (p) { return p.id === c.toPort; })[0];
  ok(!!pa, 'port ' + c.fromPort + ' exists on ' + a.symbolId);
  ok(!!pb, 'port ' + c.toPort + ' exists on ' + b.symbolId);
  if (!pa || !pb) return;
  var wa = RT.portWorld(a, pa), wb = RT.portWorld(b, pb);
  var pts = RT.routePoints(wa, wb, wa.dir, wb.dir);
  var path = RT.pointsToPath(pts);
  ok(pts.length >= 2 && path.indexOf('M') === 0, 'route for ' + a.symbolId + '.' + c.fromPort + ' -> ' + b.symbolId + '.' + c.toPort + ' produces a path');
});

/* 3. rotation of a port direction/east-outlet */
var r = RT.rotateDir('E', 90);
ok(r === 'S', 'rotateDir E by 90 -> S (got ' + r + ')');
var pt = RT.rotatePoint(0, 40, 80, 80, 90);
ok(Math.round(pt.x) === 40 && Math.round(pt.y) === 0, 'rotatePoint (0,40)@90 in 80x80 -> (40,0) (got ' + pt.x + ',' + pt.y + ')');
var floatingRoute = RT.routePoints({ x: 0, y: 0 }, { x: 100, y: 50 }, 'E', 'W');
ok(floatingRoute.length >= 3 && floatingRoute[floatingRoute.length - 1].x === 100 && floatingRoute[floatingRoute.length - 1].y === 50,
  'route from a port to a floating endpoint reaches the free endpoint');

console.log('\n' + (fails ? '❌ ' : '✅ ') + pass + ' passed, ' + fails + ' failed.');
process.exit(fails ? 1 : 0);
