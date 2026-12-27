// The thread that knows a folder's documents. Reading, indexing and searching happen here and nowhere else: the app's own
// thread sends a question and gets words back (folder.ts).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { docAt, type DocPlace, type OpenedDoc } from '../../shared/docs'
import { stopGit } from '../code/disk'
import { placeOf, say, show } from './answer'
import { documents, secret, type Found } from './list'
import { mark } from './mark'
import { lookOver, type Fault } from './over'
import { read } from './read'
import { bytesOf, idOf, prune, quiet, Store, type State } from './store'

export type ToDocs =
  | { id: number; op: 'ask'; root: string; question: string; about: string; before: string }
  | { id: number; op: 'open'; root: string; href: string; words: string }
  | { id: number; op: 'over'; file: string }
  | { id: number; op: 'settled'; root: string }
  | { op: 'ping' }
  | { op: 'close' }
export type FromDocs =
  | { ev: 'here' }
  | { ev: 'state'; root: string; state: State }
  | {
    id: number
    /** For an agent. Empty: nothing here worth saying. */
    text?: string
    level?: 'sure' | 'near' | 'none'
    /** How many documents there are, and how many files of a program. */
    docs?: number
    source?: number
    doc?: OpenedDoc
    /** A PDF to show, with the passage marked. */
    bytes?: Uint8Array
    state?: State
    /** What is wrong with a document. */
    faults?: Fault[] | null
  }

const HELD = 3
const LISTED_MS = 1500
/** How long an agent waits for the first look. After that it hears what is known so far. */
const LOOK_MS = 20_000
const PIECES = 400
const OVER_MAX = 60 * 1024 * 1024

const port = parentPort!
const { dir } = workerData as { dir: string }
const stores = new Map<string, Store>()
const lists = new Map<string, { at: number; list: Promise<Found | null> }>()
const send = (m: FromDocs, move: ArrayBuffer[] = []): void => port.postMessage(m, move)

let last = { idle: 0, all: 0, at: 0, busy: 0 }
/** How much of the computer is taken, 0 to 1, over the last second or so. */
function busy(): number {
  if (Date.now() - last.at < 900) return last.busy
  let idle = 0, all = 0
  for (const c of os.cpus()) { idle += c.times.idle; all += c.times.idle + c.times.user + c.times.sys + c.times.nice + c.times.irq }
  const share = last.all && all > last.all ? 1 - (idle - last.idle) / (all - last.all) : 0
  last = { idle, all, at: Date.now(), busy: share }
  return share
}

function list(root: string): Promise<Found | null> {
  const have = lists.get(root)
  if (have && Date.now() - have.at < LISTED_MS) return have.list
  const list = documents(root)
  if (lists.size > 20) lists.clear()
  lists.set(root, { at: Date.now(), list })
  return list
}

function of(root: string): Store {
  let s = stores.get(root)
  if (!s) {
    fs.mkdirSync(dir, { recursive: true })
    s = new Store(root, dir, { busy, tell: () => { if (s) send({ ev: 'state', root, state: s.state }) } })
    stores.set(root, s)
    for (const old of [...stores.values()].sort((a, b) => a.used - b.used)) {
      if (stores.size <= HELD) break
      if (old !== s && !old.hurry) { old.close(); stores.delete(old.root) }
    }
  }
  s.used = Date.now()
  return s
}

const within = <T>(work: Promise<T>, ms: number): Promise<T | undefined> => {
  let timer: NodeJS.Timeout
  return Promise.race([work, new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), ms) })]).finally(() => clearTimeout(timer))
}

async function known(root: string, found: Found, ms = LOOK_MS): Promise<Store> {
  const s = of(root)
  s.hurry++
  try { await within(s.look(false, found), ms) } finally { s.hurry-- }
  // Used: that is how the oldest are told from the others (prune).
  try { const t = new Date(); fs.utimesSync(path.join(dir, `${idOf(root)}.sqlite`), t, t) } catch { /* not there yet */ }
  return s
}

