# DSH adapter contract

The DSH adapter is the v1 runtime. It maps workbench concepts to DSH:

| Workbench | DSH |
|---|---|
| Project main | root Session + `ctx.agents.create`/`resume` |
| Team | Agent Teams board owned by the project main root |
| Worker | native `subagent` (spawn, continuable) or Codex one-shot |
| Dispatch | `sessionController.prompt` + `sessions.flush` |
| Progress | `agent/status`, `session/event` (`turn/end`), `ctx.jobs`, projections |
| Token | `tokenUsage` / `sessionStats` projections + cold reconcile |
| Digest | deterministic facts + cheap narrative |
| Audit | read-only supervisor tools/checklist |

Planned interface:

```ts
type WorkbenchAdapter = {
  kind: 'dsh' | 'manual'
  validate(manifest): ValidationReport
  createProjectMain(project): Promise<{ sessionId } | null>
  attachSession(project, sessionId): Promise<void>
  readProgress(project): Promise<ProgressSnapshot>
  sendEvent(event): Promise<void>
  linkEvidence(project, taskId, evidence): Promise<void>
}
```

Phase 0 spike is not built yet.
