// "Bring your knowledge to Cortex": the whole flow as plain data. No React, no DOM, no timers, so
// every rule here is checked in scripts/checks/cortexflow.ts and the component only draws it.
//
//   scan -> found | none -> preview -> running -> done
//   error and cancelled can follow found/preview/running, each with a way back
import type { CortexImportEvent, CortexImportPhase, CortexImportPreview, CortexImportResult, DetectedVault } from '@shared/cortex-types'
import { friendlyError } from '../../lib/friendlyError'

// ───────────── paths ─────────────

/** One key for one folder: slashes, a trailing slash and capitals do not make two vaults. */
export function pathKey(p: string): string {
  return p.replace(/[\\/]+$/, '').replace(/\\/g, '/').toLowerCase()
}

export function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b)
}

/** The last part of a path, for a title: "C:\\Users\\a\\Vault\\" -> "Vault". */
export function lastPart(p: string): string {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts[parts.length - 1] || p
}

/** parent + name with the separator the parent already uses. */
export function joinPath(parent: string, name: string): string {
  const sep = parent.includes('\\') || /^[A-Za-z]:/.test(parent) ? '\\' : '/'
  return `${parent.replace(/[\\/]+$/, '')}${sep}${name}`
}

/** Where a vault called `name` is copied to unless the person changes it: <home>\Cortex\<name>. */
export function defaultDestination(home: string, name: string): string {
  return joinPath(joinPath(home || '', 'Cortex'), name)
}

// ───────────── vaults ─────────────

/** Open ones first, then the most recently opened, then by name. */
export function sortVaults(vaults: readonly DetectedVault[]): DetectedVault[] {
  return [...vaults].sort((a, b) => Number(!!b.open) - Number(!!a.open) || (b.lastOpened ?? 0) - (a.lastOpened ?? 0) || a.name.localeCompare(b.name))
}

/** The vault that starts out chosen: one that is open in Obsidian now, else the most recently opened. Null for an empty list. */
export function pickDefault(vaults: readonly DetectedVault[]): DetectedVault | null {
  return sortVaults(vaults)[0] ?? null
}

/** "opened today", "opened 3 days ago"... for the line under a vault's name. Empty when Obsidian did not say. */
export function openedLabel(ts: number | undefined, now = Date.now()): string {
  if (!ts || !Number.isFinite(ts)) return ''
  const day = (t: number): number => {
    const d = new Date(t)
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  }
  const days = Math.round((day(now) - day(ts)) / 86_400_000)
  if (days <= 0) return 'opened today'
  if (days === 1) return 'opened yesterday'
  if (days < 7) return `opened ${days} days ago`
  if (days < 14) return 'opened last week'
  if (days < 60) return `opened ${Math.floor(days / 7)} weeks ago`
  if (days < 365) return `opened ${Math.floor(days / 30)} ${Math.floor(days / 30) === 1 ? 'month' : 'months'} ago`
  return 'opened over a year ago'
}

/** What Cortex promises, said under the title of the first screen. */
export const COPY_PROMISE = 'Ensemble makes its own copy of your notes and pictures, checks every file, and never writes to the original.'

/** The sentence under the title of the first screen: `n` is how many vaults Obsidian listed. */
export function foundLead(n: number): string {
  if (n <= 0) return `Choose the folder your notes are in. ${COPY_PROMISE}`
  if (n === 1) return `Ensemble found an Obsidian vault on this computer. ${COPY_PROMISE}`
  return `Ensemble found ${n.toLocaleString()} Obsidian vaults on this computer. Pick the one to bring in. ${COPY_PROMISE}`
}

// ───────────── the flow ─────────────

export type FlowStep = 'scan' | 'found' | 'none' | 'preview' | 'running' | 'done' | 'error' | 'cancelled'

