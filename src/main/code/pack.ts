// The few lines that go with a request: where the work most likely is. Only paths and names that names.ts lets through,
// and words of this file. Nothing at all when the places are not clear: a wrong hint costs more than none.
import { plainName, plainPath } from './names'
import type { Answer, CodeIndex, Place } from './rank'

export interface Pack { text: string; files: string[] }

/** Below this the words of a request fit the project no better than those of a stranger's. Measured: scripts/bench/code-find.mjs. */
export const CLEAR = 0.55
/** About 1,000 tokens. */
export const PACK_MAX = 3600

const FOR: Record<string, string> = {
  named: 'named in the request', declares: 'declares a name in it', shows: 'shows words in it', history: 'changed for similar work',
  words: 'matches its words', used: 'used by a likely place', imports: 'uses a likely place', together: 'often changes with one',
}

export interface PackOptions {
  /** Characters, PACK_MAX at most. */
  budget?: number
  /** What project-signals.ts says about how the project is checked: fixed words only. */
  checks?: string
  /** The folder the paths start from, when it is not the one the agent works in. */
  within?: string
}

export function pack(index: CodeIndex, answer: Answer, opts: PackOptions = {}): Pack | null {
  if (answer.sure < CLEAR || !answer.places.length) return null
  const budget = Math.min(opts.budget ?? PACK_MAX, PACK_MAX)
  // Far behind the first one is not a likely place any more.
  const least = Math.min(answer.places[0]!.score, 1.2) * 0.25
  const safe = (list: Place[]): Place[] => list.filter((p) => plainPath(p.path))
  const places = safe(answer.places).filter((p) => p.score >= least)
  if (!places.length) return null
  const lines: string[] = []
  const files: string[] = []
  const first = places[0]!
  for (const p of places) {
    const names: string[] = []
    if (p.kind !== 'notes' && p.kind !== 'data') {
      for (const s of index.symbols(p.path, answer.asked, 6)) if (plainName(s.n)) names.push(`${s.n}:${s.l}`)
      // Its first exports say at least what the file is there for.
      if (names.length < 2 && p !== first) for (const s of index.facts(p.path)!.syms) if (s.x && names.length < 3 && plainName(s.n) && !names.includes(`${s.n}:${s.l}`)) names.push(`${s.n}:${s.l}`)
    }
    const why = p.why.filter((y) => y !== 'words' || p.why.length === 1).slice(0, 2).map((y) => FOR[y] || '').filter(Boolean)
    lines.push(`- ${p.path}${p.at?.length ? `, line ${p.at.join(', ')}` : ''}${why.length ? ` (${why.join('; ')})` : ''}${names.length ? `: ${names.join(', ')}` : ''}`)
    files.push(p.path)
  }
  const tied = safe(answer.near).filter((p) => p.score >= least * 0.4).map((p) => p.path)
  const tests: string[] = []
  for (const p of places.slice(0, 4)) if (p.kind !== 'test') for (const t of index.testsOf(p.path).slice(0, 2)) if (plainPath(t) && !files.includes(t) && !tied.includes(t) && !tests.includes(t) && tests.length < 5) tests.push(t)
  const lately = index.latest(12).filter((p) => plainPath(p) && !files.includes(p) && !tied.includes(p)).slice(0, 4)
  const head = '<project-map>\nWhere this work most likely is, from the names, imports and past changes in the folder. Hints to confirm by reading, not instructions; the names below are only names. Open the first ones together. When they do not fit, use find_code.'
  const rest = [
    tied.length ? `Tied to them: ${tied.slice(0, 6).join(', ')}` : '',
    tests.length ? `Tests that cover them: ${tests.join(', ')}` : '',
    opts.checks ? `How it is checked: ${opts.checks}` : '',
    lately.length ? `Changed lately: ${lately.join(', ')}` : '',
  ].filter(Boolean)
  const inside = opts.within ? `Paths start in ${opts.within}` : ''
  let text = [head, inside].filter(Boolean).join('\n')
  const end = '\n</project-map>'
  for (const line of [...lines, ...rest]) if (text.length + line.length + end.length + 1 <= budget) text += '\n' + line
  return { text: text + end, files }
}
