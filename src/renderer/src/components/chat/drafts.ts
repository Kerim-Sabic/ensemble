// What you were typing, kept per chat and per project. Pure apart from the storage it is given, so
// scripts/checks/continuity.ts can hold it without a window.
//
// A chat's draft lives under its id. A new chat's draft lives under the project it will be started in
// ("new:" and the folder), so a message and files written for one project never show up, ready to send,
// when a new chat opens on another. Picking another folder for the message being written takes the
// message along (carry); opening a new chat elsewhere does not.
//
// Beside what is in the box, a slot can hold messages set aside: one that did not send, or the draft a
// folder already had when another message was carried into it. They are never sent and never joined with
// anything by themselves; the message box shows them with "Put it back" (which swaps, so nothing is lost)
// and "Discard".

import type { Attachment, OpenMove } from '@shared/types'
import { NO_EXTRAS, type Extras } from './composer/extras'

/** A moved message that is in this draft (src/main/moves.ts): which move, and the folder it goes on in should its chat be deleted. */
export interface MoveTag { id: string; cwd: string }

/** A message kept beside the box: it did not send ('failed'), a folder pick moved another message onto it ('earlier'), or it was sent to another chat by mistake and brought here ('moved'). */
export type Aside = { moves?: MoveTag[]; text: string; attachments: Attachment[]; extras: Extras; at: number; why: 'failed' | 'earlier' | 'moved' }

export type Draft = {
  /** Moved messages in the box. The main process keeps each of them until it hears that they have arrived. */
  moves?: MoveTag[]
  text: string
  attachments: Attachment[]
  extras: Extras
  undo: string | null
  /** When it last changed. Missing on drafts saved before this was kept. */
  at?: number
  /** For a new chat's draft: the folder it is for, as picked (the slot holds it only in compared form). */
  cwd?: string | null
  /** Messages kept beside the box, newest last. */
  aside?: Aside[]
}

export const DRAFTS_KEY = 'ensemble.drafts'
/** Enough for every chat anyone is in the middle of; the oldest go first. One that holds a moved message is never counted out. */
export const DRAFTS_KEPT = 60
/** Messages set aside in one slot at most; the oldest go first. Moved messages come on top: this may be the only place they still are. */
export const ASIDE_KEPT = 5
/** The one slot every new chat shared before drafts were kept per project. */
export const LEGACY_NEW = 'new'

/** A folder in the form two paths to it compare equal in. */
export function pathKey(path: string, windows: boolean): string {
  return windows ? path.replaceAll('/', '\\').replace(/\\+$/, '').toLowerCase() : path.replace(/\/+$/, '') || '/'
}

/** The slot of a new chat's draft for a folder. */
export const newSlot = (cwd: string | null | undefined, windows: boolean): string => `new:${cwd ? pathKey(cwd, windows) : ''}`
export const isNewSlot = (slot: string): boolean => slot.startsWith('new:')

/** Words, files, or a goal, loop or way of working set up in the box itself. */
export const hasBox = (d: Pick<Draft, 'text' | 'attachments' | 'extras'> | undefined): boolean =>
  !!d && (!!d.text.trim() || d.attachments.length > 0 || d.extras.kind !== null || d.extras.mode !== 'chat' || d.extras.ultra || !!d.extras.pace || !!d.extras.readyIn)

/** Something worth keeping: what is in the box, or a message set aside. */
export const worthKeeping = (d: Draft | undefined): d is Draft => !!d && (hasBox(d) || !!d.aside?.length)

/** A message that was moved here from another chat, wherever in the slot it is. It was taken out of the chat it came from, so no limit may drop it. */
const isMoved = (p: { moves?: MoveTag[] } | undefined): boolean => !!p?.moves?.length
export const holdsMoved = (d: Draft | undefined): boolean => isMoved(d) || !!d?.aside?.some(isMoved)

