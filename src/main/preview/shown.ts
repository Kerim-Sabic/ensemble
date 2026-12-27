// What a chat has to show: kept in one small file beside its transcripts, worked out from what agents did.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { cleanFindings, PRESSED, type Finding } from '@shared/look'
import type { KeptFile, Shown, ShownKind, ShownVersion } from '@shared/preview'
import { mediaKind } from '@shared/tools'

const MAX = 60
/** Versions kept of one thing, with their pictures. */
const PAST = 12
const slash = (p: string): string => p.replace(/\\/g, '/')
const clip = (s: unknown, n: number): string => {
  // eslint-disable-next-line no-control-regex
  const t = typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t
}

/** What a file is to a person who looks at it, or null when it is part of how something works. */
export function shownKind(file: string): ShownKind | null {
  if (/\.(html?|xhtml)$/i.test(file)) return 'page'
  const media = mediaKind(file) || (/\.avif$/i.test(file) ? 'image' : null)
  if (media) return media === 'image' ? 'picture' : media
  if (/\.(pdf|docx?|odt|pptx?|rtf|md|markdown)$/i.test(file)) return 'document'
  if (/\.(csv|tsv|xlsx?|ods)$/i.test(file)) return 'table'
  return null
}

/** Folders and names that are how something is made or checked, not what was made. */
const INNER = /(^|\/)(node_modules|bower_components|\.[^/]+|__pycache__|coverage|__tests__|tests?|specs?|e2e|cypress|fixtures?|__mocks__|__snapshots__|storybook-static|playwright-report|test-results|templates?|partials|includes|layouts?|vendor|venv|site-packages)\//i
const TESTISH = /(^|\/)[^/]*[._-](test|spec|stories|snap|fixture|mock)s?\.[^/]+$|(^|\/)(test|spec)[-_.][^/]*$/i
const HOUSE = /(^|\/)(readme|changelog|license|licence|contributing|code_of_conduct|security|claude|agents|gemini|todo|notes?|plan|memory|skill)(\.[^/]*)?\.(md|markdown|html?)$/i
/** Small pictures a site is built with, which are seen in the page itself. */
const PARTS = /(^|\/)(favicon[^/]*|icon[-_]?\d*|apple-touch[^/]*|logo[-_]?\d*|sprite[^/]*|mask[^/]*)\.[a-z]+$|(^|\/)(icons?|sprites?|fonts?)\//i

export function worthShowing(rel: string): boolean {
  const p = slash(rel)
  const kind = shownKind(p)
  if (!kind || INNER.test(`/${p}`) || TESTISH.test(p) || HOUSE.test(p)) return false
  return kind !== 'picture' || !PARTS.test(p)
}

/** A page that needs its project running first, or is a template: opened as a file it would be blank. */
export function needsBuilding(html: string): boolean {
  // Every count has an end: a page made of beginnings alone is read in the same time as any other.
  return /<script\b[^>]{0,600}?\ssrc\s{0,9}=\s{0,9}["'][^"'>]{1,400}\.(?:tsx?|jsx|vue|svelte)["']/i.test(html) || /%(PUBLIC_URL|BASE_URL|sveltekit\.\w+|VITE_\w+)%/.test(html) ||
    /<script\b[^>]{0,600}?\ssrc\s{0,9}=\s{0,9}["']\/?src\/main\.(m?js)["']/i.test(html) || /\{%-?\s{0,99}(extends|block|include|if|for)\b|<%[=-]?|\{\{>?[\w.$|\s]{1,200}\}\}/.test(withoutScripts(html))
}

function withoutScripts(html: string): string {
  const opens = /<script/gi
  const ends = /<\/script>/gi
  let out = ''
  let at = 0
  for (;;) {
    opens.lastIndex = at
    const from = opens.exec(html)
    ends.lastIndex = from?.index ?? 0
    const to = from && ends.exec(html)
    if (!from || !to) return out + html.slice(at)
    out += html.slice(at, from.index)
    at = to.index + to[0].length
  }
}

/** A name a person would use: the page's own title, or its file name made readable. */
export function titleOf(file: string, html?: string): string {
  const own = html && clip(/<title(?:\s[^>]{0,200})?>([^<]{1,300})/i.exec(html)?.[1]?.replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' '), 80)
  if (own) return own
  const name = path.posix.basename(slash(file)).replace(/\.[^.]+$/, '')
  const base = /^index$/i.test(name) ? path.posix.basename(path.posix.dirname(slash(file))) || name : name
  const said = base.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return clip(said ? said[0].toUpperCase() + said.slice(1) : name, 80) || 'Page'
}

