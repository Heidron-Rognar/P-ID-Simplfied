# Phase 4 — App wiring

**Status: ✅ Complete — slices 1–4 landed (2027-01-01, A44–A48/§63–§79).**
`js/adapter.js` owns one registry+scheduler per drawing: port/element/
scenario id scheme defined (B0-7), `loadDrawing()` clears on every
load path (B0-6), diff-based `refresh()` on edits/undo restores.
Slice 2 added element field properties with provenance, inspector
write-through (`setFieldValue`, legacy fallback), and sim-bar
scenario registration (B0-5; values survive drawing loads).
Slice 3 flipped the sim read path: `refreshLiveSimNow` reads all
seven scenario params back from the registry (A47/§72), with the
DOM widgets as validated fallback. Element `eng` reads stay on
`el.eng` (kept in sync by slice-2 write-through) — flipping those
is a separate later step if ever needed. Slice 4 (below) added the
metric/imperial display toggle. Remaining slices: none defined —
Phase 5 (registered calculations) is next per the phase plan.

Scope (per `DEPENDENCY_ENGINE_PLAN.md` + Phase 0 §6.4): one registry
per drawing owned by an adapter; `el.eng` backstops Primary Inputs,
derived values live only in the registry; inspector/sim-bar edits sync
through registry write paths; UI unit-system toggle (metric primary).

Non-negotiable wiring rules inherited from Phases 0–1 (see their
bugs.md):
- **Call `clear()` on every drawing load/replace** — element ids repeat
  across drawings; never let values survive under recycled ids.
- Undo/redo restore replaces the model from JSON snapshots: registry
  must resync/clear on restore, not replay edits. Shell edits already
  checkpoint via `editor.pushUndo()` (Phase 0 B0-2 fix) — keep that.
- Define the **port-property id scheme** (Phase 0 B0-7) and scenario
  input registration (B0-5) here.
- On `dispatch-budget-exceeded`, re-sync UI from registry state
  (dropped notifications are recorded in `listenerErrors`).
- If registry state is ever persisted, it needs its own schema
  version (today the registry is fully ephemeral).

## Bugs

