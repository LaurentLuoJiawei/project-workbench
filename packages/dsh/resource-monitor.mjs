/**
 * Host resource sampling + decision. Node/OS facts are collected here; the
 * thresholds and action policy live in core/resource.mjs.
 */
import { stat } from 'node:fs/promises'
import os from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { DEFAULT_RESOURCE_THRESHOLDS, evaluateResources } from '../core/resource.mjs'

export function createResourceMonitor(options) {
  const {
    ctx,
    statePath,
    intervalMs = 10_000,
    thresholds = DEFAULT_RESOURCE_THRESHOLDS,
    clock = () => new Date().toISOString(),
  } = options
  const histogram = monitorEventLoopDelay({ resolution: 20 })
  histogram.enable()
  let timer = null
  let last = {
    at: null,
    sample: null,
    decision: evaluateResources({}, thresholds),
  }

  function agentCounts() {
    try {
      const agents = ctx.agents?.list?.() ?? []
      return agents.filter(agent => agent?.session?.header?.origin === 'subagent').length
    } catch {
      return 0
    }
  }

  async function sample() {
    const memory = process.memoryUsage()
    const lagMs = Math.max(0, histogram.mean / 1e6)
    histogram.reset()
    let stateBytes = 0
    if (statePath) {
      try { stateBytes = (await stat(statePath)).size } catch { stateBytes = 0 }
    }
    const sample = {
      rssBytes: memory.rss,
      freeMemBytes: os.freemem(),
      eventLoopLagMs: lagMs,
      workersGlobal: agentCounts(),
      workersProject: 0,
      codexProcesses: 0,
      jobs: 0,
      queue: 0,
      stateBytes,
    }
    last = { at: clock(), sample, decision: evaluateResources(sample, thresholds) }
    return last
  }

  function start() {
    if (timer) return
    void sample().catch(() => {})
    timer = setInterval(() => { void sample().catch(() => {}) }, intervalMs)
    timer.unref?.()
  }

  function stop() {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    histogram.disable()
  }

  return {
    start,
    stop,
    sample,
    getLast: () => last,
  }
}
