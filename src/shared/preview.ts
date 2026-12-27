// What a chat made, running beside the conversation: the shapes the app's engine and its window share.
//
// Something is on show when an agent said so (the show_result tool) or when the app found it in the work (a page that
// was written, a program that answers on this computer). A page or a running program is drawn in a frame of its own.
// The person can point at anything in it and say what should change: that is a mark. A mark carries what the page
// itself says about the spot, so the agent does not have to guess which element was meant.
//
// A page is not trusted: everything it says about itself is cut to size and cleaned (cleanPoint) before it is shown
// or put in a message.

import type { Finding } from './look'

/**
 * What a page beside the chat may do in its frame. Taking the whole window somewhere is not in it, nor is a popup: a
 * link to another website is only told to the window, which shows the address and asks (result/guard.ts). The view,
 * the main process and scripts/preview-frame.ts all use this one.
 */
export const PREVIEW_SANDBOX = 'allow-scripts allow-same-origin allow-forms'

export type ShownKind = 'app' | 'page' | 'picture' | 'video' | 'audio' | 'document' | 'table'

/** How a thing on show was at one point: what one agent's stretch of work made of it, or what it said is ready to look at. */
export interface ShownVersion {
  v: number
  /** When it was last changed. */
  at: number
  by?: string
  note?: string
  /** A small picture of it as it was then, kept with the chat. */
  look?: string
  /** When that picture was made. */
  drawn?: number
  /** When the app itself opened it, out of sight, at the size of a desk and of a phone (a page or a program). */
  looked?: number
  /** What is certainly wrong with it. Empty: it opened cleanly and fits a phone. Absent: not looked at, or not sure. */
  found?: Finding[]
  /** When its buttons, links and boxes were tried, and how many there were (main/preview/press.ts). */
  pressed?: number
  tried?: number
  /** Copies of the files it was made of, as they were: it can be opened again and put back. Absent: only its picture was kept. */
  files?: KeptFile[]
  /** Files it used that were too large to keep. */
  left?: number
  /** The person brought this version back: it is the one with that number again. */
  back?: number
}

/** `p`: where the file belongs, from the folder of its page. `h`: the name of its copy. */
export interface KeptFile { p: string; h: string }

/** What bringing a version back would do, or did. */
export interface BackResult {
  ok: boolean
  /** 'busy': somebody is at work in this chat. 'same': it is how the files are already. 'gone': nothing to put back. */
  why?: 'busy' | 'same' | 'gone' | 'failed'
  /** The files that are written, as a person knows them. */
  files: string[]
  /** Other things on show that use one of these files, by title. */
  also?: string[]
  /** The number it has now. */
  version?: number
}

/**
 * What stands for the person's words when they only pointed. Fixed words: a page's title is what the page says, and
 * would read as said by the person.
 */
export const pointedWords = (n: number): string => (n === 1 ? 'Change this in the page on show.' : `Change these ${n} things in the page on show.`)

