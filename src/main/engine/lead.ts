import type { Job } from '@shared/job'
import { ANSWER, filesIn, shapeOf, shared, type Shape } from '@shared/shape'
import type { TaskProfile } from '@shared/taskfit'
import type { Account, Chat, Task } from '@shared/types'
import { kindOf, wordsOf } from '../learning'
import type { AgentSession } from '../session'
import type { Engine } from './index'
import type { LeadPart } from './part'

// Who does what: one agent until a second one pays. The shape comes from the request's own words (shared/shape.ts); what
// is held to here are the two things a lead gets wrong most: handing on work that is one piece, and two agents in the
// same files at once.

/** The person says themselves that more than one is to work on it. */
const HANDS = /\b(?:agents|sub-?agents|helpers|team ?mates?|the (?:whole )?team|everyone|everybody|all of you|in parallel|side by side|split (?:it|this|the work)|delegate|hand (?:it|this|parts?) (?:out|over|to)|tim(?:u|om)?|agente|agenata|das team|parallel)\b/i
/** Not only allowed, but asked for: several at once. Read together with the names of the team. */
const AT_ONCE = /\b(?:split (?:it|this|the work|them)(?: up)?|in parallel|side by side|at the same time as (?:you|each other)|(?:several|two|three|four|all) (?:of you |agents |of them )?(?:at once|at the same time)|parallel|gleichzeitig|istovremeno)\b/i
/** A sentence that only points at a file, or rules it out. */
const ONLY_LOOK = /\b(?:do(?:n['’]?t| not)|never|without|leave|see|read|look(?:ing)? (?:at|in)|like (?:in|the)|as in|from|uses|calls|imports|reference|example|pattern|belongs? to|owned by|is (?:for|with)|others?)\b|(?:^|[,;:-]\s*)(?:use|call|import)\b/i

/** What somebody else has: "Lead owns a.js", "Mira is changing b.js", "I do the menu in c.js". */
const THEIRS = /\b(?!(?:you|and|or|that|which|it|this)\b)[\p{L}\d]+ (?:owns|handles|edits|is (?:changing|editing|working|writing)|are (?:changing|editing|working|writing))\b|\bI(?: \([^)\n]*\))? (?:do|own|handle|am (?:changing|editing|working|writing))\b/iu
/** The brief draws the line itself: "touch only these files: …", "your files, the only ones you may change: …". */
const MINE = /\b(?:(?:touch|change|create|edit|write(?: to)?|modify|work (?:in|on)) (?:only|nothing (?:but|except))|only (?:touch|change|create|edit|write(?: to)?|modify|work (?:in|on))|(?:only|just) (?:these|the following|those|your) files?|your (?:own )?files?(?: are)?\b(?=[^.\n]{0,60}:)|you own|(?:only|sole) (?:ones?|files?) (?:that )?you (?:may|can|should) (?:touch|change|edit))\b/i

const linesOf = (text: string): string[] => text.split(/\n|(?<=[a-z)`'"*][.;!?])\s+/)

/** The files a brief draws a line around: “touch only these”. Empty where it draws none. */
export function drawn(text: string): string[] {
  const lines = linesOf(text)
  const mine = new Set<string>()
  for (const [i, line] of lines.entries()) {
    const at = MINE.exec(line)
    if (!at || (THEIRS.test(line) && line.search(THEIRS) < at.index)) continue
    for (const f of filesIn(line.slice(at.index))) mine.add(f)
    // The list stands below it.
    if (/:\s*$/.test(line)) for (const l of lines.slice(i + 1)) { if (!/^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l)) break; for (const f of filesIn(l)) mine.add(f) }
  }
  return [...mine]
}

/** The files a brief says are to be changed. */
export function owns(text: string): string[] {
  const mine = drawn(text)
  if (mine.length) return mine
  const out = new Set<string>()
  for (const line of linesOf(text)) if (!ONLY_LOOK.test(line) && !THEIRS.test(line)) for (const f of filesIn(line)) out.add(f)
  return [...out]
}

const cut = (s: string, n: number): string => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t }
/** What a request must not lose when it is shortened: its limits, which people often write last. */
const LIMIT = /(?:^|[^\p{L}])(?:do(?:n['’]?t| not)|never|without|only|must(?:n['’]?t)?|no more than|at most|leave|keep|until|nicht|kein\p{L}*|nie|nur|ohne|höchstens|nemoj\p{L}*|ne|samo|bez|nikad)(?=$|[^\p{L}])/iu
export function gist(text: string, n = 700): string {
  const t = text.replace(/\s+/g, ' ').trim()
  if (t.length <= n) return t
  const head = cut(t, Math.round(n * 0.6))
  let out = ''
  for (const s of t.slice(head.length - 1).split(/(?<=[.!?;])\s+/).slice(1)) if (LIMIT.test(s) && head.length + out.length + s.length + 3 <= n) out += ` ${s}`
  return out ? `${head} […]${out}` : cut(t, n)
}
const few = (files: string[], n = 6): string => files.length > n ? `${files.slice(0, n).join(', ')} and ${files.length - n} more` : files.join(', ')
/** “Yes, do it”, “weiter”, “nastavi”: goes on with what was asked before it. */
const GO_ON = /^\W*(?:(?:yes|yep|yeah|ok(?:ay)?|sure|fine|good|great|perfect|please|go|continue|carry on|proceed|start|do (?:it|that|so)|sounds good|ja|gut|genau|weiter|mach|los|passt|da|mo[zž]e[sš]?|nastavi|kreni|dobro|uredu|u redu|super|va|oui|si|s[ií]|dale)\b[\s,.!]*)+/i
/** Two briefs that say the same: this share of their words in common. */
const TWICE = 0.8

/** `mate`: who the lead was told to hand the whole of it to, to spare its own allowance. `again`: told once that somebody is at it. */
interface Asked { shape: Shape; text: string; hands: boolean; turned: boolean; mate?: string; again?: string }

export class Lead implements LeadPart {
  private now = new Map<string, Asked>()
  constructor(private engine: Engine) {}

  shapeNow(chatId: string): Shape | null { return this.now.get(chatId)?.shape ?? null }

  asked(chat: Chat, text: string, read: TaskProfile, room: number): Shape {
    const last = this.now.get(chat.id)
    const words = text.trim().split(/\s+/)
    if (last && words.length <= 10 && GO_ON.test(text) && text.replace(GO_ON, '').trim().split(/\s+/).length <= 5) return last.shape
    let shape = shapeOf(text, { room }, read)
    const mates = [...new Set(this.engine.jobOf(chat.id)?.rights.accounts || [])].map((id) => this.engine.host.account(id)?.name).filter((n): n is string => !!n && n.length > 2)
    const hands = HANDS.test(text) || mates.some((n) => new RegExp(`(?:^|\\W)@?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\W|$)`, 'i').test(text))
    // The person decides: what the app would have done stays unsaid.
    if (hands && shape.kind !== 'split' && room > 0 && AT_ONCE.test(text) && shape.why !== ANSWER) shape = { kind: 'split', atOnce: Math.min(room, Math.max(1, mates.length - 1)) + 1, parts: [], why: 'Several side by side, because you ask for it.' }
    // What the person says about who works is never overruled, nor learned from.
    const said = shape
    if (!hands && this.engine.host.tuned) shape = this.engine.host.tuned(chat, text, said)
    this.now.set(chat.id, { shape, text, hands, turned: false })
    const lead = this.engine.host.lead(chat)
    // Said only where it is more than the usual one.
    if (lead && (shape.kind !== 'alone' || shape !== said)) this.engine.host.notice({ chatId: chat.id, agentId: lead.id }, shape.why)
    return shape
  }

  give(chat: Chat, from: Account, work: { title: string; brief: string; to: string }, started = false): { no?: string; after?: string[] } {
    const kind = kindOf(work.title, work.brief)
    const asked = this.now.get(chat.id)
    const lead = this.engine.host.lead(chat)
    // The same work twice is done twice. Said once: the person, or the lead, may want two goes at it.
    if (!started && !asked?.hands && kind !== 'review') {
      const twin = this.twin(chat.id, work)
      if (twin && asked?.again !== twin.id) {
        if (asked) asked.again = twin.id
        else this.now.set(chat.id, { shape: shapeOf(''), text: '', hands: true, turned: true, again: twin.id })
        return { no: `Not handed out. ${this.engine.host.account(twin.to)?.name || 'Somebody'} is at work on the same: ${twin.id}, “${twin.title}”. If a second go at it is what you want, hand it out again and it goes through.` }
      }
    }
    if (asked && !started && lead?.id === from.id && asked.mate !== work.to && !asked.hands && !asked.turned && asked.shape.kind !== 'split' && !(asked.shape.kind === 'checked' && kind === 'review')) {
      // Once: the lead has seen the work and the app has only read the request. Asked for again, it goes through.
      asked.turned = true
      return {
        no: asked.shape.kind === 'checked'
          ? 'Not handed out. This reads as one piece of work with a check at the end: do the work yourself, then hand its review to somebody who did none of it. If you have found a large part with files of its own (some 400 lines or 4,000 words), hand it out again and it goes through.'
          : 'Not handed out. This reads as one piece of work: you have it done sooner than a brief, a start from nothing and a report take. If you have found a large part with files of its own (some 400 lines or 4,000 words), hand it out again and it goes through.',
      }
    }
    if (kind !== 'code') return {}
    const mine = owns(`${work.title}\n${work.brief}`)
    if (!mine.length) return {}
    const list = this.engine.host.tasks(chat.id)
    // A task that waits for this one's giver would wait for itself.
    const above = new Set<string>()
    for (let t = list.find((x) => x.status === 'running' && x.to === from.id); t && !above.has(t.id); t = list.find((x) => x.id === t!.parentTaskId)) above.add(t.id)
    const after = list.filter((t) => (t.status === 'running' || t.status === 'queued') && !above.has(t.id) && this.same(t, mine)).map((t) => t.id)
    return after.length ? { after } : {}
  }

  /** Two that change mostly the same files are one after the other: at the same time they would only clash. */
  private same(t: Task, mine: string[]): boolean {
    if ((t.kind || kindOf(t.title, t.brief)) !== 'code') return false
    const theirs = owns(`${t.title}\n${t.brief}`)
    return shared(mine, theirs).length * 2 >= Math.min(mine.length, theirs.length) && theirs.length > 0
  }

  private twin(chatId: string, work: { title: string; brief: string }): Task | undefined {
    const mine = new Set(wordsOf(work.title, work.brief))
    // A few words in common say nothing, and one word can be the whole difference: “into German”, “into French”.
    if (mine.size < 5) return undefined
    const name = wordsOf(work.title).join()
    return this.engine.host.tasks(chatId).find((t) => {
      if (t.status !== 'running' && t.status !== 'queued') return false
      if (wordsOf(t.title).join() !== name) return false
      const theirs = wordsOf(t.title, t.brief)
      const both = theirs.filter((w) => mine.has(w)).length
      return both / (mine.size + theirs.length - both) >= TWICE
    })
  }

  spared(chatId: string, mate: string): void {
    const asked = this.now.get(chatId)
    const lead = this.engine.host.chat(chatId)
    if (asked && lead) asked.mate = this.engine.host.rights(lead).accounts.find((id) => this.engine.host.account(id)?.name === mate)
  }

  knows(chatId: string, text: string, but?: string): string | undefined {
    const mine = owns(text)
    if (!mine.length) return undefined
    const list = this.engine.host.tasks(chatId)
    for (let i = list.length - 1; i >= 0; i--) {
      const t = list[i]
      if (t.id === but || !t.startedAt || t.status === 'cancelled') continue
      const files = this.engine.jobs.of(chatId)?.parts.find((p) => p.taskId === t.id)?.files
      if (shared(mine, files?.length ? files : owns(`${t.title}\n${t.brief}`)).length * 2 >= mine.length) return t.to
    }
    return undefined
  }

  /** The person adds something while others are at work: who has what, so that only the part it touches changes. */
  underway(chat: Chat): string {
    const open = this.engine.host.tasks(chat.id).filter((t) => t.status === 'running' || t.status === 'queued')
    if (!open.length) return ''
    const list = open.slice(0, 8).map((t) => {
      const files = owns(`${t.title}\n${t.brief}`)
      return `${t.id} “${cut(t.title, 60)}” with ${this.engine.host.account(t.to)?.name || 'a teammate'}${files.length ? ` (${few(files, 3)})` : ''}`
    })
    return `<note from="Ensemble">\nStill at work: ${list.join('; ')}${open.length > 8 ? `; and ${open.length - 8} more` : ''}. If what the person says now changes one of these, tell only that one with message, or call it off with cancel_task if it is not needed any more. The others go on as they are.\n</note>\n\n`
  }

  // ───────────── what a brief does not say ─────────────

  brief(task: Task, job: Job | null): string {
    const { host } = this.engine
    const chat = host.chat(task.chatId)
    if (!chat) return ''
    const asked = this.now.get(task.chatId)
    const list = host.tasks(task.chatId)
    const lines: string[] = []
    const plain = (s: string): string => s.replace(/\s+/g, ' ').toLowerCase()
    // Only from the lead: a helper's helper works for that helper. Not what the brief says already.
    if (asked?.text && host.lead(chat)?.id === task.from && !plain(task.brief).includes(plain(asked.text).slice(0, 120))) {
      lines.push(`The person's own words: “${gist(asked.text)}” Your part of it is the brief above; their limits hold for you too.`)
    }
    const mine = owns(`${task.title}\n${task.brief}`)
    const code = (task.kind || kindOf(task.title, task.brief)) === 'code'
    if (code) {
      const inside = (job?.parts || []).filter((p) => p.state === 'joined' && p.files?.length)
      if (inside.length && task.worktree?.base === job?.result?.branch) lines.push(`Finished and already in what you start from: ${inside.slice(-5).map((p) => `“${list.find((t) => t.id === p.taskId)?.title || p.taskId}” (${few(p.files!)})`).join('; ')}.`)
      const now = list.filter((t) => t.id !== task.id && t.status === 'running' && t.to !== task.to && (t.kind || kindOf(t.title, t.brief)) === 'code')
        .map((t) => ({ t, files: owns(`${t.title}\n${t.brief}`) })).filter((x) => x.files.length)
      if (now.length) lines.push(`At work at the same time, leave these to them: ${now.slice(0, 5).map(({ t, files }) => `“${t.title}” has ${few(files)}`).join('; ')}.`)
      const tried = mine.length ? list.filter((t) => t.id !== task.id && t.status === 'failed' && t.result && shared(mine, owns(`${t.title}\n${t.brief}`)).length) : []
      for (const t of tried.slice(-2)) lines.push(`Tried before and not finished: “${t.title}”. ${cut(t.result!, 300)}`)
      const proofs = job && task.worktree ? this.engine.join?.proofs(job) ?? [] : []
      if (proofs.length) lines.push(`What counts here, run by the app on your part together with the others: ${proofs.map((c) => `\`${c}\``).join(', ')}.`)
    }
    return lines.length ? `\n\nNote from the app, what it knows of this:\n${lines.map((l) => `- ${l}`).join('\n')}` : ''
  }

  // ───────────── nobody waits behind somebody busy ─────────────

  /** Tasks that could begin and whose owner is in the middle of something else: whoever is free first takes them. */
  private held = new Map<string, { chatId: string; taskId: string }>()

  holdTask(task: Task, _job: Job | null, note?: string): boolean {
    const { host } = this.engine
    const key = `${task.chatId}:${task.id}`
    this.held.delete(key)
    const chat = host.chat(task.chatId)
    // Begun already, or meant for one agent alone: it waits for that one as ever.
    if (!chat || note || task.startedAt || task.worktree || task.handoff || task.parallel || host.lead(chat)?.id === task.to) return false
    // Two handed out in one breath: the first of them is not at work yet, and is before this one all the same.
    const list = host.tasks(task.chatId)
    const before = list.slice(0, list.indexOf(task)).some((t) => t.to === task.to && t.status === 'queued' && !t.waitingOn?.length && !t.parkedUntil && !this.held.has(`${t.chatId}:${t.id}`))
    if (!before && !host.busy({ chatId: task.chatId, agentId: task.to })) return false
    if (this.knows(task.chatId, `${task.title}\n${task.brief}`, task.id) === task.to) return false
    const room = this.engine.agents(chat, Infinity) > host.atWork()
    const next = room ? host.free(chat, task) : undefined
    if (next && host.moveTo(task, next)) return false
    this.held.set(key, { chatId: task.chatId, taskId: task.id })
    return true
  }

  /** Somebody may be free now. */
  private look(chatId: string): void {
    const mine = [...this.held.values()].filter((h) => h.chatId === chatId)
    if (!mine.length) return
    // After what is under way here is through.
    setImmediate(() => { for (const h of mine) if (this.held.delete(`${h.chatId}:${h.taskId}`)) this.engine.host.begin(h.chatId, h.taskId) })
  }

  task(task: Task): void {
    if (task.status !== 'queued') this.held.delete(`${task.chatId}:${task.id}`)
    if (task.status === 'done' || task.status === 'failed' || task.status === 'cancelled') this.look(task.chatId)
  }
  turnEnd(session: AgentSession): boolean {
    this.look(session.chat.id)
    return false
  }
  private drop(chatId: string): void { for (const [key, h] of this.held) if (h.chatId === chatId) this.held.delete(key) }
  stopped(job: Job): void { this.drop(job.chatId) }

  forget(chatId: string): void { this.now.delete(chatId); this.drop(chatId) }
  dispose(): void { this.held.clear() }
}
