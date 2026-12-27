// The parts of the result view that are plain arithmetic and words: how a page sits in the stage, where an outline,
// a pin and a bubble go, which version is on show and what is said about it, and what a set of pins becomes when it
// is sent. Nothing here touches the window, so all of it is checked in scripts/checks/result90.ts.
import { joinDictation } from '../chat/composer/voice-commands'
import { MARK_LIMITS, pointedWords, quoted, type Box, type DevRun, type PageMark, type PageMarks, type PointedAt, type Shown, type ShownVersion, type TriedStyle } from '@shared/preview'

// ───────────── how a page sits in the stage ─────────────

export type SizeKey = 'phone' | 'tablet' | 'desktop' | 'fill'
export const SIZES: Record<Exclude<SizeKey, 'fill'>, { w: number; h: number; name: string }> = {
  phone: { w: 390, h: 844, name: 'Phone' },
  tablet: { w: 820, h: 1180, name: 'Tablet' },
  desktop: { w: 1280, h: 0, name: 'Desktop' },
}

export interface Area { w: number; h: number }
export interface Fit {
  /** The page's own size, in its own pixels. */
  w: number
  h: number
  /** How much smaller it is drawn. Never more than 1. */
  scale: number
  /** Where its top left corner is in the stage. */
  x: number
  y: number
  /** Drawn as a sheet with room around it, or edge to edge. */
  framed: boolean
}

/** A page at a real width, made smaller until all of it fits. Never cropped, never made larger. */
export function fit(size: SizeKey, stage: Area, pad = 16): Fit {
  const sw = Math.max(1, Math.floor(stage.w))
  const sh = Math.max(1, Math.floor(stage.h))
  if (size === 'fill') return { w: sw, h: sh, scale: 1, x: 0, y: 0, framed: false }
  const dev = SIZES[size]
  const room = { w: Math.max(40, sw - pad * 2), h: Math.max(40, sh - pad * 2) }
  const scale = Math.min(1, room.w / dev.w)
  // As tall as the room allows at this scale, and for a phone or tablet never taller than the device.
  const most = Math.floor(room.h / scale)
  const h = Math.max(120, dev.h ? Math.min(dev.h, most) : most)
  // A phone on a tall stage that is also narrow: both ways have to fit.
  const s = Math.min(scale, room.h / h)
  return { w: dev.w, h, scale: s, x: Math.round((sw - dev.w * s) / 2), y: Math.round(Math.max(pad, (sh - h * s) / 2)), framed: true }
}

/** A box of the page, where it is drawn in the stage. */
export const toStage = (b: Box, f: Fit): Box => ({ x: f.x + b.x * f.scale, y: f.y + b.y * f.scale, w: b.w * f.scale, h: b.h * f.scale })
/** A spot in the stage, in the page's own pixels. */
export const toPage = (p: { x: number; y: number }, f: Fit): { x: number; y: number } => ({ x: (p.x - f.x) / f.scale, y: (p.y - f.y) / f.scale })

/** The part of a box that is inside the page's visible part, or null when none of it is. */
export function seen(b: Box, f: Fit): Box | null {
  const x = Math.max(0, b.x)
  const y = Math.max(0, b.y)
  const r = Math.min(f.w, b.x + b.w)
  const d = Math.min(f.h, b.y + b.h)
  return r - x > 0.5 && d - y > 0.5 ? { x, y, w: r - x, h: d - y } : null
}

export const PIN = 22

export interface PinSpot {
  /** The centre of the number, in the stage. */
  x: number
  y: number
  /** Not in view: the number waits at that edge of the page. */
  off: 'above' | 'below' | 'left' | 'right' | null
}

/** Where a pin's number goes: on the top left corner of its element, and at the nearest edge when the element is scrolled away. */
export function pinSpot(box: Box, f: Fit): PinSpot {
  const off = box.y + box.h <= 0 ? 'above' : box.y >= f.h ? 'below' : box.x + box.w <= 0 ? 'left' : box.x >= f.w ? 'right' : null
  const half = PIN / 2 / f.scale
  const cx = Math.max(half, Math.min(f.w - half, box.x))
  const cy = Math.max(half, Math.min(f.h - half, box.y))
  return { x: f.x + cx * f.scale, y: f.y + cy * f.scale, off }
}

