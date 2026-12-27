// What the thread does when it is asked: the book, and the commits where the book has nothing.
import fs from 'node:fs'
import path from 'node:path'
import type { WhyAnswer, WhyCommit, WhyPlace } from '@shared/why'
import { Store } from '../undo/store'
import { Book } from './book'
import { commitOf } from './commits'

export class Desk {
  private book: Book
  constructor(o: { dir: string; undo: string }) { this.book = new Book(o.dir, new Store(o.undo)) }

  get idle(): boolean { return !this.book.busy() }

  run(op: string, args: unknown[]): unknown {
    if (op === 'point') return this.point(...(args as [string, WhyPlace]))
    return (this.book as unknown as Record<string, (...a: unknown[]) => unknown>)[op](...args)
  }

  /** Git takes its time: it is asked in a way of its own, and nothing waits behind it. */
  private point(full: string, at: WhyPlace): WhyAnswer | (() => Promise<WhyCommit | null>) | null {
    let text: string
    try {
      const st = fs.lstatSync(full)
      if (!st.isFile() || st.size > 1024 * 1024) return null
      text = fs.readFileSync(full, 'utf8')
    } catch { return null }
    const place = 'line' in at ? at : placeOf(text, at.text)
    if (!place) return null
    return this.book.why(full, place.line, place.col) ?? (() => commitOf(path.resolve(full), text, place.line))
  }
}

/** Where these words stand, however the file breaks or marks them. Null when they are not there, or more than once. */
export function placeOf(text: string, words: string): { line: number; col: number } | null {
  const letters = (s: string): { s: string; at: number[] } => {
    const at: number[] = []
    let out = ''
    for (let i = 0; i < s.length; i++) if (/[\p{L}\p{N}]/u.test(s[i])) { out += s[i]; at.push(i) }
    return { s: out, at }
  }
  const want = letters(words.slice(0, 400)).s
  if (want.length < 3) return null
  const has = letters(text)
  const i = has.s.indexOf(want)
  if (i < 0 || has.s.indexOf(want, i + 1) >= 0) return null
  const before = text.slice(0, has.at[i])
  return { line: before.split('\n').length, col: has.at[i] - (before.lastIndexOf('\n') + 1) }
}
