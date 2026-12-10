// Pure helpers for Diagnose: the words for each kind of tumor, the order of the cards, the line diff of a
// rewrite, the rewire choices, and the plain sentence for every action's result. No React, no IPC: unit-tested.

import type { CortexEvidence, CortexLinkPair, CortexTumor, CortexTumorAction, CortexTumorKind, CortexTumorResult } from '@shared/cortex-types'

export const KIND: Record<CortexTumorKind, { label: string; means: string }> = {
  misleading: { label: 'Misleading', means: 'Says something that leads an agent the wrong way.' },
  outdated: { label: 'Outdated', means: 'Was true once; it has not kept up.' },
  contradicts: { label: 'Contradicts', means: 'Says the opposite of another note.' },
  duplicate: { label: 'Duplicate', means: 'The same note exists twice, so agents may read the old copy.' },
  'bad-link': { label: 'Bad link', means: 'Its links lead agents to the wrong notes.' },
  thin: { label: 'Thin', means: 'Too little in it to be of any use.' },
  noise: { label: 'Noise', means: 'Gets read a lot but adds nothing to the task.' },
}

export const kindLabel = (k: CortexTumorKind): string => KIND[k]?.label ?? k

/** "Likely" from 0.65 up, "possible" below it. Never "certain". */
export const confidenceOf = (t: Pick<CortexTumor, 'likelihood' | 'confidence'>): 'likely' | 'possible' => t.confidence ?? (t.likelihood >= 0.65 ? 'likely' : 'possible')
export const confidenceWord = (t: Pick<CortexTumor, 'likelihood' | 'confidence'>): string => (confidenceOf(t) === 'likely' ? 'Likely' : 'Possible')

/** Open ones first, most likely first; handled ones sink to the end in their given order. */
export function orderTumors(list: CortexTumor[]): CortexTumor[] {
  const rank = (t: CortexTumor) => (t.state === 'open' ? 0 : 1)
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? b.likelihood - a.likelihood : 0))
}

export const openTumors = (list: CortexTumor[]): CortexTumor[] => list.filter((t) => t.state === 'open')

export const STATE_TEXT: Record<CortexTumor['state'], string> = {
  open: '',
  rewritten: 'Rewritten',
  rewired: 'Rewired',
  removed: 'Moved to the removed folder',
  dismissed: 'Dismissed',
}

export const folderOfPath = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '')
export const titleOfPath = (p: string): string => p.replace(/\.md$/i, '').split('/').pop() || p

/** The one line of "why" a hover shows: the first sentence of the reason. */
export function oneLine(text: string, max = 140): string {
  const t = text.trim().replace(/\s+/g, ' ')
  const m = /^(.+?[.!?])(\s|$)/.exec(t)
  const s = m ? m[1] : t
  return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s
}

// ───────────── evidence ─────────────

export type EvidenceOpen = { kind: 'chat'; chatId: string } | { kind: 'quote'; quote: string } | { kind: 'note'; path: string }

/** What a person can open from one piece of evidence. */
export function evidenceOpens(e: CortexEvidence): EvidenceOpen[] {
  const out: EvidenceOpen[] = []
  if (e.chatId) out.push({ kind: 'chat', chatId: e.chatId })
  if (e.quote) out.push({ kind: 'quote', quote: e.quote })
  if (e.path) out.push({ kind: 'note', path: e.path })
  return out
}

/** The 0-based line of an exact quote in a note's text (the first line that holds it), or null. */
export function lineOfQuote(content: string, quote: string): number | null {
  const q = quote.trim()
  if (!q) return null
  const lines = content.split(/\r?\n/)
  const i = lines.findIndex((l) => l.includes(q))
  if (i >= 0) return i
  const first = q.split(/\r?\n/)[0].trim()
  const j = first ? lines.findIndex((l) => l.includes(first)) : -1
  return j >= 0 ? j : null
}

// ───────────── the rewrite diff ─────────────

export interface DiffLine {
  type: 'same' | 'del' | 'add'
  text: string
}
export interface DiffPiece {
  type: 'same' | 'del' | 'add'
  text: string
}

/** Line diff: shared start and end are cut off first, then a longest-common-subsequence over the middle. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split(/\r?\n/)
  const b = after.split(/\r?\n/)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let ea = a.length
  let eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) {
    ea--
    eb--
  }
  const out: DiffLine[] = []
  for (let i = 0; i < s; i++) out.push({ type: 'same', text: a[i] })
  const ma = a.slice(s, ea)
  const mb = b.slice(s, eb)
  if (ma.length * mb.length > 4_000_000) {
    // Too much changed to compare line by line: show the middle as removed, then added.
    for (const t of ma) out.push({ type: 'del', text: t })
    for (const t of mb) out.push({ type: 'add', text: t })
  } else {
    const n = ma.length
    const m = mb.length
    const w = m + 1
    const L = new Uint32Array((n + 1) * w)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = ma[i] === mb[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1])
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (ma[i] === mb[j]) {
        out.push({ type: 'same', text: ma[i] })
        i++
        j++
      } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) out.push({ type: 'del', text: ma[i++] })
      else out.push({ type: 'add', text: mb[j++] })
    }
    while (i < n) out.push({ type: 'del', text: ma[i++] })
    while (j < m) out.push({ type: 'add', text: mb[j++] })
  }
  for (let i = ea; i < a.length; i++) out.push({ type: 'same', text: a[i] })
  return out
}

/** Word-level pieces of a changed line, for the highlight inside it. Returns the old line's pieces and the new line's. */
export function diffWords(oldLine: string, newLine: string): { old: DiffPiece[]; new: DiffPiece[] } {
  const a = oldLine.split(/(\s+)/)
  const b = newLine.split(/(\s+)/)
  const n = a.length
  const m = b.length
  if (n * m > 40_000) return { old: [{ type: 'del', text: oldLine }], new: [{ type: 'add', text: newLine }] }
  const w = m + 1
  const L = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i * w + j] = a[i] === b[j] ? L[(i + 1) * w + j + 1] + 1 : Math.max(L[(i + 1) * w + j], L[i * w + j + 1])
  const o: DiffPiece[] = []
  const nw: DiffPiece[] = []
  const push = (list: DiffPiece[], type: DiffPiece['type'], text: string) => {
    const last = list[list.length - 1]
    if (last && last.type === type) last.text += text
    else list.push({ type, text })
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push(o, 'same', a[i])
      push(nw, 'same', b[j])
      i++
      j++
    } else if (L[(i + 1) * w + j] >= L[i * w + j + 1]) push(o, 'del', a[i++])
    else push(nw, 'add', b[j++])
  }
  while (i < n) push(o, 'del', a[i++])
  while (j < m) push(nw, 'add', b[j++])
  return { old: o, new: nw }
}

