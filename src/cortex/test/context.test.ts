import { afterEach, describe, expect, it } from 'vitest'
import { cutPassage, formatContext, packContext, tokensOf, type ContextPassage } from '../context'
import { fixture, type Fixture } from './helpers'

const passage = (path: string, line: number, text: string, score = 1): ContextPassage => ({
  path, title: path.split('/').pop()!.replace(/\.md$/, ''), heading: 'Section', line, endLine: line + text.split('\n').length - 1, text, score, tokens: tokensOf(text),
})

let fx: Fixture | null = null
afterEach(async () => {
  await fx?.cleanup()
  fx = null
})

describe('context packing', () => {
  it('keeps the order, drops near-duplicates and overlapping lines, and keeps to the budget', () => {
    const a = passage('Guides/Northwind returns.md', 5, 'Refunds for Northwind orders are paid within 14 days of the return arriving at the warehouse.')
    const dup = passage('Archive/Old returns.md', 3, 'Refunds for Northwind orders are paid within 14 days of the return arriving at the warehouse.')
    const overlap = passage('Guides/Northwind returns.md', 5, 'Refunds are paid within 14 days.')
    const b = passage('Guides/Harbor Audio shipping.md', 9, 'Harbor Audio ships headphones from the Leeds warehouse on weekdays.')
    const r = packContext('when are refunds paid', [a, dup, overlap, b], { budget: 2000 })
    expect(r.passages.map((p) => p.path)).toEqual(['Guides/Northwind returns.md', 'Guides/Harbor Audio shipping.md'])
    expect(r.tokens).toBe(a.tokens + b.tokens)
    expect(r.more).toBe(false)
    const big = Array.from({ length: 30 }, (_, i) => passage(`Notes/n${i}.md`, 1, `Note ${i} says something different about topic ${i} in a long sentence number ${i}. `.repeat(20)))
    const small = packContext('topic', big, { budget: 1000 })
    expect(small.tokens + small.passages.length * 20).toBeLessThanOrEqual(1000)
    expect(small.more).toBe(true)
    expect(packContext('topic', big, { budget: 50_000, limit: 3 }).passages).toHaveLength(3)
  })

  it('cuts a long passage to the lines that hold the question, with the right line numbers', () => {
    const lines = Array.from({ length: 40 }, (_, i) => (i === 25 ? 'Ada sets the export loudness to minus sixteen LUFS for every Harbor Audio episode.' : `Unrelated line ${i} about office plants and the coffee rota.`))
    const p = passage('Guides/Harbor Audio export.md', 10, lines.join('\n'))
    const cut = cutPassage(p, 'what loudness does Ada export episodes at', 60)
    expect(cut.text).toContain('minus sixteen LUFS')
    expect(cut.tokens).toBeLessThanOrEqual(60)
    expect(cut.line).toBeLessThanOrEqual(35)
    expect(cut.endLine).toBeGreaterThanOrEqual(35)
    expect(cut.text.split('\n')[35 - cut.line]).toContain('minus sixteen LUFS')
  })

  it('formats each passage under where it is, and says when more is available', () => {
    const r = packContext('refunds', [passage('Guides/Northwind returns.md', 5, 'Refunds are paid within 14 days.')], {})
    const text = formatContext({ ...r, more: true })
    expect(text.split('\n')[0]).toBe('Guides/Northwind returns.md › Section (lines 5-5)')
    expect(text).toMatch(/\(1 passage, about \d+ tokens; more is available/)
    expect(formatContext({ question: 'x', passages: [], tokens: 0, more: false })).toMatch(/^Nothing in the notes answers "x"/)
  })
})

describe('vault.context', () => {
  it('hands over the matching sections of the best notes, not whole notes', async () => {
    const filler = Array.from({ length: 60 }, (_, i) => `Line ${i} about the Northwind office move, desks and parking.`).join('\n')
    fx = fixture({
      'Guides/Northwind returns.md': `# Northwind returns\n\n## Office move\n${filler}\n\n## Refunds\nRefunds for returned orders are paid within 14 days of the parcel arriving.\n\n## Exchanges\nExchanges ship the same day.\n`,
      'Guides/Harbor Audio shipping.md': '# Harbor Audio shipping\n\nHarbor Audio ships headphones on weekdays from the Leeds warehouse.\n',
      'Knowledge/Coffee.md': '# Coffee\n\nThe coffee rota changes every Monday.\n',
    })
    const v = fx.open()
    const r = await v.context('how many days until refunds for returned orders are paid', { budget: 500 })
    expect(r.passages[0].path).toBe('Guides/Northwind returns.md')
    expect(r.passages[0].heading).toContain('Refunds')
    expect(r.passages[0].text).toContain('within 14 days')
    expect(r.passages[0].text).not.toContain('parking')
    const note = v.read('Guides/Northwind returns.md')!
    const lines = note.content.split('\n')
    expect(lines[r.passages[0].line - 1]).toContain('Refunds for returned orders')
    expect(r.tokens).toBeLessThanOrEqual(500)
    expect((await v.context('   ')).passages).toEqual([])
  })
})
