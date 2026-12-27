import { endless } from '@shared/own-work'
import { SHOWN_AFTER_MS, type Running, type RunningApi, type RunningEvent } from '@shared/running'
import { SHELL_TOOLS } from '@shared/trace'
import type { JobReply, RunView } from '@shared/job'
import type { RuntimeEvent } from './providers/types'
import type { OwnWork } from './own-work'
import type { AgentSession } from './session'

// One list of everything that runs for a chat, whoever started it and wherever it runs, and the two things a person can
// do about each: let its agent go on without it, or stop it. It keeps nothing of its own but which steps are under way.

const HELPERS = new Set(['Agent', 'Task'])
/** Changes that come together are told once. */
const TOGETHER_MS = 60

interface Step { id: string; session: AgentSession; helper: boolean; command?: string; said?: string; since: number }

export interface RunningHost {
  sessions(chatId: string): AgentSession[]
  /** The app's own commands of a chat that are not over (engine/runs.ts), and whether a call is held up by one. */
  runs(chatId: string): { run: RunView; held: boolean; why?: string; usual?: Running['usual'] }[]
  passRun(id: string): boolean
  stopRun(id: string): JobReply<unknown>
  own: OwnWork
  emit(ev: RunningEvent): void
}

const no = (why: string): JobReply => ({ ok: false, why })
const OVER = 'It is over already.'
const done: JobReply = { ok: true, value: undefined }
const line = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 200)

export class RunningNow {
  private readonly steps = new Map<string, Step>()
  /** When each step began, for a while after it: one that is left running goes on in the list with the same clock. */
  private readonly began = new Map<string, number>()
  private readonly timers = new Map<string, { at: number; timer: NodeJS.Timeout }>()
  /** What the window was last told, so that nothing is sent twice. */
  private readonly told = new Map<string, string>()
  private closed = false

  constructor(private readonly host: RunningHost) {}

  /** Everything an agent's program reports. Almost all of it is none of this one's business. */
  step(session: AgentSession, ev: RuntimeEvent): void {
    switch (ev.type) {
      case 'tool-start':
        // Its agent went on: what it waited for a moment ago holds nobody up any more.
        if (this.told.has(session.chat.id)) this.changed(session.chat.id)
        if (ev.parentId || !(HELPERS.has(ev.name) || (SHELL_TOOLS.has(ev.name) && ev.name !== 'BashOutput'))) return
        this.steps.set(ev.id, { id: ev.id, session, helper: HELPERS.has(ev.name), since: Date.now(), ...wordsOf(ev.input) })
        this.began.set(ev.id, Date.now())
        if (this.began.size > 200) this.began.delete(this.began.keys().next().value!)
        return this.changed(session.chat.id, SHOWN_AFTER_MS + 20)
      case 'tool-input': {
        const s = this.steps.get(ev.id)
        if (s) Object.assign(s, wordsOf(ev.input))
        return
      }
      case 'tool-end':
        if (this.steps.delete(ev.id) || this.told.has(session.chat.id)) this.changed(session.chat.id)
        return
      case 'turn-end':
      case 'exit':
        for (const [id, s] of this.steps) if (s.session.key === session.key) this.steps.delete(id)
        return this.changed(session.chat.id)
      case 'background':
        // What was just left running shows only after its ten seconds as well.
        this.changed(session.chat.id)
        return this.changed(session.chat.id, SHOWN_AFTER_MS + 20)
    }
  }

  list(chatId: string, now = Date.now()): Running[] {
    const out: Running[] = []
    const sessions = this.host.sessions(chatId)
    const resting = (s: AgentSession | undefined): boolean => !!s && !s.busy && !!s.state.waitsFor?.length
    for (const { run, held, why, usual } of this.host.runs(chatId)) {
      const s = sessions.find((x) => x.account.id === run.by)
      const waited = held || (!!run.by && resting(s) && !endless(run.command))
      out.push({
        id: `run:${run.id}`, chatId, by: run.by, kind: 'command', what: run.what, command: run.command, since: run.startedAt ?? run.queuedAt,
        ...(usual ? { usual } : {}), state: run.state === 'queued' ? 'queued' : 'running', ...(run.state === 'queued' && why ? { why } : {}), waited, canPass: waited && !!run.by, canStop: true,
      })
    }
    for (const s of this.steps.values()) {
      if (s.session.chat.id !== chatId) continue
      const own = !!s.session.program?.setAside
      out.push({ id: `step:${s.id}`, chatId, by: s.session.account.id, kind: s.helper ? 'helper' : 'command', ...this.words(s), since: this.sinceOf(s), ...this.usual(s.session, s.id), state: 'running', waited: true, canPass: own, canStop: own })
    }
    for (const s of sessions) {
      for (const j of s.jobs) {
        const waited = this.host.own.waitsOn(s.key, j.id)
        const usual = j.by ? this.usual(s, j.by) : {}
        out.push({ id: `own:${j.id}`, chatId, by: s.account.id, kind: j.helper ? 'helper' : 'command', what: j.what, since: this.jobSince(j), ...usual, state: 'running', waited, canPass: waited, canStop: !!s.program?.endJob })
      }
    }
    return out.filter((r) => r.state === 'queued' || now - r.since >= SHOWN_AFTER_MS).sort((a, b) => a.since - b.since)
  }

