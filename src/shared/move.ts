// "Move to another chat": what a message sent to the wrong chat set off, when moving it is offered, which chats it
// may have been meant for, and what the person is told. Pure, for scripts/checks/away85.ts.
import type { Attachment, Chat, Item, MovedMessage, Task } from './types'

type UserItem = Extract<Item, { kind: 'user' }>

// ───────────── what a message set off ─────────────
// Every turn, part, goal and loop carries `cause`: the ids of the person's messages it is there for, handed on from
// whoever started it (Hub.causeOf). Work nobody's message is behind carries an id of its own. So what a message set off
// is known, never guessed from when things happened or in which order.

/** The one id a message is known by, also in the copy a later lead was given. */
export const rootOf = (row: Pick<UserItem, 'id' | 'copyOf'>): string => row.copyOf ?? row.id

/** There for this message and for nothing else. One the person took back or moved as well (`gone`) does not count as something else. */
export const onlyFor = (cause: string[] | undefined, id: string, gone: ReadonlySet<string>): boolean => !!cause?.includes(id) && cause.every((x) => x === id || gone.has(x))

/** Messages that are not wanted here any more. */
export const goneOf = (rows: Item[]): Set<string> => new Set(rows.flatMap((i) => (i.kind === 'user' && i.withdrawn ? [rootOf(i)] : [])))

export interface MoveWork {
  /** Who is at work now, and on what. */
  agents: { id: string; cause?: string[]; taskId?: string | null }[]
  tasks: Pick<Task, 'id' | 'status' | 'cause' | 'waitingOn'>[]
  goal?: Pick<NonNullable<Chat['goal']>, 'id' | 'status' | 'cause'> | null
  loops?: Pick<NonNullable<Chat['loops']>[number], 'id' | 'status' | 'cause'>[]
  gone: ReadonlySet<string>
}

export interface MoveScope {
  agents: string[]
  tasks: string[]
  goal: string | null
  loops: string[]
  /** Something is there for this message and for something else too. It goes on. */
  shared: boolean
}

/** What stops when a message leaves: only what is there for it alone. */
export function moveScope(id: string, w: MoveWork): MoveScope {
  const mine = (cause: string[] | undefined): boolean => onlyFor(cause, id, w.gone)
  const open = w.tasks.filter((t) => t.status === 'queued' || t.status === 'running')
  let tasks = open.filter((t) => mine(t.cause))
  // A part that something else is lined up behind has to finish, or that would fall with it.
  for (let n = -1; n !== tasks.length; ) {
    n = tasks.length
    tasks = tasks.filter((t) => !open.some((o) => !tasks.includes(o) && o.waitingOn?.includes(t.id)))
  }
  const ids = new Set(tasks.map((t) => t.id))
  const agents = w.agents.filter((a) => mine(a.cause) && (!a.taskId || ids.has(a.taskId))).map((a) => a.id)
  const goal = w.goal && (w.goal.status === 'active' || w.goal.status === 'paused') && mine(w.goal.cause) ? w.goal.id : null
  const loops = (w.loops || []).filter((l) => l.status !== 'done' && mine(l.cause)).map((l) => l.id)
  const has = (cause: string[] | undefined): boolean => !!cause?.includes(id)
  const shared = w.agents.some((a) => has(a.cause) && !agents.includes(a.id)) || open.some((t) => has(t.cause) && !ids.has(t.id)) || (w.goal?.status === 'active' && has(w.goal.cause) && !goal) || false
  return { agents, tasks: [...ids], goal, loops, shared }
}

/** Whether there is anything to stop. */
export const stopsAny = (s: MoveScope): boolean => s.agents.length > 0 || s.tasks.length > 0 || !!s.goal || s.loops.length > 0

/** How long after sending the offer stands beside the message without being looked for. */
export const MOVE_SHOWN_MS = 60_000
/** And how long it can still be found there, once nothing is running for it any more. */
export const MOVE_KEPT_MS = 30 * 60_000

/** Moving a message is not offered yet: a crash while the last chat is being deleted can still push out another project's draft. The rest of it stays and is checked. */
export const MOVE_OFFERED: boolean = false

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

/** What moving will do, said before it is done. `changed`: files changed here since the message. `shared`: work that is also there for something else. */
export function moveWill(i: { name: string; waiting: boolean; shared: boolean; busy: boolean; tasks: number; changed: number }): string {
  if (i.waiting) return `${i.name} has not read it yet, so nothing was done with it here.`
  const kept = i.changed ? ` ${i.changed === 1 ? 'One file' : `${i.changed} files`} already changed here since you sent it ${i.changed === 1 ? 'stays' : 'stay'} as ${i.changed === 1 ? 'it is' : 'they are'}.` : ' Work already done here stays.'
  if (!i.busy && !i.tasks) return i.shared ? `The work under way here is also for something else, so it goes on. Stop it yourself if you want to.${kept}` : `${i.name} has already answered it.${kept}`
  return `${i.name} stops working on it here${i.tasks ? `, and ${i.tasks === 1 ? 'the part' : `the ${i.tasks} parts`} handed to teammates ${i.tasks === 1 ? 'is' : 'are'} called off` : ''}.${i.shared ? ' What is also for something else goes on.' : ''}${kept}`
}

/** The note once the chat it went to has been deleted: whatever was still a draft there went on to a new chat. */
export const goneNote = (note: string): string => note.replace(/^It is a draft there\./, 'That chat has been deleted since. If you had not sent it, it is now a draft for a new chat.')

/** What became of it, for the small note that stays in its place. */
export function movedNote(how: MovedMessage['how'], tasks: number, missing: string[], shared = false): string {
  const files = missing.length ? ` ${missing.length === 1 ? `${missing[0]} is` : `${missing.length} files are`} no longer on this computer and did not go along.` : ''
  if (how === 'unread') return `It is a draft there. Nothing was done with it here.${files}`
  if (how === 'joined') return `It is a draft there. The work under way here is also for something else, so it goes on.${files}`
  return `It is a draft there.${how === 'stopped' ? ` The work on it here was stopped${tasks ? `, and ${tasks === 1 ? 'the part' : `the ${tasks} parts`} handed to teammates called off` : ''}.${shared ? ' What is also for something else goes on.' : ''}` : ''} What was already done here stays.${files}`
}