export interface FlowState {
  step: FlowStep
  /** Vaults Obsidian knows about, in card order. Null until the scan answers. */
  vaults: DetectedVault[] | null
  /** A folder chosen by hand that Obsidian does not list. */
  extra: DetectedVault | null
  /** Path of the vault the person chose. */
  picked: string | null
  /** Read-only scans that finished, by pathKey. */
  previews: Record<string, CortexImportPreview>
  /** The pathKey being scanned right now. */
  scanning: string | null
  /** PathKeys whose scan failed: they are not scanned again until the person asks. */
  scanFailed: string[]
  /** Where the copy goes when the person changed it. Null: the default. */
  destination: string | null
  /** True from "Bring it in" until the main side returns an id. */
  starting: boolean
  jobId: string | null
  /** The newest event that arrived before the id did (the main side may speak first). */
  held: CortexImportEvent | null
  /** The newest progress event of this run. */
  event: CortexImportEvent | null
  /** Whole percent, never going backwards. */
  pct: number
  /** Files named by events, with how far into the copy each was first seen: the arriving-notes graph is made of these. */
  seen: SeenFile[]
  result: CortexImportResult | null
  /** A plain sentence for the error card. */
  error: string | null
  /** Where Back and Try again go from the error and cancelled cards. */
  returnTo: 'found' | 'preview'
}

export const initialFlow: FlowState = {
  step: 'scan',
  vaults: null,
  extra: null,
  picked: null,
  previews: {},
  scanning: null,
  scanFailed: [],
  destination: null,
  starting: false,
  jobId: null,
  held: null,
  event: null,
  pct: 0,
  seen: [],
  result: null,
  error: null,
  returnTo: 'found',
}

export type FlowAction =
  | { type: 'detected'; vaults: DetectedVault[] }
  | { type: 'detectFailed' }
  | { type: 'pick'; path: string }
  | { type: 'addFolder'; vault: DetectedVault }
  | { type: 'review' }
  | { type: 'scanStart'; path: string }
  | { type: 'previewed'; path: string; preview: CortexImportPreview }
  | { type: 'previewFailed'; path: string; message?: string }
  | { type: 'destination'; path: string | null }
  | { type: 'starting' }
  | { type: 'started'; id: string }
  | { type: 'startFailed'; message?: string }
  | { type: 'event'; event: CortexImportEvent }
  | { type: 'resulted'; result: CortexImportResult }
  | { type: 'resultFailed'; message?: string }
  | { type: 'cancelling' }
  | { type: 'back' }
  | { type: 'retry' }

/** Every vault the person can choose between: Obsidian's list plus a folder chosen by hand. */
export function allVaults(s: Pick<FlowState, 'vaults' | 'extra'>): DetectedVault[] {
  const list = s.vaults ?? []
  return s.extra && !list.some((v) => samePath(v.path, s.extra!.path)) ? [s.extra, ...list] : list
}

export const pickedVault = (s: FlowState): DetectedVault | null => (s.picked ? (allVaults(s).find((v) => samePath(v.path, s.picked!)) ?? null) : null)
export const previewOf = (s: FlowState): CortexImportPreview | null => (s.picked ? (s.previews[pathKey(s.picked)] ?? null) : null)
export const isScanning = (s: FlowState): boolean => !!s.picked && s.scanning === pathKey(s.picked)

/** Whether the screen should start a read-only scan of the chosen vault now (it never scans twice, and never again after a failure). */
export function needsScan(s: FlowState): boolean {
  if (!s.picked || (s.step !== 'found' && s.step !== 'preview')) return false
  const k = pathKey(s.picked)
  return !s.previews[k] && s.scanning === null && !s.scanFailed.includes(k)
}

/** The destination shown on the preview and passed to the copy. */
export function destinationOf(s: FlowState, home: string): string {
  const v = pickedVault(s)
  return s.destination ?? defaultDestination(home, previewOf(s)?.name || v?.name || lastPart(s.picked || '') || 'Vault')
}

const ORDER: Record<CortexImportPhase, number> = { read: 0, copy: 1, check: 2, links: 3, index: 4, done: 5, error: -1, cancelled: -1 }

