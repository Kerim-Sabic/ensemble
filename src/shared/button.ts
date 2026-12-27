// "Keep this as a button" (10.0, M9): a finished job that can be done again with something new. The shapes and the
// words, shared by the engine (src/main/buttons), the window (components/buttons) and the checks (button100).
//
// A button is a short list of saved steps. Most are scripts, which cost no allowance. Where words or judgement are
// needed, one small question goes to a model, without tools and without a history. Whoever did the job writes the
// steps; the app proves them by repeating the first job before it keeps anything.

export type AskKind = 'file' | 'folder' | 'text' | 'date' | 'choice'

/** One thing that changes from time to time, asked before a run. */
export interface ButtonAsk {
  id: string
  /** What the person reads above the box: "This week's sales file". */
  label: string
  kind: AskKind
  choices?: string[]
  /** What it was the first time. Files and folders as a path from the project's folder. */
  first: string
}

export type ButtonStep =
  /** A saved script. `run`: the program, then the script's name in the button's folder, then plain words. */
  | { id: string; kind: 'script'; says: string; run: string[] }
  /** One question to a model. `about`: files in the work folder it is given. `fields`: what it answers, each with what is wanted. */
  | { id: string; kind: 'ask'; says: string; prompt: string; about: string[]; fields: Record<string, string> }

export interface ButtonPlan {
  name: string
  /** One sentence: what comes out. */
  does: string
  asks: ButtonAsk[]
  /** Files of the project every run reads as they are then (a price list, a template), as paths from its folder. */
  uses: string[]
  steps: ButtonStep[]
  /** Where the first job left its results, as paths from the project's folder. */
  made: string[]
}

export interface ButtonRun {
  id: string
  at: number
  ms: number
  inputs: Record<string, string>
  state: 'done' | 'handed' | 'stopped'
  /** Where the results are now. */
  results?: string[]
  /** What the steps want the person to know. */
  notes?: string[]
  /** Why the team has to look at it, in one sentence. */
  why?: string
  /** At list prices. */
  usd?: number
  /** Nobody pressed it: a schedule did. */
  bySchedule?: boolean
}

