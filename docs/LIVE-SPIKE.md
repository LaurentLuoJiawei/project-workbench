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
   It fell back to `subagent_codex` (external one-shot), started
   `radar-reviewer`, waited for it, and then called `workbench_report_done`.
6. The card moved to `review` with three evidence entries; the project main
   reported the current tech-radar round (`20261123T184455000`), recommended
   topic `cmhc-early-layers`, three evidence links, and six coverage gaps.
7. Owner acceptance was exercised through the dev tool
   (`workbench_dev action=accept`); the card became `done`, attention cleared,
   dispatch status `accepted`, project work `done: 1`.
8. The project main/worker wrote the review deliverable:
   `docs/research/tech-radar/review-说明-20261123T184455000.md` in the
   **创作工作台** checkout (6.8 KB). It is a real side effect of the pilot and is
   currently untracked there; the workbench repo was not modified.
9. The worker preset config was fixed in `cordis.patch.yml`
   (`tool-todo.config.allowParallelInProgress: true`). A plain plugin toggle does
   not reload bundle patch rows; reinstall the bundle (or restart DSH) to apply
   it before retrying native `subagent`.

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

- Reinstall the bundle to apply the worker preset fix, then retry native
  `subagent` on a new card.
- Remove the `workbench_dev` tool from production paths.
- Wire Pool Scheduler, Resource Governor, digest and supervisor to the Host/UI.
- Replace the global `workbench_dev` tool with a proper owner/steward path before
  production; it is registered for the spike only.


## Second live run: pool scheduler + Codex tool wiring (2026-12-01)

After the first pilot completed to `done`, a second card
(`c_c0069e85-9d9b-4e0a-9c84-6e8abd6bd558`) was seeded and left in `todo`.
The bundle was reinstalled to apply the worker-preset and Codex-provider rows.
On install, the **Host pool scheduler** ran its startup tick, found the eligible
todo card, created project main `fa27dd7f-e0f7-4391-b5d8-1fefcc560e1b`, and
sent the dispatch brief without a manual dispatch call. This verifies the
event/timer wake path.

The new project main's request header contained:

- `codex_astra`, `codex_sol`, `codex_luna`, `codex_terra`
- `subagent` (native, with the fixed `creation-worker` preset)
- `workbench_pool`, `workbench_claim`, `workbench_report_done`
- the full fs/bash/team tool set.

Provider activation checks:

- `include:workbench-codex-astra/sol/luna/terra` are all `active`.
- The Codex provider config field is `providerName` (not `name`).
- External `tool-subagent` rows require `maxDepth: provider-managed`.

At the end of this record the second card was still `todo` and the main was in
turn 1; the scheduler/Codex tool wiring was verified, but the native-subagent
completion was not. The running main must be left alone until it settles.


## Third live run: index claim + scheduler + Codex tools (2026-12-01)

