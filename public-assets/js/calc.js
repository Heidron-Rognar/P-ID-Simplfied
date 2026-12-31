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

  /* Mean velocity [m/s]. Returns null for impossible inputs
   * (negative/non-finite flow, non-positive/non-finite diameter)
   * instead of silently returning a signed or infinite velocity. */
  /* Strict numeric input (EQ-01/EQ-02): only genuine finite numbers
   * pass. Unary + silently turned null/""/false/[] into 0 (missing
   * became zero, against AGENTS.md) and THREW on Symbols/hostile
   * objects. NaN propagates into the existing finite checks → null. */
  function strictNum(v) { return typeof v === 'number' ? v : NaN; }

  function pipeVelocity(flowM3h, diaMm) {
    var q = strictNum(flowM3h), d = strictNum(diaMm);
    if (!Number.isFinite(q) || !Number.isFinite(d) || q < 0 || d <= 0) return null;
    var radius = d / 1000 / 2;   // m
    var area = Math.PI * radius * radius;   // m^2
    var v;
    if (Number.isFinite(area) && area > 0) {
      v = (q / 3600) / area;
    } else {
      /* QA round: d=1e160 mm squares the radius past 1e308, so the
       * naive area is Infinity and v collapsed to a false 0. Divide
       * by the radius twice instead — same quotient, no intermediate
       * overflow (result may legitimately underflow toward 0 only
       * when the true velocity is below double range). */
      v = ((q / 3600) / Math.PI) / radius / radius;
    }
    return Number.isFinite(v) ? v : null; /* overflow/underflow (area→0) degrades to null, never Infinity/NaN (R5) */
  }

  // Reynolds number for a liquid (density kg/m^3, viscosity Pa·s —
  // the same unit pipePressureDrop/fluids use; BF-14 unified the
  // former mPa·s signature with Formula F2). Returns null for
  // non-positive/non-finite viscosity or result — invalid viscosity
  // must fail loudly, never silently substitute 1e-9.
  function reynolds(flowM3h, diaMm, density, viscosityPascalSeconds) {
    var v = pipeVelocity(flowM3h, diaMm);
    var mu = strictNum(viscosityPascalSeconds);                       // Pa·s
    var rho = strictNum(density);
    if (v == null || !(mu > 0) || !Number.isFinite(mu) || !(rho > 0) || !Number.isFinite(rho)) return null;
    var re = (rho * v * (diaMm / 1000)) / mu;
    return Number.isFinite(re) ? re : null;
  }

  // Orifice/control-valve differential pressure (kPa) for a given Cv
  // and flow (m^3/h), F8 US-Cv equation at SG = 1 (liquid):
  //   Δp[psi] = (Q_gpm / Cv)^2, Q_gpm = Q_m3h × 4.40287; kPa = psi × 6.894757.
  // Returns null for invalid flow/Cv (non-finite, negative flow, Cv ≤ 0).
  function orificeDp(flowM3h, cv) {
    var q = strictNum(flowM3h), c = strictNum(cv);
    if (!Number.isFinite(q) || !Number.isFinite(c) || q < 0 || c <= 0) return null;
    var qGpm = q * 4.40287;
    var dp = Math.pow(qGpm / c, 2) * 6.894757;               // kPa
    return Number.isFinite(dp) ? dp : null; /* overflow degrades to null (R5) */
  }

  /* Darcy friction factor by regime (Formula.md F3, Assumptions A20):
   *   laminar (Re ≤ 2300):      f = 64 / Re
   *   transitional (2300–4000): linear blend laminar → Haaland
   *   turbulent (Re > 4000):    Haaland 1983: 1/sqrt(f) =
   *                             -1.8 · log10[ (ε/D / 3.7)^1.11 + 6.9/Re ]
   * Re: Reynolds number [-], diameterMm/roughnessMm in mm.
   * Returns null for invalid input (non-positive/non-finite Re or
   * diameter, roughness term ≥ 1, non-finite result). Applying Haaland
   * unconditionally hits a singularity at term = 1 (smooth pipe,
   * Re ≈ 6.9) and under-predicts laminar friction by orders of
   * magnitude — hence the regime branches. */
  function frictionFactor(reynoldsNumber, diameterMm, roughnessMm) {
    var Re = strictNum(reynoldsNumber), D = strictNum(diameterMm);
    /* Roughness: omitted (null/undefined) means smooth (ε = 0, the
     * historic default); present-but-invalid (NaN, non-finite,
     * negative, junk string) is rejected instead of silently
     * becoming a smooth pipe. */
    var eps;
    if (roughnessMm == null) eps = 0;
    else { eps = strictNum(roughnessMm); if (!Number.isFinite(eps) || eps < 0) return null; }
    if (!Number.isFinite(Re) || !Number.isFinite(D) || Re <= 0 || D <= 0) return null;
    if (Re <= 2300) { var lam0 = 64 / Re; return Number.isFinite(lam0) ? lam0 : null; } /* subnormal Re overflow guard (audit R22) */
    var term = Math.pow((eps / D) / 3.7, 1.11) + 6.9 / Re;
    if (!(term > 0) || term >= 1) return null;
    var haaland = Math.pow(-1.8 * Math.log(term) / Math.LN10, -2);
    if (!Number.isFinite(haaland) || haaland <= 0) return null;
    if (Re >= 4000) return haaland;
    var laminar = 64 / Re;
    var blended = laminar + (haaland - laminar) * (Re - 2300) / 1700;
    return Number.isFinite(blended) ? blended : null; /* audit R22: blend must stay finite */
  }

  /* Straight-pipe pressure drop (Darcy–Weisbach + optional minor losses):
   *   Δp = ( f·L/D + ΣK ) · ρ·v²/2
   * Inputs: flowM3h [m3/h], diameterMm [mm] (treated as internal diameter),
   * lengthM [m], roughnessMm [mm], density [kg/m3],
   * dynamicViscosity [Pa·s], minorK [-] (sum of minor-loss coefficients,
   * default 0 = straight pipe only). Returns null on invalid input. */
  function pipePressureDrop(input) {
    if (!input) return null;
    var flowM3h, diaMm, lengthM, rho, mu, minorK, roughnessMm;
    try {
      flowM3h = strictNum(input.flowM3h); diaMm = strictNum(input.diameterMm); lengthM = strictNum(input.lengthM);
      rho = strictNum(input.density); mu = strictNum(input.dynamicViscosity);
      minorK = input.minorK === undefined ? 0 : strictNum(input.minorK);
      roughnessMm = input.roughnessMm;
    } catch (e) { return null; } /* hostile input objects (throwing getters) degrade to invalid pipe inputs */
    if (!(flowM3h > 0) || !(diaMm > 0) || !(lengthM >= 0) || !(rho > 0) || !(mu > 0) ||
        !Number.isFinite(flowM3h) || !Number.isFinite(diaMm) || !Number.isFinite(lengthM) ||
        !Number.isFinite(rho) || !Number.isFinite(mu)) return null;
    if (!Number.isFinite(minorK) || minorK < 0) return null; /* negative minor loss = energy creation */
    var velocity = pipeVelocity(flowM3h, diaMm);
    if (velocity == null) return null;
    var D = diaMm / 1000;
    var Re = rho * velocity * D / mu;
    var f = frictionFactor(Re, diaMm, roughnessMm);
    if (f == null) return null;
    var pressureDropPa = (f * lengthM / D + minorK) * rho * velocity * velocity / 2;
    if (!Number.isFinite(velocity) || !Number.isFinite(Re) || !Number.isFinite(f) || !Number.isFinite(pressureDropPa)) return null; /* intermediate overflow (laminar f·L/D, huge ΣK) must not leak Infinity into totals (R5) */
    return { velocityMps: velocity, reynolds: Re, frictionFactor: f,
      pressureDropPa: pressureDropPa, pressureDropKpa: pressureDropPa / 1000 };
  }

  var api = { pipeVelocity: pipeVelocity, reynolds: reynolds, orificeDp: orificeDp,
    frictionFactor: frictionFactor, pipePressureDrop: pipePressureDrop };
  global.PID_CALC = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
