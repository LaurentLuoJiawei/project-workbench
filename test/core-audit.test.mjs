import assert from 'node:assert/strict'
import test from 'node:test'
import { auditCard } from '../packages/core/audit.mjs'

const project = {
  id: 'p1',
  acceptance: [{ id: 'a1', criteria: 'Evidence exists' }],
}

function card(overrides = {}) {
  return {
    id: 'c1',
    projectId: 'p1',
    title: 'Card',
    requirement: 'Do the work',
    status: 'review',
    evidence: [{ label: 'report', path: '/tmp/report.md', summary: 'done' }],
    ...overrides,
  }
}

test('a review card with evidence and criteria needs owner acceptance', () => {
  const audit = auditCard({ card: card(), project })
  assert.equal(audit.verdict, 'needs-review')
  assert.equal(audit.supervisor, 'read-only')
  assert.ok(audit.checklist.some(item => item.id === 'owner' && item.status === 'unknown'))
})

test('missing evidence or criteria fails the audit', () => {
  assert.equal(auditCard({ card: card({ evidence: [] }), project }).verdict, 'fail')
  assert.equal(auditCard({ card: card(), project: { ...project, acceptance: [] } }).verdict, 'fail')
  assert.equal(auditCard({ card: card({ requirement: '' }), project }).verdict, 'fail')
})

test('a done card with an acceptance record passes when evidence is present', () => {
  const audit = auditCard({
    card: card({
      status: 'done',
      acceptanceRecord: { decision: 'accepted', by: 'owner', at: '2026-12-01T00:00:00.000Z' },
    }),
    project,
  })
  assert.equal(audit.verdict, 'pass')
})

test('evidence with only a summary leaves the link check unknown', () => {
  const audit = auditCard({
    card: card({
      status: 'done',
      evidence: [{ summary: 'only text' }],
      acceptanceRecord: { decision: 'accepted', by: 'owner', at: '2026-12-01T00:00:00.000Z' },
    }),
    project,
  })
  assert.equal(audit.verdict, 'needs-review')
  assert.ok(audit.checklist.some(item => item.id === 'link' && item.status === 'unknown'))
})
