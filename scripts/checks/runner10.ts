// The engine room (10.0): commands that belong to the app. Real commands in throwaway folders: they outlive the app,
// end with Stop, and their record says what is certain. Agents are scripted.
import { createHash } from 'node:crypto'
import { pace } from '../../src/main/engine/resume'
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { claim, findShell, launch, lifeOf, prepare, startedBy } from '../../src/main/engine/keeper'
import { KEEPER } from '../../src/main/engine/keeper-script'
import { limitsFor, Room } from '../../src/main/engine/room'
import type { Runs } from '../../src/main/engine/runs'
import { mayUseShell, shellRules } from '../../src/main/engine/shell-rights'
import type { AgentRuntime, RuntimeEvent, RuntimeHost, TeamTool, ToolOutput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { Run } from '../../src/shared/job'
import { lastLines, lineUp, sizeOf, UP_EVERY_MS } from '../../src/shared/runs'
import type { Account, Chat, HubEvent, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { endTree } from './end-tree'
import { folderOf, put, small, type Small } from './runner10-kit'

// A space, an accent and an ampersand in every path, as people have them.
const root = path.join(os.tmpdir(), `ensemble-auto-runner10 Büro & Söhne ${process.pid}`)
let n = 0
const fresh = (name: string): string => {
  const dir = path.join(root, `${name}-${++n}`)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}
const WIN = process.platform === 'win32'
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const slash = (p: string): string => p.replace(/\\/g, '/')
const read = (file: string): string => { try { return fs.readFileSync(file, 'utf8') } catch { return '' } }
const lines = (file: string): number => read(file).split('\n').filter(Boolean).length
/** Whether a process is there, by its own number. */
const there = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const over = (s: Small, id: string): boolean => !!s.runs['all'].get(id)?.closed
const node = `"${slash(process.execPath)}"`

/** As long as a stop or a start can take on a full computer. It is waited for the thing itself; this only ends a check that waits for nothing. */
const LONG = 150_000
/**
 * A command that loses a program: node starts another node and ends, and Windows keeps no way back from the second to the
 * command. That one ends by itself after some minutes, so that a check that fails leaves nothing behind.
 */
const losing = (work: string): string => {
  fs.writeFileSync(path.join(work, 'on.js'), `const fs = require('fs'); fs.writeFileSync('on.pid', String(process.pid)); setInterval(() => fs.writeFileSync('beat', ''), 200); setTimeout(() => process.exit(), 240000)`)
  fs.writeFileSync(path.join(work, 'away.js'), `require('child_process').spawn(process.execPath, ['on.js'], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => {}, 1500)`)
  return `${node} away.js; touch gone; sleep 60`
}
const isLost = (work: string): boolean => fs.existsSync(path.join(work, 'gone')) && fs.existsSync(path.join(work, 'beat'))
/** Whether the lost one still runs. Its number alone does not say so: soon after its end it can be somebody else's. */
const lives = (work: string): boolean => there(Number(read(path.join(work, 'on.pid')))) && Date.now() - (fs.statSync(path.join(work, 'beat'), { throwIfNoEntry: false })?.mtimeMs ?? 0) < 5000

/** The apps a check has open: closed after it, also when a step fails. */
const opened: Array<() => Promise<unknown>> = []

async function clean(work: (c: Ctx) => Promise<void>, c: Ctx): Promise<void> {
  let first: { error: unknown } | null = null
  try {
    await work(c)
  } catch (error) {
    first = { error }
  }
  // An app a step left open would hold its files: the first fault is what counts, not a folder that cannot go.
  for (const close of opened.splice(0)) await close().catch(() => {})
  // What a check that failed left running ends when its folder goes (keeper-script.ts).
  for (let i = 0; ; i++) {
    try {
      await fs.promises.rm(root, { recursive: true, force: true })
      break
    } catch (e) {
      if (i > 60) {
        // Windows can hold a file for a while after its program is gone: that is no answer to what was checked.
        console.log(`     left behind: ${(e as Error).message.slice(0, 200)}`)
        break
      }
      await wait(250)
    }
  }
  if (first) throw first.error
}

/**
 * What a killed keeper left running is ended by another keeper. Everywhere but on Windows it is found by its group, and
 * once a missing number stood for group 0, which on some systems holds everything a person has open. So: the keeper's own
 * text, a list of processes made up for it, and a kill that only prints. Nothing is ended here.
 */
export async function sweeps(c: Ctx): Promise<void> {
  const { check, same } = c
  const shell = findShell()
  check('runner: this computer has a shell for a sweep', !!shell)
  if (!shell) return
  const dir = fresh('sweeps')
  const bin = path.join(dir, 'bin')
  const run = path.join(dir, 'c1', 't1')
  for (const d of [bin, run]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(bin, 'ps'), '#!/bin/sh\ncase "$3" in pid=*) cat "$ENSEMBLE_LIST/tree" ;; *) cat "$ENSEMBLE_LIST/ages" ;; esac\n', { mode: 0o755 })
  const own = 'my $win = $^O =~ /^(msys|cygwin)$/;'
  const script = path.join(dir, 'keeper.pl')
  fs.writeFileSync(script, `BEGIN { no warnings; *CORE::GLOBAL::kill = sub { my ($s, @p) = @_; print STDOUT "$_\\n" for @p; scalar @p } }\n${KEEPER.replace(own, 'my $win = 0;').replaceAll("'/proc'", "'/not-here'")}`)
  check('runner: the keeper’s text is the one meant here', KEEPER.includes(own) && KEEPER.includes('sub group_left'))
  // The system, the start of everything, somebody's shell with a program in it, and a command: its shell, a child, and one that made a group of its own.
  fs.writeFileSync(path.join(dir, 'tree'), '0 0 0\n1 0 1\n2 1 0\n300 2 300\n301 300 301\n500 1 500\n501 500 500\n502 501 502\n')
  const sweep = (group: string | null, age: string): number[] => {
    for (const f of ['group', 'swept']) fs.rmSync(path.join(run, f), { force: true })
    if (group !== null) fs.writeFileSync(path.join(run, 'group'), group)
    fs.writeFileSync(path.join(run, 'pid'), '1 499 1000\n')
    fs.utimesSync(path.join(run, 'pid'), new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
    fs.writeFileSync(path.join(dir, 'ages'), `0 9-01:00:00\n1 9-01:00:00\n300 02:11:09\n301 02:11:00\n500 ${age}\n500 00:04\n502 00:03\n`)
    const out = execFileSync(shell.perl, [script], { encoding: 'utf8', windowsHide: true, timeout: 30_000, env: { ...process.env, PATH: `${bin}${path.delimiter}${WIN ? `${path.dirname(shell.perl)}${path.delimiter}` : ''}${process.env.PATH}`, ENSEMBLE_LIST: slash(dir), ENSEMBLE_RUN_DIR: slash(run), ENSEMBLE_RUN_SWEEP: '1' } })
    return fs.existsSync(path.join(run, 'swept')) ? [...new Set(out.split('\n').filter(Boolean).map(Number))].sort((a, b) => a - b) : [-1]
  }
  same('runner: after a killed keeper its command is found with all it started, and nothing else is touched', sweep('500\n', '05:00'), [500, 501, 502])
  same('runner: without the number of its group nothing at all is ended', [sweep(null, '05:00'), sweep('', '05:00'), sweep('0\n', '05:00'), sweep('1\n', '05:00')], [[], [], [], []])
  same('runner: a number that belongs to somebody else since then is left alone', sweep('500\n', '00:20'), [])
  // A Mac: one that made a group of its own and whose parent has ended is known by what was noted, unless its number is somebody else's now.
  const at = (n: number): string => `Sun Dec 27 03:10:0${n} 2026`
  fs.writeFileSync(path.join(dir, 'tree'), `0 0 0 ${at(0)}\n1 0 1 ${at(0)}\n2 1 0 ${at(0)}\n300 2 300 ${at(1)}\n301 300 301 ${at(1)}\n500 1 500 ${at(2)}\n501 500 500 ${at(2)}\n502 1 502 ${at(3)}\n503 502 502 ${at(3)}\n504 1 504 ${at(9)}\n`)
  const near = `501 ${at(2)}\n502 ${at(3)}\n504 ${at(4)}\n`
  fs.writeFileSync(path.join(run, 'near'), near)
  same('runner: on a Mac a program whose parent has ended is found by what was noted', [sweep('500\n', '05:00'), sweep(null, '05:00')], [[500, 501, 502, 503], [501, 502, 503]])
  const list = `${fs.readFileSync(path.join(dir, 'tree'), 'utf8').replace('500 1 500', '500 499 500')}499 1 499 ${at(2)}\n498 1 499 ${at(2)}\n505 501 500 ${at(4)}\n506 505 506 ${at(4)}\n507 1 506 ${at(4)}\n`
  const sorted = (pid: number, notes = ''): number[] => startedBy(list, pid, notes).sort((a, b) => a - b)
  same('runner: a hard stop without the keeper: all of its command and its groups, and nothing else', [sorted(499), sorted(499, near), sorted(777), sorted(301)], [[500, 501, 505, 506, 507], [500, 501, 502, 503, 505, 506, 507], [], []])
}

export async function rules(c: Ctx): Promise<void> {
  const { check, same } = c
  const t0 = 1_000_000_000
  const at = (id: string, min: number, more: { person?: number; behind?: number } = {}) => ({ id, queuedAt: t0 + min * 60_000, behind: 0, ...more })
  same('runner: the one most tasks wait for goes first, then the oldest', lineUp([at('a', 0), at('b', 1), at('c', 2, { behind: 2 })], t0 + 3 * 60_000).map((x) => x.id), ['c', 'a', 'b'])
  same('runner: what a person waits for goes before all, and a press before that', lineUp([at('a', 0, { behind: 9 }), at('b', 1, { person: 1 }), at('c', 2, { person: 2 })], t0 + 60 * 60_000).map((x) => x.id), ['c', 'b', 'a'])
  // One that everybody overtakes comes to its turn all the same.
  const line = [at('old', 0), ...Array.from({ length: 4 }, (_, i) => at(`n${i}`, 19, { behind: 5 }))]
  same('runner: waiting moves up, so nothing waits for ever', [lineUp(line, t0 + 19 * 60_000).findIndex((x) => x.id === 'old'), lineUp(line, t0 + 4 * UP_EVERY_MS + 60_000).findIndex((x) => x.id === 'old')], [1, 0])
  same('runner: heavy is what takes long here, or by its kind when nobody knows', [sizeOf('npm test'), sizeOf('npm test', 4000), sizeOf('node x.js', 90_000), sizeOf('git status'), sizeOf('npm run dev'), sizeOf('ffmpeg -i a.mov b.mp4'), sizeOf('ls -la')], ['heavy', 'light', 'heavy', 'light', 'light', 'heavy', 'light'])
  same('runner: output reads as a person sees it', lastLines('\u001b[32mgreen\u001b[0m\n10%\r50%\r100%\ndone\r\n', 10), 'green\n100%\ndone')
  same('runner: the limits of a big, a middle and a small computer', [limitsFor(32, 64), limitsFor(12, 32), limitsFor(8, 16), limitsFor(4, 8)], [{ heavy: 5, agents: 16 }, { heavy: 2, agents: 6 }, { heavy: 1, agents: 6 }, { heavy: 1, agents: 6 }])
  let busy = 0
  let free = 0.5
  const r = new Room(() => ({ busy, all: 0 }), () => free)
  r.limits = { heavy: 3, agents: 8 }
  let all = 0
  r['times' as never] = (() => ({ busy, all })) as never
  for (let i = 0; i <= 12; i++) { all = i * 100; busy = i * 95; r.look(i * 1000) }
  same('runner: a full processor or little memory starts nothing more, but half of ours always may', [r.full(0), r.full(1), r.full(2), r.full(3)], [undefined, undefined, 'the processor is busy', '3 heavy commands are running'])
  for (let i = 13; i <= 30; i++) { all = i * 100; busy = 1140 + (i - 12) * 10; r.look(i * 1000) }
  free = 0.1
  same('runner: and goes on when there is room', [r.full(2), r.agents(), ((free = 0.5), r.full(2)), r.agents()], ['memory is short', 4, undefined, 8])

  const dir = fresh('rules')
  const who = (provider: string): Account => ({ id: 'a', provider, configDir: dir }) as unknown as Account
  const chat = (permission: string): Chat => ({ id: 'c', cwd: dir, permission }) as unknown as Chat
  const may = (p: string, now: string, job = now): string => { const x = mayUseShell(who(p), chat(now), job as never); return typeof x === 'string' ? 'own shell' : x.personOnly ? 'person' : x.ask ? 'ask' : 'yes' }
  same('runner: never more than its own shell may: ChatGPT keeps its sandbox below Full, the others ask',
    [may('claude', 'ask'), may('claude', 'full'), may('claude', 'full', 'ask'), may('chatgpt', 'full'), may('chatgpt', 'auto'), may('chatgpt', 'full', 'edits'), may('gemini', 'full'), may('gemini', 'auto'), may('grok', 'full', 'ask')],
    ['yes', 'yes', 'person', 'yes', 'own shell', 'own shell', 'yes', 'ask', 'person'])
  const rule = (o: unknown): boolean => { fs.writeFileSync(path.join(dir, 'settings.json'), typeof o === 'string' ? o : JSON.stringify(o)); return shellRules([dir], dir) }
  same('runner: rules of the person’s own for Claude’s shell are not slipped past',
    [rule({}), rule({ permissions: { deny: ['Bash(rm:*)'] } }), rule({ permissions: { ask: ['PowerShell'] } }), rule({ permissions: { deny: ['Read(.env)'], allow: ['Bash(ls)'] } }), rule({ hooks: { PreToolUse: [{ matcher: 'Bash' }] } }), rule({ hooks: { PreToolUse: [{ matcher: '*' }, { matcher: 'Edit|Write' }] } }), rule('{ broken')],
    [false, true, true, false, true, false, true])
  check('runner: this computer has a shell for it', !!findShell())
  fs.rmSync(root, { recursive: true, force: true })
}

export const commands = (c: Ctx): Promise<void> => clean(async ({ check, same, until }) => {
  const data = fresh('data')
  const work = fresh('Entwürfe')
  const s = small(data, work)
  s.runs.computer.limits = { heavy: 5, agents: 16 }
  // Several at once, each of its own kind.
  const plain = put(s, 'echo "Grüße aus $(basename "$PWD")"; echo oben >&2; exit 7')
  const big = put(s, `head -c 200000000 /dev/zero | tr '\\0' 'x' | fold -w 99; echo; echo THE END; exit 3`)
  const never = put(s, 'echo $$ > never.pid; while true; do echo tick; sleep 0.2; done')
  const left = put(s, '(sleep 40; echo late) & echo $! > left.pid; echo done')
  const missing = put(s, 'nosuchprogram --x')
  const gone = put(s, 'echo hello', { cwd: path.join(work, 'nowhere') })
  const quotes = put(s, `printf '%s|' "a b" 'c"d' "$((1+1))" 'x\\y' "ü"; cat <<'E'\nline "one" %PATH% ^& !x!\nE`)
  await until('the short ones are over', () => [plain, left, missing, gone, quotes].every((x) => over(s, x)), 20_000)
  const get = (id: string): Run => s.runs.get(id)!
  const out = (id: string): string => read(path.join(folderOf(data, s.job(), id), 't1', 'out.log'))
  same('runner: what it says on both sides and its exit code are kept, in a folder with spaces and accents', [get(plain).state, get(plain).code, out(plain)], ['ended', 7, `Grüße aus ${path.basename(work)}\noben\n`])
  same('runner: something it leaves behind is not waited for', [get(left).state, get(left).code, (get(left).endedAt! - get(left).startedAt!) < 15_000], ['ended', 0, true])
  same('runner: a program that is not there, and a folder that is not', [get(missing).code, /nosuchprogram/.test(out(missing)), get(gone).code, /cannot be opened/.test(out(gone))], [127, true, 126, true])
  same('runner: quotes, signs of other shells and several lines arrive as they were typed', out(quotes), `a b|c"d|2|x\\y|ü|line "one" %PATH% ^& !x!\n`)
  await until('200 MB are through', () => over(s, big), 60_000)
  const kept = fs.statSync(path.join(folderOf(data, s.job(), big), 't1', 'out.log')).size
  same('runner: 200 MB of output end up as its beginning and its end', [get(big).code, kept < 7_000_000 && kept > 2_000_000, /bytes left out here/.test(out(big)), out(big).trimEnd().endsWith('THE END'), fs.readdirSync(path.join(folderOf(data, s.job(), big), 't1')).filter((f) => /^out\.\d/.test(f))], [3, true, true, true, []])

  check('runner: one that never ends is running, and says so with a sign of life', get(never).state === 'running' && !!get(never).pid && there(get(never).pid!))
  const seen = s.runs.watch(never, true)
  await until('live output', () => s.said.some((e) => e.type === 'run-out' && e.id === never))
  check('runner: its output is shown while it runs, only while somebody looks', seen.ok && seen.value.text.includes('tick'))
  s.runs.watch(never, false)
  // The agents are told once each, several in one message.
  await until('told', () => s.woken.length > 0)
  same('runner: an end that could not be told in a reply wakes the agent', s.woken.every((w) => w.agentId === 'a'), true)
  same('runner: nobody is called twice for the same command', [plain, left, missing, gone, quotes, big].map((id) => s.woken.filter((w) => w.text.includes(`id="${id}"`)).length), [1, 1, 1, 1, 1, 1])
  // It goes on and on: asked about, not ended.
  const usual = s.runs.times.tell
  s.runs.times.tell = 1
  await until('asked about', () => s.woken.some((w) => w.text.includes(never)))
  await wait(700)
  same('runner: a command that never ends is asked about once and not ended', [s.woken.filter((w) => w.text.includes(never)).length, get(never).state, /still running/.test(s.woken.find((w) => w.text.includes(never))!.text)], [1, 'running', true])
  s.runs.times.tell = usual
  check('runner: the window’s Stop on it', s.runs.stop(never).ok && get(never).state === 'stopped')
  await until('it is gone', () => over(s, never), LONG)
  const ticks = lines(path.join(folderOf(data, s.job(), never), 't1', 'out.log'))
  await wait(700)
  same('runner: it is gone with all it started, and says nothing more', [ticks > 0, lines(path.join(folderOf(data, s.job(), never), 't1', 'out.log'))], [true, ticks])
  same('runner: all of it is written down', s.engine.jobs.get(s.job())!.runs.length, 7)

  // What the system kills behind the app's back is said as it is.
  const cut = put(s, 'echo one; while true; do echo x >> on.txt; sleep 0.1; done')
  const twice = put(s, 'echo x >> twice.txt; [ $(wc -l < twice.txt) -ge 2 ] && exit 0; sleep 60', { again: true })
  await until('both run', () => !!get(cut).pid && !!get(twice).pid && lines(path.join(work, 'twice.txt')) === 1, 15_000)
  // Windows ends what it knows to be below the keeper, and the shell's programs are not. Elsewhere only the keeper goes, so that something is left as well.
  for (const id of [cut, twice]) if (WIN) endTree(get(id).pid!); else process.kill(get(id).pid!, 'SIGKILL')
  await until('both are noticed', () => over(s, cut) && over(s, twice), LONG)
  same('runner: cut off means lost, and only what does no harm twice is started again by itself', [get(cut).state, s.runs['all'].get(cut)!.t, get(twice).state, get(twice).code, lines(path.join(work, 'twice.txt'))], ['lost', 1, 'ended', 0, 2])
  const on = lines(path.join(work, 'on.txt'))
  await wait(600)
  same('runner: what its killed keeper left running was ended first', lines(path.join(work, 'on.txt')), on)
  await until('told of it', () => s.woken.some((w) => w.text.includes(cut)))
  check('runner: the agent hears that part of it may have happened', /look before you repeat/i.test(s.woken.find((w) => w.text.includes(cut))!.text))
  s.engine.dispose()
}, c)

/** A program stands still in the middle of what it did, as one that hangs, and gives no answer to anybody. */
function hang(pids: number[]): void {
  if (process.platform !== 'win32') return pids.forEach((pid) => process.kill(pid, 'SIGSTOP'))
  const call = `$n = Add-Type -PassThru -Name N -MemberDefinition '[DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr h);'; foreach ($p in ${pids.join(',')}) { [void]$n::NtSuspendProcess((Get-Process -Id $p).Handle) }`
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', call], { stdio: 'ignore' })
}

/** Shells of somebody else that hang, on a computer where many are open: a Stop is as quick as without them. */
export const hung = (c: Ctx): Promise<void> => clean(async ({ check, same, until }) => {
  const work = fresh('work')
  const shell = findShell()!
  const others: number[] = []
  const more = (count: number): void => {
    const next = Array.from({ length: count }, () => spawn(shell.perl, ['-e', 'sleep 300'], { stdio: 'ignore', windowsHide: true }).pid!)
    others.push(...next)
    // Each has to be a program of the shell's own by then.
    execFileSync(shell.perl, ['-e', 'select undef, undef, undef, 1'])
    hang(next)
  }
  try {
    more(3)
    // What began in the last seconds before a command is asked all the same.
    await wait(11_000)
    const s = small(fresh('data'), work)
    const never = put(s, 'while true; do echo tick >> ticks.txt; sleep 0.2; done')
    const twice = put(s, 'echo x >> twice.txt; [ $(wc -l < twice.txt) -ge 2 ] && exit 0; sleep 60', { again: true })
    await until('both run', () => !!s.runs.get(never)!.pid && lines(path.join(work, 'ticks.txt')) > 0 && lines(path.join(work, 'twice.txt')) === 1, 20_000)
    more(1)
    const pid = s.runs.get(never)!.pid!
    const began = Date.now()
    s.runs.stop(never)
    await until('it is gone', () => over(s, never) && !there(pid), 30_000)
    const took = Date.now() - began
    check('runner: Stop does not wait for programs of others that hang', took < 8000, `${took} ms`)
    endTree(s.runs.get(twice)!.pid!)
    await until('it is noticed', () => over(s, twice), 40_000)
    same('runner: nor does what is started again after it was cut off', [s.runs.get(twice)!.state, lines(path.join(work, 'twice.txt'))], ['ended', 2])
    s.engine.dispose()
  } finally {
    for (const pid of others) try { process.kill(pid, 'SIGKILL') } catch { /* gone */ }
  }
}, c)

export const limits = (c: Ctx): Promise<void> => clean(async ({ same, check, until }) => {
  const s = small(fresh('data'), fresh('work'))
  s.runs.computer.limits = { heavy: 2, agents: 3 }
  s.runs.computer['memory' as never] = (() => 0.5) as never
  s.runs.computer.load = () => ({ cpu: 0.1, free: 0.5 })
  const heavy = (i: number): string => { const command = `echo ${i}; while [ ! -e go${i} ]; do sleep 0.1; done`; s.usual.set(command, 60_000); return command }
  const go = (i: number): void => fs.writeFileSync(path.join(s.engine.host.chat('c1')!.cwd, `go${i}`), '')
  s.tasks.push(...(['t1', 't2', 't3', 't4'].map((id) => ({ id, status: id === 't4' ? 'queued' : 'running', to: 'a', waitingOn: id === 't4' ? ['t3'] : undefined })) as unknown as Task[]))
  const ids = [1, 2].map((i) => put(s, heavy(i), { taskId: 't1' }))
  await until('two run', () => ids.every((id) => s.runs.get(id)!.state === 'running'), 15_000)
  ids.push(...[3, 4, 5].map((i) => put(s, heavy(i), { taskId: i === 5 ? 't3' : 't1' })))
  const light = put(s, 'echo quick')
  const state = (): string => ids.map((id) => s.runs.get(id)!.state[0]).join('')
  await until('the light one is over', () => state() === 'rrqqq' && over(s, light), 15_000)
  same('runner: two heavy ones at a time, the others wait, a light one does not', [state(), s.runs.room()], ['rrqqq', { running: 2, queued: 3, why: '2 heavy commands are running' }])
  go(1)
  await until('the next one', () => /^er.*r/.test(state()), 10_000)
  same('runner: the one another task waits for is next', state(), 'erqqr')
  s.runs.first(ids[3]!)
  go(2)
  await until('the pressed one', () => s.runs.get(ids[3]!)!.state === 'running', 10_000)
  same('runner: "first" puts one in front', state(), 'eeqrr')
  s.level = 'full'
  go(4); go(5)
  await until('both over', () => over(s, ids[3]!) && over(s, ids[4]!), 10_000)
  await wait(400)
  same('runner: a full drive starts nothing heavy, and says why', [state(), s.runs.room().why], ['eeqee', 'this drive is full'])
  s.level = 'ok'
  await until('room again', () => s.runs.get(ids[2]!)!.state === 'running', 10_000)
  // The chat may do less than when it was asked for.
  const late = put(s, heavy(6))
  const late2 = put(s, heavy(7))
  await until('one waits', () => s.runs.get(late)!.state === 'running')
  s.rights = { ...s.rights, permission: 'ask' }
  go(3); go(6)
  await until('it is not started', () => s.runs.get(late2)!.state === 'stopped', 10_000)
  check('runner: with fewer rights than it was allowed with, it does not start', s.runs['all'].get(late2)!.t === 0 && /may do less/.test(s.runs['all'].get(late2)!.why || ''))

  s.atWork = 3
  const task = (id: string): Task => ({ id, chatId: 'c1', to: id, status: 'queued' }) as unknown as Task
  s.tasks.push(task('x1'), task('x2'))
  same('runner: more agents than there is room for wait', [s.runs.holdTask(task('x1'), null), s.runs.holdTask(task('x2'), null), s.runs.room().queued], [true, true, 2])
  s.atWork = 2
  s.begun.length = 0
  await until('one may begin', () => s.begun.length > 0)
  same('runner: and begin in their order when one is done', s.begun[0], 'x1')
  // Tasks are numbered in each chat, so two chats have the same numbers: the one that waits here must not push out the one there.
  s.atWork = 3
  s.begun.length = 0
  const there = { ...task('x2'), chatId: 'c2' }
  s.runs.holdTask(task('x2'), null)
  s.runs.holdTask(there, null)
  same('runner: a task of the same number in another chat waits beside it', [s.runs.lined('c1'), s.runs.lined('c2')], [true, true])
  s.engine.dispose()
}, c)

/** The app as a process of its own, ended by the system. */
export const kills = (c: Ctx): Promise<void> => clean(async ({ same, check }) => {
  const bundle = path.join(fresh('child'), 'child.mjs')
  execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/runner10-child.ts'), '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--tsconfig', path.join(process.cwd(), 'tsconfig.node.json'), '--external', 'electron', '--file', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
  const app = (args: string[]): Promise<string> => new Promise((done, no) => {
    const p = spawn(process.execPath, [bundle, ...args], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    const late = setTimeout(() => p.kill('SIGKILL'), 45_000)
    p.stdout.on('data', (d: Buffer) => { out += d })
    p.stderr.on('data', (d: Buffer) => { err += d })
    p.on('error', no)
    p.on('close', () => { clearTimeout(late); out ? done(out.trim()) : no(new Error(err.slice(0, 1500) || 'It said nothing.')) })
  })
  const command = path.join(fresh('command'), 'command.txt')
  fs.writeFileSync(command, 'echo begin >> count.txt; for i in 1 2 3; do sleep 0.3; echo $i; done; echo end >> count.txt; exit 7')
  const one = async (at: number): Promise<{ at: number; died: string; end: string; count: string }> => {
    const [data, work] = [fresh(`kill${at}`), fresh('w')]
    const died = await app(['start', data, work, String(at), command, 'no'])
    const end = await app(['on', data, work])
    return { at, died, end, count: read(path.join(work, 'count.txt')).split('\n').filter(Boolean).join(' ') }
  }
  const whole = await one(0)
  const steps = Number(/steps (\d+)/.exec((await app(['start', fresh('count'), fresh('w'), '9999', command, 'no'])))?.[1])
  same('runner: the app killed while the command runs: it finishes, and the next start has its end', [whole.end, whole.count], [JSON.stringify([{ state: 'ended', code: 7, t: 1, told: 1 }]), 'begin end'])
  // Every step, eight at a time.
  const todo = Array.from({ length: steps }, (_, i) => i + 1)
  const got: Awaited<ReturnType<typeof one>>[] = []
  await Promise.all(Array.from({ length: 8 }, async () => { for (let at = todo.shift(); at; at = todo.shift()) got.push(await one(at)) }))
  const wrong = got.filter((g) => {
    const runs = JSON.parse(g.end) as { state: string; code?: number }[]
    // Not there at all: the agent never got an answer either, and nothing was run. Else: run once, whole, with its end.
    return runs.length ? !(runs.length === 1 && runs[0]!.state === 'ended' && runs[0]!.code === 7 && g.count === 'begin end') : g.count !== ''
  })
  same(`runner: the app killed before each of ${steps} steps of a start: the command ran once and whole, or never`, wrong, [])
  check('runner: both kinds were seen', steps > 15 && got.some((g) => g.end === '[]') && got.some((g) => g.end !== '[]'), `${steps} steps`)
}, c)

/**
 * A full computer: the system takes many seconds to say which programs run, or says nothing at all once, and somebody
 * sent to clear up ends in the middle of it. What a command left behind is found all the same.
 */
export const slow = (c: Ctx): Promise<void> => clean(async ({ same, until }) => {
  const asked = path.join(os.tmpdir(), `ens-asked-${process.pid}`)
  const lose = async (name: string, from: string, to: string, end: (s: Small, id: string) => void): Promise<{ state: string; dir: string }> => {
    const [data, work] = [fresh(name), fresh(`${name}-work`)]
    const text = KEEPER.replace(from, () => to)
    if (text === KEEPER) throw new Error(`the keeper's text is another one: ${from}`)
    fs.mkdirSync(path.join(data, 'jobs'), { recursive: true })
    fs.writeFileSync(path.join(data, 'jobs', `keeper-${createHash('sha256').update(KEEPER).digest('hex').slice(0, 8)}.pl`), text)
    const s = small(data, work)
    opened.push(async () => s.engine.dispose())
    s.runs.times.stop = 3000
    const id = put(s, losing(work))
    await until(`${name}: it is lost`, () => isLost(work) && !!s.runs.get(id)!.pid, LONG)
    // Its number is noted while its parent is there.
    end(s, id)
    await until(`${name}: it is ended`, () => !lives(work) && over(s, id), LONG)
    return { state: s.runs.get(id)!.state, dir: path.join(folderOf(data, s.job(), id), 't1') }
  }
  const has = (dir: string, ...files: string[]): boolean[] => files.map((f) => fs.existsSync(path.join(dir, f)))
  const stop = (s: Small, id: string): void => void s.runs.stop(id)
  const LIST = 'q{Get-CimInstance'
  const died = lose('died', 'if (delete $ENV{ENSEMBLE_RUN_SWEEP}) {', `if (delete $ENV{ENSEMBLE_RUN_SWEEP}) { if (!-e "$dir/died") { $sweep = 1; at_it(); open(my $h, '>', "$dir/died"); exit 1 }`,
    (s, id) => { if (WIN) endTree(s.runs.get(id)!.pid!); else process.kill(s.runs.get(id)!.pid!, 'SIGKILL') })
  if (WIN) {
    const [late, none] = await Promise.all([
      lose('late', LIST, `q{Start-Sleep 9; Get-CimInstance`, stop),
      lose('none', LIST, `q{if (-not (Test-Path '${asked}')) { [void](New-Item '${asked}'); exit }; Get-CimInstance`, stop),
    ])
    same('runner: a stop that takes long is let finish by the one who began it', [late.state, read(path.join(late.dir, 'exit')).trim().split(' ')[2], ...has(late.dir, 'sweeping')], ['stopped', 'stopped', false])
    same('runner: a list with nothing in it is no answer: it is asked again', [none.state, read(path.join(none.dir, 'exit')).trim().split(' ')[2], fs.existsSync(asked)], ['stopped', 'stopped', true])
    fs.rmSync(asked, { force: true })
  }
  const d = await died
  same('runner: one who ends while clearing up is replaced', [d.state, ...has(d.dir, 'died', 'swept')], ['lost', true, true])
}, c)

/** The edges of the second round: a program whose parent is gone, the hours without the app, sleepers, going on without waiting. */
export const edges = (c: Ctx): Promise<void> => clean(async ({ same, check, until }) => {
  const [data, work] = [fresh('data'), fresh('work')]
  const s = small(data, work)
  const parent = put(s, losing(work))
  // One of somebody else's, begun in the same moment, is not touched.
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true })
  opened.push(async () => void other.kill())
  await until('its parent is gone', () => isLost(work), LONG)
  check('runner: a program whose own parent has ended still runs', lives(work))
  s.runs.stop(parent)
  await until('it is ended', () => !lives(work) && over(s, parent), LONG)
  same('runner: Stop finds it all the same, and nobody else’s', [lives(work), other.exitCode, other.signalCode], [false, null, null])

  // Six hours with the app closed, in seconds: the keeper counts only while the app is not there.
  const alive = path.join(data, 'alive-test')
  const alone = async (name: string, old: boolean): Promise<string> => {
    const dir = path.join(fresh(name), 't1')
    fs.writeFileSync(alive + name, '')
    if (old) fs.utimesSync(alive + name, new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000))
    await prepare(dir, { command: 'echo $$; sleep 12; echo end', cwd: work, alive: alive + name, shell: findShell()!, hours: 3 / 3600 })
    await launch(dir, data, findShell()!)
    await until(`${name} is over`, () => fs.existsSync(path.join(dir, 'exit')), 40_000)
    return read(path.join(dir, 'exit')).trim().split(' ').filter((_, i) => i !== 1).join(' ')
  }
  same('runner: without the app a command ends after its hours, with the app there it does not', await Promise.all([alone('closed', true), alone('open', false)]), ['130 left', '0 ended'])

  // "Go on without waiting" for one the agent rests for: it is woken, the task is not held by it, and it still hears the end.
  const slow = put(s, 'while [ ! -e go ]; do sleep 0.1; done; echo "All right"')
  await until('it runs', () => s.runs.get(slow)!.state === 'running')
  same('runner: the window’s list has it', s.runs.list('c1').map((r) => [r.run.id, r.held]), [[slow, false]])
  const before = s.woken.length
  check('runner: the agent goes on at once', s.runs.pass(slow) && s.woken.length === before + 1 && /go on without waiting/.test(s.woken.at(-1)!.text), s.woken.at(-1)?.text)
  fs.writeFileSync(path.join(work, 'go'), '')
  await until('it hears', () => s.woken.some((w) => w.text.includes('All right')), 15_000)
  // Someone held up in a call of `run` gets the call back.
  const held = put(s, 'while [ ! -e go2 ]; do sleep 0.1; done')
  const gate = new AbortController()
  let back = 0
  const x = s.runs['all'].get(held)!
  const call = s.runs['until'](x, 60_000, gate.signal, () => !!x.passed).then(() => { back = Date.now() })
  await until('it is held', () => s.runs.list('c1').some((r) => r.run.id === held && r.held && r.run.state === 'running'), 15_000)
  const at = Date.now()
  s.runs.pass(held)
  await call
  same('runner: a call that waits comes back at once, and the command runs on', [back - at < 1000, s.runs.get(held)!.state], [true, 'running'])
  s.runs.stop(held)
  await until('it is over', () => over(s, held), 20_000)

  // Who sleeps to wait is told once.
  const told: string[] = []
  let takes = false
  const session = { key: 'c1:a', chat: s.engine.host.chat('c1'), account: { id: 'a', provider: 'claude', configDir: data }, nudge: (t: string) => { if (takes) told.push(t); return takes } } as unknown as AgentSession
  s.runs.offered = () => true
  const step = (command: string): void => { s.runs.step(session, { type: 'tool-start', id: 'x', name: 'Bash', input: { command } }); s.runs.step(session, { type: 'tool-end', id: 'x', output: '', isError: false }) }
  for (const fine of ['npm test', 'sleep 2; curl localhost', 'grep -rn "sleep 60" src']) step(fine)
  step('sleep 60; tail -5 out.log')
  same('runner: a note that could not be given now is not lost', told.length, 0)
  takes = true
  step('ls')
  step('until grep -q done out.log; do sleep 5; done')
  step('Start-Sleep -Seconds 90')
  same('runner: who sleeps to wait is told once that there is no need', [told.length, /need not sleep/.test(told[0] || '')], [1, true])
  s.engine.dispose()
}, c)

export const restarts = (c: Ctx): Promise<void> => clean(async ({ same, check, until }) => {
  const [data, work] = [fresh('data'), fresh('work')]
  const a = small(data, work)
  const loop = 'echo $$; while [ ! -e go ]; do sleep 0.1; done; echo over; exit 4'
  const long = put(a, loop)
  await until('it runs', () => !!a.runs.get(long)!.pid, 15_000)
  const job = a.job()
  a.engine.dispose()
  const b = small(data, work)
  same('runner: the app closed and opened: the command runs on', [b.runs.get(long)!.state, there(b.runs.get(long)!.pid!), b.runs.open(job)], ['running', true, 1])
  const second = put(b, `${loop} # 2`)
  await until('the second runs', () => !!b.runs.get(second)!.pid, 15_000)
  b.engine.dispose()

  // A third app finds the keepers of two before it.
  const s = small(data, work)
  s.runs.computer.limits = { heavy: 1, agents: 4 }
  await until('both are known', () => s.runs.room().running === 2)
  fs.writeFileSync(path.join(work, 'go'), '')
  await until('both end', () => over(s, long) && over(s, second), 15_000)
  same('runner: a third start has the ends of the commands of two before it', [s.runs.get(long)!.code, s.runs.get(second)!.code], [4, 4])
  await until('told', () => [long, second].every((id) => s.woken.some((w) => w.text.includes(id))))
  s.engine.dispose()

  // Ended while no app was there; the computer switched off; a number that belongs to somebody else now; never begun.
  const d = small(data, work)
  const [off, foreign, unborn, stopped] = [put(d, 'sleep 50'), put(d, 'sleep 51'), put(d, 'echo ran > unborn.txt'), put(d, 'echo $$; sleep 52')]
  await until('they run', () => [off, foreign, stopped].every((id) => !!d.runs.get(id)!.pid) && over(d, unborn), 15_000)
  d.engine.dispose()
  const pids = [off, foreign, stopped].map((id) => d.runs.get(id)!.pid!)
  for (const p of pids.slice(0, 2)) endTree(p)
  const file = (id: string): string => path.join(folderOf(data, job, id), 't1', 'pid')
  // This check's own process stands for the one that got the number.
  fs.writeFileSync(file(foreign), `1 ${process.pid} 1000\n`)
  const old = new Date(Date.now() - 3600_000)
  fs.utimesSync(file(foreign), old, old)
  // Written as running, but the app was gone before the keeper was started.
  fs.rmSync(path.join(folderOf(data, job, unborn), 't1'), { recursive: true })
  fs.rmSync(path.join(work, 'unborn.txt'))
  const rec = path.join(folderOf(data, job, unborn), 'run.json')
  for (const f of [rec, `${rec}.bak`]) if (fs.existsSync(f)) {
    const saved = JSON.parse(read(f))
    Object.assign(saved.run, { state: 'running', told: false, endedAt: undefined, code: undefined })
    fs.writeFileSync(f, JSON.stringify(saved))
  }
  const e = small(data, work)
  e.runs.stop(stopped)
  // On a full computer clearing up after a killed keeper may take the app its two minutes (SWEEP_MS), and it says nothing before that.
  await until('all are settled', () => [off, foreign, unborn, stopped].every((id) => over(e, id)), 150_000)
  same('runner: after a restart each is what it is: cut off, not ours any more, never begun and so started now, stopped', [off, foreign, unborn, stopped].map((id) => e.runs.get(id)!.state), ['lost', 'lost', 'ended', 'stopped'])
  check('runner: the one with somebody else’s number was left alone, and what was never begun ran once', there(process.pid) && read(path.join(work, 'unborn.txt')).trim() === 'ran')
  same('runner: nothing is left behind', pids.map(there), [false, false, false])

  // The job is over when the app comes back: what still runs is ended.
  const f = put(e, 'echo $$; sleep 53')
  await until('it runs', () => !!e.runs.get(f)!.pid, 15_000)
  const pid = e.runs.get(f)!.pid!
  e.engine.dispose()
  e.engine.jobs.stop(job, 'You stopped it.')
  const g = small(data, work)
  await until('it is ended', () => over(g, f) && !there(pid), 15_000)
  same('runner: a command of a job that was stopped while the app was closing ends at the next start, and nobody is called', [g.runs.get(f)!.state, g.woken.length], ['stopped', 0])
  // The folder goes while it runs.
  const h = put(g, 'echo $$; sleep 54')
  await until('it runs', () => !!g.runs.get(h)!.pid, 15_000)
  const last = g.runs.get(h)!.pid!
  await g.engine.forget('c1')
  await until('it ends with its chat', () => !there(last), 15_000)
  same('runner: a deleted chat leaves neither process nor folder', fs.readdirSync(path.join(data, 'jobs')).filter((x) => x.startsWith('j')), [])
  g.engine.dispose()

  // Both want it in the same instant: only one gets it.
  const dir = path.join(fresh('race'), 't1')
  await prepare(dir, { command: 'true', cwd: work, alive: path.join(data, 'x'), shell: findShell()! })
  same('runner: a start that was taken back cannot happen any more', [claim(dir), claim(dir), (await lifeOf(dir)).is], [true, false, 'never'])
}, c)

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[] = []
  gone = false
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void {
    this.heard.push(i.text)
    this.say({ type: 'session', sessionId: 'demo' })
  }
  finish(text: string): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

async function app(dir: string, emit: (ev: HubEvent) => void = () => {}): Promise<Hub> {
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit, engine: true })
  hub.buildRuntime = (s: AgentSession) => new Fake(s)
  ;(hub.engine.runs as Runs).times.tick = 150
  opened.push(() => hub.dispose())
  await hub.start()
  return hub
}
const toolOf = (h: Hub, chatId: string, a: Account, name: string): TeamTool => h.engine.tools(h['session'](h.chats.get(chatId)!, a)).find((t) => t.name === name)!
const text = (r: string | ToolOutput): string => (typeof r === 'string' ? r : r.text)
const idIn = (r: string | ToolOutput): string => /\br[0-9a-f]{12}\b/.exec(text(r))![0]

