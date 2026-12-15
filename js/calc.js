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

  var api = { pipeVelocity: pipeVelocity, reynolds: reynolds, orificeDp: orificeDp };
  global.PID_CALC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
