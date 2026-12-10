import { describe, expect, it } from 'vitest'
import type { CortexTumor, CortexTumorResult } from '@shared/cortex-types'
import { confidenceOf, confidenceWord, describeAction, diffLines, diffStats, diffWords, evidenceOpens, foldDiff, hasRewire, kindLabel, lineOfQuote, linkKey, lookedText, oneLine, openTumors, orderTumors, plainRefusal, rewireSelection, withTumor } from '../diagnose/model'

const tumor = (id: string, over: Partial<CortexTumor> = {}): CortexTumor => ({
  id,
  path: `Notes/${id}.md`,
  title: id,
  kind: 'outdated',
  likelihood: 0.7,
  confidence: 'likely',
  why: 'It is old. It leads agents astray.',
  evidence: [],
  rewriteHint: 'Say what is true now.',
  state: 'open',
  diagnosisId: 'd1',
  at: 1,
  ...over,
})

describe('tumor cards', () => {
  it('puts the most likely open ones first and the handled ones last', () => {
    const list = [tumor('a', { likelihood: 0.5 }), tumor('b', { likelihood: 0.9, state: 'removed' }), tumor('c', { likelihood: 0.8 }), tumor('d', { likelihood: 0.95, state: 'dismissed' })]
    expect(orderTumors(list).map((t) => t.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(openTumors(list).map((t) => t.id)).toEqual(['a', 'c'])
  })

  it('says "likely" from 0.65 up and "possible" below, and never "certain"', () => {
    expect(confidenceOf({ likelihood: 0.66, confidence: undefined as never })).toBe('likely')
    expect(confidenceOf({ likelihood: 0.5, confidence: undefined as never })).toBe('possible')
    expect(confidenceWord({ likelihood: 0.99, confidence: 'likely' })).toBe('Likely')
    for (const l of [0, 0.3, 0.64, 0.65, 0.99, 1]) expect(confidenceWord({ likelihood: l, confidence: undefined as never })).not.toMatch(/certain/i)
  })

  it('names every kind in plain words', () => {
    expect(['misleading', 'outdated', 'contradicts', 'duplicate', 'bad-link', 'thin', 'noise'].map((k) => kindLabel(k as never))).toEqual(['Misleading', 'Outdated', 'Contradicts', 'Duplicate', 'Bad link', 'Thin', 'Noise'])
  })

  it('keeps the first sentence of a reason for the hover line, cut at a limit', () => {
    expect(oneLine('It is old. It leads agents astray.')).toBe('It is old.')
    expect(oneLine('x'.repeat(300), 20)).toHaveLength(20)
    expect(oneLine('No full stop here')).toBe('No full stop here')
  })

  it('replaces a tumor in place after an action, and adds an unknown one', () => {
    const list = [tumor('a'), tumor('b')]
    const next = withTumor(list, tumor('a', { state: 'removed' }))
    expect(next.map((t) => t.state)).toEqual(['removed', 'open'])
    expect(withTumor(list, tumor('z')).map((t) => t.id)).toEqual(['a', 'b', 'z'])
  })
})

describe('evidence', () => {
  it('offers to open the chat, show the quoted line, and open the other note', () => {
    expect(evidenceOpens({ kind: 'read-in-bad-chat', text: 't', chatId: 'c1' })).toEqual([{ kind: 'chat', chatId: 'c1' }])
    expect(evidenceOpens({ kind: 'quote', text: 't', quote: 'Use 12 fps', path: 'Other.md' })).toEqual([{ kind: 'quote', quote: 'Use 12 fps' }, { kind: 'note', path: 'Other.md' }])
    expect(evidenceOpens({ kind: 'stale', text: 'Old' })).toEqual([])
  })

  it('finds the line of a quote in the note, even when only its first line matches', () => {
    const note = '---\ntitle: X\n---\n# Heading\n\nAlways render at 12 fps.\nSecond line.\n'
    expect(lineOfQuote(note, 'Always render at 12 fps.')).toBe(5)
    expect(lineOfQuote(note, 'Always render at 12 fps.\nSomething else')).toBe(5)
    expect(lineOfQuote(note, 'not in the note')).toBeNull()
    expect(lineOfQuote(note, '   ')).toBeNull()
  })
})

describe('the rewrite diff', () => {
  it('shows added and removed lines and keeps the shared start and end', () => {
    const d = diffLines('one\ntwo\nthree\nfour', 'one\n2\nthree\nfour\nfive')
    expect(d.map((l) => `${l.type[0]}:${l.text}`)).toEqual(['s:one', 'd:two', 'a:2', 's:three', 's:four', 'a:five'])
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 })
  })

  it('finds no change in identical texts', () => {
    expect(diffStats(diffLines('a\nb', 'a\nb'))).toEqual({ added: 0, removed: 0 })
  })

  it('marks the words that changed inside a changed line', () => {
    const w = diffWords('Render at 12 frames per second.', 'Render at 30 frames per second.')
    expect(w.old.filter((p) => p.type === 'del').map((p) => p.text)).toEqual(['12'])
    expect(w.new.filter((p) => p.type === 'add').map((p) => p.text)).toEqual(['30'])
    expect(w.old.map((p) => p.text).join('')).toBe('Render at 12 frames per second.')
  })

  it('folds long unchanged stretches and keeps two lines of context around a change', () => {
    const before = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n')
    const after = before.replace('line 15', 'LINE 15')
    const rows = foldDiff(diffLines(before, after), 2)
    expect(rows.filter((r) => r.type === 'gap').map((r) => (r as { text: string }).text)).toEqual(['13 unchanged lines', '12 unchanged lines'])
    expect(rows.filter((r) => r.type === 'del' || r.type === 'add')).toHaveLength(2)
  })

  it('does not freeze on a big rewrite', () => {
    const a = Array.from({ length: 3000 }, (_, i) => `old ${i}`).join('\n')
    const b = Array.from({ length: 3000 }, (_, i) => `new ${i}`).join('\n')
    const t = Date.now()
    const d = diffLines(a, b)
    expect(Date.now() - t).toBeLessThan(2000)
    expect(diffStats(d)).toEqual({ added: 3000, removed: 3000 })
  })
})

