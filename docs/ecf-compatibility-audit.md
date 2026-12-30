# ECF compatibility audit — internal data model

Date: 2026-12-30 · Base: `main` @ `9505b55` · Method: source inspection of
`js/symbols.js`, `js/routing.js`, `js/editor.js`, `js/app.js`, `index.html`,
the symbol converters in `tools/`, plus headless probes against
`PID_EDITOR`/`PID_ROUTING` (the same harness style as `tests/test-logic.js`).
The served website alone cannot show any of this; everything below is from
the code that ships in this repository.

## Verdict in one line

The model is a clean component/port/connection graph that an ECF exporter
can consume **through a thin adapter** — it is not yet a drop-in ECF model.
Endpoints and ports are real; route geometry is derived, not stored; port
IDs are unique per symbol but mostly positional for imported symbols; JSON
is faithful for modelled fields (two ID-counter bugs found and fixed here)
and now preserves host/ECF extension fields; the canvas is already a
separate component from the app shell, with documented coupling points.

| Question | Finding | ECF readiness |
| --- | --- | --- |
| Symbol representation | Library def (id, size, ports, raw SVG string) + placed instance (uid, position, tag/label/system, optional per-instance ports) | Adapter needed: no equipment class or attribute schema |
| Pipe endpoints & route geometry | Endpoints are logical refs (`fromEl/fromPort/toEl/toPort` or floating `endX/endY`); polyline is deterministically derived by `js/routing.js`, not stored | Good: reproducible geometry via `editor.connectionPoints(conn)`; routing logic must be shared or reimplemented |
| Port stable IDs | Unique within a symbol; curated = semantic (`suction`, `discharge`…), imported = positional (`port-1`, `n/s/e/w`, `connector-2`) | Usable with composite key `uid:portId`; positional IDs are the weak point |
| JSON fidelity | `toJSON`/`loadJSON` round-trip all modelled component, port, connection, text, dimension fields; extension fields now preserved too | Good after fixes in this branch; known-field sanitisation and library re-derivation caveats below |
| Canvas vs app shell | `js/editor.js` (`PID_EDITOR`) is a self-contained SVG canvas component; `js/app.js` is only palette/toolbar/inspector/file-I/O | Separable today; shell currently reaches into editor privates for tool modes |

## 1. How P&ID symbols are represented internally

Two levels:

**Library definition** (`js/symbols.js`, merged with the three generated
collections). Every symbol, curated or imported, is normalised to:

```js
{ id, name, category, tagPrefix, w, h, standard, desc, ports: [{id, x, y, dir}], svg }
```

`svg` is a raw inner-SVG markup *string* (stroke/fill artwork). There is no
structured sub-geometry: a pump's impeller, casing, and nozzles are not
separately addressable objects — only the bounding box `w × h`, the port
list, and the artwork string exist. Rendering recolours that string by
regex-replacing `stroke`/`fill` values (`colorizeMarkup` in `js/editor.js`),
so presentation is derived from the same string.

Counts in the shipped library (497 total, 1,563 ports):

- 60 curated symbols in `js/symbols.js` (README says 48 — stale count),
  categories Valves / Equipment / Instruments / Piping / Annotations.
- 87 legacy mxGraph stencils (`js/legacy-symbols.js`, generated).
- 55 Equinor symbols (`js/equinor-symbols.js`, generated; extra
  `sourceId/sourceRepository`, nested `<svg>` artwork, `scopeSvgIds`).
- 295 ISO 10628-2 symbols (`js/iso10628-symbols.js`, generated; extra
  `reg`, `isoGroup`, source commit).

All four files push into one array, `PID_SYMBOLS.SYMBOLS`, in script-load
order from `index.html`. Symbol IDs are unique across the whole library
(verified). 35 symbols have zero ports (notes/title block, some imported
internals) and therefore cannot be pipe endpoints.

There is **no semantic type system** beyond free-text `category`,
`tagPrefix`, and `standard` strings. Nothing records an equipment class, a
nozzle schedule, per-port media/flowing direction, or engineering
attributes. `desc` is display text. For ECF, component classification must
be derived (category + tagPrefix + symbolId mapping table) or stored in
extension fields (see §4).

**Placed instance** (`Editor.prototype.addElement`, `js/editor.js:360`):

```js
{ uid: 'el1', symbolId, x, y, rotation, tag, label,
  labelOffsetX, labelOffsetY, w, h, system?, ports? }
```

