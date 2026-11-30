/**
 * Pure card/project state rules.
 *
 * The service owns persistence and authorization; these functions only decide
 * whether a transition is legal and produce the next immutable-ish card value.
 */
import { invariant } from './errors.mjs'

export const CARD_STATES = ['todo', 'in_progress', 'review', 'done']
export const CARD_OVERLAYS = [
  'planning',
  'blocked',
  'stalled',
  'paused',
  'cancelled',
  'needs_human',
  'error',
]
export const PROJECT_STATES = ['active', 'paused', 'completed', 'archived']

export const ATTENTION_PRIORITY = {
  needs_human: 70,
  question: 60,
  error: 50,
  blocked: 40,
  budget: 30,
  stalled: 20,
  review: 10,
  paused: 5,
}

export const RETURN_KINDS = ['blocked', 'stalled', 'paused', 'needs_human', 'error']

/**
 * Create one attention entry.
 * @param {string} kind - attention kind.
 * @param {string} reason - why the card needs attention.
 * @param {string} now - ISO timestamp.
 * @param {string} [source] - who raised it.
 * @returns {{kind: string, reason: string, since: string, source: string}} entry.
 */
export function attentionEntry(kind, reason, now, source = 'host') {
  invariant(ATTENTION_PRIORITY[kind] !== undefined, 'workbench/invalid-attention', `unknown attention kind: ${kind}`)
  return { kind, reason: String(reason ?? ''), since: now, source }
}

/**
 * Add/replace one attention kind, then keep the highest-priority kinds first.
 * @param {Array<object>} attention - current entries.
 * @param {object} entry - new entry.
 * @returns {Array<object>} sorted attention entries.
 */
export function withAttention(attention, entry) {
  const next = (attention ?? []).filter(item => item.kind !== entry.kind)
  next.push(entry)
  return sortAttention(next)
}

/**
 * Remove one attention kind.
 * @param {Array<object>} attention - current entries.
 * @param {string} kind - kind to remove.
 * @returns {Array<object>} remaining entries.
 */
export function withoutAttention(attention, kind) {
  return sortAttention((attention ?? []).filter(item => item.kind !== kind))
}

/**
 * Sort attention by priority, highest first.
 * @param {Array<object>} attention - entries.
 * @returns {Array<object>} sorted copy.
 */
export function sortAttention(attention) {
  return [...attention].sort((left, right) =>
    (ATTENTION_PRIORITY[right.kind] ?? 0) - (ATTENTION_PRIORITY[left.kind] ?? 0))
}

/**
 * Highest-priority attention kind, if any.
 * @param {object} card - card record.
 * @returns {string | null} kind.
 */
export function topAttention(card) {
  return sortAttention(card.attention ?? [])[0]?.kind ?? null
}

function nextCard(card, patch, now) {
  return {
    ...card,
    ...patch,
    attention: patch.attention === undefined ? card.attention : sortAttention(patch.attention),
    updatedAt: now,
    version: card.version + 1,
  }
}

/**
 * Whether a card is archived or cancelled and therefore not claimable.
 * @param {object} card - card record.
 * @returns {boolean} true when terminal/inactive.
 */
export function isInactive(card) {
  return Boolean(card.archivedAt || card.cancelledAt)
}

/**
 * Whether a claim has expired.
 * @param {object} card - card record.
 * @param {string} now - ISO timestamp.
 * @returns {boolean} true when the existing claim is expired.
 */
export function isClaimExpired(card, now) {
  if (!card.claim) return true
  return Date.parse(card.claim.expiresAt) <= Date.parse(now)
}

/**
 * Whether a card can be claimed by a project main.
 * @param {object} card - card record.
 * @param {object} project - project record.
 * @param {string} now - ISO timestamp.
 * @returns {boolean} true when claim is legal.
 */
export function canClaim(card, project, now) {
  if (!card || !project) return false
  if (project.state !== 'active') return false
  if (card.status !== 'todo') return false
  if (isInactive(card)) return false
  if ((card.overlays ?? []).includes('needs_human')) return false
  if (card.claim && !isClaimExpired(card, now)) return false
  return true
}

/**
 * Claim a card for one dispatch.
 * @param {object} card - current card.
 * @param {{owner: string, dispatchId: string, now: string, ttlMs: number}} input - claim input.
 * @returns {object} next card.
 */
