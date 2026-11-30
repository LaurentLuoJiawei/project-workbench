import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPortfolioDigest, buildProjectDigest } from '../packages/core/digest.mjs'

const NOW = '2026-12-01T00:00:00.000Z'

function project(id, overrides = {}) {
  return { id, name: id, state: 'active', visibility: 'normal', ...overrides }
}

function card(id, projectId, overrides = {}) {
  return {
    id,
    projectId,
    title: id,
    status: 'todo',
    priority: 'medium',
    overlays: [],
    attention: [],
    archivedAt: null,
    returnCount: 0,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-30T00:00:00.000Z',
    ...overrides,
  }
}

test('project digest summarizes work, decisions, review, and next actions', () => {
  const digest = buildProjectDigest({
    project: project('tech-radar'),
    cards: [
      card('todo', 'tech-radar'),
      card('review', 'tech-radar', { status: 'review' }),
      card('blocked', 'tech-radar', {
        status: 'in_progress',
        attention: [{ kind: 'blocked', reason: 'no source', since: NOW, source: 'host' }],
      }),
      card('done', 'tech-radar', { status: 'done' }),
    ],
    dispatches: [{ id: 'd1', projectId: 'tech-radar', status: 'claimed' }],
    now: NOW,
  })
  assert.equal(digest.scope, 'project')
  assert.equal(digest.facts.work.todo, 1)
  assert.equal(digest.facts.work.review, 1)
  assert.equal(digest.facts.decisions.length, 1)
  assert.equal(digest.facts.activeRuns, 1)
  assert.ok(digest.nextActions.some(action => action.includes('验收')))
  assert.match(digest.text, /待验收 1/)
})

test('project digest filters changes since the previous digest', () => {
  const digest = buildProjectDigest({
    project: project('p1'),
    cards: [
      card('old', 'p1', { updatedAt: '2026-11-20T00:00:00.000Z' }),
      card('new', 'p1', { updatedAt: '2026-11-30T12:00:00.000Z' }),
    ],
    dispatches: [],
    now: NOW,
    since: '2026-11-25T00:00:00.000Z',
  })
  assert.deepEqual(digest.facts.changes.map(item => item.id), ['new'])
})

test('portfolio digest excludes muted and archived projects by default', () => {
  const projects = [
    project('active'),
    project('muted', { visibility: 'muted' }),
    project('archived', { state: 'archived' }),
    project('paused', { state: 'paused' }),
  ]
  const cards = [
    card('a1', 'active'),
    card('a2', 'active', { status: 'review' }),
    card('m1', 'muted'),
    card('x1', 'archived'),
  ]
  const digest = buildPortfolioDigest({ projects, cards, dispatches: [], now: NOW })
  assert.equal(digest.scope, 'portfolio')
  assert.equal(digest.facts.totals.projects, 2)
  assert.deepEqual(digest.facts.projects.map(item => item.projectId), ['active', 'paused'])
  assert.equal(digest.facts.totals.todo, 1)
  assert.equal(digest.facts.totals.review, 1)
  assert.match(digest.text, /2 个项目/)
})
