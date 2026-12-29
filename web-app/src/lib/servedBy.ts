import type { MetadataExtractor } from '@ai-sdk/openai-compatible'

/** Where the extractor leaves the name for `servedByInStep` to find. */
const METADATA_KEY = 'openrouterRouting'

const nameIn = (body: unknown): string | undefined => {
  const name = (body as { provider?: unknown } | null | undefined)?.provider
  return typeof name === 'string' && name !== '' ? name : undefined
}
const asMetadata = (name: string | undefined) =>
  name ? { [METADATA_KEY]: { provider: name } } : undefined

/**
 * Picks out which upstream provider OpenRouter routed a request to: the
 * `provider` field of its responses, which the SDK otherwise drops.
 */
export const servedByExtractor: MetadataExtractor = {
  extractMetadata: async ({ parsedBody }) => asMetadata(nameIn(parsedBody)),
  createStreamExtractor: () => {
    let name: string | undefined
    return {
      processChunk: (chunk) => {
        name = nameIn(chunk) ?? name
      },
      buildMetadata: () => asMetadata(name),
    }
  },
}

/** The upstream provider a finished step's metadata names, if any. */
export function servedByInStep(providerMetadata: unknown): string | undefined {
  return nameIn(
    (providerMetadata as Record<string, unknown> | undefined)?.[METADATA_KEY]
  )
}

/** The upstream providers recorded on a message, in order of first use. */
export function servedByOf(metadata: unknown): string[] {
  const names = (metadata as { servedBy?: unknown } | null | undefined)?.servedBy
  return Array.isArray(names)
    ? names.filter((n): n is string => typeof n === 'string')
    : []
}

/** Both lists as one, each name once. */
export const mergeServedBy = (a: string[], b: string[]): string[] => [
  ...new Set([...a, ...b]),
]
