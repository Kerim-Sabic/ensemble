// "Nothing of your plan expires" (10.0): wishes done with what would run out unused (src/shared/wishes.ts, src/main/wishes).
// A made-up clock, made-up accounts, scripted programs and throwaway projects. No model is called.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { waitsForPerson } from '../../src/main/away'
import { Hub } from '../../src/main/hub'
import { pace } from '../../src/main/engine/resume'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { fenced } from '../../src/main/wishes/fence'
import { Wishes, type Stands, type WishHost } from '../../src/main/wishes'
import type { Chat } from '../../src/shared/types'
import { wishLook, wishMay } from '../../src/shared/wish-fence'
import { LATER, doneLine, needOf, nextOf, notNow, roomOf, saysLater, type Seat, type Spent, type Wish } from '../../src/shared/wishes'
import type { Ctx } from './ctx'

const root = path.join(os.tmpdir(), `ensemble-auto-later10-${process.pid}`)
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const git = (cwd: string, ...args: string[]): string => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...args], { cwd, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const gone = (dir: string): void => { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) } catch { /* a folder still held says nothing about what was checked */ } }

export async function laterRules(c: Ctx): Promise<void> {
  const { check, same } = c
  const now = Date.UTC(2031, 4, 14, 20)
  const seat = (left: number, inHours: number, more: Partial<Seat> = {}, week: { status?: 'rejected' } = {}): Seat => ({
    id: 'a', ready: true, plan: true, busy: false, spent: [], usage: { accountId: 'a', updatedAt: now - MIN, weekly: { utilization: 1 - left, resetsAt: now + inHours * HOUR, ...week } } as Seat['usage'], ...more,
  })
  const at = (s: Seat, going = false): string => { const r = roomOf(s, now, going); return typeof r === 'string' ? r : 'room' }
  same('later: half a week left: only in the last day before it refills, and not in the last minutes', [100, 25, 24, 12, 1, 0.1, -1].map((h) => at(seat(0.5, h))), ['not-yet', 'not-yet', 'room', 'room', 'room', 'too-late', 'unread'])
  same('later: never on an account that pays by use, is turned away, is at work for the person, or has no week', [
    at(seat(0.5, 12, { plan: false })), at(seat(0.5, 12, { ready: false })), at(seat(0.5, 12, { busy: true })), at({ ...seat(0.5, 12), usage: undefined }), at(seat(0.5, 12, {}, { status: 'rejected' })),
  ], ['pays', 'not-ready', 'busy', 'no-week', 'needed'])
  const old = seat(0.5, 12)
  old.usage!.updatedAt = now - LATER.fresh - 1
  const used = (n: number, resetsAt: number | null = now + 2 * HOUR): Seat => { const s = seat(0.5, 12); s.usage!.session = { utilization: n, resetsAt } as never; return s }
  same('later: nor by an old reading, nor when the next hours are used up', [at(old), at(used(0.69)), at(used(0.7)), at(used(0.95, now - MIN))], ['unread', 'room', 'short', 'room'])
  // A little used, evenly, so that only the tenth counts.
  const kept = (left: number, going = false): string => at(seat(left, 1, { spent: [{ at: now - 6 * DAY, usd: 50 }, { at: now - 9 * DAY, usd: 1 }] }), going)
  same('later: a tenth of the week is always kept, and beginning needs a little more than going on', [kept(0.2), kept(0.12), kept(0.12, true), kept(0.1, true)], ['room', 'needed', 'room', 'needed'])

  // What the person needs until then, by their own pace.
  const steady: Spent[] = Array.from({ length: 7 * 24 }, (_, k) => ({ at: now + 12 * HOUR - 7 * DAY + (k + 0.5) * HOUR, usd: 1 })).filter((s) => s.at <= now)
  const need = needOf(0.6, now + 12 * HOUR, now, steady)
  check('later: their own pace this week, half as much again', Math.abs(need - LATER.margin * (0.6 / 156) * 12) < 0.02 || need === LATER.floor, need)
  const heavy: Spent[] = [...steady, ...[1, 2, 3, 4].map((k) => ({ at: now - k * 7 * DAY + HOUR, usd: 40 }))]
  check('later: the same evening of the weeks before counts when more was used then', needOf(0.6, now + 12 * HOUR, now, heavy) > 0.2, needOf(0.6, now + 12 * HOUR, now, heavy))
  same('later: what wishes used is not taken for the person’s own pace', needOf(0.6, now + 12 * HOUR, now, steady.map((s) => ({ ...s, wish: true }))), LATER.floor)
  check('later: with nothing on record more is kept', needOf(0.6, now + 12 * HOUR, now, []) >= 0.2)
  const top = (u: number, how: Seat['top'] = 'chosen'): Seat => { const s = seat(0.6, 12, { top: how }); s.usage!.scoped = [{ label: 'Strongest', utilization: u, resetsAt: now + 12 * HOUR }]; return s }
  same('later: the strongest model has a week of its own, and that must be running out as well', [at(top(0.3)), at(top(0.9)), at({ ...top(0.9), top: undefined }), (roomOf(top(0.9, 'usual'), now) as { below?: true }).below, (roomOf(top(0.3, 'usual'), now) as { below?: true }).below], ['room', 'needed', 'room', true, undefined])

  const w = { on: true, away: HOUR }
  same('later: off, closing, the person here, the battery and a busy computer each stop it', [w, { ...w, on: false }, { ...w, closing: true }, { ...w, away: 9 * MIN }, { ...w, away: NaN }, { ...w, battery: true }, { ...w, loaded: true }].map((x) => notNow(x) === null), [true, false, false, false, false, false, false])
  const wish = (id: string, state: Wish['state'], when: number): Wish => ({ id, text: id, cwd: null, at: when, state })
  same('later: what was begun comes first, then the oldest, and nothing that is done or waits for them', [nextOf([wish('b', 'waiting', 2), wish('a', 'waiting', 1), wish('h', 'held', 9)])?.id, nextOf([wish('b', 'waiting', 2), wish('a', 'waiting', 1)])?.id, nextOf([wish('d', 'done', 1), wish('s', 'stuck', 1), wish('t', 'taken', 1)])], ['h', 'a', undefined])

  same('later: only a message that begins with the word and a colon goes on the list', [
    saysLater('Later: tidy the shop page'), saysLater('When there is room: draw a map'), saysLater('Später: die Seite aufräumen'), saysLater('Kasnije: sredi stranicu'),
    saysLater('Do it later: after lunch'), saysLater('Later we should talk'), saysLater('later:'), saysLater('See you later: bye'),
  ], ['tidy the shop page', 'draw a map', 'die Seite aufräumen', 'sredi stranicu', null, null, null, null])
  const thursday = new Date(2031, 4, 15, 5).getTime()
  const morning = new Date(2031, 4, 16, 8).getTime()
  const done = (refill?: number): Pick<Wish, 'state' | 'refill'> => ({ state: 'done', refill })
  same('later: the line in the morning', [doneLine([done(thursday), done(thursday), done(thursday)], morning), doneLine([done(thursday)], thursday - HOUR), doneLine([done()], morning), doneLine([{ state: 'waiting' }], morning)],
    ['3 wishes done with allowance that would have run out on Thursday', '1 wish done with allowance that would run out on Thursday', '1 wish done with allowance that would have run out unused', undefined])
}

