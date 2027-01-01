# Phase 0 — bug & trap registry

Bugs/traps *found during* Phase 0 (mostly pre-existing code), and where
each was fixed. Read before touching editor duplicate/undo/load paths.

## Fixed

- **B0-1 `duplicate()` dropped engineering data.** Copying an element
  lost `engType` and `eng` overrides. → Fixed: carries `engType` +
  deep-cloned `eng` (`4457462`, tests §10j).
- **B0-2 Shell edits bypassed undo.** Inspector writes (tag/label/
  rotation/position, eng fields, pump-curve points) and arrow-key
  nudges in `js/app.js` mutated elements with no undo snapshot. →
  Fixed: `editor.pushUndo()` checkpoint before each mutation
  (`4457462`, §10j).
- **B0-3 `valuesFor` coerced junk overrides to numbers.** `el.eng`
  values `null`/`''` became `0`, `'25'` became `25` via unary `+`. →
  Fixed: only finite numbers admitted; rest fall back to type
  defaults (`4457462`, §10j).
- **B0-4 `el.eng`/`engType` unvalidated on load.** Garbage shapes rode
  through `loadJSON` via `copyUnknownFields`. → Fixed: modelled fields
  joined the sanitised set (string/plain-object checks), unknown
  extensions still preserved (`4457462`, §10j).

## Phase 4 decisions (B0-5…B0-7 — all resolved)

- **B0-5 Scenario inputs are DOM state.** Sim-bar inputs live in the
  shell, not saved JSON, so they cannot be registered properties yet.
  Needs the Phase 4 decision (adapter supplies them per run until then).
  *Update (Phase 4 slice 1, A44): the `scenario:<name>` id namespace
  is defined. **Resolved (Phase 4 slice 2, A45/§65):** sim-bar inputs
  register as scenario properties through the adapter and survive
  drawing loads; the sim read path flips in slice 3.*
- **B0-6 Element ids repeat across drawings.** `el1`, … recur per
  drawing. Registry side exists (`clear()`); drawing-load wiring is
  Phase 4 — load **must** clear, never just mark stale.
  *Resolved (Phase 4 slice 1): `adapter.loadDrawing()` clears before
  registering and the shell calls it after every loadJSON/clear;
  §62 lock.*"
- **B0-7 No port-property id scheme.** Ports have no property ids yet
  (`Research.md` names this the first next step — Phase 4 naming).
  *Resolved (Phase 4 slice 1): scheme defined in `js/adapter.js`
  (`port:<enc(uid)>:<enc(portId)>`, el:/scenario: siblings), §62 lock.*"

## Tertiary audit batch 2 (2026-12-31, §12b) — Gemini report items

- **CRIT-06 / SEMI-02 `loadJSON` junk numerics + reference aliasing.**
  Symptom: file values `x:null, y:'abc', w:'wide', h:NaN` were stored
  verbatim; `eng` objects and unknown extension fields were stored
  by reference (mutating the source object after load mutated the
  drawing); `toJSON()` returned live arrays (pushing to the result
  grew the drawing). Cause: raw `x: e.x` copies, `w: e.w || 80`
  truthiness, `el.eng = e.eng`, shallow `copyUnknownFields`, live
  references in `toJSON`. Fix: finite-number sanitisation for
  x/y/w/h/ports (existing house style), `snapRotation()`, port dir
  whitelist (N/E/S/W), `deepCopyValue()` (JSON round-trip; editor
  state is JSON-safe — undo snapshots already rely on it) for eng,
  unknown fields and `toJSON` output. Test lock: §12b.
  Commit: this commit.
- **SEMI-06 Dimension anchor segment overflow.** Symptom: an anchor
  with `segment: 9` on a 2-segment route silently detached to the
  stored coordinates (no crash — verified by probe). Fix:
  `_resolveDimensionPoint` clamps the segment to the last segment
  and persists the clamp, so the anchor stays attached and saved
  files self-heal. Test lock: §12b (real pump→chiller route).
  Commit: this commit.
