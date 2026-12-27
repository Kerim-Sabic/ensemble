// About how much of the work in a chat is left, for the strip above the message box, the live view and the start page.
// They all read the same small record here, so they never say different things. It is looked at every five seconds
// while someone shows it; nothing runs otherwise.

import { useSyncExternalStore } from 'react'
import type { Item, Task } from '@shared/types'
import { leftTip, leftWords, look, mayShowLeft, NOTCH_MS, type Expect, type Progress, type Shown } from '@shared/pace'
import { agentKey, leadOf, useStore } from '@/store'
import { planFrom } from './derive'

export interface PaceLeft {
  /** "about 4 min left", "longer than usual". */
  text: string
  /** Where that comes from, in a sentence or two. */
  tip: string
  /** It has outlived everything known, and no number is given. */
  long: boolean
  /** About how long that is, in milliseconds. Absent when no number is given. */
  ms?: number
}

const EVERY = 5000
const shown = new Map<string, { e: Expect; at: Shown; left: PaceLeft }>()

/** What was first said for each request, so the end can put it beside what the work took. Kept over restarts, never a word of the work. */
const SAID = 'ensemble.pace.said'
interface Said { chat: string; item: string; from: number; total: number }
let saidList: Said[] | null = null
const said = (): Said[] => {
  if (saidList) return saidList
  try {
    const raw = JSON.parse(localStorage.getItem(SAID) || '[]') as unknown
    saidList = Array.isArray(raw) ? raw.filter((x): x is Said => !!x && typeof (x as Said).total === 'number' && typeof (x as Said).from === 'number') : []
  } catch {
    saidList = []
  }
  return saidList
}
function keep(one: Said): void {
  if (said().some((x) => x.chat === one.chat && x.item === one.item)) return
  saidList = [...said().slice(-39), one]
  try {
    localStorage.setItem(SAID, JSON.stringify(saidList))
  } catch {
    /* this window only */
  }
}

/** How long the work that ran from `from` to `to` was said to take, or nothing if no time was ever named for it. */
export const saidFor = (chatId: string, from: number, to: number): number | undefined => said().findLast((x) => x.chat === chatId && x.from >= from - 15_000 && x.from <= to)?.total

function progressOf(chatId: string, e: Expect, now: number): Progress {
  const s = useStore.getState()
  const p: Progress = {}
  const lead = leadOf(s, chatId)
  const items: Item[] = (lead && s.items[agentKey(chatId, lead.id)]) || []
  const from = items.findLastIndex((i) => i.id === e.itemId)
  if (from >= 0) {
    const plan = planFrom(items.slice(from))
    if (plan.length) p.steps = { done: plan.filter((x) => x.status === 'completed').length, total: plan.length }
  }
  const tasks: Task[] = (s.tasks[chatId] || []).filter((t) => t.createdAt >= e.from && t.status !== 'cancelled' && t.status !== 'failed')
  if (tasks.length) p.tasks = {
    done: tasks.flatMap((t) => (t.status === 'done' && t.finishedAt ? [Math.max(1000, t.finishedAt - (t.startedAt || t.createdAt))] : [])),
    running: tasks.flatMap((t) => (t.status === 'running' ? [Math.max(0, now - (t.startedAt || t.createdAt))] : [])),
    queued: tasks.filter((t) => t.status === 'queued').length,
  }
  return p
}

/** About how much is left of the work in a chat, or null when nothing is under way or too little is known to say. */
export function paceLeft(chatId: string): PaceLeft | null {
  const e = useStore.getState().chats.find((c) => c.id === chatId)?.expect
  if (!e?.guess) {
    shown.delete(chatId)
    return null
  }
  const was = shown.get(chatId)
  const mono = performance.now()
  if (was && was.e === e && mono - was.at.mono < EVERY - 100) return was.left
  const now = Date.now()
  const progress = progressOf(chatId, e, now)
  // Nothing is promised before something is finished. Once a time has been named it stays on show.
  if (was?.e.itemId !== e.itemId && !mayShowLeft(progress)) return null
  const at = look(was?.at, e, progress, now, mono)
  if (!at) return null
  if (at.notch >= 0) keep({ chat: chatId, item: e.itemId, from: e.from, total: Math.max(0, now - e.from - e.waited) + NOTCH_MS(at.notch) })
  const text = leftWords(at)
  // The same object for the same words: whoever shows it is not drawn again.
  const left = was && was.left.text === text ? was.left : { text, tip: leftTip(e.guess, at), long: at.notch < 0, ...(at.notch >= 0 ? { ms: NOTCH_MS(at.notch) } : {}) }
  shown.set(chatId, { e, at, left })
  return left
}

const tellAll = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined
function watch(tell: () => void): () => void {
  tellAll.add(tell)
  timer ??= setInterval(() => {
    if (!document.hidden) for (const t of tellAll) t()
  }, EVERY)
  const off = useStore.subscribe((s, was) => {
    if (s.chats !== was.chats) tell()
  })
  return () => {
    off()
    tellAll.delete(tell)
    if (tellAll.size) return
    clearInterval(timer)
    timer = undefined
  }
}

export const usePaceLeft = (chatId: string): PaceLeft | null => useSyncExternalStore(watch, () => paceLeft(chatId))
