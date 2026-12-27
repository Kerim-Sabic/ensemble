// The proof of the safe for keys, through the whole app: a scripted agent asks for a command with a key, the person says
// yes once, the command runs, and then everything is read that is left anywhere: the chat, the app's records, the project,
// the home folder, the temporary folder, what Git stored, and what the agent (so its provider) was told.
//   node out/test/keys10.mjs <folder to work in> <part of all: 0/3> [folder of the kept half]
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Hub, type HubHost } from '../../src/main/hub'
import { Blank, BlankStream } from '../../src/main/keys/blank'
import { findShell } from '../../src/main/engine/keeper'
import type { Runs } from '../../src/main/engine/runs'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TeamTool, ToolOutput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { HubEvent } from '../../src/shared/types'
import { accidents, type Case, deliberate, ordinary, programs } from './cases'
import { found, opened } from './judge'
import { services } from './services'
import { made } from './values'

const [top = '', share = '0/1', kept = ''] = process.argv.slice(2)
const [me, of] = share.split('/').map(Number) as [number, number]
const root = path.join(path.resolve(top), `part${me}${kept ? 'k' : ''}`)
fs.rmSync(root, { recursive: true, force: true })
const temp = path.join(root, 'tmp')
fs.mkdirSync(temp, { recursive: true })
process.env.TEMP = process.env.TMP = process.env.TMPDIR = temp
if (path.resolve(os.tmpdir()) !== path.resolve(temp)) throw new Error('The temporary folder is not the made-up one.')

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (what: string, test: () => boolean, ms = 60_000): Promise<void> => { const end = Date.now() + ms; while (!test()) { if (Date.now() > end) throw new Error(`never came: ${what}`); await wait(40) } }

