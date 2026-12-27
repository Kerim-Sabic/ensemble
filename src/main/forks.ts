// Choices while the work goes on (src/shared/fork.ts): the tool an agent offers one with, the person's pick, and how
// a pick that differs reaches the agent, in the middle of its work or after it. Nothing here waits.
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { FORK_LIMITS, forkNews, readFork, type Fork } from '@shared/fork'
import type { Account, Chat, Item } from '@shared/types'
import type { TeamTool } from './providers/types'
import { within } from './preview/keep'
import { Ways, type WaysHost } from './ways'

export type ForkItem = Extract<Item, { kind: 'fork' }>
/** What a conversation has to offer: its rows, and a way to change one. */
export interface Rows {
  chat: Chat
  account: Account
  items: Item[]
  add(item: Item): void
  patch(id: string, patch: Partial<Item>): void
}

export interface ForkHost {
  id(): string
  folders(chatId: string): string[] | null
  sessions(chatId: string): Rows[]
  /** Tells an agent something: at its next step when it is at work, with a turn of its own when it is not. */
  tell(chat: Chat, account: Account, text: string): void
  /** Nobody is watching this chat: no card. */
  alone(chat: Chat): boolean
  /** "You decide" is on: true when the choice was put on the list at the end. */
  decided(chat: Chat, item: ForkItem): boolean
  esc(text: string): string
  /** Versions to choose from by looking. */
  ways: WaysHost
}

