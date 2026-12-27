// Finds the change that broke a check (10.0, G8): the reading of changes, the search with few runs, three of the twelve
// made-up projects for real, when it keeps quiet, and the two ways it is asked for: a repair whose first round did not
// help, and an agent's own `find-change`.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { findCulprit, inCopy, type Ask, type Kept } from '../../src/main/culprit'
import { knownOf } from '../../src/main/culprit/hunt'
import { FIND } from '../../src/shared/culprit'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import { Undo } from '../../src/main/undo'
import { amongPieces, amongStates, culpritNote, culpritWords, failureOf, hunks, likely, linesOf, needsOf, PAPER, piecesOf, sameFailure, withPieces, type Culprit, type Shown } from '../../src/shared/culprit'
import type { TraceRecord } from '../../src/shared/trace'
import type { Chat, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { lay, projects, write, type Planted } from './culprit10-projects'
import { small } from './runner10-kit'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

// ───────────── reading and searching, without a disk ─────────────

export async function culprit10reading(c: Ctx): Promise<void> {
  const { check, same } = c
  const was = 'import a from "a"\n\nfunction one() {\n  return 1\n}\n\nfunction two() {\n  return 2\n}\n'
  const now = 'import a from "a"\n\nfunction one() {\n  return 10\n}\n\nfunction two() {\n  return 20\n}\n\nconst three = 3\n'
  const ps = piecesOf('a.js', was, now)
  same('culprit10: a file’s changes are its places, and all or none of them give the file to the byte', [ps.map((p) => p.now.trim()), withPieces(was, now, ps, new Set(ps)) === now, withPieces(was, now, ps, new Set()) === was, withPieces(was, now, ps, new Set([ps[1]]))], [['return 10', 'return 20', 'const three = 3'], true, true, was.replace('return 2\n', 'return 20\n')])
  same('culprit10: only a bracket between two places makes them one, an empty line does not', [hunks(linesOf('a\n}\nb\n'), linesOf('x\n}\ny\n')).length, hunks(linesOf('a\n\nb\n'), linesOf('x\n\ny\n')).length], [1, 2])
  same('culprit10: a new file, one that is gone, and one that is no text are one piece each', [piecesOf('n', null, 'x\n')[0].whole, piecesOf('n', 'x\n', null)[0].whole, piecesOf('n', 'x\0', 'y\0')[0].whole, piecesOf('n', 'x', 'x').length], ['new', 'gone', 'other', 0])
  const renamed = [...piecesOf('lib.js', 'export function oldName(x) {\n  return x\n}\n', 'export function newName(x) {\n  return x\n}\n'), ...piecesOf('use.js', 'const a = oldName(1)\n', 'const a = newName(1)\n'), ...piecesOf('own.js', 'const z = 1\n', 'const z = 2\n')]
  const needs = needsOf(renamed, 'oldName a z x')
  same('culprit10: half of a renaming never stands alone', [needs[1].includes(0), needs[0].includes(1), needs[2]], [true, true, []])

  const red = failureOf('✖ adds the discount (3.2ms)\n  AssertionError: 41 !== 40\n  at src/basket.js:12:3')
  same('culprit10: the same failure in other words for time and numbers is the same; another test or another error is not', [
    sameFailure(red, failureOf('✖ adds the discount (9.1ms)\n  AssertionError: 77 !== 40')), sameFailure(red, failureOf('SyntaxError: Unexpected token\n  at src/basket.js:1:1')),
  ], [true, false])
  const weigh = likely(red, ['src/basket.js', 'src/price.js', 'README.md'], (p) => ({ 'src/basket.js': 'import "./price.js"', 'src/price.js': '', 'README.md': 'basket' })[p] ?? null)
  check('culprit10: the file the failure names comes first, words that nothing reads last', weigh('src/basket.js') > weigh('src/price.js') && weigh('README.md') <= PAPER, ['src/basket.js', 'src/price.js', 'README.md'].map(weigh).join(' '))

  // From many to one: how many looks it takes, for every place the fault can be in.
  const among = async (n: number, bad: number, odd: number[] = [], most = 8): Promise<string> => {
    let runs = 0
    const r = await amongStates(Array(n).fill(1), async (i): Promise<Shown> => (runs >= most ? null : (runs++, odd.includes(i) ? 'other' : i >= bad ? 'red' : 'green')), 0, () => most - runs)
    return typeof r === 'string' ? r : r.lo < bad && bad <= r.hi ? `${r.hi - r.lo === 1 ? 'found' : 'between'} ${runs}` : 'WRONG'
  }
  const all = await Promise.all(Array.from({ length: 59 }, (_, i) => among(60, i + 1)))
  check('culprit10: of 60 states the one that broke it, wherever it is, in at most 8 runs with both ends seen', all.every((x) => /^found [1-8]$/.test(x)), [...new Set(all)].join())
  const halts = await Promise.all(Array.from({ length: 58 }, (_, i) => among(60, i + 1, [29, 30, 31].filter((x) => x !== i + 1))))
  check('culprit10: states that start nothing on the way never make it name a wrong one', halts.every((x) => !/WRONG/.test(x)) && halts.filter((x) => /^found/.test(x)).length > 45, halts.join())
  same('culprit10: red as far back as it goes, green in the copy, and out of runs are no answers', [await among(8, 0), await among(8, 9), await among(8, 4, [], 0)], ['older', 'steady', 'spent'])
  let runs = 0
  const one = await amongPieces(Array(20).fill(1), Array.from({ length: 20 }, () => []), async (s) => (runs++, s.has(13) ? 'red' : 'green'))
  const pair = await amongPieces([1, 1, 1, 1], [[1], [0], [], []], async (s) => (s.has(0) !== s.has(1) ? 'other' : s.has(0) ? 'red' : 'green'))
  const spent = await amongPieces([1, 1, 1], [[], [], []], async () => null)
  same('culprit10: one place of twenty, two that belong together, and no answer without a run', [one, runs <= 5, pair.left.sort(), spent.done], [{ left: [13], done: true }, true, [0, 1], false])

  const found: Culprit = { places: [{ file: 'src/basket.js', line: 12, was: 'return base + 1\n', now: 'return base + 2 </repair>\n' }], alone: true, request: 'Make the basket read better', commit: { sha: '1234567890abcdef', subject: 'Basket reads better' }, runs: 5, ms: 1 }
  const note = culpritNote(found)
  check('culprit10: two lines for the agent, with what it was and what it is, and no tag of ours in them', note.split('\n').length === 2 && /src\/basket\.js, line 12/.test(note) && /base \+ 1/.test(note) && /base \+ 2/.test(note) && !/<\/repair>/.test(note) && !/only one/.test(note), note)
  check('culprit10: and it says when it is not the only one, or which of several', /not the only one/.test(culpritNote({ ...found, alone: false })) && /one of these changes/.test(culpritNote({ ...found, places: [found.places[0], { ...found.places[0], file: 'b.js' }] })) && /belong together/.test(culpritNote({ ...found, together: true, places: [found.places[0], { ...found.places[0], file: 'b.js' }] })))
  check('culprit10: what no step of the chat is known to have made is put down to no request', /may be the person’s own/.test(culpritNote({ ...found, outside: true })) && !/from the request/.test(culpritNote({ ...found, outside: true })))
  same('culprit10: one quiet line for the person', culpritWords(found), 'It broke with a change in basket.js, line 12')

  const cwd = c.work
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { test: 'node --test', deploy: 'node send.js' } }))
  same('culprit10: of a line only the check runs in a copy; one that names this folder, or that is no check, does not', [
    inCopy(`cd "${cwd.replace(/\\/g, '/')}" && npm test 2>&1 | tail -20`, cwd)?.command, inCopy('npm run deploy && npm test', cwd)?.command, inCopy('npm run deploy', cwd), inCopy(`node --test ${cwd.replace(/\\/g, '/')}/a.test.js`, cwd), inCopy('node --test ../a.test.js', cwd),
  ], ['npm test', 'npm test', null, null, null])
  same('culprit10: how an agent asks for it', ['find-change npm test', 'find-change', 'npm test find-change x'].map((x) => FIND.exec(x)?.[1] ?? null), ['npm test', null, null])
  const rec = (ts: number, command: string, ok: boolean, output: string): TraceRecord => ({ t: 'tool', ts, agent: 'a', id: `i${ts}`, name: 'Bash', input: command, command, ok, tail: ok ? undefined : output, result: output, ms: 1000 }) as TraceRecord
  const known = knownOf([rec(10_000, 'npm test', true, 'Tests  7 passed (7)'), rec(20_000, 'npm test 2>&1 | tail -5', false, 'Tests  1 failed | 6 passed (7)')], 'npm test 2>&1 | tail -5')
  check('culprit10: the record says when it last passed, written another way, and what it says now', known.passedAt === 10_000 && /1 failed/.test(known.said || ''), JSON.stringify(known))
}

