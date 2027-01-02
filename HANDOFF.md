# Handoff — P-ID-Simplfied (post PR #56 merge, 2027-01-02)

## 1. Where things stand (verified on GitHub)

- `main` tip: **`7cbe693`** (merge of PR #56). Directly beneath: `5830e76` QA56 → `1738173` QA55 → … → QA43. PR #56 state: **MERGED** 2027-01-02T12:13:50Z. The old session branch `arena/b9cbfef6-p-id-simplfied` is fully contained in `main` (zero unmerged commits) and may be deleted.
- Suites at merged head: `tests/test-logic.js` **983 passed / 0 failed** (§144 P69 latest), `tests/browser-dom.mjs` **28/28 ALL PASS**, `tests/smoke-wasm.mjs` **ALL PASS**. Cache tags `20270101-p5-v44`; `public-assets/` mirrors byte-identical (22 files).
- Phase 5 status: Stage A ✅ (`b5528ec`), Stage B ✅ (`a6badc7`), **Stage C complete** (C1a graph extraction, C1b nodal `computeNetwork`, C2 multi-circuit, C3 integration, QA43–QA56 hardening). External audit round-12 verdict on QA55: conditionally mergeable, **zero math/formula/conservation errors**; QA56 (canonical datum + edge-only bisect) closed its two non-blocking observations and was merged on the owner's decision without a round-13 external re-audit.

## 2. What's next (project recommendation, priority order)

1. **Scope Stage D before building it** — write `docs/phases/phase-5/STAGE-D-SCOPE.md` modelled on `STAGE-C-SCOPE.md` (objective, evidence table of current capability, owner decisions CONFIRMED section). Stage D = thermal/energy-balance modules (equipment duties: chiller/HX/coil duty math) + room design conditions, attaching at the **coupling-port stubs planted in C3** (see STAGE-C-SCOPE §1/§5). No duty math until scoped and agreed. Stage E (brine, air/duct, cycles, OpenModelica export) follows after.
2. **Optional confirmation audit (round-13)** on merged `main` — QA56 landed without external re-audit. Internal evidence is strong (720 depicted fuzz trials, 0 order mismatches; all suites green), so this is a lightweight confirmation if wanted, not a blocker.
3. **Known non-blocking notes — do not churn without a failing repro:**
   - `parseDN('DN50')` = nominal 50 mm bore, not schedule-40 ID (52.5 mm). Documented behaviour; change only on explicit owner decision (it moves every Δp golden).
   - Multi-junction (>2) unknown *ordering* still follows element order; only the *datum* is canonical (lowest uid, QA56). Fuzz showed meshed solves order-invariant in practice (40/40 round-10); revisit only with a concrete failing case.
   - Genuinely infeasible depicted banks must still refuse with the domain-edge caveat wording (locked P69-03) — edge-only refinement must never invent a root across an evaluability boundary.

## 3. First moves in a new session

```bash
git fetch origin
git log --oneline -3 origin/main        # expect 7cbe693 at tip (or later)
node tests/test-logic.js                # baseline: 983/0
node tests/browser-dom.mjs              # DOM-INTEGRATION: ALL PASS (jsdom is installed; runner serves HTTP itself)
node tests/smoke-wasm.mjs               # SMOKE-WASM: ALL PASS
```

Work on a fresh branch from `main`, never on the merged session branch.

## 4. Paste-ready instruction for the next agent session

> Work in `/home/user/P-ID-Simplfied` on a fresh branch from `main` (tip `7cbe693`, PR #56 merged, suites 983/0 + DOM 28/28 + WASM PASS). This is a static app — no build step. First task: **scope Stage D** (`docs/phases/phase-5/STAGE-D-SCOPE.md`, modelled on `STAGE-C-SCOPE.md`): thermal/energy-balance modules and room design conditions attaching at the C3 coupling-port stubs. Do not write duty math before the scope + owner decisions are agreed in the document. Keep `STAGE-C-SCOPE.md` §5 non-goals in view (Stage D owns thermal; two-phase/transients/air-side/cycles remain non-goals).
>
> Hard conventions (violating these caused most historical churn):
> - After **any** edit to `js/sim.js`, `js/app.js`, or `index.html`: bump the cache tag (`20270101-p5-v44` → next) in `index.html` **and** every lock in `tests/test-logic.js` (plain + regex forms), re-copy changed files **per-file** into `public-assets/`, and run all three suites **in the same commit**.
> - New tests: append § blocks **before** the final `console.log`/`process.exit`, anchoring only on unique full lock lines (short anchors silently duplicate chunks). The register lock scans `js/` for `\bF\d{1,2}\b` / `\bA\d{1,2}\b` — never name variables like `A52`.
> - Patch with count-asserted replacements (`assert count==1`), `node --check` before mirror copies.
> - Probes: require `js/equipment.js` before `js/sim.js`; test helpers `tEdge12(...)`, `q136(res,id)`, `net.heads` exist in `tests/test-logic.js`. Sandbox HEAD resets recur — recovery: save touched files, `git fetch`, `git reset --hard`, restore, re-copy mirrors, rerun suites.
> - `gh pr edit` is broken — use `gh api -X PATCH`. Merge with `gh pr merge <n> --merge` as the **last** command in its chain (no pipes/redirects).
>
> Solver invariants — do not regress (QA48–QA56, §136–§144):
> - Domain-clamp every nodal branch entry (`branchPumpDomain48`/`clampFlowToDomain48`); never assume Q=0 or ΔH=0 is evaluable for depicted (minQ>0) curves.
> - `attemptNewton48` snapshots/restores `branch.lastQ`; set `lastQ = NaN` before `bisect48()` (QA49/QA50).
> - `pumpPref` selection is decisive and `pumpReverse54` rejects phantom reverse roots **only** when `ctx.fwdOnlyQ54` (pump-circulation circuits). Injection-imposed reverse flow must stay modelled + warned (P23-12 guard).
> - Island datum = **lowest junction uid** (QA56 canonical); single-unknown bisection refines only finite↔NaN edges. Deadhead diagnosis: same-direction subgroups only, depicted wording carries the domain-edge caveat (`depE55`).
> - Reporting: single-loop `pumpRisePa` = signed net; off-loop = unsigned gross; multi-circuit totals = Σ summaries; branch-identity keys JSON-serialized; scalar `totalFlowM3h` only under the QA50/QA51 clean-bank conditions.
> - Honesty doctrine: explicit refusal with a named reason always beats a fabricated operating point; 600k eval budget refuses rather than returning partial results.
>
> Docs travel with code in the same commit: `bugs.md` entry (symptom → cause → fix → test lock), README status line (suite count, §/P ranges), STAGE-C-SCOPE note, `Formula.md` F22 if solver semantics change. Expected values must never be tuned to code output; external-audit findings are leads — reproduce first, then fix. Qualified human review is required before any real design use.

## 5. Key references

- Roadmap + decisions: `docs/phases/phase-5/STAGE-C-SCOPE.md` (§5 non-goals, §6 owner decisions)
- Bug/fix ledger with test locks: `docs/phases/phase-5/bugs.md` (QA43–QA56 entries at the end of the Phase-5 section)
- Solver spec: `Formula.md` F22 (nodal solver), F3/F4/F6–F14 (branch laws)
- Latest locks: `tests/test-logic.js` §142 (P67, QA54), §143 (P68, QA55), §144 (P69, QA56)
