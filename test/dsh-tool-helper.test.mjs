import assert from 'node:assert/strict'
import test from 'node:test'
import { defineWorkbenchTool } from '../packages/dsh/tool-helper.mjs'

test('defineWorkbenchTool builds the public ToolDefinition shape', async () => {
  const tool = defineWorkbenchTool({
    name: 'demo',
    description: 'A demo tool',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    execute: async args => ({ ok: true, args }),
  })
  assert.equal(tool.name, 'demo')
  assert.equal(tool.description, 'A demo tool')
  assert.equal(tool.parameters.type, 'object')
  assert.equal(tool.output.schema.type, 'object')
  assert.equal(typeof tool.output.render, 'function')
  assert.equal(typeof tool.execute, 'function')
  assert.deepEqual(await tool.execute({ a: 1 }), { ok: true, args: { a: 1 } })
  const rendered = tool.output.render({}, { ok: true })
  assert.equal(rendered[0].type, 'text')
  assert.match(rendered[0].text, /"ok": true/)
})
