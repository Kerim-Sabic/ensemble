// Questions on the side (src/shared/side.ts): one thread per chat, answered by a copy of the lead's conversation that
// may only read. It has a program of its own and no agent session: nothing here is work under way, wakes anyone,
// or writes a row in the chat. One question is answered at a time; more wait behind it.
//
// The copy is made for each question, so it always knows what the lead knows by then, and thrown away with the
// answer. It is made while the person types (prepare), because starting the program is most of the wait.
import fs from 'node:fs'
import path from 'node:path'
import { openTurn, SIDE_CHARS, SIDE_KEPT, sideMessage, type SideEvent, type SideFacts, type SideTurn } from '@shared/side'
import { toolLine } from '@shared/tools'
import type { Account, Chat } from '@shared/types'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from './providers/types'
import { readJson, uid, writeJson } from './util'

type TurnEnd = Extract<RuntimeEvent, { type: 'turn-end' }>

/** The team tools a copy may use. Everything else is there by name, so the conversation it carries on fits, and says no. */
export const SIDE_TOOLS: ReadonlySet<string> = new Set([
  'roster', 'board_read', 'task_status', 'watch_list', 'memory_search', 'chat_history_search', 'skill_list', 'skill_read', 'vault_context', 'vault_search', 'vault_read', 'find_code',
])
export const SIDE_NO = 'Not done: this is a question on the side, where nothing is changed, run or handed out. Answer the question.'

export interface SideHost {
  dataDir(): string
  chat(id: string): Chat | undefined
  lead(chat: Chat): Account | null
  /** Why this account cannot answer now, in words for the person; null when it can. */
  blocked(chat: Chat, lead: Account): string | null
  /** What a copy would be made of, or null when there is nothing to copy (or the provider has no way to). */
  copyOf(chat: Chat, lead: Account): string | null
  /** A program for one answer, reading only. `copy`: it carries on a copy of the lead's conversation. */
  runtime(chat: Chat, lead: Account, host: RuntimeHost, copy: boolean): AgentRuntime
  /** That program is gone. */
  closed(chat: Chat): void
  facts(chat: Chat, lead: Account): SideFacts
  record(chat: Chat, question: string): string
  /** `from`: when the program that answered had started. */
  used(chat: Chat, lead: Account, end: TurnEnd, model: string | undefined, copy: boolean, from: number): void
  /** The answer was refused for its sign-in. Whether the account has another one by now. */
  changedSignIn?(lead: Account, end: TurnEnd, from: number): Promise<boolean>
  allowance(lead: Account, usage: Extract<RuntimeEvent, { type: 'usage' }>['usage']): void
  emit(ev: SideEvent): void
}

/** A program that is up. What it says goes to the question it answers; before that there is none. */
interface Program {
  runtime: AgentRuntime
  /** What it was made from: another lead or conversation by now, and it is not used. */
  key: string
  copy: boolean
  at: number
  run: Run | null
  timer?: ReturnType<typeof setTimeout>
  dead?: boolean
}

interface Run {
  chat: Chat
  lead: Account
  turn: SideTurn
  program: Program
  from: number
  /** Words not shown yet. */
  held: string
  flush?: ReturnType<typeof setTimeout>
  /** What was said before a step, in case nothing comes after it. */
  before: string
  block: string | null
  quiet?: ReturnType<typeof setTimeout>
  model?: string
  step: string
}

export class Side {
  /** A copy made while the person typed is used for this long, then made again: the work has moved on. */
  static warmMs = 45_000
  /** Not a sound for this long, and the answer is given up. */
  static quietMs = 150_000
  static paceMs = 50

  private threads = new Map<string, SideTurn[]>()
  private runs = new Map<string, Run>()
  /** Questions asked once more because the account changed its sign-in. */
  private retried = new WeakSet<SideTurn>()
  private warm = new Map<string, Program>()
  private closed = false
  /** Chats being deleted: they are still there for a moment. */
  private gone = new Set<string>()

  constructor(private host: SideHost) {}

  private chatOf(id: string): Chat | undefined {
    return this.gone.has(id) ? undefined : this.host.chat(id)
  }

  /** Beside the chats, not among them: nothing that reads a chat's rows ever meets this. */
  private file(chatId: string): string {
    return path.join(this.host.dataDir(), 'side', chatId.replace(/[^\w-]/g, '_'), 'thread.json')
  }

