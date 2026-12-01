/**
 * DSH orchestration for the workbench.
 *
 * Owns the project-main session lifecycle and the dispatch/pool calls made by
 * project-main tools. Kept separate from the RPC handler so it can be tested
 * with a fake DSH context and a real core WorkbenchService.
 */
import { randomUUID } from 'node:crypto'
import { WorkbenchError, invariant } from '../core/errors.mjs'
import { eligibleCards, sortByPriority } from '../core/pool.mjs'

export const PRESET = {
  steward: 'creation-steward',
  projectMain: 'creation-project-main',
  worker: 'creation-worker',
}

const DEFAULT_TIME_ZONE = 'Asia/Shanghai'
const DEFAULT_PROJECT_MAIN_PRESET = PRESET.projectMain

const DISPATCH_LABEL = {
  claimed: '已领取',
  running: '运行中',
  reported: '已上报',
  accepted: '已验收',
  rejected: '已打回',
  expired: '已过期',
  failed: '失败',
  cancelled: '已取消',
}

function formatTime(iso) {
  if (!iso) return '?'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '?'
  return date.toISOString().slice(0, 16).replace('T', ' ')
}

function routeFrom(value) {
  if (typeof value !== 'string') return undefined
  const index = value.indexOf('/')
  if (index <= 0 || index === value.length - 1) return undefined
  return { provider: value.slice(0, index), model: value.slice(index + 1) }
}

function presetOf(agent) {
  return agent?.session?.header?.agentPreset ?? null
}

