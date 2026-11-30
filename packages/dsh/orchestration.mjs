/**
 * DSH orchestration for the workbench.
 *
 * Owns the project-main session lifecycle and the dispatch/pool calls made by
 * project-main tools. Kept separate from the RPC handler so it can be tested
 * with a fake DSH context and a real core WorkbenchService.
 */
import { randomUUID } from 'node:crypto'
import { WorkbenchError, invariant } from '../core/errors.mjs'

export const PRESET = {
  steward: 'creation-steward',
  projectMain: 'creation-project-main',
  worker: 'creation-worker',
}

const DEFAULT_TIME_ZONE = 'Asia/Shanghai'

function routeFrom(value) {
  if (typeof value !== 'string') return undefined
  const index = value.indexOf('/')
  if (index <= 0 || index === value.length - 1) return undefined
  return { provider: value.slice(0, index), model: value.slice(index + 1) }
}

function presetOf(agent) {
  return agent?.session?.header?.agentPreset ?? null
}

function briefFor({ project, card }) {
  const acceptance = (card.acceptance ?? []).map(item => `- ${item.criteria}`).join('\n') || '- （项目未填写验收标准）'
  return [
    '[项目工作台派单]',
    `项目：${project.name}（${project.id}）`,
    `目录：${project.cwd ?? project.repo ?? '（未配置）'}`,
    `卡片：${card.title}（${card.id}）`,
    `需求：${card.requirement || '（无额外说明）'}`,
    '验收标准：',
    acceptance,
    '',
    '请按以下顺序工作：',
    '1. 调用 workbench_pool 查看本项目待办池。',
    '2. 调用 workbench_claim 领取本卡（或池中更优先的卡），拿到 dispatchId。',
    '3. 用原生 subagent 把工作派给 worker（或复用本项目的空闲 worker）。',
    '4. 完成后调用 workbench_report_done，带上 dispatchId、证据和简短说明。',
    '5. 不要接受验收；只有 owner 能验收。遇到需要用户决策的问题，先报告，不要自行扩大范围。',
  ].join('\n')
}

/**
 * Create the orchestration facade.
 * @param {{ctx: object, getService: () => Promise<object>, clock?: () => string, idFactory?: () => string}} options - dependencies.
 * @returns {object} orchestrator.
 */
