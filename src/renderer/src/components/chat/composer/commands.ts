// The "/" and "@" lists of the message box, without React: what each command does in a person's words, finding by a
// few letters, what was used lately, and what the words before the cursor ask for. Pure apart from the small list of
// recent commands. Held by scripts/checks/calmbox90.ts.

import type { Account } from '@shared/types'
import type { Shown } from '@shared/preview'
import { APP_COMMANDS } from '@shared/auto'

// ───────────── finding ─────────────

/**
 * How well `q` finds `text`: higher is better, 0 is not at all. The start of the text, then the start of a word, then
 * anywhere in it, then the letters in order ("rsch" finds "research"). Both are lower case already.
 */
export function fuzzy(q: string, text: string): number {
  if (!q) return 1
  const at = text.indexOf(q)
  if (at === 0) return q.length === text.length ? 100 : 90 - Math.min(20, text.length - q.length) * 0.5
  if (at > 0) return (/[\w]/.test(text[at - 1]) ? 50 : 70) - Math.min(20, at) * 0.4
  if (q.length < 3) return 0
  // In order, with gaps: the first letter has to begin a word, and it must not be spread all over the text.
  let from = 0
  for (;;) {
    const start = text.indexOf(q[0], from)
    if (start < 0) return 0
    if (start === 0 || !/[\w]/.test(text[start - 1])) {
      let i = start + 1
      let n = 1
      while (n < q.length && i < text.length) {
        if (text[i] === q[n]) n++
        i++
      }
      if (n === q.length && i - start <= q.length * 3) return 34 - Math.min(20, i - start - q.length)
    }
    from = start + 1
  }
}

// ───────────── commands ─────────────

export type Command = { name: string; description: string; hint?: string; app?: boolean; disabled?: boolean }

/** A row of the "/" list: what it does, in words, and the typed form beside it. */
export interface CommandRow extends Command {
  title: string
  /** What to write after it, when it needs something. */
  then?: string
  recent?: boolean
}

/** What a person would say each command does, what to write after it, and other words it is looked for by. */
const PLAIN: Record<string, { title: string; then?: string; also?: string }> = {
  auto: { title: 'Auto: the lead decides how to work', then: 'your message', also: 'team normal default' },
  quick: { title: 'Quick: a short answer, fast', then: 'your question', also: 'short light' },
  max: { title: 'Max: the strongest models, high effort', then: 'your message, or on and off to keep it', also: 'ultra best effort' },
  direct: { title: 'One model, without a team', then: 'your message', also: 'single alone' },
  goal: { title: 'Keep going until it is done', then: 'what done looks like', also: 'until finish' },
  plan: { title: 'See a plan before anything changes', then: 'what you want done', also: 'first approve' },
  side: { title: 'Ask on the side, the work goes on', also: 'aside question' },
  progress: { title: 'See what everyone is doing', also: 'status activity' },
  verified: { title: 'Have someone else check the result', then: 'what you want done', also: 'thorough review test' },
  research: { title: 'Research, with a source for every claim', then: 'your question', also: 'deep web search sources' },
  council: { title: 'Ask every model and compare', then: 'your question', also: 'opinions vote' },
  loop: { title: 'Repeat this by itself', then: 'how often (15m, 2h, 1d) and what to do', also: 'every schedule timer' },
  watch: { title: 'Keep an eye on something for me', then: 'what to watch', also: 'monitor notify' },
  github: { title: 'Start from a GitHub issue or pull request', then: 'its address, or nothing to choose one', also: 'pr actions repository' },
  learn: { title: 'Learn a skill and keep it', then: 'the topic', also: 'study youtube' },
  gocrazy: { title: 'Go crazy: build many versions, keep the best', then: 'what to make', also: 'compete' },
}

const ORDER = Object.keys(PLAIN)

/** The eight that are shown with nothing typed. Every other one is found by its first letters or by what it does. */
export const SHOWN_COMMANDS: readonly string[] = ['plan', 'goal', 'loop', 'watch', 'research', 'side', 'github', 'learn']

/** A teammate's own command, by the first thing it says of itself. */
const ownTitle = (c: Command): string => c.description?.replace(/\s+/g, ' ').trim().split(/(?<=[a-z)])\.\s/)[0].replace(/\.$/, '') || c.name.replace(/[-_:]+/g, ' ')

export const RECENT_COMMANDS = 'ensemble.commands.recent'
export function readRecentCommands(raw: string | null): string[] {
  try {
    const list: unknown = JSON.parse(raw || '[]')
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, 3) : []
  } catch {
    return []
  }
}
export const addRecentCommand = (list: string[], name: string): string[] => [name, ...list.filter((x) => x !== name)].slice(0, 3)