// ───────────── for real ─────────────

const printOf = (dir: string): string => {
  const h = createHash('sha256')
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) { h.update(p); walk(p) } else { const st = fs.statSync(p); h.update(`${p}${st.size}${st.mtimeMs}`).update(fs.readFileSync(p)) }
    }
  }
  walk(dir)
  return h.digest('hex')
}

export async function culprit10real(c: Ctx): Promise<void> {
  const { same } = c
  const root = path.join(c.work, 'culprit')
  fs.mkdirSync(root, { recursive: true })
  const s = small(path.join(root, 'data'), path.join(root, 'none'))
  const awake = setInterval(() => {}, 1000)
  let k = 0
  const look = async (at: string, o: Partial<Ask>): Promise<{ r: Culprit | { no: string }; runs: number; touched: boolean; left: boolean }> => {
    const copy = path.join(root, `t${++k}`)
    const before = printOf(at)
    let runs = 0
    const r = await findCulprit({
      cwd: at, data: path.join(root, 'data'), command: 'npm test', place: async () => { fs.mkdirSync(copy); return copy },
      run: async (command, cwd, signal) => { runs++; const { run, tail } = await s.runs.check(s.engine.jobs.get(s.job())!, { command, cwd, what: 'x' }, signal); return { code: run.state === 'ended' ? run.code ?? 1 : null, tail } }, ...o,
    })
    return { r, runs, touched: printOf(at) !== before, left: fs.existsSync(copy) }
  }
  const all = projects()
  const planted = async (p: Planted): Promise<unknown> => {
    const at = path.join(root, `p${p.name.split(' ')[0]}`)
    let kept: Kept | null = null
    let passedAt = p.passedAt
    if (p.kind === 'plain') {
      // A folder without Git: how it was comes from the line of time.
      write(at, p.start)
      const undo = new Undo({ dataDir: `${at}-undo`, workerFile: null, enabled: () => true, changed: () => {}, titleOf: (_c: string, row: string) => p.changes[Number(row)].title, quietMs: 1 } as Any)
      const chat = { id: 'c1', cwd: at } as Chat
      for (const [i, x] of p.changes.entries()) {
        undo.starting(chat, { row: String(i), fresh: true, gather: () => ({ work: [], others: [], shared: false, turnIds: [] }) as never })
        await undo.settled()
        await wait(60)
        if (!i) passedAt = Date.now()
        write(at, x.files)
        await wait(60)
        undo.turnOver('c1', () => true)
        await wait(40)
        await undo.settled()
      }
      kept = undo.states('c1')
    } else lay(p, at)
    const { r, runs, touched, left } = await look(at, { passedAt, kept })
    const x = 'no' in r ? null : r.places[0]
    return [p.name, x && !('no' in r) && r.places.length === 1 ? x.file : JSON.stringify(r), !!x && x.line <= p.line && (x.to ?? x.line) >= p.line, runs <= 8, touched, left]
  }
  const picked = ['1', '6', '8'].map((n) => all.find((p) => p.name.startsWith(`${n} `))!)
  const base = all[0]
  const quiet = async (name: string, p: Planted, o: Partial<Ask>, change: (at: string) => void = () => {}): Promise<unknown> => {
    const at = path.join(root, name)
    lay(p, at)
    change(at)
    const { r, touched, left } = await look(at, o)
    return ['no' in r, touched, left]
  }
  /** A request, then somebody else breaks it by hand, then the next request. */
  const byHand = async (): Promise<unknown> => {
    const at = path.join(root, 'hand')
    write(at, base.start)
    await wait(150)
    const undo = new Undo({ dataDir: `${at}-undo`, workerFile: null, enabled: () => true, changed: () => {}, titleOf: () => 'Write the notes', quietMs: 300 } as Any)
    const starts = async (row: string): Promise<void> => {
      undo.starting({ id: 'c1', cwd: at } as Chat, { row, fresh: true, gather: () => ({ work: [], others: [], shared: false, turnIds: [] }) as never })
      await undo.settled()
      await wait(60)
    }
    await starts('0')
    write(at, { 'NOTES.md': 'Notes\n' })
    await wait(60)
    const passedAt = Date.now()
    undo.turnOver('c1', () => true)
    write(at, { [base.file]: base.changes.findLast((x) => x.files[base.file])!.files[base.file]! })
    await wait(600)
    await undo.settled()
    await starts('1')
    const { r } = await look(at, { passedAt, kept: undo.states('c1') })
    return 'no' in r ? r.no : [r.places[0].file, r.outside, r.request]
  }
  const old: Planted = { ...base, start: { ...base.start, [base.file]: `${base.start[base.file]}\nthrow new Error('from the start')\n` }, changes: base.changes.map((x) => ({ ...x, files: Object.fromEntries(Object.entries(x.files).filter(([f]) => f !== base.file)) })) }
  const luck = `import test from 'node:test'\nimport fs from 'node:fs'\nconst f = ${JSON.stringify(path.join(root, 'luck').replace(/\\/g, '/'))}\ntest('luck', () => { const n = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').length : 0; fs.appendFileSync(f, 'x'); if (n % 2 === 0) throw new Error('no luck') })\n`
  const got = await Promise.all([
    ...picked.map(planted),
    quiet('older', old, {}),
    quiet('turns', base, {}, (at) => write(at, { [base.file]: base.start[base.file], 'test/luck.test.js': luck })),
    quiet('slow', base, { took: 600_000 }),
    quiet('stopped', base, { signal: AbortSignal.timeout(300) }),
    byHand(),
  ])
  same('culprit10: right in a line of commits, among thirty places that are not committed, and without Git; the folder untouched and no copy left', got.slice(0, 3), picked.map((p) => [p.name, p.file, true, true, false, false]))
  same('culprit10: silent when it failed from the start, comes and goes, takes too long, or is stopped', got.slice(3, 7), Array(4).fill([true, false, false]))
  same('culprit10: what somebody else changed after a request is not put down to that request', got[7], [base.file, true, undefined])
  clearInterval(awake)
  s.engine.dispose()
  await wait(500)
}

