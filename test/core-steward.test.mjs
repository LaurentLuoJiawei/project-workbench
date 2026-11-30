import assert from 'node:assert/strict'
import test from 'node:test'
import { parseStewardCommand, stewardHelpText } from '../packages/core/steward.mjs'

test('parses slash commands and Chinese aliases', () => {
  assert.equal(parseStewardCommand('/status').command, 'status')
  assert.equal(parseStewardCommand('状态').command, 'status')
  assert.equal(parseStewardCommand('/日报').command, 'digest')
  assert.equal(parseStewardCommand('派单 2').command, 'dispatch')
  assert.equal(parseStewardCommand('派单 2').argText, '2')
  assert.equal(parseStewardCommand('/reject 1 证据不足').command, 'reject')
  assert.equal(parseStewardCommand('/reject 1 证据不足').argText, '1 证据不足')
  assert.equal(parseStewardCommand('   ').kind, 'empty')
  assert.equal(parseStewardCommand('随便聊聊').command, null)
  assert.match(stewardHelpText(), /派单/)
})
