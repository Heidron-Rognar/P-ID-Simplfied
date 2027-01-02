/* Stage B real-WASM smoke (2027-01-01, §91 P16 + QA7 §92 coverage):
 * loads the REAL vendored js/coolprop.wasm through the js/fluids.js
 * seam (no fakes — tests/test-logic.js mocks CoolProp) and asserts
 * reference anchors + QA5/QA6/QA7 guard behaviors end-to-end,
 * including js/sim.js with a real drawn pipe. Run in CI
 * (.github/workflows/tests.yml) and locally:
 *   node tests/smoke-wasm.mjs     (exit 0 = all pass)
 * A true browser click-through still needs a browser-capable
 * runner (sandbox egress blocks browser downloads). */
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const F = require(path.join(root, 'js/fluids.js'));
const sim = require(path.join(root, 'js/sim.js'));
global.psychrolib = require(path.join(root, 'js/psychrolib.js')); /* real PsychroLib */
/* Import the ESM CoolProp loader dynamically with the typeless-
 * package warning filtered for this import only: js/ deliberately
 * has no package "type" (tests/test-logic.js require()s the other
 * js/*.js as CJS, and the loader file is shared with the browser),
 * so Node reparses the loader as ESM and warns on every run. The
 * warning is benign and specific; every other warning still
 * prints. (A data: URL import was tried first — Emscripten's
 * createRequire(import.meta.url) rejects data: URLs.) */
const _emitWarning102 = process.emitWarning.bind(process);
process.emitWarning = function (warning, ...rest) {
  const tag = String(warning) + ' ' + rest.map(function (r) {
    try { return typeof r === 'object' ? JSON.stringify(r) : String(r); } catch (e) { return ''; }
  }).join(' ');
  if (tag.indexOf('MODULE_TYPELESS_PACKAGE_JSON') >= 0) return;
  return _emitWarning102(warning, ...rest);
};
const Module = (await import('../js/coolprop.js')).default;
process.emitWarning = _emitWarning102;
const CP = await Module({
  locateFile: (p) => p.endsWith('.wasm') ? path.join(root, 'js/coolprop.wasm') : p
});
F.setCoolpropModule(CP);

let fails = 0;
function chk(label, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + '  ' + label + (detail ? '  [' + detail + ']' : ''));
  if (!cond) fails++;
}
function near(a, b, tol) { return typeof a === 'number' && Math.abs(a - b) <= tol; }

/* Water HEOS anchors (IAPWS-95 via vendored build): rho/cp/mu. */
const w60 = F.properties('water', { temperatureC: 60 });
chk('water 60C rho/cp/mu anchors', w60.ok && w60.backend === 'coolprop' &&
  near(w60.densityKgM3, 983.1958, 0.01) && near(w60.cpJkgK, 4184.95, 0.5) &&
  near(w60.dynamicViscosityPaS, 4.6604e-4, 4.6604e-4 * 0.01) &&
  near(w60.kinematicViscosityM2S, w60.dynamicViscosityPaS / w60.densityKgM3, 1e-12),
  'rho=' + (w60.densityKgM3 && w60.densityKgM3.toFixed(4)) + ' mu=' + w60.dynamicViscosityPaS);

/* Refrigerant liquid anchor (R134a @20C, 1.5xPsat — registration probe). */
const r134 = F.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
chk('R134a liquid anchor 1226.905/1402.02/mu', r134.ok && r134.backend === 'coolprop' &&
  near(r134.densityKgM3, 1226.905, 0.05) && near(r134.cpJkgK, 1402.02, 0.5) &&
  near(r134.dynamicViscosityPaS, 2.08e-4, 2.08e-4 * 0.03),
  'rho=' + (r134.densityKgM3 && r134.densityKgM3.toFixed(3)) + ' mu=' + r134.dynamicViscosityPaS);

/* All 15 registered refrigerants: compressed liquid serves at
 * 1.5xPsat(20C) with liquid-like rho and positive mu/cp; the same
 * fluids at 20C/10kPa all reject (vapor side of saturation). */
