// Google Colab for the whole team, through Google's own colab-mcp (Apache-2.0, https://github.com/googlecolab/colab-mcp).
//
// Handed to each agent directly it does not hold up: its notebook tools appear only after the browser has connected, which
// Codex does not pick up (openai/codex#23441), every agent would open a notebook of its own, and after one missed minute it
// never accepts a page again (googlecolab/colab-mcp#121). So Ensemble runs it once, starts it afresh when the page is gone,
// and gives every agent, whatever its provider, the same two tools that do not change.
//
// Google's program listens on this computer only, for one Colab page that knows its one-time token. The person signs in to
// Google in their own browser; no key or password passes through Ensemble.
import { z } from 'zod'
import type { TeamTool, ToolOutput } from './providers/types'

export interface NotebookTool {
  name: string
  description?: string
  inputSchema?: unknown
}
export interface ColabPeer {
  tools(): Promise<NotebookTool[]>
  call(name: string, args: Record<string, unknown>, o: { signal?: AbortSignal; timeout: number }): Promise<unknown>
  close(): Promise<void>
}

/** What Google's program calls the one tool it has before a page is connected. */
export const OPEN_TOOL = 'open_colab_browser_connection'
export const COLAB_TOOLS = ['colab_open', 'colab_run'] as const

export const CLOSED = 'That notebook was closed meanwhile. Call colab_open again.'
export const OFF = 'Google Colab is no longer available here. The user can check it in Settings › Connected apps.'
const MINUTE = 60_000
const late = (e: unknown): boolean => /timed? ?out|-32001/i.test(String((e as Error)?.message || e))
const clip = (s: string, max: number): string => (s.length > max ? s.slice(0, max) + ' …' : s)
/** What went wrong, without addresses or anything long enough to be a key: an agent reads it, and the chat keeps it. */
const said = (e: unknown): string => clip(String((e as Error)?.message || e).replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '(address)').replace(/[A-Za-z0-9_\-+/=]{20,}/g, '(…)'), 400)

export const ADVICE = `How to work there:
- It is another computer, at Google. It cannot see the files here. Put small files in a cell as text and fetch public data by its address. Never put keys, tokens or private files into a notebook unless the user asked for exactly that.
- A GPU has to be on in the notebook (Runtime > Change runtime type). Check with !nvidia-smi before training or rendering, and ask the user to switch it on if it is not there.
- A call waits 10 minutes at most. Start long work in the background from a cell, with a log file and saved checkpoints, and look at the log from time to time. Colab ends notebooks that sit idle or whose page is closed.
- The notebook is a new, unsaved one: it is gone when its page is closed unless the user saves a copy (File > Save a copy in Drive). Bring results over before the end: google.colab's files.download("name") saves to the user's Downloads. Google Drive needs the user's OK in the page.
- It uses the user's own Colab plan and its compute units. Stop what is no longer needed.`

/** The one notebook connection of this app. */
export class ColabBridge {
  private peer?: ColabPeer
  private opening?: Promise<NotebookTool[]>
  private round = 0
  /** The chats that may use the notebook that is connected now: the one that opened it, and any the person let in. */
  private users = new Set<string>()
  /** The one that opened it. */
  private owner = ''
  /** The calls that wait for a page to open: the chat, and whether it may use Colab at this moment. */
  private waiting = new Set<{ chat: string; still: () => boolean }>()

  constructor(private connect: () => Promise<ColabPeer>, private wait = { page: 75_000, tools: 10_000, call: 10 * MINUTE }) {}

  /** The notebook's tools, or null when no page is connected. */
  async live(): Promise<NotebookTool[] | null> {
    const peer = this.peer
    if (!peer || this.opening) return null
    const tools = (await peer.tools().catch(() => [])).filter((t) => t.name !== OPEN_TOOL)
    return tools.length ? tools : null
  }

