// What the person set in live answers since they last wrote, per chat (src/shared/along.ts). The blocks say it here,
// the message box shows it, and the next message takes it along. Kept through a restart, on this computer only.
import { useSyncExternalStore } from 'react'
import { ALONG_MAX, ALONG_ONE } from '@shared/along'

const KEY = 'ensemble.iui.along'
type All = Record<string, Record<string, string>>
let all: All = {}
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || '{}') as unknown
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) all = raw as All
} catch {
  /* unreadable: nothing goes along */
}
const eyes = new Set<() => void>()
const NONE: string[] = []
/** The lines of each chat, the same list until something in it changes. */
let lines = new Map<string, string[]>()
let due: ReturnType<typeof setTimeout> | undefined
const change = (next: All): void => {
  all = next
  lines = new Map()
  clearTimeout(due)
  due = setTimeout(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(all))
    } catch {
      /* full: it still lasts until the window closes */
    }
  }, 400)
  eyes.forEach((f) => f())
}

/** What went along before, by block: put back to how it was written, that is news as well. */
const told = new Map<string, string>()

/** A block says how it stands now, or null when it is back to how the agent wrote it. Called from what a person does, never from drawing. */
export function setAlong(chat: string | null | undefined, key: string, words: string | null): void {
  if (!chat) return
  const before = told.get(key)
  if (!words && before) words = `${/^.*?”|^[^:]*/.exec(before)?.[0] || 'It'}: back to how it was written`
  const here = all[chat] || {}
  if ((here[key] ?? null) === words) return
  const { [key]: _was, ...rest } = here
  // The newest last; the oldest give way.
  const next = words ? Object.fromEntries([...Object.entries(rest), [key, words.slice(0, ALONG_ONE)]].slice(-ALONG_MAX)) : rest
  const { [chat]: _old, ...others } = all
  change(Object.keys(next).length ? { ...others, [chat]: next as Record<string, string> } : others)
}
export const alongOf = (chat: string | null | undefined): string[] => {
  if (!chat || !all[chat]) return NONE
  let l = lines.get(chat)
  if (!l) lines.set(chat, (l = Object.values(all[chat])))
  return l
}
/** Everything of this chat, taken for a message. `back` returns it when the message could not be sent. */
export function takeAlong(chat: string): { lines: string[]; back(): void } {
  const was = all[chat]
  const said = [...alongOf(chat)]
  if (was) {
    for (const [k, w] of Object.entries(was)) told.set(k, w)
    clearAlong(chat)
  }
  return { lines: said, back: () => void (was && change({ ...all, [chat]: { ...was, ...all[chat] } })) }
}
export function clearAlong(chat: string): void {
  if (!all[chat]) return
  const { [chat]: _gone, ...rest } = all
  change(rest)
}
/** Chats that are gone take theirs with them. */
export function pruneAlong(chats: ReadonlySet<string>): void {
  const left = Object.fromEntries(Object.entries(all).filter(([id]) => chats.has(id)))
  if (Object.keys(left).length < Object.keys(all).length) change(left)
}
export const useAlong = (chat: string | null | undefined): string[] => useSyncExternalStore((f) => (eyes.add(f), () => void eyes.delete(f)), () => alongOf(chat))