async function answer(m: Extract<ToDocs, { op: 'ask' }>): Promise<FromDocs> {
  const found = await list(m.root)
  if (!found) return { id: m.id }
  const papers = found.papers.length, docs = papers + (found.source ? 0 : found.plain.length)
  const about = m.about ? docAt(m.about) : null
  const one = about && (docs || found.plain.length) ? about : null
  const beside = found.source > 0
  if (!docs) return { id: m.id, docs: 0, source: found.source, ...(found.unread.length && !beside ? { text: `This folder has no documents that can be read here. It has ${found.unread.length} of kinds that are not read: ${found.unread.slice(0, 5).join(', ')}.` } : {}) }
  if (one) {
    const s = await known(m.root, found)
    const text = show(s, one.path, one.place, { before: m.before })
    // A note beside a program's code is find_code's own.
    if (text && !m.question) return { id: m.id, docs, source: found.source, text }
    if (text) { const a = say(s, m.question, { before: m.before }); return { id: m.id, docs, source: found.source, level: a.level, text: `${a.text}\n\n${text}` } }
  }
  if (!m.question) return { id: m.id, docs, source: found.source }
  // Code is not held up by papers that lie beside it.
  const s = await known(m.root, found, beside ? 3000 : LOOK_MS)
  const a = say(s, m.question, { before: m.before, beside })
  return { id: m.id, docs, source: found.source, level: a.level, text: a.text }
}

const WHY: Record<string, string> = {
  picture: 'This is a picture without text, so there is nothing to mark.', locked: 'This document is locked with a password.', broken: 'This file is damaged.',
  large: 'This file is too large to show here.', kind: 'This kind of file opens in its own program.', empty: 'This document is empty.',
}

function open(m: Extract<ToDocs, { op: 'open' }>): { doc: OpenedDoc; bytes?: Buffer } {
  const at = docAt(m.href)
  const no = (error: string, p = '', full?: string): { doc: OpenedDoc } => ({ doc: { kind: 'error', path: p, full, error } })
  if (!at) return no('This is not a document.')
  if (secret(at.path)) return no('This file can hold passwords or keys, so it is not shown here.', at.path)
  const full = path.join(m.root, at.path)
  // Plain files inside the folder only: no link leads anywhere else.
  const b = bytesOf(m.root, at.path)
  if (!b) return no('This document is not there any more, or it is too large to show here.', at.path)
  if (/\.pdf$/i.test(at.path)) {
    try {
      const x = mark(b, at.place.page || 1, m.words)
      if (x.of) return { doc: { kind: 'pdf', path: at.path, full, url: x.top === undefined ? '' : String(x.top), page: x.page, of: x.of, marked: x.marked, words: m.words }, bytes: x.bytes }
    } catch (e) { if ((e as Error).message === 'locked') return no(WHY.locked, at.path, full) }
    return no(WHY.broken, at.path, full)
  }
  const d = read(at.path, b)
  if (!d.pieces.length) return no(WHY[d.not || 'empty'], at.path, full)
  const w = at.place
  const hit = (p: DocPlace, page?: number): boolean => (!w.file || p.file === w.file) && (!w.page || (p.page || page) === w.page) && (!w.slide || p.slide === w.slide) && (!w.part || p.part === w.part) && (!w.sheet || p.sheet === w.sheet) && (!w.rows || (!!p.rows && p.rows[0] <= w.rows[1] && p.rows[1] >= w.rows[0]))
  const all = d.pieces.map((p) => ({ place: placeOf(p), page: p.page, name: p.name, text: quiet(p.text), table: p.kind === 'sheet' }))
  const n = at.exact ? Math.max(0, all.findIndex((p) => hit(p.place, p.page))) : 0
  const from = Math.max(0, Math.min(n - PIECES / 2, all.length - PIECES))
  return { doc: { kind: 'text', path: at.path, full, title: quiet(d.title), from: d.from, date: d.date, pieces: all.slice(from, from + PIECES).map(({ page, ...p }) => p), at: n - from, words: m.words, more: all.length > PIECES } }
}

port.on('message', (m: ToDocs) => {
  if (m.op === 'ping') return send({ ev: 'here' })
  if (m.op === 'close') {
    for (const s of stores.values()) s.close()
    stopGit()
    port.close()
    return
  }
  void (async () => {
    if (m.op === 'open') {
      const x = open(m)
      if (!x.bytes) return send({ id: m.id, doc: x.doc })
      const bytes = new Uint8Array(x.bytes)
      return send({ id: m.id, doc: x.doc, bytes }, [bytes.buffer as ArrayBuffer])
    }
    if (m.op === 'over') {
      const st = await fs.promises.stat(m.file)
      if (!st.isFile() || st.size > OVER_MAX) return send({ id: m.id })
      return send({ id: m.id, faults: lookOver(m.file, await fs.promises.readFile(m.file)) })
    }
    if (m.op === 'settled') {
      const found = await list(m.root)
      if (!found) return send({ id: m.id })
      const s = of(m.root)
      await s.look(true, found)
      return send({ id: m.id, state: s.state })
    }
    send(await answer(m))
  })().catch(() => send({ id: m.id }))
})

prune(dir)
