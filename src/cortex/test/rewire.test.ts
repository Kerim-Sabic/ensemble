import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  LOBES,
  RewireCancelled,
  TOPIC_COLOURS,
  acceptLinks,
  contrast,
  linkTextFor,
  loadKept,
  lobeKeyOf,
  lobePhrases,
  noteVectors,
  notesOf,
  organize,
  prototypesFrom,
  rewire,
  saveKept,
  undoLinks,
  wiredTo,
  type OrganizeResult,
} from '../organize'
import type { CortexResortReport } from '../../shared/cortex-types'
import { ToyEmbedder, fixture } from './helpers'
import { REWIRE_NOTES } from './rewire-fixture'

const FILES = REWIRE_NOTES.map((n) => ({ path: n.path, raw: n.text }))
const NOTES = notesOf(FILES)
const label = new Map(REWIRE_NOTES.map((n) => [n.path, n]))

const made: string[] = []
/** The fixture library on disk, in a folder of its own. */
function onDisk(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-rewire-'))
  made.push(root)
  for (const n of REWIRE_NOTES) {
    fs.mkdirSync(path.dirname(path.join(root, n.path)), { recursive: true })
    fs.writeFileSync(path.join(root, n.path), n.text)
  }
  return root
}
afterAll(() => {
  for (const d of made) fs.rmSync(d, { recursive: true, force: true })
})

/** Of the notes labelled by hand, the share placed in the lobe they were labelled with. */
function precision(report: CortexResortReport, only: (n: (typeof REWIRE_NOTES)[number]) => boolean = () => true): { right: number; of: number; share: number } {
  let right = 0
  let of = 0
  for (const p of report.placements) {
    const l = label.get(p.path)
    if (!l || !l.lobe || p.source === 'note' || !only(l)) continue
    of++
    if (lobeKeyOf(p.region) === l.lobe) right++
  }
  return { right, of, share: right / of }
}

const same = (r: CortexResortReport): unknown => ({ ...r, at: 0, elapsedMs: 0 })
const words = await organize({ notes: NOTES })

describe('rewire: the fixture library', () => {
  it('is big enough and labelled', () => {
    expect(REWIRE_NOTES.length).toBeGreaterThanOrEqual(120)
    expect(new Set(REWIRE_NOTES.map((n) => n.path)).size).toBe(REWIRE_NOTES.length)
    for (const l of LOBES.slice(0, -1)) expect(REWIRE_NOTES.filter((n) => n.lobe === l.key).length, l.key).toBeGreaterThanOrEqual(12)
    expect(NOTES.filter((n) => n.region).length).toBe(4)
  })
})

