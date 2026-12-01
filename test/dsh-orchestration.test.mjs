import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkbenchService } from '../packages/core/service.mjs'
import { createOrchestrator } from '../packages/dsh/orchestration.mjs'

const NOW = '2026-12-01T00:00:00.000Z'
const OWNER = { role: 'owner', id: 'owner' }

function fakeAgent(sessionId, preset = 'creation-project-main', cwd = '/tmp/role-cwd') {
  return { session: { id: sessionId, header: { agentPreset: preset, cwd } } }
}

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-orch-'))
  const service = await WorkbenchService.open({ filePath: join(dir, 'state.json'), clock: () => NOW })
  const created = []
  const resumed = []
  const mounted = []
  const attached = []
  const restrictions = []
  const prompts = []
  const team = []
  const renames = []
  const flushed = []
  let id = 0
  const ctx = {
    agents: {
      async create(options) {
        created.push(options)
        const agent = fakeAgent(options.sessionId)
        const agentCtx = { tools: { restrict(filter) { restrictions.push(filter) } } }
        await options.setup?.(agentCtx, agent)
        return { agent }
      },
      get() {
        return undefined
      },
      async resume(options) {
        resumed.push(options)
        const agent = fakeAgent(options.resumeSessionId)
        await options.setup?.({ tools: { restrict() {} } }, agent)
        return { agent }
      },
    },
    agentPresets: {
      async mount(_ctx, id) {
        mounted.push(id)
        return { id }
      },
    },
    agentTeams: {
      async setEnabled(agent, enabled) {
        team.push({ sessionId: agent.session.id, enabled })
      },
    },
    workspaceRegistry: {
      list: () => [],
      async resolveByPath(cwd) {
        return { path: cwd, async attachSession(sessionId) { attached.push({ cwd, sessionId }) } }
      },
    },
    sessionController: {
      async rename(input) {
        renames.push(input)
      },
      async prompt(input) {
        prompts.push(input)
      },
    },
    sessions: {
      get() {
        return {}
      },
      async flush() {
        flushed.push(true)
      },
    },
  }
  const orchestrator = createOrchestrator({
    ctx,
    getService: async () => service,
    clock: () => NOW,
    idFactory: () => `id-${id += 1}`,
  })
  t.after(async () => {
    await service.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  return { service, orchestrator, ctx, created, resumed, mounted, attached, restrictions, prompts, team, renames, flushed }
}

test('roleOf recognizes the three preset roles', async t => {
  const { orchestrator } = await setup(t)
  assert.equal(orchestrator.roleOf(fakeAgent('s1', 'creation-steward')), 'steward')
  assert.equal(orchestrator.roleOf(fakeAgent('s2', 'creation-project-main')), 'project-main')
  assert.equal(orchestrator.roleOf(fakeAgent('s3', 'creation-worker')), 'worker')
  assert.equal(orchestrator.roleOf(fakeAgent('s4', 'standard')), null)
})

test('dispatch creates a project main, enables Team, prompts and flushes', async t => {
  const { service, orchestrator, created, mounted, attached, prompts, team, renames, flushed } = await setup(t)
  await service.createProject({
    id: 'tech-radar',
    name: 'Tech Radar',
    kind: 'agent',
    adapter: 'dsh',
    repo: '/tmp/tech-radar',
    cwd: '/tmp/tech-radar',
    models: { planner: 'deepseek-account/deepseek-v4-pro' },
    acceptance: [{ id: 'a1', criteria: 'reviewed' }],
  }, OWNER)
  const card = await service.createCard({
    id: 'c1',
    projectId: 'tech-radar',
    title: 'Evidence check',
    requirement: 'Verify the top story',
    acceptance: [{ id: 'a1', criteria: 'evidence exists' }],
  }, OWNER)

  const result = await orchestrator.dispatchCard('c1')
  assert.equal(created.length, 1)
  assert.equal(created[0].meta.agentPreset, 'creation-project-main')
  assert.deepEqual(mounted, ['creation-project-main'])
  assert.equal(created[0].meta.cwd, '/tmp/tech-radar')
  assert.deepEqual(created[0].agentOptions, {
    provider: 'deepseek-account',
    model: 'deepseek-v4-pro',
  })
  assert.deepEqual(team, [{ sessionId: result.sessionId, enabled: true }])
  assert.equal(renames[0].title, '[项目] Tech Radar')
  assert.ok(attached.some(item => item.cwd === '/tmp/tech-radar' && item.sessionId === result.sessionId))
  assert.equal(prompts.length, 1)
  assert.ok(prompts[0].content[0].text.includes(card.title))
  assert.ok(prompts[0].content[0].text.includes('当前进展'))
  assert.ok(prompts[0].content[0].text.includes('待办 1 · 进行中 0 · 待验收 0'))
  assert.ok(prompts[0].content[0].text.includes('最近派单：（无）'))
  assert.equal(flushed.length, 1)
  assert.equal(service.getProject('tech-radar').mainSessionId, result.sessionId)
})

test('dispatch brief includes recent dispatch lines when progress exists', async t => {
  const { service, orchestrator, prompts } = await setup(t)
  await service.createProject({
    id: 'p1',
    name: 'P1',
    kind: 'agent',
    adapter: 'dsh',
    cwd: '/tmp/p1',
    models: { planner: 'deepseek-account/deepseek-v4-pro' },
  }, OWNER)
  await service.createCard({ id: 'c1', projectId: 'p1', title: 'Card', requirement: 'Do it' }, OWNER)
  await service.claimCard('c1', {
    actor: { role: 'project-main', id: 'main-1' },
    dispatchId: 'd-abc12345',
  })

  await orchestrator.dispatchCard('c1')
  const text = prompts[0].content[0].text
  assert.ok(text.includes('当前进展'))
  assert.ok(text.includes('待办 0 · 进行中 1 · 待验收 0'))
  assert.ok(text.includes('最近派单：'))
  assert.ok(text.includes('d-abc123'))
  assert.ok(text.includes('已领取'))
  assert.ok(text.includes('2026-12-01 00:00'))
})

test('dispatch brief reads work and dispatches from the same post-ensure snapshot', async t => {
  const { service, orchestrator, ctx, prompts } = await setup(t)
  await service.createProject({
    id: 'p1',
    name: 'P1',
    kind: 'agent',
    adapter: 'dsh',
    cwd: '/tmp/p1',
    models: { planner: 'deepseek-account/deepseek-v4-pro' },
  }, OWNER)
  await service.createCard({ id: 'c1', projectId: 'p1', title: 'First', requirement: 'Do first' }, OWNER)
  await service.createCard({ id: 'c2', projectId: 'p1', title: 'Second', requirement: 'Do second' }, OWNER)

  // While ensureProjectMain is still running, claim the second card so the
  // snapshot taken afterwards must feed both the work counts and the recent
  // dispatch list (no stale pre-ensure project.work).
  const originalSetEnabled = ctx.agentTeams.setEnabled
  let hooked = false
  ctx.agentTeams.setEnabled = async (agent, enabled) => {
    await originalSetEnabled(agent, enabled)
    if (!hooked) {
      hooked = true
      await service.claimCard('c2', {
        actor: { role: 'project-main', id: 'main-hook' },
        dispatchId: 'd-hook-1',
      })
    }
  }

  await orchestrator.dispatchCard('c1')
  const text = prompts[0].content[0].text
  assert.ok(text.includes('待办 1 · 进行中 1 · 待验收 0'))
  assert.ok(!text.includes('待办 2 · 进行中 0 · 待验收 0'))
  assert.ok(text.includes('d-hook-1'))
  assert.ok(text.includes('已领取'))
})

test('ensureSupervisor creates a read-only v4-pro audit session', async t => {
  const { service, orchestrator, created, mounted, restrictions, team, renames } = await setup(t)
  const result = await orchestrator.ensureSupervisor()
  assert.equal(result.created, true)
  assert.equal(created[0].meta.agentPreset, 'creation-supervisor')
  assert.deepEqual(mounted, ['creation-supervisor'])
  assert.deepEqual(created[0].agentOptions, { provider: 'deepseek-account', model: 'deepseek-v4-pro' })
  assert.deepEqual(team, [{ sessionId: result.sessionId, enabled: false }])
  assert.equal(renames[0].title, '[审核] 项目工作台')
  assert.ok(restrictions[0].deny.includes('workbench_steward'))
  assert.ok(restrictions[0].deny.includes('subagent_codex'))
  assert.equal(service.getSettings().supervisorSessionId, result.sessionId)
})

test('ensureSteward creates a v4-pro steward with Team off and its preset mounted', async t => {
  const { service, orchestrator, created, mounted, attached, restrictions, team, renames } = await setup(t)
  const result = await orchestrator.ensureSteward()
  assert.equal(result.created, true)
  assert.equal(created[0].meta.agentPreset, 'creation-steward')
  assert.deepEqual(mounted, ['creation-steward'])
  assert.deepEqual(created[0].agentOptions, { provider: 'deepseek-account', model: 'deepseek-v4-pro' })
  assert.deepEqual(team, [{ sessionId: result.sessionId, enabled: false }])
  assert.equal(renames[0].title, '[管家] 项目工作台')
  assert.ok(restrictions[0].deny.includes('workbench_supervisor'))
  assert.ok(restrictions[0].deny.includes('subagent_codex'))
  assert.ok(attached.some(item => item.sessionId === result.sessionId))
  assert.equal(service.getSettings().stewardSessionId, result.sessionId)
})

test('role sessions resume from persisted settings after a plugin reload', async t => {
  const { service, orchestrator, ctx, resumed, created, team } = await setup(t)
  const createdSteward = await orchestrator.ensureSteward()
  const createdSupervisor = await orchestrator.ensureSupervisor()
  assert.equal(service.getSettings().stewardSessionId, createdSteward.sessionId)
  assert.equal(service.getSettings().supervisorSessionId, createdSupervisor.sessionId)

  // Simulate a plugin reload: fresh orchestrator whose service only carries
  // the persisted settings (the agent registry starts empty).
  ctx.agents.get = () => undefined
  const settingsCore = {
    getSettings: () => ({
      stewardSessionId: createdSteward.sessionId,
      supervisorSessionId: createdSupervisor.sessionId,
    }),
    updateSettings: async patch => patch,
  }
  const reloaded = createOrchestrator({
    ctx,
    getService: async () => settingsCore,
    clock: () => NOW,
    idFactory: () => 'unused-id',
  })
  const before = resumed.length
  const resumedSteward = await reloaded.ensureSteward()
  assert.equal(resumedSteward.created, false)
  assert.equal(resumedSteward.sessionId, createdSteward.sessionId)
  const resumedSupervisor = await reloaded.ensureSupervisor()
  assert.equal(resumedSupervisor.created, false)
  assert.equal(resumedSupervisor.sessionId, createdSupervisor.sessionId)
  assert.equal(resumed.length - before, 2)
  assert.equal(created.length, 2) // only the first generation created sessions
  assert.equal(team.filter(item => item.sessionId === createdSteward.sessionId).length, 2)
})

test('a live project main is reused and pool/claim/report work for its session', async t => {
  const { service, orchestrator, created, ctx } = await setup(t)
  await service.createProject({
    id: 'p1',
    name: 'P1',
    kind: 'agent',
    adapter: 'dsh',
    cwd: '/tmp/p1',
    models: { planner: 'deepseek-account/deepseek-v4-pro' },
  }, OWNER)
  await service.createCard({ id: 'c1', projectId: 'p1', title: 'Card', requirement: 'Do it' }, OWNER)
  const first = await orchestrator.dispatchCard('c1')
  const agent = fakeAgent(first.sessionId)
  ctx.agents.get = sessionId => sessionId === first.sessionId ? agent : undefined

  const second = await orchestrator.dispatchCard('c1')
  assert.equal(second.created, false)
  assert.equal(created.length, 1)

  const pool = await orchestrator.poolForAgent(agent)
  assert.equal(pool.todo.length, 1)
  assert.equal(pool.todo[0].id, 'c1')

  const claimed = await orchestrator.claimForAgent(agent, 'c1')
  assert.equal(claimed.card.status, 'in_progress')
  assert.ok(claimed.dispatch.id)

  const reported = await orchestrator.reportDoneForAgent(
    agent,
    'c1',
    claimed.dispatch.id,
    [{ id: 'e1', label: 'report.json' }],
    'done',
  )
  assert.equal(reported.status, 'review')
  assert.equal(service.getCard('c1').status, 'review')
})
