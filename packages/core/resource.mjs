/**
 * Pure resource-governor thresholds and decisions.
 *
 * Host code samples process/OS facts; this module only classifies them and
 * returns the actions the scheduler/tool layer should take.
 */
const GB = 1024 ** 3
const MB = 1024 ** 2

export const DEFAULT_RESOURCE_THRESHOLDS = Object.freeze({
  rssBytes: { soft: 4 * GB, hard: 6 * GB, emergency: 8 * GB },
  freeMemBytes: { soft: 8 * GB, hard: 4 * GB, emergency: 2 * GB },
  eventLoopLagMs: { soft: 250, hard: 500 },
  workersGlobal: { soft: 10, hard: 12 },
  workersProject: { soft: 4, hard: 6 },
  codexProcesses: { soft: 3, hard: 4 },
  jobs: { soft: 16, hard: 24 },
  queue: { soft: 100, hard: 200 },
  stateBytes: { soft: 20 * MB, hard: 50 * MB },
})

const LEVEL_ORDER = { ok: 0, soft: 1, hard: 2, emergency: 3 }

/**
 * Decide the resource level and the permitted actions.
 * @param {object} sample - sampled metrics; missing values are ignored.
 * @param {object} [thresholds] - thresholds.
 * @returns {{level: string, triggers: object[], actions: object}} decision.
 */
export function evaluateResources(sample, thresholds = DEFAULT_RESOURCE_THRESHOLDS) {
  const triggers = []
  const push = (metric, value, threshold, level) => {
    if (value === undefined || value === null) return
    triggers.push({ metric, value, threshold, level })
  }

  const high = (metric, value, limits) => {
    if (value === undefined || value === null) return
    if (value >= limits.emergency) push(metric, value, limits.emergency, 'emergency')
    else if (value >= limits.hard) push(metric, value, limits.hard, 'hard')
    else if (value >= limits.soft) push(metric, value, limits.soft, 'soft')
  }
  const low = (metric, value, limits) => {
    if (value === undefined || value === null) return
    if (value <= limits.emergency) push(metric, value, limits.emergency, 'emergency')
    else if (value <= limits.hard) push(metric, value, limits.hard, 'hard')
    else if (value <= limits.soft) push(metric, value, limits.soft, 'soft')
  }

  high('rssBytes', sample.rssBytes, thresholds.rssBytes)
  low('freeMemBytes', sample.freeMemBytes, thresholds.freeMemBytes)
  high('eventLoopLagMs', sample.eventLoopLagMs, thresholds.eventLoopLagMs)
  high('workers.global', sample.workersGlobal, thresholds.workersGlobal)
  high('workers.project', sample.workersProject, thresholds.workersProject)
  high('codexProcesses', sample.codexProcesses, thresholds.codexProcesses)
  high('jobs', sample.jobs, thresholds.jobs)
  high('queue', sample.queue, thresholds.queue)
  high('stateBytes', sample.stateBytes, thresholds.stateBytes)

  let level = 'ok'
  for (const trigger of triggers) {
    if (LEVEL_ORDER[trigger.level] > LEVEL_ORDER[level]) level = trigger.level
  }

  return {
    level,
    triggers,
    actions: {
      acceptNewWork: level === 'ok',
      queueNewWork: level === 'soft',
      stopIdleWorkers: level === 'hard' || level === 'emergency',
      persistAndStopScheduler: level === 'emergency',
    },
  }
}