  get count(): number {
    return this.users.size
  }
  has(chat: string): boolean {
    return this.users.has(chat)
  }
  /** The notebook that is open, or opening: its number, whose it is, and what this chat is to it. Null when there is none. */
  async at(chat: string): Promise<{ round: number; owner: string; seat: 'owner' | 'guest' | null } | null> {
    if ((!this.opening && !(await this.live())) || !this.users.size) return null
    return { round: this.round, owner: this.owner, seat: !this.users.has(chat) ? null : this.owner === chat ? 'owner' : 'guest' }
  }
  /** The person let this chat into the notebook of another one. False when that very notebook is no longer there. */
  async join(chat: string, round: number): Promise<boolean> {
    if (!(await (this.opening?.catch(() => null) ?? this.live())) || round !== this.round || !this.users.size) return false
    this.users.add(chat)
    return true
  }
  /** Takes a guest off a notebook that is gone. False when the chat was no guest. */
  leave(chat: string): boolean {
    return this.owner !== chat && this.users.delete(chat)
  }

  /**
   * Opens a page for a chat unless one is connected. Agents that ask at the same moment wait for the same page.
   * `only`: the chat may use this one notebook, which another chat opened, and nothing else: no page is ever opened for it.
   * `still`: whether the chat may use Colab at this moment. Looked at after every wait: access can be taken away meanwhile.
   */
  async open(chat: string, only?: number, still: () => boolean = () => true): Promise<NotebookTool[]> {
    const checked = (tools: NotebookTool[]): NotebookTool[] => {
      if (!still()) throw new Error(OFF)
      return tools
    }
    if (only !== undefined) {
      const there = await (this.opening ?? this.live())
      if (!there || only !== this.round || !this.users.has(chat)) throw new Error(CLOSED)
      return checked(there)
    }
    const me = { chat, still }
    this.waiting.add(me)
    try {
      if (this.opening) return checked(await this.opening)
      const was = await this.live()
      if (checked(was || []).length) return was!
      this.opening ||= this.start(chat).finally(() => { this.opening = undefined })
      return checked(await this.opening)
    } finally {
      this.waiting.delete(me)
    }
  }

  private async start(chat: string): Promise<NotebookTool[]> {
    // Always a new one: Google's program takes no second page once the first has gone or never came.
    const closed = this.close()
    const round = this.round
    this.users.add(chat)
    this.owner = chat
    await closed
    if (round !== this.round) throw new Error('Colab was switched off while it was starting.')
    // Starting Google's program can take minutes, and access can be taken away meanwhile. It goes on while any agent of this
    // chat that waits for the page may still use it.
    const wanted = (): boolean => [...this.waiting].some((w) => w.chat === chat && w.still())
    if (!wanted()) {
      await this.close()
      throw new Error(OFF)
    }
    const peer = await this.connect().catch(async (e) => {
      if (round === this.round) await this.close()
      throw e
    })
    if (round !== this.round) {
      await peer.close().catch(() => {})
      throw new Error('Colab was switched off while it was starting.')
    }
    this.peer = peer
    if (!wanted()) {
      await this.close()
      throw new Error(OFF)
    }
    try {
      await peer.call(OPEN_TOOL, {}, { timeout: this.wait.page })
      // The page says that it is there a moment before its tools can be read.
      for (const end = Date.now() + this.wait.tools; ;) {
        const tools = (await peer.tools()).filter((t) => t.name !== OPEN_TOOL)
        if (tools.length) return tools
        if (Date.now() > end || round !== this.round) break
        await new Promise((r) => setTimeout(r, 250))
      }
    } catch (e) {
      if (this.peer === peer) await this.close()
      if (!late(e)) throw e
    }
    if (this.peer === peer) await this.close()
    throw new Error('No Colab page connected within a minute. The user has to be signed in to Google in the browser and let the page connect. Tell them, and call colab_open again when they are ready: it opens a new page.')
  }

  async run(chat: string, name: string, args: Record<string, unknown>, signal?: AbortSignal, still: () => boolean = () => true): Promise<ToolOutput> {
    const tools = await this.live()
    // Looked at last, with nothing awaited in between: the notebook may have become another chat's meanwhile.
    if (!tools || !this.users.has(chat)) return { isError: true, text: 'No Colab page is connected. Call colab_open first.' }
    if (!still()) return { isError: true, text: OFF }
    if (!tools.some((t) => t.name === name)) return { isError: true, text: `The notebook has no tool "${clip(name, 80)}". It has: ${tools.map((t) => t.name).join(', ')}.` }
    try {
      const out = shown(await (this.peer as ColabPeer).call(name, args, { signal, timeout: this.wait.call }))
      return still() ? out : { isError: true, text: OFF }
    } catch (e) {
      if (signal?.aborted) return { isError: true, text: 'Stopped waiting. A cell that was started may still be running in the notebook.' }
      if (late(e)) return { isError: true, text: 'No answer yet after 10 minutes. The cell may still be running: read the notebook before starting it again.' }
      return { isError: true, text: `The notebook did not answer: ${said(e)}. If its page was closed, call colab_open again.` }
    }
  }

