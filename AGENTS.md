# AGENTS.md — P&ID Simplified

## Goal

Turn this P&ID editor into an HVAC multi-sim: rearrange chillers and pumps
(series or parallel), change room design conditions, and see results live.
Fluid and moist-air properties come from CoolProp. Build in stages; this
file covers stage 1.

The universal dependency engine is governed by
`DEPENDENCY_ENGINE_PLAN.md`: property registry, dependency graph,
change propagation, calculation scheduler, and traceability as
separate subsystems, built in its phases (Phase 0 inspection first,
generic demonstration graph before any HVAC calculation modules).
Its classifications (Primary Input / Derived / Reference / Constant)
map onto the property map in `Research.md`; do not hardcode
HVAC-specific relationships into the engine core, and do not embed
dependency logic in canvas components.

## Working principle: KISS

Keep it simple. Prefer the smallest change that solves the stated
problem: no speculative generality, no new abstractions or
dependencies, no features beyond the current phase's scope. Plain
HTML/CSS/JS with no build step stays that way unless the user
explicitly agrees otherwise. If two approaches work, take the simpler
one — and if a design needs a long explanation, simplify the design.

## Working principle: no promises until testing

Don't promise behaviour you haven't tested. Claims like "works",
"never throws", "is fast" or "is correct" may only be stated after a
test or probe has actually checked them — in docs, comments, commit
messages and chat replies alike — and should name the check backing
them ("locked by §11b", "probe: 200 random graphs"). Unverified
expectations must be labelled as such ("expected — to verify"),
never written as fact.

Why: Phase 2 shipped two such promises — "build never throws" and
"cycles are loop paths" — that adversarial probes broke on first
contact (phase-2 bugs B2-1, B2-2). A promise without a test is a bug
waiting for its audit. When a claim turns out wrong: fix the code
and the claim in the same commit, and log it in the phase's
`bugs.md`.

## Engineering principles

These sharpen judgment; they do not replace it. When principles
conflict, rank them: (1) safety/correctness of the engineering
result, (2) honesty/explicitness, (3) simplicity/speed. If a
principle does not apply to a change, note why in one line (commit or
PR description) instead of ignoring it silently.

- No naked numbers: every quantity states its unit, and temperature
  is not a temperature difference. Conversions are explicit, never
  silent.
- Missing is not zero: unknown or missing input fails loudly with a
  reason. Never substitute a plausible value — and never silently
  swap in water for an unsupported fluid.
- Every result is explainable: traceable to its inputs, formula, and
  assumptions ("how was this number obtained?" must have an answer).
- Sanity-check like an engineer: dimensions, limiting cases (zero
  flow, shutoff head), order of magnitude. A test is a claim — treat
  it as evidence, not decoration.
- One source of truth per value: exactly one authoritative home;
  everything else derives from it.
- Prove each brick first: small verified steps before stacking; no
  next-phase work on an unverified base.
- Layers stay separate: canvas draws, registry remembers, graph
  orders, solver calculates, modules hold engineering relationships.
  Physics comes from structured data, never from artwork.
- Name things honestly: a typical default is labelled as such, never
  dressed up as certified data.
- Reversible beats clever: prefer boring, undoable solutions and
  keep future options open.

## Repo facts

- Plain HTML/CSS/JS. No build step, no dependencies.
- Logic modules expose `window.PID_*` and `module.exports`. Keep
  calculation code DOM-free.
- Element: `{uid, symbolId, ..., ports?, system}`. Connection:
  `{fromEl, fromPort, toEl, toPort, system}`; `toEl` may be null
  (floating connections may carry `endX`/`endY`).
- Read ports with `editor.portsFor(el)`.
- `loadJSON` (in `js/editor.js`) sanitises known fields via whitelist
  handling, and preserves unknown/extension fields via
  `copyUnknownFields`. Add any new modelled field to the handled/
  sanitised set in `loadJSON` (with a test) rather than letting it ride
  along unvalidated.
- When you change a script, bump or add its `?v=` in `index.html`.
- Tests: `node tests/test-logic.js`.
- Phase binders live in `docs/phases/phase-<N>/` (start at
  `docs/phases/README.md`). Before modifying a phase's code, read its
  `README.md` + `bugs.md`; when fixing a bug, add a `bugs.md` entry in
  the same commit (symptom → cause → fix → test lock).

## Calculation changes: Formula.md + Assumptions.md (mandatory)

Whenever a change touches calculations — formulas, fluid/moist-air
property calculations, equipment models or data, K factors, hydraulic or
thermal calculations, or solver/simulation behaviour — update
`Formula.md` and `Assumptions.md` in the same commit:

- `Formula.md`: an entry for every formula used (equation, variables with
  units, reference, implementing file/function).
- `Assumptions.md`: an entry for every assumption and default engineering
  value introduced (basis/source, flagged **VERIFY** where the user must
  confirm typical/default data).

The goal is that the user can verify all engineering from those two files
alone. Keep `Research.md` in sync in the same commit whenever a
property is added, removed, reclassified (User Input / Affected /
Constant), or its dependencies/status change — it is the anti-staleness
map: an Affected property whose upstream input changed must recalculate,
and the register records which properties can currently go stale.

## Stage 1

This file covers stage 1 only. Build in stages: deliver and validate each
stage before expanding scope into later stages, which will be specified
separately.
