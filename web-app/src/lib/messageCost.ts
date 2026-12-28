import type { UIMessage } from 'ai'
import { OPENROUTER_PROVIDER } from '@/lib/openrouterReasoning'

/**
 * Whether the provider's `usage.cost` is what the request was charged, in US
 * dollars. OpenRouter documents that; elsewhere the field may be absent or in
 * another currency. A custom provider pointed at OpenRouter counts too.
 */
export function reportsUsdCost(provider: {
  provider: string
  base_url?: string
}): boolean {
  if (provider.provider === OPENROUTER_PROVIDER) return true
  try {
    const { hostname } = new URL(provider.base_url ?? '')
    return hostname === 'openrouter.ai' || hostname.endsWith('.openrouter.ai')
  } catch {
    return false
  }
}

/** The dollars recorded on a message, or `undefined` when none were. */
export function costOf(metadata: unknown): number | undefined {
  const cost = (metadata as { cost?: unknown } | null | undefined)?.cost
  return typeof cost === 'number' && Number.isFinite(cost) && cost >= 0
    ? cost
    : undefined
}

/** Adds costs, staying `undefined` while none is known. */
export function addCost(a?: number, b?: number): number | undefined {
  return a === undefined ? b : a + (b ?? 0)
}

/**
 * What the reply about to be extended has already cost. After a tool call the
 * SDK sends a new request that continues the same assistant message, and each
 * request is charged separately.
 */
export function costSoFar(messages: UIMessage[]): number | undefined {
  const last = messages.at(-1)
  return last?.role === 'assistant' ? costOf(last.metadata) : undefined
}

/** `0.000123` -> `$0.000123`, `0.04567` -> `$0.0457`, `1.5` -> `$1.50`. */
export function formatCost(usd: number): string {
  if (usd === 0) return '$0'
  if (usd >= 1) return `$${usd.toFixed(2)}`
  return `$${usd.toLocaleString('en-US', { maximumSignificantDigits: 3 })}`
}
