# @project-workbench/protocol

Manifest contract for project-workbench.

## Files

- `schema/workbench.project.schema.json` — JSON Schema (draft 2020-12) for
  `workbench.project.yaml` / `.json`.
- `validate.mjs` — loader + Ajv validation + semantic checks.

## API

```js
import { loadManifest, validateManifest, formatValidation } from './validate.mjs'

const manifest = await loadManifest('workbench.project.yaml')
const result = await validateManifest(manifest)
console.log(formatValidation(result))
// result: { ok, errors: [{path,message,keyword}], warnings: [...] }
```

## Semantic rules

- `kind=agent` requires `repo` or `cwd`.
- `kind=manual` with `adapter=dsh` is a warning.
- Missing planner route is a warning (workspace default is used).
- Empty acceptance is a warning (supervisor cannot audit completion).
- Muted agent projects are warned that they will not be woken or included in
  digests.

Protocol is `workbench/v1`; future versions must keep a compatible reader or add
a migration.
