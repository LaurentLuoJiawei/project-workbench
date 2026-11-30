import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRpcHandler } from '../packages/dsh/rpc.mjs'
import { createWorkbenchHost } from '../packages/dsh/host-service.mjs'
import { WorkbenchService } from '../packages/core/service.mjs'

const NOW = '2026-12-01T00:00:00.000Z'
const OWNER = { role: 'owner', id: 'owner' }

// Mirrors the project payload the Phase 1 client builds for 「新建项目」:
// repo/cwd come from the editable 项目目录 input, acceptance comes from the
// editable 项目验收标准 input, and models are the fixed client defaults.
const PROJECT = {
  id: 'p-create',
  name: 'Project Create',
  kind: 'agent',
  adapter: 'dsh',
  visibility: 'normal',
  repo: '/tmp/project-create-repo',
  cwd: '/tmp/project-create-repo',
  acceptance: [{ id: 'a1', criteria: 'tests pass and review approved' }],
  models: {
    planner: 'deepseek-account/deepseek-v4-pro',
    executor: 'deepseek-account/deepseek-flash',
    visual: null,
  },
}

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-project-create-'))
  const host = createWorkbenchHost({
    statePath: join(dir, 'state.json'),
    clock: () => NOW,
  })
  const handler = createRpcHandler({
    getService: () => host.getService(),
    getCapabilities: () => ({ protocol: 'workbench/v1', services: { ok: true } }),
  })
  t.after(async () => {
    await host.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  return { handler, host, dir }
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

test('project.create over RPC saves repo/cwd/acceptance/models', async t => {
  const { handler } = await setup(t)
  const result = await call(handler, 'project.create', { project: PROJECT })

  assert.equal(result.result.ok, true)
  const value = result.result.value
  assert.equal(value.id, 'p-create')
  assert.equal(value.repo, '/tmp/project-create-repo')
  assert.equal(value.cwd, '/tmp/project-create-repo')
  assert.deepEqual(value.acceptance, [{ id: 'a1', criteria: 'tests pass and review approved' }])
  assert.equal(value.models.planner, 'deepseek-account/deepseek-v4-pro')
  assert.equal(value.models.executor, 'deepseek-account/deepseek-flash')
  assert.equal(value.models.visual, null)
})

test('state.get snapshot reflects the saved repo/cwd/acceptance/models', async t => {
  const { handler } = await setup(t)
  await call(handler, 'project.create', { project: PROJECT })

  const state = await call(handler, 'state.get')
  assert.equal(state.result.ok, true)
  const project = state.result.value.projects[0]
  assert.equal(project.id, 'p-create')
  assert.equal(project.repo, '/tmp/project-create-repo')
  assert.equal(project.cwd, '/tmp/project-create-repo')
  assert.deepEqual(project.acceptance, [{ id: 'a1', criteria: 'tests pass and review approved' }])
  assert.equal(project.models.planner, 'deepseek-account/deepseek-v4-pro')
  assert.equal(project.models.executor, 'deepseek-account/deepseek-flash')
  assert.equal(project.models.visual, null)
})

test('project fields survive a WorkbenchService restart (persisted to disk)', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'workbench-project-create-'))
  const filePath = join(dir, 'state.json')

  const first = await WorkbenchService.open({ filePath, clock: () => NOW })
  await first.createProject(PROJECT, OWNER)
  const before = first.getProject('p-create')
  assert.equal(before.repo, '/tmp/project-create-repo')
  assert.equal(before.cwd, '/tmp/project-create-repo')
  assert.deepEqual(before.acceptance, [{ id: 'a1', criteria: 'tests pass and review approved' }])
  assert.equal(before.models.planner, 'deepseek-account/deepseek-v4-pro')
  assert.equal(before.models.executor, 'deepseek-account/deepseek-flash')
  assert.equal(before.models.visual, null)
  await first.close()

  const second = await WorkbenchService.open({ filePath, clock: () => NOW })
  t.after(async () => {
    await second.close().catch(() => {})
    await rm(dir, { recursive: true, force: true })
  })
  const after = second.getProject('p-create')
  assert.equal(after.repo, '/tmp/project-create-repo')
  assert.equal(after.cwd, '/tmp/project-create-repo')
  assert.deepEqual(after.acceptance, [{ id: 'a1', criteria: 'tests pass and review approved' }])
  assert.equal(after.models.planner, 'deepseek-account/deepseek-v4-pro')
  assert.equal(after.models.executor, 'deepseek-account/deepseek-flash')
  assert.equal(after.models.visual, null)
})
