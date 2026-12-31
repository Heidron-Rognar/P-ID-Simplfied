# Phase 0 — Deployment (Cloudflare Workers static assets)

**Configuration as of 2026-12-31 (tertiary audit batch 2).** The deploy
itself was not run from the sandbox; this describes the committed
configuration in `wrangler.jsonc` + `_headers`.

## What is published

`wrangler.jsonc` points `assets.directory` at `./public-assets` — an
explicit allowlist mirroring the site runtime:

- `index.html`, `_headers`
- `css/style.css`
- `js/*.js` (13 modules)

Everything else (docs/, tests/, tools/, assets/ sources, goldens, ZIP
artifacts) is NOT published. `public-assets/` contains byte copies of
the sources; `tests/test-logic.js` §12b fails if a copy drifts from
its source. After editing html/css/js, re-copy:

    cp index.html _headers public-assets/
    cp css/style.css public-assets/css/
    cp js/*.js public-assets/js/

(There is no build step; the copies exist solely because Workers
static assets serves a directory tree with no ignore list.)

## Headers (`_headers`, served from the assets root)

- CSP: scripts/styles from `'self'` only (styles also
  `'unsafe-inline'` for generated style attributes), `object-src
  'none'`, `base-uri 'self'`, `frame-ancestors 'self'`.
  **Not browser-verified in the sandbox** — it was checked against
  the sources (no inline handlers, no `eval`, no external fetches),
  but the first real deploy should confirm a clean console.
- `nosniff`, same-origin framing, strict referrer policy,
  camera/microphone/geolocation disabled.
- Cache: HTML `no-cache`; CSS/JS `max-age=3600` +
  stale-while-revalidate, busted by the `?v=` strings in `index.html`.

## Deploy gating

Workers Paid plan; the account's MaxDeploys policy gates deploys
(per `wrangler.jsonc`). Observability enabled.
