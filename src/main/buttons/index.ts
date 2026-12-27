// The buttons of this computer: kept in <data>/buttons/<id>/ (button.json, and the scripts in steps/). Making one is a
// turn of the agent that did the job, which hands its steps over through a tool; the app proves them by repeating the
// first job. Running one starts the saved scripts and nothing else. What does not fit goes to the team, never into a result.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { inside, planWords, powershellOdd, readPlan, stepLine, type ButtonAnswer, type ButtonAsk, type ButtonCard, type ButtonPlan, type ButtonRun } from '../../shared/button'
import type { TeamTool } from '../providers/types'
import { readJson, uid, writeJson } from '../util'
import { keepPrompt, prove, repairPrompt } from './make'
import { filesUnder } from './same'
import { putInPlace, runButton, unlike, type RunHost, type Seen } from './runner'

export interface ButtonsHost {
  dataDir: string
  run: RunHost
  changed(cards: ButtonCard[]): void
  /** Puts the wish to the agent that did the job, as a turn of its own; false when it cannot take one. */
  tell(chatId: string, agentId: string, text: string): boolean
  /** The person's OK for running these commands in that chat, by the rules the chat has. One sentence: not allowed. */
  allowed(chatId: string, agentId: string, o: { steps: string[]; commands: { command: string; text: string }[]; reaches: string[] }, signal: AbortSignal): Promise<string | null>
  /** One sentence when a command would reach further than a button may, or nothing. */
  reach?(command: string, text: string, cwd: string): string | null
  /** Waits for room on the drive; one sentence when there is none. */
  room?(folder: string): Promise<string | undefined>
  /** The team takes over: a chat with this request in that folder. Its id. */
  hand(card: ButtonCard, text: string): string | undefined
  /** Steps for something else than a button that this agent was asked for (src/main/stay). */
  other?(chatId: string, agentId: string, button: string, files: { name: string; text: string }[]): Promise<{ text: string; isError?: boolean }> | null
  /** What the job cost the first time, when it was measured. */
  cost?(chatId: string, turnId: string): number | undefined
}

interface Kept extends Omit<ButtonCard, 'steps' | 'uses' | 'asks' | 'running'> {
  plan?: ButtonPlan
  seen: Seen
  /** Of every script, as it was when it was proven. */
  prints: Record<string, string>
  agentId: string
  /** This one takes the place of an older one once it holds. */
  replaces?: string
}

const RUNS_KEPT = 30
const TRIES = 3
export const FILES = 12
export const FILE_CHARS = 120_000

const blank = (): { ok: false; why: string } => ({ ok: false, why: 'That button is not there any more.' })

/** What sends, buys or deletes elsewhere is never a saved step: it goes out through the person's tray, by an agent. */
export const SENDS = /\bmethod\s*:\s*['"`](?:POST|PUT|PATCH|DELETE)\b|\brequests\.(?:post|put|patch|delete)\b|\bsmtp|\bsendmail\b|\bSend-MailMessage\b|\bgit['"\s,]+push\b|\b(?:npm|pnpm|yarn)['"\s,]+publish\b|\bInvoke-(?:RestMethod|WebRequest)\b[^\n]*-Method\s+(?:Post|Put|Patch|Delete)/i

export class Buttons {
  private all = new Map<string, Kept>()
  private running = new Map<string, { id: string; step: number; says: string; at: number; abort: AbortController }>()
  /** Buttons being made: the wish to an agent that is still open, and how often its steps were tried. */
  private making = new Map<string, { chatId: string; agentId: string; tries: number; abort: AbortController }>()

  constructor(private host: ButtonsHost) {
    for (const id of fs.existsSync(this.root) ? fs.readdirSync(this.root) : []) {
      const k = readJson<Kept | null>(path.join(this.root, id, 'button.json'), null)
      // One that was still being made when the app closed never became one.
      if (k?.id === id && k.state === 'ready' && k.plan && 'plan' in readPlan(k.plan, this.scripts(id))) this.all.set(id, k)
      else if (/^b[a-z0-9]+$/.test(id)) fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
    }
  }

  private get root(): string { return path.join(this.host.dataDir, 'buttons') }
  private dir(id: string): string { return path.join(this.root, id, 'steps') }
  private scripts(id: string): string[] { return fs.existsSync(this.dir(id)) ? filesUnder(this.dir(id)).map((f) => f.replace(/\\/g, '/')) : [] }
  private save(k: Kept): void {
    writeJson(path.join(this.root, k.id, 'button.json'), k)
    this.host.changed(this.list())
  }

