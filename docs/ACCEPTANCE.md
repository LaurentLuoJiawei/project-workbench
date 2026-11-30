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
- [x] Codex model verification script run and result recorded.
  - `2026-12-01T02:01:21+08:00`, Codex CLI 0.172.0, all five models passed:
    `gpt-6.2-astra`, `gpt-6.2-sol`, `gpt-6.1-sol`, `gpt-5.6-luna`, `gpt-6.1-terra`.
- [ ] `workbench-integrate` skill reviewed against the CLI.
- [ ] Astra architecture/aesthetic draft (3 directions, recommendation A).
- [ ] DSH adapter contract spike:
  - [ ] `main` + `sidebar.panellist` registration
  - [ ] RPC error envelope with `details`
  - [ ] `ctx.agents.create` + Team on/off before first prompt
  - [ ] native `subagent` + continuation
  - [ ] Codex provider rows (Astra/Sol/Luna/Terra)
  - [ ] cold token read / reconcile
- [ ] Initial git commit.
- [ ] GitHub remote created/pushed (requires `gh auth login`).

## Commands used

```bash
cd /Users/luojiawei/Desktop/project-workbench
npm install
npm test
node packages/cli/src/cli.mjs validate projects/tech-radar.workbench.yaml
npm run verify:codex
```

## Notes

- `npm test` currently runs the protocol tests only; core/DSH tests arrive with
  their implementations.
- The DSH bundle is not built/installed yet; `register` intentionally refuses a
  real registration until the adapter is wired.
- The product repo (`/Users/luojiawei/Desktop/创作工作台`) was not modified.
