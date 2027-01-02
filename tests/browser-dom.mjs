/* DOM integration runner (QA44) — the Stage-B browser click-through
 * debt, discharged as far as jsdom allows: boots the REAL index.html
 * + app scripts over local HTTP, seeds drawings via the same
 * localStorage autosave path the app itself restores, then drives
 * the sim bar with real DOM events (clicks, change/input) and
 * programmatic registry writes, asserting readout / picker /
 * widget / adapter state after each interaction.
 *
 * Honest limits (jsdom is not a browser): no layout engine (canvas
 * pointer drawing is NOT exercised — drawings are seeded, never
 * drawn), no CoolProp WASM (fluids use table fallback; refrigerant
 * saturation refusals still surface as explicit failures), SVG via
 * jsdom's DOM only. What it DOES cover is the exact bug class the
 * external audits kept finding: subscriber wiring, picker/scope
 * lifecycle, refusal snap-back, units repaint, clear/load resets.
 * True-browser click-through remains pending a real browser runner.
 *
 * Run: npm install --no-save jsdom@31.3.0 && npm run test:dom
 * (CI installs jsdom ephemerally; no runtime dependency.)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };

function twoLoopSeed() {
  return {
    app: 'P-ID-Simplfied', version: 1, sheetScale: 50, scaleMmPerUnit: null,
    elements: [
      { uid: 'P1', symbolId: 'centrifugal-pump', x: 100, y: 300, tag: 'P1' },
      { uid: 'CH1', symbolId: 'chiller', x: 400, y: 300, tag: 'CH1' },
      { uid: 'P2', symbolId: 'centrifugal-pump', x: 100, y: 600, tag: 'P2' },
      { uid: 'CH2', symbolId: 'chiller', x: 400, y: 600, tag: 'CH2' }
    ],
    connections: [
      { id: 'c1', fromEl: 'P1', fromPort: 'discharge', toEl: 'CH1', toPort: 'in', points: [{ x: 145, y: 330 }, { x: 400, y: 330 }] },
      { id: 'c2', fromEl: 'CH1', fromPort: 'out', toEl: 'P1', toPort: 'suction', points: [{ x: 445, y: 360 }, { x: 145, y: 360 }] },
      { id: 'c3', fromEl: 'P2', fromPort: 'discharge', toEl: 'CH2', toPort: 'in', points: [{ x: 145, y: 630 }, { x: 400, y: 630 }] },
      { id: 'c4', fromEl: 'CH2', fromPort: 'out', toEl: 'P2', toPort: 'suction', points: [{ x: 445, y: 660 }, { x: 145, y: 660 }] }
    ],
    texts: [], dimensions: []
  };
}

let failures = 0;
function check(label, cond, detail) {
  if (cond) console.log('PASS  ' + label);
  else { failures++; console.log('FAIL  ' + label + (detail ? '  — ' + detail : '')); }
}
async function waitFor(label, fn, timeoutMs) {
  const t0 = Date.now();
  for (;;) {
    let v = null;
    try { v = fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > (timeoutMs || 15000)) throw new Error('timeout waiting for ' + label);
    await new Promise(r => setTimeout(r, 100));
  }
}

async function boot(seed) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]) === '/' ? '/index.html' : req.url.split('?')[0];
    const p = path.join(ROOT, rel);
    if (!p.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(p, (e, data) => {
      if (e) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
      res.end(data);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const url = 'http://127.0.0.1:' + port + '/index.html';
  const html = await new Promise((res2, rej2) => {
    http.get(url, r => { let s = ''; r.on('data', c => s += c); r.on('end', () => res2(s)); }).on('error', rej2);
  });
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
  const dom = new JSDOM(html, {
    url, resources: 'usable', runScripts: 'dangerously', pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      if (seed) window.localStorage.setItem('pid-autosave-v1', JSON.stringify(seed));
      window.confirm = () => true; /* jsdom confirm() is unimplemented; the app gates Clear on it */
    }
  });
  const w = dom.window;
  await waitFor('app boot', () => w.PID_ADAPTER_INSTANCE && w.document.getElementById('status-info') &&
    /symbols/.test(w.document.getElementById('status-info').textContent));
  return { dom, w, d: w.document, server, errors };
}

function fire(w, el, type) { el.dispatchEvent(new w.Event(type, { bubbles: true })); }
function readout(d) { return d.getElementById('sim-readout').textContent; }
function pickerVals(d) {
  const sel = d.getElementById('sim-circuit');
  return sel ? [...sel.options].map(o => o.value) : null;
}
async function liveOn(ctx) {
  ctx.d.getElementById('btn-sim-toggle').click();
  await waitFor('live readout', () => /m³\/h/.test(readout(ctx.d)));
}
async function scopeTo(ctx, v) {
  const sel = ctx.d.getElementById('sim-circuit');
  sel.value = v; fire(ctx.w, sel, 'change');
  await new Promise(r => setTimeout(r, 150));
}

