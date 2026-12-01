/**
 * JSON-RPC dispatch for the workbench panel.
 *
 * Kept free of DSH imports so the envelope, method whitelist, actor policy and
 * error mapping can be unit tested with a real WorkbenchService.
 */
import { WorkbenchError, toFailure } from '../core/errors.mjs'
import { auditCard } from '../core/audit.mjs'
import { buildPortfolioDigest, buildProjectDigest } from '../core/digest.mjs'

const OWNER = { role: 'owner', id: 'owner' }

/**
 * Build the POST handler used by connection.fetch.register.
 * @param {{getService: () => Promise<object>, getCapabilities?: () => object, dispatchCard?: (cardId: string) => Promise<object>, archiveSession?: (sessionId: string) => Promise<object>, endpoint?: string}} options - handler options.
 * @returns {(request: Request) => Promise<Response>} handler.
 */
export function createRpcHandler(options) {
  const endpoint = options.endpoint ?? 'project-workbench'
  const orchestrator = options.orchestrator
  if (typeof options.getService !== 'function') throw new Error('getService is required')

  function reply(rpcId, result) {
    return Response.json({ type: 'server-response', rpcId, result })
  }

  function fail(rpcId, code, message, details = {}) {
    return reply(rpcId, { ok: false, error: { code, message, details } })
  }

  async function dispatch(call) {
    const method = call?.method
    const payload = call?.payload ?? {}
    if (method === 'ping') {
      return { ok: true, protocol: 'workbench/v1', at: new Date().toISOString() }
    }
    if (method === 'diag') {
      return options.getCapabilities ? options.getCapabilities() : { protocol: 'workbench/v1' }
    }

    const service = await options.getService()
    switch (method) {
      case 'state.get':
        return { ok: true, value: service.snapshot() }
      case 'project.create':
        return { ok: true, value: await service.createProject(payload.project ?? payload, OWNER) }
      case 'project.update':
        return {
          ok: true,
          value: await service.updateProject(payload.projectId, payload.patch ?? {}, {
            actor: OWNER,
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'project.pause':
        return { ok: true, value: await service.pauseProject(payload.projectId, OWNER) }
      case 'project.resume':
        return { ok: true, value: await service.resumeProject(payload.projectId, OWNER) }
      case 'project.archive': {
        const archived = await service.archiveProject(payload.projectId, { actor: OWNER })
        if (archived?.mainSessionId && typeof options.archiveSession === 'function') {
          try {
            await options.archiveSession(archived.mainSessionId)
          } catch {
            // best-effort: a main-session archive failure must not block the project archive.
          }
        }
        return { ok: true, value: archived }
      }
      case 'card.create':
        return { ok: true, value: await service.createCard(payload.card ?? payload, OWNER) }
      case 'card.accept':
        return {
          ok: true,
          value: await service.acceptCard(payload.cardId, {
            actor: OWNER,
            note: payload.note,
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'card.reject':
        return {
          ok: true,
          value: await service.rejectCard(payload.cardId, {
            actor: OWNER,
            note: payload.note,
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'card.return':
        return {
          ok: true,
          value: await service.returnCard(payload.cardId, {
            actor: OWNER,
            kind: payload.kind ?? 'blocked',
            reason: payload.reason ?? payload.note ?? '',
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'card.cancel':
        return {
          ok: true,
          value: await service.cancelCard(payload.cardId, {
            actor: OWNER,
            mode: payload.mode ?? 'return',
            note: payload.note ?? '',
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'card.archive':
        return {
          ok: true,
          value: await service.archiveCard(payload.cardId, {
            actor: OWNER,
            expectedVersion: payload.expectedVersion,
          }),
        }
      case 'supervisor.session': {
        if (!orchestrator) throw new WorkbenchError('workbench/unavailable', 'orchestrator is unavailable')
        return { ok: true, value: await orchestrator.ensureSupervisor() }
      }
      case 'steward.session': {
        if (!orchestrator) throw new WorkbenchError('workbench/unavailable', 'orchestrator is unavailable')
        return { ok: true, value: await orchestrator.ensureSteward() }
      }
      case 'session.archive': {
        if (typeof options.archiveSession !== 'function') {
          throw new WorkbenchError('workbench/adapter-unavailable', 'session archive is unavailable')
        }
        const value = await options.archiveSession(payload.sessionId)
        if (value === undefined) {
          throw new WorkbenchError('workbench/adapter-unavailable', 'session archive is unavailable')
        }
        return { ok: true, value }
      }
      case 'steward.command': {
        if (!options.steward) {
          throw new WorkbenchError('workbench/unavailable', 'steward command handler is not configured')
        }
        const value = await options.steward.run(payload.text ?? payload.command ?? '', {
          projectId: payload.projectId,
        })
        return { ok: true, value }
      }
      case 'digest.get': {
        const snapshot = service.snapshot()
        const now = options.now?.() ?? new Date().toISOString()
        const since = payload.since ?? null
        if (payload.scope === 'project') {
          const project = snapshot.projects.find(item => item.id === payload.projectId)
          if (!project) throw new WorkbenchError('workbench/project-not-found', `project not found: ${payload.projectId}`, { projectId: payload.projectId })
          return {
            ok: true,
            value: buildProjectDigest({
              project,
              cards: snapshot.cards.filter(card => card.projectId === project.id),
              dispatches: snapshot.dispatches,
              now,
              since,
            }),
          }
        }
        return {
          ok: true,
          value: buildPortfolioDigest({
            projects: snapshot.projects,
            cards: snapshot.cards,
            dispatches: snapshot.dispatches,
            now,
            since,
            includeMuted: payload.includeMuted === true,
          }),
        }
      }
      case 'audit.get': {
        const target = service.getCard(payload.cardId)
        const project = service.getProject(target.projectId)
        return { ok: true, value: auditCard({ card: target, project }) }
      }
      case 'digest.run': {
        if (!options.runDigest) throw new WorkbenchError('workbench/unavailable', 'digest scheduler is not configured')
        return { ok: true, value: await options.runDigest() }
      }
      case 'digest.latest':
        return { ok: true, value: options.getLatestDigest?.() ?? null }
      case 'digest.list':
        return { ok: true, value: options.listDigests?.() ?? [] }
      case 'resources.get':
        return { ok: true, value: options.getResources?.() ?? { level: 'unknown' } }
      case 'card.dispatch': {
        if (typeof options.dispatchCard !== 'function') {
          throw new WorkbenchError('workbench/adapter-unavailable', 'card dispatch is unavailable')
        }
        const resources = options.getResources?.()
        const level = resources?.decision?.level
        if (level === 'hard' || level === 'emergency') {
          throw new WorkbenchError('workbench/resource-pressure',
            `resource level ${level}; new dispatch is blocked until pressure clears`, {
              level,
              triggers: resources?.decision?.triggers ?? [],
            })
        }
        return { ok: true, value: await options.dispatchCard(payload.cardId) }
      }
      default:
        throw new WorkbenchError('workbench/unknown-method', `unknown method: ${String(method)}`, { method })
    }
  }

  return async function handle(request) {
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405 })
    const contentType = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase()
    if (contentType !== 'application/json') {
      return new Response('content type must be application/json', { status: 415 })
    }

    let message
    try {
      message = await request.json()
    } catch {
      return new Response('body is not JSON', { status: 400 })
    }

    const rpcId = typeof message?.rpcId === 'string' ? message.rpcId : 'invalid-request'
    if (message?.type !== 'client-request' || message?.method !== endpoint
      || !message.payload || typeof message.payload !== 'object') {
      return fail(rpcId, 'workbench/bad-request', 'invalid project-workbench request')
    }

    try {
      const result = await dispatch(message.payload)
      const outcome = result.ok === false
        ? { ok: false, error: result.error }
        : { ok: true, value: result.value === undefined ? result : result.value }
      return reply(rpcId, outcome)
    } catch (error) {
      const failure = toFailure(error)
      return fail(rpcId, failure.code, failure.message, failure.details)
    }
  }
}