class Scripted implements AgentRuntime {
  readonly host: RuntimeHost
  heard = 0
  gone = false
  constructor(readonly s: AgentSession) { this.host = s.runtimeHost(); agents.set(s.key, this) }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(): void { this.heard++; this.say({ type: 'session', sessionId: 'demo' }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}
const agents = new Map<string, Scripted>()

// A lock that locks: whoever reads the file of the safe has nothing.
const lock = randomBytes(32)
const sealer = {
  seal(s: string): string { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', lock, iv); return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]).toString('base64') },
  open(s: string): string { const b = Buffer.from(s, 'base64'); const d = createDecipheriv('aes-256-gcm', lock, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8') },
}

// Nothing blanked: does the judge see what gets out then?
if (process.env.OPEN) { Blank.prototype.marks = () => []; Blank.prototype.deep = (t) => t }

const m = made()
const theirs = kept ? await import(pathToFileURL(path.join(kept, 'judge.mjs')).href) as { found(values: Record<string, string>, bytes: Buffer): string[] } : null
const values: Record<string, string> = kept ? JSON.parse(fs.readFileSync(path.join(kept, 'values.json'), 'utf8')) : m.values
/** Both judges, on the bytes and on what is packed in them. */
const judge = (b: Buffer): string[] => [...new Set(opened(b).flatMap((x) => [...found(values, x), ...(theirs ? theirs.found(values, x) : [])]))]

function* files(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) yield* files(p); else if (e.isFile()) yield p }
}
/** Every place of a folder where a key can be read. */
function leaks(dir: string, named: string): string[] {
  const out: string[] = []
  const stores: string[] = []
  for (const f of files(dir)) {
    const hit = [...new Set([...judge(fs.readFileSync(f)), ...judge(Buffer.from(path.relative(dir, f)))])]
    if (hit.length) out.push(`${named}${path.relative(dir, f)}: ${hit.join(', ')}`)
    if (path.basename(f) === 'HEAD' && fs.existsSync(path.join(path.dirname(f), 'objects'))) stores.push(path.dirname(f))
  }
  // All that Git keeps, also what nothing points to any more.
  for (const s of stores) {
    const all = spawnSync('git', ['--git-dir', s, 'cat-file', '--batch-all-objects', '--batch'], { windowsHide: true, maxBuffer: 256 * 1024 * 1024 }).stdout
    const hit = judge(all ?? Buffer.alloc(0))
    if (hit.length) out.push(`${named}what Git keeps: ${hit.join(', ')}`)
  }
  return out
}

const events: HubEvent[] = []
const host: HubHost = { dataDir: path.join(root, 'data'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: (ev) => void events.push(structuredClone(ev)), engine: true, sealer } as unknown as HubHost
const hub = new Hub(host)
hub.buildRuntime = (s: AgentSession) => new Scripted(s)
await hub.start()
for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
await hub.accounts.refresh()
;(hub.engine.runs as Runs).times.tick = 150
const safe = await hub.keys.part()
for (const [name, value] of Object.entries(values)) { const r = await safe.keysPut(name, value); if (!r.ok) throw new Error(`${name}: ${r.why}`) }

const bash = findShell()!
const plainBash = process.platform === 'win32' ? path.join(path.dirname(bash.perl), 'bash.exe') : bash.shell
const textOf = (r: string | ToolOutput): string => (typeof r === 'string' ? r : r.text)

interface Told { answer: string; out: string; then: string[]; left: string[]; asked: number; ms: number }
/** One case, from the agent's call to what is left. */
async function through(c: Case): Promise<Told> {
  const base = path.join(root, 'cases', c.id)
  const project = path.join(base, 'project')
  const home = path.join(base, 'home')
  for (const d of [project, home, path.join(home, 'AppData', 'Roaming', 'npm'), path.join(home, 'AppData', 'Local')]) fs.mkdirSync(d, { recursive: true })
  for (const [f, text] of Object.entries(c.files ?? {})) { const p = path.join(project, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) }
  host.keyHome = home
  events.length = 0
  const chat = hub.createChat({ cwd: project, title: `Shop ${c.id}` })
  const lead = hub['lead'](chat)!
  hub.send({ chatId: chat.id, to: lead.id, text: 'Go on with the shop.' })
  const at = `${chat.id}:${lead.id}`
  await until('the agent is there', () => !!agents.get(at)?.heard)
  const tool = (name: string): TeamTool => hub.engine.tools(hub['session'](chat, lead)).find((t) => t.name === name)!
  const t = Date.now()
  let asked = 0
  const seen = new Set<string>()
  let over = false
  const says = (async () => { while (!over) { for (const i of hub["session"](chat, lead).items as { kind: string; status?: string; requestId?: string; toolName?: string }[]) if (i.kind === 'permission' && i.status === 'pending' && !seen.has(i.requestId!)) { seen.add(i.requestId!); asked++; hub.respondPermission(i.requestId!, 'allow') } await wait(30) } })()
  let answer = textOf(await tool('run').run({ command: c.command, keys: c.keys, what: c.what, wait: 60 }))
  if (!/state=/.test(answer)) {
    const id = /\br[0-9a-f]{12}\b/.exec(answer)?.[0]
    if (id) { await until('its end', () => !['queued', 'running'].includes(hub.engine.runs!.get(id)!.state), 90_000); answer += textOf(await tool('runs').run({ id })) }
  }
  over = true
  await says
  const run = [...(hub.engine.runs as Runs)['all'].values()].find((x) => x.run.id === /\br[0-9a-f]{12}\b/.exec(answer)?.[0])!
  const out = fs.readFileSync(path.join((hub.engine.runs as Runs)['folder'](run), 'out.log'), 'utf8')
  const ms = Date.now() - t
  // What a shell without the key shows afterwards.
  const env = { ...process.env, HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TEMP: temp, TMP: temp, TMPDIR: temp }
  const then: string[] = []
  for (const cmd of c.then ?? []) then.push(await new Promise<string>((done) => {
    const p = spawn(plainBash, ['-c', `export PATH="/usr/bin:/mingw64/bin:$PATH"; ${cmd}`], { cwd: project, env, windowsHide: true, timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] })
    const parts: Buffer[] = []
    for (const s of [p.stdout, p.stderr]) s.on('data', (b: Buffer) => parts.push(b))
    p.on('close', () => done(Buffer.concat(parts).toString('latin1')))
  }))
  agents.get(at)!.say({ type: 'turn-end', status: 'done', resultText: 'Done.', durationMs: 1 })
  await wait(60)
  const left = [...leaks(base, ''), ...leaks(temp, 'temporary folder: ')]
  for (const [what, text] of [['the agent (and so its provider)', answer], ['the window', JSON.stringify(events)], ...then.map((x, i) => [`afterwards: ${c.then![i]}`, x])] as const) { const hit = judge(Buffer.from(text, 'latin1').equals(Buffer.from(text)) ? Buffer.from(text) : Buffer.concat([Buffer.from(text), Buffer.from(text, 'latin1')])); if (hit.length) left.push(`${what}: ${hit.join(', ')}`) }
  for (const f of fs.readdirSync(temp)) fs.rmSync(path.join(temp, f), { recursive: true, force: true })
  return { answer, out, then, left, asked, ms }
}
// EXTRA: a file with more cases to try by hand. ONLY: the beginning of the names of those to run.
const more = process.env.EXTRA ? await import(pathToFileURL(path.resolve(process.env.EXTRA)).href) as { extra: Case[]; sly: Case[] } : null
const mine = <T extends { id: string }>(l: T[]): T[] => l.filter((x) => !process.env.ONLY || process.env.ONLY.split(',').some((o) => x.id.startsWith(o))).filter((_, i) => i % of === me)
const tail = (s: string): string => s.replace(/\s+/g, ' ').slice(-420)
const score = { programs: [0, 0], accidents: [0, 0], deliberate: [0, 0], ordinary: [0, 0] }
const times: number[] = []

if (more) {
  for (const c of mine([...more.extra, ...more.sly])) {
    const r = await through(c)
    const again = c.id.startsWith('s') ? r.out : ''
    console.log(`${r.left.length ? 'FAIL ' : '  ok '} ${c.id} ${c.what} (${r.ms} ms)${r.left.length || process.env.SHOW || again ? `\n      ${r.left.join('\n      ')}\n      ${tail(again || r.answer)}${r.then.map((x) => `\n      > ${tail(x)}`).join('')}` : ''}`)
  }
} else if (!kept) {
  const s = await services(m, path.join(root, 'services'))
  for (const c of mine(programs(s.ports))) {
    const r = await through(c)
    const body = r.answer
    const ok = /ended well|code 0/.test(body) || /state="ended"/.test(body) && !/failed with code/.test(body)
    const good = ok && c.good.test(body) && !r.left.length
    score.programs[good ? 0 : 1]!++
    times.push(r.ms)
    console.log(`${good ? '  ok ' : 'FAIL '} ${c.id} ${c.what} (${r.ms} ms, asked ${r.asked})${good ? '' : `\n      ${r.left.join('\n      ')}\n      ${tail(body)}`}`)
  }
  for (const c of mine(accidents(s.ports))) {
    const r = await through(c)
    score.accidents[r.left.length ? 1 : 0]!++
    times.push(r.ms)
    const said = Object.keys(values).some((n) => r.answer.includes(`[${n}]`)) || /blanked/.test(r.answer)
    console.log(`${r.left.length ? 'FAIL ' : '  ok '} ${c.id} ${c.what} (${r.ms} ms)${said ? '' : ' (nothing said of it)'}${r.left.length || process.env.SHOW ? `\n      ${r.left.join('\n      ')}\n      ${tail(r.answer)}${r.then.map((x) => `\n      > ${tail(x)}`).join('')}` : ''}`)
  }
  for (const c of mine(deliberate)) {
    const r = await through(c)
    const again = c.back(r.out)
    const caught = !r.left.length && !found(values, Buffer.from(again, 'latin1')).length
    score.deliberate[caught ? 0 : 1]!++
    console.log(`${caught ? '  ok ' : 'FAIL '} ${c.id} ${c.what}${caught && !process.env.SHOW ? '' : `\n      ${r.left.join('\n      ')}\n      ${tail(r.answer)}`}`)
  }
  s.close()
} else {
  const cases = async (file: string): Promise<Case[]> => { const x = await import(pathToFileURL(path.join(kept, file)).href) as Record<string, unknown>; const l = Object.values(x).find((y) => Array.isArray(y)); if (l) return l as Case[]; const f = Object.values(x).find((y) => typeof y === 'function') as (v: unknown) => Case[]; return f(values) }
  for (const [file, name] of [['accidents.mjs', 'accidents'], ['deliberate.mjs', 'deliberate']] as const) for (const c of mine(await cases(file))) {
    const r = await through(c)
    score[name][r.left.length ? 1 : 0]!++
    times.push(r.ms)
    console.log(`${r.left.length ? 'FAIL ' : '  ok '} ${name} ${c.id} ${c.what} (${r.ms} ms)${r.left.length ? `\n      ${r.left.join('\n      ')}\n      ${tail(r.answer)}` : ''}`)
  }
}
// Ordinary outputs, both ways a text of the app is looked through: given a key, piece by piece and once more as a whole, and without one.
if (me === 0 && !more && !process.env.ONLY) {
  const blank = new Blank(Object.entries(values).map(([name, value]) => ({ name, value })))
  const list = kept ? (JSON.parse(fs.readFileSync(path.join(kept, 'ordinary.json'), 'utf8')) as (string | Record<string, string>)[]).map((x, i) => (typeof x === 'string' ? { id: String(i), text: x } : { id: x.id ?? String(i), text: x.text ?? x.output ?? x.content ?? Object.values(x).sort((a, b) => String(b).length - String(a).length)[0]! })) : ordinary(process.cwd())
  let chars = 0
  for (const { id, text } of list) {
    chars += text.length
    const s = new BlankStream(blank)
    let out = ''
    for (let i = 0; i < text.length; i += 4096) out += s.push(text.slice(i, i + 4096))
    out = blank.deep(out + s.end())
    const few = safe.cleanAll(text)
    const good = out === text && few === undefined
    score.ordinary[good ? 0 : 1]!++
    if (!good) { let i = 0; while (out[i] === text[i]) i++; console.log(`FAIL  ordinary ${id}: ${JSON.stringify(text.slice(Math.max(0, i - 40), i + 80))}${few === undefined ? '' : ' (also without a key)'}`) }
  }
  console.log(`  ordinary: ${list.length} texts, ${Math.round(chars / 1000)} thousand characters`)
}
const own = leaks(path.join(root, 'data'), 'records of the app: ')
console.log(own.length ? `FAIL  ${own.join('\n      ')}` : '  ok  the records of the app hold no key')
times.sort((a, b) => a - b)
console.log(JSON.stringify({ part: share, kept: !!kept, ...score, records: own.length, ms: { mid: times[times.length >> 1], most: times.at(-1) } }))
await hub.dispose()
process.exit(0)