  private card(k: Kept): ButtonCard {
    const { plan, seen: _seen, prints: _prints, agentId: _agent, replaces: _old, ...rest } = k
    const r = this.running.get(k.id)
    return { ...rest, asks: plan?.asks || [], uses: plan?.uses || [], ...(plan?.reaches ? { reaches: plan.reaches } : {}), steps: plan ? planWords(plan) : [], ...(r ? { running: { id: r.id, step: r.step, says: r.says, at: r.at } } : {}) }
  }

  list(): ButtonCard[] {
    return [...this.all.values()].sort((a, b) => (b.runs[0]?.at || b.madeAt) - (a.runs[0]?.at || a.madeAt)).map((k) => this.card(k))
  }

  get(id: string): ButtonCard | undefined {
    const k = this.all.get(id)
    return k && this.card(k)
  }

  // ───────────── making ─────────────

  /** The person pressed "Keep this as a button" under a finished job. */
  keep(o: { chatId: string; agentId: string; turnId: string; cwd: string; name: string; replaces?: string }): { ok: true; id: string } | { ok: false; why: string } {
    if ([...this.making.values()].some((m) => m.chatId === o.chatId)) return { ok: false, why: 'This chat is already making a button.' }
    const id = uid('b').replace(/[^a-z0-9]/gi, '').toLowerCase()
    const k: Kept = { id, state: 'making', name: o.name, does: '', cwd: o.cwd, chatId: o.chatId, turnId: o.turnId, agentId: o.agentId, last: {}, madeAt: Date.now(), runs: [], known: false, seen: {}, prints: {}, firstUsd: this.host.cost?.(o.chatId, o.turnId), ...(o.replaces ? { replaces: o.replaces } : {}) }
    fs.mkdirSync(this.dir(id), { recursive: true })
    this.making.set(id, { chatId: o.chatId, agentId: o.agentId, tries: 0, abort: new AbortController() })
    this.all.set(id, k)
    if (!this.host.tell(o.chatId, o.agentId, keepPrompt())) {
      this.fail(id, 'The agent that did this job cannot take it on right now.')
      return { ok: false, why: 'The agent that did this job cannot take it on right now.' }
    }
    this.save(k)
    return { ok: true, id }
  }

  /** The agent's turn is over: without steps that hold, there is no button. */
  turnEnded(chatId: string, agentId: string, said: string): void {
    for (const [id, m] of this.making) if (m.chatId === chatId && m.agentId === agentId) this.fail(id, said.trim().split(/(?<=[.!?])\s/)[0]?.slice(0, 240) || 'It could not be made to repeat the first result.')
  }

  private fail(id: string, why: string): void {
    const k = this.all.get(id)
    this.making.get(id)?.abort.abort()
    this.making.delete(id)
    if (!k) return
    Object.assign(k, { state: 'failed', why })
    fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
    this.host.changed(this.list())
  }

  /** The tool the steps come in through. It takes something only while this agent is making a button. */
  tool(chatId: string, agentId: string): TeamTool {
    return {
      name: 'keep_button',
      description: 'Hands over the saved steps of a job the user wants to keep as a button. Only when the app asks you for them; it says there what goes in.',
      schema: {
        button: z.string().describe('The content of button.json'),
        files: z.array(z.object({ name: z.string(), text: z.string() })).describe('The scripts and templates beside it. In a repair, only those that change'),
      },
      run: async (a) => {
        const found = [...this.making].find(([, m]) => m.chatId === chatId && m.agentId === agentId)
        const other = found ? null : this.host.other?.(chatId, agentId, String(a.button || ''), (Array.isArray(a.files) ? a.files : []) as { name: string; text: string }[])
        if (other) return other
        if (!found) return { text: 'Nobody asked for a button in this chat. The user starts it with "Keep this as a button" under a finished job.', isError: true }
        return this.take(found[0], String(a.button || ''), (Array.isArray(a.files) ? a.files : []) as { name: string; text: string }[])
      },
    }
  }

