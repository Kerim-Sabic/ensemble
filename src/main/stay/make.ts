// What the agent is asked for, and how its steps are proven: they repeat the result that is there, and they follow a
// changed copy of the source. Only then is a page kept up to date.
import fs from 'node:fs'
import path from 'node:path'
import { PROGRAMS, readPlan, type ButtonPlan } from '../../shared/button'
import { type StaySource } from '../../shared/stay'
import { differences, filesUnder } from '../buttons/same'
import { runButton, type RunHost } from '../buttons/runner'
import { tablesIn } from './look'
import { alter, anchors, follows, namesIn, writtenIn, type Anchor, type Change } from './trial'

const where = (s: StaySource): string => (s.kind === 'address' ? 'what the address answered, as a file' : s.kind === 'folder' ? 'a folder' : 'a file')

export function stayPrompt(reads: StaySource[], made: string[], why?: string): string {
  return `The person wants ${made.join(' and ')} kept up to date: when what it was made from changes, the app makes it anew with saved steps, without you and without a model.${why ? ` It was kept that way, and now the steps do not fit any more: ${why} Look at the source as it is now and write steps that fit it. If the source itself is wrong (half a file, missing values), hand nothing over and say in one sentence, for the person, what is wrong with it.` : ''} Hand the steps over with one call of the tool \`keep_button\` (button: the text of button.json; files: the scripts and templates beside it). Write no files yourself, and change nothing in the project.

How a run works. The steps run in order in an empty work folder (their current directory). The app puts in.json there: {${reads.map((r) => `"${r.id}": ${where(r)} (${r.at})`).join(', ')}, "out": a folder for results}, all full paths. These are copies; nothing else of the project is there, and a step does not go online. The result goes to out/ under the same path as in the project (${made.map((m) => `out/${m.replace(/\\/g, '/')}`).join(', ')}).

1. Steps are scripts (${PROGRAMS.filter((p) => p !== 'git').join(', ')}, with what is installed here already), which start no other program and write only in the work folder. Take the look, the wording, the rounding and the order over exactly from what is there now; put a template beside the script. The result has to be the same as now, as long as the source is.
2. Everything the result says follows from the source: every number, name, date, period and title, and every sentence. "Graz leads" is worked out: the script finds who leads. If the result holds a judgement no script can work out, hand nothing over and say so in one sentence.
3. The source will have more or fewer rows, new names, other dates, another order. Columns are found by their names. When a value you need is missing or cannot be read, end the script with exit code 3 and one line on stderr: HAND OVER: <what is wrong, in one sentence for the person>. Never guess, never leave a row out silently, never count what cannot be read as zero.
4. No date or time of the run on the page; the app says as of when it is.

button.json:
{
 "name": "two to four words",
 "does": "one sentence: what comes out",
 "steps": [{"id": "page", "kind": "script", "says": "Works it out and fills the page", "run": ["node", "page.mjs"]}]
}
"run" is the program, then a script beside button.json, then what the script is given. "says" is read by the person: plain words.

The app runs the steps with the source as it is and holds the result against ${made.length > 1 ? 'the files' : 'the file'} there now; then with a changed copy, some rows left out and other names in it, and looks whether the result follows. Do not try them out yourself, and do not speak of the app's checks to the person. If this cannot be made by a script, do not call the tool and say why in one sentence, for the person. Otherwise do what the answer of the tool says.`
}

export interface Taken { rel: string; at: string }
export type Tried = { ok: true; plan: ButtonPlan; out: Taken[]; anchors: Anchor[]; trial: Change; /** Sources nothing in the result comes from, by the agent's word and the trial. */ unused: string[] } | { ok: false; wrong: string[] }