`w/h` are copied from the library definition at placement. `ports` is
absent until a user edits connectors on that instance
(`_editablePorts`, `js/editor.js:616`); from then on the instance carries
its own full port list, which shadows the library's (`portsFor`,
`js/editor.js:611`). `addElement` also accepts arbitrary `extra` fields —
they live on the object (and in saved JSON) but the inspector exposes only
tag/label/rotation/x/y/system/ports.

## 2. Pipes: endpoints and route geometry

**Endpoints are real logical references, not pixels.** A stored connection
(`addConnection`, `js/editor.js:727`) is:

```js
{ id: 'c1', fromEl: 'el1', fromPort: 'discharge', toEl: 'el2', toPort: 'in',
  label?, sizeDN?, system?, angle?, routeOffset?, routeShiftX?, routeShiftY?,
  reversed?, arrowMode? }
```

World coordinates are resolved on demand: `portsFor(el)` →
`PID_ROUTING.portWorld(el, port)` applies the element's rotation to the
port's local `(x, y)` and rotates its outward direction `dir`
(`js/routing.js:31`). Floating (unterminated) pipes use
`toEl: null, toPort: null, endX, endY` with a hard-coded end direction of
`W` (`addFloatingConnection`, `js/editor.js:733`). Deleting a port that a
pipe uses is refused, so references cannot dangle through the UI.

**Route geometry is derived, never stored.** `_connectionPoints`
(`js/editor.js:376`) recomputes the polyline every render from the two
endpoint ports plus the stored overrides (`angle` ∈
{0,25,30,45,60,75,90}, `routeOffset`, `routeShiftX/Y` — the last three are
what segment-dragging writes). `js/routing.js` is a pure, DOM-free module:
24 px stubs out of each port, then a single elbow (`routePoints`, :36) or
an angled lane (`routePointsAtAngle`, :72), simplified to its vertices.

Consequences for ECF:

- Geometry is *reproducible* — an exporter that loads `js/routing.js`
  (or calls the new public `editor.connectionPoints(conn)`,
  `js/editor.js:403`) gets exactly the on-screen polyline, endpoints
  included. Verified headlessly: a pump→valve connection with angle/offset/
  shift overrides derives the same points before and after JSON reload.
- Geometry is *not self-describing in the JSON*: an ECF consumer that only
  reads the file must reimplement the stub/elbow/angle rules. If ECF needs
  explicit bend points, emit them from `connectionPoints()` at export time
  rather than storing them.
- Routes are single-elbow by construction; there is no multi-bend waypoint
  list to preserve. Segment dragging only moves the lane
  (`routeOffset`/`routeShiftX/Y`), it cannot add bends.
- The derivation logic currently exists in three places
  (`_connectionPoints`, `render()`, `_drawTempConn`/`_routeDragInfo`). An
  ECF exporter should use `connectionPoints()`/`PID_ROUTING`, not copy the
  render-loop version.

## 3. Component ports and stable IDs

Ports are `{id, x, y, dir}` with `dir` ∈ N/E/S/W (outward normal), local to
the symbol box. Stability differs sharply by collection — this is the main
caveat for ECF:

| Collection | Port ID vocabulary | Stability |
| --- | --- | --- |
| Curated (60) | Semantic: `in`, `out`, `suction`, `discharge`, `drain`, `signal`, `power`, `branch`, `top`, `bottom`, `utility-in/out` | Stable and meaningful — the best ECF citizens |
| Legacy mxGraph (87) | Constraint names slugified (`n`, `s`, `e`, `w`, `nw`…; fallback `port-1…`, or synthetic `in/out`) — `tools/convert_mxgraph_shapes.py:159` | Positional; depends on source stencil constraints |
| Equinor (55) | `connector-<source id>` — `tools/convert_equinor_symbols.py:76` | Stable as long as upstream IDs are; note source order can put `connector-2` first |
| ISO 10628-2 (295) | `port-<index+1>` — `tools/convert_pfdstudio_iso.py:88` | Purely positional: regenerating with reordered source ports silently rewires pipes to different physical points |

Facts that matter for an ECF mapping:

- IDs are unique **within a symbol** (verified for all 497; no duplicates),
  but not globally: `in` exists on dozens of symbols. The stable global key
  is the composite `(element uid, portId)` — connections already store
  exactly that pair. ECF should namespace accordingly, and can now store
  its own GUIDs in extension fields (§4).
- There is no flow semantics on a port: no inlet/outlet flag, media, size,
  or rating. `in`/`out`/`suction`/`discharge` are conventions in the curated
  names only; direction of flow lives on the connection
  (`reversed`, `arrowMode`), not the port.
