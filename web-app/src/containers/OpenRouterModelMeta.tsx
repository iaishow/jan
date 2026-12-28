import { useEffect, useState } from 'react'
import { useServiceHub } from '@/hooks/useServiceHub'
import { useTranslation } from '@/i18n/react-i18next-compat'
import {
  formatOpenRouterContext,
  formatOpenRouterPrice,
  loadOpenRouterModelInfo,
  loadOpenRouterProviderCount,
  type OpenRouterModelInfo,
} from '@/lib/openrouterCatalog'

type OpenRouterModelMetaProps = {
  modelId: string
  baseUrl?: string
}

/**
 * Price, context window and provider count for one OpenRouter model, read from
 * OpenRouter's catalog. Renders nothing until the catalog has loaded (or if it
 * cannot be reached), and says so when the model is not listed there.
 */
export function OpenRouterModelMeta({
  modelId,
  baseUrl,
}: OpenRouterModelMetaProps) {
  const { t } = useTranslation()
  const serviceHub = useServiceHub()
  // undefined: catalog not loaded; null: loaded, model not listed.
  const [info, setInfo] = useState<OpenRouterModelInfo | null>()
  const [providerCount, setProviderCount] = useState<number>()

  useEffect(() => {
    let cancelled = false
    setInfo(undefined)
    setProviderCount(undefined)
    const fetchImpl = serviceHub.providers().fetch()
    loadOpenRouterModelInfo(fetchImpl, baseUrl || undefined)
      .then((catalog) => {
        if (cancelled) return
        const found = catalog.get(modelId) ?? null
        setInfo(found)
        if (!found) return
        return loadOpenRouterProviderCount(
          fetchImpl,
          modelId,
          baseUrl || undefined
        ).then((count) => {
          if (!cancelled) setProviderCount(count)
        })
      })
      .catch((error) =>
        console.debug('Failed to load OpenRouter model details:', error)
      )
    return () => {
      cancelled = true
    }
  }, [modelId, baseUrl, serviceHub])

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
  if (providerCount) {
    parts.push(t('providers:openrouterMeta.providers', { count: providerCount }))
  }
  if (!parts.length) return null

  return (
    <span className="text-xs text-muted-foreground tabular-nums">
      {parts.join(' · ')}
    </span>
  )
}
