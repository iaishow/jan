import type { LanguageModelUsage } from 'ai'
import type { ExtensionAuthorMetadata } from '@/lib/extensions/authorship'
import { addCost } from '@/lib/messageCost'
import { mergeServedBy, servedByInStep } from '@/lib/servedBy'

/** The speed block the transcript's token-speed popover reads. */
export type TokenSpeedMeta = {
  tokenSpeed: number
  promptSpeed?: number
  tokenCount: number
  durationMs: number
}

/** What is known about a reply before any of it arrives. */
export type MessageStamp = Partial<ExtensionAuthorMetadata> & {
  /** The model that wrote the reply, so versions regenerated with different
   * models can be told apart. */
  modelId?: string
}

/** The model a message's metadata names as its writer, if any. */
export function modelIdOf(metadata: unknown): string | undefined {
  const id = (metadata as { modelId?: unknown } | null | undefined)?.modelId
  return typeof id === 'string' && id !== '' ? id : undefined
}

/** What a finished step leaves on its message, as `MessageItem` reads it. */
export type StepMetadata = MessageStamp & {
  finishReason?: string
  usage: {
    inputTokens?: number
    outputTokens: number
    totalTokens: number
  }
  tokenSpeed: TokenSpeedMeta
  /** US dollars charged for the message so far, when the provider says. */
  cost?: number
  /** Upstream providers OpenRouter routed the message's requests to. */
  servedBy?: string[]
}

type StreamPart = {
  type: string
  providerMetadata?: unknown
  usage?: unknown
  totalUsage?: unknown
  finishReason?: unknown
}

const round2 = (n: number) => Math.round(n * 100) / 100

/**
 * Shared chat/subagent finish metadata. Prefer engine timings; otherwise measure
 * from the first content part to exclude prompt processing.
 *
 * `stamp` is merged onto the message from its `start` part on, so the message
 * carries it before any content renders (an extension provider's reply is
 * rendered without remote images; see `extensions/authorship.ts`), and again
 * at the finish, which is what gets persisted.
 *
 * `billing` is passed for providers whose `usage.cost` is in dollars; `soFar`
 * is what earlier requests of the same message were charged. `servedBefore`
 * names the upstream providers those requests went to.
 */
export function createStepMetadata(
  stamp?: MessageStamp,
  billing?: { soFar?: number },
  servedBefore: string[] = []
) {
  let cost = billing?.soFar
  let servedBy = servedBefore
  let startedAt: number | undefined
  let tokensPerSecond = 0
  let promptPerSecond = 0

  return {
    /** Feed the parts the AI SDK hands `messageMetadata`; returns the stamp
     * on the start part, the metadata once the step finishes, and `undefined`
     * for every other part. */
    onPart(
      part: StreamPart
    ): StepMetadata | MessageStamp | undefined {
      if (part.type === 'start') return stamp
      const startsContent =
        part.type === 'text-start' || part.type === 'reasoning-start'
      if (startedAt === undefined && startsContent) startedAt = Date.now()

      if (part.type === 'finish-step') {
        const charged = (
          part.usage as { raw?: { cost?: unknown } } | undefined
        )?.raw?.cost
        if (billing && typeof charged === 'number') {
          cost = addCost(cost, charged)
        }
        const upstream = servedByInStep(part.providerMetadata)
        if (upstream) servedBy = mergeServedBy(servedBy, [upstream])
        const timings = (
          part.providerMetadata as
            | { providerMetadata?: Record<string, unknown> }
            | undefined
        )?.providerMetadata
        tokensPerSecond = (timings?.tokensPerSecond as number) || 0
        promptPerSecond = (timings?.promptPerSecond as number) || 0
        return undefined
      }

      if (part.type !== 'finish') return undefined

      const usage = part.totalUsage as LanguageModelUsage | undefined
      const durationMs = startedAt ? Date.now() - startedAt : 0
      const outputTokens = usage?.outputTokens ?? 0
      const inputTokens = usage?.inputTokens

      let tokenSpeed = 0
      if (durationMs > 0 && outputTokens > 0) {
        tokenSpeed =
          tokensPerSecond > 0
            ? tokensPerSecond
            : outputTokens / (durationMs / 1000)
      }

      return {
        ...stamp,
        finishReason: part.finishReason as string | undefined,
        usage: {
          inputTokens,
          outputTokens,
          totalTokens: usage?.totalTokens ?? (inputTokens ?? 0) + outputTokens,
        },
        tokenSpeed: {
          tokenSpeed: round2(tokenSpeed),
          promptSpeed: promptPerSecond ? round2(promptPerSecond) : undefined,
          tokenCount: outputTokens,
          durationMs,
        },
        ...(cost !== undefined ? { cost } : {}),
        ...(servedBy.length ? { servedBy } : {}),
      }
    },
  }
}