/**
 * Pins that are out of view wait at the edge as one count for each side, not as a pile of numbers on one spot.
 * `near` is the one closest to what is in view: a click goes there.
 */
export function gathered<T extends { box: Box }>(list: T[], f: Fit): { off: NonNullable<PinSpot['off']>; near: T; count: number }[] {
  const out: { off: NonNullable<PinSpot['off']>; near: T; count: number }[] = []
  for (const side of ['above', 'below', 'left', 'right'] as const) {
    const these = list.filter((x) => pinSpot(x.box, f).off === side)
    if (!these.length) continue
    const far = (x: T): number => (side === 'above' ? -(x.box.y + x.box.h) : side === 'below' ? x.box.y - f.h : side === 'left' ? -(x.box.x + x.box.w) : x.box.x - f.w)
    out.push({ off: side, near: these.reduce((a, b) => (far(b) < far(a) ? b : a)), count: these.length })
  }
  return out
}

/**
 * Where the small name of the outlined element goes: above its corner; under it when there is no room above (a
 * button in the top bar), so the name never covers the words it names; inside only when the element fills the view.
 */
export function labelSpot(box: Box, f: Fit, height = 20): { x: number; y: number; inside: boolean } {
  const s = toStage(box, f)
  const top = f.y
  const bottom = f.y + f.h * f.scale
  const x = Math.max(f.x + 2, Math.min(s.x - 1, f.x + f.w * f.scale - 60))
  if (s.y - height - 2 >= top) return { x, y: s.y - height - 2, inside: false }
  if (s.y + s.h + 2 + height <= bottom) return { x, y: s.y + s.h + 2, inside: false }
  return { x, y: Math.max(top + 2, Math.min(s.y + 2, bottom - height - 2)), inside: true }
}

export type Side = 'right' | 'left' | 'below' | 'above' | 'over'

/**
 * Where the bubble goes: beside the element when there is room (right, then left), else under or over it, else on
 * top of it. Always wholly inside the stage, above what is kept free at the bottom (the tray).
 */
export function placeBubble(anchor: Box, size: Area, stage: Area, keep = { top: 8, bottom: 8 }, gap = 10): { x: number; y: number; side: Side } {
  const m = 8
  const maxX = Math.max(m, stage.w - size.w - m)
  const maxY = Math.max(keep.top, stage.h - size.h - keep.bottom)
  const cx = (v: number): number => Math.round(Math.max(m, Math.min(maxX, v)))
  const cy = (v: number): number => Math.round(Math.max(keep.top, Math.min(maxY, v)))
  // Each side is taken only when the bubble fits there whole: an element scrolled out of view never drags it outside.
  const right = anchor.x + anchor.w + gap
  if (right >= m && right + size.w + m <= stage.w) return { x: Math.round(right), y: cy(anchor.y), side: 'right' }
  const left = anchor.x - gap - size.w
  if (left >= m && left + size.w + m <= stage.w) return { x: Math.round(left), y: cy(anchor.y), side: 'left' }
  const below = anchor.y + anchor.h + gap
  if (below >= keep.top && below + size.h + keep.bottom <= stage.h) return { x: cx(anchor.x), y: Math.round(below), side: 'below' }
  const above = anchor.y - gap - size.h
  if (above >= keep.top && above + size.h + keep.bottom <= stage.h) return { x: cx(anchor.x), y: Math.round(above), side: 'above' }
  return { x: cx(anchor.x + anchor.w - size.w - gap), y: cy(anchor.y + gap), side: 'over' }
}

export const CROP = { ratio: 3 / 2, min: 150, max: 300, pad: 10 }
/**
 * The part of the stage a spot's small picture shows: the whole element when it is small, the part that was clicked
 * when it is large. Always the same shape, and never so wide that words in it stop being readable in a row of the chat.
 * `hit` is where the click fell inside the element, from 0 to 1.
 */
