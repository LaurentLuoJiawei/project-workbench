/**
 * project-workbench DSH Phase 0/1 host half.
 *
 * Verifies and exposes:
 * - connection.fetch.register exact route
 * - a client-callable JSON-RPC envelope with code/message/details errors
 * - the core WorkbenchService (projects, cards, claims, review)
 * - a small workbench_ping tool
 *
 * Role-scoped agent tools, presets, pool scheduler and supervisor arrive next.
 */
import { createRpcHandler } from './rpc.mjs'
import { createWorkbenchHost } from './host-service.mjs'

const RPC_PATH = '/api/project-workbench'

export const name = 'project-workbench'
export const inject = ['connection']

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

function registerRpc(ctx) {
  const register = ctx?.connection?.fetch?.register
  if (typeof register !== 'function') {
    console.warn('[project-workbench] connection.fetch is unavailable; the panel cannot call the host')
    return
  }

  const host = createWorkbenchHost()
  const handler = createRpcHandler({
    getService: () => host.getService(),
    getCapabilities: () => capabilities(ctx),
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

function registerTools(ctx) {
  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => toolCtx.tools.register({
      name: 'workbench_ping',
      description: 'project-workbench health check. Returns protocol and host time.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      async run() {
        return {
          ok: true,
          protocol: 'workbench/v1',
          at: new Date().toISOString(),
        }
      },
    }), 'project-workbench: ping tool')
  })
}

export function apply(ctx) {
  registerRpc(ctx)
  registerTools(ctx)
}
