// How long each project's commands take: which command lines are the same command, what is written down, the usual
// time, the warning before a command that outlasts its wait, the line an agent gets and what the window shows.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { heldStep, holdWords, keyOf, outlasts, roughTime, timesLine, TIMES_MAX, usual, type Known, type Timed } from '../../src/shared/command-times'
import { COMMANDS_MAX, CommandTimes, DemoTimes, FILE_MAX, KEPT_MS, StepClock } from '../../src/main/command-times'
import { ClaudeRuntime, warnSlow } from '../../src/main/providers/claude'
import type { Ctx } from './ctx'

const ROOT = 'C:/work/app'
const AT = { cwd: ROOT, rootOf: () => ROOT }

/** Lines in one group are one command; no two groups are. */
const GROUPS: string[][] = [
  ['npm test', 'npm run test', 'npm t', 'npm test 2>&1 | tail -40', 'cd /c/work/app && npm test', 'cd "C:\\work\\app"; npm test | Select-String fail', 'CI=1 npm test --silent', '$env:CI="true"; npm run test', 'timeout 900 npm test > log.txt 2>&1', 'powershell -NoProfile -Command "npm test"', "/bin/bash -lc 'npm test'", 'time npm test # all of it', 'npm test 2>&1 | grep -E "passed|failed" | head -5', '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'npm test\''],
  ['npm run typecheck', 'npm run typecheck 2>&1 | Out-String', 'sleep 2 && npm run typecheck'],
  ['npm run build', 'npm run build | tail -n 3'],
  ['npm test && npm run build'],
  ['cd web && npm test', 'Set-Location web; npm test', 'cd ./web/ && npm run test'],
  ['npm test -- src/a.test.ts', 'npm test src/a.test.ts'],
  ['npm test -- src/b.test.ts'],
  ['npm ci'],
  ['npm install', 'npm i'],
  ['pnpm test', 'pnpm run test'],
  ['pnpm build', 'pnpm run build'],
  ['pnpm install'],
  ['pnpm --filter web test'],
  ['pnpm --filter api test'],
  ['yarn test'],
  ['yarn', 'yarn install'],
  ['bun test'],
  ['bun run test'],
  ['node scripts/auto-test-fast.mjs', 'node ./scripts/auto-test-fast.mjs 2>&1 | tail -20'.replace('./', '')],
  ['ENSEMBLE_ONLY="clock90" node scripts/auto-test-fast.mjs', "$env:ENSEMBLE_ONLY='clock90'; node scripts/auto-test-fast.mjs", 'export ENSEMBLE_ONLY=clock90 && node scripts/auto-test-fast.mjs'],
  ['ENSEMBLE_ONLY="live90" node scripts/auto-test-fast.mjs'],
  ['node scripts/build.mjs --release'],
  ['node scripts/build.mjs'],
  ['node --test tests/'],
  ['tsc --noEmit -p tsconfig.web.json', 'npx tsc --noEmit -p tsconfig.web.json', 'node_modules/.bin/tsc.cmd --noEmit -p tsconfig.web.json', 'node node_modules/typescript/bin/tsc --noEmit -p tsconfig.web.json'],
  ['tsc --noEmit -p tsconfig.node.json'],
  ['npx vitest run', 'vitest', 'pnpm exec vitest run', 'vitest --run'],
  ['npx vitest run src/pricing/total.test.ts', 'vitest run src/pricing/total.test.ts'],
  ['vitest run -t "adds tax"'],
  ['vitest run -t "takes a discount"'],
  ['npx jest'],
  ['npx jest --runInBand'],
  ['npx playwright test'],
  ['npx playwright test e2e/cart.spec.ts'],
  ['npx eslint .'],
  ['npx vite build'],
  ['npx electron-vite build'],
  ['pytest', 'timeout 10m pytest'],
  ['pytest tests/test_cart.py'],
  ['python -m pytest'],
  ['python make_voices.py --takes 3'],
  ['uv run pytest'],
  ['poetry run pytest'],
  ['pip install -r requirements.txt'],
  ['cargo test', 'cargo t'],
  ['cargo build'],
  ['cargo build --release'],
  ['cargo clippy -- -D warnings'],
  ['go test ./...'],
  ['go test ./pkg/cart'],
  ['go build ./...'],
  ['dotnet test'],
  ['dotnet build'],
  ['./gradlew test', '.\\gradlew.bat test'],
  ['./gradlew assembleDebug'],
  ['mvn -q verify'],
  ['make'],
  ['make test'],
  ['make -C tools test'],
  ['just check'],
  ['docker build -t app .'],
  ['bash scripts/deploy-check.sh'],
  ['.\\scripts\\run-all.ps1', '& .\\scripts\\run-all.ps1'],
]

