// What one answer put on show, for the card under it. Plain rules, checked in scripts/checks/made90.ts.
import type { Finding } from '@shared/look'
import type { Shown, ShownVersion } from '@shared/preview'

export interface MadeThing {
  shown: Shown
  /** The version this answer left. */
  at: ShownVersion
  /** Nothing newer came after it. */
  newest: boolean
}

/** The list of what is on show hears of a file a moment after the step that wrote it. */
const LATE = 5_000
/** Cards under one answer; the rest is a number. */
export const CARDS = 3

const MEDIA = new Set(['picture', 'video', 'audio'])
const WHOLE = new Set(['page', 'app'])

/**
 * The things that work between two moments left on show, the best to look at first. Pictures and sound the app only found
 * have a row of their own in the chat, and papers beside a page are part of making it: neither gets a card here.
 */
export function madeIn(shown: Shown[], from: number, to: number, by?: string): MadeThing[] {
  const out: MadeThing[] = []
  for (const s of shown) {
    if (s.from === 'found' && MEDIA.has(s.kind)) continue
    const versions = s.versions?.length ? s.versions : [{ v: s.version, at: s.at, by: s.by, note: s.note }]
    const at = versions.findLast((v) => v.at >= from && v.at <= to + LATE && (!by || v.by === by))
    if (at) out.push({ shown: s, at, newest: at.v === versions[versions.length - 1].v })
  }
  const whole = out.some((m) => WHOLE.has(m.shown.kind))
  const rank = (m: MadeThing): number => (m.shown.from === 'shown' ? 2 : 0) + (WHOLE.has(m.shown.kind) ? 1 : 0)
  return out.filter((m) => !whole || WHOLE.has(m.shown.kind) || m.shown.from === 'shown').sort((a, b) => rank(b) - rank(a) || b.at.at - a.at.at)
}

/** How the thing one show_result step put on show looked, as a picture's path: the version it left, or a later one while that has none. */
export function pictureOf(shown: Shown[], it: { ts: number; input?: unknown }): string | undefined {
  const input = (it.input && typeof it.input === 'object' ? it.input : {}) as { title?: unknown; path?: unknown; url?: unknown }
  const at = typeof input.path === 'string' ? input.path.replace(/\\/g, '/').toLowerCase() : ''
  const s = shown.find((x) => (at ? [x.path, x.full].some((p) => p && p.replace(/\\/g, '/').toLowerCase() === at) : !!input.url && x.url === input.url)) || shown.find((x) => x.title === input.title)
  if (!s) return undefined
  if (s.kind === 'picture') return s.full
  const versions = s.versions || []
  const from = Math.max(0, versions.findIndex((v) => v.at >= it.ts))
  return versions.slice(from).find((v) => v.look)?.look
}

/** What was found when the app opened it. An older version says nothing: a newer one took its place, and is the one to fix. */
export const lookOf = (m: MadeThing): Finding[] | undefined => (m.newest ? m.at.found : undefined)

/** "Version 2 · Main". An older one says what opening it leads to. */
export function madeLine(m: MadeThing): string {
  const v = m.at.v > 1 ? `Version ${m.at.v}` : m.newest ? 'First version' : 'Version 1'
  return [v, m.at.by].filter(Boolean).join(' · ')
}
