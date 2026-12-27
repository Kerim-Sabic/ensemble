// The conversations of the scripted team: invented sizes, and presses that change them.
import { packedWords, unpackedWords, type RecordsDid, type RecordsView } from '@shared/records'
import type { Records } from './records'

const GB = 1024 ** 3
const DAY = 86_400_000

export type RecordsLike = Pick<Records, 'view' | 'pack' | 'unpackAll' | 'setDays' | 'note' | 'gone' | 'back' | 'keep' | 'close'>

export function demoRecords(changed: () => void): RecordsLike {
  const now = Date.now()
  const v: RecordsView = {
    days: 14, more: 11, base: 0.6 * GB, work: null,
    chats: [
      { title: 'Trade fair stand', bytes: 2.4 * GB, n: 9, state: 'old', used: now - 23 * DAY },
      { title: 'Northwind shop', bytes: 1.9 * GB, n: 6, state: 'open', used: now - 0.2 * DAY },
      { title: 'Deleted chats', bytes: 1.3 * GB, n: 14, state: 'gone', used: now - 19 * DAY },
      { title: 'Wedding film', bytes: 0.8 * GB, n: 4, state: 'open', used: now - 6 * DAY },
    ],
    open: { bytes: 3.6 * GB, n: 31 }, ready: { bytes: 3.7 * GB, n: 23 }, packed: { bytes: 0, n: 0, was: 0 }, other: { bytes: 1.1 * GB, n: 17 }, month: { bytes: 0.21 * GB, n: 6, out: 0 },
  }
  const over = v.chats.filter((c) => c.state !== 'open')
  const done = (words: string): RecordsDid => {
    changed()
    return { ok: true, words }
  }
  return {
    view: async () => structuredClone(v),
    pack: async () => {
      const { bytes, n } = v.ready
      Object.assign(v, { packed: { bytes: v.packed.bytes + bytes / 3, n: v.packed.n + n, was: v.packed.was + bytes }, ready: { bytes: 0, n: 0 }, chats: v.chats.filter((c) => !over.includes(c)) })
      return done(packedWords(n, bytes, bytes / 3, []))
    },
    unpackAll: async () => {
      const { n, was } = v.packed
      Object.assign(v, { packed: { bytes: 0, n: 0, was: 0 }, ready: { bytes: was, n }, chats: [...over, ...v.chats].sort((a, b) => b.bytes - a.bytes) })
      return done(unpackedWords(n, was))
    },
    setDays: (days) => {
      v.days = days
      changed()
    },
    note: () => undefined,
    gone: () => undefined,
    back: async () => undefined,
    keep: async () => 0,
    close: async () => undefined,
  }
}