const refrigIds = F.FLUIDS.filter((f) => f.coolpropName && f.id !== 'water').map((f) => f.id);
let sweepBad = [];
for (const id of refrigIds) {
  const nm = F.byId(id).coolpropName;
  const psat = CP.PropsSI('P', 'T', 293.15, 'Q', 0, nm);
  const liq = F.properties(id, { temperatureC: 20, pressurePa: psat * 1.5 });
  if (!(liq.ok && liq.densityKgM3 > 100 && liq.dynamicViscosityPaS > 0 && liq.cpJkgK > 0)) sweepBad.push(id + ':liq');
  const vap = F.properties(id, { temperatureC: 20, pressurePa: 10000 });
  if (vap.ok !== false) sweepBad.push(id + ':vap');
  const vap90 = F.properties(id, { temperatureC: 20, pressurePa: psat * 0.9 });
  if (vap90.ok !== false) sweepBad.push(id + ':vap90'); /* QA8: bracket just below Psat catches guard drift */
}
chk('all 15 refrigerants liquid@1.5xPsat + vapor@10kPa rejected (' + refrigIds.length + ' fluids)',
  refrigIds.length === 15 && sweepBad.length === 0, sweepBad.join(',') || 'clean');

/* QA5 HIGH replay: Phase-2 reject; QA6 phase-5 (gas) reject wording. */
const vap2 = F.properties('r410a', { temperatureC: 80, pressurePa: 10000 });
chk('R410A 80C/10kPa Phase-2 vapor rejected', vap2.ok === false && /phase index 2/.test(vap2.error),
  vap2.ok ? ('LEAKED rho=' + vap2.densityKgM3) : vap2.error.slice(0, 60));
const vap5 = F.properties('r410a', { temperatureC: 20, pressurePa: 10000 });
chk('R410A 20C/10kPa Phase-5 gas rejected', vap5.ok === false && /phase index 5, gas/.test(vap5.error),
  vap5.ok ? 'LEAKED' : vap5.error.slice(0, 60));

/* QA6 replay: Phase-3 supercritical-liquid accepted as liquid-like. */
const sup3 = F.properties('water', { temperatureC: 120, pressurePa: 25000000 });
chk('Water 120C/250bar Phase-3 accepted rho 955.05', sup3.ok && near(sup3.densityKgM3, 955.05, 0.1),
  sup3.ok ? ('rho=' + sup3.densityKgM3.toFixed(2)) : sup3.error.slice(0, 60));
const stSup3 = F.state('water', { temperatureC: 120, pressurePa: 25000000 });
chk('state() Phase-3 label', stSup3.ok && stSup3.phase === 'supercritical-liquid', stSup3.phase || stSup3.error);
const stSup = F.state('r410a', { temperatureC: 100, pressurePa: 10000000 });
chk('state() Phase-1 label', stSup.ok && stSup.phase === 'supercritical', stSup.phase || stSup.error);

/* QA7 replay: exact critical point labels critical-point, nulls cp. */
const stCrit = F.state('water', { temperatureC: 373.946, pressurePa: 22064000 });
chk('state() critical point honest (label + cp/cv/mu/k/Pr null)', stCrit.ok && stCrit.phase === 'critical-point' &&
  stCrit.cpJkgK === null && stCrit.cvJkgK === null && stCrit.dynamicViscosityPaS === null &&
  stCrit.thermalConductivityWmK === null && stCrit.prandtl === null,
  'phase=' + stCrit.phase + ' cp=' + stCrit.cpJkgK);

/* QA5 MEDIUM replay: explicit near-saturation deadband error. */
const dead = F.properties('r134a', { temperatureC: 39.388, pressurePa: 1000000 });
chk('R134a deadband explicit error', dead.ok === false && /within 0\.5 K/.test(dead.error) && !/not loaded/.test(dead.error),
  dead.ok ? 'UNEXPECTED OK' : dead.error.slice(0, 60));

/* R407C zeotropic glide: inside the glide span rejects as boiling. */
const glide = F.properties('r407c', { temperatureC: 21.5, pressurePa: 1000000 });
chk('R407C glide midpoint rejected', glide.ok === false && /above its saturation temperature/.test(glide.error),
  glide.ok ? 'LEAKED rho within glide' : glide.error.slice(0, 60));

/* Glycols: Melinder tables stay primary in this build (honest backend),
 * and liquid properties are pressure-independent (ISA 5000 m case). */