export const inApp = (c: Ctx): Promise<void> => clean(async ({ same, check, until, work }) => {
  const dir = fresh('app')
  const events: HubEvent[] = []
  const open = (): Promise<Hub> => app(dir, (ev) => void events.push(ev))
  const hub = await open()
  for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
  await hub.accounts.refresh()
  const chat = hub.createChat({ cwd: work, title: 'Northwind shop' })
  const lead = hub['lead'](chat)!
  const mate = hub.accounts.accounts.find((a) => a.enabled && a.id !== lead.id && a.provider === 'claude')!
  const program = (a: Account): Fake => programs.get(`${chat.id}:${a.id}`)!
  const tool = (h: Hub, a: Account, name: string): TeamTool => toolOf(h, chat.id, a, name)

  hub.send({ chatId: chat.id, to: lead.id, text: 'Build the Northwind shop.' })
  await until('the lead has it', () => !!program(lead)?.heard.length)
  const quick = await tool(hub, lead, 'run').run({ command: 'echo "It works"; exit 2', what: 'Try it' })
  check('runner: over in time, the agent gets the result at once', /state="ended"/.test(text(quick)) && /failed with code 2/.test(text(quick)) && /It works/.test(text(quick)), text(quick))
  hub['assign'](chat, lead, { to: mate.name, title: 'Test the shop', brief: 'Test the shop. Say what you find.', worktree: false })
  const task = hub.tasksOf(chat.id).find((t) => t.title === 'Test the shop')!
  await until('the mate has it', () => !!program(mate)?.heard.length)
  const mark = fresh('mark')
  const slow = `while [ ! -e "${slash(mark)}/go" ]; do sleep 0.1; done; echo "All 12 prices are right"`
  const first = await tool(hub, mate, 'run').run({ command: slow, what: 'The tests', wait: 0.2 })
  const same2 = await tool(hub, mate, 'run').run({ command: slow, what: 'The tests again', wait: 0 })
  same('runner: asked for twice while it runs, it runs once', idIn(first), idIn(same2))
  check('runner: longer than that, it is told to go on and not to sleep', /You are called when it ends/.test(text(first)) && !/state=/.test(text(first)), text(first))
  const id = idIn(first)
  same('runner: the command belongs to its task and the job', [hub.engine.runs!.get(id)!.taskId, hub.engine.jobOf(chat.id)!.runs.includes(id)], [task.id, true])
  program(mate).finish('The tests run. I wait for them.')
  same('runner: the reply ends, the task stays open and nobody is told that it is over', [task.status, task.holding, hub['session'](chat, mate).state.waitsFor?.map((w) => w.what)], ['running', true, ['The tests']])
  const before = program(mate).heard.length
  fs.writeFileSync(path.join(mark, 'go'), '')
  await until('it is woken', () => program(mate).heard.length > before, 15_000)
  await wait(500)
  same('runner: its end wakes the agent once, with the output, for that task', [program(mate).heard.length - before, /All 12 prices are right/.test(program(mate).heard.at(-1)!), hub['session'](chat, mate).currentTaskId, hub.engine.runs!.get(id)!.told], [1, true, task.id, true])
  program(mate).finish('Outcome: done. All prices are right.')
  await until('the task is over', () => task.status === 'done')

  // The lead ends its reply with one that runs, and the app is closed over it.
  const over_ = `while [ ! -e "${slash(mark)}/go2" ]; do sleep 0.1; done; echo "Built"; exit 0`
  const second = idIn(await tool(hub, lead, 'run').run({ command: over_, what: 'The build', wait: 0 }))
  program(lead).finish('It builds.')
  // The mate's report was in line. Nobody is in the middle of a reply when the app closes: only the command runs.
  await until('the lead reads the report', () => /All prices are right/.test(program(lead).heard.at(-1)!))
  program(lead).finish('Good. The build is still running.')
  await until('it runs', () => !!hub.engine.runs!.get(second)!.pid, 15_000)
  const pid = hub.engine.runs!.get(second)!.pid!
  await hub.dispose()
  check('runner: the app is closed, the build goes on', there(pid))
  fs.writeFileSync(path.join(mark, 'go2'), '')
  await until('it ends without the app', () => !there(pid), 15_000)
  const heard = program(lead).heard.length
  // After a restart a job waits a minute for the person to say "not now" (engine/resume.ts): here that is a second.
  const paced = pace.wait
  pace.wait = (ms) => ms / 60
  const again = await open()
  await again.accounts.refresh()
  await until('the lead is woken', () => program(lead).heard.length > heard, 20_000).finally(() => { pace.wait = paced })
  check('runner: the next start brings the result to the agent', /Built/.test(program(lead).heard.at(-1)!) && again.engine.runs!.get(second)!.code === 0)

  // Stop ends what runs, and wakes nobody.
  const third = idIn(await tool(again, lead, 'run').run({ command: 'echo $$; sleep 300 & sleep 301', what: 'A long one', wait: 0 }))
  await until('it runs', () => !!again.engine.runs!.get(third)!.pid, 15_000)
  const p3 = again.engine.runs!.get(third)!.pid!
  const told = program(lead).heard.length
  await again.stop(chat.id)
  same('runner: Stop is written at once', again.engine.runs!.get(third)!.state, 'stopped')
  await until('it is gone', () => !there(p3), 12_000)
  await wait(400)
  same('runner: after Stop nobody is woken and nothing runs', [program(lead).heard.length - told, again.engine.runs!.room().running], [0, 0])
  const list = text(await tool(again, lead, 'runs').run({}))
  check('runner: the list says where each stands', list.includes('ended well') && list.includes('was stopped'), list)
  check('runner: the window heard of each step', ['queued', 'running', 'ended', 'stopped'].every((st) => events.some((e) => e.type === 'run' && e.run.state === st)) && !events.some((e) => e.type === 'run' && 'pid' in e.run))
  await again.dispose()
}, c)

