# @project-workbench/core

Planned core modules (Phase 1+):

- `store.mjs` — single-writer JSON state, CAS, backups, outbox.
- `lifecycle.mjs` — project/card states, return-to-todo, attention.
- `pool.mjs` — todo pool, atomic claim, concurrency cap, completion triggers.
- `dispatch.mjs` — dispatch/attempt state machine, flush/reconcile.
- `digest.mjs` — deterministic facts + optional narrative, per-project/portfolio.
- `audit.mjs` — supervisor checklist/report storage.
- `resource.mjs` — Resource Governor metrics/thresholds/actions.

Not implemented yet. Do not import from this package until Phase 1.
