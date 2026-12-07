import { afterAll, describe, expect, it } from 'vitest'
import { fuse, matchExpr, snippet, DEFAULT_TUNING } from '../search'
import { queryTerms } from '../text'
import { fixture, ToyEmbedder } from './helpers'

const filler = (word: string, n = 40): string => Array.from({ length: n }, (_, i) => `${word}${i}`).join(' ')

describe('query words', () => {
  it('drops stop words, English and Bosnian, unless nothing else is left', () => {
    expect(queryTerms('Why does the computer feel sluggish?')).toEqual(['computer', 'feel', 'sluggish'])
    expect(queryTerms('kako se pravi šećer od repe')).toEqual(['pravi', 'secer', 'repe'])
    expect(queryTerms('what is it')).toEqual(['what', 'is', 'it'])
  })
  it('folds letters the tokenizer would not, and splits 1080×1920', () => {
    expect(queryTerms('Đorđe 1080×1920 1080x1920')).toEqual(['dorde', '1080', '1920'])
  })
  it('builds an OR of quoted words, with neighbouring pairs as phrases', () => {
    expect(matchExpr('burn multiple formula', { ...DEFAULT_TUNING, phrases: false, prefixFrom: 0 })).toBe('"burn" OR "multiple" OR "formula"')
    expect(matchExpr('burn multiple', { ...DEFAULT_TUNING, phrases: true, prefixFrom: 0 })).toBe('"burn" OR "multiple" OR "burn multiple"')
    expect(matchExpr('"quoted" (and) AND NOT *', DEFAULT_TUNING)).toBe('"quoted"')
    expect(matchExpr('  ', DEFAULT_TUNING)).toBeNull()
  })
})

describe('lexical search', () => {
  const fx = fixture({
    'Knowledge/Metrics/Burn multiple.md': `---\ntype: neuron\naliases: [cash efficiency]\n---\n# Burn multiple\n\nNet burn divided by net new ARR. ${filler('a')}`,
    'Knowledge/Frameworks/Platform specs and safe zones.md': `# Platform specs\n\nVertical video is 1080×1920. Keep captions inside the safe zone. ${filler('b')}`,
    'Recepti/Baklava.md': `# Baklava\n\nŠećer, orasi i jufka. Đevrek uz čaj. ${filler('c')}`,
    'Projects/Why no sales.md': `# Why no sales\n\nWhy why why why. The the the. How how. ${filler('d')}`,
    'Projects/Network speed.md': `# Network speed request\n\n## Why it feels slow\n\nThe computer is slow because the adapter negotiates 100 Mbit. ${filler('e')}`,
    'Projects/Long note.md': `# Long note\n\n${filler('x', 300)}\n\n## Buried section\n\nThe zeigarnik effect keeps unfinished tasks in mind. ${filler('y')}\n\n## After\n\n${filler('z', 300)}`,
    'Daily/2026-12-01.md': 'Nothing much.',
  })
  afterAll(() => fx.cleanup())
  const v = fx.open()
  const top = (q: string, opts = {}): string | undefined => v.searchLexical(q, opts)[0]?.path

  it('finds a note by its own words, title weighted above body', () => {
    expect(top('burn multiple')).toBe('Knowledge/Metrics/Burn multiple.md')
    expect(top('net new ARR')).toBe('Knowledge/Metrics/Burn multiple.md')
  })
  it('finds a note by an alias', () => {
    expect(top('cash efficiency')).toBe('Knowledge/Metrics/Burn multiple.md')
  })
  it('ignores accents and folds đ', () => {
    expect(top('secer orasi')).toBe('Recepti/Baklava.md')
    expect(top('ŠEĆER')).toBe('Recepti/Baklava.md')
    expect(top('djevrek devrek')).toBe('Recepti/Baklava.md')
  })
  it('matches 1080x1920 written with a multiplication sign', () => {
    expect(top('1080x1920 safe zones')).toBe('Knowledge/Frameworks/Platform specs and safe zones.md')
  })
  it('does not let stop words decide the ranking', () => {
    // "why", "the", "how" fill another note; the words that carry meaning must win.
    expect(top('why is the computer so slow')).toBe('Projects/Network speed.md')
  })
  it('points at the heading and line of the matching part of a long note', () => {
    const hit = v.searchLexical('zeigarnik unfinished tasks')[0]
    expect(hit.path).toBe('Projects/Long note.md')
    expect(hit.heading).toBe('Long note > Buried section')
    expect(hit.snippet).toMatch(/zeigarnik effect/i)
    const from = v.read(hit.path, hit.line)!
    expect(from.content.startsWith('## Buried section')).toBe(true)
  })
  it('filters by folder', () => {
    expect(v.searchLexical('why slow', { folder: 'Knowledge' })).toEqual([])
    expect(v.searchLexical('burn', { folder: 'knowledge/metrics' }).map((h) => h.path)).toEqual(['Knowledge/Metrics/Burn multiple.md'])
    expect(v.searchLexical('burn', { folder: 'Projects' })).toEqual([])
  })
  it('respects the limit', () => {
    expect(v.searchLexical('the a0 b0 c0 d0 e0', { limit: 2 })).toHaveLength(2)
  })
  it('shows the most recently changed notes for an empty query', () => {
    expect(v.searchLexical('', { limit: 3 })).toHaveLength(3)
    expect(v.searchLexical('', { limit: 1 })[0].path).toBe('Daily/2026-12-01.md')
  })
  it('puts a note first when the query is its title', () => {
    expect(top('Long note')).toBe('Projects/Long note.md')
  })
  it('returns the fields Ensemble expects, and more', () => {
    const h = v.searchLexical('burn multiple')[0]
    expect(h).toMatchObject({ path: 'Knowledge/Metrics/Burn multiple.md', title: 'Burn multiple', folder: 'Knowledge/Metrics', type: 'neuron' })
    expect(typeof h.snippet).toBe('string')
    expect(h.score).toBeGreaterThan(0)
  })
  it('survives queries full of search syntax', () => {
    expect(() => v.searchLexical('"unbalanced AND (OR NOT * ^ : - title:')).not.toThrow()
    expect(() => v.searchLexical("it's 100% {weird} [[link]] <tag>")).not.toThrow()
  })
})

