import fs from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ImportError, runImport } from '../import'
import { hashFile, libraryPaths, loadEntries } from '../manifest'
import { verifyImport } from '../verify'
import { bytes, isWin, lp, makeLinks, makeLongPath, makeVault, put, rmrf, snapshot, tmpDir } from './fixtures'

const made: string[] = []
const fresh = (l: string): string => {
  const d = tmpDir(l)
  made.push(d)
  return d
}
afterEach(() => {
  made.splice(0).forEach(rmrf)
})

const BIG = Number(process.env.CORTEX_BIG_MB ?? 16) * 1024 * 1024

let src = ''
let dest = ''
let long = ''
let links: string[] = []
beforeEach(() => {
  src = fresh('src')
  dest = path.join(fresh('dst'), 'Library')
  makeVault(src, { bigBytes: BIG })
  long = makeLongPath(src)
  links = makeLinks(src)
})

describe('runImport: a new import', () => {
  it('copies every file hash-identically, never changes the source, and verifies', async () => {
    const before = snapshot(src)
    const res = await runImport(src, dest, { chunkBytes: 64 * 1024 })
    expect(res.status).toBe('complete')
    expect(res.ok).toBe(true)
    expect(res.report.verification.failed).toEqual([])
    expect(res.report.verification.ok).toBe(res.report.verification.checked)
    expect(res.report.linkParity?.identical).toBe(true)
    expect(snapshot(src)).toEqual(before) // not a byte, not a timestamp

    // Independent check: every importable file is byte-identical at the same relative path.
    const v = await verifyImport(src, dest)
    expect(v.ok).toBe(true)
    expect(v.identical).toBe(v.checked)
    expect(v.checked).toBe(res.report.counts.files)
    for (const rel of ['Home.md', 'Unicode/Čačak šuma ćevapi đak žaba.md', 'Unicode/😀 emoji note.md', 'Spaces/ leading space.md', 'Big/big.bin', 'assets/pic.png', 'Boards/Plan.canvas', 'Data/Books.base', long]) {
      const a = await hashFile(path.join(src, ...rel.split('/')))
      const b = await hashFile(path.join(dest, ...rel.split('/')))
      expect(b.sha1, rel).toBe(a.sha1)
    }
  })

  it('keeps note contents exactly: BOM, CRLF, unclosed properties, Obsidian syntax', async () => {
    await runImport(src, dest)
    for (const rel of ['Properties/CRLF and BOM.md', 'Properties/Unclosed.md', 'Properties/Edge.md', 'Properties/Callouts.md', 'Links/Wikilinks.md']) {
      expect(fs.readFileSync(path.join(dest, ...rel.split('/'))).equals(fs.readFileSync(path.join(src, ...rel.split('/'))))).toBe(true)
    }
  })

  it('keeps empty files and empty folders, and attachments at the same relative paths', async () => {
    await runImport(src, dest)
    expect(fs.statSync(path.join(dest, 'Empty', 'empty.md')).size).toBe(0)
    expect(fs.statSync(path.join(dest, 'Empty', 'empty.png')).size).toBe(0)
    expect(fs.statSync(path.join(dest, 'Empty', 'Nothing inside')).isDirectory()).toBe(true)
    expect(fs.existsSync(path.join(dest, 'assets', 'pic.png'))).toBe(true)
    expect(fs.existsSync(path.join(dest, 'Attach', 'next-to-note.png'))).toBe(true)
  })

  it('leaves out .obsidian, .trash, .git, junk and links, and keeps the settings in .cortex', async () => {
    const res = await runImport(src, dest)
    for (const gone of ['.obsidian', '.trash', '.git', '.DS_Store', 'Shortcut to Links', 'Home link.md']) expect(fs.existsSync(path.join(dest, gone)), gone).toBe(false)
    expect(fs.existsSync(path.join(dest, '.hidden-folder', 'Hidden note.md'))).toBe(true)
    const s = path.join(dest, '.cortex', 'obsidian-settings')
    expect(fs.existsSync(path.join(s, 'app.json'))).toBe(true)
    expect(fs.existsSync(path.join(s, 'community-plugins.json'))).toBe(true)
    expect(fs.existsSync(path.join(s, 'plugins', 'dataview', 'data.json'))).toBe(true)
    expect(fs.existsSync(path.join(s, 'snippets', 'tweak.css'))).toBe(true)
    expect(fs.existsSync(path.join(s, 'workspace.json'))).toBe(false)
    expect(fs.existsSync(path.join(s, 'workspace-mobile.json'))).toBe(false)
    expect(fs.existsSync(path.join(s, 'plugins', 'dataview', 'main.js'))).toBe(false)
    expect(res.report.skipped.symlink ?? 0).toBe(links.length)
    const imp = JSON.parse(fs.readFileSync(path.join(dest, '.cortex', 'import.json'), 'utf8'))
    expect(imp.obsidian.attachments).toEqual({ mode: 'folder', folder: 'assets' })
    expect(imp.obsidian.communityPlugins.map((p: { id: string }) => p.id)).toEqual(['dataview', 'templater-obsidian'])
  })

  it('writes the manifest (path, size, SHA-1), the report and a plain summary', async () => {
    const res = await runImport(src, dest)
    const lib = libraryPaths(dest)
    const { entries } = await loadEntries(lib)
    const e = entries.get('Home.md')
    expect(e).toMatchObject({ path: 'Home.md', dest: 'Home.md', size: fs.statSync(path.join(src, 'Home.md')).size })
    expect(e?.sha1).toMatch(/^[0-9a-f]{40}$/)
    expect(fs.existsSync(lib.reportJson)).toBe(true)
    const txt = fs.readFileSync(lib.reportTxt, 'utf8')
    expect(txt).toContain('Import complete')
    expect(txt).toContain('Your original vault was not changed.')
    expect(txt).toMatch(/Dataview/)
    expect(txt).toMatch(/community plugin/)
    expect(res.report.attention.map((a) => a.code)).toEqual(expect.arrayContaining(['dataview-queries', 'templater', 'community-plugins', 'unresolved-links']))
  })

  it('reports progress and finishes with a done event', async () => {
    const phases = new Set<string>()
    let last = 0
    await runImport(src, dest, { onProgress: (p) => (phases.add(p.phase), (last = p.filesDone)) })
    expect([...phases]).toEqual(expect.arrayContaining(['scan', 'copy', 'verify', 'links', 'done']))
    expect(last).toBeGreaterThan(0)
  })

  it.skipIf(!isWin)('handles paths over 260 characters on Windows', async () => {
    const res = await runImport(src, dest)
    expect(res.ok).toBe(true)
    expect(path.join(dest, ...long.split('/')).length).toBeGreaterThan(260)
    expect(fs.existsSync(lp(path.join(dest, ...long.split('/'))))).toBe(true)
  })

  it('renames names the destination cannot hold, instead of failing, and says which', async () => {
    // The same visible name in two Unicode forms: one name to APFS and HFS+.
    const res = await runImport(src, dest, { destPlatform: { windows: true, caseInsensitive: true } })
    expect(res.status).toBe('complete')
    const clash = res.report.renamed.find((r) => r.reasons.includes('name-clash'))
    expect(clash).toBeDefined()
    expect(clash?.path.startsWith('Unicode/caf')).toBe(true)
    expect(fs.existsSync(path.join(dest, ...clash!.dest.split('/')))).toBe(true)
    expect(res.report.attention.map((a) => a.code)).toContain('renamed')
    // Both files still exist, byte for byte.
    const v = await verifyImport(src, dest, { linkParity: false })
    expect(v.identical).toBe(v.checked)
  })
})

