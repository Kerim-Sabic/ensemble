import { describe, expect, it } from 'vitest'
import type { CortexAcceptResult, CortexGraphNode, CortexResortReport } from '@shared/cortex-types'
import { DAYS_WORDS, DEFAULT_DIAGNOSE, DEFAULT_REWIRE, toEngine } from '../resort/options'
import { acceptPlan, acceptQuestion, applyReport, batchSentence, groupBySource, strongSummary, colourDistance, describeAccept, describeUndo, undonePairs, legendShapes, lobeName, luminance, onDark, openSuggestions, pairKey, plainReason, noStrongText, resultSentences, unassigned } from '../resort/model'
import { fromCortexGraph } from '../fromCortex'
import { plainError, wasStopped } from '../plainError'
import { keptPositions, placementKey } from '../positions'
import { colorKey } from '../ops'

const node = (id: string, extra: Partial<CortexGraphNode> = {}): CortexGraphNode => ({ id, title: id.replace(/\.md$/, ''), folder: '', tags: [], links: 0, inlinks: 0, ...extra })

const report = (over: Partial<CortexResortReport> = {}): CortexResortReport => ({
  at: 1,
  elapsedMs: 3000,
  notes: 4,
  mode: 'meaning',
  placed: { total: 4, wasUnplaced: 2, byNote: 2, byLinks: 1, byMeaning: 1 },
  regions: [],
  topics: [],
  placements: [
    { path: 'a.md', region: 'Temporal lobe (semantic memory)', confidence: 1, source: 'note', topic: 't1' },
    { path: 'b.md', region: 'Prefrontal cortex (plans, decisions and projects)', confidence: 0.8, source: 'meaning', topic: 't1' },
    { path: 'c.md', region: 'Hippocampus (episodic memory)', confidence: 0.6, source: 'links', topic: 't2' },
  ],
  suggestions: [],
  orphans: [],
  duplicates: [],
  missing: [],
  ...over,
})

describe('applyReport', () => {
  const nodes = [
    node('a.md', { region: 'Visual cortex (visual)' }),
    node('b.md'),
    node('c.md'),
    node('d.md'),
    node('ghost', { ghost: true }),
  ]

  it("gives a note without a region the lobe the Rewire chose, and never overrides the note's own region", () => {
    const out = applyReport(nodes, report())
    expect(out.find((n) => n.id === 'a.md')!.region).toBe('Visual cortex (visual)')
    expect(out.find((n) => n.id === 'a.md')!.sortedRegion).toBeUndefined()
    expect(out.find((n) => n.id === 'b.md')!.sortedRegion).toBe('Prefrontal cortex (plans, decisions and projects)')
    expect(out.find((n) => n.id === 'c.md')!.sortedRegion).toBe('Hippocampus (episodic memory)')
    expect(out.find((n) => n.id === 'c.md')!.topic).toBe('t2')
  })

  it('leaves notes the report does not know, and ghosts, as they are', () => {
    const out = applyReport(nodes, report())
    expect(out.find((n) => n.id === 'd.md')).toBe(nodes[3])
    expect(out.find((n) => n.id === 'ghost')).toBe(nodes[4])
  })

  it('returns the very same array when there is no report or nothing changes (no new scene)', () => {
    expect(applyReport(nodes, null)).toBe(nodes)
    const once = applyReport(nodes, report())
    expect(applyReport(once, report())).toBe(once)
  })

  it('reaches the brain: a sorted region is the note region, marked as sorted, and its topic is kept', () => {
    const g = fromCortexGraph(applyReport(nodes, report()), [])
    const b = g.nodes.find((n) => n.id === 'b.md')!
    expect(b.region).toBe('Prefrontal cortex')
    expect(b.regionSorted).toBe(true)
    expect(b.topic).toBe('t1')
    const a = g.nodes.find((n) => n.id === 'a.md')!
    expect(a.regionSorted).toBeUndefined()
    expect(a.region).toBe('Visual cortex')
  })
})