export function reduce(s: FlowState, a: FlowAction): FlowState {
  switch (a.type) {
    case 'detected': {
      const vaults = sortVaults(a.vaults)
      const all = allVaults({ vaults, extra: s.extra })
      // A choice made before the answer came (a folder chosen by hand) stays.
      const picked = s.picked && all.some((v) => samePath(v.path, s.picked!)) ? s.picked : (pickDefault(all)?.path ?? null)
      return { ...s, vaults, picked, step: s.step === 'scan' ? (all.length ? 'found' : 'none') : s.step }
    }
    case 'detectFailed':
      // Not being able to read Obsidian's list is not the person's problem: choosing a folder still works.
      return { ...s, vaults: [], step: s.step === 'scan' ? (s.extra ? 'found' : 'none') : s.step }
    case 'pick':
      return s.picked && samePath(s.picked, a.path) ? s : { ...s, picked: a.path, destination: null }
    case 'addFolder':
      return { ...s, extra: a.vault, picked: a.vault.path, vaults: s.vaults ?? [], destination: null, step: 'found', scanFailed: s.scanFailed.filter((k) => k !== pathKey(a.vault.path)), error: null }
    case 'review':
      if (!s.picked || s.step !== 'found') return s
      return { ...s, step: 'preview', returnTo: 'found', error: null, scanFailed: s.scanFailed.filter((k) => k !== pathKey(s.picked!)) }
    case 'scanStart':
      return { ...s, scanning: pathKey(a.path) }
    case 'previewed': {
      const k = pathKey(a.path)
      return { ...s, previews: { ...s.previews, [k]: a.preview }, scanning: s.scanning === k ? null : s.scanning, scanFailed: s.scanFailed.filter((x) => x !== k) }
    }
    case 'previewFailed': {
      const k = pathKey(a.path)
      const next: FlowState = { ...s, scanning: s.scanning === k ? null : s.scanning, scanFailed: s.scanFailed.includes(k) ? s.scanFailed : [...s.scanFailed, k] }
      // On the first screen a failed look is silent (the card just has no numbers); on the second it is the error.
      return s.step === 'preview' && s.picked && pathKey(s.picked) === k ? { ...next, step: 'error', error: a.message || 'Ensemble could not read that folder.', returnTo: 'found' } : next
    }
    case 'destination':
      return { ...s, destination: a.path }
    case 'starting':
      return s.step === 'preview' && previewOf(s) && !s.starting ? { ...s, starting: true, held: null, error: null } : s
    case 'started': {
      const run: FlowState = { ...s, step: 'running', starting: false, jobId: a.id, event: null, pct: 0, seen: [], result: null, error: null, returnTo: 'preview', held: null }
      return s.held && s.held.id === a.id ? applyEvent(run, s.held) : run
    }
    case 'startFailed':
      return { ...s, step: 'error', starting: false, held: null, error: a.message || 'The copy did not start.', returnTo: 'preview' }
    case 'event':
      // The main side can speak before it hands back the id: keep the newest and use it when the id lands.
      if (s.step === 'preview' && s.starting && !s.jobId) return { ...s, held: a.event }
      if (s.step !== 'running' || !s.jobId || a.event.id !== s.jobId) return s
      return applyEvent(s, a.event)
    case 'resulted':
      return s.step === 'running' && s.jobId === a.result.id ? { ...s, step: 'done', result: a.result, pct: 100 } : s
    case 'resultFailed':
      return s.step === 'running' ? { ...s, step: 'error', error: a.message || 'The copy finished, but Ensemble could not read its verification. Run it again to be sure.', returnTo: 'preview' } : s
    case 'cancelling':
      // The button answers at once; the 'cancelled' event confirms it later and is ignored.
      return s.step === 'running' ? { ...s, step: 'cancelled', returnTo: 'preview' } : s
    case 'back':
      return back(s)
    case 'retry':
      return retry(s)
  }
}

function applyEvent(s: FlowState, ev: CortexImportEvent): FlowState {
  if (ev.phase === 'error') return { ...s, step: 'error', error: ev.message || 'The copy stopped before it finished.', returnTo: 'preview' }
  if (ev.phase === 'cancelled') return { ...s, step: 'cancelled', returnTo: 'preview' }
  // A late event of an earlier phase never moves the screen back.
  if (s.event && ORDER[ev.phase] < ORDER[s.event.phase]) return s
  return { ...s, event: ev, pct: Math.max(s.pct, percent(ev)), seen: remember(s.seen, ev) }
}

function clearRun(s: FlowState): FlowState {
  return { ...s, jobId: null, held: null, event: null, pct: 0, seen: [], result: null, starting: false, error: null }
}

/** One step back. From the first screens there is no back: the page closes instead (see escapeAction). */
function back(s: FlowState): FlowState {
  if (s.step === 'preview') return { ...s, step: 'found', starting: false }
  if (s.step === 'error' || s.step === 'cancelled') return { ...clearRun(s), step: s.returnTo }
  return s
}

