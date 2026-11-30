import assert from 'node:assert/strict'
import test from 'node:test'
import {
  availableSlots,
  eligibleCards,
  poolSignature,
  shouldWakePool,
  sortByPriority,
} from '../packages/core/pool.mjs'

const NOW = '2026-12-01T00:00:00.000Z'
const project = { id: 'p1', state: 'active', visibility: 'normal', maxActiveRuns: 2 }

function card(id, overrides = {}) {
  return {
    id,
    projectId: 'p1',
    title: id,
    status: 'todo',
    priority: 'medium',
    overlays: [],
    archivedAt: null,
    cancelledAt: null,
    attention: [],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

test('eligible cards exclude archived, cancelled, and needs_human', () => {
  const cards = [
    card('a'),
    card('b', { archivedAt: NOW }),
    card('c', { cancelledAt: NOW }),
    card('d', { overlays: ['needs_human'] }),
    card('e', { status: 'in_progress' }),
  ]
  assert.deepEqual(eligibleCards(cards).map(item => item.id), ['a'])
})

test('sortByPriority puts urgent/high before older medium cards', () => {
  const sorted = sortByPriority([
    card('medium-early', { createdAt: '2026-01-01T00:00:00.000Z' }),
    card('low', { priority: 'low' }),
    card('high', { priority: 'high' }),
    card('urgent', { priority: 'urgent' }),
  ])
  assert.deepEqual(sorted.map(item => item.id), ['urgent', 'high', 'medium-early', 'low'])
})

test('availableSlots counts only claimed/running dispatches', () => {
  const dispatches = [
    { id: 'd1', projectId: 'p1', status: 'claimed' },
    { id: 'd2', projectId: 'p1', status: 'reported' },
    { id: 'd3', projectId: 'p1', status: 'running' },
    { id: 'd4', projectId: 'other', status: 'claimed' },
  ]
  assert.equal(availableSlots(project, dispatches), 0)
  assert.equal(availableSlots({ ...project, maxActiveRuns: 4 }, dispatches), 2)
})

test('shouldWakePool respects state, muted, capacity, cooldown, and signature', () => {
  const cards = [card('a')]
  const base = { project, cards, dispatches: [], now: NOW }
  assert.equal(shouldWakePool(base).wake, true)
  assert.equal(shouldWakePool({ ...base, project: { ...project, state: 'paused' } }).wake, false)
  assert.equal(shouldWakePool({ ...base, project: { ...project, visibility: 'muted' } }).wake, false)
  assert.equal(shouldWakePool({ ...base, cards: [] }).wake, false)
  assert.equal(shouldWakePool({
    ...base,
    dispatches: [
      { id: 'd1', projectId: 'p1', status: 'claimed' },
      { id: 'd2', projectId: 'p1', status: 'running' },
    ],
  }).wake, false)
  const signature = poolSignature(cards, [])
  assert.equal(shouldWakePool({ ...base, lastSignature: signature }).wake, false)
  assert.equal(shouldWakePool({ ...base, lastSignature: signature, manual: true }).wake, true)
  assert.equal(shouldWakePool({
    ...base,
    lastWakeAt: '2026-11-30T23:59:00.000Z',
    lastSignature: 'different',
  }).wake, false)
})

test('poolSignature changes when eligible cards or active runs change', () => {
  const one = poolSignature([card('a')], [])
  const two = poolSignature([card('a'), card('b')], [])
  assert.notEqual(one, two)
  assert.equal(
    poolSignature([card('a')], []),
    poolSignature([card('a'), card('b', { status: 'done' })], []),
  )
})