export function claimCard(card, input) {
  invariant(card.status === 'todo', 'workbench/card-not-claimable', 'only todo cards can be claimed', {
    cardId: card.id,
    status: card.status,
  })
  invariant(!isInactive(card), 'workbench/card-inactive', 'archived or cancelled cards cannot be claimed', {
    cardId: card.id,
  })
  invariant(!(card.overlays ?? []).includes('needs_human'), 'workbench/card-needs-human',
    'cards marked needs_human must be handled by the owner', { cardId: card.id })
  invariant(isClaimExpired(card, input.now), 'workbench/card-locked', 'card already has an active claim', {
    cardId: card.id,
    claim: card.claim,
  })
  invariant(Number.isFinite(input.ttlMs) && input.ttlMs > 0, 'workbench/invalid-claim-ttl',
    'claim ttl must be a positive number', { ttlMs: input.ttlMs })
  const expiresAt = new Date(Date.parse(input.now) + input.ttlMs).toISOString()
  return nextCard(card, {
    status: 'in_progress',
    claim: { owner: input.owner, at: input.now, expiresAt },
    currentDispatchId: input.dispatchId,
    attempt: card.attempt + 1,
    overlays: [],
    attention: (card.attention ?? []).filter(item =>
      item.kind !== 'blocked' && item.kind !== 'stalled' && item.kind !== 'paused'),
  }, input.now)
}

/**
 * Report a card ready for review.
 * @param {object} card - current card.
 * @param {{dispatchId: string, evidence: Array<object>, note?: string, now: string}} input - report input.
 * @returns {object} next card.
 */
export function reportCard(card, input) {
  invariant(card.status === 'in_progress', 'workbench/card-not-in-progress', 'only in-progress cards can be reported', {
    cardId: card.id,
    status: card.status,
  })
  invariant(card.currentDispatchId === input.dispatchId, 'workbench/dispatch-mismatch',
    'dispatch does not own this card', { cardId: card.id, dispatchId: input.dispatchId })
  const evidence = [...(card.evidence ?? []), ...(input.evidence ?? [])]
  const carried = (card.attention ?? []).filter(item =>
    item.kind !== 'blocked' && item.kind !== 'stalled' && item.kind !== 'paused' && item.kind !== 'needs_human')
  return nextCard(card, {
    status: 'review',
    claim: null,
    evidence,
    attention: withAttention(carried, attentionEntry('review', input.note ?? 'ready for acceptance', input.now, 'project-main')),
  }, input.now)
}

/**
 * Accept a card. Only the owner may call this.
 * @param {object} card - current card.
 * @param {{actor: string, note?: string, now: string}} input - acceptance input.
 * @returns {object} next card.
 */
export function acceptCard(card, input) {
  invariant(input.actor === 'owner', 'workbench/forbidden', 'only the owner can accept a card', {
    cardId: card.id,
    actor: input.actor,
  })
  invariant(card.status === 'review', 'workbench/card-not-in-review', 'only review cards can be accepted', {
    cardId: card.id,
    status: card.status,
  })
  return nextCard(card, {
    status: 'done',
    claim: null,
    currentDispatchId: null,
    attention: [],
    acceptanceRecord: {
      decision: 'accepted',
      by: input.actor,
      note: String(input.note ?? ''),
      at: input.now,
      dispatchId: card.currentDispatchId,
    },
  }, input.now)
}

/**
 * Reject a card and return it to the pool.
 * @param {object} card - current card.
 * @param {{actor: string, note: string, now: string}} input - rejection input.
 * @returns {object} next card.
 */
export function rejectCard(card, input) {
  invariant(input.actor === 'owner', 'workbench/forbidden', 'only the owner can reject a card', {
    cardId: card.id,
    actor: input.actor,
  })
  invariant(card.status === 'review', 'workbench/card-not-in-review', 'only review cards can be rejected', {
    cardId: card.id,
    status: card.status,
  })
  invariant(String(input.note ?? '').trim().length > 0, 'workbench/invalid-note',
    'a rejection note is required', { cardId: card.id })
  return nextCard(card, {
    status: 'todo',
    claim: null,
    currentDispatchId: null,
    returnCount: card.returnCount + 1,
    attention: [],
    acceptanceRecord: {
      decision: 'rejected',
      by: input.actor,
      note: String(input.note),
      at: input.now,
      dispatchId: card.currentDispatchId,
    },
  }, input.now)
}

/**
 * Return a card to the todo pool with an attention overlay.
 * @param {object} card - current card.
 * @param {{kind: string, reason: string, now: string, countReturn?: boolean}} input - return input.
 * @returns {object} next card.
 */
