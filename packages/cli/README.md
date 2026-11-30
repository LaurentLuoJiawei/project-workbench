# @project-workbench/cli

Local CLI for the adapter contract.

```bash
node packages/cli/src/cli.mjs validate projects/tech-radar.workbench.yaml
node packages/cli/src/cli.mjs register projects/tech-radar.workbench.yaml --dry-run
node packages/cli/src/cli.mjs event emit --project tech-radar --event task.returned --task T-12 --payload '{"reason":"blocked"}'
```

- `validate` — JSON Schema + semantic validation; exit 1 on errors.
- `register` — validate then print the normalized registration envelope. Real
  registration is refused until the DSH adapter is wired (Phase 1).
- `event emit` — print a protocol event envelope; adapter wiring is Phase 1.

No network, no secrets, no product-repo writes.