/** A picture's name, when its file was given one a person would use. Empty for one a program made up ("ig_0c1f…", "image-3"). */
export function pictureName(file: string): string {
  const said = titleOf(file).replace(/\s+\d{1,3}$/, '')
  const made = /^(?:ig|img|image|picture|output|generated|download|untitled|pasted|screenshot|call|exec)\b/i.test(said) || said.split(' ').some((w) => w.length > 5 && (/\d/.test(w) || !/[aeiouy]/i.test(w)))
  return made || !/\p{L}{3}/u.test(said) ? '' : said
}

/** The files a finished step wrote. */
export function filesWritten(name: string, input: unknown): string[] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (/^(Edit|Write|MultiEdit)$/.test(name)) return typeof i.file_path === 'string' ? [i.file_path] : []
  if (/^(?:FileChange|mcp__team__change_files)$/.test(name) && Array.isArray(i.changes))
    return (i.changes as { path?: unknown; kind?: unknown }[]).filter((c) => typeof c?.path === 'string' && c.kind !== 'delete').map((c) => c.path as string).slice(0, 200)
  return []
}

/** "Local: http://localhost:5173/" in what a command printed: the last address it named on this computer. */
export function localAddress(text: string): string | null {
  if (!/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]/.test(text)) return null
  // eslint-disable-next-line no-control-regex
  const plain = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '')
  let last: string | null = null
  for (const m of plain.matchAll(/\bhttps?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})(\/[^\s"'`<>)\]]*)?/gi)) last = m[0]
  return last && localUrl(last)
}

/** An address of a program on this computer, in the one form a frame may load, or null. */
export function localUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 2000) return null
  try {
    const u = new URL(raw.trim())
    if (u.protocol !== 'http:' || u.username || u.password) return null
    if (/^(0\.0\.0\.0|\[::1?\])$/.test(u.hostname)) u.hostname = 'localhost'
    return /^(localhost|127\.0\.0\.1)$/.test(u.hostname) ? u.href : null
  } catch {
    return null
  }
}

export interface Target {
  kind: ShownKind
  title: string
  full?: string
  path?: string
  url?: string
  by?: string
  note?: string
  from: 'shown' | 'found'
  at?: number
  /** The same thing where it stood before (its work copy was merged): its versions come along. */
  was?: Shown
}

const keyOf = (t: { full?: string; url?: string }): string => {
  if (t.url) return `url|${new URL(t.url).host.replace('127.0.0.1', 'localhost')}${new URL(t.url).pathname.replace(/\/$/, '')}`
  const p = slash(path.resolve(t.full || ''))
  return `file|${process.platform === 'linux' ? p : p.toLowerCase()}`
}

/** Newest first, with a head start for what an agent put there and for what can be looked at as a whole. */
export function order<T extends Shown>(list: T[]): T[] {
  const rank = (s: Shown): number => s.at + (s.from === 'shown' ? 20 * 60_000 : 0) + (s.kind === 'app' || s.kind === 'page' ? 10 * 60_000 : 0)
  return [...list].sort((a, b) => rank(b) - rank(a))
}

/** Gone from the disk since then: not shown, and kept for a day in case it comes back. */
export type Kept = Shown & { away?: number }
const DAY = 86_400_000