export const BUTTON_LIMITS = { asks: 5, steps: 8, uses: 12, name: 40, prompt: 4000, material: 40_000, answer: 6000, scriptMs: 5 * 60_000 }
/** The programs a step may start. Anything else a job needed makes it no button. */
export const PROGRAMS = ['node', 'python', 'git', 'ffmpeg', 'powershell'] as const

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const ID = /^[a-z][a-z0-9_-]{0,30}$/i
/** A path from a folder that stays in it, with nothing a program would read as something else. */
export const inside = (p: string): boolean => !!p && !/^([a-z]:|[\\/~-])/i.test(p) && !p.split(/[\\/]/).includes('..') && !/[\0-\x1f<>"|?*]/.test(p) // eslint-disable-line no-control-regex

/** Reads what the agent wrote. Everything that is wrong with it comes back at once, in words it can act on. */
export function readPlan(raw: unknown, files: string[]): { plan: ButtonPlan } | { wrong: string[] } {
  const wrong: string[] = []
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>
  const list = (k: string): unknown[] => (Array.isArray(o[k]) ? (o[k] as unknown[]) : [])
  const name = str(o.name)
  const does = str(o.does)
  if (!name || name.length > BUTTON_LIMITS.name) wrong.push(`"name" is missing or over ${BUTTON_LIMITS.name} characters.`)
  if (!does) wrong.push('"does" is missing.')
  const ids = new Set<string>()
  const own = (id: string, where: string): void => {
    if (!ID.test(id)) wrong.push(`${where}: "id" must be a short plain word.`)
    else if (ids.has(id)) wrong.push(`${where}: the id "${id}" is used twice.`)
    ids.add(id)
  }
  const asks = list('asks').map((a, i): ButtonAsk => {
    const x = (a || {}) as Record<string, unknown>
    const ask: ButtonAsk = { id: str(x.id), label: str(x.label), kind: str(x.kind) as AskKind, first: str(x.first) }
    own(ask.id, `asks[${i}]`)
    if (!ask.label) wrong.push(`asks[${i}]: "label" is missing.`)
    if (!['file', 'folder', 'text', 'date', 'choice'].includes(ask.kind)) wrong.push(`asks[${i}]: "kind" is file, folder, text, date or choice.`)
    if (!ask.first) wrong.push(`asks[${i}]: "first" is missing: what it was in the job you just did.`)
    if ((ask.kind === 'file' || ask.kind === 'folder') && ask.first && !inside(ask.first)) wrong.push(`asks[${i}]: "first" is a path from the project's folder.`)
    if (ask.kind === 'choice') {
      ask.choices = (Array.isArray(x.choices) ? x.choices : []).map(str).filter(Boolean)
      if (ask.choices.length < 2) wrong.push(`asks[${i}]: "choices" needs at least two.`)
    }
    return ask
  })
  if (!asks.length) wrong.push('"asks" is empty: a button needs at least one thing that changes.')
  if (asks.length > BUTTON_LIMITS.asks) wrong.push(`"asks" has more than ${BUTTON_LIMITS.asks}: work out what follows from the others.`)
  const steps = list('steps').map((s, i): ButtonStep => {
    const x = (s || {}) as Record<string, unknown>
    const base = { id: str(x.id), says: str(x.says) }
    own(base.id, `steps[${i}]`)
    if (!base.says) wrong.push(`steps[${i}]: "says" is missing.`)
    if (x.kind === 'ask') {
      const fields = Object.fromEntries(Object.entries((x.fields && typeof x.fields === 'object' ? x.fields : {}) as Record<string, unknown>).map(([k, v]) => [k, str(v)]))
      const about = (Array.isArray(x.about) ? x.about : []).map(str).filter(Boolean)
      const prompt = str(x.prompt)
      if (!prompt || prompt.length > BUTTON_LIMITS.prompt) wrong.push(`steps[${i}]: "prompt" is missing or over ${BUTTON_LIMITS.prompt} characters.`)
      if (!Object.keys(fields).length) wrong.push(`steps[${i}]: "fields" is empty.`)
      if (!about.length || !about.every(inside)) wrong.push(`steps[${i}]: "about" names the files in the work folder the question is about.`)
      return { ...base, kind: 'ask', prompt, about, fields }
    }
    const run = (Array.isArray(x.run) ? x.run : []).map((w) => String(w))
    if (x.kind !== 'script') wrong.push(`steps[${i}]: "kind" is script or ask.`)
    else if (!(PROGRAMS as readonly string[]).includes(run[0])) wrong.push(`steps[${i}]: the first word of "run" is one of ${PROGRAMS.join(', ')}.`)
    else if (!['git', 'ffmpeg'].includes(run[0]) && !files.includes(run[1])) wrong.push(`steps[${i}]: the second word of "run" is a script beside button.json; "${run[1] || ''}" is not there.`)
    return { ...base, kind: 'script', run }
  })
  if (!steps.length) wrong.push('"steps" is empty.')
  if (steps.length > BUTTON_LIMITS.steps) wrong.push(`"steps" has more than ${BUTTON_LIMITS.steps}.`)
  const uses = list('uses').map(str).filter(Boolean)
  const made = list('made').map(str).filter(Boolean)
  if (uses.length > BUTTON_LIMITS.uses || !uses.every(inside)) wrong.push(`"uses" has at most ${BUTTON_LIMITS.uses} paths from the project's folder.`)
  if (!made.length || !made.every(inside)) wrong.push('"made" names the results of the job you just did, as paths from the project\'s folder.')
  return wrong.length ? { wrong } : { plan: { name, does, asks, uses, steps, made } }
}

// ───────────── numbers: what a model may not make up, and what a repeated job must have again ─────────────

/** The text a person sees in a page or a document. */
export function visible(text: string): string {
  return text
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&thinsp;|[\u00a0\u2009\u202f]/g, ' ')
    .replace(/&euro;/g, '€').replace(/&amp;/g, '&').replace(/&minus;|\u2212/g, '-')
    .replace(/&[a-z]+;|&#\d+;/gi, ' ')
}

/** Every number in a text as plain digits, whichever way it is written: 1,234.50 and 1.234,5 are both 1234.5. */
export function numbersIn(text: string): string[] {
  return (text.match(/\d+(?:(?:[.,']|\s(?=\d{3}(?!\d)))\d+)*/g) || []).flatMap((n) => {
    const parts = n.split(/[.,'\s]/)
    // A date or a version: each part for itself.
    if (parts.length > 2 && !parts.slice(1, -1).every((p) => p.length === 3)) return parts.map((p) => String(Number(p)))
    const last = parts[parts.length - 1]
    const marks = n.replace(/\d/g, '')
    const whole = parts.length > 1 && last.length === 3 && new Set(marks).size === 1 && parts[0].length <= 3 && parts[0] !== '0'
    return [String(Number(whole || parts.length === 1 ? parts.join('') : `${parts.slice(0, -1).join('')}.${last}`))]
  })
}

/** Numbers in an answer that its material does not have. Small counts (up to 12) may be counted out. */
export function madeUp(answer: string, material: string): string[] {
  const known = new Set(numbersIn(material))
  const near = [...known].map(Number)
  return [...new Set(numbersIn(answer))].filter((n) => {
    const v = Number(n)
    // "about 12 %" for 12.4 is the same number, rounded.
    return !known.has(n) && !(Number.isInteger(v) && v <= 12) && !near.some((k) => Math.round(k) === v || Math.round(k * 10) / 10 === v || Math.round(k * 100) / 100 === v)
  })
}

/** What a button will do, in the order it does it, for the look before the first run. */
export function planWords(p: ButtonPlan): { says: string; who: 'script' | 'model' }[] {
  return p.steps.map((s) => ({ says: s.says, who: s.kind === 'ask' ? 'model' : 'script' }))
}

// ───────────── what the window sees ─────────────

export interface ButtonCard {
  id: string
  /** 'making': the agent writes the steps and the app tries them. 'failed': it could not be kept, and `why` says so. */
  state: 'making' | 'ready' | 'failed'
  name: string
  does: string
  cwd: string
  /** The chat it came from, and the request there. */
  chatId: string
  turnId: string
  asks: ButtonAsk[]
  steps: { says: string; who: 'script' | 'model' }[]
  uses: string[]
  /** What each box starts with: what it was last time. */
  last: Record<string, string>
  madeAt: number
  why?: string
  /** The latest first. */
  runs: ButtonRun[]
  running?: { id: string; step: number; says: string; at: number }
  /** What the job took the first time, at list prices, when that was measured. */
  firstUsd?: number
  /** The person has seen what it does and pressed Run at least once. */
  known: boolean
}

export type ButtonAnswer = { ok: true; run: ButtonRun } | { ok: false; why: string }

/** What the agent says once it has handed the steps over. It is about the button, never the result of the job. */
export const HANDED_IN = /^\s*(?:Kept|Not kept|Repaired|Not repaired|Stopped|It could not be kept as a button)\.?\s*$/i

/** Words that say a job comes back: by the calendar, or as a kind of paper that is made again and again. */
const AGAIN = /\b(?:week(?:ly|'s|s)?|month(?:ly|'s)?|daily|quarter(?:ly)?|year(?:ly)?|every|each time|again|last (?:week|month|quarter)|invoices?|reports?|release notes?|newsletter|minutes|time ?sheets?|statements?|export|january|february|march|april|june|july|august|september|october|november|december|w(?:oche|öchentlich)|monat(?:lich)?|rechnung|bericht|jede[nrs]?)\b/i
/** Something in the request that would be another one next time: a file, a folder, a date, a version. */
const CHANGES = /(?:[\w-]+[\\/])+[\w.-]*|\b[\w-]+\.(?:csv|tsv|xlsx?|json|txt|docx?|pdf|md|zip|jpe?g|png)\b|\b\d{4}-(?:w?\d{2})(?:-\d{2})?\b|\bv?\d+\.\d+(?:\.\d+)?\b/i
/** Results that are made new each time, not worked on. */
const PAPER = /\.(?:html?|md|txt|pdf|docx?|xlsx?|csv|pptx?|jpe?g|png|webp|gif|svg|mp3|wav|mp4)$/i
/** Work on something that stays: there is nothing to press again. */
const ONCE = /\b(?:fix|debug|refactor|implement|migrate|why|explain|what is|how do|redesign|bug|test suite)\b|\b(?:build|design|create|make|add|improve)\b[^.]{0,40}\b(?:landing page|website|site|app|feature|logo|game)\b/i

/** Is this a job that would make sense again? In doubt it is not said: an offer nobody needs is noise. */
export function comesBack(request: string, made: string[], changedCode: number): boolean {
  const papers = made.filter((m) => PAPER.test(m))
  if (!papers.length || papers.length < made.length || changedCode > 0) return false
  if (AGAIN.test(request) && CHANGES.test(request)) return true
  return CHANGES.test(request) && !ONCE.test(request)
}