/**
 * The commands for what is typed after "/". With nothing typed: eight, the ones used last first (whichever they are).
 * With letters: all of the app's and the teammate's own, the best find first, a recent one winning a close call.
 */
export function commandRows(q: string, known: Command[] = [], o: { pinned?: boolean; recent?: string[]; most?: number } = {}): CommandRow[] {
  const recent = o.recent || []
  const app = ORDER.flatMap((name): CommandRow[] => {
    const c = APP_COMMANDS.find((x) => x.name === name)
    if (!c) return []
    const off = name === 'gocrazy' && !o.pinned
    return [{ ...c, ...PLAIN[name], app: true, ...(off ? { disabled: true, then: undefined, title: 'Go crazy: pin Max first (Alt+U)' } : {}) }]
  })
  // One the app gained since, without words of its own yet, is still offered.
  for (const c of APP_COMMANDS) if (!PLAIN[c.name]) app.push({ ...c, app: true, title: c.description })
  // A teammate's own command of the same name would never be reached: the app answers first.
  const theirs = known.filter((c) => !APP_COMMANDS.some((a) => a.name === c.name.toLowerCase())).map((c): CommandRow => ({ ...c, app: false, title: ownTitle(c), then: c.hint }))
  const all = [...app, ...theirs]
  if (!q) {
    const first = recent.flatMap((name) => all.filter((c) => c.name === name && !c.disabled).map((c) => ({ ...c, recent: true })))
    return [...first, ...SHOWN_COMMANDS.flatMap((name) => app.filter((c) => c.name === name && !first.some((f) => f.name === name)))].slice(0, SHOWN_COMMANDS.length)
  }
  const found = all
    .map((c, i) => {
      const name = c.name.toLowerCase()
      const also = PLAIN[c.name]?.also || ''
      const s = Math.max(fuzzy(q, name) * 1.1, fuzzy(q, c.title.toLowerCase()) * 0.8, also ? fuzzy(q, also) * 0.7 : 0)
      return { c, i, s: s && s + (recent.includes(c.name) ? 6 : 0) + (c.app ? 3 : 0) }
    })
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || a.i - b.i)
  // With a good find on top, the far ones only stand in the way.
  return found.filter((x) => x.s >= found[0].s * 0.62).slice(0, o.most ?? 12).map((x) => x.c)
}

// ───────────── people, files and results ─────────────

export type Thing =
  | { kind: 'agent'; key: string; name: string; account: Account; note?: string }
  | { kind: 'result'; key: string; name: string; path?: string; url?: string; note?: string }
  | { kind: 'file'; key: string; name: string; path: string; note?: string }

/** A folder's file names, made ready once so that finding in them costs next to nothing with each letter. */
export interface Names { paths: string[]; low: string[] }
export const readyNames = (paths: string[]): Names => ({ paths, low: paths.map((p) => p.toLowerCase()) })

const base = (p: string): string => p.slice(p.lastIndexOf('/') + 1)
const folder = (p: string): string => p.slice(0, Math.max(0, p.lastIndexOf('/')))
const fileThing = (path: string, note?: string): Thing => ({ kind: 'file', key: 'f:' + path, name: base(path), path, note: note ?? folder(path) })

/** The best few files for some letters. A name counts more than its folder, a short path more than a deep one. */
export function findFiles(q: string, names: Names, most: number): { path: string; s: number }[] {
  const best: { path: string; s: number }[] = []
  const add = (path: string, s: number): void => {
    if (best.length === most && s <= best[most - 1].s) return
    let i = best.length
    while (i > 0 && best[i - 1].s < s) i--
    best.splice(i, 0, { path, s })
    if (best.length > most) best.pop()
  }
  const low = names.low
  for (let i = 0; i < low.length; i++) {
    const p = low[i]
    const at = p.lastIndexOf(q)
    if (at < 0) continue
    const cut = p.lastIndexOf('/') + 1
    const s = at >= cut || q.includes('/') ? fuzzy(q, q.includes('/') ? p : p.slice(cut)) || 45 : 30
    add(names.paths[i], s - Math.min(10, p.length / 20))
  }
  // Letters with gaps only when the plain search found too little: it is the slower of the two.
  if (best.length < Math.min(3, most) && q.length > 2) {
    for (let i = 0; i < low.length; i++) {
      if (low[i].includes(q)) continue
      const s = fuzzy(q, low[i].slice(low[i].lastIndexOf('/') + 1))
      if (s) add(names.paths[i], s - Math.min(10, low[i].length / 20))
    }
  }
  return best
}

