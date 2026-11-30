/**
 * Minimal tool definition helper.
 *
 * Profile plugins cannot import the shipped `@deepseek-ai/dsh-tools` package
 * (a profile plugin resolves its own node_modules), so we build the public
 * ToolDefinition shape directly:
 * { name, description, parameters, output: { schema, render }, execute }.
 */

/**
 * Build a model-facing tool definition.
 * @param {object} input - tool input.
 * @param {string} input.name - tool name.
 * @param {string} input.description - model-facing description.
 * @param {object} [input.parameters] - JSON Schema parameters.
 * @param {(args: any, exec: any) => Promise<unknown>} input.execute - execution body.
 * @param {(args: any, value: any) => Array<object>} [input.render] - optional content renderer.
 * @returns {object} ToolDefinition.
 */
export function defineWorkbenchTool(input) {
  if (!input || typeof input.name !== 'string' || typeof input.execute !== 'function') {
    throw new TypeError('defineWorkbenchTool requires name and execute')
  }
  const render = input.render ?? ((args, value) => [{
    type: 'text',
    text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  }])
  return {
    name: input.name,
    description: input.description ?? input.name,
    parameters: input.parameters ?? { type: 'object', additionalProperties: false, properties: {} },
    output: {
      schema: { type: 'object' },
      render,
    },
    execute: async (args, exec) => input.execute(args, exec),
  }
}
