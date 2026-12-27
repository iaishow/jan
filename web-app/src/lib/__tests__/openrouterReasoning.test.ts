import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  loadOpenRouterReasoning,
  openRouterEffortChoices,
  openRouterReasoningParam,
  parseOpenRouterReasoning,
  resetOpenRouterReasoningCache,
} from '../openrouterReasoning'

const rows = [
  { id: 'graded', reasoning: { supported_efforts: ['high', 'medium', 'low', 'none'], mandatory: false } },
  { id: 'must', reasoning: { supported_efforts: ['xhigh', 'high', 'none'], mandatory: true } },
  { id: 'any', reasoning: { supported_efforts: null, mandatory: false } },
  { id: 'toggle', reasoning: { mandatory: false } },
  { id: 'fixed', reasoning: { mandatory: true } },
  { id: 'plain' },
]

describe('parseOpenRouterReasoning', () => {
  const catalog = parseOpenRouterReasoning(rows)

  it('orders a model\'s efforts lowest first', () => {
    expect(openRouterEffortChoices(catalog.get('graded'))).toEqual(['none', 'low', 'medium', 'high'])
  })
  it('drops "none" when reasoning is mandatory', () => {
    expect(openRouterEffortChoices(catalog.get('must'))).toEqual(['high', 'xhigh'])
  })
  it('treats null as every gateway effort', () => {
    expect(openRouterEffortChoices(catalog.get('any'))).toEqual(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
  })
  it('offers on/off for optional reasoning without levels', () => {
    expect(openRouterEffortChoices(catalog.get('toggle'))).toEqual(['on', 'off'])
  })
  it('offers nothing for fixed or non-reasoning models', () => {
    expect(openRouterEffortChoices(catalog.get('fixed'))).toEqual([])
    expect(openRouterEffortChoices(catalog.get('plain'))).toEqual([])
    expect(parseOpenRouterReasoning(undefined).size).toBe(0)
  })
})

describe('openRouterReasoningParam', () => {
  it('maps stored choices to the request object', () => {
    expect(openRouterReasoningParam('high')).toEqual({ effort: 'high' })
    expect(openRouterReasoningParam('none')).toEqual({ effort: 'none' })
    expect(openRouterReasoningParam('on')).toEqual({ enabled: true })
    expect(openRouterReasoningParam('off')).toEqual({ enabled: false })
    expect(openRouterReasoningParam('unlimited')).toBeUndefined()
    expect(openRouterReasoningParam(undefined)).toBeUndefined()
  })
})

describe('loadOpenRouterReasoning', () => {
  beforeEach(() => resetOpenRouterReasoningCache())
  const ok = () => vi.fn(async () => new Response(JSON.stringify({ data: rows }))) as unknown as typeof fetch

  it('fetches the catalog once', async () => {
    const fetchImpl = ok()
    const first = await loadOpenRouterReasoning(fetchImpl, 'https://openrouter.ai/api/v1/')
    await loadOpenRouterReasoning(fetchImpl)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models')
    expect(first.get('toggle')).toEqual({ efforts: undefined, mandatory: false })
  })
  it('retries after a failed load', async () => {
    const failing = vi.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch
    await expect(loadOpenRouterReasoning(failing)).rejects.toThrow()
    const fetchImpl = ok()
    expect((await loadOpenRouterReasoning(fetchImpl)).size).toBe(5)
  })
})
