import assert from 'node:assert/strict'
import test from 'node:test'
import { createPoolScheduler } from '../packages/dsh/pool-scheduler.mjs'

const NOW = '2026-12-01T00:00:00.000Z'

function snapshot() {
  return {
    projects: [{ id: 'p1', name: 'P1', state: 'active', visibility: 'normal', maxActiveRuns: 2 }],
    cards: [{
      id: 'c1', projectId: 'p1', title: 'Card', status: 'todo', priority: 'high',
      overlays: [], archivedAt: null, cancelledAt: null, attention: [],
      createdAt: NOW, updatedAt: NOW,
    }],
    dispatches: [],
  }
}

function setup(overrides = {}) {
  const dispatched = []
  const scheduler = createPoolScheduler({
    getService: async () => ({ snapshot }),
    orchestrator: {
      projectMainStatus: () => ({ running: false, live: true }),
      dispatchCard: async cardId => {
        dispatched.push(cardId)
        return { sessionId: 's1' }
      },
    },
    clock: () => NOW,
    intervalMs: 60_000,
    ...overrides,
  })
  return { scheduler, dispatched }
}

test('tick wakes an idle project main for todo work, then dedupes', async () => {
  const { scheduler, dispatched } = setup()
  const first = await scheduler.tick(false)
  assert.deepEqual(dispatched, ['c1'])
  assert.equal(first.results[0].cardId, 'c1')
  const second = await scheduler.tick(false)
  assert.deepEqual(dispatched, ['c1'])
  assert.equal(second.results.length, 0)
  const manual = await scheduler.tick(true)
  assert.deepEqual(dispatched, ['c1', 'c1'])
  assert.equal(manual.results.length, 1)
})

test('skips a running main and hard resource pressure', async () => {
  const running = setup({ orchestrator: {
    projectMainStatus: () => ({ running: true, live: true }),
    dispatchCard: async () => { throw new Error('must not dispatch') },
  } })
  await running.scheduler.tick(false)
  assert.deepEqual(running.dispatched, [])

  const pressured = setup({ getResourceDecision: () => ({ decision: { level: 'hard' } }) })
  const result = await pressured.scheduler.tick(false)
  assert.equal(result.skipped, 'resource')
  assert.deepEqual(pressured.dispatched, [])
})
