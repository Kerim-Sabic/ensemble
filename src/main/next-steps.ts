// Finds what the start page says about a folder (9.0): good next steps, and what its chats finished lately. The words
// and the order are in src/shared/next-steps.ts; here the facts are read.
//
// Where each fact comes from:
//   a chat cut off by a restart     the chat list (Chat.recovery), nothing is read
//   changes waiting for review      the chat list (Chat.toReview), nothing is read
//   a check that still fails        the chat's own record (trace): the last run of each suite
//   a plan with steps left          the lead's transcript: its plan tools since the last request
//   an answer that ended in a question   the lead's transcript: the last reply, when nothing was sent since
//   files never committed           git status, and when the newest of those files was touched
//   commits never pushed            git for-each-ref (ahead of upstream), or rev-list against the remotes
//   TODO notes of this week         git log and git diff for added lines, then the files themselves
//   a conversation of another app   the files that app keeps on this computer (elsewhere.ts), only for this folder
//
// Nothing asks a model and nothing is sent anywhere. Files and git are read without holding the app: every read is
// asynchronous and bounded (a few chats, the end of each record, small transcripts only, a time limit on git), and
// what is worked out on the app's own thread is measured in `cost.thread`. Git is asked only about projects the person
// has a chat in: a folder that was only picked runs and opens nothing. It is given its arguments as a list, never
// through a shell, and a branch is only ever named to it as refs/heads/<name>: a name cannot become a command or
// an option.

import fs from 'node:fs'
import path from 'node:path'
import type { Chat, Item } from '@shared/types'
import type { TraceRecord } from '@shared/trace'
import { IMAGE_EXT } from '@shared/tools'
import { git as quietGit } from './code/disk'
import { askedOf, CHAT_FRESH, dismiss, NEXT_MAX, planOf, rankSteps, readDismissed, TODO_FOR, type BeganElsewhere, type ChatFacts, type Dismissed, type Finished, type GitFacts, type HomeFacts } from '@shared/next-steps'

export interface NextHost {
  dataDir: string
  now?(): number
  chats(): Chat[]
  /** Someone is at work in the chat. */
  busy(chatId: string): boolean
  lead(chat: Chat): { id: string; name: string } | undefined
  /** The rows of one agent in a chat, when the engine has them in memory. */
  rows(chatId: string, accountId: string): Item[] | undefined
  /** The newest part of a chat's record since a moment, never more than `budget` bytes. */
  records(chatId: string, from: number, budget: number): Promise<TraceRecord[]>
  /** A picture of the page a chat made since a moment (src/main/preview): it says more than any other picture of the work. */
  look?(chatId: string, since: number): string | undefined
  /** What other apps on this computer had going in this folder. */
  elsewhere?(cwd: string): Promise<BeganElsewhere[]>
  /** Runs git in a folder and gives what it printed, or null when it failed. Replaced in checks. */
  git?: (cwd: string, args: string[]) => Promise<string | null>
  /** How long an answer waits for git before it goes without (ms). */
  patience?: number
  /** How long what git said is kept before it is asked again (ms). Shortened in checks. */
  gitKeep?: number
}

/** How many chats of a folder are looked at, the newest first. */
const CHATS_MAX = 6
const DONE_MAX = 6
/** A transcript larger than this is not read for a suggestion: parsing it would hold the app. */
const ROWS_MAX = 512 * 1024
const RECORD_BYTES = 256 * 1024
const GIT_MS = 4000
const GIT_KEEP = 20_000
/** Short: a conversation gone on with here should leave the page the next time it is shown. */
const FAR_KEEP = 3000
/** After git did not answer: how soon it is asked again. */
const GIT_AGAIN = 5000
const BRANCHES = 12
const STAT_MAX = 60
const TODO_FILES = 12
const TODO_FILE_MAX = 400 * 1024
const TODO = /\b(?:TODO|FIXME)\b/

const norm = (p: string): string => {
  const r = path.resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? r.toLowerCase() : r
}

/** Git, with nothing a project's own settings could start beside it (code/disk.ts), and nothing asked of the person. */
export const runGit = (cwd: string, args: string[]): Promise<string | null> => quietGit(cwd, args, GIT_MS, 2 * 1024 * 1024)

/**
 * A filter in the folder's own settings is a program git starts to compare a file with what was committed, and so is an
 * extension of git-lfs: the page is drawn without anyone asking for it, so there nothing is compared. Filters in the
 * person's own settings are theirs.
 */
