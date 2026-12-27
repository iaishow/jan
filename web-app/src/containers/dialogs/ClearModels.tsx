import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useModelProvider } from '@/hooks/useModelProvider'
import { useFavoriteModel } from '@/hooks/useFavoriteModel'

import { IconClearAll } from '@tabler/icons-react'

import { toast } from 'sonner'
import { useTranslation } from '@/i18n/react-i18next-compat'

type DialogClearModelsProps = {
  provider: ModelProvider
  /** Runs just before the list is emptied. */
  onClear?: () => void
}

/**
 * Empties a remote provider's model list after a confirmation. Nothing is
 * deleted on the provider's side: refreshing fetches the current list again.
 */
export const DialogClearModels = ({
  provider,
  onClear,
}: DialogClearModelsProps) => {
  const { t } = useTranslation()
  const { updateProvider, addDeletedModels } = useModelProvider()
  const { removeFavorite } = useFavoriteModel()

  const modelCount = provider.models.length

  const clearModels = () => {
    const ids = provider.models.map((m) => m.id)
    onClear?.()
    ids.forEach(removeFavorite)
    // Tombstone the ids so a provider's built-in defaults are not merged back
    // in on the next launch.
    addDeletedModels(ids)
    updateProvider(provider.provider, { models: [] })
    toast.success(t('providers:clearModels.button'), {
      id: `clear-models-${provider.provider}`,
      description: t('providers:clearModels.success', { count: ids.length }),
    })
  }

  if (modelCount === 0) return null

  return (
    <Dialog>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              variant="secondary"
              size="icon-xs"
              aria-label={t('providers:clearModels.button')}
            >
              <IconClearAll size={18} className="text-muted-foreground" />
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent>
          <p>{t('providers:clearModels.button')}</p>
        </TooltipContent>
      </Tooltip>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('providers:clearModels.title')}</DialogTitle>
          <DialogDescription>
            {t('providers:clearModels.description', { count: modelCount })}
          </DialogDescription>
        </DialogHeader>

        <DialogFooter className="mt-2">
          <DialogClose asChild>
            <Button variant="ghost" size="sm">
              {t('providers:deleteModel.cancel')}
            </Button>
          </DialogClose>
          <DialogClose asChild>
            <Button
              variant="destructive"
              size="sm"
              onClick={clearModels}
              autoFocus
            >
              {t('providers:clearModels.confirm', { count: modelCount })}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
