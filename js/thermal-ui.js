/* Stage D5 — room + coil readout panel (UI). Pure formatting is separated from
 * DOM binding so it can be tested in Node. No calculation lives here: every
 * number comes from PID_THERMAL.roomLoads / coilDry, and every refusal is shown
 * verbatim (honesty doctrine). Room defaults are PLACEHOLDERS (S3), flagged in the UI.
 * Dual-export pattern (repo convention). */
(function (global) {
  'use strict';

  var THERMAL = global.PID_THERMAL || (typeof require === 'function' ? require('./thermal.js') : null);

  function num(v) {
    if (typeof v === 'string') { if (v.trim() === '') return null; v = Number(v); }
    return (typeof v === 'number' && isFinite(v)) ? v : null;
  }

  /* Form values (percent RH, m³/h, °C, kW-free W) → engine inputs. */
  function roomInput(v) {
    return {
      room: { temperatureC: num(v.roomT), relativeHumidity: num(v.roomRH) === null ? null : num(v.roomRH) / 100 },
      gains: { sensibleW: num(v.gainS) === null ? 0 : num(v.gainS), latentW: num(v.gainL) === null ? 0 : num(v.gainL) },
      outdoorAir: { temperatureC: num(v.oaT), relativeHumidity: num(v.oaRH) === null ? null : num(v.oaRH) / 100,
        airflowM3h: num(v.oaFlow) === null ? 0 : num(v.oaFlow) },
      supply: { temperatureC: num(v.supT) }
    };
  }

  function coilInput(v) {
    var fp = num(v.waterFP);
    return {
      air: { temperatureC: num(v.cinT), relativeHumidity: num(v.cinRH) === null ? null : num(v.cinRH) / 100,
        flowM3h: num(v.cinFlow) },
      water: { temperatureC: num(v.waterT), massFlowKgS: num(v.waterM), cpJkgK: num(v.waterCp) === null ? 4190 : num(v.waterCp),
        freezePointC: fp === null ? undefined : fp },
      uaWperK: num(v.coilUA)
    };
  }

  function fmt(x, dp) {
    if (x === null || x === undefined || !isFinite(x)) return '—';
    return Number(x).toFixed(dp === undefined ? 0 : dp);
  }

  /* Room result → rows + warnings + refusal. */
  function roomRows(res) {
    if (!res || !res.ok) return { refusal: (res && res.error) || 'Room loads could not be evaluated.', rows: [], warnings: [] };
    var rows = [
      { label: 'Space sensible load', value: fmt(res.space.sensibleW), unit: 'W' },
      { label: 'Space latent load', value: fmt(res.space.latentW), unit: 'W' },
      { label: 'Ventilation (outdoor-air) load', value: fmt(res.ventilation.totalW), unit: 'W' },
      { label: 'Coil total load (space + ventilation)', value: fmt(res.coil.totalW), unit: 'W' },
      { label: 'Space SHR', value: res.shr === null ? '—' : fmt(res.shr, 3), unit: '' },
      { label: 'Required supply airflow', value: res.supply.airflowM3h === null ? '—' : fmt(res.supply.airflowM3h), unit: 'm³/h' },
      { label: 'Supply temperature', value: fmt(res.supply.temperatureC, 1), unit: '°C' }
    ];
    var feas = res.supply.feasible === true ? 'feasible' : res.supply.feasible === false ? 'INFEASIBLE' : 'not checked';
    rows.push({ label: 'Supply feasibility', value: feas, unit: '' });
    return { refusal: null, rows: rows, warnings: res.warnings || [], feasibilityReason: res.supply.feasibilityReason || null,
      supplyReason: res.supply.reason || null };
  }

  /* Coil result → rows + refusal. */
  function coilRows(res) {
    if (!res || !res.ok) return { refusal: (res && res.error) || 'Coil could not be evaluated.', rows: [] };
    var rows = [
      { label: 'Regime', value: res.regime === 'wet' ? 'wet (condensing)' : 'dry', unit: '' },
      { label: 'Total duty', value: fmt(res.dutyW), unit: 'W' },
      { label: 'Sensible duty', value: fmt(res.sensibleDutyW), unit: 'W' },
      { label: 'Latent duty', value: fmt(res.latentDutyW), unit: 'W' },
      { label: 'Condensate', value: fmt(res.condensateKgS * 1000, 2), unit: 'g/s' },
      { label: 'Air out', value: fmt(res.air.outletC, 2), unit: '°C' },
      { label: 'Water out', value: fmt(res.water.outletC, 2), unit: '°C' },
      { label: 'Effectiveness', value: fmt(res.effectiveness, 4), unit: '' },
      { label: 'Energy-balance residual', value: fmt(res.energyBalanceResidualW, 6), unit: 'W' }
    ];
    return { refusal: null, rows: rows, model: res.model };
  }

  /* Run both engines from raw form values. Never throws. */
  function evaluate(v) {
    var room = THERMAL && THERMAL.roomLoads ? roomRows(THERMAL.roomLoads(roomInput(v))) : { refusal: 'Thermal engine unavailable.', rows: [], warnings: [] };
    var coil = THERMAL && THERMAL.coilDry ? coilRows(THERMAL.coilDry(coilInput(v))) : { refusal: 'Thermal engine unavailable.', rows: [] };
    return { room: room, coil: coil };
  }

  var api = { roomInput: roomInput, coilInput: coilInput, roomRows: roomRows, coilRows: coilRows, evaluate: evaluate, fmt: fmt };

  /* DOM binding (browser only). */
  function bind(doc) {
    var ids = ['th-room-t', 'th-room-rh', 'th-gain-s', 'th-gain-l', 'th-oa-t', 'th-oa-rh', 'th-oa-flow', 'th-sup-t',
      'th-cin-t', 'th-cin-rh', 'th-cin-flow', 'th-water-t', 'th-water-m', 'th-water-cp', 'th-water-fp', 'th-coil-ua'];
    function read() {
      var v = {
        roomT: doc.getElementById('th-room-t').value, roomRH: doc.getElementById('th-room-rh').value,
        gainS: doc.getElementById('th-gain-s').value, gainL: doc.getElementById('th-gain-l').value,
        oaT: doc.getElementById('th-oa-t').value, oaRH: doc.getElementById('th-oa-rh').value, oaFlow: doc.getElementById('th-oa-flow').value,
        supT: doc.getElementById('th-sup-t').value,
        cinT: doc.getElementById('th-cin-t').value, cinRH: doc.getElementById('th-cin-rh').value, cinFlow: doc.getElementById('th-cin-flow').value,
        waterT: doc.getElementById('th-water-t').value, waterM: doc.getElementById('th-water-m').value,
        waterCp: doc.getElementById('th-water-cp').value, waterFP: doc.getElementById('th-water-fp').value,
        coilUA: doc.getElementById('th-coil-ua').value
      };
      return v;
    }
    function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    function block(part) {
      if (part.refusal) return '<p class="th-refusal">Not computed: ' + esc(part.refusal) + '</p>';
      var h = '<table class="th-table">' + part.rows.map(function (r) {
        return '<tr><th>' + esc(r.label) + '</th><td>' + esc(r.value) + ' ' + esc(r.unit) + '</td></tr>';
      }).join('') + '</table>';
      if (part.warnings && part.warnings.length) h += '<ul class="th-warn">' + part.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>';
      if (part.feasibilityReason) h += '<p class="th-note">' + esc(part.feasibilityReason) + '</p>';
      if (part.model) h += '<p class="th-note">Model: ' + esc(part.model) + '</p>';
      return h;
    }
    function render() {
      var out = evaluate(read());
      doc.getElementById('th-room-out').innerHTML = block(out.room);
      doc.getElementById('th-coil-out').innerHTML = block(out.coil);
    }
    ids.forEach(function (id) { var el = doc.getElementById(id); if (el) el.addEventListener('input', render); });
    render();
    return api;
  }
  api.bind = bind;

  global.PID_THERMAL_UI = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined' && document.getElementById && document.getElementById('th-room-out')) bind(document);
})(typeof window !== 'undefined' ? window : globalThis);
