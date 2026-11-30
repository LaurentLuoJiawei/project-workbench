/**
 * Lazy Host service lifecycle for the DSH adapter.
 *
 * The state file lives under $DSH_HOME/integrations/project-workbench/.
 * Initialization is lazy so a broken state file does not prevent the plugin
 * from loading or the panel from reporting the failure.
 */
import { homedir } from 'node:os'
import { join } from 'node:path'

// Cache-busted dynamic import: during local plugin development a DSH Host
// restart is normally required for a fresh ESM generation. The query lets a
// plugin reload pick up the current core implementation without restarting the
// whole app. Bump this string when core/service.mjs changes.
const CORE_MODULE_URL = new URL('../core/service.mjs?workbench=2026-12-01T15', import.meta.url).href

/**
 * Default state path.
 * @param {Record<string, string|undefined>} [env] - environment.
 * @returns {string} absolute-ish state path.
 */
export function defaultStatePath(env = process.env) {
  const home = env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'integrations', 'project-workbench', 'state.json')
}

/**
 * Create a lazy workbench host.
 * @param {{statePath?: string, env?: Record<string,string|undefined>, clock?: () => string, idFactory?: (prefix: string) => string, serviceFactory?: Function}} [options] - host options.
 * @returns {{statePath: string, getService: () => Promise<WorkbenchService>, close: () => Promise<void>}} host facade.
 */
export function createWorkbenchHost(options = {}) {
  const statePath = options.statePath ?? defaultStatePath(options.env)
  let promise = null
  let service = null
  let closed = false

  async function create() {
    if (options.serviceFactory) {
      return options.serviceFactory({
        statePath,
        clock: options.clock,
        idFactory: options.idFactory,
      })
    }
    const { WorkbenchService } = await import(CORE_MODULE_URL)
    return WorkbenchService.open({
      filePath: statePath,
      clock: options.clock,
      idFactory: options.idFactory,
    })
  }

  async function getService() {
    if (closed) throw new Error('workbench host is closed')
    if (!promise) {
      promise = create()
        .then(value => {
          service = value
          return value
        })
        .catch(error => {
          promise = null
          service = null
          throw error
        })
    }
    return promise
  }

  async function close() {
    closed = true
    const pending = promise
    promise = null
    if (pending) await pending.catch(() => {})
    if (service) await service.close().catch(() => {})
    service = null
  }

  return {
    statePath,
    getService,
    close,
  }
}