/** What ended while the app was closed is told once: at once, after the countdown, or when the person lets it go on. */
export const closed = (c: Ctx): Promise<void> => clean(async ({ same, check, until, work }) => {
  const was = pace.wait
  // It counts until the check says that the minute is over: what happens meanwhile is judged by its order, not by how
  // fast this computer is.
  const COUNT = 600_000
  pace.wait = (ms) => (ms === 60_000 ? COUNT : ms)
  try {
    const dir = fresh('app')
    const hub = await app(dir)
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    const mark = slash(fresh('mark'))
    const room = async (title: string) => {
      const chat = hub.createChat({ cwd: work, title })
      const lead = hub['lead'](chat)!
      const p = (): Fake => programs.get(`${chat.id}:${lead.id}`)!
      hub.send({ chatId: chat.id, to: lead.id, text: `Build it: ${title}.` })
      await until('the lead has it', () => !!p()?.heard.length)
      const start = async (h: Hub, command: string, more: { again?: boolean } = {}): Promise<string> => idIn(await toolOf(h, chat.id, lead, 'run').run({ command, what: title, wait: 0, ...more }))
      return { chat, lead, p, start, told: (id: string): number => p().heard.filter((h) => h.includes(`<command id="${id}"`)).length }
    }
    const rests = await room('Only a command runs')
    const cut = await room('Cut in the middle')
    const no = await room('Not now')
    const off = await room('The computer went off')
    const slow = (name: string): string => `while [ ! -e "${mark}/go" ]; do sleep 0.1; done; echo "Built ${name}"`
    const twice = `echo x >> "${mark}/count"; while [ ! -e "${mark}/later" ]; do sleep 0.1; done; echo "Built twice"`
    const ids = [await rests.start(hub, slow('one')), await cut.start(hub, slow('two')), await no.start(hub, slow('three')), await off.start(hub, twice, { again: true })]
    await until('all run', () => ids.every((id) => !!hub.engine.runs!.get(id)!.pid) && lines(`${mark}/count`) === 1, 20_000)
    rests.p().finish('It is being built.')
    await until('it waits for the command', () => hub.engine.jobOf(rests.chat.id)?.waiting?.on === 'command')
    const pids = ids.map((id) => hub.engine.runs!.get(id)!.pid!)
    await hub.dispose()
    endTree(pids[3])
    fs.writeFileSync(`${mark}/go`, '')
    await until('all end without the app', () => pids.every((p) => !there(p)), 15_000)

    const b = await app(dir)
    await b.accounts.refresh()
    const at = (r: typeof cut): string => { const j = b.engine.jobs.lastOf(r.chat.id)!; return j.waiting?.on === 'start' ? 'start' : j.state }
    await until('told', () => rests.told(ids[0]) > 0, 30_000)
    same('closed: only a command ran, so its end is told at once and nothing counts down for it', [/Built one/.test(rests.p().heard.at(-1)!), at(rests), at(cut)], [true, 'working', 'start'])
    // Somebody writes while it counts: what the agent then asks for does not wait for the countdown.
    b.send({ chatId: cut.chat.id, to: cut.lead.id, text: 'How far is it?' })
    await until('the agent has their message', () => cut.p().heard.some((h) => h.includes('How far is it?')), 30_000)
    const now_ = await cut.start(b, 'echo "Looked"')
    await until('what is asked for meanwhile runs at once', () => b.engine.runs!.get(now_)!.state === 'ended', 60_000)
    await until('what was cut off is looked at', () => b.engine.runs!.get(ids[3])!.state !== 'running', 60_000)
    same('closed: a reply was cut, so it counts down; whoever writes is answered and what is asked for then runs, all before the minute is over, and nobody is woken with the rest', [at(cut), at(no), at(off), cut.told(ids[1]), no.told(ids[2]), off.told(ids[3])], ['start', 'start', 'start', 0, 0, 0])
    same('closed: what may run twice and was cut off waits in its place, it is not lost', [b.engine.runs!.get(ids[3])!.state, lines(`${mark}/count`)], ['queued', 1])
    await b.engine.api.jobPause(b.engine.jobOf(no.chat.id)!.id)
    for (const r of [cut, off]) {
      const j = b.engine.jobOf(r.chat.id)!
      b.engine.jobs.go(j.id, 'waiting', 'engine', { waiting: { ...j.waiting!, until: Date.now() } })
    }
    await until('the others go on', () => at(cut) !== 'start' && at(off) !== 'start', 30_000)
    await until('it runs again', () => lines(`${mark}/count`) === 2, 10_000)
    cut.p().finish('I look at the build.')
    await wait(100)
    cut.p().finish('I look at the build.')
    await until('the end is told', () => cut.told(ids[1]) > 0, 10_000)
    same('closed: "Not now", and nobody is told', [at(no), no.told(ids[2])], ['paused', 0])
    await b.engine.api.jobResume(b.engine.jobOf(no.chat.id)!.id)
    await until('it goes on', () => no.p().heard.length > 1)
    no.p().finish('I look at the build.')
    await until('it is told too', () => no.told(ids[2]) > 0, 10_000)
    for (let i = 0; i < 3; i++) {
      for (const r of [rests, cut, no]) r.p().finish('Outcome: done. It is built.')
      await wait(300)
    }
    same('closed: each was told once', [rests.told(ids[0]), cut.told(ids[1]), no.told(ids[2])], [1, 1, 1])
    await until('the work is over', () => [rests, cut, no].every((r) => at(r) === 'ready'), 10_000)
    const heard = [rests, cut, no].map((r) => r.p().heard.length)
    await b.dispose()

    fs.writeFileSync(`${mark}/later`, '')
    const d = await app(dir)
    await d.accounts.refresh()
    await until('the second one ends', () => d.engine.runs!.get(ids[3])!.state === 'ended', 15_000)
    await wait(1500)
    same('closed: after one more start nobody hears it again', [[rests, cut, no].map((r) => r.p().heard.length), rests.told(ids[0]), cut.told(ids[1]), no.told(ids[2])], [heard, 1, 1, 1])
    same('closed: and the one that was cut off ran twice, not more', lines(`${mark}/count`), 2)
    await d.dispose()
  } finally {
    pace.wait = was
  }
}, c)