- Per-instance custom ports get `custom-1`, `custom-2`, … (first free
  number at creation, `js/editor.js:628`). Editing a port's position/dir
  keeps its ID; deleting a port frees its number for reuse by the next
  custom port on that instance. `duplicate()` copies the port list verbatim
  onto the new uid — correct under the composite key, colliding under a
  portId-only key.
- Nothing versions the port list: if a library symbol's ports change in a
  future release and the instance has no saved `ports` override, existing
  pipes re-attach to whatever now owns that ID. Instances the user has
  edited are immune (their ports are saved).

## 4. JSON fidelity

Format (`Editor.prototype.toJSON`, `js/editor.js:811`; written by the shell
with `JSON.stringify(editor.toJSON(), null, 2)`):

```json
{ "app": "P-ID-Simplfied", "version": 1,
  "elements":    [{ "uid", "symbolId", "x", "y", "rotation", "tag", "label",
                    "labelOffsetX/Y", "w", "h", "system"?, "ports"? }],
  "connections": [{ "id", "fromEl", "fromPort", "toEl", "toPort", "label"?,
                    "sizeDN"?, "system"?, "angle"?, "routeOffset"?,
                    "routeShiftX/Y"?, "reversed"?, "arrowMode"?,
                    "endX/endY"? (floating only) }],
  "texts": [...], "dimensions": [...],
  "scaleMmPerUnit": null | number, "sheetScale": 50 }
```

Verified by probe (build → save → load into a fresh editor → compare):

**Preserved exactly:** element ids/positions/rotation/tag/label/label
offsets/system, per-instance port overrides (including custom ports),
connection endpoint refs, DN size, label, system, arrow mode, reversal,
route angle/offset/shifts, floating endpoints, texts, dimensions with
their anchors (port/edge/connection-segment), `scaleMmPerUnit`,
`sheetScale`.

**Two bugs found by probing, fixed in this branch:**

1. *Connection IDs collided after reload.* `toJSON` does not store the
   `_connUid` counter and `loadJSON` never restored it, so the first pipe
   added after opening a file got `c1` again — a duplicate ID in the same
   drawing. Element IDs had the symmetric sparse-file bug (`el1, el3`
   loaded → next element minted `el3` again, because the counter was
   rebuilt from `elements.length + 1`). `loadJSON` now resumes both
   counters past the highest loaded numeric suffix (`js/editor.js:881`).
2. *Unknown fields were silently stripped on load.* `loadJSON` is a
   whitelist sanitiser (it must be: it validates systems, angles, DN,
   fonts…). But any extra field a host/ECF layer attached — e.g.
   `properties: {fluid: …}`, an ECF GUID — saved fine (because `toJSON`
   serialises the live objects) and then vanished on reload.
   `loadJSON` now copies non-modelled fields through on elements, ports,
   connections, texts, and dimensions (`copyUnknownFields`,
   `js/editor.js:107`), while known fields keep their sanitised values
   (an invalid `system` or `angle: 999` is still dropped, not copied).

**Remaining caveats (documented, not changed):**

- `w/h` on load are re-derived from the *current* library definition when
  the symbol exists; saved values only win for unknown symbols. A library
  resize therefore changes placed geometry on next load (port overrides, if
  saved, keep their old coordinates).
- An element whose `symbolId` is unknown loads with fallback size but
  renders nothing and resolves no ports (`portsFor` → `[]`); its
  connections stay in the file but draw nothing. ECF importers should treat
  unknown `symbolId` as an error, not skip silently.
- `toJSON()` returns the live arrays by reference; a host that keeps the
  object sees later edits. Serialise immediately (the shell does).
- Not saved (presentation/session state): view pan/zoom, theme, selection,
  flow-arrow toggle, undo history. Undo snapshots are the one place
  counters *are* stored (`_snapshot`, `js/editor.js:779`).
- Dimension anchors of type `connection` store a segment index + `t`;
  if a route's segment count changes, the anchor may land on a different
  segment. This affects dimensions only, not pipes.
- IDs are sequential (`el7`, `c12`, `txt3`, `dim2`), not GUIDs. They are
  stable within a file and now never re-minted while loaded (§3 fixes),
  but two independently authored files can both contain `el1`. ECF should
  mint its own persistent IDs into extension fields.

## 5. Can the canvas be separated from the app shell?

Mostly, it already is — by file:

```
index.html      shell markup (topbar, palette, inspector, <svg id="canvas">)
css/style.css   shell + theme CSS variables
js/app.js       shell: palette, toolbar, inspector, file I/O, keyboard
js/editor.js    canvas: PID_EDITOR — model, rendering, pointer interaction
js/symbols*.js  library data (PID_SYMBOLS)
js/routing.js   pure routing math (PID_ROUTING)
js/calc.js      pure calc seam (PID_CALC) — not used by the canvas today
```

