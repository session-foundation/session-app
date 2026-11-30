import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { useFirstListOpensAt } from '#src/firstListOpensAt'

describe('where a transcript list opens', () => {
  it("opens the first list on the notification's message and every later one at its end", () => {
    const { result, rerender } = renderHook(
      ({ ready }: { ready: boolean }) => useFirstListOpensAt(42, ready),
      { initialProps: { ready: false } },
    )
    expect(result.current).toBe('42')

    // The render the first list mounts in still has it.
    rerender({ ready: true })
    expect(result.current).toBeUndefined()

    // History replaced: the list goes while the window is read again, and its successor opens at
    // the end, as one after a jump to the newest messages does.
    rerender({ ready: false })
    rerender({ ready: true })
    expect(result.current).toBeUndefined()
  })

  it('opens at the end without a message to land on', () => {
    const { result } = renderHook(() => useFirstListOpensAt(undefined, true))
    expect(result.current).toBeUndefined()
  })
})
