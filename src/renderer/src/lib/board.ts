// Mission control's sums, without React, so scripts/checks/continuity.ts can hold them: which chats are on the
// board (at work now, or quiet for less than a while), and what a search finds across all of them.
import type { Chat, Folder } from '@shared/types'

/** A chat stays on the board this long after it goes quiet, so a finished one does not vanish from under you. */
export const RECENT_MS = 45 * 60 * 1000
/** Recent chats shown on the board at most. */
export const RECENT_MAX = 6

export interface BoardInput {
  chats: Chat[]
  /** Chats with anyone at work in them right now. */
  live: Set<string>
  /** When each chat was last seen at work, in this window. */
  quietAt: Record<string, number>
  now: number
}

/**
 * The chats at work, those the user is wanted in first, and the ones that went quiet within the last 45 minutes,
 * newest first. Judged against `now`, which the caller moves on, so a chat leaves the board when its time is up
 * even if nothing else changes.
 */
export function boardOf(i: BoardInput, wanted: string[] = []): { live: Chat[]; recent: Chat[] } {
  const rank = (id: string): number => {
    const at = wanted.indexOf(id)
    return at < 0 ? wanted.length : at
  }
  const live = i.chats.filter((c) => i.live.has(c.id)).sort((a, b) => rank(a.id) - rank(b.id))
  const last = (c: Chat): number => Math.max(i.quietAt[c.id] || 0, c.updatedAt || 0)
  const recent = i.chats
    .filter((c) => !i.live.has(c.id) && i.now - last(c) < RECENT_MS && last(c) <= i.now + 60_000)
    .sort((a, b) => last(b) - last(a))
    .slice(0, RECENT_MAX)
  return { live, recent }
}

/** The times kept for chats seen at work, without those that are past the board's window. */
export function pruneQuiet(quietAt: Record<string, number>, now: number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [id, at] of Object.entries(quietAt)) if (now - at < RECENT_MS) out[id] = at
  return out
}

const words = (q: string): string[] =>
  q
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/\s+/)
    .filter(Boolean)

const fold = (s: string): string => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')

/**
 * Every chat a search names: each word must appear in its title, its last words, its folder in the sidebar or its
 * project folder. Chats the user is wanted in come first, then those at work, then the most recently changed.
 */
export function findChats(chats: Chat[], query: string, ctx: { folders: Folder[]; wanted?: string[]; live?: Set<string> }): Chat[] {
  const ws = words(query)
  if (!ws.length) return []
  const names = new Map(ctx.folders.map((f) => [f.id, f.name]))
  const wanted = ctx.wanted || []
  const rank = (c: Chat): number => {
    const at = wanted.indexOf(c.id)
    if (at >= 0) return at
    return wanted.length + (ctx.live?.has(c.id) ? 0 : 1)
  }
  return chats
    .filter((c) => {
      const hay = fold([c.title, c.snippet || '', c.folderId ? names.get(c.folderId) || '' : '', c.cwd].join(' \u0001 '))
      return ws.every((w) => hay.includes(w))
    })
    .sort((a, b) => rank(a) - rank(b) || b.updatedAt - a.updatedAt)
}
