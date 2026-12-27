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
  /** Addresses its scripts may fetch from, each allowed by the person by name. Without them they reach none. */
  reaches?: string[]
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

export const BUTTON_LIMITS = { asks: 5, steps: 8, uses: 12, reaches: 4, name: 40, prompt: 4000, material: 40_000, answer: 6000, scriptMs: 5 * 60_000 }
/** The programs a step may start. Anything else a job needed makes it no button. */
export const PROGRAMS = ['node', 'python', 'git', 'ffmpeg', 'powershell'] as const

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const ID = /^[a-z][a-z0-9_-]{0,30}$/i
/** A path from a folder that stays in it, with nothing a program would read as something else. */
export const inside = (p: string): boolean => !!p && !/^([a-z]:|[\\/~-])/i.test(p) && !p.split(/[\\/]/).includes('..') && !/[\0-\x1f<>"|?*]/.test(p) // eslint-disable-line no-control-regex

/** What Git may be asked in a button: nothing that writes, and nothing that leaves this computer. */
const GIT_READS = /^(?:log|show|diff|diff-tree|shortlog|status|rev-list|rev-parse|ls-files|ls-tree|cat-file|blame|annotate|describe|for-each-ref|name-rev|merge-base|grep|count-objects|whatchanged|show-ref|cherry)$/
/** Ways for a reading command to write a file or to start a program after all. */
const GIT_NOT = /^(?:-O.*|--output(?:=.*)?|--open-files-in-pager.*|--ext-diff|--textconv|--filters|--contents(?:=.*)?|--show-signature|--remerge-diff)$/
const GIT_NOT_IN: Record<string, RegExp> = { grep: /^-[a-zA-Z]*O/, 'cat-file': /^--batch/ }
/** Ways for ffmpeg to reach past the work folder: an address, a shared folder, another place on this computer. */
const FAR_WORD = /\b(?:https?|httpproxy|ftp|sftp|tcp|udp|udplite|tls|dtls|rtmp\w*|rtsps?|rtp|srtp?|sctp|smb|gophers?|icecast|ipfs|ipns|unix|amqp|zmq|mmsh?|mmst|rist|ffrtmp\w*|prompeg|libssh)\s*:|\/\/|\\\\|^[a-z]:|^[\\/~]|(?:^|[=\\/])\.\.(?:[\\/]|$)|=\s*(?:[a-z]:|[\\/])/i
const NET_PS = /\b(?:Invoke-WebRequest|Invoke-RestMethod|iwr|irm|curl|wget|Start-BitsTransfer|Send-MailMessage|Test-(?:Net)?Connection|Resolve-DnsName|New-PSSession|Enter-PSSession|Invoke-Command)\b|\bNet\.(?:Web|Http|Sockets|Mail|Dns|WebSockets|Ftp)|\b(?:WinHttp|MSXML2|InternetExplorer|Microsoft\.XMLHTTP|Outlook)\b/i
const STARTS_PS = /\b(?:Start-Process|saps|Invoke-Expression|iex|Add-Type|Start-Job|Register-ScheduledTask|Invoke-WmiMethod|Invoke-CimMethod|EncodedCommand|FromBase64String|ScriptBlock\]?::Create|WScript\.Shell|Shell\.Application|Diagnostics\.Process)\b|(?:^|[\n;|&({])\s*(?:node|python3?|py|cmd|powershell|pwsh|bash|sh|wsl|git|gh|npm|npx|pnpm|yarn|curl|wget|ssh|scp|sftp|ftp|rclone|aws|certutil|bitsadmin|mshta|rundll32|regsvr32|schtasks|net|robocopy|xcopy)(?:\.exe)?\s|&\s*(?:\(|\$|['"])/i

/** What a PowerShell script of a button may not hold: it cannot be held while it runs, so it is read before. */
export function powershellOdd(text: string, reaches: string[]): string | null {
  if (STARTS_PS.test(text)) return 'starts another program or hides what it does. Give a program a step of its own.'
  if (!NET_PS.test(text)) return /\\\\[a-z0-9_.-]+\\/i.test(text) ? 'opens a folder of another computer.' : null
  const to = [...text.matchAll(/\bhttps?:\/\/([^/\s'"$:?#]*)/gi)].map((m) => m[1].toLowerCase())
  return to.length && to.every((h) => reaches.includes(h)) ? null : 'goes to the network. A script reaches only addresses that stand in "reaches" and in the script, whole.'
}

/** What is wrong with the words of one step, as it would run; null when nothing is. */
export function stepOdd(run: string[], files: string[]): string | null {
  const [name, ...rest] = run
  if (!(PROGRAMS as readonly string[]).includes(name)) return `the first word of "run" is one of ${PROGRAMS.join(', ')}.`
  if (rest.some((w) => /[\0\r\n]/.test(w))) return 'a word of "run" holds a line break.'
  if (name === 'git') {
    if (!GIT_READS.test(rest[0] || '')) return `Git only reads in a button (log, show, diff, status and the like), and it runs in the project's folder by itself, so "run" goes on with that word. "${rest[0] || ''}" is not one of them.`
    const not = rest.slice(1).find((w) => GIT_NOT.test(w) || GIT_NOT_IN[rest[0]]?.test(w))
    return not ? `Git only reads in a button, so not with ${not}.` : null
  }
  if (name === 'ffmpeg') {
    const far = rest.find((w) => FAR_WORD.test(w))
    return far ? `ffmpeg works in the work folder only, with paths from there: not "${far.slice(0, 80)}". A script can copy a file there first.` : null
  }
  return files.includes(rest[0]) ? null : `the second word of "run" is a script beside button.json; "${rest[0] || ''}" is not there.`
}
/** A step as it runs, in one line to read. */
export const stepLine = (s: ButtonStep): string => (s.kind === 'ask' ? `ask a model about ${s.about.join(', ')}: ${s.prompt}` : s.run.map((w) => (/^[\w@%+=:,./\\-]+$/.test(w) ? w : JSON.stringify(w))).join(' '))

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
    else {
      const odd = stepOdd(run, files)
      if (odd) wrong.push(`steps[${i}]: ${odd}`)
    }
    return { ...base, kind: 'script', run }
  })
  if (!steps.length) wrong.push('"steps" is empty.')
  if (steps.length > BUTTON_LIMITS.steps) wrong.push(`"steps" has more than ${BUTTON_LIMITS.steps}.`)
  const uses = list('uses').map(str).filter(Boolean)
  const made = list('made').map(str).filter(Boolean)
  if (uses.length > BUTTON_LIMITS.uses || !uses.every(inside)) wrong.push(`"uses" has at most ${BUTTON_LIMITS.uses} paths from the project's folder.`)
  if (!made.length || !made.every(inside)) wrong.push('"made" names the results of the job you just did, as paths from the project\'s folder.')
  const reaches = [...new Set(list('reaches').map((x) => str(x).toLowerCase()).filter(Boolean))]
  if (reaches.length > BUTTON_LIMITS.reaches || !reaches.every((h) => /^(?=.{4,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(h))) wrong.push(`"reaches" has at most ${BUTTON_LIMITS.reaches} plain addresses like api.example.com, without https:// and without a star.`)
  return wrong.length ? { wrong } : { plan: { name, does, asks, uses, steps, made, ...(reaches.length ? { reaches } : {}) } }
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
  /** Addresses the person allowed its scripts to fetch from. */
  reaches?: string[]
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
