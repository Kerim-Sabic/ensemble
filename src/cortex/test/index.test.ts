import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { fixture, wait } from './helpers'

describe('incremental update', () => {
  const fx = fixture({
    'Projects/Northwind.md': '# Northwind\n\nA design studio. Pricing is a subscription.',
    'Projects/Ensemble.md': '# Ensemble\n\nA desktop app for a team of agents.',
    'Daily/2026-12-07.md': 'Worked on [[Northwind]].',
    'Lab/Films/render.png': 'not a note',
    'Lab/Films/readme.txt': 'pricing pricing pricing',
    '.obsidian/workspace.md': 'pricing hidden',
    'node_modules/pkg/README.md': 'pricing dependency',
  })
  afterAll(() => fx.cleanup())
  const v = fx.open()

  it('indexes only .md files, outside dot-folders and node_modules', () => {
    expect(v.lastScan.added).toBe(3)
    expect(v.paths()).toEqual(['Daily/2026-12-07.md', 'Projects/Ensemble.md', 'Projects/Northwind.md'])
    expect(v.searchLexical('pricing').map((h) => h.path)).toEqual(['Projects/Northwind.md'])
  })

  it('a second pass reads nothing when nothing changed', () => {
    const s = v.rescan()
    expect([s.added, s.changed, s.removed, s.unchanged]).toEqual([0, 0, 0, 3])
  })

  it('re-reads only the note that changed', () => {
    fx.put('Projects/Ensemble.md', '# Ensemble\n\nNow with a knowledge engine called Cortex.')
    const s = v.rescan()
    expect([s.added, s.changed, s.removed, s.unchanged]).toEqual([0, 1, 0, 2])
    expect(v.searchLexical('knowledge engine').map((h) => h.path)).toEqual(['Projects/Ensemble.md'])
    // The old words are gone from the index.
    expect(v.searchLexical('desktop agents')).toEqual([])
  })

  it('a touched file with the same content is not parsed again', () => {
    const abs = path.join(fx.root, 'Projects/Northwind.md')
    const later = new Date(Date.now() + 60_000)
    fs.utimesSync(abs, later, later)
    const s = v.rescan()
    expect(s.changed).toBe(0)
    expect(s.unchanged).toBe(3)
  })

  it('adds new notes and drops removed ones', () => {
    fx.put('Decisions/2026-12-07 Use SQLite.md', '---\ntype: decision\nstatus: accepted\n---\n# Use SQLite\n\nOne file, rebuilt from Markdown.')
    fx.rm('Daily/2026-12-07.md')
    const s = v.rescan()
    expect([s.added, s.changed, s.removed]).toEqual([1, 0, 1])
    const hit = v.searchLexical('sqlite')[0]
    expect(hit.path).toBe('Decisions/2026-12-07 Use SQLite.md')
    expect(hit.type).toBe('decision')
    expect(hit.status).toBe('accepted')
    expect(v.searchLexical('worked')).toEqual([])
    expect(v.backlinks('Projects/Northwind.md')).toEqual([])
  })

  it('refresh() updates named notes without a full pass', () => {
    fx.put('Projects/Northwind.md', '# Northwind\n\nRenamed plan: usage-based billing.')
    v.refresh(['Projects/Northwind.md'])
    expect(v.searchLexical('billing').map((h) => h.path)).toEqual(['Projects/Northwind.md'])
    expect(v.searchLexical('subscription')).toEqual([])
  })

  it('stores frontmatter properties and file facts', () => {
    expect(v.properties('Decisions/2026-12-07 Use SQLite.md')).toEqual({ type: 'decision', status: 'accepted' })
    const n = v.read('Decisions/2026-12-07 Use SQLite.md')!
    expect(n.hash).toMatch(/^[0-9a-f]{32}$/)
    expect(n.lines).toBe(7)
    expect(n.title).toBe('2026-12-07 Use SQLite')
  })

  it('reopening finds the index as it was left', async () => {
    const again = fx.open()
    expect(again.lastScan.added).toBe(0)
    expect(again.lastScan.unchanged).toBe(3)
    expect(again.searchLexical('billing').map((h) => h.path)).toEqual(['Projects/Northwind.md'])
    await again.close()
  })

  it('a rebuild reads everything again', async () => {
    const again = fx.open({ rebuild: true })
    expect(again.lastScan.added).toBe(3)
    await again.close()
  })
})

describe('the safety rescan', () => {
  const fx = fixture({ 'A.md': '# A\n\nalpha' })
  afterAll(() => fx.cleanup())
  it('finds changes the watcher never reported', async () => {
    const v = fx.open({ watch: false, rescanEveryMs: 200 })
    fx.put('B.md', '# B\n\nbravo')
    for (let i = 0; i < 40 && !v.paths().includes('B.md'); i++) await wait(50)
    expect(v.paths()).toEqual(['A.md', 'B.md'])
    await v.close()
  })
})

describe('watching the folder', () => {
  const fx = fixture({ 'A.md': '# A\n\nalpha' })
  afterAll(() => fx.cleanup())

  it('hears about notes written, changed and removed by other programs', async () => {
    // The rescan every second is the net under the watcher: Windows can drop an event, for example
    // for a folder created and filled in the same instant.
    const v = fx.open({ watch: true, rescanEveryMs: 1000 })
    await v.ready
    const events: { changed: string[]; removed: string[] }[] = []
    const off = v.onChange((e) => events.push(e))
    const until = async (ok: () => boolean): Promise<void> => {
      for (let i = 0; i < 100 && !ok(); i++) await wait(50)
    }

    fx.put('Sub/B.md', '# B\n\nbravo [[A]]')
    fx.put('Sub/picture.png', 'media is ignored')
    await until(() => events.some((e) => e.changed.includes('Sub/B.md')))
    expect(events.some((e) => e.changed.includes('Sub/B.md'))).toBe(true)
    expect(v.searchLexical('bravo').map((h) => h.path)).toEqual(['Sub/B.md'])
    expect(v.backlinks('A.md').map((l) => l.path)).toEqual(['Sub/B.md'])

    fx.put('Sub/B.md', '# B\n\ncharlie')
    await until(() => v.searchLexical('charlie').length > 0)
    expect(v.searchLexical('charlie').map((h) => h.path)).toEqual(['Sub/B.md'])
    expect(v.searchLexical('bravo')).toEqual([])

    fx.rm('Sub/B.md')
    await until(() => events.some((e) => e.removed.includes('Sub/B.md')))
    expect(v.paths()).toEqual(['A.md'])
    expect(events.every((e) => !e.changed.some((p) => p.endsWith('.png')))).toBe(true)

    // A whole folder removed at once.
    fx.put('Gone/C.md', '# C\n\ndelta')
    fx.put('Gone/D.md', '# D\n\ndelta')
    await until(() => v.paths().length === 3)
    fx.rm('Gone')
    await until(() => v.paths().length === 1)
    expect(v.paths()).toEqual(['A.md'])

    off()
    await v.close()
  }, 20000)
})
