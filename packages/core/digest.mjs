/**
 * Deterministic digest rendering.
 *
 * Facts come from the workbench state; a model may later add narrative, but the
 * digest must be useful without one. Muted projects are excluded by default.
 */
import { sortAttention, topAttention, workSummary } from './lifecycle.mjs'

export const DIGEST_VERSION = 'workbench-digest/v1'

const DECISION_KINDS = new Set(['needs_human', 'question', 'error', 'blocked', 'budget', 'stalled'])

function visibleCards(cards) {
  return (cards ?? []).filter(card => !card.archivedAt)
}

function cardSummary(card) {
  return {
    id: card.id,
    title: card.title,
    status: card.status,
    priority: card.priority,
    attention: sortAttention(card.attention ?? []).map(item => item.kind),
    returnCount: card.returnCount,
    updatedAt: card.updatedAt,
  }
}

function changesSince(cards, since) {
  return visibleCards(cards)
    .filter(card => since === undefined || since === null || Date.parse(card.updatedAt) >= Date.parse(since))
    .map(cardSummary)
}

function decisions(cards) {
  return visibleCards(cards)
    .map(card => ({ card, attention: topAttention(card) }))
    .filter(item => item.attention && DECISION_KINDS.has(item.attention))
    .map(({ card, attention }) => ({
      cardId: card.id,
      title: card.title,
      kind: attention,
      reason: sortAttention(card.attention ?? []).find(item => item.kind === attention)?.reason ?? '',
    }))
}

function activeDispatchCount(dispatches, projectId) {
  return (dispatches ?? []).filter(dispatch =>
    dispatch.projectId === projectId
    && (dispatch.status === 'claimed' || dispatch.status === 'running')).length
}

/**
 * Build one project digest.
 * @param {object} input - project digest input.
 * @returns {object} digest.
 */
export function buildProjectDigest(input) {
  const { project, cards, dispatches, now, since = null, usage = null } = input
  const work = workSummary(cards)
  const review = visibleCards(cards).filter(card => card.status === 'review').map(cardSummary)
  const decisionList = decisions(cards)
  const item = {
    version: DIGEST_VERSION,
    scope: 'project',
    projectId: project.id,
    projectName: project.name,
    generatedAt: now,
    period: { since, until: now },
    facts: {
      state: project.state,
      visibility: project.visibility,
      work: work.counts,
      attention: work.attention,
      activeRuns: activeDispatchCount(dispatches, project.id),
      review,
      decisions: decisionList,
      changes: changesSince(cards, since),
    },
    usage,
    nextActions: [],
  }
  if (review.length > 0) item.nextActions.push(`验收 ${review.length} 张待验收卡`)
  if (decisionList.length > 0) item.nextActions.push(`处理 ${decisionList.length} 个需要你决定的问题`)
  if (work.counts.todo > 0) item.nextActions.push(`待办池还有 ${work.counts.todo} 张卡`)
  if (item.nextActions.length === 0) item.nextActions.push('暂无待办；可以休息或创建新需求')
  item.text = [
    `【${project.name}】${project.state} · 待办 ${work.counts.todo} · 进行中 ${work.counts.in_progress} · 待验收 ${work.counts.review} · 已完成 ${work.counts.done}`,
    ...(decisionList.length ? [`需要你：${decisionList.map(d => `${d.title}（${d.kind}）`).join('；')}`] : []),
    ...(review.length ? [`待验收：${review.map(c => c.title).join('；')}`] : []),
    `下一步：${item.nextActions.join('；')}`,
  ].join('\n')
  return item
}

/**
 * Build a portfolio digest across visible projects.
 * @param {object} input - portfolio digest input.
 * @returns {object} digest.
 */
export function buildPortfolioDigest(input) {
  const {
    projects, cards, dispatches, now, since = null, usage = null, includeMuted = false,
  } = input
  const visible = (projects ?? []).filter(project =>
    project.state !== 'archived' && (includeMuted || project.visibility !== 'muted'))
  const projectItems = visible.map(project => buildProjectDigest({
    project,
    cards: (cards ?? []).filter(card => card.projectId === project.id),
    dispatches,
    now,
    since,
    usage: usage?.projects?.[project.id] ?? null,
  }))
  const totals = { projects: visible.length, todo: 0, in_progress: 0, review: 0, done: 0, decisions: 0 }
  for (const item of projectItems) {
    totals.todo += item.facts.work.todo
    totals.in_progress += item.facts.work.in_progress
    totals.review += item.facts.work.review
    totals.done += item.facts.work.done
    totals.decisions += item.facts.decisions.length
  }
  const digest = {
    version: DIGEST_VERSION,
    scope: 'portfolio',
    generatedAt: now,
    period: { since, until: now },
    facts: {
      totals,
      projects: projectItems.map(item => ({
        projectId: item.projectId,
        projectName: item.projectName,
        state: item.facts.state,
        work: item.facts.work,
        attention: item.facts.attention,
        decisions: item.facts.decisions,
        nextActions: item.nextActions,
      })),
    },
    usage,
    nextActions: [],
  }
  if (totals.review > 0) digest.nextActions.push(`验收 ${totals.review} 张待验收卡`)
  if (totals.decisions > 0) digest.nextActions.push(`处理 ${totals.decisions} 个需要你决定的问题`)
  if (digest.nextActions.length === 0) digest.nextActions.push('暂无待办；可以休息或创建新需求')
  digest.text = [
    `【项目工作台日报】${totals.projects} 个项目 · 待办 ${totals.todo} · 进行中 ${totals.in_progress} · 待验收 ${totals.review} · 已完成 ${totals.done}`,
    ...projectItems
      .filter(item => item.facts.work.todo || item.facts.work.in_progress || item.facts.work.review || item.facts.decisions.length)
      .map(item => `${item.projectName}：${item.nextActions.join('；')}`),
    `下一步：${digest.nextActions.join('；')}`,
  ].join('\n')
  return digest
}