describe('unassigned: before and after', () => {
  it('counts the notes with no region of their own, before and after the report', () => {
    const nodes = [node('a.md', { region: 'X' }), node('b.md'), node('c.md'), node('d.md'), node('g', { ghost: true })]
    expect(unassigned(nodes, report())).toEqual({ notes: 4, before: 3, after: 1 })
    expect(unassigned(nodes, null)).toEqual({ notes: 4, before: 3, after: 3 })
  })

  it('does not count a note the Rewire only confirmed (its own region) as newly placed', () => {
    const nodes = [node('a.md'), node('b.md')]
    const r = report({ placements: [{ path: 'a.md', region: 'X', confidence: 1, source: 'note', topic: 't' }] })
    expect(unassigned(nodes, r).after).toBe(2)
  })
})

describe('the result in plain words', () => {
  it('says what happened, with the numbers', () => {
    const r = report({ notes: 97, placed: { total: 97, wasUnplaced: 67, byNote: 30, byLinks: 20, byMeaning: 41 }, suggestions: Array.from({ length: 23 }, (_, i) => ({ source: `s${i}`, target: `t${i}`, score: 0.7, why: 'x' })), duplicates: [{ a: 'a', b: 'b', score: 0.9 }, { a: 'c', b: 'd', score: 0.9 }, { a: 'e', b: 'f', score: 0.9 }], missing: Array.from({ length: 12 }, (_, i) => ({ target: `m${i}`, from: [] })) })
    expect(resultSentences(r, { notes: 97, before: 67, after: 6 })).toEqual([
      'Placed 97 notes.',
      '67 notes had no region of their own; 61 now sit in one.',
      '23 better links found.',
      '3 notes look duplicated.',
      '12 notes are linked to but missing.',
    ])
  })

  it('is honest when nothing was found, and says when the meaning model was not used', () => {
    const s = resultSentences(report({ placed: { total: 4, wasUnplaced: 0, byNote: 4, byLinks: 0, byMeaning: 0 }, mode: 'words' }), { notes: 4, before: 0, after: 0 })
    expect(s).toContain('Every note already had its own region.')
    expect(s).toContain('No better links found.')
    expect(s.join(' ')).toMatch(/words the notes share/)
    expect(s.join(' ')).not.toMatch(/duplicated|missing/)
  })

  it('uses the singular', () => {
    const s = resultSentences(report({ placed: { total: 1, wasUnplaced: 1, byNote: 0, byLinks: 1, byMeaning: 0 }, duplicates: [{ a: 'a', b: 'b', score: 0.9 }], missing: [{ target: 'm', from: [] }], suggestions: [{ source: 'a', target: 'b', score: 0.9, why: '' }] }), { notes: 1, before: 1, after: 0 })
    expect(s).toEqual(['Placed 1 note.', '1 note had no region of their own; 1 now sits in one.', '1 better link found.', '1 note looks duplicated.', '1 note is linked to but missing.'])
  })

  it('names the lobe without its bracket', () => {
    expect(lobeName('Prefrontal cortex (plans, decisions and projects)')).toBe('Prefrontal cortex')
    expect(lobeName('Cerebellum')).toBe('Cerebellum')
  })
})

describe('suggested links and the accept flow', () => {
  const sug = (s: string, t: string, score: number) => ({ source: s, target: t, score, why: 'because' })
  const r = report({ suggestions: [sug('a', 'b', 0.7), sug('c', 'd', 0.95), sug('c', 'e', 0.9), sug('f', 'g', 0.85), sug('h', 'i', 0.84)] })

  it('lists the strongest first and hides the ones already handled', () => {
    const done = new Set([pairKey('c', 'd')])
    expect(openSuggestions(r, done).map((s) => s.target)).toEqual(['e', 'g', 'i', 'b'])
  })

  it('"Accept all above 85%" counts exactly the links and the different notes that get a line appended', () => {
    const plan = acceptPlan(openSuggestions(r, new Set()), 0.85)
    expect(plan.pairs).toEqual([{ source: 'c', target: 'd' }, { source: 'c', target: 'e' }, { source: 'f', target: 'g' }])
    expect(plan.notes).toBe(2)
    const q = acceptQuestion(plan, 0.85)
    expect(q).toContain('3 links')
    expect(q).toContain('2 notes')
    expect(q).toContain('85%')
  })

  it('says what was written and what was refused and why', () => {
    const res: CortexAcceptResult = { batch: 'b1', written: 2, refused: [{ source: 'Ideas/Pricing.md', target: 'Plans/Yearly.md', reason: 'The note changed meanwhile (hash differs)' }, { source: 'a.md', target: 'b.md', reason: 'The link is already there' }] }
    const s = describeAccept(res)
    expect(s.ok).toBe(false)
    expect(s.batch).toBe('b1')
    expect(s.headline).toBe('Added 2 links. 2 links not added.')
    expect(s.refused[0].text).toBe('Pricing → Yearly: the note changed meanwhile, open it again and retry')
    expect(s.refused[1].text).toBe('a → b: the link is already there')
  })

  it('a clean accept is ok; nothing written says so', () => {
    expect(describeAccept({ batch: 'b', written: 1, refused: [] })).toMatchObject({ ok: true, batch: 'b', headline: 'Added 1 link.' })
    expect(describeAccept({ batch: 'b', written: 0, refused: [] })).toMatchObject({ headline: 'Nothing was written.', batch: '' })
    expect(plainReason('Cannot be edited')).toBe('cannot be edited')
  })
})

