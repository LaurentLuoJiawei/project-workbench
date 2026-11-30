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
