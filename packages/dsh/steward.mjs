/**
 * Deterministic steward command execution.
 *
 * The panel's steward dock sends owner commands here. Every command reads or
 * mutates the canonical workbench state; there is no fake chat transcript.
 */
import { auditCard } from '../core/audit.mjs'
import { buildPortfolioDigest, buildProjectDigest } from '../core/digest.mjs'
import { WorkbenchError } from '../core/errors.mjs'
import { eligibleCards, sortByPriority } from '../core/pool.mjs'
import { parseStewardCommand, stewardHelpText } from '../core/steward.mjs'

const STATUS_LABEL = {
  todo: '待办',
  in_progress: '进行中',
  review: '待验收',
  done: '已完成',
  cancelled: '已取消',
  returned: '已退回',
}
const STATUS_ORDER = { todo: 0, in_progress: 1, review: 2, done: 3 }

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

function formatProjectLine(project) {
  const work = project.work ?? {}
  return `${project.name}（${project.id}）· ${project.state} · 待办 ${work.todo ?? 0} · 进行中 ${work.in_progress ?? 0} · 待验收 ${work.review ?? 0} · 完成 ${work.done ?? 0}`
}

function projectCards(snapshot, projectId) {
  return snapshot.cards.filter(card => card.projectId === projectId && !card.archivedAt)
}

function sortCards(cards) {
  return [...cards].sort((left, right) => {
    const status = (STATUS_ORDER[left.status] ?? 9) - (STATUS_ORDER[right.status] ?? 9)
    if (status !== 0) return status
    return String(left.createdAt).localeCompare(String(right.createdAt))
  })
}

function findCard(snapshot, projectId, argText, options = {}) {
  const all = projectCards(snapshot, projectId)
  const arg = String(argText ?? '').trim()
  if (!arg) {
    const preferred = options.status ? all.filter(card => card.status === options.status) : all
    const pool = options.pool ? sortByPriority(eligibleCards(preferred)) : sortCards(preferred)
    return pool[0] ?? null
  }
  const exact = snapshot.cards.find(card => card.id === arg)
  if (exact) return exact
  const prefix = all.find(card => card.id.startsWith(arg))
  if (prefix) return prefix
  const byTitle = all.find(card => card.title.includes(arg))
  if (byTitle) return byTitle
  const index = Number(arg)
  if (Number.isSafeInteger(index) && index > 0) {
    const pool = options.pool
      ? sortByPriority(eligibleCards(options.status ? all.filter(card => card.status === options.status) : all))
      : sortCards(options.status ? all.filter(card => card.status === options.status) : all)
    return pool[index - 1] ?? null
  }
  return null
}

function requireProject(snapshot, projectId) {
  const project = snapshot.projects.find(item => item.id === projectId)
  if (!project) throw new WorkbenchError('workbench/project-not-found', `项目不存在：${projectId}`, { projectId })
  return project
}

function parseCreate(argText) {
  const [titlePart, ...rest] = String(argText ?? '').split('|')
  const title = titlePart.trim()
  const requirement = rest.join('|').trim()
  return { title, requirement }
}

