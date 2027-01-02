/* Pipe inner-diameter basis (F25, A55). Nominal DN is the default (unchanged
 * solver basis). Schedule 40 / 80 inner diameters come from ASME B36.10M
 * outside diameters and wall thicknesses (inches), ID = OD − 2·wall, converted
 * to mm. Pure; dual-export (repo convention). */
(function (global) {
  'use strict';

  /* DN: [OD in, wall Sch40 in, wall Sch80 in] */
  var TABLE = {
    15: [0.840, 0.109, 0.147], 20: [1.050, 0.113, 0.154], 25: [1.315, 0.133, 0.179],
    32: [1.660, 0.140, 0.191], 40: [1.900, 0.145, 0.200], 50: [2.375, 0.154, 0.218],
    65: [2.875, 0.203, 0.276], 80: [3.500, 0.216, 0.300], 100: [4.500, 0.237, 0.337],
    125: [5.563, 0.258, 0.375], 150: [6.625, 0.280, 0.432], 200: [8.625, 0.322, 0.500],
    250: [10.750, 0.365, 0.594], 300: [12.750, 0.406, 0.688]
  };
  var BASIS = { nominal: null, sch40: 1, sch80: 2 };
  var IN_TO_MM = 25.4;

  /* Inner diameter in mm for a DN number and basis; null when the basis is
   * nominal (caller keeps the DN number) or when the DN has no table entry. */
  function innerDiameterMm(dn, basis) {
    var col = BASIS[basis];
    if (!col) return null;
    var n = typeof dn === 'number' ? dn : parseInt(String(dn).replace(/^DN\s*/i, ''), 10);
    var row = TABLE[n];
    if (!row) return null;
    var id = (row[0] - 2 * row[col]) * IN_TO_MM;
    return isFinite(id) && id > 0 ? id : null;
  }

  function hasBasis(basis) { return Object.prototype.hasOwnProperty.call(BASIS, basis); }

  var api = { innerDiameterMm: innerDiameterMm, hasBasis: hasBasis, TABLE: TABLE, BASIS: BASIS };
  global.PID_PIPE_SCHEDULE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
