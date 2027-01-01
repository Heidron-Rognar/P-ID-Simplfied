/* Stage B real-WASM smoke (2027-01-01, §91 locks P16-01/P16-02):
 * loads the REAL vendored js/coolprop.wasm through the js/fluids.js
 * seam (no fakes — tests/test-logic.js mocks CoolProp) and asserts
 * reference anchors + the QA5/QA6 guard behaviors end-to-end,
 * including js/sim.js integration. Run: node tests/smoke-wasm.mjs
 * (exit 0 = all pass). A true browser click-through still needs a
 * browser-capable runner (sandbox egress blocks browser downloads);
 * this harness is the Node-side half of Stage B. */
import Module from '../js/coolprop.js';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';

const require = createRequire(import.meta.url);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const F = require(path.join(root, 'js/fluids.js'));
const sim = require(path.join(root, 'js/sim.js'));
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

/* Water HEOS anchor (IAPWS-95 via vendored build). */
const w60 = F.properties('water', { temperatureC: 60 });
chk('water 60C density/cp anchor', w60.ok && w60.backend === 'coolprop' &&
  near(w60.densityKgM3, 983.1958, 0.01) && near(w60.cpJkgK, 4184.95, 0.5),
  'rho=' + (w60.densityKgM3 && w60.densityKgM3.toFixed(4)));

/* Refrigerant liquid anchor (R134a @20C, 1.5xPsat — registration probe). */
const r134 = F.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
chk('R134a liquid anchor 1226.905/1402.02', r134.ok && r134.backend === 'coolprop' &&
  near(r134.densityKgM3, 1226.905, 0.05) && near(r134.cpJkgK, 1402.02, 0.5),
  'rho=' + (r134.densityKgM3 && r134.densityKgM3.toFixed(3)));

/* QA5 HIGH replay: Phase-2 vapor root must reject, never liquid. */
const vap = F.properties('r410a', { temperatureC: 80, pressurePa: 10000 });
chk('R410A 80C/10kPa Phase-2 vapor rejected', vap.ok === false && /phase index 2/.test(vap.error),
  vap.ok ? ('LEAKED rho=' + vap.densityKgM3) : vap.error.slice(0, 60));

/* QA6 replay: Phase-3 supercritical-liquid accepted as liquid-like. */
const sup3 = F.properties('water', { temperatureC: 120, pressurePa: 25000000 });
chk('Water 120C/250bar Phase-3 accepted rho 955.05', sup3.ok && near(sup3.densityKgM3, 955.05, 0.1),
  sup3.ok ? ('rho=' + sup3.densityKgM3.toFixed(2)) : sup3.error.slice(0, 60));
const stSup3 = F.state('water', { temperatureC: 120, pressurePa: 25000000 });
chk('state() Phase-3 label', stSup3.ok && stSup3.phase === 'supercritical-liquid', stSup3.phase || stSup3.error);
const stSup = F.state('r410a', { temperatureC: 100, pressurePa: 10000000 });
chk('state() Phase-1 label', stSup.ok && stSup.phase === 'supercritical', stSup.phase || stSup.error);

/* QA5 MEDIUM replay: explicit near-saturation deadband error. */
const dead = F.properties('r134a', { temperatureC: 39.388, pressurePa: 1000000 });
chk('R134a deadband explicit error', dead.ok === false && /within 0\.5 K/.test(dead.error) && !/not loaded/.test(dead.error),
  dead.ok ? 'UNEXPECTED OK' : dead.error.slice(0, 60));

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

/* Sim integration through the real seam. */
const sr = sim.computeConnections([], { fluidId: 'r134a', temperatureC: 20, pressurePa: 857610, flowM3h: 10 });
chk('sim.js R134a integration', sr.ok === true && sr.fluid.backend === 'coolprop' && near(sr.fluid.densityKgM3, 1226.905, 0.05),
  sr.ok ? ('rho=' + sr.fluid.densityKgM3.toFixed(1)) : sr.error);

/* CoolProp-off honesty (last: poisons the Node seam for this process). */
F.setCoolpropLoader(null);
const off = F.properties('r134a', { temperatureC: 20, pressurePa: 857610 });
chk('CP-off refrigerant honest failure', off.ok === false && /only from the CoolProp backend/.test(off.error),
  off.ok ? 'LEAKED' : off.error.slice(0, 60));

console.log(fails ? ('\nSMOKE-WASM: ' + fails + ' FAILURE(S)') : '\nSMOKE-WASM: ALL PASS');
process.exit(fails ? 1 : 0);
