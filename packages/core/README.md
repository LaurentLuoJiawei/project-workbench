# @project-workbench/core

Phase 1 foundation implemented:

- `store.mjs` — single-writer JSON state, PID lock, serialized mutations,
  atomic temp+rename, bounded backups, latest-valid-backup recovery.
- `lifecycle.mjs` — card/project state rules, claim leases, review/accept/reject,
  return-to-todo, cancel archive/return, attention ordering, work summaries.
- `service.mjs` — project/card/dispatch commands, version checks, active-run cap,
  pause/archive guards, audit records, UI-ready snapshot.
- `errors.mjs` — stable `workbench/*` codes and RPC/tool failure envelope.
- `pool.mjs` — eligible cards, priority, run slots, wake signature/cooldown.
- `resource.mjs` — resource thresholds, level and permitted actions.
- `digest.mjs` — deterministic project/portfolio digest facts and text.

Not yet implemented: pool scheduler, dispatcher/outbox reconciliation, digest,
supervisor report storage, resource governor. Those are Phase 2/3.

```bash
cd project-workbench
npm test
```

Current tests cover lifecycle transitions, store locking/backups/recovery,
concurrent writes, service claim/report/accept, stale versions, capacity, pause,
cancel, restart persistence, pool eligibility/wake policy, resource levels, and
digest facts.
