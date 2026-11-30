/**
 * Host-level pool poller.
 *
 * The timer is a deterministic convenience: it wakes an idle project main when
 * the todo pool has eligible work and capacity exists. It never claims or
 * delegates itself; the project main owns those decisions.
 */
import { shouldWakePool } from '../core/pool.mjs'

export function createPoolScheduler(options) {
  const {
    getService,
    orchestrator,
    intervalMs = 60_000,
    pollIntervalMs = 5 * 60_000,
    clock = () => new Date().toISOString(),
    onError = () => {},
  } = options
  const lastWake = new Map()
  const lastSignature = new Map()
  const lastDecision = new Map()
  let timer = null
  let ticking = false

  async function tick(manual = false) {
    if (ticking) return { skipped: 'ticking' }
    ticking = true
    const results = []
    try {
      const resource = options.getResourceDecision?.()
      const level = resource?.decision?.level
      if (level === 'hard' || level === 'emergency') {
        return { skipped: 'resource', level }
      }
      const service = await getService()
      if (typeof service.reconcileExpiredClaims === 'function') await service.reconcileExpiredClaims()
      const snapshot = service.snapshot()
      for (const project of snapshot.projects) {
        if (project.state !== 'active' || project.visibility === 'muted') continue
        const cards = snapshot.cards.filter(card => card.projectId === project.id)
        const status = orchestrator.projectMainStatus(project)
        if (status.running && !manual) {
          lastDecision.set(project.id, { wake: false, reason: 'main-running' })
          continue
        }
        const decision = shouldWakePool({
          project,
          cards,
          dispatches: snapshot.dispatches.filter(dispatch => dispatch.projectId === project.id),
          now: clock(),
          lastWakeAt: lastWake.get(project.id) ?? null,
          lastSignature: lastSignature.get(project.id) ?? null,
          pollIntervalMs,
          manual,
        })
        lastDecision.set(project.id, decision)
        if (!decision.wake) continue
        try {
          const result = await orchestrator.dispatchCard(decision.cardIds[0])
          lastWake.set(project.id, clock())
          lastSignature.set(project.id, decision.signature)
          results.push({ projectId: project.id, cardId: decision.cardIds[0], sessionId: result.sessionId })
        } catch (error) {
          onError(error, project)
          results.push({ projectId: project.id, error: error?.message ?? String(error) })
        }
      }
      return { results }
    } catch (error) {
      onError(error, null)
      return { error: error?.message ?? String(error) }
    } finally {
      ticking = false
    }
  }

  function start() {
    if (timer) return
    timer = setInterval(() => { void tick(false) }, intervalMs)
    timer.unref?.()
    void tick(false)
  }

  function stop() {
    if (!timer) return
    clearInterval(timer)
    timer = null
  }

  return {
    start,
    stop,
    tick,
    lastWake,
    lastSignature,
    lastDecision,
  }
}