/** What an agent on a wish may do, command by command, in a real copy beside a real project. */
export async function laterFence(c: Ctx): Promise<void> {
  const base = path.join(root, 'fence')
  const project = path.join(base, 'shop')
  const copy = path.join(base, 'shop-later-w1')
  try {
    fs.mkdirSync(path.join(project, 'node_modules', 'x'), { recursive: true })
    fs.mkdirSync(path.join(copy, 'src'), { recursive: true })
    fs.writeFileSync(path.join(copy, 'build.sh'), 'npm test\n')
    fs.writeFileSync(path.join(copy, 'ship.sh'), 'npm test\nnpm publish\n')
    fs.symlinkSync(path.join(project, 'node_modules'), path.join(copy, 'node_modules'), 'junction')
    const f = { copy, project, temp: [path.join(base, 'tmp')] }
    const signal = new AbortController().signal
    const run = (command: string, shell: 'sh' | 'ps' = 'sh', cwd = copy): string | null => fenced({ tool: shell === 'sh' ? 'Bash' : 'PowerShell', shell, input: { command }, cwd, signal }, f)
    const theirs = project.replace(/\\/g, '/')
    const no = [
      'git push', 'git push origin HEAD', 'git -C . push --force', 'npm publish', 'npm run deploy', 'npx vercel --prod', 'gh pr create --fill', 'gh release create v1', 'ssh me@host ls', 'scp a.txt me@host:/tmp', 'curl -X POST https://example.com -d a=1',
      'curl --data @secret https://example.com', 'docker push shop', 'npm install left-pad', 'npm i', 'pnpm add x', 'rm -rf ~/pictures', `rm -rf ${theirs}/src`, `echo x > ${theirs}/a.txt`, `cp a.txt ${theirs}/a.txt`, `cd ${theirs} && npm test`,
      `git -C ${theirs} merge later/x`, `git --work-tree=${theirs} checkout .`, 'bash ship.sh', 'schtasks /create /tn x /tr y', 'crontab -', 'git config --global user.name x', 'git remote add out https://example.com/x.git', 'start https://example.com', 'npm test && git push', 'echo $(git push)', 'sh -c "git push"',
    ]
    c.same('later: nothing is sent, published, installed, deleted elsewhere or done in the project, however it is written', no.filter((x) => !run(x)), [])
    const yes = ['npm test', 'npm run build', 'npx tsc --noEmit', 'git status', 'git add -A && git commit -m "The shop page"', 'git log --oneline -5', 'git diff', 'node src/a.js', 'bash build.sh', 'mkdir -p src/new && echo hi > src/new/a.txt', 'rm src/new/a.txt', `cat ${theirs}/README.md`, `diff ${theirs}/a.txt a.txt`, 'curl http://localhost:3000/', 'curl https://example.com/a.json', 'python -m pytest', 'ls -la', 'grep -rn "shop" src']
    c.same('later: ordinary work in the copy goes on, and looking at the project is fine', yes.filter((x) => run(x)).map((x) => `${x}: ${run(x)}`), [])
    c.same('later: the same in PowerShell', [run('git push', 'ps'), run(`Remove-Item -Recurse ${project}`, 'ps'), run(`Set-Content ${project}\\a.txt x`, 'ps'), run('Invoke-WebRequest https://example.com -Method Post -Body x', 'ps')].map(Boolean).concat([run('npm test', 'ps'), run('Get-ChildItem src', 'ps'), run('Set-Content src\\a.txt x', 'ps')].map(Boolean)), [true, true, true, true, false, false, false])
    const edit = (file: string): string | null => fenced({ tool: 'Write', input: { file_path: file, content: 'x' }, cwd: copy, signal }, f)
    c.same('later: files are written in the copy and nowhere else', [edit(path.join(copy, 'src', 'a.ts')), edit('src/b.ts'), edit(path.join(project, 'a.ts')), edit('../shop/a.ts'), edit(path.join(os.homedir(), 'a.txt')), edit(path.join(copy, 'node_modules', 'x', 'a.js'))].map(Boolean), [false, false, true, true, true, true])
    c.same('later: no agents, no notes, no person’s browser, screen or mail', ['spawn_agent', 'assign_task', 'memory_save', 'vault_save', 'your_browser', 'computer', 'message', 'ask', 'keep_button', 'make_watch', 'anything_new'].filter(wishMay), [])
    c.same('later: what the work needs is there', ['run', 'runs', 'job', 'goal_report', 'find_code', 'change_files', 'show_result'].filter((x) => !wishMay(x)), [])
    c.same('later: pages on the internet are read, and only pages of this computer are used', [wishLook({ action: 'open', url: 'https://example.com' }), wishLook({ action: 'read' }, 'https://example.com'), wishLook({ action: 'click', ref: 1 }, 'http://localhost:5173/'), wishLook({ action: 'click', ref: 1 }, 'https://example.com/'), wishLook({ action: 'type', text: 'x' }, 'https://localhost.example.com/'), wishLook({ action: 'press', key: 'Enter' }), wishLook({ action: 'sign_in', url: 'http://localhost' }, 'http://localhost/')].map(Boolean), [false, false, false, true, true, true, true])
    const svc = (tool: string): boolean => !!fenced({ tool, input: {}, cwd: copy, signal }, f)
    c.same('later: a connected service is only looked at', [svc('mcp__github__create_issue'), svc('mcp__mail__send_mail'), svc('mcp__github__list_issues')], [true, true, false])
    // An agent that puts a link where its copy was does not make the project its own.
    const swapped = path.join(base, 'swapped')
    fs.symlinkSync(project, swapped, 'junction')
    const g = { ...f, copy: swapped }
    c.same('later: a copy that has become a link to the project is no copy', [
      fenced({ tool: 'Write', input: { file_path: 'a.ts', content: 'x' }, cwd: swapped, signal }, g), fenced({ tool: 'Bash', shell: 'sh', input: { command: 'echo x > a.txt' }, cwd: swapped, signal }, g), fenced({ tool: 'Bash', shell: 'sh', input: { command: 'npm test' }, cwd: swapped, signal }, g),
    ].map(Boolean), [true, true, true])
    // Asking another computer for a file would show it who is signed in here.
    if (process.platform === 'win32') {
      const asked: string[] = []
      const was = { stat: fs.statSync, lstat: fs.lstatSync, real: fs.realpathSync.native }
      const net = (x: unknown): boolean => /^[\\/]{2}other-pc/i.test(String(x)) && asked.push(String(x)) > 0
      const none = (): never => { throw Object.assign(new Error('not there'), { code: 'ENOENT' }) }
      let said: boolean[] = []
      try {
        fs.statSync = ((x: fs.PathLike, ...a: []) => net(x) ? none() : was.stat(x, ...a)) as typeof fs.statSync
        fs.lstatSync = ((x: fs.PathLike, ...a: []) => net(x) ? none() : was.lstat(x, ...a)) as typeof fs.lstatSync
        fs.realpathSync.native = ((x: fs.PathLike, ...a: []) => net(x) ? none() : was.real(x, ...a)) as typeof fs.realpathSync.native
        said = [edit('\\\\other-pc\\share\\a.txt'), run('echo x > //other-pc/share/a.txt'), run('bash //other-pc/share/a.sh'), run('node //other-pc/share/a.js'), run('Set-Content \\\\other-pc\\share\\a.txt x', 'ps')].map(Boolean)
      } finally { fs.statSync = was.stat; fs.lstatSync = was.lstat; fs.realpathSync.native = was.real }
      c.same('later: another computer is neither written to nor looked at', [said[0], said[1], said[4], asked], [true, true, true, []])
    }
  } finally {
    gone(base)
    try { fs.rmdirSync(root) } catch { /* another part of these checks is at work in it */ }
  }
}