/** Try again: look at the vault again after a failed look; after a failed or stopped copy, back to the numbers to start it. */
function retry(s: FlowState): FlowState {
  if (s.step !== 'error' && s.step !== 'cancelled') return s
  const base = { ...clearRun(s), step: 'preview' as const }
  if (s.returnTo === 'found' && s.picked) {
    const k = pathKey(s.picked)
    const previews = { ...s.previews }
    delete previews[k]
    return { ...base, previews, scanFailed: s.scanFailed.filter((x) => x !== k) }
  }
  return base
}

/** What Esc does here: during the copy nothing (Cancel is a button, not a key), else back, else close the page. */
export function escapeAction(s: FlowState): 'back' | 'close' | 'none' {
  if (s.step === 'running') return 'none'
  if (s.step === 'done') return 'close'
  return s.step === 'preview' || s.step === 'error' || s.step === 'cancelled' ? 'back' : 'close'
}

export type EnterAction = 'review' | 'start' | 'open' | 'retry' | 'choose' | 'none'

/** What Enter does here, so the keyboard and the primary button always agree. */
export function enterAction(s: FlowState): EnterAction {
  switch (s.step) {
    case 'found':
      return s.picked ? 'review' : 'choose'
    case 'none':
      return 'choose'
    case 'preview': {
      const p = previewOf(s)
      return p && p.notes + p.attachments > 0 && !s.starting ? 'start' : 'none'
    }
    case 'done':
      return 'open'
    case 'error':
    case 'cancelled':
      return 'retry'
    default:
      return 'none'
  }
}

// ───────────── progress ─────────────

export type StepState = 'done' | 'now' | 'todo'
export type PhaseKey = 'read' | 'copy' | 'check' | 'links' | 'index'
export const PHASES: readonly PhaseKey[] = ['read', 'copy', 'check', 'links', 'index']

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

/** Fraction 0..1 of the whole run in an event. Copy and check each walk every file, so they carry most of it. */
export function fraction(ev: CortexImportEvent | null | undefined): number {
  if (!ev) return 0
  const within = ev.total > 0 ? clamp(ev.done / ev.total, 0, 1) : 0
  // Whole thousandths, so 0.9 + 0.05 is 0.95 and not 0.9500000000000001 (which would sit above the next phase's 0.95).
  const at = (base: number, share: number): number => Math.round((base + within * share) * 1000) / 1000
  switch (ev.phase) {
    case 'done':
      return 1
    case 'copy':
      return at(0, 0.5)
    case 'check':
      return at(0.5, 0.4)
    case 'links':
      return at(0.9, 0.05)
    case 'index':
      return at(0.95, 0.05)
    default:
      return 0
  }
}

/** Whole percent for the big number: 100 only when the run is done. */
export function percent(ev: CortexImportEvent | null | undefined): number {
  if (!ev) return 0
  if (ev.phase === 'done') return 100
  // fraction() is in whole thousandths, so this is exact: 0.29 is 29, not 28.999999999999996 cut down to 28.
  return Math.min(99, Math.floor(Math.round(fraction(ev) * 1000) / 10))
}

/** Which of the five steps are done, running, or still to come. Before any event the first one runs. */
export function phaseSteps(ev: CortexImportEvent | null | undefined): { key: PhaseKey; state: StepState }[] {
  const at = ev ? ORDER[ev.phase] : 0
  return PHASES.map((key, i) => ({ key, state: at >= 5 || i < at ? 'done' : i === at ? 'now' : 'todo' }))
}

/** What each step is called while it runs or waits, and once it is done. */
export const STEP_TITLE: Record<PhaseKey, { now: string; done: string }> = {
  read: { now: 'Reading the vault', done: 'Read the vault' },
  copy: { now: 'Copying notes', done: 'Copied notes' },
  check: { now: 'Checking every file', done: 'Checked every file' },
  links: { now: 'Finding links and sources', done: 'Found links and sources' },
  index: { now: 'Building search', done: 'Built search' },
}

/** The grey line under a step: the file being copied or checked, the numbers of the first step once read. */
export function stepDetail(key: PhaseKey, state: StepState, ev: CortexImportEvent | null | undefined, preview?: CortexImportPreview | null): string | undefined {
  if (key === 'read' && state === 'done' && preview) return `${plural(preview.notes, 'note')}, ${plural(preview.attachments, 'file')}`
  if (state !== 'now' || !ev) return undefined
  if (key === 'copy' || key === 'check') return ev.file || undefined
  return ev.message || ev.file || undefined
}

