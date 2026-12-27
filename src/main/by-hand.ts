// It learns from the person's own hands (10.0). When a request is over, the app knows how the team left each file (the
// record behind the line of time). When the person writes again, the few files that are otherwise since are compared, on
// the spot and without a model (shared/by-hand.ts), and what is lasting in the change is kept as a note, said in the
// same one line as their own words. The same for the version they took of three, and for an older one they brought back.
//
// What was seen once is kept as a fingerprint only, never as words. One short look of the everyday model, a few a day at
// most, goes to a clear change of wording no rule explains; it answers in fixed words and never writes a note itself.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { changedLines, type Compared, compareByHand, compareCommit, compareTaken, HAND_MAX, kindOf, type Lesson, LOOK_SYSTEM, lookAt, readLook, spokenFile } from '@shared/by-hand'
import { flatText, scopeKey } from '@shared/memory'
import type { MemoryNote } from '@shared/types'
import type { MemoryStore } from './memory'
import { readJson, writeJson } from './util'

/** Files of one folder that are watched for a change by hand, the newest first. */
const FILES = 60
const FOLDERS = 40
/** More at once than this was a tool, not a hand. */
const AT_ONCE = 8
const KEEP_MS = 30 * 86_400_000
const SEEN_MS = 120 * 86_400_000
export const LOOKS_PER_DAY = 3
/** The most notes one change makes. */
const NOTES = 8

interface LeftFile { id: string; size: number; mtime: number }
interface Left { /** The last record read of each chat that works here: once each. */ recs: Record<string, string>; at: number; since: number; chatId: string; files: Record<string, LeftFile> }
interface State {
  left: Record<string, Left>
  /** What was seen once: the fingerprint of the lesson, and of the changes it was seen in. */
  seen: Record<string, { in: string[]; at: number }>
  day: string
  looks: number
}

/** What the record says the last request left: each file, and the name of its bytes. */
export interface LeftBy { rec: string; root: string; since: number; files: { path: string; id: string; size: number }[]; gone: string[] }

export interface HandHost {
  dataDir: string
  memory: MemoryStore
  /** Whether anything may be learned in this chat: memory is on, nobody else shares it, a person sits before it. */
  may(chatId: string): boolean
  leftBy(chatId: string): LeftBy | null
  bytes(id: string): Buffer | null
  /** Somebody of the team is at work in this folder: what changes there now may be theirs. */
  busy(root: string): boolean
  titleOf(chatId: string): string
  /** One answer of the everyday model, or null when no account may be used for that now. */
  ask?(system: string, prompt: string): Promise<string> | null
}

const mark = (s: string): string => createHash('sha256').update(s).digest('hex').slice(0, 16)
const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
const today = (): string => new Date().toISOString().slice(0, 10)

/** One file out of a zip, by its list of contents. Null when it is not there or not to be read. */
function unzip(zip: Buffer, name: string): Buffer | null {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
  if (end < 0) return null
  let at = zip.readUInt32LE(end + 16)
  for (let n = zip.readUInt16LE(end + 10); n > 0 && at + 46 <= zip.length && zip.readUInt32LE(at) === 0x02014b50; n--) {
    const [method, packed, size, len, extra, note, from] = [zip.readUInt16LE(at + 10), zip.readUInt32LE(at + 20), zip.readUInt32LE(at + 24), zip.readUInt16LE(at + 28), zip.readUInt16LE(at + 30), zip.readUInt16LE(at + 32), zip.readUInt32LE(at + 42)]
    if (zip.toString('utf8', at + 46, at + 46 + len) === name) {
      if (size > 4_000_000) return null
      const start = from + 30 + zip.readUInt16LE(from + 26) + zip.readUInt16LE(from + 28)
      const body = zip.subarray(start, start + packed)
      return method === 0 ? body : method === 8 ? zlib.inflateRawSync(body, { maxOutputLength: 4_000_000 }) : null
    }
    at += 46 + len + extra + note
  }
  return null
}