- **SEMI-03 Arbitrary-angle rotation silently wrong.** Symptom: a
  hand-edited `rotation: 45` rendered rotated (SVG transform) but
  `portWorld` returned the unrotated offset and `rotateDir`
  returned `undefined`, so connections routed to wrong points. The
  UI only offers 0/90/180/270 (app.js dropdown) and Manhattan
  routing is quarter-turn by design. Fix: `snapRotation()` at load;
  nearest-quarter-turn snapping + non-finite guards in
  `rotateDir`/`rotatePoint`. Test lock: §12b. Commit: this commit.
- **SEMI-01 Palette HTML injection surface + no CSP.** Symptom:
  palette built symbol names into `innerHTML` unescaped (latent —
  library data is authored in-repo); `_headers` carried no CSP.
  Fix: `escapeHtml(s.name)` in `buildPalette`; `_headers` gains CSP
  (`script-src 'self'` — verified against sources: no inline
  handlers, no `eval`, no external fetches in js/ or index.html;
  NOT browser-tested in the sandbox — check console on first
  deploy) plus nosniff/framing/referrer/permissions headers.
  Commit: this commit.
- **SEMI-08 Pump-curve editor silent reject.** Symptom:
  `pcSavePoints` dropped invalid curve points with no feedback
  (the input just snapped back). Fix: `setStatus(...)` states the
  rules (flow ≥ 0, head ≥ 0, one head per flow value) and that the
  previous curve was kept. App-layer only — no headless lock;
  verified by code read (labelled unverified per the no-promises
  rule). Commit: this commit.
- **SMALL-06 `tintWhite` colour parsing.** Symptom: `#fff` tinted
  to `#e0e2ff`, `rgb(200,0,0)` to `#e0e0e0` (parseInt accidents).
  Fix: `#rgb` expansion, `#rrggbb`, `rgb()` parsing; unparseable
  colours returned unchanged instead of silently greying.
  Test lock: §12b. Commit: this commit.
- **SMALL-07 Whole repo was the web root.** Symptom:
  `assets.directory = "."` published docs/tests/tools/assets
  sources and ZIPs. Fix: `public-assets/` allowlist (index.html,
  _headers, css/, js/) byte-copied from sources, locked by the §12b
  sync test; `_headers` sets no-cache HTML + 1 h/SWR for css/js
  (relying on `?v=` busting). See `docs/phase-0-deploy.md`. The
  deploy itself was not run from the sandbox. Commit: this commit.
- **CRIT-07 (app half) Sim items never carried connection system.**
  Symptom: `refreshLiveSim` built sim items without `system`, so
  the batch-1 electrical skip in `computeConnections` had nothing
  to key on from the app. Fix: `system: c.system` pass-through.
  Commit: this commit. (Hydraulics half: phase-5 bugs.md.)
- **SEMI-07 Dependencies/graph unwired; sim-bar state not
  persisted.** Verified as stated — already tracked as B0-5/B0-6
  (Phase 4 adoption). No change this batch; audit loop closed by
  reference.
- **SEMI-04 Micro-jog double-count: REFUTED by probe.** Two facing
  ports 30 px apart route to 2 straight points (simplify collapses
  the collinear stubs crossing each other); `bendWeight = 0`. No
  phantom bends in the aligned case. (Related: non-finite route
  points yield 0 bends silently in `bendWeight` — app inputs are
  editor-routed finite points; noted, not changed.)

## Sonnet tertiary audit batch B (2026-12-31, §13B) — editor persistence & fit

- **F18 loadJSON half-loaded, then threw.** Symptom: `{elements:
  [valid, null]}` threw mid-map — element list emptied, sheetScale
  reset, undo already pushed; app showed a bare alert over a
  mutated drawing. Cause: in-place mutation while mapping.
  Fix: build-then-swap — all collections map into locals first
  (id counters seeded past the highest explicit suffix in the
  file), committed only on complete success; one undo checkpoint
  per load. Legacy connections without stored port ids are kept
  verbatim (toJSON omits unspecified ports). Lock: §13B.
  Commit: this commit.
