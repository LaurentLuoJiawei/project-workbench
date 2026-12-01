# project-workbench

DSH-first project progress workbench: projects as tabs, task cards, a steward agent,
per-project main agents, worker subagents, a read-only supervisor, digests, cost
visibility, and local resource governance.

The first pilot project is **热点追踪工作台** (`projects/tech-radar.workbench.yaml`).
The workbench is a separate repository from the 创作工作台 product repo; it manages
that repo (and other DSH projects) through a manifest + validation skill.

## Status

Phase 0 scaffold:

- [x] repository and directory scaffold
- [x] `workbench/v1` project manifest schema
- [x] manifest validator + `workbench validate` CLI
- [x] pilot project manifests
- [x] protocol tests
- [x] Codex model verification record (script included, run recorded in `docs/CODEX_MODELS.md`)
- [x] Astra architecture + 3 aesthetic directions/prototypes (recommendation A)
- [x] DSH Phase 0 panel/sidebar/RPC/tool spike installed; full contract spike pending
- [x] Core foundation: store, lifecycle, service, pool, resource, digest, audit, steward; 89 tests passing
- [x] Host RPC integration + minimal project/card board (Phase 1 scaffolding)
- [x] Agent presets (`creation-steward` / `-project-main` / `-worker`) and project-main dispatch/tools
- [x] Host RPC + integration tests: 89/89 passing (`npm test`)
- [x] Host pool scheduler + resource monitor + digest RPC
- [x] four Codex provider rows (Astra/Sol/Luna/Terra) active and exposed as `codex_*` tools
- [x] initial commit
- [x] GitHub remote created/pushed over SSH (`git@github.com:LaurentLuoJiawei/project-workbench.git`)
- [x] v2 iteration: project/card/session archive, progress in dispatch brief and `/status`, structured acceptance review, draggable project tabs
- [x] Codex Astra provider verified live (`gpt-6-astra`); Sol/Luna/Terra rows remain wired but Sol app-server returns product-error

The DSH plugin, Pool Scheduler, Resource Governor, supervisor Session, 09:30
digest scheduler, steward command dock and Codex provider tools are all built,
installed and live-verified; see `docs/LIVE-SPIKE.md` and `docs/ACCEPTANCE.md`.

## Quick start

```bash
npm install
npm test

# Validate a project manifest
npm run validate -- projects/tech-radar.workbench.yaml

# Prove Codex CLI model availability (consumes quota)
npm run verify:codex
```

## Layout

```text
packages/protocol/   # manifest schema + validator
packages/cli/        # validate / register (dry-run) / event (envelope)
packages/core/       # storage, lifecycle, pool, digest, audit, resources, steward
packages/dsh/        # DSH Host plugin + Client page + presets
skills/              # workbench-integrate skill for project onboarding
adapters/            # dsh + manual adapter contracts
projects/            # project manifests
docs/                # spec, plan, acceptance, Codex/aesthetic/image notes
```

## Project manifest

A project declares identity, kind (`agent` | `manual` | `hybrid`), repo/cwd,
visibility (`normal` | `masked` | `muted`), adapter (`dsh` | `manual`), model
routes, acceptance criteria, and the events it may report. See
`packages/protocol/schema/workbench.project.schema.json` and
`projects/_template.workbench.yaml`.

```bash
node packages/cli/src/cli.mjs validate workbench.project.yaml
```

The `skills/workbench-integrate/SKILL.md` skill walks a DSH agent through
validation and onboarding. Registration is a dry run until the DSH adapter is
wired in Phase 1.

## Safety

- Local-only data; no cloud sync or telemetry.
- Cost is **visible**, not limited or estimated.
- Resource governance is planned: soft thresholds queue work, hard thresholds
  refuse new spawns and stop idle workers; user sessions are never killed.
- Codex workers are one-shot; they are not Agent Teams members.
- Do not put secrets or API keys in project manifests.

## Docs

- [SPEC.md](docs/SPEC.md) — architecture and contracts
- [PLAN.md](docs/PLAN.md) — phases and acceptance
- [ACCEPTANCE.md](docs/ACCEPTANCE.md) — current verification record
- [CODEX_MODELS.md](docs/CODEX_MODELS.md) — verified Codex CLI models and commands
- [AESTHETIC.md](docs/AESTHETIC.md) — three UI directions, recommended A
- [IMAGE_ASSETS.md](docs/IMAGE_ASSETS.md) — imagegen verification and optional use
- [USAGE.md](docs/USAGE.md) — 通过 Workbench 新建自迭代项目的步骤
