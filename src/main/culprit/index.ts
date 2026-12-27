// Finds the change that broke a check, without a model (10.0, G8): the states the project was in since the check passed
// (moments of the line of time, commits, what is open now), then the places within the one step that broke it. All of it
// is tried in a copy; the check runs through the engine's runner, so it counts in the one limit for the computer.
import fs from 'node:fs'
import path from 'node:path'
import {
  amongPieces, amongStates, failureOf, likely, linesOf, MOST_MS, MOST_RUNS, needsOf, PAPER, piecesOf, sameFailure, withPieces,
  type Culprit, type Failure, type Piece, type Place, type Shown,
} from '@shared/culprit'
import { goesTo } from '@shared/check-id'
import { checkText } from '@shared/trace'
import { onlyChecks } from '../engine/still'
import { realPath } from '../guard'
import { refused } from '../undo/take'
import { NoCopy, TryCopy, type Entry } from './copy'

/** `others`: files that changed meanwhile and that no step of the chat is known to have touched. */
interface Moment { at: number; title?: string; files: Map<string, string | null>; others?: string[] }
/** How the folder was before, as the line of time has it. */
export interface Kept {
  root: string
  /** Closed moments, oldest first: only the files that were otherwise than when the last of them ended. */
  moments: Moment[]
  /** The request under way: how every file was before it. */
  open?: { at: number; title?: string; files: Record<string, { id: string; size: number; mtime: number }>; skipped: string[] }
  /** That request has rested once: the files it had changed by then. */
  pause?: Moment
  bytes(id: string): Buffer | null
}

export interface Ask {
  /** The folder the agent works in, and the app's own data. */
  cwd: string
  data: string
  /** The check as it was run, and the folder the shell stood in when the command does not say. */
  command: string
  dir?: string
  /** What it printed, when it was last seen to pass, and how long it takes. */
  said?: string
  passedAt?: number
  took?: number
  kept?: Kept | null
  /** The words of the request something was changed in, by the file, for what no moment tells. */
  request?(file: string, before: number): string | undefined
  /** An empty folder of the app's own. */
  place(): Promise<string | null>
  run(command: string, cwd: string, signal: AbortSignal): Promise<{ code: number | null; tail: string }>
  signal?: AbortSignal
}

interface State { tree: string; at: number; request?: string; others?: Set<string>; commit?: { sha: string; subject: string } }

const slashed = (p: string): string => p.replace(/\\/g, '/').replace(/\/+$/, '')
const low = (p: string): string => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p)
/** The top of the repository a folder is in, or the folder. */
function topOf(cwd: string): string {
  for (let d = path.resolve(cwd), i = 0; i < 24; i++) {
    if (fs.existsSync(path.join(d, '.git'))) return d
    const up = path.dirname(d)
    if (up === d) break
    d = up
  }
  return path.resolve(cwd)
}

