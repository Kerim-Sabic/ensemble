// Storage for agents: the temp folder their commands get, commands that wait while a drive is full, and where new
// projects go. All folders are made here, on drives of an invented size.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import { CodexWire } from '../../src/main/providers/codex-wire'
import { tempRoots } from '../../src/main/providers/claude-output'
import { projectNameOf } from '../../src/shared/storage'
import { FullNotes, holdBack, writesMuch } from '../../src/main/storage/hold'
import { seePart, withTemp } from '../../src/main/storage/temp'
import { newFolderTool } from '../../src/main/storage/tool'
import { DAY, drivesOf, engine, HOUR, link, MB, pass, picture, put, type Clocked } from './storage10-kit'
import type { Ctx } from './ctx'

const start = (): Clocked => ({ wall: 1_800_000_000_000, up: 40 * DAY })
const yard = (name: string): string => {
  const dir = path.join(os.tmpdir(), `ensemble-storage10-${name}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  return fs.realpathSync.native(dir)
}
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_(?!CEILING)/.test(k)))
const git = (cwd: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=Check', '-c', 'user.email=check@localhost', '-c', 'core.autocrlf=false', '-c', 'protocol.file.allow=always', ...a], { cwd, windowsHide: true, encoding: 'utf8', stdio: 'pipe', env })

export async function agents(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = yard('agents')
  const drive = path.join(root, 'drive')
  const data = path.join(drive, 'data')
  const temp = path.join(drive, 'temp')
  fs.mkdirSync(temp, { recursive: true })
  const clock = start()
  let owner: 'working' | 'open' | 'ended' = 'working'
  const size = 4000 * MB
  const { s } = engine(data, [{ root: drive, size }], clock, { temp, owner: () => owner })
  try {
    // ───── the environment ─────
    const dir = s.tempFor('chat-1')!
    check('a chat’s commands get a temp folder of their own, at once and with a short path', fs.statSync(dir).isDirectory() && dir.startsWith(path.join(temp, 'ensemble')) && dir.length - temp.length < 24, dir)
    same('the same one every time, another for another chat', [s.tempFor('chat-1') === dir, s.tempFor('chat-2') === dir], [true, false])
    const out = execFileSync(process.execPath, ['-p', 'require("os").tmpdir()'], { env: withTemp({ ...(process.env as Record<string, string>), Temp: 'x' }, dir), encoding: 'utf8' }).trim()
    same('a program started with it finds it as the computer’s temp folder', path.resolve(out), dir)
    same('without one the environment stays as it is', withTemp({ TEMP: 'a', X: '1' }), { TEMP: 'a', X: '1' })
    const was = CodexWire.launch
    let got: Record<string, string> = {}
    CodexWire.launch = (_exe, e) => {
      got = e
      return spawn(process.execPath, ['-e', '0'], { windowsHide: true })
    }
    try {
      await new CodexWire('x', null, { note: () => undefined, ask: () => undefined as never, gone: () => undefined }, dir).ended
    } finally {
      CodexWire.launch = was
    }
    same('ChatGPT’s program is started with it', [got.TEMP ?? got.TMPDIR, got.TMP ?? got.TMPDIR], [dir, dir])
    check('what a running command prints is looked for there too', tempRoots({}, dir).some((r) => r.startsWith(dir)) && tempRoots({}, dir).length === tempRoots({}).length + 1)
    if (process.platform === 'win32') {
      fs.writeFileSync(path.join(root, 'plain'), 'x')
      const no = engine(path.join(root, 'd2'), [{ root, size }], clock, { temp: path.join(root, 'plain') })
      same('where it cannot be made nothing is changed', no.s.tempFor('chat-1'), undefined)
      fs.mkdirSync(path.join(root, 'away'))
      fs.mkdirSync(path.join(root, 'linked'))
      link(path.join(root, 'away'), path.join(root, 'linked', 'ensemble'))
      const led = engine(path.join(root, 'd3'), [{ root, size }], clock, { temp: path.join(root, 'linked') })
      check('nor behind a link', led.s.tempFor('chat-1') === undefined && !fs.readdirSync(path.join(root, 'away')).length)
      await no.s.dispose()
      await led.s.dispose()
    }

    // ───── what goes, piece by piece ─────
    put(dir, 'old-build/out.bin', 3 * MB)
    put(dir, 'cache/a.bin', 2 * MB)
    put(dir, 'claude/C--shop/one/tasks/x.output', 'old words')
    put(dir, 'claude/C--shop/two/tasks/y.output', 'new words')
    put(dir, 'note.txt', 'x')
    put(dir, 'playwright_chromiumdev_profile-abc/Default/Login Data', 'made by a test')
    put(dir, 'keep/.env', 'KEY=1')
    put(dir, 'keep2/data.sqlite', 'rows')
    // A downloaded project: untouched, with a change, with a commit nobody has, and one that is only here.
    const far = path.join(root, 'far')
    fs.mkdirSync(far)
    git(far, 'init', '-q', '-b', 'main')
    put(far, 'a.txt', 'a')
    put(far, 'test/key.pem', 'a sample')
    git(far, 'add', '-A')
    git(far, 'commit', '-q', '-m', 'one')
    for (const n of ['clone', 'clone-changed', 'clone-commit', 'clone-back', 'clone-stash', 'clone-local']) {
      git(dir, 'clone', '-q', far, n)
      if (n !== 'clone-local') git(path.join(dir, n), 'remote', 'set-url', 'origin', 'https://example.invalid/shop.git')
    }
    put(dir, 'clone-changed/b.txt', 'mine')
    for (const n of ['clone-commit', 'clone-back']) {
      put(dir, `${n}/a.txt`, 'changed')
      git(path.join(dir, n), 'commit', '-qam', 'two')
    }
    git(path.join(dir, 'clone-back'), 'reset', '-q', '--hard', 'HEAD~1')
    put(dir, 'clone-stash/a.txt', 'changed')
    git(path.join(dir, 'clone-stash'), 'stash')
    git(dir, 'init', '-q', '--bare', 'bare')
    const outside = path.join(root, 'outside')
    put(outside, 'film.bin', 1 * MB)
    link(outside, path.join(dir, 'link-out'))
    const picked = picture(outside)

    await s.tick()
    pass(clock, 13 * DAY)
    put(dir, 'cache/b.bin', 10)
    put(dir, 'claude/C--shop/two/tasks/y.output', 'new words, more')
    await s.tick()
    check('nothing goes in the first two weeks of a chat', fs.existsSync(path.join(dir, 'old-build')))
    pass(clock, 2 * DAY)
    await s.tick()
    const left = (): string[] => fs.readdirSync(dir).sort()
    same('then what nobody touched goes, by itself, also while the chat works: leftovers, a test’s browser, an untouched download', left(), ['bare', 'cache', 'claude', 'clone-back', 'clone-changed', 'clone-commit', 'clone-local', 'clone-stash', 'keep', 'keep2'])
    same('a conversation’s folder goes for itself, the one in use stays', fs.readdirSync(path.join(dir, 'claude/C--shop')), ['two'])
    same('a link goes, what it leads to does not', picture(outside), picked)
    check('why the others stay is known', s.view().desk.find((e) => e.dir === dir)!.parts!.filter((p) => p.why).length === 8, JSON.stringify(s.view().desk.find((e) => e.dir === dir)!.parts))
    check('and what went is written down for the person', s.view().did.length === 1 && s.view().did[0].bytes >= 3 * MB, JSON.stringify(s.view().did))
    owner = 'ended'
    for (const x of left()) if (!['cache', 'claude'].includes(x)) fs.rmSync(path.join(dir, x), { recursive: true, force: true })
    pass(clock, 2 * HOUR)
    await s.tick()
    pass(clock, 2 * DAY)
    await s.tick()
    pass(clock, 2 * HOUR)
    await s.tick()
    check('once the chat is gone the rest goes after a day, and the folder with it', !fs.existsSync(path.dirname(dir)) && !s.view().desk.some((e) => e.dir === dir), JSON.stringify(s.view().desk))

    // ───── cut off in the middle ─────
    for (const step of ['aside', 'deleting']) {
      const again = s.tempFor(`cut-${step}`)!
      put(again, 'work/a.bin', 5000)
      put(again, 'work/deep/b.bin', 5000)
      await s.tick()
      pass(clock, 2 * DAY)
      const copy = path.join(root, `cut-${step}`)
      s.between = (at) => {
        // The state of the disk at this very moment, as a crash would leave it.
        if (at === step && !fs.existsSync(copy)) fs.cpSync(drive, copy, { recursive: true, filter: (x) => !x.includes('room-for-saving') })
      }
      await s.tick()
      s.between = undefined
      const saved = path.join(copy, 'data', 'storage.json')
      fs.writeFileSync(saved, fs.readFileSync(saved, 'utf8').replaceAll(JSON.stringify(drive).slice(1, -1), JSON.stringify(copy).slice(1, -1)))
      fs.rmSync(`${saved}.bak`, { force: true })
      const at = again.replace(drive, copy)
      const state = JSON.parse(fs.readFileSync(saved, 'utf8'))
      check(`the crash was at “${step}”`, JSON.stringify(state).includes(`"step":"${step}"`) && !fs.existsSync(path.join(at, 'work')))
      const next = engine(path.join(copy, 'data'), [{ root: copy, size }], clock, { temp: path.join(copy, 'temp') })
      ;(next.s as unknown as { owner: string }).owner = (s as unknown as { owner: string }).owner
      await next.s.recover()
      const rest = fs.readdirSync(path.dirname(at)).filter((x) => x.startsWith('gone-'))
      if (step === 'aside') check('only moved: it is back, whole', fs.statSync(path.join(at, 'work/deep/b.bin')).size === 5000 && !rest.length, JSON.stringify(rest))
      else check('being deleted: it is finished', !fs.existsSync(path.join(at, 'work')) && !rest.length, JSON.stringify(rest))
      await next.s.dispose()
    }
    // Changed between the look and the move.
    {
      const at = s.tempFor('late')!
      put(at, 'work/a.bin', 5000)
      await s.tick()
      pass(clock, 2 * DAY)
      s.between = (step, gone) => void (step === 'aside' && fs.existsSync(path.join(gone, 'a.bin')) && fs.writeFileSync(path.join(gone, 'late.txt'), 'just now'))
      await s.tick()
      s.between = undefined
      check('something written at the last moment brings it back', fs.readFileSync(path.join(at, 'work/late.txt'), 'utf8') === 'just now' && fs.existsSync(path.join(at, 'work/a.bin')))
      // The folder on the way became a link to somebody else's.
      put(at, 'claude/p/s/x.txt', 'x')
      await s.tick()
      const others = path.join(root, 'others')
      put(others, 's/x.txt', 'theirs')
      fs.rmSync(path.join(at, 'claude/p'), { recursive: true })
      link(others, path.join(at, 'claude/p'))
      pass(clock, 5 * DAY)
      await s.tick()
      check('a folder on the way that became a link leads nowhere', fs.readFileSync(path.join(others, 's/x.txt'), 'utf8') === 'theirs')
      if (process.platform === 'win32') {
        put(at, 'open/a.bin', 5000)
        const h = fs.openSync(path.join(at, 'open/a.bin'), 'r')
        await s.tick()
        pass(clock, 5 * DAY)
        await s.tick()
        check('what a program has open stays', fs.existsSync(path.join(at, 'open/a.bin')))
        fs.closeSync(h)
      }
    }
    check('a link itself is looked at, not where it leads', (await seePart((() => { const l = path.join(root, 'l'); link(outside, l); return l })())).bytes === 0)
  } finally {
    await s.dispose()
  }
}

export async function holding(c: Ctx): Promise<void> {
  const { check, same } = c
  const much = ['npm ci', 'cd app && npm run build', 'ffmpeg -i a.mp4 b.mp4', '"C:/Program Files/nodejs/node.exe" build.mjs', 'git clone https://x/y', 'git -C x checkout main', 'FOO=1 cargo build --release', 'cat a | tee b', 'curl -LO https://x/big.iso', 'python make.py; ls']
  const little = ['ls -la', 'git status', 'git -C "a b" log -3', 'rm -rf dist && df -h', 'npm cache clean --force', 'docker builder prune -f', 'Remove-Item -Recurse x', 'grep -rn "npm install" src | head', 'cargo clean', 'pwd', 'cat package.json | jq .name']
  same('what may write a lot is told from what only reads or makes room', [much.filter((x) => !writesMuch(x)), little.filter(writesMuch)], [[], []])

  const root = yard('holding')
  const drive = path.join(root, 'drive')
  const clock = start()
  const size = 1000 * MB
  const drives = [{ root: drive, size }]
  put(drive, 'work/film.bin', 1)
  const { s, said } = engine(path.join(root, 'data'), drives, clock)
  try {
    const t0 = performance.now()
    same('with room a command is not held', await s.untilRoom([path.join(drive, 'work')]), undefined)
    check('and hardly waits for the answer', performance.now() - t0 < 100)
    drives[0].size = 100 * MB
    put(drive, 'others/film.bin', 98 * MB)
    const heard: string[] = []
    const options = {} as Options
    holdBack(options, (signal) => s.untilRoom([path.join(drive, 'work')], { signal, say: (w) => void heard.push(w), every: 20 }))
    const hook = options.hooks!.PreToolUse![0].hooks[0]
    const run = (command: string, signal = new AbortController().signal): Promise<{ went?: true; out: unknown }> => hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } } as never, 'id', { signal }).then((out) => ({ out }))
    let went = false
    const held = Promise.all([run('npm run build'), run('npm test')]).then((r) => ((went = true), r))
    await c.until('the first sentence', () => heard.length > 2)
    check('on a full drive the next big command waits', !went)
    same('what makes room is never held', (await run('rm -rf others')).out, {})
    check('the person is told once, whatever number waits', said.filter((x) => /are waiting/.test(x)).length === 1 && /^“?.*full \(\d+(\.\d)? MB left\), so commands that write a lot are waiting\. They go on by themselves once there is room\.$/.test(said.find((x) => /waiting/.test(x))!), JSON.stringify(said))
    check('the chat shows what it waits for', /^Waiting for room: .* left\. It goes on by itself\.$/.test(heard[0]), heard[0])
    fs.rmSync(path.join(drive, 'others'), { recursive: true })
    const r = await held
    same('it goes on by itself once there is room', r.map((x) => x.out), [{}, {}])
    // Stopped by the person.
    put(drive, 'others/film.bin', 98 * MB)
    const stop = new AbortController()
    const n = heard.length
    const stopped = run('npm run build', stop.signal)
    await c.until('it waits', () => heard.length > n)
    stop.abort()
    same('Stop ends the wait', (await stopped).out, {})
    // Nobody makes room for hours.
    const long = s.untilRoom([path.join(drive, 'work')], { say: () => pass(clock, HOUR), every: 5 })
    // Programs without such a question are told in the running reply: once, and never in the middle of a step.
    const notes = new FullNotes(() => s.fullNote([path.join(drive, 'work')]))
    const given: string[] = []
    let inStep = true
    const who = { key: 'c:x', chatId: 'c', nudge: (t: string) => !inStep && given.push(t) > 0 }
    const begins = (command: string): Promise<void> => notes.step(who, { type: 'tool-start', name: 'Bash', input: { command } })
    await begins('git status')
    await begins('npm run build')
    same('ChatGPT, Gemini and Grok: nothing is said into a step', given.length, 0)
    inStep = false
    await notes.step(who, { type: 'tool-end' })
    await begins('npm ci')
    await notes.step(who, { type: 'tool-end' })
    check('after it they are told once that the drive is full', given.length === 1 && /is full, only .* left\..*delete nothing to make room/.test(given[0]), JSON.stringify(given))
    drives[0].size = 1000 * MB
    await begins('npm ci')
    drives[0].size = 100 * MB
    await begins('npm ci')
    same('and again only when there was room in between', given.length, 2)
    check('after hours it is told in words that it was not run', /^Not run: .* has only .* left and nobody made room for hours\./.test((await long) || ''))
    const gone = engine(path.join(root, 'data2'), [], clock)
    same('a drive that cannot be asked holds nothing up', await gone.s.untilRoom(['q:\\x']), undefined)
    await gone.s.dispose()
  } finally {
    await s.dispose()
  }
  // Its own finished things go first, and nobody has to wait.
  const own = path.join(root, 'own')
  const two = engine(path.join(own, 'data'), [{ root: own, size: 100 * MB }], clock)
  try {
    const p = await two.s.place({ kind: 'temporary', name: 'old', chatId: 'gone' })
    if (!p.ok) throw new Error(p.why)
    put(p.dir, 'a.bin', 60 * MB)
    await two.s.tick()
    put(own, 'others/film.bin', 38 * MB)
    const heard: string[] = []
    const leave = new AbortController()
    await two.s.untilRoom([own], { say: () => leave.abort(), signal: leave.signal, every: 5 })
    check('within its days it stays, and the sentence about the waiting names it', fs.existsSync(p.dir) && two.said.some((x) => /are waiting\..*“old” \(60 MB\) is temporary work kept for 3 more days, as promised\. To let it go now, open Settings/.test(x)), JSON.stringify(two.said))
    // Longer than the three days it was promised.
    pass(clock, 4 * DAY)
    same('a drive that Ensemble can clean itself holds nobody up', [await two.s.untilRoom([own], { say: (w) => void heard.push(w) }), heard.length, fs.existsSync(p.dir)], [undefined, 0, false])
  } finally {
    await two.s.dispose()
  }
}

export async function folders(c: Ctx): Promise<void> {
  const { check, same } = c
  same('a wish becomes a name a person would give', [
    'Make a one-page website for a small flower shop: what it sells, three prices, the opening hours.',
    'Write a one-page plan for opening a weekend market stall: what to do first',
    'Make a spreadsheet that adds up what a household spends in a month',
    'can you build me a chess clock app',
    'Napravi mi web stranicu za cvjećaru',
    'Fix the login',
    'https://example.com/a?b=c',
    '???', '', 'please make it',
  ].map(projectNameOf), ['flower-shop-website', 'weekend-market-stall-plan', 'household-spends-month-spreadsheet', 'chess-clock-app', 'cvjecaru-stranicu', 'fix-login', '', '', '', ''])
  const root = yard('folders')
  const home = path.join(root, 'home')
  const clock = start()
  const make = (known: string[], h = home): ReturnType<typeof engine> => engine(path.join(root, 'data'), [{ root, size: 5000 * MB }], clock, { home: h, folders: () => known })
  const at = (...x: string[]): string => path.join(home, ...x)
  for (const x of ['work/shop', 'work/Bakery-Website', 'work/tax-tool', 'loose', 'other/one']) put(at(x), 'package.json', '{}')
  const known = [home, at('loose'), at('work', 'shop'), at('work', 'tax-tool-wt-t12'), at('other', 'one'), at('work', 'tax-tool'), path.join(root, 'data', 'work', '0123456789', 'x')]
  const { s } = make(known)
  try {
    same('new projects go where most of the others are, not into the home folder', await s.projectsAt(), at('work'))
    const a = await s.project({ name: 'New website for my Flower Garden 2026 (final)' })
    same('under a tidy name', a, { ok: true, dir: at('work', 'website-flower-garden'), existed: false })
    same('asked again in other words it is the same folder', await s.project({ name: 'the flower garden website' }), { ok: true, dir: at('work', 'website-flower-garden'), existed: true })
    same('a project nobody opened here yet is found beside the others', await s.project({ name: 'website bakery' }), { ok: true, dir: at('work', 'Bakery-Website'), existed: true })
    same('and one that lies somewhere else by what the app knows', await s.project({ name: 'Loose' }), { ok: true, dir: at('loose'), existed: true })
    same('a task’s copy is not the project', await s.project({ name: 'tax tool' }), { ok: true, dir: at('work', 'tax-tool'), existed: true })
    const both = await Promise.all([s.project({ name: 'chess club' }), s.project({ name: 'Chess Club' }), s.project({ name: 'club chess' })])
    same('three agents at once get one folder', [new Set(both.map((x) => x.ok && x.dir)).size, both.filter((x) => x.ok && !x.existed).length], [1, 1])
    same('names that say nothing, or that Windows keeps for itself, get a plain one', [path.basename((await s.project({ name: 'new folder (2)' }) as { dir: string }).dir), path.basename((await s.project({ name: '..\\..\\con' }) as { dir: string }).dir)], ['2', 'project'])
    // From the menu on a new chat: named first, made on the press, and gone again when nobody ever used it.
    const seen = await s.project({ name: 'paper planes', look: true, draft: true })
    same('looking makes nothing', [seen, fs.existsSync(at('work', 'paper-planes'))], [{ ok: true, dir: at('work', 'paper-planes'), existed: false }, false])
    for (const name of ['paper planes', 'kite plans', 'boat plans']) await s.project({ name, draft: true })
    put(at('work', 'kite-plans'), 'notes.txt', 'x')
    known.push(at('work', 'boat-plans'))
    await s.tick()
    check('it stays the first day', fs.existsSync(at('work', 'paper-planes')))
    pass(clock, 25 * HOUR)
    await s.tick()
    same('after a day only the empty one that no chat works in is gone', ['paper-planes', 'kite-plans', 'boat-plans'].map((x) => fs.existsSync(at('work', x))), [false, true, true])
    const tool = newFolderTool(() => s, () => ({ chatId: 'chat' }))
    check('the tool says what is there already', /^This project has a folder already: .*shop\nWork there\./.test(String(await tool.run({ kind: 'project', name: 'shop' }))))
    check('and gives a place for big things that ends by itself', /^Made: .*film-export\nIt is deleted by itself about 3 days after/m.test(String(await tool.run({ kind: 'big', name: 'film export', mb: 100 }))))
    check('nothing was made in the home folder itself', fs.readdirSync(home).sort().join() === "loose,other,work")
  } finally {
    await s.dispose()
  }
  const h2 = path.join(root, 'home2')
  for (const x of ['Projects/MyShop', 'Projects/TaxTool', 'Projects/ChessClub']) put(path.join(h2, x), 'package.json', '{}')
  put(path.join(h2, 'src/readme'), 'x', 'x')
  const b = make([h2, path.join(h2, 'a')], h2)
  same('with every known project loose in the home folder it is the usual folder, in the style of the names there', await b.s.project({ name: 'bakery website' }), { ok: true, dir: path.join(h2, 'Projects', 'BakeryWebsite'), existed: false })
  await b.s.dispose()
  const h3 = path.join(root, 'home3')
  fs.mkdirSync(h3)
  const d = make([], h3)
  same('a new computer gets a “Projects” folder', await d.s.project({ name: 'bakery website' }), { ok: true, dir: path.join(h3, 'Projects', 'bakery-website'), existed: false })
  await d.s.dispose()
}