/** The newest `most`, and every one that must stay. */
function newest<T>(list: T[], most: number, stays: (x: T) => boolean): T[] {
  let over = list.filter((x) => !stays(x)).length - most
  return list.filter((x) => stays(x) || over-- <= 0)
}
const newestAside = (list: Aside[]): Aside[] => newest(list, ASIDE_KEPT, isMoved)

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

export interface Drafts {
  get(slot: string): Draft | undefined
  /** A new chat's draft, taking over the one shared slot of earlier versions the first time a project asks (and keeping that project's folder). */
  load(slot: string, cwd?: string | null): Draft | undefined
  /** What is in the box. Messages set aside in the slot stay as they are unless `d.aside` is given. */
  set(slot: string, d: Draft): void
  /** Empties the box after it was sent; messages set aside stay. */
  clearBox(slot: string): void
  delete(slot: string): void
  /**
   * The message being written moves with an explicit folder pick. When the folder already has a draft of its
   * own, that draft is set aside in the folder ('kept-both'): never joined, so two projects' files never end up
   * in one message and each keeps its own options.
   */
  carry(from: string, to: string, cwd: string | null): 'none' | 'moved' | 'kept-both'
  /** Keeps a message beside the box of a slot (a send that failed after the person moved on, for example). */
  setAside(slot: string, a: Omit<Aside, 'at'> & { at?: number }, cwd?: string | null): void
  /** Takes one message set aside out of its slot. */
  takeAside(slot: string, index: number): Aside | undefined
  /** Throws one away for good. */
  discardAside(slot: string, index: number): void
  /** Whether a moved message is in any draft. */
  holds(move: string): boolean
  /** These have been sent: what is left of them here was read back from before a crash. */
  dropSent(moves: string[]): void
  /** The chat of this slot is deleted: moved messages in it go on as drafts for a new chat in the folder they came from. The rest goes with the chat. */
  chatGone(slot: string, slotOf: (cwd: string) => string): void
  /**
   * The same for every slot that holds a moved message and whose chat is not among these any more: the app ended
   * before this window got to hear that it was deleted. Returns which moved messages went on from there.
   */
  rehome(chats: string[], slotOf: (cwd: string) => string): string[]
  /** Told which moved messages the person emptied or discarded. */
  onGone(fn: (moves: string[]) => void): void
  /** Every draft worth keeping, newest first. */
  list(): [string, Draft][]
  /** Which slots hold something worth keeping and how many messages each has set aside, as text that changes only when that does. */
  signature(): string
  subscribe(fn: () => void): () => void
  /** Told on every change to any draft's words. For what has to follow the box word by word (a passage a live answer put there). */
  follow(fn: () => void): () => void
  save(now?: boolean): void
}

const tagsOf = (raw: unknown): { moves?: MoveTag[] } => {
  const tags = Array.isArray(raw) ? raw.filter((m): m is MoveTag => !!m && typeof m.id === 'string' && typeof m.cwd === 'string') : []
  return tags.length ? { moves: tags } : {}
}

const asideOf = (raw: unknown): Aside[] | undefined => {
  if (!Array.isArray(raw)) return undefined
  const out = raw
    .filter((a): a is Partial<Aside> => !!a && typeof a === 'object')
    .map((a) => ({
      text: typeof a.text === 'string' ? a.text : '',
      attachments: Array.isArray(a.attachments) ? a.attachments : [],
      extras: { ...NO_EXTRAS, ...a.extras },
      at: typeof a.at === 'number' ? a.at : 0,
      why: a.why === 'earlier' || a.why === 'moved' ? a.why : ('failed' as const),
      ...tagsOf(a.moves),
    }))
    .filter((a) => hasBox(a))
  return out.length ? out : undefined
}