/** The check alone, and where in the project it runs. null: not one to run in a copy. */
export function inCopy(command: string, cwd: string, dir = ''): { root: string; rel: string; command: string } | null {
  const text = checkText(command)?.replace(/\s*\d?>&\d/g, '').replace(/\s*(?:\d|&)?>{1,2}\s*\S+/g, '').trim()
  const goes = goesTo(command, process.platform === 'win32') || dir
  const at = path.resolve(cwd, goes)
  const root = topOf(cwd)
  const rel = path.relative(realPath(root), realPath(at))
  if (!text || rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(at) || !onlyChecks(text, at)) return null
  // It names the person's folder itself: there it would look, and not in the copy.
  const words = low(text.replace(/\\/g, '/'))
  const here = low(slashed(root))
  if (words.includes(here) || words.includes(here.replace(/^([a-z]):/, '/$1')) || /(?:^|\s|=)["']?(?:~|\.\.)\//.test(words)) return null
  return { root, rel: slashed(rel), command: text }
}

/** `no`: why there is nothing to say, for the log. */
export async function findCulprit(ask: Ask): Promise<Culprit | { no: string }> {
  const began = Date.now()
  const check = inCopy(ask.command, ask.cwd, ask.dir)
  if (!check) return { no: 'This is not a check that can run in a copy.' }
  const away = refused(check.root, ask.data)
  if (away) return { no: away }
  // It would not get far enough.
  if (ask.took && ask.took * 4 > MOST_MS) return { no: 'The check takes too long to be run again and again.' }
  const place = await ask.place()
  if (!place) return { no: 'There is no room for a copy.' }
  const signal = AbortSignal.any([AbortSignal.timeout(MOST_MS), ...(ask.signal ? [ask.signal] : [])])
  let copy: TryCopy | undefined
  try {
    copy = await TryCopy.open(check.root, place, signal)
    return await new Search(copy, ask, check, signal, began).go()
  } catch (e) {
    return { no: signal.aborted ? 'It was stopped, or its time was over.' : (e as Error).message }
  } finally {
    if (copy) await copy.end().catch(() => undefined)
    else await fs.promises.rm(place, { recursive: true, force: true }).catch(() => undefined)
  }
}

class Search {
  private runs = 0
  private seen = new Map<string, Shown>()
  private was: Failure | null
  private last = 0
  /** Which run it was that a state was seen in. */
  private when = new Map<string, number>()

  constructor(private readonly copy: TryCopy, private readonly ask: Ask, private readonly check: { root: string; rel: string; command: string }, private readonly signal: AbortSignal, private readonly began: number) {
    const f = ask.said ? failureOf(ask.said) : null
    this.was = f?.names.length ? f : null
  }

  /** The check on one state. Each is run once. */
  private async tries(tree: string, again = false): Promise<Shown> {
    const known = this.seen.get(tree)
    if (known !== undefined && !again) return known
    // One more would not come to its end.
    if (this.runs >= MOST_RUNS || this.signal.aborted || Date.now() - this.began + this.last > MOST_MS) return null
    await this.copy.show(tree)
    this.runs++
    const t = Date.now()
    const { code, tail } = await this.ask.run(this.check.command, path.join(this.copy.at, this.check.rel), this.signal)
    this.last = Date.now() - t
    if (code === null) return null
    const f = failureOf(tail)
    if (code && !this.was) this.was = f
    const s: Shown = code === 0 ? 'green' : sameFailure(this.was!, f) ? 'red' : 'other'
    if (!again) {
      this.seen.set(tree, s)
      this.when.set(tree, this.runs)
    }
    return s
  }

  async go(): Promise<Culprit | { no: string }> {
    const now = await this.copy.now()
    const states = await this.states(now)
    if (states.length < 2) return { no: 'Nothing is known of how the project was before.' }
    await this.copy.settle(now)
    // Without its words the failure is seen first: what else breaks on the way is told from it.
    if (!this.was) {
      const s = await this.tries(now)
      if (s !== 'red') return { no: s === 'green' ? 'It passes in the copy.' : 'It could not be run in the copy.' }
    }
    const files = await this.copy.files(now)
    const weigh = likely(this.was!, [...files.keys()], (p) => { try { return fs.readFileSync(path.join(this.copy.at, p), 'utf8') } catch { return null } })
    const steps = await this.copy.steps(states.map((s) => s.tree))
    const weight = [0, ...steps.map((l) => Math.max(0.01, l.reduce((a, p) => a + weigh(p), 0) ** 0.7))]
    // The last state from before it was seen to pass. What the clock says of a commit can be off, so this is only where it begins.
    const passed = this.ask.passedAt
    let first = passed === undefined ? 0 : Math.max(0, states.findLastIndex((s) => s.at <= passed))
    if (first >= states.length - 1) first = states.length - 2
    const left = (): number => MOST_RUNS - this.runs
    let got = await amongStates(weight, (i) => this.tries(states[i].tree), first, left)
    if (got === 'older' && first > 0) {
      got = await amongStates(weight.slice(0, first + 1), (i) => this.tries(states[i].tree), 0, left)
    }
    if (typeof got === 'string') return { no: { older: 'It fails as far back as the app can look.', steady: 'It passes in the copy.', elsewhere: 'It fails in another way in the copy.', spent: 'It did not get far enough in the time.' }[got] }
    // Several states in between fail in another way: what lies between the two ends is looked at as one.
    return this.within(states, got.lo, got.hi, now, weigh)
  }

  // ───────────── the states ─────────────

  private async states(now: string): Promise<State[]> {
    const kept = this.ask.kept
    const moments = kept ? await this.moments(kept, now) : []
    const from = moments[0]?.at ?? Infinity
    const commits = (await this.copy.commits(202)).filter((c) => c.at < from).map((c): State => ({ tree: c.tree, at: c.at, commit: { sha: c.sha, subject: c.subject } }))
    const all = [...commits, ...moments, { tree: now, at: Date.now(), request: kept?.open?.title } as State]
    // One that changed nothing is none.
    return all.filter((s, i) => !i || s.tree !== all[i - 1].tree)
  }

  private async moments(kept: Kept, now: string): Promise<State[]> {
    const rel = slashed(path.relative(realPath(this.check.root), realPath(kept.root)))
    if (rel.startsWith('..') || path.isAbsolute(rel)) return []
    const pre = rel ? `${rel}/` : ''
    const files = await this.copy.files(now)
    const base = new Map<string, string | null>()
    const out: { at: number; request?: string; others?: Set<string>; files: Map<string, string | null> }[] = []
    if (kept.open) {
      const have = kept.open.files
      for (const [p, e] of Object.entries(have)) {
        const st = await fs.promises.lstat(path.join(kept.root, p)).catch(() => null)
        if (!st || st.size !== e.size || st.mtimeMs !== e.mtime) base.set(pre + p, e.id)
      }
      const left = new Set(kept.open.skipped)
      for (const p of files.keys()) if (p.startsWith(pre) && !(p.slice(pre.length) in have) && !left.has(p.slice(pre.length))) base.set(p, null)
    }
    for (const m of kept.moments) out.push({ at: m.at, request: m.title, files: new Map([...base, ...[...m.files].map(([p, id]): [string, string | null] => [pre + p, id])]), others: new Set(m.others?.map((p) => pre + p)) })
    if (kept.open) out.push({ at: kept.open.at, files: base })
    if (kept.pause) out.push({ at: kept.pause.at, request: kept.pause.title, files: new Map([...kept.pause.files].map(([p, id]) => [pre + p, id])) })
    // Every version once, all in one go.
    const ids = new Map<string, string>()
    for (const o of out) for (const [p, id] of o.files) if (id) ids.set(id, p)
    const list = [...ids].map(([id, p]) => ({ id, path: p, bytes: kept.bytes(id) })).filter((x): x is { id: string; path: string; bytes: Buffer } => !!x.bytes)
    const shas = await this.copy.take(list, false)
    const sha = new Map(list.map((x, i) => [x.id, shas[i]]))
    const states: State[] = []
    for (const o of out) {
      // A copy that is gone: nothing certain can be said of that state.
      if ([...o.files.values()].some((id) => id && !sha.has(id))) continue
      const change = new Map([...o.files].map(([p, id]): [string, Entry | null] => [p, id ? { mode: files.get(p)?.mode || '100644', sha: sha.get(id)! } : null]).filter(([p, e]) => e || files.has(p)))
      states.push({ tree: await this.copy.with(now, change), at: o.at, request: o.request, others: o.others })
    }
    return states
  }

  // ───────────── the places within one step ─────────────

  private async within(states: State[], lo: number, hi: number, now: string, weigh: (p: string) => number): Promise<Culprit | { no: string }> {
    const [a, b] = [states[lo], states[hi]]
    const [[names], from, to] = [await this.copy.steps([a.tree, b.tree]), await this.copy.files(a.tree), await this.copy.files(b.tree)]
    const all = await this.copy.bytes(names.flatMap((p) => [from.get(p)?.sha, to.get(p)?.sha].filter((x): x is string => !!x)))
    // Letter for letter, whatever they hold: one character for each byte.
    const text = (e: Entry | undefined): string | null => (e ? all.get(e.sha)?.toString('latin1') ?? null : null)
    const parts = new Map(names.map((p) => [p, piecesOf(p, text(from.get(p)), text(to.get(p)))]))
    const pieces = [...parts.values()].flat()
    // Too many places to look at one by one: file by file.
    if (pieces.length > 600) for (const p of names) if ((parts.get(p)?.length || 0) > 1) parts.set(p, [{ file: p, whole: 'other', a: [0, 0], b: [0, 0], was: '', now: '' }])
    const list = pieces.length > 600 ? [...parts.values()].flat() : pieces
    const size = new Map(names.map((p) => [p, list.filter((x) => x.file === p).length]))
    const weight = list.map((p) => Math.max(0.01, (weigh(p.file) * (1 + Math.log2(1 + p.now.split('\n').length + p.was.split('\n').length) / 4)) / size.get(p.file)! ** 0.5) * (/\w/.test(bare(p.was) + bare(p.now)) ? 1 : 0.05))
    const needs = needsOf(list, names.map((p) => text(from.get(p)) || '').join('\n'))
    const states_ = async (some: ReadonlySet<number>): Promise<string> => {
      const on = new Set(list.filter((_, i) => some.has(i)))
      const change = new Map<string, Entry | null>()
      const fresh: { path: string; bytes: Buffer }[] = []
      for (const [p, ps] of parts) {
        const n = ps.filter((x) => on.has(x)).length
        if (!n) continue
        if (n === ps.length) change.set(p, to.get(p) || null)
        else fresh.push({ path: p, bytes: Buffer.from(withPieces(text(from.get(p)), text(to.get(p)), ps, on)!, 'latin1') })
      }
      const shas = await this.copy.take(fresh, true)
      fresh.forEach((f, i) => change.set(f.path, { mode: to.get(f.path)?.mode || from.get(f.path)!.mode, sha: shas[i] }))
      return this.copy.with(a.tree, change)
    }
    // The last two that stand against each other: with it, and without it.
    let [bad, fine] = [b.tree, a.tree]
    const { left, done } = await amongPieces(weight, needs, async (some) => {
      const tree = await states_(some)
      const s = await this.tries(tree)
      if (s === 'red') bad = tree
      else if (s === 'green') fine = tree
      return s
    })
    // Out of time with one place left beside words that nothing reads: it is that place.
    const real = done ? left : left.filter((i) => weigh(list[i].file) > PAPER)
    const found = (real.length ? real : left).map((i) => list[i])
    // A long list of places is no answer, and words that nothing in the failure reads break nothing: that is chance.
    if (found.every((p) => weigh(p.file) <= PAPER)) return { no: 'Only words were changed there.' }
    if (found.length > (done ? 6 : 4)) return { no: 'It did not get far enough in the time.' }
    const places = await this.places(found, now)
    const span = states.slice(lo + 1, hi + 1)
    // Nobody of the chat is known to have made it: then no request is named for it.
    const outside = found.some((p) => span.some((s) => s.others?.has(p.file)))
    const about = outside ? undefined : span.find((s) => s.request)?.request ?? this.ask.request?.(found[0].file, b.at)
    // One more look, where there is time for it: is it all that is wrong?
    const quick = this.last < 60_000
    const alone = done && quick ? await this.without(found, now) : undefined
    // A check that comes and goes points anywhere: the same two states have to give the same answers again.
    const pair = [[bad, 'red'], [fine, 'green']] as [string, Shown][]
    // One that fails every other time would agree with itself: the first of them comes in the other's place.
    if ((this.runs + 1 - (this.when.get(bad) ?? 0)) % 2 === 0) pair.reverse()
    for (const [tree, want] of quick ? pair : []) {
      const s = await this.tries(tree, true)
      if (s && s !== want) return { no: 'It passes and fails by turns.' }
    }
    return { places, ...(alone === undefined ? {} : { alone }), ...(done && places.length > 1 ? { together: true } : {}), ...(about ? { request: about } : {}), ...(outside ? { outside } : {}), ...(span.length === 1 && b.commit ? { commit: b.commit } : {}), runs: this.runs, ms: Date.now() - this.began }
  }

  /** The project as it is now with only these places as they were. undefined: something was changed there since, or there was no time. */
  private async without(found: Piece[], now: string): Promise<boolean | undefined> {
    const files = await this.copy.files(now)
    const all = await this.copy.bytes(found.map((p) => files.get(p.file)?.sha).filter((x): x is string => !!x))
    const change = new Map<string, Buffer | null>()
    for (const p of found) {
      const e = files.get(p.file)
      const is = change.has(p.file) ? change.get(p.file)?.toString('latin1') : e && all.get(e.sha)?.toString('latin1')
      if (p.whole === 'new' && is === p.now) { change.set(p.file, null); continue }
      if (p.whole || !p.now.trim() || !is || is.split(p.now).length !== 2) return undefined
      change.set(p.file, Buffer.from(is.replace(p.now, () => p.was), 'latin1'))
    }
    const fresh = [...change].flatMap(([p, b]) => (b ? [{ path: p, bytes: b }] : []))
    const shas = await this.copy.take(fresh, true)
    const tree = await this.copy.with(now, new Map([...change].map(([p, b]): [string, Entry | null] => [p, b ? { mode: files.get(p)!.mode, sha: shas[fresh.findIndex((f) => f.path === p)] } : null])))
    const s = await this.tries(tree)
    return s === 'green' ? true : s === 'red' ? false : undefined
  }

  /** Where it stands in the files as they are now: other changes may have moved it. */
  private async places(found: Piece[], now: string): Promise<Place[]> {
    const files = await this.copy.files(now)
    const all = await this.copy.bytes(found.map((p) => files.get(p.file)?.sha).filter((x): x is string => !!x))
    const utf = (s: string): string => Buffer.from(s, 'latin1').toString('utf8')
    return found.map((p) => {
      const e = files.get(p.file)
      const lines = linesOf(e ? all.get(e.sha)?.toString('latin1') || '' : '')
      const said = this.was!.text.replace(/\\/g, '/')
      const mine = linesOf(p.now)
      let line = 0
      let to = 0
      if (!p.whole && mine.length) {
        const k = Math.max(0, mine.findIndex((l) => /\w/.test(l) && !/^\s*(?:\/\/|#|\*|\/\*|--)/.test(l)))
        // The nearest line that reads the same.
        const at = lines.map((l, i) => (l === mine[k] ? i : -1)).filter((i) => i >= 0).sort((x, y) => Math.abs(x - p.b[0] - k) - Math.abs(y - p.b[0] - k))[0]
        if (at !== undefined) { line = at + 1; to = Math.min(lines.length, at + mine.length - k) }
        // The failure names a line in it.
        for (let i = line; i <= to && line; i++) if (said.includes(`${p.file}:${i}`)) { line = to = i; break }
      } else if (!p.whole) line = Math.min(lines.length, p.b[0] + 1)
      return { file: p.file, line, ...(to > line ? { to } : {}), was: utf(p.was), now: utf(p.now), ...(p.whole ? { whole: p.whole } : {}) }
    })
  }
}

/** Without what is only said about the code. */
const bare = (s: string): string => s.replace(/^\s*(?:\/\/|#|\*|\/\*).*$/gm, '')