export type DiffRow = DiffLine | { type: 'gap'; text: string; count: number }

/** Long unchanged runs are folded into "N unchanged lines", keeping `context` lines around every change. */
export function foldDiff(lines: DiffLine[], context = 2): DiffRow[] {
  const keep = new Uint8Array(lines.length)
  lines.forEach((l, i) => {
    if (l.type === 'same') return
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = 1
  })
  const out: DiffRow[] = []
  let gap = 0
  lines.forEach((l, i) => {
    if (keep[i] || l.type !== 'same') {
      if (gap) out.push({ type: 'gap', text: `${gap} unchanged ${gap === 1 ? 'line' : 'lines'}`, count: gap })
      gap = 0
      out.push(l)
    } else gap++
  })
  if (gap) out.push({ type: 'gap', text: `${gap} unchanged ${gap === 1 ? 'line' : 'lines'}`, count: gap })
  return out
}

export const diffStats = (lines: DiffLine[]): { added: number; removed: number } => ({ added: lines.filter((l) => l.type === 'add').length, removed: lines.filter((l) => l.type === 'del').length })

// ───────────── the rewire choices ─────────────

export const linkKey = (p: CortexLinkPair): string => `${p.source}\u0000${p.target}`

/** The links an Apply sends: only those still ticked. */
export function rewireSelection(t: CortexTumor, cut: ReadonlySet<string>, add: ReadonlySet<string>): { cut: CortexLinkPair[]; add: CortexLinkPair[] } {
  return {
    cut: (t.rewire?.cut ?? []).filter((p) => cut.has(linkKey(p))).map(({ source, target }) => ({ source, target })),
    add: (t.rewire?.add ?? []).filter((p) => add.has(linkKey(p))).map(({ source, target }) => ({ source, target })),
  }
}

export const hasRewire = (t: CortexTumor): boolean => !!t.rewire && (t.rewire.cut.length > 0 || t.rewire.add.length > 0)

// ───────────── what an action said ─────────────

export interface ActionOutcome {
  ok: boolean
  text: string
}

/** The plain sentence for an action's result. A refusal always starts with "Refused:". */
export function describeAction(action: CortexTumorAction['do'], res: CortexTumorResult | null, error?: string): ActionOutcome {
  if (error) return { ok: false, text: `Refused: ${plainRefusal(error)}` }
  if (!res) return { ok: false, text: 'Nothing happened.' }
  // "Partly done: ..." is the engine's own sentence for a rewire that did some of it; it is shown as it is.
  if (res.refused) return { ok: false, text: /^partly done/i.test(res.refused.trim()) ? res.refused.trim() : `Refused: ${plainRefusal(res.refused)}` }
  switch (action) {
    case 'apply-rewrite':
      return { ok: true, text: 'Saved. The note now has your version.' }
    case 'apply-rewire':
      return { ok: true, text: 'Saved. The links were changed as you chose.' }
    case 'remove':
      return { ok: true, text: 'Moved to the removed folder. You can restore it.' }
    case 'restore':
      return { ok: true, text: 'Restored. The note is back where it was.' }
    case 'dismiss':
      return { ok: true, text: 'Dismissed. It is no longer marked.' }
    case 'propose-rewrite':
      return { ok: true, text: res.proposal?.summary || 'A new version is ready to read.' }
  }
}

export function plainRefusal(reason: string): string {
  const r = reason.trim().replace(/\.$/, '')
  if (/changed|hash|conflict|meanwhile|stale/i.test(r) && !/already/i.test(r)) return 'the note changed meanwhile, reopen it'
  if (/no model|not available|unavailable|offline/i.test(r)) return `${r.charAt(0).toLowerCase() + r.slice(1)}. Nothing was changed`
  return r.charAt(0).toLowerCase() + r.slice(1)
}

/** The tumor list after an action: the engine's answer replaces the tumor in place. */
export function withTumor(list: CortexTumor[], next: CortexTumor): CortexTumor[] {
  return list.some((t) => t.id === next.id) ? list.map((t) => (t.id === next.id ? next : t)) : [...list, next]
}

/** What the Diagnose panel says about how the look was done. */
export function lookedText(l: { chats: number; chatsWithSymptom: number; notes: number; judged: boolean }): string {
  const chats = l.chats ? `${l.chats.toLocaleString()} ${l.chats === 1 ? 'chat' : 'chats'}${l.chatsWithSymptom ? ` (${l.chatsWithSymptom.toLocaleString()} where this went wrong)` : ''}` : 'no chats'
  const notes = `${l.notes.toLocaleString()} ${l.notes === 1 ? 'note' : 'notes'}`
  return `Looked at ${chats} and ${notes}. ${l.judged ? 'A model weighed the evidence.' : 'No model was available, so this is the evidence only.'}`
}
