/**
 * OpenRouter's public model catalog (`GET /models`, no key needed), loaded
 * once per app run and shared by everything that reads it, plus the per-model
 * endpoint listing that says which upstream providers serve a model.
 */
const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1'
const trimBase = (baseUrl: string) => baseUrl.replace(/\/+$/, '')

let rowsCache: Promise<unknown[]> | undefined

/** The catalog's raw rows; a failed load is retried on the next call. */
export function loadOpenRouterCatalogRows(
  fetchImpl: typeof fetch,
  baseUrl = DEFAULT_BASE_URL
): Promise<unknown[]> {
  if (!rowsCache) {
    rowsCache = (async () => {
      const response = await fetchImpl(`${trimBase(baseUrl)}/models`)
      if (!response.ok) throw new Error(`OpenRouter models: ${response.status}`)
      const body = (await response.json()) as { data?: unknown }
      return Array.isArray(body?.data) ? (body.data as unknown[]) : []
    })()
    rowsCache.catch(() => {
      rowsCache = undefined
    })
  }
  return rowsCache
}

export type OpenRouterModelInfo = {
  /** USD per million input tokens; `undefined` when the price is not fixed. */
  inputPerMillion?: number
  /** USD per million output tokens; `undefined` when the price is not fixed. */
  outputPerMillion?: number
  contextLength?: number
}

/** The catalog quotes USD per token as a string; routers quote `-1`. */
function perMillion(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) && n >= 0 ? n * 1_000_000 : undefined
}

export function parseOpenRouterModelInfo(
  rows: unknown
): Map<string, OpenRouterModelInfo> {
  const out = new Map<string, OpenRouterModelInfo>()
  if (!Array.isArray(rows)) return out
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as {
      id?: unknown
      context_length?: unknown
      pricing?: { prompt?: unknown; completion?: unknown } | null
    }
    if (typeof row.id !== 'string') continue
    out.set(row.id, {
      inputPerMillion: perMillion(row.pricing?.prompt),
      outputPerMillion: perMillion(row.pricing?.completion),
      contextLength:
        typeof row.context_length === 'number' && row.context_length > 0
          ? row.context_length
          : undefined,
    })
  }
  return out
}

let infoCache: Promise<Map<string, OpenRouterModelInfo>> | undefined

export function loadOpenRouterModelInfo(
  fetchImpl: typeof fetch,
  baseUrl?: string
): Promise<Map<string, OpenRouterModelInfo>> {
  if (!infoCache) {
    infoCache = loadOpenRouterCatalogRows(fetchImpl, baseUrl).then(
      parseOpenRouterModelInfo
    )
    infoCache.catch(() => {
      infoCache = undefined
    })
  }
  return infoCache
}

// Provider stats are one request per model, so they are fetched a few at a time
// rather than all at once.
const MAX_PARALLEL_ENDPOINT_REQUESTS = 4
let running = 0
const waiting: Array<() => void> = []

async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL_ENDPOINT_REQUESTS) {
    await new Promise<void>((resolve) => waiting.push(resolve))
  }
  running++
  try {
    return await task()
  } finally {
    running--
    waiting.shift()?.()
  }
}

export type OpenRouterProviderStats = {
  /** Distinct upstream providers serving the model. */
  count: number
  /** Mean USD per million input tokens, every provider weighted equally. */
  averageInputPerMillion?: number
  /** Mean USD per million output tokens, every provider weighted equally. */
  averageOutputPerMillion?: number
}

type EndpointRow = {
  provider_name?: unknown
  service_tier?: unknown
  pricing?: { prompt?: unknown; completion?: unknown } | null
}

const mean = (values: number[]): number | undefined =>
  values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : undefined

/**
 * Summarizes a model's endpoint listing. One provider can list several
 * endpoints (regions, quantizations), so prices are averaged within each
 * provider first; otherwise whoever lists the most endpoints would dominate.
 * Endpoints with a `service_tier` (flex, priority) are opt-in discounts or
 * surcharges, not what an ordinary request pays, so they are left out unless a
 * provider offers nothing else.
 */
export function summarizeOpenRouterEndpoints(
  endpoints: unknown
): OpenRouterProviderStats {
  const byProvider = new Map<string, EndpointRow[]>()
  if (Array.isArray(endpoints)) {
    endpoints.forEach((raw) => {
      const row = raw as EndpointRow | null
      if (typeof row?.provider_name !== 'string') return
      const rows = byProvider.get(row.provider_name)
      if (rows) rows.push(row)
      else byProvider.set(row.provider_name, [row])
    })
  }
  const average = (key: 'prompt' | 'completion') =>
    mean(
      [...byProvider.values()]
        .map((rows) => {
          const standard = rows.filter((row) => !row.service_tier)
          return mean(
            (standard.length ? standard : rows)
              .map((row) => perMillion(row.pricing?.[key]))
              .filter((price): price is number => price !== undefined)
          )
        })
        .filter((price): price is number => price !== undefined)
    )
  return {
    count: byProvider.size,
    averageInputPerMillion: average('prompt'),
    averageOutputPerMillion: average('completion'),
  }
}

const providerStatsCache = new Map<string, Promise<OpenRouterProviderStats>>()

/** Provider count and average price for `modelId`; one request per model. */
export function loadOpenRouterProviderStats(
  fetchImpl: typeof fetch,
  modelId: string,
  baseUrl = DEFAULT_BASE_URL
): Promise<OpenRouterProviderStats> {
  let pending = providerStatsCache.get(modelId)
  if (!pending) {
    pending = limited(async () => {
      const path = modelId.split('/').map(encodeURIComponent).join('/')
      const response = await fetchImpl(
        `${trimBase(baseUrl)}/models/${path}/endpoints`
      )
      if (!response.ok) {
        throw new Error(`OpenRouter endpoints: ${response.status}`)
      }
      const body = (await response.json()) as {
        data?: { endpoints?: unknown }
      }
      return summarizeOpenRouterEndpoints(body?.data?.endpoints)
    })
    providerStatsCache.set(modelId, pending)
    pending.catch(() => providerStatsCache.delete(modelId))
  }
  return pending
}

/** `1.25` -> `$1.25`, `0.2574` -> `$0.26`, `0.015` -> `$0.015`. */
export function formatOpenRouterPrice(perMillionUsd: number): string {
  if (perMillionUsd === 0) return '$0'
  const digits = perMillionUsd >= 0.1 ? 2 : 4
  return `$${Number(perMillionUsd.toFixed(digits))}`
}

/** `400000` -> `400K`, `1048576` -> `1.05M`. */
export function formatOpenRouterContext(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(2))}M`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`
  return String(tokens)
}

/** Test hook: forget everything cached. */
export function resetOpenRouterCatalogCache(): void {
  rowsCache = undefined
  infoCache = undefined
  providerStatsCache.clear()
}
