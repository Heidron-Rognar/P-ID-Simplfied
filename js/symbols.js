/* P&ID Symbols — standards-based symbol library.
 *
 * Geometry follows the international process-diagram conventions:
 *   - Equipment ........ ISO 10628-2 (graphical symbols for process plants)
 *   - Valves / dampers . ISO 14617-8 (and compatible with ANSI/ISA-5.1 bodies)
 *   - Instruments ...... IEC 62424 + ANSI/ISA-5.1 bubble notation
 *   - Piping elements .. ISO 14617-2 / ISO 10628-2
 * Every symbol carries a `standard` field so the palette can filter by code,
 * and so a drawing can record which standard each element was drawn to.
 *
 * Each symbol: { id, name, category, tagPrefix, standard, desc, w, h, ports[], svg }
 * Coordinates are local to the symbol box (0,0 = top-left, w/h = size).
 * Ports: { id, x, y, dir } where dir is N/E/S/W (outward normal).
 * `svg` is inner SVG markup (stroke-based, fill white/none) so it can be
 * reused in palette previews, the canvas, and exported SVG/PNG.
 */
(function (global) {
  'use strict';

  var S = 'stroke="#111" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"';
  var F = 'stroke="#111" stroke-width="2" fill="#fff" stroke-linecap="round" stroke-linejoin="round"';
  var TXT = 'font-family="sans-serif" fill="#111" text-anchor="middle"';

  /* shared valve "bowtie" body (two triangles meeting at the centre) */
  function bowtie() {
    return '<path d="M10 26 L40 40 L10 54 Z" ' + F + '/><path d="M70 26 L40 40 L70 54 Z" ' + F + '/>' +
           '<line x1="0" y1="40" x2="10" y2="40" ' + S + '/><line x1="70" y1="40" x2="80" y2="40" ' + S + '/>';
  }

  var SYMBOLS = [
    /* ---------------- VALVES (ISO 14617-8 / ANSI-ISA-5.1) ---------------- */
    {
      id: 'gate-valve', name: 'Gate Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'On/off isolation. Plain bowtie with the ISO gate bar through the centre.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: bowtie() + '<line x1="40" y1="30" x2="40" y2="50" ' + S + '/>'
    },
    {
      id: 'globe-valve', name: 'Globe Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Throttling valve — bowtie with a centre dot (the plug/seat).',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: bowtie() + '<circle cx="40" cy="40" r="4" fill="#111"/>'
    },
    {
      id: 'ball-valve', name: 'Ball Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Quarter-turn isolation — bowtie with an open circle (the ball).',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: bowtie() + '<circle cx="40" cy="40" r="5" ' + F + '/>'
    },
    {
      id: 'plug-valve', name: 'Plug Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Quarter-turn plug valve — solid (filled) bowtie per ISO 14617-8.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: '<path d="M10 26 L40 40 L10 54 Z" fill="#111"/><path d="M70 26 L40 40 L70 54 Z" fill="#111"/>' +
           '<line x1="0" y1="40" x2="10" y2="40" ' + S + '/><line x1="70" y1="40" x2="80" y2="40" ' + S + '/>'
    },
    {
      id: 'butterfly-valve', name: 'Butterfly Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Bowtie with the rotating disc line through the centre.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: bowtie() + '<line x1="40" y1="18" x2="40" y2="62" ' + S + '/><circle cx="40" cy="40" r="4" ' + F + '/>'
    },
    {
      id: 'check-valve', name: 'Check Valve', category: 'Valves', tagPrefix: 'NRV', w: 80, h: 80,
      standard: 'ISO 14617-8',
      desc: 'Non-return — one side filled with a directional flap; flow left to right only.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<path d="M12 26 L40 40 L12 54 Z" fill="#111"/>' +
           '<line x1="52" y1="26" x2="52" y2="54" ' + S + '/>' +
           '<path d="M40 33 L50 40 L40 47 Z" fill="#111"/>'
    },
    {
      id: 'control-valve', name: 'Control Valve', category: 'Valves', tagPrefix: 'CV', w: 80, h: 80,
      standard: 'ANSI-ISA-5.1 / IEC 62424',
      desc: 'Modulating globe body with diaphragm actuator and signal port (fail FC/FO/FL).',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'signal', x: 40, y: 4, dir: 'N' }],
      svg: bowtie() + '<circle cx="40" cy="40" r="4" fill="#111"/>' +
           '<line x1="40" y1="4" x2="40" y2="12" ' + S + '/>' +
           '<path d="M28 24 A12 12 0 0 1 52 24 Z" ' + F + '/>' +
           '<line x1="40" y1="24" x2="40" y2="40" ' + S + '/>'
    },
    {
      id: 'motor-valve', name: 'Motor-Operated Valve', category: 'Valves', tagPrefix: 'MOV', w: 80, h: 80,
      standard: 'ANSI-ISA-5.1 / IEC 62424',
      desc: 'Gate valve with electric motor actuator (M) on top.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'power', x: 40, y: 4, dir: 'N' }],
      svg: bowtie() + '<line x1="40" y1="30" x2="40" y2="50" ' + S + '/>' +
           '<line x1="40" y1="4" x2="40" y2="8" ' + S + '/>' +
           '<rect x="28" y="8" width="24" height="18" ' + F + '/>' +
           '<text x="40" y="22" font-size="13" ' + TXT + '>M</text>'
    },
    {
      id: 'relief-valve', name: 'Relief / Safety Valve', category: 'Valves', tagPrefix: 'PSV', w: 80, h: 80,
      standard: 'ISO 10628-2 / ANSI-ISA-5.1',
      desc: 'Pressure relief — inlet at bottom, spring-loaded discharge at top.',
      ports: [{ id: 'in', x: 40, y: 80, dir: 'S' }, { id: 'out', x: 40, y: 0, dir: 'N' }],
      svg: '<line x1="40" y1="80" x2="40" y2="58" ' + S + '/>' +
           '<path d="M28 50 L40 40 L52 50 Z" ' + F + '/>' +
           '<polyline points="32,40 48,34 32,28 48,22 40,12" ' + S + '/>' +
           '<path d="M40 12 L36 20 L44 20 Z" ' + F + '/>' +
           '<line x1="40" y1="12" x2="40" y2="0" ' + S + '/>'
    },
    {
      id: 'solenoid-valve', name: 'Solenoid Valve', category: 'Valves', tagPrefix: 'SV', w: 80, h: 80,
      standard: 'ANSI-ISA-5.1 / IEC 62424',
      desc: 'Electrically actuated on/off valve with solenoid coil on top.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'power', x: 40, y: 4, dir: 'N' }],
      svg: bowtie() + '<line x1="40" y1="4" x2="40" y2="8" ' + S + '/>' +
           '<rect x="30" y="8" width="20" height="16" ' + F + '/>' +
           '<line x1="32" y1="8" x2="48" y2="24" ' + S + '/><line x1="40" y1="8" x2="48" y2="16" ' + S + '/>'
    },
    {
      id: 'diaphragm-valve', name: 'Diaphragm Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8',
      desc: 'Bowtie body with a diaphragm dome actuator above.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: bowtie() + '<path d="M28 22 A12 12 0 0 1 52 22 Z" ' + F + '/>' + '<line x1="40" y1="22" x2="40" y2="40" ' + S + '/>'
    },
    {
      id: 'three-way-valve', name: '3-Way Valve', category: 'Valves', tagPrefix: 'XV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Bowtie body with a third (branch) port for mixing or diverting.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'branch', x: 40, y: 0, dir: 'N' }],
      svg: bowtie() + '<line x1="40" y1="40" x2="40" y2="14" ' + S + '/>' +
           '<circle cx="40" cy="20" r="6" ' + F + '/>' + '<line x1="40" y1="14" x2="40" y2="0" ' + S + '/>'
    },

    {
      id: 'swing-check-valve', name: 'Swing Check Valve', category: 'Valves', tagPrefix: 'NRV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Swing-type non-return valve — hinged disc on a pivot, flow left to right.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<circle cx="40" cy="40" r="18" ' + F + '/>' +
           '<line x1="40" y1="22" x2="56" y2="46" ' + S + '/>' +
           '<circle cx="40" cy="22" r="2.5" fill="#111"/>' +
           '<path d="M32 33 L46 40 L32 47 Z" fill="#111"/>'
    },
    {
      id: 'dual-plate-check-valve', name: 'Dual-Plate Check Valve', category: 'Valves', tagPrefix: 'NRV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Double-door (dual-plate) non-return valve — two plates meeting at centre.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<circle cx="40" cy="40" r="18" ' + F + '/>' +
           '<path d="M40 40 L24 30 M40 40 L56 30 M40 40 L24 50 M40 40 L56 50" ' + S + '/>'
    },
    {
      id: 'lift-check-valve', name: 'Lift Check Valve', category: 'Valves', tagPrefix: 'NRV', w: 80, h: 80,
      standard: 'ISO 14617-8 / ANSI-ISA-5.1',
      desc: 'Lift-type non-return valve — vertical poppet guided in the body.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<circle cx="40" cy="40" r="18" ' + F + '/>' +
           '<line x1="40" y1="22" x2="40" y2="58" ' + S + '/>' +
           '<line x1="30" y1="28" x2="50" y2="28" ' + S + '/>'
    },

    /* ---------------- EQUIPMENT (ISO 10628-2) ---------------- */
    {
      id: 'centrifugal-pump', name: 'Centrifugal Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Circle with impeller chevron; ISO pump convention (flow toward discharge).',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="30" ' + F + '/>' +
           '<path d="M40 24 L52 44 L28 44 Z" fill="#111"/>' +
           '<line x1="0" y1="40" x2="10" y2="40" ' + S + '/><line x1="40" y1="10" x2="40" y2="0" ' + S + '/><line x1="40" y1="70" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'pd-pump', name: 'Positive-Displacement Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Pump circle with gear marks (PD type). Driver shown separately.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<circle cx="32" cy="40" r="9" ' + S + '/><circle cx="48" cy="40" r="9" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'compressor', name: 'Centrifugal Compressor', category: 'Equipment', tagPrefix: 'K', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Pump-style circle with converging impeller lines; discharge up.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="30" ' + F + '/>' +
           '<path d="M14 40 L40 22 L66 40" ' + S + '/>' +
           '<line x1="0" y1="40" x2="10" y2="40" ' + S + '/><line x1="40" y1="10" x2="40" y2="0" ' + S + '/><line x1="40" y1="70" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'heat-exchanger', name: 'Shell & Tube Heat Exchanger', category: 'Equipment', tagPrefix: 'E', w: 100, h: 60,
      standard: 'ISO 10628-2',
      desc: 'Shell with tube sheets and tube passes; utility nozzles top/bottom.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }, { id: 'utility-in', x: 30, y: 0, dir: 'N' }, { id: 'utility-out', x: 70, y: 60, dir: 'S' }],
      svg: '<rect x="8" y="12" width="84" height="36" rx="6" ' + F + '/>' +
           '<line x1="22" y1="12" x2="22" y2="48" ' + S + '/><line x1="78" y1="12" x2="78" y2="48" ' + S + '/>' +
           '<line x1="22" y1="24" x2="78" y2="24" ' + S + '/><line x1="22" y1="36" x2="78" y2="36" ' + S + '/>' +
           '<line x1="0" y1="30" x2="8" y2="30" ' + S + '/><line x1="92" y1="30" x2="100" y2="30" ' + S + '/>' +
           '<line x1="30" y1="12" x2="30" y2="0" ' + S + '/><line x1="70" y1="48" x2="70" y2="60" ' + S + '/>'
    },
    {
      id: 'plate-heat-exchanger', name: 'Plate Heat Exchanger', category: 'Equipment', tagPrefix: 'E', w: 100, h: 60,
      standard: 'ISO 10628-2',
      desc: 'Frame divided into plates with crossed (plate-stack) marks.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }, { id: 'utility-in', x: 30, y: 0, dir: 'N' }, { id: 'utility-out', x: 70, y: 60, dir: 'S' }],
      svg: '<rect x="8" y="12" width="84" height="36" ' + F + '/>' +
           '<line x1="28" y1="12" x2="28" y2="48" ' + S + '/><line x1="40" y1="12" x2="40" y2="48" ' + S + '/>' +
           '<line x1="52" y1="12" x2="52" y2="48" ' + S + '/><line x1="64" y1="12" x2="64" y2="48" ' + S + '/>' +
           '<line x1="76" y1="12" x2="76" y2="48" ' + S + '/>' +
           '<line x1="0" y1="30" x2="8" y2="30" ' + S + '/><line x1="92" y1="30" x2="100" y2="30" ' + S + '/>' +
           '<line x1="30" y1="12" x2="30" y2="0" ' + S + '/><line x1="70" y1="48" x2="70" y2="60" ' + S + '/>'
    },
    {
      id: 'air-cooler', name: 'Air Cooler', category: 'Equipment', tagPrefix: 'E', w: 100, h: 70,
      standard: 'ISO 10628-2',
      desc: 'Finned-tube bundle with a fan (forced-draught) above.',
      ports: [{ id: 'in', x: 0, y: 39, dir: 'W' }, { id: 'out', x: 100, y: 39, dir: 'E' }],
      svg: '<rect x="8" y="24" width="84" height="30" ' + F + '/>' +
           '<line x1="20" y1="24" x2="20" y2="54" ' + S + '/><line x1="32" y1="24" x2="32" y2="54" ' + S + '/>' +
           '<line x1="44" y1="24" x2="44" y2="54" ' + S + '/><line x1="56" y1="24" x2="56" y2="54" ' + S + '/>' +
           '<line x1="68" y1="24" x2="68" y2="54" ' + S + '/><line x1="80" y1="24" x2="80" y2="54" ' + S + '/>' +
           '<circle cx="50" cy="14" r="10" ' + F + '/><line x1="50" y1="4" x2="50" y2="24" ' + S + '/>' +
           '<line x1="0" y1="39" x2="8" y2="39" ' + S + '/><line x1="92" y1="39" x2="100" y2="39" ' + S + '/>'
    },
    {
      id: 'fired-heater', name: 'Fired Heater / Furnace', category: 'Equipment', tagPrefix: 'H', w: 100, h: 70,
      standard: 'ISO 10628-2',
      desc: 'Combustion box with flame and burner nozzle.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 100, y: 40, dir: 'E' }],
      svg: '<rect x="8" y="18" width="84" height="44" ' + F + '/>' +
           '<path d="M50 52 C44 44 54 42 50 34 C58 40 56 52 50 52 Z" fill="#111"/>' +
           '<line x1="0" y1="40" x2="8" y2="40" ' + S + '/><line x1="92" y1="40" x2="100" y2="40" ' + S + '/>'
    },
    {
      id: 'vertical-tank', name: 'Vertical Vessel / Tank', category: 'Equipment', tagPrefix: 'T', w: 80, h: 100,
      standard: 'ISO 10628-2',
      desc: 'Vertical cylinder with elliptical heads (pressure vessel / column).',
      ports: [{ id: 'in', x: 0, y: 60, dir: 'W' }, { id: 'out', x: 80, y: 60, dir: 'E' }, { id: 'top', x: 40, y: 0, dir: 'N' }, { id: 'bottom', x: 40, y: 100, dir: 'S' }],
      svg: '<path d="M14 30 Q14 12 40 12 Q66 12 66 30 L66 70 Q66 88 40 88 Q14 88 14 70 Z" ' + F + '/>' +
           '<line x1="0" y1="60" x2="14" y2="60" ' + S + '/><line x1="66" y1="60" x2="80" y2="60" ' + S + '/>' +
           '<line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="88" x2="40" y2="100" ' + S + '/>'
    },
    {
      id: 'horizontal-tank', name: 'Horizontal Tank', category: 'Equipment', tagPrefix: 'T', w: 100, h: 60,
      standard: 'ISO 10628-2',
      desc: 'Horizontal cylinder with elliptical heads (storage / drum).',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }, { id: 'top', x: 50, y: 0, dir: 'N' }, { id: 'bottom', x: 50, y: 60, dir: 'S' }],
      svg: '<path d="M30 10 Q10 10 10 30 Q10 50 30 50 L70 50 Q90 50 90 30 Q90 10 70 10 Z" ' + F + '/>' +
           '<line x1="0" y1="30" x2="10" y2="30" ' + S + '/><line x1="90" y1="30" x2="100" y2="30" ' + S + '/>' +
           '<line x1="50" y1="10" x2="50" y2="0" ' + S + '/><line x1="50" y1="50" x2="50" y2="60" ' + S + '/>'
    },
    {
      id: 'separator', name: 'Separator (Knock-out Drum)', category: 'Equipment', tagPrefix: 'V', w: 80, h: 100,
      standard: 'ISO 10628-2',
      desc: 'Vessel with demister pad (top) and liquid level (bottom).',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'gas-out', x: 40, y: 0, dir: 'N' }, { id: 'liquid-out', x: 40, y: 100, dir: 'S' }],
      svg: '<path d="M14 30 Q14 12 40 12 Q66 12 66 30 L66 70 Q66 88 40 88 Q14 88 14 70 Z" ' + F + '/>' +
           '<polyline points="20,28 30,22 40,28 50,22 60,28" ' + S + '/>' +
           '<line x1="14" y1="66" x2="66" y2="66" ' + S + '/>' +
           '<line x1="0" y1="30" x2="14" y2="30" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/>' +
           '<line x1="40" y1="88" x2="40" y2="100" ' + S + '/>'
    },
    {
      id: 'filter', name: 'Filter / Strainer', category: 'Equipment', tagPrefix: 'Y', w: 80, h: 60,
      standard: 'ISO 10628-2',
      desc: 'Basket/strainer shown as a circle with a diagonal screen line.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 80, y: 30, dir: 'E' }],
      svg: '<line x1="0" y1="30" x2="40" y2="30" ' + S + '/><line x1="40" y1="30" x2="80" y2="30" ' + S + '/>' +
           '<circle cx="56" cy="30" r="16" ' + F + '/>' + '<line x1="44" y1="18" x2="68" y2="42" ' + S + '/>'
    },
    {
      id: 'mixer', name: 'Mixer / Agitator', category: 'Equipment', tagPrefix: 'A', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Agitator: vessel circle with drive shaft and impeller.',
      ports: [{ id: 'shaft', x: 40, y: 0, dir: 'N' }],
      svg: '<circle cx="40" cy="46" r="26" ' + F + '/>' +
           '<line x1="40" y1="6" x2="40" y2="46" ' + S + '/>' +
           '<path d="M40 46 L52 58 L28 58 Z" fill="#111"/>'
    },
    {
      id: 'reactor', name: 'Reactor (CSTR)', category: 'Equipment', tagPrefix: 'R', w: 80, h: 100,
      standard: 'ISO 10628-2',
      desc: 'Jacketed vessel with agitator and top/bottom nozzles.',
      ports: [{ id: 'in', x: 0, y: 50, dir: 'W' }, { id: 'out', x: 80, y: 50, dir: 'E' }, { id: 'top', x: 40, y: 0, dir: 'N' }, { id: 'bottom', x: 40, y: 100, dir: 'S' }],
      svg: '<path d="M14 30 Q14 12 40 12 Q66 12 66 30 L66 70 Q66 88 40 88 Q14 88 14 70 Z" ' + F + '/>' +
           '<path d="M8 26 Q8 8 40 8 Q72 8 72 26 L72 74 Q72 92 40 92 Q8 92 8 74 Z" ' + S + '/>' +
           '<line x1="40" y1="8" x2="40" y2="46" ' + S + '/>' +
           '<path d="M40 46 L52 58 L28 58 Z" fill="#111"/>' +
           '<line x1="0" y1="50" x2="14" y2="50" ' + S + '/><line x1="66" y1="50" x2="80" y2="50" ' + S + '/>' +
           '<line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="88" x2="40" y2="100" ' + S + '/>'
    },
    {
      id: 'motor', name: 'Electric Motor', category: 'Equipment', tagPrefix: 'M', w: 70, h: 70,
      standard: 'ISO 10628-2',
      desc: 'Driver circle with M; shaft couples to the driven machine.',
      ports: [{ id: 'power', x: 35, y: 0, dir: 'N' }, { id: 'shaft', x: 70, y: 35, dir: 'E' }],
      svg: '<circle cx="35" cy="35" r="28" ' + F + '/>' +
           '<text x="35" y="43" font-size="22" font-weight="bold" ' + TXT + '>M</text>' +
           '<line x1="35" y1="0" x2="35" y2="7" ' + S + '/><line x1="63" y1="35" x2="70" y2="35" ' + S + '/>'
    },
    {
      id: 'turbine', name: 'Turbine', category: 'Equipment', tagPrefix: 'T', w: 70, h: 70,
      standard: 'ISO 10628-2',
      desc: 'Driver circle with turbine-blade marks; shaft to the driven machine.',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }, { id: 'shaft', x: 35, y: 0, dir: 'N' }],
      svg: '<circle cx="35" cy="35" r="28" ' + F + '/>' +
           '<path d="M35 35 L52 22 M35 35 L52 48 M35 35 L18 22 M35 35 L18 48" ' + S + '/>' +
           '<line x1="0" y1="35" x2="7" y2="35" ' + S + '/><line x1="63" y1="35" x2="70" y2="35" ' + S + '/>' +
           '<line x1="35" y1="0" x2="35" y2="7" ' + S + '/>'
    },
    {
      id: 'distillation-column', name: 'Distillation Column', category: 'Equipment', tagPrefix: 'C', w: 80, h: 140,
      standard: 'ISO 10628-2',
      desc: 'Tall vessel with tray internals, feed and top/bottom product nozzles.',
      ports: [{ id: 'feed', x: 0, y: 60, dir: 'W' }, { id: 'top', x: 40, y: 0, dir: 'N' }, { id: 'bottom', x: 40, y: 140, dir: 'S' }, { id: 'reflux', x: 80, y: 30, dir: 'E' }],
      svg: '<path d="M14 30 Q14 12 40 12 Q66 12 66 30 L66 110 Q66 128 40 128 Q14 128 14 110 Z" ' + F + '/>' +
           '<line x1="14" y1="50" x2="66" y2="50" ' + S + '/><line x1="14" y1="70" x2="66" y2="70" ' + S + '/>' +
           '<line x1="14" y1="90" x2="66" y2="90" ' + S + '/><line x1="14" y1="110" x2="66" y2="110" ' + S + '/>' +
           '<line x1="0" y1="60" x2="14" y2="60" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/>' +
           '<line x1="40" y1="128" x2="40" y2="140" ' + S + '/><line x1="66" y1="30" x2="80" y2="30" ' + S + '/>'
    },

    {
      id: 'gear-pump', name: 'Gear Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Positive-displacement gear pump — two meshing gears in the pump circle.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<circle cx="31" cy="40" r="9" ' + S + '/>' + '<circle cx="49" cy="40" r="9" ' + S + '/>' +
           '<path d="M31 31 l3 3 M31 49 l3 -3 M49 31 l3 3 M49 49 l3 -3 M22 40 h-3 M60 40 h3" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'screw-pump', name: 'Screw Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Positive-displacement screw pump — two intermeshing screw rotors.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<path d="M28 26 q10 14 0 28 q-10 14 0 28" ' + S + '/>' +
           '<path d="M52 26 q-10 14 0 28 q10 14 0 28" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'diaphragm-pump', name: 'Diaphragm Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Positive-displacement diaphragm pump — flexing membrane with check valves.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<path d="M40 18 q8 11 0 22 q-8 11 0 22" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'vacuum-pump', name: 'Vacuum Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Vacuum pump — pump circle with a vacuum (suction) indicator.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<path d="M34 30 q12 10 0 20 q12 10 0 20" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'reciprocating-pump', name: 'Reciprocating Pump', category: 'Equipment', tagPrefix: 'P', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Reciprocating (piston) PD pump — piston cylinder with drive rod.',
      ports: [{ id: 'suction', x: 0, y: 40, dir: 'W' }, { id: 'discharge', x: 40, y: 0, dir: 'N' }, { id: 'drain', x: 40, y: 80, dir: 'S' }],
      svg: '<circle cx="40" cy="40" r="28" ' + F + '/>' +
           '<rect x="34" y="18" width="12" height="22" ' + F + '/>' +
           '<line x1="40" y1="18" x2="40" y2="6" ' + S + '/>' +
           '<line x1="0" y1="40" x2="12" y2="40" ' + S + '/><line x1="40" y1="12" x2="40" y2="0" ' + S + '/><line x1="40" y1="68" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'chiller', name: 'Chiller / Refrigeration Unit', category: 'Equipment', tagPrefix: 'U', w: 100, h: 60,
      standard: 'ISO 10628-2',
      desc: 'Chiller — process side with refrigerant supply/return nozzles (snowflake mark).',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }, { id: 'refrig-in', x: 30, y: 0, dir: 'N' }, { id: 'refrig-out', x: 70, y: 60, dir: 'S' }],
      svg: '<rect x="8" y="12" width="84" height="36" rx="6" ' + F + '/>' +
           '<path d="M50 16 L50 44 M28 30 L72 30 M35 18 L65 42 M65 18 L35 42" ' + S + '/>' +
           '<line x1="0" y1="30" x2="8" y2="30" ' + S + '/><line x1="92" y1="30" x2="100" y2="30" ' + S + '/>' +
           '<line x1="30" y1="12" x2="30" y2="0" ' + S + '/><line x1="70" y1="48" x2="70" y2="60" ' + S + '/>'
    },
    {
      id: 'fan-coil-unit', name: 'Fan Coil Unit (FCU)', category: 'Equipment', tagPrefix: 'FCU', w: 100, h: 60,
      standard: 'Project symbol (HVAC terminal equipment)',
      desc: 'Fan coil unit — coil with fan; hydronic in/out (water side), air discharged at top.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }],
      svg: '<rect x="8" y="14" width="84" height="38" rx="4" ' + F + '/>' +
           '<circle cx="50" cy="27" r="9" ' + F + '/><path d="M50 20 L50 34 M43 27 L57 27 M45 22 L55 32 M55 22 L45 32" ' + S + '/>' +
           '<polyline points="20,46 30,38 40,46 50,38 60,46 70,38 80,46" ' + S + '/>' +
           '<line x1="0" y1="30" x2="8" y2="30" ' + S + '/><line x1="92" y1="30" x2="100" y2="30" ' + S + '/>'
    },
    {
      id: 'air-handling-unit', name: 'Air Handling Unit (AHU)', category: 'Equipment', tagPrefix: 'AHU', w: 120, h: 70,
      standard: 'Project symbol (HVAC terminal equipment)',
      desc: 'Air handling unit — filter section, coil, and fan in one casing; hydronic coil in/out and air outlet on top.',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 120, y: 35, dir: 'E' }, { id: 'air-out', x: 60, y: 0, dir: 'N' }],
      svg: '<rect x="6" y="12" width="108" height="46" rx="4" ' + F + '/>' +
           '<line x1="30" y1="12" x2="30" y2="58" ' + S + '/><line x1="42" y1="12" x2="42" y2="58" ' + S + '/>' +
           '<polyline points="52,56 60,22 68,56 76,22 84,56" ' + S + '/>' +
           '<circle cx="100" cy="35" r="11" ' + F + '/><path d="M100 26 L100 44 M92 35 L108 35" ' + S + '/>' +
           '<line x1="0" y1="35" x2="6" y2="35" ' + S + '/><line x1="114" y1="35" x2="120" y2="35" ' + S + '/>' +
           '<line x1="60" y1="12" x2="60" y2="0" ' + S + '/>'
    },
    {
      id: 'air-conditioning-unit', name: 'Air Conditioning Unit (ACU)', category: 'Equipment', tagPrefix: 'ACU', w: 100, h: 60,
      standard: 'Project symbol (HVAC terminal equipment)',
      desc: 'Packaged air-conditioning unit — casing with fan and coil face; in/out connections and power port on top.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 100, y: 30, dir: 'E' }, { id: 'power', x: 50, y: 0, dir: 'N' }],
      svg: '<rect x="8" y="12" width="84" height="38" rx="4" ' + F + '/>' +
           '<circle cx="38" cy="31" r="13" ' + F + '/><path d="M38 21 L38 41 M28 31 L48 31 M31 24 L45 38 M45 24 L31 38" ' + S + '/>' +
           '<line x1="62" y1="18" x2="62" y2="44" ' + S + '/><line x1="72" y1="18" x2="72" y2="44" ' + S + '/><line x1="82" y1="18" x2="82" y2="44" ' + S + '/>' +
           '<line x1="0" y1="30" x2="8" y2="30" ' + S + '/><line x1="92" y1="30" x2="100" y2="30" ' + S + '/>' +
           '<line x1="50" y1="12" x2="50" y2="0" ' + S + '/>'
    },
    {
      id: 'wye-strainer', name: 'Wye Strainer', category: 'Equipment', tagPrefix: 'Y', w: 80, h: 80,
      standard: 'ISO 10628-2',
      desc: 'Y-strainer — inline strainer body with a blowdown pocket (Y branch).',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'blowdown', x: 40, y: 80, dir: 'S' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<line x1="40" y1="40" x2="40" y2="70" ' + S + '/>' +
           '<path d="M30 70 L50 70 L44 84 L36 84 Z" ' + F + '/>' +
           '<line x1="32" y1="70" x2="48" y2="70" ' + S + '/>'
    },

    /* ---------------- INSTRUMENTS (IEC 62424 / ANSI-ISA-5.1) ---------------- */
    {
      id: 'transmitter', name: 'Transmitter', category: 'Instruments', tagPrefix: 'T', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Field bubble (T). Shape encodes location; letters encode the function.',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<text x="35" y="41" font-size="18" ' + TXT + '>T</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="57" y1="35" x2="70" y2="35" ' + S + '/>'
    },
    {
      id: 'controller', name: 'Controller (DCS/Panel)', category: 'Instruments', tagPrefix: 'TIC', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Bubble with a horizontal line = panel / control-room function.',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<line x1="13" y1="35" x2="57" y2="35" ' + S + '/>' +
           '<text x="35" y="41" font-size="15" ' + TXT + '>C</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="57" y1="35" x2="70" y2="35" ' + S + '/>'
    },
    {
      id: 'indicator', name: 'Indicator', category: 'Instruments', tagPrefix: 'I', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Local indicator bubble (I).',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<text x="35" y="41" font-size="18" ' + TXT + '>I</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="57" y1="35" x2="70" y2="35" ' + S + '/>'
    },
    {
      id: 'switch', name: 'Switch', category: 'Instruments', tagPrefix: 'S', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Discrete switch bubble (S).',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<text x="35" y="41" font-size="18" ' + TXT + '>S</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="57" y1="35" x2="70" y2="35" ' + S + '/>'
    },
    {
      id: 'sensor', name: 'Primary Element / Sensor', category: 'Instruments', tagPrefix: 'Z', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Measured-variable bubble with a process connection and signal out.',
      ports: [{ id: 'process', x: 0, y: 35, dir: 'W' }, { id: 'signal', x: 35, y: 0, dir: 'N' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<text x="35" y="41" font-size="18" ' + TXT + '>Z</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="35" y1="13" x2="35" y2="0" ' + S + '/>'
    },
    {
      id: 'flow-meter', name: 'Flow Meter (Orifice)', category: 'Instruments', tagPrefix: 'FT', w: 80, h: 80,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Primary orifice plates with FT bubble on the line and a signal out.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'signal', x: 40, y: 0, dir: 'N' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/>' +
           '<line x1="34" y1="20" x2="34" y2="60" ' + S + '/><line x1="46" y1="20" x2="46" y2="60" ' + S + '/>' +
           '<circle cx="40" cy="40" r="14" ' + F + '/>' +
           '<text x="40" y="45" font-size="13" ' + TXT + '>FT</text>' +
           '<line x1="40" y1="26" x2="40" y2="0" ' + S + '/>'
    },
    {
      id: 'level-transmitter', name: 'Level Transmitter', category: 'Instruments', tagPrefix: 'LT', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'LT bubble on the vessel with a signal line up.',
      ports: [{ id: 'process', x: 0, y: 35, dir: 'W' }, { id: 'signal', x: 35, y: 0, dir: 'N' }],
      svg: '<circle cx="35" cy="35" r="22" ' + F + '/>' +
           '<text x="35" y="41" font-size="13" ' + TXT + '>LT</text>' +
           '<line x1="0" y1="35" x2="13" y2="35" ' + S + '/><line x1="35" y1="13" x2="35" y2="0" ' + S + '/>'
    },
    {
      id: 'actuator', name: 'Actuator', category: 'Instruments', tagPrefix: 'Y', w: 70, h: 70,
      standard: 'IEC 62424 / ANSI-ISA-5.1',
      desc: 'Final control element actuator (signal in, stem out).',
      ports: [{ id: 'signal', x: 35, y: 0, dir: 'N' }, { id: 'stem', x: 35, y: 70, dir: 'S' }],
      svg: '<rect x="22" y="20" width="26" height="30" ' + F + '/>' +
           '<text x="35" y="41" font-size="15" ' + TXT + '>A</text>' +
           '<line x1="35" y1="0" x2="35" y2="20" ' + S + '/><line x1="35" y1="50" x2="35" y2="70" ' + S + '/>'
    },
    {
      id: 'steam-trap', name: 'Steam Trap', category: 'Instruments', tagPrefix: 'TR', w: 70, h: 70,
      standard: 'ISO 10628-2',
      desc: 'One-way trap returning condensate; blocked on the outlet side.',
      ports: [{ id: 'in', x: 0, y: 35, dir: 'W' }, { id: 'out', x: 70, y: 35, dir: 'E' }],
      svg: '<line x1="0" y1="35" x2="70" y2="35" ' + S + '/>' +
           '<path d="M22 25 L35 35 L22 45 Z" fill="#111"/>' +
           '<line x1="48" y1="25" x2="48" y2="45" ' + S + '/>'
    },

    /* ---------------- PIPING (ISO 14617-2 / ISO 10628-2) ---------------- */
    {
      id: 'elbow', name: 'Elbow', category: 'Piping', tagPrefix: '', w: 60, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: '90° pipe turn.',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 40, y: 60, dir: 'S' }],
      svg: '<path d="M0 40 L30 40 Q40 40 40 50 L40 60" ' + S + '/>'
    },
    {
      id: 'tee', name: 'Tee', category: 'Piping', tagPrefix: '', w: 80, h: 80,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Pipe branch (T-junction).',
      ports: [{ id: 'in', x: 0, y: 40, dir: 'W' }, { id: 'out', x: 80, y: 40, dir: 'E' }, { id: 'branch', x: 40, y: 80, dir: 'S' }],
      svg: '<line x1="0" y1="40" x2="80" y2="40" ' + S + '/><line x1="40" y1="40" x2="40" y2="80" ' + S + '/>'
    },
    {
      id: 'reducer', name: 'Reducer', category: 'Piping', tagPrefix: '', w: 80, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Concentric/eccentric size change (ISO uses one symbol).',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 80, y: 30, dir: 'E' }],
      svg: '<path d="M0 18 L80 26 M0 42 L80 34" ' + S + '/>'
    },
    {
      id: 'flange', name: 'Flange', category: 'Piping', tagPrefix: '', w: 80, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Flanged pipe joint (two flange marks).',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 80, y: 30, dir: 'E' }],
      svg: '<line x1="0" y1="30" x2="80" y2="30" ' + S + '/>' +
           '<line x1="38" y1="14" x2="38" y2="46" ' + S + '/><line x1="42" y1="14" x2="42" y2="46" ' + S + '/>'
    },
    {
      id: 'blind', name: 'Blind Flange', category: 'Piping', tagPrefix: '', w: 80, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Blank/blind flange isolating a line.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }],
      svg: '<line x1="0" y1="30" x2="34" y2="30" ' + S + '/>' +
           '<rect x="34" y="12" width="8" height="36" fill="#111"/>'
    },
    {
      id: 'flow-arrow', name: 'Flow Direction', category: 'Piping', tagPrefix: '', w: 80, h: 40,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Indicates process flow direction on a line.',
      ports: [{ id: 'in', x: 0, y: 20, dir: 'W' }, { id: 'out', x: 80, y: 20, dir: 'E' }],
      svg: '<line x1="0" y1="20" x2="64" y2="20" ' + S + '/>' +
           '<path d="M60 12 L74 20 L60 28 Z" fill="#111"/>'
    },
    {
      id: 'line-break', name: 'Line Break', category: 'Piping', tagPrefix: '', w: 80, h: 40,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Continuation break in a long pipe run.',
      ports: [{ id: 'in', x: 0, y: 20, dir: 'W' }, { id: 'out', x: 80, y: 20, dir: 'E' }],
      svg: '<line x1="0" y1="20" x2="28" y2="20" ' + S + '/>' +
           '<polyline points="28,12 34,28 40,12 46,28 52,12" ' + S + '/>' +
           '<line x1="52" y1="20" x2="80" y2="20" ' + S + '/>'
    },
    {
      id: 'orifice-plate', name: 'Orifice Plate', category: 'Piping', tagPrefix: '', w: 80, h: 40,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Metering orifice with bubble (pair with a flow transmitter).',
      ports: [{ id: 'in', x: 0, y: 20, dir: 'W' }, { id: 'out', x: 80, y: 20, dir: 'E' }],
      svg: '<line x1="0" y1="20" x2="80" y2="20" ' + S + '/>' +
           '<line x1="36" y1="6" x2="36" y2="34" ' + S + '/><line x1="44" y1="6" x2="44" y2="34" ' + S + '/>' +
           '<circle cx="40" cy="20" r="12" ' + F + '/>'
    },
    {
      id: 'spectacle-blind', name: 'Spectacle Blind', category: 'Piping', tagPrefix: '', w: 80, h: 40,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Spade/blind & ring (spectacle) line isolation.',
      ports: [{ id: 'in', x: 0, y: 20, dir: 'W' }, { id: 'out', x: 80, y: 20, dir: 'E' }],
      svg: '<line x1="0" y1="20" x2="80" y2="20" ' + S + '/>' +
           '<circle cx="40" cy="20" r="12" ' + F + '/>' +
           '<line x1="28" y1="20" x2="52" y2="20" ' + S + '/>'
    },

    {
      id: 'bellows', name: 'Expansion Bellows', category: 'Piping', tagPrefix: '', w: 80, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Expansion joint / bellows absorbing pipe movement.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 80, y: 30, dir: 'E' }],
      svg: '<line x1="0" y1="30" x2="26" y2="30" ' + S + '/><line x1="54" y1="30" x2="80" y2="30" ' + S + '/>' +
           '<rect x="26" y="16" width="28" height="28" ' + F + '/>' +
           '<polyline points="26,16 34,44 42,16 50,44 54,16" ' + S + '/>'
    },
    {
      id: 'coupling', name: 'Coupling / Union', category: 'Piping', tagPrefix: '', w: 80, h: 60,
      standard: 'ISO 14617-2 / ISO 10628-2',
      desc: 'Pipe coupling / union joining two line ends.',
      ports: [{ id: 'in', x: 0, y: 30, dir: 'W' }, { id: 'out', x: 80, y: 30, dir: 'E' }],
      svg: '<line x1="0" y1="30" x2="32" y2="30" ' + S + '/><line x1="48" y1="30" x2="80" y2="30" ' + S + '/>' +
           '<rect x="32" y="18" width="16" height="24" ' + F + '/>'
    },

    /* ---------------- ANNOTATIONS (ISO 10628-2 / project legend) ---------------- */
    {
      id: 'note', name: 'Note', category: 'Annotations', tagPrefix: '', w: 180, h: 60,
      standard: 'ISO 10628-2 / project legend',
      desc: 'Free-text note box on the drawing.',
      ports: [],
      svg: '<rect x="2" y="2" width="176" height="56" rx="4" ' + F + '/>' +
           '<line x1="14" y1="20" x2="166" y2="20" stroke="#9aa3b2" stroke-width="1.5"/>' +
           '<line x1="14" y1="34" x2="166" y2="34" stroke="#9aa3b2" stroke-width="1.5"/>' +
           '<line x1="14" y1="48" x2="120" y2="48" stroke="#9aa3b2" stroke-width="1.5"/>'
    },
    {
      id: 'title-block', name: 'Title Block', category: 'Annotations', tagPrefix: '', w: 240, h: 80,
      standard: 'ISO 10628-2 / project legend',
      desc: 'Drawing title block (drawing no., revision, scale).',
      ports: [],
      svg: '<rect x="2" y="2" width="236" height="76" ' + F + '/>' +
           '<line x1="2" y1="30" x2="238" y2="30" ' + S + '/>' +
           '<line x1="2" y1="54" x2="238" y2="54" ' + S + '/>' +
           '<line x1="160" y1="2" x2="160" y2="78" ' + S + '/>' +
           '<line x1="100" y1="54" x2="100" y2="78" ' + S + '/>'
    }
  ];

  function byId(id) {
    for (var i = 0; i < SYMBOLS.length; i++) if (SYMBOLS[i].id === id) return SYMBOLS[i];
    return null;
  }
  function categories() {
    var seen = {}, out = [];
    SYMBOLS.forEach(function (s) { if (!seen[s.category]) { seen[s.category] = 1; out.push(s.category); } });
    return out;
  }
  function standards() {
    var seen = {}, out = [];
    SYMBOLS.forEach(function (s) { if (!seen[s.standard]) { seen[s.standard] = 1; out.push(s.standard); } });
    return out;
  }

  var api = { SYMBOLS: SYMBOLS, byId: byId, categories: categories, standards: standards };
  global.PID_SYMBOLS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