export function createOrchestrator(options) {
  const { ctx } = options
  const clock = options.clock ?? (() => new Date().toISOString())
  const idFactory = options.idFactory ?? (() => randomUUID())
  const getService = options.getService

  function requireCtx() {
    invariant(ctx?.agents && typeof ctx.agents.create === 'function', 'workbench/adapter-unavailable',
      'DSH agents service is unavailable')
    invariant(ctx?.sessionController && typeof ctx.sessionController.prompt === 'function',
      'workbench/adapter-unavailable', 'DSH session controller is unavailable')
    invariant(ctx?.agentTeams && typeof ctx.agentTeams.setEnabled === 'function',
      'workbench/team-unavailable', 'DSH Agent Teams service is unavailable')
  }

  async function service() {
    return getService()
  }

  function roleOf(agent) {
    const preset = presetOf(agent)
    if (preset === PRESET.steward) return 'steward'
    if (preset === PRESET.projectMain) return 'project-main'
    if (preset === PRESET.worker) return 'worker'
    if (agent?.session?.header?.origin === 'subagent') return 'worker'
    return null
  }

  async function projectForSession(sessionId) {
    const core = await service()
    const project = core.snapshot().projects.find(item => item.mainSessionId === sessionId)
    return project ?? null
  }

  async function projectForAgent(agent) {
    const sessionId = agent?.session?.id
    invariant(typeof sessionId === 'string', 'workbench/forbidden', 'tool call has no session')
    const project = await projectForSession(sessionId)
    invariant(project, 'workbench/not-project-main',
      'this session is not bound to a project main', { sessionId })
    return project
  }

  async function ensureProjectMain(project) {
    requireCtx()
    const existing = project.mainSessionId
    if (existing) {
      const live = ctx.agents.get(existing)
      if (live) {
        await ctx.agentTeams.setEnabled(live, true)
        return { sessionId: existing, created: false }
      }
      try {
        const handle = await ctx.agents.resume({ resumeSessionId: existing })
        await ctx.agentTeams.setEnabled(handle.agent, true)
        return { sessionId: existing, created: false }
      } catch (error) {
        throw new WorkbenchError('workbench/main-session-missing',
          'project main session exists in state but cannot be resumed', {
            projectId: project.id,
            sessionId: existing,
            cause: error instanceof Error ? error.message : String(error),
          })
      }
    }

    const sessionId = idFactory()
    const meta = { agentPreset: PRESET.projectMain }
    const cwd = project.cwd ?? project.repo
    if (typeof cwd === 'string' && cwd.length > 0) meta.cwd = cwd
    const agentOptions = routeFrom(project.models?.planner)
    const handle = await ctx.agents.create({
      sessionId,
      meta,
      ...(agentOptions === undefined ? {} : { agentOptions }),
    })
    await ctx.agentTeams.setEnabled(handle.agent, true)
    await (await service()).updateProject(project.id, { mainSessionId: sessionId }, {
      actor: { role: 'owner', id: 'host' },
    })
    if (typeof ctx.sessionController.rename === 'function') {
      await ctx.sessionController.rename({
        sessionId,
        title: `[项目] ${project.name}`,
      }).catch(() => {})
    }
    return { sessionId, created: true }
  }

  async function dispatchCard(cardId) {
    const core = await service()
    const card = core.getCard(cardId)
    const project = core.getProject(card.projectId)
    const { sessionId, created } = await ensureProjectMain(project)
    const requestId = idFactory()
    const brief = briefFor({ project, card })
    await ctx.sessionController.prompt({
      requestId,
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: brief }],
      clientTimeZone: DEFAULT_TIME_ZONE,
    })
    const session = ctx.sessions?.get?.(sessionId)
    if (session && typeof ctx.sessions.flush === 'function') await ctx.sessions.flush(session)
    return { sessionId, requestId, created, brief, at: clock() }
  }

  async function poolForAgent(agent) {
    const project = await projectForAgent(agent)
    const core = await service()
    const snapshot = core.snapshot()
    const cards = snapshot.cards.filter(card => card.projectId === project.id && !card.archivedAt)
    const pick = card => ({
      id: card.id,
      title: card.title,
      status: card.status,
      priority: card.priority,
      attempt: card.attempt,
      returnCount: card.returnCount,
      attention: card.attention,
      requirement: card.requirement,
      acceptance: card.acceptance,
    })
    return {
      project: {
        id: project.id,
        name: project.name,
        state: project.state,
        cwd: project.cwd ?? project.repo,
        acceptance: project.acceptance,
      },
      todo: cards.filter(card => card.status === 'todo').map(pick),
      inProgress: cards.filter(card => card.status === 'in_progress').map(pick),
      review: cards.filter(card => card.status === 'review').map(pick),
      activeDispatches: snapshot.dispatches.filter(dispatch =>
        dispatch.projectId === project.id && (dispatch.status === 'claimed' || dispatch.status === 'running')),
    }
  }

  async function claimForAgent(agent, cardId, dispatchId) {
    const project = await projectForAgent(agent)
    const core = await service()
    const card = core.getCard(cardId)
    invariant(card.projectId === project.id, 'workbench/forbidden',
      'card belongs to another project', { cardId, projectId: project.id })
    return core.claimCard(cardId, {
      actor: { role: 'project-main', id: agent.session.id },
      dispatchId,
    })
  }

  async function reportDoneForAgent(agent, cardId, dispatchId, evidence, note) {
    const project = await projectForAgent(agent)
    const core = await service()
    const card = core.getCard(cardId)
    invariant(card.projectId === project.id, 'workbench/forbidden',
      'card belongs to another project', { cardId, projectId: project.id })
    return core.reportCard(cardId, {
      actor: { role: 'project-main', id: agent.session.id },
      dispatchId,
      evidence: Array.isArray(evidence) ? evidence : [],
      note,
    })
  }

  return {
    roleOf,
    projectForSession,
    projectForAgent,
    ensureProjectMain,
    dispatchCard,
    poolForAgent,
    claimForAgent,
    reportDoneForAgent,
  }
}
