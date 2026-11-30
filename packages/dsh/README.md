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
- `orchestration.mjs` — project-main session lifecycle (`ctx.agents.create`,
  Team enable, rename), dispatch prompt + flush, pool/claim/report helpers.
- `tools.mjs` — role-gated project-main tools (`workbench_pool`,
  `workbench_claim`, `workbench_report_done`) plus `workbench_ping` and the
  temporary `workbench_dev` live-spike tool.
- `pool-scheduler.mjs` — deterministic timer that wakes idle project mains for
  eligible todo cards, with signature/cooldown and a resource guard.
- `resource-monitor.mjs` — RSS/free-memory/event-loop/agent sampling and
  core/resource decisions exposed over `resources.get`.
- `digest-scheduler.mjs` — one deterministic digest per local day at 09:30
  (configurable), plus manual digest RPC.
- `steward.mjs` — deterministic steward commands that mutate the canonical
  state (dispatch/accept/reject/return/create/audit).
- `audit.mjs` (core) — read-only supervisor checklist.
- RPC `digest.get` uses the deterministic core digest.
- `tool-helper.mjs` — public ToolDefinition shape without importing DSH
  packages.
- `cordis.patch.yml` — host row + `creation-steward`, `creation-project-main`,
  `creation-worker` presets.

RPC methods: `ping`, `diag`, `state.get`, `project.create/update/pause/resume/archive`,
`card.create/claim/report/accept/reject/return/cancel/archive/dispatch`.

The “simulate claim/report” UI actions are temporary until steward/project-main
agent tools exist.

## Next

- Steward command dock and a real LLM steward Session (`ensureSteward`) with global tools restricted to the workbench tool.
- Independent supervisor Session (`ensureSupervisor`) with a read-only audit tool; it cannot accept.
- Supervisor checklist/audit and digest history UI.
- `ctx.agents.create` + Team enablement before the first prompt.
- Native `subagent` roster and Codex provider rows.
- Pool scheduler, resource governor, supervisor, digest.
- DSH theme/dark/narrow verification in the real shell (browser bridge needed).
