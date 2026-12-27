import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { DialogClearModels } from '../ClearModels'

const h = vi.hoisted(() => ({
  updateProvider: vi.fn(),
  addDeletedModels: vi.fn(),
  removeFavorite: vi.fn(),
}))

vi.mock('@/i18n/react-i18next-compat', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock('@/hooks/useModelProvider', () => ({
  useModelProvider: () => ({
    updateProvider: h.updateProvider,
    addDeletedModels: h.addDeletedModels,
  }),
}))

vi.mock('@/hooks/useFavoriteModel', () => ({
  useFavoriteModel: () => ({ removeFavorite: h.removeFavorite }),
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: any) => <>{children}</>,
  TooltipTrigger: ({ children }: any) => <>{children}</>,
  TooltipContent: () => null,
}))

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

const provider = (ids: string[]) =>
  ({
    provider: 'openrouter',
    models: ids.map((id) => ({ id })),
  }) as unknown as ModelProvider

describe('DialogClearModels', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders nothing for an empty list', () => {
    const { container } = render(<DialogClearModels provider={provider([])} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('does not clear until confirmed', () => {
    render(<DialogClearModels provider={provider(['a', 'b'])} />)
    fireEvent.click(
      screen.getByRole('button', { name: 'providers:clearModels.button' })
    )
    expect(h.updateProvider).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', { name: 'providers:deleteModel.cancel' })
    )
    expect(h.updateProvider).not.toHaveBeenCalled()
  })

  it('empties the list once confirmed', () => {
    const onClear = vi.fn()
    render(
      <DialogClearModels provider={provider(['a', 'b'])} onClear={onClear} />
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'providers:clearModels.button' })
    )
    fireEvent.click(
      screen.getByRole('button', { name: 'providers:clearModels.confirm' })
    )
    expect(onClear).toHaveBeenCalledTimes(1)
    expect(h.updateProvider).toHaveBeenCalledWith('openrouter', { models: [] })
    expect(h.addDeletedModels).toHaveBeenCalledWith(['a', 'b'])
    expect(h.removeFavorite.mock.calls.map((c) => c[0])).toEqual(['a', 'b'])
  })
})