export function cropOf(box: Box, f: Fit, hit?: { x: number; y: number }): Box {
  const s = toStage(box, f)
  const w = Math.max(CROP.min, Math.min(CROP.max, Math.max(s.w + CROP.pad * 2, (s.h + CROP.pad * 2) * CROP.ratio)))
  const h = w / CROP.ratio
  const along = (start: number, len: number, size: number, at: number): number =>
    len + CROP.pad * 2 <= size ? start + len / 2 - size / 2 : Math.max(start - CROP.pad, Math.min(start + len + CROP.pad - size, start + len * Math.max(0, Math.min(1, at)) - size / 2))
  return { x: Math.round(along(s.x, s.w, w, hit?.x ?? 0.5)), y: Math.round(along(s.y, s.h, h, hit?.y ?? 0.5)), w: Math.round(w), h: Math.round(h) }
}

/** Two corners of a drag, as a box. */
export const boxOf = (a: { x: number; y: number }, b: { x: number; y: number }): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) })
/** The mouse moved far enough to mean an area and not a click. */
export const dragged = (a: { x: number; y: number }, b: { x: number; y: number }): boolean => Math.abs(a.x - b.x) > 6 || Math.abs(a.y - b.y) > 6

const round = (b: Box): Box => ({ x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, w: Math.round(b.w * 10) / 10, h: Math.round(b.h * 10) / 10 })
export const sameBox = (a: Box | null, b: Box | null): boolean => a === b || (!!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5)

// ───────────── pins ─────────────

export interface Pin {
  id: string
  n: number
  shownId: string
  at: PointedAt | null
  /** A drawn area: where it is from the top left corner of `at`, so it goes with the page. */
  area?: Box
  text: string
  /** Words being said about it at this moment: they join `text` once they are final. */
  hearing?: string
  /** Something was said about it that is still being turned into words. */
  due?: boolean
  /** Some of its words were spoken: they stand beside its number, to be read before they are sent. */
  spoken?: boolean
  /** Looks tried on the page: property → value. */
  tried: Record<string, string>
  /** Words typed in place of the element's own. */
  words?: string
  /** A picture of the person's in place of this one. */
  swap?: { name: string; path: string }
  /** The part of the picture that stays, in percent of it. */
  crop?: Box
  /** Where the element is now, in the page's visible part. Null when it is gone. */
  box: Box | null
  state: 'draft' | 'sent' | 'done'
  /** The version that was on show when it was sent. */
  sentVersion?: number
  /** The size the page had when it was sent: a width is only held against a width at the same size. */
  view?: Area
  /** What is different at the spot in the newer version, in plain words. Absent until it was looked at; empty when nothing is. */
  changed?: string[]
  /** Where the click fell inside the element, from 0 to 1: the small picture is taken around it. */
  hit?: { x: number; y: number }
  shot?: string
}

/** The area of a pin where it is now. */
export const areaNow = (p: Pin): Box | null => (p.area && p.box ? { x: p.box.x + p.area.x, y: p.box.y + p.area.y, w: p.area.w, h: p.area.h } : null)
/** What the pin's outline goes around: its area when it has one, else its element. */
export const outlineOf = (p: Pin): Box | null => areaNow(p) || p.box

/** All its words: what is there for good, and what is being said now. */
export const said = (p: Pick<Pin, 'text' | 'hearing'>): string => (p.hearing ? joinDictation(p.text, p.hearing) : p.text)

export const empty = (p: Pin): boolean => !said(p).trim() && !p.swap && !cropped(p.crop) && !Object.keys(p.tried).length && (p.words === undefined || p.words === (p.at?.text || ''))

/** Draft pins are numbered 1, 2, 3 in the order they were placed, on every page anew: so they are counted in the message too. */
export function renumber(pins: Pin[]): Pin[] {
  const n: Record<string, number> = {}
  return pins.map((p) => {
    if (p.state !== 'draft') return p
    const k = (n[p.shownId] = (n[p.shownId] || 0) + 1)
    return p.n === k ? p : { ...p, n: k }
  })
}

/** The styles that are really different from how the element was. */
export function triedOf(p: Pin): TriedStyle[] {
  const out: TriedStyle[] = []
  for (const [prop, to] of Object.entries(p.tried)) {
    const side = prop === 'width' ? p.at?.box.w : prop === 'height' ? p.at?.box.h : undefined
    const from = p.at?.styles[prop] || (side ? `${Math.round(side)}px` : '')
    if (to && to !== from) out.push({ prop, from, to })
  }
  return out
}

