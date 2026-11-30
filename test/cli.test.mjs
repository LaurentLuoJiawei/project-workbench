import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import test from 'node:test'

const run = promisify(execFile)
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

test('validate with no path checks every project manifest', async () => {
  const { stdout, stderr } = await run(process.execPath, ['packages/cli/src/cli.mjs', 'validate'], {
    cwd: ROOT,
  })
  assert.equal(stderr, '')
  assert.match(stdout, /tech-radar\.workbench\.yaml/)
  assert.match(stdout, /creation-workbench\.workbench\.yaml/)
  assert.match(stdout, /VALID/)
  assert.doesNotMatch(stdout, /INVALID/)
})
