import os from 'node:os'

// What this computer has room for, over all chats. Two limits only: heavy commands at the same time, and agents at work.
// On the first computer (32 threads, 128 GB, busy with other work) five type checks of this project at once got the most
// done, 71 a minute; one got 19, eight got 65. Each took about 0.7 GB, an agent's program about 0.25 GB
// (scripts/checks/runner10-measure.mjs).

export interface Load {
  /** Share of all processors in use over the last ten seconds, or null when it is not known yet. */
  cpu: number | null
  /** Share of memory that is free. */
  free: number
}
export interface Limits { heavy: number; agents: number }

export function limitsFor(threads: number, memoryGb: number): Limits {
  return {
    heavy: Math.max(1, Math.min(6, Math.floor(threads / 6))),
    // An agent mostly waits for its model: a small computer still carries a small team. Half a GB each, beside 4 for the rest.
    agents: Math.max(2, Math.min(Math.max(6, Math.floor(threads / 2)), Math.floor((memoryGb - 4) / 0.5))),
  }
}

/** How many agents a chat may have at all. One that waits for its turn costs memory and no processor, so only memory counts. */
export const liveFor = (memoryGb: number): number => Math.max(2, Math.floor((memoryGb - 4) / 0.5))

export const CPU_FULL = 0.85
export const MEMORY_LOW = 0.15
const WINDOW_MS = 10_000

const systemTimes = (): { busy: number; all: number } => {
  let busy = 0
  let all = 0
  for (const { times: t } of os.cpus()) {
    const used = t.user + t.nice + t.sys + t.irq
    busy += used
    all += used + t.idle
  }
  return { busy, all }
}

export class Room {
  limits = limitsFor(os.availableParallelism(), os.totalmem() / 1024 ** 3)
  private seen: { at: number; busy: number; all: number }[] = []

  constructor(private readonly times = systemTimes, private readonly memory = (): number => os.freemem() / os.totalmem()) {}

  /** Looked at once a second while something runs or waits. */
  look(now = performance.now()): void {
    const last = this.seen.at(-1)
    if (last && now - last.at < 900) return
    // A gap: nobody looked, or the computer slept. What was before says nothing about now.
    if (last && now - last.at > 5000) this.seen = []
    this.seen.push({ at: now, ...this.times() })
    while (this.seen.length > 2 && now - this.seen[1]!.at >= WINDOW_MS) this.seen.shift()
  }

  load(): Load {
    const [a, b] = [this.seen[0], this.seen.at(-1)]
    return { cpu: a && b && b.at - a.at >= WINDOW_MS && b.all > a.all ? (b.busy - a.busy) / (b.all - a.all) : null, free: this.memory() }
  }

  /**
   * Why no further heavy command starts now, as one plain sentence, or undefined. One of ours always may: a game or a
   * render of the person's own can keep the computer full for hours, and nothing would ever start. A full processor
   * holds back the upper half only: measured on a full one, three at once still got more than twice as much done as one.
   */
  full(heavy: number): string | undefined {
    if (!heavy) return undefined
    if (heavy >= this.limits.heavy) return heavy === 1 ? 'another heavy command is running' : `${heavy} heavy commands are running`
    const { cpu, free } = this.load()
    if (cpu !== null && cpu > CPU_FULL && heavy >= Math.ceil(this.limits.heavy / 2)) return 'the processor is busy'
    if (free < MEMORY_LOW) return 'memory is short'
    return undefined
  }

  /** How many agents a chat may have, at work or not. */
  live(): number {
    const most = liveFor(os.totalmem() / 1024 ** 3)
    return this.memory() < MEMORY_LOW ? Math.max(2, Math.floor(most / 2)) : most
  }

  /** How many agents may be at work: fewer when memory is short, never less than two. */
  agents(): number {
    return this.memory() < MEMORY_LOW ? Math.max(2, Math.floor(this.limits.agents / 2)) : this.limits.agents
  }
}
