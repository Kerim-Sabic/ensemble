/** What the agents' own programs keep of every conversation, for the storage page. Sizes and names of chats, never a word of what was said. */
import { sizeWords } from './work-copies'

/** How long a chat rests before its conversations are offered for packing. Claude Code deletes its own after 30 days, packed ones it leaves alone. */
export const RECORD_DAYS = [7, 14, 30, 90]
export const DEFAULT_RECORD_DAYS = 14

/** `open`: the chat may go on any time. `old`: nothing happened in it for the person's days. `gone`: deleted here. */
export type RecordState = 'open' | 'old' | 'gone'

export interface RecordRow { title: string; bytes: number; /** Conversations: one per agent, and earlier ones. */ n: number; state: RecordState; used: number }
export interface RecordSum { bytes: number; n: number }
export interface RecordsView {
  days: number
  /** The largest chats. */
  chats: RecordRow[]
  more: number
  /** Of chats that are open, or not quiet yet: they stay as they are. */
  open: RecordSum
  /** Offered: of deleted chats, and of finished ones older than `days`. */
  ready: RecordSum
  /** Packed: what they take now, and what they took. */
  packed: RecordSum & { was: number }
  /** Not from a chat Ensemble knows: the person's own, or from a chat deleted before Ensemble kept track. */
  other: RecordSum
  /** Copies of what rests so long that Claude Code deletes it. `out`: too old and large to get one. */
  month: RecordSum & { out: number }
  /** Databases Codex keeps beside them. */
  base: number
  /** Under way. `back`: unpacking. */
  work: { back?: boolean; done: number; of: number } | null
}
export interface RecordsDid { ok: boolean; words: string }

const many = (n: number): string => `${n.toLocaleString('en-US')} ${n === 1 ? 'conversation' : 'conversations'}`

export function packedWords(n: number, was: number, now: number, left: string[]): string {
  const rest = left.length ? ` ${many(left.length)} stayed as ${left.length === 1 ? 'it is' : 'they are'}: ${[...new Set(left)].join(', ')}.` : ''
  if (!n) return left.length ? `Nothing was packed.${rest}` : 'There was nothing to pack.'
  return `Packed ${many(n)}: ${sizeWords(was)} are now ${sizeWords(now)}. They unpack by themselves when a chat goes on.${rest}`
}
export const unpackedWords = (n: number, bytes: number): string => (n ? `Unpacked ${many(n)}, ${sizeWords(bytes)}.` : 'Nothing is packed.')
export const noRoomToUnpack = (bytes: number, free: number): string => `This conversation is packed, and unpacking it takes ${sizeWords(bytes)}. Only ${sizeWords(free)} are free. Make room and send your message again. Nothing is lost.`
export const cannotUnpack = 'This conversation is packed and could not be unpacked just now. Nothing is lost: send your message again in a moment.'