  async close(): Promise<void> {
    this.round++
    this.users.clear()
    this.owner = ''
    const peer = this.peer
    this.peer = undefined
    await peer?.close().catch(() => {})
  }
}

/** A result as an agent reads it: the text, then its pictures (a plot, a rendered frame). */
export function shown(raw: unknown): ToolOutput {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { content?: { type?: string; text?: string; data?: string; mimeType?: string }[]; structuredContent?: unknown; isError?: boolean }
  const parts = Array.isArray(r.content) ? r.content : []
  const text = parts.filter((p) => p.type === 'text' && p.text).map((p) => p.text).join('\n') || (r.structuredContent ? JSON.stringify(r.structuredContent) : '')
  const images = parts.filter((p) => p.type === 'image' && p.data && /^image\//.test(p.mimeType || '')).slice(0, 6).map((p) => ({ data: p.data as string, mime: p.mimeType as string }))
  return { text: clip(text, 60_000) || (images.length ? 'Pictures from the notebook.' : 'Done. The notebook returned nothing.'), ...(images.length ? { images } : {}), ...(r.isError ? { isError: true } : {}) }
}

/**
 * What the person allows a chat: words are why not, null is Colab itself with a page of its own, and a number is the one
 * notebook of another chat that it was let into. That last yes never opens a page.
 */
export type Leave = string | number | null

/** The two tools. `allow` asks the person, once in a chat and once for a notebook of another chat. `still`: whether it may use Colab right now. */
export function colabTools(bridge: ColabBridge, chat: string, allow: (signal?: AbortSignal) => Promise<Leave>, still?: () => boolean): TeamTool[] {
  const list = (tools: NotebookTool[]): string => tools.map((t) => `- ${t.name}: ${clip((t.description || '').replace(/\s+/g, ' ').trim(), 500)}\n  input: ${clip(JSON.stringify(t.inputSchema || {}), 1800)}`).join('\n')
  return [
    {
      name: COLAB_TOOLS[0],
      description: 'Opens a Google Colab notebook in the user’s browser and connects the team to it, or goes on with the one that is connected. Colab is a computer at Google, with a GPU when the user’s Colab offers one: use it to train models, render, or run heavy or Linux-only scripts. Returns the notebook’s tools and their inputs, for colab_run. The first time on a computer it can take a minute or two to start. The agents of this chat share one notebook, so agree on who changes which cells.',
      schema: {},
      run: async (_args, signal) => {
        const may = await allow(signal)
        if (typeof may === 'string') return { isError: true, text: may }
        try {
          let tools = await bridge.open(chat, may ?? undefined, still)
          // Another chat's page came first. Nothing of it is used or shown before the person has said yes to that.
          if (!bridge.has(chat)) {
            const then = await allow(signal)
            if (typeof then === 'string') return { isError: true, text: then }
            if (then === null) return { isError: true, text: CLOSED }
            tools = await bridge.open(chat, then, still)
          }
          const others = bridge.count > 1 ? '\n- Another chat works in this notebook too. Add cells of your own and leave the others as they are.' : ''
          return `Connected to the Colab notebook. Use colab_run with one of these tools:\n${list(tools)}\n\n${ADVICE}${others}`
        } catch (e) {
          return { isError: true, text: said(e) }
        }
      },
    },
    {
      name: COLAB_TOOLS[1],
      description: 'Uses one tool of the connected Google Colab notebook, such as adding a cell or running one. colab_open lists them with their inputs. Waits up to 10 minutes and returns the output, pictures included.',
      schema: {
        tool: z.string().max(200).describe('The notebook tool’s name, as colab_open listed it'),
        input: z.record(z.string(), z.unknown()).optional().describe('Its input'),
      },
      run: async (args, signal) => {
        const may = await allow(signal)
        if (typeof may === 'string') return { isError: true, text: may }
        const input = args.input && typeof args.input === 'object' && !Array.isArray(args.input) ? (args.input as Record<string, unknown>) : {}
        return bridge.run(chat, String(args.tool || ''), input, signal, still)
      },
    },
  ]
}
