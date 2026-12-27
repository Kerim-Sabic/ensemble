// The page that is being written, drawn as it grows (shared/page-writing.ts): what is there of it goes to the frame at
// once and the rest follows as the model writes it, in the same answer, so nothing on the page is loaded twice or
// flickers. It is there only until the file is: then the page itself takes its place. Nothing of it is kept.
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { isStyle, ownStyles, showsAlready, type PageText } from '@shared/page-writing'
import type { DraftPage } from '@shared/preview'
import { siteParts, siteUrl, type Site } from './site'

const MOST = 2 * 1024 * 1024

interface Draft { chatId: string; by: string; step: string; full: string; text: string; over: boolean; told: boolean; site: Site; readers: Set<ReadableStreamDefaultController<Uint8Array>> }

export interface DraftHost {
  /** The chat's folder and work copies. */
  folders(chatId: string): string[] | null
  tell(chatId: string): void
  open(site: Site, chatId: string): void
  close(id: string): void
}

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s)

export class Drafts {
  private now = new Map<string, Draft>()
  /** Style files written in this reply, by chat and place, while they may not be on the disk yet. */
  private styles = new Map<string, Map<string, string>>()
  constructor(private host: DraftHost) {}

  /** The page of a chat that is being written and can be looked at. */
  of(chatId: string): DraftPage | undefined {
    const d = this.now.get(chatId)
    return d?.told ? { id: d.site.id, src: siteUrl(d.site), full: d.full, by: d.by } : undefined
  }

  hear(chatId: string, by: string, step: string, cwd: string, piece: PageText): void {
    if (isStyle(piece.path)) {
      const full = path.resolve(cwd, piece.path)
      let of = this.styles.get(chatId)
      if (!of) this.styles.set(chatId, (of = new Map()))
      const text = (piece.first ? '' : of.get(full) || '') + piece.text
      if (text.length < MOST && (of.has(full) || of.size < 12)) of.set(full, text)
      const waits = this.now.get(chatId)
      if (piece.end && waits) this.look(waits)
      return
    }
    let d = this.now.get(chatId)
    if (piece.first) {
      const site = this.place(chatId, path.resolve(cwd, piece.path))
      // The one that is looked at stays: several pages written one after the other are not a slide show.
      if (!site || (d?.told && !fs.existsSync(d.full))) return
      this.drop(chatId)
      d = { chatId, by, step, full: path.resolve(cwd, piece.path), text: '', over: false, told: false, site, readers: new Set() }
      site.draft = (start) => this.stream(d!, start)
      this.now.set(chatId, d)
    }
    if (!d || d.step !== step || d.over || path.resolve(cwd, piece.path) !== d.full) return
    if (piece.text && d.text.length < MOST) {
      d.text += piece.text
      for (const r of d.readers) r.enqueue(bytes(piece.text))
    }
    if (piece.end) {
      d.over = true
      for (const r of d.readers) r.close()
      d.readers.clear()
    }
    this.look(d)
  }

  /** On show from the moment there is something to see, and its own style files are there: without them it would look broken, not unfinished. */
  private look(d: Draft): void {
    if (d.told || !showsAlready(d.text)) return
    const styles = new Map<string, () => Buffer | null>()
    for (const full of this.styles.get(d.chatId)?.keys() || []) {
      const rel = path.relative(d.site.root, fs.existsSync(path.dirname(full)) ? path.join(fs.realpathSync(path.dirname(full)), path.basename(full)) : full).split(path.sep).join('/')
      if (siteParts(rel.split('/').map(encodeURIComponent).join('/'))?.length) styles.set(rel.toLowerCase(), () => Buffer.from(this.styles.get(d.chatId)?.get(full) || ''))
    }
    const from = path.posix.dirname(d.site.page)
    for (const href of ownStyles(d.text)) {
      const rel = href.startsWith('/') ? href.slice(1) : path.posix.join(from, href)
      if (!styles.has(rel.toLowerCase()) && !fs.existsSync(path.join(d.site.root, rel))) return
    }
    if (styles.size) d.site.then = styles
    d.told = true
    this.host.open(d.site, d.chatId)
    this.host.tell(d.chatId)
  }

  /** The reply is over. */
  over(chatId: string): void {
    this.styles.delete(chatId)
    this.drop(chatId)
  }

  /** The page itself is there. */
  drop(chatId: string): void {
    const d = this.now.get(chatId)
    if (!d) return
    this.now.delete(chatId)
    for (const r of d.readers) r.close()
    d.readers.clear()
    if (d.told) this.host.close(d.site.id)
  }

  /** A page that is there already keeps showing what it is: only a new one is drawn while it is written. */
  private place(chatId: string, full: string): Site | null {
    const bound = this.host.folders(chatId)?.find((f) => { const rel = path.relative(f, full); return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel) })
    if (!bound || fs.existsSync(full)) return null
    try {
      let dir = path.dirname(full)
      while (!fs.existsSync(dir) && dir !== bound) dir = path.dirname(dir)
      const [root, top] = [fs.realpathSync(dir), fs.realpathSync(bound)]
      const out = path.relative(top, root)
      const parts = siteParts(path.relative(dir, full).split(path.sep).map(encodeURIComponent).join('/'))
      if (out.startsWith('..') || path.isAbsolute(out) || !parts?.length) return null
      return { id: randomBytes(12).toString('hex'), root, page: parts.join('/'), online: false, asked: new Set() }
    } catch {
      return null
    }
  }

  private stream(d: Draft, start: (html: string) => string): ReadableStream<Uint8Array> {
    let mine: ReadableStreamDefaultController<Uint8Array>
    return new ReadableStream<Uint8Array>({
      start: (c) => {
        mine = c
        c.enqueue(bytes(start(d.text)))
        if (d.over || this.now.get(d.chatId) !== d) c.close()
        else d.readers.add(c)
      },
      cancel: () => void d.readers.delete(mine),
    })
  }
}
