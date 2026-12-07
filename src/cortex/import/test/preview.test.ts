import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { previewImport } from '../preview'
import { findNameProblems, safeSegment, DestMapper } from '../names'
import { makeLinks, makeLongPath, makeVault, rmrf, snapshot, tmpDir } from './fixtures'

let root = ''
let long = ''
let linksMade: string[] = []
beforeAll(() => {
  root = tmpDir('preview')
  makeVault(root)
  long = makeLongPath(root)
  linksMade = makeLinks(root)
})
afterAll(() => rmrf(root))

describe('previewImport', () => {
  it('counts notes, attachments by type, canvases, bases, folders', async () => {
    const p = await previewImport(root, { dest: 'C:\\Cortex\\x' })
    expect(p.counts.notes).toBe(21) // .md files outside .obsidian, .trash and .git (the hidden folder's note counts)
    expect(p.counts.canvases).toBe(1)
    expect(p.counts.bases).toBe(1)
    expect(p.attachmentsByType.images.count).toBe(3) // pic.png, next-to-note.png, empty.png
    expect(p.attachmentsByType.pdf.count).toBe(1)
    expect(p.attachmentsByType.audio.count).toBe(1)
    expect(p.counts.folders).toBeGreaterThan(10)
    expect(p.totalBytes).toBeGreaterThan(10000)
  })

  it('leaves .obsidian, .trash, .git, OS junk and links out and says so', async () => {
    const p = await previewImport(root)
    expect(p.skipped.obsidian).toBe(1)
    expect(p.skipped.trash).toBe(1)
    expect(p.skipped.git).toBe(1)
    expect(p.skipped['os-junk']).toBe(1)
    if (linksMade.length) expect(p.skipped.symlink).toBe(linksMade.length)
    // .hidden-folder is the user's, so it is imported.
    expect(p.skippedExamples.some((s) => s.rel.startsWith('.hidden-folder'))).toBe(false)
  })

  it('reports Dataview and Templater usage and community plugins', async () => {
    const p = await previewImport(root)
    expect(p.dataview.blocks).toBe(2)
    expect(p.dataview.jsBlocks).toBe(1)
    expect(p.dataview.inlineQueries).toBe(2)
    expect(p.dataview.inlineFields).toBeGreaterThanOrEqual(2)
    expect(p.dataview.notes).toBe(1)
    expect(p.templater.occurrences).toBe(2)
    expect(p.plugins.community.map((x) => x.name)).toEqual(['Dataview', 'Templater'])
    expect(p.plugins.community[0].hasData).toBe(true)
    expect(p.plugins.core).toContain('graph')
    expect(p.plugins.core).not.toContain('daily-notes')
    const codes = p.attention.map((a) => a.code)
    expect(codes).toContain('dataview-queries')
    expect(codes).toContain('templater')
    expect(codes).toContain('community-plugins')
  })

  it('resolves every link variant and finds exactly the broken one', async () => {
    const p = await previewImport(root)
    const missing = p.links.unresolvedExamples.map((e) => e.target)
    expect(missing).toContain('Missing Note')
    // Image, pdf and canvas embeds resolve to files; a link inside a code fence is not a link.
    expect(missing).not.toContain('pic.png')
    expect(missing).not.toContain('doc.pdf')
    expect(missing).not.toContain('Plan.canvas')
    expect(missing).not.toContain('next-to-note.png')
    expect(missing).not.toContain('not a link in code')
    expect(p.links.unresolved).toBe(1)
    expect(p.links.toFiles).toBe(7) // pic x3, doc.pdf, Plan.canvas, next-to-note.png from two notes
    expect(p.links.embeds).toBeGreaterThanOrEqual(9)
  })

  it('reads attachment and link settings', async () => {
    const p = await previewImport(root)
    expect(p.attachmentPolicy).toEqual({ mode: 'folder', folder: 'assets' })
    expect(p.linkFormat).toEqual({ format: 'wikilink', relative: false })
  })

  it('flags an unclosed properties block', async () => {
    const p = await previewImport(root)
    expect(p.unclosedFrontmatter).toEqual(['Properties/Unclosed.md'])
  })

  it('flags paths over 260 characters on Windows destinations and case/Unicode clashes', async () => {
    const p = await previewImport(root, { dest: 'C:\\Users\\someone\\Cortex\\Vault', destPlatform: { windows: true, caseInsensitive: true } })
    expect(p.filenames.problems.some((x) => x.problem === 'path-too-long' && x.rel === long)).toBe(true)
    expect(p.filenames.maxPathLength).toBeGreaterThan(260)
    expect(p.filenames.caseClashes.some((g) => g.some((n) => n.includes('caf')))).toBe(true)
    const linux = await previewImport(root, { dest: '/home/x/Cortex/V', destPlatform: { windows: false, caseInsensitive: false } })
    expect(linux.filenames.problems).toEqual([])
  })

  it('is fast and does not touch the vault', async () => {
    const before = snapshot(root)
    const t = Date.now()
    await previewImport(root)
    expect(Date.now() - t).toBeLessThan(5000)
    expect(snapshot(root)).toEqual(before)
  })

  it('shallow mode skips reading notes', async () => {
    const p = await previewImport(root, { shallow: true })
    expect(p.links.total).toBe(0)
    expect(p.counts.notes).toBeGreaterThan(10)
  })

  it('refuses a folder that does not exist instead of previewing nothing', async () => {
    await expect(previewImport(root + '-nope')).rejects.toMatchObject({ code: 'SRC_MISSING' })
  })

  it('estimates a time', async () => {
    const p = await previewImport(root)
    expect(p.estimate.seconds).toBeGreaterThanOrEqual(1)
  })
})