  thread(chatId: string): SideTurn[] {
    let list = this.threads.get(chatId)
    if (!list) {
      const raw = readJson<unknown>(this.file(chatId), [])
      list = (Array.isArray(raw) ? (raw as SideTurn[]) : []).filter((t) => t && typeof t.id === 'string' && typeof t.question === 'string')
      // Ensemble went before the answer came: it is not coming any more.
      for (const t of list) if (openTurn(t)) Object.assign(t, { status: 'failed', doing: undefined, error: 'Ensemble closed before the answer came.' } satisfies Partial<SideTurn>)
      this.threads.set(chatId, list)
    }
    return list
  }

  private save(chatId: string): void {
    const list = this.threads.get(chatId)
    if (!list || !this.chatOf(chatId)) return
    writeJson(this.file(chatId), list)
  }

  private told(chatId: string, turn: SideTurn): void {
    this.host.emit({ type: 'side', chatId, turn: { ...turn } })
  }

  // ---- The program ----

  private keyOf(chat: Chat, lead: Account): { key: string; copy: boolean } {
    const from = this.host.copyOf(chat, lead)
    // One made before the person chose another model, effort or pace is not the one that answers.
    return { key: [lead.id, from || '', lead.model || '', lead.effort || '', chat.pace || ''].join('|'), copy: !!from }
  }

  private start(chat: Chat, lead: Account, copy: boolean, key: string): Program {
    const program = { key, copy, at: Date.now(), run: null } as unknown as Program
    program.runtime = this.host.runtime(chat, lead, {
      emit: (ev) => this.heard(program, ev),
      // Nobody is asked anything for an answer that may only read.
      askPermission: async () => ({ decision: 'deny', note: SIDE_NO, auto: true }),
      askQuestion: async () => null,
      reviewCheckpoints: () => false,
    }, copy)
    return program
  }

  private end(chat: Chat, program: Program): void {
    clearTimeout(program.timer)
    program.dead = true
    program.run = null
    program.runtime.dispose()
    this.host.closed(chat)
  }

  /** The person is about to ask: the copy is made now, so the answer starts sooner. Calls no model. */
  prepare(chatId: string): void {
    const chat = this.chatOf(chatId)
    const lead = chat && this.host.lead(chat)
    if (this.closed || !chat || !lead || this.runs.has(chatId) || this.host.blocked(chat, lead)) return
    const { key, copy } = this.keyOf(chat, lead)
    const kept = this.warm.get(chatId)
    if (kept && !kept.dead && kept.key === key && Date.now() - kept.at < Side.warmMs / 2) return
    this.cool(chatId)
    try {
      const program = this.start(chat, lead, copy, key)
      program.timer = setTimeout(() => this.cool(chatId, program), Side.warmMs)
      program.timer.unref?.()
      this.warm.set(chatId, program)
      program.runtime.prepare?.()
    } catch {
      /* it is tried again, and told, with the question itself */
    }
  }

  private cool(chatId: string, only?: Program): void {
    const program = this.warm.get(chatId)
    if (!program || (only && only !== program)) return
    this.warm.delete(chatId)
    const chat = this.chatOf(chatId)
    if (chat) this.end(chat, program)
    else program.runtime.dispose()
  }

  // ---- Asking ----

  ask(chatId: string, question: string): SideTurn {
    const text = question.trim().slice(0, SIDE_CHARS)
    const chat = this.chatOf(chatId)
    if (!chat) throw new Error('That chat is not there any more.')
    if (!text) throw new Error('Type a question first.')
    const lead = this.host.lead(chat)
    const turn: SideTurn = { id: uid('q'), ts: Date.now(), question: text, answer: '', status: 'waiting', by: lead?.id || '' }
    const list = this.thread(chatId)
    list.push(turn)
    if (list.length > SIDE_KEPT) list.splice(0, list.length - SIDE_KEPT)
    this.save(chatId)
    this.told(chatId, turn)
    this.next(chatId)
    return { ...turn }
  }

  private next(chatId: string): void {
    const chat = this.chatOf(chatId)
    if (this.closed || !chat || this.runs.has(chatId)) return
    const turn = this.thread(chatId).find((t) => t.status === 'waiting')
    if (turn) this.begin(chat, turn, true)
  }

