// What the window knows about sources. The list is worked out from the rows already in memory, once an answer
// has ended, and again only when another web step has finished: never while words are arriving.
import { useEffect, useMemo } from 'react'
import { address, checkRequest, cited, collect, isWebStep, type AgentRows, type ChatSources, type Cited } from '@shared/sources'
import type { Account, Item } from '@shared/types'
import { drafts } from '@/components/chat/drafts'
import { NO_EXTRAS } from '@/components/chat/composer/extras'
import { useStage } from '@/components/stage/state'
import { agentKey, leadOf, useStore, type State } from '@/store'

const counts = new WeakMap<readonly Item[], number>()
const count = (rows: readonly Item[] | undefined): number => {
  if (!rows) return 0
  let n = counts.get(rows)
  if (n === undefined) {
    n = 0
    for (const r of rows) if (r.kind === 'user' || (r.kind === 'tool' && r.status !== 'running' && isWebStep(r.name))) n++
    counts.set(rows, n)
  }
  return n
}

/** Everyone who has been in the chat: the accounts, and the agents started inside it, gone ones too. */
export const everyone = (s: State, chatId: string): Account[] => [...s.accounts, ...(s.chats.find((c) => c.id === chatId)?.agents || [])]

/** A number that changes when the list may have. Cheap enough to ask on every change of anything. */
export function webCount(s: State, chatId: string): number {
  let n = 0
  for (const a of everyone(s, chatId)) n += count(s.items[agentKey(chatId, a.id)])
  return n
}

export function teamRows(s: State, chatId: string): AgentRows[] {
  const out: AgentRows[] = []
  for (const a of everyone(s, chatId)) {
    const rows = s.items[agentKey(chatId, a.id)]
    if (rows?.length) out.push({ who: { id: a.id, name: a.name, provider: a.provider }, rows })
  }
  return out
}

let last: { chatId: string; count: number; running: number; index: ChatSources } | null = null
/**
 * Shared by every answer of a chat, so a long chat is read once and not once per answer. The view, which also
 * shows what is being read this moment, says how many steps are running; an answer does not care.
 */
export function chatIndex(chatId: string, running?: number): ChatSources {
  const s = useStore.getState()
  const n = webCount(s, chatId)
  if (!last || last.chatId !== chatId || last.count !== n || (running !== undefined && last.running !== running)) last = { chatId, count: n, running: running ?? -1, index: collect(teamRows(s, chatId)) }
  return last.index
}

export const nameIn = (chatId: string) => (id: string): string => everyone(useStore.getState(), chatId).find((a) => a.id === id)?.name || 'An agent'

export type Numbered = Cited & { n: number }
export interface Cites {
  chatId: string
  msg: string
  list: Numbered[]
  /** By the address as the link has it. */
  byLink: Map<string, Numbered>
  name(id: string): string
  unnamed: boolean
}

/** From the person's last message to these words: looking something up then would have been for them. */
function spanOf(chatId: string, text: string): { from: number; to: number } | undefined {
  const s = useStore.getState()
  let to: number | undefined
  for (const a of everyone(s, chatId)) {
    const rows = s.items[agentKey(chatId, a.id)] || []
    for (let i = rows.length - 1; i >= 0 && to === undefined; i--) {
      const r = rows[i]
      if (r.kind === 'assistant' && r.text === text) to = r.ts
    }
    if (to !== undefined) break
  }
  if (to === undefined) return undefined
  const lead = leadOf(s, chatId)?.id
  let from = 0
  for (const r of (lead && s.items[agentKey(chatId, lead)]) || []) if (r.kind === 'user' && r.ts <= to) from = r.ts
  return { from, to }
}

export function citesOf(chatId: string, msg: string, text: string): Cites | null {
  const index = chatIndex(chatId)
  const list = cited(index, text, spanOf(chatId, text)).map((c, i) => ({ ...c, n: i + 1 }))
  if (!list.length) return null
  const byLink = new Map<string, Numbered>()
  for (const c of list) for (const link of c.links) byLink.set(link, c)
  return { chatId, msg, list, byLink, name: nameIn(chatId), unnamed: index.unnamed.size > 0 }
}

export const linked = (cites: Cites | null, href: string): Numbered | undefined => (cites ? cites.byLink.get(address(href)?.key || '') : undefined)

/** The sources of one answer, or nothing: not while it is written, and not before the whole team's rows are here. */
export function useCites(msg: string, text: string, on: boolean): Cites | null {
  const has = on && text.includes('http')
  const chatId = useStore((s) => (has ? s.chatId : null))
  const loaded = useStore((s) => !!chatId && !!s.loaded[chatId])
  const version = useStore((s) => (chatId && loaded ? webCount(s, chatId) : 0))
  useEffect(() => {
    if (chatId && !loaded) void useStore.getState().ensureLoaded(chatId)
  }, [chatId, loaded])
  return useMemo(() => (chatId && loaded ? citesOf(chatId, msg, text) : null), [chatId, loaded, version, msg, text])
}

// ───────────── from an answer to the stage ─────────────

/** The answer the person came from, for the view to start on. */
let wanted: { chatId: string; text: string } | null = null
export const takeWanted = (chatId: string): string | null => {
  const out = wanted?.chatId === chatId ? wanted.text : null
  wanted = null
  return out
}
export function showSources(chatId: string, text: string): void {
  wanted = { chatId, text }
  // Asked for by the person: the stage stays here until their next request.
  const stage = useStage.getState()
  stage.set({ held: { ...stage.held, [chatId]: 'picked' } })
  uiEvents.dispatchEvent(new Event('show'))
  useStore.getState().setView('sources')
}
/** The view is already open when a second line is pressed: it is told. */
export const uiEvents = new EventTarget()

/** Puts the request to have pages checked in the message box, after what is already there. Nothing is sent. */
export async function haveChecked(chatId: string, list: { url: string; claim: string }[]): Promise<void> {
  // Only fetched when pressed: the message box brings much of the window with it.
  const { composerBus } = await import('@/components/chat/Composer')
  const text = checkRequest(list)
  // The box is there beside the sources on a wide window: it takes the words itself.
  const taken = !composerBus.dispatchEvent(new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } }))
  const s = useStore.getState()
  if (!taken) {
    const have = drafts.get(chatId)
    drafts.set(chatId, { attachments: have?.attachments || [], extras: have?.extras || NO_EXTRAS, undo: have?.undo ?? null, text: have?.text ? have.text + '\n\n' + text : text })
    // No box on screen: go to it. Beside the sources it stays where it is, and so do they.
    s.setView('chat')
  }
  s.toast('Added to your message. Send it when you are ready.')
}
