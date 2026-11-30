# Implementation plan

Status: Phase 0 in progress.

## Phase 0 — contracts, repo, verification

- New repo/scaffold; protocol schema + validator + CLI.
- `workbench-integrate` skill and pilot manifests.
- Codex model verification record + script.
- Astra architecture/aesthetic draft.
- DSH adapter contract spike (slots/RPC/presets/`ctx.agents.create` + Team/native
  subagent/Codex provider rows/cold token).
- Exit: manifests validate/reject; two projects do not cross; steward has no
  delegation tools; real worker start/stop; Codex preflight recorded.

## Phase 1 — single-card pilot MVP (热点追踪)

- Four-column board, todo card, steward command dock.
- Steward → project main → one worker; plan/progress/done; accept/reject.
- mask/mute; basic token/cost visibility; manual digest.
- Exit: one real tech-radar card completes; chat triggers real actions; reload is
  traceable.

## Phase 2 — pool, return, roster, resources

- Multi-card pool, atomic claim, project concurrency cap, completion hook, timed
  pool check, return-to-todo, cancel archive/return.
- Persistent worker roster.
- Outbox/reconcile; Resource Governor.
- Exit: multiple cards do not cross; returned/cancelled cards behave; resource
  thresholds trigger and recover; user sessions are not killed.

## Phase 3 — supervisor, digest, Codex workers

- Visible audit checklist; automatic review trigger.
- Daily 09:30 digest + manual; per-project + portfolio; history.
- Codex Astra/Sol/Luna/Terra provider rows; token completeness; cold reconcile.
- Exit: audit logic visible; digest daily and time-configurable; Codex tasks run;
  cost/token figures explainable.

## Phase 4 — generalization

- Second DSH project onboarded via manifest; card delete/downgrade; export;
  visual routing; optional non-DSH adapter.
- Exit: second project passes validation and runs; extensions independently
  accepted.

## Estimates

Pilot MVP ~2 weeks; long-lived version with pool/resource/supervisor/Codex/digest
~5–7 weeks. Re-estimate after Phase 0.

## Guardrails

- Keep the product repo untouched.
- Don't commit untracked product assets from the product repo.
- Don't build non-DSH runtime adapters in v1.
- Don't add cost limits/estimates.
- Don't auto-redispatch unknown outcomes.
- Don't kill user sessions for resources.
