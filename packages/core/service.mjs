/**
 * Project-workbench core service.
 *
 * Owns project/card/dispatch facts and the legal transitions. It has no DSH
 * imports; the DSH adapter and UI call this service through the Host later.
 */
import { randomUUID } from 'node:crypto'
import { WorkbenchError, invariant } from './errors.mjs'
import {
  CARD_OVERLAYS,
  CARD_STATES,
  PROJECT_STATES,
  RETURN_KINDS,
  acceptCard,
  archiveCard,
  cancelCard,
  claimCard,
  projectView,
  rejectCard,
  reportCard,
  returnCard,
  topAttention,
  attentionEntry,
  withAttention,
} from './lifecycle.mjs'
import { JsonStore } from './store.mjs'

const DEFAULT_MAX_ACTIVE_RUNS = 4
const DEFAULT_CLAIM_TTL_MS = 30 * 60 * 1000
const AUDIT_LIMIT = 5000

function roleOf(actor) {
  if (typeof actor === 'string') return actor
  return actor?.role ?? actor?.kind ?? null
}

function actorId(actor) {
  if (typeof actor === 'string') return actor
  return actor?.id ?? actor?.name ?? actor?.role ?? 'unknown'
}

function requireRole(actor, roles, message = 'actor is not allowed') {
  invariant(roles.includes(roleOf(actor)), 'workbench/forbidden', message, {
    actor: roleOf(actor),
    required: roles,
  })
}

function nowOf(clock) {
  return clock()
}

function requireString(value, field) {
  invariant(typeof value === 'string' && value.trim().length > 0, 'workbench/invalid-input',
    `${field} is required`, { field })
  return value.trim()
}

function requireObject(value, field) {
  invariant(value !== null && typeof value === 'object' && !Array.isArray(value), 'workbench/invalid-input',
    `${field} must be an object`, { field })
  return value
}

function normalizeAcceptance(value) {
  if (value === undefined) return []
  invariant(Array.isArray(value), 'workbench/invalid-input', 'acceptance must be an array')
  return value.map((item, index) => {
    requireObject(item, `acceptance[${index}]`)
    return {
      id: requireString(item.id, `acceptance[${index}].id`),
      criteria: requireString(item.criteria, `acceptance[${index}].criteria`),
    }
  })
}

function normalizeModels(value) {
  if (value === undefined) return { planner: null, executor: null, visual: null }
  requireObject(value, 'models')
  return {
    planner: value.planner ?? null,
    executor: value.executor ?? null,
    visual: value.visual ?? null,
  }
}

function audit(state, event, now) {
  state.audit.push({
    id: `a_${randomUUID()}`,
    at: now,
    ...event,
  })
  if (state.audit.length > AUDIT_LIMIT) state.audit.splice(0, state.audit.length - AUDIT_LIMIT)
}

function requireProject(state, projectId) {
  const project = state.projects[projectId]
  invariant(project, 'workbench/project-not-found', `project not found: ${projectId}`, { projectId })
  return project
}

function requireCard(state, cardId) {
  const card = state.cards[cardId]
  invariant(card, 'workbench/card-not-found', `card not found: ${cardId}`, { cardId })
  return card
}

function requireActiveProject(project) {
  invariant(project.state === 'active', 'workbench/project-not-active',
    `project is ${project.state}`, { projectId: project.id, state: project.state })
}

function requireVersion(entity, expectedVersion, kind, id) {
  if (expectedVersion === undefined) return
  invariant(entity.version === expectedVersion, 'workbench/version-conflict',
    `${kind} version changed`, { [kind === 'card' ? 'cardId' : 'projectId']: id, expectedVersion, actualVersion: entity.version })
}

function activeDispatches(state, projectId) {
  return Object.values(state.dispatches).filter(dispatch =>
    dispatch.projectId === projectId && (dispatch.status === 'claimed' || dispatch.status === 'running'))
}

function updateDispatch(state, dispatchId, patch, now) {
  const dispatch = state.dispatches[dispatchId]
  if (!dispatch) return
  Object.assign(dispatch, patch, { updatedAt: now, version: dispatch.version + 1 })
}