/** The words of a Word file, a line for each paragraph; its headings as in Markdown, its tables row by row. */
export function wordText(file: Buffer): string | null {
  try {
    const xml = unzip(file, 'word/document.xml')?.toString('utf8')
    if (!xml) return null
    const plain = (p: string): string => p.replace(/<w:tab\/>/g, ' ').replace(/<w:br[^>]*\/>/g, '\n').replace(/<w:(?:instrText|delText)\b[\s\S]*?<\/w:(?:instrText|delText)>/g, '').replace(/<[^>]+>/g, '')
    const table = (t: string): string => {
      const rows = [...t.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((r) => `| ${[...r[0].matchAll(/<w:tc[ >][\s\S]*?<\/w:tc>/g)].map((c) => plain(c[0]).trim()).join(' | ')} |`)
      return rows.length ? `\n${rows[0]}\n${rows[0].replace(/[^|]+/g, ' --- ')}\n${rows.slice(1).join('\n')}\n` : ''
    }
    return xml.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, (t) => `<w:p>${table(t).replace(/\n/g, '<w:br/>')}</w:p>`)
      .split('</w:p>').map((p) => { const h = /<w:pStyle w:val="(?:Heading|berschrift|Naslov)(\d)"/i.exec(p); return `${h ? `${'#'.repeat(Number(h[1]))} ` : ''}${plain(p).trimEnd()}` })
      .join('\n').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim()
  } catch { return null }
}

/** The text of a file's bytes, or null for what is no text. */
function textOf(name: string, b: Buffer): string | null {
  if (/\.docx$/i.test(name)) return wordText(b)
  return b.length > HAND_MAX * 2 || b.subarray(0, 8000).includes(0) ? null : b.toString('utf8')
}

/** The whole message of a commit made a moment ago: Git keeps it as a file of its own then. Nothing is started for it. */
function commitText(cwd: string, id: string): string {
  try {
    const b = zlib.inflateSync(fs.readFileSync(path.join(cwd, '.git', 'objects', id.slice(0, 2), id.slice(2))), { maxOutputLength: 64_000 }).toString('utf8')
    return b.startsWith('commit ') ? b.slice(b.indexOf('\n\n') + 2).trim() : ''
  } catch { return '' }
}

/** What the person did to the files, for the agent that goes on with them, and the notes it made. */
export interface HandNews { files: string[]; notes: MemoryNote[] }

/** What goes ahead of the person's message: which files are theirs now, and the wishes in it. Nothing when they touched nothing. */
export function handNote(n: HandNews): string {
  if (!n.files.length && !n.notes.length) return ''
  const names = n.files.map((f) => f.replace(/[<>\n]/g, ' ')).join(', ')
  const wishes = n.notes.map((x) => `- ${x.body.replace(/[<>]/g, ' ')}`).join('\n')
  return `(From Ensemble, not from the person.${names ? ` They changed ${names} by hand since you left it. Read it again before you edit it, and keep what they did.` : ''}${wishes ? ` Their change shows how they want it from now on, in everything you make:\n${wishes}\n` : ''})\n\n`
}

export class ByHand {
  private file: string
  private state: State
  /** Looks under way, for the checks. */
  private looking: Promise<unknown> = Promise.resolve()

  constructor(private host: HandHost) {
    this.file = path.join(host.dataDir, 'by-hand.json')
    this.state = { left: {}, seen: {}, day: today(), looks: 0, ...readJson<Partial<State>>(this.file, {}) }
  }

  private save(): void {
    const now = Date.now()
    const left = Object.entries(this.state.left).filter(([, l]) => now - l.at < KEEP_MS && Object.keys(l.files).length).sort((a, b) => b[1].at - a[1].at).slice(0, FOLDERS)
    this.state.left = Object.fromEntries(left)
    this.state.seen = Object.fromEntries(Object.entries(this.state.seen).filter(([, s]) => now - s.at < SEEN_MS).slice(-2000))
    writeJson(this.file, this.state)
  }

  /** A request is over and written down: how the team left its files is remembered, until the person writes again. */
  closed(chatId: string): void {
    const by = this.host.leftBy(chatId)
    if (!by) return
    const key = scopeKey(by.root)!
    const had = this.state.left[key]
    if (had?.recs[chatId] === by.rec) return
    const files: Record<string, LeftFile> = {}
    for (const f of by.files) {
      if (!kindOf(f.path) || Object.keys(files).length >= FILES) continue
      try {
        const s = fs.statSync(path.join(by.root, f.path))
        // Changed again within the moment it took to write down: it is looked at as such.
        files[f.path] = { id: f.id, size: s.size, mtime: s.size === f.size ? s.mtimeMs : 0 }
      } catch { /* gone again */ }
    }
    if (!Object.keys(files).length && !by.gone.length) return
    // Whoever's request it was: what it touched is the team's again, and no change of the person's.
    const rest = Object.entries(had?.files || {}).filter(([p]) => !files[p] && !by.gone.includes(p))
    this.state.left[key] = { recs: Object.fromEntries([[chatId, by.rec], ...Object.entries(had?.recs || {}).filter(([c]) => c !== chatId)].slice(0, 40)), at: Date.now(), since: by.since, chatId, files: Object.fromEntries([...Object.entries(files), ...rest].slice(0, FILES)) }
    this.save()
  }

