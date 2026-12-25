// What a chat has to show: kept in one small file beside its transcripts, worked out from what agents did.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import type { Shown, ShownKind } from '@shared/preview'
import { mediaKind } from '@shared/tools'

const MAX = 60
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
  return /<script[^>]+src\s*=\s*["'][^"']+\.(tsx?|jsx|vue|svelte)["']/i.test(html) || /%(PUBLIC_URL|BASE_URL|sveltekit\.\w+|VITE_\w+)%/.test(html) ||
    /<script[^>]+src\s*=\s*["']\/?src\/main\.(m?js)["']/i.test(html) || /\{%-?\s*(extends|block|include|if|for)\b|<%[=-]?|\{\{>?\s*[\w.$|\s]+\}\}/.test(html.replace(/<script[^]*?<\/script>/gi, ''))
}

/** A name a person would use: the page's own title, or its file name made readable. */
export function titleOf(file: string, html?: string): string {
  const own = html && clip(/<title[^>]*>([^<]{1,300})/i.exec(html)?.[1]?.replace(/&amp;/g, '&').replace(/&[a-z#0-9]+;/gi, ' '), 80)
  if (own) return own
  const name = path.posix.basename(slash(file)).replace(/\.[^.]+$/, '')
  const base = /^index$/i.test(name) ? path.posix.basename(path.posix.dirname(slash(file))) || name : name
  const said = base.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  return clip(said ? said[0].toUpperCase() + said.slice(1) : name, 80) || 'Page'
}

/** The files a finished step wrote. */
export function filesWritten(name: string, input: unknown): string[] {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  if (/^(Edit|Write|MultiEdit)$/.test(name)) return typeof i.file_path === 'string' ? [i.file_path] : []
  if (name === 'FileChange' && Array.isArray(i.changes))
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
}

const keyOf = (t: { full?: string; url?: string }): string => {
  if (t.url) return `url|${new URL(t.url).host.replace('127.0.0.1', 'localhost')}${new URL(t.url).pathname.replace(/\/$/, '')}`
  const p = slash(path.resolve(t.full || ''))
  return `file|${process.platform === 'linux' ? p : p.toLowerCase()}`
}

/** Newest first, with a head start for what an agent put there and for what can be looked at as a whole. */
export function order(list: Shown[]): Shown[] {
  const rank = (s: Shown): number => s.at + (s.from === 'shown' ? 20 * 60_000 : 0) + (s.kind === 'app' || s.kind === 'page' ? 10 * 60_000 : 0)
  return [...list].sort((a, b) => rank(b) - rank(a))
}

export class ShownStore {
  private lists = new Map<string, Shown[]>()
  private due = new Map<string, NodeJS.Timeout>()
  /** Deleted chats: something still being looked at when its chat went must not bring its folder back. */
  private gone = new Set<string>()

  constructor(private dir: (chatId: string) => string) {}

  private file(chatId: string): string {
    return path.join(this.dir(chatId), 'shown.json')
  }

  /** Whether this chat has a list of its own yet; without one it is worked out from the transcript, once. */
  known(chatId: string): boolean {
    return this.lists.has(chatId) || fs.existsSync(this.file(chatId))
  }

  list(chatId: string): Shown[] {
    let list = this.lists.get(chatId)
    if (list) return list
    list = []
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(chatId), 'utf8')) as { shown?: unknown }
      for (const s of Array.isArray(raw.shown) ? (raw.shown as Shown[]) : []) {
        if (s && typeof s.id === 'string' && typeof s.title === 'string' && typeof s.at === 'number' && (s.url ? localUrl(s.url) : typeof s.full === 'string')) list.push({ ...s, chatId })
      }
    } catch {
      /* nothing yet, or a file that was cut short: it fills again */
    }
    this.lists.set(chatId, list)
    return list
  }

  put(chatId: string, t: Target): Shown {
    const list = this.list(chatId)
    const key = keyOf(t)
    const id = createHash('sha256').update(`${chatId}|${key}`).digest('hex').slice(0, 20)
    const old = list.find((s) => s.id === id)
    const said = t.from === 'shown'
    const at = t.at ?? Date.now()
    const next: Shown = {
      id, chatId, kind: t.kind,
      // What an agent called it stays when the app only sees the file change again.
      title: (said || !old || old.from === 'found' ? clip(t.title, 80) : old.title) || 'Untitled',
      ...(t.path ? { path: slash(t.path) } : {}), ...(t.full ? { full: path.resolve(t.full) } : {}), ...(t.url ? { url: t.url } : {}),
      ...(t.by || old?.by ? { by: t.by || old?.by } : {}),
      at: Math.max(at, old?.at || 0),
      ...(said ? (clip(t.note, 200) ? { note: clip(t.note, 200) } : {}) : old?.note ? { note: old.note } : {}),
      from: said || old?.from === 'shown' ? 'shown' : 'found',
      // Seen again at the same moment (the row and the change list tell of one write) is not another version.
      version: !old ? 1 : said && old.from === 'found' ? Math.max(1, old.version) : at > old.at || said ? old.version + 1 : old.version,
    }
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
  bump(chatId: string, id: string, at = Date.now()): void {
    const s = this.list(chatId).find((x) => x.id === id)
    if (!s || at <= s.at) return
    s.at = at
    this.save(chatId)
  }

  drop(chatId: string, ids: Set<string>): void {
    const list = this.list(chatId)
    const left = list.filter((s) => !ids.has(s.id))
    if (left.length === list.length) return
    list.splice(0, list.length, ...left)
    this.save(chatId)
  }

  save(chatId: string): void {
    if (this.due.has(chatId) || this.gone.has(chatId)) return
    const t = setTimeout(() => this.write(chatId), 400)
    t.unref?.()
    this.due.set(chatId, t)
  }

  private write(chatId: string): void {
    clearTimeout(this.due.get(chatId))
    this.due.delete(chatId)
    const list = this.lists.get(chatId)
    if (!list) return
    try {
      const file = this.file(chatId)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(`${file}.tmp`, JSON.stringify({ shown: list }))
      fs.renameSync(`${file}.tmp`, file)
    } catch {
      /* the next change writes it again */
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
  }
}
