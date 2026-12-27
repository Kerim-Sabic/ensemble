// A document that is only words (a note as text, a Word file as it is read), as the blocks a reader sees: headings,
// paragraphs, points of a list, rows of a table. They are compared like a page that has nothing but words.
import type { Snap } from './snap'

export interface Block { k: 'head' | 'text' | 'point' | 'row'; s: string; cells?: string[]; /** Blocks of one list or table share it. */ of?: number; level?: number }

const flat = (s: string): string => s.replace(/\s+/g, ' ').trim()
const POINT = /^\s*(?:[-*•·–—‣▪]|\(?\d{1,3}[.)]|\(?[a-zA-Z][.)]|\[[ xX]?\])\s+/

/** Lines a program broke at its edge run on; a line that ended early, or begins a point, stands alone. */
export function blocksOf(text: string): Block[] {
  const out: Block[] = []
  let list = 0
  for (const part of text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/)) {
    const lines = part.split('\n').filter((l) => l.trim())
    const edge = Math.max(...lines.map((l) => l.trimEnd().length), 0)
    let one = '', before = '', point = false
    const end = (): void => { if (flat(one)) out.push({ k: point ? 'point' : 'text', s: flat(one), ...(point ? { of: list } : {}) }); one = '' }
    if (lines.some((l) => POINT.test(l))) list++
    for (const l of lines) {
      const starts = POINT.test(l), rule = /^\s*([=\-_*~#+.])\1{2,}\s*$/.test(l)
      const word = /^\s*\S*/.exec(l)![0].trim().length
      // The next word would have had room: the line was ended on purpose.
      if (starts || rule || !before || before.length + 1 + word <= edge - 1 || edge < 40 || / {3,}|\t/.test(l.trim())) end()
      if (starts) point = true
      else if (!one) point = false
      if (rule) { before = ''; continue }
      one += (one ? ' ' : '') + l.trim()
      before = l.trimEnd()
    }
    end()
  }
  return out
}

/** The same as a page would answer: the comparer needs nothing else. */
export function snapOf(blocks: Block[]): Snap {
  let n = 0, at = -1, k = 0
  const atoms: Snap['atoms'] = []
  for (const b of blocks) {
    if (b.of === undefined || b.of !== at) { n++; k = 0 }
    at = b.of ?? -1
    const p = b.of === undefined ? `${n}` : `${n}.${++k}`
    const put = (s: string, path: string, name: string): void => void atoms.push({ k: 't', p: path, s, x: 0, y: 0, w: 1, h: 1, n: name, c: [[s.length, `|${b.level ?? ''}||||||`]] })
    if (b.cells) b.cells.forEach((c, i) => { if (c) put(c, `${p}.${i + 1}`, 'td.') })
    else put(b.s, p, `${b.k}.`)
  }
  return { atoms, parts: [], w: 0, h: 0 }
}
/** Where each block stands in that answer. */
export function pathsOf(blocks: Block[]): string[] {
  let n = 0, at = -1, k = 0
  return blocks.map((b) => { if (b.of === undefined || b.of !== at) { n++; k = 0 } at = b.of ?? -1; return b.of === undefined ? `${n}` : `${n}.${++k}` })
}