const EVERYDAY: Record<string, string> = { 'font-size': 'size', 'font-weight': 'weight', color: 'colour', 'background-color': 'background', padding: 'spacing', 'border-radius': 'corners', gap: 'gap', width: 'width', height: 'height' }
const cut = (s: string, n: number): string => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s)
export const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)

/** "Button", or "Area" for a drawn one. */
export const kindOf = (p: { at: PointedAt | null; area?: Box }): string => (p.area ? 'Area' : cap(p.at?.name || 'Spot'))
/** Its own words, short, for telling two buttons apart. */
export const wordsOf = (at: PointedAt | null, n = 36): string => (at?.text ? cut(at.text, n) : '')

/** What was tried, in a few words: "size 16px → 20px, colour". */
export function triedLine(tried: TriedStyle[], words?: { from: string; to: string }): string {
  const parts = tried.map((t) => (/color/.test(t.prop) ? `${EVERYDAY[t.prop] || t.prop} ${t.to}` : `${EVERYDAY[t.prop] || t.prop} ${t.from || '–'} → ${t.to}`))
  if (words) parts.push(`words “${cut(words.to, 40)}”`)
  return parts.join(', ')
}

interface Asked { text: string; tried?: TriedStyle[]; words?: { from: string; to: string }; swap?: { name: string }; crop?: Box }
/** What was done with it, without the person's own words. */
export const doneLine = (m: Asked): string => [m.swap && `swap for ${cut(m.swap.name, 32)}`, m.crop && 'crop', triedLine(m.tried || [], m.words)].filter(Boolean).join(', ')
/** One line for a pin or a sent mark: what the person said, or what they tried when they said nothing. */
export const lineOf = (m: Asked): string => m.text.trim() || cap(doneLine(m)) || 'Look at this'

const wordsChange = (p: Pin): { from: string; to: string } | undefined =>
  p.words !== undefined && p.at && p.words !== p.at.text ? { from: cut(p.at.text, MARK_LIMITS.words), to: cut(p.words, MARK_LIMITS.words) } : undefined

export const pinLine = (p: Pin): string => lineOf({ text: said(p), tried: triedOf(p), words: wordsChange(p), swap: p.swap, crop: cropped(p.crop) ? p.crop : undefined })

/** The newest of the words, for a place with room for one line. */
export function tailOf(s: string, n = 40): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= n ? t : `… ${t.slice(-n).replace(/^\S*\s/, '')}`
}

/** The pins of one page, as they go with a message. */
export function toMarks(shown: Pick<Shown, 'id' | 'title' | 'path' | 'url' | 'full'>, view: Area, pins: Pin[]): PageMarks {
  const marks: PageMark[] = []
  for (const p of pins) {
    if (p.shownId !== shown.id || p.state !== 'draft' || marks.length >= MARK_LIMITS.marks) continue
    const tried = triedOf(p)
    const words = wordsChange(p)
    const area = areaNow(p)
    marks.push({
      n: marks.length + 1,
      text: cut(said(p).trim(), MARK_LIMITS.text),
      at: p.at && p.box ? { ...p.at, box: round(p.box) } : p.at,
      ...(area ? { area: round(area) } : {}),
      ...(tried.length ? { tried } : {}),
      ...(words ? { words } : {}),
      ...(p.swap ? { swap: p.swap } : {}),
      ...(cropped(p.crop) ? { crop: round(p.crop!) } : {}),
      ...(p.shot ? { shot: p.shot } : {}),
    })
  }
  return { shownId: shown.id, title: shown.title, target: shown.url || shown.path || shown.full || shown.title, view: { w: Math.round(view.w), h: Math.round(view.h) }, marks }
}

export const changes = (n: number): string => (n === 1 ? '1 change' : `${n} changes`)
/** The message says nothing beyond its marks: the words are the ones the app put there for it. The last two are how it said so before. */
export const onlyMarks = (text: string, m: Pick<PageMarks, 'title' | 'marks'>): boolean =>
  text === pointedWords(m.marks.length) || text === `${changes(m.marks.length)} to ${m.title}` || /^Change (this|these \d+ things) in ".*"\.$/.test(text)

