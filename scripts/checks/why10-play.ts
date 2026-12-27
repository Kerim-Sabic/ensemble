// Plays a made-up history of a project through the app's own way back and its book of reasons, and asks where lines are
// from. For the section why10 and for the proof (scripts/bench/why-proof.ts).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Undo } from '../../src/main/undo'
import { Store } from '../../src/main/undo/store'
import type { Work } from '../../src/main/undo/record'
import { Book } from '../../src/main/why/book'
import { filesOf } from '../../src/main/why/feed'

export interface Request { chat: string; title: string; date: string; agent: string }
export interface Event { do: 'start' | 'edit' | 'write' | 'command' | 'end' | 'hand'; request?: string; file?: string; old?: string; new?: string; text?: string; command?: string; files?: Record<string, string | null> }
export interface Ask { file: string; line: number; text: string; request: string | null; changed: number; kind: string; note?: string; sentence?: string }
export interface Project { name: string; git: boolean; start: Record<string, string>; commits?: { subject: string }[]; requests: Record<string, Request>; events: Event[]; ask: Ask[] }

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface Played { name: string; root: string; data: string; book: Book; asks: (Ask & { got: string | null; count?: number; ms: number })[]; bytes: number }

/** Leaves the project and the book as they are at the end. */
export async function play(p: Project, name: string, work: string): Promise<Played> {
  const base = path.join(work, name)
  const root = path.join(base, 'project')
  const data = path.join(base, 'data')
  fs.mkdirSync(root, { recursive: true })
  const put = (files: Record<string, string | null>): void => {
    for (const [f, text] of Object.entries(files)) {
      const full = path.join(root, f)
      if (text === null) fs.unlinkSync(full)
      else { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, text) }
    }
  }
  put(p.start)
  if (p.git) {
    const git = (...a: string[]): void => { execFileSync('git', ['-c', 'user.name=Ana Kos', '-c', 'user.email=ana@example.com', '-c', 'core.autocrlf=false', ...a], { cwd: root, stdio: 'ignore' }) }
    git('init', '-q')
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', p.commits?.[0]?.subject || 'First version')
  }
  const book = new Book(path.join(data, 'why'), new Store(path.join(data, 'undo')))
  const undo = new Undo({
    dataDir: data, workerFile: null, enabled: () => true, quietMs: 5,
    titleOf: (_c, row) => p.requests[row]?.title || '',
    changed: (chatId, list) => book.closed(chatId, Object.fromEntries(list.map((r) => [r.id, r.title]))),
    log: (l) => console.log(name, l),
  })
  const did: (Work & { chat: string; id: string })[] = []
  const at = new Map<string, number>()
  let n = 0
  const step = (rid: string, tool: string, input: Record<string, unknown>, kind: Work['kind'], change: () => void): void => {
    const r = p.requests[rid]
    const id = `s${++n}`
    const start = Date.now()
    undo.stepBegins(r.chat, id, root, tool, input)
    change()
    undo.stepEnds(r.chat, id)
    const saw = undo.seen(r.chat, id)
    did.push({ chat: r.chat, id, agent: r.agent, kind, ...(kind === 'edit' ? { paths: [String(input.file_path)] } : { command: String(input.command) }), start, end: Date.now() })
    if (kind === 'command' && !saw) book.ran(r.chat, start, Date.now())
    if (saw) book.step({ chatId: r.chat, root, agent: r.agent, asked: { row: rid, title: r.title, at: at.get(rid)! }, files: filesOf(input, saw) })
  }
  await pause(60)
  for (const e of p.events) {
    if (e.do === 'hand') { await pause(40); put(e.files!); await pause(60); continue }
    const r = p.requests[e.request!]
    if (e.do === 'start') {
      at.set(e.request!, Date.now())
      undo.starting({ id: r.chat, cwd: root }, { row: e.request, fresh: true, gather: (since) => ({
        work: did.filter((w) => w.chat === r.chat && w.start >= since - 1).map((w) => ({ ...w, saw: undo.seen(r.chat, w.id) })),
        others: did.filter((w) => w.chat !== r.chat && w.kind === 'edit' && w.start >= since - 1).flatMap((w) => w.paths!.map((f) => path.resolve(root, f))),
        shared: did.some((w) => w.chat !== r.chat && w.start >= since - 1), turnIds: [],
      }) })
      await undo.settled()
      await pause(60)
    } else if (e.do === 'edit') {
      const full = path.join(root, e.file!)
      const was = fs.readFileSync(full, 'utf8')
      if (was.split(e.old!).length !== 2) throw new Error(`${name}: "${e.old!.slice(0, 60)}" is not there once in ${e.file}`)
      step(e.request!, 'Edit', { file_path: full, old_string: e.old, new_string: e.new }, 'edit', () => fs.writeFileSync(full, was.replace(e.old!, () => e.new!)))
    } else if (e.do === 'write') step(e.request!, 'Write', { file_path: path.join(root, e.file!), content: e.text }, 'edit', () => put({ [e.file!]: e.text! }))
    else if (e.do === 'command') { step(e.request!, 'Bash', { command: e.command }, 'command', () => put(e.files!)); await pause(20) } else {
      undo.turnOver(r.chat, () => true)
      await pause(40)
      await undo.settled()
      await pause(10)
    }
  }
  await pause(50)
  const asks = p.ask.map((a) => {
    const lines = fs.readFileSync(path.join(root, a.file), 'utf8').split('\n')
    if (lines[a.line - 1]?.replace(/\r$/, '') !== a.text.replace(/\r$/, '')) console.log(`${name}: line ${a.line} of ${a.file} is not what is asked for`)
    const t = performance.now()
    const w = book.why(path.join(root, a.file), a.line, a.sentence ? Math.max(0, a.text.indexOf(a.sentence)) : 0)
    return { ...a, got: w ? Object.keys(p.requests).find((r) => p.requests[r].title === w.title && r === w.row) ?? `wrong title ${w.title}` : null, count: w?.changed, ms: performance.now() - t }
  })
  undo.dispose()
  return { name, root, data, book, asks, bytes: book.size() }
}