  private jobSince(j: { by?: string; since: number }): number {
    return Math.min(j.since, (j.by && this.began.get(j.by)) || j.since)
  }

  /** Something about a chat's list may be different, now or in `ms`. */
  changed(chatId: string, ms = TOGETHER_MS): void {
    if (this.closed) return
    const at = Date.now() + ms
    const before = this.timers.get(chatId)
    // The nearer moment wins; each look finds the next one by itself.
    if (before && before.at <= at) return
    if (before) clearTimeout(before.timer)
    const timer = setTimeout(() => {
      // A list on the screen must never take the app with it.
      try {
        this.tell(chatId)
      } catch (e) {
        console.error('[running]', (e as Error).message)
      }
    }, ms)
    timer.unref()
    this.timers.set(chatId, { at, timer })
  }

  private tell(chatId: string): void {
    this.timers.delete(chatId)
    const now = Date.now()
    const list = this.list(chatId, now)
    const said = JSON.stringify(list)
    if (said !== (this.told.get(chatId) ?? '[]')) {
      if (list.length) this.told.set(chatId, said)
      else this.told.delete(chatId)
      this.host.emit({ type: 'running', chatId, list })
    }
    const young = [...[...this.steps.values()].filter((s) => s.session.chat.id === chatId).map((s) => this.sinceOf(s)), ...this.host.sessions(chatId).flatMap((s) => s.jobs.map((j) => this.jobSince(j))), ...this.host.runs(chatId).map((r) => r.run.startedAt ?? 0)].filter((t) => now - t < SHOWN_AFTER_MS)
    if (young.length) this.changed(chatId, Math.min(...young) + SHOWN_AFTER_MS - now + 20)
  }

  readonly api: RunningApi = {
    runningOf: async (chatId) => this.list(String(chatId)),
    runningPass: async (chatId, id) => this.press(String(chatId), String(id), (r, key) => this.pass(r, key)),
    runningStop: async (chatId, id) => this.press(String(chatId), String(id), (r, key) => this.stop(r, key)),
  }

  private async press(chatId: string, id: string, what: (r: Running, key: string) => Promise<JobReply>): Promise<JobReply> {
    const r = this.list(chatId).find((x) => x.id === id)
    if (!r) return no(OVER)
    try {
      return await what(r, id.slice(id.indexOf(':') + 1))
    } catch (e) {
      console.error('[running]', (e as Error).message)
      return no('That did not work. It still runs.')
    } finally {
      this.changed(chatId)
    }
  }

  private sessionOf(r: Running): AgentSession | undefined {
    return this.host.sessions(r.chatId).find((s) => s.account.id === r.by)
  }

  private async pass(r: Running, key: string): Promise<JobReply> {
    if (!r.canPass) return no(r.waited ? 'This agent’s program cannot go on before its command ends.' : 'Nobody waits for it.')
    if (r.id.startsWith('run:')) return this.host.passRun(key) ? done : no(OVER)
    const s = this.sessionOf(r)
    if (r.id.startsWith('own:')) return s && this.host.own.pass(s, key) ? done : no(OVER)
    return (await s?.program?.setAside?.(key)) ? done : no(OVER)
  }

  private async stop(r: Running, key: string): Promise<JobReply> {
    if (!r.canStop) return no('This one ends only with its agent’s reply. Stop the agent to end it.')
    if (r.id.startsWith('run:')) {
      const x = this.host.stopRun(key)
      return x.ok ? done : no(x.why)
    }
    const s = this.sessionOf(r)
    this.host.own.byPerson(key)
    return (await s?.program?.endJob?.(key)) ? done : no(OVER)
  }

  private words(s: Step): Pick<Running, 'what' | 'command'> {
    if (s.helper) return { what: s.said || 'A helper' }
    return s.said ? { what: s.said, ...(s.command ? { command: s.command } : {}) } : { what: s.command || 'A command' }
  }
  /** A command that waited for an OK runs since that was given. */
  private sinceOf(s: Step): number {
    return this.rowOf(s.session, s.id)?.usual?.from ?? s.since
  }
  private rowOf(session: AgentSession, id: string): { usual?: { mid: number; hi: number; atLeast?: boolean; from: number } } | undefined {
    const it = session.items.findLast((i) => i.id === id)
    return it?.kind === 'tool' ? it : undefined
  }
  private usual(session: AgentSession, id: string): Pick<Running, 'usual'> {
    const u = this.rowOf(session, id)?.usual
    return u ? { usual: { mid: u.mid, hi: u.hi, ...(u.atLeast ? { atLeast: true } : {}) } } : {}
  }

  dispose(): void {
    this.closed = true
    for (const t of this.timers.values()) clearTimeout(t.timer)
    this.timers.clear()
  }
}

function wordsOf(input: unknown): Pick<Step, 'command' | 'said'> {
  const i = (input && typeof input === 'object' ? input : {}) as { command?: unknown; description?: unknown }
  return { ...(typeof i.command === 'string' ? { command: line(i.command) } : {}), ...(typeof i.description === 'string' && i.description.trim() ? { said: line(i.description) } : {}) }
}
