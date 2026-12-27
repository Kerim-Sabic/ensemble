// Keeps `chat.standing` true (src/shared/standing.ts): looked at again shortly after anything happened in the chat, and
// told to the window and the phone only when the words change. Nothing runs while nothing happens.
import { jobWords } from '@shared/own-work'
import { planFrom } from '@shared/plan'
import { farOf, waitWords, type Standing, type WaitFacts } from '@shared/standing'
import type { AgentState, Chat, HubEvent, Item, Task } from '@shared/types'
import type { Waits } from '@shared/job'

export interface StandingHost {
  chat(id: string): Chat | undefined
  /** Everyone open in the chat: how they stand, and their rows. */
  agents(id: string): { id: string; name: string; state: AgentState; items: Item[] }[]
  tasks(id: string): Task[]
  leadId(chat: Chat): string | undefined
  /** What the chat's job waits for, by the engine's own word. */
  job(id: string): Waits | undefined
  /** Someone holds words or work until an allowance is back. */
  held(id: string): { who: string; until?: number } | null
  changed(chat: Chat): void
}

const SOON_MS = 250
/** Rows looked at, from the end. */
const ROWS = 800

/** From the person's last request on: a plan made for the one before is history. */
function sinceAsked(items: Item[]): { rows: Item[]; at: number } {
  const from = Math.max(0, items.length - ROWS)
  for (let i = items.length - 1; i >= from; i--) {
    const it = items[i]
    if (it.kind === 'user' && !it.steered && !it.queued && !it.withdrawn) return { rows: items.slice(i), at: it.ts }
  }
  return { rows: items.slice(from), at: 0 }
}

export class Standings {
  private timers = new Map<string, NodeJS.Timeout>()
  constructor(private readonly host: StandingHost) {}

  /** Something was told to the window. */
  heard(ev: HubEvent): void {
    const id = ev.type === 'agent' ? ev.state.chatId : ev.type === 'task' ? ev.task.chatId : ev.type === 'item' || ev.type === 'item-patch' || ev.type === 'job' ? ev.chatId : null
    if (id) this.soon(id)
  }

  private soon(id: string): void {
    if (this.timers.has(id)) return
    const t = setTimeout(() => {
      this.timers.delete(id)
      this.look(id)
    }, SOON_MS)
    t.unref?.()
    this.timers.set(id, t)
  }

  look(id: string): void {
    const chat = this.host.chat(id)
    if (!chat) return
    const now = this.of(chat)
    if (JSON.stringify(now) === JSON.stringify(chat.standing)) return
    if (now) chat.standing = now
    else delete chat.standing
    this.host.changed(chat)
  }

  of(chat: Chat): Standing | undefined {
    const agents = this.host.agents(chat.id)
    const tasks = this.host.tasks(chat.id)
    const open = tasks.filter((t) => t.status === 'running' || t.status === 'queued')
    const busy = agents.filter((a) => a.state.phase !== 'idle' && a.state.phase !== 'error')
    const wait = this.wait(chat, agents, open)
    if (!busy.length && !open.length && !wait) return undefined
    const lead = agents.find((a) => a.id === this.host.leadId(chat))
    const { rows, at } = sinceAsked(lead?.items || [])
    const far = farOf(planFrom(rows), tasks.filter((t) => t.createdAt >= at))
    const says = wait && { on: wait.on, says: waitWords(wait, Date.now()), ...(wait.until ? { until: wait.until } : {}) }
    return far || says ? { ...(far ? { far } : {}), ...(says ? { wait: says } : {}) } : undefined
  }

  private wait(chat: Chat, agents: ReturnType<StandingHost['agents']>, open: Task[]): WaitFacts | undefined {
    const busy = agents.filter((a) => a.state.phase !== 'idle' && a.state.phase !== 'error')
    const asked = new Map(busy.flatMap((a) => {
      const it = a.items.slice(-60).findLast((i) => i.kind === 'ask' && i.status === 'waiting')
      return it?.kind === 'ask' ? [[a.id, it.to] as const] : []
    }))
    // Someone is really at work: nothing stands still.
    if (busy.some((a) => a.state.phase !== 'waiting' && !asked.has(a.id))) return undefined
    for (const a of busy) {
      if (a.state.phase !== 'waiting') continue
      const it = a.items.slice(-200).findLast((i) => (i.kind === 'question' || i.kind === 'permission' || i.kind === 'signin') && i.status === 'pending')
      if (it) return { on: 'person', ask: it.kind === 'question' ? 'question' : it.kind === 'signin' ? 'signin' : 'ok' }
    }
    if (asked.size) {
      const to = [...asked.values()][0]
      return { on: 'agent', who: agents.find((a) => a.id === to)?.name }
    }
    const job = this.host.job(chat.id)
    const held = this.host.held(chat.id)
    if (job?.on === 'refill' || (!job && held)) return { on: 'refill', who: held?.who, until: held?.until ?? job?.until }
    if (job) return { ...job, what: job.on === 'command' ? undefined : job.what, ...(job.on === 'command' ? this.command(agents) : {}) }
    if (open.length && open.every((t) => t.parkedUntil || t.waitingOn?.length) && open.some((t) => t.parkedUntil)) {
      const first = open.filter((t) => t.parkedUntil).sort((a, b) => a.parkedUntil! - b.parkedUntil!)[0]
      return { on: 'refill', who: agents.find((a) => a.id === first.to)?.name, until: first.parkedUntil }
    }
    const command = this.command(agents)
    return command.what ? { on: 'command', ...command } : undefined
  }

  private command(agents: ReturnType<StandingHost['agents']>): { what?: string } {
    const jobs = agents.flatMap((a) => a.state.waitsFor || [])
    return jobs.length ? { what: jobWords(jobs) } : {}
  }

  dispose(): void {
    for (const t of this.timers.values()) clearTimeout(t)
    this.timers.clear()
  }
}