**He-1 audit (2026-12-31, PR #38 pre-merge, Gemini-style repro pass):**
sync-fuzz oracle clean (2,000 random drawings, 0 bad) but targeted
hostile probes found: H1 a throwing `symbolId` getter aborted the
whole sync · H2 throwing `portsFor` dropped an element silently ·
H3 lone-surrogate uids failed the id codec and vanished · H4
duplicate ports dropped silently · H5/H8 the refresh signature
trusted desired state over actual registry state — after an
external unregister or a mid-apply failure, `refresh()` claimed
"unchanged" forever and never repaired · H6/H7 hostile array index
getters aborted the sync. Fix: per-element atomic sync with
recorded skips, `%uXXXX` codec fallback, safe per-index list
iteration, signature verified against registry state and
invalidated on any partial failure. Locks §63. H10 (hostile
`editor.elements` getter) already degraded to `{ok:false}` by design.

**He-Lite review (Gemini, PR #38):** verdict OK-to-merge as slice 1
after fixing: prototype-key port labels (`constructor`/`toString`
hit `Object.prototype` in the role tables — null-prototype now);
cross-drawing value leak (load A → load B → set value → Undo put
B's value on A's port — drawing-generation id + clear-on-refresh-
identity-change now); accepted residuals (values lost on
delete-then-undo / drawing replacement; ~4.5 ms/refresh at 1,000
elements; non-canonical hand-written ids now parse to null).
Locks §64. Gemini reported no user-visible breakage; file load,
autosave restore, Clear and Undo port counts verified in Chromium.

**Slice 2 semantics (2026-12-31, A45/§65):** field properties mirror
the range-filtered primary inputs (`valuesFor`); provenance is
value-vs-default, not storage presence. No registry constraints yet
and no scheduler runs on field writes (no calcs consume fields);
undo now restores field values via `el.eng` resync while port
values still re-register empty (A44 residual stands for ports).
Scenario inputs are app-level and survive drawing loads; the sim
still reads DOM inputs until slice 3 flips the read path. One
defect caught while writing the §65 locks: the refresh fast-path
verified only property ids, so `setFieldValue` + undo reproduced
the pre-write signature while the registry still held the undone
value — fast-path now verifies field values too (A45).

**Gemini slice-2 QA (PR #39, S2-01…S2-10, all fixed):** out-of-range
field writes split-brained `el.eng` vs registry (range →
constraints + `'value'` refusal codes the app fallback honors);
`createAdapter(throwProxy)` threw; refused `setFieldValue` leaked
undo checkpoints and empty `el.eng`; scenario type-drift
re-registered typed properties (stranding dependents) and refused
scenario writes mutated preserved state (resurrecting at load);
`__proto__` field keys diverged; defaultValue-only changes didn't
re-register; CSS cache unpinned. Fixes + locks §66. Carried
Phase-3 items: QA-01 (sim throwProxy params) and QA-07 (`traceFor`
after calc replace) remain open — separate follow-ups, not
slice-2 regressions. QA-03a/b verified already fixed (scheduler
running-guard refuses mid-run registration changes). PR #39
review follow-ups PR39-01…04 (throw-safe write paths, cap-60
checkpoint rollback, signature completeness) fixed same PR, locks
§67; QA-08 test hygiene (cwd-independent SMALL-07, adapter/
scheduler mirror coverage) fixed with §67.

**PR #39 final-review Lows (§68, `d94e745`):** throwing
`registerProperty` in `registerOneScenario` skipped state restore;
duplicate-top undo snapshot misclassified as a no-op pushUndo at
the 60-cap; null registry results breaking `applyModel` sync.
**Round 2 (§69, `56c7320`):** restoringDef on the throwing-register
path, head-identity cap-60 rollback detection, all four `applyModel`
null-guards, dead test line deleted. (Recorded here late — doc
drift caught by the 2027-01-01 full audit.)

**Gemini full audit Phase 0–4 slice 2 (2027-01-01, §70):** P4-CACHE
(High) — `adapter.js`/`app.js` `?v=` tags unbumped since `8c28949`
despite later commits, so returning users could run pre-§66–§69 JS
from the 1-hour cache; bumped (with `sim.js`/`equipment.js`/
`scheduler.js` for this round) in both `index.html` copies.
P4-01 (Medium, Slice-3 prerequisite) — `loadDrawing()` cleared the
registry but left scheduler calculations registered against vanished
properties; now `scheduler.clearCalculations()` runs before the
clear (calculations are drawing-scoped: re-register after load;
scenarios remain app-level and survive). P4-02 (Low) — redundant
second `loadDrawing()` of the same drawingId+signature is now a
verified no-op instead of a second clear+register. P4-03 (Low) —
inspector field + pump-curve parses are strict `Number` (empty is
NaN, never 0; trailing junk refused). P4-04 (Low) —
`FIELD_RANGES` lookups hasOwnProperty-guarded in shell and
`equipment.valueInRange` (prototype keys are junk = unconstrained).
Carried QA-01/QA-07 closed in their phase binders (§70).

**PR #40 QA scour (§71, Gemini re-audit of `858cb27`):** PR40-01
(Medium) — a `loadDrawing()` attempted while the scheduler was
mid-run recorded the refused `clearCalculations()` as a skip but
still wiped the registry, orphaning the running calc; now the load
aborts before any mutation (signature invalidated, drawing identity
preserved so the next sync retries). PR40-02 (Low) — whitespace-only
inspector/pump-curve text parsed as 0 via `Number('   ')`; empty
now means trim-empty. Cache tags re-bumped (`adapter.js` p4-v5,
`app.js` p4-v4). QA-07 no-owner trace fallback and the remaining
internal `parseFloat` SVG-attribute reads noted as accepted.

**Slice 3 semantics (2027-01-01, A47/§72):** scenario params are
registry-authoritative — sim-bar edits sync into the registry on
the existing listeners and `refreshLiveSimNow` reads them back via
`getScenarioValue` through strict type-validated helpers; a missing
adapter/scenario or throwing getter falls back to the DOM value
(failure-degraded, as slice 1 promised). PR #41 QA (S3-01…06, §73)
hardened the flip: registry-event subscription reflects
programmatic writes into the widgets and re-runs the sim, refused
edits snap back, direct registry writes harvest across
`loadDrawing`, reads gate on status + convert units, and
descriptors carry widget-domain constraints. Golden equivalence locked:
registry-read params produce byte-identical sim output to the old
DOM-literal params on the same fixture. `minorK` remains hardcoded
0 (no UI input, unregistered — unchanged).

Round-2 QA (S3-08…12, §74) hardened preservation to full fidelity:
the loadDrawing harvest now copies the whole live record (unit,
constraints, default, status) so externally unit-swapped scenarios
can never re-register under stale metadata; `setScenarioValue`
mirrors the live record it wrote; direct unregister is
authoritative deletion while error status and default-only
scenarios otherwise survive loads (adapter-caused orphans stay
recoverable, PR39-03); failed re-registrations are excluded from
`scenariosRegistered` and named in `skipped`; the unit:null read
contract is tightened (unit-bearing caller + unit-less record →
null) and `vol%` became a real dimensionless registry unit;
display-only rounding, enum set-equality, and honest stale-widget
documentation landed as polish.

Round-3 brute-force QA (S3-13…16, §75: 60k-op fuzzer, 355-pair unit
round-trip sweep, prototype-name matrix — all clean) closed the
last fidelity gaps: `unitKind` ('delta') and `classification`
('constant'/'reference') survive harvest/re-registration instead
of flattening to 'absolute'/'input'; orphaned scenarios recover
even without prior adapter state; `setScenarioValue` no longer
reuses policy-deleted stale state; hostile registry listings are
guarded everywhere. `deps.setStatus` takes no reason argument —
`statusReason` staying null in the registry is confirmed API
shape, not a regression.

Round-4 QA: **Approve** (4429689) — 60k-op fuzzer incl. delta/
constant/hostile listings at 0 drifts; the one prescribed nit
(as-written status mirroring in `setScenarioValue`, §76) landed
before merge.

**Slice 4 semantics (2027-01-01, A48/§77):** the sim-bar Units
toggle is display-only preference (persisted `pid-display-system`,
metric primary). Canonical storage (registry scenarios, `el.eng`,
sim inputs) never changes units; widgets, readout, inspector
fields/live line, pump-curve titles, and the dimension field
convert at the boundary via `PID_DEPS.convert`, and every write
path (slider sync, registration seeds, inspector write-through,
dimension edit, sim DOM fallbacks) converts display→canonical
first. Imperial slider bounds are shaved inside canonical
constraints (880 gpm ≈ 199.87 m³/h ≤ 200) so drag extremes cannot
epsilon-refuse; selects keep canonical values and convert labels
only; the canonical Cv field displays as Kv in metric mode.
Dead-state scenario widgets are now flagged (output `—` in danger
color, widget dimmed) with values retained as DOM fallback truth
(S3-12 closed). Canvas-rendered dimension text and DN
designations stay canonical — editor scope, documented in A48.
Metric-mode output is the identity conversion, byte-identical to
pre-toggle rendering. PR #42 QA (S4-01…05, §78) closed the fail-degrade range gate,
exact boot seeding, pump-table conversion, rounded/unit-aware
surfaces, and strict parses. Round-2 QA approved; the unit-aware dimension
min + toggle re-guard landed before merge (§79), remaining nits
accepted as documented-negligible.

Add entries here (symptom → cause → fix → test lock) in the
same commit as any fix.
