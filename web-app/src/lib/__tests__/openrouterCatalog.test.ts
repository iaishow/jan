import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatOpenRouterContext,
  formatOpenRouterPrice,
  loadOpenRouterModelInfo,
  loadOpenRouterProviderStats,
  openRouterModelPageUrl,
  parseOpenRouterModelInfo,
  resetOpenRouterCatalogCache,
  summarizeOpenRouterEndpoints,
} from '../openrouterCatalog'

const rows = [
  { id: 'openai/gpt-5', context_length: 400000, pricing: { prompt: '0.00000125', completion: '0.00001' } },
  { id: 'x/free:free', context_length: 32768, pricing: { prompt: '0', completion: '0' } },
  { id: 'openrouter/auto', context_length: 2000000, pricing: { prompt: '-1', completion: '-1' } },
  { id: 'x/bare' },
]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => resetOpenRouterCatalogCache())

describe('openRouterModelPageUrl', () => {
  it('keeps the author/model path and escapes the rest', () => {
    expect(openRouterModelPageUrl('openai/gpt-5')).toBe('https://openrouter.ai/openai/gpt-5')
    expect(openRouterModelPageUrl('~x/latest:free')).toBe('https://openrouter.ai/~x/latest%3Afree')
    expect(openRouterModelPageUrl('a/b?c#d')).toBe('https://openrouter.ai/a/b%3Fc%23d')
  })
})

describe('parseOpenRouterModelInfo', () => {
  const info = parseOpenRouterModelInfo(rows)
  it('converts per-token prices to per-million', () => {
    expect(info.get('openai/gpt-5')).toEqual({ inputPerMillion: 1.25, outputPerMillion: 10, contextLength: 400000 })
    expect(info.get('x/free:free')?.inputPerMillion).toBe(0)
  })
  it('leaves variable or missing prices undefined', () => {
    expect(info.get('openrouter/auto')).toEqual({ inputPerMillion: undefined, outputPerMillion: undefined, contextLength: 2000000 })
    expect(info.get('x/bare')).toEqual({ inputPerMillion: undefined, outputPerMillion: undefined, contextLength: undefined })
    expect(parseOpenRouterModelInfo(null).size).toBe(0)
  })
})

describe('formatting', () => {
  it('formats prices', () => {
    expect(formatOpenRouterPrice(0)).toBe('$0')
    expect(formatOpenRouterPrice(1.25)).toBe('$1.25')
    expect(formatOpenRouterPrice(10)).toBe('$10')
    expect(formatOpenRouterPrice(0.2574)).toBe('$0.26')
    expect(formatOpenRouterPrice(0.015)).toBe('$0.015')
  })
  it('formats context sizes', () => {
    expect(formatOpenRouterContext(400000)).toBe('400K')
    expect(formatOpenRouterContext(163840)).toBe('164K')
    expect(formatOpenRouterContext(1048576)).toBe('1.05M')
    expect(formatOpenRouterContext(2000000)).toBe('2M')
    expect(formatOpenRouterContext(512)).toBe('512')
  })
})

describe('summarizeOpenRouterEndpoints', () => {
  const endpoint = (provider_name: string, input: number, output: number, service_tier: string | null = null) => ({
    provider_name, service_tier, pricing: { prompt: String(input / 1e6), completion: String(output / 1e6) },
  })

  it('weights providers equally however many endpoints they list', () => {
    const stats = summarizeOpenRouterEndpoints([
      endpoint('A', 1, 2), endpoint('A', 1, 2), endpoint('A', 1, 2), endpoint('B', 3, 6),
    ])
    expect(stats.count).toBe(2)
    expect(stats.averageInputPerMillion).toBeCloseTo(2)
    expect(stats.averageOutputPerMillion).toBeCloseTo(4)
  })
  it('ignores opt-in tiers unless a provider has nothing else', () => {
    const stats = summarizeOpenRouterEndpoints([
      endpoint('A', 2, 4), endpoint('A', 1, 2, 'flex'), endpoint('A', 9, 9, 'priority'), endpoint('B', 4, 8, 'flex'),
    ])
    expect(stats.averageInputPerMillion).toBeCloseTo(3)
    expect(stats.averageOutputPerMillion).toBeCloseTo(6)
  })
  const priced = (...prices: number[]) =>
    summarizeOpenRouterEndpoints(prices.map((price, i) => endpoint(`P${i}`, price, price)))

  it('drops an isolated extreme price on either side', () => {
    const stats = priced(0.1, 1, 1, 1.2, 0.8, 9)
    expect(stats.excluded).toEqual(['P0', 'P5'])
    expect(stats.count).toBe(6)
    expect(stats.averageInputPerMillion).toBeCloseTo(1)
  })
  it('keeps a price tier shared by several providers', () => {
    const stats = priced(0.1, 0.1, 1, 1, 1, 1)
    expect(stats.excluded).toEqual([])
    expect(stats.averageInputPerMillion).toBeCloseTo(0.7)
  })
  it('drops nothing with fewer than four providers', () => {
    expect(priced(0.1, 1, 9).excluded).toEqual([])
  })
  it('has no average without endpoints', () => {
    const none = { count: 0, excluded: [], averageInputPerMillion: undefined, averageOutputPerMillion: undefined }
    expect(summarizeOpenRouterEndpoints([])).toEqual(none)
    expect(summarizeOpenRouterEndpoints(undefined)).toEqual(none)
  })
})

describe('loading', () => {
  it('loads the catalog once', async () => {
    const fetchImpl = vi.fn(async () => json({ data: rows })) as unknown as typeof fetch
    await loadOpenRouterModelInfo(fetchImpl)
    expect((await loadOpenRouterModelInfo(fetchImpl)).size).toBe(4)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('counts distinct providers, once per model', async () => {
    const fetchImpl = vi.fn(async () => json({ data: { endpoints: [
      { provider_name: 'DeepInfra' }, { provider_name: 'DeepInfra' }, { provider_name: 'StreamLake' },
    ] } })) as unknown as typeof fetch
    expect(await loadOpenRouterProviderStats(fetchImpl, 'deepseek/deepseek-chat')).toMatchObject({ count: 2 })
    expect(await loadOpenRouterProviderStats(fetchImpl, 'deepseek/deepseek-chat')).toMatchObject({ count: 2 })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models/deepseek/deepseek-chat/endpoints')
  })

  it('retries a failed provider lookup', async () => {
    const failing = vi.fn(async () => json({}, 404)) as unknown as typeof fetch
    await expect(loadOpenRouterProviderStats(failing, 'a/b')).rejects.toThrow()
    const ok = vi.fn(async () => json({ data: { endpoints: [{ provider_name: 'P' }] } })) as unknown as typeof fetch
    expect(await loadOpenRouterProviderStats(ok, 'a/b')).toMatchObject({ count: 1 })
  })

  it('runs at most four provider lookups at a time', async () => {
    let active = 0
    let peak = 0
    const fetchImpl = vi.fn(async () => {
      peak = Math.max(peak, ++active)
      await new Promise((r) => setTimeout(r, 5))
      active--
      return json({ data: { endpoints: [{ provider_name: 'P' }] } })
    }) as unknown as typeof fetch
    await Promise.all(Array.from({ length: 12 }, (_, i) => loadOpenRouterProviderStats(fetchImpl, `a/m${i}`)))
    expect(fetchImpl).toHaveBeenCalledTimes(12)
    expect(peak).toBe(4)
  })
})