/** "931 of 1,492 files": the count beside the percent. */
export function countLabel(ev: CortexImportEvent | null | undefined, unit = 'files'): string {
  if (!ev || ev.total <= 0) return ''
  const total = ev.total.toLocaleString()
  const label = unit === 'files' ? (ev.total === 1 ? 'file' : 'files') : unit
  return `${Math.min(ev.done, ev.total).toLocaleString()} of ${total} ${label}`
}

/** The line under the progress title. */
export function progressLead(ev: CortexImportEvent | null | undefined): string {
  const eta = etaLabel(ev?.etaMs)
  return `${eta ? `${eta}. ` : ''}You can keep using Ensemble.`
}

// ───────────── words and numbers ─────────────

/** 1536 -> "1.5 KB", 214 MB -> "214 MB". One decimal below 100, none from 100 up, none when it is whole. */
export function bytesLabel(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '0 B'
  if (n < 1024) return `${Math.round(n)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1023.5 && i < units.length - 1) {
    v /= 1024
    i++
  }
  const text = v >= 100 || Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v).toLocaleString() : v.toFixed(1)
  return `${text} ${units[i]}`
}

/** "About 40 seconds left", "About 2 minutes left"; empty when there is no estimate. */
export function etaLabel(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return ''
  const s = Math.round(ms / 1000)
  if (s < 1) return 'Almost done'
  if (s < 5) return 'A few seconds left'
  if (s < 55) return `About ${Math.round(s / 5) * 5} seconds left`
  const m = Math.round(s / 60)
  if (m < 60) return `About ${m} ${m === 1 ? 'minute' : 'minutes'} left`
  const h = Math.floor(m / 60)
  return `About ${h} ${h === 1 ? 'hour' : 'hours'} left`
}

/** "1 minute 12 seconds", "8 seconds", "under a second": how long something took. */
export function tookLabel(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 1) return 'under a second'
  const unit = (n: number, one: string): string => `${n} ${n === 1 ? one : `${one}s`}`
  if (s < 60) return unit(s, 'second')
  const m = Math.floor(s / 60)
  if (m < 60) return s % 60 ? `${unit(m, 'minute')} ${unit(s % 60, 'second')}` : unit(m, 'minute')
  return m % 60 ? `${unit(Math.floor(m / 60), 'hour')} ${unit(m % 60, 'minute')}` : unit(Math.floor(m / 60), 'hour')
}

/** What the error card says for something that threw: Electron's wrapper words removed, then the app's plain wording. */
export function errorSentence(e: unknown, fallback: string): string {
  const raw = (e instanceof Error ? e.message : typeof e === 'string' ? e : '').replace(/^Error invoking remote method '[^']*':\s*(Error:\s*)?/, '').trim()
  return raw ? friendlyError(raw).text || fallback : fallback
}

/** "1,492 notes", "1 note". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`
}

// ───────────── the preview ─────────────

export type AttentionKind = CortexImportPreview['attention'][number]['kind']
/** What the right edge of a "worth a look" row says. None of them blocks the transfer, so each says what happens to it. */
export const ATTENTION_VERDICT: Record<AttentionKind, string> = { unresolved: 'Keep', orphans: 'Review later', large: 'Fine', bases: 'Keep', other: 'Keep' }

/** The four tiles at the top of the preview. */
export function previewTiles(p: CortexImportPreview): { big: string; label: string }[] {
  return [
    { big: p.notes.toLocaleString(), label: p.notes === 1 ? 'note' : 'notes' },
    { big: p.attachments.toLocaleString(), label: p.attachments === 1 ? 'picture or file' : 'pictures and files' },
    { big: bytesLabel(p.bytes), label: 'in total' },
    { big: p.links.toLocaleString(), label: p.links === 1 ? 'link between notes' : 'links between notes' },
  ]
}

/** The pills on the vault card: the four numbers that say whether this is the right vault. */
export function previewPills(p: CortexImportPreview): { k: string; v: string }[] {
  return [
    { k: 'Notes', v: p.notes.toLocaleString() },
    { k: 'Attachments', v: p.attachments.toLocaleString() },
    { k: 'Size', v: bytesLabel(p.bytes) },
    { k: 'Links', v: p.links.toLocaleString() },
  ]
}

/** A vault with nothing in it can be looked at but not brought in. */
export function isEmptyVault(p: CortexImportPreview): boolean {
  return p.notes === 0 && p.attachments === 0
}

