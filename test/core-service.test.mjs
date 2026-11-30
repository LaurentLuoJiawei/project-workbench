import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkbenchService } from '../packages/core/service.mjs'

const NOW = '2026-12-01T00:00:00.000Z'
const OWNER = { role: 'owner', id: 'owner' }
const MAIN = { role: 'project-main', id: 'main-1' }

async function withService(t) {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-service-'))
  const filePath = join(dir, 'state.json')
  const service = await WorkbenchService.open({ filePath, clock: () => NOW })
  t.after(async () => {
    await service.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  return { service, dir, filePath }
}

async function makeProject(service, overrides = {}) {
  return service.createProject({
    id: 'p1',
    name: 'Tech Radar',
    kind: 'agent',
    adapter: 'dsh',
    visibility: 'normal',
    repo: '/tmp/tech-radar',
    maxActiveRuns: 1,
    acceptance: [{ id: 'a1', criteria: 'reviewed' }],
    ...overrides,
  }, OWNER)
}

async function makeCard(service, id = 'c1', overrides = {}) {
  return service.createCard({
    id,
    projectId: 'p1',
    title: id,
    requirement: 'do the work',
    acceptance: [{ id: 'a1', criteria: 'evidence exists' }],
    ...overrides,
  }, OWNER)
}

test('creates a project and a card, then runs claim/report/accept', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  const card = await makeCard(service)
  assert.equal(card.status, 'todo')

  const claimed = await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1' })
  assert.equal(claimed.card.status, 'in_progress')
  assert.equal(claimed.dispatch.status, 'claimed')

  const reported = await service.reportCard('c1', {
    actor: MAIN, dispatchId: 'd1', evidence: [{ id: 'e1', label: 'report.json' }], note: 'ready',
  })
  assert.equal(reported.status, 'review')
  assert.equal(reported.evidence.length, 1)

  const accepted = await service.acceptCard('c1', { actor: OWNER, note: 'looks good' })
  assert.equal(accepted.status, 'done')
  assert.equal(accepted.acceptanceRecord.decision, 'accepted')

  const snapshot = service.snapshot()
  assert.equal(snapshot.projects[0].work.done, 1)
  assert.equal(snapshot.dispatches[0].status, 'accepted')
})

test('rejects a stale expected version', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await makeCard(service)
  await assert.rejects(service.claimCard('c1', { actor: MAIN, dispatchId: 'd1', expectedVersion: 99 }), error => {
    assert.equal(error.code, 'workbench/version-conflict')
    return true
  })
})

test('enforces the project active-run cap', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await makeCard(service, 'c1')
  await makeCard(service, 'c2')
  await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1' })
  await assert.rejects(service.claimCard('c2', { actor: MAIN, dispatchId: 'd2' }), error => {
    assert.equal(error.code, 'workbench/project-at-capacity')
    return true
  })
  await service.reportCard('c1', { actor: MAIN, dispatchId: 'd1' })
  const second = await service.claimCard('c2', { actor: MAIN, dispatchId: 'd2' })
  assert.equal(second.card.status, 'in_progress')
})

test('pause blocks new cards and resume restores them', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await service.pauseProject('p1', OWNER)
  await assert.rejects(makeCard(service, 'c1'), error => {
    assert.equal(error.code, 'workbench/project-not-active')
    return true
  })
  await service.resumeProject('p1', OWNER)
  const card = await makeCard(service, 'c1')
  assert.equal(card.status, 'todo')
})

test('cancel can archive or return a card', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await makeCard(service, 'c1')
  await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1' })
  const returned = await service.cancelCard('c1', { actor: OWNER, mode: 'return', note: 'later' })
  assert.equal(returned.status, 'todo')
  assert.equal(returned.cancelledAt, null)
  assert.ok(returned.overlays.includes('cancelled'))
  const reclaimed = await service.claimCard('c1', { actor: MAIN, dispatchId: 'd2' })
  assert.equal(reclaimed.card.status, 'in_progress')
  assert.equal(reclaimed.card.currentDispatchId, 'd2')

  await makeCard(service, 'c2')
  const archived = await service.cancelCard('c2', { actor: OWNER, mode: 'archive', note: 'drop' })
  assert.equal(archived.archivedAt, NOW)
  assert.equal(service.snapshot().projects[0].work.total, 1)
})