const PICTURE = /\.(png|jpe?g|webp|gif|avif|svg)$/i
const PAGE = /\.html?$/i
/** The largest page shown on a card. */
const PAGE_BYTES = 300_000
/** All pictures beside it together. */
const PICTURE_BYTES = 6_000_000
/** src="hero.jpg" and url(hero.jpg) in a page. */
const BESIDE = /(\bsrc\s*=\s*["']|\burl\(\s*["']?)([^"'()<>]{1,400}?\.(?:png|jpe?g|webp|gif|avif|svg)(?:[?#][^"'()<>]{0,80})?)(["']|\s*\))/gi

export class Forks {
  readonly ways: Ways
  constructor(private readonly host: ForkHost) {
    this.ways = new Ways(host.ways)
  }

  /** The tool versions are handed over with. Taken in words is the same as pressed. */
  waysTool(from: Rows): TeamTool {
    return this.ways.tool(from, (item, n) => {
      if (this.ways.take(from, item, n) === 'gone') return 'There is no such version.'
      return `Version ${n + 1} is taken and in the project as ${this.ways.last(from)!.ways!.file}. The others stay in the chat.`
    })
  }

  tool(from: Rows): TeamTool {
    return {
      name: 'offer_choice',
      description:
        'At a real fork in your work (a look, a name, a way to build it), show the person the ways as a small card and go on with your favourite at once: this never waits. A different pick reaches you as a message, also later. Not for what cannot be changed afterwards, or needs a yes: ask that.',
      schema: {
        question: z.string().describe('What is chosen, in a few words'),
        options: z.array(z.object({ label: z.string(), detail: z.string().optional(), look: z.string().optional().describe('Path of a picture or a small self-contained .html page of this option') })).describe('2 to 4'),
        favourite: z.string().describe('The label you go on with'),
      },
      run: async (a) => this.offer(from, a),
    }
  }

  private async offer(from: Rows, a: Record<string, unknown>): Promise<string> {
    const fork = readFork(a)
    if (typeof fork === 'string') return fork
    const now = fork.options[fork.favourite].label
    const same = from.items.findLast((i): i is ForkItem => i.kind === 'fork' && i.question.toLowerCase() === fork.question.toLowerCase())
    if (same?.picked != null) return `The person already picked “${same.options[same.picked].label}” for this. Go on with that.`
    if (same) return `This is on show already. Go on with “${same.options[same.favourite].label}”.`
    const last = from.items.findLastIndex((i) => i.kind === 'user')
    if (from.items.filter((i, k) => k > last && i.kind === 'fork' && !i.ways && i.picked == null && !i.own).length >= FORK_LIMITS.open) return `Not shown: ${FORK_LIMITS.open} choices are open already. Go on with “${now}” and name it in your reply.`
    const lost: string[] = []
    for (const o of fork.options) {
      if (!o.look) continue
      const full = await this.find(from.chat.id, o.look)
      if (full) o.look = full
      else {
        lost.push(o.look)
        delete o.look
      }
    }
    const item: ForkItem = { id: this.host.id(), kind: 'fork', ts: Date.now(), ...fork }
    if (this.host.alone(from.chat)) return `Nobody is watching now. Go on with “${now}” and name the choice in your reply.`
    if ((from.chat as { youDecide?: boolean }).youDecide) {
      item.own = true
      this.host.decided(from.chat, item)
      from.add(item)
      return `The person leaves such choices to you. Go on with “${now}”; it is on their list.`
    }
    from.add(item)
    return `On show. Go on with “${now}” now, and do not wait. A different pick comes to you as a message.${lost.length ? ` Not found in this chat’s folder, so shown without a picture: ${lost.join(', ')}.` : ''}`
  }

  /** A picture or a page inside the chat's folders, links followed; null for anything else. */
  private async find(chatId: string, look: string): Promise<string | null> {
    const folders = this.host.folders(chatId)
    if (!folders?.length || !(PICTURE.test(look) || PAGE.test(look))) return null
    const bases = await Promise.all(folders.map((f) => fs.promises.realpath(f).catch(() => f)))
    for (const f of folders) {
      const real = await fs.promises.realpath(path.resolve(f, look)).catch(() => '')
      if (real && bases.some((b) => within(b, real)) && (await fs.promises.stat(real).catch(() => null))?.isFile()) return real
    }
    return null
  }

  private at(chatId: string, itemId: string): { rows: Rows; item: ForkItem } | null {
    for (const rows of this.host.sessions(chatId)) {
      const item = rows.items.findLast((i): i is ForkItem => i.kind === 'fork' && i.id === itemId)
      if (item) return { rows, item }
    }
    return null
  }

  /** The page of one option, for its card. Read again each time: the agent may still be working on it. */
  async page(chatId: string, itemId: string, option: number): Promise<string | null> {
    const item = this.at(String(chatId), String(itemId))?.item
    if (item?.ways) return this.ways.page(String(chatId), item, option)
    const look = item?.options[option]?.look
    if (!look || !PAGE.test(look)) return null
    const full = await this.find(chatId, look)
    if (!full || ((await fs.promises.stat(full).catch(() => null))?.size ?? Infinity) > PAGE_BYTES) return null
    const html = await fs.promises.readFile(full, 'utf8').catch(() => null)
    return html && this.whole(chatId, full, html)
  }

  /** The still picture of one version, for the phone. */
  picture(chatId: string, itemId: string, option: number): string | null {
    const item = this.at(chatId, itemId)?.item
    return (item?.ways && item.options[option]?.picture) || null
  }

  /** The page with the pictures that lie beside it inside it: its frame may load nothing by itself. */
  private async whole(chatId: string, page: string, html: string): Promise<string> {
    const held = new Map<string, string>()
    let room = PICTURE_BYTES
    for (const m of html.matchAll(BESIDE)) {
      const name = m[2]
      if (held.has(name) || held.size >= 24 || /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(name)) continue
      let plain = name.replace(/[?#].*$/, '')
      try {
        plain = decodeURIComponent(plain)
      } catch {
        /* as it is written */
      }
      const file = await this.find(chatId, path.resolve(path.dirname(page), plain))
      const kind = file && PICTURE.exec(file)?.[1].toLowerCase()
      const size = kind ? ((await fs.promises.stat(file).catch(() => null))?.size ?? Infinity) : Infinity
      if (!file || !kind || size > room) continue
      const bytes = await fs.promises.readFile(file).catch(() => null)
      if (!bytes) continue
      room -= bytes.length
      held.set(name, `data:image/${kind === 'svg' ? 'svg+xml' : kind === 'jpg' ? 'jpeg' : kind};base64,${bytes.toString('base64')}`)
    }
    return held.size ? html.replace(BESIDE, (all, before: string, name: string, after: string) => (held.has(name) ? `${before}${held.get(name)}${after}` : all)) : html
  }

  /** The person's pick. It counts whenever it comes; the same as what is being worked with is only noted. */
  pick(chatId: string, itemId: string, option: number): 'same' | 'told' | 'gone' {
    const found = this.at(String(chatId), String(itemId))
    if (!found || !Number.isInteger(option) || !found.item.options[option]) return 'gone'
    const { rows, item } = found
    if (item.ways) return item.picked === option && item.ways.at <= (item.pickedAt || 0) ? 'same' : this.ways.take(rows, item, option)
    const was = item.picked ?? item.favourite
    const news = forkNews(item as Fork, was, option, this.host.esc)
    rows.patch(item.id, { picked: option, pickedAt: Date.now() } as Partial<Item>)
    if (!news) return 'same'
    this.host.tell(rows.chat, rows.account, news)
    return 'told'
  }
}