describe('undoing a batch of links', () => {
  it('says what was taken back, and which notes were left alone because they changed', () => {
    expect(describeUndo({ undone: 3, refused: [] })).toMatchObject({ ok: true, headline: 'Took back 3 links.' })
    const s = describeUndo({ undone: 2, refused: [{ source: 'Plans/Yearly.md', reason: 'The note changed since' }] })
    expect(s.ok).toBe(false)
    expect(s.headline).toBe('Took back 2 links. 1 note left alone.')
    expect(s.refused[0].text).toBe('Yearly: the note changed meanwhile, open it again and retry')
    expect(describeUndo({ undone: 0, refused: [] }).headline).toBe('Nothing was taken back.')
  })

  it('makes only the links whose note was not refused suggestions again', () => {
    const pairs = [{ source: 'a.md', target: 'b.md' }, { source: 'c.md', target: 'd.md' }]
    expect(undonePairs(pairs, { undone: 1, refused: [{ source: 'c.md', reason: 'changed' }] })).toEqual([pairs[0]])
  })
})

describe('colours that stay readable', () => {
  it('lifts a colour that is too dark for the dark brain, and leaves a bright one', () => {
    expect(luminance(onDark('#1a2b6b'))).toBeGreaterThanOrEqual(0.2)
    expect(onDark('#ffd43b')).toBe('#ffd43b')
  })

  it('measures how different two colours look, also to people who see red and green alike', () => {
    expect(colourDistance('#ff0000', '#ff0000')).toBe(0)
    expect(colourDistance('#e03131', '#2f9e44')).toBeLessThan(colourDistance('#e03131', '#1971c2'))
    expect(colourDistance('#e03131', '#2f9e44')).toBeLessThan(40)
  })

  it('gives a topic whose colour is close to another topic another shape, so colour is not the only cue', () => {
    const topics = [{ id: 'a', color: '#e03131' }, { id: 'b', color: '#2f9e44' }, { id: 'c', color: '#4dabf7' }, { id: 'd', color: '#e03232' }]
    const shapes = legendShapes(topics)
    expect(shapes.get('a')).toBe(0)
    expect(shapes.get('d')).not.toBe(0)
    expect(shapes.get('c')).toBe(0)
    // Far apart colours keep the plain disc.
    expect(legendShapes([{ id: 'x', color: '#ffd43b' }, { id: 'y', color: '#4dabf7' }]).get('y')).toBe(0)
  })
})

describe('topic colouring and positions', () => {
  it('colours by topic, with a key for notes that have none', () => {
    const g = fromCortexGraph([node('a.md', { topic: 't1' }), node('b.md')], [])
    expect(colorKey(g.nodes[0], 'topic')).toBe('t1')
    expect(colorKey(g.nodes[1], 'topic')).toBe('(no topic)')
  })

  it('keeps the position of every note whose lobe did not change, and places only the others again', () => {
    const before = fromCortexGraph([node('a.md', { region: 'Temporal lobe' }), node('b.md'), node('c.md')], [])
    const wasKeys = new Map(before.nodes.map((n) => [n.id, placementKey(n)]))
    const was = Object.fromEntries(wasKeys)
    const positions = { 'a.md': [1, 2, 3], 'b.md': [4, 5, 6], 'c.md': [7, 8, 9] }
    // After the Rewire b has a lobe; a and c are as they were.
    const after = fromCortexGraph(applyReport([node('a.md', { region: 'Temporal lobe' }), node('b.md'), node('c.md')], report({ placements: [{ path: 'b.md', region: 'Prefrontal cortex (x)', confidence: 0.9, source: 'meaning', topic: 't' }] })), [])
    const kept = keptPositions(positions, was, new Map(after.nodes.map((n) => [n.id, placementKey(n)])))
    expect([...kept.keys()].sort()).toEqual(['a.md', 'c.md'])
    expect(kept.get('a.md')).toEqual([1, 2, 3])
  })
})