/** A title inside quotes of ours: it cannot end them, and it stays short. */
export function quoted(title: string, most = 60): string {
  const t = title.replace(/["“”„«»\u201f]/g, '’').replace(/\s+/g, ' ').trim()
  return t.length > most ? `${t.slice(0, most - 1).trimEnd()}…` : t
}

/** One thing the person can look at. */
export interface Shown {
  /** Stable for the same target in the same chat, so a newer version takes the place of the older one. */
  id: string
  chatId: string
  kind: ShownKind
  /** "Pricing page". */
  title: string
  /** The file, for everything but a running program: relative to the chat's folder when it is inside it, forward slashes. */
  path?: string
  /** The full path on disk, for opening it. */
  full?: string
  /** A running program: where it answers. This computer only. */
  url?: string
  /** Which agent put it there. */
  by?: string
  /** When it was put on show or last changed. */
  at: number
  /** One line from the agent: what to look at, or what is not finished yet. */
  note?: string
  /** An agent said so, or the app found it. */
  from: 'shown' | 'found'
  /** 1 for the first. It goes up when an agent puts it on show again or starts changing it anew, not with every file it writes. */
  version: number
  /** The versions there were, oldest first, the last few of them. The last one is what is on show now. */
  versions?: ShownVersion[]
}

/** A page or program that is open in the stage. */
export interface OpenPreview {
  id: string
  chatId: string
  shownId: string
  /** What the frame loads: ensemble-site://<id>/… for a file, or the program's own address on this computer. */
  src: string
  kind: 'app' | 'page'
  /** A page is kept offline until the person allows it to load things from the web. The hosts it asked for so far. */
  asked: string[]
  online: boolean
  /** An older version, opened from its kept files. */
  v?: number
}

/** A program of the project that the person started from the stage ("pnpm dev"). */
export interface DevRun {
  chatId: string
  /** The script's name in the project ("dev") and the command it stands for, as shown before starting it. */
  script: string
  command: string
  state: 'starting' | 'running' | 'stopped' | 'failed'
  url?: string
  /** Its last lines, for when it failed. */
  tail?: string
  startedAt: number
}

/** What the chat has to show. Sent whenever it changes. */
/** A new page while it is still being written: what is there of it, growing in its frame (main/preview/draft.ts). */
export interface DraftPage { id: string; src: string; full: string; by: string }

export interface ResultState {
  chatId: string
  /** Newest first. */
  shown: Shown[]
  /** Scripts that would start the project ("dev", "start"), when it has any. */
  scripts: { name: string; command: string }[]
  run?: DevRun
  draft?: DraftPage
  /** The folder with the kept copies (ShownVersion.files). */
  kept?: string
}

export interface Box { x: number; y: number; w: number; h: number }

/** What the page says about one spot. All of it is the page's own word. */
export interface PointedAt {
  /** In the page's own pixels, from the top left of what is visible. */
  box: Box
  tag: string
  /** What a person would call it: "button", "heading", "picture", "link", "text", "section". */
  name: string
  /** Its words, shortened. */
  text: string
  /** A selector that finds exactly this element. */
  selector: string
  /** Where it sits: "main › Plans › Team". */
  trail: string
  /** The few styles worth talking about: color, background-color, font-size, font-weight, padding, border-radius, gap. */
  styles: Record<string, string>
  /** Its opening tag, shortened. */
  html: string
  /** For a picture: a short number of what is in it, so the same file with something else in it is known. */
  print?: string
}

/** A change the person tried on the page itself before asking for it. */
export interface TriedStyle { prop: string; from: string; to: string }

/** One thing the person wants changed, tied to a spot. */
export interface PageMark {
  n: number
  /** What the person said. May be empty when they only tried styles or new words. */
  text: string
  at: PointedAt | null
  /** An area they drew, when it is not one element. */
  area?: Box
  tried?: TriedStyle[]
  /** New words they typed in place of the old ones. */
  words?: { from: string; to: string }
  /** A picture of the person's that should stand here instead. */
  swap?: { name: string; path: string }
  /** The part of the picture that should stay, in percent of it. */
  crop?: Box
  /** A picture of the spot, saved for this message. */
  shot?: string
}

/** The marks that go with one message. */
export interface PageMarks {
  shownId: string
  title: string
  /** The file or address the marks are about. */
  target: string
  /** The size the page was shown at. */
  view: { w: number; h: number }
  marks: PageMark[]
}

/** A picture file a page can show. */
export const PICTURE = /\.(png|jpe?g|webp|gif|avif|svg)$/i

export const MARK_LIMITS = { marks: 20, text: 2_000, words: 400, html: 300, selector: 300, trail: 160, styles: 12, value: 80 } as const

const clip = (v: unknown, n: number): string => {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim() : ''
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s
}
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-100_000, Math.min(100_000, Math.round(v * 10) / 10)) : 0)

export function cleanBox(v: unknown): Box {
  const b = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return { x: num(b.x), y: num(b.y), w: Math.max(0, num(b.w)), h: Math.max(0, num(b.h)) }
}

/** What a page said about a spot, cut to size and with nothing in it that is not plain text. Null when it said nothing usable. */
export function cleanPoint(v: unknown): PointedAt | null {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  const tag = clip(p.tag, 40).toLowerCase()
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null
  const styles: Record<string, string> = {}
  if (p.styles && typeof p.styles === 'object') {
    for (const [k, x] of Object.entries(p.styles as Record<string, unknown>).slice(0, MARK_LIMITS.styles)) {
      if (/^[a-z-]{2,40}$/.test(k)) styles[k] = clip(x, MARK_LIMITS.value)
    }
  }
  return {
    box: cleanBox(p.box),
    tag,
    name: clip(p.name, 40) || tag,
    text: clip(p.text, MARK_LIMITS.words),
    selector: clip(p.selector, MARK_LIMITS.selector),
    trail: clip(p.trail, MARK_LIMITS.trail),
    styles,
    html: clip(p.html, MARK_LIMITS.html),
    ...(typeof p.print === 'string' && /^[0-9a-f]{1,8}$/.test(p.print) ? { print: p.print } : {}),
  }
}
