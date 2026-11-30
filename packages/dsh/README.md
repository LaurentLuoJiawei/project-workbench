# @project-workbench/dsh

DSH adapter for project-workbench.

## Current (Phase 0/1)

- `index.mjs` — Host plugin: registers `/api/project-workbench` and
  `workbench_ping`; lazily opens the core `WorkbenchService` under
  `$DSH_HOME/integrations/project-workbench/state.json`.
- `host-service.mjs` — lazy service lifecycle, default state path.
- `rpc.mjs` — JSON-RPC dispatch with `code/message/details` errors.
- `client.js` — plain-JS React panel: project tabs, four columns, create
  project/card, accept/reject, simulated claim/report, pause/resume.
- `cordis.patch.yml` — host row.

RPC methods: `ping`, `diag`, `state.get`, `project.create/update/pause/resume/archive`,
`card.create/claim/report/accept/reject/return/cancel/archive`.

The “simulate claim/report” UI actions are temporary until steward/project-main
agent tools exist.

## Next

- Role-scoped agent tools and presets (steward / project-main / worker /
  supervisor).
- `ctx.agents.create` + Team enablement before the first prompt.
- Native `subagent` roster and Codex provider rows.
- Pool scheduler, resource governor, supervisor, digest.
- DSH theme/dark/narrow verification in the real shell (browser bridge needed).
