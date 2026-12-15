export interface ProviderMetadata {
  readonly provider: string
  readonly generationModel: string
  readonly embeddingModel: string
  readonly dimension: number
  readonly formatVersion: string
}

export interface GenerationInput {
  prompt: string
  context: string[]
  maxOutputTokens: number
  jsonSchema?: Record<string, unknown>
}

// Adapters only supply a value for complete responses. Usage may survive a truncated response.
export interface ProviderResponse<T> {
  value: T | undefined
  tokenCount?: number
  outputTokens?: number
  modelVersion?: string
}

// Prepare locally first. The only transport call must go through dispatch.
export type Dispatch = <T>(send: () => Promise<T>) => Promise<T>

export interface AiProvider {
  readonly metadata: ProviderMetadata
  generate(
    input: GenerationInput,
    signal: AbortSignal,
    dispatch: Dispatch,
  ): Promise<ProviderResponse<string>>
  embed(
    inputs: string[],
    signal: AbortSignal,
    dispatch: Dispatch,
  ): Promise<ProviderResponse<number[][]>>
}