- **ID collisions (E2/E3, part of F18).** Explicit `el1` plus a
  missing uid minted a second `el1`; duplicate explicit ids passed
  through unchanged. Fix: counter seeding + seen-set minting with
  renumber warnings. Lock: §13B.
- **Orphan connections persisted (E4, part of F18).** Connections
  to ghost elements/ports lingered undrawable and polluted sim
  inputs. Fix: dropped at load with a status warning. Lock: §13B.
- **Crafted system names (Low).** `SYSTEM_MAP` was a plain object:
  `__proto__`/`toString` read as inherited members and were
  accepted as systems end-to-end. Fix: null-prototype map.
  Lock: §13B.
- **addConnection duplicates (Low).** The same pair (either
  direction) stacked silently; topology/sim double-charged
  lengths. Fix: rejected via `return false` before any undo push.
  Lock: §13B.
- **Multi-select rotate no-op (E9).** `rotateSelected` used
  `selectedId` only. Fix: rotates all `selectedIds`, one undo
  step. Lock: §13B.
- **Escape mid-drag lost the undo entry (Low).** `_onUp` pushes
  undo only on drop, so Escape left the object moved with no undo.
  Fix: `cancelDrag()` restores the pre-drag snapshot (keyboard
  wiring in batch C). Lock: §13B (editor half).
- **fit() sheet-scale shrink + rotation-blind bounds (Low).**
  Symptom: zoom × 50/sheetScale (5% at 1:1000); bounds ignored
  element rotation. Fix: zoom from drawing-vs-viewport only;
  rotation-aware corners for fit and the marquee hit test.
  Lock: §13B.
- **Unknown-symbol elements vanished in render (F20, editor
  half).** Elements whose symbol failed to resolve were skipped
  silently. Fix: dashed '?' placeholder, still selectable. Load
  side (80×80 + warning) locked in §13B; render path is DOM-only.
  Inspector guard: batch C.

## Sonnet tertiary audit batch C (2026-12-31, §13C) — shell: exports, animation, keyboard, type reset

- **F02 Type change inherited previous type's values.** Symptom:
  switching a component type kept old `eng` numerics (seeded only
  when absent); `valuesFor` overlaid them onto the new type's
  defaults. Fix: handler resets `el.eng` via
  `EQUIP.defaultValues(newType)` (deep copy, batch A); auto/none
  delete `el.eng`. Lock: §13C (mechanism; handler is DOM-only).
  Commit: this commit.
- **F08 Exports were viewport-only.** Symptom: SVG export forced
  1200×800 with the live pan/zoom transform baked in; PNG stretched
  to a fixed 1600×1067 canvas; print showed the current view.
  Fix: `exportSVG` drops the viewport transform and spans content
  bounds (rotation-aware; width 1600, height by aspect); PNG
  rasterises at natural size with `onerror` + object-URL revoke;
  `beforeprint` fits the drawing, `afterprint` restores the view.
  Lock: §13C. Commit: this commit.
- **Animation direction used drawing order (F11).** `simTick` used
  velocity magnitude + `conn.reversed`. Fix: solved
  `flowSignsByConnection` (batch A, A39) drives direction; manual
  reverse-arrow is fallback only. DOM-only, no headless lock.
- **Per-pointermove full recompute (Medium).** `updateStatus` →
  `refreshLiveSim` ran `computeSystem` on every drag move event.
  Fix: rAF coalescing wrapper (`refreshLiveSimNow` body
  unchanged). DOM-only.