/**
 * What "@" offers, best first: who is here, what this chat made, and the files of its folder, in one list. With
 * nothing typed: the people, then what was made and touched here.
 */
export function thingsFor(q: string, o: { team: Account[]; leadId?: string; results: Shown[]; touched: string[]; names: Names | null; most?: number }): Thing[] {
  const most = o.most ?? 10
  const low = q.toLowerCase()
  const tight = low.replace(/\s+/g, '')
  const agents = o.team.map((a): Thing => ({ kind: 'agent', key: 'a:' + a.id, name: a.name, account: a, note: a.id === o.leadId ? 'Lead' : a.role?.trim() || 'Teammate' }))
  const results = o.results.map((r): Thing => ({ kind: 'result', key: 'r:' + r.id, name: r.title, path: r.path, url: r.url, note: 'Result' }))
  const shown = new Set(o.results.map((r) => r.path?.toLowerCase()).filter(Boolean))
  const touched = o.touched.filter((p) => !shown.has(p.toLowerCase()))
  if (!low) return [...agents.slice(0, 6), ...results.slice(0, 3), ...touched.slice(0, 4).map((p) => fileThing(p))].slice(0, most + 3)
  const scored: { t: Thing; s: number }[] = []
  for (const t of agents) {
    const s = Math.max(fuzzy(tight, t.name.toLowerCase().replace(/\s+/g, '')), t.note ? fuzzy(low, t.note.toLowerCase()) * 0.5 : 0)
    if (s) scored.push({ t, s: s + 12 })
  }
  for (const t of results) {
    const path = t.kind === 'result' ? t.path : undefined
    const s = Math.max(fuzzy(low, t.name.toLowerCase()), path ? fuzzy(low, base(path).toLowerCase()) : 0)
    if (s) scored.push({ t, s: s + 10 })
  }
  const lately = new Set(touched.map((p) => p.toLowerCase()))
  const files = o.names ? findFiles(low, o.names, most) : []
  // Touched here but not in the list of names: made a moment ago.
  for (const p of touched) if (!files.some((f) => f.path.toLowerCase() === p.toLowerCase())) {
    const s = fuzzy(low, base(p).toLowerCase())
    if (s) files.push({ path: p, s })
  }
  for (const f of files) if (!shown.has(f.path.toLowerCase())) scored.push({ t: fileThing(f.path), s: f.s + (lately.has(f.path.toLowerCase()) ? 8 : 0) })
  return scored.sort((a, b) => b.s - a.s).slice(0, most).map((x) => x.t)
}

/** What stands in the message for one of them. */
export function thingText(t: Thing): string {
  if (t.kind === 'agent') return `@${t.name} `
  const at = t.kind === 'file' ? t.path : t.path || ''
  if (!at) return `${t.name}${t.kind === 'result' && t.url ? ` (${t.url})` : ''} `
  return /\s/.test(at) ? `@"${at}" ` : `@${at} `
}

// ───────────── what is being typed ─────────────

export interface Asked {
  kind: 'command' | 'thing'
  /** The letters after the mark. */
  q: string
  /** Where the mark stands in the text, and where the letters end. */
  from: number
  to: number
}

/** "/" at the very start with nothing after the word, or "@" that begins a word, with the cursor in it. */
export function askedFor(text: string, caret: number): Asked | null {
  if (text[0] === '/' && caret > 0) {
    const cmd = /^\/([\w:-]*)$/.exec(text)
    if (cmd) return { kind: 'command', q: cmd[1].toLowerCase(), from: 0, to: text.length }
  }
  // Only the last stretch before the cursor is looked at, however long the message is.
  const start = Math.max(0, caret - 80)
  const m = /(?:^|[\s(,;])@([^\s@"]{0,70})$/.exec(text.slice(start, caret))
  if (!m) return null
  const from = caret - m[1].length - 1
  if (start > 0 && from === start) return null
  return { kind: 'thing', q: m[1], from, to: caret }
}

// ───────────── where the list goes ─────────────

export interface Place { side: 'up' | 'down'; max: number }

/** Above the box when it fits there, or when there is more room there than below. Never over the window's own bar. */
export function placeList(box: { top: number; bottom: number }, height: number, want: number, bar = 48): Place {
  const above = Math.floor(box.top - 8 - bar)
  const below = Math.floor(height - box.bottom - 8 - 10)
  const side = above >= want || above >= below ? 'up' : 'down'
  return { side, max: Math.max(120, Math.min(want, side === 'up' ? above : below)) }
}
