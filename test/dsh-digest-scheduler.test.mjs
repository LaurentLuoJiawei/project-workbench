import assert from 'node:assert/strict'
import test from 'node:test'
import { createDigestScheduler } from '../packages/dsh/digest-scheduler.mjs'

const service = {
  snapshot: () => ({
    projects: [{ id: 'p1', name: 'P1', state: 'active', visibility: 'normal', work: { todo: 1, in_progress: 0, review: 0, done: 0 }, attention: null }],
    cards: [{
      id: 'c1', projectId: 'p1', title: 'Card', status: 'todo', priority: 'high',
      overlays: [], attention: [], archivedAt: null, returnCount: 0,
      createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-30T00:00:00.000Z',
    }],
    dispatches: [],
  }),
}

test('creates one digest per local day at the configured time', async () => {
  let now = new Date('2026-12-01T01:29:00.000Z') // 09:29 Asia/Shanghai
  const scheduler = createDigestScheduler({
    getService: async () => service,
    time: '09:30',
    timeZone: 'Asia/Shanghai',
    clock: () => now,
  })
  assert.equal((await scheduler.tick()).created, false)
  now = new Date('2026-12-01T01:30:00.000Z')
  const first = await scheduler.tick()
  assert.equal(first.created, true)
  assert.match(first.digest.text, /项目工作台日报/)
  const second = await scheduler.tick()
  assert.equal(second.created, false)
  assert.equal(second.reason, 'already-sent')
  now = new Date('2026-12-02T01:30:00.000Z')
  assert.equal((await scheduler.tick()).created, true)
  assert.equal(scheduler.list().length, 2)
})

test('force creates a digest before the scheduled time', async () => {
  const scheduler = createDigestScheduler({
    getService: async () => service,
    time: '09:30',
    clock: () => new Date('2026-12-01T00:00:00.000Z'),
  })
  const forced = await scheduler.force()
  assert.equal(forced.created, true)
  assert.equal(scheduler.getLatest().scope, 'portfolio')
})