function briefFor({ project, card, progress }) {
  const acceptance = (card.acceptance ?? []).map(item => `- ${item.criteria}`).join('\n') || '- （项目未填写验收标准）'
  const status = card.status === 'in_progress'
    ? `当前状态：你已领取这张卡（dispatchId ${card.currentDispatchId ?? '未知'}）。请继续执行，不要重复 claim。`
    : card.status === 'review'
      ? '当前状态：这张卡已在待验收，不要重复执行。'
      : '当前状态：待办。'
  const work = progress?.work ?? {}
  const recent = progress?.recentDispatches ?? []
  const recentLines = recent.map(dispatch =>
    `- ${String(dispatch.id).slice(0, 8)}（${DISPATCH_LABEL[dispatch.status] ?? dispatch.status}，${formatTime(dispatch.createdAt)}）`)
  const progressBlock = [
    `当前进展：待办 ${work.todo ?? 0} · 进行中 ${work.in_progress ?? 0} · 待验收 ${work.review ?? 0}`,
    ...(recentLines.length ? ['最近派单：', ...recentLines] : ['最近派单：（无）']),
  ]
  return [
    '[项目工作台派单]',
    `项目：${project.name}（${project.id}）`,
    `目录：${project.cwd ?? project.repo ?? '（未配置）'}`,
    `卡片：${card.title}（${card.id}）`,
    `需求：${card.requirement || '（无额外说明）'}`,
    '验收标准：',
    acceptance,
    status,
    '',
    ...progressBlock,
    '',
    '请按以下顺序工作：',
    '1. 调用 workbench_pool 查看本项目待办池和已有 run。',
    '2. 如果卡片还在待办，调用 workbench_claim，优先传 index（例如 {"index":1}），也可以传 cardId；dispatchId 由工具返回，不要自己编。如果已经由你领取，直接继续，不要重复 claim。',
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
    invariant(ctx?.agentPresets && typeof ctx.agentPresets.mount === 'function',
      'workbench/preset-unavailable', 'DSH agent preset registry is unavailable')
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
    const projectMainPreset = options.projectMainPreset ?? DEFAULT_PROJECT_MAIN_PRESET
    const setup = async agentCtx => {
      await ctx.agentPresets.mount(agentCtx, projectMainPreset)
    }
    const existing = project.mainSessionId
    if (existing) {
      const live = ctx.agents.get(existing)
      if (live) {
        await ctx.agentTeams.setEnabled(live, true, AbortSignal.timeout(30_000))
        return { sessionId: existing, created: false }
      }
      try {
        const resumeOptions = routeFrom(project.models?.planner)
        const handle = await ctx.agents.resume({
          resumeSessionId: existing,
          signal: AbortSignal.timeout(60_000),
          setup,
          ...(resumeOptions === undefined ? {} : { agentOptions: resumeOptions }),
        })
        await ctx.agentTeams.setEnabled(handle.agent, true, AbortSignal.timeout(30_000))
        await attachToWorkspace(existing, project.cwd ?? project.repo)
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
    const meta = { agentPreset: projectMainPreset }
    const cwd = project.cwd ?? project.repo
    if (typeof cwd === 'string' && cwd.length > 0) meta.cwd = cwd
    const agentOptions = routeFrom(project.models?.planner)
    const signal = AbortSignal.timeout(120_000)
    const handle = await ctx.agents.create({
      sessionId,
      meta,
      signal,
      setup,
      ...(agentOptions === undefined ? {} : { agentOptions }),
    })
    await ctx.agentTeams.setEnabled(handle.agent, true, AbortSignal.timeout(30_000))
    await (await service()).updateProject(project.id, { mainSessionId: sessionId }, {
      actor: { role: 'owner', id: 'host' },
    })
    await attachToWorkspace(sessionId, cwd)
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
    const snapshot = core.snapshot()
    const snapshotProject = snapshot.projects.find(item => item.id === project.id) ?? project
    const projectDispatches = snapshot.dispatches
      .filter(dispatch => dispatch.projectId === project.id)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    const work = snapshotProject.work ?? {}
    const progress = {
      work: {
        todo: work.todo ?? 0,
        in_progress: work.in_progress ?? 0,
        review: work.review ?? 0,
      },
      recentDispatches: projectDispatches.slice(0, 3).map(dispatch => ({
        id: dispatch.id,
        status: dispatch.status,
        createdAt: dispatch.createdAt,
      })),
    }
    const brief = briefFor({ project: snapshotProject, card, progress })
    await ctx.sessionController.prompt({
      requestId,
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text: brief }],
      clientTimeZone: DEFAULT_TIME_ZONE,
    }, AbortSignal.timeout(60_000))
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
      currentDispatchId: card.currentDispatchId,
      claim: card.claim,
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
      todo: sortByPriority(eligibleCards(cards)).map((card, index) => ({ ...pick(card), index: index + 1 })),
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

  async function resetProjectMain(projectId) {
    const core = await service()
    const project = core.getProject(projectId)
    const cards = core.snapshot().cards.filter(card =>
      card.projectId === projectId && (card.status === 'in_progress' || card.status === 'review'))
    for (const card of cards) {
      await core.returnCard(card.id, {
        actor: { role: 'owner', id: 'dev' },
        kind: 'blocked',
        reason: 'reset for live spike',
      })
    }
    return core.updateProject(projectId, { mainSessionId: null }, {
      actor: { role: 'owner', id: 'host' },
    })
  }

  const ROLE_BASE_DENY = ['subagent_codex', 'dispatch_cli_task',
    'team_task_create', 'team_task_get', 'team_task_list', 'team_task_update',
    'load_workspace_dependencies', 'working_directory',
    'browser_back', 'browser_click', 'browser_clipboard', 'browser_close_tab',
    'browser_follow_tab', 'browser_forward', 'browser_get_text', 'browser_list_tabs',
    'browser_navigate', 'browser_open_tab', 'browser_press', 'browser_reload',
    'browser_screenshot', 'browser_scroll', 'browser_snapshot', 'browser_type',
    'browser_upload', 'browser_wait']
  const STEWARD_DENY = [...ROLE_BASE_DENY, 'workbench_supervisor']
  const SUPERVISOR_DENY = [...ROLE_BASE_DENY, 'workbench_steward']

  async function attachToWorkspace(sessionId, cwd) {
    const registry = ctx.workspaceRegistry
    if (!registry || typeof cwd !== 'string' || cwd.length === 0) return false
    try {
      const workspace = typeof registry.resolveByPath === 'function'
        ? await registry.resolveByPath(cwd)
        : registry.list().find(item => item.path === cwd)
      if (workspace) {
        await workspace.attachSession(sessionId)
        return true
      }
    } catch {}
    return false
  }

  async function ensureRoleSession({ settingsKey, preset, title, deny }) {
    requireCtx()
    const setup = async agentCtx => {
      await ctx.agentPresets.mount(agentCtx, preset)
      agentCtx.tools.restrict({ deny })
    }
    const core = await service()
    const persisted = core.getSettings()[settingsKey]
    if (persisted) {
      const live = ctx.agents.get(persisted)
      if (live) {
        await ctx.agentTeams.setEnabled(live, false, AbortSignal.timeout(30_000))
        await attachToWorkspace(persisted, live.session?.header?.cwd)
        return { sessionId: persisted, created: false }
      }
      try {
        const handle = await ctx.agents.resume({
          resumeSessionId: persisted,
          signal: AbortSignal.timeout(60_000),
          setup,
        })
        await ctx.agentTeams.setEnabled(handle.agent, false, AbortSignal.timeout(30_000))
        await attachToWorkspace(persisted, handle.agent.session?.header?.cwd)
        return { sessionId: persisted, created: false }
      } catch {
        // The persisted session no longer exists; create a fresh one below.
      }
    }
    const sessionId = idFactory()
    const agentOptions = routeFrom('deepseek-account/deepseek-v4-pro')
    const handle = await ctx.agents.create({
      sessionId,
      meta: { agentPreset: preset },
      signal: AbortSignal.timeout(120_000),
      setup,
      ...(agentOptions === undefined ? {} : { agentOptions }),
    })
    await ctx.agentTeams.setEnabled(handle.agent, false, AbortSignal.timeout(30_000))
    await core.updateSettings({ [settingsKey]: sessionId }, { actor: { role: 'owner', id: 'host' } })
    await attachToWorkspace(sessionId, handle.agent.session?.header?.cwd)
    if (typeof ctx.sessionController.rename === 'function') {
      await ctx.sessionController.rename({
        sessionId,
        title,
      }).catch(() => {})
    }
    return { sessionId, created: true }
  }

  async function ensureSteward() {
    return ensureRoleSession({
      settingsKey: 'stewardSessionId',
      preset: 'creation-steward',
      title: '[管家] 项目工作台',
      deny: STEWARD_DENY,
    })
  }

  async function ensureSupervisor() {
    return ensureRoleSession({
      settingsKey: 'supervisorSessionId',
      preset: 'creation-supervisor',
      title: '[审核] 项目工作台',
      deny: SUPERVISOR_DENY,
    })
  }

  function projectMainStatus(project) {
    const sessionId = project?.mainSessionId
    if (!sessionId) return { exists: false, live: false, running: false, sessionId: null }
    const agent = ctx.agents.get(sessionId)
    return {
      exists: true,
      live: Boolean(agent),
      running: agent?.status === 'running',
      sessionId,
    }
  }

  async function projectMainInfo(projectId) {
    const core = await service()
    const project = core.getProject(projectId)
    const sessionId = project.mainSessionId
    const agent = sessionId ? ctx.agents.get(sessionId) : undefined
    const session = sessionId ? ctx.sessions?.get?.(sessionId) : undefined
    let events = []
    let tools = []
    let preset = session?.header?.agentPreset ?? null
    try {
      const all = session?.snapshotEvents ? session.snapshotEvents(0) : []
      for (let index = all.length - 1; index >= 0; index -= 1) {
        if (all[index].type !== 'request/header') continue
        let data = all[index].data
        if (typeof data === 'string') {
          try { data = JSON.parse(data) } catch { data = null }
        }
        tools = (data?.header?.tools ?? []).map(tool => tool.name).filter(Boolean)
        break
      }
      events = all.slice(-12).map(event => ({
        seq: event.seq,
        type: event.type,
        data: summarizeEvent(event.data),
      }))
    } catch {
      events = []
    }
    return {
      projectId,
      mainSessionId: sessionId ?? null,
      live: Boolean(agent),
      agentId: agent?.id ?? null,
      agentStatus: agent?.status ?? null,
      preset,
      tools,
      sessionSeq: session?.seq ?? null,
      events,
    }
  }

  function summarizeEvent(value) {
    if (value === null || value === undefined) return value
    if (typeof value === 'string') return value.slice(0, 700)
    try {
      const text = JSON.stringify(value)
      return text.length > 700 ? `${text.slice(0, 700)}…` : JSON.parse(text)
    } catch {
      return String(value)
    }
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
    resetProjectMain,
    ensureSteward,
    ensureSupervisor,
    projectMainStatus,
    projectMainInfo,
  }
}