test('persists projects and cards across a service restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-service-'))
  const filePath = join(dir, 'state.json')
  const first = await WorkbenchService.open({ filePath, clock: () => NOW })
  await makeProject(first)
  await makeCard(first)
  await first.close()

  const second = await WorkbenchService.open({ filePath, clock: () => NOW })
  t.after(async () => {
    await second.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  const snapshot = second.snapshot()
  assert.equal(snapshot.projects.length, 1)
  assert.equal(snapshot.cards.length, 1)
  assert.equal(second.getCard('c1').title, 'c1')
})
test('settings merge into durable state and survive a restart', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-settings-'))
  const filePath = join(dir, 'state.json')
  const service = await WorkbenchService.open({ filePath, clock: () => NOW })
  t.after(async () => {
    await service.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  assert.deepEqual(service.getSettings(), {})
  const updated = await service.updateSettings({ stewardSessionId: 'steward-1', supervisorSessionId: 'supervisor-1' }, { actor: { role: 'owner', id: 'host' } })
  assert.deepEqual(updated, { stewardSessionId: 'steward-1', supervisorSessionId: 'supervisor-1' })
  assert.deepEqual(service.snapshot().settings, { stewardSessionId: 'steward-1', supervisorSessionId: 'supervisor-1' })
  await service.close()
  const reopened = await WorkbenchService.open({ filePath, clock: () => NOW })
  t.after(async () => {
    await reopened.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  assert.deepEqual(reopened.getSettings(), { stewardSessionId: 'steward-1', supervisorSessionId: 'supervisor-1' })
})


test('updateProject rejects invalid maxActiveRuns and enums', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await assert.rejects(service.updateProject('p1', { maxActiveRuns: 0 }, { actor: OWNER }), error => {
    assert.equal(error.code, 'workbench/invalid-input')
    return true
  })
  await assert.rejects(service.updateProject('p1', { kind: 'bogus' }, { actor: OWNER }), error => {
    assert.equal(error.code, 'workbench/invalid-input')
    return true
  })
  await assert.rejects(service.updateProject('p1', { visibility: 'bogus' }, { actor: OWNER }), error => {
    assert.equal(error.code, 'workbench/invalid-input')
    return true
  })
})

test('an expired claim reclaims the card and allows a new claim', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-ttl-'))
  const filePath = join(dir, 'state.json')
  let now = NOW
  const service = await WorkbenchService.open({ filePath, clock: () => now })
  t.after(async () => {
    await service.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  await makeProject(service)
  await makeCard(service, 'c1')
  const first = await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1', ttlMs: 1000 })
  assert.equal(first.card.status, 'in_progress')
  now = new Date(Date.parse(NOW) + 60_000).toISOString()
  const second = await service.claimCard('c1', { actor: MAIN, dispatchId: 'd2' })
  assert.equal(second.card.status, 'in_progress')
  assert.equal(second.card.currentDispatchId, 'd2')
  assert.equal(service.snapshot().dispatches.find(dispatch => dispatch.id === 'd1').status, 'expired')
})

test('reportCard rejects a dispatch owned by another actor', async t => {
  const { service } = await withService(t)
  await makeProject(service)
  await makeCard(service, 'c1')
  await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1' })
  await assert.rejects(service.reportCard('c1', {
    actor: { role: 'project-main', id: 'other-main' },
    dispatchId: 'd1',
    evidence: [],
    note: 'done',
  }), error => {
    assert.equal(error.code, 'workbench/forbidden')
    return true
  })
})


test('reconcileExpiredClaims sweeps expired claims back to todo', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-sweep-'))
  const filePath = join(dir, 'state.json')
  let now = NOW
  const service = await WorkbenchService.open({ filePath, clock: () => now })
  t.after(async () => {
    await service.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  await makeProject(service)
  await makeCard(service, 'c1')
  await service.claimCard('c1', { actor: MAIN, dispatchId: 'd1', ttlMs: 1000 })
  now = new Date(Date.parse(NOW) + 60_000).toISOString()
  const count = await service.reconcileExpiredClaims()
  assert.equal(count, 1)
  const card = service.getCard('c1')
  assert.equal(card.status, 'todo')
  assert.equal(card.claim, null)
  assert.equal(card.currentDispatchId, null)
  assert.equal(service.snapshot().dispatches[0].status, 'expired')
  const reclaimed = await service.claimCard('c1', { actor: MAIN, dispatchId: 'd2' })
  assert.equal(reclaimed.card.status, 'in_progress')
})
