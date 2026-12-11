import { describe, expect, it } from 'vitest'
import { findInRuns, type Run, type Span } from '../findText'

// Runs of text the way the reader breaks an (invented) note up: a new run wherever the formatting changes.
const runs = (...parts: (string | [string, number])[]): Run[] => parts.map((p) => (typeof p === 'string' ? { text: p, block: 0 } : { text: p[0], block: p[1] }))
/** What each match covers, read back out of the runs. */
const cut = (rs: Run[], spans: Span[]): string[] =>
  spans.map(({ start, end }) => {
    if (start.run === end.run) return rs[start.run].text.slice(start.offset, end.offset)
    let s = rs[start.run].text.slice(start.offset)
    for (let r = start.run + 1; r < end.run; r++) s += rs[r].text
    return s + rs[end.run].text.slice(0, end.offset)
  })

describe('find in a note while reading', () => {
  it('finds words inside one run of text', () => {
    const rs = runs('Northwind moves the pricing page to the new plans.')
    const found = findInRuns(rs, 'pricing page', false)
    expect(found).toEqual([{ start: { run: 0, offset: 20 }, end: { run: 0, offset: 32 } }])
  })

  it('crosses bold: "pricing page" where "pricing" is bold', () => {
    // Northwind moves the **pricing** page to the new plans.
    const rs = runs('Northwind moves the ', 'pricing', ' page to the new plans.')
    const found = findInRuns(rs, 'pricing page', false)
    expect(found).toEqual([{ start: { run: 1, offset: 0 }, end: { run: 2, offset: 5 } }])
    expect(cut(rs, found)).toEqual(['pricing page'])
  })

  it('crosses italics, a link and inline code', () => {
    // Ada *signs off* the [[Harbor Audio]] launch with `npm run ship` today.
    const rs = runs('Ada ', 'signs off', ' the ', 'Harbor Audio', ' launch with ', 'npm run ship', ' today.')
    expect(cut(rs, findInRuns(rs, 'Ada signs', false))).toEqual(['Ada signs'])
    expect(cut(rs, findInRuns(rs, 'the harbor audio launch', false))).toEqual(['the Harbor Audio launch'])
    expect(cut(rs, findInRuns(rs, 'with npm run ship today', false))).toEqual(['with npm run ship today'])
  })

  it('crosses several pieces of formatting at once', () => {
    // **Har***bor* [Audio](x) — a word split over three runs.
    const rs = runs('Har', 'bor', ' ', 'Audio', ' ships')
    const found = findInRuns(rs, 'harbor audio ships', false)
    expect(found).toHaveLength(1)
    expect(found[0].start).toEqual({ run: 0, offset: 0 })
    expect(found[0].end).toEqual({ run: 4, offset: 6 })
  })

  it('never runs from one block (paragraph, list item, heading, cell) into the next', () => {
    const rs = runs(['The new pricing', 0], ['page is live', 1])
    expect(findInRuns(rs, 'pricing page', false)).toEqual([])
    expect(findInRuns(rs, 'pricingpage', false)).toEqual([])
    // A block that comes back after a nested one (a list item around a sub-list) is not joined across it.
    const nested = runs(['Plans ', 0], ['Starter', 1], [' and more', 0])
    expect(findInRuns(nested, 'plans and', false)).toEqual([])
  })

  it('matches white space loosely, in the note and in the words', () => {
    const rs = runs('Harbor  Audio\n', ' review')
    expect(cut(rs, findInRuns(rs, 'harbor audio review', false))).toEqual(['Harbor  Audio\n review'])
    expect(cut(rs, findInRuns(rs, '  harbor   audio ', false))).toEqual(['Harbor  Audio'])
    expect(findInRuns(rs, '   ', false)).toEqual([])
  })

  it('matches capital letters only when asked', () => {
    const rs = runs('Pricing page, ', 'pricing', ' page')
    expect(findInRuns(rs, 'pricing page', false)).toHaveLength(2)
    const strict = findInRuns(rs, 'pricing page', true)
    expect(cut(rs, strict)).toEqual(['pricing page'])
    expect(strict[0].start.run).toBe(1)
  })

  it('finds every match, in order, without overlaps, up to the most asked for', () => {
    const rs = runs('aaa', 'aa')
    expect(findInRuns(rs, 'aa', false).map((s) => [s.start.run, s.start.offset])).toEqual([[0, 0], [0, 2]])
    expect(findInRuns(rs, 'a', false, 3)).toHaveLength(3)
  })

  it('keeps offsets right after letters whose lower case is longer', () => {
    // "İ" lower-cases to two characters; it is compared as it is, and the offsets after it stay true.
    const rs = runs('İstanbul office: ', 'Ada', ' leads')
    expect(cut(rs, findInRuns(rs, 'office: ada leads', false))).toEqual(['office: Ada leads'])
  })

  it('finds nothing for empty words or no runs', () => {
    expect(findInRuns(runs('Northwind'), '', false)).toEqual([])
    expect(findInRuns([], 'Northwind', false)).toEqual([])
  })
})
