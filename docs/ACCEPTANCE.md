# Acceptance record

Updated: 2026-12-01 (Phase 0 start)

## Phase 0 checklist

- [x] Local repo initialized at `/Users/luojiawei/Desktop/project-workbench`.
- [x] Directory scaffold (`packages/protocol`, `core`, `dsh`, `cli`, `skills`,
      `adapters`, `projects`, `docs`, `scripts`, `test`).
- [x] `workbench/v1` project manifest JSON Schema.
- [x] Manifest loader/validator (Ajv + YAML) with semantic checks.
- [x] `workbench validate` / `register --dry-run` / `event emit` CLI.
- [x] Pilot manifests: tech-radar, creation-workbench, stock-assistant,
      feasibility, tesla-interview, template.
- [x] Protocol tests (7 passing).
- [x] Core foundation: store/lifecycle/service; 18 core tests added.
- [x] DSH Host integration: lazy core service, `/api/project-workbench` methods
  (`state.get`, project/card create, claim/report/accept/reject/return/cancel),
  and a minimal board UI (project tabs, four columns, create project/card,
  accept/reject, simulated claim/report, pause/resume). 5 RPC tests added.
- [x] `npm test`: **89/89 passing** (protocol + core + RPC + orchestration + scheduler/monitor + steward/digest + resource guard + CLI validate + session persistence).
- [x] v2 iteration delivered: Project/Card/Session archive UI + `session.archive` RPC; dispatch brief progress section + `/status` recent dispatches; unified task/review details with audit checklist; draggable project tabs with remembered selection; claim TTL 30 minutes.
- [x] Codex Astra live verification: `codex_astra` returned `OK` on smoke card `c_9a10e9c9`; provider uses `gpt-6-astra` + `~/.local/bin/codex` 0.172.0. Sol provider still returns product-error; v2 cards intentionally use Astra for plan/review.
- [x] Agent presets registered and active: `preset-creation-steward`,
  `preset-creation-project-main`, `preset-creation-worker`.
- [x] `workbench_ping` tool registered and called successfully
  (`{"ok":true,"protocol":"workbench/v1"}`).
- [x] Project-main dispatch orchestration: lazy main session, Team enable,
  rename, prompt + flush, pool/claim/report helpers (unit tested with a fake
  DSH context).
- [x] `workbench_dev` live-spike tool was used for Phase 1 and is now disabled
  by default (`WORKBENCH_DEV=1` to enable).
- [x] Host pool scheduler, resource monitor and `digest.get`/`resources.get` RPC
  added and unit tested.
- [x] Four Codex provider rows (`workbench-astra/sol/luna/terra`) and corresponding
  `tool-subagent` tools added to the project-main preset; all rows active.
  `providerName` and `maxDepth: provider-managed` were required config fields.
- [x] Pool scheduler auto-wake verified: a todo card caused a project main to be
  created and prompted on plugin activation, without a manual dispatch.
- [x] `resources.get` and `digest.get` RPCs implemented and tested.
- [x] Supervisor audit core + `audit.get` RPC: read-only checklist, owner remains
  final acceptor.
- [x] Claim reliability: pool returns 1-based `index`; `workbench_claim` accepts
  `index` and Host-generates `dispatchId`. Index claim verified live with dispatch
  `d_9e5a408e-4700-4346-9011-5f91c2f412a2`.
- [x] Index claim completed live: second card moved to `review` via
  `workbench_report_done`, then steward `/accept` moved it to `done`.
- [x] Steward command dock executor (status/digest/dispatch/accept/reject/return/
  create/audit/pause/resume) + RPC + panel dock; `/status`, `/accept`, `/digest`
  verified live through the dev bridge.
- [x] Daily digest scheduler at 09:30 Asia/Shanghai + manual `/digest`; unit
  tested. 09:30 live fire not observed yet.
- [x] Native `subagent` completion with the fixed `creation-worker` preset:
  worker `agent-2` ran `echo native-worker-ok`; main reported done; card reached
  review, then steward accepted it.
- [x] Steward `/create`, `/dispatch`, `/audit`, `/accept` verified live on the
  smoke card; tech-radar finished with 3 done / 0 open.
- [x] Real LLM steward Session: v4-pro, Team off, preset mounted, global tools
  restricted to `workbench_steward`/`workbench_ping`; it called the tool and
  replied naturally. Session `5305e187-...`.
- [x] Independent supervisor Session (`creation-supervisor`, v4-pro, Team off,
  tools restricted to `workbench_supervisor`/`workbench_ping`); audit tool and
  read-only review count verified. Session `4a29fdb9-...`.
