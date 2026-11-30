/**
 * Pure pool scheduling policy.
 *
 * The DSH Host owns the timer and the agent wake; these functions decide which
 * cards are eligible, how many slots exist, and whether a wake is worth sending.
 */

export const DEFAULT_MAX_ACTIVE_RUNS = 4
export const DEFAULT_POLL_INTERVAL_MS = 5 * 60_000

const PRIORITY_RANK = { urgent: 4, high: 3, medium: 2, low: 1 }

/**
 * Cards eligible to be claimed.
 * @param {Array<object>} cards - project cards.
 * @returns {Array<object>} eligible todo cards.
 */
export function eligibleCards(cards) {
  return (cards ?? []).filter(card =>
    card.status === 'todo'
    && !card.archivedAt
    && !card.cancelledAt
    && !(card.overlays ?? []).includes('needs_human'))
}

/**
 * Sort eligible cards by priority then age.
 * @param {Array<object>} cards - eligible cards.
 * @returns {Array<object>} sorted copy.
 */
export function sortByPriority(cards) {
  return [...cards].sort((left, right) => {
    const priority = (PRIORITY_RANK[right.priority] ?? 0) - (PRIORITY_RANK[left.priority] ?? 0)
    if (priority !== 0) return priority
    return String(left.createdAt).localeCompare(String(right.createdAt))
  })
}

/**
 * Count active dispatches for a project.
 * @param {Array<object>} dispatches - all dispatches.
 * @param {string} projectId - project id.
 * @returns {number} active count.
 */
export function activeRunCount(dispatches, projectId) {
  return (dispatches ?? []).filter(dispatch =>
    dispatch.projectId === projectId
    && (dispatch.status === 'claimed' || dispatch.status === 'running')).length
}

/**
 * Remaining run slots for a project.
 * @param {object} project - project record.
 * @param {Array<object>} dispatches - all dispatches.
 * @returns {number} non-negative slots.
 */
export function availableSlots(project, dispatches) {
  const max = Number.isSafeInteger(project?.maxActiveRuns) && project.maxActiveRuns > 0
    ? project.maxActiveRuns
    : DEFAULT_MAX_ACTIVE_RUNS
  return Math.max(0, max - activeRunCount(dispatches, project.id))
}

/**
 * A stable signature of the pool + active runs for wake dedupe.
 * @param {Array<object>} cards - project cards.
 * @param {Array<object>} dispatches - all dispatches.
 * @returns {string} signature.
 */
export function poolSignature(cards, dispatches) {
  const todo = eligibleCards(cards).map(card => card.id).sort()
  const active = (dispatches ?? [])
    .filter(dispatch => dispatch.status === 'claimed' || dispatch.status === 'running')
    .map(dispatch => dispatch.id)
    .sort()
  return `todo:${todo.join(',')}|active:${active.join(',')}`
}

/**
 * Decide whether the Host should wake a project main.
 * @param {object} input - wake input.
 * @returns {{wake: boolean, reason?: string, cardIds?: string[], signature?: string}} decision.
 */
export function shouldWakePool(input) {
  const {
    project,
    cards,
    dispatches,
    now,
    lastWakeAt = null,
    lastSignature = null,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    manual = false,
  } = input
  if (!project || project.state !== 'active') return { wake: false, reason: 'project-not-active' }
  if (project.visibility === 'muted') return { wake: false, reason: 'project-muted' }
  const eligible = sortByPriority(eligibleCards(cards))
  if (eligible.length === 0) return { wake: false, reason: 'pool-empty' }
  if (availableSlots(project, dispatches) <= 0) return { wake: false, reason: 'at-capacity' }
  const signature = poolSignature(cards, dispatches)
  if (!manual && lastSignature === signature) return { wake: false, reason: 'unchanged', signature }
  if (!manual && lastWakeAt) {
    const elapsed = Date.parse(now) - Date.parse(lastWakeAt)
    if (Number.isFinite(elapsed) && elapsed < pollIntervalMs) {
      return { wake: false, reason: 'cooldown', signature }
    }
  }
  return {
    wake: true,
    reason: manual ? 'manual' : 'pool',
    cardIds: eligible.map(card => card.id),
    signature,
  }
}
