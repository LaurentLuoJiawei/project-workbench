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
    snapshot: () => ({
      projects: [project],
      cards: Object.values(cards),
      dispatches: [
        { id: 'd-aaa11111', projectId: 'p1', status: 'claimed', owner: 'owner-aaaaaaaa', createdAt: '2026-12-01T00:00:00.000Z' },
        { id: 'd-bbb22222', projectId: 'p1', status: 'accepted', owner: 'owner-bbbbbbbb', createdAt: '2026-11-30T23:00:00.000Z' },
        { id: 'd-ccc33333', projectId: 'p1', status: 'failed', owner: 'owner-cccccccc', createdAt: '2026-11-30T22:00:00.000Z' },
      ],
    }),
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
  assert.match(status.reply, /最近派单/)
  assert.match(status.reply, /d-aaa111/)
  assert.match(status.reply, /已领取/)
  assert.match(status.reply, /owner-aa/)
  assert.match(status.reply, /d-bbb222/)
  assert.match(status.reply, /已验收/)
  assert.match(status.reply, /d-ccc333/)
  assert.match(status.reply, /失败/)
  // running card detail and dispatch time format
  assert.match(status.reply, /进行中：Active card（c3，claim 至 \?Z）/)
  assert.match(status.reply, /2026-12-01 00:00/)
  assert.match(status.reply, /2026-11-30 23:00/)
  assert.match(status.reply, /2026-11-30 22:00/)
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

test('/status sorts dispatches desc, truncates to 5 and filters by project', async () => {
  const project1 = { id: 'p1', name: 'P1', state: 'active', visibility: 'normal', work: { todo: 0, in_progress: 0, review: 0, done: 0 }, attention: null }
  const project2 = { id: 'p2', name: 'P2', state: 'active', visibility: 'normal', work: { todo: 0, in_progress: 0, review: 0, done: 0 }, attention: null }
  const project3 = { id: 'p3', name: 'P3', state: 'active', visibility: 'normal', work: { todo: 0, in_progress: 0, review: 0, done: 0 }, attention: null }
  // Deliberately shuffled input: the implementation must sort by createdAt desc.
  const dispatches = [
    { id: 'd-p1-03', projectId: 'p1', status: 'reported', owner: 'o-03', createdAt: '2026-12-01T03:00:00.000Z' },
    { id: 'd-p2-01', projectId: 'p2', status: 'claimed', owner: 'o-p2', createdAt: '2026-12-01T08:00:00.000Z' },
    { id: 'd-p1-07', projectId: 'p1', status: 'claimed', owner: 'o-07', createdAt: '2026-12-01T07:00:00.000Z' },
    { id: 'd-p1-01', projectId: 'p1', status: 'cancelled', owner: 'o-01', createdAt: '2026-12-01T01:00:00.000Z' },
    { id: 'd-p1-05', projectId: 'p1', status: 'failed', owner: 'o-05', createdAt: '2026-12-01T05:00:00.000Z' },
    { id: 'd-p1-02', projectId: 'p1', status: 'expired', owner: 'o-02', createdAt: '2026-12-01T02:00:00.000Z' },
    { id: 'd-p1-06', projectId: 'p1', status: 'accepted', owner: 'o-06', createdAt: '2026-12-01T06:00:00.000Z' },
    { id: 'd-p1-04', projectId: 'p1', status: 'rejected', owner: 'o-04', createdAt: '2026-12-01T04:00:00.000Z' },
  ]
  const core = {
    snapshot: () => ({ projects: [project1, project2, project3], cards: [], dispatches }),
  }
  const steward = createStewardCommands({ getService: async () => core, orchestrator: {} })
  const reply = (await steward.run('/status')).reply

  const p1Section = reply.slice(reply.indexOf('P1（p1）'), reply.indexOf('P2（p2）'))
  const expectedDesc = ['d-p1-07', 'd-p1-06', 'd-p1-05', 'd-p1-04', 'd-p1-03']
  const positions = expectedDesc.map(id => p1Section.indexOf(id))
  for (const position of positions) assert.ok(position !== -1)
  for (let index = 1; index < positions.length; index += 1) {
    assert.ok(positions[index - 1] < positions[index], `${expectedDesc[index - 1]} 应排在 ${expectedDesc[index]} 之前`)
  }
  assert.doesNotMatch(p1Section, /d-p1-02/)
  assert.doesNotMatch(p1Section, /d-p1-01/)
  assert.doesNotMatch(p1Section, /d-p2-01/)
  assert.match(p1Section, /2026-12-01 07:00/)

  const p2Section = reply.slice(reply.indexOf('P2（p2）'))
  assert.match(p2Section, /d-p2-01/)
  assert.doesNotMatch(p2Section, /d-p1-07/)

  const p3Section = reply.slice(reply.indexOf('P3（p3）'))
  assert.match(p3Section, /最近派单：/)
  assert.match(p3Section, /（无）/)
})
