// The native review checkpoints of one chat, across everyone's transcripts in it, for the checkpoint card: which clips
// a later review finished, and which are still open. Read from rows the window already has; the engine works the
// same thing out for itself before it puts a file back (Hub.resumeClips).
//
// A reply streaming changes its transcript many times a second, so nothing here reads a transcript twice: rows are
// added at the end, only the new ones are looked at, and the list handed back is the same object until a checkpoint
// is added. A card that follows it is not redrawn by a token stream.
import type { Item } from '@shared/types'
import { reviewProgress, type ReviewRecord } from '@shared/review-progress'

type Seen = { list: Item[]; len: number; last?: string; records: ReviewRecord[] }
const lists = new Map<string, Seen>()
const chats = new Map<string, { parts: ReviewRecord[][]; all: ReviewRecord[] }>()
const NONE: ReviewRecord[] = []

function ofList(key: string, by: string, list: Item[]): ReviewRecord[] {
  const was = lists.get(key)
  if (was && was.list === list) return was.records
  // The rows seen before are still in front, unchanged in number: read on from there. Otherwise read it all again.
  const onward = !!was && list.length >= was.len && (was.len === 0 || list[was.len - 1]?.id === was.last)
  let records = onward ? was!.records : NONE
  for (let i = onward ? was!.len : 0; i < list.length; i++) {
    const it = list[i]
    if (it.kind !== 'notice' || !it.review) continue
    const progress = reviewProgress(it.review)
    if (progress) records = [...records, { id: it.id, ts: it.ts, by, progress }]
  }
  lists.set(key, { list, len: list.length, last: list[list.length - 1]?.id, records })
  return records
}

/** Every checkpoint in the chat, oldest first. The same array until one is added or taken away. */
export function chatReviewRecords(items: Record<string, Item[]>, chatId: string): ReviewRecord[] {
  const prefix = `${chatId}:`
  const parts: ReviewRecord[][] = []
  for (const key of Object.keys(items)) if (key.startsWith(prefix)) parts.push(ofList(key, key.slice(prefix.length), items[key]))
  const was = chats.get(chatId)
  if (was && was.parts.length === parts.length && was.parts.every((p, i) => p === parts[i])) return was.all
  const all = parts.every((p) => !p.length) ? NONE : parts.flat().sort((a, b) => a.ts - b.ts)
  chats.set(chatId, { parts, all })
  return all
}
