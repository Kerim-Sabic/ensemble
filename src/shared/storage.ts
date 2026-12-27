/** Room on the drives and where new folders go: the shapes and the words. Nothing here touches a disk. */

import { sizeWords } from './work-copies'

const GB = 1024 ** 3
const HOUR = 3_600_000

export type Level = 'ok' | 'soon' | 'tight' | 'full'

/** Below this a drive is tight: room is made before anything else. In step with its size, so a small drive is not tight from the start. */
export const tightAt = (size: number): number => Math.min(20 * GB, Math.max(size * 0.05, Math.min(5 * GB, size * 0.1)))
/** This much stays free whatever a job asks for: the system and every other program need it. */
export const floorOf = (size: number): number => Math.min(3 * GB, size * 0.04)

/** `perHour`: how fast it fills, in bytes; 0 when it does not. */
export function levelOf(free: number, size: number, perHour = 0): Level {
  if (free < floorOf(size)) return 'full'
  if (free < tightAt(size)) return 'tight'
  return perHour > 0 && (free - tightAt(size)) / perHour < 1 ? 'soon' : 'ok'
}

/** Free room at a moment. `up`: the computer's own running time in milliseconds, which nobody can set. */
export interface Sample { up: number; free: number }

/**
 * How fast a drive fills, in bytes an hour, over the last hour. The largest single step is left out with the time it
 * took: one large file, or one clean-up, is not a trend; several builds after each other are. 0 when too little is known.
 */
export function fillRate(samples: readonly Sample[], now: number): number {
  const last = samples.filter((s) => s.up <= now && now - s.up <= HOUR)
  if (last.length < 4) return 0
  const steps = last.slice(1).map((s, i) => ({ ms: s.up - last[i].up, bytes: last[i].free - s.free }))
  const largest = steps.reduce((a, b) => (Math.abs(b.bytes) > Math.abs(a.bytes) ? b : a))
  const rest = steps.filter((s) => s !== largest)
  const ms = rest.reduce((n, s) => n + s.ms, 0)
  return ms < 60_000 ? 0 : Math.max(0, (rest.reduce((n, s) => n + s.bytes, 0) / ms) * HOUR)
}

/** How long until the next look, while somebody works: a quarter of the time that is left, within reason. */
export function nextLook(free: number, size: number, perHour: number): number {
  const left = perHour > 0 ? (Math.max(0, free - floorOf(size)) / perHour) * HOUR : Infinity
  return Math.min(10 * 60_000, Math.max(30_000, left / 4))
}

export interface RoomAsk {
  /** The folder it will be written in, or below. It need not exist yet. */
  at: string
  bytes: number
  /** For the sentence: 'the work copy of "Shop"'. */
  what: string
  /** Copies of a project may be made on another drive when this one has no room. */
  elsewhere?: 'copies'
}

export type Room =
  | {
    ok: true
    /** Where to write: what was asked for, or a folder on a drive with more room. */
    at: string
    moved?: boolean
    free: number
    /** One sentence for the person, when something was done for it. */
    said?: string
    /** Written, or given up. Until then the room is promised. */
    done(): void
  }
  | { ok: false; why: string; free: number }

export interface PlaceAsk {
  kind: 'temporary' | 'big'
  /** What it is, in a few words. */
  name: string
  chatId?: string
  taskId?: string
  /** The project it belongs to: big things stay on its drive while that is comfortable. */
  project?: string
  bytes?: number
  /** Days it stays after its last change. */
  days?: number
}

export type Placed = { ok: true; id: string; dir: string; days: number; said?: string } | { ok: false; why: string }

/** What a clean-up came to. `bytes`: what the drives really show as freed, never more than what was deleted. */
export interface Freed { bytes: number; folders: number; copies: number; /** What parts of the app kept and gave up. */ kept: number; left: { dir: string; why: string }[] }

/** Something a part of the app keeps. The part owns it and is the only one to delete it (Storage contract, on the board). */
export interface Kept {
  key: string
  /** The file or folder: it says which drive it is on. */
  at: string
  bytes: number
  /** Last use, in milliseconds. */
  used: number
  /** Kept at least until then. */
  until?: number
  /** `yes`: made again by itself in seconds. `costly`: can be made again, in minutes or by a model. `no`: it is nowhere else. */
  again: 'yes' | 'costly' | 'no'
  chatId?: string
}

