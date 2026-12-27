// What the app joined by itself, kept with the chat it was for, so that it can be looked at. It goes when the chat goes.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { joinedWords, type JoinedFile, type JoinedOnce } from '@shared/joins'
import type { Timeline } from '@shared/time'

const KEPT = 40
const fileOf = (dataDir: string, chatId: string): string => path.join(dataDir, 'chats', chatId, 'joins', 'list.json')

export function joinsOf(dataDir: string, chatId: string): JoinedOnce[] {
  try {
    const all = JSON.parse(fs.readFileSync(fileOf(dataDir, chatId), 'utf8')) as JoinedOnce[]
    return Array.isArray(all) ? all : []
  } catch { return [] }
}

/** Answers with what it is known by; nothing when there was no room to write it down: the work is in all the same. */
export function keepJoin(dataDir: string, chatId: string, files: JoinedFile[]): string | undefined {
  const file = fileOf(dataDir, chatId)
  const one: JoinedOnce = { id: `b${randomUUID().slice(0, 8)}`, at: Date.now(), words: joinedWords(files.map((f) => f.file)), files }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(`${file}.tmp`, JSON.stringify([...joinsOf(dataDir, chatId), one].slice(-KEPT)))
    fs.renameSync(`${file}.tmp`, file)
    return one.id
  } catch (e) {
    console.error('[joins]', (e as Error).message)
    return undefined
  }
}

/** The moments in which something was joined say so. What was joined on the way belongs to the moment after it: a piece of a job goes into the job's result first. */
export function withJoins(line: Timeline, all: JoinedOnce[]): Timeline {
  if (!all.length) return line
  const came = line.moments.filter((m) => m.kind !== 'start').sort((a, b) => a.at - b.at)
  const at = new Map<string, JoinedOnce[]>()
  for (const j of all) {
    // Written down on the way to the moment, or right after it.
    const next = came.find((c) => c.at >= j.at), last = came.findLast((c) => c.at < j.at && j.at - c.at < 3_000)
    const m = last && (!next || j.at - last.at < next.at - j.at) ? last : next
    if (m) at.set(m.id, [...(at.get(m.id) || []), j])
  }
  if (!at.size) return line
  return { ...line, moments: line.moments.map((m) => { const j = at.get(m.id); return j ? { ...m, both: { id: j[j.length - 1].id, words: joinedWords([...new Set(j.flatMap((x) => x.files.map((f) => f.file)))]) } } : m }) }
}
