// Obsidian syntax for the Markdown parser: [[wikilinks]] and ![[embeds]], ==highlights== and #tags.
// Type-only import: the parser objects are plain data, so nothing extra ships.
import type { DelimiterType, MarkdownConfig } from '@lezer/markdown'

const BRACKET = 91 // [
const CLOSE = 93 // ]
const BANG = 33 // !
const NEWLINE = 10
const EQUALS = 61 // =
const HASH = 35 // #

const Punctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~\p{P}\p{S}]/u

const HighlightDelim: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' }

export const obsidianSyntax: MarkdownConfig = {
  defineNodes: [{ name: 'WikiLink' }, { name: 'WikiMark' }, { name: 'Highlight' }, { name: 'HighlightMark' }, { name: 'Tag' }],
  parseInline: [
    {
      name: 'WikiLink',
      before: 'Link',
      parse(cx, next, pos) {
        const embed = next === BANG
        const open = embed ? pos + 1 : pos
        if (cx.char(open) !== BRACKET || cx.char(open + 1) !== BRACKET) return -1
        if (embed && next !== BANG) return -1
        for (let i = open + 2; i < cx.end - 1; i++) {
          const ch = cx.char(i)
          if (ch === NEWLINE || ch === BRACKET) return -1
          if (ch === CLOSE) {
            if (cx.char(i + 1) !== CLOSE || i === open + 2) return -1
            const end = i + 2
            return cx.addElement(cx.elt('WikiLink', pos, end, [cx.elt('WikiMark', pos, open + 2), cx.elt('WikiMark', i, end)]))
          }
        }
        return -1
      },
    },
    {
      name: 'Highlight',
      after: 'Emphasis',
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1
        const before = cx.slice(pos - 1, pos)
        const after = cx.slice(pos + 2, pos + 3)
        const sBefore = /\s|^$/.test(before)
        const sAfter = /\s|^$/.test(after)
        const pBefore = Punctuation.test(before)
        const pAfter = Punctuation.test(after)
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !sAfter && (!pAfter || sBefore || pBefore), !sBefore && (!pBefore || sAfter || pAfter))
      },
    },
    {
      name: 'Tag',
      parse(cx, next, pos) {
        if (next !== HASH) return -1
        const before = pos > cx.offset ? cx.slice(pos - 1, pos) : ''
        if (before && !/\s/.test(before)) return -1
        const m = /^[\p{L}\p{N}_\-/]+/u.exec(cx.slice(pos + 1, Math.min(cx.end, pos + 200)))
        if (!m || /^[\d/\-]+$/.test(m[0])) return -1
        return cx.addElement(cx.elt('Tag', pos, pos + 1 + m[0].length))
      },
    },
  ],
}