describe('rewire: by words (no vectors)', () => {
  const r = words.report

  it('places every note, and lists every lobe', () => {
    expect(r.mode).toBe('words')
    expect(r.notes).toBe(NOTES.length)
    expect(r.placements.map((p) => p.path).sort()).toEqual(NOTES.map((n) => n.path).sort())
    for (const p of r.placements) {
      expect(p.region.length).toBeGreaterThan(3)
      expect(p.confidence).toBeGreaterThanOrEqual(0)
      expect(p.confidence).toBeLessThanOrEqual(1)
      expect(r.regions.some((x) => x.region === p.region)).toBe(true)
      expect(r.topics.some((t) => t.id === p.topic)).toBe(true)
    }
    for (const l of LOBES) expect(r.regions.some((x) => lobeKeyOf(x.region) === l.key), l.key).toBe(true)
    expect(r.regions.reduce((n, x) => n + x.notes, 0)).toBe(NOTES.length)
    expect(r.placed.total).toBe(NOTES.length)
    expect(r.placed.byNote + r.placed.byLinks + r.placed.byMeaning).toBe(NOTES.length)
    expect(r.placed.wasUnplaced).toBe(NOTES.length - 4)
  })

  it("keeps a note's own brain_region, under the name the note gave it", () => {
    for (const n of NOTES.filter((x) => x.region)) {
      const p = r.placements.find((x) => x.path === n.path)!
      expect(p.source).toBe('note')
      expect(p.region).toBe(n.region)
      expect(p.confidence).toBe(1)
    }
    // The library's own name for a lobe is the one used for the notes Rewire puts there.
    expect(r.regions.some((x) => x.region === 'Prefrontal cortex (decisions)')).toBe(true)
    expect(r.regions.some((x) => x.region === LOBES[0].region)).toBe(false)
    // A region that is none of the lobes stays as it is.
    expect(r.regions.find((x) => x.region === 'Amygdala (threat detection)')?.notes).toBeGreaterThanOrEqual(1)
  })

  it('puts clearly themed notes in the right lobe', () => {
    const all = precision(r)
    const told = precision(r, (n) => !n.neutral)
    const neutral = precision(r, (n) => n.neutral)
    console.log(`rewire by words: precision ${all.right}/${all.of} = ${all.share.toFixed(2)}; folder or type says it ${told.right}/${told.of} = ${told.share.toFixed(2)}; only the words say it ${neutral.right}/${neutral.of} = ${neutral.share.toFixed(2)}`)
    expect(told.share).toBeGreaterThanOrEqual(0.9)
    expect(all.share).toBeGreaterThanOrEqual(0.7)
  })

  it('finds topics, names them from the notes and colours them apart', () => {
    expect(r.topics.length).toBeGreaterThanOrEqual(6)
    expect(r.topics.length).toBeLessThanOrEqual(14)
    expect(r.topics.reduce((n, t) => n + t.notes, 0)).toBe(NOTES.length)
    expect(new Set(r.topics.map((t) => t.id)).size).toBe(r.topics.length)
    expect(new Set(r.topics.map((t) => t.name.toLowerCase())).size).toBe(r.topics.length)
    expect(new Set(r.topics.map((t) => t.color)).size).toBe(r.topics.length)
    for (const t of r.topics) {
      const n = t.name.split(' ').filter((w) => w !== 'and').length
      expect(n, t.name).toBeGreaterThanOrEqual(2)
      expect(n, t.name).toBeLessThanOrEqual(4)
      expect(t.name[0]).toBe(t.name[0].toUpperCase())
      expect(t.terms.length).toBeGreaterThan(0)
      expect(r.regions.some((x) => x.region === t.region)).toBe(true)
    }
    console.log('rewire topics: ' + r.topics.map((t) => `${t.name} (${t.notes})`).join(' · '))
  })

  it('uses colours that read in light and in dark', () => {
    for (const c of [...TOPIC_COLOURS.map((x) => x.hex), ...LOBES.map((l) => l.color), ...r.regions.map((x) => x.color), ...r.topics.map((t) => t.color)]) {
      expect(c).toMatch(/^#[0-9a-f]{6}$/)
      expect(contrast(c, '#ffffff'), c).toBeGreaterThanOrEqual(3)
      expect(contrast(c, '#111315'), c).toBeGreaterThanOrEqual(3)
    }
    expect(new Set(TOPIC_COLOURS.map((x) => x.hex)).size).toBe(TOPIC_COLOURS.length)
  })

  it('suggests links the notes do not have, strongest first, each with a reason', () => {
    expect(r.suggestions.length).toBeGreaterThanOrEqual(30)
    const linked = new Set<string>()
    for (const n of NOTES) for (const t of n.links) linked.add(`${n.path}\n${t}`)
    const seen = new Set<string>()
    r.suggestions.forEach((s, i) => {
      expect(s.source).not.toBe(s.target)
      expect(linked.has(`${s.source}\n${s.target}`) || linked.has(`${s.target}\n${s.source}`), `${s.source} -> ${s.target}`).toBe(false)
      const key = [s.source, s.target].sort().join('\n')
      expect(seen.has(key)).toBe(false)
      seen.add(key)
      expect(s.score).toBeGreaterThanOrEqual(0.35)
      expect(s.score).toBeLessThanOrEqual(1)
      if (i) expect(s.score).toBeLessThanOrEqual(r.suggestions[i - 1].score)
      expect(s.why).toMatch(/^[A-Z].+\.$/)
      expect(s.why).not.toMatch(/undefined|NaN|\[object/)
    })
  })

  it('respects the bar and the cap it is given', async () => {
    const strict = (await organize({ notes: NOTES, opts: { minScore: 0.6, maxSuggestions: 7 } })).report
    expect(strict.suggestions.length).toBeLessThanOrEqual(7)
    for (const s of strict.suggestions) expect(s.score).toBeGreaterThanOrEqual(0.6)
  })

  it('gives every orphan its best one to three links', () => {
    const linkedTo = new Set(NOTES.flatMap((n) => n.links))
    const orphans = NOTES.filter((n) => !n.links.length && !linkedTo.has(n.path)).map((n) => n.path)
    expect(orphans.length).toBeGreaterThanOrEqual(12)
    expect(r.orphans.map((o) => o.path).sort()).toEqual(orphans.sort())
    let helped = 0
    for (const o of r.orphans) {
      expect(o.best.length).toBeLessThanOrEqual(3)
      for (const b of o.best) expect(b.source).toBe(o.path)
      if (o.best.length) helped++
    }
    expect(helped / r.orphans.length).toBeGreaterThanOrEqual(0.7)
  })

  it('finds the notes that are the same note twice', () => {
    const pairs = r.duplicates.map((d) => [d.a, d.b].sort().join(' = '))
    expect(pairs).toContain(['Inbox/Tide launch checklist copy.md', 'Playbooks/Tide launch checklist.md'].sort().join(' = '))
    expect(pairs).toContain(['Inbox/Welcome email to new Northwind customers v2.md', 'Writing/Welcome email to new Northwind customers.md'].sort().join(' = '))
    expect(r.duplicates.length).toBeLessThanOrEqual(4)
    // A pair that is the same note is not also suggested as a link.
    for (const d of r.duplicates) expect(r.suggestions.some((s) => [s.source, s.target].sort().join() === [d.a, d.b].sort().join())).toBe(false)
  })

  it('lists the notes that are linked to but were never written, most wanted first', () => {
    expect(r.missing[0]).toEqual({ target: 'Pricing FAQ', from: expect.any(Array) })
    expect(r.missing[0].from.length).toBe(3)
    expect(r.missing.map((m) => m.target).sort()).toEqual(['Brand photography brief', 'Carrier contracts', 'Pricing FAQ', 'Returns policy', 'Tide firmware notes'])
    for (let i = 1; i < r.missing.length; i++) expect(r.missing[i].from.length).toBeLessThanOrEqual(r.missing[i - 1].from.length)
  })

  it('gives the same answer when nothing changed', async () => {
    const again = await organize({ notes: notesOf([...FILES].reverse()) })
    expect(same(again.report)).toEqual(same(r))
    expect({ ...again.wiring, at: 0 }).toEqual({ ...words.wiring, at: 0 })
    const third = await organize({ notes: NOTES, previous: r })
    expect(third.report.topics.map((t) => [t.id, t.color, t.name])).toEqual(r.topics.map((t) => [t.id, t.color, t.name]))
  })

  it('keeps a topic its id and colour when most of its notes are still there', async () => {
    // A tenth of the library goes, and a few new notes come.
    const fewer = FILES.filter((_, i) => i % 10 !== 3)
    const more = [
      ...fewer,
      { path: 'Inbox/Tide launch day run sheet.md', raw: '# Tide launch day run sheet\n\nThe Tide headphones launch at 09:00. Press email goes first, then the launch film, then the product page. See [[Tide launch plan]].\n' },
      { path: 'Inbox/Pricing page experiment.md', raw: '# Pricing page experiment\n\nNorthwind pricing: test the yearly plan against the monthly plan on the pricing page for two weeks.\n' },
    ]
    const next = (await organize({ notes: notesOf(more), previous: r })).report
    const before = new Map(r.topics.map((t) => [t.id, t]))
    const kept = next.topics.filter((t) => before.has(t.id))
    expect(kept.length).toBeGreaterThanOrEqual(Math.ceil(r.topics.length * 0.6))
    for (const t of kept) expect(t.color).toBe(before.get(t.id)!.color)
    expect(new Set(next.topics.map((t) => t.color)).size).toBe(next.topics.length)
    // Without the earlier report the same notes may be numbered afresh, but with it the ids carry over.
    const moved = r.placements.filter((p) => next.placements.find((q) => q.path === p.path)?.topic === p.topic).length
    expect(moved / next.placements.length).toBeGreaterThanOrEqual(0.6)
  })

  it('keeps each note’s strongest neighbours for search', () => {
    const w = words.wiring
    expect(w.paths.length).toBe(NOTES.length)
    const near = wiredTo(w, 'Playbooks/Tide launch checklist.md', 5)
    expect(near.length).toBeGreaterThan(0)
    expect(near[0][0]).toBe('Inbox/Tide launch checklist copy.md')
    for (const [p, s] of near) {
      expect(w.paths).toContain(p)
      expect(s).toBeGreaterThan(0)
      expect(s).toBeLessThanOrEqual(1)
    }
    expect(wiredTo(w, 'No such note.md')).toEqual([])
  })

  it('copes with an empty library and with one note', async () => {
    const none = (await organize({ notes: [] })).report
    expect(none.notes).toBe(0)
    expect(none.topics).toEqual([])
    expect(none.regions.length).toBe(LOBES.length)
    const one = (await organize({ notes: notesOf([{ path: 'Only.md', raw: '# Only\n\nA single note about nothing much.\n' }]) })).report
    expect(one.placements.length).toBe(1)
    expect(one.topics.length).toBe(1)
    expect(one.suggestions).toEqual([])
  })
})

describe('rewire: by meaning (vectors)', () => {
  it('uses the vectors the index has, and the lobes as vectors of the same model', async () => {
    const f = fixture(Object.fromEntries(REWIRE_NOTES.map((n) => [n.path, n.text])))
    try {
      const toy = new ToyEmbedder()
      const vault = f.open({ embedder: toy })
      await vault.embed()
      const have = noteVectors(f.indexDir)
      expect(have?.model).toBe('toy')
      expect(have?.byPath.size).toBe(NOTES.length)
      const prototypes = prototypesFrom(await toy.embedDocuments(lobePhrases()))
      expect(prototypes.length).toBe(LOBES.length)
      const res = await rewire({ root: f.root, indexDir: f.indexDir, prototypes })
      expect(res.report.mode).toBe('meaning')
      expect(res.report.placements.length).toBe(NOTES.length)
      expect(res.report.topics.length).toBeGreaterThanOrEqual(4)
      expect(res.report.duplicates.map((d) => [d.a, d.b].sort().join(' = '))).toContain(['Inbox/Tide launch checklist copy.md', 'Playbooks/Tide launch checklist.md'].sort().join(' = '))
      const linked = new Set(NOTES.flatMap((n) => n.links.map((t) => [n.path, t].sort().join('\n'))))
      for (const s of res.report.suggestions) expect(linked.has([s.source, s.target].sort().join('\n'))).toBe(false)
      const again = await rewire({ root: f.root, indexDir: f.indexDir, prototypes })
      expect(same(again.report)).toEqual(same(res.report))
      // The library was only read.
      for (const n of REWIRE_NOTES) expect(fs.readFileSync(path.join(f.root, n.path), 'utf8')).toBe(n.text)
      expect(fs.existsSync(path.join(f.root, '.cortex'))).toBe(false)
    } finally {
      await f.cleanup()
    }
  })

  it('falls back to words when too few notes have a vector', async () => {
    const few = new Map(NOTES.slice(0, 10).map((n) => [n.path, new Float32Array(8).fill(0.3)]))
    expect((await organize({ notes: NOTES, vectors: few })).report.mode).toBe('words')
  })

  it('goes through 1,500 notes in a few seconds, giving way as it goes', async () => {
    const dim = 384
    let seed = 7
    const rnd = (): number => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296)
    const themes = Array.from({ length: 30 }, () => Float32Array.from({ length: dim }, () => rnd() - 0.5))
    const files: { path: string; raw: string }[] = []
    const vectors = new Map<string, Float32Array>()
    for (let i = 0; i < 1500; i++) {
      const t = i % 30
      const p = `Area ${t % 6}/Note ${i}.md`
      files.push({ path: p, raw: `# Note ${i}\n\nTheme${t} words alpha${t} beta${t % 7} gamma${i % 11}. See [[Note ${(i * 7) % 1500}]].\n` })
      vectors.set(p, Float32Array.from(themes[t], (x) => x + (rnd() - 0.5) * 0.6))
    }
    const notes = notesOf(files)
    let pauses = 0
    let longest = 0
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      longest = Math.max(longest, now - last)
      last = now
      pauses++
    }, 5)
    const t0 = performance.now()
    const res = await organize({ notes, vectors })
    const ms = performance.now() - t0
    clearInterval(timer)
    console.log(`rewire speed: 1,500 notes in ${ms.toFixed(0)} ms, ${pauses} turns given to other work, longest wait ${longest.toFixed(0)} ms`)
    expect(res.report.mode).toBe('meaning')
    expect(res.report.placements.length).toBe(1500)
    expect(ms).toBeLessThan(15000)
    expect(pauses).toBeGreaterThan(10)
    expect(longest).toBeLessThan(400)
  })
})