const isa = F.pressurePaFromElevation(5000);
const egAlt = F.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.2, pressurePa: isa.pressurePa });
const egSea = F.properties('ethylene-glycol', { temperatureC: 20, concentration: 0.2, pressurePa: 101325 });
chk('ISA 5000m -> 54020 Pa', isa.ok && near(isa.pressurePa, 54020, 2), String(Math.round(isa.pressurePa)));
chk('EG20 anchors + backend tables + pressure-independence',
  egAlt.ok && egAlt.backend === 'tables' && near(egAlt.densityKgM3, 1026.6, 0.5) &&
  near(egAlt.cpJkgK, 3866, 2) && near(egAlt.freezingPointC, -9.0, 0.15) &&
  egAlt.densityKgM3 === egSea.densityKgM3 && egAlt.cpJkgK === egSea.cpJkgK,
  'rho=' + (egAlt.densityKgM3 && egAlt.densityKgM3.toFixed(1)) + ' backend=' + egAlt.backend);

/* R1233zd(E): hydraulics work; conductivity model absent -> null in state(). */
const zd = F.properties('r1233zd-e', { temperatureC: 20, pressurePa: 300000 });
const zdSt = F.state('r1233zd-e', { temperatureC: 20, pressurePa: 300000 });
chk('R1233zd(E) properties ok, state k null', zd.ok === true && zdSt.ok === true &&
  zdSt.thermalConductivityWmK === null && zdSt.prandtl === null,
  'state.ok=' + zdSt.ok + ' k=' + zdSt.thermalConductivityWmK);

/* Molar mass conversion (QA2 P10-02): glue kg/mol -> KgKmol x1000. */
const stW = F.state('water', { temperatureC: 60 });
chk('state() molarMassKgKmol 18.015268', stW.ok && near(stW.molarMassKgKmol, 18.015268, 1e-3),
  String(stW.molarMassKgKmol));

/* PsychroLib primary + CoolProp HAPropsSI cross-check (real both). */
const air = F.airProperties({ temperatureC: 24, relativeHumidity: 0.5, pressurePa: 101325 });
chk('airProperties PsychroLib + HAPropsSI cross-check agree <1%',
  air.ok === true && air.coolpropCrossCheck !== null &&
  Math.abs(air.coolpropCrossCheck.humidityRatioKgKg - air.humidityRatioKgKg) / air.humidityRatioKgKg < 0.01 &&
  Math.abs(air.coolpropCrossCheck.enthalpyJkg - air.enthalpyJkg) / air.enthalpyJkg < 0.01,
  air.ok ? ('W=' + air.humidityRatioKgKg.toFixed(6) + ' Wx=' + (air.coolpropCrossCheck && air.coolpropCrossCheck.humidityRatioKgKg.toFixed(6))) : air.error);
const airAlt = F.airProperties({ temperatureC: 24, relativeHumidity: 0.5, pressurePa: 54020 });
chk('airProperties at 5000m pressure (54020 Pa) cross-checks',
  airAlt.ok === true && airAlt.coolpropCrossCheck !== null &&
  Math.abs(airAlt.coolpropCrossCheck.humidityRatioKgKg - airAlt.humidityRatioKgKg) / airAlt.humidityRatioKgKg < 0.01,
  airAlt.ok ? ('W=' + airAlt.humidityRatioKgKg.toFixed(6)) : airAlt.error);

/* Sim integration with a real drawn pipe (not an empty drawing). */
const sr = sim.computeConnections(
  [{ id: 'c1', sizeDN: 'DN50', floating: false, points: [{ x: 0, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 500 }] }],
  { fluidId: 'r134a', temperatureC: 20, pressurePa: 857610, flowM3h: 10, roughnessMm: 0.045, minorK: 0, bendK: 0.3, scaleMmPerUnit: 10, defaultDiameterMm: 50 });
/* QA8: pinned to independently hand-computed anchors (audit-verified:
 * dp 5242.395 Pa, v 1.415 m/s, Re 416417, f 0.01985) — a bare >0 check
 * would pass a 10x unit error. */
chk('sim.js real-pipe R134a pinned anchors', sr.ok === true && sr.fluid.backend === 'coolprop' &&
  near(sr.fluid.densityKgM3, 1226.905, 0.05) &&
  near(sr.results[0].pressureDropPa, 5242.395, 1) &&
  near(sr.results[0].velocityMps, 1.415, 0.01) &&
  near(sr.results[0].reynolds, 416417, 416417 * 0.02) &&
  near(sr.results[0].frictionFactor, 0.01985, 0.01985 * 0.03),
  sr.ok ? ('dp=' + sr.results[0].pressureDropPa.toFixed(2) + ' Pa Re=' + Math.round(sr.results[0].reynolds)) : sr.error);

