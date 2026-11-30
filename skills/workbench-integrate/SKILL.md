---
name: workbench-integrate
description: Validate and onboard a DSH project into the project-workbench using a workbench.project.yaml manifest. Use when a project needs to join the workbench, a manifest must be checked, or a project's adapter/acceptance/model configuration is being aligned.
---

# Workbench integrate

Use this skill when a DSH project needs to join the project-workbench, or when an
existing `workbench.project.yaml` must be validated against the adapter contract.

The workbench is DSH-first. v1 supports `adapter: dsh` (agent/hybrid projects)
and `adapter: manual` (cards moved manually). Non-DSH runtime adapters are future
work; do not invent one.

## Inputs

- Project root containing `workbench.project.yaml` (or `.json`).
- project-workbench checkout; default `~/Desktop/project-workbench`.
- The owner's intended kind (`agent` / `manual` / `hybrid`), repo/cwd, model
  roles, visibility, and acceptance criteria.

## Steps

1. Read the manifest. Do not guess missing fields; ask the owner.
2. Validate the schema:

   ```bash
   node <workbench>/packages/cli/src/cli.mjs validate <manifest>
   ```

3. If invalid, report every `error <path>: <message>` and stop. Do not register a
   partially valid manifest.
4. Check capabilities that the schema cannot express:
   - `kind=agent` requires `repo` or `cwd`; the path must exist.
   - `kind=manual` should use `adapter=manual`; a `dsh` adapter on a manual project
     is a warning.
   - `adapter` must be `dsh` or `manual` (v1 only).
   - Model roles are `provider/model` strings; verify them against the live DSH
     catalog. `null` means workspace default; say so explicitly.
   - Acceptance criteria must be non-empty for agent/hybrid projects; otherwise
     the supervisor has nothing to audit.
   - `visibility=muted` means no wakes and no digest inclusion; confirm the owner
     wants that.
5. Register:
   - Phase 1+: call the DSH workbench registration tool once it exists.
   - Phase 0 only: `register --dry-run` and report that real registration is
     pending the DSH adapter.
6. Produce a short onboarding report:

   ```text
   VALID
   project: tech-radar (agent, dsh, normal)
   repo: /Users/.../创作工作台 (exists)
   models: planner=deepseek-account/deepseek-v4-pro; executor=deepseek-account/deepseek-flash; visual=default
   acceptance: 3 criteria
   warnings: ...
   next: register via <tool> / fix <field>
   ```

7. Do not modify the project repo, install packages, change DSH configuration, or
   store secrets. The manifest is the only artifact you may propose changing.

## Failure handling

- Schema error: report the field path and expected type/enum; no registration.
- Missing path: report the absolute path checked; ask the owner to fix the
  manifest; do not create directories.
- Model route not found: report the live routes you checked; do not silently
  substitute a different model.
- Unsupported adapter: state that v1 supports `dsh` and `manual` only.
