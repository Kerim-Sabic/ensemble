import { useEffect, useState } from 'react'
import type { ClipSize } from '@shared/clip-readiness'
import { api } from '@/lib/util'

// Sizes of clips in the message box, for native video readiness. Asked once per file and kept for a short while, so
// typing, re-renders and the same file attached again ask nothing; a slow answer for a list no longer shown is kept for
// its files but never drawn over a newer one.

const known = new Map<string, { at: number; size: ClipSize }>()
const FRESH_MS = 30_000

export function useClipSizes(paths: string[]): (ClipSize | undefined)[] {
  const key = JSON.stringify(paths)
  const [, redraw] = useState(0)
  useEffect(() => {
    const want = paths.filter((p) => {
      const k = known.get(p)
      return !k || Date.now() - k.at > FRESH_MS
    })
    if (!want.length) return
    let live = true
    void api.clipSizes(want).then(
      (got) => {
        want.forEach((p, i) => {
          if (got[i]) known.set(p, { at: Date.now(), size: got[i] })
        })
        if (live) redraw((n) => n + 1)
      },
      () => undefined,
    )
    return () => {
      live = false
    }
    // The list's text is what identifies it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return paths.map((p) => known.get(p)?.size)
}
