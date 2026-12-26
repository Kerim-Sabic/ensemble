import { useEffect } from 'react'
import { create } from 'zustand'
import { momentBefore, type Timeline } from '@shared/time'
import { useStore, workingIn } from '@/store'
import { api, errorText } from '@/lib/util'
import { useStage } from '../stage/state'

// Which moment of a chat is on show, for the line under the stage and whatever draws the thing as it was. A small store
// of its own, so moving along the line redraws nothing else. The lines themselves come from the main process
// (src/shared/time.ts) and are read again whenever a moment was added or gone back to.

interface TimeUi {
  /** The chat `at` belongs to. Another chat starts at now. */
  chatId: string | null
  /** The moment on show. Null: how things are now. */
  at: string | null
  /** Then and now beside each other, with the edge between them to drag. */
  beside: boolean
  /** What going back would do is on show. */
  asking: boolean
  lines: Record<string, Timeline>
  /** What came of going back just now, said on the line itself until something else is looked at or asked for. */
  done: { chatId: string; title: string; left: string; from?: string } | null
  /** To be shown as soon as its line is here: a moment, or the one before a request. */
  want: { chatId: string; at?: string; before?: string; ask?: boolean } | null
  set(patch: Partial<Omit<TimeUi, 'set'>>): void
}

export const useTimeUi = create<TimeUi>((set) => ({ chatId: null, at: null, beside: false, asking: false, lines: {}, done: null, want: null, set: (patch) => set(patch) }))

/** What is on show in a chat, for the stage: the moment, and whether now stands beside it. */
export function useTime(chatId: string): { at: string | null; beside: boolean } {
  const at = useTimeUi((s) => (s.chatId === chatId ? s.at : null))
  const beside = useTimeUi((s) => s.chatId === chatId && !!s.at && s.beside)
  return { at, beside }
}

export const showMoment = (chatId: string, at: string | null, patch: { beside?: boolean; asking?: boolean } = {}): void => {
  const s = useTimeUi.getState()
  // Where things are now is now, whatever it is called.
  const to = at && at !== s.lines[chatId]?.here ? at : null
  s.set({ done: null, chatId, at: to, beside: to ? (patch.beside ?? (s.chatId === chatId && s.beside)) : false, asking: !!to && !!patch.asking })
}

const reading = new Map<string, number>()
async function read(chatId: string): Promise<void> {
  const n = (reading.get(chatId) || 0) + 1
  reading.set(chatId, n)
  const line = await api.timeLine(chatId).catch(() => null)
  if (!line || reading.get(chatId) !== n) return
  const s = useTimeUi.getState()
  s.set({ lines: { ...s.lines, [chatId]: line } })
  // The moment on show was cleared, or things went back to it: that is now.
  if (s.chatId === chatId && s.at && (s.at === line.here || !line.moments.some((m) => m.id === s.at))) showMoment(chatId, null)
  const w = useTimeUi.getState().want
  if (w?.chatId !== chatId) return
  const at = w.at || (w.before ? momentBefore(line, w.before) : null)
  s.set({ want: null })
  if (at) showMoment(chatId, at, { asking: w.ask })
}

/** A chat's line, kept fresh while it is on screen. Undefined until it was read. */
export function useLine(chatId: string): Timeline | undefined {
  // The main process says so when a request is kept, a piece of work is done, or something was gone back to.
  const news = useStore((s) => s.undos[chatId])
  useEffect(() => void read(chatId), [chatId, news])
  return useTimeUi((s) => s.lines[chatId])
}

/** Opens the line where the thing is on show, at a moment, or at the one before a request with what going back does. */
export function openTime(chatId: string, to: { at?: string; before?: string; ask?: boolean } = {}): void {
  const s = useStore.getState()
  useTimeUi.getState().set({ want: { chatId, ...to } })
  const stage = useStage.getState()
  stage.set({ held: { ...stage.held, [chatId]: 'picked' } })
  const view = s.results[chatId]?.shown.length ? 'result' : 'live'
  s.setModal(null)
  if (s.view !== view) s.setView(view)
  void read(chatId)
}

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
/** "14:32", or with its day when that was another one. */
export const whenWords = (ts: number, now = Date.now()): string => (new Date(ts).toDateString() === new Date(now).toDateString() ? clock.format(ts) : `${day.format(ts)}, ${clock.format(ts)}`)

/** Brings everything back to a moment, says what came of it, and offers the way back from there. */
export async function goTo(chatId: string, id: string, title: string, maybe = false): Promise<string | null> {
  const s = useStore.getState()
  if (workingIn(s, chatId) > 0) return 'Wait for the team to finish first.'
  try {
    const r = await api.timeGo(chatId, id, maybe)
    if (!r.ok) return r.error || 'Nothing was changed.'
    await read(chatId)
    showMoment(chatId, null)
    s.refreshChanges(chatId)
    const n = r.left.length
    useTimeUi.getState().set({ done: { chatId, title, from: r.from, left: !n ? '' : n === 1 ? `Except ${r.left[0].path.split('/').pop()}, which stayed as it is.` : `Except ${n} files, which stayed as they are.` } })
    return null
  } catch (e) {
    return errorText(e)
  }
}

/** "Go back to an earlier moment" from anywhere: the line, or for a chat from before it the replies that still have a copy. */
export async function backInTime(chatId: string): Promise<void> {
  const line = await api.timeLine(chatId).catch(() => null)
  if (!line || line.moments.length < 2) return useStore.getState().setModal({ kind: 'history', chatId })
  const now = line.moments.findIndex((m) => m.id === line.here)
  openTime(chatId, { at: line.moments.slice(0, Math.max(1, now)).findLast((m) => !m.aside)?.id })
}
