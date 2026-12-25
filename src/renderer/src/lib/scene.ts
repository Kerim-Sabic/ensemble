// What one agent's window shows at one moment: the file it writes, its terminal, the pages it reads, the words it
// thinks or answers with. Worked out from its rows and, for the step under way, from what is live. What was shown
// last stays until something new has something to show, so a window never blinks empty between two steps.
// Pure, so scripts/checks/scene90.ts can check it.

import type { Item } from '@shared/types'
import { lineCount, liveTail, screenText, type StepLive } from '@shared/live'
import { describeTool, IMAGE_EXT, type ToolIcon } from '@shared/tools'
import { runOf, runSummary } from '@shared/trace'
import { progressAt } from '@shared/worktime'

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
  /** A file being written or changed. For an edit `old` is what goes. */
  | { kind: 'code'; id: string; path: string; change: 'write' | 'edit' | 'patch'; text: string; lines: number; old: string; oldLines: number; writing: boolean; failed?: string }
  /** A file being read. */
  | { kind: 'file'; id: string; path: string; text: string; first: number }
  | { kind: 'terminal'; id: string; command: string; about: string; output: string; state: 'writing' | 'running' | 'done' | 'failed'; since: number; ms?: number; sum?: string }
  | { kind: 'web'; id: string; asks: WebAsk[] }
  /** A list of things found: files, matches, a helper's steps. */
  | { kind: 'found'; id: string; icon: ToolIcon; title: string; about: string; rows: string[]; running: boolean }
  | { kind: 'words'; id: string; of: 'thinking' | 'answer'; text: string; streaming: boolean }
  /** Words on a card: a brief, a note, the team board, what a connected service said. */
  | { kind: 'note'; id: string; icon: ToolIcon | 'brief' | 'ask'; title: string; about: string; text: string; writing: boolean; to?: string; from?: string }
  | { kind: 'picture'; id: string; path?: string; making: boolean; caption?: string }
  | { kind: 'screen'; id: string; item: ScreenItem }
  | { kind: 'need'; id: string; item: Of<'permission'> | Of<'question'> | Of<'signin'> }