async function caseBootLive() {
  const ctx = await boot(twoLoopSeed());
  try {
    check('boot: autosaved 2-loop drawing restored', /4 symbols · 4 pipes/.test(ctx.d.getElementById('status-info').textContent));
    await liveOn(ctx);
    check('live: readout lists both loops', /loops:.*Loop 1.*Loop 2/.test(readout(ctx.d)), readout(ctx.d).slice(0, 120));
    check('live: picker lists global + Loop 1 + Loop 2', JSON.stringify(pickerVals(ctx.d)) === '["global","0","1"]', JSON.stringify(pickerVals(ctx.d)));
    check('blocking lead (#5): readout opens with the system-incomplete notice, sim-error class set, provisional hydraulics still shown',
      readout(ctx.d).indexOf('⚠ System incomplete (blocking):') === 0 &&
      /no cooling tower/i.test(readout(ctx.d)) && /provisional/i.test(readout(ctx.d)) &&
      ctx.d.getElementById('sim-readout').classList.contains('sim-error'), readout(ctx.d).slice(0, 160));
    check('no tail duplication (#QA46 MEDIUM): blocking text appears exactly once in the readout',
      (readout(ctx.d).match(/no cooling tower/gi) || []).length === 1, readout(ctx.d).slice(0, 200));
    check('null net (#QA46 LOW): branched-network net renders as em-dash, never net 0.0 kPa',
      /net — \(no single-loop balance\)/.test(readout(ctx.d)) && !/net 0\.0 kPa/.test(readout(ctx.d)));

    check('boot-live: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseProgrammaticWrite() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '0');
    const r = ctx.w.PID_ADAPTER_INSTANCE.setScenarioValue('circuit.0.temperatureC', 55);
    check('programmatic write accepted', r && r.ok === true, JSON.stringify(r));
    await waitFor('widget repaint', () => ctx.d.getElementById('sim-temp').value === '55' && /55 °C/.test(readout(ctx.d)));
    check('programmatic circuit.0.temperatureC=55 repaints widget + readout', true);
    check('programmatic: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseGlycolCommit() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '1');
    const fl = ctx.d.getElementById('sim-fluid');
    fl.value = 'ethylene-glycol'; fire(ctx.w, fl, 'change');
    await waitFor('glycol commit readout', () => /ethylene-glycol 30%/.test(readout(ctx.d)));
    const g = ctx.w.PID_ADAPTER_INSTANCE.getScenarioValue('circuit.1.glycolVolPct', 'vol%');
    check('fluid switch to EG commits glycol 30 into circuit.1 (adapter + readout)', g === 30, 'adapter glycol=' + g);
    check('glycol-commit: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseRefusalSnapback() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '0');
    const before = ctx.w.PID_ADAPTER_INSTANCE.getScenarioValue('circuit.0.pressureKpa', 'kPa');
    const press = ctx.d.getElementById('sim-pressure');
    press.value = '5'; fire(ctx.w, press, 'change');
    await waitFor('snap-back', () => press.value !== '5');
    const after = ctx.w.PID_ADAPTER_INSTANCE.getScenarioValue('circuit.0.pressureKpa', 'kPa');
    check('refused 5 kPa snaps widget back, registry value unchanged', after === before || after === 101.325, 'before=' + before + ' after=' + after + ' widget=' + press.value);
    check('refusal-snapback: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseUnitsRepaint() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '0');
    const units = ctx.d.getElementById('sim-units');
    units.value = 'imperial'; fire(ctx.w, units, 'change');
    await waitFor('imperial ranges', () => ctx.d.getElementById('sim-temp').min === '-58');
    check('imperial switch in circuit scope: temp range -58..212 applied, °F output', /°F/.test(ctx.d.getElementById('sim-temp-out').textContent), ctx.d.getElementById('sim-temp-out').textContent);
    units.value = 'metric'; fire(ctx.w, units, 'change');
    await waitFor('metric ranges', () => ctx.d.getElementById('sim-temp').min === '-50');
    check('metric switch restores -50..100', ctx.d.getElementById('sim-temp').min === '-50');
    check('units: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseRefusalPicker() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '1');
    const fl = ctx.d.getElementById('sim-fluid');
    fl.value = 'r134a'; fire(ctx.w, fl, 'change');
    await waitFor('refusal readout', () => ctx.d.getElementById('sim-readout').classList.contains('sim-error'));
    check('refusal state: picker still lists all loops, scope kept on Loop 2', JSON.stringify(pickerVals(ctx.d)) === '["global","0","1"]' && ctx.d.getElementById('sim-circuit').value === '1', JSON.stringify(pickerVals(ctx.d)));
    check('refusal-picker: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseClearReset() {
  const ctx = await boot(twoLoopSeed());
  try {
    await liveOn(ctx);
    await scopeTo(ctx, '1');
    ctx.w.PID_ADAPTER_INSTANCE.setScenarioValue('circuit.1.temperatureC', 70);
    await waitFor('loop2 edit applied', () => /70 °C/.test(readout(ctx.d)));
    ctx.d.getElementById('btn-clear').click();
    await waitFor('clear applied', () => pickerVals(ctx.d) && pickerVals(ctx.d).length === 1);
    const names = ctx.w.PID_ADAPTER_INSTANCE.scenarioProperties()
      .map(r => { const p = ctx.w.PID_ADAPTER_INSTANCE.parseScenarioPropertyId(r.id); return p && p.name; })
      .filter(n => n && n.indexOf('circuit.') === 0);
    check('clear: picker reset to global-only, no circuit.* props survive in registry', pickerVals(ctx.d)[0] === 'global' && names.length === 0, 'names=' + JSON.stringify(names));
    check('clear-reset: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseSolveRefusedAndRing() {
  const seed = {
    app: 'P-ID-Simplfied', version: 1, sheetScale: 50, scaleMmPerUnit: null,
    elements: [
      { uid: 'CHA', symbolId: 'chiller', x: 100, y: 300, tag: 'CHA', eng: { condenserType: 'air' } },
      { uid: 'HXA', symbolId: 'heat-exchanger', x: 400, y: 300, tag: 'HXA' }
    ],
    connections: [
      { id: 'r1', fromEl: 'CHA', fromPort: 'out', toEl: 'HXA', toPort: 'in', points: [{ x: 145, y: 330 }, { x: 400, y: 330 }] },
      { id: 'r2', fromEl: 'HXA', fromPort: 'out', toEl: 'CHA', toPort: 'in', points: [{ x: 445, y: 360 }, { x: 145, y: 360 }] }
    ],
    texts: [], dimensions: []
  };
  const ctx = await boot(seed);
  try {
    const mode = ctx.d.getElementById('sim-mode');
    mode.value = 'solve'; fire(ctx.w, mode, 'change');
    ctx.d.getElementById('btn-sim-toggle').click();
    await waitFor('solve-refused lead', () => readout(ctx.d).indexOf('⚠ Operating point NOT solved:') === 0);
    check('solve-refused (#3+#4): readout LEADS with the refused operating point, sim-error set, stated-flow figures labelled manual',
      ctx.d.getElementById('sim-readout').classList.contains('sim-error') &&
      /not a solution/i.test(readout(ctx.d)));
    check('pump-less ring (#4): injection-pair boundary named in the readout (first/last elements), not silent uniform circulation',
      /injected at CHA and extracted at HXA/.test(readout(ctx.d)), readout(ctx.d).slice(0, 300));
    check('junction equipment (#QA46 HIGH-1): ring endpoint elements named as not modelled at a junction, not silently dropped',
      /CHA \(chiller\): junction element/.test(readout(ctx.d)) && /HXA \(heat-exchanger\): junction element/.test(readout(ctx.d)));
    check('solve-refused: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

async function caseSolveNetworkLabel() {
  const ctx = await boot(twoLoopSeed());
  try {
    const mode = ctx.d.getElementById('sim-mode');
    mode.value = 'solve'; fire(ctx.w, mode, 'change');
    ctx.d.getElementById('btn-sim-toggle').click();
    await waitFor('network operating point segment', () => /operating point/.test(readout(ctx.d)));
    check('network operating point (#QA47 HIGH-2): labelled network (not series), per-pump flows rendered, no Q=0.00 / H(eq)=0.0',
      /solved network operating point/.test(readout(ctx.d)) && /pump flows P1/.test(readout(ctx.d)) &&
      !/Q=0\.00/.test(readout(ctx.d)) && !/H\(eq\)=0\.0/.test(readout(ctx.d)) &&
      !/solved series operating point/.test(readout(ctx.d)), readout(ctx.d).slice(0, 600));
    check('solve-network-label: headline does not lead with the manual slider flow when scalar Q is null (QA48 LOW)',
      !/^\s*\d+(?:\.\d+)? m³\/h/.test(readout(ctx.d)), readout(ctx.d).slice(0, 200));
    check('solve-network-label: zero console/page errors', ctx.errors.length === 0, ctx.errors.join('; '));
  } finally { ctx.w.close(); ctx.server.close(); }
}

const cases = [caseBootLive, caseProgrammaticWrite, caseGlycolCommit, caseRefusalSnapback, caseUnitsRepaint, caseRefusalPicker, caseClearReset, caseSolveRefusedAndRing, caseSolveNetworkLabel];
for (const c of cases) {
  try { await c(); } catch (e) { failures++; console.log('FAIL  ' + c.name + ' threw: ' + (e && e.message)); }
}
console.log(failures ? ('\nDOM-INTEGRATION: ' + failures + ' FAILURE(S)') : '\nDOM-INTEGRATION: ALL PASS');
process.exit(failures ? 1 : 0);