const OWN_FILTER = /^(?!system\t|global\t)\w+\t(?:filter|lfs\.(?:extension|customtransfer))\./im

/** The git project a folder is in: the nearest .git in it or above it. Nothing is started to find out. */
async function projectOf(cwd: string): Promise<string | null> {
  let dir = path.resolve(cwd)
  for (let i = 0; i < 16; i++) {
    if (await fs.promises.lstat(path.join(dir, '.git')).then(() => true, () => false)) return norm(dir)
    const up = path.dirname(dir)
    if (up === dir) return null
    dir = up
  }
  return null
}

/**
 * Has the person worked here: a chat in this folder, or in the same git project? Merely reading a project's git settings
 * opens whatever they name, on other computers too, so for a folder that was only picked git is not asked at all.
 */
async function known(cwd: string, chats: Chat[]): Promise<boolean> {
  const here = norm(cwd)
  const used = new Set(chats.filter((c) => c.updatedAt > c.createdAt || c.snippet || Object.keys(c.sessions || {}).length).map((c) => norm(c.cwd)))
  if (used.has(here)) return true
  const project = await projectOf(cwd)
  if (!project) return false
  for (const at of used) if ((at === project || at.startsWith(project + path.sep)) && (await projectOf(at)) === project) return true
  return false
}

/** What a system or a tool leaves in a folder by itself. */
const NOBODYS = /^(?:\.|desktop\.ini$|thumbs\.db$)/i

/** Whether a folder holds nothing of anybody's. Only as many names are read as it takes to know. */
export async function emptyFolder(cwd: string): Promise<boolean> {
  try {
    for await (const e of await fs.promises.opendir(cwd)) if (!NOBODYS.test(e.name)) return false
  } catch {
    /* Not there, or not to be read: there is nothing in it that could be shown. */
  }
  return true
}

export class NextSteps {
  private dismissed: Dismissed | null = null
  private chatCache = new Map<string, { key: string; facts: ChatFacts; done: Finished | null; began: number }>()
  private gitCache = new Map<string, { at: number; facts: GitFacts | null; run?: Promise<GitFacts | null> }>()
  /** The longest unbroken piece of work on the app's thread in the last answer, in ms. */
  private thread = 0

  constructor(private host: NextHost) {}

  private now(): number {
    return this.host.now?.() ?? Date.now()
  }

  private get file(): string {
    return path.join(this.host.dataDir, 'next-steps.json')
  }

  /** A piece of work on the app's thread, timed: the longest one is reported. */
  private slice<T>(cost: Record<string, number>, name: string, fn: () => T): T {
    const t = performance.now()
    try {
      return fn()
    } finally {
      const ms = performance.now() - t
      cost[name] = (cost[name] || 0) + ms
      if (ms > this.thread) this.thread = ms
    }
  }

  private async readDismissed(): Promise<Dismissed> {
    if (this.dismissed) return this.dismissed
    const text = await fs.promises.readFile(this.file, 'utf8').catch(() => '')
    let v: unknown = null
    try {
      v = text ? JSON.parse(text) : null
    } catch {
      /* An unreadable list is an empty one: a step may be offered once more, nothing else is lost. */
    }
    return (this.dismissed ??= readDismissed(v))
  }

  /** Not this one again, as it stands. Remembered across restarts. */
  async dismiss(id: string): Promise<void> {
    if (typeof id !== 'string' || !id) return
    const next = dismiss(await this.readDismissed(), id, this.now())
    this.dismissed = next
    const tmp = `${this.file}.${process.pid}.tmp`
    try {
      await fs.promises.mkdir(this.host.dataDir, { recursive: true })
      await fs.promises.writeFile(tmp, JSON.stringify({ v: 1, dismissed: next }))
      await fs.promises.rename(tmp, this.file)
    } catch {
      await fs.promises.rm(tmp, { force: true }).catch(() => undefined)
    }
  }

  /** What the start page shows for a folder. `recent`: the chats it lists as finished lately. */
  async home(cwd: string, recent: string[] = []): Promise<HomeFacts> {
    const began = performance.now()
    const now = this.now()
    const cost: Record<string, number> = {}
    this.thread = 0
    const here = typeof cwd === 'string' && cwd ? norm(cwd) : ''
    const all = this.host.chats()
    const mine = here ? this.slice(cost, 'list', () => all.filter((c) => norm(c.cwd) === here && now - c.updatedAt < 2 * CHAT_FRESH).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, CHATS_MAX)) : []
    const ids = new Set(mine.map((c) => c.id))
    const wanted = recent.filter((id) => typeof id === 'string').slice(0, DONE_MAX)
    const others = wanted.filter((id) => !ids.has(id)).map((id) => all.find((c) => c.id === id)).filter((c): c is Chat => !!c)