- [x] `npm run validate` with no path validates all six project manifests.
- [x] Client panel React render smoke: title/project/card/steward dock/buttons/
  resource chip all present via fake RPC.
- [x] Client click smoke: rendered "联系管家"/"独立审核" buttons called the session
  RPC and opened the returned sessions. Pixel-level browser verification remains
  pending (bridge disconnected).
- [x] Live dispatch through a real project-main Session: created, Team on,
  preset mounted, brief prompted, `workbench_pool` + `workbench_claim` called,
  card moved to in_progress with a dispatch and claim. See `docs/LIVE-SPIKE.md`.
- [x] Project main delegated after native `subagent` failed on a worker-preset
  `tool-todo` config error; it fell back to `subagent_codex` (`radar-reviewer`).
  Worker preset `allowParallelInProgress` fixed in the patch.
- [x] Live completion: project main fell back to `subagent_codex`, waited for
  `radar-reviewer`, called `workbench_report_done`, card reached `review` with
  three evidence entries, then owner acceptance moved it to `done`.
- [x] Live deliverable: `docs/research/tech-radar/review-说明-20261123T184455000.md`
  was produced in the 创作工作台 checkout (untracked there).
- [ ] Replace the temporary global `workbench_dev` tool with the owner/steward
  path before production.
- [x] Codex model verification script run and result recorded.
  - `2026-12-01T02:01:21+08:00`, Codex CLI 0.172.0, all five models passed:
    `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-5.6-luna`, `gpt-6.1-terra`.
- [x] `workbench-integrate` skill reviewed against the CLI.
- [x] Astra architecture/aesthetic draft (3 directions, recommendation A).
  - `docs/SPEC.md` expanded to a 282-line v1 architecture spec.
  - `docs/AESTHETIC.md` records A/B/C and recommends A.
  - `docs/aesthetic/a-compact/`, `b-plane/`, `c-vibe/` are local HTML/CSS
    prototypes; Astra verified them with local WebKit at desktop/narrow widths,
    dark mode, keyboard tab switching, drawer focus return, and manual digest
    preview. No external assets or network calls.
- [~] DSH adapter contract spike:
  - [x] `main` + `sidebar.panellist` registration code installed and active
    (`dsh-project-workbench` v0.0.1, row `include:project-workbench`).
  - [x] RPC route `/api/project-workbench` with `code/message/details` errors;
    `ping`, `diag`, `state.get`, project/card methods implemented.
  - [x] `workbench_ping` Host tool registered.
  - [x] Core service integrated (lazy state under `$DSH_HOME/integrations/project-workbench/`).
  - [x] Minimal board UI: project tabs, four columns, create project/card,
    accept/reject, simulated claim/report, pause/resume.
  - [ ] Panel/RPC visual click-through (browser bridge not connected; user can
    refresh the DSH GUI and open “项目工作台”).
  - [ ] `ctx.agents.create` + Team on/off before first prompt.
  - [ ] native `subagent` + continuation.
  - [ ] Codex provider rows (Astra/Sol/Luna/Terra).
  - [ ] cold token read / reconcile.
- [x] Initial git commit (`c8fe3a7`).
- [x] Second commit for Astra docs/prototypes + DSH spike (`193b3f3`).
- [ ] GitHub remote created/pushed (requires `gh auth login` or `GH_TOKEN`;
      `gh auth status` currently reports no login; `git ls-remote` cannot read
      credentials).

## Commands used

```bash
cd /Users/luojiawei/Desktop/project-workbench
npm install
npm test
node packages/cli/src/cli.mjs validate projects/tech-radar.workbench.yaml
npm run verify:codex
```

## Notes

- `npm test` runs protocol, core, DSH RPC, orchestration, and tool-helper tests;
  live DSH agent/session behavior is not covered by unit tests.
- The DSH bundle is installed and active as `dsh-project-workbench` v0.0.1. It
  currently provides the main panel, sidebar entry, `/api/project-workbench`
  ping/diag RPC, and `workbench_ping`; the full role/team/subagent/Codex spike is
  still pending. It was toggled off/on after the diag edit to reload the Host
  plugin; both operations returned `application: applied`.
- The browser bridge was not connected during this record, so the panel was not
  clicked through from this agent. The plugin row is active; a page refresh
  should surface “项目工作台” in the sidebar.
- The product repo (`/Users/luojiawei/Desktop/创作工作台`) was not modified.

- [x] `workbench_dev` disabled by default; T17 installed.
