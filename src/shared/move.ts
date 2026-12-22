// "Move to another chat": what a message sent to the wrong chat set off, when moving it is offered, which chats it
// may have been meant for, and what the person is told. Pure, for scripts/checks/away85.ts.
import type { Attachment, Chat, Item, MovedMessage, Task } from './types'

type UserItem = Extract<Item, { kind: 'user' }>

type Part = Pick<Task, 'id' | 'from' | 'to' | 'status' | 'createdAt' | 'startedAt'>

/** Parts that came out of a message: handed out by whoever read it since then, and what those handed on. */
function setOff<T extends Part>(tasks: T[], readers: string[], ts: number): T[] {
  const since = tasks.filter((t) => t.createdAt >= ts)
  const mine = since.filter((t) => readers.includes(t.from))
  for (let grew = true; grew; ) {
    grew = false
    for (const t of since) {
      // Handed on by someone at work on one of these, since they began it. An older task of theirs is not this message's doing.
      if (mine.includes(t) || !mine.some((m) => m.to === t.from && t.createdAt >= (m.startedAt ?? m.createdAt))) continue
      mine.push(t)
      grew = true
    }
  }
  return mine
}

/** Those of them that are still open. */
export const movedWork = (tasks: Part[], readers: string[], ts: number): string[] =>
  setOff(tasks, readers, ts).filter((t) => t.status === 'queued' || t.status === 'running').map((t) => t.id)

/** What a goal or a loop is known by here: one the message itself set up was made in the same moment. */
type Standing = Pick<Chat, 'goal' | 'loops'>
export const goalOf = (chat: Standing, ts: number): NonNullable<Chat['goal']> | null => (chat.goal && chat.goal.status === 'active' && chat.goal.createdAt >= ts - 1000 ? chat.goal : null)
export const loopsOf = (chat: Standing, ts: number): NonNullable<Chat['loops']> => (chat.loops || []).filter((l) => l.status === 'active' && l.createdAt >= ts - 1000)

/**
 * Whether what its reader is doing now is this message's doing. Until a reply to it has ended, it is. After that only
 * when the message left something going: parts handed out, a goal, a loop. Otherwise the agent is on something else by
 * now (a teammate's question, an older loop), and moving the message must not stop that.
 */
export function stillOnIt(item: Pick<Item, 'id' | 'ts'>, list: Item[], busy: boolean, tasks: Part[], reader: string, chat: Standing): boolean {
  if (!busy) return false
  const at = list.findIndex((i) => i.id === item.id)
  if (!list.slice(at + 1).some((i) => i.kind === 'turn' && i.status === 'done')) return true
  return setOff(tasks, [reader], item.ts).length > 0 || !!goalOf(chat, item.ts) || loopsOf(chat, item.ts).length > 0
}

/** How long after sending the offer stands beside the message without being looked for. */
export const MOVE_SHOWN_MS = 60_000
/** And how long it can still be found there, once nothing is running for it any more. */
export const MOVE_KEPT_MS = 30 * 60_000

/** Whether a message can be moved: the person's own latest one here, while it waits, while it is worked on, or shortly after. */
export function canMove(item: Item, list: Item[], busy: boolean, now: number): item is UserItem {
  if (item.kind !== 'user' || item.withdrawn || item.moved || item.inputOnly || item.control || item.work) return false
  if (!item.text.trim() && !item.attachments?.length) return false
  if (item.queued || item.unsent) return true
  const at = list.findIndex((i) => i.id === item.id)
  if (at < 0 || list.slice(at + 1).some((i) => i.kind === 'user' && !i.withdrawn && !i.queued)) return false
  return busy || now - item.ts < MOVE_KEPT_MS
}

/** A file as itself: every approval that was given for the message it came with stays behind. */
export const plainFiles = (files: Attachment[] | undefined): Attachment[] => (files || []).map((a) => ({ path: a.path, name: a.name, kind: a.kind }))

const words = (s: string): string[] => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3)
const EVERY = new Set('this that with from have what when where which there their then them they your yours will would could should about into over some more make made please also just like want need work working chat page file files code'.split(' '))
const folderOf = (cwd: string): string => cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ''

/**
 * The other chats, with those the message names first: its words are looked for in each chat's title and folder.
 * Then the most recent. Nothing is guessed beyond that.
 */
export function movePlaces<C extends Pick<Chat, 'id' | 'title' | 'cwd' | 'updatedAt'>>(chats: C[], from: string, text: string, query = ''): { chat: C; named: string[] }[] {
  const said = new Set(words(text.slice(0, 4000)).filter((w) => !EVERY.has(w)))
  const here = chats.find((c) => c.id === from)
  // A word this chat has too says nothing about where the message belongs.
  const own = new Set(here ? words(`${here.title} ${folderOf(here.cwd)}`) : [])
  const q = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return chats
    .filter((c) => c.id !== from && q.every((w) => `${c.title} ${folderOf(c.cwd)}`.toLowerCase().includes(w)))
    .map((chat) => ({ chat, named: [...new Set(words(`${chat.title} ${folderOf(chat.cwd)}`))].filter((w) => said.has(w) && !own.has(w)) }))
    .sort((a, b) => b.named.length - a.named.length || b.chat.updatedAt - a.chat.updatedAt)
}

/** What moving will do, said before it is done. `changed`: files changed here since the message. */
export function moveWill(i: { name: string; waiting: boolean; joined: boolean; busy: boolean; tasks: number; changed: number }): string {
  if (i.waiting) return `${i.name} has not read it yet, so nothing was done with it here.`
  const kept = i.changed ? ` ${i.changed === 1 ? 'One file' : `${i.changed} files`} already changed here since you sent it ${i.changed === 1 ? 'stays' : 'stay'} as ${i.changed === 1 ? 'it is' : 'they are'}.` : ' Work already done here stays.'
  if (i.joined) return `${i.name} read it during a reply that was already under way. That reply goes on; stop it yourself if you want to.${kept}`
  if (!i.busy && !i.tasks) return `${i.name} has already answered it.${kept}`
  return `${i.name} stops working on it here${i.tasks ? `, and ${i.tasks === 1 ? 'the part' : `the ${i.tasks} parts`} handed to teammates ${i.tasks === 1 ? 'is' : 'are'} called off` : ''}.${kept}`
}

/** What became of it, for the small note that stays in its place. */
export function movedNote(how: MovedMessage['how'], tasks: number, missing: string[]): string {
  const files = missing.length ? ` ${missing.length === 1 ? `${missing[0]} is` : `${missing.length} files are`} no longer on this computer and did not go along.` : ''
  if (how === 'unread') return `It is a draft there. Nothing was done with it here.${files}`
  if (how === 'joined') return `It is a draft there. The reply under way here goes on.${files}`
  return `It is a draft there.${how === 'stopped' ? ` The work on it here was stopped${tasks ? `, and ${tasks === 1 ? 'the part' : `the ${tasks} parts`} handed to teammates called off` : ''}.` : ''} What was already done here stays.${files}`
}
