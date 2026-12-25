// What one agent's window shows at one moment: the file it writes, its terminal, the pages it reads, the words it
// thinks or answers with. Worked out from its rows and, for the step under way, from what is live. What was shown
// last stays until something new has something to show, so a window never blinks empty between two steps.
// Pure, so scripts/checks/scene90.ts can check it.

import type { Item } from '@shared/types'
import { lineCount, liveTail, screenText, type StepLive } from '@shared/live'
import { describeTool, IMAGE_EXT, type ToolIcon } from '@shared/tools'
import { runOf, runSummary } from '@shared/trace'
import { reportWords } from '@shared/outcome'
import { firstAfter, progressAt } from '@shared/worktime'
import { countRows, editRows, editSoFar, foldRows, type EditRow } from './edit-rows'

type Of<K extends Item['kind']> = Extract<Item, { kind: K }>
export type ToolItem = Of<'tool'>
export type ScreenItem = Of<'screen'>

export interface WebAsk {
  id: string
  /** The words searched for, or the page opened. */
  query?: string
  url?: string
  running: boolean
  results: { title: string; url: string }[]
  text?: string
}

export type Scene =
  /** A file being written or changed. For an edit `old` is what the model takes, and `rows` the edit line by line, when all of it is at hand. */
  | { kind: 'code'; id: string; path: string; change: 'write' | 'edit' | 'patch'; text: string; lines: number; old: string; oldLines: number; rows?: EditRow[]; writing: boolean; failed?: string }
  /** A file being read. */
  | { kind: 'file'; id: string; path: string; text: string; first: number }
  | { kind: 'terminal'; id: string; command: string; about: string; output: string; state: 'writing' | 'running' | 'done' | 'failed'; since: number; ms?: number; sum?: string; usual?: { mid: number; hi: number; atLeast?: boolean; from: number } }
  | { kind: 'web'; id: string; asks: WebAsk[] }
  /** A list of things found: files, matches, a helper's steps. */
  | { kind: 'found'; id: string; icon: ToolIcon; title: string; about: string; rows: string[]; running: boolean }
  | { kind: 'words'; id: string; of: 'thinking' | 'answer'; text: string; streaming: boolean }
  /** Words on a card: a brief, a note, the team board, what a connected service said. */
  | { kind: 'note'; id: string; icon: ToolIcon | 'brief' | 'ask'; title: string; about: string; text: string; writing: boolean; to?: string; from?: string }
  | { kind: 'picture'; id: string; path?: string; making: boolean; caption?: string; /** What it is a picture of, when its file's name says nothing. */ title?: string }
  | { kind: 'screen'; id: string; item: ScreenItem }
  | { kind: 'need'; id: string; item: Of<'permission'> | Of<'question'> | Of<'signin'> }

