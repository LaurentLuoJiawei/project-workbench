# @project-workbench/dsh

Planned DSH bundle (Phase 0 contract spike → Phase 1):

- `index.mjs` — Host plugin: RPC route, tools, hooks, scheduler, resource governor.
- `client.js` — `main` panel + `sidebar.panellist` registration.
- `cordis.patch.yml` — host rows + 4 presets (steward / project-main / worker /
  supervisor).
- `locale/*.json`, `icon.svg`, `docs/DETAIL.md` for Plugin Manager.

Contract spike must verify on DSH 0.2.2-rc.3:

- `main`/`sidebar.panellist` slots.
- `connection.fetch.register` + `connection.rpc.call` with `details` in errors.
- `ctx.agents.create` + `agentTeams.setEnabled` before first prompt.
- native `subagent` continuation and `send_message` reuse.
- Codex provider rows with `~/.local/bin` PATH.
- cold token read via projection cache/sessionQuery.

Not implemented yet.
