#!/usr/bin/env node
/**
 * project-workbench CLI.
 *
 * Phase 0 scope: validate a project manifest, print a dry-run registration
 * envelope, and emit an event envelope. The DSH adapter is not wired yet; the
 * CLI intentionally refuses a real registration instead of pretending success.
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { loadManifest, validateManifest, formatValidation, PROTOCOL_VERSION } from '../../protocol/validate.mjs'

const HELP = `project-workbench CLI

Usage:
  workbench validate <manifest>
  workbench register <manifest> [--dry-run]
  workbench event emit --project <id> --event <name> [--task <id>] [--payload <json>]

Commands:
  validate   Validate a workbench.project.yaml/json manifest.
  register   Validate and print the normalized registration envelope (dry run).
  event      Print a protocol event envelope (adapter wiring is Phase 1).
`

function parseArgs(argv) {
  const [command, ...rest] = argv
  const options = { _: [] }
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index]
    if (token === '--dry-run') options.dryRun = true
    else if (token.startsWith('--')) {
      const key = token.slice(2)
      const value = rest[index + 1]
      if (value === undefined || value.startsWith('--')) throw new Error(`missing value for --${key}`)
      options[key] = value
      index += 1
    } else options._.push(token)
  }
  return { command, options }
}

async function readJson(path) {
  return JSON.parse(await readFile(resolve(path), 'utf8'))
}

async function validateCommand(options) {
  const path = options._[0]
  if (!path) throw new Error('validate requires a manifest path')
  const manifest = await loadManifest(path)
  const result = await validateManifest(manifest)
  console.log(formatValidation(result))
  return result.ok ? 0 : 1
}

async function registerCommand(options) {
  const path = options._[0]
  if (!path) throw new Error('register requires a manifest path')
  const manifest = await loadManifest(path)
  const result = await validateManifest(manifest)
  console.log(formatValidation(result))
  if (!result.ok) return 1
  const envelope = {
    protocol: PROTOCOL_VERSION,
    action: 'project.register',
    dryRun: true,
    manifest,
    source: resolve(path),
    at: new Date().toISOString(),
  }
  console.log(JSON.stringify(envelope, null, 2))
  if (!options.dryRun) {
    console.error('DSH adapter is not wired yet; re-run with --dry-run. Phase 1 will register through the DSH bundle.')
    return 2
  }
  return 0
}

async function eventCommand(options) {
  const project = options.project
  const event = options.event
  if (!project || !event) throw new Error('event emit requires --project and --event')
  let payload = {}
  if (options.payload) {
    try {
      payload = JSON.parse(options.payload)
    } catch (error) {
      throw new Error(`--payload is not JSON: ${error.message}`)
    }
  }
  const envelope = {
    protocol: PROTOCOL_VERSION,
    event,
    projectId: project,
    ...(options.task === undefined ? {} : { taskId: options.task }),
    at: new Date().toISOString(),
    payload,
  }
  console.log(JSON.stringify(envelope, null, 2))
  return 0
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2))
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP)
    return 0
  }
  if (command === 'validate') return validateCommand(options)
  if (command === 'register') return registerCommand(options)
  if (command === 'event') return eventCommand(options)
  throw new Error(`unknown command "${command}"\n\n${HELP}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main()
    .then(code => process.exit(code))
    .catch(error => {
      console.error(`workbench: ${error.message}`)
      process.exit(1)
    })
}

export { main, parseArgs, readJson }