  /**
   * The person writes again: what they did to the team's files since then. Only the files the team left are looked at,
   * and only those that are not as they were are read, so a message never waits for it.
   */
  noticed(chat: { id: string; cwd: string }): HandNews | null {
    const key = scopeKey(chat.cwd)
    const left = key ? this.state.left[key] : undefined
    if (!left || !this.host.may(chat.id) || this.host.busy(chat.cwd)) return null
    const other: { path: string; was: LeftFile; now: LeftFile }[] = []
    for (const [p, f] of Object.entries(left.files)) {
      try {
        const s = fs.statSync(path.join(chat.cwd, p))
        if (s.size !== f.size || s.mtimeMs !== f.mtime) other.push({ path: p, was: f, now: { id: '', size: s.size, mtime: s.mtimeMs } })
      } catch { delete left.files[p] }
    }
    const git = this.gitSince(chat.cwd, left)
    if (!other.length && !git.got) return null
    const found: { from: string; key: string; file: string; got: Compared }[] = []
    const changed: string[] = []
    for (const o of other) {
      let b: Buffer
      try { b = fs.readFileSync(path.join(chat.cwd, o.path)) } catch { continue }
      o.now.id = sha(b)
      left.files[o.path] = o.now
      if (o.now.id === o.was.id) continue
      changed.push(o.path)
      // Another branch was checked out, or a tool went over the whole project: nobody's hand.
      if (git.moved || other.length > AT_ONCE) continue
      const before = this.host.bytes(o.was.id)
      const [x, y] = [before && textOf(o.path, before), textOf(o.path, b)]
      if (x && y) found.push({ from: spokenFile(o.path), key: `${o.path}:${o.was.id}`, file: o.path, got: compareByHand(o.path, x, y) })
    }
    if (git.got) found.push({ from: 'the commit message', key: `commit:${git.id}`, file: 'commit message', got: git.got })
    const notes = found.flatMap((f) => this.keep(chat, f.got.lessons, f.from, f.key)).slice(0, NOTES)
    left.at = Date.now()
    this.save()
    // One look at most: the file in which the most is left open.
    const open = found.filter((f) => f.got.open).sort((x, y) => y.got.open!.length - x.got.open!.length)[0]
    if (open) this.look(chat, open)
    return changed.length || notes.length ? { files: git.moved ? [] : changed.slice(0, AT_ONCE), notes } : null
  }

