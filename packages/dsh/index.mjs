/**
 * project-workbench DSH host.
 *
 * - exact /api/project-workbench RPC route
 * - lazy core service under $DSH_HOME/integrations/project-workbench/
 * - project-main session lifecycle + dispatch
 * - role-scoped workbench tools
 */
import { createRpcHandler } from './rpc.mjs'
import { createWorkbenchHost } from './host-service.mjs?workbench=2026-12-01T08'
import { createOrchestrator } from './orchestration.mjs?workbench=2026-12-01T08'
import { registerWorkbenchTools } from './tools.mjs?workbench=2026-12-01T08'

const RPC_PATH = '/api/project-workbench'

export const name = 'project-workbench'
export const inject = ['connection', 'agents', 'sessions', 'sessionController', 'agentTeams', 'agentPresets']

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

function registerRpc(ctx, host, orchestrator) {
  const register = ctx?.connection?.fetch?.register
  if (typeof register !== 'function') {
    console.warn('[project-workbench] connection.fetch is unavailable; the panel cannot call the host')
    return
  }

  const handler = createRpcHandler({
    getService: () => host.getService(),
    getCapabilities: () => capabilities(ctx),
    dispatchCard: cardId => orchestrator.dispatchCard(cardId),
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
      void host.close()
    }
  }, 'project-workbench: rpc route')
}

export function apply(ctx) {
  const host = createWorkbenchHost()
  const orchestrator = createOrchestrator({
    ctx,
    getService: () => host.getService(),
  })
  registerRpc(ctx, host, orchestrator)
  registerWorkbenchTools(ctx, {
    orchestrator,
    getService: () => host.getService(),
  })
}
