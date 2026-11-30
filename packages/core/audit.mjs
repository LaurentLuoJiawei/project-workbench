/**
 * Read-only supervisor audit.
 *
 * The supervisor never accepts work. It produces a visible checklist and a
 * recommendation; the owner makes the final decision.
 */
export const AUDIT_VERSION = 'workbench-audit/v1'

function check(id, label, status, detail) {
  return { id, label, status, detail }
}

/**
 * Audit one card against its project acceptance and evidence.
 * @param {object} input - audit input.
 * @returns {object} audit report.
 */
export function auditCard(input) {
  const { card, project } = input
  const criteria = Array.isArray(project?.acceptance) ? project.acceptance : []
  const evidence = Array.isArray(card?.evidence) ? card.evidence : []
  const checklist = []

  checklist.push(criteria.length > 0
    ? check('criteria', '验收标准已定义', 'pass', `${criteria.length} 条`)
    : check('criteria', '验收标准已定义', 'fail', '项目没有验收标准'))

  checklist.push(card?.requirement && card.requirement.trim()
    ? check('requirement', '需求说明存在', 'pass', card.requirement.slice(0, 120))
    : check('requirement', '需求说明存在', 'fail', '卡片没有需求说明'))

  const validEvidence = evidence.filter(item =>
    item && (typeof item.path === 'string' || typeof item.url === 'string' || typeof item.summary === 'string'))
  checklist.push(evidence.length > 0
    ? check('evidence', '至少一条交付证据', 'pass', `${evidence.length} 条，其中 ${validEvidence.length} 条可读`)
    : check('evidence', '至少一条交付证据', 'fail', '没有 evidence'))

  const hasLink = evidence.some(item =>
    (typeof item.path === 'string' && item.path.length > 0)
    || (typeof item.url === 'string' && /^https?:/u.test(item.url)))
  checklist.push(hasLink
    ? check('link', '证据有可打开路径或链接', 'pass', '至少一条')
    : check('link', '证据有可打开路径或链接', 'unknown', '只有摘要，缺少路径/链接'))

  if (card?.status === 'review') {
    checklist.push(check('owner', 'owner 最终验收', 'unknown', '等待 owner 决定'))
  } else if (card?.status === 'done') {
    const record = card.acceptanceRecord
    checklist.push(record
      ? check('owner', 'owner 最终验收', 'pass', `${record.decision} by ${record.by}`)
      : check('owner', 'owner 最终验收', 'fail', 'done 但缺少验收记录'))
  } else {
    checklist.push(check('owner', 'owner 最终验收', 'unknown', `卡片状态 ${card?.status ?? 'unknown'}`))
  }

  const statuses = checklist.map(item => item.status)
  const verdict = statuses.includes('fail')
    ? 'fail'
    : statuses.includes('unknown')
      ? 'needs-review'
      : 'pass'

  return {
    version: AUDIT_VERSION,
    cardId: card?.id ?? null,
    projectId: project?.id ?? card?.projectId ?? null,
    status: card?.status ?? null,
    supervisor: 'read-only',
    acceptanceOwner: 'owner',
    verdict,
    checklist,
    criteria,
    evidenceCount: evidence.length,
  }
}
