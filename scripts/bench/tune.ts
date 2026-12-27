// Proof of G14 (src/shared/tune.ts) on the made-up histories of tune-worlds.ts. Prints a table and ends with 1 when a bar is missed.
// Where nobody checks it changes nothing (see the head of tune.ts), so those worlds are not run.
// Arguments: the first seed, and which part (0 to 5; all when left out), so that parts can run side by side.
import { settle, wayFor, type TuneRow, type TuneState, type Way } from '../../src/shared/tune'
import { drawn, BETWEEN, EFFORT, HISTORIES, KINDS, REDO, WORLDS, normal, rng, type World } from './tune-worlds'

const FIRST = Number(process.argv[2] || 1)
const PART = process.argv[3] === undefined ? -1 : Number(process.argv[3])
const DAY = 86_400_000
const bads: string[] = []
/** What a job really uses that way, against the standard way for the same job. */
const uses = (w: World, way: Way, redo = REDO): number => (way === 'split' ? Math.exp(w.split ?? 0) : 1) * (way === 'checked' ? 1 + w.share : 1) * (1 + redo * w.bad * (way === 'checked' ? 1 - w.catches : 1))
const pct = (x: number): string => `${(x * 100).toFixed(1)} %`

export function run(w0: World, k: (typeof KINDS)[number], seed: number, redo = REDO): { ways: Way[]; ratio: number[]; trials: number } {
  const r = rng(seed * 7919 + 13), rows: TuneRow[] = [], state: TuneState = {}, ways: Way[] = [], ratio: number[] = []
  let trials = 0, mine = 0, usual = 0
  for (let n = 1; n <= k.jobs; n++) {
    const w = 'turn' in k && n > k.turn ? WORLDS.find((x) => x.name === w0.then)! : w0
    const now = Date.UTC(2026, 0, 1) + n * DAY / 2
    const t = wayFor(rows, state, { kind: 'code', model: 'opus', usual: w.standard, stakes: false }, now)
    if (t.trial) trials++
    const size = Math.exp(normal(r) * BETWEEN), short = r() < w.bad, seen = short && r() < w.catches, blind = r() < k.blind
    const row: TuneRow = { at: now, kind: 'code', model: 'opus', usual: w.standard, way: t.way, ...(t.held ? { held: true } : {}), ...(t.trial ? { trial: true } : {}) }
    if (t.way === 'split' && !blind) row.gain = (w.split ?? 0) + normal(r) * k.off
    if (t.way === 'checked') { row.share = Math.max(0.02, w.share * Math.exp(normal(r) * k.off)); if (!blind) row.found = seen }
    if (!blind) row.bad = short && !(t.way === 'checked' && seen)
    rows.push(row)
    mine += size * uses(w, t.way, redo); usual += size * uses(w, w.standard, redo)
    ways.push(settle(rows, `code|opus|${w.standard}`, state[`code|opus|${w.standard}`] || w.standard, now)); ratio.push(uses(w, t.way, redo) / uses(w, w.standard, redo))
  }
  return { ways, ratio, trials }
}

console.log('history              work                               best      there at 31   at the end   most over the standard   used in all   tried')
for (const k of KINDS) for (const w of WORLDS.filter((x) => x.standard !== 'alone')) {
  if (PART >= 0 && KINDS.indexOf(k) !== PART) continue
  const all = Array.from({ length: HISTORIES }, (_, i) => run(w, k, FIRST + i))
  const best = (n: number): Way => ('turn' in k && n > k.turn ? WORLDS.find((x) => x.name === w.then)! : w).best
  const there = (n: number): number => all.filter((h) => h.ways[n - 1] === best(n)).length / all.length
  // The mean over all histories of what was used so far, the same job against itself.
  let sum = 0, most = 0
  for (let n = 0; n < k.jobs; n++) { sum += all.reduce((a, h) => a + h.ratio[n], 0) / all.length; most = Math.max(most, sum / (n + 1) - 1) }
  const at = 'turn' in k ? 90 : Math.min(30, k.jobs), a = there(at), e = there(k.jobs), tried = all.reduce((x, h) => x + h.trials, 0) / all.length / k.jobs
  const isStandard = best(at) === w.standard, need = k.jobs < 30 ? (isStandard ? 0.95 : 0) : isStandard && !('turn' in k) ? 0.95 : 0.8
  const miss = [a < need ? 'reach' : '', most > 0.03 ? 'harm' : '', tried > 0.1 ? 'tries' : ''].filter(Boolean)
  if (miss.length) bads.push(`${k.name}, ${w.name}: ${miss.join(', ')}`)
  console.log(`${k.name.padEnd(20)} ${w.name.padEnd(34)} ${best(at).padEnd(9)} ${pct(a).padStart(8)}  ${pct(e).padStart(11)}  ${pct(most).padStart(14)}  ${pct(sum / k.jobs).padStart(20)}  ${pct(tried).padStart(9)} ${miss.length ? '  MISSED ' + miss.join(', ') : ''}`)
}

