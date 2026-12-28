import { act, fireEvent, render, screen } from '@testing-library/react'
import { useLayoutEffect, useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Conversation, ConversationContent, useScrollAnchor } from './conversation'

// Two versions of a reply whose switcher sits `top` px down its content.
function Version({ top, onSwitch }: { top: number; onSwitch: () => void }) {
  const ref = useRef<HTMLButtonElement>(null)
  const { hold, restore } = useScrollAnchor()
  useLayoutEffect(() => restore(ref.current), [restore])
  return (
    <button
      ref={ref}
      data-top={top}
      onClick={() => {
        hold(ref.current)
        onSwitch()
      }}
    >
      switch
    </button>
  )
}

function Chat() {
  const [long, setLong] = useState(false)
  return (
    <Conversation>
      <ConversationContent data-testid="content">
        <Version
          key={String(long)}
          top={long ? 900 : 300}
          onSwitch={() => setLong((v) => !v)}
        />
      </ConversationContent>
    </Conversation>
  )
}

describe('useScrollAnchor', () => {
  afterEach(() => vi.restoreAllMocks())

  it('keeps the control where it was when the content above it changes height', () => {
    render(<Chat />)
    const scroller = screen.getByTestId('content').parentElement!
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        return { top: Number(this.dataset.top ?? 0) - scroller.scrollTop } as DOMRect
      }
    )
    scroller.scrollTop = 100
    const y = () => screen.getByRole('button', { name: 'switch' }).getBoundingClientRect().top
    expect(y()).toBe(200)

    act(() => void fireEvent.click(screen.getByRole('button', { name: 'switch' })))
    expect(scroller.scrollTop).toBe(700)
    expect(y()).toBe(200)

    act(() => void fireEvent.click(screen.getByRole('button', { name: 'switch' })))
    expect(scroller.scrollTop).toBe(100)
    expect(y()).toBe(200)
  })
})
