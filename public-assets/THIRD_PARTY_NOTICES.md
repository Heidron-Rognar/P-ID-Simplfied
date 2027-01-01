# Third-party notices

Vendored (self-hosted, no CDN) libraries used by this app, pinned by
exact source. `public-assets/js/` holds byte-identical mirrors of the
served copies, locked by the SMALL-07 test in `tests/test-logic.js`.
This notice file is itself mirrored at
`public-assets/THIRD_PARTY_NOTICES.md` so the deployed site carries
the license texts. Sourcing decision: `Assumptions.md` A49 (Phase 5).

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
- License: MIT. Full upstream text (CoolProp `LICENSE`, fetched
  2027-01-01):

> MIT License
>
> Copyright (c) 2012-2018 Ian H. Bell and other CoolProp developers
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.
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
  fall through to the Melinder table backend (`|liquid` names are
  already tried second). The official coolprop.org JS wrapper build
  (8.2.0; `coolprop.js` 175,186 B + `coolprop.wasm` 10,169,680 B,
  probed 2027-01-01) was evaluated as a swap candidate and rejected
  on evidence: its INCOMP surface is equally unusable — MEG/CaCl2
  mixtures return `Infinity`, PG answers pure-PG values at every
  fraction through `PropsSI` (a silent mixture error), and
  `factory('INCOMP', …)` rejects mixture names. The vendored build
  above is therefore retained and Melinder remains the glycol
  backend by decision (see Assumptions A49 slice-3 note). The
  capability-driven seam stays: any future build with working
  parametric INCOMP is adopted automatically, no code change.

## PsychroLib — `js/psychrolib.js`

- File: `psychrolib.js` (51,312 bytes), version **2.5.0**, UMD
  (browser global `psychrolib`).
- Provenance: the verbatim official release-tag file
  `src/js/psychrolib.js` at tag **2.5.0** (commit `fca789d`) from
  https://github.com/psychrometrics/psychrolib — deliberately NOT the
  third-party npm `psychrolib` package (A49). (QA2 correction: the
  previously vendored copy was taken from `master` while labelled
  2.5.0; it differed from the tag file only in three trivial hunks —
  a `require('./psychrolib.js')` doc comment, a
  `PSYCHROLIB_TOLERANCE` stub declaration, and a `var HumRatio`
  declaration — with identical numerics. The tag file is now pinned
  verbatim for an immutable, reproducible source.)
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
