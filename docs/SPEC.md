# project-workbench specification (v1 draft)

Status: Phase 0 draft. Astra will refine the architecture/aesthetic sections; code
below the protocol/CLI is not implemented yet.

## 1. Goal

A local, DSH-first project progress workbench. The user talks primarily to a
**steward** agent. The steward manages projects and cards and talks to each
project's **main agent**. The main agent maintains a todo pool and delegates to
workers (DSH subagents or Codex one-shot workers). A separate read-only
**supervisor** audits progress and acceptance with a visible checklist. Progress
is event-driven; a daily **digest** summarizes it. Costs/tokens are visible but
never limited or estimated. A **Resource Governor** prevents the local machine
from being exhausted.

Non-goals for v1: non-DSH runtime adapters, multi-user/RBAC, cloud sync, Gantt,
Jira/Plane, card delete/downgrade, hard cost limits, mobile, always-on sidecar.

## 2. Repository

```text
packages/protocol/   JSON Schema + validator (no DSH dependency)
packages/core/       storage, lifecycle, pool, digest, audit, resources
packages/dsh/        DSH Host plugin + Client page + presets
packages/cli/        local validate/dry-run/event helper
skills/              workbench-integrate onboarding skill
adapters/            dsh + manual adapter contracts
projects/            project manifests
docs/                spec, plan, acceptance, Codex/aesthetic/image notes
```

The repo is separate from the 创作工作台 product repo. A project's `repo`/`cwd`
points at its own checkout.

## 3. Protocol v1

Manifest: `workbench.project.yaml` / `.json`, validated by
`packages/protocol/schema/workbench.project.schema.json`.

Required: `protocol`, `project.id`, `project.name`, `project.kind`,
`project.adapter`, `project.visibility`. Agent projects require `repo` or `cwd`.
Acceptance criteria feed the supervisor checklist. `reporting.events` is the
allowed event vocabulary.

Events (Phase 1):

```json
{ "protocol": "workbench/v1", "event": "task.returned",
  "projectId": "tech-radar", "taskId": "T-12",
  "at": "2026-12-01T01:00:00+08:00",
  "payload": { "reason": "blocked", "attempt": 2 } }
```

## 4. Adapter contract

```ts
interface WorkbenchAdapter {
  kind: 'dsh' | 'manual'
  validate(manifest): ValidationReport
  createProjectMain(project): Promise<{ sessionId } | null>
  attachSession(project, sessionId): Promise<void>
  readProgress(project): Promise<ProgressSnapshot>
  sendEvent(event): Promise<void>
  linkEvidence(project, taskId, evidence): Promise<void>
}
```

v1 implements `dsh` and `manual` only. A future non-DSH adapter can implement the
same interface; no HTTP service is built in v1.

## 5. Core model

Four layers:

| Entity | Responsibility |
|---|---|
| Card | user requirement, acceptance, review result |
| Dispatch/Attempt | one authorized attempt to advance a card |
| TeamTask | DSH Agent Teams DAG node |
| Run/Activation | one worker execution and its result |

Card states: `todo / in_progress / review / done`; overlays: `planning`,
`blocked`, `stalled`, `paused`, `cancelled`, `needs_human`, `error`.
Blocked/stalled/paused return to `todo` with a reason and attempt count; explicit
cancel offers archive or return-to-todo; `done` only through acceptance.

Dispatch state machine:

```text
prepared → prompt_queued → prompt_accepted → agent_started
        → running → reported → reviewing → done
        ↘ failed / cancelled / outcome_unknown
```

Persist the outbox/intent before side effects; flush after prompt acceptance;
reconcile four startup states; never auto-redispatch an unknown outcome.

## 6. Pool Scheduler

The project main is the project scheduler. Host wakes it on new/returned cards,
worker completion, a 5-minute timer (only when todo exists and capacity is
available), or a manual check. The main claims cards atomically
(`workbench_pool` / `claim` / `release`), delegates, and reports. Project
`maxActiveRuns` is capped (default 4). Claims have a TTL. Failures return the card
to `todo`; after three returns it becomes `needs_human`.

## 7. DSH integration

- Roles: steward (Team off), project-main (Team on), worker (inherits), supervisor
  (read-only, Team off).
- Role bindings are persisted in the workbench store and applied before the first
  prompt; never inferred from a title or tool argument.
- Project main: `ctx.agents.create` + `agentOptions` + `meta.agentPreset`, then
  `agentTeams.setEnabled(agent, true)` before the first prompt.
- Worker: native `subagent` (spawn) is continuable; a per-project roster reuses
  workers via `send_message`. Codex CLI workers are one-shot.
- Steward tools: project/card/dispatch/review/token reads; no delegation tools.
- Main tools: pool/claim/report + `subagent`/control + team tools; no `ask_user`.
- Worker tools: engineering tools + team claim/complete; no project mutation.
- Four-layer enforcement: scoped `tools.restrict`, `when`, tool-body validation,
  and `tools.guard`.

## 8. Digest vs live progress

Live progress is event-driven (`agent/status`, `turn/end`, task reports, worker
completion, token ledger) and the UI polls every ~5 seconds. A digest is a daily
summary (default 09:30, configurable) plus a manual button; it never controls the
live refresh.

Digest content: status/work summary, changes since last digest, completed/returned/
blocked/cancelled, main-agent summary, supervisor verdicts, token/cost, decisions,
next actions. Store `digests[]` and show history. Generate facts deterministically;
use a cheap model only for narrative.

## 9. Supervisor

Separate read-only preset. Emits a visible checklist derived from project
acceptance + quality gates; each criterion has evidence links, reasoning, and a
`pass/fail/need-evidence` verdict. Can call Codex Sol for deep review and Terra
for visual evidence. Never mutates project state; final acceptance remains the
user's decision.

## 10. Resource Governor

Metrics: Host RSS/heap, free memory, event-loop lag, active agents/workers, jobs,
Codex child processes, timers, pool queue, state/log size.

Default thresholds on a 32 GB machine: RSS soft 4 GB / hard 6 GB; free memory
soft <8 GB / hard <4 GB; lag 250/500 ms; workers project 4/6 and global 10/12;
Codex processes 3/4; jobs 16/24; queue 100/200; state/log 20/50 MB.

Soft: queue and reduce concurrency. Hard: refuse new spawn/claim, return queued
cards to todo with `resource`, stop idle workers/Codex children; never kill user
sessions, the steward, or a reporting main agent. Emergency: persist, stop
schedulers, notify; do not crash.

## 11. Security and data

- Local only; the UI RPC is authenticated owner-only.
- No API keys in manifests or workbench state.
- Codex/Claude are external one-shot executors; they are not Agent Teams members.
- Workbench state lives under `$DSH_HOME/integrations/project-workbench/`; audit
  logs are separate and bounded.

## 12. Testing

- Protocol/manifest unit tests.
- Core state machine/dispatch/recovery/resource tests.
- DSH adapter integration tests with fake contexts + a real Phase 0 spike.
- CLI contract tests.
- Live pilot: tech-radar single-card flow, chat action surface, digest, supervisor.
- Regression: the product repo's typecheck/tests remain unaffected.

See `docs/PLAN.md` and `docs/ACCEPTANCE.md`.