export class WorkbenchService {
  #store
  #clock
  #idFactory

  /**
   * @param {{store: JsonStore, clock?: () => string, idFactory?: (prefix: string) => string}} options - service options.
   */
  constructor(options) {
    invariant(options?.store instanceof JsonStore, 'workbench/invalid-service', 'a JsonStore is required')
    this.#store = options.store
    this.#clock = options.clock ?? (() => new Date().toISOString())
    this.#idFactory = options.idFactory ?? (prefix => `${prefix}_${randomUUID()}`)
  }

  /**
   * Open a service with its own store.
   * @param {object} options - store and service options.
   * @returns {Promise<WorkbenchService>} service.
   */
  static async open(options) {
    const store = await JsonStore.open(options)
    return new WorkbenchService({ ...options, store })
  }

  get store() {
    return this.#store
  }

  async close() {
    await this.#store.close()
  }

  async flush() {
    await this.#store.flush()
  }

  /**
   * Snapshot projects/cards/dispatches with derived work summaries.
   * @returns {object} UI-ready snapshot.
   */
  snapshot() {
    const state = this.#store.snapshot()
    const cardsByProject = new Map()
    for (const card of Object.values(state.cards)) {
      if (!cardsByProject.has(card.projectId)) cardsByProject.set(card.projectId, [])
      cardsByProject.get(card.projectId).push(card)
    }
    const projects = Object.values(state.projects)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(project => projectView(project, cardsByProject.get(project.id) ?? []))
    const cards = Object.values(state.cards)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
    return {
      protocol: state.protocol,
      revision: state.revision,
      projects,
      cards,
      dispatches: Object.values(state.dispatches).sort((left, right) => left.createdAt.localeCompare(right.createdAt)),
      settings: structuredClone(state.settings ?? {}),
    }
  }