// ───────────── the result ─────────────

export interface DoneRow {
  title: string
  detail: string
  /** Green check when true, an amber alert when the numbers do not support the claim. */
  ok: boolean
}

/** The verified rows of the last screen. Each says "all good" only when the numbers say so. */
export function doneRows(r: CortexImportResult, source: string): DoneRow[] {
  const missing = (c: { checked: number; total: number }): string => `${(c.total - c.checked).toLocaleString()} could not be checked. The full report lists them.`
  // "Checked" is the proof: every file in the library compared with the vault. "Copied" counts only
  // this run, so after a transfer that was stopped and carried on it is smaller than the total,
  // and that is not a problem.
  const notesOk = r.notes.checked === r.notes.total
  const filesOk = r.attachments.checked === r.attachments.total
  return [
    { title: `${r.notes.checked.toLocaleString()} of ${r.notes.total.toLocaleString()} notes`, detail: notesOk ? 'Copied and checked byte for byte.' : missing(r.notes), ok: notesOk },
    {
      title: `${r.attachments.checked.toLocaleString()} of ${r.attachments.total.toLocaleString()} pictures and files`,
      detail: !filesOk ? missing(r.attachments) : r.attachments.total ? 'Embedded pictures now show inside your notes.' : 'This vault has none.',
      ok: filesOk,
    },
    {
      title: `${r.linksKept.toLocaleString()} links kept, ${r.linksRewritten.toLocaleString()} rewritten`,
      detail: r.linksRewritten === 0 ? 'Your [[links]], #tags and properties work exactly as before.' : 'Some links had to change to keep working. The full report lists them.',
      ok: r.linksRewritten === 0,
    },
    {
      title: r.sourceUntouched ? 'Your original vault is untouched' : 'Your original vault changed while it was copied',
      detail: r.sourceUntouched ? `${source} had the same fingerprint before and after the copy.` : `${source} was edited during the copy, probably by Obsidian, so the copy may miss the latest edits. Run it again to be sure.`,
      ok: r.sourceUntouched,
    },
  ]
}

export function allVerified(rows: readonly DoneRow[]): boolean {
  return rows.length > 0 && rows.every((r) => r.ok)
}

/** "7 things are worth a look: ...", empty for none. */
export function reviewLine(n: number): string {
  return n > 0 ? `${plural(n, 'thing is', 'things are')} worth a look: conflicting facts, missing sources, notes without links.` : ''
}

// ───────────── the arriving-notes graph ─────────────

export interface SeenFile {
  file: string
  /** How far into the copy (0..1) it was first seen: the moment its dot arrives. */
  at: number
}

/** Teammate colours for folders, in the order folders first show up. Slate is kept for files at the top of the vault. */
export const FOLDER_ACCENTS = ['clay', 'violet', 'teal', 'amber', 'rose', 'blue', 'green'] as const
export type FolderAccent = (typeof FOLDER_ACCENTS)[number] | 'slate'

/** The box the layout is made in. The picture scales to whatever size it is shown at. */
export const GRAPH_W = 568
export const GRAPH_H = 250
/** Most dots drawn. A vault of tens of thousands of notes still draws a few hundred, spread evenly over the run. */
export const GRAPH_CAP = 400

export interface GraphDot {
  file: string
  /** Position in the GRAPH_W x GRAPH_H box. */
  x: number
  y: number
  r: number
  accent: FolderAccent
  /** The moment this dot arrives, 0..1 of the copy. */
  t: number
  /** Order of arrival. */
  i: number
}

