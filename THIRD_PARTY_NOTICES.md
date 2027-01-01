# Third-party notices

Vendored (self-hosted, no CDN) libraries used by this app, pinned by
exact source. `public-assets/js/` holds byte-identical mirrors of the
served copies, locked by the SMALL-07 test in `tests/test-logic.js`.
Sourcing decision: `Assumptions.md` A49 (Phase 5).

## CoolProp — `js/coolprop.js` + `js/coolprop.wasm`

- Files: `coolprop.js` (60,911 bytes, Emscripten glue, ES module
  default-export factory), `coolprop.wasm` (6,544,434 bytes).
- Provenance: npm tarball `coolprop-wasm@6.6.0`
  (`https://registry.npmjs.org/coolprop-wasm/-/coolprop-wasm-6.6.0.tgz`),
  which repackages the official CoolProp JavaScript wrapper build
  (upstream: `CoolProp/CoolProp`, `wrappers/Javascript`). The glue's
  runtime version string reports `7.2.1dev`. CoolProp GitHub releases
  carry no JS/WASM assets; the official precompiled build is
  distributed from coolprop.org (SourceForge, 8.2.0 folder:
  `coolprop.wasm` ~10.2 MB + `coolprop.js` ~175 kB).
- License: MIT (CoolProp Team). Upstream license text:
  https://github.com/CoolProp/CoolProp/blob/master/LICENSE
- Citation: Bell, Wronski, Quoilin & Lemort, "The $\mathdefault{\\rmfamily
  CoolProp}$ fluid-property library…", *Industrial & Engineering
  Chemistry Research* 2014, 53 (6), 2498–2508.
  DOI: 10.1021/ie4033999.
- Known limitation of this pinned build (probed 2027-01-01 in Node):
  the HEOS pure-fluid API (`PropsSI`, `factory('HEOS', …)`) works —
  water, R134a, R410A, R32, R1234yf, ammonia, air, propane, … — but
  the INCOMP incompressible mixtures (`MEG[x]`, `PG[x]`, `CaCl2[x]`)
  and phase suffixes (`Water|liquid`) return `Infinity`/throw. The
  `js/fluids.js` rank-0 backend is capability-driven: those fluids
  fall through to the Melinder table backend until the official
  build (with INCOMP) is swapped in — a drop-in artifact swap, no
  code change (`|liquid` names are already tried second).

## PsychroLib — `js/psychrolib.js`

- File: `psychrolib.js` (51,395 bytes), version **2.5.0**, UMD
  (browser global `psychrolib`).
- Provenance: official source `src/js/psychrolib.js` from
  https://github.com/psychrometrics/psychrolib — deliberately NOT the
  third-party npm `psychrolib` package (A49).
- License: MIT, Copyright (c) 2018–2020 The PsychroLib Contributors;
  equation/coefficient copyright (c) 2017 ASHRAE Handbook —
  Fundamentals. Full text as shipped:

> The MIT License (MIT)
>
> Copyright (c) 2018-2020 The PsychroLib Contributors for the current
> library implementation. Copyright (c) 2017 ASHRAE Handbook —
> Fundamentals for ASHRAE equations and coefficients.
>
> Licensed under the MIT License.

- Citation: see the PsychroLib paper linked from the upstream README
  (ASHRAE 2017 Fundamentals, Chapter 1 psychrometric formulas).
- SI unit system is selected at runtime by `js/fluids.js`
  (`airProperties`): humidity ratio kg/kg, enthalpy J/kg,
  temperatures °C, pressure Pa as an explicit input.

## MIT permission summary (applies to both libraries above)

Permission is hereby granted, free of charge, to any person obtaining
a copy of this software and associated documentation files (the
"Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to
permit persons to whom the Software is furnished to do so, subject to
the condition that the above copyright notice and this permission
notice (for CoolProp: the upstream LICENSE) shall be included in all
copies or substantial portions of the Software. THE SOFTWARE IS
PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