The second live project main read the pool correctly but mistyped the long card
id and invented a dispatch id, so `workbench_claim` failed twice ("card not
found"). The pool API was changed to return a 1-based `index` and
`workbench_claim` now accepts `index` (or `cardId`) and generates the
`dispatchId` on the Host. The project main was reset and the bundle reloaded.

On reload the pool scheduler again created a project main
(`fdf9f18c-071c-4d9a-9ca3-bde5b6a09fc0`) and prompted it. The new main:

- called `workbench_pool` and got indexes,
- claimed with the index, producing Host dispatch
  `d_9e5a408e-4700-4346-9011-5f91c2f412a2`,
- used `bash`/`glob` to inspect `docs/research/tech-radar`.

The card moved to `in_progress`; this verifies the index-claim path. The main
also had `codex_astra/sol/luna/terra` and native `subagent` available.
At the end of this record it was still working; no second report was accepted.


## Fourth live run: index claim completes + steward accept (2026-12-01)

The index-based claim succeeded: the project main claimed card
`c_c0069e85...` with Host dispatch `d_9e5a408e-...`, used bash/glob/read to
verify the existing tech-radar review, and called `workbench_report_done`.
The card reached `review`.

The new deterministic steward executor was then exercised through the dev
bridge:

- `/status` → active project, `review 1`, owner attention `review`.
- `/accept` → card moved to `done`, owner acceptance recorded.
- `/digest` → deterministic portfolio digest:
  `1 个项目 · 已完成 2 · 暂无待办`.

The steward command dock and the 09:30 digest scheduler are now wired into the
Host and client (manual `/digest` remains available). The scheduler was unit
tested; its 09:30 run was not live-fired because the local time was before
09:30. The client dock was not visually verified because the browser bridge is
still disconnected.


## Fifth live run: native subagent + steward commands (2026-12-01)

A smoke card (`Native subagent smoke`, `c_b8207366...`) was created through the
steward `/create` command and dispatched through `/dispatch`. The project main
was instructed to delegate rather than run the command itself; it called the
native `subagent` tool with the fixed `creation-worker` preset.

The worker (`agent-2`, session `17b56703-...`) ran
`bash -c 'echo native-worker-ok'` and returned `native-worker-ok`. The project
main received the completion notice and called `workbench_report_done`; the card
reached `review`.

The steward `/audit` command then showed a visible read-only checklist:
criteria/requirement/evidence pass, evidence link unknown (summary-only
evidence), owner decision unknown, verdict `needs-review`. `/accept` moved the
card to `done`. Tech-radar state: 3 cards, 3 done, 0 open, 0 review.

This verifies:

- native `subagent` + `creation-worker` preset after the `tool-todo` config fix;
- steward `/create`, `/dispatch`, `/audit`, `/accept`;
- the supervisor's visible checklist and owner-final rule.

The panel/steward dock still lacks browser visual verification (bridge
disconnected), and the GitHub remote is not pushed (no auth).


## Sixth live run: LLM steward session (2026-12-01)

A real steward Session was created with `ctx.agents.create` +
`ctx.agentPresets.mount(agentCtx, 'creation-steward')`, Team mode turned off, and
the v4-pro model. The steward's global tools were restricted to
`workbench_steward` and `workbench_ping`; external subagent/CLI/browser tools are
not visible to it.

Steward session: `5305e187-8c13-42db-a4ed-185bbee8b56e`
(`[管家] 项目工作台`).

The first prompt asked it to inspect status through `workbench_steward`. It
called `workbench_steward({action:'status'})`, received the canonical status
(3 done, 0 open), and replied naturally:

> 项目状态正常：热点追踪工作台（tech-radar）处于 active 状态，待办 0、进行中 0、待验收 0、已完成 3。

This satisfies the user-facing architecture: the user can talk to the steward
session; the steward can only act through the workbench tool; project mains own
worker delegation. The panel has a "联系管家" button that ensures/opens this
session. Browser visual verification of that button is still pending.


## Seventh live run: independent supervisor session (2026-12-01)

A separate `creation-supervisor` Session was created with v4-pro, Team off, and
the `creation-supervisor` preset. Its global tool view was restricted to
`workbench_supervisor`/`workbench_ping`; it has no dispatch, accept, subagent or
browser tools. Session: `4a29fdb9-520e-44b0-900a-4500f01a97d6`
(`[审核] 项目工作台`).

It called `workbench_supervisor({action:'audit', cardId:...})` on the completed
smoke card and `workbench_supervisor({action:'review'})` (review count was 0
because all cards were already done). The audit tool returns the same visible
checklist as the steward `/audit` command, but the supervisor cannot accept.
This is the independent read-only reviewer; the owner still makes the final
decision.

The panel now has both "联系管家" and "独立审核" buttons; browser visual
verification remains pending because the bridge is disconnected.


## Client render smoke (no browser, 2026-12-01)

The client panel was loaded through its real `window.__ModuleLoader__` factory
with React 18 and `react-test-renderer` from a temporary dependency install. A
fake RPC layer returned one active project and one todo card. The rendered tree
included all expected text and controls:

`项目工作台 | 热点追踪工作台 | Native subagent smoke | 管家指令台 | 联系管家 | 独立审核 | 资源 ok`

This verifies the React tree and data path after the dock/resource/audit changes.
A click smoke also invoked the rendered "联系管家" and "独立审核" buttons; the fake
RPC opened `steward-1` and `supervisor-1` sessions in the captured workspace.
It is not a pixel-level browser test; the browser bridge is still disconnected,
so visual verification remains pending.

Also fixed `npm run validate`: with no path it now validates every
`projects/*.workbench.yaml`; all six pilot manifests are `VALID`.


## Final install (2026-12-01, T17)

The temporary `workbench_dev` tool is disabled unless `WORKBENCH_DEV=1`; after
the final plugin reload the agent tool schema exposed only `workbench_ping`, and
the live state remained intact:

- tech-radar: 3 cards, all `done`.
- 70/70 tests passing; all six pilot manifests `VALID`.
- The final reload disposed the previously live steward/supervisor sessions;
  the panel buttons recreate them.

The only remaining external steps are pixel/click browser verification (browser
bridge disconnected) and GitHub push (`gh` not authenticated).


## v2 iteration + Codex Astra verification (2026-12-01)

- Project/card/session archive UI and `session.archive` RPC delivered; cards can
  return or archive, projects archive from the project row, owner main session
  archive is best-effort on project archive.
- Dispatch briefs now include a 当前进展 section; steward `/status` lists the
  latest dispatches and running cards.
- Review cards show task requirement, acceptance criteria, evidence paths/URLs,
  dispatch info and a structured audit checklist; project tabs are draggable and
  remember the last selected project.
- Codex Astra smoke card `c_9a10e9c9` returned `OK` via `codex_astra`
  (`gpt-6-astra`, `~/.local/bin/codex` 0.172.0). The earlier session
  `session-bbeb44a7` confirmed the same CLI path; the previous provider failure
  came from using `gpt-6.2-astra` and a stale fnm Codex 0.142.5.
- The desktop profile `subagent-codex` PATH was corrected to `~/.local/bin`
  (effective on the next DSH restart). Sol app-server still returns product-error.
