/**
 * project-workbench DSH host.
 *
 * - exact /api/project-workbench RPC route
 * - lazy core service under $DSH_HOME/integrations/project-workbench/
 * - project-main session lifecycle + dispatch
 * - role-scoped workbench tools
 */
import { createRpcHandler } from './rpc.mjs?workbench=2026-12-01T30'
import { createWorkbenchHost } from './host-service.mjs?workbench=2026-12-01T30'
import { createOrchestrator } from './orchestration.mjs?workbench=2026-12-01T30'
import { registerWorkbenchTools } from './tools.mjs?workbench=2026-12-01T30'
import { createPoolScheduler } from './pool-scheduler.mjs?workbench=2026-12-01T30'
import { createResourceMonitor } from './resource-monitor.mjs?workbench=2026-12-01T30'
import { createStewardCommands } from './steward.mjs?workbench=2026-12-01T30'
import { createDigestScheduler } from './digest-scheduler.mjs?workbench=2026-12-01T30'

const RPC_PATH = '/api/project-workbench'

export const name = 'project-workbench'
export const inject = ['connection', 'agents', 'sessions', 'sessionController', 'agentTeams', 'agentPresets', 'workspaceRegistry']

function hasMethod(value, name) {
  return typeof value?.[name] === 'function'
}

function capabilities(ctx) {
  return {
    protocol: 'workbench/v1',
    at: new Date().toISOString(),
    pid: process.pid,
    services: {
      agents: hasMethod(ctx.agents, 'create') && hasMethod(ctx.agents, 'resume'),
      sessions: hasMethod(ctx.sessions, 'flush'),
      sessionController: hasMethod(ctx.sessionController, 'prompt') && hasMethod(ctx.sessionController, 'cancel'),
      agentTeams: hasMethod(ctx.agentTeams, 'setEnabled'),
      subagents: hasMethod(ctx.subagents, 'startActivation') && hasMethod(ctx.subagents, 'rootOf'),
      sessionProjections: hasMethod(ctx.sessionProjections, 'snapshot'),
      sessionProjectionCache: hasMethod(ctx.sessionProjectionCache, 'cachedSnapshot'),
      sessionQuery: Boolean(ctx.sessionQuery),
      schedule: hasMethod(ctx.schedule, 'create'),
      jobs: Boolean(ctx.jobs),
      tokenMeter: hasMethod(ctx.tokenMeter, 'measure'),
      tools: hasMethod(ctx.tools, 'register'),
      connection: hasMethod(ctx.connection?.fetch, 'register'),
    },
  }
}

function registerRpc(ctx, host, orchestrator, extra = {}) {
  const register = ctx?.connection?.fetch?.register
  if (typeof register !== 'function') {
    console.warn('[project-workbench] connection.fetch is unavailable; the panel cannot call the host')
    return
  }

  const handler = createRpcHandler({
    getService: () => host.getService(),
    getCapabilities: () => capabilities(ctx),
    dispatchCard: cardId => orchestrator.dispatchCard(cardId),
    orchestrator,
    steward: extra.steward,
    getResources: extra.getResources,
    getLatestDigest: extra.getLatestDigest,
    listDigests: extra.listDigests,
    runDigest: extra.runDigest,
    now: () => new Date().toISOString(),
    archiveSession: sessionId => ctx.workspaceRegistry?.archiveSession?.(sessionId),
  })

  ctx.effect(() => {
    const dispose = register.call(ctx.connection.fetch, {
      path: RPC_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handler,
    })
    return () => {
      dispose?.()
    }
  }, 'project-workbench: rpc route')
}

export function apply(ctx) {
  const host = createWorkbenchHost()
  const orchestrator = createOrchestrator({
    ctx,
    getService: () => host.getService(),
  })
  const resourceMonitor = createResourceMonitor({
    ctx,
    statePath: host.statePath,
  })
  resourceMonitor.start()
  const poolScheduler = createPoolScheduler({
    getService: () => host.getService(),
    orchestrator,
    getResourceDecision: () => resourceMonitor.getLast(),
    onError: error => console.warn('[project-workbench] pool scheduler:', error?.message ?? error),
  })
  poolScheduler.start()
  const digestScheduler = createDigestScheduler({
    getService: () => host.getService(),
    time: '09:30',
    timeZone: 'Asia/Shanghai',
    onError: error => console.warn('[project-workbench] digest scheduler:', error?.message ?? error),
  })
  digestScheduler.start()
  const steward = createStewardCommands({
    getService: () => host.getService(),
    orchestrator,
  })
  registerRpc(ctx, host, orchestrator, {
    getResources: () => resourceMonitor.getLast(),
    steward,
    getLatestDigest: () => digestScheduler.getLatest(),
    listDigests: () => digestScheduler.list(),
    runDigest: () => digestScheduler.force(),
  })
  registerWorkbenchTools(ctx, {
    orchestrator,
    getService: () => host.getService(),
    steward,
  })
  ctx.effect(() => () => {
    poolScheduler.stop()
    digestScheduler.stop()
    resourceMonitor.stop()
    void host.close()
  }, 'project-workbench: lifecycle')
}
