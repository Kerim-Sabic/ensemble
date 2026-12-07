// Keeps the index in step with the Markdown files. Only notes whose size, time or
// content changed are read again.

import fs from 'node:fs'
import path from 'node:path'
import { baseOf, chunkContext, noExt, normPath, parseNote } from './parse'
import { Resolver } from './links'
import type { Db } from './store'
import { fold, hashBytes, hashText } from './text'
import type { ScanStats } from './types'

const SKIP_DIR = /^(\.|node_modules$)/
/** Notes larger than this are indexed up to here; nothing in a normal vault comes close. */
const MAX_BYTES = 4_000_000

export const isNotePath = (rel: string): boolean => /\.md$/i.test(rel) && !rel.split('/').some((seg) => SKIP_DIR.test(seg))

/** Every note in the vault, relative paths with forward slashes. Reads folder listings only. */
export function listNotes(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string, rel: string, depth: number): void => {
    let list: fs.Dirent[]
    try {
      list = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const d of list) {
      const r = rel ? `${rel}/${d.name}` : d.name
      if (d.isDirectory()) {
        if (!SKIP_DIR.test(d.name) && depth < 16) walk(path.join(dir, d.name), r, depth + 1)
      } else if (d.isFile() && /\.md$/i.test(d.name)) out.push(r)
    }
  }
  walk(root, '', 0)
  return out
}

interface NoteRow {
  id: number
  path: string
  mtime: number
  size: number
  hash: string
}

export class Indexer {
  private stmts: ReturnType<Indexer['prepare']>

  constructor(
    private db: Db,
    readonly root: string,
  ) {
    this.stmts = this.prepare()
  }

  private prepare() {
    const db = this.db
    return {
      byPath: db.prepare<[string], NoteRow>('select id, path, mtime, size, hash from notes where path = ?'),
      all: db.prepare<[], NoteRow>('select id, path, mtime, size, hash from notes'),
      insNote: db.prepare(
        `insert into notes(path, lpath, base, title, folder, aliases, props, type, status, updated, mtime, size, hash, lines)
         values (@path, @lpath, @base, @title, @folder, @aliases, @props, @type, @status, @updated, @mtime, @size, @hash, @lines)`,
      ),
      updNote: db.prepare(
        `update notes set title=@title, aliases=@aliases, props=@props, type=@type, status=@status, updated=@updated,
         mtime=@mtime, size=@size, hash=@hash, lines=@lines where id=@id`,
      ),
      touch: db.prepare('update notes set mtime = ?, size = ? where id = ?'),
      delNote: db.prepare('delete from notes where id = ?'),
      chunkIds: db.prepare<[number], { id: number }>('select id from chunks where note_id = ?'),
      delChunks: db.prepare('delete from chunks where note_id = ?'),
      delFts: db.prepare('delete from fts where rowid = ?'),
      delNfts: db.prepare('delete from nfts where rowid = ?'),
      delLinks: db.prepare('delete from links where src = ?'),
      delProps: db.prepare('delete from props where note_id = ?'),
      unlinkTo: db.prepare('update links set dst = null where dst = ?'),
      insChunk: db.prepare('insert into chunks(note_id, ord, heading, line, text, thash) values (?, ?, ?, ?, ?, ?)'),
      insFts: db.prepare('insert into fts(rowid, title, aliases, headings, path, body) values (?, ?, ?, ?, ?, ?)'),
      insNfts: db.prepare('insert into nfts(rowid, title, aliases, headings, path, body) values (?, ?, ?, ?, ?, ?)'),
      insLink: db.prepare('insert into links(src, target, heading, embed, line, dst) values (?, ?, ?, ?, ?, null)'),
      insProp: db.prepare('insert into props(note_id, key, value) values (?, ?, ?)'),
      keys: db.prepare<[], { id: number; lpath: string }>('select id, lpath from notes'),
      linksAll: db.prepare<[], { rowid: number; src: number; target: string; dst: number | null }>('select rowid, src, target, dst from links'),
      linksOf: db.prepare<[number], { rowid: number; src: number; target: string; dst: number | null }>(
        'select rowid, src, target, dst from links where src = ?',
      ),
      setDst: db.prepare('update links set dst = ? where rowid = ?'),
      lpathOf: db.prepare<[number], string>('select lpath from notes where id = ?').pluck(),
      countChunks: db.prepare<[], number>('select count(*) from chunks').pluck(),
    }
  }