function read(storage: Storage | null): Map<string, Draft> {
  try {
    const raw = JSON.parse(storage?.getItem(DRAFTS_KEY) || '{}') as Record<string, Partial<Draft>>
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return new Map()
    return new Map(
      Object.entries(raw)
        .filter(([, d]) => d && typeof d === 'object')
        .map(([slot, d]) => {
          const aside = asideOf(d.aside)
          return [
            slot,
            {
              text: typeof d.text === 'string' ? d.text : '',
              attachments: Array.isArray(d.attachments) ? d.attachments : [],
              extras: { ...NO_EXTRAS, ...d.extras },
              undo: null,
              ...(typeof d.at === 'number' ? { at: d.at } : {}),
              ...(typeof d.cwd === 'string' ? { cwd: d.cwd } : {}),
              ...tagsOf(d.moves),
              ...(aside ? { aside } : {}),
            },
          ]
        }),
    )
  } catch {
    // Unreadable or unavailable storage: start empty, and keep drafts for as long as the window is open.
    return new Map()
  }
}

const EMPTY_BOX = { text: '', attachments: [] as Attachment[], extras: NO_EXTRAS, undo: null, moves: undefined }

export function createDrafts(storage: Storage | null, opts: { now?: () => number; schedule?: (fn: () => void, ms: number) => unknown; cancel?: (t: unknown) => void } = {}): Drafts {
  const now = opts.now || Date.now
  const schedule = opts.schedule || ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const cancel = opts.cancel || ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>))
  const map = read(storage)
  const listeners = new Set<() => void>()
  const followers = new Set<() => void>()
  let saving: unknown = null
  // Bumped on every change to what is set aside, so a swap (one out, one in) is seen even when the count is the same.
  let asideRev = 0
  const signatureOf = (): string =>
    `${asideRev}|` +
    [...map]
      .filter(([, d]) => worthKeeping(d))
      .map(([slot, d]) => `${slot}\u0001${hasBox(d) ? 1 : 0}\u0001${d.aside?.length || 0}`)
      .sort()
      .join('\n')
  let sig = signatureOf()
  const changed = (): void => {
    const next = signatureOf()
    if (next === sig) return
    sig = next
    for (const fn of [...listeners]) fn()
  }
  const write = (): void => {
    saving = null
    // A Map keeps the order things were last set in, so the newest are at the end.
    const kept = newest([...map].filter(([, d]) => worthKeeping(d)), DRAFTS_KEPT, ([, d]) => holdsMoved(d))
    try {
      storage?.setItem(
        DRAFTS_KEY,
        JSON.stringify(
          Object.fromEntries(
            kept.map(([slot, d]) => [slot, { text: d.text, attachments: d.attachments, extras: d.extras, ...(d.at ? { at: d.at } : {}), ...(d.cwd ? { cwd: d.cwd } : {}), ...(d.moves?.length ? { moves: d.moves } : {}), ...(d.aside?.length ? { aside: d.aside } : {}) }]),
          ),
        ),
      )
    } catch {
      // Storage full or unavailable: drafts still last until the window closes.
    }
  }
  const save = (immediately = false): void => {
    if (saving !== null) cancel(saving)
    saving = null
    if (immediately) write()
    else saving = schedule(write, 400)
  }
  let tell: (moves: string[]) => void = () => undefined
  const gone = (tags: MoveTag[] | undefined): void => {
    const ids = (tags || []).map((m) => m.id).filter((id) => !api.holds(id))
    if (ids.length) tell(ids)
  }
  /** Puts a slot's draft back at the end of the order (newest), or drops it when nothing in it is worth keeping. */
  const put = (slot: string, d: Draft): void => {
    const was = map.get(slot)?.text
    map.delete(slot)
    if (worthKeeping(d)) map.set(slot, d)
    if ((was || '') !== d.text) for (const fn of [...followers]) fn()
  }
  /** Moved messages of a slot nobody can open any more go on as drafts for a new chat, each in the folder it came from. */
  const goOn = (was: Draft, slotOf: (cwd: string) => string): string[] => {
    const parts = [was, ...(was.aside || [])].filter((p) => isMoved(p) && hasBox(p))
    for (const p of parts) {
      const cwd = p.moves![0].cwd
      api.setAside(slotOf(cwd), { text: p.text, attachments: p.attachments, extras: p.extras, moves: p.moves, why: 'moved' }, cwd)
    }
    return parts.flatMap((p) => p.moves!.map((m) => m.id))
  }
  const api: Drafts = {
    get: (slot) => map.get(slot),
    load(slot, cwd) {
      const have = map.get(slot)
      if (have || !isNewSlot(slot)) return have
      const legacy = map.get(LEGACY_NEW)
      if (!worthKeeping(legacy)) return undefined
      // Earlier versions kept one draft for every new chat: it belongs to whichever project asks first, and keeps
      // that project's folder, so Continue working can still offer it after the person moves on without typing.
      const adopted = { ...legacy, ...(cwd ? { cwd } : {}) }
      map.delete(LEGACY_NEW)
      map.set(slot, adopted)
      save()
      // Asked for while the message box first draws: the lists that follow drafts hear of it just after.
      queueMicrotask(changed)
      return adopted
    },
    set(slot, d) {
      // A draft goes to the end of the order when it changes, so the ones touched last are kept.
      const was = map.get(slot)
      const fresh = hasBox(d) && (!was || was.text !== d.text || was.attachments !== d.attachments || was.extras !== d.extras)
      put(slot, { ...d, at: fresh ? now() : d.at ?? was?.at, aside: d.aside ?? was?.aside, cwd: d.cwd ?? was?.cwd, moves: hasBox(d) ? d.moves ?? was?.moves : undefined })
      save()
      changed()
      // Emptied by hand: the person does not want it any more.
      if (!hasBox(d)) gone(was?.moves)
    },
    clearBox(slot) {
      const was = map.get(slot)
      if (!was) return
      put(slot, { ...was, ...EMPTY_BOX })
      save()
      changed()
    },
    delete(slot) {
      if (!map.delete(slot)) return
      save()
      changed()
    },
    carry(from, to, cwd) {
      if (from === to) return 'none'
      const src = map.get(from)
      if (!src || !hasBox(src)) return 'none'
      const dst = map.get(to)
      // What was set aside in the old folder stays there: it belongs to that project.
      put(from, { ...src, ...EMPTY_BOX })
      const collide = !!dst && hasBox(dst) && !sameMessage(dst, src)
      // The same message twice becomes one, which then stands for both.
      const moves = [...(src.moves || []), ...(collide ? [] : dst?.moves || [])]
      const box = { text: src.text, attachments: src.attachments, extras: src.extras, undo: src.undo, moves: moves.length ? moves : undefined }
      const aside = newestAside([...(dst?.aside || []), ...(collide ? [{ text: dst!.text, attachments: dst!.attachments, extras: dst!.extras, at: dst!.at ?? now(), why: 'earlier' as const, ...(dst!.moves ? { moves: dst!.moves } : {}) }] : [])])
      put(to, { ...box, cwd, at: now(), ...(aside.length ? { aside } : {}) })
      if (collide) asideRev++
      save()
      changed()
      return collide ? 'kept-both' : 'moved'
    },
    setAside(slot, a, cwd) {
      if (!hasBox(a)) return
      const was = map.get(slot)
      const all = [...(was?.aside || []), { ...a, at: a.at ?? now() }]
      // A message the person carries here themselves pushes nothing out that already waits here.
      const aside = a.why === 'moved' ? all : newestAside(all)
      put(slot, { ...(was || EMPTY_BOX), ...(cwd && !was?.cwd ? { cwd } : {}), aside, at: was?.at ?? now() })
      asideRev++
      save()
      changed()
    },
    takeAside(slot, index) {
      const was = map.get(slot)
      const one = was?.aside?.[index]
      if (!was || !one) return undefined
      const aside = was.aside!.filter((_, i) => i !== index)
      put(slot, { ...was, aside: aside.length ? aside : undefined })
      asideRev++
      save()
      changed()
      return one
    },
    discardAside(slot, index) {
      gone(api.takeAside(slot, index)?.moves)
    },
    holds: (move) => [...map.values()].some((d) => d.moves?.some((m) => m.id === move) || d.aside?.some((a) => a.moves?.some((m) => m.id === move))),
    dropSent(moves) {
      const over = (p: { moves?: MoveTag[] }): boolean => !!p.moves?.length && p.moves.every((m) => moves.includes(m.id))
      for (const [slot, d] of [...map]) {
        const aside = d.aside?.filter((a) => !over(a))
        if (!over(d) && aside?.length === d.aside?.length) continue
        put(slot, { ...d, ...(over(d) ? EMPTY_BOX : {}), aside: aside?.length ? aside : undefined })
        asideRev++
      }
      save()
      changed()
    },
    chatGone(slot, slotOf) {
      const was = map.get(slot)
      if (!was) return
      map.delete(slot)
      goOn(was, slotOf)
      save(true)
      changed()
    },
    rehome(chats, slotOf) {
      const went: string[] = []
      for (const [slot, was] of [...map]) {
        if (isNewSlot(slot) || chats.includes(slot) || !holdsMoved(was)) continue
        // What was never moved goes with its chat: kept where nobody can open it, it would push out a draft of a chat
        // that exists. With no chats at all it can push out none, and the list may have been lost: then it stays.
        map.delete(slot)
        const aside = was.aside?.filter((a) => !isMoved(a))
        if (!chats.length) put(slot, { ...was, ...(isMoved(was) ? EMPTY_BOX : {}), aside: aside?.length ? aside : undefined })
        went.push(...goOn(was, slotOf))
      }
      if (went.length) {
        save(true)
        changed()
      }
      return went
    },
    onGone: (fn) => void (tell = fn),
    list: () =>
      [...map]
        .filter(([, d]) => worthKeeping(d))
        .reverse()
        .sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)),
    signature: () => sig,
    subscribe(fn) {
      listeners.add(fn)
      return () => void listeners.delete(fn)
    },
    follow(fn) {
      followers.add(fn)
      return () => void followers.delete(fn)
    },
    save,
  }
  return api
}

