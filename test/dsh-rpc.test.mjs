import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRpcHandler } from '../packages/dsh/rpc.mjs'
import { createWorkbenchHost } from '../packages/dsh/host-service.mjs'

const NOW = '2026-12-01T00:00:00.000Z'

async function setup(t, extra = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-rpc-'))
  const host = createWorkbenchHost({
    statePath: join(dir, 'state.json'),
    clock: () => NOW,
  })
  const handler = createRpcHandler({
    getService: () => host.getService(),
    getCapabilities: () => ({ protocol: 'workbench/v1', services: { ok: true } }),
    ...extra,
  })
  t.after(async () => {
    await host.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  return { handler, host }
}

async function call(handler, method, payload = {}) {
  const request = new Request('http://127.0.0.1/api/project-workbench', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      type: 'client-request',
      rpcId: 'r1',
      method: 'project-workbench',
      payload: { method, payload },
    }),
  })
  const response = await handler(request)
  assert.equal(response.status, 200)
  return response.json()
}

test('ping, diag, and state.get are available without a project', async t => {
  const { handler } = await setup(t)
  const ping = await call(handler, 'ping')
  assert.equal(ping.result.ok, true)
  assert.equal(ping.result.value.protocol, 'workbench/v1')

  const diag = await call(handler, 'diag')
  assert.equal(diag.result.value.services.ok, true)

  const state = await call(handler, 'state.get')
  assert.equal(state.result.ok, true)
  assert.deepEqual(state.result.value.projects, [])
  assert.deepEqual(state.result.value.cards, [])
})

test('creates a project/card and runs the simulated main flow to acceptance', async t => {
  const { handler, host } = await setup(t)
  const project = await call(handler, 'project.create', {
    project: {
      id: 'tech-radar',
      name: 'Tech Radar',
      kind: 'agent',
      adapter: 'dsh',
      visibility: 'normal',
      repo: '/tmp/tech-radar',
    },
  })
  assert.equal(project.result.ok, true)
  assert.equal(project.result.value.id, 'tech-radar')

  const card = await call(handler, 'card.create', {
    projectId: 'tech-radar',
    title: 'Evidence check',
    requirement: 'Verify the top story',
    acceptance: [{ id: 'a1', criteria: 'evidence exists' }],
  })
  assert.equal(card.result.ok, true)
  assert.equal(card.result.value.status, 'todo')

  const service = await host.getService()
  const claimed = await service.claimCard(card.result.value.id, {
    actor: { role: 'project-main', id: 'main-1' },
    dispatchId: 'd1',
  })
  assert.equal(claimed.card.status, 'in_progress')
  assert.equal(claimed.dispatch.id, 'd1')

  const reported = await service.reportCard(card.result.value.id, {
    actor: { role: 'project-main', id: 'main-1' },
    dispatchId: 'd1',
    evidence: [{ id: 'e1', label: 'report.json' }],
    note: 'ready for review',
  })
  assert.equal(reported.status, 'review')

  const accepted = await call(handler, 'card.accept', {
    cardId: card.result.value.id,
    note: 'looks good',
  })
  assert.equal(accepted.result.value.status, 'done')

  const state = await call(handler, 'state.get')
  assert.equal(state.result.value.projects[0].work.done, 1)
  assert.equal(state.result.value.dispatches[0].status, 'accepted')
})

test('rejects malformed envelopes and unknown methods with stable codes', async t => {
  const { handler } = await setup(t)
  const malformed = await handler(new Request('http://127.0.0.1/api/project-workbench', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: 'x', method: 'other', payload: {} }),
  }))
  const malformedBody = await malformed.json()
  assert.equal(malformedBody.result.ok, false)
  assert.equal(malformedBody.result.error.code, 'workbench/bad-request')
  assert.equal(typeof malformedBody.result.error.details, 'object')

  const unknown = await call(handler, 'nope')
  assert.equal(unknown.result.ok, false)
  assert.equal(unknown.result.error.code, 'workbench/unknown-method')
  assert.equal(unknown.result.error.details.method, 'nope')
})

