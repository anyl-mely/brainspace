import { z } from 'zod'
import { AiError } from './ai-error.js'

// In input mode Zod only emits additionalProperties: false for strict objects.
// A stripping schema would silently accept unexpected fields, including nested ones.
function checkStrictObjects(node: unknown): void {
  if (!node || typeof node !== 'object') return
  if (
    'type' in node &&
    node.type === 'object' &&
    (!('additionalProperties' in node) || node.additionalProperties !== false)
  )
    throw new AiError('AI_CONFIGURATION_ERROR')
  for (const child of Object.values(node)) checkStrictObjects(child)
}

export function providerSchema(schema: z.ZodObject) {
  try {
    const json = z.toJSONSchema(schema, { io: 'input' })
    delete json.$schema
    checkStrictObjects(json)
    return json
  } catch {
    throw new AiError('AI_CONFIGURATION_ERROR')
  }
}

export function parseStructured<T extends z.ZodObject>(text: string, schema: T): z.output<T> {
  try {
    return schema.parse(JSON.parse(text))
  } catch {
    // Neither provider output nor field values from a failed refinement may escape.
    throw new AiError('INVALID_STRUCTURED_OUTPUT')
  }
}