  /** What Git's own log says happened since: a commit of the team's written anew, or files that came from elsewhere. Reads one small file, starts nothing. */
  private gitSince(cwd: string, left: Left): { moved: boolean; got: Compared | null; id: string } {
    const out = { moved: false, got: null as Compared | null, id: '' }
    try {
      const file = path.join(cwd, '.git', 'logs', 'HEAD')
      const s = fs.statSync(file)
      if (s.mtimeMs < left.at) return out
      const fd = fs.openSync(file, 'r')
      const b = Buffer.alloc(Math.min(s.size, 16_000))
      try { fs.readSync(fd, b, 0, b.length, s.size - b.length) } finally { fs.closeSync(fd) }
      const lines = b.toString('utf8').split('\n').map((l) => /^[0-9a-f]{40,64} ([0-9a-f]{40,64}) .*> (\d+) [+-]\d{4}\t(.*)$/.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ id: m[1], at: Number(m[2]) * 1000 + 999, what: m[3] }))
      const said = (w: string): string => w.replace(/^commit(?: \([^)]*\))?: /, '')
      lines.forEach((l, i) => {
        if (l.at <= left.at) return
        if (/^(?:checkout|pull|merge|reset|rebase|clone|cherry-pick|revert)\b/.test(l.what)) out.moved = true
        const was = lines[i - 1]
        // Theirs only when the one before it was made while the team worked.
        if (/^commit \(amend\): /.test(l.what) && was && /^commit/.test(was.what) && was.at >= left.since && was.at <= left.at + 999) {
          const [a, b] = [commitText(cwd, was.id), commitText(cwd, l.id)]
          const lessons = compareCommit(said(was.what), said(l.what))
          out.got = { lessons, unread: [], open: !lessons.length && a && b ? changedLines(a, b) : '' }
          out.id = l.id
        }
      })
    } catch { /* no repository, or none that writes a log */ }
    return out
  }

  /** The person took one of several versions over the others. */
  took(chat: { id: string; cwd: string }, taken: string, others: string[], what: string): MemoryNote[] {
    if (!this.host.may(chat.id)) return []
    const notes = this.keep(chat, compareTaken(taken, others), what, `took:${mark(taken)}`, 'choice')
    this.save()
    return notes
  }

  /** The person brought an older version back: what the newer one had done to it was not wanted. Never plain from once. */
  broughtBack(chat: { id: string; cwd: string }, name: string, newer: string, older: string): MemoryNote[] {
    if (!this.host.may(chat.id)) return []
    const lessons = compareByHand(name, newer, older).lessons.map((l) => ({ ...l, plain: false }))
    const notes = this.keep(chat, lessons, spokenFile(name), `back:${mark(newer)}`, 'return')
    this.save()
    return notes
  }

  /** The app itself wrote these files at the person's word (an older version, a moment of the line): no change of their hand. */
  asIs(cwd: string, files: string[]): void {
    const left = this.state.left[scopeKey(cwd) || '']
    if (!left) return
    for (const f of files) {
      const p = path.isAbsolute(f) ? path.relative(cwd, f).replace(/\\/g, '/') : f
      if (!left.files[p]) continue
      try {
        const at = path.join(cwd, p)
        const s = fs.statSync(at)
        left.files[p] = { id: sha(fs.readFileSync(at)), size: s.size, mtime: s.mtimeMs }
      } catch { delete left.files[p] }
    }
    this.save()
  }

  /** Lessons that are plain, or seen for the second time, become notes. */
  private keep(chat: { id: string; cwd: string }, lessons: Lesson[], from: string, change: string, how: 'change' | 'choice' | 'return' = 'change'): MemoryNote[] {
    const memory = this.host.memory
    const notes: MemoryNote[] = []
    const at = mark(change)
    for (const l of lessons) {
      const scope = l.scope === 'everywhere' ? null : scopeKey(chat.cwd)
      const print = mark(`${l.scope === 'everywhere' ? '' : scope}|${l.slot}|${flatText(l.body)}`)
      const had = this.state.seen[print]
      const again = !!had && !had.in.includes(at)
      if (!l.plain && !again) {
        if (!had) this.state.seen[print] = { in: [at], at: Date.now() }
        continue
      }
      if (notes.length >= NOTES || memory.says(l.body, scope)) continue
      const same = memory.notes.filter((n) => n.source?.slot === l.slot && (n.scope || null) === scope)
      // They took this very lesson away: their hand does not bring it back.
      if (same.some((n) => n.status === 'replaced' && flatText(n.body) === flatText(l.body) && n.versions?.some((v) => v.why === 'removed'))) continue
      const old = same.find((n) => n.status === 'active')
      notes.push(memory.save({ ...(old ? { id: old.id } : {}), title: l.title, body: l.body, kind: 'preference', scope, trust: 'user', untold: 'new', source: { by: 'hand', chatId: chat.id, chatTitle: this.host.titleOf(chat.id), slot: l.slot, from, how, at: Date.now() } }, 'hand'))
      delete this.state.seen[print]
    }
    return notes
  }

  /** The one short look: in the background, a few a day, and only when an account may be used for such things. */
  private look(chat: { id: string; cwd: string }, f: { from: string; key: string; file: string; got: Compared }): void {
    if (this.state.day !== today()) { this.state.day = today(); this.state.looks = 0 }
    if (this.state.looks >= LOOKS_PER_DAY || !this.host.ask) return
    const answer = this.host.ask(LOOK_SYSTEM, lookAt(f.file, f.got.open!, f.got.lessons.filter((l) => l.plain)))
    if (!answer) return
    this.state.looks++
    this.looking = answer.then((raw) => {
      this.keep(chat, readLook(raw), f.from, f.key)
      this.save()
    }).catch(() => {})
  }

  /** For checks: until the look under way has answered. */
  settled(): Promise<unknown> {
    return this.looking
  }

  /** The chat's folder is no longer the team's business. */
  forget(chatId: string): void {
    for (const [k, l] of Object.entries(this.state.left)) {
      delete l.recs[chatId]
      if (l.chatId === chatId) delete this.state.left[k]
    }
    this.save()
  }
}
