import type { AgentState, Chat, ChatPart, Item, Task } from '../shared/types'

// Opening a long chat reads tens of MB and hands them to the window. In one piece both sides stand still meanwhile; in
// parts of about this size neither does, and the agent on screen is drawn before the others have even been read.
const PART = 1_200_000
/** A window that asked and went away again does not keep rows alive. */
const KEPT_MS = 60_000

export interface PartsHost {
  agentsIn(chatId: string): string[]
  openAgent(chatId: string, agentId: string): Promise<Item[] | null>
  stateOf(chatId: string, agentId: string): AgentState | null
}
interface Opening { chatId: string; agents: string[]; rows: Item[]; at: number; timer?: NodeJS.Timeout }

/** Roughly what a row weighs on its way over: its words, and those one step inside it (what a tool was given). */
function weigh(row: Item): number {
  let n = 300
  for (const v of Object.values(row) as unknown[]) {
    if (typeof v === 'string') n += v.length
    else if (v && typeof v === 'object') for (const x of Object.values(v)) n += typeof x === 'string' ? x.length : 40
  }
  return n
}

export class OpenParts {
  private open = new Map<string, Opening>()
  private serial = 0

  constructor(private host: () => PartsHost) {}

  /** The first part of a chat, `first` being the agent on screen. The rest is asked for with next() until `end`. */
  async begin(about: { chat: Chat; tasks: Task[] }, first?: string): Promise<{ chat: Chat; tasks: Task[]; key: string; part: ChatPart }> {
    const agents = this.host().agentsIn(about.chat.id)
    const at = first ? agents.indexOf(first) : -1
    if (at > 0) agents.unshift(...agents.splice(at, 1))
    const key = String(++this.serial)
    this.open.set(key, { chatId: about.chat.id, agents, rows: [], at: -1 })
    return { ...about, key, part: await this.next(key) }
  }

  async next(key: string): Promise<ChatPart> {
    const o = this.open.get(key)
    if (!o) throw new Error('That chat has to be opened again.')
    clearTimeout(o.timer)
    const part: ChatPart = { rows: [], states: [], done: [], end: false }
    const opened: string[] = []
    let weight = 0
    while (o.agents.length && weight < PART) {
      const id = o.agents[0]
      if (o.at < 0) {
        const items = await this.host().openAgent(o.chatId, id)
        // The rows as they are now. What changes from here on reaches the window as it happens.
        o.rows = items ? [...items] : []
        o.at = 0
        opened.push(id)
      }
      const from = o.at
      while (o.at < o.rows.length && weight < PART) weight += weigh(o.rows[o.at++])
      part.rows.push([id, o.rows.slice(from, o.at)])
      if (o.at < o.rows.length) break
      part.done.push(id)
      o.agents.shift()
      o.at = -1
      o.rows = []
    }
    // Said last: an agent may have gone on while another's file was being read.
    part.states = opened.flatMap((id) => this.host().stateOf(o.chatId, id) ?? [])
    part.end = !o.agents.length
    if (part.end) this.open.delete(key)
    else o.timer = setTimeout(() => this.open.delete(key), KEPT_MS).unref()
    return part
  }
}