  private begin(chat: Chat, turn: SideTurn, mayCopy: boolean): void {
    const lead = this.host.lead(chat)
    const why = lead ? this.host.blocked(chat, lead) : 'Nobody in the team can answer. Add an account first.'
    if (!lead || why) return this.fail(chat, turn, why || '')
    let program: Program
    try {
      const { key, copy } = this.keyOf(chat, lead)
      const warm = this.warm.get(chat.id)
      if (warm && mayCopy && !warm.dead && warm.key === key && Date.now() - warm.at < Side.warmMs) {
        this.warm.delete(chat.id)
        clearTimeout(warm.timer)
        program = warm
      } else {
        this.cool(chat.id)
        program = this.start(chat, lead, copy && mayCopy, key)
      }
    } catch (e) {
      return this.fail(chat, turn, (e as Error).message)
    }
    const run: Run = { chat, lead, turn, program, from: turn.ts, held: '', before: '', block: null, step: '' }
    program.run = run
    this.runs.set(chat.id, run)
    Object.assign(turn, { status: 'answering', by: lead.id, how: program.copy ? 'copy' : 'record', doing: undefined, answer: '' } satisfies Partial<SideTurn>)
    this.told(chat.id, turn)
    this.listen(run)
    const earlier = this.thread(chat.id).filter((t) => t.status === 'done' && t.answer && t.ts <= turn.ts && t !== turn).slice(-6)
    program.runtime.send({
      text: sideMessage({ lead: lead.name, question: turn.question, facts: this.host.facts(chat, lead), earlier, record: program.copy ? undefined : this.host.record(chat, turn.question) }),
      origin: { kind: 'human' },
    })
  }

  private listen(run: Run): void {
    clearTimeout(run.quiet)
    run.quiet = setTimeout(() => this.finish(run, { status: 'failed', error: 'No answer came. Ask again in a moment.' }), Side.quietMs)
    run.quiet.unref?.()
  }

  /** What the program says. */
  private heard(program: Program, ev: RuntimeEvent): void {
    const run = program.run
    if (!run) {
      if (ev.type === 'exit') program.dead = true
      return
    }
    const { turn, chat } = run
    this.listen(run)
    switch (ev.type) {
      case 'session':
        run.model = ev.model || run.model
        return
      case 'usage':
        return this.host.allowance(run.lead, ev.usage)
      case 'thinking-start':
        return this.doing(run, 'Thinking')
      case 'tool-start':
      case 'tool-input': {
        // Words before a step are about the step, not the answer.
        if (turn.answer || run.held) {
          run.before = turn.answer + run.held
          this.quieten(run)
          turn.answer = ''
          turn.doing = undefined
        }
        if (ev.type === 'tool-start') run.step = ev.name
        return this.doing(run, toolLine(run.step, ev.input, true))
      }
      case 'text-start':
        run.block = ev.id
        if (turn.answer || run.held) this.say(run, '\n\n')
        return
      case 'text-delta':
        if (run.block !== ev.id) return
        return this.say(run, ev.text)
      case 'text-end': {
        // A provider that gives an answer whole, or words that were missed on the way.
        const all = turn.answer + run.held
        if (ev.text && !all.endsWith(ev.text.slice(-200))) this.say(run, (all && !all.endsWith('\n\n') ? '\n\n' : '') + ev.text)
        run.block = null
        return
      }
      case 'turn-end': {
        this.host.used(chat, run.lead, ev, run.model, program.copy, program.at)
        this.pour(run)
        if (ev.status === 'done') {
          const answer = (turn.answer.trim() || ev.resultText.trim() || run.before.trim())
          return this.finish(run, answer ? { status: 'done', answer } : { status: 'failed', error: 'The answer came back empty. Ask again.' })
        }
        if (ev.status === 'interrupted') return this.finish(run, { status: 'stopped' })
        const other = !ev.reason || ev.reason === 'other'
        // The copy could not be made or carried on: the app's own record of the chat does instead.
        if (program.copy && other && !turn.answer) return this.again(run)
        if (ev.reason === 'auth' && !turn.answer && !this.retried.has(turn) && this.host.changedSignIn) {
          this.retried.add(turn)
          void this.host.changedSignIn(run.lead, ev, program.at).catch(() => false).then((changed) => {
            if (this.runs.get(chat.id) !== run) return
            if (changed) this.again(run, program.copy)
            else this.finish(run, { status: 'failed', error: `${run.lead.name} needs to sign in again.` })
          })
          return
        }
        return this.finish(run, { status: 'failed', error: ev.reason === 'limit' ? `${run.lead.name} has used up its allowance, so it cannot answer now.` : ev.reason === 'auth' ? `${run.lead.name} needs to sign in again.` : ev.error || 'Something went wrong. Ask again.' })
      }
      case 'exit':
        if (program.copy && !turn.answer) return this.again(run)
        return this.finish(run, { status: 'failed', error: ev.error || 'The program stopped before the answer came.' })
    }
  }

