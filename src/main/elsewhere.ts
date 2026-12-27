// What somebody began in another app on this computer: Claude Code in a terminal or an editor, Codex, Gemini and Grok,
// and team apps that run those programs in folders of their own (Conductor, Vibe Kanban, Claude Squad). The Claude
// desktop app has its own list of conversations and sections: importer.ts.
//
// Only read, never written, and only where the maker says what the files are or publishes the code that writes them:
//   Claude Code   <home>/.claude*/projects/<folder>/<id>.jsonl
//   Codex         <home>/.codex*/sessions/yyyy/mm/dd/rollout-*.jsonl(.zst), names in session_index.jsonl
//                 (github.com/openai/codex, codex-rs/rollout and protocol.rs)
//   Gemini CLI    ~/.gemini/tmp/<project>/chats/session-*.json(l), folder in .project_root
//                 (github.com/google-gemini/gemini-cli, chatRecordingTypes.ts, projectRegistry.ts)
//   Antigravity   ~/.gemini/antigravity*/brain/<id>/.system_generated/logs/transcript.jsonl
//                 (antigravity.google/docs/hooks, "transcriptPath")
//   Grok Build    ~/.grok/sessions/<folder>/<id>/{summary.json,updates.jsonl}
//                 (github.com/xai-org/grok-build, session/persistence.rs, session/storage/mod.rs)
// Read 27 Dec 2026. Left out: databases without a published form (the Grok desktop app, once Cursor; OpenCode).
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { redact } from '@shared/trace'
import type { ImportFrom, Item } from '@shared/types'
import { realPath } from './guard'
import { clean, desktopNames, importTranscript, MAX_ROWS, NOT_SAID, smallInput, str, tailLines, tidyRows } from './importer'
import { readJson, uid } from './util'

export interface Talk {
  /** `<app>:<the app's own id>`. */
  id: string
  from: ImportFrom
  /** As a person calls it: "Codex", "Claude Code in Conductor". */
  app: string
  nativeId: string
  title: string
  cwd: string
  /** The project it belongs to: the repository itself when it ran in a copy of it. */
  project: string
  createdAt: number
  updatedAt: number
  file: string
  /** The account folder it is in, for the programs that can carry a copy on. */
  home?: string
}

export interface LookIn {
  /** The person's home folder. */
  home: string
  /** Conversations Ensemble began itself. */
  known: ReadonlySet<string>
  /** Only this folder, and only what is quick to find. */
  cwd?: string
}

const HEAD = 64 * 1024
const MOST = 300
const LOOKED = 2500
/** The same for one folder's page: the ones begun last. */
const LOOKED_NEAR = 600
/** Looking ends after this long, with what it has: the newest come first. */
const LOOK_MS = 8000
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
/** Long texts are cut as they come in, like those from the Claude desktop app. */
const SAID = 12_000
const TOLD = 20_000

const key = (p: string): string => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase()
/** Other programs note a folder by where it lies; here it may have been opened through a link. */
const namesOf = (cwd: string): string[] => [...new Set([path.resolve(cwd), realPath(cwd)])]
const slug = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase()
const dirs = async (dir: string): Promise<fs.Dirent[]> => fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
const time = (v: unknown): number => (typeof v === 'number' ? v : Date.parse(str(v))) || 0
const isFile = (p: string): boolean => { try { return fs.statSync(p).isFile() } catch { return false } }

/** A title as a line: no key in it, no tags, no line breaks. */
const named = (s: string): string => redact(clean(s)).replace(/<[^>]{1,80}>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)