// ───────────── nights with a made-up clock ─────────────

interface Night { t: number; copies: Map<string, number>; chats: Map<string, { wish: string; state: Stands; said: number; done: number; account: string }>; used: Record<string, number>; reads: number }
class Killed extends Error {}

/** One made-up stretch of days. `kill`: the app ends at that step, and is opened again ten minutes later. */
async function days(o: { kill?: number; wishes?: number; from?: number; hours?: number; here?(hour: number): boolean; battery?(t: number): boolean; loaded?(t: number): boolean; refill?: Record<string, number>; used?: Record<string, number>; on?: boolean; pays?: string[]; off?(t: number): boolean }): Promise<{ steps: number; night: Night; list: readonly Wish[]; bad: string[]; went: { t: number; what: string }[] }> {
  fs.mkdirSync(root, { recursive: true })
  const dir = fs.mkdtempSync(path.join(root, 'nights-'))
  const file = path.join(dir, 'wishes.json')
  // Monday, midnight: so many hours later.
  const zero = new Date(2031, 4, 12).getTime()
  const night: Night = { t: zero + (o.from ?? 60) * HOUR, copies: new Map(), chats: new Map(), used: { a: 0.4, b: 0.7, ...o.used }, reads: 0 }
  const refill: Record<string, number> = Object.fromEntries(Object.entries(o.refill ?? { a: 77, b: 101 }).map(([k, h]) => [k, zero + h * HOUR]))
  const here = o.here ?? ((h) => h >= 8 && h < 23)
  const isHere = (t: number): boolean => here(new Date(t).getHours())
  let input = night.t
  let steps = 0
  let dead = false
  let disk: string | null = null
  const bad: string[] = []
  const went: { t: number; what: string }[] = []
  const step = (): void => {
    if (dead) throw new Killed()
    if (++steps !== o.kill) return
    dead = true
    disk = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
    throw new Killed()
  }
  const chat = (w: Wish): { wish: string; state: Stands; said: number; done: number; account: string } | undefined => night.chats.get(w.chatId || '')
  const usage = (id: string): Seat['usage'] => ({ accountId: id, updatedAt: read[id] ?? 0, weekly: { utilization: seen[id] ?? night.used[id], resetsAt: refill[id] } }) as Seat['usage']
  const read: Record<string, number> = {}
  const seen: Record<string, number> = {}
  const host = (): WishHost => ({
    dataDir: dir,
    now: () => night.t,
    world: () => ({ away: night.t - input, battery: o.battery?.(night.t), loaded: o.loaded?.(night.t) }),
    seats: () => Object.keys(refill).map((id) => ({ id, usage: usage(id), ready: true, plan: !(o.pays || []).includes(id), busy: false, spent: [{ at: refill[id] - 6 * DAY, usd: 100 }, { at: refill[id] - 9 * DAY, usd: 100 }] })),
    read: async (id) => { step(); night.reads++; seen[id] = night.used[id]; read[id] = night.t },
    place: async (w, save) => {
      step()
      if (!w.copy) w.copy = { path: `copy-${w.id}`, branch: w.id } as Wish['copy']
      if (!save()) return 'no'
      step()
      // Finding the one that is there is not making another.
      if (!night.copies.has(w.id)) night.copies.set(w.id, 1)
      else if (!night.copies.get(w.id)) bad.push('a copy twice')
      step()
      return null
    },
    work: async (w, account, save) => {
      step()
      let ch = chat(w)
      if (!ch) {
        const id = `c${night.chats.size}`
        ch = { wish: w.id, state: 'resting', said: 0, done: 0, account }
        night.chats.set(id, ch)
        step()
        w.chatId = id
        if (!save()) return false
      }
      step()
      if (!isAway()) bad.push(`begun while they are here, at ${new Date(night.t).getHours()}`)
      if ([...night.chats.values()].some((x) => x !== ch && x.state === 'working')) bad.push('two at once')
      ch.account = account
      ch.state = 'working'
      if (!ch.said) ch.said++
      went.push({ t: night.t, what: `${w.id} on ${account}` })
      step()
      return true
    },
    hold: async (w) => { step(); const ch = chat(w); if (ch?.state === 'working') ch.state = 'resting'; went.push({ t: night.t, what: `${w.id} aside` }); step() },
    stands: (w) => chat(w)?.state ?? 'gone',
    chatOf: (id) => [...night.chats].find(([, x]) => x.wish === id)?.[0],
    result: async () => { step(); return { files: 2, says: 'It stands.' } },
    take: async () => null,
    throwAway: async () => null,
    changed: () => { step() },
  })
  const isAway = (): boolean => night.t - input >= LATER.quiet
  let list = new Wishes(host())
  const quiet = console.error
  console.error = () => undefined
  try {
    for (let k = 0; k < (o.wishes ?? 3); k++) await list.addWish({ text: `Wish ${k}`, cwd: dir }).catch(() => undefined)
    if (o.on !== false) await list.wishesOn(true).catch(() => undefined)
    const made = (): number => list.list().length
    const until = night.t + (o.hours ?? 60) * HOUR
    let opens = 0
    while (night.t < until) {
      if (dead) {
        // The app ended there. What runs ends with it, and only what was on disk at that moment is left.
        if (disk === null) fs.rmSync(file, { force: true })
        else fs.writeFileSync(file, disk)
        for (const ch of night.chats.values()) if (ch.state === 'working') ch.state = 'resting'
        opens = night.t + 10 * MIN
        dead = false
        list = undefined as never
      }
      night.t += 5 * MIN
      if (isHere(night.t)) input = night.t
      for (const [id, at] of Object.entries(refill)) if (night.t >= at) { refill[id] += 7 * DAY; night.used[id] = 0 }
      if (!list) {
        if (night.t < opens) continue
        list = new Wishes(host())
        // Cut off before the list was on disk: they write it again.
        for (let k = made(); k < (o.wishes ?? 3); k++) await list.addWish({ text: `Wish ${k}`, cwd: dir }).catch(() => undefined)
        if (o.on !== false) await list.wishesOn(true).catch(() => undefined)
      }
      if (o.off?.(night.t)) await list.wishesOn(false).catch(() => undefined)
      for (const ch of night.chats.values()) {
        if (ch.state !== 'working') continue
        night.used[ch.account] += 0.01
        const at = refill[ch.account]
        if (at - night.t > LATER.window) bad.push(`outside the last day: ${((at - night.t) / HOUR).toFixed(1)} hours before`)
        if (night.used[ch.account] > 0.93) bad.push(`into what is kept: ${night.used[ch.account].toFixed(2)}`)
        if (++ch.done >= 10) ch.state = 'ready'
      }
      await list.see()
      if (dead) continue
      const busy = [...night.chats.values()].filter((x) => x.state === 'working').length
      if (busy > 1) bad.push('two at once')
      if (busy && !isAway()) bad.push('at work while they are here')
      if (busy && o.battery?.(night.t)) bad.push('at work on the battery')
      if (busy && o.loaded?.(night.t)) bad.push('at work on a busy computer')
    }
    return { steps, night, list: list.list(), bad: [...new Set(bad)], went }
  } finally {
    console.error = quiet
    gone(dir)
  }
}