  private doing(run: Run, words: string): void {
    if (run.turn.doing === words || run.turn.answer) return
    run.turn.doing = words
    this.told(run.chat.id, run.turn)
  }

  private say(run: Run, text: string): void {
    if (!text) return
    const { turn } = run
    if (turn.firstMs === undefined && text.trim()) {
      turn.firstMs = Date.now() - run.from
      turn.doing = undefined
      this.told(run.chat.id, turn)
      run.held += text
      return this.pour(run)
    }
    run.held += text
    run.flush ??= setTimeout(() => this.pour(run), Side.paceMs)
  }

  private pour(run: Run): void {
    clearTimeout(run.flush)
    run.flush = undefined
    const text = run.held
    run.held = ''
    if (!text || run.program.run !== run) return
    const at = run.turn.answer.length
    run.turn.answer += text
    this.host.emit({ type: 'side-text', chatId: run.chat.id, id: run.turn.id, at, text })
  }

  private quieten(run: Run): void {
    clearTimeout(run.flush)
    run.flush = undefined
    run.held = ''
  }

  private close(run: Run): void {
    clearTimeout(run.quiet)
    this.quieten(run)
    this.runs.delete(run.chat.id)
    this.end(run.chat, run.program)
  }

  private again(run: Run, copy = false): void {
    this.close(run)
    if (!this.closed && this.chatOf(run.chat.id)) this.begin(run.chat, run.turn, copy)
  }

  private finish(run: Run, patch: Partial<SideTurn>): void {
    if (this.runs.get(run.chat.id) !== run) return
    this.pour(run)
    this.close(run)
    Object.assign(run.turn, { doing: undefined, ms: Date.now() - run.from, model: run.model }, patch)
    this.save(run.chat.id)
    this.told(run.chat.id, run.turn)
    this.next(run.chat.id)
  }

  private fail(chat: Chat, turn: SideTurn, error: string): void {
    Object.assign(turn, { status: 'failed', doing: undefined, error })
    this.save(chat.id)
    this.told(chat.id, turn)
    // The next one would fail the same way at this moment, but each gets its own answer.
    setImmediate(() => this.next(chat.id))
  }

  // ---- What the person does with it ----

  /** Stops the answer being written, or takes back a question that waits. The work is not touched. */
  stop(chatId: string, id?: string): void {
    const run = this.runs.get(chatId)
    for (const t of this.thread(chatId)) {
      if (t.status !== 'waiting' || (id && t.id !== id)) continue
      t.status = 'stopped'
      this.told(chatId, t)
    }
    if (run && (!id || run.turn.id === id)) {
      void run.program.runtime.interrupt().catch(() => undefined)
      this.finish(run, { status: 'stopped' })
    } else this.save(chatId)
  }

  /** The answer went into the work. */
  passedOn(chatId: string, id: string): void {
    const t = this.thread(chatId).find((x) => x.id === id)
    if (!t || t.told) return
    t.told = true
    this.save(chatId)
    this.told(chatId, t)
  }

  clear(chatId: string): void {
    this.drop(chatId)
    this.host.emit({ type: 'side-cleared', chatId })
  }

  /** The chat is being deleted. */
  forget(chatId: string): void {
    this.drop(chatId)
    this.gone.add(chatId)
  }

  private drop(chatId: string): void {
    this.threads.set(chatId, [])
    const run = this.runs.get(chatId)
    if (run) {
      void run.program.runtime.interrupt().catch(() => undefined)
      this.close(run)
    }
    this.cool(chatId)
    this.threads.delete(chatId)
    fs.rmSync(path.dirname(this.file(chatId)), { recursive: true, force: true })
  }

  dispose(): void {
    this.closed = true
    for (const id of [...this.warm.keys()]) this.cool(id)
    for (const run of [...this.runs.values()]) {
      this.pour(run)
      this.close(run)
      Object.assign(run.turn, { status: 'stopped', doing: undefined, error: 'Ensemble closed before the answer was finished.' } satisfies Partial<SideTurn>)
      this.save(run.chat.id)
    }
  }
}