/** A folder of the desk that stays only because it was promised for so long. `days`: how many are left. */
export interface Promised { id: string; dir: string; name: string; bytes: number; days: number }

/** One budget for all that is kept: it shrinks by itself as the drive fills. */
export const budgetOf = (free: number, kept: number): number => Math.min(20 * GB, Math.max(0, free + kept) / 4)

/** What may go, in the order in which it goes. `now`: a date that a jump of the clock does not move. */
export function goesFirst<T extends Kept>(items: readonly T[], now: number): T[] {
  const over = (x: T): boolean => x.until !== undefined && x.until <= now
  const rank = (x: T): number => (x.again === 'yes' ? 0 : x.again === 'costly' && (x.until === undefined || over(x)) ? 1 : x.again === 'no' && over(x) ? 2 : -1)
  return items.filter((x) => rank(x) >= 0).sort((a, b) => rank(a) - rank(b) || a.used - b.used)
}

export const DESK_DAYS = 3

/** A date that was taken for right for a while and was behind: what was used by then carries it. */
export interface Jump { from: number; to: number }
/** Until when something really has to stay: one dated by a clock that was behind has its whole time still before it. */
export const trueUntil = (x: Pick<Kept, 'used' | 'until'>, jumps: readonly Jump[]): number | undefined =>
  jumps.reduce<number | undefined>((until, j) => (until !== undefined && x.used <= j.from && until > j.from ? until + (j.to - j.from) : until), x.until)

/** "C:", or on a Mac the name of the disk. */
export function driveName(at: string): string {
  const letter = /^([a-z]):/i.exec(at)
  if (letter) return `${letter[1].toUpperCase()}:`
  const volume = /^\/Volumes\/([^/]+)/.exec(at)
  return volume ? `“${volume[1]}”` : 'this disk'
}

