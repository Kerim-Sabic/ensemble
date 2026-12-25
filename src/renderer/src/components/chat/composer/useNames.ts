import { useEffect, useState } from 'react'
import { api } from '@/lib/util'
import { readyNames, type Names } from './commands'

// The names of a folder's files, for "@". Read when the list is wanted, kept for a while, and shown at once from the
// last time while they are read again, so typing never waits for the disk.

const kept = new Map<string, { at: number; names: Names }>()
const FRESH_MS = 20_000
const EMPTY = readyNames([])

export function useNames(cwd: string | null | undefined, wanted: boolean): { names: Names | null; reading: boolean } {
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!wanted || !cwd) return
    const have = kept.get(cwd)
    if (have && Date.now() - have.at < FRESH_MS) return
    let live = true
    const done = (paths: string[]): void => {
      kept.set(cwd, { at: Date.now(), names: paths.length ? readyNames(paths) : EMPTY })
      // The last few folders are enough.
      if (kept.size > 4) kept.delete(kept.keys().next().value as string)
      if (live) redraw((n) => n + 1)
    }
    void api.fileNames(cwd).then(done, () => done([]))
    return () => {
      live = false
    }
  }, [cwd, wanted])
  const have = cwd ? kept.get(cwd) : undefined
  return { names: have?.names || null, reading: wanted && !!cwd && !have }
}