/**
 * Where a passage a live answer put into a message still stands as it was put: word for word, up to the end of its
 * line. Words of the person's may stand before it ("Thanks! "); once they write on behind it, it is their sentence. -1
 * when it is not there.
 */
export function passageAt(text: string, was: string): number {
  for (let at = was ? text.indexOf(was) : -1; at >= 0; at = text.indexOf(was, at + 1))
    if ((!at || /\s/.test(text[at - 1])) && /^[ \t]*(?:\n|$)/.test(text.slice(at + was.length))) return at
  return -1
}

/**
 * A message with one passage in it changed: `was`, exactly as a live answer put it there, becomes `now`, or goes when
 * that is empty. Every other word stays, and so does the whole message when the passage does not stand in it as it was put.
 */
export function withPassage(text: string, was: string, now: string): string {
  const at = passageAt(text, was)
  if (at < 0) return text
  if (now) return text.slice(0, at) + now + text.slice(at + was.length)
  return [text.slice(0, at).trimEnd(), text.slice(at + was.length).trimStart()].filter(Boolean).join('\n\n')
}

// The same words can mean a single request in one folder and a scheduled loop in another.
const sameMessage = (a: Draft, b: Draft): boolean =>
  a.text === b.text && JSON.stringify(a.extras) === JSON.stringify(b.extras) && JSON.stringify(a.attachments) === JSON.stringify(b.attachments)

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** The window's drafts. */
export const drafts = createDrafts(browserStorage())
if (typeof window !== 'undefined') window.addEventListener('beforeunload', () => drafts.save(true))

