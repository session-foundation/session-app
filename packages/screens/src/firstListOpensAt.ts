import { useEffect, useState } from 'react'

/**
 * Where a transcript list opens: on `landOn`, a tapped notification's message, for the first list
 * drawn once the conversation is ready, and at its end for every list after it. A list reads this
 * once as it mounts, and the screen mounts another on a jump to the newest messages and on history
 * being replaced, neither of which is the notification's to place. Dropped once ready, as
 * `useMessages` drops its own.
 */
export function useFirstListOpensAt(
  landOn: number | undefined,
  ready: boolean,
): string | undefined {
  const [opensAt, setOpensAt] = useState(landOn)
  useEffect(() => {
    if (ready) setOpensAt(undefined)
  }, [ready])
  return opensAt === undefined ? undefined : String(opensAt)
}
