import { useEffect, useRef, useState } from 'react'
import { useServiceHub } from '@/hooks/useServiceHub'
import { useTranslation } from '@/i18n/react-i18next-compat'
import {
  formatOpenRouterContext,
  formatOpenRouterPrice,
  loadOpenRouterModelInfo,
  loadOpenRouterProviderStats,
  type OpenRouterModelInfo,
  type OpenRouterProviderStats,
} from '@/lib/openrouterCatalog'

type OpenRouterModelMetaProps = {
  modelId: string
  baseUrl?: string
}

/** How long a row must stay on screen before its providers are looked up, so
 * that scrolling past hundreds of rows does not request each of them. */
const VISIBLE_DWELL_MS = 200

/**
 * Price, context window, provider count and average provider price for one
 * OpenRouter model. The first two come from the shared catalog; the provider
 * figures cost a request per model, so they load only once the row is on
 * screen. Renders nothing until the catalog has loaded (or if it cannot be
 * reached), and says so when the model is not listed there.
 */
export function OpenRouterModelMeta({
  modelId,
  baseUrl,
}: OpenRouterModelMetaProps) {
  const { t } = useTranslation()
  const serviceHub = useServiceHub()
  const rowRef = useRef<HTMLSpanElement>(null)
  // undefined: catalog not loaded; null: loaded, model not listed.
  const [info, setInfo] = useState<OpenRouterModelInfo | null>()
  const [stats, setStats] = useState<OpenRouterProviderStats>()

  useEffect(() => {
    let cancelled = false
    setInfo(undefined)
    loadOpenRouterModelInfo(serviceHub.providers().fetch(), baseUrl || undefined)
      .then((catalog) => {
        if (!cancelled) setInfo(catalog.get(modelId) ?? null)
      })
      .catch((error) =>
        console.debug('Failed to load OpenRouter catalog:', error)
      )
    return () => {
      cancelled = true
    }
  }, [modelId, baseUrl, serviceHub])

  const listed = !!info
  useEffect(() => {
    setStats(undefined)
    const row = rowRef.current
    if (!listed || !row) return
    let cancelled = false
    let dwell: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(dwell)
      if (!entries[entries.length - 1]?.isIntersecting) return
      dwell = setTimeout(() => {
        observer.disconnect()
        loadOpenRouterProviderStats(
          serviceHub.providers().fetch(),
          modelId,
          baseUrl || undefined
        )
          .then((loaded) => {
            if (!cancelled) setStats(loaded)
          })
          .catch((error) =>
            console.debug('Failed to load OpenRouter providers:', error)
          )
      }, VISIBLE_DWELL_MS)
    })
    observer.observe(row)
    return () => {
      cancelled = true
      clearTimeout(dwell)
      observer.disconnect()
    }
  }, [listed, modelId, baseUrl, serviceHub])

  if (info === undefined) return null
  if (info === null) {
    return (
      <span className="text-xs text-amber-600 dark:text-amber-500">
        {t('providers:openrouterMeta.notInCatalog')}
      </span>
    )
  }

  const parts: string[] = []
  if (info.inputPerMillion !== undefined) {
    parts.push(
      t('providers:openrouterMeta.input', {
        price: formatOpenRouterPrice(info.inputPerMillion),
      })
    )
  }
  if (info.outputPerMillion !== undefined) {
    parts.push(
      t('providers:openrouterMeta.output', {
        price: formatOpenRouterPrice(info.outputPerMillion),
      })
    )
  }
  if (info.contextLength !== undefined) {
    parts.push(
      t('providers:openrouterMeta.context', {
        size: formatOpenRouterContext(info.contextLength),
      })
    )
  }
  // Routers such as openrouter/auto list no endpoints of their own.
  if (stats?.count) {
    parts.push(t('providers:openrouterMeta.providers', { count: stats.count }))
    if (
      stats.averageInputPerMillion !== undefined &&
      stats.averageOutputPerMillion !== undefined
    ) {
      parts.push(
        t('providers:openrouterMeta.average', {
          input: formatOpenRouterPrice(stats.averageInputPerMillion),
          output: formatOpenRouterPrice(stats.averageOutputPerMillion),
        })
      )
    }
  }

  return (
    <span
      ref={rowRef}
      title={
        stats?.excluded.length
          ? t('providers:openrouterMeta.excluded', {
              names: stats.excluded.join(', '),
            })
          : undefined
      }
      className="text-xs text-muted-foreground tabular-nums"
    >
      {parts.join(' · ')}
    </span>
  )
}
