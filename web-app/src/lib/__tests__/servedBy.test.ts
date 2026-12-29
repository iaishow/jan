import { describe, expect, it, vi } from 'vitest'
import { generateText, readUIMessageStream, streamText, type UIMessage } from 'ai'
import { ModelFactory } from '../model-factory'
import { createStepMetadata } from '../stepMetadata'
import { servedByInStep, servedByOf } from '../servedBy'

const wire = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: wire.fetch }))

const openRouter = {
  provider: 'openrouter',
  api_key: 'k',
  base_url: 'https://openrouter.ai/api/v1',
  models: [],
  settings: [],
  active: true,
} as unknown as ProviderObject

/** A streamed reply, from the wire to the stored message metadata. */
async function reply(
  upstream: string | undefined,
  { provider = openRouter, before = [] as string[] } = {}
) {
  const chunk = (body: object) =>
    `data: ${JSON.stringify({ id: '1', provider: upstream, ...body })}\n\n`
  const respond = async () =>
    new Response(
      chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' } }] }) +
        chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) +
        'data: [DONE]\n\n',
      { headers: { 'content-type': 'text/event-stream' } }
    )
  wire.fetch.mockImplementation(respond)
  vi.stubGlobal('fetch', vi.fn(respond))
  const model = await ModelFactory.createModel('a/b', provider)
  const step = createStepMetadata(undefined, undefined, before)
  const stream = streamText({ model, prompt: 'x' }).toUIMessageStream({
    messageMetadata: ({ part }) => step.onPart(part),
  })
  let last: UIMessage | undefined
  for await (const m of readUIMessageStream({ stream })) last = m
  vi.unstubAllGlobals()
  return servedByOf(last!.metadata)
}

describe('upstream provider of a reply', () => {
  it('is read from the OpenRouter stream', async () => {
    expect(await reply('DeepInfra')).toEqual(['DeepInfra'])
  })

  it('is left out when the stream does not name one', async () => {
    expect(await reply(undefined)).toEqual([])
  })

  it('lists each provider once across the requests of a reply', async () => {
    expect(await reply('Groq', { before: ['DeepInfra'] })).toEqual(['DeepInfra', 'Groq'])
    expect(await reply('Groq', { before: ['Groq'] })).toEqual(['Groq'])
  })

  it('is not read from other providers', async () => {
    const provider = { ...openRouter, provider: 'mine', base_url: 'https://example.com/v1' }
    expect(await reply('DeepInfra', { provider })).toEqual([])
  })

  it('is read from a reply that was not streamed', async () => {
    const respond = async () =>
      new Response(
        JSON.stringify({
          provider: 'Groq',
          choices: [{ index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' }],
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    wire.fetch.mockImplementation(respond)
    vi.stubGlobal('fetch', vi.fn(respond))
    const model = await ModelFactory.createModel('a/b', openRouter)
    const { providerMetadata } = await generateText({ model, prompt: 'x' })
    vi.unstubAllGlobals()
    expect(servedByInStep(providerMetadata)).toBe('Groq')
  })
})