export interface SceneFrom {
  /** The moment to look at. Left out: now. */
  at?: number
  live?(id: string): StepLive | undefined
  /** Whether a row that is still being written has words by now: they do not go through its row. */
  wrote?(id: string): boolean
  /** A brief or a question being written, which has no row yet. */
  hidden?: { id: string; name: string }
  /** What a teammate is called, for the words around a brief. */
  nameOf?(id: string): string
  /** How a thing an agent put on show looked, as a picture's path, once there is one. */
  shownAs?(it: ToolItem): string | undefined
  /** Only things made, run or read in the present piece of work: no words, briefs or notes. For a window under a chat that already shows those. */
  steps?: boolean
  /** With `steps`: before the first of them, what it is thinking, or the report it was given, rather than an empty window. */
  before?: boolean
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const CUT = /\n… \d+ more characters$/

const isShow = (name: string): boolean => /(?:^|__)show_result$/.test(name)

/** How far back a scene is looked for. Past this the agent simply has nothing to show. */
const REACH = 400

export function sceneOf(items: Item[], from: SceneFrom = {}): Scene | null {
  const { at, live = () => undefined, wrote = () => false, hidden, nameOf = (x) => x, shownAs, steps, before } = from
  if (hidden && at === undefined && !steps) {
    const w = live(hidden.id)
    if (w?.kind === 'input' && (w.text || w.title)) {
      const ask = /(?:__|^)ask$/.test(hidden.name)
      const note = /(?:__|^)message$/.test(hidden.name)
      return { kind: 'note', id: hidden.id, icon: ask ? 'ask' : 'brief', title: w.title || (ask ? 'A question' : note ? 'A note' : 'A brief'), about: ask ? 'Asking' : note ? 'Writing to' : 'Writing a brief for', text: w.text, writing: true, to: w.to }
    }
  }
  const end = at === undefined ? items.length : firstAfter(items, at + 1)
  let words: Scene | null = null
  let spoken = false
  // A row without its first word yet hides nothing: the window keeps what it had.
  const says = (it: { id: string; text: string; streaming?: boolean }): boolean => !!it.text.trim() || (!!it.streaming && at === undefined && wrote(it.id))
  for (let i = end - 1; i >= Math.max(0, end - REACH); i--) {
    const it = items[i]
    if (steps && !/^(?:tool|screen|image)$/.test(it.kind)) {
      if (before && it.kind === 'thinking' && !words && says(it)) words = { kind: 'words', id: it.id, of: 'thinking', text: it.text, streaming: !!it.streaming && at === undefined }
      if (it.kind === 'user' && !it.withdrawn && !it.queued && !it.steered) return words
      if (it.kind !== 'peer') continue
      if (words || !before) return words
    }
    switch (it.kind) {
      case 'permission':
      case 'question':
      case 'signin':
        if (it.status === 'pending' && at === undefined) return { kind: 'need', id: it.id, item: it }
        break
      case 'assistant': {
        // Words between two steps count too: they stay until the next step has something to show.
        if (says(it)) return { kind: 'words', id: it.id, of: 'answer', text: it.text, streaming: !!it.streaming && at === undefined }
        if (!words && it.streaming) words = { kind: 'words', id: it.id, of: 'thinking', text: '', streaming: at === undefined }
        break
      }
      case 'thinking':
        if (spoken || !(says(it) || (!words && it.streaming))) break
        words = { kind: 'words', id: it.id, of: 'thinking', text: it.text, streaming: !!it.streaming && at === undefined }
        spoken = says(it)
        break
      case 'tool': {
        if (it.parentId) break
        const s = stepScene(items, i, at, live, shownAs)
        if (s) return s
        break
      }
      case 'screen':
        return { kind: 'screen', id: it.id, item: it }
      case 'image':
        if (it.media) break
        return { kind: 'picture', id: it.id, path: it.path, making: false, caption: it.caption }
      case 'delegate':
        return { kind: 'note', id: it.id, icon: 'brief', title: it.title, about: `Handed to ${nameOf(it.to)}`, text: it.brief, writing: false, to: it.to }
      case 'outgoing':
        return { kind: 'note', id: it.id, icon: 'team', title: `Note to ${nameOf(it.to)}`, about: '', text: it.text, writing: false, to: it.to }
      case 'ask':
        return { kind: 'note', id: it.id, icon: 'ask', title: it.text.length > 90 ? `Question for ${nameOf(it.to)}` : it.text, about: it.status === 'answered' ? `${nameOf(it.to)} answered` : `Asked ${nameOf(it.to)}`, text: it.answer || (it.text.length > 90 ? it.text : ''), writing: false, to: it.to }
      case 'peer':
        // Where its present work began: until it has something of its own to show, the window shows what it was asked.
        if (spoken) return words
        return { kind: 'note', id: it.id, icon: it.tag === 'question' ? 'ask' : 'brief', title: it.title || (it.tag === 'message' ? `Note from ${nameOf(it.from)}` : it.tag === 'question' ? `Question from ${nameOf(it.from)}` : 'A report'), about: it.tag === 'task' ? `Task from ${nameOf(it.from)}` : `From ${nameOf(it.from)}`, text: it.tag === 'result' ? reportWords(it.text) : it.text, writing: false, from: it.from }
      case 'user':
        if (it.withdrawn || it.queued || it.steered) break
        if (spoken) return words
        return { kind: 'note', id: it.id, icon: 'brief', title: '', about: 'You asked', text: it.text, writing: false }
    }
  }
  return words
}

/** What one step shows, or null when it has nothing to look at (yet). */
function stepScene(items: Item[], i: number, at: number | undefined, live: (id: string) => StepLive | undefined, shownAs?: SceneFrom['shownAs']): Scene | null {
  const it = items[i] as ToolItem
  const input = obj(it.input)
  const s = describeTool(it.name, it.input)
  const p = at === undefined ? null : progressAt(it, at)
  const now = p ? undefined : live(it.id)
  const running = p ? p.ran < 1 : it.status === 'running'
  const failed = !running && it.status === 'error'
  const path = str(input.file_path) || str(input.notebook_path) || str(input.path)

  if (s.icon === 'write' || s.icon === 'edit') {
    if (Array.isArray(input.changes)) {
      const changes = (input.changes as unknown[]).map(obj).filter((c) => str(c.path))
      const diff = changes.map((c) => str(c.diff)).filter(Boolean).join('\n')
      if (now?.kind === 'file' || diff) {
        const w = now?.kind === 'file' ? now : { text: part(diff, p?.wrote), lines: 0, path: undefined }
        return { kind: 'code', id: it.id, path: w.path || str(changes[changes.length - 1]?.path), change: 'patch', text: w.text, lines: plusMinus(diff || w.text).plus, old: '', oldLines: plusMinus(diff || w.text).minus, writing: running }
      }
      if (!changes.length) return null
      const word: Record<string, string> = { add: 'New', update: 'Changed', delete: 'Removed' }
      return { kind: 'found', id: it.id, icon: 'edit', title: changes.length === 1 ? 'Changed a file' : `Changed ${changes.length} files`, about: '', rows: changes.map((c) => `${word[str(c.kind)] || 'Changed'}  ${str(c.path)}`), running }
    }
    const w = written(input)
    const whole = !!w && !!it.input && ![input.content, input.contents, input.old_string, input.new_string].some((v) => CUT.test(str(v)))
    // What was seen being written stays on show, unless the row holds the whole of it: then it can be read from the top.
    if (now?.kind === 'file' && (now.path || path) && !whole) {
      const old = now.old || ''
      // Of a very long edit only the ends travel: those cannot be laid side by side.
      const all = now.change === 'edit' && lineCount(old) === (now.oldLines || 0) && lineCount(now.text) === now.lines
      return { kind: 'code', id: it.id, path: now.path || path, change: now.change, text: now.text, lines: now.lines, old, oldLines: now.oldLines || 0, ...(all ? { rows: editSoFar(old, now.text) } : {}), writing: running && !it.input, ...(failed ? { failed: it.output || 'It could not be saved.' } : {}) }
    }
    if (!path || !w) return null
    // The old text goes first, so for the first third of the time it is alone on the page.
    const f = p?.wrote ?? 1
    const text = part(w.text, w.change === 'edit' && w.old && f < 1 ? Math.max(0, (f - 0.3) / 0.7) : p?.wrote)
    const old = part(w.old, f / 0.3)
    const rows = f < 1 && w.change === 'edit' ? editSoFar(old, text) : w.rows
    return {
      kind: 'code', id: it.id, path, change: w.change, text, lines: f < 1 ? lineCount(text) : w.lines, old, oldLines: w.oldLines, ...(rows ? { rows } : {}),
      writing: p ? p.wrote < 1 : running && !it.input, ...(failed ? { failed: it.output || 'It could not be saved.' } : {}),
    }
  }

  if (s.icon === 'terminal') {
    const draft = now?.kind === 'input' ? now : null
    const command = str(input.command) || draft?.text || ''
    if (!command) return null
    const writing = p ? p.wrote < 1 : !it.input && it.status === 'running'
    const out = p ? part(screenText(it.output || ''), p.ran >= 1 ? 1 : p.ran * 0.9, true) : now?.kind === 'output' ? now.text : it.status === 'running' ? '' : liveTail(screenText(it.output || '').replace(/\s+$/, ''))
    const what = runOf(command)
    const sum = !running && what ? runSummary(it.output || '') : undefined
    return {
      kind: 'terminal', id: it.id, command: p ? part(command, p.wrote) || command.slice(0, 1) : command, about: str(input.description) || draft?.title || '', output: writing ? '' : out,
      state: writing ? 'writing' : running ? 'running' : failed ? 'failed' : 'done', since: (running && it.usual?.from) || it.ts + (it.wroteMs || 0),
      ...(running && !writing && it.usual ? { usual: it.usual } : {}),
      ...(it.durationMs !== undefined && !running ? { ms: Math.max(0, it.durationMs - (it.wroteMs || 0)) } : {}), ...(sum ? { sum } : {}),
    }
  }

  // A page put on show is looked at, not read about. Until there is a picture of it, what led to it stays.
  if (isShow(it.name)) {
    const look = running || failed ? undefined : shownAs?.(it)
    return look ? { kind: 'picture', id: it.id, path: look, making: false, title: str(input.title) || 'What it looks like' } : null
  }

  if (s.icon === 'web') {
    const asks = asksUpTo(items, i, at)
    return asks.length ? { kind: 'web', id: it.id, asks } : null
  }

  if (it.name === 'Read' || (s.icon === 'read' && path)) {
    if (running || failed) return null
    if (IMAGE_EXT.test(path)) return { kind: 'picture', id: it.id, path, making: false, caption: 'Looking at it' }
    const f = numbered(it.output || '')
    return f.text.trim() ? { kind: 'file', id: it.id, path, ...f } : null
  }

  if (s.icon === 'image') return running ? { kind: 'picture', id: it.id, making: true } : null

  if (s.icon === 'agent') {
    const steps: string[] = []
    for (let k = i + 1; k < items.length; k++) {
      const c = items[k]
      if (c.kind === 'tool' && c.parentId === it.id && (at === undefined || c.ts <= at)) {
        const d = describeTool(c.name, c.input)
        steps.push(`${c.status === 'running' ? d.doing : d.done}${d.target ? ` ${d.target}` : ''}`)
      }
    }
    const prompt = str(input.prompt) || (now?.kind === 'input' ? now.text : '')
    if (!steps.length && it.output && !running) return { kind: 'note', id: it.id, icon: 'agent', title: str(input.description) || 'A helper', about: 'Its helper reports', text: it.output, writing: false }
    if (!steps.length && !prompt) return null
    return steps.length
      ? { kind: 'found', id: it.id, icon: 'agent', title: str(input.description) || 'A helper', about: 'Its helper', rows: steps.slice(-40), running }
      : { kind: 'note', id: it.id, icon: 'agent', title: str(input.description) || 'A helper', about: 'Its helper is asked to', text: prompt, writing: !it.input }
  }

  if (s.icon === 'search') {
    if (running || failed) return null
    const rows = (it.output || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim())
    if (!rows.length) return null
    return { kind: 'found', id: it.id, icon: 'search', title: s.target || 'the project', about: it.name === 'Glob' ? 'Files named' : 'Searched for', rows: rows.slice(0, 60), running: false }
  }

  // Notes, the board, memory, connected services: what was written, or what came back.
  if (s.icon === 'note' || s.icon === 'memory' || s.icon === 'plug') {
    const own = str(input.text) || str(input.content) || str(input.body) || (now?.kind === 'input' ? now.text : '')
    const text = own || (running || failed ? '' : it.output || '')
    if (!text.trim() || /^(?:ok|saved|done|posted)\b.{0,40}$/i.test(text.trim())) return null
    return { kind: 'note', id: it.id, icon: s.icon, title: str(input.title) || s.target, about: running ? s.doing : s.done, text: text.length > 8000 ? `${text.slice(0, 8000)}\n…` : text, writing: running && !it.input }
  }
  return null
}

/** The start of a text, for a step that was only so far along. With `lines` it ends at a whole line. */
function part(text: string, share: number | undefined, lines = false): string {
  if (share === undefined || share >= 1) return text
  if (share <= 0) return ''
  const cut = text.slice(0, Math.round(text.length * share))
  return lines ? cut.slice(0, cut.lastIndexOf('\n') + 1) : cut
}

interface Written {
  change: 'write' | 'edit'
  text: string
  old: string
  lines: number
  oldLines: number
  rows?: EditRow[]
}

// A row keeps its input for good, and the same rows are looked at again with every step that follows.
const known = new WeakMap<object, Written | null>()

function written(input: Record<string, unknown>): Written | null {
  let w = known.get(input)
  if (w === undefined) known.set(input, (w = writtenIn(input)))
  return w
}

function writtenIn(input: Record<string, unknown>): Written | null {
  const strip = (t: string): string => t.replace(CUT, '')
  const content = str(input.content) || str(input.contents)
  if (content) return { change: 'write', text: strip(content), old: '', lines: lineCount(strip(content)), oldLines: 0 }
  const edits = (Array.isArray(input.edits) ? (input.edits as unknown[]) : [input]).map(obj)
  const last = edits[edits.length - 1] || {}
  const next = (e: Record<string, unknown>): string => strip(str(e.new_string) || str(e.newText) || str(e.new_source))
  const old = (e: Record<string, unknown>): string => strip(str(e.old_string) || str(e.oldText))
  if (!next(last) && !old(last)) return null
  const sum = (f: (e: Record<string, unknown>) => string): number => edits.reduce((n, e) => n + lineCount(f(e)), 0)
  const rows = edits.flatMap((e, i): EditRow[] => [...(i ? [{ sign: '@' as const, text: '' }] : []), ...foldRows(editRows(old(e), next(e)))])
  return { change: 'edit', text: next(last), old: old(last), lines: sum(next), oldLines: sum(old), rows }
}

export function plusMinus(diff: string): { plus: number; minus: number } {
  let plus = 0
  let minus = 0
  for (const l of diff.split('\n')) {
    if (/^\+(?!\+\+)/.test(l)) plus++
    else if (/^-(?!--)/.test(l)) minus++
  }
  return { plus, minus }
}

/** How many lines a step added and took out, when its row still holds all of it. */
export function changeOf(it: Item): { plus: number; minus: number } | null {
  if (it.kind !== 'tool') return null
  const input = obj(it.input)
  if (Array.isArray(input.changes)) {
    const diff = (input.changes as unknown[]).map((c) => str(obj(c).diff)).join('\n')
    return diff.trim() ? plusMinus(diff) : null
  }
  if ([input.content, input.old_string, input.new_string].some((v) => CUT.test(str(v)))) return null
  const w = written(input)
  return w ? (w.rows ? countRows(w.rows) : { plus: w.lines, minus: w.oldLines }) : null
}

/** A file as the read tool gives it: line numbers in front, and notes to the model behind. */
function numbered(output: string): { text: string; first: number } {
  const clean = output.replace(/<system-reminder>[\s\S]*?(?:<\/system-reminder>|$)/g, '').replace(/\s+$/, '')
  const rows = clean.split('\n')
  const mark = /^\s*(\d+)(?:\t|→)/
  const first = mark.exec(rows[0] || '')
  if (!first) return { text: clean, first: 1 }
  return { text: rows.map((l) => l.replace(mark, '')).join('\n'), first: Number(first[1]) }
}

const FOUND = /\{"title":"((?:[^"\\]|\\.)*)","url":"((?:[^"\\]|\\.)*)"/g
const plain = (s: string): string => {
  try {
    return JSON.parse(`"${s}"`) as string
  } catch {
    return s
  }
}

export function resultsIn(output: string): { title: string; url: string }[] {
  const out: { title: string; url: string }[] = []
  for (const m of output.matchAll(FOUND)) {
    out.push({ title: plain(m[1]), url: plain(m[2]) })
    if (out.length >= 10) break
  }
  return out
}

/** The searches and pages of the reply under way, the latest last. */
function asksUpTo(items: Item[], i: number, at: number | undefined): WebAsk[] {
  const out: WebAsk[] = []
  for (let k = i; k >= 0 && out.length < 8; k--) {
    const it = items[k]
    if (it.kind === 'turn' || it.kind === 'user') break
    if (it.kind !== 'tool' || it.parentId || describeTool(it.name, it.input).icon !== 'web' || it.name === 'Operator' || isShow(it.name)) continue
    const input = obj(it.input)
    const running = at === undefined ? it.status === 'running' : at < it.ts + (it.durationMs || 0)
    const url = str(input.url) || str(input.opened) || undefined
    // ChatGPT's program opens pages with its search tool, and repeats the address as what it searched for.
    const query = input.reading === true || str(input.opened) ? undefined : str(input.query) || undefined
    if (!url && !query) continue
    const text = running || !url || it.status === 'error' ? undefined : (it.output || '').trim().slice(0, 1200) || undefined
    out.unshift({ id: it.id, query, url, running, results: running || !query ? [] : resultsIn(it.output || ''), ...(text ? { text } : {}) })
  }
  return out
}

// ───────────── the steps so far, in a line each ─────────────

export interface Mark {
  id: string
  icon: ToolIcon
  text: string
  /** What came of it: "+34 −6", "14 passed". */
  note?: string
  state: 'running' | 'done' | 'failed'
  ms?: number
}

/** The latest steps of an agent, oldest first. Reads and searches in a row are one line. */
export function trailOf(items: Item[], max = 6, at?: number, live: (id: string) => StepLive | undefined = () => undefined): Mark[] {
  const end = at === undefined ? items.length : firstAfter(items, at + 1)
  const out: Mark[] = []
  let group: { icon: ToolIcon; n: number; mark: Mark } | null = null
  for (let i = end - 1; i >= Math.max(0, end - REACH) && out.length <= max; i--) {
    const it = items[i]
    if ((it.kind === 'user' && !it.steered && !it.queued) || it.kind === 'peer') break
    if (it.kind === 'screen') {
      out.unshift({ id: it.id, icon: 'screen', text: it.label, state: it.status === 'running' ? 'running' : it.status === 'error' ? 'failed' : 'done', ms: it.durationMs })
      group = null
      continue
    }
    if (it.kind === 'delegate') {
      out.unshift({ id: it.id, icon: 'team', text: `Handed off ${it.title}`, state: 'done' })
      group = null
      continue
    }
    if (it.kind !== 'tool' || it.parentId) continue
    const d = describeTool(it.name, it.input)
    // Looking after its own plan and team is not work to follow.
    if (d.icon === 'todo' || d.icon === 'tool' || (d.icon === 'team' && it.name !== 'mcp__team__board_post')) continue
    const running = at === undefined ? it.status === 'running' : at < it.ts + (it.durationMs || 0)
    const state = running ? 'running' : it.status === 'error' ? 'failed' : 'done'
    if (group && group.icon === d.icon && (d.icon === 'read' || d.icon === 'search') && state === 'done') {
      group.n++
      group.mark.text = d.icon === 'read' ? `Read ${group.n} files` : `Searched ${group.n} times`
      group.mark.id = it.id
      continue
    }
    // While a file is still being written its row has no name yet, but what is live does.
    const w = running && !d.target ? live(it.id) : undefined
    const target = d.target || (w?.kind === 'file' && w.path ? w.path.split(/[\\/]/).pop() || '' : '')
    const mark: Mark = { id: it.id, icon: d.icon, text: `${running ? d.doing : d.done}${target ? ` ${target}` : ''}`, state, ms: it.durationMs === undefined ? undefined : Math.max(0, it.durationMs - (it.wroteMs || 0)) }
    if (state === 'done' && (d.icon === 'edit' || d.icon === 'write')) {
      const c = changeOf(it)
      if (c) mark.note = [c.plus ? `+${c.plus}` : '', c.minus ? `−${c.minus}` : ''].filter(Boolean).join(' ')
    } else if (!running && d.icon === 'terminal') {
      const command = str(obj(it.input).command)
      const sum = runOf(command) ? passed(runSummary(it.output || '')) : undefined
      if (sum) mark.note = sum
    }
    out.unshift(mark)
    group = state === 'done' ? { icon: d.icon, n: 1, mark } : null
  }
  return out.slice(-max)
}

/** "Tests  14 passed (14)" as "14 passed", "2 failed | 12 passed" as "2 failed". */
export function passed(sum: string | undefined): string | undefined {
  if (!sum) return undefined
  const bad = /(\d+)\s+(?:failed|failing|errors?)\b/i.exec(sum)
  if (bad && Number(bad[1])) return `${bad[1]} failed`
  const ok = /(\d+)\s+(?:passed|passing)\b/i.exec(sum) || /(?:passed|ok)[:\s]+(\d+)/i.exec(sum)
  return ok ? `${ok[1]} passed` : undefined
}

// ───────────── a window's title ─────────────

export interface Label {
  icon: ToolIcon | 'think' | 'answer' | 'need' | 'brief' | 'ask'
  /** What it is about: a file's name, a command, a search. */
  title: string
  /** The folder it is in, from the chat's own folder on. */
  dir?: string
  mono?: boolean
  plus?: number
  minus?: number
  /** In a word: "Writing", "14 passed", "Needs you". */
  word: string
  state: 'live' | 'done' | 'failed' | 'need'
}

/** A path from the chat's folder on, with forward slashes: the way people write them. */
export function within(path: string, cwd?: string): string {
  const p = path.replace(/\\/g, '/')
  const c = cwd?.replace(/\\/g, '/').replace(/\/+$/, '')
  return c && p.toLowerCase().startsWith(`${c.toLowerCase()}/`) ? p.slice(c.length + 1) : p
}

function fileLabel(path: string, cwd?: string): Pick<Label, 'title' | 'dir' | 'mono'> {
  const p = within(path, cwd)
  const i = p.lastIndexOf('/')
  return { title: p.slice(i + 1), ...(i > 0 ? { dir: p.slice(0, i + 1) } : {}), mono: true }
}

const site = (url: string): string => {
  try {
    return new URL(url).host.replace(/^www\./, '')
  } catch {
    return url
  }
}

export function labelOf(s: Scene, cwd?: string, lead = true): Label {
  switch (s.kind) {
    case 'code': {
      const made = s.change === 'write'
      const { plus, minus } = s.rows ? countRows(s.rows) : { plus: s.lines, minus: s.oldLines }
      return {
        ...fileLabel(s.path, cwd), icon: made ? 'write' : 'edit', ...(plus ? { plus } : {}), ...(minus ? { minus } : {}),
        word: s.failed ? 'Not saved' : s.writing ? (made ? 'Writing' : 'Editing') : made ? 'Written' : 'Changed', state: s.failed ? 'failed' : s.writing ? 'live' : 'done',
      }
    }
    case 'file':
      return { ...fileLabel(s.path, cwd), icon: 'read', word: 'Read', state: 'done' }
    case 'terminal': {
      const sum = passed(s.sum)
      return { icon: 'terminal', title: s.command.split('\n')[0], mono: true, word: s.state === 'writing' ? 'Typing' : s.state === 'running' ? 'Running' : sum || (s.state === 'failed' ? 'Failed' : 'Done'), state: s.state === 'failed' || /failed$/.test(sum || '') ? 'failed' : s.state === 'done' ? 'done' : 'live' }
    }
    case 'web': {
      const last = s.asks[s.asks.length - 1]
      const running = s.asks.some((a) => a.running)
      const n = last?.results.length || 0
      return { icon: 'web', title: last?.query || (last?.url ? site(last.url) : 'The web'), word: running ? (last?.query ? 'Searching' : 'Opening') : n ? `${n} ${n === 1 ? 'result' : 'results'}` : last?.query ? 'Searched' : 'Read', state: running ? 'live' : 'done' }
    }
    case 'found':
      return { icon: s.icon, title: s.title, word: s.running ? 'Working' : s.icon === 'search' ? `${s.rows.length} found` : 'Done', state: s.running ? 'live' : 'done' }
    case 'words':
      return s.of === 'thinking' ? { icon: 'think', title: 'Thinking', word: '', state: s.streaming ? 'live' : 'done' } : { icon: 'answer', title: lead ? 'To you' : 'Report', word: s.streaming ? 'Writing' : 'Written', state: s.streaming ? 'live' : 'done' }
    case 'note':
      return { icon: s.icon, title: s.title, word: s.writing ? 'Writing' : s.about, state: s.writing ? 'live' : 'done' }
    case 'picture':
      return { icon: 'image', title: s.title || (s.path ? within(s.path, cwd).split('/').pop() || 'A picture' : 'A picture'), word: s.making ? 'Drawing' : s.title ? 'On show' : s.caption === 'Looking at it' ? 'Looking at it' : 'Made', state: s.making ? 'live' : 'done' }
    case 'screen':
      return { icon: 'screen', title: s.item.label, word: s.item.status === 'running' ? 'Working' : s.item.status === 'error' ? 'Did not work' : '', state: s.item.status === 'running' ? 'live' : s.item.status === 'error' ? 'failed' : 'done' }
    case 'need':
      return { icon: 'need', title: s.item.kind === 'permission' ? 'Needs your OK' : s.item.kind === 'signin' ? 'Needs you to sign in' : 'Has a question', word: '', state: 'need' }
  }
}

/** How much there is to watch: a person's answer is wanted first, then things being made, then things being read. */
export function interestOf(s: Scene | null): number {
  if (!s) return 0
  switch (s.kind) {
    case 'need': return 9
    case 'code': return s.writing ? 7 : 3
    case 'terminal': return s.state === 'running' || s.state === 'writing' ? 6 : 2
    case 'picture': return s.making ? 6 : 4
    case 'screen': return s.item.status === 'running' ? 6 : 4
    case 'web': return s.asks.some((a) => a.running) ? 5 : 3
    case 'words': return s.of === 'answer' ? (s.streaming ? 5 : 2) : 1
    case 'found': return s.running ? 4 : 2
    case 'note': return s.writing ? 4 : 1
    case 'file': return 2
  }
}

/**
 * Whose window is the large one while nobody has picked: the one there is most to see in. It stays with an agent
 * for as long as that agent has something going on, so the view does not hop from one to the next.
 */
export function pickStage(who: { id: string; busy: boolean; interest: number }[], now: string | null): string | null {
  const held = who.find((w) => w.id === now)
  const need = who.find((w) => w.interest === 9)
  if (need) return need.id
  if (held?.busy && held.interest >= 2) return held.id
  const best = who.filter((w) => w.busy).sort((a, b) => b.interest - a.interest)[0]
  if (!best) return held ? held.id : who[0]?.id || null
  return held?.busy && best.interest <= held.interest ? held.id : best.id
}

/** How many windows go side by side: each as near as can be to the shape of a page, with few places left empty. */
export function columnsFor(n: number, w: number, h: number): number {
  let best = { cols: 1, cost: Infinity }
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    const shape = Math.abs(Math.log((w - (cols - 1) * 12) / cols / Math.max(1, (h - (rows - 1) * 12) / rows) / 1.6))
    const cost = shape + (0.35 * (cols * rows - n)) / cols
    if (cost < best.cost) best = { cols, cost }
  }
  return best.cols
}