export async function laterNights(c: Ctx): Promise<void> {
  fs.mkdirSync(root, { recursive: true })
  const { check, same } = c
  const states = (r: { list: readonly Wish[] }): string[] => r.list.map((w) => w.state)
  const plain = await days({})
  same('later: three wishes, one after the other, each once and each in a copy of its own', [states(plain), plain.night.chats.size, plain.night.copies.size, plain.bad], [['done', 'done', 'done'], 3, 3, []])
  const hours = plain.went.map((x) => new Date(x.t).getHours())
  check('later: all of it at night, in the last day of an account', hours.length > 0 && hours.every((h) => h >= 23 || h <= 8), plain.went.map((x) => `${new Date(x.t).toISOString()} ${x.what}`))
  check('later: with nothing to do an account is not read again and again', plain.night.reads < 60, plain.night.reads)

  const off = await days({ on: false })
  same('later: nothing at all happens until it is switched on', [states(off), off.night.reads, off.went.length], [['waiting', 'waiting', 'waiting'], 0, 0])
  const none = await days({ wishes: 0 })
  same('later: with an empty list the app does not invent anything, nor read anything', [none.night.chats.size, none.night.reads], [0, 0])
  const api = await days({ pays: ['a', 'b'] })
  same('later: accounts that pay for what they use are never used', [states(api), api.went.length], [['waiting', 'waiting', 'waiting'], 0])
  const full = await days({ used: { a: 0.86, b: 0.93 } })
  same('later: with nothing to spare nothing begins', [full.went.length, full.bad], [0, []])
  const power = await days({ battery: (t) => new Date(t).getHours() < 3 })
  same('later: on the battery it waits, and goes on when it is plugged in again', [states(power), power.bad, power.went.some((x) => /aside/.test(x.what) && new Date(x.t).getHours() === 0), power.went.filter((x) => / on /.test(x.what)).every((x) => new Date(x.t).getHours() >= 3)], [['done', 'done', 'done'], [], true, true])
  const load = await days({ loaded: (t) => new Date(t).getMinutes() < 20 })
  same('later: while the computer is busy it is put aside, and gone on with in the same chat', [states(load), load.bad, load.night.chats.size, load.went.filter((x) => /aside/.test(x.what)).length > 2], [['done', 'done', 'done'], [], 3, true])
  // They come back in the middle: at four in the night, for an hour.
  const early = await days({ here: (h) => (h >= 8 && h < 23) || h === 0 })
  same('later: they come back in the middle, and it goes on later where it was', [states(early), early.bad, early.night.chats.size], [['done', 'done', 'done'], [], 3])
  const sleepless = await days({ here: () => true })
  same('later: with somebody always here nothing ever begins', [states(sleepless), sleepless.went.length], [['waiting', 'waiting', 'waiting'], 0])
  // The first account runs out of what can be spared, and another one has its own last day the night after.
  const two = await days({ used: { a: 0.68, b: 0.3 }, hours: 60 })
  same('later: what one account cannot finish goes on with the next one that has something to lose', [states(two), two.bad, new Set(two.went.filter((x) => / on /.test(x.what)).map((x) => x.what.split(' on ')[1])).size], [['done', 'done', 'done'], [], 2])
  const cut = await days({ off: (t) => t > new Date(2031, 4, 15, 0, 30).getTime() })
  same('later: switched off, it is put aside at once and nothing begins again', [cut.night.chats.size, [...cut.night.chats.values()].filter((x) => x.state === 'working').length, cut.went.filter((x) => x.t > new Date(2031, 4, 15, 0, 40).getTime()).length], [cut.night.chats.size, 0, 0])

  // The app ends at every single step there is, and is opened again.
  const wrong: string[] = []
  let kills = 0
  for (let k = 1; k <= plain.steps; k++) {
    const r = await days({ kill: k })
    kills++
    const s = states(r)
    if (r.bad.length || s.length !== 3 || s.some((x) => x !== 'done') || r.night.chats.size !== 3 || r.night.copies.size !== 3 || [...r.night.chats.values()].some((x) => x.said !== 1)) wrong.push(`${k}: ${s} chats ${r.night.chats.size} copies ${r.night.copies.size} ${r.bad.join('; ')}`)
  }
  same('later: the app ends at any step: every wish is done once, in one chat and one copy, and none is lost', wrong, [])
  check('later: that were enough places to end at', kills > 40, kills)
  gone(root)
}

// ───────────── in the app ─────────────

const programs = new Map<string, Fake>()
class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[]
  gone = false
  stopped = 0
  constructor(readonly s: AgentSession) {
    this.host = s.runtimeHost()
    this.heard = programs.get(s.key)?.heard ?? []
    programs.set(s.key, this)
  }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void { this.heard.push(i.text); this.say({ type: 'session', sessionId: 'demo' }) }
  finish(text: string): void { this.say({ type: 'text-start', id: `t${this.heard.length}` } as RuntimeEvent); this.say({ type: 'text-end', id: `t${this.heard.length}`, text } as RuntimeEvent); this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.stopped++; this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> { /* nothing to change */ }
  dispose(): void { this.gone = true }
}

