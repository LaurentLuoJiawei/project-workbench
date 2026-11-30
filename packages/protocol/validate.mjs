/**
 * Manifest loading and validation for the project-workbench adapter contract.
 *
 * The JSON Schema is the wire contract; the semantic checks below cover rules
 * JSON Schema cannot express cleanly (adapter/kind coherence, agent paths,
 * empty acceptance criteria, and missing model roles).
 */
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import Ajv from 'ajv/dist/2020.js'
import { parse as parseYaml } from 'yaml'

export const PROTOCOL_VERSION = 'workbench/v1'
export const SCHEMA_PATH = new URL('./schema/workbench.project.schema.json', import.meta.url)

let validatorPromise

async function getValidator() {
  if (!validatorPromise) {
    validatorPromise = (async () => {
      const schema = JSON.parse(await readFile(SCHEMA_PATH, 'utf8'))
      const ajv = new Ajv({ allErrors: true, strict: true })
      return ajv.compile(schema)
    })()
  }
  return validatorPromise
}

/**
 * Load a manifest from JSON or YAML.
 * @param {string} path - manifest path.
 * @returns {Promise<unknown>} parsed manifest.
 */
export async function loadManifest(path) {
  const filePath = path instanceof URL ? fileURLToPath(path) : path
  const text = await readFile(filePath, 'utf8')
  const ext = extname(filePath).toLowerCase()
  if (ext === '.json') return JSON.parse(text)
  if (ext === '.yaml' || ext === '.yml') return parseYaml(text)
  throw new Error(`unsupported manifest extension "${ext}" (use .json, .yaml, or .yml)`)
}

function schemaErrors(errors) {
  return (errors ?? []).map(error => ({
    path: error.keyword === 'required' && error.params?.missingProperty
      ? `${error.instancePath || ''}/${error.params.missingProperty}`
      : error.instancePath || '/',
    message: error.message ?? 'invalid value',
    keyword: error.keyword,
  }))
}

/**
 * Validate a parsed manifest against the protocol schema and semantic rules.
 * @param {unknown} manifest - parsed manifest.
 * @returns {Promise<{ok: boolean, errors: object[], warnings: object[]}>} validation result.
 */
export async function validateManifest(manifest) {
  const validate = await getValidator()
  const ok = validate(manifest)
  const errors = ok ? [] : schemaErrors(validate.errors)
  const warnings = []

  if (ok) {
    const project = manifest.project
    const repo = project.repo ?? project.cwd
    if (project.kind === 'agent' && !repo) {
      errors.push({
        path: '/project/repo',
        message: 'agent projects require repo or cwd',
        keyword: 'semantic',
      })
    }
    if (project.kind === 'manual' && project.adapter === 'dsh') {
      warnings.push({
        path: '/project/adapter',
        message: 'manual projects do not need the dsh adapter; cards will be moved manually',
        keyword: 'semantic',
      })
    }
    if (project.adapter === 'dsh' && project.kind === 'agent' && !project.models?.planner) {
      warnings.push({
        path: '/project/models/planner',
        message: 'no planner route; workspace default will be used',
        keyword: 'semantic',
      })
    }
    if (!project.acceptance?.length) {
      warnings.push({
        path: '/project/acceptance',
        message: 'no acceptance criteria; supervisor cannot audit completion',
        keyword: 'semantic',
      })
    }
    if (project.visibility === 'muted' && project.kind === 'agent') {
      warnings.push({
        path: '/project/visibility',
        message: 'muted agent projects will not be woken or included in digests',
        keyword: 'semantic',
      })
    }
  }

  return { ok: errors.length === 0, errors, warnings }
}

/**
 * Render a validation result for CLI or skill output.
 * @param {{ok: boolean, errors: object[], warnings: object[]}} result - validation result.
 * @returns {string} human-readable report.
 */
export function formatValidation(result) {
  const lines = []
  if (result.ok) lines.push('VALID')
  else lines.push('INVALID')
  for (const error of result.errors) lines.push(`  error ${error.path}: ${error.message}`)
  for (const warning of result.warnings) lines.push(`  warn  ${warning.path}: ${warning.message}`)
  return lines.join('\n')
}
