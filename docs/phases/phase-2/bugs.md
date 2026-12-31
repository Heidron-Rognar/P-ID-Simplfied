# Phase 2 — bug registry

Format: symptom → cause → fix → test lock → commit. Add an entry in
the same commit as any fix.

## Entries

None yet — no defects found in the first brick (probes matched spec on
first run; see README verification). Inherited Phase 1 issues that
Phase 2 now surfaces rather than hides: silent cycles (now reported),
forward-referenced dependencies (now in `dangling`).
