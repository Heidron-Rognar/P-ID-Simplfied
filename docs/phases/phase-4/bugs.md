# Phase 4 — Bugs

Bug registry for Phase 4 (app wiring). Slice semantics and QA-round
history live in [README.md](README.md); this file holds the defect
entries (symptom → cause → fix → test lock), per binder convention.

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
