/**
 * project-workbench DSH Phase 0 spike (host half).
 *
 * Verifies the public surfaces we rely on:
 * - connection.fetch.register exact route
 * - a client-callable JSON-RPC envelope with code/message/details errors
 * - a small workbench_ping tool
 *
 * The real Host service, storage, pool and supervisor arrive in Phase 1.
 */
const RPC_PATH = '/api/project-workbench'
const RPC_ENDPOINT = 'project-workbench'

export const name = 'project-workbench'
export const inject = ['connection']

function reply(rpcId, result) {
  return Response.json({ type: 'server-response', rpcId, result })
}

function fail(rpcId, code, message) {
  return reply(rpcId, { ok: false, error: { code, message, details: {} } })
}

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

  ctx.effect(() => register.call(ctx.connection.fetch, {
    path: RPC_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      if (request.method !== 'POST') return new Response('method not allowed', { status: 405 })
      const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
      if (contentType !== 'application/json') return new Response('content type must be application/json', { status: 415 })

      let message
      try {
        message = await request.json()
      } catch {
        return new Response('body is not JSON', { status: 400 })
      }

      const rpcId = typeof message?.rpcId === 'string' ? message.rpcId : 'invalid-request'
      if (message?.type !== 'client-request' || message?.method !== RPC_ENDPOINT
        || !message.payload || typeof message.payload !== 'object') {
        return fail(rpcId, 'workbench/bad-request', 'invalid project-workbench request')
      }

      const call = message.payload
      if (call.method === 'ping') {
        return reply(rpcId, {
          ok: true,
          value: {
            ok: true,
            pid: process.pid,
            at: new Date().toISOString(),
            protocol: 'workbench/v1',
          },
        })
      }

      if (call.method === 'diag') {
        return reply(rpcId, { ok: true, value: capabilities(ctx) })
      }

      return fail(rpcId, 'workbench/unknown-method', `unknown method: ${String(call.method)}`)
    },
  }), 'project-workbench: rpc route')
}

function registerTools(ctx) {
  ctx.inject(['tools'], (toolCtx) => {
    toolCtx.effect(() => toolCtx.tools.register({
      name: 'workbench_ping',
      description: 'Phase 0 project-workbench health check. Returns protocol and host time.',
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
