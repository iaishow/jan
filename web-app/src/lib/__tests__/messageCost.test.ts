import { describe, expect, it } from 'vitest'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { readUIMessageStream, streamText, type UIMessage } from 'ai'
import { costOf, costSoFar, formatCost, reportsUsdCost } from '../messageCost'
import { createStepMetadata } from '../stepMetadata'

/** Runs a reply through the real SDK, from OpenRouter's wire format to the
 * message metadata that is stored and rendered. */
async function reply(
  cost: number | undefined,
  billing?: { soFar?: number },
  message?: UIMessage
) {
  const chunk = (body: object) => `data: ${JSON.stringify({ id: '1', ...body })}\n\n`
  const sse =
    chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' } }] }) +
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
    chunk({
      choices: [],
      usage: { prompt_tokens: 194, completion_tokens: 2, total_tokens: 196, cost },
    }) +
    'data: [DONE]\n\n'
  const provider = createOpenAICompatible({
    name: 'openrouter',
    baseURL: 'https://openrouter.ai/api/v1',
    includeUsage: true,
    fetch: async () =>
      new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
  })
  const step = createStepMetadata(undefined, billing)
  const stream = streamText({ model: provider('a/b'), prompt: 'x' }).toUIMessageStream({
    messageMetadata: ({ part }) => step.onPart(part),
  })
  let last: UIMessage | undefined
  for await (const m of readUIMessageStream({ stream, message })) last = m
  return last!
}

describe('reply cost', () => {
  it('records what the provider charged', async () => {
    expect(costOf((await reply(0.00123, {})).metadata)).toBe(0.00123)
  })

  it('adds a follow-up request to the reply it extends', async () => {
    const first = await reply(0.25, {})
    const second = await reply(0.5, { soFar: costSoFar([first]) }, first)
    expect(costOf(second.metadata)).toBe(0.75)
  })

  it('records nothing without a cost, or for a provider not known to use dollars', async () => {
    expect(costOf((await reply(undefined, {})).metadata)).toBeUndefined()
    expect(costOf((await reply(0.5)).metadata)).toBeUndefined()
  })

  it('starts a new reply from nothing', () => {
    const user = { id: 'u', role: 'user', parts: [], metadata: { cost: 1 } } as UIMessage
    expect(costSoFar([user])).toBeUndefined()
    expect(costSoFar([])).toBeUndefined()
  })
})

it('recognises OpenRouter by name or address', () => {
  expect(reportsUsdCost({ provider: 'openrouter' })).toBe(true)
  expect(reportsUsdCost({ provider: 'mine', base_url: 'https://openrouter.ai/api/v1' })).toBe(true)
  expect(reportsUsdCost({ provider: 'mine', base_url: 'https://notopenrouter.ai/v1' })).toBe(false)
  expect(reportsUsdCost({ provider: 'openai' })).toBe(false)
})

it('keeps small amounts legible', () => {
  expect(formatCost(0)).toBe('$0')
  expect(formatCost(0.0000012345)).toBe('$0.00000123')
  expect(formatCost(0.04567)).toBe('$0.0457')
  expect(formatCost(1.5)).toBe('$1.50')
})