export function createStewardCommands({ getService, orchestrator }) {
  async function run(text, context = {}) {
    const parsed = parseStewardCommand(text)
    const core = await getService()
    const snapshot = core.snapshot()
    const projectId = context.projectId
      ?? snapshot.projects.find(project => project.visibility !== 'muted')?.id
      ?? snapshot.projects[0]?.id
    const project = projectId ? requireProject(snapshot, projectId) : null
    const base = {
      command: parsed.command ?? 'help',
      raw: parsed.raw,
      at: new Date().toISOString(),
    }

    if (parsed.kind === 'empty' || parsed.command === 'help' || parsed.command === null) {
      return { ...base, reply: stewardHelpText() }
    }

    switch (parsed.command) {
      case 'status': {
        const projects = snapshot.projects.filter(item => item.state !== 'archived')
        const lines = []
        for (const project of projects) {
          lines.push(formatProjectLine(project))
          const running = snapshot.cards.filter(card =>
            card.projectId === project.id && card.status === 'in_progress')
          for (const card of running) {
            const expires = card.claim?.expiresAt
              ? new Date(card.claim.expiresAt).toISOString().slice(11, 16)
              : '?'
            lines.push(`  · 进行中：${card.title}（${card.id.slice(0, 8)}，claim 至 ${expires}Z）`)
          }
          const recent = snapshot.dispatches
            .filter(dispatch => dispatch.projectId === project.id)
            .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
            .slice(0, 5)
          lines.push('  最近派单：')
          if (recent.length === 0) {
            lines.push('  · （无）')
          } else {
            for (const dispatch of recent) {
              lines.push(`  · ${String(dispatch.id).slice(0, 8)}（${DISPATCH_LABEL[dispatch.status] ?? dispatch.status}，owner ${String(dispatch.owner ?? '').slice(0, 8)}，${formatTime(dispatch.createdAt)}）`)
            }
          }
        }
        if (lines.length === 0) lines.push('还没有项目。')
        const attention = projects.filter(item => item.attention)
        return {
          ...base,
          reply: [`项目状态：`, ...lines, ...(attention.length ? ['', '需要你：', ...attention.map(item => `· ${item.name}：${item.attention.kind}`)] : [])].join('\n'),
          data: { projects: projects.length },
        }
      }
      case 'projects':
        return {
          ...base,
          reply: snapshot.projects.length
            ? snapshot.projects.map(item => `${item.id} · ${item.name} · ${item.state} · ${item.visibility}`).join('\n')
            : '还没有项目。',
        }
      case 'cards': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const cards = sortCards(projectCards(snapshot, project.id))
        return {
          ...base,
          reply: cards.length
            ? cards.map((card, index) => `${index + 1}. [${STATUS_LABEL[card.status] ?? card.status}] ${card.title} · ${card.id.slice(0, 8)}`).join('\n')
            : `${project.name} 还没有卡片。`,
        }
      }
      case 'digest': {
        const target = parsed.argText && snapshot.projects.some(item => item.id === parsed.argText)
          ? snapshot.projects.find(item => item.id === parsed.argText)
          : null
        const digest = target
          ? buildProjectDigest({
              project: target,
              cards: projectCards(snapshot, target.id),
              dispatches: snapshot.dispatches,
              now: base.at,
            })
          : buildPortfolioDigest({
              projects: snapshot.projects,
              cards: snapshot.cards,
              dispatches: snapshot.dispatches,
              now: base.at,
            })
        return { ...base, reply: digest.text, data: digest }
      }
      case 'dispatch': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const card = findCard(snapshot, project.id, parsed.argText, { status: 'todo', pool: true })
        if (!card) return { ...base, reply: `${project.name} 没有可派发的待办卡。` }
        const result = await orchestrator.dispatchCard(card.id)
        return {
          ...base,
          reply: `已派单：${card.title}\n项目：${project.name}\n主会话：${result.sessionId}\n卡片：${card.id.slice(0, 8)}`,
          data: { cardId: card.id, ...result },
        }
      }
      case 'accept': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const card = findCard(snapshot, project.id, parsed.argText, { status: 'review' })
        if (!card) return { ...base, reply: `${project.name} 没有待验收卡。` }
        const accepted = await core.acceptCard(card.id, { actor: { role: 'owner', id: 'steward' }, note: '管家验收' })
        return { ...base, reply: `已验收：${card.title}`, data: { cardId: accepted.id, status: accepted.status } }
      }
      case 'reject': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const [arg, ...reasonParts] = parsed.argText.split(/\s+/u)
        const card = findCard(snapshot, project.id, arg, { status: 'review' })
        if (!card) return { ...base, reply: `${project.name} 没有待验收卡。` }
        const note = reasonParts.join(' ').trim()
        if (!note) return { ...base, reply: '打回需要原因，例如：/reject 1 证据不足' }
        const rejected = await core.rejectCard(card.id, { actor: { role: 'owner', id: 'steward' }, note })
        return { ...base, reply: `已打回：${card.title}\n原因：${note}`, data: { cardId: rejected.id, status: rejected.status } }
      }
      case 'return': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const [arg, ...reasonParts] = parsed.argText.split(/\s+/u)
        const card = findCard(snapshot, project.id, arg, { status: 'in_progress' })
          ?? findCard(snapshot, project.id, arg, { status: 'review' })
        if (!card) return { ...base, reply: `${project.name} 没有进行中或待验收卡。` }
        const reason = reasonParts.join(' ').trim() || '管家退回待办'
        const returned = await core.returnCard(card.id, {
          actor: { role: 'owner', id: 'steward' },
          kind: 'blocked',
          reason,
        })
        return { ...base, reply: `已退回待办：${card.title}\n原因：${reason}`, data: { cardId: returned.id, status: returned.status } }
      }
      case 'create': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const { title, requirement } = parseCreate(parsed.argText)
        if (!title) return { ...base, reply: '建卡格式：/create 标题 | 需求' }
        const card = await core.createCard({
          projectId: project.id,
          title,
          requirement,
          acceptance: [],
        })
        return { ...base, reply: `已建卡：${title}\n项目：${project.name}\n卡片：${card.id.slice(0, 8)}`, data: { cardId: card.id } }
      }
      case 'audit': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const card = findCard(snapshot, project.id, parsed.argText, { status: 'review' })
        if (!card) return { ...base, reply: `${project.name} 没有可审计的待验收卡。` }
        const audit = auditCard({ card, project })
        const lines = audit.checklist.map(item => `${item.status === 'pass' ? '✓' : item.status === 'fail' ? '✗' : '?'} ${item.label}：${item.detail}`)
        return {
          ...base,
          reply: [`审计：${card.title}`, `结论：${audit.verdict}（最终验收仍由 owner 决定）`, ...lines].join('\n'),
          data: audit,
        }
      }
      case 'pause': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const paused = await core.pauseProject(project.id, 'owner')
        return { ...base, reply: `已暂停：${project.name}`, data: { projectId: paused.id, state: paused.state } }
      }
      case 'resume': {
        if (!project) return { ...base, reply: '还没有项目。' }
        const resumed = await core.resumeProject(project.id, 'owner')
        return { ...base, reply: `已恢复：${project.name}`, data: { projectId: resumed.id, state: resumed.state } }
      }
      default:
        return { ...base, reply: stewardHelpText() }
    }
  }

  return { run }
}