describe('rewire', () => {
  const t = tumor('a', {
    rewire: { cut: [{ source: 'A.md', target: 'B.md' }, { source: 'A.md', target: 'C.md' }], add: [{ source: 'A.md', target: 'D.md', why: 'Current note' }] },
  })

  it('sends only what is still ticked', () => {
    const cut = new Set([linkKey({ source: 'A.md', target: 'C.md' })])
    const add = new Set<string>()
    expect(rewireSelection(t, cut, add)).toEqual({ cut: [{ source: 'A.md', target: 'C.md' }], add: [] })
    expect(rewireSelection(t, new Set(t.rewire!.cut.map(linkKey)), new Set(t.rewire!.add.map(linkKey)))).toEqual({ cut: t.rewire!.cut, add: [{ source: 'A.md', target: 'D.md' }] })
  })

  it('knows when there is nothing to rewire', () => {
    expect(hasRewire(t)).toBe(true)
    expect(hasRewire(tumor('b'))).toBe(false)
    expect(hasRewire(tumor('c', { rewire: { cut: [], add: [] } }))).toBe(false)
  })
})

describe('what an action says', () => {
  const ok = (extra: Partial<CortexTumorResult> = {}): CortexTumorResult => ({ tumor: tumor('a'), ...extra })

  it('says "Saved" for a rewrite and a rewire', () => {
    expect(describeAction('apply-rewrite', ok())).toEqual({ ok: true, text: 'Saved. The note now has your version.' })
    expect(describeAction('apply-rewire', ok()).text).toMatch(/^Saved/)
  })

  it('says a refusal in plain words, starting with "Refused:"', () => {
    expect(describeAction('apply-rewrite', ok({ refused: 'The note changed meanwhile (hash mismatch).' }))).toEqual({ ok: false, text: 'Refused: the note changed meanwhile, reopen it' })
    expect(describeAction('propose-rewrite', ok({ refused: 'No model is available' })).text).toBe('Refused: no model is available. Nothing was changed')
    expect(describeAction('remove', null, 'Boom').text).toBe('Refused: boom')
    expect(plainRefusal('Cannot be edited.')).toBe('cannot be edited')
  })

  it('shows a partly done rewire as the engine says it', () => {
    expect(describeAction('apply-rewire', ok({ refused: 'Partly done: 2 links were cut; the third note changed meanwhile.' }))).toEqual({ ok: false, text: 'Partly done: 2 links were cut; the third note changed meanwhile.' })
  })

  it('says removing is reversible, and restoring puts it back', () => {
    expect(describeAction('remove', ok()).text).toMatch(/restore/);
    expect(describeAction('restore', ok()).text).toMatch(/back where it was/)
    expect(describeAction('dismiss', ok()).ok).toBe(true)
  })

  it('reports an answer with nothing in it as nothing happening', () => {
    expect(describeAction('remove', null)).toEqual({ ok: false, text: 'Nothing happened.' })
  })
})

describe('how the look was done', () => {
  it('says what was read, and whether a model weighed it', () => {
    expect(lookedText({ chats: 38, chatsWithSymptom: 6, notes: 97, judged: true })).toBe('Looked at 38 chats (6 where this went wrong) and 97 notes. A model weighed the evidence.')
    expect(lookedText({ chats: 0, chatsWithSymptom: 0, notes: 1, judged: false })).toBe('Looked at no chats and 1 note. No model was available, so this is the evidence only.')
  })
})
