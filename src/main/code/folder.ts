// Which project a request is about. Nearly always the chat's own folder. In a chat that stands in a folder of many
// projects, the one the words name, and only when it lies inside the chat's folder. Runs in the worker.
import fs from 'node:fs'
import path from 'node:path'
import { isUsableRoot } from '../project-signals'
import { plainPath } from './names'

const ABSOLUTE = /(?:^|[\s"'`(])((?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|*?\n,;)]{2,300})/g

export function folderFor(cwd: string, text: string): { root: string; within?: string } | null {
  const base = path.resolve(cwd)
  const below = (p: string): boolean => { const r = path.relative(base, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r) }
  let tries = 0
  for (const m of text.slice(0, 20_000).matchAll(ABSOLUTE)) {
    if (++tries > 6) break
    let at = path.resolve(m[1]!.replace(/[.:)]+$/, ''))
    for (let up = 0; up < 12 && below(at); up++, at = path.dirname(at)) {
      if (!isUsableRoot(at) || !project(at)) continue
      const shown = at.replace(/\\/g, '/')
      return { root: at, within: plainPath(shown.replace(/^(?:[A-Za-z]:)?\//, '')) ? shown : 'the folder the request names' }
    }
  }
  return isUsableRoot(base) ? { root: base } : null
}

/** A folder with a repository of its own, that is a real folder. */
function project(dir: string): boolean {
  try {
    return fs.lstatSync(dir).isDirectory() && fs.existsSync(path.join(dir, '.git'))
  } catch { return false }
}

/** The words without the folder's own path: its names are nothing to look for inside it. */
export function withoutFolder(text: string, root: string): string {
  const way = root.split(/[\\/]+/).filter(Boolean).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+')
  return way ? text.replace(new RegExp(`(?:[\\\\/]+)?${way}(?![\\w-])[\\\\/]*`, 'gi'), ' ') : text
}