`PID_EDITOR` is constructed with one SVG element and three callbacks, and
builds its own defs/viewport/layers and event bindings:

```js
var editor = new window.PID_EDITOR(document.getElementById('canvas'), {
  onChange: function () {},   // model changed (status bar, autosave…)
  onSelect: function () {},   // selection changed (inspector…)
  onStatus: function (msg) {} // transient hint text
});
editor.addElement('centrifugal-pump', 100, 100);
editor.addConnection('el1', 'discharge', 'el2', 'in');
var drawing = editor.toJSON();            // save
editor.loadJSON(drawing);                 // open
editor.connectionPoints(editor.getConnection('c1')); // route polyline for ECF
```

A host page that loads `symbols.js`, the three generated collections,
`routing.js`, then `editor.js`, and supplies its own palette/inspector
around `onChange/onSelect`, gets a working canvas with no `app.js` and no
shell markup. DOM-free consumers can use `PID_ROUTING`/`PID_SYMBOLS`
directly in Node (both export via `module.exports`); `PID_EDITOR` itself
needs a real SVG element (`Object.create(Editor.prototype)` hacks in the
tests are the tell).

Coupling points a host must accept or fork:

- **Load order / globals.** `editor.js` captures `global.PID_SYMBOLS` and
  `global.PID_ROUTING` once at load; symbols must load first. It also reads
  `global.PID_ISO_DEFS` (guarded) and `window` pointer events, `document`
  SVG creation, and `prompt`/`alert` for dimension/DN editing.
- **Theme via CSS.** `syncThemePalette()` reads `--diagram-ink`,
  `--system-*`, etc. from `document.body` computed style (`css/style.css`
  defines six themes); without that stylesheet the editor falls back to
  its built-in cassette palette. `setTheme()` also stamps
  `body[data-theme]`.
- **Tool modes are shell-driven privates.** Placement, text, dimension,
  and DN tools are entered by the shell setting `editor._placement`,
  `editor._textPlacement`, `editor._dimensionPlacement`,
  `editor._dnPlacement` (`js/app.js:91`); the inspector also mutates
  `el.tag/label/rotation/x/y` directly and calls `editor.render()`. Core
  canvas behaviour (drag, connect, pan/zoom, undo, save/load, export SVG)
  needs none of this, but a host that wants the dimension/DN tools must
  either replicate those private flags or use the public
  `addDimension`/`updateConnection` APIs behind its own UI.
- **Drag-and-drop contract.** Palette items must set
  `application/x-pid-symbol` on `dragstart`; the editor only listens for
  drops on its own SVG.

## Suggested ECF mapping (adapter sketch)

| This model | ECF concept (sketch) | Notes |
| --- | --- | --- |
| `elements[]` (`uid`, `symbolId`, `tag`, `label`, `x/y/rotation`, `system`) | component / equipment node | Classify via `symbolId`→class table; `tag` is the natural tag key; store ECF GUID in an extension field |
| `portsFor(el)` (`portId`, local `x/y/dir`) | component port / nozzle | Key = `(uid, portId)`; world position via `PID_ROUTING.portWorld`; semantics only for curated IDs |
| `connections[]` (`fromEl/fromPort/toEl/toPort`, `sizeDN`, `label`, `system`, `reversed`) | line / connection edge | `sizeDN` normalised (`DN50`); floating ends (`toEl: null`) must be flagged incomplete, not exported as connected |
| `connectionPoints(conn)` | route geometry (explicit bends) | Emit at export; do not expect bends in the JSON itself |
| extension fields (now preserved) | ECF IDs, class, attributes | Attach before save; they round-trip through `loadJSON` |

Before claiming *direct* ECF support, close these gaps in the adapter or
model: per-port flow/media semantics, an equipment-class/attribute schema,
line attributes beyond DN/label/system, explicit handling of floating
(dangling) pipes, and a namespaced persistent ID policy. None of them
requires changing the stored graph shape — that shape is already the right
one.

## Changes made with this audit

- `js/editor.js`: resume `_uid`/`_connUid` past the highest loaded suffix
  in `loadJSON` (no more duplicate `elN`/`cN` after opening a file);
  preserve non-modelled extension fields on elements/ports/connections/
  texts/dimensions during load; add public `getConnection(id)` and
  `connectionPoints(conn)` for export/ECF consumers.
- `tests/test-logic.js`: 6 regression tests covering ID resumption,
  extension-field round-trip with known-field sanitisation intact, and
  route-geometry resolution. Suite: `node tests/test-logic.js` → ✅ 83 passed.