/** Sent pins are done once a newer version of their page is on show. */
export function settle(pins: Pin[], shownId: string, version: number): Pin[] {
  let any = false
  const next = pins.map((p) => {
    if (p.state !== 'sent' || p.shownId !== shownId || (p.sentVersion ?? version) >= version) return p
    any = true
    return { ...p, state: 'done' as const, changed: undefined }
  })
  return any ? next : pins
}

/**
 * What is different at a spot now, in plain words. `now` is null when the element is gone. Only what the page itself
 * says is compared: the same picture file with new content in it is known by its kept copies (`picture`).
 */
export function whatChanged(was: PointedAt, now: PointedAt | null, how: { sameSize: boolean; picture?: boolean }): string[] {
  if (!now) return ['it is gone']
  const out: string[] = []
  const word = (w: string): void => { if (!out.includes(w)) out.push(w) }
  const src = (h: string): string => /\bsrc\s*=\s*"([^"]*)"/.exec(h)?.[1]?.replace(/[?#].*$/, '') || ''
  if (how.picture || src(was.html) !== src(now.html) || (was.print && now.print && was.print !== now.print)) word('picture')
  if ((was.styles['object-view-box'] || '') !== (now.styles['object-view-box'] || '')) word('crop')
  if (was.text !== now.text) word('words')
  for (const [prop, name] of Object.entries(EVERYDAY)) if (was.styles[prop] !== undefined && now.styles[prop] !== undefined && was.styles[prop] !== now.styles[prop]) word(name)
  if (how.sameSize && !out.includes('size') && (Math.abs(was.box.w - now.box.w) > 3 || Math.abs(was.box.h - now.box.h) > 3) && !out.includes('words')) word('size')
  return out
}

/** What stands beside a number after sending: what was asked, then what became of it. */
export const noteOf = (p: Pin): string =>
  p.state === 'draft' ? '' : p.state === 'sent' ? pinLine(p) : !p.changed ? 'Newer version' : p.changed.length ? (p.changed[0] === 'it is gone' ? 'Gone from the page' : `Changed: ${p.changed.join(', ')}`) : 'No change found here'

// ───────────── what makes sense for a thing ─────────────

export interface Offers { picture: boolean; size: boolean; weight: boolean; words: boolean; text: boolean; fill: boolean; spacing: boolean; corners: boolean }
const PICTURES = /^(picture|drawing|video)$/
const WORDY = /^(link|heading|text|label|list item|cell|caption|quote)$/
const PRESSED = /^(button|badge|text box|choice)$/

/** Which quick controls a thing gets: a picture is swapped, cropped and sized, words are worded, a box is filled and spaced. */
export function offers(at: PointedAt | null): Offers {
  const no: Offers = { picture: false, size: false, weight: false, words: false, text: false, fill: false, spacing: false, corners: false }
  if (!at) return no
  if (PICTURES.test(at.name)) return { ...no, picture: true, corners: true }
  if (at.name === 'icon') return { ...no, text: true }
  if (at.name === 'line') return { ...no, fill: true }
  const words = !!at.text
  if (PRESSED.test(at.name)) return { ...no, size: words, weight: words, words, text: words, fill: true, spacing: true, corners: true }
  if (WORDY.test(at.name) && words) {
    const boxed = !!at.styles['background-color'] && at.styles['background-color'] !== 'transparent'
    return { ...no, size: true, weight: true, words: true, text: true, fill: boxed, spacing: boxed, corners: boxed }
  }
  return { ...no, fill: true, spacing: true, corners: true }
}

/** A picture one step larger or smaller, in its own shape. */
export function resized(at: PointedAt, tried: Record<string, string>, dir: 1 | -1): { width: string | null; height: string | null } {
  const now = px(tried.width) ?? at.box.w
  const k = Math.round((now / (at.box.w || 1)) * 10 + dir) / 10
  if (k < 0.2 || k > 3) return { width: tried.width ?? null, height: tried.height ?? null }
  return k === 1 ? { width: null, height: null } : { width: `${Math.round(at.box.w * k)}px`, height: `${Math.round(at.box.h * k)}px` }
}

