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

import type { Attachment } from '@shared/types'
import { NO_EXTRAS, type Extras } from './composer/extras'

/** A message kept beside the box: it did not send ('failed'), a folder pick moved another message onto it ('earlier'), or it was sent to another chat by mistake and brought here ('moved'). */
export type Aside = { text: string; attachments: Attachment[]; extras: Extras; at: number; why: 'failed' | 'earlier' | 'moved' }

export type Draft = {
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
/** Enough for every chat anyone is in the middle of; the oldest go first. */
export const DRAFTS_KEPT = 60
/** Messages set aside in one slot at most; the oldest go first. */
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
  !!d && (!!d.text.trim() || d.attachments.length > 0 || d.extras.kind !== null || d.extras.mode !== 'chat' || d.extras.ultra)

/** Something worth keeping: what is in the box, or a message set aside. */
export const worthKeeping = (d: Draft | undefined): d is Draft => !!d && (hasBox(d) || !!d.aside?.length)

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
  /** Every draft worth keeping, newest first. */
  list(): [string, Draft][]
  /** Which slots hold something worth keeping and how many messages each has set aside, as text that changes only when that does. */
  signature(): string
  subscribe(fn: () => void): () => void
  save(now?: boolean): void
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

const EMPTY_BOX = { text: '', attachments: [] as Attachment[], extras: NO_EXTRAS, undo: null }

export function createDrafts(storage: Storage | null, opts: { now?: () => number; schedule?: (fn: () => void, ms: number) => unknown; cancel?: (t: unknown) => void } = {}): Drafts {
  const now = opts.now || Date.now
  const schedule = opts.schedule || ((fn: () => void, ms: number) => setTimeout(fn, ms))
  const cancel = opts.cancel || ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>))
  const map = read(storage)
  const listeners = new Set<() => void>()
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
    const kept = [...map].filter(([, d]) => worthKeeping(d)).slice(-DRAFTS_KEPT)
    try {
      storage?.setItem(
        DRAFTS_KEY,
        JSON.stringify(
          Object.fromEntries(
            kept.map(([slot, d]) => [slot, { text: d.text, attachments: d.attachments, extras: d.extras, ...(d.at ? { at: d.at } : {}), ...(d.cwd ? { cwd: d.cwd } : {}), ...(d.aside?.length ? { aside: d.aside } : {}) }]),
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
  /** Puts a slot's draft back at the end of the order (newest), or drops it when nothing in it is worth keeping. */
  const put = (slot: string, d: Draft): void => {
    map.delete(slot)
    if (worthKeeping(d)) map.set(slot, d)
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
      put(slot, { ...d, at: fresh ? now() : d.at ?? was?.at, aside: d.aside ?? was?.aside, cwd: d.cwd ?? was?.cwd })
      save()
      changed()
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
      const box = { text: src.text, attachments: src.attachments, extras: src.extras, undo: src.undo }
      // What was set aside in the old folder stays there: it belongs to that project.
      put(from, { ...src, ...EMPTY_BOX })
      const collide = !!dst && hasBox(dst) && !sameMessage(dst, src)
      const aside = [...(dst?.aside || []), ...(collide ? [{ text: dst!.text, attachments: dst!.attachments, extras: dst!.extras, at: dst!.at ?? now(), why: 'earlier' as const }] : [])].slice(-ASIDE_KEPT)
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
      const aside = a.why === 'moved' ? all : all.slice(-ASIDE_KEPT)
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
    save,
  }
  return api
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

/** Puts a message moved from another chat in a slot's box, unsent. A draft already there keeps the box; the message waits just above it. */
export function placeMoved(d: Drafts, slot: string, text: string, attachments: Attachment[], cwd?: string | null): 'box' | 'beside' {
  const beside = hasBox(d.get(slot))
  if (beside) d.setAside(slot, { text, attachments, extras: NO_EXTRAS, why: 'moved' }, cwd)
  else d.set(slot, { text, attachments, extras: NO_EXTRAS, undo: null, ...(cwd ? { cwd } : {}) })
  d.save(true)
  return beside ? 'beside' : 'box'
}

/** Where a failed message goes back to: the chat that was made for it, if any, or the slot it was written in. */
export function failedTarget(sentFrom: string, created: string | null): string {
  return created || sentFrom
}

/**
 * How a message that did not send comes back: straight into the box when the person is still looking at the slot
 * it was written in and has not typed anything since; otherwise beside that slot's box, never over newer typing
 * and never into another chat or project.
 */
export function restoreMode(target: string, showing: string | null, boxHasContent: boolean): 'box' | 'aside' {
  return target === showing && !boxHasContent ? 'box' : 'aside'
}
