/* Engineering calculations — extension seam for FUTURE releases.
 *
 * Intentionally small and framework-agnostic: this module depends only on
 * plain numbers, so the same code runs in the browser, in Node-based tests,
 * and inside a WebView when this P&ID editor is wrapped for an Android APK
 * (Cordova / Capacitor). Nothing here touches the DOM or the editor — UI code
 * will call into PID_CALC and surface results in the inspector / a results panel.
 *
 * The functions below are real, working helpers intended to grow into the full
 * "calculations" feature (line sizing, relief load, control-valve Cv, etc.).
 */
(function (global) {
  'use strict';

  function pipeVelocity(flowM3h, diaMm) {
    var area = Math.PI * Math.pow(diaMm / 1000 / 2, 2);   // m^2
    var flowM3s = flowM3h / 3600;
    return area > 0 ? flowM3s / area : 0;                  // m/s
  }

  // Reynolds number for a liquid (density kg/m^3, viscosity mPa·s).
  function reynolds(flowM3h, diaMm, density, viscosity_mPas) {
    var v = pipeVelocity(flowM3h, diaMm);
    var mu = viscosity_mPas / 1000;                        // Pa·s
    return (density * v * (diaMm / 1000)) / (mu || 1e-9);
  }

  // Orifice differential pressure (kPa) for a given Cv and flow (m^3/h, liquid).
  function orificeDp(flowM3h, cv) {
    if (!cv) return 0;
    var q = flowM3h;
    return (q / cv) * (q / cv) / 36.13;                    // kPa (simplified liquid)
  }

  /* Darcy friction factor (Haaland 1983 approximation to Colebrook):
   *   1/sqrt(f) = -1.8 · log10[ (ε/D / 3.7)^1.11 + 6.9/Re ]
   * Re: Reynolds number [-], diameterMm/roughnessMm in mm.
   * Returns null for invalid input (non-positive Re or diameter). */
  function frictionFactor(reynoldsNumber, diameterMm, roughnessMm) {
    var Re = +reynoldsNumber, D = +diameterMm, eps = Math.max(0, +roughnessMm || 0);
    if (!Number.isFinite(Re) || !Number.isFinite(D) || Re <= 0 || D <= 0) return null;
    var term = Math.pow((eps / D) / 3.7, 1.11) + 6.9 / Re;
    return Math.pow(-1.8 * Math.log(term) / Math.LN10, -2);
  }

  /* Straight-pipe pressure drop (Darcy–Weisbach + optional minor losses):
   *   Δp = ( f·L/D + ΣK ) · ρ·v²/2
   * Inputs: flowM3h [m3/h], diameterMm [mm] (treated as internal diameter),
   * lengthM [m], roughnessMm [mm], density [kg/m3],
   * dynamicViscosity [Pa·s], minorK [-] (sum of minor-loss coefficients,
   * default 0 = straight pipe only). Returns null on invalid input. */
  function pipePressureDrop(input) {
    if (!input) return null;
    var flowM3h = +input.flowM3h, diaMm = +input.diameterMm, lengthM = +input.lengthM;
    var rho = +input.density, mu = +input.dynamicViscosity, minorK = +input.minorK || 0;
    if (!(flowM3h > 0) || !(diaMm > 0) || !(lengthM >= 0) || !(rho > 0) || !(mu > 0)) return null;
    var velocity = pipeVelocity(flowM3h, diaMm);
    var D = diaMm / 1000;
    var Re = rho * velocity * D / mu;
    var f = frictionFactor(Re, diaMm, input.roughnessMm);
    if (f == null) return null;
    var pressureDropPa = (f * lengthM / D + minorK) * rho * velocity * velocity / 2;
    return { velocityMps: velocity, reynolds: Re, frictionFactor: f,
      pressureDropPa: pressureDropPa, pressureDropKpa: pressureDropPa / 1000 };
  }

  var api = { pipeVelocity: pipeVelocity, reynolds: reynolds, orificeDp: orificeDp,
    frictionFactor: frictionFactor, pipePressureDrop: pipePressureDrop };
  global.PID_CALC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
