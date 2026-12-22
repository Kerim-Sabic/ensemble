// Requests to the person, on disk before they are on screen.
//
// A transcript is written in the background, so for a moment a request could be seen (and even
// answered) while the disk still knew nothing of it: a forced exit in that moment lost it (4 of 16
// tries in a prototype test of version 8). Writing the whole transcript first would stop the app for
// as long as a long chat takes to write, at every single request. So each open request is also a small
// file of its own, written and synced before the window hears of it, written again with its answer
// before the agent hears that, and removed once the transcript that holds the answer is on disk.
import fs from 'node:fs'
import path from 'node:path'
import { isAsk, type AskItem } from '@shared/asks'
import type { Item } from '@shared/types'
import { readJson, removeJson, writeJson } from './util'

interface Entry {
  accountId: string
  item: AskItem
}

const folder = (dataDir: string, chatId: string): string => path.join(dataDir, 'chats', chatId, 'asks')
const NAME = /^[\w-]+\.json$/

/** Whether this agent has a request on disk here: enough to know the chat was mid-work even if nothing else was saved. */
export function hasAsks(dataDir: string, chatId: string, accountId: string): boolean {
  return entries(folder(dataDir, chatId)).some((e) => e.entry.accountId === accountId)
}

function entries(dir: string): { file: string; entry: Entry }[] {
  let names: string[]
  try {
    names = fs.readdirSync(dir)
  } catch {
    return []
  }
  const out: { file: string; entry: Entry }[] = []
  // A request is whole from its first save: one cut before the swap is read from its synced temporary copy.
  const files = new Set(names.flatMap((n) => {
    const base = /^([\w-]+\.json)(?:\.|$)/.exec(n)?.[1]
    return base && NAME.test(base) ? [base] : []
  }))
  for (const n of files) {
    const file = path.join(dir, n)
    const entry = readJson<Entry | null>(file, null)
    if (entry && typeof entry.accountId === 'string' && entry.item && isAsk(entry.item as Item)) out.push({ file, entry })
  }
  return out.sort((a, b) => a.entry.item.ts - b.entry.item.ts)
}

export class AskJournal {
  private readonly dir: string

  constructor(dataDir: string, chatId: string, private readonly accountId: string) {
    this.dir = folder(dataDir, chatId)
  }

  private file(requestId: string): string {
    return path.join(this.dir, `${requestId.replace(/[^\w-]/g, '')}.json`)
  }

  /** The request as it stands now, on disk when this returns. False when the disk refused it (it is shown all the same). */
  put(item: AskItem): boolean {
    return writeJson(this.file(item.requestId), { accountId: this.accountId, item } satisfies Entry)
  }

  drop(requestId: string): void {
    try {
      removeJson(this.file(requestId))
    } catch {
      /* held by another program: the transcript has the answer, and that is what counts at the next start */
    }
  }

  /** This agent's requests that were still open, or answered a moment before, when the app last closed. */
  left(): AskItem[] {
    return entries(this.dir).filter((e) => e.entry.accountId === this.accountId).map((e) => e.entry.item)
  }
}