  private async take(id: string, button: string, files: { name: string; text: string }[]): Promise<{ text: string; isError?: boolean }> {
    const m = this.making.get(id)!
    const k = this.all.get(id)!
    const dir = this.dir(id)
    const again = (wrong: string[]): { text: string; isError: boolean } => {
      if (++m.tries < TRIES) return { text: repairPrompt(wrong), isError: true }
      this.fail(id, 'The saved steps did not come to the same result as the first time.')
      return { text: 'That is the last try: no button was made, and the user is told so. Answer only: It could not be kept as a button.', isError: true }
    }
    const odd = files.filter((f) => !f || !inside(String(f.name)) || /[\\/]/.test(f.name) || f.name === 'button.json' || String(f.text).length > FILE_CHARS)
    if (odd.length || files.length > FILES) return again([`At most ${FILES} files, each a plain name without a folder and under ${FILE_CHARS} characters.`])
    for (const f of files) fs.writeFileSync(path.join(dir, f.name), String(f.text))
    fs.writeFileSync(path.join(dir, 'button.json'), button)
    const scripts = filesUnder(dir).filter((f) => f !== 'button.json').map((f) => ({ f, text: fs.readFileSync(path.join(dir, f), 'utf8') }))
    let raw: unknown
    try { raw = JSON.parse(button.replace(/^\ufeff/, '')) } catch (e) { return again([`button.json is not readable: ${(e as Error).message}`]) }
    const read = readPlan(raw, this.scripts(id))
    if ('wrong' in read) return again(read.wrong)
    const plan = read.plan
    const shell = scripts.map((s) => { const odd = /\.psm?1$/i.test(s.f) || plan.steps.some((x) => x.kind === 'script' && x.run[0] === 'powershell' && x.run[1] === s.f) ? powershellOdd(s.text, plan.reaches || []) : null; return odd && `${s.f} ${odd}` }).find(Boolean)
    if (shell) return again([shell])
    const far = scripts.map((s) => (SENDS.test(s.text) ? `${s.f} sends or changes something elsewhere. A button only makes things here.` : this.host.reach?.(`${/\.ps1$/i.test(s.f) ? 'powershell -File' : /\.py$/i.test(s.f) ? 'python' : 'node'} ${s.f}`, s.text, k.cwd))).find(Boolean)
    if (far) return again([far])
    const no = await this.host.allowed(m.chatId, m.agentId, { steps: plan.steps.map(stepLine), commands: scripts.map((s) => ({ command: s.f, text: s.text })), reaches: plan.reaches || [] }, m.abort.signal)
    if (no) {
      this.fail(id, no)
      return { text: `${no} No button was made. Answer only: Not kept.`, isError: true }
    }
    const work = this.workDir(id)
    const p = await prove({ dir, project: k.cwd, work, signal: m.abort.signal }, this.host.run).finally(() => fs.rmSync(work, { recursive: true, force: true }))
    if (!this.making.has(id)) return { text: 'The user stopped it. Answer only: Stopped.', isError: true }
    if (!p.ok) return again(p.wrong)
    Object.assign(k, { state: 'ready', plan: p.plan, name: p.plan.name, does: p.plan.does, seen: p.seen, prints: this.printsOf(id), last: Object.fromEntries(p.plan.asks.map((a) => [a.id, a.first])) })
    this.making.delete(id)
    if (k.replaces && this.all.has(k.replaces)) {
      k.runs = this.all.get(k.replaces)!.runs
      this.remove(k.replaces)
    }
    delete k.replaces
    this.save(k)
    return { text: 'It repeats the first result, so it is kept. The app shows the button to the user. Answer only: Kept.' }
  }

