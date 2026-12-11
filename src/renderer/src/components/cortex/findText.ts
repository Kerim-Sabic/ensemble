// Finding words in a note as it is shown. The page breaks a sentence into many runs of text wherever the
// formatting changes ("the **pricing** page" is three runs: "the ", "pricing", " page"), so the runs of one
// block (a paragraph, a list item, a heading, a table cell) are read as one line of text and a match may
// cross bold, italics, a link or inline code. A match never crosses from one block into the next.
// Spaces are matched loosely: any run of white space in the note or in the words stands for one space.
// Pure, so it can be tested without a page; FindBar.tsx feeds it the page's text nodes.

/** One run of text, and the block it sits in (runs with the same block number may be joined). */
export interface Run {
  text: string
  block: number
}

/** A match from `start` in one run to `end` (exclusive) in another, or the same, run. */
export interface Span {
  start: { run: number; offset: number }
  end: { run: number; offset: number }
}

const space = /\s/

/** Every place `words` occurs in the runs, at most `most`, in order. */
export function findInRuns(runs: Run[], words: string, caseSensitive: boolean, most = Infinity): Span[] {
  const fold = (c: string): string => {
    if (caseSensitive) return c
    const l = c.toLowerCase()
    return l.length === c.length ? l : c
  }
  // The words, with runs of white space as one space, and without white space at the ends.
  let needle = ''
  for (const c of words.trim()) {
    if (space.test(c)) {
      if (!needle.endsWith(' ')) needle += ' '
    } else needle += fold(c)
  }
  if (!needle) return []
  // The text of all the runs, one character at a time, with where each character came from. A block ends in a
  // character the words cannot contain, so no match goes across it.
  let hay = ''
  const fromRun: number[] = []
  const fromOffset: number[] = []
  let block: number | null = null
  for (let r = 0; r < runs.length; r++) {
    const { text } = runs[r]
    if (block !== null && runs[r].block !== block) {
      hay += '\u0000'
      fromRun.push(-1)
      fromOffset.push(-1)
    }
    block = runs[r].block
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      if (space.test(c)) {
        if (hay.endsWith(' ')) continue
        hay += ' '
      } else hay += fold(c)
      fromRun.push(r)
      fromOffset.push(i)
    }
  }
  const out: Span[] = []
  for (let at = hay.indexOf(needle); at >= 0 && out.length < most; at = hay.indexOf(needle, at + needle.length)) {
    const last = at + needle.length - 1
    out.push({ start: { run: fromRun[at], offset: fromOffset[at] }, end: { run: fromRun[last], offset: fromOffset[last] + 1 } })
  }
  return out
}