export function returnCard(card, input) {
  invariant(input.kind !== 'question' && input.kind !== 'review', 'workbench/invalid-return-kind',
    'return kind must be blocked/stalled/paused/needs_human/error', { kind: input.kind })
  invariant(RETURN_KINDS.includes(input.kind), 'workbench/invalid-return-kind',
    `unknown return kind: ${input.kind}`, { kind: input.kind })
  invariant(card.status === 'in_progress' || card.status === 'review', 'workbench/card-not-active',
    'only in-progress or review cards can be returned', { cardId: card.id, status: card.status })
  const countReturn = input.countReturn !== false
  return nextCard(card, {
    status: 'todo',
    claim: null,
    currentDispatchId: null,
    returnCount: countReturn ? card.returnCount + 1 : card.returnCount,
    overlays: [...new Set([...(card.overlays ?? []), input.kind])],
    attention: withAttention(card.attention, attentionEntry(input.kind, input.reason, input.now, 'host')),
  }, input.now)
}

/**
 * Cancel a card. `mode=archive` hides it; `mode=return` puts it back in todo.
 * @param {object} card - current card.
 * @param {{mode: 'archive'|'return', note: string, now: string}} input - cancel input.
 * @returns {object} next card.
 */
export function cancelCard(card, input) {
  invariant(input.mode === 'archive' || input.mode === 'return', 'workbench/invalid-cancel-mode',
    'cancel mode must be archive or return', { mode: input.mode })
  invariant(card.status !== 'done', 'workbench/card-done', 'done cards cannot be cancelled', { cardId: card.id })
  invariant(!card.archivedAt, 'workbench/card-archived', 'archived cards cannot be cancelled', { cardId: card.id })
  const patch = {
    cancelledAt: input.mode === 'archive' ? (card.cancelledAt ?? input.now) : null,
    claim: null,
    currentDispatchId: null,
  }
  if (input.mode === 'archive') {
    patch.archivedAt = input.now
    patch.attention = []
  } else {
    patch.status = 'todo'
    patch.overlays = [...new Set([...(card.overlays ?? []), 'cancelled'])]
    patch.attention = withAttention(card.attention, attentionEntry('blocked', input.note ?? 'cancelled', input.now, 'owner'))
  }
  return nextCard(card, patch, input.now)
}

/**
 * Archive a non-active card.
 * @param {object} card - current card.
 * @param {{now: string}} input - archive input.
 * @returns {object} next card.
 */
export function archiveCard(card, input) {
  invariant(card.status !== 'in_progress' && card.status !== 'review', 'workbench/card-active',
    'active cards must be stopped or finished before archiving', { cardId: card.id, status: card.status })
  return nextCard(card, { archivedAt: input.now, attention: [] }, input.now)
}

/**
 * Work summary derived from cards.
 * @param {Array<object>} cards - project cards.
 * @returns {object} counts and latest activity.
 */
export function workSummary(cards) {
  const active = cards.filter(card => !card.archivedAt)
  const counts = {
    total: active.length,
    todo: 0,
    in_progress: 0,
    review: 0,
    done: 0,
    returned: 0,
    needs_human: 0,
    blocked: 0,
    stalled: 0,
    paused: 0,
    cancelled: 0,
    error: 0,
    planning: 0,
  }
  let attention = null
  let lastActivityAt = null
  for (const card of active) {
    counts[card.status] += 1
    if (card.returnCount > 0) counts.returned += 1
    for (const overlay of card.overlays ?? []) {
      if (counts[overlay] !== undefined) counts[overlay] += 1
    }
    const top = sortAttention(card.attention ?? [])[0]
    if (top && (!attention || ATTENTION_PRIORITY[top.kind] > ATTENTION_PRIORITY[attention.kind])) attention = top
    if (!lastActivityAt || Date.parse(card.updatedAt) > Date.parse(lastActivityAt)) lastActivityAt = card.updatedAt
  }
  return { counts, attention, lastActivityAt }
}

/**
 * Project view: explicit lifecycle plus card-derived work summary.
 * @param {object} project - project record.
 * @param {Array<object>} cards - project cards.
 * @returns {object} project snapshot row.
 */
export function projectView(project, cards) {
  const work = workSummary(cards)
  return {
    ...project,
    work: work.counts,
    attention: work.attention,
    lastActivityAt: work.lastActivityAt ?? project.updatedAt,
  }
}
