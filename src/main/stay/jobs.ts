// The slow part of staying true: copying a source, reading it whole, altering a copy, adding up its columns. Pure work
// on files, so that a thread of its own can do it (aside.ts); nothing here knows the app.
import fs from 'node:fs'
import path from 'node:path'
import type { StaySource } from '../../shared/stay'
import { lookAt, type Look } from './look'
import { filesOf, read } from './read'
import { copyFiles, type Copied } from './source'
import { alter, anchors, namesIn, unheld, type Anchor, type Change } from './trial'

export type Seen = (Extract<Copied, { ok: true }> & { /** Left out when it is the one known by `print`. */ look?: Look }) | Extract<Copied, { ok: false }>

export const jobs = {
  /** A file or a folder of the project, copied and looked at. */
  async take(s: StaySource, cwd: string, to: string, print?: string): Promise<Seen> {
    const c = await copyFiles(s, cwd, to)
    return !c.ok || c.print === print ? c : { ...c, look: lookAt(c.at) }
  },
  look: (at: string): Look => lookAt(at),
  /** A changed copy of every source; `same`: those that came out as they were. */
  altered(inputs: Record<string, string>, dir: string, how: Change, scripts: string): { copy: Record<string, string>; names: [string, string][]; same: string[] } | null {
    const names = how === 'rows and names' ? namesIn(filesOf(inputs), scripts) : new Map<string, string>()
    if (how === 'rows and names' && !names.size) return null
    const same: string[] = []
    const copy = Object.fromEntries(Object.entries(inputs).map(([id, p]) => {
      const to = path.join(dir, 'source', id, path.basename(p))
      fs.cpSync(p, to, { recursive: true })
      try { alter(to, how, names) } catch { /* one that cannot be altered stays as it is; the look at the result says so */ }
      const now = filesOf({ a: to })
      if (filesOf({ a: p }).every((f, i) => fs.readFileSync(f).equals(fs.readFileSync(now[i])))) same.push(id)
      return [id, to]
    }))
    return { copy, names: [...names], same }
  },
  anchors: (inputs: Record<string, string>, first: string, copy: Record<string, string>, second: string): Anchor[] => anchors(filesOf(inputs), first, filesOf(copy), second),
  /** The first sum of the sources the new results do not have. */
  lacks: (list: Anchor[], inputs: Record<string, string>, out: string[]): string | null => unheld(list, filesOf(inputs), out.map(read).join('\n')),
}
export type Jobs = typeof jobs
export type Do = <K extends keyof Jobs>(job: K, ...args: Parameters<Jobs[K]>) => Promise<Awaited<ReturnType<Jobs[K]>>>