export class ShownStore {
  private lists = new Map<string, Kept[]>()
  private due = new Map<string, NodeJS.Timeout>()
  /** Deleted chats: something still being looked at when its chat went must not bring its folder back. */
  private gone = new Set<string>()
  /** Lists that are all there: read from their file, or filled from the transcript. */
  private whole = new Set<string>()
  /** Things an agent is changing right now, by chat: what it writes until it stops or shows it is one version. */
  private going = new Map<string, Map<string, string>>()

  constructor(private dir: (chatId: string) => string) {}

  private file(chatId: string): string {
    return path.join(this.dir(chatId), 'shown.json')
  }

  /** Whether this chat has a list of its own yet; without one it is worked out from the transcript, once. */
  known(chatId: string): boolean {
    this.list(chatId)
    return this.whole.has(chatId)
  }

  /** Everything the transcript has is on the list. */
  filled(chatId: string): void {
    if (this.gone.has(chatId)) return
    this.whole.add(chatId)
    this.save(chatId)
  }

  list(chatId: string): Kept[] {
    let list = this.lists.get(chatId)
    if (list) return list
    list = []
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(chatId), 'utf8')) as { shown?: unknown; part?: true }
      if (Array.isArray(raw.shown) && !raw.part) this.whole.add(chatId)
      for (const s of Array.isArray(raw.shown) ? (raw.shown as Shown[]) : []) {
        if (s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.at === 'number' && (s.url ? localUrl(s.url) : typeof s.full === 'string')) list.push({ ...s, chatId })
      }
    } catch {
      /* nothing yet, or a file that was cut short: it fills again */
    }
    this.lists.set(chatId, list)
    return list
  }

  /** What is on the list for this file or address. */
  of(chatId: string, t: { full?: string; url?: string }): Shown | undefined {
    const key = keyOf(t)
    return this.list(chatId).find((s) => keyOf(s) === key)
  }

  put(chatId: string, t: Target): Shown {
    const list = this.list(chatId)
    const key = keyOf(t)
    const id = createHash('sha256').update(`${chatId}|${key}`).digest('hex').slice(0, 20)
    const old = list.find((s) => s.id === id)
    const said = t.from === 'shown'
    const at = t.at ?? Date.now()
    // One stretch of work by one agent is one version, however many files it writes. Put on show then, by whomever, it is that same version.
    const same = !!old && (this.isGoing(chatId, id, said ? undefined : t.by) || (said ? old.from === 'found' : at <= old.at))
    const note = said ? clip(t.note, 200) : same ? old?.note : ''
    const by = (old && same && (said || at <= old.at) && old.by) || t.by || old?.by
    const version = !old ? 1 : same ? old.version : old.version + 1
    if (said) this.going.get(chatId)?.delete(id)
    else if (!old || at > old.at) this.start(chatId, id, by)
    const past = t.was && (t.was.version > (old?.version || 0) ? t.was : old)
    const next: Shown = {
      id, chatId, kind: t.kind,
      // What an agent called it stays when the app only sees the file change again.
      title: (said || !old || old.from === 'found' ? clip(t.title, 80) : old.title) || 'Untitled',
      ...(t.path ? { path: slash(t.path) } : {}), ...(t.full ? { full: path.resolve(t.full) } : {}), ...(t.url ? { url: t.url } : {}),
      ...(by ? { by } : {}),
      at: Math.max(at, old?.at || 0),
      ...(note ? { note } : {}),
      from: said || old?.from === 'shown' ? 'shown' : 'found',
      version,
    }
    if (past) {
      next.version = past.version
      next.versions = past.versions
    } else next.versions = withVersion(old, { v: version, at: next.at, ...(by ? { by } : {}), ...(note ? { note } : {}) })
    if (old) list.splice(list.indexOf(old), 1, next)
    else list.push(next)
    if (list.length > MAX) {
      const keep = new Set(order(list).slice(0, MAX))
      list.splice(0, list.length, ...list.filter((s) => keep.has(s)))
    }
    this.save(chatId)
    return next
  }

  /** A part of a page changed (its css, a picture): the page itself is newer now. */
  bump(chatId: string, id: string, at = Date.now(), by?: string): void {
    const s = this.list(chatId).find((x) => x.id === id)
    if (!s || at <= s.at) return
    if (!this.isGoing(chatId, id, by)) {
      s.version++
      // What was said of the version before does not hold for this one.
      delete s.note
    }
    if (by) s.by = by
    s.at = at
    s.versions = withVersion(s, { v: s.version, at, ...(s.by ? { by: s.by } : {}) })
    this.start(chatId, id, s.by)
    this.save(chatId)
  }

  private isGoing(chatId: string, id: string, by?: string): boolean {
    const who = this.going.get(chatId)?.get(id)
    return who !== undefined && (!by || !who || who === by)
  }

  private start(chatId: string, id: string, by = ''): void {
    let m = this.going.get(chatId)
    if (!m) this.going.set(chatId, (m = new Map()))
    m.set(id, by)
  }

  /** An agent's stretch of work is over, or (without a name) the person said something: what changes next is a new version. */
  settle(chatId: string, by?: string): void {
    const m = this.going.get(chatId)
    if (!m) return
    for (const [id, who] of m) if (by === undefined || who === by) m.delete(id)
  }

  /** The picture of one version, once it is made, and what was found wrong while it was open (absent: nothing certain). */
  drawn(chatId: string, id: string, v: number, look: string, at: number, found?: Finding[], kept?: { files: KeptFile[]; left: number }): boolean {
    const was = this.list(chatId).find((x) => x.id === id)?.versions?.find((x) => x.v === v)
    if (!was) return false
    if (look) was.look = look
    was.drawn = at
    // Changed again while it was open: what was seen is not about what stands there now.
    if (was.at <= at) {
      was.looked = at
      const more = was.pressed ? was.found?.filter((f) => f.after || PRESSED.has(f.kind)) : undefined
      if (found || more?.length) was.found = more?.length ? cleanFindings([...(found || []), ...more]) : found
      else delete was.found
      if (kept?.files.length) {
        was.files = kept.files
        if (kept.left) was.left = kept.left
        else delete was.left
      }
    }
    this.save(chatId)
    return true
  }

  /** What came of trying its buttons, added to what was seen when it was opened. */
  pressed(chatId: string, id: string, v: number, at: number, found: Finding[] | undefined, tried: number): boolean {
    const was = this.list(chatId).find((x) => x.id === id)?.versions?.find((x) => x.v === v)
    if (!was || was.at > at) return false
    was.pressed = at
    // Only where all that was tried is known to answer is there a number to tell.
    if (found) was.tried = tried
    else delete was.tried
    if (found?.length) was.found = cleanFindings([...(was.found || []), ...found])
    this.save(chatId)
    return true
  }

  /** The person brought a version back: it stands there as the newest, with what is known of it. */
  back(chatId: string, id: string, v: number, by: string, files: KeptFile[]): Shown | null {
    const s = this.list(chatId).find((x) => x.id === id)
    const old = s?.versions?.find((x) => x.v === v)
    if (!s || !old) return null
    this.going.get(chatId)?.delete(id)
    s.at = Math.max(Date.now(), s.at + 1)
    s.version++
    s.by = by
    s.note = `Version ${v} again`
    s.versions = withVersion(s, { v: s.version, at: s.at, by, note: s.note, back: v, files, ...(old.look ? { look: old.look } : {}) })
    this.save(chatId)
    return s
  }

  /** The copies of what stands there now, made just before something else takes its place. */
  keep(chatId: string, id: string, files: KeptFile[]): void {
    const now = this.list(chatId).find((x) => x.id === id)?.versions?.at(-1)
    if (!now) return
    const fresh = new Map(files.map((f) => [f.p, f]))
    now.files = [...(now.files || []).filter((f) => !fresh.has(f.p)), ...files]
    this.save(chatId)
  }

  /**
   * What it is made of changed, and it is no new version: a file was changed by hand, or the code of a running program.
   * What was found is not about it any more. `again`: its picture is made anew too. True when that took anything away.
   */
  stale(chatId: string, id: string, again: boolean): boolean {
    const v = this.list(chatId).find((x) => x.id === id)?.versions?.at(-1)
    if (!v || (!v.looked && !(again && v.drawn))) return false
    const said = !!v.found
    delete v.found
    delete v.looked
    delete v.pressed
    delete v.tried
    if (again) v.drawn = 0
    this.save(chatId)
    return said
  }

  /** Its file is there, or not. True when it has been gone for a day and can go from the list. `home`: the folder it was in is there, so it is the file that is gone. */
  seen(chatId: string, s: Kept, there: boolean, home = true, now = Date.now()): boolean {
    if (!there && home && s.away && now - s.away >= DAY) return true
    if (!there === !!s.away) return false
    if (there) delete s.away
    else if (home) s.away = now
    else return false
    this.save(chatId)
    return false
  }

  drop(chatId: string, ids: Set<string>): void {
    const list = this.list(chatId)
    const left = list.filter((s) => !ids.has(s.id))
    if (left.length === list.length) return
    list.splice(0, list.length, ...left)
    this.save(chatId)
  }

  save(chatId: string, ms = 400): void {
    if (this.due.has(chatId) || this.gone.has(chatId)) return
    const t = setTimeout(() => this.write(chatId, true), ms)
    t.unref?.()
    this.due.set(chatId, t)
  }

  private write(chatId: string, again = false): void {
    clearTimeout(this.due.get(chatId))
    this.due.delete(chatId)
    const list = this.lists.get(chatId)
    if (!list) return
    try {
      const file = this.file(chatId)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(this.whole.has(chatId) ? { shown: list } : { shown: list, part: true }))
      fs.renameSync(`${file}.tmp`, file)
    } catch {
      // A full disk, or a file in use: tried again until it is written.
      if (again) this.save(chatId, 5_000)
    }
  }

  flush(): void {
    for (const id of [...this.due.keys()]) this.write(id)
  }

  forget(chatId: string): void {
    this.gone.add(chatId)
    clearTimeout(this.due.get(chatId))
    this.due.delete(chatId)
    this.lists.delete(chatId)
    this.whole.delete(chatId)
    this.going.delete(chatId)
  }
}