describe('runImport: refusing unsafe folders', () => {
  it('refuses a library inside the vault', async () => {
    await expect(runImport(src, path.join(src, 'Library'))).rejects.toMatchObject({ code: 'DEST_INSIDE_SRC' })
    expect(fs.existsSync(path.join(src, 'Library'))).toBe(false)
  })
  it('refuses a vault inside the library', async () => {
    await expect(runImport(src, path.dirname(src))).rejects.toMatchObject({ code: 'SRC_INSIDE_DEST' })
  })
  it('refuses the same folder', async () => {
    await expect(runImport(src, src)).rejects.toBeInstanceOf(ImportError)
  })
  it('refuses a library reached through a junction into the vault', async () => {
    if (!links.includes('Shortcut to Links')) return
    await expect(runImport(src, path.join(src, 'Shortcut to Links', 'lib'))).rejects.toMatchObject({ code: 'DEST_INSIDE_SRC' })
  })
  it('refuses a missing vault', async () => {
    await expect(runImport(path.join(src, 'nope'), dest)).rejects.toMatchObject({ code: 'SRC_MISSING' })
  })
  it('refuses a destination that already has files', async () => {
    put(dest, 'Existing.md', 'mine')
    await expect(runImport(src, dest)).rejects.toMatchObject({ code: 'DEST_NOT_EMPTY' })
    expect(fs.readFileSync(path.join(dest, 'Existing.md'), 'utf8')).toBe('mine')
  })
  it('refuses a second new import into a finished library', async () => {
    await runImport(src, dest)
    await expect(runImport(src, dest)).rejects.toMatchObject({ code: 'ALREADY_IMPORTED' })
  })
  it('refuses to update a library made from another vault', async () => {
    await runImport(src, dest)
    const other = fresh('other')
    makeVault(other)
    await expect(runImport(other, dest, { mode: 'update' })).rejects.toMatchObject({ code: 'SOURCE_MISMATCH' })
  })
})

