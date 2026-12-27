// Pure helpers for Rewire: what the report means for the graph, the sentences the result panel says,
// the accept flow, and colours that stay readable on the dark brain. No React, no IPC: unit-tested.

import type { CortexAcceptResult, CortexUndoResult, CortexGraphNode, CortexResortPlacement, CortexResortReport, CortexResortSuggestion, CortexResortTopic } from '@shared/cortex-types'
import { splitRegion } from '../adapter'

/** The lobe's own name, without the bracket: "Prefrontal cortex (plans...)" -> "Prefrontal cortex". */
export const lobeName = (region: string): string => splitRegion(region).region ?? region

export const titleOfPath = (p: string): string => p.replace(/\.md$/i, '').split('/').pop() || p

export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString()} ${n === 1 ? one : many}`

export const pairKey = (a: string, b: string): string => `${a}\u0000${b}`

export function placementsOf(report: CortexResortReport | null): Map<string, CortexResortPlacement> {
  const m = new Map<string, CortexResortPlacement>()
  for (const p of report?.placements ?? []) m.set(p.path, p)
  return m
}

/**
 * The graph's notes with what the report says: a note without a region of its own takes its `sortedRegion`, and
 * its topic. The note's own region always wins; ghosts are left alone. Returns the same array when nothing changes.
 */
export function applyReport(nodes: CortexGraphNode[], report: CortexResortReport | null): CortexGraphNode[] {
  if (!report || !report.placements.length) return nodes
  const by = placementsOf(report)
  let changed = false
  const out = nodes.map((n) => {
    if (n.ghost) return n
    const p = by.get(n.id)
    if (!p) return n
    const sortedRegion = n.region ? n.sortedRegion : n.sortedRegion ?? (p.source === 'note' ? undefined : p.region)
    const topic = n.topic ?? p.topic
    if (sortedRegion === n.sortedRegion && topic === n.topic) return n
    changed = true
    return { ...n, sortedRegion, topic }
  })
  return changed ? out : nodes
}

export interface Unassigned {
  notes: number
  before: number
  after: number
}

/** How many notes have no lobe before the Rewire (no brain_region of their own) and after it. */
export function unassigned(nodes: CortexGraphNode[], report: CortexResortReport | null): Unassigned {
  const by = placementsOf(report)
  let notes = 0
  let before = 0
  let after = 0
  for (const n of nodes) {
    if (n.ghost) continue
    notes++
    if (n.region) continue
    before++
    const p = by.get(n.id)
    if (!(p && p.source !== 'note' && p.region)) after++
  }
  return { notes, before, after }
}

/** The result in plain words, one sentence per fact. */
export function resultSentences(report: CortexResortReport, ua: Unassigned | null, strong = 0): string[] {
  const out: string[] = []
  out.push(`Placed ${plural(report.placed.total || report.notes, 'note')}.`)
  const had = ua ? ua.before : report.placed.wasUnplaced
  const now = ua ? ua.before - ua.after : report.placed.wasUnplaced
  if (had > 0) out.push(`${plural(had, 'note')} had no region of their own; ${now.toLocaleString()} now sit${now === 1 ? 's' : ''} in one.`)
  else out.push('Every note already had its own region.')
  const s = report.suggestions.length
  out.push(s ? `${plural(s, 'better link')} found.` : 'No better links found.')
  const d = report.duplicates.length
  if (d) out.push(`${plural(d, 'note')} look${d === 1 ? 's' : ''} duplicated.`)
  const m = report.missing.length
  if (m) out.push(`${plural(m, 'note')} ${m === 1 ? 'is' : 'are'} linked to but missing.`)
  // With nothing strong enough to add in one click, the panel explains why in its own words (see noStrongText).
  if (report.mode === 'words' && !(strong === 0 && s > 0)) out.push('Search by meaning was not ready, so links come from words the notes share.')
  return out
}

/**
 * Why there is no one-click Apply, and what to do instead. Said only when links were found but none reaches the bar.
 * Words alone never reach it: with search by meaning off (demo, or its model not downloaded yet) the best a pair can score is lower.
 */
export function noStrongText(report: CortexResortReport, open: number, bar: number): string {
  const n = `${plural(open, 'link')} ${open === 1 ? 'looks' : 'look'} useful, but none is sure enough to add in one click`
  if (report.mode === 'words') return `${n}. Search by meaning is not ready, so Ensemble could only compare shared words. Add the ones you like below, or Rewire again once it is ready.`
  return `${n} (every one scores under ${Math.round(bar * 100)}%). Add the ones you like one by one below.`
}

/** Suggestions still open: not accepted, not dismissed, strongest first. */
export function openSuggestions(report: CortexResortReport, done: ReadonlySet<string>): CortexResortSuggestion[] {
  return report.suggestions.filter((s) => !done.has(pairKey(s.source, s.target))).sort((a, b) => b.score - a.score)
}

export const percent = (score: number): string => `${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`

/** What "Accept all above N%" would do: the links, and how many different notes get a line appended. */
export function acceptPlan(list: CortexResortSuggestion[], threshold: number): { pairs: { source: string; target: string }[]; notes: number } {
  const pairs = list.filter((s) => s.score >= threshold).map((s) => ({ source: s.source, target: s.target }))
  return { pairs, notes: new Set(pairs.map((p) => p.source)).size }
}

/** The confirm text: says exactly how many links and notes. */
export function acceptQuestion(plan: { pairs: unknown[]; notes: number }, threshold: number): string {
  const n = plan.pairs.length
  return `Add ${plural(n, 'link')}? A [[link]] line is appended to the end of ${plural(plan.notes, 'note')} (every suggestion above ${Math.round(threshold * 100)}%). Nothing else in those notes changes.`
}

/** The links written by the last Apply, so they can be taken back out (cortexUndoLinks(batch) removes exactly those lines). */
export interface LastBatch {
  batch: string
  pairs: { source: string; target: string }[]
  /** epoch ms */
  at: number
}

/** "Added 23 links to 11 notes." */
export function batchSentence(b: Pick<LastBatch, 'pairs'>): string {
  return `Added ${plural(b.pairs.length, 'link')} to ${plural(new Set(b.pairs.map((p) => p.source)).size, 'note')}.`
}

/** The plain sentence above the Apply button: what is appended, to how many notes, and that nothing else changes. */
export function strongSummary(plan: { pairs: unknown[]; notes: number }): string {
  return `A [[link]] line is added to the end of ${plural(plan.notes, 'note')}. Nothing else in ${plan.notes === 1 ? 'it' : 'them'} changes.`
}

/** The links grouped by the note that gets them: "Pricing gets [[Yearly plans]] and [[Tiers]]". Most links first. */
export function groupBySource(pairs: { source: string; target: string }[], nameOf: (path: string) => string): { source: string; name: string; targets: string[] }[] {
  const by = new Map<string, string[]>()
  for (const p of pairs) by.set(p.source, [...(by.get(p.source) ?? []), nameOf(p.target)])
  return [...by.entries()].map(([source, targets]) => ({ source, name: nameOf(source), targets })).sort((a, b) => b.targets.length - a.targets.length || (a.name < b.name ? -1 : 1))
}

export interface AcceptSummary {
  ok: boolean
  /** The batch the written links belong to: Undo takes exactly those lines back out. Empty when nothing was written. */
  batch: string
  headline: string
  refused: { pair: { source: string; target: string }; text: string }[]
}

/** What an accept did, in plain words: what was written and what was refused and why. */
export function describeAccept(result: CortexAcceptResult): AcceptSummary {
  const refused = result.refused.map((r) => ({ pair: { source: r.source, target: r.target }, text: `${titleOfPath(r.source)} → ${titleOfPath(r.target)}: ${plainReason(r.reason)}` }))
  const wrote = result.written > 0 ? `Added ${plural(result.written, 'link')}.` : 'Nothing was written.'
  const ref = refused.length ? ` ${plural(refused.length, 'link')} not added.` : ''
  return { ok: result.written > 0 && !refused.length, batch: result.written > 0 ? result.batch : '', headline: wrote + ref, refused }
}

/** What taking a batch back out did, in plain words. */
export function describeUndo(result: CortexUndoResult): AcceptSummary {
  const refused = result.refused.map((r) => ({ pair: { source: r.source, target: '' }, text: `${titleOfPath(r.source)}: ${plainReason(r.reason)}` }))
  const head = result.undone > 0 ? `Took back ${plural(result.undone, 'link')}.` : 'Nothing was taken back.'
  return { ok: result.undone > 0 && !refused.length, batch: '', headline: head + (refused.length ? ` ${plural(refused.length, 'note')} left alone.` : ''), refused }
}

/** The pairs of a batch that an undo took back: those whose note was not refused. */
export function undonePairs(pairs: { source: string; target: string }[], result: CortexUndoResult): { source: string; target: string }[] {
  const left = new Set(result.refused.map((r) => r.source))
  return pairs.filter((p) => !left.has(p.source))
}

/** Engine reasons in the person's words, when they are about a change made meanwhile. */
export function plainReason(reason: string): string {
  const r = reason.trim().replace(/\.$/, '')
  if (/changed|hash|conflict|meanwhile|stale/i.test(r) && !/already/i.test(r)) return 'the note changed meanwhile, open it again and retry'
  return r.charAt(0).toLowerCase() + r.slice(1)
}

// ───────────── colours ─────────────

const hexToRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '')
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6)
  const n = parseInt(v, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgbToHex = (c: [number, number, number]): string => '#' + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, '0')).join('')
const lin = (v: number): number => {
  const s = v / 255
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
}
export const luminance = (hex: string): number => {
  const [r, g, b] = hexToRgb(hex)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/** A colour that reads on the dark brain: dark colours are lifted until their brightness is enough. */
export function onDark(hex: string, minLum = 0.2): string {
  let c = hexToRgb(hex)
  for (let i = 0; i < 12 && luminance(rgbToHex(c)) < minLum; i++) c = c.map((x) => x + (255 - x) * 0.14) as [number, number, number]
  return rgbToHex(c)
}

// CIELAB distance after simulating the common colour-vision deficiencies (Machado et al. 2009, severity 1.0).
const SIM: Record<string, number[][]> = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
function lab(hex: string, kind: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex).map(lin)
  const m = SIM[kind]
  const [R, G, B] = m.map((row) => Math.max(0, Math.min(1, row[0] * r + row[1] * g + row[2] * b)))
  const X = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047
  const Y = 0.2126 * R + 0.7152 * G + 0.0722 * B
  const Z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
/** How different two colours look: the smallest distance over normal sight and the three common deficiencies (under about 16 is "close"). */
export function colourDistance(a: string, b: string): number {
  let best = Infinity
  for (const k of Object.keys(SIM)) {
    const x = lab(a, k)
    const y = lab(b, k)
    best = Math.min(best, Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]))
  }
  return best
}

/** The marker shapes of a legend row: 0 = disc. A topic whose colour is close to an earlier topic's gets another shape, so it does not rest on colour alone. */
export type Mark = 0 | 1 | 2 | 3
export function legendShapes(topics: Pick<CortexResortTopic, 'id' | 'color'>[], close = 16): Map<string, Mark> {
  const out = new Map<string, Mark>()
  const placed: { color: string; shape: Mark }[] = []
  for (const t of topics) {
    const color = onDark(t.color)
    const near = placed.filter((p) => colourDistance(p.color, color) < close)
    let shape: Mark = 0
    if (near.length) {
      const used = new Set(near.map((n) => n.shape))
      shape = ([0, 1, 2, 3] as Mark[]).find((s) => !used.has(s)) ?? ((near.length % 4) as Mark)
    }
    out.set(t.id, shape)
    placed.push({ color, shape })
  }
  return out
}
