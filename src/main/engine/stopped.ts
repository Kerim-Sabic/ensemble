import { mayStart, type Job } from '@shared/job'
import type { Chat, Task } from '@shared/types'
import type { Engine } from './index'
import type { EngineHost, EnginePart } from './part'

// "It stopped, and why": a job with open parts and nobody at them. Nothing says so by itself, because each reply ended
// in its own right and every part waits for another. The job is set to paused with one plain sentence, the person is
// told once, and Resume (one key) goes on with what is open.

/** Nothing goes on for this long, looked at this often. A report and its reader need a few seconds between them. */
export const pause = { still: 20_000, look: 5000 }

const plural = (n: number): string => (n === 1 ? 'one part' : `${n} parts`)

export class Stopped implements EnginePart {
  private readonly since = new Map<string, number>()
  private timer: NodeJS.Timeout | null = null
  private readonly host: EngineHost

  constructor(private readonly engine: Engine) {
    this.host = engine.host
  }

  start(): void {
    this.timer = setInterval(() => {
      // It looks at everything that goes on. Whatever is wrong there must not end the app.
      try { this.look() } catch (e) { console.error('[stopped]', (e as Error).message) }
    }, pause.look)
    this.timer.unref?.()
  }

  woke(): void {
    this.since.clear()
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  look(now = Date.now()): void {
    const jobs = this.engine.jobs.list().filter((j) => j.state === 'working')
    for (const id of this.since.keys()) if (!jobs.some((j) => j.id === id)) this.since.delete(id)
    for (const job of jobs) {
      const chat = this.host.chat(job.chatId)
      const open = chat && this.stands(job, chat)
      if (!chat || !open) { this.since.delete(job.id); continue }
      const at = this.since.get(job.id)
      if (at === undefined) { this.since.set(job.id, now); continue }
      if (now - at < pause.still) continue
      this.since.delete(job.id)
      const why = this.why(chat, open)
      if (this.engine.jobs.go(job.id, 'paused', 'engine', { why }).ok) this.host.tell(chat.id, 'It stopped', why)
    }
  }

  /** The open parts, when nothing and nobody is on its way to them. */
  private stands(job: Job, chat: Chat): Task[] | null {
    if (!mayStart(job.state) || job.waiting || this.engine.runs?.open(job.id) || this.engine.runs?.lined(chat.id)) return null
    if ((this.engine.away as { holds?(job: Job): boolean } | undefined)?.holds?.(job)) return null
    const open = this.host.idle(chat)
    return open?.length ? open : null
  }

  private why(chat: Chat, open: Task[]): string {
    const start = `Everything stopped with ${plural(open.length)} open.`
    const name = (id: string): string => this.host.account(id)?.name || 'A teammate'
    for (const t of open) {
      const last = this.host.rows({ chatId: chat.id, agentId: t.to }).findLast((i) => i.kind === 'turn')
      if (last?.kind !== 'turn' || last.status === 'done') continue
      return `${start} ${name(t.to)}’s last reply ${last.status === 'error' ? 'ended on an error' : 'was stopped'}.`
    }
    const all = this.host.tasks(chat.id)
    for (const t of open) {
      const before = all.find((o) => t.waitingOn?.includes(o.id) && o.status !== 'done')
      if (before) return `${start} “${t.title}” waits for “${before.title}”, and nobody is at that.`
    }
    return `${start} ${name(open[0]!.to)} ended a reply without finishing “${open[0]!.title}”.`
  }
}