export function readSteps(button: string, files: string[], reads: StaySource[], made: string[]): { plan: ButtonPlan; unused: string[] } | { wrong: string[] } {
  let raw: unknown
  try {
    raw = JSON.parse(button.replace(/^\ufeff/, ''))
  } catch (e) {
    return { wrong: [`button.json is not readable: ${(e as Error).message}`] }
  }
  const r = readPlan({ ...(raw as object), made, uses: [], asks: reads.map((s) => ({ id: s.id, label: s.at, kind: s.kind === 'folder' ? 'folder' : 'file', first: `source/${s.id}` })) }, files)
  if ('wrong' in r) return r
  if (r.plan.reaches) return { wrong: ['A step does not go online here. The app fetches the source and hands it over as a file.'] }
  if (r.plan.steps.some((s) => s.kind === 'script' && s.run[0] === 'git')) return { wrong: ['No Git here: the steps see only the copied source.'] }
  return r.plan.steps.some((s) => s.kind === 'ask') ? { wrong: ['Every step is a script: nothing asks a model here.'] } : { ...r, unused: ((raw as { unused?: unknown }).unused as unknown[] | undefined || []).map(String).filter((u) => reads.some((s) => s.id === u)) }
}

/** One run with sources that were copied before. `inputs`: where each copy is. */
export async function make(o: { plan: ButtonPlan; dir: string; inputs: Record<string, string>; work: string; signal: AbortSignal }, host: RunHost): Promise<{ ok: true; out: Taken[]; notes: string[] } | { ok: false; why: string; broken?: string }> {
  fs.mkdirSync(o.work, { recursive: true })
  // The project is not named to the steps: what they read has to be one of the sources.
  const r = await runButton({ plan: o.plan, dir: o.dir, project: o.work, inputs: o.inputs, work: o.work, signal: o.signal }, host)
  if (!r.ok) return { ok: false, why: r.why, broken: r.broken }
  const want = new Set(o.plan.made.map((m) => m.replace(/\\/g, '/').toLowerCase()))
  const missing = o.plan.made.find((m) => !r.out.some((x) => x.rel.replace(/\\/g, '/').toLowerCase() === m.replace(/\\/g, '/').toLowerCase()))
  if (missing) return { ok: false, why: `${path.basename(missing)} did not come out.` }
  const more = r.out.find((x) => !want.has(x.rel.replace(/\\/g, '/').toLowerCase()))
  if (more) return { ok: false, why: `${more.rel} came out too, which is not one of the results.` }
  return { ok: true, out: r.out, notes: r.notes }
}

/** A result as text. The cells of a table stand apart, or 4.20,3.10 would be one number. */
export function read(f: string): string {
  if (/\.(?:csv|tsv)$/i.test(f)) return tablesIn(f).flatMap((t) => [t.head, ...t.rows]).map((r) => r.join(' | ')).join('\n')
  return /\.(?:html?|md|txt|json|xml|svg)$/i.test(f) ? fs.readFileSync(f, 'utf8') : ''
}
/** Every file of the sources, for looking inside. */
export const filesOf = (inputs: Record<string, string>): string[] => Object.values(inputs).flatMap((p) => (fs.statSync(p).isDirectory() ? filesUnder(p).map((f) => path.join(p, f)) : [p]))

/** The same words in other clothes: a page has to look as it does now, too. */
function unlikeLook(now: Taken, next: Taken): string | null {
  if (!/\.html?$/i.test(now.rel)) return null
  const bare = (f: string): string[] => {
    const t = fs.readFileSync(f, 'utf8')
    return [...t.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1>|<[a-z][^>]*>/gi)].map((m) => m[0].replace(/\s+/g, ' ').trim())
  }
  const [a, b] = [bare(now.at), bare(next.at)]
  const i = a.findIndex((x, n) => x !== b[n])
  return i < 0 && a.length === b.length ? null : `${now.rel} does not look as it does now. There: ${(a[i] || 'nothing more').slice(0, 300)} · with your steps: ${(b[i < 0 ? a.length : i] || 'nothing').slice(0, 300)}`
}