describe('runImport: cancel, crash and resume', () => {
  it('cancelling stops cleanly and the next run finishes the job', async () => {
    const ac = new AbortController()
    let n = 0
    const first = await runImport(src, dest, { signal: ac.signal, concurrency: 2, chunkBytes: 32 * 1024, onProgress: (p) => { if (p.phase === 'copy' && ++n > 2) ac.abort() } })
    expect(first.status).toBe('cancelled')
    expect(first.ok).toBe(false)
    expect(JSON.parse(fs.readFileSync(libraryPaths(dest).state, 'utf8')).status).toBe('cancelled')
    // No half-written file under a real name: the leftovers are only *.cortex-part.
    const partial = walk(dest).filter((f) => f.endsWith('.cortex-part'))
    expect(partial.length).toBeLessThanOrEqual(2)

    const second = await runImport(src, dest)
    expect(second.status).toBe('complete')
    expect(second.ok).toBe(true)
    expect(walk(dest).filter((f) => f.endsWith('.cortex-part'))).toEqual([])
    const v = await verifyImport(src, dest)
    expect(v.ok).toBe(true)
  })

  it('resumes after a crash: stale temp files, a half-written journal line, a missing file', async () => {
    await runImport(src, dest)
    const lib = libraryPaths(dest)
    // Fake the state a crash leaves: running, no manifest, a journal with a torn last line.
    const manifestText = fs.readFileSync(lib.manifest, 'utf8').split('\n').slice(1).filter(Boolean)
    fs.writeFileSync(lib.journal, manifestText.slice(0, 5).join('\n') + '\n{"path":"torn')
    fs.rmSync(lib.manifest)
    fs.writeFileSync(lib.state, JSON.stringify({ version: 1, source: path.resolve(src), mode: 'new', status: 'running', startedAt: new Date().toISOString(), pid: 1 }))
    fs.rmSync(path.join(dest, 'Home.md'), { force: true })
    fs.writeFileSync(path.join(dest, 'Links', 'Target Note.md.cortex-part'), 'half')
    fs.truncateSync(path.join(dest, 'Big', 'big.bin'), 1000) // a crash left a short file

    const res = await runImport(src, dest)
    expect(res.status).toBe('complete')
    expect(res.ok).toBe(true)
    expect(fs.existsSync(path.join(dest, 'Links', 'Target Note.md.cortex-part'))).toBe(false)
    expect((await verifyImport(src, dest)).ok).toBe(true)
  })
})