/** Never timed: they end by themselves at once, never end, or cannot be told from their words. */
const NONE = ['git status', 'ls -la', 'echo done', 'cat package.json | grep test', 'node -e "console.log(1)"', 'python -c "print(1)"', 'node --version', 'npm run dev', 'npm start', 'pnpm dev', 'vite', 'npx next dev', 'vitest --watch', 'tsc -w', 'cargo watch -x test', 'dotnet watch test', 'npm run test:watch', 'npm test &', 'for f in *.ts; do npx eslint "$f"; done', 'python - <<EOF\nprint(1)\nEOF', 'npm ls', 'pnpm why react', 'npm view react version', 'grep -rn "npm test" docs']

export default async function clock90(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── which lines are the same command ─────────────
  const keys = GROUPS.map((g) => g.map((line) => ({ line, key: keyOf(line, AT)?.key })))
  const lost = keys.flat().filter((k) => !k.key).map((k) => k.line)
  same('clock90: every long command is known', lost, [])
  const split = keys.filter((g) => new Set(g.map((k) => k.key)).size > 1).map((g) => g.map((k) => `${k.line} → ${JSON.stringify(k.key)}`).join(' | '))
  same('clock90: the ways of writing one command share a key', split, [])
  const firsts = keys.map((g) => g[0]!.key)
  const shared = firsts.flatMap((k, i) => (firsts.indexOf(k) === i ? [] : [`${GROUPS[i]![0]} = ${GROUPS[firsts.indexOf(k)]![0]}`]))
  same('clock90: commands that run different things do not', shared, [])
  check('clock90: the table has at least 60 lines', GROUPS.flat().length + NONE.length >= 60, String(GROUPS.flat().length + NONE.length))
  same('clock90: short, endless and unreadable lines are left alone', NONE.filter((line) => keyOf(line, AT)), [])
  same('clock90: a check is a check, one file is a part', ['npm test', 'npm ci', 'vitest run src/a.test.ts'].map((l) => { const k = keyOf(l, AT)!; return [k.check, k.narrow] }), [[true, false], [false, false], [true, true]])

  // ───────────── what is written down ─────────────
  const secrets = ['sk-live-9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c', 'ghp_0123456789abcdef0123456789abcdef0123', 'hunter2hunter2', 'someone', 'internal.example.com', 'My Private Plans']
  const telling = [
    `API_TOKEN=${secrets[0]} npm test`,
    `GITHUB_TOKEN=${secrets[1]} node C:/Users/${secrets[3]}/tools/release.mjs --token=${secrets[0]} --password ${secrets[2]}`,
    `python deploy.py --host ${secrets[4]} --url https://admin:${secrets[2]}@${secrets[4]}/x "${secrets[5]}"`,
    `npm run build -- --key=${secrets[0]} /home/${secrets[3]}/secret.pem ~/notes`,
    `bash ./ship.sh ${secrets[1]} -p${secrets[2]}`,
  ]
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'clock90-')))
  const project = path.join(tmp, 'shop')
  fs.mkdirSync(path.join(project, '.git'), { recursive: true })
  let now = Date.now()
  const times = new CommandTimes(path.join(tmp, 'data'), () => now)
  try {
    for (const line of telling) { times.record(project, line, 9000, 'ok'); times.record(project, line, 9000, 'ok') }
    times.flush()
    const kept = fs.readFileSync(times.file, 'utf8')
    same('clock90: no secret, user name, address or path reaches the file', secrets.filter((s) => kept.includes(s)), [])
    check('clock90: nor the folder it ran in', !kept.includes('shop') && !/[Uu]sers|\/home\//.test(kept), kept.slice(0, 400))
    check('clock90: what is kept are names: programs, scripts and plain files', /node release\.mjs/.test(kept) && /python deploy\.py/.test(kept), kept.slice(0, 600))

    // ───────────── the usual time ─────────────
    const run = (ms: number, how: Timed['how'] = 'ok'): Timed => ({ ms, how, at: 0 })
    same('clock90: one run is no usual time', usual([run(5000)]), null)
    check('clock90: two are', usual([run(10_000), run(12_000)])!.mid >= 10_000)
    const slower = [...Array.from({ length: 8 }, () => run(100_000)), run(200_000), run(200_000), run(200_000)]
    same('clock90: a suite that got twice as slow is followed within three runs', usual(slower)!.mid, 200_000)
    same('clock90: one odd run does not move it', usual([run(100_000), run(100_000), run(100_000), run(400_000)])!.mid, 100_000)
    same('clock90: failures that end early do not lower it', usual([run(60_000), run(60_000), run(3000, 'fail'), run(4000, 'fail'), run(900, 'fail')])!.mid, 60_000)
    const cut = usual([run(120_000, 'cut'), run(120_000, 'cut')])!
    check('clock90: two cut runs say "at least"', cut.atLeast && cut.mid === 120_000 && outlasts(cut, 120_000), JSON.stringify(cut))
    same('clock90: a command that fails to start says nothing', usual([run(300, 'fail'), run(200, 'fail')]), null)
    same('clock90: rough words that do not jitter', [14_200, 52_000, 130_000, 840_000, 5_400_000].map(roughTime), ['14 s', '50 s', '2 min', '14 min', '1 h 30 min'])

    // ───────────── the store ─────────────
    times.forget()
    await times.settled()
    check('clock90: forgetting removes the file', !fs.existsSync(times.file))
    times.record(project, 'npm test', 840_000, 'ok')
    same('clock90: once is not enough to speak of', [times.usual(project, 'npm test'), times.line(project, 'claude')], [null, ''])
    times.record(project, 'npm test', 850_000, 'ok')
    check('clock90: twice is, from the project’s folders and the command’s other spellings', times.usual(path.join(project), 'npm run test 2>&1 | tail -5')?.usual.mid! >= 840_000)
    check('clock90: another project knows nothing of it', !times.usual(tmp, 'npm test'))

    // A real work copy of a real project.
    const main = path.join(tmp, 'repo')
    const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(tmp, 'none'), GIT_CONFIG_NOSYSTEM: '1' }
    const git = (cwd: string, ...args: string[]): void => void execFileSync('git', ['-c', 'user.name=Sample', '-c', 'user.email=sample@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'ignore', env })
    fs.mkdirSync(main, { recursive: true })
    git(main, 'init', '-q')
    git(main, 'commit', '-q', '--allow-empty', '-m', 'First')
    git(main, 'worktree', 'add', '-q', path.join(tmp, 'copy'), '-b', 'side')
    times.record(main, 'cargo test', 30_000, 'ok')
    times.record(path.join(tmp, 'copy'), 'cargo test', 34_000, 'ok')
    check('clock90: every work copy of a project shares its times', !!times.usual(main, 'cargo test') && !!times.usual(path.join(tmp, 'copy'), 'cargo test'))
    times.record(tmp, `cd "${main}" && go test ./...`, 30_000, 'ok')
    times.record(main, 'go test ./...', 30_000, 'ok')
    check('clock90: a command that moves into a project is counted there', !!times.usual(path.join(tmp, 'copy'), 'go test ./...'))

    times.flush()
    for (const [what, text] of [['damaged', '{"v":1,"projects":{"a":{"commands":'], ['of another shape', '{"v":1,"projects":{"a":{"used":"x","commands":{"b":{"l":1,"r":"no"},"c":{"l":"x","r":[[1,2,9],null,["a",1,0]]}}}}}'], ['huge', `{"v":1,"pad":"${'x'.repeat(FILE_MAX)}"}`], ['null', 'null']] as const) {
      fs.writeFileSync(times.file, text)
      const again = new CommandTimes(path.join(tmp, 'data'), () => now)
      let fine = true
      try { again.record(project, 'npm test', 5000, 'ok'); again.record(project, 'npm test', 5000, 'ok'); again.flush() } catch { fine = false }
      check(`clock90: a file that is ${what} is started again`, fine && !!again.usual(project, 'npm test') && fs.statSync(again.file).size < 2000)
    }
    const many = new CommandTimes(path.join(tmp, 'many'), () => now)
    for (let i = 0; i < COMMANDS_MAX + 20; i++) { now += 10; many.record(project, `node scripts/step-${i}.mjs`, 5000, 'ok') }
    many.flush()
    const stored = Object.values((JSON.parse(fs.readFileSync(many.file, 'utf8')) as { projects: Record<string, { commands: object }> }).projects)[0]!.commands
    same('clock90: at most so many commands a project, the oldest go', [Object.keys(stored).length, fs.statSync(many.file).size < FILE_MAX], [COMMANDS_MAX, true])
    now += KEPT_MS + 1000
    many.record(project, 'npm test', 5000, 'ok')
    same('clock90: after ninety days they are gone', many.known(project).length, 0)
    const begun = performance.now()
    for (let i = 0; i < 200; i++) many.usual(project, 'cd /c/work && npm test 2>&1 | tail -40')
    const each = (performance.now() - begun) / 200
    check('clock90: looking a command up takes no time to speak of', each < 5, `${each.toFixed(2)} ms`)

    // ───────────── what an agent gets ─────────────
    const known = (label: string, mid: number, uses = 4, more: Partial<Known> = {}): Known => ({ label, uses, check: true, narrow: false, usual: { mid, hi: mid * 1.2, n: uses }, ...more })
    const all = [known('npm run typecheck', 14_000, 8), known('npm test', 840_000, 6), known('npm run build', 95_000), known('npm run lint', 30_000), known('vitest run src/a.test.ts', 9000, 8, { narrow: true }), known('git-thing', 30_000, 4, { check: false }), known('npm run test:e2e:every-browser', 600_000, 2)]
    const claude = timesLine(all, 'claude')
    const gpt = timesLine(all, 'chatgpt')
    check('clock90: the line is short', claude.length <= TIMES_MAX && gpt.length <= TIMES_MAX && claude.length > 60, `${claude.length} ${gpt.length}: ${claude}`)
    check('clock90: the longest and most used first, whole checks only', claude.indexOf('`npm test` (about 14 min)') === 'How long commands take here: '.length && !claude.includes('src/a') && !claude.includes('git-thing'), claude)
    check('clock90: each program hears how it goes on meanwhile', claude.includes('run_in_background') && !gpt.includes('run_in_background') && gpt.includes('yield time'), gpt)
    check('clock90: no advice when nothing is long', !timesLine([known('npm run typecheck', 14_000)], 'claude').includes('run_in_background'))

    // ───────────── one agent’s steps ─────────────
    const clocked = new CommandTimes(path.join(tmp, 'clock'))
    const clock = new StepClock(() => clocked)
    const took = (command: string): number | undefined => clocked.usual(project, command)?.usual.mid
    for (const n of [1, 2]) {
      clock.runs(`a${n}`, project, 'npm test', 1000)
      clock.answered('npm test', true, 61_000)
      clock.ended(`a${n}`, 'ok', false, false, 71_000)
    }
    same('clock90: waiting for the person’s OK is not running', took('npm test'), 10_000)
    clock.runs('b', project, 'npm run build', 0)
    clock.answered('npm run build', false, 5000)
    clock.ended('b', 'The person said no.', true, false, 6000)
    clock.runs('c', project, 'npm run build', 0)
    clock.ended('c', holdWords({ mid: 1, hi: 1, n: 2 }, 1), true, false, 9000)
    same('clock90: a refused or held command is no run', took('npm run build'), undefined)
    for (const id of ['d', 'e']) {
      clock.runs(id, project, 'cargo build', 0)
      clock.ended(id, id === 'd' ? 'Command running in background with ID: b1. Output is being written to x' : 'Command did not complete within its 120s timeout and was moved to the background (ID: b2)', false, false, 100)
      same(`clock90: a command left in the background is not over (${id})`, took('cargo build'), id === 'd' ? undefined : undefined)
      clock.jobEnded(id, 'ok', 300_000)
    }
    same('clock90: it ends when its job does', took('cargo build'), 300_000)
    for (const id of ['f', 'g']) { clock.runs(id, project, 'pytest', 0); clock.stopped(50_000) }
    check('clock90: what the person stopped took at least that long', clocked.usual(project, 'pytest')?.usual.atLeast && took('pytest') === 50_000)
    check('clock90: the row hears the usual time only past ten seconds', !!clock.runs('h', project, 'cargo build', 7)?.from && !clock.runs('i', project, 'git status', 7))
    clock.drop(true)

    // ───────────── before the command runs (Claude Code) ─────────────
    const asked: [string, number][] = []
    const options: Parameters<typeof warnSlow>[0] = { hooks: { PreToolUse: [] } }
    warnSlow(options, (command, ms) => { asked.push([command, ms]); return command === 'npm test' ? holdWords({ mid: 840_000, hi: 900_000, n: 3 }, ms) : undefined })
    const hook = options.hooks!.PreToolUse![0]!
    same('clock90: the hook looks at shell commands alone', hook.matcher, 'Bash|PowerShell')
    const call = async (tool_input: object): Promise<{ hookSpecificOutput?: { permissionDecision?: string; permissionDecisionReason?: string } }> =>
      (await hook.hooks[0]!({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input, tool_use_id: 'x', session_id: 's', transcript_path: '', cwd: project }, 'x', { signal: new AbortController().signal })) as never
    const held = await call({ command: 'npm test' })
    check('clock90: a command that outlasts the wait is refused with the reason', held.hookSpecificOutput?.permissionDecision === 'deny' && heldStep(held.hookSpecificOutput.permissionDecisionReason) && /about 14 min here, longer than the 2 min this call waits.*run_in_background/.test(held.hookSpecificOutput.permissionDecisionReason || ''), JSON.stringify(held))
    await call({ command: 'ls', timeout: 30_000 })
    await call({ command: 'ls', timeout: 9_000_000 })
    await call({ command: 'npm test', run_in_background: true })
    same('clock90: it is told the wait the call really has: 2 minutes unless set, 10 at most, none in the background', asked.map(([, ms]) => ms), [120_000, 30_000, 600_000])

    // A job's end is named to the app, with how it went.
    const events: { over?: unknown }[] = []
    const fake = { starters: new Map(), jobs: [] as unknown[], helpers: new Map(), inTurn: true, waking: null, terminal: { known: () => undefined }, emit: (e: { over?: unknown }) => events.push(e), helpersOpen: () => [] }
    const background = (ClaudeRuntime.prototype as unknown as { background(this: unknown, m: object): void }).background
    background.call(fake, { subtype: 'task_started', task_id: 'b1', tool_use_id: 'toolu_1' })
    background.call(fake, { subtype: 'background_tasks_changed', tasks: [{ task_id: 'b1', task_type: 'local_bash' }] })
    background.call(fake, { subtype: 'task_notification', task_id: 'b1', status: 'completed' })
    same('clock90: the program says which step’s job ended', events.at(-1)?.over, { by: 'toolu_1', how: 'ok' })

    // ───────────── in a chat ─────────────
    same('clock90: the demo has made-up times and writes none', [new DemoTimes(path.join(tmp, 'demo')).usual(project, 'npm test')?.usual.mid, fs.existsSync(path.join(tmp, 'demo'))], [130_000, false])
    const { hub } = await c.freshHub('clock90')
    const real = Date.now
    let skew = 0
    try {
      hub.contextInDemo = true
      hub['host'].projectMap = true
      const mine = new CommandTimes(path.join(tmp, 'hub'))
      hub['times'] = mine
      const lead = hub.lead()!
      const chat = hub.createChat({ cwd: project, title: 'Shop' })
      const turns: string[] = []
      let during: (s: Parameters<typeof hub.buildRuntime>[0]) => void = () => undefined
      const build = hub.buildRuntime.bind(hub)
      hub.buildRuntime = (s, r) => {
        const runtime = build(s, r)
        runtime.send = (input) => { turns.push(input.text); during(s); s.emit({ type: 'turn-end', status: 'done', resultText: 'Done', durationMs: 1 }) }
        return runtime
      }
      const say = async (text: string, then: typeof during = () => undefined): Promise<string> => {
        const n = turns.length
        during = then
        hub.send({ chatId: chat.id, to: lead.id, text })
        await c.until(`a reply to ${text}`, () => turns.length > n, 30_000)
        return turns[n]!
      }
      Date.now = () => real() + skew
      const shell = (s: Parameters<typeof hub.buildRuntime>[0], id: string, command: string, ms: number, more: { background?: boolean } = {}): void => {
        s.emit({ type: 'tool-start', id, name: 'Bash', input: { command, ...(more.background ? { run_in_background: true } : {}) } })
        skew += ms
        s.emit({ type: 'tool-end', id, output: more.background ? 'Command running in background with ID: b9' : '12 passed', isError: false })
      }
      const first = await say('Fix the discount bug in priceOf and run the tests', (s) => {
        shell(s, 's1', 'npm test', 840_000)
        shell(s, 's2', 'npm test', 850_000)
        shell(s, 's3', 'npm run build', 130_000, { background: true })
        s.emit({ type: 'background', helpers: [], jobs: [], over: { by: 's3', how: 'ok' } })
        shell(s, 's4', 'npm run build', 130_000)
      })
      check('clock90: nothing is said before there is something to say', !first.includes('project-times'))
      check('clock90: a session measures its own commands, in the background too', mine.usual(project, 'npm test')?.usual.mid! >= 840_000 && mine.usual(project, 'npm run build')?.usual.mid! >= 130_000, JSON.stringify(mine.known(project)))

      const words: (string | undefined)[] = []
      let shown: unknown
      const second = await say('Fix the rounding bug in the cart and run the tests again', (s) => {
        const host = s.runtimeHost()
        words.push(host.slowCommand!('npm test', 120_000), host.slowCommand!('npm test', 120_000), host.slowCommand!('cd . && npm run test | tail -3', 120_000), host.slowCommand!('npm run build', 600_000), host.slowCommand!('npm run lint', 1000), host.slowCommand!('npm run build', 120_000))
        s.emit({ type: 'tool-start', id: 's5', name: 'Bash', input: { command: 'npm test' } })
        const row = s.items.find((i) => i.id === 's5')
        shown = row?.kind === 'tool' && row.usual
        s.emit({ type: 'tool-end', id: 's5', output: words[0]!, isError: true })
      })
      check('clock90: the next request carries the usual times', /<project-times>\nHow long commands take here: `npm test` \(about 14 min\), `npm run build` \(about 2 min\)/.test(second), second.slice(-600))
      check('clock90: once and never twice, only past the wait, only what was measured', heldStep(words[0]) && words[1] === undefined && words[2] === undefined && words[3] === undefined && words[4] === undefined && heldStep(words[5]), JSON.stringify(words))
      check('clock90: the running row knows what is usual', (shown as { mid?: number; from?: number } | undefined)?.mid! >= 840_000 && !!(shown as { from?: number }).from, JSON.stringify(shown))
      same('clock90: the held step was not counted as a run', mine.known(project).find((k) => k.label === 'npm test')?.uses, 2)
      let again: string | undefined
      const third = await say('Fix the tax bug in the cart and run the tests once more', (s) => { again = s.runtimeHost().slowCommand!('npm test', 120_000) })
      check('clock90: a new turn hears it again, and the same times are not told twice', heldStep(again) && !third.includes('project-times'), third.slice(-300))
      // What is known of its tests (src/main/tests/book.ts) goes with it.
      const tests = path.join(hub.dataDir, 'project-tests.json')
      fs.writeFileSync(tests, '{}')
      hub.updateSettings({ projectMap: false })
      await c.until('what is known of its tests to be gone too', () => !fs.existsSync(tests))
      let off: string | undefined = 'unset'
      const fourth = await say('Fix the label bug in the cart and run the tests', (s) => { off = s.runtimeHost().slowCommand!('npm test', 120_000) })
      check('clock90: "Know my projects" off: nothing is said or held, and nothing is kept', off === undefined && !fourth.includes('project-times'))
    } finally {
      Date.now = real
      await hub.dispose()
    }
  } finally {
    times.flush()
    await c.pause(200)
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
