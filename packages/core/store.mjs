/**
 * Single-writer JSON state store.
 *
 * One process owns the state file. Writes are serialized, use a temp file +
 * rename, and keep a bounded backup history. A PID lock prevents a second
 * workbench process from writing the same file.
 */
import { mkdir, open as openFile, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { WorkbenchError, invariant } from './errors.mjs'

const STATE_VERSION = 1
const DEFAULT_MAX_BACKUPS = 10

/**
 * Initial empty state.
 * @returns {object} state document.
 */
export function initialState() {
  return {
    protocol: 'workbench/v1',
    version: STATE_VERSION,
    revision: 0,
    projects: {},
    cards: {},
    dispatches: {},
    runs: {},
    digests: [],
    audit: [],
    settings: {},
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validateState(state) {
  invariant(isPlainObject(state), 'workbench/store-corrupt', 'state must be an object')
  invariant(state.version === STATE_VERSION, 'workbench/store-version',
    `unsupported state version: ${state.version}`)
  invariant(isPlainObject(state.projects), 'workbench/store-corrupt', 'state.projects must be an object')
  invariant(isPlainObject(state.cards), 'workbench/store-corrupt', 'state.cards must be an object')
  invariant(isPlainObject(state.dispatches), 'workbench/store-corrupt', 'state.dispatches must be an object')
  invariant(Array.isArray(state.audit), 'workbench/store-corrupt', 'state.audit must be an array')
  invariant(Array.isArray(state.digests), 'workbench/store-corrupt', 'state.digests must be an array')
  invariant(Number.isSafeInteger(state.revision) && state.revision >= 0,
    'workbench/store-corrupt', 'state.revision must be a non-negative safe integer')
}

async function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error?.code !== 'ESRCH'
  }
}

export class JsonStore {
  #filePath
  #backupDir
  #lockPath
  #lockHeld = false
  #useLock
  #maxBackups
  #clock
  #state = null
  #queue = Promise.resolve()

  /**
   * Open a store. Use {@link JsonStore.open} to ensure the lock and baseline read complete.
   * @param {object} options - store options.
   */
  constructor(options) {
    invariant(isPlainObject(options) && typeof options.filePath === 'string',
      'workbench/invalid-store', 'filePath is required')
    this.#filePath = resolve(options.filePath)
    this.#backupDir = join(dirname(this.#filePath), 'backups')
    this.#lockPath = `${this.#filePath}.lock`
    this.#useLock = options.lock !== false
    this.#maxBackups = Number.isSafeInteger(options.maxBackups) && options.maxBackups > 0
      ? options.maxBackups
      : DEFAULT_MAX_BACKUPS
    this.#clock = options.clock ?? (() => new Date().toISOString())
  }

  /**
   * Open a store, acquire the writer lock, and read the current state.
   * @param {object} options - store options.
   * @returns {Promise<JsonStore>} open store.
   */
  static async open(options) {
    const store = new JsonStore(options)
    await store.#open()
    return store
  }

  get filePath() {
    return this.#filePath
  }

  get backupDir() {
    return this.#backupDir
  }

  get clock() {
    return this.#clock
  }

  async #open() {
    await mkdir(dirname(this.#filePath), { recursive: true })
    await mkdir(this.#backupDir, { recursive: true })
    await this.#acquireLock()
    this.#state = await this.#readState()
  }

  async #acquireLock() {
    if (!this.#useLock) return
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const handle = await openFile(this.#lockPath, 'wx', 0o600)
        await handle.writeFile(`${process.pid}\n${this.#clock()}\n`, 'utf8')
        await handle.close()
        this.#lockHeld = true
        return
      } catch (error) {
        if (error?.code !== 'EEXIST') throw error
        const contents = await readFile(this.#lockPath, 'utf8').catch(() => '')
        const pid = Number.parseInt(contents.split('\n', 1)[0], 10)
        if (await isPidAlive(pid)) {
          throw new WorkbenchError('workbench/store-locked', 'another workbench process owns the state file', {
            filePath: this.#filePath,
            pid,
          })
        }
        await unlink(this.#lockPath).catch(() => {})
      }
    }
    throw new WorkbenchError('workbench/store-locked', 'could not acquire the state lock', {
      filePath: this.#filePath,
    })
  }

  async #readState() {
    try {
      const text = await readFile(this.#filePath, 'utf8')
      const state = JSON.parse(text)
      validateState(state)
      return state
    } catch (error) {
      if (error?.code === 'ENOENT') return initialState()
      const backup = await this.#readLatestBackup()
      if (backup) return backup
      throw new WorkbenchError('workbench/store-corrupt', 'state file is unreadable and no backup is available', {
        filePath: this.#filePath,
        cause: error instanceof Error ? error.message : String(error),
      })
    }
  }

  async #readLatestBackup() {
    let names
    try {
      names = await readdir(this.#backupDir)
    } catch {
      return null
    }
    const candidates = names.filter(name => /^state-\d+\.json$/.test(name)).sort()
    for (const name of candidates.reverse()) {
      try {
        const text = await readFile(join(this.#backupDir, name), 'utf8')
        const state = JSON.parse(text)
        validateState(state)
        return state
      } catch {
        // Try the next older backup.
      }
    }
    return null
  }

  /**
   * Apply one serialized mutation. The mutator receives a cloned draft and may
   * return the next state; if it returns undefined, the mutated draft is used.
   * @param {(draft: object) => object | void | Promise<object | void>} mutator - mutation.
   * @returns {Promise<object>} committed state snapshot.
   */
  update(mutator) {
    invariant(typeof mutator === 'function', 'workbench/invalid-mutation', 'mutator must be a function')
    const run = this.#queue.then(() => this.#commit(mutator))
    this.#queue = run.then(() => undefined, () => undefined)
    return run
  }

  async #commit(mutator) {
    if (!this.#state) throw new WorkbenchError('workbench/store-closed', 'store is not open')
    const draft = structuredClone(this.#state)
    const result = await mutator(draft)
    const next = result === undefined ? draft : result
    validateState(next)
    if (next.protocol !== 'workbench/v1') {
      throw new WorkbenchError('workbench/store-corrupt', 'state protocol must be workbench/v1')
    }
    next.version = STATE_VERSION
    next.revision = this.#state.revision + 1
    await this.#backup(this.#state)
    await this.#write(next)
    this.#state = next
    return structuredClone(next)
  }

  async #backup(previous) {
    if (!previous || previous.revision === 0) return
    // Serialize the in-memory previous revision instead of copying the on-disk
    // file: after a corruption recovery the disk still holds the corrupt bytes.
    const name = `state-${String(previous.revision).padStart(6, '0')}.json`
    await writeFile(join(this.#backupDir, name), `${JSON.stringify(previous, null, 2)}\n`).catch(() => {})
    await this.#pruneBackups()
  }

  async #pruneBackups() {
    const names = await readdir(this.#backupDir).catch(() => [])
    const backups = names.filter(name => /^state-\d+\.json$/.test(name)).sort()
    while (backups.length > this.#maxBackups) {
      const oldest = backups.shift()
      await unlink(join(this.#backupDir, oldest)).catch(() => {})
    }
  }

  async #write(next) {
    const temporary = `${this.#filePath}.tmp-${process.pid}-${Date.now()}`
    const text = `${JSON.stringify(next, null, 2)}\n`
    try {
      await writeFile(temporary, text, { encoding: 'utf8', mode: 0o600 })
      await rename(temporary, this.#filePath)
    } catch (error) {
      await unlink(temporary).catch(() => {})
      throw error
    }
  }

  /**
   * Read a detached copy of the current state.
   * @returns {object} state snapshot.
   */
  snapshot() {
    if (!this.#state) throw new WorkbenchError('workbench/store-closed', 'store is not open')
    return structuredClone(this.#state)
  }

  /**
   * Wait for all queued mutations to settle.
   * @returns {Promise<void>} completion.
   */
  async flush() {
    await this.#queue
  }

  /**
   * Flush and release the writer lock.
   * @returns {Promise<void>} completion.
   */
  async close() {
    await this.flush()
    if (this.#lockHeld) {
      const contents = await readFile(this.#lockPath, 'utf8').catch(() => '')
      const pid = Number.parseInt(contents.split('\n', 1)[0], 10)
      if (pid === process.pid) await unlink(this.#lockPath).catch(() => {})
      this.#lockHeld = false
    }
    this.#state = null
  }
}
