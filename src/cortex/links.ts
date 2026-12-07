// Link resolution, the way Obsidian reads a [[link]]:
//   1. a path from the vault root that names a note exactly;
//   2. a path relative to the folder of the note the link is in (./x, ../x, or a plain sub-path);
//   3. otherwise the end of a path: [[Northwind]] or [[Projects/Northwind]] means any note whose
//      path ends that way. When several do, the one in the linking note's own folder wins, then the
//      one nearest the vault root (fewest folders), then alphabetical order.
// Links to anything that is not a note (images, PDFs) match no note and stay unresolved.

import { noExt, normPath } from './parse'

export interface NoteKey {
  id: number
  /** Path without extension, lowercased. */
  lpath: string
}

export class Resolver {
  private byPath = new Map<string, number>()
  private byBase = new Map<string, NoteKey[]>()

  constructor(notes: Iterable<NoteKey>) {
    for (const n of notes) {
      this.byPath.set(n.lpath, n.id)
      const base = n.lpath.slice(n.lpath.lastIndexOf('/') + 1)
      const list = this.byBase.get(base)
      if (list) list.push(n)
      else this.byBase.set(base, [n])
    }
  }

  /** The note a link written in `fromLpath` points to, or null. */
  resolve(target: string, fromLpath: string): number | null {
    let t = target.trim().replace(/\\/g, '/')
    if (!t) return null
    t = noExt(t).toLowerCase()
    const fromDir = fromLpath.includes('/') ? fromLpath.slice(0, fromLpath.lastIndexOf('/')) : ''

    if (/^\.\.?\//.test(t)) {
      const rel = join(fromDir, t)
      return rel === null ? null : (this.byPath.get(rel) ?? null)
    }
    t = normPath(t)
    const exact = this.byPath.get(t)
    if (exact !== undefined) return exact
    if (t.includes('/') && fromDir) {
      const rel = this.byPath.get(`${fromDir}/${t}`)
      if (rel !== undefined) return rel
    }
    const base = t.slice(t.lastIndexOf('/') + 1)
    const sameBase = this.byBase.get(base)
    if (!sameBase) return null
    const cands = t.includes('/') ? sameBase.filter((n) => n.lpath === t || n.lpath.endsWith(`/${t}`)) : sameBase
    if (!cands.length) return null
    if (cands.length === 1) return cands[0].id
    const here = cands.find((n) => dirOf(n.lpath) === fromDir)
    if (here) return here.id
    return [...cands].sort((a, b) => depth(a.lpath) - depth(b.lpath) || a.lpath.length - b.lpath.length || (a.lpath < b.lpath ? -1 : 1))[0].id
  }
}

const dirOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
const depth = (p: string): number => p.split('/').length

function join(dir: string, rel: string): string | null {
  const parts = dir ? dir.split('/') : []
  for (const seg of rel.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(seg)
  }
  return parts.join('/')
}