  /**
   * Create a project.
   * @param {object} input - project fields.
   * @param {object|string} [actor] - owner/steward.
   * @returns {Promise<object>} project.
   */
  async createProject(input, actor = 'owner') {
    requireRole(actor, ['owner', 'steward'], 'only the owner or steward can create projects')
    requireObject(input, 'project')
    const now = nowOf(this.#clock)
    const id = input.id ?? this.#idFactory('p')
    invariant(/^[a-z0-9][a-z0-9-]{1,63}$/.test(id), 'workbench/invalid-input',
      'project id must match ^[a-z0-9][a-z0-9-]{1,63}$', { id })
    const project = {
      id,
      name: requireString(input.name, 'name'),
      description: String(input.description ?? ''),
      kind: input.kind ?? 'agent',
      adapter: input.adapter ?? 'dsh',
      visibility: input.visibility ?? 'normal',
      repo: input.repo ?? null,
      cwd: input.cwd ?? null,
      priority: input.priority ?? 'medium',
      models: normalizeModels(input.models),
      acceptance: normalizeAcceptance(input.acceptance),
      tags: Array.isArray(input.tags) ? [...input.tags] : [],
      state: 'active',
      maxActiveRuns: Number.isSafeInteger(input.maxActiveRuns) && input.maxActiveRuns > 0
        ? input.maxActiveRuns
        : DEFAULT_MAX_ACTIVE_RUNS,
      mainSessionId: input.mainSessionId ?? null,
      createdAt: now,
      updatedAt: now,
      pausedAt: null,
      completedAt: null,
      archivedAt: null,
      version: 1,
    }
    invariant(['agent', 'manual', 'hybrid'].includes(project.kind), 'workbench/invalid-input',
      'kind must be agent/manual/hybrid', { kind: project.kind })
    invariant(['dsh', 'manual'].includes(project.adapter), 'workbench/invalid-input',
      'adapter must be dsh/manual', { adapter: project.adapter })
    invariant(['normal', 'masked', 'muted'].includes(project.visibility), 'workbench/invalid-input',
      'visibility must be normal/masked/muted', { visibility: project.visibility })
    const next = await this.#store.update(state => {
      invariant(!state.projects[id], 'workbench/project-exists', `project already exists: ${id}`, { projectId: id })
      state.projects[id] = project
      audit(state, { actor: actorId(actor), action: 'project.create', projectId: id }, now)
      return state
    })
    return next.projects[id]
  }

  /**
   * Update project metadata/lifecycle flags.
   * @param {string} projectId - project id.
   * @param {object} patch - allowed fields.
   * @param {{actor?: object|string, expectedVersion?: number}} [options] - actor/version.
   * @returns {Promise<object>} updated project.
   */
  async updateProject(projectId, patch, options = {}) {
    requireRole(options.actor ?? 'owner', ['owner', 'steward'], 'only the owner or steward can update projects')
    requireObject(patch, 'patch')
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const project = requireProject(state, projectId)
      requireVersion(project, options.expectedVersion, 'project', projectId)
      invariant(project.state !== 'archived', 'workbench/project-archived', 'archived projects are read-only', { projectId })
      if (patch.maxActiveRuns !== undefined) {
        invariant(Number.isSafeInteger(patch.maxActiveRuns) && patch.maxActiveRuns > 0, 'workbench/invalid-input',
          'maxActiveRuns must be a positive integer', { maxActiveRuns: patch.maxActiveRuns })
      }
      if (patch.kind !== undefined) invariant(['agent', 'manual', 'hybrid'].includes(patch.kind), 'workbench/invalid-input',
        'kind must be agent/manual/hybrid', { kind: patch.kind })
      if (patch.adapter !== undefined) invariant(['dsh', 'manual'].includes(patch.adapter), 'workbench/invalid-input',
        'adapter must be dsh/manual', { adapter: patch.adapter })
      if (patch.visibility !== undefined) invariant(['normal', 'masked', 'muted'].includes(patch.visibility), 'workbench/invalid-input',
        'visibility must be normal/masked/muted', { visibility: patch.visibility })
      if (patch.priority !== undefined) invariant(['urgent', 'high', 'medium', 'low'].includes(patch.priority), 'workbench/invalid-input',
        'priority must be urgent/high/medium/low', { priority: patch.priority })
      for (const key of ['name', 'description', 'repo', 'cwd', 'priority', 'visibility', 'kind', 'adapter', 'tags', 'models', 'acceptance', 'maxActiveRuns', 'mainSessionId']) {
        if (patch[key] === undefined) continue
        if (key === 'models') project.models = normalizeModels(patch.models)
        else if (key === 'acceptance') project.acceptance = normalizeAcceptance(patch.acceptance)
        else if (key === 'tags') project.tags = Array.isArray(patch.tags) ? [...patch.tags] : []
        else if (key === 'mainSessionId') project.mainSessionId = patch.mainSessionId ?? null
        else project[key] = patch[key]
      }
      project.updatedAt = now
      project.version += 1
      audit(state, { actor: actorId(options.actor), action: 'project.update', projectId }, now)
      return state
    })
    return next.projects[projectId]
  }

  /**
   * Pause a project (no new claims).
   * @param {string} projectId - project id.
   * @param {object|string} [actor] - actor.
   * @returns {Promise<object>} project.
   */
  async pauseProject(projectId, actor = 'owner') {
    return this.#setProjectState(projectId, 'paused', actor)
  }

  async resumeProject(projectId, actor = 'owner') {
    return this.#setProjectState(projectId, 'active', actor)
  }

  async completeProject(projectId, actor = 'owner') {
    return this.#setProjectState(projectId, 'completed', actor)
  }

  async #setProjectState(projectId, nextState, actor) {
    requireRole(actor, ['owner', 'steward'], 'only the owner or steward can change project state')
    invariant(PROJECT_STATES.includes(nextState), 'workbench/invalid-input', `invalid project state: ${nextState}`)
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const project = requireProject(state, projectId)
      invariant(project.state !== 'archived', 'workbench/project-archived', 'archived projects are read-only', { projectId })
      project.state = nextState
      project.updatedAt = now
      project.pausedAt = nextState === 'paused' ? now : null
      project.completedAt = nextState === 'completed' ? now : null
      project.version += 1
      audit(state, { actor: actorId(actor), action: `project.${nextState}`, projectId }, now)
      return state
    })
    return next.projects[projectId]
  }

  /**
   * Archive a project. Active cards block archiving.
   * @param {string} projectId - project id.
   * @param {object} [options] - actor/force.
   * @returns {Promise<object>} project.
   */
  async archiveProject(projectId, options = {}) {
    requireRole(options.actor ?? 'owner', ['owner', 'steward'], 'only the owner or steward can archive projects')
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const project = requireProject(state, projectId)
      const active = Object.values(state.cards).filter(card =>
        card.projectId === projectId && !card.archivedAt
        && (card.status === 'in_progress' || card.status === 'review'))
      invariant(options.force === true || active.length === 0, 'workbench/project-active',
        'project has active cards', { projectId, activeCardIds: active.map(card => card.id) })
      project.state = 'archived'
      project.archivedAt = now
      project.updatedAt = now
      project.version += 1
      audit(state, { actor: actorId(options.actor), action: 'project.archive', projectId }, now)
      return state
    })
    return next.projects[projectId]
  }

  /**
   * Create a card in a project's todo pool.
   * @param {object} input - card fields.
   * @param {object|string} [actor] - owner/steward.
   * @returns {Promise<object>} card.
   */
  async createCard(input, actor = 'owner') {
    requireRole(actor, ['owner', 'steward'], 'only the owner or steward can create cards')
    requireObject(input, 'card')
    const projectId = requireString(input.projectId, 'projectId')
    const now = nowOf(this.#clock)
    const id = input.id ?? this.#idFactory('c')
    const card = {
      id,
      projectId,
      title: requireString(input.title, 'title'),
      requirement: String(input.requirement ?? ''),
      acceptance: normalizeAcceptance(input.acceptance),
      priority: input.priority ?? 'medium',
      status: 'todo',
      overlays: [],
      attempt: 0,
      returnCount: 0,
      claim: null,
      currentDispatchId: null,
      evidence: [],
      attention: [],
      acceptanceRecord: null,
      cancelledAt: null,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    }
    const next = await this.#store.update(state => {
      const project = requireProject(state, projectId)
      requireActiveProject(project)
      invariant(!state.cards[id], 'workbench/card-exists', `card already exists: ${id}`, { cardId: id })
      state.cards[id] = card
      audit(state, { actor: actorId(actor), action: 'card.create', projectId, cardId: id }, now)
      return state
    })
    return next.cards[id]
  }

  /**
   * Claim a todo card for one dispatch.
   * @param {string} cardId - card id.
   * @param {object} input - actor, dispatch id, ttl.
   * @returns {Promise<{card: object, dispatch: object}>} updated records.
   */
  async claimCard(cardId, input = {}) {
    requireRole(input.actor, ['project-main'], 'only a project main can claim cards')
    const now = nowOf(this.#clock)
    const ttlMs = input.ttlMs ?? DEFAULT_CLAIM_TTL_MS
    const dispatchId = input.dispatchId ?? this.#idFactory('d')
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      const project = requireProject(state, card.projectId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      requireActiveProject(project)
      if (card.claim && Date.parse(card.claim.expiresAt) <= Date.parse(now) && card.currentDispatchId) {
        updateDispatch(state, card.currentDispatchId, { status: 'expired', endedAt: now }, now)
        // Reclaim the orphaned card so an expired claim cannot deadlock the pool.
        card.status = 'todo'
        card.claim = null
        card.currentDispatchId = null
        card.attention = withAttention(card.attention, attentionEntry('stalled', 'claim expired', now, 'host'))
      }
      const maxRuns = Number.isSafeInteger(project.maxActiveRuns) && project.maxActiveRuns > 0
        ? project.maxActiveRuns
        : DEFAULT_MAX_ACTIVE_RUNS
      const active = activeDispatches(state, project.id)
      invariant(active.length < maxRuns, 'workbench/project-at-capacity',
        'project active run limit reached', {
          projectId: project.id,
          active: active.length,
          maxActiveRuns: maxRuns,
        })
      const updated = claimCard(card, {
        owner: actorId(input.actor),
        dispatchId,
        now,
        ttlMs,
      })
      state.cards[cardId] = updated
      state.dispatches[dispatchId] = {
        id: dispatchId,
        cardId,
        projectId: project.id,
        owner: actorId(input.actor),
        status: 'claimed',
        attempt: updated.attempt,
        createdAt: now,
        updatedAt: now,
        endedAt: null,
        version: 1,
      }
      audit(state, {
        actor: actorId(input.actor), action: 'card.claim', projectId: project.id, cardId, dispatchId,
      }, now)
      return state
    })
    return { card: next.cards[cardId], dispatch: next.dispatches[dispatchId] }
  }

  /**
   * Report the current dispatch ready for review.
   * @param {string} cardId - card id.
   * @param {object} input - actor, dispatch, evidence.
   * @returns {Promise<object>} card.
   */
  async reportCard(cardId, input = {}) {
    requireRole(input.actor, ['project-main'], 'only a project main can report cards')
    const now = nowOf(this.#clock)
    const dispatchId = requireString(input.dispatchId, 'dispatchId')
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      const dispatch = state.dispatches[dispatchId]
      invariant(dispatch, 'workbench/dispatch-not-found', `dispatch not found: ${dispatchId}`, { dispatchId })
      invariant(dispatch.cardId === cardId, 'workbench/dispatch-mismatch', 'dispatch does not belong to this card', {
        dispatchId, cardId, dispatchCardId: dispatch.cardId,
      })
      invariant(dispatch.status === 'claimed' || dispatch.status === 'running', 'workbench/dispatch-closed',
        'dispatch is not active', { dispatchId, status: dispatch.status })
      if (dispatch.owner) {
        invariant(dispatch.owner === actorId(input.actor), 'workbench/forbidden',
          'dispatch belongs to another actor', { dispatchId, owner: dispatch.owner, actor: actorId(input.actor) })
      }
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = reportCard(card, {
        dispatchId,
        evidence: Array.isArray(input.evidence) ? input.evidence : [],
        note: input.note,
        now,
      })
      state.cards[cardId] = updated
      updateDispatch(state, dispatchId, { status: 'reported', reportedAt: now }, now)
      audit(state, {
        actor: actorId(input.actor), action: 'card.report', projectId: card.projectId, cardId, dispatchId,
      }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Accept a card. Only the owner may do this.
   * @param {string} cardId - card id.
   * @param {object} input - actor/note/version.
   * @returns {Promise<object>} card.
   */
  async acceptCard(cardId, input = {}) {
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = acceptCard(card, { actor: roleOf(input.actor), note: input.note, now })
      state.cards[cardId] = updated
      if (card.currentDispatchId) updateDispatch(state, card.currentDispatchId, { status: 'accepted', endedAt: now }, now)
      audit(state, { actor: actorId(input.actor), action: 'card.accept', projectId: card.projectId, cardId }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Reject a card and return it to todo.
   * @param {string} cardId - card id.
   * @param {object} input - actor/note/version.
   * @returns {Promise<object>} card.
   */
  async rejectCard(cardId, input = {}) {
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = rejectCard(card, { actor: roleOf(input.actor), note: input.note, now })
      state.cards[cardId] = updated
      if (card.currentDispatchId) updateDispatch(state, card.currentDispatchId, { status: 'rejected', endedAt: now }, now)
      audit(state, { actor: actorId(input.actor), action: 'card.reject', projectId: card.projectId, cardId }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Return an active card to the todo pool.
   * @param {string} cardId - card id.
   * @param {object} input - kind/reason/actor/version.
   * @returns {Promise<object>} card.
   */
  async returnCard(cardId, input = {}) {
    requireRole(input.actor, ['owner', 'steward', 'project-main', 'host'],
      'actor cannot return cards')
    invariant(RETURN_KINDS.includes(input.kind), 'workbench/invalid-input',
      `kind must be one of ${RETURN_KINDS.join(', ')}`, { kind: input.kind })
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = returnCard(card, {
        kind: input.kind,
        reason: String(input.reason ?? input.note ?? ''),
        now,
      })
      state.cards[cardId] = updated
      if (card.currentDispatchId) updateDispatch(state, card.currentDispatchId, { status: 'failed', endedAt: now }, now)
      audit(state, {
        actor: actorId(input.actor), action: 'card.return', projectId: card.projectId, cardId, note: input.reason,
      }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Cancel a card; archive it or return it to todo.
   * @param {string} cardId - card id.
   * @param {object} input - mode/note/actor/version.
   * @returns {Promise<object>} card.
   */
  async cancelCard(cardId, input = {}) {
    requireRole(input.actor, ['owner', 'steward'], 'only the owner or steward can cancel cards')
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = cancelCard(card, { mode: input.mode ?? 'return', note: input.note ?? '', now })
      state.cards[cardId] = updated
      if (card.currentDispatchId) updateDispatch(state, card.currentDispatchId, { status: 'cancelled', endedAt: now }, now)
      audit(state, { actor: actorId(input.actor), action: 'card.cancel', projectId: card.projectId, cardId }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Archive a card that is not active.
   * @param {string} cardId - card id.
   * @param {object} input - actor/version.
   * @returns {Promise<object>} card.
   */
  async archiveCard(cardId, input = {}) {
    requireRole(input.actor ?? 'owner', ['owner', 'steward'], 'only the owner or steward can archive cards')
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      const card = requireCard(state, cardId)
      requireVersion(card, input.expectedVersion, 'card', cardId)
      const updated = archiveCard(card, { now })
      state.cards[cardId] = updated
      audit(state, { actor: actorId(input.actor), action: 'card.archive', projectId: card.projectId, cardId }, now)
      return state
    })
    return next.cards[cardId]
  }

  /**
   * Return every card whose claim expired back to the todo pool.
   * @returns {Promise<number>} reclaimed card count.
   */
  async reconcileExpiredClaims() {
    const now = nowOf(this.#clock)
    let count = 0
    await this.#store.update(state => {
      for (const card of Object.values(state.cards)) {
        if (card.status !== 'in_progress' || !card.claim) continue
        if (Date.parse(card.claim.expiresAt) > Date.parse(now)) continue
        if (card.currentDispatchId) updateDispatch(state, card.currentDispatchId, { status: 'expired', endedAt: now }, now)
        card.status = 'todo'
        card.claim = null
        card.currentDispatchId = null
        card.attention = withAttention(card.attention, attentionEntry('stalled', 'claim expired', now, 'host'))
        audit(state, { actor: 'host', action: 'card.expire', projectId: card.projectId, cardId: card.id }, now)
        count += 1
      }
      return state
    })
    return count
  }

  /**
   * Read the durable workbench settings (e.g. steward/supervisor session ids).
   * @returns {object} settings copy.
   */
  getSettings() {
    return structuredClone(this.#store.snapshot().settings ?? {})
  }

  /**
   * Merge a settings patch into durable state.
   * @param {object} patch - settings fields to write.
   * @param {object} input - optional actor/clock-independent options.
   * @returns {Promise<object>} updated settings copy.
   */
  async updateSettings(patch, input = {}) {
    requireObject(patch, 'patch')
    const now = nowOf(this.#clock)
    const next = await this.#store.update(state => {
      state.settings ??= {}
      Object.assign(state.settings, patch)
      audit(state, { actor: actorId(input.actor ?? 'owner'), action: 'settings.update' }, now)
      return state
    })
    return structuredClone(next.settings)
  }

  /**
   * Read one card.
   * @param {string} cardId - card id.
   * @returns {object} card copy.
   */
  getCard(cardId) {
    const card = this.snapshot().cards.find(item => item.id === cardId)
    if (!card) throw new WorkbenchError('workbench/card-not-found', `card not found: ${cardId}`, { cardId })
    return card
  }

  /**
   * Read one project with derived work.
   * @param {string} projectId - project id.
   * @returns {object} project view.
   */
  getProject(projectId) {
    const snapshot = this.snapshot()
    const project = snapshot.projects.find(item => item.id === projectId)
    if (!project) throw new WorkbenchError('workbench/project-not-found', `project not found: ${projectId}`, { projectId })
    return project
  }
}
