import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { JsonStore } from '../packages/core/store.mjs'

async function withStore(t, fn) {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-store-'))
  const filePath = join(dir, 'state.json')
  const store = await JsonStore.open({ filePath })
  t.after(async () => {
    await store.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  return fn(store, filePath, dir)
}

test('writes serialized revisions and persists to disk', async t => {
  await withStore(t, async (store, filePath) => {
    const first = await store.update(state => {
      state.settings.first = true
      return state
    })
    assert.equal(first.revision, 1)
    const second = await store.update(state => {
      state.settings.second = true
      return state
    })
    assert.equal(second.revision, 2)
    assert.deepEqual(store.snapshot().settings, { first: true, second: true })
    const onDisk = JSON.parse(await readFile(filePath, 'utf8'))
    assert.equal(onDisk.revision, 2)
    assert.equal(onDisk.settings.second, true)
  })
})

test('serializes concurrent updates', async t => {
  await withStore(t, async store => {
    await Promise.all([
      store.update(state => { state.settings.a = 1; return state }),
      store.update(state => { state.settings.b = 2; return state }),
    ])
    assert.equal(store.snapshot().revision, 2)
    assert.deepEqual(store.snapshot().settings, { a: 1, b: 2 })
  })
})

test('creates a backup of the previous revision', async t => {
  await withStore(t, async (store, filePath, dir) => {
    await store.update(state => { state.settings.one = 1; return state })
    await store.update(state => { state.settings.two = 2; return state })
    const backups = await readdir(join(dir, 'backups'))
    assert.ok(backups.includes('state-000001.json'))
    const backup = JSON.parse(await readFile(join(dir, 'backups', 'state-000001.json'), 'utf8'))
    assert.equal(backup.revision, 1)
    assert.equal(backup.settings.one, 1)
  })
})

test('refuses a second writer while the first is open', async t => {
  await withStore(t, async (store, filePath) => {
    await assert.rejects(JsonStore.open({ filePath }), error => {
      assert.equal(error.code, 'workbench/store-locked')
      return true
    })
    await store.close()
    const reopened = await JsonStore.open({ filePath })
    assert.equal(reopened.snapshot().revision, 0)
    await reopened.close()
  })
})

test('recovers the latest valid backup when the main file is corrupt', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-store-'))
  const filePath = join(dir, 'state.json')
  const store = await JsonStore.open({ filePath })
  await store.update(state => { state.settings.one = 1; return state })
  await store.update(state => { state.settings.two = 2; return state })
  await store.close()
  await writeFile(filePath, '{not json', 'utf8')
  const recovered = await JsonStore.open({ filePath })
  t.after(async () => {
    await recovered.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  assert.equal(recovered.snapshot().revision, 1)
  assert.equal(recovered.snapshot().settings.one, 1)
})
