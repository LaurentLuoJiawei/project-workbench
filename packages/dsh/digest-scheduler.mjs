/**
 * Daily digest scheduler.
 *
 * One digest per local calendar day at the configured time. The digest is
 * deterministic and stored in Host memory so the panel can show the latest
 * scheduled digest; a manual /digest command remains available.
 */
import { buildPortfolioDigest } from '../core/digest.mjs'

function partsFor(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  const parts = Object.fromEntries(formatter.formatToParts(date).map(part => [part.type, part.value]))
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    hhmm: `${parts.hour}:${parts.minute}`,
  }
}

export function createDigestScheduler(options) {
  const {
    getService,
    time = '09:30',
    timeZone = 'Asia/Shanghai',
    intervalMs = 60_000,
    clock = () => new Date(),
    historyLimit = 30,
    onError = () => {},
  } = options
  if (!/^\d{2}:\d{2}$/u.test(time)) throw new Error(`invalid digest time: ${time}`)
  let timer = null
  let sentDate = null
  let latest = null
  let history = []
  let lastError = null

  async function tick(force = false) {
    const date = clock()
    const now = date instanceof Date ? date : new Date(date)
    const local = partsFor(now, timeZone)
    if (!force && (local.hhmm < time || sentDate === local.date)) {
      return { created: false, reason: sentDate === local.date ? 'already-sent' : 'not-due', local }
    }
    try {
      const service = await getService()
      const snapshot = service.snapshot()
      const digest = buildPortfolioDigest({
        projects: snapshot.projects,
        cards: snapshot.cards,
        dispatches: snapshot.dispatches,
        now: now.toISOString(),
      })
      latest = digest
      history = [digest, ...history].slice(0, historyLimit)
      sentDate = local.date
      lastError = null
      return { created: true, digest }
    } catch (error) {
      lastError = error
      onError(error)
      return { created: false, reason: 'error', error: error?.message ?? String(error) }
    }
  }

  function start() {
    if (timer) return
    void tick(false)
    timer = setInterval(() => { void tick(false) }, intervalMs)
    timer.unref?.()
  }

  function stop() {
    if (!timer) return
    clearInterval(timer)
    timer = null
  }

  return {
    start,
    stop,
    tick,
    force: () => tick(true),
    getLatest: () => latest,
    list: () => [...history],
    getLastError: () => lastError,
    getSentDate: () => sentDate,
  }
}