describe('runImport: update mode', () => {
  it('copies only what changed, adds new files, keeps deleted ones, verifies', async () => {
    await runImport(src, dest)
    const entries1 = (await loadEntries(libraryPaths(dest))).entries
    await new Promise((r) => setTimeout(r, 30))
    put(src, 'Home.md', '# Home changed in Obsidian\n[[Links/Wikilinks]]\n')
    put(src, 'New/Fresh note.md', '[[Home]]')
    fs.rmSync(path.join(src, 'Links', 'Same Name.md'))
    const res = await runImport(src, dest, { mode: 'update' })
    expect(res.status).toBe('complete')
    expect(res.report.counts.copied).toBe(2)
    expect(res.report.counts.unchanged).toBeGreaterThan(30)
    expect(res.report.counts.removedInSource).toBe(1)
    expect(fs.readFileSync(path.join(dest, 'Home.md'), 'utf8')).toContain('changed in Obsidian')
    expect(fs.existsSync(path.join(dest, 'New', 'Fresh note.md'))).toBe(true)
    expect(fs.existsSync(path.join(dest, 'Links', 'Same Name.md'))).toBe(true) // update never deletes
    const entries2 = (await loadEntries(libraryPaths(dest))).entries
    expect(entries2.get('Links/Same Name.md')?.gone).toBe(true)
    expect(entries2.get('Big/big.bin')?.sha1).toBe(entries1.get('Big/big.bin')?.sha1)
    expect(res.report.attention.map((a) => a.code)).toContain('removed-in-source')
  })

  it('does not overwrite a note edited in Cortex when it also changed in Obsidian', async () => {
    await runImport(src, dest)
    await new Promise((r) => setTimeout(r, 30))
    fs.writeFileSync(path.join(dest, 'Home.md'), '# edited in Cortex\n')
    put(src, 'Home.md', '# edited in Obsidian\n')
    const res = await runImport(src, dest, { mode: 'update' })
    expect(fs.readFileSync(path.join(dest, 'Home.md'), 'utf8')).toBe('# edited in Cortex\n')
    expect(res.report.conflicts).toEqual(['Home.md'])
    expect(fs.readFileSync(path.join(dest, '.cortex', 'import-conflicts', 'Home.md'), 'utf8')).toBe('# edited in Obsidian\n')
    expect(res.report.attention.map((a) => a.code)).toContain('conflicts')
  })

  it('leaves a note alone that was edited only in Cortex, and does not bring back one deleted there', async () => {
    await runImport(src, dest)
    fs.writeFileSync(path.join(dest, 'Home.md'), '# only Cortex\n')
    fs.rmSync(path.join(dest, 'Empty', 'empty.md'))
    const res = await runImport(src, dest, { mode: 'update' })
    expect(res.report.counts.copied).toBe(0)
    expect(fs.readFileSync(path.join(dest, 'Home.md'), 'utf8')).toBe('# only Cortex\n')
    expect(fs.existsSync(path.join(dest, 'Empty', 'empty.md'))).toBe(false)
  })

  it('an update into an empty folder is a new import', async () => {
    const res = await runImport(src, dest, { mode: 'update' })
    expect(res.mode).toBe('new')
    expect(res.ok).toBe(true)
  })
})

describe('verifyImport', () => {
  it('detects damage in the library, a change in the vault, and a missing file', async () => {
    await runImport(src, dest)
    fs.appendFileSync(path.join(dest, 'Home.md'), 'x') // damage
    await new Promise((r) => setTimeout(r, 20))
    put(src, 'Links/Target Note.md', '# changed after import\n') // source moved on
    fs.rmSync(path.join(dest, 'assets', 'doc.pdf')) // lost
    put(src, 'Brand new.md', 'not imported yet')
    const v = await verifyImport(src, dest)
    expect(v.ok).toBe(false)
    expect(v.destModified).toEqual(['Home.md'])
    expect(v.sourceChanged).toEqual(['Links/Target Note.md'])
    expect(v.missingInDest).toEqual(['assets/doc.pdf'])
    expect(v.notImported).toEqual(['Brand new.md'])
  })

  it('quick mode compares the library with the manifest only', async () => {
    await runImport(src, dest)
    const v = await verifyImport(src, dest, { quick: true })
    expect(v.ok).toBe(true)
    fs.appendFileSync(path.join(dest, 'Home.md'), 'x')
    expect((await verifyImport(src, dest, { quick: true })).destModified).toEqual(['Home.md'])
  })

  it('counts files made in Cortex as extras, not errors', async () => {
    await runImport(src, dest)
    put(dest, 'Made in Cortex.md', 'new')
    const v = await verifyImport(src, dest)
    expect(v.ok).toBe(true)
    expect(v.extraInDest).toBe(1)
  })

  it('fails when there is no manifest', async () => {
    fs.mkdirSync(dest, { recursive: true })
    await expect(verifyImport(src, dest)).rejects.toThrow(/No Cortex import manifest/)
  })
})

describe('big files', () => {
  it('copies a large file in pieces and the hash matches', async () => {
    const res = await runImport(src, dest, { chunkBytes: 1 << 20 })
    expect(res.ok).toBe(true)
    const a = await hashFile(path.join(src, 'Big', 'big.bin'))
    const b = await hashFile(path.join(dest, 'Big', 'big.bin'))
    expect(b).toEqual(a)
    expect(a.size).toBe(BIG)
  })
})

function walk(dir: string): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(lp(dir), { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...walk(p))
    else out.push(p)
  }
  return out
}

void bytes


