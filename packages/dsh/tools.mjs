/**
 * Project-main tools for the workbench.
 *
 * Tools are registered globally but hidden from non-project-main agents through
 * `when`; the tool bodies also verify the project binding. The real model-facing
 * schemas are declared here, so the model sees only the tools for its role.
 */
import { auditCard } from '../core/audit.mjs'
import { WorkbenchError } from '../core/errors.mjs'
import { randomUUID } from 'node:crypto'
import { defineWorkbenchTool } from './tool-helper.mjs'

function requireAgent(exec) {
  const agent = exec?.agent
  if (!agent) throw new WorkbenchError('workbench/forbidden', 'workbench tool call has no agent')
  return agent
}

/**
 * Register workbench tools on the Host context.
 * @param {object} ctx - Cordis context.
 * @param {{orchestrator: object, getService: () => Promise<object>}} deps - orchestration facade and service accessor.
 */
export function registerWorkbenchTools(ctx, { orchestrator, getService, steward }) {
  ctx.inject(['tools'], (toolCtx) => toolCtx.effect(() => {
    const disposers = []
    const register = (definition, options = {}) => {
      disposers.push(toolCtx.tools.register(definition, options))
    }
    const projectMainOnly = async ({ agent }) => {
      const project = await orchestrator.projectForSession(agent?.session?.id)
      return project !== null
    }
    register(defineWorkbenchTool({
      name: 'workbench_ping',
      description: 'Project-workbench health check. Returns protocol and host time.',
      execute: async () => ({
        ok: true,
        protocol: 'workbench/v1',
        at: new Date().toISOString(),
      }),
    }))

    register(defineWorkbenchTool({
      name: 'workbench_pool',
      description: 'List this project main\'s todo pool, in-progress cards, review cards, and active dispatches. Call this before claiming work.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      execute: async (_args, exec) => orchestrator.poolForAgent(requireAgent(exec)),
    }), { when: projectMainOnly })

    register(defineWorkbenchTool({
      name: 'workbench_claim',
      description: 'Atomically claim one todo card for this project main and return the Host-generated dispatchId. Call workbench_pool first; prefer the 1-based index.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          index: { type: 'number', description: '1-based todo item index from workbench_pool (recommended).' },
          cardId: { type: 'string', description: 'Card id from workbench_pool; use index when possible.' },
        },
      },
      execute: async (args, exec) => {
        const agent = requireAgent(exec)
        let cardId = args.cardId
        if (!cardId && Number.isSafeInteger(args.index)) {
          const pool = await orchestrator.poolForAgent(agent)
          const selected = pool.todo[args.index - 1]
          if (!selected) {
            throw new WorkbenchError('workbench/invalid-input', `no todo item at index ${args.index}`, {
              index: args.index,
              todoCount: pool.todo.length,
            })
          }
          cardId = selected.id
        }
        if (!cardId) {
          throw new WorkbenchError('workbench/invalid-input', 'pass index or cardId')
        }
        const dispatchId = `d_${randomUUID()}`
        const card = await orchestrator.claimForAgent(agent, cardId, dispatchId)
        return { card, dispatchId }
      },
    }), { when: projectMainOnly })

    register(defineWorkbenchTool({
      name: 'workbench_report_done',
      description: 'Report the claimed card as ready for review. Include the dispatchId from workbench_claim, evidence, and a short note. Only the owner can accept.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          cardId: { type: 'string' },
          dispatchId: { type: 'string' },
          evidence: {
            type: 'array',
            items: { type: 'object' },
            description: 'Evidence entries (label, path/url, summary).',
          },
          note: { type: 'string', description: 'Short completion note for the review.' },
        },
        required: ['cardId', 'dispatchId'],
      },
      execute: async (args, exec) => orchestrator.reportDoneForAgent(
        requireAgent(exec),
        args.cardId,
        args.dispatchId,
        args.evidence ?? [],
        args.note ?? '',
      ),
    }), { when: projectMainOnly })

    const stewardOnly = ({ agent }) => agent?.session?.header?.agentPreset === 'creation-steward'
    const supervisorOnly = ({ agent }) => agent?.session?.header?.agentPreset === 'creation-supervisor'


    register(defineWorkbenchTool({
      name: 'workbench_steward',
      description: 'Steward-only control of the project workbench: status, digest, projects, cards, create, dispatch, accept, reject, return, audit, pause, resume. Every action writes canonical state.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: {
            type: 'string',
            enum: ['status', 'digest', 'projects', 'cards', 'create', 'dispatch', 'accept', 'reject', 'return', 'audit', 'pause', 'resume'],
          },
          projectId: { type: 'string', description: 'Target project id; defaults to the first visible project.' },
          cardId: { type: 'string', description: 'Target card id; omit to use the most actionable card.' },
          title: { type: 'string', description: 'For create: card title.' },
          requirement: { type: 'string', description: 'For create: card requirement.' },
          note: { type: 'string', description: 'For reject/return: reason.' },
        },
        required: ['action'],
      },
      execute: async (args) => {
        const projectId = args.projectId
        let text
        switch (args.action) {
          case 'status': text = '/status'; break
          case 'digest': text = projectId ? `/digest ${projectId}` : '/digest'; break
          case 'projects': text = '/projects'; break
          case 'cards': text = '/cards'; break
          case 'create':
            if (!args.title) throw new WorkbenchError('workbench/invalid-input', 'title is required for create')
            text = `/create ${args.title} | ${args.requirement ?? ''}`
            break
          case 'dispatch': text = `/dispatch ${args.cardId ?? ''}`; break
          case 'accept': text = `/accept ${args.cardId ?? ''}`; break
          case 'reject':
            if (!args.note) throw new WorkbenchError('workbench/invalid-input', 'note is required for reject')
            text = `/reject ${args.cardId ?? ''} ${args.note}`
            break
          case 'return': text = `/return ${args.cardId ?? ''} ${args.note ?? ''}`; break
          case 'audit': text = `/audit ${args.cardId ?? ''}`; break
          case 'pause': text = '/pause'; break
          case 'resume': text = '/resume'; break
          default: throw new WorkbenchError('workbench/invalid-input', `unknown steward action: ${args.action}`)
        }
        if (!steward) throw new WorkbenchError('workbench/unavailable', 'steward is not configured')
        return steward.run(text.trim(), { projectId })
      },
    }), { when: stewardOnly })

    register(defineWorkbenchTool({
      name: 'workbench_supervisor',
      description: 'Supervisor-only read-only audit. List review cards or audit one card; the owner makes the final acceptance decision.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['review', 'audit'] },
          cardId: { type: 'string', description: 'For audit: target card id.' },
        },
        required: ['action'],
      },
      execute: async (args) => {
        const core = await getService()
        const snapshot = core.snapshot()
        const auditOne = card => auditCard({
          card,
          project: snapshot.projects.find(project => project.id === card.projectId),
        })
        if (args.action === 'audit') {
          if (!args.cardId) throw new WorkbenchError('workbench/invalid-input', 'cardId is required for audit')
          return auditOne(core.getCard(args.cardId))
        }
        const cards = snapshot.cards
          .filter(card => card.status === 'review' && !card.archivedAt)
          .map(auditOne)
        return { count: cards.length, cards }
      },
    }), { when: supervisorOnly })


    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'project-workbench: tools'))
}
