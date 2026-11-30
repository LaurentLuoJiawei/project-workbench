import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_RESOURCE_THRESHOLDS, evaluateResources } from '../packages/core/resource.mjs'

const GB = 1024 ** 3

test('reports ok and accepts new work when metrics are below soft thresholds', () => {
  const result = evaluateResources({
    rssBytes: 2 * GB,
    freeMemBytes: 12 * GB,
    eventLoopLagMs: 20,
    workersGlobal: 1,
    workersProject: 1,
    codexProcesses: 0,
    jobs: 2,
    queue: 0,
    stateBytes: 1024,
  })
  assert.equal(result.level, 'ok')
  assert.deepEqual(result.triggers, [])
  assert.equal(result.actions.acceptNewWork, true)
})

test('soft memory pressure queues new work', () => {
  const result = evaluateResources({ rssBytes: 4.5 * GB })
  assert.equal(result.level, 'soft')
  assert.equal(result.actions.acceptNewWork, false)
  assert.equal(result.actions.queueNewWork, true)
  assert.equal(result.triggers[0].metric, 'rssBytes')
})

test('hard free-memory pressure stops idle workers', () => {
  const result = evaluateResources({ freeMemBytes: 3 * GB })
  assert.equal(result.level, 'hard')
  assert.equal(result.actions.stopIdleWorkers, true)
  assert.equal(result.actions.persistAndStopScheduler, false)
})

test('emergency metrics persist and stop the scheduler', () => {
  const result = evaluateResources({ rssBytes: 9 * GB, freeMemBytes: 1 * GB })
  assert.equal(result.level, 'emergency')
  assert.equal(result.actions.persistAndStopScheduler, true)
  assert.equal(result.triggers.length, 2)
})

test('ignores absent metrics and honors custom thresholds', () => {
  const result = evaluateResources({ rssBytes: 1.1 * GB }, {
    ...DEFAULT_RESOURCE_THRESHOLDS,
    rssBytes: { soft: 1 * GB, hard: 2 * GB, emergency: 3 * GB },
  })
  assert.equal(result.level, 'soft')
  assert.equal(evaluateResources({}).level, 'ok')
})