- **Keyboard guards (Lows).** Ctrl+Shift+Z triggered undo (key
  lowercased); Ctrl+R/+/-/arrows fired alongside browser
  shortcuts; Escape nulled `_drag`, stranding mid-drag state.
  Fix: Shift+Z = redo; ctrl/meta guards on r/±/arrows; Escape
  calls `cancelDrag()` (batch B). Arrow nudges and Ctrl+D /
  toolbar duplicate now act on the whole selection
  (`duplicateSelection`, one undo step, via new `_insertElement`
  core — `addElement` semantics unchanged). Lock: §13C.
- **Unknown-symbol inspector crash (F20, app half).** Inspector
  dereferenced `sym.name`/`sym.desc` unguarded. Fix: guarded with
  placeholder text + `escapeHtml`. DOM-only.
- **Symbol scripts unversioned (F25, Low).** symbols/legacy/
  equinor/iso scripts had no `?v=` while CSS/JS cache 1h+SWR.
  Fix: `?v=20261231-tertiary-v2` on all edited scripts + symbols.
- **Flow slider max 50 m³/h (Low).** Raised to 200.
- **Contrast + reduced motion (Lows).** `--muted` darkened
  (#777164 → #6a6455); `prefers-reduced-motion` CSS added and
  `simTick` no longer advances dash offsets under it.
- **README deploy wording (Hydrogen OPEN-09).** Root-deploy
  instructions were stale vs `public-assets/`. Both paragraphs
  updated; the suite sync test guards drift. Commit: this commit.

## Sonnet tertiary audit batch D (2026-12-31, §13D) — autosave, palette keyboard, attribution, CI

- **F09 No autosave (High).** Symptom: refresh/crash lost the
  whole sheet. Fix: debounced localStorage autosave
  (`pid-autosave-v1`) on every editor change, restored at startup
  with a status note; corrupted autosaves discarded silently;
  storage failures (private mode/quota) degrade to the previous
  behaviour. No `beforeunload` prompt — autosave covers it.
  README updated (blank-sheet contract changed). DOM-only, no
  headless lock (toJSON/loadJSON round-trip already locked §4).
  Commit: this commit.
- **Palette keyboard access (Medium).** Palette items were
  mouse-only divs. Fix: `tabindex=0` + `role=button` +
  aria-label; Enter/Space activates placement via a shared
  `activatePaletteItem`. DOM-only.
- **Attribution did not travel (Medium).** ISO symbol artwork is
  CC BY-SA 4.0 (`assets/pfd-studio/ATTRIBUTION.md`); exports
  carried no credit. Fix: `exportSVG` prepends an XML comment
  naming the dataset, authors and licence. Lock: §13D. (PNG
  rasters cannot carry the comment; SVG is the vehicle.)
- **No CI (Medium).** Fix: `.github/workflows/tests.yml` runs the
  logic suite on push/PR. UI tests still absent — noted, not
  solved here.
- **Routing simplify reversal stub: REJECTED (verified).**
  Sonnet proposed removing the simplify stub; probe route
  (0,0)E→(30,10)W: current points Manhattan 76 (stub path) vs 40
  without. Removing the stub reintroduces 180° reversal segments
  (phantom bends) at facing ports — the stub is load-bearing.
  No change.
- **Palette filter misclassification (Low): verified acceptable.**
  Re-probed all 500 symbols: the only category contradictions are
  gauge/rotameter symbols filed under "Imported Valves" —
  classified measuring, correct by function. Heuristic order kept.
- **Remaining Sonnet items verified no-change / by design:**
  unused deps/graph until Phase 4 (documented roadmap); valve
  opening states + port-identity graph (Phase 5/B0-7, logged in
  batch A); focus-after-placement nit (no concrete defect found
  on code read; not chased). Hydrogen OPEN-01…10 remain Phase
  3–5 scope as previously recorded.

## Hydrogen round 3 batch F (2026-12-30, §14F/§14G) — canvas, exports, symbols, shell UI

- **APP-01 PD solves mislabelled "parametric curve".** sim.js
  returns source `pd-fixed-flow` for PD fixed-flow solves (A14),
  but app.js only recognised the retired `pd-constant` label and
  fell through to "parametric curve". Fix: map `pd-fixed-flow` →
  "PD fixed flow" (old label kept for the legacy source string).
  DOM-bound readout; the sim-side source value is locked in §13A.
- **SYM-01 Equinor ink invisible on dark themes.** 55 equinor
  symbols fill with #231f20, which colorizeMarkup's dark-ink
  regex (#000/#111/black) missed — near-black on dark canvas.
  Fix: #231f20 joins the dark alternation (attribute + style
  forms). Lock: §14G.
- **SYM-02 "27 ISO symbols broken in palette": REJECTED
  (verified).** Only 54 symbols define any internal SVG ids (all
  equinor `id="Symbol"`); ISO symbols define none and reference
  PID_ISO_DEFS patterns/markers, which resolve document-wide from
  the defs the editor injects into the canvas <defs> at startup —
  palette thumbnails live in the same document. No change.
- **SYM-03 Palette duplicate ids.** Canvas scopes ids when
  `sym.scopeSvgIds`; the palette did not, emitting 54×
  id="Symbol" into the DOM. Fix: buildPalette scopes via
  Editor.scopeSvgMarkupIds with a per-symbol `pal-<id>-` prefix
  (external ISO refs untouched). Lock: §14G (scoper mechanism).
- **CAN-01 Exports cropped dimensions/labels/text.** _contentBounds
  used element corners + connection points + text anchors only —
  an offsetY=-200 dimension (line at y=-100) exported with
  minY=60. Fix: bounds now mirror fit(): unrotated label boxes,
  text extents, dimension endpoints + offset line points.
  Lock: §14G.
- **CAN-02 Exports leaked selection artwork.** Dashed orange
  selection boxes / orange selected-pipe stroke were cloned into
  exports (drawn without classes, so nothing to strip). Fix:
  exportSVG saves the selection, clears it, renders, clones, then
  restores it exactly (try/finally). Lock: §14G (fixture-state
  capture) + §4/§13D stubs updated for render-in-export.
- **CAN-03 fit() rotated label bounds.** fit() rotated the label
  point (RT.rotatePoint) while render() draws labels unrotated
  into elsG — fit expected (84,140), render drew (140,196).
  Fix: fit uses the unrotated position. Lock: §14G (view.x
  matches the unrotated-label geometry exactly).
- **CAN-04a Dragging an angled pipe reset its angle.** _routeDragInfo
  always returned angle 0/90 and conn-move wrote it back, silently
  destroying inspector angles 25/30/45/60/75. Fix: custom-angle
  conns drag along the lane normal (routeOffset += delta·n) with
  the angle preserved; orthogonal drags unchanged. Lock: §14G.
- **CAN-04b Angled routes folded back at stubs.** At e.g. 30° the
  stub→lane turn exceeded 90°, drawing small reversals. Fix:
  routing.js slides the lane junction forward along the lane
  direction just enough to keep turns ≤90° (clamped, shifts
  excluded so routeShift translation stays exact; existing locks
  preserve this). Lock: §14G (turn dot products ≥ 0).
- **CAN-05 Floating pipe self-connect.** _nearestPort skips the
  source port but _portFromEvent (exact hit) did not: dropping a
  floating end back on its start port created a 0-length
  self-port pipe, and duplicates bypassed addConnection checks.
  Fix: _onUp("freeconn") rejects same-port and duplicate drops
  (either direction), leaving the end floating with a status
  message. Lock: §14G.
- **CAN-06 loadJSON hostile-input hardening.** Non-array
  collections threw raw TypeErrors; Infinity text/dimension
  coordinates persisted as null in JSON; portless connections
  were kept as unroutable zombies. Fix: collections default to
  [], coordinates/font sizes finite-or-default, connections
  without resolvable port ids dropped with a load warning
  (supersedes the Batch B "kept verbatim" legacy exemption — an
  unported connection cannot be drawn or simulated). The §4
  fixture lock was reworked accordingly. Lock: §14F.
- **CAN-07 Dimension anchors dangled after deletion.** Deleting
  an anchored element/connection/port left the anchor resolving
  to stale creation-time coordinates. Fix: _bakeDimensionAnchors
  writes current resolved coordinates into the dimension and
  drops the anchor on removeElement/removeConnection/
  removeSelection/removePort. Lock: §14F.
- **UI-01 Inspector unreachable ≤980px.** A media query set
  `.inspector-panel { display:none !important }` with no fallback.
  Fix: at ≤980px a selection shows the inspector as a fixed
  bottom sheet (46vh); unselected it stays hidden by the base rule.
- **UI-02 Danger contrast + topbar clip.** .danger hardcoded a
  light-peach surface (#f8e9dd) under every theme's danger text
  (≈2.7:1 in Cyberpunk Red); .topbar fixed height clipped a
  wrapped toolbar. Fix: danger surface/border derive from
  --danger/--panel via color-mix (light fallbacks retained);
  .topbar uses min-height.
- **UI-03 Stuck .placing highlight.** Placing a symbol (no Shift)
  or switching to Text/Dimension/DN tools nulled editor._placement
  without clearing the palette class. Fix: clearPalettePlacing()
  from onChange (placement completion) and the three tool buttons;
  Shift-place keeps the highlight by design.
- **UI-04 Texts invisible to duplicate/nudge; no text System.**
  duplicateSelection and Arrow-key nudging read element selection
  only; the text inspector lacked the System select that render()
  already honours. Fix: texts duplicate (+20/+20, fresh ids) and
  nudge in the same undo step; updateText accepts a validated
  system; single-text inspector gains the System select. Locks:
  §14G. (Multi-select text-only System application remains
  follow-up scope.)
- **UI-05 "+ Add point" collided at qMax/2.** The button always
  inserted Q=round(qMax·0.5); an existing point there made
  cleanPumpCurvePoints reject the whole curve silently. Fix:
  choose the midpoint of the largest existing flow gap (nudged
  until unused).
- **UI-06 Zoom/fit did model work.** setZoom/fit fired onChange →
  full sim recompute + autosave per wheel tick, and sim refresh
  rebuilt the inspector under the user's focus. Fix: view-only
  onViewChange hook (status text only; onChange fallback for
  hosts without it); updateSimReadout skips renderInspector while
  focus is inside #inspector. Lock: §14G (hook routing).
- **DOC-01 Copy drift.** Formula F15 heading still said "v1:
  single centrifugal pump" (F16 extends it); palette footer said
  "ISA-style basic symbols" for a 500-symbol multi-standard
  library; palette search ignored desc/keywords. Fix: heading,
  footer, and search haystack updated.
- **Canvas pointercancel (Sonnet leftover).** A touch/browser
  pointercancel mid-drag left the editor stuck (pointerup-only
  handling). Fix: window pointercancel → cancelDrag() restores
  pre-drag state (landed with Batch F editor changes).

## Gemini full audit Phase 0–4 slice 2 (2027-01-01, §70) — hostile ownKeys

- **P0-01 / QA-01 — `sim.js` `cleanParams` threw on a throwing-`ownKeys`
  Proxy params.** Symptom: `computeConnections([], throwProxy)` and
  `computeSystem([], [], throwProxy)` threw `proxy-keys` out of the
  public API. Cause: `Object.keys(params)` sat outside any guard
  (per-key getters were already guarded). Fix: keys collection is
  try/caught; a hostile params object degrades to absent params and
  downstream fails honestly on the missing stated inputs. Lock: §70.
- **P0-02 — `equipment.js` `valuesFor` threw on a throwing-`ownKeys`
  Proxy `el.eng`.** Symptom: `valuesFor` threw where line 306 already
  guarded the `el.eng` read and per-field reads were guarded.
  Cause: `Object.keys(eng)` unguarded. Fix: the eng-keys iteration is
  try/caught; hostile eng degrades to type defaults (the documented
  intent). Lock: §70.
