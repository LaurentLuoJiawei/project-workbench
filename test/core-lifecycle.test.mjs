import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acceptCard,
  cancelCard,
  claimCard,
  rejectCard,
  reportCard,
  returnCard,
  topAttention,
  workSummary,
} from '../packages/core/lifecycle.mjs'

const NOW = '2026-12-01T00:00:00.000Z'

function makeCard(overrides = {}) {
  return {
    id: 'c1',
    projectId: 'p1',
    title: 'Card',
    requirement: 'Requirement',
    acceptance: [{ id: 'a1', criteria: 'done' }],
    priority: 'medium',
    status: 'todo',
    overlays: [],
    attempt: 0,
    returnCount: 0,
    claim: null,
    currentDispatchId: null,
    evidence: [],
    attention: [],
    acceptanceRecord: null,
    cancelledAt: null,
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  }
}

test('claim moves a todo card to in_progress and records a lease', () => {
  const card = claimCard(makeCard(), { owner: 'main-1', dispatchId: 'd1', now: NOW, ttlMs: 60_000 })
  assert.equal(card.status, 'in_progress')
  assert.equal(card.currentDispatchId, 'd1')
  assert.equal(card.attempt, 1)
  assert.equal(card.claim.owner, 'main-1')
  assert.equal(card.claim.expiresAt, '2026-12-01T00:01:00.000Z')
  assert.equal(card.version, 2)
})

test('claim clears stale return attention and overlays', () => {
  const returned = makeCard({
    status: 'todo',
    overlays: ['blocked'],
    attention: [{ kind: 'blocked', reason: 'reset', since: NOW, source: 'host' }],
  })
  const claimed = claimCard(returned, { owner: 'main-1', dispatchId: 'd1', now: NOW, ttlMs: 60_000 })
  assert.equal(claimed.status, 'in_progress')
  assert.deepEqual(claimed.overlays, [])
  assert.deepEqual(claimed.attention, [])
})

test('report moves an in-progress card to review with attention', () => {
  const claimed = claimCard(makeCard(), { owner: 'main-1', dispatchId: 'd1', now: NOW, ttlMs: 60_000 })
  const reported = reportCard(claimed, {
    dispatchId: 'd1', evidence: [{ id: 'e1', label: 'report.json' }], note: 'ready', now: NOW,
  })
  assert.equal(reported.status, 'review')
  assert.equal(reported.evidence.length, 1)
  assert.equal(topAttention(reported), 'review')
  assert.equal(reported.claim, null)
})

test('only the owner can accept, and only from review', () => {
  const review = makeCard({ status: 'review', currentDispatchId: 'd1', version: 3 })
  assert.throws(() => acceptCard(review, { actor: 'project-main', now: NOW }), error => {
    assert.equal(error.code, 'workbench/forbidden')
    return true
  })
  const done = acceptCard(review, { actor: 'owner', note: 'ok', now: NOW })
  assert.equal(done.status, 'done')
  assert.equal(done.acceptanceRecord.decision, 'accepted')
  assert.equal(done.acceptanceRecord.by, 'owner')
})

test('report clears stale return attention; accept clears all attention', () => {
  const claimed = makeCard({
    status: 'in_progress',
    currentDispatchId: 'd1',
    overlays: ['blocked'],
    attention: [{ kind: 'blocked', reason: 'reset', since: NOW, source: 'host' }],
  })
  const reported = reportCard(claimed, { dispatchId: 'd1', evidence: [], note: 'ready', now: NOW })
  assert.deepEqual(reported.attention.map(item => item.kind), ['review'])
  const accepted = acceptCard(reported, { actor: 'owner', note: 'ok', now: NOW })
  assert.deepEqual(accepted.attention, [])
  assert.equal(accepted.currentDispatchId, null)
})

test('reject requires a note and returns to todo', () => {
  const review = makeCard({ status: 'review', currentDispatchId: 'd1', version: 3 })
  assert.throws(() => rejectCard(review, { actor: 'owner', note: ' ', now: NOW }), error => {
    assert.equal(error.code, 'workbench/invalid-note')
    return true
  })
  const rejected = rejectCard(review, { actor: 'owner', note: 'missing evidence', now: NOW })
  assert.equal(rejected.status, 'todo')
  assert.equal(rejected.returnCount, 1)
  assert.equal(rejected.acceptanceRecord.decision, 'rejected')
})

test('return puts a blocked card back in todo with an overlay', () => {
  const active = makeCard({ status: 'in_progress', currentDispatchId: 'd1', version: 2 })
  const returned = returnCard(active, { kind: 'blocked', reason: 'no source', now: NOW })
  assert.equal(returned.status, 'todo')
  assert.deepEqual(returned.overlays, ['blocked'])
  assert.equal(returned.returnCount, 1)
  assert.equal(topAttention(returned), 'blocked')
})

test('cancel can archive or return to todo', () => {
  const active = makeCard({ status: 'in_progress', currentDispatchId: 'd1', version: 2 })
  const archived = cancelCard(active, { mode: 'archive', note: 'drop', now: NOW })
  assert.equal(archived.archivedAt, NOW)
  assert.equal(archived.cancelledAt, NOW)
  assert.deepEqual(archived.attention, [])

  const returned = cancelCard(active, { mode: 'return', note: 'keep', now: NOW })
  assert.equal(returned.status, 'todo')
  assert.equal(returned.cancelledAt, null)
  assert.ok(returned.overlays.includes('cancelled'))
  const reclaimed = claimCard(returned, { owner: 'o', dispatchId: 'd2', now: NOW, ttlMs: 60_000 })
  assert.equal(reclaimed.status, 'in_progress')
  assert.equal(reclaimed.currentDispatchId, 'd2')
})

test('work summary counts active cards and surfaces the highest attention', () => {
  const blocked = makeCard({
    id: 'c1', status: 'todo', overlays: ['blocked'], attention: [{ kind: 'blocked', reason: 'x', since: NOW, source: 'host' }],
  })
  const review = makeCard({
    id: 'c2', status: 'review', attention: [{ kind: 'review', reason: 'y', since: NOW, source: 'main' }],
  })
  const done = makeCard({ id: 'c3', status: 'done' })
  const archived = makeCard({ id: 'c4', archivedAt: NOW })
  const summary = workSummary([blocked, review, done, archived])
  assert.equal(summary.counts.total, 3)
  assert.equal(summary.counts.todo, 1)
  assert.equal(summary.counts.review, 1)
  assert.equal(summary.counts.done, 1)
  assert.equal(summary.attention.kind, 'blocked')
})


test('work summary counts error and planning overlays', () => {
  const errorCard = makeCard({ id: 'c1', status: 'todo', overlays: ['error'] })
  const planningCard = makeCard({ id: 'c2', status: 'in_progress', overlays: ['planning'] })
  const summary = workSummary([errorCard, planningCard])
  assert.equal(summary.counts.error, 1)
  assert.equal(summary.counts.planning, 1)
})