describe('rewire: the wiring in search', () => {
  it('lifts a note wired to the best match, never past it, and changes nothing without wiring', async () => {
    const f = fixture({
      'Pricing plan.md': '# Pricing plan\n\nPricing tiers pricing yearly pricing plan for the pricing page.\n',
      'Tiers.md': '# Tiers\n\nThree tiers. Pricing once.\n',
      'Filler one.md': '# Filler one\n\nPricing notes and pricing thoughts, pricing again.\n',
      'Filler two.md': '# Filler two\n\nPricing ideas, pricing drafts.\n',
      'Other.md': '# Other\n\nNothing about it here.\n',
    })
    try {
      const v = f.open()
      const before = v.searchLexical('pricing', { limit: 10 }).map((h) => h.path)
      expect(before[0]).toBe('Pricing plan.md')
      expect(before.indexOf('Tiers.md')).toBeGreaterThan(1)
      // Rewire found that "Tiers" belongs with "Pricing plan" (and wired a note the query never finds).
      const paths = ['Pricing plan.md', 'Tiers.md', 'Other.md']
      fs.writeFileSync(path.join(f.indexDir, 'wiring.json'), JSON.stringify({ v: 1, at: 0, mode: 'meaning', paths, near: [[1, 990, 2, 990], [0, 990], [0, 990]], topic: [0, 0, 0], topics: ['t'], region: [0, 0, 0], regions: ['r'] }))
      v.invalidate()
      v.tuning.wire = 5
      const after = v.searchLexical('pricing', { limit: 10 }).map((h) => h.path)
      expect(after[0]).toBe('Pricing plan.md')
      expect(after[1]).toBe('Tiers.md')
      expect([...after].sort()).toEqual([...before].sort())
      expect(after).not.toContain('Other.md')
      // Weak wiring passes nothing on, and with the weight at 0 search is what it was.
      v.tuning.wireMin = 0.995
      expect(v.searchLexical('pricing', { limit: 10 }).map((h) => h.path)).toEqual(before)
      v.tuning.wireMin = 0.7
      v.tuning.wire = 0
      expect(v.searchLexical('pricing', { limit: 10 }).map((h) => h.path)).toEqual(before)
    } finally {
      await f.cleanup()
    }
  })
})

