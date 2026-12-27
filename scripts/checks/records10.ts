// The agents' own conversation records (10.0): counted by chat, packed only when their chat is over and the person says
// so, back by themselves byte for byte. Forty made-up records of every kind, and an end of the app at every step.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { AgentRuntime, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { packFile, unpackFile } from '../../src/main/storage/records-pack'
import { Records, type RecordChat } from '../../src/main/storage/records'
import { emptyHistory, scanHistory } from '../../src/main/spend-history'
import type { Ctx } from './ctx'

const DAY = 86_400_000
const root = path.join(os.tmpdir(), `ensemble-auto-records10-${process.pid}`)
const idOf = (n: number): string => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`
let seed = 7
/** Text that looks like a picture in a record: it does not shrink by itself. */
const noise = (n: number): string => {
  const b = Buffer.alloc(n)
  for (let i = 0; i < n; i++) b[i] = (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16
  return b.toString('base64')
}
/** As Claude Code writes them: a picture stands twice in its line. */
const lines = (n: number, by = 'sdk-ts'): string => {
  const out: string[] = []
  for (let i = 0; i < 12; i++) {
    const pic = i % 6 === 0 ? noise(12_000) : ''
    out.push(JSON.stringify({ type: 'user', n, i, entrypoint: by, message: { content: `step ${i} `.repeat(300) + pic }, toolUseResult: pic, said: 'a text with \\"entrypoint\\":\\"cli\\" in it' }))
  }
  return out.join('\n') + '\n'
}
const sum = (at: string): string => createHash('sha256').update(fs.readFileSync(at)).digest('hex')
/** Every file below, by what is in it. */
const all = (dir: string): Record<string, string> => Object.fromEntries((fs.existsSync(dir) ? (fs.readdirSync(dir, { recursive: true }) as string[]) : []).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => [f.replaceAll('\\', '/'), sum(path.join(dir, f))]))

interface World { dir: string; home: string; data: string; chats: RecordChat[]; free: number; now: number; make(): Records }
const claude = (w: World, n: number): string => path.join(w.home, '.claude-one', 'projects', 'D--made-up', `${idOf(n)}.jsonl`)
function put(at: string, text: string, daysAgo: number, now: number): void {
  fs.mkdirSync(path.dirname(at), { recursive: true })
  fs.writeFileSync(at, text)
  const t = new Date(now - daysAgo * DAY)
  fs.utimesSync(at, t, t)
}
const kept = (w: World): string[] => (fs.existsSync(path.join(w.data, 'records')) ? fs.readdirSync(path.join(w.data, 'records')) : [])
function world(name: string): World {
  const dir = path.join(root, name)
  fs.rmSync(dir, { recursive: true, force: true })
  const w: World = {
    dir, home: path.join(dir, 'home'), data: path.join(dir, 'data'), chats: [], free: 1e12, now: Date.now(),
    make: () => {
      const r = new Records({ dataDir: w.data, homes: async () => ['.claude-one', '.claude-two', '.codex'].map((h) => ({ dir: path.join(w.home, h), kind: h === '.codex' ? 'codex' as const : 'claude' as const })), chats: () => w.chats, free: async () => w.free, changed: () => undefined })
      r.now = () => w.now
      return r
    },
  }
  fs.mkdirSync(w.data, { recursive: true })
  return w
}
const chat = (id: string, at: number, ids: number[], over: Partial<RecordChat> = {}): RecordChat => ({ id, title: `Chat ${id}`, at, ids: ids.map(idOf), borrowed: [], busy: false, ...over })

async function forty(c: Ctx): Promise<void> {
  const { same, check } = c
  const w = world('forty')
  const ago = (d: number): number => w.now - d * DAY
  const codex = (n: number, dir = 'sessions/2026/11/02'): string => path.join(w.home, '.codex', dir, `rollout-2026-11-02T10-00-00-${idOf(n)}.jsonl`)
  let r = w.make()
  // 1 to 8: of deleted chats, two of them Codex's, one with helpers and one in two accounts.
  for (let n = 1; n <= 8; n++) put(n > 6 ? codex(n) : claude(w, n), lines(n), 20, w.now)
  put(path.join(w.home, '.claude-one/projects/D--made-up', idOf(1), 'subagents', 'agent-a1.jsonl'), lines(101), 20, w.now)
  put(path.join(w.home, '.claude-one/projects/D--made-up', idOf(1), 'tool-results', 'x.txt'), 'long '.repeat(9000), 20, w.now)
  put(path.join(w.home, '.claude-two/projects/D--made-up', `${idOf(2)}.jsonl`), lines(2), 20, w.now)
  r.gone('gone', [1, 2, 3, 4, 5, 6, 7, 8].map(idOf), ago(20))
  // 9 to 14: of finished chats, nothing said for longer than 14 days.
  for (let n = 9; n <= 14; n++) put(claude(w, n), lines(n), 15 + n, w.now)
  w.chats.push(chat('old', ago(16), [9, 10, 11]), chat('older', ago(20), [12, 13, 14]))
  // 15 to 20: open. A young chat; an old one with work under way; an earlier conversation of an open chat; one an open chat goes on from in a copy.
  for (let n = 15; n <= 20; n++) put(claude(w, n), lines(n), 20, w.now)
  w.chats.push(chat('young', ago(2), [15, 16]), chat('busy', ago(40), [17, 18], { busy: true }), chat('copy', ago(1), [], { borrowed: [idOf(20)] }))
  r.note(idOf(19), 'young')
  r.gone('gone too', [idOf(20)], ago(20))
  // 21 to 28: foreign. Never noted; and ours once, but carried on in a terminal: by the date, or by who wrote it.
  for (let n = 21; n <= 24; n++) put(n > 22 ? codex(n) : claude(w, n), lines(n, 'cli'), 40, w.now)
  for (const n of [25, 26]) put(claude(w, n), lines(n), 3, w.now)
  for (const n of [27, 28]) put(claude(w, n), lines(n) + lines(n, 'cli'), 20, w.now)
  r.gone('carried on', [25, 26, 27, 28].map(idOf), ago(20))
  // 29 to 32: in use: written to a minute ago, or reached under a second name.
  for (const n of [29, 30, 31, 32]) put(claude(w, n), lines(n), n < 31 ? 0.0005 : 20, w.now)
  for (const n of [31, 32]) fs.linkSync(claude(w, n), `${claude(w, n)}.other`)
  r.gone('in use', [29, 30, 31, 32].map(idOf), w.now)
  // 33 to 36: cut off in the middle of a line, empty, tiny: a cut one is a file like any other, tiny ones are left.
  for (const n of [33, 34]) put(claude(w, n), lines(n).slice(0, -500), 20, w.now)
  put(claude(w, 35), '', 20, w.now)
  put(claude(w, 36), '{"type":"user"}\n', 20, w.now)
  r.gone('cut', [33, 34, 35, 36].map(idOf), ago(20))
  // 37 to 40: Codex packed these itself, and names that are not a conversation's.
  put(`${codex(37)}.zst`, 'packed by Codex', 20, w.now)
  put(codex(38, 'archived_sessions'), lines(38), 20, w.now)
  put(path.join(w.home, '.claude-one/projects/D--made-up/notes.jsonl'), lines(39), 90, w.now)
  put(path.join(w.home, '.claude-one/projects/D--made-up/memory/MEMORY.md'), 'mine '.repeat(20000), 90, w.now)
  put(path.join(w.home, '.codex/thread_history_1.sqlite'), 'x'.repeat(3000), 1, w.now)

  const before = all(w.home)
  const right = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 33, 34].map(idOf).sort()
  const v = await r.view(true)
  same('records: offered are those of deleted and of finished chats, no other', [v.ready.n, v.open.n, v.base], [18, 14, 3000]) // 27 and 28 show who wrote them only when they are read
  check('records: the chats they belong to are named, a foreign one never', v.chats.some((x) => x.title === 'Chat old' && x.n === 3 && x.state === 'old') && v.chats.some((x) => x.title === 'Deleted chats' && x.state === 'gone') && v.other.n === 5, JSON.stringify([v.chats, v.other]))
  same('records: looking changed nothing', all(w.home), before)

  const full = { ...w }
  w.free = 100_000
  const no = await r.pack()
  check('records: on a full drive nothing is touched and it is said', !no.ok && /no room/.test(no.words) && JSON.stringify(all(w.home)) === JSON.stringify(before) && !kept(w).length, no.words)
  w.free = full.free

  const did = await r.pack()
  const packed = fs.readdirSync(path.join(w.data, 'records')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
  same('records: exactly these were packed', packed, right)
  const left = all(w.home)
  same('records: every other file is as it was', left, Object.fromEntries(Object.entries(before).filter(([f]) => !right.some((id) => f.includes(id)))))
  const after = await r.view(true)
  check('records: they are smaller, and it is said', after.packed.n === 16 && after.packed.bytes * 2 < after.packed.was && /Packed 16 conversations/.test(did.words) && after.ready.n === 0 && after.other.n === 7, `${did.words} ${after.packed.bytes} of ${after.packed.was}`)

  // One chat goes on: only its own comes back, to the last byte. After a new start of the app too.
  r = w.make()
  await r.idle()
  same('records: a new start leaves the packed ones packed', (await r.view(true)).packed.n, 16)
  same('records: a chat goes on', await r.back(idOf(1)), undefined)
  same('records: its conversation and its helpers are back', Object.entries(all(w.home)).filter(([f]) => f.includes(idOf(1))), Object.entries(before).filter(([f]) => f.includes(idOf(1))))
  same('records: asked twice is no harm', await r.back(idOf(1)), undefined)
  w.free = 1000
  const short = await r.back(idOf(2))
  check('records: without room it says so and stays packed', /Make room/.test(short || '') && fs.existsSync(path.join(w.data, 'records', `${idOf(2)}.json`)), short)
  w.free = 1e12
  // Its program went on without it: what it wrote stands after what was packed.
  fs.writeFileSync(claude(w, 3), 'a new line\n')
  await r.back(idOf(3))
  const three = fs.readFileSync(claude(w, 3))
  check('records: what was written meanwhile is kept, after the packed part', three.toString().endsWith('}\na new line\n') && createHash('sha256').update(three.subarray(0, -11)).digest('hex') === before[`.claude-one/projects/D--made-up/${idOf(3)}.jsonl`])
  fs.writeFileSync(claude(w, 3), three.subarray(0, -11))
  // A packed file that was damaged is never given out, and never thrown away.
  const part = path.join(w.data, 'records', idOf(4), '0.zst')
  const good = fs.readFileSync(part)
  fs.writeFileSync(part, Buffer.concat([good.subarray(0, 900), Buffer.from('damaged'), good.subarray(907)]))
  check('records: a damaged one is not handed out', !!(await r.back(idOf(4))) && !fs.existsSync(claude(w, 4)) && fs.existsSync(part))
  fs.writeFileSync(part, good)
  const back = await r.unpackAll()
  same('records: all back, byte for byte', [back.ok, all(w.home)], [true, before])
  same('records: nothing of the packing is left', kept(w), [])
  await r.close()
}

/** The app ends at every step there is, on the way in and on the way out. */
async function ends(c: Ctx): Promise<void> {
  const { same } = c
  const w = world('ends')
  const fill = (): void => {
    fs.rmSync(w.dir, { recursive: true, force: true })
    fs.mkdirSync(w.data, { recursive: true })
    for (const n of [1, 2]) put(claude(w, n), lines(n), 20, w.now)
    put(path.join(w.home, '.claude-one/projects/D--made-up', idOf(1), 'subagents', 'agent-a1.jsonl'), lines(5), 20, w.now)
  }
  seed = 7
  const steps = async (way: 'in' | 'out', stopAt: number): Promise<string | null> => {
    const s0 = seed
    fill()
    seed = s0
    const before = all(w.home)
    let r = w.make()
    r.gone('gone', [idOf(1), idOf(2)], w.now - 20 * DAY)
    if (way === 'out') await r.pack()
    let n = 0, at = ''
    let dead: () => void = () => undefined
    const ended = new Promise<void>((ok) => (dead = ok))
    // From this step on the old app does nothing any more: what it would do next never happens.
    r.between = (step) => {
      if (n++ === stopAt) {
        at = step
        dead()
      }
      if (at) throw new Error('the app ended')
    }
    const go = (way === 'in' ? r.pack() : r.unpackAll()).catch(() => undefined)
    await Promise.race([ended, go])
    await go
    if (!at) return null
    r = w.make()
    await r.idle()
    // Whatever is there now, the chat goes on and the whole conversation is there.
    for (const id of [1, 2]) await r.back(idOf(id))
    same(`records: the app ends ${way === 'in' ? 'packing' : 'unpacking'} at “${at}” (${stopAt + 1}): the conversations are whole`, all(w.home), before)
    same(`records: and nothing is left over (${way} ${stopAt + 1})`, kept(w), [])
    return at
  }
  const seen = new Set<string>()
  for (const way of ['in', 'out'] as const) for (let i = 0; i < 40; i++) {
    const at = await steps(way, i)
    if (at === null) break
    seen.add(at)
  }
  same('records: every step was one it ended at', [...seen].sort(), ['all back', 'back', 'counts', 'done', 'index gone', 'packed', 'packing', 'taken', 'unpacked'])
}

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  constructor(readonly s: AgentSession, private heard: (text: string) => void) { this.host = s.runtimeHost() }
  send(i: { text: string }): void {
    this.heard(i.text)
    this.host.emit({ type: 'turn-end', status: 'success', resultText: 'Yes.', durationMs: 1 })
  }
  async interrupt(): Promise<void> {}
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

/** Through the whole app: an old chat is packed on the press, and is whole before its agent's program starts again. */
async function inApp(c: Ctx): Promise<void> {
  const { same, check, until } = c
  const w = world('app')
  const hub = new Hub({ dataDir: w.data, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, elsewhereHome: w.home })
  try {
    await hub.start()
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    const lead = hub.accounts.accounts.find((a) => a.provider === 'claude' && a.enabled)!
    const one = hub.createChat({ cwd: w.dir })
    const two = hub.createChat({ cwd: w.dir })
    one.sessions[lead.id] = { providerSessionId: idOf(1) }
    two.sessions[lead.id] = { providerSessionId: idOf(2) }
    one.leadId = two.leadId = lead.id
    one.updatedAt = two.updatedAt = Date.now() - 20 * DAY
    for (const n of [1, 2]) put(claude(w, n), lines(n), 20, Date.now())
    const before = all(w.home)
    await hub.deleteChat(two.id)
    const r = await hub.records()
    const v = await r.view(true)
    same('records: a chat deleted in the app and an old one are offered', [v.ready.n, v.other.n], [2, 0])
    await r.pack()
    same('records: both are packed', fs.existsSync(claude(w, 1)) || fs.existsSync(claude(w, 2)), false)
    let there: string | null = null
    const H = hub as unknown as { buildRuntime(s: AgentSession): AgentRuntime }
    H.buildRuntime = (s) => {
      there = fs.existsSync(claude(w, 1)) ? sum(claude(w, 1)) : 'nothing'
      return new Fake(s, () => undefined)
    }
    hub.send({ chatId: one.id, to: lead.id, text: 'And what did we decide at the very beginning?' })
    await until('the agent starts', () => there !== null, 15_000)
    same('records: the conversation is back before its agent starts', there, before[`.claude-one/projects/D--made-up/${idOf(1)}.jsonl`])
    check('records: the deleted chat’s stays packed', !fs.existsSync(claude(w, 2)))
  } finally {
    await hub.dispose()
  }
}

/** What packing must not disturb: the cost history counts a conversation once, however often it was packed. */
async function counted(c: Ctx): Promise<void> {
  const w = world('spend')
  const line = (n: number): string => JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T10:00:00.000Z', requestId: `r${n}`, message: { id: `m${n}`, model: 'claude-opus-5-6', usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n'
  put(claude(w, 1), line(1) + line(2), 20, w.now)
  put(claude(w, 2), line(3), 20, w.now)
  const from = [{ dir: path.join(w.home, '.claude-one'), provider: 'claude' }] as Parameters<typeof scanHistory>[0]
  const tokens = (x: Awaited<ReturnType<typeof scanHistory>>): number => x!.cache.rows.reduce((n, row) => n + (row.usage.output), 0)
  const a = await scanHistory(from, { earlier: emptyHistory() })
  const text = fs.readFileSync(claude(w, 1))
  fs.rmSync(claude(w, 1))
  const b = await scanHistory(from, { earlier: a!.cache, seen: a!.seen })
  fs.writeFileSync(claude(w, 1), text)
  const d = await scanHistory(from, { earlier: b!.cache, seen: b!.seen })
  c.same('records: costs are counted once: before, while packed, and back', [tokens(a) > 0, tokens(b) === tokens(a), tokens(d) === tokens(a), d!.cache.sources[0].requests], [true, true, true, a!.cache.sources[0].requests])
}

async function oneFile(c: Ctx): Promise<void> {
  const dir = path.join(root, 'one')
  fs.mkdirSync(dir, { recursive: true })
  const at = path.join(dir, 'a.jsonl')
  fs.writeFileSync(at, lines(1).repeat(40))
  const p = await packFile(at, `${at}.zst`)
  c.check('records: a picture written twice is packed once', p.packed * 4 < p.bytes && !p.outside, `${p.packed} of ${p.bytes}`)
  await unpackFile(`${at}.zst`, `${at}.back`, p.sha)
  c.same('records: and back', sum(`${at}.back`), sum(at))
}

export default async function records10(c: Ctx): Promise<void> {
  try {
    await oneFile(c)
    await forty(c)
    await ends(c)
    await counted(c)
    await inApp(c)
  } finally {
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined)
  }
}
