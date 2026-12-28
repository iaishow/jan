import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetOpenRouterCatalogCache } from '@/lib/openrouterCatalog'
import { OpenRouterModelMeta } from '../OpenRouterModelMeta'

const h = vi.hoisted(() => {
  const fetch = vi.fn()
  return { fetch, hub: { providers: () => ({ fetch: () => fetch }) } }
})
vi.mock('@/hooks/useServiceHub', () => ({ useServiceHub: () => h.hub }))
vi.mock('@/i18n/react-i18next-compat', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) =>
      `${key.split('.').pop()}${o ? `(${Object.values(o).join(',')})` : ''}`,
  }),
}))

let notify: Array<(visible: boolean) => void> = []
const lookups = () => h.fetch.mock.calls.filter(([url]) => url.endsWith('/endpoints'))
const flush = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

beforeEach(() => {
  vi.useFakeTimers()
  resetOpenRouterCatalogCache()
  notify = []
  vi.stubGlobal('IntersectionObserver', class {
    constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
      notify.push((isIntersecting) => cb([{ isIntersecting }]))
    }
    observe() {}
    disconnect() {}
  })
  h.fetch.mockReset().mockImplementation(async (url: string) =>
    new Response(JSON.stringify(url.endsWith('/endpoints')
      ? { data: { endpoints: [
          { provider_name: 'A', pricing: { prompt: '0.000001', completion: '0.000002' } },
          { provider_name: 'B', pricing: { prompt: '0.000003', completion: '0.000006' } },
        ] } }
      : { data: [{ id: 'a/b', context_length: 1000, pricing: { prompt: '0.000001', completion: '0.000002' } }] }))
  )
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('OpenRouterModelMeta', () => {
  it('looks providers up only once the row stays visible', async () => {
    render(<OpenRouterModelMeta modelId="a/b" />)
    await flush()
    expect(screen.getByText('input($1) · output($2) · context(1K)')).toBeInTheDocument()
    await flush(1000)
    expect(lookups()).toHaveLength(0)

    act(() => notify[0](true))
    await flush(300)
    expect(lookups()).toHaveLength(1)
    expect(screen.getByText('input($1) · output($2) · context(1K) · providers(2) · average($2,$4)')).toBeInTheDocument()
  })

  it('names the providers left out of the average', async () => {
    const catalog = h.fetch.getMockImplementation()!
    h.fetch.mockImplementation(async (url: string) => url.endsWith('/endpoints')
      ? new Response(JSON.stringify({ data: { endpoints: ['1', '1', '1', '50'].map((price, i) => ({
          provider_name: `P${i}`, pricing: { prompt: `${price}e-6`, completion: `${price}e-6` },
        })) } }))
      : catalog(url))
    render(<OpenRouterModelMeta modelId="a/b" />)
    await flush()
    act(() => notify[0](true))
    await flush(300)
    expect(screen.getByTitle('excluded(P3)')).toHaveTextContent('providers(4) · average($1,$1)')
  })

  it('skips rows that are only scrolled past', async () => {
    render(<OpenRouterModelMeta modelId="a/b" />)
    await flush()
    act(() => notify[0](true))
    await flush(100)
    act(() => notify[0](false))
    await flush(1000)
    expect(lookups()).toHaveLength(0)
  })

  it('flags a model the catalog does not list', async () => {
    render(<OpenRouterModelMeta modelId="gone/model" />)
    await flush()
    expect(screen.getByText('notInCatalog')).toBeInTheDocument()
    expect(notify).toHaveLength(0)
  })
})