// ───────────── cropping a picture ─────────────

export const WHOLE: Box = { x: 0, y: 0, w: 100, h: 100 }
/** A crop that really leaves something out. */
export const cropped = (c: Box | undefined): boolean => !!c && (c.w < 99.5 || c.h < 99.5)
export type Grip = 'move' | 'n' | 's' | 'w' | 'e' | 'nw' | 'ne' | 'sw' | 'se'

/** The kept part after one of its edges, a corner or all of it was moved, in percent. It never leaves the picture nor gets too small to hold. */
export function dragCrop(c: Box, grip: Grip, dx: number, dy: number, least = 8): Box {
  const hold = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))
  if (grip === 'move') return { ...c, x: hold(c.x + dx, 0, 100 - c.w), y: hold(c.y + dy, 0, 100 - c.h) }
  let l = c.x
  let t = c.y
  let r = c.x + c.w
  let b = c.y + c.h
  if (grip.includes('w')) l = hold(l + dx, 0, r - least)
  if (grip.includes('e')) r = hold(r + dx, l + least, 100)
  if (grip.includes('n')) t = hold(t + dy, 0, b - least)
  if (grip.includes('s')) b = hold(b + dy, t + least, 100)
  return { x: l, y: t, w: r - l, h: b - t }
}

/** The style that shows only the kept part, in the place of the whole picture. */
export function cropStyle(c: Box, tag: string): Record<string, string> {
  const p = (v: number): string => `${Math.round(v * 10) / 10}%`
  const inset = `inset(${p(c.y)} ${p(100 - c.x - c.w)} ${p(100 - c.y - c.h)} ${p(c.x)})`
  return tag === 'img' ? { 'object-view-box': inset } : { 'clip-path': inset }
}

// ───────────── versions ─────────────

/** The versions there are, newest first. A thing from before versions were kept has its one. */
export const versionsOf = (s: Shown): ShownVersion[] => (s.versions?.length ? [...s.versions].reverse() : [{ v: s.version, at: s.at, by: s.by, note: s.note }])
/** "Main, 4 min ago". */
export const whoWhen = (v: Pick<ShownVersion, 'by' | 'at'>, now: number): string => cap(`${v.by ? `${v.by}, ` : ''}${ago(v.at, now)}`)

// ───────────── a link to another website ─────────────

/** An address in the parts a person reads: which website it is comes first, and what is only there to look like one goes. */
export interface LinkParts { url: string; scheme: string; host: string; rest: string; long: boolean }

export function linkParts(raw: string): LinkParts | null {
  try {
    const u = new URL(raw)
    if (!/^https?:$/.test(u.protocol) || !u.host || raw.length > 8_000) return null
    // "https://bank.example@elsewhere.example" is elsewhere.example.
    u.username = ''
    u.password = ''
    const rest = u.href.slice(`${u.protocol}//${u.host}`.length)
    return { url: u.href, scheme: `${u.protocol}//`, host: u.host, rest: rest === '/' ? '' : rest, long: rest.length > 160 }
  } catch {
    return null
  }
}

/** Words out of an answer, as a quote with room for the person's own under it. A long one keeps its beginning and its end. */
export function quoteOf(text: string, most = 900): string {
  const t = text.replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
  const short = t.length <= most ? t : `${t.slice(0, Math.round(most * 0.7)).trimEnd()} … ${t.slice(-Math.round(most * 0.3)).trimStart()}`
  return `${short.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n')}\n\n`
}

/** The one on show: the one the person chose while it is still there, else the newest. */
export const pick = (shown: Shown[], wanted: string | null): Shown | null => shown.find((s) => s.id === wanted) || shown[0] || null

