import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createResourceMonitor, parseVmStatAvailableBytes } from '../packages/dsh/resource-monitor.mjs'

test('samples host metrics and returns a resource decision', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-resource-'))
  const statePath = join(dir, 'state.json')
  await writeFile(statePath, '{}', 'utf8')
  const monitor = createResourceMonitor({
    ctx: { agents: { list: () => [] } },
    statePath,
  })
  t.after(async () => {
    monitor.stop()
    await rm(dir, { recursive: true, force: true })
  })
  const last = await monitor.sample()
  assert.ok(last.sample.rssBytes > 0)
  assert.ok(last.sample.freeMemBytes > 0)
  assert.equal(last.sample.stateBytes, 2)
  assert.ok(['ok', 'soft', 'hard', 'emergency'].includes(last.decision.level))
  assert.equal(monitor.getLast().at, last.at)
})


test('parses macOS vm_stat into reclaimable bytes', () => {
  const sample = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                     6422.
Pages active:                                 533572.
Pages inactive:                               532456.
Pages speculative:                               180.
Pages purgeable:                                5726.
`
  const bytes = parseVmStatAvailableBytes(sample)
  assert.equal(bytes, (6422 + 532456 + 180 + 5726) * 16384)
  assert.equal(parseVmStatAvailableBytes('unknown'), null)
})
