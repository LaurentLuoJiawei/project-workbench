/**
 * Host resource sampling + decision. Node/OS facts are collected here; the
 * thresholds and action policy live in core/resource.mjs.
 */
import { execFileSync } from 'node:child_process'
import { stat } from 'node:fs/promises'
import os from 'node:os'
import { monitorEventLoopDelay } from 'node:perf_hooks'
import { DEFAULT_RESOURCE_THRESHOLDS, evaluateResources } from '../core/resource.mjs'

/**
 * Parse macOS `vm_stat` into reclaimable memory (free + inactive + speculative
 * + purgeable). `os.freemem()` on macOS reports only truly free pages and drops
 * to tens of MB during normal cache-heavy use; using it directly creates false
 * emergency pressure.
 * @param {string} output - vm_stat output.
 * @returns {number|null} available bytes, or null when the format is unknown.
 */
export function parseVmStatAvailableBytes(output) {
  const pageSize = Number(output.match(/page size of (\d+) bytes/u)?.[1])
  if (!Number.isSafeInteger(pageSize) || pageSize <= 0) return null
  const pages = label => {
    const match = output.match(new RegExp(`Pages ${label}:\\s+(\\d+)`, 'u'))
    return match ? Number(match[1]) : 0
  }
  const total = pages('free') + pages('inactive') + pages('speculative') + pages('purgeable')
  return total * pageSize
}

function availableMemoryBytes() {
  if (process.platform !== 'darwin') return os.freemem()
  try {
    const parsed = parseVmStatAvailableBytes(execFileSync('vm_stat', { encoding: 'utf8' }))
    if (parsed !== null) return parsed
  } catch {}
  return os.freemem()
}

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
      freeMemBytes: availableMemoryBytes(),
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