describe('hybrid search', () => {
  const fx = fixture({
    'Chats/Optimize network.md': `# Optimize network\n\n## Why it feels slow\n\nThe machine is slow on Wi-Fi. ${filler('n')}`,
    'Chats/Why no sales.md': `# Why no sales\n\nWhy does nobody buy. Ada asked why. ${filler('s')}`,
    'Garage/Car notes.md': `# Car notes\n\nThe car needs new tyres. ${filler('t')}`,
  })
  afterAll(() => fx.cleanup())

  it('is lexical until vectors exist, then uses both', async () => {
    const toy = new ToyEmbedder()
    const v = fx.open({ embedder: toy })
    expect(v.semanticReady).toBe(false)
    // No shared words with the target: lexical search is led astray by "why" and "Ada".
    const q = "why is Ada's pc sluggish"
    expect((await v.search(q))[0].path).toBe('Chats/Why no sales.md')
    await expect(v.search(q, { mode: 'semantic' })).rejects.toThrow(/vectors/)

    const r = await v.embed()
    expect(r.embedded).toBe(v.stats().chunks)
    expect(v.semanticReady).toBe(true)
    expect((await v.search(q, { mode: 'semantic' }))[0].path).toBe('Chats/Optimize network.md')
    expect((await v.search('automobile tyres'))[0].path).toBe('Garage/Car notes.md')
    expect((await v.search(q, { mode: 'lexical' }))[0].path).toBe('Chats/Why no sales.md')
    expect((await v.search(q, { mode: 'semantic', folder: 'Garage' })).map((h) => h.path)).toEqual(['Garage/Car notes.md'])
  })

  it('makes vectors only for text that changed', async () => {
    const toy = new ToyEmbedder()
    const v = fx.open({ embedder: toy })
    expect((await v.embed()).embedded).toBe(0)
    fx.put('Garage/Car notes.md', `# Car notes\n\nThe vehicle needs new brakes. ${filler('t')}`)
    v.rescan()
    expect(v.pendingTexts()).toHaveLength(1)
    expect(v.pendingTexts()[0].text.startsWith('Garage/Car notes > Car notes\n')).toBe(true)
    expect((await v.embed()).embedded).toBe(1)
    expect((await v.search('automobile brakes', { mode: 'semantic' }))[0].path).toBe('Garage/Car notes.md')
  })

  it('keeps vectors through a rebuild of the index', async () => {
    const v = fx.open({ embedder: new ToyEmbedder(), rebuild: true })
    expect(v.lastScan.added).toBe(3)
    expect(v.pendingTexts()).toHaveLength(0)
    expect(v.semanticReady).toBe(true)
  })
})

describe('fusion and snippets', () => {
  it('adds weighted reciprocal ranks', () => {
    const a = [{ noteId: 1, score: 9 }, { noteId: 2, score: 8 }]
    const b = [{ noteId: 2, score: 0.9, chunkId: 7 }, { noteId: 3, score: 0.8 }]
    const out = fuse([{ items: a, weight: 1 }, { items: b, weight: 1 }], 60)
    expect(out.map((r) => r.noteId)).toEqual([2, 1, 3])
    expect(out[0].chunkId).toBe(7)
    expect(fuse([{ items: a, weight: 1 }, { items: b, weight: 3 }], 60).map((r) => r.noteId)).toEqual([2, 3, 1])
  })
  it('cuts a readable excerpt around the first query word', () => {
    const text = `${'intro '.repeat(60)}The **burn multiple** is [[Metrics/ARR|ARR]] over burn. ${'outro '.repeat(60)}`
    const s = snippet(text, ['burn'])
    expect(s).toContain('The burn multiple is ARR over burn.')
    expect(s.startsWith('…')).toBe(true)
    expect(s.endsWith('…')).toBe(true)
    expect(s.length).toBeLessThan(240)
  })
})