describe('the one bold step: apply the strong links', () => {
  const sug = (s: string, t: string, score: number) => ({ source: s, target: t, score, why: 'because' })
  const open = openSuggestions(report({ suggestions: [sug('Pricing.md', 'Yearly plans.md', 0.95), sug('Pricing.md', 'Tiers.md', 0.9), sug('Launch.md', 'Pricing.md', 0.88), sug('Misc.md', 'Pricing.md', 0.6)] }), new Set())
  const name = (p: string): string => p.replace(/\.md$/, '')

  it('says in plain words what is added, and to how many notes', () => {
    const plan = acceptPlan(open, 0.85)
    expect(plan.pairs).toHaveLength(3)
    expect(strongSummary(plan)).toBe('A [[link]] line is added to the end of 2 notes. Nothing else in them changes.')
    expect(strongSummary({ pairs: [1], notes: 1 })).toBe('A [[link]] line is added to the end of 1 note. Nothing else in it changes.')
  })

  it('lists which note gets which links, the most links first', () => {
    const g = groupBySource(acceptPlan(open, 0.85).pairs, name)
    expect(g.map((x) => [x.name, x.targets])).toEqual([['Pricing', ['Yearly plans', 'Tiers']], ['Launch', ['Pricing']]])
  })

  it('says what the last batch did, for the Undo that stays in the panel', () => {
    expect(batchSentence({ pairs: acceptPlan(open, 0.85).pairs })).toBe('Added 3 links to 2 notes.')
    expect(batchSentence({ pairs: [{ source: 'a', target: 'b' }] })).toBe('Added 1 link to 1 note.')
  })
})

describe('what the person can set', () => {
  it('turns Rewire choices into engine options, leaving the engine default alone when balanced', () => {
    expect(toEngine(DEFAULT_REWIRE)).toEqual({ keep: true, maxSuggestions: 100 })
    expect(toEngine({ strength: 'strict', most: 50, keep: true })).toEqual({ keep: true, maxSuggestions: 50, minScore: 0.8 })
    expect(toEngine({ strength: 'loose', most: 200, keep: false })).toEqual({ keep: false, maxSuggestions: 200, minScore: 0.5 })
  })

  it('names how far back Diagnose looks in plain words', () => {
    expect(DEFAULT_DIAGNOSE.days).toBe(90)
    expect(Object.values(DAYS_WORDS)).toEqual(['Week', 'Month', '3 months', 'Year'])
  })
})

describe('errors from across the bridge', () => {
  it("shows only the engine's sentence, not Electron's prefix", () => {
    expect(plainError(new Error("Error invoking remote method 'ensemble': Error: Rewire could not finish: the library is empty."), 'x')).toBe('Rewire could not finish: the library is empty.')
    expect(plainError(new Error('A diagnosis is already under way.'), 'x')).toBe('A diagnosis is already under way.')
    expect(plainError(null, 'It did not work.')).toBe('It did not work.')
  })

  it('knows a stopped run is not an error to show', () => {
    expect(wasStopped(new Error("Error invoking remote method 'ensemble': Error: Rewire was stopped. Nothing was kept."))).toBe(true)
    expect(wasStopped(new Error('Rewire could not finish: x'))).toBe(false)
  })
})

describe('why there is no one-click Apply', () => {
  it('says plainly why when only words were compared, and what to do', () => {
    const t = noStrongText(report({ mode: 'words' }), 100, 0.85)
    expect(t).toMatch(/100 links look useful, but none is sure enough to add in one click/)
    expect(t).toMatch(/Search by meaning is not ready, so Cortex could only compare shared words/)
    expect(t).toMatch(/Add the ones you like below, or Rewire again once it is ready/)
    expect(t).not.toMatch(/meaning model|embedding/i)
  })
  it('names the bar when search by meaning was on', () => {
    expect(noStrongText(report({ mode: 'meaning' }), 1, 0.85)).toBe('1 link looks useful, but none is sure enough to add in one click (every one scores under 85%). Add the ones you like one by one below.')
  })
})