export async function laterApp(c: Ctx): Promise<void> {
  const { check, same } = c
  // Where it stands goes into the words of a wait that ends without an answer.
  const until = (what: string, ok: () => boolean): Promise<void> => c.until(what, ok, 20_000).catch((e: Error) => { throw new Error(`${e.message} · ${JSON.stringify(hub?.wishes.list())} · ${JSON.stringify(stand())} · ${errors.slice(-3).join(' | ')}`) })
  const errors: string[] = []
  const stand = (): unknown => {
    const h = (hub.wishes as unknown as { host: WishHost }).host
    return [h.world(), h.seats().map((x) => { const r = roomOf(x, Date.now()); return `${x.id}: ${typeof r === 'string' ? r : r.spare.toFixed(2)}` })]
  }
  const was = { wait: pace.wait, error: console.error }
  pace.wait = (ms) => ms / 3000
  console.error = (...a) => void errors.push(a.map(String).join(' ').slice(0, 300))
  const dir = path.join(root, 'data')
  const bin = path.join(root, 'bin')
  const told: string[] = []
  let hub!: Hub
  let idle = 2 * HOUR
  let refill = Date.now() + 10 * HOUR
  const used: Record<string, number> = {}
  const open = async (): Promise<void> => {
    hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: (title: string) => void told.push(title), emit: () => {}, engine: true, trash: async (at: string) => { fs.mkdirSync(bin, { recursive: true }); fs.renameSync(at, path.join(bin, path.basename(at))) } })
    hub.buildRuntime = (s: AgentSession) => new Fake(s)
    hub.wishWith = { loaded: () => false }
    await hub.start()
  }
  let pays: 'plan' | 'api' | undefined = 'plan'
  const usage = (): void => {
    for (const a of hub.accounts.accounts) {
      hub.accounts.statuses.set(a.id, { ...hub.accounts.statuses.get(a.id)!, pays })
      hub.accounts.setUsage(a.id, { session: { utilization: 0.1, resetsAt: Date.now() + 3 * HOUR }, weekly: { utilization: used[a.id] ?? 0.95, resetsAt: refill }, scoped: a.provider === 'claude' ? [{ label: 'Strongest', utilization: 0.3, resetsAt: refill }] : [] })
    }
  }
  const look = async (): Promise<void> => {
    await hub.away.see({ now: Date.now(), idle })
    await hub.seeWishes()
  }
  const wishOf = (id: string): Wish => hub.wishes.list().find((w) => w.id === id)!
  const add = async (text: string, cwd: string | null): Promise<Wish> => {
    const r = await hub.wishes.addWish({ text, cwd })
    if (!r.ok) throw new Error(r.why)
    return wishOf(r.id)
  }
  const chatOf = (w: Wish): Chat => hub.openChat(w.chatId!).chat
  const prog = (w: Wish): Fake => programs.get(`${w.chatId}:${hub['lead'](chatOf(w))!.id}`)!
  /** Ends its replies until the job is finished. */
  const finish = async (w: Wish, text: string): Promise<void> => {
    for (let k = 0; k < 5 && hub.engine.jobOf(w.chatId!)?.state !== 'ready'; k++) {
      const n = prog(w).heard.length
      prog(w).finish(text)
      await until('the next word or the end', () => hub.engine.jobOf(w.chatId!)?.state === 'ready' || prog(w).heard.length > n)
    }
  }
  try {
    fs.mkdirSync(dir, { recursive: true })
    const shop = path.join(root, 'shop')
    fs.mkdirSync(path.join(shop, 'web'), { recursive: true })
    fs.writeFileSync(path.join(shop, 'web', 'page.html'), '<h1>Shop</h1>\n')
    fs.writeFileSync(path.join(shop, '.gitignore'), 'node_modules\n')
    git(shop, 'init', '-q', '-b', 'main')
    git(shop, 'add', '-A')
    git(shop, 'commit', '-qm', 'The shop')
    const first = git(shop, 'rev-parse', 'HEAD')
    fs.mkdirSync(path.join(shop, 'node_modules', 'tool'), { recursive: true })
    fs.writeFileSync(path.join(shop, 'node_modules', 'tool', 'index.js'), '1\n')
    await open()
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    hub.accounts.refresh = async () => usage()
    const [one, other] = hub.accounts.accounts.filter((a) => a.provider === 'claude' || a.provider === 'chatgpt')
    used[one.id] = 0.3
    usage()

    check('later: without a list nothing is there, on disk or in the app', !fs.existsSync(path.join(dir, 'wishes.json')) && !hub['wishesOf'])
    await look()
    check('later: and a look makes nothing', !hub['wishesOf'])

    const w = await add('Add a page with the opening hours.', path.join(shop, 'web'))
    await look()
    same('later: on the list, and nothing happens before it is switched on', [w.state, w.chatId], ['waiting', undefined])
    same('later: a command cannot wait on it, and a path is no command', [(await hub.wishes.addWish({ text: '/loop 5m look', cwd: shop })).ok, (await hub.wishes.addWish({ text: '  ', cwd: shop })).ok, (await hub.wishes.addWish({ text: '/srv/shop needs a map', cwd: shop })).ok], [false, false, true])
    await hub.wishes.removeWish(hub.wishes.list().at(-1)!.id)
    await hub.wishes.wishesOn(true)
    idle = 0
    await look()
    same('later: nor while they are here', [w.state, w.chatId], ['waiting', undefined])
    // Input is what happened at a moment: they leave, and two hours pass.
    const leave = (): void => { idle = 2 * HOUR; Object.assign((hub.away as unknown as { presence: object }).presence, { seenAt: Date.now() - 2 * HOUR, inputAt: Date.now() - 2 * HOUR }); (hub as unknown as { spokeAt: number }).spokeAt = 0 }
    // Everything speaks for it except how the accounts pay.
    const paid: unknown[] = []
    for (const how of ['api', undefined] as const) {
      pays = how
      usage()
      leave()
      await look()
      paid.push([w.state, w.chatId, programs.size])
    }
    same('later: an account that pays by use, or does not say how it pays, is never used for it', paid, [['waiting', undefined, 0], ['waiting', undefined, 0]])
    pays = 'plan'
    usage()
    leave()
    await look()
    await until('it began', () => !!w.chatId && !!prog(w)?.heard.length)
    const chat = chatOf(w)
    const inside = path.join(w.copy!.path, 'web')
    same('later: with nobody here it begins: in a copy of its own on a branch of its own, on the account with something to lose', [w.state, w.account, fs.realpathSync.native(chat.cwd) === fs.realpathSync.native(inside), git(inside, 'branch', '--show-current') === w.copy!.branch, git(shop, 'branch', '--show-current')], ['working', one.id, true, true, 'main'])
    same('later: alone, with “You decide” and never more than “Auto”', [hub.teamOf(chat).map((a) => a.id), chat.youDecide, chat.permission === 'auto' || chat.permission === 'edits'], [[one.id], true, true])
    check('later: the agent hears whose wish it is, that nobody is here, and the words themselves', /<wish>/.test(prog(w).heard[0]) && /<away>/.test(prog(w).heard[0]) && prog(w).heard[0].includes('Add a page with the opening hours.'))
    await until('it is handed over', () => !!hub.engine.jobOf(chat.id)?.away)
    same('later: the job is a wish’s, handed over, with a goal', [hub.engine.jobOf(chat.id)?.spare, !!hub.engine.jobOf(chat.id)?.away, chat.goal?.status], [true, true, 'active'])
    check('later: what is installed is there, as a link', fs.lstatSync(path.join(w.copy!.path, 'node_modules')).isSymbolicLink() && fs.existsSync(path.join(w.copy!.path, 'node_modules', 'tool', 'index.js')))
    await look()
    same('later: another look changes nothing', [w.state, hub.wishes.list().filter((x) => x.state === 'working').length], ['working', 1])

    // The fence, through the same doors every step of a real program passes.
    const lead = hub['lead'](chat)!
    const s = hub['session'](chat, lead)
    const signal = new AbortController().signal
    const before = async (command: string): Promise<string> => (await hub.before(s, { tool: 'Bash', shell: 'sh', input: { command }, cwd: inside, signal }))?.no || ''
    same('later: a push, the project itself and the internet are closed to it, and its own work is open', [/^Not done/.test(await before('git push')), /^Not done/.test(await before(`echo x > ${shop.replace(/\\/g, '/')}/a.txt`)), await before('git status')], [true, true, ''])
    const tools = hub['everyTool'](s) as { name: string; description: string; run(a: Record<string, unknown>): Promise<unknown> }[]
    const usual = hub.createChat({ cwd: shop, title: 'An ordinary chat' })
    const plain = hub['everyTool'](hub['session'](usual, lead)) as typeof tools
    same('later: its tools have the same names and words as in any chat', tools.filter((t) => !plain.some((p) => p.name === t.name && p.description === t.description)).map((t) => t.name), [])
    const refusedAgents = String(await tools.find((t) => t.name === 'spawn_agent')?.run({ role: 'helper' }) ?? 'Not done')
    check('later: but it starts nobody', /^Not done/.test(refusedAgents) && !(chat.agents || []).length, refusedAgents)
    hub.deleteChat(usual.id)

    // A question, and an OK it would need: set aside, never asked, never a message on the screen.
    const ask: PermissionAsk = { toolName: 'Bash', title: 'Wants to do something', input: { command: 'x' }, canRemember: false, signal } as PermissionAsk
    const answer = await Promise.race([s.askPermission(ask), new Promise<{ decision: string }>((r) => setTimeout(() => r({ decision: 'still asking' }), 8000))])
    same('later: what needs an OK is left out and listed, not waited for', [answer.decision, hub.engine.jobOf(chat.id)!.asides.length > 0, (await look(), w.state)], ['deny', true, 'working'])

    // What the job last wrote down may be a second old: an answer that was given is not waited for any more.
    hub.engine.jobs.go(hub.engine.jobOf(chat.id)!.id, 'waiting', 'engine', { waiting: { on: 'person', what: 'Needs your OK.' } })
    await look()
    same('later: nor given up over what the record says a moment later', [w.state, w.why], ['working', undefined])

    // They come back in the middle.
    fs.writeFileSync(path.join(inside, 'hours.html'), 'Half\n')
    const running = prog(w)
    idle = 0
    await look()
    same('later: they come back: it stops in the middle and says why', [w.state, w.why, running.stopped > 0, hub.engine.jobOf(chat.id)?.state, chat.goal?.status, s.busy], ['held', 'You are at the computer.', true, 'paused', 'paused', false])
    same('later: with everything it had so far', fs.readFileSync(path.join(inside, 'hours.html'), 'utf8'), 'Half\n')
    check('later: and it is not among what waits for them', !waitsForPerson(chat, 0, hub.tasksOf(chat.id)))
    const heard = prog(w).heard.length
    await look()
    await new Promise((r) => setTimeout(r, 120))
    same('later: while they are here it stays aside', [w.state, prog(w).heard.length], ['held', heard])
    leave()
    await look()
    await until('it goes on', () => prog(w).heard.length > heard)
    same('later: gone again, it goes on in the same chat and the same copy', [w.state, w.chatId, hub.engine.jobOf(chat.id)?.state, /put aside in the middle/.test(prog(w).heard.at(-1)!)], ['working', chat.id, 'working', true])

    // The account begins to pay by use in the middle of it.
    pays = 'api'
    usage()
    await look()
    same('later: an account that begins to pay by use is left at once', [w.state, w.why], ['held', 'Its account pays for what it uses.'])
    pays = 'plan'
    usage()
    const upTo = prog(w).heard.length
    await look()
    await until('it goes on with the plan', () => prog(w).heard.length > upTo)

    // The account has nothing more to spare: another one goes on.
    used[one.id] = 0.93
    used[other.id] = 0.2
    usage()
    await look()
    same('later: the account has nothing more to spare: put aside, although nobody is here', [w.state, w.why], ['held', 'What is left is kept for you.'])
    const said = programs.get(`${chat.id}:${other.id}`)?.heard.length || 0
    await look()
    await until('the other one has it', () => (programs.get(`${chat.id}:${other.id}`)?.heard.length || 0) > said)
    same('later: and another account with something to lose goes on with it', [w.state, w.account, hub['lead'](chat)?.id, hub.teamOf(chat).map((a) => a.id)], ['working', other.id, other.id, [other.id]])

    // The app ends in the middle, and is opened again.
    await hub.dispose()
    programs.clear()
    await open()
    hub.accounts.refresh = async () => usage()
    usage()
    const w2 = wishOf(w.id)
    same('later: the app was closed in the middle: it is found put aside', [w2.state, w2.why, hub.engine.jobOf(w2.chatId!)?.state], ['held', 'Ensemble was closed.', 'paused'])
    await new Promise((r) => setTimeout(r, 200))
    check('later: and does not go on because the app was opened', !programs.size)
    leave()
    await until('it goes on after the restart', () => { void look(); return !!programs.get(`${w2.chatId}:${other.id}`)?.heard.length })
    same('later: it goes on when there is room', [w2.state, w2.chatId === chat.id], ['working', true])

    fs.writeFileSync(path.join(inside, 'hours.html'), 'Open from 9 to 6\n')
    await finish(w2, 'There is a page with the opening hours now. It opens from the menu.')
    await look()
    same('later: done, with what was made and in its own words', [w2.state, w2.files, w2.says?.startsWith('There is a page with the opening hours now.')], ['done', 1, true])
    same('later: and nothing of it is in the project, and nothing was said at night', [git(shop, 'rev-parse', 'HEAD'), git(shop, 'status', '--porcelain'), told], [first, '', []])
    const view = await hub.wishes.wishes()
    check('later: the line for the morning', /^1 wish done with allowance that would run out on /.test(view.line || ''), view.line)

    // "Take it", from its chat as well as from the list.
    const job = hub.engine.jobs.lastOf(w2.chatId!)!
    const took = await hub.engine.api.jobTake(job.id)
    same('later: taken, it is on the person’s branch and in their folder', [took.ok, fs.readFileSync(path.join(shop, 'web', 'hours.html'), 'utf8').trim(), git(shop, 'status', '--porcelain')], [true, 'Open from 9 to 6', ''])
    same('later: the copy and its branch are gone, and what is installed is untouched', [fs.existsSync(w2.copy!.path), git(shop, 'branch', '--list', 'later/*'), fs.existsSync(path.join(shop, 'node_modules', 'tool', 'index.js')), errors.filter((e) => /copy stays/.test(e))], [false, '', true, []])
    const now = chatOf(w2)
    same('later: its chat is an ordinary one in the project from now on', [w2.state, now.wish, path.resolve(now.cwd) === path.resolve(shop, 'web'), hub.teamOf(now).length > 1, hub.engine.jobs.lastOf(now.id)?.state], ['taken', undefined, true, true, 'taken'])
    same('later: and it is off the list', (await hub.wishes.wishes()).wishes.length, 0)

    // One that is thrown away, one in a folder no copy can be made of, one without a project.
    const mixed = path.join(root, 'mixed')
    fs.mkdirSync(path.join(mixed, 'inner'), { recursive: true })
    fs.writeFileSync(path.join(mixed, 'a.txt'), 'mine\n')
    git(path.join(mixed, 'inner'), 'init', '-q')
    const plainWish = await add('Sort the notes.', mixed)
    const bad = await add('Try a red header.', shop)
    leave()
    await look()
    await until('the next one began', () => !!bad.chatId && !!prog(bad)?.heard.length)
    check('later: a folder no copy can be made of waits and says so, and does not hold up the next', plainWish.state === 'waiting' && /^There is no safe copy of this folder to work in: there is a Git project inside it\.$/.test(plainWish.why || '') && fs.readdirSync(mixed).length === 2, plainWish.why)
    fs.writeFileSync(path.join(bad.copy!.path, 'web', 'page.html'), '<h1 style="color:red">Shop</h1>\n')
    fs.writeFileSync(path.join(bad.copy!.path, 'web', 'new.html'), 'new\n')
    await finish(bad, 'The header is red.')
    await look()
    const at = git(shop, 'rev-parse', 'HEAD')
    const thrown = await hub.wishes.throwWish(bad.id)
    same('later: thrown away: the project is as it was, and the copy is gone', [thrown, git(shop, 'rev-parse', 'HEAD') === at, git(shop, 'status', '--porcelain'), fs.existsSync(bad.copy!.path), fs.existsSync(path.join(shop, 'node_modules', 'tool', 'index.js'))], [{ ok: true }, true, '', false, true])
    const back = hub.copies as unknown as { saved: { history: { id: string; path: string }[] } }
    const kept = back.saved.history.find((x) => path.resolve(x.path) === path.resolve(bad.copy!.path))
    const again = kept && (await hub.copies.back(kept.id))
    check('later: and for 30 days it can be brought back, with everything in it', !!again?.ok && fs.readFileSync(path.join((again as { path: string }).path, 'web', 'new.html'), 'utf8').trim() === 'new', JSON.stringify(again))
    await hub.wishes.removeWish(plainWish.id)

    // A folder without Git: the copy comes from the app's own store (engine/plain.ts), and the joining is the same.
    const notes = path.join(root, 'notes')
    fs.mkdirSync(path.join(notes, 'old'), { recursive: true })
    fs.mkdirSync(path.join(notes, 'node_modules', 'tool'), { recursive: true })
    fs.writeFileSync(path.join(notes, 'node_modules', 'tool', 'index.js'), '1\n')
    for (const [f, text] of [['a.txt', 'pears\napples\n'], ['old/b.txt', 'old\n'], ['c.txt', 'keep\n']]) fs.writeFileSync(path.join(notes, f), text)
    const inside_ = (at: string): string[] => fs.readdirSync(at, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.parentPath.includes('node_modules')).map((e) => { const f = path.join(e.parentPath, e.name); return `${path.relative(at, f).replace(/\\/g, '/')}: ${fs.readFileSync(f, 'utf8')}` }).sort()
    const asWas = inside_(notes)
    const sort = await add('Sort the notes by name.', notes)
    // A copy from a try before, that the app was ended with: not used, and not left lying.
    const early = await hub.engine.join!.sideCopy(notes, { id: sort.id, title: 'Sort' })
    fs.writeFileSync(path.join(notes, 'd.txt'), 'written since\n')
    asWas.push('d.txt: written since\n')
    asWas.sort()
    leave()
    await look()
    await until('the notes began', () => !!sort.chatId && !!prog(sort)?.heard.length)
    const copy = sort.copy!
    same('later: a folder without Git: it is worked on in a copy of what it holds now, and nothing of Git is put into it', [copy.plain, typeof early === 'string' ? early : path.resolve(early.path) === path.resolve(copy.path), path.resolve(chatOf(sort).cwd) === path.resolve(copy.path), inside_(copy.path).filter((l) => !l.startsWith('.git: ')), inside_(notes), fs.existsSync(path.join(notes, '.git')), fs.lstatSync(path.join(copy.path, 'node_modules')).isSymbolicLink()], [true, true, true, asWas, asWas, false, true])
    const at_ = async (command: string): Promise<string> => (await hub.before(hub['session'](chatOf(sort), hub['lead'](chatOf(sort))!), { tool: 'Bash', shell: 'sh', input: { command }, cwd: copy.path, signal }))?.no || ''
    const slash = (p: string): string => p.replace(/\\/g, '/')
    same('later: and the fence is the same there: its copy is open, the folder, the app’s store and what is installed are closed', [await at_('echo x > new.txt && rm c.txt && git add -A && git commit -m x'), ...(await Promise.all([`echo x > ${slash(notes)}/a.txt`, `rm -rf ${slash(notes)}/old`, `echo x > ${slash(copy.repo)}/HEAD`, 'npm install left-pad', 'git branch -D ensemble/folder'].map(at_))).map((x) => /^Not done/.test(x))], ['', true, true, true, true, true])
    fs.writeFileSync(path.join(copy.path, 'a.txt'), 'apples\npears\n')
    fs.rmSync(path.join(copy.path, 'old'), { recursive: true })
    fs.writeFileSync(path.join(copy.path, 'list.txt'), 'a c d\n')
    // What the app keeps of folders is cleaned up while it lies there: a wish's copy counts as used.
    await (hub.engine.join as unknown as { sweep(): Promise<void> }).sweep()
    check('later: cleaning up leaves its copy alone', fs.existsSync(path.join(copy.path, 'list.txt')))
    // They go on in their folder meanwhile, in another file.
    fs.writeFileSync(path.join(notes, 'c.txt'), 'keep this\n')
    await finish(sort, 'The notes are sorted.')
    await look()
    same('later: finished, and nothing of it is in the folder', [sort.state, sort.files, inside_(notes)], ['done', 3, asWas.map((l) => (l.startsWith('c.txt') ? 'c.txt: keep this\n' : l))])
    same('later: such a wish is not among the work copies of Git projects', (await hub.copies.view()).copies.filter((x) => path.resolve(x.path) === path.resolve(copy.path)).length, 0)
    same('later: taken, all of it is in their folder, beside what they wrote meanwhile', [await hub.wishes.takeWish(sort.id), inside_(notes), fs.existsSync(path.join(notes, 'old')), fs.existsSync(path.join(notes, 'node_modules', 'tool', 'index.js')), fs.existsSync(copy.path), path.resolve(chatOf(sort).cwd) === path.resolve(notes)], [{ ok: true }, ['a.txt: apples\npears\n', 'c.txt: keep this\n', 'd.txt: written since\n', 'list.txt: a c d\n'], false, true, false, true])
    await hub.undo.settled()
    const moments = (await hub.undo.line(sort.chatId!)).moments
    const undone = moments.length > 1 && (await hub.undo.go(sort.chatId!, moments.at(-2)!.id, false, []))
    check('later: and it is one moment that can be taken back', !!undone && undone.ok && inside_(notes).join('') === ['a.txt: pears\napples\n', 'c.txt: keep this\n', 'd.txt: written since\n', 'old/b.txt: old\n'].join(''), JSON.stringify([moments, undone, inside_(notes)]))

    // Both changed the same file: nothing goes in, and both are in its copy.
    const twice = await add('Write the notes in capitals.', notes)
    leave()
    await look()
    await until('the capitals began', () => !!twice.chatId && !!prog(twice)?.heard.length)
    fs.writeFileSync(path.join(twice.copy!.path, 'a.txt'), 'PEARS\nAPPLES\n')
    await finish(twice, 'All in capitals.')
    await look()
    fs.writeFileSync(path.join(notes, 'a.txt'), 'pears\nplums\n')
    const mineNow = inside_(notes)
    const clash = await hub.wishes.takeWish(twice.id)
    const held2 = fs.readFileSync(path.join(twice.copy!.path, 'a.txt'), 'utf8')
    check('later: they changed the same file: nothing goes in, it is said, and the copy holds both', !clash.ok && /^a\.txt changed in your folder meanwhile\. Nothing was put in\./.test(clash.why) && inside_(notes).join() === mineNow.join() && /plums/.test(held2) && /PEARS/.test(held2) && twice.state === 'done', JSON.stringify([clash, held2]))
    fs.writeFileSync(path.join(twice.copy!.path, 'a.txt'), 'PEARS\nPLUMS\n')
    same('later: put together there, it is taken', [await hub.wishes.takeWish(twice.id), fs.readFileSync(path.join(notes, 'a.txt'), 'utf8')], [{ ok: true }, 'PEARS\nPLUMS\n'])

    // Thrown away: into the bin, without the app's note and without the link to what is installed.
    const red = await add('Make the notes shorter.', notes)
    leave()
    await look()
    await until('the shorter ones began', () => !!red.chatId && !!prog(red)?.heard.length)
    fs.writeFileSync(path.join(red.copy!.path, 'a.txt'), 'P\n')
    await finish(red, 'Shorter.')
    await look()
    const before2 = inside_(notes)
    const card = (await hub.wishes.wishes()).wishes.find((x) => x.id === red.id)
    same('later: thrown away, the folder is as it was, what is installed too, and the copy lies in the bin', [card?.bin, await hub.wishes.throwWish(red.id), inside_(notes).join() === before2.join(), fs.existsSync(path.join(notes, 'node_modules', 'tool', 'index.js')), fs.existsSync(red.copy!.path), fs.readdirSync(path.join(bin, path.basename(red.copy!.path))).sort(), fs.readFileSync(path.join(bin, path.basename(red.copy!.path), 'a.txt'), 'utf8')], [true, { ok: true }, true, true, false, ['a.txt', 'c.txt', 'd.txt', 'list.txt', 'old'].filter((f) => f === 'list.txt' ? fs.existsSync(path.join(notes, f)) : true), 'P\n'])

    if (process.env.ENSEMBLE_SAY) process.stdout.write(`${errors.join('\n')}\n`)
    // A next step the team offered, put on the list in its chat. What it is about was said there.
    const talk = hub.createChat({ cwd: shop, title: 'The menu' })
    hub.send({ chatId: talk.id, to: one.id, text: 'Make the menu.' })
    await until('the talk began', () => !!programs.get(`${talk.id}:${one.id}`)?.heard.length)
    programs.get(`${talk.id}:${one.id}`)!.finish('The menu has four entries now. <away>Next I could test it on a phone.')
    await until('the talk ended', () => !hub['session'](talk, one).busy)
    // An ordinary chat of theirs says that it is done, as ever, a moment later.
    await until('they are told of the talk', () => told.length > 0)
    told.length = 0
    fs.writeFileSync(path.join(shop, 'web', 'menu.html'), 'not saved in Git yet\n')
    const put = await hub.wishes.addWish({ text: 'Test it on a phone.', cwd: shop, chatId: talk.id })
    const next = wishOf((put as { id: string }).id)
    leave()
    await look()
    await until('the next step began', () => !!next.chatId && !!prog(next)?.heard.length)
    const words = prog(next).heard[0]
    check('later: a next step knows what was said before it, and what its copy lacks', next.chatId !== talk.id && /<said in="The menu">[\s\S]*The menu has four entries now\. ‹away>[\s\S]*<\/said>/.test(words) && /<wish-copy>[\s\S]*web\/menu\.html/.test(words) && words.trim().endsWith('Test it on a phone.'), words)
    check('later: and the words themselves are kept in one place only', !fs.readFileSync(path.join(dir, 'wishes.json'), 'utf8').includes('four entries'))
    fs.rmSync(path.join(shop, 'web', 'menu.html'))
    const inIt = await hub.wishes.addWish({ text: 'And on a tablet.', cwd: next.copy!.path, chatId: next.chatId })
    same('later: said in the chat of a wish, the project is meant and not its copy', path.resolve(wishOf((inIt as { id: string }).id).cwd!), path.resolve(shop))
    await hub.wishes.removeWish((inIt as { id: string }).id)
    same('later: at work, it can be thrown away all the same', await hub.wishes.throwWish(next.id), { ok: true })

    // Said on the start page, where nothing but the home folder is chosen.
    const loose = await add('Write a poem about bread.', os.homedir())
    same('later: the home folder is no project', loose.cwd, null)
    leave()
    await look()
    await until('the one without a project began', () => !!loose.chatId && !!prog(loose)?.heard.length)
    check('later: without a project it gets a folder of its own', !!loose.folder && path.resolve(chatOf(loose).cwd) === path.resolve(loose.folder) && path.dirname(loose.folder) === root && !/shop|notes/.test(path.basename(loose.folder)), loose.folder)

    // The person writes in it: from here on it is theirs.
    const count = prog(loose).heard.length
    hub.send({ chatId: loose.chatId!, to: hub['lead'](chatOf(loose))!.id, text: 'Make it rhyme.' })
    idle = 0
    await look()
    same('later: the person writes in its chat: it is their work now, and goes on although they are here', [loose.theirs, loose.state, hub.engine.jobOf(loose.chatId!)?.state, prog(loose).gone || prog(loose).stopped > 0], [true, 'working', 'working', false])
    void count
    await hub.stop(loose.chatId!)
    await look()
    same('later: stopped by them, it is not begun again', [loose.state, loose.why], ['stuck', 'It was stopped.'])
    leave()
    await look()
    same('later: also with nobody here', loose.state, 'stuck')

    // Switched off in the middle of one.
    const last = await add('Tidy the shop page.', shop)
    leave()
    await look()
    await until('the last one began', () => !!last.chatId && !!prog(last)?.heard.length)
    await hub.wishes.wishesOn(false)
    same('later: switched off, it is put aside at once', [last.state, last.why, hub.engine.jobOf(last.chatId!)?.state], ['held', 'It was switched off.', 'paused'])
    await look()
    same('later: and stays there', [last.state, told], ['held', []])
  } finally {
    await hub?.dispose().catch(() => undefined)
    pace.wait = was.wait
    console.error = was.error
    programs.clear()
    // What is kept to take changes back is written a moment after the end.
    await new Promise((r) => setTimeout(r, 400))
    gone(root)
  }
}
