/* Sample P&ID — a small feed / pump / control loop to prove the editor works.
 * Loaded via "Load sample" in the toolbar. Coordinates are world (sheet) px.
 */
(function (global) {
  'use strict';

  function sampleData() {
    var els = [], conns = [], n = 0;
    function add(symbolId, x, y, tag, label, rotation) {
      var uid = 'el' + (++n);
      els.push({ uid: uid, symbolId: symbolId, x: x, y: y, rotation: rotation || 0, tag: tag || '', label: label || '' });
      return uid;
    }
    function conn(a, pa, b, pb) { conns.push({ fromEl: a, fromPort: pa, toEl: b, toPort: pb }); }

    var tank   = add('vertical-tank', 60, 140, 'T-101', 'Feed Tank');
    var strainer = add('wye-strainer', 180, 200, 'Y-101', 'Feed Strainer');
    var pump   = add('centrifugal-pump', 300, 200, 'P-101', 'Feed Pump');
    var motor  = add('motor', 320, 300, 'M-101', 'Motor');
    var valve  = add('control-valve', 500, 200, 'FCV-101', 'Flow Control');
    var hx     = add('heat-exchanger', 660, 210, 'E-101', 'Heater');
    var chiller = add('chiller', 660, 330, 'U-101', 'Chiller');
    var sep    = add('separator', 860, 140, 'V-101', 'Separator');
    var ft     = add('flow-meter', 420, 200, 'FT-101', 'Flow');
    var fic    = add('controller', 420, 80, 'FIC-101', 'Flow Controller');
    var lt     = add('level-transmitter', 60, 40, 'LT-101', 'Level');
    var lic    = add('controller', 200, 40, 'LIC-101', 'Level Controller');
    var psv    = add('relief-valve', 880, 320, 'PSV-101', 'Relief');
    var note   = add('note', 620, 420, '', 'NOTE: Design pressure 10 barg');
    var title  = add('title-block', 60, 480, '', 'P&ID-001  Feed & Separation');

    conn(tank, 'out', strainer, 'in');
    conn(strainer, 'out', pump, 'suction');
    conn(pump, 'discharge', ft, 'in');
    conn(ft, 'out', valve, 'in');
    conn(valve, 'out', hx, 'in');
    conn(hx, 'out', sep, 'in');
    conn(sep, 'liquid-out', psv, 'in');
    conn(ft, 'signal', fic, 'in');
    conn(fic, 'out', valve, 'signal');
    conn(tank, 'top', lt, 'process');
    conn(lt, 'signal', lic, 'in');
    conn(lic, 'out', valve, 'signal');
    conn(motor, 'shaft', pump, 'drain');
    // cooling loop: chiller supplies the exchanger utility side
    conn(chiller, 'out', hx, 'utility-in');
    conn(hx, 'utility-out', chiller, 'in');

    return { app: 'P-ID-Simplfied', version: 1, elements: els, connections: conns };
  }

  global.PID_SAMPLE = { sampleData: sampleData };
  if (typeof module !== 'undefined' && module.exports) module.exports = { sampleData: sampleData };
})(typeof window !== 'undefined' ? window : globalThis);
