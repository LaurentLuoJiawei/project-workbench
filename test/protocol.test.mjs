import assert from 'node:assert/strict'
import test from 'node:test'
import { loadManifest, validateManifest } from '../packages/protocol/validate.mjs'

const techRadar = new URL('../projects/tech-radar.workbench.yaml', import.meta.url)

test('accepts the tech-radar pilot manifest', async () => {
  const manifest = await loadManifest(techRadar)
  const result = await validateManifest(manifest)
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.equal(manifest.project.id, 'tech-radar')
  assert.equal(manifest.project.kind, 'agent')
})

test('rejects a manifest with missing required project fields', async () => {
  const manifest = await loadManifest(techRadar)
  delete manifest.project.name
  const result = await validateManifest(manifest)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some(error => error.path.includes('name')))
})

test('rejects an unsupported protocol version', async () => {
  const manifest = await loadManifest(techRadar)
  manifest.protocol = 'workbench/v0'
  const result = await validateManifest(manifest)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some(error => error.path === '/protocol'))
})

test('rejects agent projects without repo or cwd', async () => {
  const manifest = await loadManifest(techRadar)
  manifest.project.repo = null
  delete manifest.project.cwd
  const result = await validateManifest(manifest)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some(error => error.path === '/project/repo'))
})

test('accepts a manual project without paths', async () => {
  const manifest = await loadManifest(new URL('../projects/tesla-interview.workbench.yaml', import.meta.url))
  const result = await validateManifest(manifest)
  assert.equal(result.ok, true, JSON.stringify(result.errors))
  assert.equal(manifest.project.kind, 'manual')
})

test('rejects unknown top-level fields', async () => {
  const manifest = await loadManifest(techRadar)
  manifest.extra = true
  const result = await validateManifest(manifest)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some(error => error.path === '/'))
})

test('warns when acceptance criteria are empty', async () => {
  const manifest = await loadManifest(techRadar)
  manifest.project.acceptance = []
  const result = await validateManifest(manifest)
  assert.equal(result.ok, true)
  assert.ok(result.warnings.some(warning => warning.path === '/project/acceptance'))
})