/* Abort recovery: abort-class throw poisons to failed + tables,
 * then reinstalling the real module restores ready (QA4 P11-01). */
F.setCoolpropModule({
  PropsSI: function () { const e = new Error('memory access out of bounds'); e.name = 'RuntimeError'; throw e; },
  input_pairs: { PT_INPUTS: 'PT' }, factory: function () { throw new Error('nope'); }
});
const abortProps = F.properties('water', { temperatureC: 60 });
chk('abort-class throw poisons module, tables serve', abortProps.ok === true && abortProps.backend === 'tables' &&
  F.coolpropStatus() === 'failed', 'status=' + F.coolpropStatus());
F.setCoolpropModule(CP);
const restored = F.properties('water', { temperatureC: 60 });
chk('module reinstall restores ready + HEOS', restored.ok && restored.backend === 'coolprop' && F.coolpropStatus() === 'ready',
  'status=' + F.coolpropStatus());

/* CoolProp-off honesty (last: poisons the Node seam for this process):
 * refrigerant fails explicitly; table fallback refuses sub-triple-point. */
F.setCoolpropLoader(null);
const off = F.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
chk('CP-off refrigerant honest failure', off.ok === false && /only from the CoolProp backend/.test(off.error),
  off.ok ? 'LEAKED' : off.error.slice(0, 60));
const triple = F.properties('water', { temperatureC: 0, pressurePa: 100 });
chk('CP-off sub-triple-point water refused (no liquid below 611.657 Pa)',
  triple.ok === false && /below the triple-point/.test(triple.error),
  triple.ok ? ('LEAKED rho=' + triple.densityKgM3) : triple.error.slice(0, 60));

/* Stage C1b mesh case (scope §8): nodal solver through the REAL
 * backend. Regression guard for QA10/CRITICAL-1 — the branch law
 * must not re-query the fluid backend per probe (was 50 s on this
 * mesh before statics precomputation; now props are fetched once). */
F.setCoolpropLoader(null);
F.setCoolpropModule(CP);
{
  const tE = (id, a, b, lenM) => ({ id, sizeDN: 'DN50', floating: false, fromEl: a, fromPort: 'o',
    toEl: b, toPort: 'i', points: [{ x: 0, y: 0 }, { x: lenM * 100, y: 0 }] });
  const meshItems = [tE('m1', 'S', 'A', 10), tE('m2', 'A', 'T', 10), tE('m3', 'S', 'B', 20),
    tE('m4', 'B', 'T', 10), tE('m5', 'A', 'B', 5)];
  const meshEls = [{ uid: 'S' }, { uid: 'A' }, { uid: 'B' }, { uid: 'T' }];
  const t0 = Date.now();
  const mesh = sim.computeNetwork(meshItems, meshEls, { fluidId: 'r134a', temperatureC: 20,
    pressurePa: 857610, roughnessMm: 0.045, minorK: 0, flowM3h: 18,
    scaleMmPerUnit: 10, defaultDiameterMm: 50, injections: { S: 18, T: -18 } });
  const ms = Date.now() - t0;
  const byId = {};
  (mesh.pipe ? mesh.pipe.results : []).forEach((r) => { byId[r.id] = r; });
  const q = (id) => (byId[id] ? byId[id].signedFlowM3h : NaN);
  const kclA = Math.abs(q('m1') - q('m2') - q('m5'));
  const kclB = Math.abs(q('m3') + q('m5') - q('m4'));
  chk('C1b mesh via real CoolProp (R134a): solves, KCL at A/B, fast',
    mesh.ok === true && mesh.pipe.fluid.backend === 'coolprop' && kclA < 1e-6 && kclB < 1e-6 && ms < 5000,
    'ms=' + ms + ' kclA=' + kclA.toExponential(1) + ' kclB=' + kclB.toExponential(1) +
    ' flows=' + [q('m1'), q('m2'), q('m3'), q('m4'), q('m5')].map((v) => v.toFixed(3)).join('/'));
}

console.log(fails ? ('\nSMOKE-WASM: ' + fails + ' FAILURE(S)') : '\nSMOKE-WASM: ALL PASS');
process.exit(fails ? 1 : 0);
