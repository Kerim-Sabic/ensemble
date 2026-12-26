import path from 'node:path'
import { ask, breathe } from '../copy-base'

// What a work copy of a project will take, from git's own list of the commit: nothing in the folder is opened.

const known = new Map<string, number>()

/** In bytes, with some to spare for what is written while it is made. 0 when it is not a repository or git did not say. */
export async function copyNeeds(cwd: string): Promise<number> {
  try {
    const head = (await ask(cwd, ['rev-parse', 'HEAD'])).trim()
    const key = `${path.resolve(cwd)}:${head}`
    const have = known.get(key)
    if (have !== undefined) return have
    let bytes = 0
    let n = 0
    for (const l of (await ask(cwd, ['ls-tree', '-r', '-l', '-z', '--full-tree', head])).split('\0')) {
      if (++n % 5000 === 0) await breathe()
      const size = Number(/^\d+ blob \S+ +(\d+)\t/.exec(l)?.[1])
      // A drive gives room in blocks of 4 KB.
      if (size >= 0) bytes += Math.ceil(size / 4096) * 4096
    }
    const need = Math.round(bytes * 1.3)
    if (known.size > 200) known.clear()
    known.set(key, need)
    return need
  } catch {
    return 0
  }
}