describe('names', () => {
  it.each([
    ['CON.md', 'CON_.md'],
    ['aux', 'aux_'],
    ['Lpt1.txt', 'Lpt1_.txt'],
    ['con.tar.gz', 'con_.tar.gz'],
    ['what?.md', 'what_.md'],
    ['a<b>c|d.md', 'a_b_c_d.md'],
    ['trailing.', 'trailing_'],
    ['trailing ', 'trailing_'],
    ['console.md', 'console.md'],
  ])('Windows-safe %s -> %s', (a, b) => {
    expect(safeSegment(a, true).name).toBe(b)
  })

  it('leaves names alone on Linux', () => {
    expect(safeSegment('CON.md', false).name).toBe('CON.md')
    expect(safeSegment('what?.md', false).name).toBe('what?.md')
  })

  it('cuts names over the limit and keeps the extension', () => {
    const s = safeSegment('x'.repeat(300) + '.md', false)
    expect(s.name.length).toBeLessThanOrEqual(200)
    expect(s.name.endsWith('.md')).toBe(true)
    expect(s.reasons).toContain('name-too-long')
  })

  it('gives later clashing names a suffix and keeps one spelling per folder', () => {
    const m = new DestMapper({ windows: true, caseInsensitive: true })
    expect(m.map('Notes/Plan.md').dest).toBe('Notes/Plan.md')
    expect(m.map('notes/plan.md').dest).toBe('Notes/plan (name clash 2).md')
    expect(m.map('NOTES/PLAN.md').dest).toBe('Notes/PLAN (name clash 3).md')
    expect(m.map('notes/other.md').dest).toBe('Notes/other.md')
    expect(m.map('Notes/Plan.md').dest).toBe('Notes/Plan.md') // the owner keeps its name
  })

  it('treats NFC and NFD spellings as the same name on a case-insensitive destination', () => {
    const m = new DestMapper({ windows: false, caseInsensitive: true })
    m.map('caf\u00e9.md')
    expect(m.map('cafe\u0301.md').reasons).toContain('name-clash')
  })

  it('finds problems and clash groups in a list of paths', () => {
    const r = findNameProblems(['a/CON.md', 'a/b.md', 'A/B.md', 'x'.repeat(300)], { windows: true, caseInsensitive: true })
    expect(r.problems.map((p) => p.problem)).toContain('reserved-name')
    expect(r.caseClashes).toEqual([['a/b.md', 'A/B.md']])
  })
})