/** The versions with this one among them: in place of the same number, or as the newest. */
function withVersion(old: Shown | undefined, next: ShownVersion): ShownVersion[] {
  const had = old?.versions?.length ? old.versions : old ? [{ v: old.version, at: old.at, ...(old.by ? { by: old.by } : {}), ...(old.note ? { note: old.note } : {}) }] : []
  const was = had.find((x) => x.v === next.v)
  // The same version, changed once more: what was wrong with it may not be any longer.
  if (was && next.at > was.at) next = { ...next, found: undefined, looked: undefined, pressed: undefined, tried: undefined }
  return [...had.filter((x) => x.v !== next.v), { ...was, ...next }].sort((a, b) => a.v - b.v).slice(-PAST)
}

/** The style files of its own that a page names, as it names them. One from the web is not its own. */
export function stylesNamed(html: string): string[] {
  const out: string[] = []
  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\brel\s*=\s*["']?[^"'>]*\bstylesheet\b/i.test(tag)) continue
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag)
    const file = (href?.[1] ?? href?.[2] ?? href?.[3] ?? '').replace(/[?#].*$/, '').trim()
    // An address, or one from the top of a server nobody has started: whether that is there cannot be known here.
    if (!file || /^(?:[a-z][a-z\d+.-]*:|\/|\\)/i.test(file)) continue
    try { out.push(decodeURIComponent(file)) } catch { /* not a name of a file */ }
  }
  return [...new Set(out)].slice(0, 12)
}
