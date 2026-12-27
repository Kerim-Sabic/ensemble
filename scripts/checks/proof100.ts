// What the real test of the self-repair showed (10.0): files changed by commands are seen, a round is begun only where
// there is something to put right, its end is said as it was, and work that goes to somebody else is one calm line.
// Real git in throwaway folders; scripted programs and invented names only.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { atStart, differs, parted, printOf, projectOf } from '../../src/main/disk'
import { Hub } from '../../src/main/hub'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import { Tracer } from '../../src/main/trace'
import { build } from '../../src/renderer/src/components/chat/blocks'
import { handLine, handText, passedWords, type HandOver } from '../../src/shared/handover'
import { endWords, lookOver, tallyOf, workingLine, type Trouble } from '../../src/shared/repair'
import { checkOf, evidenceOf, oneLine, repeats, runsAfterCheck, writesAfterCheck, changesBeforeCheck, type TraceRecord } from '../../src/shared/trace'
import { moveFor } from '../../src/shared/work'
import type { Account, Chat, Item, Repair } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

export default async function proof100(c: Ctx): Promise<void> {
  commands(c)
  rounds(c)
  hand(c)
  const made: string[] = []
  const temp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ens-proof-${name}-`)))
    made.push(dir)
    return dir
  }
  try {
    await disk(c, temp)
    await pressed(c)
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

// ───────────── how a command is read ─────────────

function commands({ same }: Ctx): void {
  same('proof100: a script of several lines is several commands', oneLine("cd app\nnpm test\n"), 'cd app; npm test; ')
  same('proof100: what a here-document holds is no command', oneLine("cat > a.js <<'E'\nnpm test\nE\nnode a.js"), 'cat > a.js <<E; node a.js')
  same('proof100: an open block and an open quote go on in the next line', [oneLine('if true; then\n npm test\nfi'), oneLine('echo "a\nb"')], ['if true; then  npm test; fi', 'echo "a b"'])
  same('proof100: a check whose output is kept in a variable is a check', checkOf('out=$(npm test 2>&1); echo "$out" | tail -5')?.what, 'Tests')
  const loop = 'for i in $(seq 30); do npm test >/dev/null 2>&1 || n=$((n+1)); done; echo "failed $n"'
  same('proof100: run many times over is a count and no verdict', [checkOf(loop), repeats(loop)], [null, true])
  same('proof100: what ran once beside the loop still is one', [checkOf(`npm test 2>&1; ${loop}`)?.what, checkOf(`${loop}; npx tsc --noEmit`)?.what, repeats('npm test')], ['Tests', 'Type check', false])
  same('proof100: files written behind the check were not in it', ['npm test && sed -i s/1/2/ a.js', 'sed -i s/1/2/ a.js && npm test', 'npm test; sed -i s/1/2/ a.js; npm test', 'npm test > /tmp/t.txt 2>&1; tail /tmp/t.txt'].map(writesAfterCheck), [true, false, false, false])
  same('proof100: a program behind the check may have changed files', ['npm test && npm run stamp', 'sed -i s/1/2/ a.js; npm test; node tools/stamp.js', 'npm test; node -e "console.log(1)"', 'npm test | tail -5', 'npm run stamp && npm test'].map(runsAfterCheck), [{ ahead: false }, { ahead: true }, null, null, null])
  const times: Record<string, number> = { a: 1000, b: 1010, c: 1900 }
  same('proof100: the pause the check made tells which', [parted(['c', 'a', 'b'], (f) => times[f]), parted(['a', 'b'], (f) => times[f])], [{ ahead: ['a', 'b'], behind: ['c'] }, null])
  same('proof100: what was written in one go was there before the check when the time after it is the longer one', [atStart(['a', 'b'], (f) => times[f], 700, 4000), atStart(['a', 'b'], (f) => times[f], 100, 1300), atStart(['a', 'b'], (f) => times[f], 990, 1100)], [true, false, false])
  same('proof100: a command that writes, checks and then tries it on a copy in a temporary folder wrote ahead of its check only', ['sed -i s/1/2/ a.js; npm test; cp n.json "$TEMP/n.json"; node cli.js list', 'npm test; cp n.json b.json'].map((x) => [writesAfterCheck(x), changesBeforeCheck(x)]), [[false, true], [true, false]])
  same('proof100: "3 of 20 failed" is three', tallyOf('3 of 20 tests failed')?.failed, 3)
}

// ───────────── when a round begins ─────────────

let clock = 5000
const cmd = (command: string, output: string, ok: boolean, agent = 'a', ms = 5): TraceRecord => ({ t: 'tool', ts: (clock += 10), agent, id: `p${clock}`, name: 'Bash', input: command, command, ok, ms, tail: ok ? undefined : output, run: { what: 'Tests', passed: ok, summary: output } }) as TraceRecord
const edit = (file: string, agent = 'a'): TraceRecord => ({ t: 'tool', ts: (clock += 10), agent, id: `p${clock}`, name: 'Edit', input: file, ok: true, paths: [file] }) as TraceRecord
const F = 'Tests 1 failed | 6 passed (7)'
const P = 'Tests 7 passed (7)'

function rounds({ check, same }: Ctx): void {
  const look = (recs: TraceRecord[], answer = '', o: { words?: string; pages?: Any[]; pressed?: boolean } = {}): ReturnType<typeof lookOver> => {
    const from = recs[0].ts - 1
    const ev = evidenceOf(recs, from, clock + 1)
    const steps = answer ? [{ id: 's', kind: 'assistant', ts: clock, text: answer } as Item] : []
    return lookOver({ recs, from, to: clock + 1, words: [o.words || 'Add the tip'], runs: ev.runs || [], changed: ev.changed.length > 0, tasks: [], pages: o.pages || [], steps, pressed: o.pressed })
  }
  const brief = (l: ReturnType<typeof lookOver>): string => `own ${l.own.map((t) => (t.claimed ? 'claimed' : t.kind)).join(',') || '-'} before ${l.before.map((t) => (t.turns ? 'turns' : 'old')).join(',') || '-'}`

  // Two edits and the test, asked for in one go: the test's time runs from when it was asked for.
  same('proof100: edits and the check asked for in one message are in that check', brief(look([edit('a.ts'), edit('b.ts'), cmd('npm test', P, true, 'a', 60)])), 'own - before -')
  same('proof100: what somebody else changed while it ran is not', brief(look([edit('a.ts'), edit('b.ts', 'b'), cmd('npm test', P, true, 'a', 60)])), 'own again before -')
  const unclear = (): TraceRecord => ({ ...cmd('npm test 2>&1; t=$(mktemp -d) && cp -r . "$t" && cd "$t" && npm test 2>&1 | grep -c ok', '7', true), run: undefined }) as TraceRecord
  same('proof100: a run that showed nothing clear is repeated once code changed after it, and not otherwise', [brief(look([edit('a.ts'), unclear(), edit('a.ts')])), brief(look([edit('a.ts'), unclear()])), evidenceOf([unclear()], 0, clock + 1).runs?.[0]?.state], ['own again before -', 'own - before -', 'unknown'])
  same('proof100: a failure is its own', brief(look([edit('a.ts'), cmd('npm test', F, false)], 'The tip is in.')), 'own failed before -')

  const says = 'The tip is in.\n\nOne test still fails: "the footer names the shop". It has nothing to do with this change.'
  const older = look([edit('src/a.ts'), cmd('npm test', F, false)], says)
  same('proof100: "it is older" with nothing to show for it is looked into', brief(older), 'own claimed before -')
  same('proof100: and the line says that, not that something is repaired', workingLine(older.own, false), 'One test fails. Checking whether it failed before this work.')
  same('proof100: not where the record has seen it pass', brief(look([cmd('npm test', P, true), edit('src/a.ts'), cmd('npm test', F, false)], says)), 'own failed before -')
  same('proof100: nor about a test this work wrote', brief(look([edit('src/a.ts'), edit('test/tip.test.js'), cmd('npm test', F, false)], 'One test in tip.test.js fails. It has nothing to do with this change.')), 'own failed before -')
  same('proof100: run on the old code and said so, it is named and left', brief(look([edit('src/a.ts'), cmd('npm test', F, false), cmd('d=$(mktemp -d); git archive HEAD | tar -x -C $d; (cd $d && npm test); npm test', F, false)], 'One test fails. It already failed before this work.')), 'own - before old')

  const loop = 'npm test; for i in $(seq 20); do npm test >/dev/null || n=$((n+1)); done; echo $n'
  const turns = 'Renamed.\n\nThe suite does not pass reliably: one test fails at random, 9 of 20 runs.'
  const by = look([cmd('npm test', P, true), edit('src/a.ts'), cmd(loop, F, false)], turns)
  same('proof100: a test that passes and fails by turns is named and starts nothing', [brief(by), endWords({ how: 'before', was: by.before, own: by.before, rounds: 0 }).title], ['own - before turns', 'One test passes and fails by turns'])
  same('proof100: said to be chance and never run twice, it is run again', brief(look([cmd('npm test', P, true), edit('src/a.ts'), cmd('npm test', F, false)], turns)), 'own failed before -')

  const page = (found: Any[]): Any[] => [{ id: 'pg', title: 'Team', found }]
  same('proof100: a photo the person brings later is no repair', brief(look([edit('team.html')], '', { words: 'Put photos/team.jpg on the page. I add the file tomorrow.', pages: page([{ kind: 'missing', file: 'photos/team.jpg' }]) })), 'own - before -')
  same('proof100: a script that is missing is one', brief(look([edit('team.html')], '', { pages: page([{ kind: 'missing', file: 'team.js' }]) })), 'own page before -')

  const T: Trouble = { key: 'Tests|t|', kind: 'failed', what: 'Tests', count: 1 }
  const luck = endWords({ how: 'luck', was: [T], own: [], rounds: 1 })
  check('proof100: green without a change is not called a repair', luck.title === 'The tests passed when run again' && /may fail again/.test(luck.text || ''), JSON.stringify(luck))
  same('proof100: "Fix it" of a failed check begins the rounds, the other moves ask', [moveFor({ kind: 'failed' } as Any, false)?.now, moveFor({ kind: 'failed' } as Any, true)?.now, moveFor({ kind: 'untested' } as Any, false)?.now], [true, undefined, undefined])
}

// ───────────── what commands did to the files ─────────────

async function disk({ check, same }: Ctx, temp: (name: string) => string): Promise<void> {
  const dir = temp('git')
  const git = (...a: string[]): void => void execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'core.autocrlf=false', ...a], { cwd: dir, stdio: 'ignore' })
  const put = (rel: string, body: string): void => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body) }
  put('src/a.js', 'one\n')
  put('src/b.js', 'one\n')
  put('README.md', 'one\n')
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'start')
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim()
  const now = async (): Promise<NonNullable<Awaited<ReturnType<typeof printOf>>>> => (await printOf(dir, head))!
  const p0 = await now()
  put('src/a.js', 'two\n')
  put('src/new.js', 'two\n')
  put('README.md', 'two\n')
  const p1 = await now()
  same('proof100: code changed by a command is seen, words are not code', differs(p0, p1, 0).sort(), ['src/a.js', 'src/new.js'])
  git('stash', '-u')
  git('stash', 'pop')
  same('proof100: put aside and brought back is no change', differs(p1, await now(), 0), [])
  git('add', '-A')
  git('commit', '-qm', 'next')
  same('proof100: nor is a commit of it', differs(p1, await now(), 0), [])
  same('proof100: a folder inside belongs to its project, and the whole home folder to none', [projectOf(path.join(dir, 'src')), projectOf(os.homedir()), projectOf(path.parse(dir).root)], [dir, null, null])

  // The record of a reply whose commands change files, as the app writes it.
  const rows: Item[] = []
  let at = Date.now()
  const tr = new Tracer({ dataDir: temp('data'), chat: () => ({ id: 'c1', agents: [], cwd: dir }) as Any, who: (id) => ({ id, name: id }) as Any, items: () => rows, tasks: () => [], folder: () => dir }, 1_000_000)
  const step = async (command: string, output: string, act: () => void): Promise<void> => {
    const it = { id: `k${(at += 1)}`, kind: 'tool', ts: (at = Math.max(at + 1, Date.now())), name: 'Bash', input: { command }, status: 'running' } as Any
    rows.push(it)
    tr.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: { ...it } })
    await tr.flush('c1')
    act()
    Object.assign(it, { status: 'done', durationMs: Math.max(1, Date.now() - it.ts), output })
    tr.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: { ...it } })
    await tr.flush('c1')
  }
  const over = async (): Promise<string> => {
    const from = rows[0].ts - 1
    const it = { id: `e${(at += 1)}`, kind: 'turn', ts: Date.now(), status: 'done', durationMs: 1 } as Any
    rows.push(it)
    tr.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: it })
    await tr.flush('c1')
    const ev = evidenceOf(await tr.read('c1'), from, Date.now() + 1000, (x) => x, undefined, { cwd: dir })
    rows.length = 0
    return `${ev.runs?.map((r) => r.state).join(',') || '-'} ${ev.changed.map((x) => path.basename(x.path)).sort().join(',')}`
  }
  const quoted = JSON.stringify(dir.replace(/\\/g, '/'))
  await step(`cd ${quoted} && sed -i s/two/three/ src/a.js && npm test`, '# pass 3\n# fail 0', () => put('src/a.js', 'three\n'))
  same('proof100: changed ahead of the check in one command: the check holds', await over(), 'passed a.js')
  await step('npm test', '# pass 3\n# fail 0', () => undefined)
  await step('node tools/version.js', 'ok', () => put('src/b.js', 'three\n'))
  same('proof100: changed by a program after the check: it is out of date', await over(), 'stale b.js')
  await step('npm test', '# pass 3\n# fail 0', () => put('src/report.js', 'made by the tests\n'))
  same('proof100: what the check itself leaves behind is its own', await over(), 'passed ')
  await step('npm test && sed -i s/three/four/ src/a.js', '# pass 3\n# fail 0', () => put('src/a.js', 'four\n'))
  same('proof100: changed behind the check in one command: out of date', await over(), 'stale a.js')
  await step('npm test && npm run stamp', '# pass 3\n# fail 0', () => put('src/b.js', 'four\n'))
  same('proof100: changed by a program behind the check in one command: out of date too', await over(), 'stale b.js')

  // A project opened through a link, as many a Mac's is, and an agent that names its files by where they lie.
  const link = path.join(temp('link'), 'project')
  fs.symlinkSync(dir, link, 'junction')
  const tl = new Tracer({ dataDir: temp('data'), chat: () => ({ id: 'c2', agents: [], cwd: link }) as Any, who: (id) => ({ id, name: id }) as Any, items: () => rows, tasks: () => [], folder: () => link }, 1_000_000)
  const beside = path.join(temp('other'), 'note.js')
  for (const [n, file] of [path.join(dir, 'src', 'a.js'), path.join(link, 'src', 'b.js'), 'src/new.js', beside].entries()) {
    const it = { id: `l${n}`, kind: 'tool', ts: Date.now(), name: 'Edit', input: { file_path: file }, status: 'running' } as Any
    tl.hubEvent({ type: 'item', chatId: 'c2', accountId: 'a', item: it })
    tl.hubEvent({ type: 'item', chatId: 'c2', accountId: 'a', item: { ...it, status: 'done', durationMs: 1, output: 'ok' } })
  }
  await tl.flush('c2')
  same('proof100: a file has one name in the record, however the agent names it', (await tl.read('c2')).flatMap((r) => (r.t === 'tool' ? r.paths || [] : [])), [path.join(link, 'src', 'a.js'), path.join(link, 'src', 'b.js'), 'src/new.js', beside])
  const theirs = temp('home')
  const way = path.join(temp('link'), 'home')
  fs.symlinkSync(theirs, way, 'junction')
  same('proof100: the home folder is it through a link too, and a folder in it is not', [projectOf(way, theirs), projectOf(dir, theirs), projectOf(link, theirs)], [null, dir, link])
  check('proof100: a look at a small project takes no time worth naming', Math.max(...tr.disk.took) < 5000, String(Math.max(...tr.disk.took)))
}

// ───────────── "Fix it" ─────────────

type Play = { do?: [string, unknown, string, boolean?][]; say: string }
/** A program that does what the check says and keeps what it was sent. */
class Played implements AgentRuntime {
  static script = new Map<string, (text: string) => Play>()
  static read: string[] = []
  private host: RuntimeHost
  private gone = false
  constructor(private s: AgentSession) { this.host = s.runtimeHost() }
  send(input: TurnInput): void {
    Played.read.push(input.text)
    const plan = Played.script.get(this.s.chat.id)?.(input.text) || { say: 'Done.' }
    this.host.emit({ type: 'session', sessionId: `p-${this.s.key}`, model: 'claude-sonnet-5-6' } as RuntimeEvent)
    setTimeout(() => {
      const say = (ev: RuntimeEvent): void => { if (!this.gone) this.host.emit(ev) }
      for (const [name, args, output, isError] of plan.do || []) {
        const id = `t${Played.read.length}-${Math.round(performance.now() * 1000)}-${name}`
        say({ type: 'tool-start', id, name, input: args } as RuntimeEvent)
        say({ type: 'tool-end', id, output, isError: !!isError } as RuntimeEvent)
      }
      const id = `a${Played.read.length}`
      say({ type: 'text-start', id } as RuntimeEvent)
      say({ type: 'text-end', id, text: plan.say } as RuntimeEvent)
      say({ type: 'turn-end', status: 'done', resultText: plan.say, durationMs: 5 } as RuntimeEvent)
    }, 5)
  }
  async interrupt(): Promise<void> { this.host.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 5 } as RuntimeEvent) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

async function pressed(c: Ctx): Promise<void> {
  const was = process.env.ENSEMBLE_DEMO_SPEED
  process.env.ENSEMBLE_DEMO_SPEED = '40'
  const { hub } = await c.freshHub('proof100')
  try {
    hub.buildRuntime = (s: AgentSession) => new Played(s)
    const h = hub as Any
    const chat = hub.createChat({ cwd: c.work, title: 'Pressed' }) as Chat
    const lead = h.lead(chat) as Account
    const rep = (): Repair | undefined => hub.chats.get(chat.id)?.repair || undefined
    const calm = async (what: string): Promise<void> => {
      let n = 0
      await c.until(what, () => (n = !hub.repairs.busy(chat.id) && !h.sessionsOf(chat.id).some((x: AgentSession) => x.busy || x.state.queued) ? n + 1 : 0) > 3, 15_000)
    }
    Played.script.set(chat.id, (t) => (t.includes('<repair') ? { do: [['Edit', { file_path: 'src/x.ts', old_string: 'a', new_string: 'b' }, 'ok'], ['Bash', { command: 'npm test' }, P]], say: 'They pass.\nRepair: done' } : { do: [['Bash', { command: 'npm test' }, F, true]], say: 'One test fails.' }))
    hub.send({ chatId: chat.id, to: lead.id, text: 'Run the tests and tell me how they stand.' })
    await c.until('the answer', () => Played.read.length === 1 && !h.session(chat, lead).busy, 10_000)
    await calm('the answer to be looked at')
    c.same('proof100: only asked how it stands: nothing is begun', [rep(), Played.read.length], [undefined, 1])
    c.same('proof100: "Fix it" pressed begins the same rounds, also when nothing was changed', await hub.repairs.now(chat.id), '')
    await calm('the repair that was asked for')
    c.same('proof100: and it ends as one', [rep()?.how, rep()?.round, Played.read.filter((t) => t.includes('<repair round=')).length], ['repaired', 1, 1])
    c.check('proof100: pressed again with nothing left, it says so', /Nothing the app has seen fails now/.test(await hub.repairs.now(chat.id)))

    // Changed after the last run, and the answer says that it is broken: sent back, changed, checked.
    Played.script.set(chat.id, (t) => (t.includes('<repair') ? { do: [['Edit', { file_path: 'src/x.ts', old_string: 'c', new_string: 'd' }, 'ok'], ['Bash', { command: 'npm test' }, P]], say: 'It loads again.\nRepair: done' } : { do: [['Edit', { file_path: 'src/x.ts', old_string: 'b', new_string: 'c' }, 'ok'], ['Bash', { command: 'npm test' }, P], ['Edit', { file_path: 'src/x.ts', old_string: 'c', new_string: 'cc' }, 'ok']], say: 'The last step broke it. I have not fixed that.' }))
    const sent = Played.read.length
    hub.send({ chatId: chat.id, to: lead.id, text: 'Add the version to the footer.' })
    await c.until('the second answer', () => Played.read.length > sent, 10_000)
    await calm('what the last step left to be put right')
    c.same('proof100: left broken by its last step, it is put right and said as it was', [rep()?.how, rep()?.round, rep()?.title], ['changed', 1, 'Changed once more and checked: the tests'])

    // A new lead: one line, with what went along.
    const next = (hub.accounts.accounts as Account[]).find((a) => a.id !== lead.id && a.enabled && hub.accounts.isReady(a.id))!
    await hub.setChatLead(chat.id, next.id)
    const lines = h.sessionsOf(chat.id).flatMap((s: AgentSession) => s.items).filter((i: Item) => i.kind === 'notice' && i.handover) as Extract<Item, { kind: 'notice' }>[]
    c.same('proof100: a lead chosen by the person is one line too', lines.map((l) => [l.handover!.why, l.handover!.of, l.text.startsWith(`${next.name} took over as lead from ${lead.name}.`)]), [['chosen', 'lead', true]])
  } finally {
    await hub.dispose()
    if (was === undefined) delete process.env.ENSEMBLE_DEMO_SPEED
    else process.env.ENSEMBLE_DEMO_SPEED = was
  }
}

// ───────────── a hand-over ─────────────

function hand({ check, same }: Ctx): void {
  const at = (): string => '14:30'
  const h = (o: Partial<HandOver>): HandOver => ({ from: 'a', to: 'b', why: 'out', until: 1, of: 'lead', ...o })
  same('proof100: who has it and until when, in one line', [
    handLine(h({}), 'Ada', 'Main', at),
    handLine(h({ why: 'low', until: null }), 'Ada', 'Main', at),
    handLine(h({ why: 'refused', until: null }), 'Ada', 'Main', at),
    handLine(h({ why: 'chosen', until: null }), 'Ada', 'Main', at),
    handLine(h({ of: 'task', names: ['Write the header'] }), 'Ada', 'Main', at),
    handLine(h({ of: 'agent', names: ['Critic', 'Scout', 'Reader'] }), 'Ada', 'Main', at),
  ], [
    'Ada took over as lead from Main, which is out of allowance until 14:30',
    'Ada took over as lead from Main, which has little allowance left',
    'Ada took over as lead from Main, which did not take it on',
    'Ada took over as lead from Main',
    'Ada took over “Write the header” from Main, which is out of allowance until 14:30',
    'Critic and 2 more moved from Main’s account to Ada’s: Main is out of allowance until 14:30',
  ])
  const passed: HandOver['passed'] = [{ what: 'message', text: 'And the tests?' }, { what: 'message', text: 'And the footer?' }, { what: 'task', text: 'Header' }, { what: 'goal', text: 'Ship it' }, { what: 'past', text: 'What was said so far' }]
  same('proof100: what went along, in a few words', [passedWords(passed), passedWords([]), passedWords([{ what: 'past', text: 'x' }])], ['2 messages, 1 open task and the goal', '', ''])
  same('proof100: a phone and a copy get all of it in one text', handText(h({ passed }), 'Ada', 'Main', at), 'Ada took over as lead from Main, which is out of allowance until 14:30. Passed on: 2 messages, 1 open task and the goal.')
  const rows = [{ id: '1', kind: 'notice', ts: 1, level: 'info', text: 'x', handover: h({}) }, { id: '2', kind: 'auto', ts: 2, of: 'goal', event: 'resumed', title: 'Goal carries on with Ada as lead', handed: true }, { id: '3', kind: 'assistant', ts: 3, text: 'On it.' }] as Any as Item[]
  check('proof100: in the chat it is one row, not two', build(rows).blocks.filter((b) => b.type === 'item' && (b.item.kind === 'notice' || b.item.kind === 'auto')).length === 1)
}