const listed = (x: string[]): string => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`)
export const thingsWords = (f: Pick<Freed, 'folders' | 'copies' | 'kept'>): string => listed([
  f.folders ? `${f.folders === 1 ? '1 finished temporary folder' : `${f.folders} finished temporary folders`}` : '',
  f.copies ? `${f.copies === 1 ? '1 finished work copy' : `${f.copies} finished work copies`}` : '',
  f.kept ? 'older files it can do without' : '',
].filter(Boolean))

export const cleanedWords = (at: string, f: Freed): string => `${driveName(at)} was getting full, so Ensemble cleaned up ${thingsWords(f)} of its own and freed ${sizeWords(f.bytes)}.`
export const movedWords = (from: string, to: string, what: string, free: number): string => `${driveName(from)} is nearly full, so ${what} is on ${driveName(to)}, which has ${sizeWords(free)} free.`
export const noRoomWords = (at: string, free: number, bytes: number, what: string): string => `Only ${sizeWords(free)} is free on ${driveName(at)} and ${what} needs about ${sizeWords(bytes)}, so it was not made.`
/** What only its promised days keep there, and where the person lets it go. */
function promisedWords([first, ...others]: readonly Promised[]): string {
  return `“${first.name}” (${sizeWords(first.bytes)})${others.length ? ` and ${others.length === 1 ? 'one more folder' : `${others.length} more folders`} of temporary work are` : ' is temporary work'} kept for ${first.days === 1 ? 'one more day' : `${first.days} more days`}, as promised. To let ${others.length ? 'them' : 'it'} go now, open Settings, Memory and storage.`
}
export function tightWords(at: string, free: number, perHour: number, size: number, kept: readonly Promised[] = []): string {
  const hours = perHour > 0 ? Math.max(0, free - floorOf(size)) / perHour : Infinity
  const left = hours < 0.75 ? ' At this speed it is full in less than an hour.' : hours < 24 ? ` At this speed it is full in about ${Math.round(hours) === 1 ? 'an hour' : `${Math.round(hours)} hours`}.` : ''
  const own = kept.length ? promisedWords(kept) : 'Ensemble has nothing more of its own to clean up there.'
  return `${driveName(at)} has only ${sizeWords(free)} left.${left} ${own}`
}

/** For an agent whose program cannot be made to wait. */
export const fullNoteWords = (at: string, free: number, enough: number): string => `Note from Ensemble: ${driveName(at)} is full, only ${sizeWords(free)} left. If the command you just started writes a lot, stop it. Start no build, install, download or export there until ${sizeWords(enough)} are free. Go on with what needs no room, delete nothing to make room, and tell the person in one sentence.`

/** While a command waits. */
export const waitsWords = (at: string, free: number): string => `Waiting for room: ${driveName(at)} has ${sizeWords(free)} left. It goes on by itself.`
export const heldWords = (at: string, free: number, kept: readonly Promised[] = []): string => `${driveName(at)} is full (${sizeWords(free)} left), so commands that write a lot are waiting. They go on by themselves once there is room.${kept.length ? ` ${promisedWords(kept)}` : ''}`
export const stillFullWords = (at: string, free: number): string => `Not run: ${driveName(at)} has only ${sizeWords(free)} left and nobody made room for hours. Do what needs no room, and tell the person in one sentence that ${driveName(at)} is full.`

// ───────────── names ─────────────

const FILLER = new Set(['a', 'an', 'the', 'of', 'for', 'and', 'to', 'in', 'on', 'my', 'our', 'new', 'old', 'final', 'temp', 'tmp', 'temporary', 'folder', 'files', 'stuff', 'copy', 'test', 'untitled', 'please', 'with'])
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/

/** What a tidy person would call it: the subject in two to five plain words, with no dates, versions or filler. */
export function tidyName(text: string, otherwise = 'work'): string {
  const words = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[đ]/g, 'd').replace(/ß/g, 'ss').split(/[^a-z0-9]+/).filter(Boolean)
  const dated = (w: string): boolean => /^\d{4,}$/.test(w) || /^v\d+$/.test(w)
  const kept = words.filter((w) => !FILLER.has(w) && !dated(w))
  let name = ''
  for (const w of (kept.length ? kept : words.filter((x) => !dated(x))).slice(0, 5)) {
    if (name && name.length + w.length > 39) break
    name = name ? `${name}-${w}` : w.slice(0, 40)
  }
  return !name || RESERVED.test(name) ? otherwise : name
}

/** What people begin a wish with, and what says nothing about the thing itself. */
const WISH = new Set(['i', 'me', 'we', 'us', 'it', 'is', 'this', 'that', 'can', 'could', 'would', 'should', 'you', 'want', 'need', 'like', 'let', 'lets', 'help', 'now', 'just', 'make', 'build', 'create', 'write', 'design', 'develop', 'program', 'code', 'start', 'set', 'up', 'add', 'give', 'some', 'small', 'simple', 'little', 'quick', 'nice', 'good', 'great', 'beautiful', 'modern', 'complete', 'full', 'project', 'one', 'page', 'from', 'scratch', 'opening', 'local', 'what', 'how', 'who', 'where', 'when', 'adds', 'shows', 'does', 'has', 'mach', 'mir', 'eine', 'einen', 'ein', 'erstelle', 'bitte', 'kleine', 'kleinen', 'napravi', 'mi', 'jednu', 'jedan', 'malu', 'mali', 'molim'])

/** A name for a project out of the first thing somebody says about it: "Make a one-page website for a small flower shop: …" → flower-shop-website. '' when it says nothing. */
export function projectNameOf(text: string): string {
  const first = text.replace(/\b(?:https?|file):\S+/gi, ' ').trim().split(/[\n:;!?]|[.,](?:\s|$)/).find((x) => /[\p{L}]{3}/u.test(x)) || ''
  const said = (x = ''): string[] => x.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !WISH.has(w.toLowerCase()) && !FILLER.has(w.toLowerCase()) && tidyName(w, ''))
  const [what, ...whom] = first.split(/\s(?:for|für|fur|za|about|that|which|with)\s/i)
  const thing = said(what)
  const of = said(whom[0])
  // "a website for a flower shop" is called flower shop website.
  const words = of.length && thing.length ? [...of.slice(0, 3), thing[thing.length - 1]] : (thing.length ? thing : of).slice(0, 4)
  return words.length ? tidyName(words.join(' '), '') : ''
}

/** The folder a project of this name has already, out of the known ones (the most recent first). */
export function homeIn(name: string, folders: readonly string[]): string | null {
  const key = (x: string): string => tidyName(x, '').split('-').filter(Boolean).sort().join('-')
  const want = key(name)
  if (!want) return null
  return folders.find((f) => {
    const last = f.split(/[\\/]/).filter(Boolean).pop() || ''
    // A task's copy of a project is not the project.
    return !/-wt-[^\\/]+$/.test(last) && key(last) === want
  }) ?? null
}