describe('rewire: stopping', () => {
  it('ends when it is stopped, and answers nothing', async () => {
    let asked = 0
    await expect(organize({ notes: NOTES }, { sliceMs: 0, cancelled: () => ++asked > 3 })).rejects.toBeInstanceOf(RewireCancelled)
    const root = onDisk()
    await expect(rewire({ root }, { sliceMs: 0, cancelled: () => true })).rejects.toBeInstanceOf(RewireCancelled)
    expect(fs.existsSync(path.join(root, '.cortex'))).toBe(false)
  })
})

describe('rewire: what is kept', () => {
  it('writes the result under .cortex and reads it back', async () => {
    const root = onDisk()
    expect(loadKept(root)).toBeNull()
    const res: OrganizeResult = await rewire({ root })
    saveKept(root, res)
    const kept = loadKept(root)!
    expect(same(kept.report)).toEqual(same(res.report))
    expect(kept.wiring.paths.length).toBe(NOTES.length)
    // Only .cortex was added: the notes are as they were.
    for (const n of REWIRE_NOTES) expect(fs.readFileSync(path.join(root, n.path), 'utf8')).toBe(n.text)
  })
})

describe('rewire: writing accepted links, and taking them back', () => {
  const src = 'Inbox/How to pair Tide with a phone.md'
  const dst = 'Playbooks/Tide launch checklist.md'

  it('says a link by title, or by path when two notes share the title', () => {
    const all = NOTES.map((n) => n.path)
    expect(linkTextFor(dst, all)).toBe('Tide launch checklist')
    expect(linkTextFor('Northwind/Overview.md', all)).toBe('Northwind/Overview')
    expect(linkTextFor('Harbor Audio/Overview.md', all)).toBe('Harbor Audio/Overview')
  })

  it('only appends, and undo restores the note byte for byte', () => {
    const root = onDisk()
    const before = fs.readFileSync(path.join(root, src))
    const other = 'Inbox/Weekly chores list.md'
    const otherBefore = fs.readFileSync(path.join(root, other))
    const res = acceptLinks(root, [
      { source: src, target: dst },
      { source: src, target: 'Northwind/Overview.md' },
      { source: other, target: 'Templates/Invoice template.md' },
    ].filter((p) => fs.existsSync(path.join(root, p.target))))
    expect(res.written).toBeGreaterThanOrEqual(2)
    expect(res.refused).toEqual([])
    expect(res.batch).toMatch(/^b-/)
    const after = fs.readFileSync(path.join(root, src))
    expect(after.subarray(0, before.length).equals(before)).toBe(true)
    expect(after.subarray(before.length).toString()).toBe('\n[[Tide launch checklist]]\n[[Northwind/Overview]]\n')
    // The links are real: the note now links to both.
    const links = notesOf(NOTES.map((n) => ({ path: n.path, raw: fs.readFileSync(path.join(root, n.path)) }))).find((n) => n.path === src)!.links
    expect(links).toEqual(expect.arrayContaining([dst, 'Northwind/Overview.md']))
    // Every other note is untouched.
    for (const n of REWIRE_NOTES) if (n.path !== src && n.path !== other) expect(fs.readFileSync(path.join(root, n.path), 'utf8')).toBe(n.text)
    const undo = undoLinks(root, res.batch)
    expect(undo).toEqual({ undone: res.written, refused: [] })
    expect(fs.readFileSync(path.join(root, src)).equals(before)).toBe(true)
    expect(fs.readFileSync(path.join(root, other)).equals(otherBefore)).toBe(true)
    // A batch is taken back once.
    expect(undoLinks(root, res.batch)).toEqual({ undone: 0, refused: [] })
    expect(undoLinks(root, 'b-nothing')).toEqual({ undone: 0, refused: [] })
  })

  it('keeps line endings, a missing last newline and a byte-order mark as they are', () => {
    const root = onDisk()
    const cases: [string, string][] = [
      ['crlf.md', '# Windows\r\n\r\nWritten with CRLF line ends.\r\n'],
      ['open.md', '# Open end\n\nNo newline at the end'],
      ['bom.md', '﻿---\ntype: note\n---\n# With a mark\n'],
      ['empty.md', ''],
    ]
    for (const [name, text] of cases) fs.writeFileSync(path.join(root, name), text)
    const res = acceptLinks(root, cases.map(([name]) => ({ source: name, target: dst })))
    expect(res.written).toBe(4)
    expect(fs.readFileSync(path.join(root, 'crlf.md'), 'utf8')).toBe(cases[0][1] + '\r\n[[Tide launch checklist]]\r\n')
    expect(fs.readFileSync(path.join(root, 'open.md'), 'utf8')).toBe(cases[1][1] + '\n\n[[Tide launch checklist]]\n')
    expect(fs.readFileSync(path.join(root, 'bom.md'), 'utf8')).toBe(cases[2][1] + '\n[[Tide launch checklist]]\n')
    expect(fs.readFileSync(path.join(root, 'empty.md'), 'utf8')).toBe('[[Tide launch checklist]]\n')
    expect(undoLinks(root, res.batch).undone).toBe(4)
    for (const [name, text] of cases) expect(fs.readFileSync(path.join(root, name), 'utf8')).toBe(text)
  })

  it('refuses a note that changed, a link that is there already, and notes that are gone', () => {
    const root = onDisk()
    const hashes = Object.fromEntries(notesOf([{ path: src, raw: fs.readFileSync(path.join(root, src)) }]).map((n) => [n.path, n.hash]))
    // The person edits the note after Rewire looked at it.
    fs.appendFileSync(path.join(root, src), '\nA line added by hand.\n')
    const edited = fs.readFileSync(path.join(root, src), 'utf8')
    const stale = acceptLinks(root, [{ source: src, target: dst }], { expected: hashes })
    expect(stale.written).toBe(0)
    expect(stale.refused).toEqual([{ source: src, target: dst, reason: expect.stringMatching(/changed/) }])
    expect(fs.readFileSync(path.join(root, src), 'utf8')).toBe(edited)

    const linkedAlready = NOTES.find((n) => n.links.length)!
    const twice = acceptLinks(root, [
      { source: linkedAlready.path, target: linkedAlready.links[0] },
      { source: 'Gone.md', target: dst },
      { source: src, target: 'Gone.md' },
      { source: src, target: src },
    ])
    expect(twice.written).toBe(0)
    expect(twice.refused.map((x) => x.reason)).toEqual([expect.stringMatching(/no longer/), expect.stringMatching(/no longer/), expect.stringMatching(/itself/), expect.stringMatching(/already linked/)])
    expect(fs.readFileSync(path.join(root, linkedAlready.path), 'utf8')).toBe(label.get(linkedAlready.path)!.text)
  })

  it('leaves a note alone on undo when it changed since, and says so', () => {
    const root = onDisk()
    const other = 'Inbox/Weekly chores list.md'
    const res = acceptLinks(root, [
      { source: src, target: dst },
      { source: other, target: dst },
    ])
    expect(res.written).toBe(2)
    fs.appendFileSync(path.join(root, src), 'More, written afterwards.\n')
    const now = fs.readFileSync(path.join(root, src), 'utf8')
    const undo = undoLinks(root, res.batch)
    expect(undo.undone).toBe(1)
    expect(undo.refused).toEqual([{ source: src, reason: expect.stringMatching(/changed/) }])
    expect(fs.readFileSync(path.join(root, src), 'utf8')).toBe(now)
    expect(fs.readFileSync(path.join(root, other), 'utf8')).toBe(label.get(other)!.text)
  })
})