export interface SceneFrom {
  /** The moment to look at. Left out: now. */
  at?: number
  live?(id: string): StepLive | undefined
  /** A brief or a question being written, which has no row yet. */
  hidden?: { id: string; name: string }
  /** What a teammate is called, for the words around a brief. */
  nameOf?(id: string): string
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const CUT = /\n… \d+ more characters$/

/** How far back a scene is looked for. Past this the agent simply has nothing to show. */
const REACH = 400

export function sceneOf(items: Item[], from: SceneFrom = {}): Scene | null {
  const { at, live = () => undefined, hidden, nameOf = (x) => x } = from
  if (hidden && at === undefined) {
    const w = live(hidden.id)
    if (w?.kind === 'input' && (w.text || w.title)) {
      const ask = /(?:__|^)ask$/.test(hidden.name)
      const note = /(?:__|^)message$/.test(hidden.name)
      return { kind: 'note', id: hidden.id, icon: ask ? 'ask' : 'brief', title: w.title || (ask ? 'A question' : note ? 'A note' : 'A brief'), about: ask ? 'Asking' : note ? 'Writing to' : 'Writing a brief for', text: w.text, writing: true, to: w.to }
    }
  }
  let end = items.length
  if (at !== undefined) while (end > 0 && items[end - 1].ts > at) end--
  let words: Scene | null = null
  for (let i = end - 1; i >= Math.max(0, end - REACH); i--) {
    const it = items[i]
    switch (it.kind) {
      case 'permission':
      case 'question':
      case 'signin':
        if (it.status === 'pending' && at === undefined) return { kind: 'need', id: it.id, item: it }
        break
      case 'assistant': {
        // Words between two steps count too: they stay until the next step has something to show.
        if (it.text.trim() || it.streaming) return { kind: 'words', id: it.id, of: 'answer', text: it.text, streaming: !!it.streaming && at === undefined }
        break
      }
      case 'thinking':
        if (!words && (it.text.trim() || it.streaming)) words = { kind: 'words', id: it.id, of: 'thinking', text: it.text, streaming: !!it.streaming && at === undefined }
        break
      case 'tool': {
        if (it.parentId) break
        const s = stepScene(items, i, at, live)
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
        if (words) return words
        return { kind: 'note', id: it.id, icon: it.tag === 'question' ? 'ask' : 'brief', title: it.title || (it.tag === 'message' ? `Note from ${nameOf(it.from)}` : it.tag === 'question' ? `Question from ${nameOf(it.from)}` : 'A report'), about: it.tag === 'task' ? `Task from ${nameOf(it.from)}` : `From ${nameOf(it.from)}`, text: it.text, writing: false, from: it.from }
      case 'user':
        if (it.withdrawn || it.queued || it.steered) break
        if (words) return words
        return { kind: 'note', id: it.id, icon: 'brief', title: '', about: 'You asked', text: it.text, writing: false }
    }
  }
  return words
}

/** What one step shows, or null when it has nothing to look at (yet). */
function stepScene(items: Item[], i: number, at: number | undefined, live: (id: string) => StepLive | undefined): Scene | null {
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
    if (now?.kind === 'file' && (now.path || path)) {
      return { kind: 'code', id: it.id, path: now.path || path, change: now.change, text: now.text, lines: now.lines, old: now.old || '', oldLines: now.oldLines || 0, writing: running && !it.input, ...(failed ? { failed: it.output || 'It could not be saved.' } : {}) }
    }
    const w = written(input)
    if (!path || !w) return null
    const text = part(w.text, p?.wrote)
    // The old text goes first, so for the first third of the time it is alone on the page.
    const f = p?.wrote ?? 1
    return {
      kind: 'code', id: it.id, path, change: w.change,
      text: w.change === 'edit' && w.old ? part(w.text, f <= 0.3 ? 0 : (f - 0.3) / 0.7) : text,
      lines: w.change === 'edit' && f < 1 ? lineCount(part(w.text, f <= 0.3 ? 0 : (f - 0.3) / 0.7)) : f < 1 ? lineCount(text) : w.lines,
      old: part(w.old, f / 0.3), oldLines: w.oldLines, writing: p ? p.wrote < 1 : running, ...(failed ? { failed: it.output || 'It could not be saved.' } : {}),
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
      state: writing ? 'writing' : running ? 'running' : failed ? 'failed' : 'done', since: it.ts + (it.wroteMs || 0),
      ...(it.durationMs !== undefined && !running ? { ms: Math.max(0, it.durationMs - (it.wroteMs || 0)) } : {}), ...(sum ? { sum } : {}),
    }
  }

  if (s.icon === 'web') return { kind: 'web', id: it.id, asks: asksUpTo(items, i, at) }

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

function written(input: Record<string, unknown>): { change: 'write' | 'edit'; text: string; old: string; lines: number; oldLines: number } | null {
  const strip = (t: string): string => t.replace(CUT, '')
  const content = str(input.content) || str(input.contents)
  if (content) return { change: 'write', text: strip(content), old: '', lines: lineCount(strip(content)), oldLines: 0 }
  const edits = (Array.isArray(input.edits) ? (input.edits as unknown[]) : [input]).map(obj)
  const last = edits[edits.length - 1] || {}
  const next = (e: Record<string, unknown>): string => strip(str(e.new_string) || str(e.newText) || str(e.new_source))
  const old = (e: Record<string, unknown>): string => strip(str(e.old_string) || str(e.oldText))
  if (!next(last) && !old(last)) return null
  const sum = (f: (e: Record<string, unknown>) => string): number => edits.reduce((n, e) => n + lineCount(f(e)), 0)
  return { change: 'edit', text: next(last), old: old(last), lines: sum(next), oldLines: sum(old) }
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
  return w ? { plus: w.lines, minus: w.oldLines } : null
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
    if (it.kind !== 'tool' || it.parentId || describeTool(it.name, it.input).icon !== 'web' || it.name === 'Operator') continue
    const input = obj(it.input)
    const running = at === undefined ? it.status === 'running' : at < it.ts + (it.durationMs || 0)
    const url = str(input.url) || str(input.opened) || undefined
    const query = str(input.query) || undefined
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
export function trailOf(items: Item[], max = 6, at?: number): Mark[] {
  let end = items.length
  if (at !== undefined) while (end > 0 && items[end - 1].ts > at) end--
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
    const mark: Mark = { id: it.id, icon: d.icon, text: `${running ? d.doing : d.done}${d.target ? ` ${d.target}` : ''}`, state, ms: it.durationMs === undefined ? undefined : Math.max(0, it.durationMs - (it.wroteMs || 0)) }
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