async function piece(file: string, bytes: number, end = false): Promise<string> {
  if (file.endsWith('.zst')) return end ? '' : unzipped(file, bytes)
  const fh = await fs.promises.open(file, 'r')
  try {
    const size = (await fh.stat()).size
    const buf = Buffer.alloc(Math.min(bytes, size))
    const { bytesRead } = await fh.read(buf, 0, buf.length, end ? Math.max(0, size - buf.length) : 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

/** Codex packs conversations nobody has touched for a while. */
async function unzipped(file: string, bytes: number): Promise<string> {
  const make = (zlib as unknown as { createZstdDecompress?: () => NodeJS.ReadWriteStream & { destroy(): void } }).createZstdDecompress
  if (!make) return ''
  const src = fs.createReadStream(file)
  const out = make()
  const got: Buffer[] = []
  let n = 0
  try {
    src.on('error', () => out.destroy())
    src.pipe(out)
    for await (const b of out as AsyncIterable<Buffer>) {
      got.push(b)
      if ((n += b.length) >= bytes) break
    }
  } catch {
    /* what could be read is what there is */
  } finally {
    src.destroy()
    out.destroy()
  }
  return Buffer.concat(got).subarray(0, bytes).toString('utf8')
}

/** The last value of a text field in a stretch of JSON lines, without reading them as JSON: the first or last one may be cut. */
function field(text: string, name: string, last = false): string {
  const re = new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)"`, 'g')
  let found = ''
  for (const m of text.matchAll(re)) {
    try {
      found = JSON.parse(`"${m[1]}"`) as string
    } catch {
      continue
    }
    if (found && !last) return found
  }
  return found
}

const lines = (text: string): Record<string, any>[] => text.split('\n').flatMap((l) => {
  if (!l.startsWith('{')) return []
  try { return [JSON.parse(l) as Record<string, any>] } catch { return [] }
})

/** Words a program put in the person's place: instructions, the state of the folder, a team app's own briefing. */
const FOR_THE_MODEL = /^\s*(?:<(?:environment_context|user_instructions|turn_aborted|permissions|collaboration_mode|skill|subagent_notification|INSTRUCTIONS|session_context|user_info|team-|task\b|question\b|recovery\b|loop\b|handoff\b)|# AGENTS\.md instructions|This is the Gemini CLI\.|You are \S+(?: \S+)?, (?:a member|in Ensemble)|You are \S+ in Ensemble\b)/i
const said = (text: string): string => (!text.trim() || NOT_SAID.test(text) || FOR_THE_MODEL.test(text) ? '' : clean(text))

const parts = (content: unknown): string =>
  typeof content === 'string' ? content
    : Array.isArray(content) ? content.map((p) => (typeof p === 'string' ? p : str((p as { text?: unknown })?.text))).filter(Boolean).join('\n')
      : str((content as { text?: unknown } | null)?.text)

/** Team apps let the same programs work in copies of a project, in folders that carry the app's name. */
const TEAM_APPS: [RegExp, string][] = [
  [/[\\/](?:\.?conductor)[\\/]/i, 'Conductor'],
  [/[\\/]vibe-kanban[\\/]/i, 'Vibe Kanban'],
  [/[\\/]\.claude-squad[\\/]/i, 'Claude Squad'],
]
const teamApp = (cwd: string): string => TEAM_APPS.find(([re]) => re.test(`${cwd}${path.sep}`))?.[1] || ''

/** The repository a folder is a copy of, or the folder itself. */
function projectOf(cwd: string): string {
  const inside = /^(.*?)[\\/]\.(?:claude|conductor)[\\/]worktrees[\\/]/i.exec(`${cwd}${path.sep}`)
  if (inside?.[1]) return inside[1]
  try {
    const git = path.join(cwd, '.git')
    if (fs.statSync(git).isFile()) {
      const to = /^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m.exec(fs.readFileSync(git, 'utf8').slice(0, 2000))?.[1]
      if (to && path.isAbsolute(to)) return path.resolve(to)
    }
  } catch {
    /* no repository there, or the folder is gone */
  }
  return cwd
}

interface Candidate { file: string; at: number; home?: string; id: string }

/** The newest first, a few at a time, until there are enough or it takes too long. */
async function sift(all: Candidate[], o: LookIn, read: (c: Candidate) => Promise<Omit<Talk, 'project' | 'updatedAt' | 'file' | 'home' | 'id'> | null>): Promise<Talk[]> {
  const out: Talk[] = []
  const until = Date.now() + (o.cwd ? 1500 : LOOK_MS)
  const here = o.cwd ? new Set(namesOf(o.cwd).map(key)) : null
  const list = all.filter((c) => !o.known.has(c.id)).sort((a, b) => b.at - a.at).slice(0, o.cwd ? 150 : LOOKED)
  for (let i = 0; i < list.length && out.length < MOST && Date.now() < until; i += 12) {
    const got = await Promise.all(list.slice(i, i + 12).map(async (c): Promise<Talk | null> => {
      const memo = seen.get(c.file)
      let t = memo && memo.at === c.at ? memo.talk : undefined
      if (t === undefined) {
        const r = await read(c).catch(() => null)
        t = r && r.title ? { ...r, id: `${r.from}:${r.nativeId}`, project: projectOf(r.cwd), updatedAt: c.at, file: c.file, home: c.home } : null
        seen.set(c.file, { at: c.at, talk: t })
      }
      return t
    }))
    for (const t of got) if (t && !o.known.has(t.nativeId) && (!here || here.has(key(t.cwd)) || here.has(key(t.project)))) out.push(t)
  }
  return out
}
/** What a file turned out to be, as long as it does not change. In memory only. */
const seen = new Map<string, { at: number; talk: Talk | null }>()

const stat = async (file: string): Promise<number> => (await fs.promises.stat(file).catch(() => null))?.mtimeMs || 0
/** Each file with the moment it was last written, a few at a time. */
async function dated(all: Omit<Candidate, 'at'>[]): Promise<Candidate[]> {
  const out: Candidate[] = []
  for (let i = 0; i < all.length; i += 40) out.push(...await Promise.all(all.slice(i, i + 40).map(async (c) => ({ ...c, at: await stat(c.file) }))))
  return out
}

/**
 * Where the files lie, for the page of one folder: it is shown again and again, and going through some thousand files
 * each time held the app up for a third of a second. Looked up anew once a minute; which of them Ensemble knows, and
 * what is in the ones that changed, is still asked every time.
 */
const LISTED_MS = 60_000
const listed = new Map<string, { at: number; found: Promise<unknown> }>()
function listedOnce<T>(app: string, o: LookIn, look: () => Promise<T>): Promise<T> {
  if (!o.cwd) return look()
  const at = `${app} ${o.home} ${key(o.cwd)}`
  const had = listed.get(at)
  if (had && performance.now() - had.at < LISTED_MS) return had.found as Promise<T>
  const found = look()
  listed.delete(at)
  listed.set(at, { at: performance.now(), found })
  found.catch(() => listed.delete(at))
  if (listed.size > 24) listed.delete(listed.keys().next().value!)
  return found
}

const homesOf = async (home: string, name: string): Promise<string[]> =>
  (await dirs(home)).filter((d) => d.isDirectory() && new RegExp(`^\\.${name}(-[\\w.-]+)?$`).test(d.name)).map((d) => path.join(home, d.name)).sort((a, b) => a.length - b.length)

async function claudeCode(o: LookIn): Promise<Talk[]> {
  const desk = desktopNames(o.home).catch(() => new Map<string, never>())
  const slugs = o.cwd ? namesOf(o.cwd).map(slug) : null
  const all = await listedOnce('claude', o, async () => {
    const files: Omit<Candidate, 'at'>[] = []
    for (const home of await homesOf(o.home, 'claude')) {
      const root = path.join(home, 'projects')
      for (const d of await dirs(root)) {
        if (!d.isDirectory() || (slugs && !slugs.some((s) => d.name.toLowerCase().startsWith(s)))) continue
        for (const f of await dirs(path.join(root, d.name))) {
          const id = f.name.slice(0, -6)
          // One list serves a folder's page for a while, and what is known changes meanwhile: `sift` leaves that out.
          if (f.isFile() && f.name.endsWith('.jsonl') && UUID.test(id) && (o.cwd || !o.known.has(id))) files.push({ file: path.join(root, d.name, f.name), home, id })
        }
      }
    }
    return dated(files)
  })
  const got = await sift(all, o, async (c) => {
    const head = await piece(c.file, HEAD)
    const tail = await piece(c.file, HEAD, true)
    // It can be carried on from the folder its file is filed under.
    const at = path.basename(path.dirname(c.file)).toLowerCase()
    const cwd = [field(head, 'cwd'), field(tail, 'cwd')].find((p) => p && slug(p) === at) || field(head, 'cwd') || field(tail, 'cwd')
    if (!cwd) return null
    const team = teamApp(cwd)
    // Written by a program on the SDK: another team app's is shown, Ensemble's own and scripts are not.
    if (/^sdk/.test(field(head, 'entrypoint') || field(tail, 'entrypoint')) && !team) return null
    const rows = lines(head)
    if (rows.some((r) => r.isSidechain)) return null
    const first = rows.filter((r) => r.type === 'user' && !r.isMeta).map((r) => said(parts(r.message?.content))).find(Boolean) || ''
    const title = field(tail, 'customTitle', true) || field(head, 'customTitle', true) || field(tail, 'aiTitle', true) || field(head, 'aiTitle', true) || first
    return { from: 'claude-code', app: team ? `Claude Code in ${team}` : 'Claude Code', nativeId: c.id, title: named(title), cwd, createdAt: time(field(head, 'timestamp')) }
  })
  // One the desktop app lists goes by its name there; one that was put away there stays away.
  const names = await desk
  return got.flatMap((t) => {
    const d = names.get(t.nativeId)
    return !d ? [t] : d.archived ? [] : [{ ...t, id: d.id, title: named(d.title) || t.title }]
  })
}

async function codex(o: LookIn): Promise<Talk[]> {
  const { all, names } = await listedOnce('codex', o, async () => {
    const files: Omit<Candidate, 'at'>[] = []
    const names = new Map<string, string>()
    /** Unpacked ones by home and id: the packed copy of the same conversation says nothing new. */
    const plain = new Set<string>()
    const most = o.cwd ? LOOKED_NEAR : LOOKED
    for (const home of await homesOf(o.home, 'codex')) {
      for (const r of lines(await piece(path.join(home, 'session_index.jsonl'), 4 * 1024 * 1024, true).catch(() => ''))) if (r.id) names.set(String(r.id), str(r.thread_name))
      const down = async (dir: string, depth: number): Promise<void> => {
        for (const d of (await dirs(dir)).sort((a, b) => (a.name < b.name ? 1 : a.name > b.name ? -1 : 0))) {
          if (files.length >= most) return
          const full = path.join(dir, d.name)
          if (depth < 3) { if (d.isDirectory() && /^\d+$/.test(d.name)) await down(full, depth + 1) }
          else if (d.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(d.name)) {
            const id = UUID.exec(d.name.slice(-46))?.[0]
            if (!id || plain.has(`${home} ${id}`)) continue
            if (!d.name.endsWith('.zst')) plain.add(`${home} ${id}`)
            files.push({ file: full, home, id })
          }
        }
      }
      await down(path.join(home, 'sessions'), 0)
    }
    return { all: await dated(files), names }
  })
  return sift(all, o, async (c) => {
    let head = await piece(c.file, HEAD)
    // The first line carries the program's own instructions and can be long.
    if (!head.includes('\n') || !/"user_message"|"role":"user"/.test(head)) head = await piece(c.file, 1024 * 1024)
    const meta = (lines(head.split('\n', 1)[0] || '')[0]?.payload || {}) as Record<string, any>
    const cwd = str(meta.cwd)
    const id = str(meta.id) || c.id
    const team = teamApp(cwd)
    if (!cwd || typeof meta.source === 'object' || meta.agent_nickname || /^ensemble$/i.test(str(meta.originator))) return null
    if (!team && (/sdk/i.test(str(meta.originator)) || /^(exec|mcp)$/.test(str(meta.source)))) return null
    const first = lines(head).map((r) => (r.payload?.type === 'user_message' ? said(str(r.payload.message)) : r.payload?.type === 'message' && r.payload.role === 'user' ? said(parts(r.payload.content)) : '')).find(Boolean) || ''
    return { from: 'codex', app: team ? `Codex in ${team}` : 'Codex', nativeId: id, title: named(names.get(id) || first), cwd, createdAt: time(meta.timestamp) }
  })
}

/** Gemini CLI: files of the older kind are named after a hash of the folder, which can only be told from folders known otherwise. */
async function geminiCli(o: LookIn, folders: string[]): Promise<Talk[]> {
  const root = path.join(o.home, '.gemini')
  const listed = readJson<{ projects?: Record<string, string> }>(path.join(root, 'projects.json'), {}).projects || {}
  const where = new Map(Object.entries(listed).map(([dir, name]) => [name, dir]))
  for (const f of [...folders, ...folders.map(realPath), ...Object.keys(listed)]) where.set(createHash('sha256').update(f).digest('hex'), f)
  const all: Candidate[] = []
  const here = o.cwd ? new Set(namesOf(o.cwd).map(key)) : null
  for (const d of await dirs(path.join(root, 'tmp'))) {
    if (!d.isDirectory()) continue
    const own = path.join(root, 'tmp', d.name)
    const cwd = (await fs.promises.readFile(path.join(own, '.project_root'), 'utf8').catch(() => '')).trim() || where.get(d.name) || ''
    if (here && !here.has(key(cwd || '?'))) continue
    for (const f of await dirs(path.join(own, 'chats'))) if (f.isFile() && /^session-.*\.jsonl?$/.test(f.name)) all.push({ file: path.join(own, 'chats', f.name), home: cwd, id: f.name, at: await stat(path.join(own, 'chats', f.name)) })
  }
  const got = await sift(all, o, async (c) => {
    const { meta, messages } = geminiRecord(c.file)
    if (!meta.sessionId || meta.kind === 'subagent') return null
    const first = messages.filter((m) => m.type === 'user').map((m) => said(parts(m.displayContent ?? m.content))).find(Boolean)
    // Without a word from the person there is nothing to go on with.
    return first ? { from: 'gemini', app: 'Gemini CLI', nativeId: String(meta.sessionId), title: named(str(meta.summary) || first), cwd: c.home || '', createdAt: time(meta.startTime) } : null
  })
  return got.map((t) => ({ ...t, home: undefined }))
}

interface GeminiMessage { id?: string; type?: string; timestamp?: string; content?: unknown; displayContent?: unknown; toolCalls?: { name?: string; args?: unknown }[] }

/** The older kind is one JSON object, the newer one a line per change to it. */
function geminiRecord(file: string): { meta: Record<string, unknown>; messages: GeminiMessage[] } {
  const none = { meta: {}, messages: [] }
  if (fs.statSync(file).size > 60 * 1024 * 1024) return none
  const text = fs.readFileSync(file, 'utf8')
  if (file.endsWith('.json')) {
    try {
      const { messages, ...meta } = JSON.parse(text) as { messages?: GeminiMessage[] }
      return { meta, messages: Array.isArray(messages) ? messages : [] }
    } catch {
      return none
    }
  }
  let meta: Record<string, unknown> = {}
  let list: GeminiMessage[] = []
  for (const r of lines(text)) {
    if (typeof r.$rewindTo === 'string') {
      const at = list.findIndex((m) => m.id === r.$rewindTo)
      list = at < 0 ? [] : list.slice(0, at)
    } else if (r.$set && typeof r.$set === 'object') {
      const { messages, ...rest } = r.$set as { messages?: GeminiMessage[] }
      if (Array.isArray(messages)) list = messages
      meta = { ...meta, ...rest }
    } else if (typeof r.sessionId === 'string') {
      const { messages, ...rest } = r as { messages?: GeminiMessage[] }
      meta = { ...meta, ...rest }
      if (Array.isArray(messages)) list = messages
    } else if (typeof r.id === 'string' && typeof r.type === 'string') {
      const at = list.findIndex((m) => m.id === r.id)
      if (at < 0) list.push(r)
      else list[at] = { ...list[at], ...r }
    }
  }
  return { meta, messages: list }
}

const asked = (text: string): string => said(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/.exec(text)?.[1] ?? text)

async function antigravity(o: LookIn): Promise<Talk[]> {
  const all: Candidate[] = []
  const where = new Map<string, string>()
  const kind = new Map<string, string>()
  for (const [name, app] of [['antigravity-cli', 'Gemini in Antigravity'], ['antigravity', 'Antigravity'], ['antigravity-ide', 'Antigravity']] as const) {
    const root = path.join(o.home, '.gemini', name)
    for (const r of lines(await piece(path.join(root, 'history.jsonl'), 4 * 1024 * 1024, true).catch(() => ''))) if (r.conversationId && str(r.workspace)) where.set(String(r.conversationId), str(r.workspace))
    for (const d of await dirs(path.join(root, 'brain'))) {
      const file = path.join(root, 'brain', d.name, '.system_generated', 'logs', 'transcript.jsonl')
      if (!d.isDirectory() || o.known.has(d.name) || all.some((x) => x.id === d.name)) continue
      const at = await stat(file)
      if (at) { all.push({ file, id: d.name, at }); kind.set(file, app) }
    }
  }
  return sift(all, o, async (c) => {
    const rows = lines(await piece(c.file, 256 * 1024))
    const first = rows.filter((r) => r.type === 'USER_INPUT').map((r) => asked(str(r.content)))
    // The very first words are a briefing when another app started it.
    return first[0] ? { from: 'gemini', app: kind.get(c.file)!, nativeId: c.id, title: named(first[0]), cwd: where.get(c.id) || '', createdAt: rows.map((r) => time(r.created_at)).find(Boolean) || 0 } : null
  })
}

/** Only ~/.grok: that is the person's own. Grok accounts in Ensemble have folders of their own (providers/grok-cli.ts). */
async function grok(o: LookIn): Promise<Talk[]> {
  const root = path.join(o.home, '.grok', 'sessions')
  const all: Candidate[] = []
  for (const d of await dirs(root)) if (d.isDirectory()) for (const s of await dirs(path.join(root, d.name))) {
    const file = path.join(root, d.name, s.name, 'updates.jsonl')
    if (s.isDirectory() && UUID.test(s.name) && isFile(file)) all.push({ file, id: s.name, at: await stat(file) })
  }
  return sift(all, o, async (c) => {
    const s = readJson<Record<string, any>>(path.join(path.dirname(c.file), 'summary.json'), {})
    const cwd = str(s.source_workspace_dir) || str(s.info?.cwd)
    if (!cwd || s.hidden === true || /subagent/.test(str(s.session_kind))) return null
    const team = teamApp(cwd)
    const title = str(s.generated_title) || str(s.session_summary) || grokRows(lines(await piece(c.file, HEAD))).flatMap((r) => (r.kind === 'user' ? [r.text] : []))[0] || ''
    return { from: 'grok', app: team ? `Grok in ${team}` : 'Grok', nativeId: str(s.info?.id) || c.id, title: named(title), cwd, createdAt: time(s.created_at) }
  })
}

/** Everything begun elsewhere, the latest first. One app that cannot be read does not hide the others. */
export async function lookElsewhere(o: LookIn): Promise<Talk[]> {
  const some = await Promise.all([claudeCode, codex, antigravity, grok].map((f) => f(o).catch(() => [])))
  const all = some.flat()
  all.push(...await geminiCli(o, o.cwd ? [o.cwd] : [...new Set(all.flatMap((t) => [t.cwd, t.project]))].filter(Boolean)).catch(() => []))
  const once = new Map<string, Talk>()
  for (const t of all) if (!once.has(t.id) || once.get(t.id)!.updatedAt < t.updatedAt) once.set(t.id, t)
  return [...once.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

// ───────────── one conversation as the rows of a chat ─────────────

type Row = Extract<Item, { kind: 'user' | 'assistant' | 'tool' }>
const cut = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n)}…` : s)
const user = (ts: number, text: string): Extract<Row, { kind: 'user' }> => ({ id: uid('u'), kind: 'user', ts, text: cut(text, SAID) })
const reply = (ts: number, text: string): Extract<Row, { kind: 'assistant' }> => ({ id: uid('a'), kind: 'assistant', ts, text: cut(text.trim(), TOLD) })
/** A command under the name the steps of a chat know it by. */
function step(ts: number, name: string, input: unknown): Row {
  let i = input
  if (typeof i === 'string') try { i = JSON.parse(i) as unknown } catch { i = { input: i } }
  const o = (i && typeof i === 'object' ? i : {}) as Record<string, unknown>
  const command = Array.isArray(o.command) ? o.command.map(String).at(-1) : str(o.command) || str(o.cmd) || str(o.CommandLine)
  const shell = command && /shell|exec|command|bash|terminal/i.test(name)
  return { id: uid('t'), kind: 'tool', ts, name: shell ? 'Bash' : name, input: smallInput(shell ? { command } : o), status: 'done' }
}

function codexRows(each: (line: (l: string) => void) => void): Row[] {
  const rows: Row[] = []
  const events: Row[] = []
  each((l) => {
    if (!l.includes('"response_item"') && !l.includes('"user_message"')) return
    const r = lines(l)[0]
    const p = r?.payload
    if (!p) return
    const ts = time(r.timestamp)
    if (r.type === 'event_msg' && p.type === 'user_message') { const t = said(str(p.message)); if (t) events.push(user(ts, t)) }
    if (r.type !== 'response_item') return
    if (p.type === 'message' && p.role === 'user') { const t = said(parts(p.content)); if (t) rows.push(user(ts, t)) }
    else if (p.type === 'message' && p.role === 'assistant') { const t = parts(p.content); if (t.trim()) rows.push(reply(ts, t)) }
    else if (p.type === 'function_call' || p.type === 'custom_tool_call') rows.push(step(ts, str(p.name) || 'tool', p.arguments ?? p.input))
    else if (p.type === 'local_shell_call') rows.push(step(ts, 'shell', p.action))
  })
  return rows.some((r) => r.kind === 'user') ? rows : [...rows, ...events].sort((a, b) => a.ts - b.ts)
}

function grokRows(all: Record<string, any>[]): Row[] {
  let rows: (Row & { turn: number })[] = []
  let turn = -1
  let before = ''
  for (const r of all) {
    const u = r.params?.update
    if (!u) continue
    const ts = (Number(r.timestamp) || 0) * 1000
    const text = parts(u.content)
    const last = rows.at(-1)
    if (u.sessionUpdate === 'user_message_chunk') {
      const at = u._meta?.promptIndex ?? u.content?._meta?.promptIndex
      if (before !== 'user' || (typeof at === 'number' && at !== turn)) {
        turn = typeof at === 'number' ? at : turn + 1
        rows.push({ ...user(ts, text), turn })
      } else if (last?.kind === 'user') last.text = cut(last.text + text, SAID)
      before = 'user'
    } else if (u.sessionUpdate === 'agent_message_chunk') {
      if (before === 'agent' && last?.kind === 'assistant') last.text = cut(last.text + text, TOLD)
      else if (text) rows.push({ ...reply(ts, text), text, turn })
      before = 'agent'
    } else if (u.sessionUpdate === 'tool_call') {
      rows.push({ ...step(ts, str(u.title) || str(u.kind) || 'tool', u.rawInput), turn })
      before = 'tool'
    } else if (/rewind/.test(str(u.sessionUpdate)) && typeof u.target_prompt_index === 'number') {
      rows = rows.filter((x) => x.turn < u.target_prompt_index)
      turn = u.target_prompt_index - 1
      before = ''
    }
  }
  return rows.flatMap(({ turn: _turn, ...x }): Row[] => {
    if (x.kind === 'user') { const t = said(x.text); return t ? [{ ...x, text: t }] : [] }
    return [x]
  })
}

/** What was said and done, newest part, with keys and passwords taken out. Empty when it cannot be read. */
export async function talkRows(t: Talk): Promise<Item[]> {
  try {
    if (t.from === 'claude-code') return importTranscript(t.file)
    if (t.from === 'codex') {
      const packed = t.file.endsWith('.zst') ? await unzipped(t.file, 256 * 1024 * 1024) : null
      return tidyRows(codexRows((line) => (packed === null ? tailLines(t.file, line) : packed.split('\n').forEach(line))))
    }
    if (t.from === 'grok') {
      const all: Record<string, any>[] = []
      tailLines(t.file, (l) => { if (/"(?:user_message_chunk|agent_message_chunk|tool_call|[a-z_]*rewind[a-z_]*)"/.test(l)) all.push(...lines(l)) })
      return tidyRows(grokRows(all))
    }
    if (/transcript\.jsonl$/.test(t.file)) {
      const rows: Row[] = []
      tailLines(t.file, (l) => {
        const r = lines(l)[0]
        if (!r) return
        const ts = time(r.created_at)
        if (r.type === 'USER_INPUT') { const s = asked(str(r.content)); if (s) rows.push(user(ts, s)) }
        else if (r.type === 'PLANNER_RESPONSE') {
          if (str(r.content).trim()) rows.push(reply(ts, str(r.content)))
          for (const c of Array.isArray(r.tool_calls) ? r.tool_calls : []) rows.push(step(ts, str(c.name) || 'tool', c.args))
        }
      })
      return tidyRows(rows)
    }
    return tidyRows(geminiRecord(t.file).messages.slice(-MAX_ROWS * 2).flatMap((m): Row[] => {
      const ts = time(m.timestamp)
      if (m.type === 'user') { const s = said(parts(m.displayContent ?? m.content)); return s ? [user(ts, s)] : [] }
      if (m.type !== 'gemini') return []
      const text = parts(m.content)
      return [...(text.trim() ? [reply(ts, text)] : []), ...(m.toolCalls || []).map((c) => step(ts, c.name || 'tool', c.args))]
    }))
  } catch {
    return []
  }
}