/** The first line of a message, for a row that names it. */
export function draftLine(d: Pick<Draft, 'text' | 'attachments' | 'aside'>, max = 90): string {
  const line = d.text.trim().split(/\r?\n/).find((l) => l.trim())?.trim() || ''
  if (line) return line.length > max ? `${line.slice(0, max - 1)}…` : line
  if (d.attachments.length) return `${d.attachments.length} ${d.attachments.length === 1 ? 'file' : 'files'}`
  const kept = d.aside?.[d.aside.length - 1]
  if (kept) return (kept.why === 'failed' ? 'Did not send: ' : kept.why === 'moved' ? 'Moved here: ' : 'Kept aside: ') + draftLine({ ...kept, aside: undefined }, max - 14)
  return 'Options set, no words yet'
}

/**
 * What the message box does when its slot changes: carry the message along (the person picked another folder for
 * the new chat they are writing), or show the new slot's own draft (a chat was opened, or a new chat on another
 * project). Only the newest folder pick, and only from one new chat's project to another, carries; the caller
 * marks every pick as seen on every change of slot, so an old pick never carries a later switch.
 */
export function onSlotChange(from: string, to: string, pick: { seq: number; from: string | null; to: string | null } | null, handled: number, windows: boolean): 'carry' | 'load' {
  if (!pick || pick.seq === handled || !isNewSlot(from) || !isNewSlot(to)) return 'load'
  return newSlot(pick.from, windows) === from && newSlot(pick.to, windows) === to ? 'carry' : 'load'
}