    const git = here ? known(cwd, all).then((yes) => (yes ? this.git(cwd, cost) : null)) : Promise.resolve(null)
    const far0 = here && this.host.elsewhere ? this.elsewhere(cwd, here) : Promise.resolve([])
    // Asked for the first day only: with chats, the page is about them.
    const empty = all.length ? undefined : here ? emptyFolder(cwd) : Promise.resolve(true)
    const t = performance.now()
    const read = await Promise.all([...mine, ...others].map((c) => this.chat(c, now, cost).catch(() => null)))
    cost.chats = performance.now() - t

    // Git is waited for a moment only: an answer in time matters more than a complete one, and the next has it.
    let late = false
    const patience = this.host.patience ?? 250
    let g = await Promise.race([git, new Promise<undefined>((r) => setTimeout(() => r(undefined), Math.max(0, patience - (performance.now() - began))))])
    if (g === undefined) {
      // What git said a moment ago still stands for a suggestion; only a folder never looked at goes without.
      const had = here ? this.gitCache.get(here) : undefined
      if (had && had.at > 0) g = had.facts
      else late = true
    }
    let far = await Promise.race([far0, new Promise<undefined>((r) => setTimeout(() => r(undefined), Math.max(0, patience - (performance.now() - began))))])
    if (!far) {
      far = this.farCache.get(here)?.list || []
      late = true
    }
    const dismissed = new Set(Object.keys(await this.readDismissed()))
    const facts = read.slice(0, mine.length).flatMap((r) => (r ? [r.facts] : []))
    const steps = this.slice(cost, 'rank', () => rankSteps(facts, g || null, now, dismissed, NEXT_MAX, far))
    const done = wanted.flatMap((id) => {
      const r = read.find((x) => x?.facts.id === id)
      return r?.done ? [r.done] : []
    })
    cost.thread = this.thread
    for (const k of Object.keys(cost)) cost[k] = Math.round(cost[k] * 100) / 100
    return { cwd, ...(empty ? { empty: await empty } : {}), steps, done, ms: Math.round((performance.now() - began) * 10) / 10, cost, ...(late ? { late } : {}) }
  }

  // ───────────── what another app had here ─────────────

  /** Looked for at most every few seconds; a look under way is shared. */
  private elsewhere(cwd: string, here: string): Promise<BeganElsewhere[]> {
    const had = this.farCache.get(here)
    if (had && performance.now() - had.at < FAR_KEEP) return had.look
    const look = this.host.elsewhere!(cwd).catch(() => []).then((list) => { next.list = list; return list })
    const next: { at: number; look: Promise<BeganElsewhere[]>; list?: BeganElsewhere[] } = { at: performance.now(), look, list: had?.list }
    this.farCache.set(here, next)
    return look
  }
  private farCache = new Map<string, { at: number; look: Promise<BeganElsewhere[]>; list?: BeganElsewhere[] }>()

  // ───────────── one chat ─────────────

  /** The page's picture is drawn a moment after the work has ended, so it is asked for each time and not kept. */
  private pictured<T extends { done: Finished | null; began: number }>(chatId: string, x: T): T {
    const look = x.done && this.host.look?.(chatId, x.began)
    return look ? { ...x, done: { ...x.done!, picture: look } } : x
  }

  private async chat(chat: Chat, now: number, cost: Record<string, number>): Promise<{ facts: ChatFacts; done: Finished | null }> {
    const busy = this.host.busy(chat.id)
    const key = `${chat.updatedAt}:${busy ? 1 : 0}:${chat.recovery?.at || 0}:${chat.toReview?.n || 0}`
    const had = this.chatCache.get(chat.id)
    if (had && had.key === key) return this.pictured(chat.id, had)
    const facts: ChatFacts = { id: chat.id, title: chat.title, updatedAt: chat.updatedAt, busy }
    if (chat.recovery) facts.recovery = { at: chat.recovery.at, tasks: chat.recovery.tasks.length, agents: chat.recovery.agents.length }
    if (chat.toReview && chat.toReview.n > 0) facts.reviews = { n: chat.toReview.n, at: chat.toReview.at }
    const lead = this.host.lead(chat)
    let done: Finished | null = null
    let began = 0
    if (!busy) {
      const [rows, recs] = await Promise.all([
        lead ? this.rows(chat.id, lead.id, cost) : Promise.resolve(null),
        this.host.records(chat.id, Math.max(0, now - 2 * CHAT_FRESH), RECORD_BYTES).catch(() => [] as TraceRecord[]),
      ])
      if (rows && lead) {
        this.slice(cost, 'plan', () => {
          facts.plan = planOf(rows)
          facts.asked = askedOf(rows, lead.name)
        })
      }
      const read = this.slice(cost, 'check', () => fromRecord(recs, lead?.id))
      if (read.failed) facts.failed = read.failed
      if (read.done) {
        began = read.began
        const picture = await firstThere(read.pictures)
        done = { chatId: chat.id, ...read.done, ...(picture ? { picture } : {}) }
      }
    }
    const out = { key, facts, done, began }
    this.chatCache.set(chat.id, out)
    if (this.chatCache.size > 200) this.chatCache.delete(this.chatCache.keys().next().value as string)
    return this.pictured(chat.id, out)
  }

  /** The lead's rows: from the engine when the chat is open in it, otherwise from its file when that is small and whole. */
  private async rows(chatId: string, accountId: string, cost: Record<string, number>): Promise<Item[] | null> {
    const held = this.host.rows(chatId, accountId)
    if (held) return held
    // An id is a file name here: nothing that could lead out of the chat's own folder.
    if (![chatId, accountId].every((x) => /^[\w.-]+$/.test(x) && !x.includes('..'))) return null
    const file = path.join(this.host.dataDir, 'chats', chatId, `${accountId}.json`)
    try {
      const st = await fs.promises.stat(file)
      if (st.size > ROWS_MAX) return null
      // Rows written since the file was last saved whole wait beside it: without them the file is not the chat's last word.
      const log = await fs.promises.stat(`${file}.log`).then((s) => s.size, () => 0)
      if (log > 0) return null
      const text = await fs.promises.readFile(file, 'utf8')
      return this.slice(cost, 'parse', () => {
        const v = JSON.parse(text) as unknown
        return Array.isArray(v) ? (v as Item[]) : null
      })
    } catch {
      return null
    }
  }

  // ───────────── the folder ─────────────

  private git(cwd: string, cost: Record<string, number>): Promise<GitFacts | null> {
    const key = norm(cwd)
    const had = this.gitCache.get(key)
    const now = Date.now()
    const keep = this.host.gitKeep ?? GIT_KEEP
    if (had?.run) return had.run
    if (had && now - had.at < keep) return Promise.resolve(had.facts)
    const run = this.readGit(cwd, cost).catch(() => undefined).then((read) => {
      // Git that did not answer (a timeout on a busy computer) says nothing new: what was known stands, and it is
      // asked again in a few seconds rather than with every look at the page.
      const facts = read === undefined ? had?.facts || null : read
      this.gitCache.set(key, { at: read === undefined ? Date.now() - keep + GIT_AGAIN : Date.now(), facts })
      if (this.gitCache.size > 40) this.gitCache.delete(this.gitCache.keys().next().value as string)
      return facts
    })
    this.gitCache.set(key, { at: had?.at || 0, facts: had?.facts || null, run })
    return run
  }

  /** What git says about the folder; null when it is no git project, undefined when git did not answer. */
  private async readGit(cwd: string, cost: Record<string, number>): Promise<GitFacts | null | undefined> {
    const t0 = performance.now()
    if (!(await projectOf(cwd))) return null
    const git = this.host.git || runGit
    const timed = async (name: string, args: string[]): Promise<string | null> => {
      const t = performance.now()
      const out = await git(cwd, args)
      cost[name] = Math.round((performance.now() - t) * 10) / 10
      return out
    }
    const now = this.now()
    const since = `--since=${Math.floor((now - TODO_FOR) / 1000)}`
    const settings = timed('git config', ['config', '--show-scope', '--name-only', '--list'])
    /** Only where comparing files starts nothing. Not knowing counts as something. */
    const compared = async (name: string, args: string[]): Promise<string | null> => {
      const set = await settings
      return set === null || OWN_FILTER.test(set) ? null : timed(name, args)
    }
    const [status, refs, remote, log, diff, top] = await Promise.all([
      compared('git status', ['status', '--porcelain=v1', '-z', '--untracked-files=normal', '--ignore-submodules=all']),
      timed('git branches', ['for-each-ref', '--sort=-committerdate', `--count=${BRANCHES}`, '--format=%(refname)%00%(upstream)%00%(upstream:track)%00%(committerdate:unix)%00%(objectname:short)%00%(HEAD)', 'refs/heads']),
      timed('git remotes', ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes']),
      timed('git log', ['log', since, '--no-merges', '-n', '60', '-G(TODO|FIXME)', '-U0', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '--format=%x01%ct']),
      compared('git diff', ['diff', 'HEAD', '-U0', '--ignore-submodules=all', '--no-color', '--no-ext-diff', '--no-textconv', '--no-renames', '-G(TODO|FIXME)']),
      timed('git root', ['rev-parse', '--show-toplevel']),
    ])
    if (status === null && refs === null) return undefined
    const root = top?.trim() || cwd
    const facts: GitFacts = {}

    // Files never committed, and when the newest of them was touched.
    const dirty = async (): Promise<void> => {
      if (!status) return
      const files = this.slice(cost, 'status', () => changedIn(status))
      if (!files.length) return
      const times = await Promise.all(files.slice(0, STAT_MAX).map((f) => fs.promises.stat(path.join(root, f)).then((s) => s.mtimeMs, () => 0)))
      const newest = Math.max(0, ...times)
      if (newest > 0) facts.dirty = { files: files.length, newest }
    }

    // Commits that are on no remote. A project with no remote has nowhere to push to: nothing is said.
    const unpushed = async (): Promise<void> => {
      if (!refs || !remote?.trim()) return
      const rows = this.slice(cost, 'branches', () => branchesIn(refs))
      // No upstream, or one that is gone: counted against everything any remote has. The one that is out, and the two newest.
      const ask = new Set(rows.filter((b) => b.ahead === null).sort((a, b) => Number(b.current) - Number(a.current)).slice(0, 3))
      const counted = await Promise.all(rows.map(async (b) => {
        if (b.ahead !== null) return b.ahead
        if (!ask.has(b)) return 0
        // By its full name, so that no name can be read as an option.
        const c = await git(cwd, ['rev-list', '--count', `refs/heads/${b.name}`, '--not', '--remotes'])
        return c === null ? 0 : Number(c.trim()) || 0
      }))
      const out = rows.flatMap((b, i) => (counted[i] > 0 ? [{ branch: b.name, n: counted[i], at: b.at, head: b.head, current: b.current }] : []))
      if (out.length) facts.unpushed = out
    }

    // TODO notes added this week, in commits or in the files as they stand, that are still there.
    const todos = async (): Promise<void> => {
      const added = this.slice(cost, 'todos', () => [...addedIn(log || '', 0), ...addedIn(diff || '', now)])
      if (!added.length) return
      const byFile = new Map<string, { text: string; at: number }[]>()
      for (const a of added) byFile.set(a.file, [...(byFile.get(a.file) || []), a])
      const read = await Promise.all([...byFile].slice(0, TODO_FILES).map(async ([file, notes]) => {
        const full = path.join(root, file)
        // Only inside the project: a path that climbs out of it is not read.
        if (path.relative(root, full).startsWith('..') || path.isAbsolute(path.relative(root, full))) return null
        const st = await fs.promises.stat(full).catch(() => null)
        if (!st || !st.isFile() || st.size > TODO_FILE_MAX) return null
        const text = await fs.promises.readFile(full, 'utf8').catch(() => '')
        const seen = new Set<string>()
        const there = notes.filter((x) => !seen.has(x.text) && seen.add(x.text) && text.includes(x.text))
        // A note in a file that was changed and not committed dates from when the file was touched.
        return there.length ? { file, n: there.length, at: Math.max(...there.map((x) => (x.at === now ? st.mtimeMs : x.at))) } : null
      }))
      const found = read.filter((x): x is { file: string; n: number; at: number } => !!x)
      const n = found.reduce((sum, x) => sum + x.n, 0)
      const at = Math.max(0, ...found.map((x) => x.at))
      if (n > 0 && now - at < TODO_FOR) facts.todos = { n, files: found.map((x) => x.file), at }
    }
    await Promise.all([dirty(), unpushed(), todos()])
    cost.git = Math.round((performance.now() - t0) * 10) / 10
    return facts
  }
}