/** 32-bit FNV-1a: the same name always hashes the same. */
export function hashName(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

export function topFolder(file: string): string {
  const parts = file.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts.length > 1 ? parts[0] : ''
}

/** Where the copy has got to as the graph sees it: nothing before it starts, all of it once copying is over. */
export function copyProgress(ev: CortexImportEvent | null | undefined): number {
  if (!ev) return 0
  if (ev.phase === 'read' || ev.phase === 'error' || ev.phase === 'cancelled') return 0
  if (ev.phase === 'copy') return ev.total > 0 ? clamp(ev.done / ev.total, 0, 1) : 0
  return 1
}

/** Adds the file an event names to the list, if it is new and falls in the even sample. Returns the same list when nothing changes. */
export function remember(seen: readonly SeenFile[], ev: CortexImportEvent): SeenFile[] {
  const file = ev.file
  if (!file || seen.some((s) => s.file === file)) return seen as SeenFile[]
  if (ev.total > GRAPH_CAP && hashName(file) % ev.total >= GRAPH_CAP) return seen as SeenFile[]
  return [...seen, { file, at: copyProgress(ev) }]
}

/** Colour of each top-level folder: assigned in the order folders first appear, so a colour never changes once it is shown. */
export function folderColours(files: readonly string[]): Map<string, FolderAccent> {
  const out = new Map<string, FolderAccent>()
  let n = 0
  for (const f of files) {
    const k = topFolder(f)
    if (out.has(k)) continue
    out.set(k, k === '' ? 'slate' : FOLDER_ACCENTS[n++ % FOLDER_ACCENTS.length])
  }
  return out
}

/**
 * Dots from the file names alone: a pure function, the same files always draw the same picture. The
 * name's hash gives the place, and files of one folder gather round a centre their folder's name gives,
 * so a colour reads as a place.
 */
export function graphDots(seen: readonly SeenFile[], w = GRAPH_W, h = GRAPH_H): GraphDot[] {
  if (!seen.length || w <= 0 || h <= 0) return []
  const colours = folderColours(seen.map((s) => s.file))
  const pad = 14
  // The caption sits in the bottom-left corner of the box: dots keep above it.
  const floor = h - 30
  const spread = Math.min(w, h) * 0.3
  const centre = (folder: string): { x: number; y: number } => {
    const a = hashName(`folder:${folder}`)
    return { x: pad + 36 + ((a & 0xffff) / 0xffff) * Math.max(1, w - 2 * pad - 72), y: pad + 36 + ((a >>> 16) / 0xffff) * Math.max(1, floor - pad - 72) }
  }
  return seen.map((s, i) => {
    const folder = topFolder(s.file)
    const c = centre(folder)
    const a = hashName(s.file)
    const b = hashName(`${s.file.length}:${s.file}`)
    // A point in a disc round the folder's centre: angle from one hash, distance from the other.
    const angle = ((a & 0xffff) / 0xffff) * Math.PI * 2
    const dist = Math.sqrt((b & 0xffff) / 0xffff) * spread
    return {
      file: s.file,
      x: clamp(c.x + Math.cos(angle) * dist * 1.5, pad, w - pad),
      y: clamp(c.y + Math.sin(angle) * dist, pad, floor),
      r: 2.4 + ((b >>> 16) % 5) * 0.5,
      accent: colours.get(folder)!,
      t: clamp(s.at, 0, 1),
      i,
    }
  })
}

/** Longest line drawn between two dots, in box units: far-apart notes of one folder are not joined, so the picture stays tidy. */
export const EDGE_REACH = 90

export interface GraphFrame {
  /** Dots that have arrived by now, in order. */
  arrived: GraphDot[]
  /** The newest of them: it gets the ring. */
  newest: GraphDot | null
  /** Each arrived dot joined to its nearest earlier neighbour of the same folder, when that one is close (see EDGE_REACH). */
  edges: [GraphDot, GraphDot][]
}

/** What to draw at `progress` (0..1) of the copy: dots arrive in proportion to progress, in the order they were seen. */
export function graphFrame(dots: readonly GraphDot[], progress: number): GraphFrame {
  const p = clamp(progress, 0, 1)
  const arrived = dots.filter((d) => d.t <= p + 1e-9).sort((a, b) => a.t - b.t || a.i - b.i)
  const edges: [GraphDot, GraphDot][] = []
  const placed = new Map<FolderAccent, GraphDot[]>()
  for (const d of arrived) {
    const group = placed.get(d.accent) ?? []
    let best: GraphDot | null = null
    let bestD = Infinity
    for (const o of group) {
      const dd = (o.x - d.x) ** 2 + (o.y - d.y) ** 2
      if (dd < bestD) {
        bestD = dd
        best = o
      }
    }
    if (best && bestD <= EDGE_REACH * EDGE_REACH) edges.push([best, d])
    group.push(d)
    placed.set(d.accent, group)
  }
  return { arrived, newest: arrived[arrived.length - 1] ?? null, edges }
}

/** A folder path as the system would write it: one kind of slash, the drive's own on Windows. */
export function shownPath(p: string): string {
  return /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\') ? p.replace(/\//g, '\\') : p
}
