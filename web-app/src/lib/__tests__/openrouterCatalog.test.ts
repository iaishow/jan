import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  formatOpenRouterContext,
  formatOpenRouterPrice,
  loadOpenRouterModelInfo,
  loadOpenRouterProviderCount,
  parseOpenRouterModelInfo,
  resetOpenRouterCatalogCache,
} from '../openrouterCatalog'

const rows = [
  { id: 'openai/gpt-5', context_length: 400000, pricing: { prompt: '0.00000125', completion: '0.00001' } },
  { id: 'x/free:free', context_length: 32768, pricing: { prompt: '0', completion: '0' } },
  { id: 'openrouter/auto', context_length: 2000000, pricing: { prompt: '-1', completion: '-1' } },
  { id: 'x/bare' },
]
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

beforeEach(() => resetOpenRouterCatalogCache())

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
    expect(await loadOpenRouterProviderCount(fetchImpl, 'deepseek/deepseek-chat')).toBe(2)
    expect(await loadOpenRouterProviderCount(fetchImpl, 'deepseek/deepseek-chat')).toBe(2)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl).toHaveBeenCalledWith('https://openrouter.ai/api/v1/models/deepseek/deepseek-chat/endpoints')
  })

  it('retries a failed provider lookup', async () => {
    const failing = vi.fn(async () => json({}, 404)) as unknown as typeof fetch
    await expect(loadOpenRouterProviderCount(failing, 'a/b')).rejects.toThrow()
    const ok = vi.fn(async () => json({ data: { endpoints: [{ provider_name: 'P' }] } })) as unknown as typeof fetch
    expect(await loadOpenRouterProviderCount(ok, 'a/b')).toBe(1)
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
    await Promise.all(Array.from({ length: 12 }, (_, i) => loadOpenRouterProviderCount(fetchImpl, `a/m${i}`)))
    expect(fetchImpl).toHaveBeenCalledTimes(12)
    expect(peak).toBe(4)
  })
})