/** Puts a message moved from another chat where it goes, unsent: into the box where that is free. A draft already there keeps it, and the message waits just above. */
export function placeMoved(d: Drafts, m: OpenMove, slotOf: (cwd: string) => string): { slot: string; how: 'box' | 'beside' } {
  const slot = m.to ?? slotOf(m.cwd)
  const beside = hasBox(d.get(slot))
  const piece = { text: m.text, attachments: m.files, extras: NO_EXTRAS, moves: [{ id: m.id, cwd: m.cwd }] }
  if (beside) d.setAside(slot, { ...piece, why: 'moved' }, m.to ? null : m.cwd)
  else d.set(slot, { ...piece, undo: null, ...(m.to ? {} : { cwd: m.cwd }) })
  d.save(true)
  return { slot, how: beside ? 'beside' : 'box' }
}

/**
 * When the window opens: moved messages the main process still keeps, against the drafts the window kept. One has
 * arrived ('kept') when it was read back from a slot the person can open: a chat that exists, or a new chat. One in
 * the slot of a deleted chat goes on to a new chat first, whether or not the main process still keeps it, and one that
 * is nowhere (the app ended before the window's storage was written) is put where it was going. Both of those are only
 * 'placed': the main process keeps them until a later start has read them back. When the list of chats could not be
 * read (null) no chat counts as deleted and no draft as arrived: everything stays as it is until it can be.
 */
export function settleMoved(d: Drafts, { open, sent }: { open: OpenMove[]; sent: string[] }, slotOf: (cwd: string) => string, chats: string[] | null): { kept: string[]; placed: string[] } {
  if (sent.length) d.dropSent(sent)
  const went = chats ? d.rehome(chats, slotOf) : []
  const kept = chats ? open.filter((m) => d.holds(m.id) && !went.includes(m.id)).map((m) => m.id) : []
  const lost = open.filter((m) => !d.holds(m.id))
  for (const m of lost) placeMoved(d, { ...m, to: m.to && chats?.includes(m.to) ? m.to : null }, slotOf)
  return { kept, placed: [...went, ...lost.map((m) => m.id)] }
}

/**
 * Where a failed message goes back to: the chat that was made for it, if any, or the slot it was written in. When that
 * chat has been deleted in the meantime nobody could open it there, so it waits for a new chat instead.
 */
export function failedTarget(sentFrom: string, created: string | null, gone?: { chats: string[]; slot: string }): string {
  const back = created || sentFrom
  return gone && !created && !isNewSlot(back) && !gone.chats.includes(back) ? gone.slot : back
}

/**
 * How a message that did not send comes back: straight into the box when the person is still looking at the slot
 * it was written in and has not typed anything since; otherwise beside that slot's box, never over newer typing
 * and never into another chat or project.
 */
export function restoreMode(target: string, showing: string | null, boxHasContent: boolean): 'box' | 'aside' {
  return target === showing && !boxHasContent ? 'box' : 'aside'
}