console.log('\nworlds drawn at random, close calls among them                              most over the standard   used at 30   at the end   right at the end')
for (const [standard, redo] of [['split', REDO], ['checked', REDO], ['checked', 0.75], ['checked', 3]] as const) for (const k of KINDS.slice(0, 2)) {
  if (PART >= 0 && KINDS.indexOf(k) !== PART - 4) continue
  const all = Array.from({ length: HISTORIES * 2 }, (_, i) => { const w = drawn(rng((FIRST + i) * 31337), standard); return { w, h: run(w, k, FIRST + i, redo) } })
  let sum = 0, most = 0, at30 = 0
  for (let n = 0; n < k.jobs; n++) { sum += all.reduce((a, x) => a + x.h.ratio[n], 0) / all.length; most = Math.max(most, sum / (n + 1) - 1); if (n === 29) at30 = sum / 30 }
  const right = all.filter((x) => x.h.ways[k.jobs - 1] === x.w.best).length / all.length, usual = all.filter((x) => x.w.best === standard).length / all.length
  if (most > 0.03 || sum / k.jobs >= 1) bads.push(`drawn, ${standard}, ${k.name}, done again costs ${redo}`)
  console.log(`  ${standard.padEnd(10)} ${k.name.padEnd(10)} ${(standard === 'checked' ? `done again costs ${redo} times itself` : '').padEnd(51)} ${pct(most).padStart(14)}  ${pct(at30).padStart(17)}  ${pct(sum / k.jobs).padStart(10)}  ${pct(right).padStart(10)} (the standard ${pct(usual)})`)
}

// Effort: one job in ten on the other one, the best that can be done with results, and with the clock of unlike jobs.
console.log('\neffort, one in ten tried, 400 histories: how sure 30 jobs can be')
for (const w of EFFORT) for (const sure of PART > 0 ? [] : [0.9, 0.7]) {
  let moved = 0
  for (let i = 0; i < HISTORIES; i++) {
    const r = rng((FIRST + i) * 104729), g: { x: number; bad: boolean }[][] = [[], []]
    for (let n = 1; n <= 30; n++) { const o = +(n % 10 === 0), at = o ? w.other : w.usual, bad = r() < at.bad; g[o].push({ x: Math.log(at.cost * (bad ? 1 + REDO : 1)) + normal(r) * BETWEEN, bad }) }
    const m = g.map((l) => l.reduce((a, x) => a + x.x, 0) / l.length), se = BETWEEN * Math.sqrt(1 / 3 + 1 / 27), z = (m[0] - m[1]) / se
    if (z > (sure === 0.9 ? 1.28 : 0.52)) moved++
  }
  console.log(`  ${w.name.padEnd(28)} ${pct(sure).padStart(7)} sure: moves in ${pct(moved / HISTORIES).padStart(7)}${w.best === 'other' ? ' (80 % needed)' : ' (at most 5 %)'}`)
}
console.log(bads.length ? `\n${bads.length} missed:\n${bads.join('\n')}` : '\nAll bars held.')
process.exitCode = bads.length ? 1 : 0