// ───────────── reading what git and the record print ─────────────

/** The files `git status --porcelain=v1 -z` lists. A rename is one file, by its new name. */
export function changedIn(out: string): string[] {
  const files: string[] = []
  const parts = out.split('\0')
  for (let i = 0; i < parts.length && files.length < 5000; i++) {
    const p = parts[i]
    if (p.length < 4) continue
    files.push(p.slice(3))
    // A rename or a copy is followed by the name it had.
    if (p[0] === 'R' || p[0] === 'C') i++
  }
  return files
}

/** The branches `git for-each-ref` lists, as asked for in readGit: how far each is ahead of where it is pushed, or null when it is pushed nowhere. */
export function branchesIn(out: string): { name: string; ahead: number | null; at: number; head: string; current: boolean }[] {
  const rows: { name: string; ahead: number | null; at: number; head: string; current: boolean }[] = []
  for (const line of out.split('\n')) {
    const [ref, upstream, track, date, head, mark] = line.split('\0')
    if (!ref?.startsWith('refs/heads/') || !head) continue
    const gone = /\bgone\b/.test(track || '')
    const ahead = upstream && !gone ? Number(/ahead (\d+)/.exec(track || '')?.[1] || 0) : null
    rows.push({ name: ref.slice('refs/heads/'.length), ahead, at: (Number(date) || 0) * 1000, head: head.trim(), current: (mark || '').trim() === '*' })
  }
  return rows
}