test('maps service errors with details', async t => {
  const { handler } = await setup(t)
  const missing = await call(handler, 'card.accept', { cardId: 'missing' })
  assert.equal(missing.result.ok, false)
  assert.equal(missing.result.error.code, 'workbench/card-not-found')
  assert.equal(missing.result.error.details.cardId, 'missing')
})

test('steward.command delegates to the steward handler', async t => {
  const { handler } = await setup(t, {
    steward: {
      async run(text, context) {
        return { reply: `steward:${text}`, projectId: context.projectId ?? null }
      },
    },
  })
  const result = await call(handler, 'steward.command', { text: '/status', projectId: 'p1' })
  assert.equal(result.result.ok, true)
  assert.equal(result.result.value.reply, 'steward:/status')
  assert.equal(result.result.value.projectId, 'p1')
})

test('card.dispatch is blocked under hard resource pressure', async t => {
  const { handler } = await setup(t, {
    getResources: () => ({ decision: { level: 'hard', triggers: [{ metric: 'rssBytes', value: 9 }] } }),
    dispatchCard: async () => ({ sessionId: 's1' }),
  })
  await call(handler, 'project.create', {
    project: { id: 'p1', name: 'P1', kind: 'agent', adapter: 'dsh', visibility: 'normal', repo: '/tmp/p1' },
  })
  const created = await call(handler, 'card.create', { projectId: 'p1', title: 'Card', requirement: 'Do it' })
  const result = await call(handler, 'card.dispatch', { cardId: created.result.value.id })
  assert.equal(result.result.ok, false)
  assert.equal(result.result.error.code, 'workbench/resource-pressure')
})

test('steward/supervisor session RPCs use the orchestrator', async t => {
  const calls = []
  const { handler } = await setup(t, {
    orchestrator: {
      async ensureSteward() { calls.push('steward'); return { sessionId: 'steward-1', created: true } },
      async ensureSupervisor() { calls.push('supervisor'); return { sessionId: 'supervisor-1', created: true } },
    },
    getLatestDigest: () => ({ generatedAt: NOW, text: 'digest' }),
  })
  const steward = await call(handler, 'steward.session')
  assert.equal(steward.result.ok, true)
  assert.equal(steward.result.value.sessionId, 'steward-1')
  const supervisor = await call(handler, 'supervisor.session')
  assert.equal(supervisor.result.ok, true)
  assert.equal(supervisor.result.value.sessionId, 'supervisor-1')
  const latest = await call(handler, 'digest.latest')
  assert.equal(latest.result.ok, true)
  assert.equal(latest.result.value.text, 'digest')
  assert.deepEqual(calls, ['steward', 'supervisor'])
})

test('digest.get and resources.get are exposed over RPC', async t => {
  const { handler } = await setup(t, {
    getResources: () => ({ at: NOW, decision: { level: 'ok' }, sample: { rssBytes: 1 } }),
  })
  const project = await call(handler, 'project.create', {
    project: { id: 'p1', name: 'P1', kind: 'agent', adapter: 'dsh', visibility: 'normal', repo: '/tmp/p1' },
  })
  assert.equal(project.result.ok, true)
  await call(handler, 'card.create', {
    projectId: 'p1', title: 'Card', requirement: 'Do it',
  })
  const digest = await call(handler, 'digest.get', { scope: 'project', projectId: 'p1' })
  assert.equal(digest.result.ok, true)
  assert.equal(digest.result.value.projectId, 'p1')
  assert.match(digest.result.value.text, /P1/)

  const resources = await call(handler, 'resources.get')
  assert.equal(resources.result.ok, true)
  assert.equal(resources.result.value.decision.level, 'ok')
})

test('audit.get returns a read-only supervisor checklist', async t => {
  const { handler } = await setup(t)
  await call(handler, 'project.create', {
    project: { id: 'p1', name: 'P1', kind: 'agent', adapter: 'dsh', visibility: 'normal', repo: '/tmp/p1' },
  })
  const created = await call(handler, 'card.create', {
    projectId: 'p1', title: 'Card', requirement: 'Do it',
  })
  const audit = await call(handler, 'audit.get', { cardId: created.result.value.id })
  assert.equal(audit.result.ok, true)
  assert.equal(audit.result.value.supervisor, 'read-only')
  assert.equal(audit.result.value.cardId, created.result.value.id)
  assert.equal(audit.result.value.verdict, 'fail')
})

