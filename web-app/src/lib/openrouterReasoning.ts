/**
 * Reasoning-effort metadata from OpenRouter's public model catalog.
 *
 * Each row of `GET /models` may carry a `reasoning` object describing what the
 * model accepts: `supported_efforts` (an array in descending order, or `null`
 * for "every gateway effort"; absent when the model has no effort levels) and
 * `mandatory` (reasoning cannot be turned off). Models that do not reason have
 * no `reasoning` object at all.
 */
export type OpenRouterReasoning = {
  /** Lowest effort first; `undefined` when the model has no effort levels. */
  efforts?: string[]
  mandatory: boolean
}

export const OPENROUTER_PROVIDER = 'openrouter'
export const OPENROUTER_EFFORT_SETTING_KEY = 'reasoning_effort'

/** Every effort the gateway understands, lowest first. */
const GATEWAY_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export function parseOpenRouterReasoning(
  rows: unknown
): Map<string, OpenRouterReasoning> {
  const out = new Map<string, OpenRouterReasoning>()
  if (!Array.isArray(rows)) return out
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue
    const row = raw as { id?: unknown; reasoning?: unknown }
    if (typeof row.id !== 'string') continue
    if (!row.reasoning || typeof row.reasoning !== 'object') continue
    const meta = row.reasoning as {
      supported_efforts?: unknown
      mandatory?: unknown
    }
    const mandatory = meta.mandatory === true
    let efforts: string[] | undefined
    if (meta.supported_efforts === null) efforts = GATEWAY_EFFORTS
    else if (Array.isArray(meta.supported_efforts)) {
      const supported = meta.supported_efforts
      efforts = GATEWAY_EFFORTS.filter((e) => supported.includes(e))
    }
    // A model that must reason rejects `none`.
    if (efforts && mandatory) efforts = efforts.filter((e) => e !== 'none')
    out.set(row.id, { efforts, mandatory })
  }
  return out
}

/**
 * The values the composer may offer for a model: its effort levels when it has
 * any, a plain on/off switch when reasoning is optional but not graded, and
 * nothing when the model cannot be steered.
 */
export function openRouterEffortChoices(
  meta: OpenRouterReasoning | undefined
): string[] {
  if (!meta) return []
  if (meta.efforts) return meta.efforts
  return meta.mandatory ? [] : ['on', 'off']
}

/** The `reasoning` request object for a stored composer choice. */
export function openRouterReasoningParam(
  value: unknown
): { effort: string } | { enabled: boolean } | undefined {
  if (value === 'on') return { enabled: true }
  if (value === 'off') return { enabled: false }
  return typeof value === 'string' && GATEWAY_EFFORTS.includes(value)
    ? { effort: value }
    : undefined
}

let cache: Promise<Map<string, OpenRouterReasoning>> | undefined

/** Loads the catalog once per app run; a failed load is retried next call. */
export function loadOpenRouterReasoning(
  fetchImpl: typeof fetch,
  baseUrl = 'https://openrouter.ai/api/v1'
): Promise<Map<string, OpenRouterReasoning>> {
  if (!cache) {
    cache = (async () => {
      const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/models`)
      if (!response.ok) throw new Error(`OpenRouter models: ${response.status}`)
      const body = (await response.json()) as { data?: unknown }
      return parseOpenRouterReasoning(body?.data)
    })()
    cache.catch(() => {
      cache = undefined
    })
  }
  return cache
}

/** Test hook: forget the cached catalog. */
export function resetOpenRouterReasoningCache(): void {
  cache = undefined
}
