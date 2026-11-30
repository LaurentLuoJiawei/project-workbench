import assert from 'node:assert/strict'
import test from 'node:test'
import { createStewardCommands } from '../packages/dsh/steward.mjs'

const NOW = '2026-12-01T00:00:00.000Z'

function setup() {
  const calls = []
  const cards = {
    c1: {
      id: 'c1', projectId: 'p1', title: 'Todo card', status: 'todo', priority: 'high',
      requirement: 'Do it', overlays: [], attention: [], archivedAt: null,
      createdAt: NOW, updatedAt: NOW, attempt: 0, returnCount: 0, evidence: [],
    },
    c2: {
      id: 'c2', projectId: 'p1', title: 'Review card', status: 'review', priority: 'medium',
      requirement: 'Review it', overlays: [], attention: [], archivedAt: null,
      createdAt: NOW, updatedAt: NOW, attempt: 1, returnCount: 0,
      evidence: [{ label: 'report', path: '/tmp/report.md', summary: 'done' }],
    },
    c3: {
      id: 'c3', projectId: 'p1', title: 'Active card', status: 'in_progress', priority: 'high',
      requirement: 'Active', overlays: [], attention: [], archivedAt: null,
      createdAt: NOW, updatedAt: NOW, attempt: 1, returnCount: 0, evidence: [],
    },
  }
  const project = {
    id: 'p1', name: 'P1', state: 'active', visibility: 'normal',
    acceptance: [{ id: 'a1', criteria: 'Evidence exists' }],
    work: { todo: 1, in_progress: 1, review: 1, done: 0 },
    attention: null,
  }
  const core = {
    snapshot: () => ({ projects: [project], cards: Object.values(cards), dispatches: [] }),
    acceptCard: (id, options) => { calls.push(['accept', id, options]); return { ...cards[id], status: 'done' } },
    rejectCard: (id, options) => { calls.push(['reject', id, options]); return { ...cards[id], status: 'todo' } },
    returnCard: (id, options) => { calls.push(['return', id, options]); return { ...cards[id], status: 'todo' } },
    createCard: input => { calls.push(['create', input]); return { id: 'c4', ...input } },
    pauseProject: (id, actor) => { calls.push(['pause', id, actor]); return { ...project, state: 'paused' } },
    resumeProject: (id, actor) => { calls.push(['resume', id, actor]); return { ...project, state: 'active' } },
  }
  const orchestrator = {
    dispatchCard: async cardId => {
      calls.push(['dispatch', cardId])
      return { sessionId: 's1', cardId }
    },
  }
  return { steward: createStewardCommands({ getService: async () => core, orchestrator }), calls }
}

test('status and digest are read-only and actionable', async () => {
  const { steward, calls } = setup()
  const status = await steward.run('/status')
  assert.match(status.reply, /P1/)
  assert.equal(calls.length, 0)
  const digest = await steward.run('/digest')
  assert.match(digest.reply, /项目工作台日报/)
})

test('dispatch picks the top todo card and returns the host session', async () => {
  const { steward, calls } = setup()
  const result = await steward.run('/dispatch')
  assert.deepEqual(calls[0], ['dispatch', 'c1'])
  assert.match(result.reply, /已派单/)
  assert.equal(result.data.sessionId, 's1')
})

test('accept, reject, return and audit target the actionable card', async () => {
  const { steward, calls } = setup()
  await steward.run('/accept')
  assert.equal(calls[0][0], 'accept')
  assert.equal(calls[0][1], 'c2')

  await steward.run('/reject 1 证据不足')
  assert.equal(calls[1][0], 'reject')
  assert.equal(calls[1][1], 'c2')
  assert.equal(calls[1][2].note, '证据不足')

  await steward.run('/return')
  assert.equal(calls[2][0], 'return')
  assert.equal(calls[2][1], 'c3')

  const audit = await steward.run('/audit')
  assert.match(audit.reply, /最终验收仍由 owner 决定/)
})

test('create and pause/resume mutate the current project', async () => {
  const { steward, calls } = setup()
  const created = await steward.run('/create 新卡 | 新需求')
  assert.equal(calls[0][0], 'create')
  assert.equal(calls[0][1].title, '新卡')
  assert.equal(calls[0][1].requirement, '新需求')
  assert.equal(created.data.cardId, 'c4')
  await steward.run('/pause')
  await steward.run('/resume')
  assert.equal(calls[1][0], 'pause')
  assert.equal(calls[2][0], 'resume')
})
