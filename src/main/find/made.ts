// What the chats made, for the search: read from each chat's own list (preview/shown.ts keeps it), again only when that
// changed. A chat from before there were lists is read through once, for the pictures and files in it, and what came of
// that is kept beside the index, so no old transcript is read twice.
import fs from 'node:fs'
import path from 'node:path'
import type { Shown } from '@shared/preview'
import { filesWritten, shownKind, titleOf, worthShowing } from '../preview/shown'

export type MadeOne = Pick<Shown, 'id' | 'kind' | 'title' | 'path' | 'full' | 'url' | 'note' | 'at'> & { by?: string; /** Of its last versions, for "from October". */ times: number[]; notes: string[]; look?: string }

interface Kept { stamp: string; list: MadeOne[] }
const OLD_MAX = 64 * 1024 * 1024

export class Made {
  private lists = new Map<string, Kept>()
  private old: Record<string, Kept> | null = null
  constructor(private chatsDir: string, private cache: string) {}

  /** The things of these chats. `slow`: old transcripts too, one after the other, giving way in between. */
  async of(chats: readonly { id: string; cwd: string }[], slow = false, on: () => boolean = () => true): Promise<{ all: Map<string, MadeOne[]>; left: number }> {
    const all = new Map<string, MadeOne[]>()
    let left = 0, wrote = false
    for (let i = 0; i < chats.length && on(); i += 24) {
      await Promise.all(chats.slice(i, i + 24).map(async (c) => {
        if (!/^[\w-]+$/.test(c.id)) return
        const list = await this.listed(c.id)
        if (list) return void all.set(c.id, list)
        const got = await this.before(c, slow)
        if (got === null) left++
        else { all.set(c.id, got.list); wrote ||= got.fresh }
      }))
      if (slow) await new Promise((r) => setTimeout(r, 0))
    }
    for (const id of this.lists.keys()) if (!all.has(id)) this.lists.delete(id)
    if (wrote) this.keep(new Set(chats.map((c) => c.id)))
    return { all, left }
  }

  /** Null: this chat has no list, or only a part of one. */
  private async listed(id: string): Promise<MadeOne[] | null> {
    const file = path.join(this.chatsDir, id, 'result', 'shown.json')
    const st = await fs.promises.stat(file).catch(() => null)
    if (!st) return null
    const stamp = `${st.size}:${st.mtimeMs}`, had = this.lists.get(id)
    if (had?.stamp === stamp) return had.list
    try {
      const raw = JSON.parse(await fs.promises.readFile(file, 'utf8')) as { shown?: (Shown & { away?: number })[]; part?: true }
      if (!Array.isArray(raw.shown) || raw.part) return null
      const list = raw.shown.flatMap((s): MadeOne[] => {
        if (!s || typeof s.id !== 'string' || typeof s.title !== 'string' || typeof s.at !== 'number' || s.away || (!s.full && !s.url)) return []
        const v = (s.versions || []).slice(-8)
        return [{ id: s.id, kind: s.kind, title: s.title, path: s.path, full: s.full, url: s.url, note: s.note, at: s.at, by: s.by, times: [s.at, ...v.map((x) => x.at)], notes: v.flatMap((x) => (x.note && x.note !== s.note ? [x.note] : [])), look: v.findLast((x) => x.look)?.look }]
      })
      this.lists.set(id, { stamp, list })
      return list
    } catch { return null }
  }

  private async before(c: { id: string; cwd: string }, read: boolean): Promise<{ list: MadeOne[]; fresh: boolean } | null> {
    this.old ??= await fs.promises.readFile(this.cache, 'utf8').then((s) => JSON.parse(s) as Record<string, Kept>, () => ({}))
    const dir = path.join(this.chatsDir, c.id)
    const files = (await fs.promises.readdir(dir).catch(() => [] as string[])).filter((f) => /^[^.]+\.json$/.test(f) && f !== 'tasks.json')
    const stats = await Promise.all(files.map((f) => fs.promises.stat(path.join(dir, f)).catch(() => null)))
    const stamp = files.map((f, i) => `${f}:${stats[i]?.size}:${stats[i]?.mtimeMs}`).join('|')
    const had = this.old[c.id]
    if (had?.stamp === stamp) return { list: had.list, fresh: false }
    if (!read) return null
    const by = new Map<string, MadeOne>()
    for (const [i, f] of files.entries()) {
      if (!stats[i] || stats[i].size > OLD_MAX) continue
      try {
        const rows = JSON.parse(await fs.promises.readFile(path.join(dir, f), 'utf8')) as { kind: string; ts: number; path?: string; name?: string; input?: unknown; status?: string }[]
        for (const r of Array.isArray(rows) ? rows : []) {
          const made = r.kind === 'image' && r.path ? [r.path] : r.kind === 'tool' && r.status === 'done' && r.name ? filesWritten(r.name, r.input) : []
          for (const p of made) {
            const full = path.resolve(c.cwd || '.', p), kind = shownKind(full), rel = path.relative(c.cwd || '.', full)
            if (!kind || (r.kind !== 'image' && (rel.startsWith('..') || path.isAbsolute(rel) || !worthShowing(rel)))) continue
            // Not on any list yet, so it has no name there: it is opened as a file, or with its chat.
            by.set(full, { id: '', kind, title: titleOf(full), full, path: rel.startsWith('..') ? undefined : rel.replace(/\\/g, '/'), at: r.ts, times: [r.ts], notes: [] })
          }
        }
      } catch { /* cut short: what the others say */ }
      await new Promise((r) => setTimeout(r, 0))
    }
    const list = [...by.values()].slice(-200)
    this.old[c.id] = { stamp, list }
    return { list, fresh: true }
  }

  private keep(there: Set<string>): void {
    for (const id of Object.keys(this.old || {})) if (!there.has(id)) delete this.old![id]
    try {
      fs.mkdirSync(path.dirname(this.cache), { recursive: true })
      fs.writeFileSync(`${this.cache}.new`, JSON.stringify(this.old))
      fs.renameSync(`${this.cache}.new`, this.cache)
    } catch { /* no room: it is read again next time */ }
  }
}
