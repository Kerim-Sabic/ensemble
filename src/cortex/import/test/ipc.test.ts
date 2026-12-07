import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCortexImportService } from '../ipc'
import type { CortexImportEvent } from '../ipc-types'
import { previewImport } from '../preview'
import { makeVault, put, rmrf, snapshot, tmpDir, vaultNotes } from './fixtures'

const made: string[] = []
let src = ''
let dest = ''
let events: CortexImportEvent[] = []
beforeEach(() => {
  src = tmpDir('ipc-src')
  dest = path.join(tmpDir('ipc-dst'), 'Library')
  made.push(src, path.dirname(dest))
  makeVault(src)
  events = []
})
afterEach(() => made.splice(0).forEach(rmrf))

describe('preview metrics for the UI', () => {
  it('counts orphans, tags, large notes and distinct unresolved targets', async () => {
    put(src, 'Lonely.md', 'no links at all #solo')
    put(src, 'Big note.md', 'x'.repeat(300 * 1024))
    put(src, 'Again.md', '[[Missing Note]] [[Another Missing]]')
    const p = await previewImport(src)
    expect(p.orphans).toBeGreaterThanOrEqual(2) // Lonely, Big note (and the empty note)
    expect(p.largeNotes).toBe(1)
    expect(p.largestNoteBytes).toBe(300 * 1024)
    expect(p.links.unresolvedTargets).toBe(2) // Missing Note (twice) and Another Missing
    expect(p.links.unresolved).toBe(3)
    // frontmatter tags a/b/c and nested/tag, inline #tag/with/depth, #日本語, #solo; not "# Heading" or links with #
    expect(p.tags).toBe(5)
  })

  it('maps to the shapes the UI calls', async () => {
    const svc = createCortexImportService({ emit: () => undefined })
    const p = await svc.preview(src)
    expect(Object.keys(p).sort()).toEqual(['attachments', 'attention', 'bases', 'bytes', 'canvases', 'largeNotes', 'largestBytes', 'links', 'name', 'notes', 'orphans', 'path', 'scannedMs', 'tags', 'unresolvedLinks', 'unresolvedTargets'])
    expect(p.notes).toBe(vaultNotes(src))
    expect(p.bases).toBe(1)
    expect(p.unresolvedLinks).toBe(1)
    const kinds = p.attention.map((a) => a.kind)
    expect(kinds).toContain('unresolved')
    expect(kinds).toContain('bases')
    expect(kinds).toContain('other') // Dataview, Templater, plugins
    for (const a of p.attention) expect(a.title.length).toBeGreaterThan(0)
  })

  it('detect returns only vaults that exist, with milliseconds', async () => {
    const svc = createCortexImportService({
      emit: () => undefined,
      detectVaults: () => [
        { path: src, name: 'A', exists: true, source: 'registry', lastOpened: '2026-10-20T00:00:00.000Z', open: true },
        { path: 'C:\\gone', name: 'B', exists: false, source: 'registry' },
      ],
    })
    expect(await svc.detect()).toEqual([{ path: src, name: 'A', lastOpened: Date.parse('2026-10-20T00:00:00.000Z'), open: true }])
  })
})

describe('start, events, result', () => {
  it('runs an import and tells the truth in the result', async () => {
    const before = snapshot(src)
    const svc = createCortexImportService({ emit: (e) => events.push(e) })
    const { id } = svc.start(src, dest)
    expect(svc.result(id)).toBeNull()
    await svc.whenDone(id)
    const r = svc.result(id)
    expect(r).not.toBeNull()
    expect(r).toMatchObject({ id, destination: path.resolve(dest), sourceUntouched: true, linksRewritten: 0 })
    expect(r!.notes).toEqual({ total: vaultNotes(src), copied: vaultNotes(src), checked: vaultNotes(src) })
    expect(r!.attachments.total).toBe(r!.attachments.checked)
    expect(r!.attachments.total).toBe(5) // pic.png, next-to-note.png, empty.png, doc.pdf, clip.mp3 (same as the preview)
    expect(r!.linksKept).toBeGreaterThan(30)
    expect(r!.review).toBeGreaterThanOrEqual(1)
    expect(fs.existsSync(r!.reportPath)).toBe(true)
    expect(snapshot(src)).toEqual(before)

    const phases = [...new Set(events.map((e) => e.phase))]
    expect(phases[0]).toBe('read')
    expect(phases).toEqual(expect.arrayContaining(['read', 'copy', 'check', 'links', 'done']))
    expect(events.every((e) => e.id === id)).toBe(true)
    expect(events.at(-1)?.phase).toBe('done')
  })

  it('runs the index step through afterImport and counts its review items', async () => {
    const svc = createCortexImportService({
      emit: (e) => events.push(e),
      afterImport: async ({ destination, progress }) => {
        expect(fs.existsSync(path.join(destination, 'Home.md'))).toBe(true)
        progress(1, 2, 'half')
        return { review: 7 }
      },
    })
    const { id } = svc.start(src, dest)
    await svc.whenDone(id)
    expect(events.some((e) => e.phase === 'index' && e.message === 'half')).toBe(true)
    const base = createCortexImportService({ emit: () => undefined })
    expect(svc.result(id)!.review).toBeGreaterThanOrEqual(7)
    void base
  })

  it('cancel stops the job, says so, and a new start continues', async () => {
    const svc = createCortexImportService({
      emit: (e) => {
        events.push(e)
        if (e.phase === 'copy' && e.done >= 2) svc.cancel(e.id)
      },
    })
    const a = svc.start(src, dest)
    await svc.whenDone(a.id)
    expect(events.at(-1)?.phase).toBe('cancelled')
    expect(svc.result(a.id)).toBeNull()
    const events2: CortexImportEvent[] = []
    const svc2 = createCortexImportService({ emit: (e) => events2.push(e) })
    const b = svc2.start(src, dest)
    await svc2.whenDone(b.id)
    expect(events2.at(-1)?.phase).toBe('done')
    expect(svc2.result(b.id)?.notes.total).toBe(vaultNotes(src))
  })

  it('refuses a library inside the vault immediately, with a reason', () => {
    const svc = createCortexImportService({ emit: () => undefined })
    expect(() => svc.start(src, path.join(src, 'Library'))).toThrow(/inside the vault/)
  })

  it('reports an error event when the destination has other files', async () => {
    put(dest, 'Mine.md', 'x')
    const svc = createCortexImportService({ emit: (e) => events.push(e) })
    const { id } = svc.start(src, dest)
    await svc.whenDone(id)
    expect(events.at(-1)?.phase).toBe('error')
    expect(svc.error(id)).toMatch(/not empty/)
    expect(svc.result(id)).toBeNull()
  })

  it('uses the default destination when none is given', () => {
    const svc = createCortexImportService({ emit: () => undefined, defaultDestination: (n) => path.join(path.dirname(dest), `Cortex-${n}`) })
    const { id } = svc.start(src)
    return svc.whenDone(id).then(() => expect(svc.result(id)?.destination).toContain('Cortex-'))
  })
})

describe('sourceUntouched', () => {
  it('turns false, with an explanation, when something else edits the vault during the run', async () => {
    let touched = false
    const { runImport } = await import('../import')
    const res = await runImport(src, dest, {
      onProgress: (p) => {
        if (p.phase === 'verify' && !touched) {
          touched = true
          fs.appendFileSync(path.join(src, 'Home.md'), '\nedited by someone else\n')
        }
      },
    })
    expect(res.report.sourceUntouched).toBe(false)
    expect(res.summary).toContain('changed while this ran')
    expect(res.report.warnings.join(' ')).toContain('changed while it was being imported')
  })
})