  /** Looks at every note file and brings the index up to date. */
  scan(): ScanStats & { changedPaths: string[]; removedPaths: string[] } {
    const steps = this.scanSteps()
    for (;;) {
      const r = steps.next()
      if (r.done) return r.value
    }
  }

  /** The same pass, giving way to other work between batches (for a thread that must stay responsive). */
  async scanAsync(): Promise<ScanStats & { changedPaths: string[]; removedPaths: string[] }> {
    const steps = this.scanSteps()
    for (;;) {
      const r = steps.next()
      if (r.done) return r.value
      await new Promise((res) => setImmediate(res))
    }
  }

  private *scanSteps(): Generator<void, ScanStats & { changedPaths: string[]; removedPaths: string[] }> {
    const t0 = performance.now()
    const onDisk = listNotes(this.root)
    const known = new Map<string, NoteRow>()
    for (const r of this.stmts.all.all()) known.set(r.path, r)
    const stats = { added: 0, changed: 0, removed: 0, unchanged: 0, chunks: 0, ms: 0 }
    const changedPaths: string[] = []
    const removedPaths: string[] = []
    const touched: number[] = []
    let reshaped = false
    const seen = new Set<string>()
    // In batches, each its own transaction: a first scan of a large vault takes seconds, and another
    // handle on the same index (the app's own thread) must not wait that long to write.
    const BATCH = 80
    for (let at = 0; at < onDisk.length; at += BATCH) {
      this.db.transaction(() => {
        for (const rel of onDisk.slice(at, at + BATCH)) {
          seen.add(rel)
          const r = this.indexOne(rel, known.get(rel))
          if (r.kind === 'unchanged') stats.unchanged++
          else if (r.kind === 'gone') continue
          else {
            if (r.kind === 'added') {
              stats.added++
              reshaped = true
            } else stats.changed++
            changedPaths.push(rel)
            touched.push(r.id)
          }
        }
      })()
      yield
    }
    this.db.transaction(() => {
      for (const [rel, row] of known) {
        if (seen.has(rel)) continue
        this.remove(row.id)
        stats.removed++
        removedPaths.push(rel)
        reshaped = true
      }
      this.relink(reshaped ? null : touched)
    })()
    stats.chunks = this.stmts.countChunks.get() || 0
    stats.ms = performance.now() - t0
    return { ...stats, changedPaths, removedPaths }
  }

  /** Brings the given notes up to date: the ones a watcher reported, or one the engine just wrote. */
  update(paths: string[]): { changedPaths: string[]; removedPaths: string[] } {
    const changedPaths: string[] = []
    const removedPaths: string[] = []
    const touched: number[] = []
    let reshaped = false
    this.db.transaction(() => {
      for (const p of new Set(paths.map(normPath))) {
        if (!isNotePath(p)) continue
        const row = this.stmts.byPath.get(p)
        const r = this.indexOne(p, row)
        if (r.kind === 'gone') {
          if (row) {
            this.remove(row.id)
            removedPaths.push(p)
            reshaped = true
          }
        } else if (r.kind !== 'unchanged') {
          if (r.kind === 'added') reshaped = true
          changedPaths.push(p)
          touched.push(r.id)
        }
      }
      if (reshaped || touched.length) this.relink(reshaped ? null : touched)
    })()
    return { changedPaths, removedPaths }
  }