export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  if (s < 50) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`
  const d = Math.round(s / 86_400)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

/** "Updated · Main, just now". */
export function versionLine(s: Pick<Shown, 'version' | 'by' | 'at'>, now: number): string {
  return `${s.version > 1 ? 'Updated' : 'New'} · ${s.by ? `${s.by}, ` : ''}${ago(s.at, now)}`
}

export type Arrival =
  | { kind: 'none' }
  /** It is shown now, with one line about it. */
  | { kind: 'show'; shownId: string; line: string; other: boolean }
  /** The person is busy with the page: a chip waits. */
  | { kind: 'wait'; shownId: string; chip: string; other: boolean }

/**
 * What to do when the list of things on show changes: a newer version of what is open, or something newer than it.
 * While the person is pointing nothing is swapped under them.
 */
export function arrival(prev: Shown[] | null, next: Shown[], current: { id: string | null; version: number }, busy: boolean, now: number): Arrival {
  if (!prev || !next.length) return { kind: 'none' }
  const mine = next.find((s) => s.id === current.id)
  if (mine && mine.version > current.version) {
    const back = mine.versions?.find((v) => v.v === mine.version)?.back
    const line = back ? 'It is as it was before' : versionLine(mine, now)
    return busy ? { kind: 'wait', shownId: mine.id, chip: 'Newer version', other: false } : { kind: 'show', shownId: mine.id, line, other: false }
  }
  const top = next[0]
  const before = prev.find((s) => s.id === top.id)
  if (top.id !== current.id && (!before || top.version > before.version)) {
    const line = `${top.title} · ${top.by ? `${top.by}, ` : ''}${ago(top.at, now)}`
    return busy ? { kind: 'wait', shownId: top.id, chip: `New: ${cut(top.title, 28)}`, other: true } : { kind: 'show', shownId: top.id, line, other: true }
  }
  return { kind: 'none' }
}

// ───────────── quick controls ─────────────

const SIZE_STEPS = [10, 11, 12, 13, 14, 15, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96, 128]
const SPACE_STEPS = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80]
const CORNER_STEPS = [0, 2, 4, 6, 8, 10, 12, 16, 20, 24, 32, 999]
const WEIGHT_STEPS = [300, 400, 500, 600, 700, 800]

/** The first number in a CSS value: "12px 24px" → 12. */
export function px(v: string | undefined): number | null {
  if (!v) return null
  if (v === 'normal') return 400
  if (v === 'bold') return 700
  const m = /-?\d*\.?\d+/.exec(v)
  return m ? Number(m[0]) : null
}

function next(steps: number[], v: number, dir: 1 | -1): number {
  if (dir > 0) return steps.find((s) => s > v + 0.01) ?? steps[steps.length - 1]
  return [...steps].reverse().find((s) => s < v - 0.01) ?? steps[0]
}

export type Quick = 'font-size' | 'font-weight' | 'padding' | 'border-radius'

/** One step up or down for a look, from what it is now. */
export function step(prop: Quick, current: string | undefined, dir: 1 | -1): string {
  if (prop === 'font-weight') return String(next(WEIGHT_STEPS, px(current) ?? 400, dir))
  if (prop === 'font-size') return `${next(SIZE_STEPS, px(current) ?? 16, dir)}px`
  if (prop === 'border-radius') {
    const v = /%/.test(current || '') ? 999 : Math.min(999, px(current) ?? 0)
    return `${next(CORNER_STEPS, v, dir)}px`
  }
  // Each side moves a step of its own, and a side that had none keeps none while another has some.
  const sides = (current || '0px').split(/\s+/).map((x) => px(x) ?? 0).slice(0, 4)
  const all = sides.every((s) => s === 0)
  return sides.map((s) => `${s === 0 && !all ? 0 : next(SPACE_STEPS, s, dir)}px`).join(' ')
}

/** A look as a person reads it: "16", "Bold", "24", "Round". Of a space with several sides, the widest. */
export function shortValue(prop: Quick, v: string | undefined): string {
  if (!v) return '–'
  if (prop === 'border-radius') return /%/.test(v) || (px(v) ?? 0) >= 999 ? 'Round' : String(Math.round(px(v) ?? 0))
  if (prop === 'padding') {
    return String(Math.max(...v.split(/\s+/).map((x) => Math.round(px(x) ?? 0))))
  }
  if (prop === 'font-weight') {
    const n = px(v) ?? 400
    return n < 350 ? 'Light' : n < 450 ? 'Normal' : n < 550 ? 'Medium' : n < 650 ? 'Half bold' : n < 750 ? 'Bold' : 'Heavy'
  }
  return String(Math.round(px(v) ?? 0))
}

export interface Rgb { r: number; g: number; b: number; a: number }

export function parseColor(v: string | undefined): Rgb | null {
  if (!v) return null
  const s = v.trim().toLowerCase()
  let m = /^#([0-9a-f]{3,8})$/.exec(s)
  if (m) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('')
    if (h.length !== 6 && h.length !== 8) return null
    const n = (i: number): number => parseInt(h.slice(i, i + 2), 16)
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 }
  }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(s)
  if (!m) return null
  const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? Number(m[4].slice(0, -1)) / 100 : Number(m[4])
  const c = (x: string): number => Math.max(0, Math.min(255, Math.round(Number(x))))
  return { r: c(m[1]), g: c(m[2]), b: c(m[3]), a: Math.max(0, Math.min(1, a)) }
}

export const toHex = (c: Rgb): string => '#' + [c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, '0')).join('')
/** Whether a tick on this colour should be dark. */
export const isLight = (c: Rgb): boolean => (c.r * 299 + c.g * 587 + c.b * 114) / 1000 > 150

/**
 * The page's own colours, the ones used most first: every colour the page named for the things pointed at, with
 * near twins and see-through ones left out.
 */
export function palette(seenColors: string[], limit = 8): string[] {
  const count = new Map<string, { c: Rgb; n: number; first: number }>()
  seenColors.forEach((v, i) => {
    const c = parseColor(v)
    if (!c || c.a < 0.5) return
    const k = toHex(c)
    const e = count.get(k)
    if (e) e.n++
    else count.set(k, { c, n: 1, first: i })
  })
  const out: Rgb[] = []
  for (const e of [...count.values()].sort((a, b) => b.n - a.n || a.first - b.first)) {
    if (out.some((o) => Math.abs(o.r - e.c.r) + Math.abs(o.g - e.c.g) + Math.abs(o.b - e.c.b) < 24)) continue
    out.push(e.c)
    if (out.length >= limit) break
  }
  return out.map(toHex)
}

// ───────────── tables ─────────────

/** A table file as rows of cells. Reads commas, semicolons or tabs, and quoted cells with line breaks in them. */
export function parseTable(text: string, maxRows = 400, maxCols = 40): { rows: string[][]; more: boolean } {
  const head = text.slice(0, 2000).split(/\r?\n/, 1)[0] || ''
  const n = (ch: string): number => head.split(ch).length - 1
  const sep = n('\t') > n(',') && n('\t') >= n(';') ? '\t' : n(';') > n(',') ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  let more = false
  const endCell = (): void => { if (row.length < maxCols) row.push(cell.length > 400 ? cell.slice(0, 399) + '…' : cell); cell = '' }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ } else quoted = false
      } else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) endCell()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endCell()
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
      if (rows.length >= maxRows) { more = i < text.length - 1; break }
    } else cell += ch
  }
  if (!more && (cell !== '' || row.length)) { endCell(); if (row.length > 1 || row[0] !== '') rows.push(row) }
  return { rows, more }
}

// ───────────── starting the project ─────────────

/** Why a start failed, in one line: the last line that names an error, else the last line it printed. */
export function whyFailed(tail: string | undefined): string {
  const lines = (tail || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  // Lines of a stack trace ("at Server.onError (…)") name a place, not the trouble.
  const said = lines.filter((l) => !/^at\s+\S/.test(l))
  const hit = [...said].reverse().find((l) => /error|cannot|not found|failed|missing|denied|EADDRINUSE|ENOENT/i.test(l)) || said[said.length - 1] || lines[lines.length - 1]
  return hit ? cut(hit, 180) : 'It stopped without saying why.'
}

/** The message that asks the lead to fix a project that does not start. The person reads it before it is sent. */
export function fixRequest(run: Pick<DevRun, 'script' | 'command' | 'tail'>, lead: string): string {
  const tail = (run.tail || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim().split(/\r?\n/).slice(-14).join('\n')
  return `${lead ? `${lead}, the` : 'The'} project does not start. I ran "${run.script}" (${run.command}) and it stopped${tail ? ' with:\n\n```\n' + tail + '\n```\n' : '.\n'}\nPlease find out why, fix it, and show the result when it runs.`
}