  private printsOf(id: string): Record<string, string> {
    return Object.fromEntries(filesUnder(this.dir(id)).map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(this.dir(id), f))).digest('hex')]))
  }

  private workDir(id: string): string {
    const work = path.join(this.root, id, `run-${uid('w')}`)
    fs.mkdirSync(work, { recursive: true })
    return work
  }

  // ───────────── running ─────────────

  /** What stands against this input before anything runs: said while the person still has the box open. */
  check(id: string, inputs: Record<string, string>): string | null {
    const k = this.all.get(id)
    if (!k?.plan) return blank().why
    if (!fs.existsSync(k.cwd)) return 'The project’s folder is not there.'
    return unlike(k.plan, k.cwd, inputs, k.seen)
  }

  async run(id: string, inputs: Record<string, string>, o: { bySchedule?: boolean; signal?: AbortSignal } = {}): Promise<ButtonAnswer> {
    const k = this.all.get(id)
    if (!k?.plan || k.state !== 'ready') return blank()
    if (this.running.has(id)) return { ok: false, why: `“${k.name}” is running already.` }
    if (o.bySchedule && !k.known) return { ok: false, why: `“${k.name}” has to be run once by you first.` }
    const now = this.printsOf(id)
    if (JSON.stringify(now) !== JSON.stringify(k.prints)) return { ok: false, why: 'The saved steps are not the ones you kept: a file was changed. Keep the job as a button again.' }
    const abort = new AbortController()
    o.signal?.addEventListener('abort', () => abort.abort())
    const t = Date.now()
    const run: ButtonRun = { id: uid('r'), at: t, ms: 0, inputs, state: 'done', ...(o.bySchedule ? { bySchedule: true } : {}) }
    const at = { id: run.id, step: 0, says: k.plan.steps[0].says, at: t, abort }
    this.running.set(id, at)
    k.known = true
    this.save(k)
    const work = this.workDir(id)
    try {
      const full = await this.host.room?.(k.cwd)
      const r = full ? { ok: false as const, why: full, usd: 0, notes: [], asked: 0, stopped: abort.signal.aborted }
        : await runButton({ plan: k.plan, dir: this.dir(id), project: k.cwd, inputs, work, seen: k.seen, signal: abort.signal }, { ...this.host.run, step: (n, says) => { Object.assign(at, { step: n, says }); this.host.changed(this.list()) } })
      if (r.usd) run.usd = r.usd
      if (r.notes.length) run.notes = r.notes
      if (r.ok) {
        run.results = putInPlace(k.cwd, r.out)
        k.last = inputs
      } else Object.assign(run, { state: abort.signal.aborted ? 'stopped' : 'handed', why: abort.signal.aborted ? 'Stopped.' : r.why })
    } catch (e) {
      Object.assign(run, { state: 'handed', why: `It could not be finished: ${(e as Error).message.split('\n')[0].slice(0, 200)}` })
    } finally {
      fs.rmSync(work, { recursive: true, force: true })
      run.ms = Date.now() - t
      this.running.delete(id)
      if (this.all.has(id)) {
        k.runs = [run, ...k.runs].slice(0, RUNS_KEPT)
        this.save(k)
      }
    }
    return { ok: true, run }
  }

  stop(id: string): void {
    this.running.get(id)?.abort.abort()
    if (this.making.has(id)) this.fail(id, 'Stopped.')
  }

  /** The team does this one, with the saved steps to go by. */
  handOver(id: string, runId: string): string | undefined {
    const k = this.all.get(id)
    const run = k?.runs.find((r) => r.id === runId)
    if (!k?.plan || !run) return undefined
    const said = k.plan.asks.map((a) => `- ${a.label}: ${run.inputs[a.id]}`).join('\n')
    return this.host.hand(this.card(k), `Please do “${k.name}” this time. ${k.does}\n\n${said}\n\nThe saved steps did not fit: ${run.why}\nThe result of the first time is ${k.plan.made.join(', ')}: make it in the same form. The steps are in ${this.dir(id)}, to read.`)
  }

  /** What the next run by the clock would take: the newest file that was not used yet, today's date, the rest as last time. Null: nothing new. */
  next(id: string, today: string): Record<string, string> | null {
    const k = this.all.get(id)
    if (!k?.plan) return null
    const out: Record<string, string> = {}
    let fresh = !k.plan.asks.some((a) => a.kind === 'file' || a.kind === 'folder')
    const used = new Set([...k.runs.filter((r) => r.state !== 'stopped').map((r) => r.inputs), Object.fromEntries(k.plan.asks.map((a) => [a.id, a.first]))].flatMap((i) => Object.values(i)).map((v) => path.resolve(k.cwd, v).toLowerCase()))
    for (const a of k.plan.asks) {
      const last = k.last[a.id] || a.first
      if (a.kind === 'date') out[a.id] = today
      else if (a.kind !== 'file' && a.kind !== 'folder') out[a.id] = last
      else {
        const n = newest(a, path.resolve(k.cwd, last), used)
        if (n) fresh = true
        out[a.id] = n || last
      }
    }
    return fresh ? out : null
  }

  /** The scripts, for whoever wants to read them. */
  steps(id: string): { name: string; text: string }[] {
    const k = this.all.get(id)
    if (!k) return []
    const runs = k.plan ? [{ name: 'What runs, in this order', text: k.plan.steps.map((s, i) => `${i + 1}. ${stepLine(s)}`).join('\n') }] : []
    return [...runs, ...filesUnder(this.dir(id)).filter((f) => f !== 'button.json').map((name) => ({ name, text: fs.readFileSync(path.join(this.dir(id), name), 'utf8') }))]
  }

  rename(id: string, name: string): void {
    const k = this.all.get(id)
    if (!k || !name.trim()) return
    k.name = name.trim().slice(0, 40)
    this.save(k)
  }

  remove(id: string): void {
    this.running.get(id)?.abort.abort()
    this.making.get(id)?.abort.abort()
    this.making.delete(id)
    if (!this.all.delete(id)) return
    fs.rmSync(path.join(this.root, id), { recursive: true, force: true })
    this.host.changed(this.list())
  }

  dispose(): void {
    for (const r of this.running.values()) r.abort.abort()
    for (const m of this.making.values()) m.abort.abort()
  }
}

function newest(a: ButtonAsk, last: string, used: Set<string>): string | undefined {
  const dir = path.dirname(last)
  if (!fs.existsSync(dir)) return undefined
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => (a.kind === 'folder' ? d.isDirectory() : d.isFile() && path.extname(d.name).toLowerCase() === path.extname(last).toLowerCase()) && !d.name.startsWith('.'))
    .map((d) => path.join(dir, d.name)).filter((p) => !used.has(p.toLowerCase()))
    .map((p) => ({ p, at: fs.statSync(p).mtimeMs })).sort((x, y) => y.at - x.at)[0]?.p
}