  private indexOne(rel: string, had: NoteRow | undefined): { kind: 'unchanged' | 'gone' | 'added' | 'changed'; id: number } {
    const abs = path.join(this.root, rel)
    let st: fs.Stats
    try {
      st = fs.statSync(abs)
      if (!st.isFile()) return { kind: 'gone', id: 0 }
    } catch {
      return { kind: 'gone', id: 0 }
    }
    if (had && had.mtime === st.mtimeMs && had.size === st.size) return { kind: 'unchanged', id: had.id }
    let buf: Buffer
    try {
      buf = fs.readFileSync(abs)
    } catch {
      // Locked or half-written: leave what we have and catch it on the next pass.
      return { kind: 'unchanged', id: had?.id ?? 0 }
    }
    const hash = hashBytes(buf)
    if (had && had.hash === hash) {
      this.stmts.touch.run(st.mtimeMs, st.size, had.id)
      return { kind: 'unchanged', id: had.id }
    }
    const text = (buf.length > MAX_BYTES ? buf.subarray(0, MAX_BYTES) : buf).toString('utf8')
    const note = parseNote(rel, text)
    const slash = rel.lastIndexOf('/')
    const folder = slash < 0 ? '' : rel.slice(0, slash)
    const fields = {
      path: rel,
      lpath: noExt(rel).toLowerCase(),
      base: baseOf(rel).toLowerCase(),
      title: note.title,
      folder,
      aliases: JSON.stringify(note.aliases),
      props: JSON.stringify(note.props),
      type: note.type ?? null,
      status: note.status ?? null,
      updated: note.updated ?? null,
      mtime: st.mtimeMs,
      size: st.size,
      hash,
      lines: note.lines,
    }
    let id: number
    if (had) {
      id = had.id
      this.clear(id)
      // node:sqlite refuses named parameters the statement does not use, so only the ones it does.
      this.stmts.updNote.run({
        id,
        title: fields.title,
        aliases: fields.aliases,
        props: fields.props,
        type: fields.type,
        status: fields.status,
        updated: fields.updated,
        mtime: fields.mtime,
        size: fields.size,
        hash: fields.hash,
        lines: fields.lines,
      })
    } else {
      id = Number(this.stmts.insNote.run(fields).lastInsertRowid)
    }
    // Words of the path, so a query can match the folder a note lives in.
    const pathWords = fold(noExt(rel).replace(/[\/_.-]+/g, ' '))
    const title = fold(note.title)
    const aliases = fold(note.aliases.join(' · '))
    for (const c of note.chunks) {
      const context = chunkContext(rel, note.title, c.heading)
      const thash = hashText(`${context}\n${c.text}`)
      const cid = Number(this.stmts.insChunk.run(id, c.ord, c.heading, c.line, c.text, thash).lastInsertRowid)
      this.stmts.insFts.run(cid, title, aliases, fold(c.heading), pathWords, fold(c.text))
    }
    this.stmts.insNfts.run(id, title, aliases, fold(note.headings.join(' · ')), pathWords, fold(note.body))
    for (const l of note.links) this.stmts.insLink.run(id, l.target, l.heading ?? null, l.embed ? 1 : 0, l.line)
    for (const [k, v] of Object.entries(note.props)) {
      for (const one of Array.isArray(v) ? v : [v]) if (one !== '') this.stmts.insProp.run(id, k, String(one))
    }
    return { kind: had ? 'changed' : 'added', id }
  }

  /** Removes everything derived from a note except the note row itself. */
  private clear(id: number): void {
    for (const c of this.stmts.chunkIds.all(id)) this.stmts.delFts.run(c.id)
    this.stmts.delNfts.run(id)
    this.stmts.delChunks.run(id)
    this.stmts.delLinks.run(id)
    this.stmts.delProps.run(id)
  }

  private remove(id: number): void {
    this.clear(id)
    this.stmts.unlinkTo.run(id)
    this.stmts.delNote.run(id)
  }

  /**
   * Works out which note each link points to. When notes were added or removed, every link is
   * looked at again (a new note can capture links that pointed elsewhere or nowhere); otherwise
   * only the links written in the notes that changed.
   */
  private relink(sources: number[] | null): void {
    if (sources && !sources.length) return
    const resolver = new Resolver(this.stmts.keys.iterate())
    const lpaths = new Map<number, string>()
    const lpath = (id: number): string => {
      let v = lpaths.get(id)
      if (v === undefined) {
        v = this.stmts.lpathOf.get(id) || ''
        lpaths.set(id, v)
      }
      return v
    }
    const rows = sources ? sources.flatMap((s) => this.stmts.linksOf.all(s)) : this.stmts.linksAll.all()
    for (const l of rows) {
      const dst = resolver.resolve(l.target, lpath(l.src))
      if (dst !== l.dst) this.stmts.setDst.run(dst, l.rowid)
    }
  }
}