/** The TODO and FIXME lines a patch adds, each with its file and when it was written (`at` for a patch with no dates). */
export function addedIn(patch: string, at: number): { file: string; text: string; at: number }[] {
  const out: { file: string; text: string; at: number }[] = []
  let file = ''
  let ts = at
  for (const line of patch.split('\n')) {
    if (line.charCodeAt(0) === 1) ts = (Number(line.slice(1)) || 0) * 1000
    else if (line.startsWith('+++ ')) file = line.startsWith('+++ b/') ? line.slice(6).trim() : ''
    else if (file && line.startsWith('+') && TODO.test(line)) {
      const text = line.slice(1).trim()
      if (text.length >= 6 && text.length <= 400 && out.length < 200) out.push({ file, text, at: ts })
    }
  }
  return out
}

/**
 * From a chat's record: the check whose last run failed (a suite that passed later is not one), and what the last
 * request left behind: files changed, each check as it last ran, pictures made, and how the lead's reply ended.
 */
export function fromRecord(recs: TraceRecord[], leadId?: string): { failed?: ChatFacts['failed']; done?: Omit<Finished, 'chatId' | 'picture'>; pictures: string[]; began: number } {
  let from = 0
  for (let i = recs.length - 1; i >= 0; i--) {
    const r = recs[i]
    if (r.t === 'turn-start' && r.kind === 'user') {
      from = i
      break
    }
  }
  const last = new Map<string, { passed: boolean; summary?: string; at: number }>()
  for (const r of recs) if (r.t === 'tool' && r.run) last.set(r.run.what, { passed: r.run.passed, summary: r.run.summary, at: r.ts })
  const bad = [...last].filter(([, v]) => !v.passed).sort((a, b) => b[1].at - a[1].at)[0]
  const files = new Set<string>()
  const checks = new Map<string, { passed: boolean; summary?: string }>()
  const pictures: string[] = []
  let end: { at: number; status: Finished['status'] } | undefined
  for (let i = from; i < recs.length; i++) {
    const r = recs[i]
    if (r.t === 'tool') {
      for (const p of r.paths || []) files.add(p.toLowerCase())
      if (r.run) checks.set(r.run.what, { passed: r.run.passed, summary: r.run.summary })
    } else if (r.t === 'made' && !r.media && IMAGE_EXT.test(r.path)) pictures.push(r.path)
    else if (r.t === 'turn-end' && (!leadId || r.agent === leadId)) end = { at: r.ts, status: r.status }
  }
  return {
    ...(bad ? { failed: { what: bad[0], summary: bad[1].summary, at: bad[1].at } } : {}),
    ...(end ? { done: { at: end.at, status: end.status, files: files.size, checks: [...checks].map(([what, v]) => ({ what, ...v })) } } : {}),
    pictures: pictures.reverse().slice(0, 4),
    began: recs[from]?.ts || 0,
  }
}

/** The first of these files that is still there. */
async function firstThere(paths: string[]): Promise<string | undefined> {
  for (const p of paths) {
    if (!path.isAbsolute(p)) continue
    if (await fs.promises.stat(p).then((s) => s.isFile() && s.size > 0, () => false)) return p
  }
  return undefined
}
