/**
 * Stable errors for the workbench core.
 *
 * Codes are part of the local protocol. Callers branch on `code`, never on the
 * human-readable message.
 */
export class WorkbenchError extends Error {
  /**
   * @param {string} code - stable error code.
   * @param {string} message - human-readable message.
   * @param {object} [details] - structured details.
   */
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'WorkbenchError'
    this.code = code
    this.details = details
  }
}

/**
 * Throw when a condition is false.
 * @param {unknown} condition - condition to assert.
 * @param {string} code - error code.
 * @param {string} message - error message.
 * @param {object} [details] - structured details.
 */
export function invariant(condition, code, message, details = {}) {
  if (!condition) throw new WorkbenchError(code, message, details)
}

/**
 * Serialize an error for RPC/tool results.
 * @param {unknown} error - thrown value.
 * @returns {{code: string, message: string, details: object}} stable failure envelope.
 */
export function toFailure(error) {
  if (error instanceof WorkbenchError) {
    return { code: error.code, message: error.message, details: error.details }
  }
  return {
    code: 'workbench/internal',
    message: error instanceof Error ? error.message : String(error),
    details: {},
  }
}