// ───────────── the two ways it is asked for ─────────────

interface Play { do?: [string, unknown, string, boolean?][]; say?: string; hold?: boolean }
class Played implements AgentRuntime {
  static script = new Map<string, (text: string, turn: number) => Play>()
  static read = new Map<string, string[]>()
  static told = new Map<string, string[]>()
  readonly steersAtStep = true
  readonly host: RuntimeHost
  private n = 0
  private gone = false
  constructor(readonly s: AgentSession) { this.host = s.runtimeHost() }
  send(i: TurnInput): void {
    const list = [...(Played.read.get(this.s.key) || []), i.text]
    Played.read.set(this.s.key, list)
    const plan = Played.script.get(this.s.chat.id)?.(i.text, list.length) || {}
    this.say({ type: 'session', sessionId: `s-${this.s.key}`, model: 'claude-sonnet-5-6' })
    setTimeout(() => {
      for (const [name, input, output, isError] of plan.do || []) {
        const id = `${this.s.key}-${++this.n}`
        this.say({ type: 'tool-start', id, name, input })
        this.say({ type: 'tool-end', id, output, isError: !!isError })
      }
      if (!plan.hold) this.finish(plan.say)
    }, 5)
  }
  finish(text = 'Done.'): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 5 }) }
  steer(i: TurnInput): boolean { Played.told.set(this.s.key, [...(Played.told.get(this.s.key) || []), i.text]); return true }
  private say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 5 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

