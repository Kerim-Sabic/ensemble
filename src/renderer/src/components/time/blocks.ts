// What is different between two texts, block by block, so a document can show it in place: a paragraph that is gone, one
// that is new. A table goes row by row.

import type { UndoDiff } from '@shared/undo'
import type { DiffTable } from '../Inspector'
import { diffLines, foldDiff } from '../cortex/graph/diagnose/model'

export interface Block { is: 'same' | 'gone' | 'new'; text: string }

const MOST = 1500

/** Paragraphs, with a fenced piece of code in one. */
function split(text: string, rows: boolean): string[] {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  if (rows) return lines.filter((l) => l.trim())
  const out: string[] = []
  let cur: string[] = []
  let fence = false
  for (const l of lines) {
    if (/^\s*(```|~~~)/.test(l)) fence = !fence
    if (!fence && !l.trim()) {
      if (cur.length) out.push(cur.join('\n'))
      cur = []
    } else cur.push(l)
  }
  if (cur.length) out.push(cur.join('\n'))
  return out
}

export function blocksOf(before: string, after: string, rows = false): Block[] {
  const a = split(before, rows)
  const b = split(after, rows)
  const join = rows ? '\n' : '\n\n'
  if (a.length > MOST || b.length > MOST) return [{ is: 'gone', text: a.join(join) }, { is: 'new', text: b.join(join) }]
  // The longest run of blocks both have, from the end.
  const n = b.length + 1
  const len = new Uint16Array((a.length + 1) * n)
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) len[i * n + j] = a[i] === b[j] ? len[(i + 1) * n + j + 1] + 1 : Math.max(len[(i + 1) * n + j], len[i * n + j + 1])
  const out: Block[] = []
  const put = (is: Block['is'], text: string): void => {
    const last = out.at(-1)
    if (last?.is === is) last.text += join + text
    else out.push({ is, text })
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) { put('same', a[i++]); j++ }
    else if (j >= b.length || (i < a.length && len[(i + 1) * n + j] >= len[i * n + j + 1])) put('gone', a[i++])
    else put('new', b[j++])
  }
  return out
}

type Lines = Parameters<typeof DiffTable>[0]['lines']

/** From then to now, line by line. */
export function linesOf(d: Pick<UndoDiff, 'before' | 'after'>): Lines {
  const plain = (s: string): string => s.replace(/\r\n/g, '\n').replace(/\n$/, '')
  // A new or deleted file is all one colour: there are no lines on the other side to match.
  if (!d.before) return plain(d.after).split('\n').map((text, i) => ({ kind: 'add' as const, text, b: i + 1 }))
  if (!d.after) return plain(d.before).split('\n').map((text, i) => ({ kind: 'del' as const, text, a: i + 1 }))
  let a = 0
  let b = 0
  return foldDiff(diffLines(plain(d.before), plain(d.after)), 3).map((row) => {
    if (row.type === 'gap') {
      a += row.count
      b += row.count
      return { kind: 'hunk' as const, text: row.text }
    }
    if (row.type === 'add') return { kind: 'add' as const, text: row.text, b: ++b }
    if (row.type === 'del') return { kind: 'del' as const, text: row.text, a: ++a }
    return { kind: 'ctx' as const, text: row.text, a: ++a, b: ++b }
  })
}
