# Live DSH spike record (Phase 1)

Date: 2026-12-01. DSH desktop profile. This is a working record, not a product
feature.

## What was exercised

1. `workbench_dev seed` created project `tech-radar` and card
   `c_ce3802b2-e773-44b1-8d2c-c20f9b042a84` in
   `$DSH_HOME/integrations/project-workbench/state.json`.
2. `workbench_dev dispatch` created a project-main root Session through
   `ctx.agents.create` + `ctx.agentPresets.mount(agentCtx, 'creation-project-main')`
   in `setup`, enabled Agent Teams, stored `mainSessionId`, and sent the dispatch
   brief via `sessionController.prompt`.
3. The project main called `workbench_pool`, then `workbench_claim`; the card
   moved to `in_progress` with dispatch `d_d94215cd-...` and a claim owned by the
   main session.
4. The project main's request header contained the expected full preset tools:
   `bash`, `read`, `write`, `edit`, `glob`, `grep`, `subagent`, `send_message`,
   team tools, and `workbench_pool/claim/report_done`.
5. The main inspected `docs/research/tech-radar/...`, then tried native `subagent`
   and hit a worker-preset config error:
   `tool-todo ... allowParallelInProgress missing required value`.
   It fell back to `subagent_codex` (external one-shot) and started
   `radar-reviewer`; at the end of this record it was in `wait_agent` waiting for
   that worker. Final `workbench_report_done` was not yet recorded.
6. The worker preset config was fixed in `cordis.patch.yml`
   (`tool-todo.config.allowParallelInProgress: true`) for the next reload.

## Key discovery: presets are not automatic

`ctx.agents.create({ meta: { agentPreset } })` only records the preset id in the
session header. It **does not compose the preset's tools/persona**. A session
created that way gets the Host-global tools only (browser, dispatch_cli_task,
subagent_codex, team tools, workbench tools) and no fs/bash/subagent.

The fix is to mount the preset in the `setup(agentCtx)` callback before the first
prompt:

```js
const setup = async agentCtx => {
  await ctx.agentPresets.mount(agentCtx, 'creation-project-main')
}
await ctx.agents.create({ sessionId, meta, signal, setup, agentOptions })
```

After this, the project main's request header contained the full preset tools.
Resume uses the same `setup` so a cold project main is recomposed.

## Development-mode caveats

- The project-main Agent is created from the plugin context. Toggling/disabling
  the workbench plugin disposes a running project main (`turn/end` reason
  `aborted: disposed`). In production the plugin should not be reloaded while a
  main is running; a resume is needed after reload.
- Local plugin development caches ESM modules. Editing `core/service.mjs` or
  `orchestration.mjs` is not picked up by a simple plugin toggle. The current
  development workaround uses cache-busted dynamic imports
  (`host-service.mjs?workbench=...` and `core/service.mjs?workbench=...`). Bump
  the version string after core/orchestration changes. A normal app restart is
  the clean alternative.
- A failed pre-fix dispatch left orphan root sessions in the sidebar; they are
  harmless but should be archived/cleaned later.
- The live card currently carries a stale `blocked` attention from the dev reset;
  the core claim path was updated to clear blocked/stalled/paused attention on
  the next claim. The running session predates that fix.

## Next

- Observe the project main call `workbench_report_done` after the Codex worker
  returns (or after native `subagent` is retried with the fixed worker preset).
- Verify the review card and owner acceptance via the panel.
- Replace the global `workbench_dev` tool with a proper owner/steward path before
  production; it is registered for the spike only.
