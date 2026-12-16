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
  let stage = 'JSON'
  try {
    const value: unknown = JSON.parse(text)
    stage = 'ZOD'
    return schema.parse(value)
  } catch (error) {
    // Zod errors can contain untrusted paths, input, enum values and messages.
    // Never serialize an issue or pass its contents through to the logger.
    const issue = error instanceof z.ZodError ? error.issues[0] : undefined
    const code = [
      'invalid_type',
      'invalid_value',
      'too_big',
      'too_small',
      'unrecognized_keys',
      'custom',
    ].find((name) => name === issue?.code)
    const check =
      issue?.code === 'custom'
        ? ['ANSWER', 'CITATIONS', 'SOURCE', 'QUOTE'].find((name) => name === issue.params?.check)
        : undefined
    console.warn(
      JSON.stringify({
        event: 'ai_response_rejected',
        operation: 'GENERATE_STRUCTURED',
        stage,
        code,
        check,
      }),
    )
    throw new AiError('INVALID_STRUCTURED_OUTPUT')
  }
}