export async function prove(o: { plan: ButtonPlan; dir: string; inputs: Record<string, string>; now: Taken[]; tmp: string; signal: AbortSignal; reads: StaySource[]; unused: string[]; /** A repair: the source is another than the one the page was made from. */ mended: boolean; cwd: string }, host: RunHost): Promise<Tried> {
  const scripts = filesUnder(o.dir).filter((f) => f !== 'button.json').map((name) => ({ name, text: fs.readFileSync(path.join(o.dir, name), 'utf8') }))
  const all = scripts.map((s) => s.text).join('\n')
  const root = o.cwd.replace(/[\\/]+/g, '/').toLowerCase()
  if (all.replace(/[\\/]+/g, '/').toLowerCase().includes(root)) return { ok: false, wrong: ['A script names the project\'s folder. It reads only the copies named in in.json.'] }
  const pages = o.now.map((n) => read(n.at)).join('\n')
  const fixed = o.mended ? [] : writtenIn(pages, scripts)
  if (fixed.length) return { ok: false, wrong: fixed }
  const first = await make({ ...o, work: path.join(o.tmp, 'first') }, host)
  if (!first.ok) return { ok: false, wrong: [first.broken ? `${first.why}\n${first.broken}` : `It handed over: ${first.why}`] }
  const unlike = differences(o.now, first.out, o.mended)
  if (o.mended ? unlike.some((x) => /text is missing|not there now/.test(x)) : unlike.length) return { ok: false, wrong: unlike }
  const drawn = o.mended ? null : o.now.map((n) => unlikeLook(n, first.out.find((x) => x.rel.replace(/\\/g, '/').toLowerCase() === n.rel.replace(/\\/g, '/').toLowerCase())!)).find(Boolean)
  if (drawn) return { ok: false, wrong: [drawn] }
  // The page the steps make, not the one the agent wrote: from now on this is the first one.
  const page = first.out.map((x) => read(x.at)).join('\n')
  let last: string[] = []
  for (const how of ['rows and names', 'rows', 'one row'] as Change[]) {
    const names = how === 'rows and names' ? namesIn(filesOf(o.inputs), all) : new Map<string, string>()
    if (how === 'rows and names' && !names.size) continue
    const dir = path.join(o.tmp, how.replace(/ /g, '-'))
    const copy = Object.fromEntries(Object.entries(o.inputs).map(([id, p]) => {
      const to = path.join(dir, 'source', id, path.basename(p))
      fs.cpSync(p, to, { recursive: true })
      try { alter(to, how, names) } catch { /* one that cannot be altered stays as it is; the look below says so */ }
      return [id, to]
    }))
    const r = await make({ ...o, inputs: copy, work: path.join(dir, 'work') }, host)
    if (!r.ok) {
      last = [`With a changed copy of the source (${how === 'one row' ? 'one row' : 'a third of the rows'} left out${names.size ? ', other names' : ''}) the steps stopped: ${r.why}${r.broken ? `\n${r.broken.slice(-600)}` : ''}`]
      continue
    }
    const now = r.out.map((x) => read(x.at)).join('\n')
    const wrong = follows(page, now, names, how)
    if (wrong.length) return { ok: false, wrong }
    // Each source by itself: one that changes and leaves the result as it is was not read, or was written into a script.
    for (const s of Object.keys(o.inputs).length > 1 ? o.reads : []) {
      if (filesOf({ a: o.inputs[s.id] }).every((f, i) => fs.readFileSync(f).equals(fs.readFileSync(filesOf({ a: copy[s.id] })[i])))) continue
      const alone = await make({ ...o, inputs: { ...o.inputs, [s.id]: copy[s.id] }, work: path.join(dir, `only-${s.id}`) }, host)
      const moved = !alone.ok || alone.out.some((x) => read(x.at) !== read(first.out.find((f) => f.rel === x.rel)?.at || ''))
      if (!moved && !o.unused.includes(s.id)) return { ok: false, wrong: [`When ${s.at} (${s.id}) changes, the result stays the same. Take what comes from it out of it in the script. If nothing in the result comes from it, add "unused": ["${s.id}"] to button.json.`] }
      if (moved && o.unused.includes(s.id)) return { ok: false, wrong: [`button.json says "unused" of ${s.id}, but the result changes with it.`] }
    }
    return { ok: true, plan: o.plan, out: first.out, trial: how, unused: o.unused, anchors: anchors(filesOf(o.inputs), page, filesOf(copy), now) }
  }
  return { ok: false, wrong: last }
}