test('card.dispatch delegates to the orchestrator and reports adapter absence', async t => {
  const calls = []
  const { handler } = await setup(t, {
    dispatchCard: async cardId => {
      calls.push(cardId)
      return { sessionId: 'session-1', requestId: 'req-1' }
    },
  })
  const dispatched = await call(handler, 'card.dispatch', { cardId: 'c1' })
  assert.equal(dispatched.result.ok, true)
  assert.equal(dispatched.result.value.sessionId, 'session-1')
  assert.deepEqual(calls, ['c1'])

  const { handler: noDispatch } = await setup(t)
  const unavailable = await call(noDispatch, 'card.dispatch', { cardId: 'c1' })
  assert.equal(unavailable.result.ok, false)
  assert.equal(unavailable.result.error.code, 'workbench/adapter-unavailable')
})

test('session.archive delegates to archiveSession and reports absence', async t => {
  const calls = []
  const { handler } = await setup(t, {
    archiveSession: async id => {
      calls.push(id)
      return { id, archived: true }
    },
  })
  const archived = await call(handler, 'session.archive', { sessionId: 's1' })
  assert.equal(archived.result.ok, true)
  assert.deepEqual(archived.result.value, { id: 's1', archived: true })
  assert.deepEqual(calls, ['s1'])

  const { handler: noSession } = await setup(t)
  const unavailable = await call(noSession, 'session.archive', { sessionId: 's1' })
  assert.equal(unavailable.result.ok, false)
  assert.equal(unavailable.result.error.code, 'workbench/adapter-unavailable')
})

test('project.archive archives the main session best-effort', async t => {
  const calls = []
  const { handler } = await setup(t, {
    archiveSession: async id => {
      calls.push(id)
      return { id, archived: true }
    },
  })
  const created = await call(handler, 'project.create', {
    project: {
      id: 'p-main',
      name: 'P Main',
      kind: 'agent',
      adapter: 'dsh',
      visibility: 'normal',
      repo: '/tmp/p-main',
      mainSessionId: 's-main',
    },
  })
  assert.equal(created.result.ok, true)

  const result = await call(handler, 'project.archive', { projectId: 'p-main' })
  assert.equal(result.result.ok, true)
  assert.equal(result.result.value.state, 'archived')
  assert.deepEqual(calls, ['s-main'])
})

test('session.archive surfaces archiveSession errors and undefined results', async t => {
  const { handler: throwing } = await setup(t, {
    archiveSession: async () => {
      throw new Error('boom')
    },
  })
  const failed = await call(throwing, 'session.archive', { sessionId: 's1' })
  assert.equal(failed.result.ok, false)
  assert.equal(failed.result.error.code, 'workbench/internal')

  const { handler: undefinedResult } = await setup(t, {
    archiveSession: async () => undefined,
  })
  const unavailable = await call(undefinedResult, 'session.archive', { sessionId: 's1' })
  assert.equal(unavailable.result.ok, false)
  assert.equal(unavailable.result.error.code, 'workbench/adapter-unavailable')
})

test('project.archive still archives when main session archive throws synchronously', async t => {
  const calls = []
  const { handler } = await setup(t, {
    archiveSession: id => {
      calls.push(id)
      throw new Error('sync boom')
    },
  })
  await call(handler, 'project.create', {
    project: {
      id: 'p-sync',
      name: 'P Sync',
      kind: 'agent',
      adapter: 'dsh',
      visibility: 'normal',
      repo: '/tmp/p-sync',
      mainSessionId: 's-sync',
    },
  })
  const result = await call(handler, 'project.archive', { projectId: 'p-sync' })
  assert.equal(result.result.ok, true)
  assert.equal(result.result.value.state, 'archived')
  assert.deepEqual(calls, ['s-sync'])
})