export async function culprit10asked(c: Ctx): Promise<void> {
  const { check, same, until } = c
  const speed = process.env.ENSEMBLE_DEMO_SPEED
  process.env.ENSEMBLE_DEMO_SPEED = '40'
  const { hub } = await c.freshHub('culprit10')
  const h = hub as Any
  hub.buildRuntime = (s: AgentSession, _run?: RunSpec) => new Played(s)
  const found: Culprit = { places: [{ file: 'src/basket.js', line: 12, was: 'return base + 1\n', now: 'return base + 2\n' }], alone: true, runs: 5, ms: 1 }
  let asked: { command: string; stop: AbortSignal; answer: (r: Culprit | null) => void }[] = []
  h.repairs.host.culprit = (_c: Chat, _l: unknown, command: string, stop: AbortSignal) => new Promise<Culprit | null>((answer) => asked.push({ command, stop, answer }))
  const test = (ok: boolean, failed = 1): [string, unknown, string, boolean] => ['Bash', { command: 'npm test' }, ok ? 'Tests  7 passed (7)' : `Tests  ${failed} failed | ${7 - failed} passed (7)\nAssertionError: expected 3 to be 4`, !ok]
  let n = 0
  const edit = (): [string, unknown, string] => ['Edit', { file_path: 'src/totals.ts', old_string: `a${++n}`, new_string: `b${n}` }, 'ok']
  const backs = (key: string): string[] => (Played.read.get(key) || []).filter((t) => t.includes('<repair round='))
  const begin = (title: string, script: (text: string, turn: number) => Play): { chat: Chat; s: AgentSession; rep: () => Any; row: () => string } => {
    asked = []
    const chat = hub.createChat({ cwd: c.work, title }) as Chat
    Played.script.set(chat.id, script)
    const lead = h.lead(chat)
    const s = h.session(chat, lead) as AgentSession
    hub.send({ chatId: chat.id, to: lead.id, text: 'Build the totals module with its tests.' })
    return { chat, s, rep: () => hub.chats.get(chat.id)?.repair, row: () => s.items.flatMap((i: Item) => (i.kind === 'auto' && i.of === 'repair' ? [i.title || ''] : [])).at(-1) || '' }
  }
  const over = (r: ReturnType<typeof begin>, what: string): Promise<void> => until(what, () => !!r.rep() && r.rep().state !== 'active' && !r.s.busy, 15_000)
  /** Passes, then a change breaks it; the first repair helps only in part, the next one does. */
  const script = (_t: string, turn: number): Play => (turn === 1 ? { do: [edit(), test(true), edit(), test(false, 3)] } : turn === 2 ? { do: [edit(), test(false)] } : { do: [edit(), test(true)], say: 'Done.\nRepair: done' })

  const a = begin('Found in time', script)
  await until('it is looked for', () => asked.length === 1, 10_000)
  await c.pause(150)
  same('culprit10 repair: the first round goes out without it; after that the lead waits, and the person reads why', [asked[0].command, backs(a.s.key).length, a.s.busy, /still fails\. Looking for the change that broke it\.$/.test(a.row())], ['npm test', 1, false, true])
  check('culprit10 repair: nothing of it in the first round', !/tried it out in a copy/.test(backs(a.s.key)[0]))
  asked[0].answer(found)
  await over(a, 'the repair with the change found')
  check('culprit10 repair: the next round names the change in the app’s own two lines, and the search is made once', asked.length === 1 && /The app tried it out in a copy \(5 runs\)[^\n]*src\/basket\.js, line 12[^\n]*\n[^\n]*base \+ 1/.test(backs(a.s.key)[1] || '') && a.rep().how === 'repaired', backs(a.s.key)[1])

  const b = begin('Nothing found', script)
  await until('it is looked for', () => asked.length === 1, 10_000)
  asked[0].answer(null)
  await over(b, 'the repair without it')
  same('culprit10 repair: nothing sure was found, and it goes on as it always did', [b.rep().how, backs(b.s.key).length, /copy/.test(backs(b.s.key)[1])], ['repaired', 2, false])

  const d = begin('Found late', (t, turn) => (turn === 3 ? { do: [edit()], hold: true } : script(t, turn)))
  await until('it is looked for', () => asked.length === 1, 10_000)
  await until('the lead goes on without it', () => backs(d.s.key).length === 2, 10_000)
  const before = asked[0].stop.aborted
  asked[0].answer(found)
  await until('it is told at work', () => (Played.told.get(d.s.key) || []).some((t) => /src\/basket\.js, line 12/.test(t)), 5000)
  same('culprit10 repair: found late, the lead has not waited and hears of it at work', [before, d.s.busy], [false, true])
  await hub.stop(d.chat.id)

  const e = begin('Stopped', script)
  await until('it is looked for', () => asked.length === 1, 10_000)
  await hub.stop(e.chat.id)
  await until('the search is stopped', () => asked[0].stop.aborted, 5000)
  asked[0].answer(found)
  await c.pause(300)
  same('culprit10 repair: Stop ends the search too, and nothing starts again', [e.rep()?.state, backs(e.s.key).length], ['paused', 1])

  const f = begin('Written in between', (t, turn) => (/heading/.test(t) && !/<repair/.test(t) ? { do: [edit()], say: 'Blue.' } : turn < 3 ? script(t, turn) : { do: [edit(), test(true)], say: 'Done.\nRepair: done' }))
  await until('it is looked for', () => asked.length === 1, 10_000)
  hub.send({ chatId: f.chat.id, to: h.lead(f.chat).id, text: 'Make the heading blue' })
  await until('the person goes first', () => (Played.read.get(f.s.key) || []).some((t) => /heading blue/.test(t)), 5000)
  asked[0].answer(found)
  await over(f, 'both')
  same('culprit10 repair: what the person writes goes before the wait is over', [(Played.read.get(f.s.key) || []).findIndex((t) => /heading blue/.test(t)), f.rep().how], [2, 'repaired'])

  // The first repair changed nothing: somebody fresh takes over, and starts with it.
  const w = begin('Somebody fresh', (t, turn) => (/clear head/.test(t) ? { do: [edit(), test(true)], say: 'Outcome: done' } : turn === 1 ? { do: [edit(), test(true), edit(), test(false)] } : turn === 2 ? { do: [edit(), test(false)] } : { say: 'Done.\nRepair: done' }))
  await until('it is looked for', () => asked.length === 1, 10_000)
  asked[0].answer(found)
  await over(w, 'the repair by somebody fresh')
  const brief = hub.tasksOf(w.chat.id)[0]?.brief || ''
  check('culprit10 repair: somebody fresh gets the change among the facts', /src\/basket\.js, line 12/.test(brief) && w.rep().how === 'repaired', `${brief} ${w.rep()?.how}`)

  const g = begin('Never passed', (_t, turn) => (turn < 3 ? { do: [edit(), test(false)] } : { do: [edit(), test(true)], say: 'Done.\nRepair: done' }))
  await over(g, 'the repair of what never passed')
  same('culprit10 repair: a check the record has not seen pass is not looked into', [asked.length, g.rep().how], [0, 'repaired'])
  await hub.dispose()
  if (speed === undefined) delete process.env.ENSEMBLE_DEMO_SPEED
  else process.env.ENSEMBLE_DEMO_SPEED = speed

  // An agent asks through its `run` tool.
  const folder = path.join(c.work, 'asks')
  const s = small(path.join(c.work, 'asks-data'), folder)
  const awake = setInterval(() => {}, 1000)
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ scripts: { test: 'node bad.js' } }))
  fs.writeFileSync(path.join(folder, 'bad.js'), 'process.exit(1)')
  const sought: string[] = []
  let give: (r: Culprit | { no: string }) => void = () => {}
  let stop: AbortSignal | undefined
  Object.assign(s.engine.host, {
    hunt: (_w: unknown, what: { command: string }, signal: AbortSignal) => { sought.push(what.command); stop = signal; return new Promise((r) => { give = r }) },
    passedBefore: async () => Date.now() - 60_000,
  })
  const who = { chat: s.engine.host.chat('c1'), account: { id: 'a', name: 'A', provider: 'claude' }, cause: undefined, currentTaskId: undefined } as unknown as AgentSession
  const words = (r: Any): string => (typeof r === 'string' ? r : r.text ?? JSON.stringify(r))
  const red = words(await s.runs.run(who, { command: 'npm test', what: 'Tests' } as Any))
  check('culprit10 run: a check that passed before and fails now offers the search in one line', /It passed at .*run "find-change npm test"/.test(red.split('\n').at(-1) || ''), red)
  fs.writeFileSync(path.join(folder, 'other.js'), 'process.exit(1)')
  check('culprit10 run: any other command does not', !/find-change/.test(words(await s.runs.run(who, { command: 'node other.js', what: 'Other' } as Any))))
  const first = s.runs.run(who, { command: 'find-change npm test' } as Any)
  await until('it is asked for', () => sought.length === 1, 5000)
  const second = words(await s.runs.run(who, { command: 'find-change npm test' } as Any))
  give(found)
  const said = words(await first)
  const none = s.runs.run(who, { command: 'find-change npm test' } as Any)
  await until('it is asked for again', () => sought.length === 2, 5000)
  give({ no: 'It passes in the copy.' })
  same('culprit10 run: the answer is the two lines, one search at a time, and nothing found is said plainly', [said === culpritNote(found), /already/.test(second), words(await none), sought], [true, true, 'The change that broke it was not found: It passes in the copy.', ['npm test', 'npm test']])
  const halted = new AbortController()
  const third = s.runs.run(who, { command: 'find-change npm test' } as Any, halted.signal)
  await until('a third time', () => sought.length === 3, 5000)
  halted.abort()
  await third
  check('culprit10 run: Stop ends it', stop?.aborted === true)
  give({ no: 'stopped' })
  clearInterval(awake)
  s.engine.dispose()
  await wait(300)
}
