// A Claude account stays signed in for a year (9.7): the sign-in `claude setup-token` makes is kept sealed, takes over by
// itself when the ordinary one ends, and the reply that was refused then goes on. Stand-in programs and an invented token:
// no real sign-in, account or address, and no window is opened.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { AccountManager } from '../../src/main/accounts'
import { claudeEnv, useYearLogin, yearAnswer, type YearTry } from '../../src/main/providers/claude'
import { openYearWindow, readToken, windowLine, windowScript, YearLogins } from '../../src/main/year-login'
import { ENDS_EARLY_MS, NOTICE_MS, signInNews } from '../../src/shared/signin'
import type { Account, HubEvent } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { part, soon, TIME_LIMIT, work, Work } from './signin97'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const DAY = 86_400_000
/** Shaped like Claude's, and nobody's. */
const invented = (letter: string): string => `sk-ant-oat01-${`${letter}nvented_for-a-check_`.repeat(5).slice(0, 95)}`
const ONE = invented('I')
const TWO = invented('U')
/** Turns the text round and marks it, so that a look at the disk tells sealed from plain. */
const box = { seal: (s: string) => `box:${Buffer.from([...s].reverse().join('')).toString('base64')}`, open: (s: string) => { if (!s.startsWith('box:')) throw new Error('not ours'); return [...Buffer.from(s.slice(4), 'base64').toString()].reverse().join('') } }
const everything = (dir: string): string => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'latin1')).join('\n')

function reading(c: Ctx): void {
  const page = (token: string): string => `✓ Long-lived authentication token created!\r\n\r\nYour OAuth token (valid for 1 year):\r\n\r\n${token}\r\n\r\nStore this token securely. You won't be able to see it again.\r\n`
  const cut = `${ONE.slice(0, 80)}\r\n${ONE.slice(80)}`
  c.same('copied: the line, with room around it, with all that stands around it, and broken over two lines', [ONE, `  ${ONE}\n`, page(ONE), cut, page(cut), page(` ${ONE.slice(0, 50)}  \n ${ONE.slice(50, 100)} \n ${ONE.slice(100)}`)].map(readToken), Array(6).fill(ONE))
  c.same('copied: what follows on the next line is not taken along', readToken(`${ONE}\nStore this token securely.`), ONE)
  c.same('copied: anything else is none', ['', 'hello', 'claude setup-token', 'sk-ant-oat01-', ONE.slice(0, 40), ONE.replace('oat01', 'api03'), 'x'.repeat(30_000)].map(readToken), Array(7).fill(null))
}

function kept(c: Ctx): void {
  const dir = path.join(c.work, 'year97-kept')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const [file, both] = [path.join(dir, 'year-logins'), ['one', 'two']]
  const a = new YearLogins(file, box, both)
  a.set('one', ONE, { email: 'ada@example.com', plan: 'Max' })
  a.set('two', TWO, {})
  a.set('one', ONE, { email: 'ada@example.com', plan: 'Max' })
  const disk = everything(dir)
  c.same('kept: no file holds it in plain text, nor a piece of it', [ONE, TWO, ONE.slice(13, 40), 'sk-ant'].filter((s) => disk.includes(s)), [])
  const again = new YearLogins(file, box, both)
  const y = again.get('one')
  c.same('kept: there at the next start, for about a year', [y?.token, y?.email, Math.round(((y?.endsAt || 0) - Date.now()) / DAY), again.whose(TWO)], [ONE, 'ada@example.com', 365, 'two'])
  c.same('kept: sealed for somebody else, it is none, and nothing breaks', new YearLogins(file, { ...box, open: () => { throw new Error('no') } }, both).get('one'), null)
  c.same('kept: without a way to seal, none is read or kept', [new YearLogins(file, undefined, both).able, new YearLogins(file, undefined, both).get('one')], [false, null])
  c.same('kept: one file for each account and no second copy, however often it is saved', fs.readdirSync(dir, { recursive: true }).map(String).sort(), ['year-logins', path.join('year-logins', 'one.json'), path.join('year-logins', 'two.json')])
  a.refuse('two', 5)
  a.refuse('two', undefined)
  const sealed = [box.seal(ONE), box.seal(TWO)]
  again.drop('one')
  c.same('kept: taken away, no file has it any more, sealed or not', [sealed.map((s) => everything(dir).includes(s)), fs.readdirSync(file), again.get('one'), again.get('two')?.token], [[false, true], ['two.json'], null, TWO])
  const old = JSON.parse(fs.readFileSync(path.join(file, 'two.json'), 'utf8'))
  fs.writeFileSync(path.join(file, 'two.json'), JSON.stringify({ ...old, endsAt: Date.now() - 1 }))
  c.same('kept: after its year it is none, and its file goes', [new YearLogins(file, box, both).get('two'), fs.readdirSync(file)], [null, []])
  for (const name of ['one.json', 'gone.json', 'one.json.tmp']) fs.writeFileSync(path.join(file, name), JSON.stringify({ ...old, sealed: sealed[0] }))
  new YearLogins(file, box, [])
  c.same('kept: a list of accounts that could not be read costs nobody theirs', fs.readdirSync(file).sort(), ['gone.json', 'one.json'])
  fs.writeFileSync(path.join(file, 'one.json.tmp'), 'half')
  c.same('kept: what a save cut short, or an account that is gone, left behind is cleared at the start', [new YearLogins(file, box, both).get('one')?.token, fs.readdirSync(file)], [ONE, ['one.json']])
  fs.rmSync(path.join(file, 'one.json'))
  fs.mkdirSync(path.join(file, 'one.json'))
  const stuck = new YearLogins(file, box, both)
  let threw = 0
  for (const run of [() => stuck.set('one', TWO, {}), () => stuck.drop('one')]) try { run() } catch { threw++ }
  c.same('kept: a file that cannot be written or deleted is an error, and leaves nothing beside it', [threw, stuck.get('one'), fs.readdirSync(file)], [2, null, ['one.json']])
}

function given(c: Ctx): void {
  const [mine, other] = ['/year97/mine', '/year97/other']
  const before = process.env.CLAUDE_CODE_OAUTH_TOKEN
  try {
    process.env.CLAUDE_CODE_OAUTH_TOKEN = 'from-outside'
    c.same('given: one the app itself was started with is passed to nobody', claudeEnv(mine).CLAUDE_CODE_OAUTH_TOKEN, undefined)
    useYearLogin(mine, ONE)
    c.same('given: to the programs of this account only', [claudeEnv(mine), claudeEnv(other), claudeEnv(null)].map((e) => e.CLAUDE_CODE_OAUTH_TOKEN), [ONE, undefined, undefined])
    c.same('given: not to what asks about, makes or ends the ordinary sign-in', 'CLAUDE_CODE_OAUTH_TOKEN' in claudeEnv(mine, true), false)
    useYearLogin(mine, null)
    c.same('given: to nobody once it is not in use', claudeEnv(mine).CLAUDE_CODE_OAUTH_TOKEN, undefined)
  } finally {
    useYearLogin(mine, null)
    if (before === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN
    else process.env.CLAUDE_CODE_OAUTH_TOKEN = before
  }
}

function tried(c: Ctx): void {
  const read = (...all: Any[]): YearTry => all.reduce((out: YearTry, m: Any) => (yearAnswer(out, m), out), { said: 'unsure' } as YearTry)
  const result = (text: string, is_error = true): Any => ({ type: 'result', subtype: 'success', is_error, result: text })
  c.same('tried: an answer, and an allowance that is used up, both prove it', [read(result('OK', false)).said, read(result("You've hit your usage limit · resets 5pm")).said, read({ type: 'assistant', error: 'rate_limit' }, result('x')).said], Array(3).fill('works'))
  c.same('tried: turned down', [read({ type: 'assistant', error: 'authentication_failed' }, result('x')).said, read(result('Failed to authenticate: OAuth token revoked. Please log in again')).said, read(result('Failed to authenticate. API Error: 401 OAuth access token has expired')).said, read(result('API Error: 401 Invalid bearer token')).said], Array(4).fill('refused'))
  c.same('tried: no connection, a busy server or no answer settle nothing', [read(result('socket hang up')).said, read(result('API Error: 529 Overloaded')).said, read().said], Array(3).fill('unsure'))
  const at = 1_900_000_000
  c.same('tried: when its week refills is kept', read({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.2, resetsAt: at } } } }, result('OK', false)), { said: 'works', weekAt: at * 1000 })
}

function windows(c: Ctx): void {
  const dir = path.join(c.work, `year97 a & b (c) ${process.platform === 'win32' ? '%TEMP% ^x' : `"q" $HOME 'x`}`)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const out = path.join(dir, 'out.txt')
  if (process.platform === 'win32') {
    const exe = path.join(dir, 'claude.cmd')
    fs.writeFileSync(exe, '@echo off\r\n>"%~dp0out.txt" echo [%*]\r\n')
    execFileSync(process.env.ComSpec || 'cmd.exe', [windowLine(true)], { env: { ...claudeEnv(null, true), ENSEMBLE_CLAUDE: exe }, windowsHide: true, windowsVerbatimArguments: true, stdio: 'ignore', timeout: 20_000 })
    c.same('window: Claude’s program is started for this and nothing else, whatever its folder is called', [fs.readFileSync(out, 'utf8').trim(), fs.readdirSync(dir).sort()], ['[setup-token]', ['claude.cmd', 'out.txt']])
    c.check('window: the real one stays open, since what it shows is shown once', /cmd\.exe \/d \/s \/k /.test(windowLine()) && !/ \/b /.test(windowLine()), windowLine())
  } else {
    const exe = path.join(dir, 'claude')
    fs.writeFileSync(exe, '#!/bin/sh\nprintf \'%s\' "[$*] $CLAUDE_CONFIG_DIR [$CLAUDE_CODE_OAUTH_TOKEN]" > "$(dirname "$0")/out.txt"\n', { mode: 0o700 })
    const script = path.join(dir, 'Claude sign-in.command')
    const folder = path.join(dir, `.claude-'two" $(touch x)`)
    fs.writeFileSync(script, windowScript(exe, folder), { mode: 0o700 })
    execFileSync('/bin/sh', [script], { env: { PATH: process.env.PATH || '', CLAUDE_CODE_OAUTH_TOKEN: 'old' }, input: '\n', cwd: dir, timeout: 20_000 })
    c.same('window: Claude’s program is started for this and nothing else, for the account’s own folder, and the script is gone', [fs.readFileSync(out, 'utf8'), fs.readdirSync(dir).sort()], [`[setup-token] ${folder} []`, ['claude', 'out.txt']])
  }
}

/** Really opens the window, so only where nobody sits in front of the screen. */
async function realWindow(c: Ctx): Promise<void> {
  if (!process.env.GITHUB_ACTIONS || !['win32', 'darwin'].includes(process.platform)) return
  const dir = path.join(c.work, 'year97 real (window)')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  const out = path.join(dir, 'out.txt')
  const win = process.platform === 'win32'
  const exe = path.join(dir, win ? 'claude.cmd' : 'claude')
  if (win) {
    fs.writeFileSync(path.join(dir, 'look.ps1'), `$w = Add-Type -PassThru -Name W -Namespace Y -MemberDefinition '[DllImport("kernel32.dll")] public static extern IntPtr GetConsoleWindow(); [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);'\n$s = "$args terminal:$(-not [Console]::IsOutputRedirected -and -not [Console]::IsInputRedirected) seen:$($w::IsWindowVisible($w::GetConsoleWindow()))"\n[IO.File]::WriteAllText("$PSScriptRoot\\part.txt", $s)\nMove-Item "$PSScriptRoot\\part.txt" "$PSScriptRoot\\out.txt"\n`)
    fs.writeFileSync(exe, '@powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0look.ps1" %*\r\n')
  } else fs.writeFileSync(exe, '#!/bin/sh\nd=$(dirname "$0"); [ -t 0 ] && [ -t 1 ] && t=True || t=False\nprintf \'%s\' "$* terminal:$t seen:True" > "$d/part.txt"; mv "$d/part.txt" "$d/out.txt"\n', { mode: 0o755 })
  await openYearWindow(exe, null, claudeEnv(null, true))
  await soon(c, () => fs.existsSync(out), 90_000)
  c.same('window: it opens for real, in front of the person, in a terminal', fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : 'nothing opened', 'setup-token terminal:True seen:True')
}

function news(c: Ctx): void {
  const now = Date.parse('2027-02-01T12:00:00Z')
  const at = (days: number): number => now + days * DAY
  const say = (s: Any): Any => signInNews([{ id: 'a', enabled: true }], { a: { accountId: 'a', state: 'ready', checkedAt: now, ...s } }, undefined, now).map((n) => [n.kind, n.endsAt, n.year])
  c.same('notice: with one for a year, the end of the ordinary one is none', [say({ endsAt: at(2), year: { endsAt: at(300), inUse: false } }), say({ year: { endsAt: at(300), inUse: true } }), say({ endsAt: null, year: { endsAt: at(300), inUse: false } })], [[], [], []])
  const last = at(0) + ENDS_EARLY_MS + NOTICE_MS
  c.same('notice: ten days before the year is over', [say({ year: { endsAt: last, inUse: true } }), say({ year: { endsAt: last + 1, inUse: true } }), say({ endsAt: at(2), year: { endsAt: last, inUse: false } })], [[['ends', last, true]], [], [['ends', last, true]]])
  c.same('notice: an ordinary one that lasts longer than what is left of the year counts', [say({ endsAt: at(60), year: { endsAt: at(5), inUse: false } }), say({ endsAt: at(9), year: { endsAt: at(5), inUse: false } })], [[], [['ends', at(9), undefined]]])
  c.same('notice: one that cannot be used does not count', [say({ endsAt: at(2), year: { endsAt: at(300), inUse: false, wrong: 'refused' } }), say({ endsAt: at(2), year: { endsAt: at(300), inUse: false, wrong: 'other' } })], [[['ends', at(2), undefined]], [['ends', at(2), undefined]]])
}

const STAND_IN = `const fs = require('fs'), path = require('path')
const who = path.basename(process.env.CLAUDE_CONFIG_DIR || 'none'), file = path.join(__dirname, who + '.json')
const s = JSON.parse(fs.readFileSync(file, 'utf8')), said = process.argv.slice(2).join(' ')
fs.appendFileSync(path.join(__dirname, 'calls.txt'), who + ' ' + said + (process.env.CLAUDE_CODE_OAUTH_TOKEN ? ' WITH' : '') + '\\n')
if (said.startsWith('status') && s.unread) { console.log('busy'); process.exit(0) }
else if (said.startsWith('status')) { console.log(JSON.stringify(s.status)); process.exit(s.status.loggedIn ? 0 : 1) }
else if (said === 'logout') { s.status = { loggedIn: false, authMethod: 'none' }; fs.writeFileSync(file, JSON.stringify(s)) }
else if (said === 'login') { s.status = s.next; fs.writeFileSync(file, JSON.stringify(s)) }
`

async function accounts(c: Ctx): Promise<void> {
  const { same, check } = c
  const here = process.cwd()
  const asNode = process.env.ELECTRON_RUN_AS_NODE
  const dir = path.join(c.work, 'year97-standin')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}')
  fs.writeFileSync(path.join(dir, 'auth.js'), STAND_IN)
  const status = (days: number | null, more: Any = {}): Any => ({ loggedIn: true, authMethod: 'claude.ai', email: 'ada@example.com', subscriptionType: 'max', loginExpiresAt: days === null ? null : new Date(Date.now() + days * DAY).toISOString(), ...more })
  const OUT = { loggedIn: false, authMethod: 'none', loginExpiresAt: null }
  const set = (name: string, s: Any): void => fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(s))
  const open: AccountManager[] = []
  const all: Any[] = []
  const make = (name: string, first?: Any, more: { able?: boolean; two?: string } = {}) => {
    if (first) set(name, { status: first })
    const data = path.join(dir, `data-${name}`)
    fs.mkdirSync(data, { recursive: true })
    const one = (id: string, folder: string): Account => ({ id, provider: 'claude', name: id === 'ada' ? 'Ada' : 'Grace', role: '', accent: 'blue', configDir: path.join(dir, folder), enabled: true, createdAt: 1 }) as unknown as Account
    if (!fs.existsSync(path.join(data, 'accounts.json'))) fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify([one('ada', name), ...(more.two ? [one('grace', more.two)] : [])]))
    const states: string[] = []
    const changes: string[] = []
    const opened: Any[] = []
    const tries: string[] = []
    const answer: { now: YearTry; read?: Promise<void>; held?: Promise<void> } = { now: { said: 'works' } }
    const m = new (AccountManager as Any)(
      { dataDir: data, claudePath: () => process.execPath, ...(more.able === false ? {} : { yearBox: box }), signInChanged: (id: string) => changes.push(id), emit: (e: HubEvent) => { all.push(e); if (e.type === 'account-status') states.push(e.status.state) } },
      undefined, undefined, async (): Promise<Any> => { await answer.read; return { models: [], commands: [], usage: null } },
      { open: async (...a: Any[]) => { opened.push(a) }, try: async (_dir: string | null, token: string) => { tries.push(token); const { now, held } = answer; await held; return now } },
    ) as AccountManager
    open.push(m)
    return { m, data, states, changes, opened, tries, answer, id: 'ada', s: (id = 'ada') => m.statuses.get(id), token: (folder = name) => claudeEnv(path.join(dir, folder)).CLAUDE_CODE_OAUTH_TOKEN, news: () => signInNews(m.accounts, Object.fromEntries(m.statuses), undefined, Date.now()).map((n) => n.kind) }
  }
  const ends = (name: string): void => set(name, { status: OUT })
  /** Refreshed, with one for a year beside the ordinary one. */
  const withYear = async (name: string, days: number | null = 40) => {
    const t = make(name, status(days))
    await t.m.refresh('ada')
    await t.m.yearKeep('ada', ONE)
    return t
  }
  try {
    process.env.ELECTRON_RUN_AS_NODE = '1'
    process.chdir(dir)
    await Promise.all([
      part(c, 'keeping one', async () => {
        const t = make('keep', status(40), { two: 'keep2' })
        set('keep2', { status: status(20, { email: 'grace@example.com' }) })
        await t.m.refresh()
        await t.m.yearOpen('ada')
        same('Claude’s window: for this account’s folder, without any sign-in of the app’s own', [t.opened.length, t.opened[0]?.[1], 'CLAUDE_CODE_OAUTH_TOKEN' in (t.opened[0]?.[2] || {})], [1, path.join(dir, 'keep'), false])
        const no = async (text: string, now?: YearTry): Promise<Any> => { t.answer.now = now || { said: 'works' }; const r = await t.m.yearKeep('ada', text) as Any; return [r.ok, r.message, t.s()?.year] }
        const said = [await no('something else'), await no(ONE, { said: 'refused' }), await no(ONE, { said: 'unsure' })]
        check('not kept: something else, turned down, or not reachable, each said', said.every(([ok, , year]) => ok === false && year === undefined) && /not the sign-in/.test(said[0][1]) && /did not accept/.test(said[1][1]) && /could not be reached/.test(said[2][1]), JSON.stringify(said))
        same('not kept: nothing on the disk either', fs.existsSync(path.join(t.data, 'year-logins')), false)
        same('something that is no sign-in is not even tried', t.tries.length, 2)
        const week = Date.now() + 3 * DAY
        t.answer.now = { said: 'works' }
        const blind = await t.m.yearKeep('ada', TWO) as Any
        same('nothing tells whose it is: kept, and that is said', [blind.ok, blind.unsure, t.s()?.year?.inUse], [true, true, false])
        await t.m.yearForget('ada')
        ;(t.m as Any).setUsage('grace', { weekly: { utilization: 0.1, resetsAt: week + DAY } })
        t.answer.now = { said: 'works', weekAt: week + DAY + 5000 }
        const theirs = await t.m.yearKeep('ada', TWO) as Any
        same('this account’s own week is not known, but it is the week of another: held back, with its name', [theirs.ok, theirs.another, /looks like Grace’s/.test(theirs.message), t.s()?.year], [false, true, true, undefined])
        ;(t.m as Any).setUsage('ada', { weekly: { utilization: 0.4, resetsAt: week } })
        t.answer.now = { said: 'works', weekAt: week + 2 * DAY }
        const wrong = await t.m.yearKeep('ada', ONE) as Any
        same('one that looks like another account’s is held back and said', [wrong.ok, wrong.another, t.s()?.year], [false, true, undefined])
        const right = await t.m.yearKeep('ada', ONE, true) as Any
        same('and kept when the person says so', [right.ok, t.s()?.year?.inUse, Math.round((right.endsAt - Date.now()) / DAY)], [true, false, 365])
        t.answer.now = { said: 'works', weekAt: week + 60_000 }
        const same2 = await t.m.yearKeep('ada', ONE) as Any
        same('the same week is the same account, and nothing is asked', [same2.ok, same2.unsure], [true, undefined])
        const twice = await t.m.yearKeep('grace', ONE) as Any
        check('the same one for two accounts: no, and it says whose it is', twice.ok === false && /^Ada already has/.test(twice.message), twice.message)
        same('while the ordinary one lasts, the work stays on that one', [t.token(), t.s()?.state, typeof t.s()?.endsAt, t.changes], [undefined, 'ready', 'number', []])
        const none = make('unable', status(40), { able: false })
        await none.m.refresh('ada')
        same('a computer that cannot seal keeps none, and says so', [await none.m.yearOpen('ada').then(() => '', (e: Error) => e.message), await none.m.yearKeep('ada', ONE).then(() => '', (e: Error) => e.message)].map((s) => /no way to keep a sign-in encrypted/.test(s)), [true, true])
      }),

      part(c, 'the ordinary one ends', async () => {
        const t = await withYear('ends')
        const older = Date.now() - 1000
        ends('ends')
        t.states.length = 0
        const look = (words = TIME_LIMIT, from?: number): Promise<Any> => t.m.lookAgain('ada', words, from)
        same('two replies refused together: both can be sent again', await Promise.all([look(), look()]), ['changed', 'changed'])
        same('the account never counted as signed out', [t.states.includes('signed-out'), t.s()?.state, t.s()?.year?.inUse, t.news()], [false, 'ready', true, []])
        same('its programs have the other sign-in from now on, and are told once', [t.token(), t.changes], [ONE, ['ada']])
        same('who it is stays known', [t.s()?.email, t.s()?.plan], ['ada@example.com', 'Max'])
        const before = t.tries.length
        same('a program from before the change that is refused later: sent again, without asking Claude', [await look('Not logged in', older), t.tries.length - before], ['changed', 0])
        await t.m.refresh('ada')
        same('the next check leaves it like that', [t.s()?.state, t.s()?.year?.inUse, t.states.includes('signed-out'), t.changes.length], ['ready', true, false, 1])

        t.answer.now = { said: 'works' }
        same('refused on the new one, but it works when tried: nothing changes', [await look('Failed to authenticate', Date.now() + 1), t.s()?.year?.inUse], [false, true])
        t.answer.now = { said: 'unsure' }
        same('nor when Claude cannot be reached', [await look('Failed to authenticate', Date.now() + 1), t.s()?.year?.inUse], [false, true])
        t.answer.now = { said: 'refused' }
        same('turned down once more: now it is signed out, and that is told', [await look('OAuth token revoked', Date.now() + 1), t.s()?.state, t.s()?.year?.wrong, t.s()?.year?.inUse, t.news(), t.token()], [true, 'signed-out', 'refused', false, ['ended'], undefined])
        await t.m.refresh('ada')
        same('it stays so while Claude says no', t.s()?.state, 'signed-out')
        t.answer.now = { said: 'works' }
        await t.m.refresh('ada')
        same('a mistake at their end does not cost the year: it is back when Claude takes it again', [t.s()?.state, t.s()?.year?.inUse, t.token(), t.news()], ['ready', true, ONE, []])

        set('ends', { status: OUT, next: status(60) })
        t.m.login('ada')
        await soon(c, () => t.s()?.endsAt !== undefined)
        same('signed in again: back on the ordinary one, the other in reserve', [t.s()?.state, t.s()?.year?.inUse, t.token(), t.changes.at(-1)], ['ready', false, undefined, 'ada'])
      }),

      part(c, 'other ways it ends', async () => {
        const t = await withYear('closed')
        t.m.dispose()
        useYearLogin(path.join(dir, 'closed'), null)
        ends('closed')
        const next = make('closed')
        await next.m.refresh('ada')
        same('ended while the app was closed: it works at the next start, and was never out', [next.s()?.state, next.s()?.year?.inUse, next.states.includes('signed-out'), next.token(), next.s()?.email, next.news()], ['ready', true, false, ONE, 'ada@example.com', []])
        const p = await withYear('past')
        set('past', { status: status(-1) })
        await p.m.refresh('ada')
        same('past its last day: it changes before anything is refused', [p.s()?.state, p.s()?.year?.inUse, p.token()], ['ready', true, ONE])
        const w = await withYear('words', null)
        same('Claude Code names no end and still says signed in: the words of the refusal are enough', [await w.m.lookAgain('ada', TIME_LIMIT), w.s()?.year?.inUse], ['changed', true])
        for (let i = 0; i < 3; i++) await w.m.refresh('ada')
        same('and that is remembered: the next checks do not go back to it', [w.s()?.year?.inUse, w.token(), w.changes], [true, ONE, ['ada']])
        set('words', { status: status(null), next: status(null) })
        w.m.login('ada')
        await soon(c, () => w.s()?.year?.inUse === false)
        await w.m.refresh('ada')
        same('signed in again, still without an end: the new one counts', [w.s()?.year?.inUse, w.token()], [false, undefined])
        const f = await withYear('far', 40)
        for (let i = 0; i < 3; i++) { await f.m.lookAgain('ada', TIME_LIMIT, Date.now() + 1); await f.m.refresh('ada') }
        same('the same when it names an end that is far away', [f.s()?.year?.inUse, f.changes], [true, ['ada']])
        f.answer.now = { said: 'refused' }
        same('turned down then: back to the ordinary one, which its program still calls good', [await f.m.lookAgain('ada', TIME_LIMIT, Date.now() + 1), await f.m.refresh('ada'), f.s()?.state, f.s()?.year?.wrong, f.token()], ['changed', undefined, 'ready', 'refused', undefined])
        same('and refused there too: that is the end of it', [await f.m.lookAgain('ada', TIME_LIMIT, Date.now() + 1), await f.m.refresh('ada'), f.changes.length], [false, undefined, 2])
        f.answer.now = { said: 'works' }
        same('but Claude is asked once more, so a mistake at its end costs nothing', [await f.m.lookAgain('ada', TIME_LIMIT, Date.now() + 1), f.s()?.year?.inUse], ['changed', true])
        set('far', { status: status(40), next: status(60) })
        f.m.login('ada')
        await soon(c, () => f.s()?.endsAt !== undefined)
        await f.m.refresh('ada')
        same('signed in again: back on the ordinary one, and it stays there', [f.s()?.year?.inUse, f.token()], [false, undefined])
        const b = await withYear('busy')
        const { status: same40 } = JSON.parse(fs.readFileSync(path.join(dir, 'busy.json'), 'utf8'))
        set('busy', { status: same40, unread: true })
        same('Claude Code cannot be asked just then: the words are enough', [await b.m.lookAgain('ada', 'Failed to authenticate'), b.s()?.year?.inUse, await b.m.lookAgain('ada', TIME_LIMIT), b.s()?.year?.inUse], [false, false, 'changed', true])
        set('busy', { status: same40 })
        await b.m.refresh('ada')
        same('and it stays so when it answers again', [b.s()?.year?.inUse, b.changes], [true, ['ada']])
        const g = await withYear('person')
        set('person', { status: status(2, { email: 'grace@example.com' }) })
        await g.m.refresh('ada')
        same('signed in as somebody else since: the one for a year is not theirs, and that is shown', [g.s()?.email, g.s()?.year?.wrong, g.s()?.year?.whose, g.news()], ['grace@example.com', 'other', 'ada@example.com', ['ends']])
        ends('person')
        same('so their work never goes on with it', [await g.m.lookAgain('ada', TIME_LIMIT), g.s()?.state, g.token(), g.s()?.year?.wrong], [true, 'signed-out', undefined, 'other'])
        const y = await withYear('yearover')
        ends('yearover')
        await y.m.refresh('ada')
        const before = y.token()
        ;(y.m as Any).years.all.get('ada').endsAt = Date.now() - 1
        await y.m.refresh('ada')
        same('its year is over as well: signed out, and nothing of it is left', [before, y.s()?.state, y.token(), fs.readdirSync(path.join(y.data, 'year-logins'))], [ONE, 'signed-out', undefined, []])
        const p2 = await withYear('replaced')
        ends('replaced')
        await p2.m.refresh('ada')
        p2.answer.now = { said: 'refused' }
        let let2 = (): void => {}
        p2.answer.held = new Promise((r) => { let2 = r })
        const look2 = p2.m.lookAgain('ada', 'Failed to authenticate', Date.now() + 1)
        await soon(c, () => p2.tries.length === 2)
        p2.answer.now = { said: 'works' }
        p2.answer.held = undefined
        await p2.m.yearKeep('ada', TWO)
        let2()
        same('a new one takes its place while the old one is asked about: the answer about the old one does not touch it', [await look2, p2.s()?.state, p2.s()?.year?.wrong, p2.token(), p2.states.includes('signed-out')], ['changed', 'ready', undefined, TWO, false])
        const u = await withYear('unclear')
        same('a tool’s own sign-in ran out: that says nothing about this one', [await u.m.lookAgain('ada', 'The tracker MCP server failed to authenticate: OAuth token expired'), await u.m.lookAgain('ada', 'linear: OAuth token has expired'), u.s()?.year?.inUse], [false, false, false])
        same('words that do not say so change nothing', [await u.m.lookAgain('ada', 'Failed to authenticate'), u.s()?.year?.inUse], [false, false])
      }),

      part(c, 'taking it away', async () => {
        const none = (data: string): boolean => !everything(data).includes(box.seal(ONE))
        const t = await withYear('forget')
        same('there before', none(t.data), false)
        ends('forget')
        await t.m.lookAgain('ada', TIME_LIMIT)
        await t.m.yearForget('ada')
        same('removed while in use: signed out, and nothing is said to have run out', [t.s()?.state, t.s()?.year, t.news(), t.token(), none(t.data)], ['signed-out', undefined, [], undefined, true])
        const o = await withYear('logout')
        await o.m.logout('ada')
        same('signed out by hand: both are gone', [o.s()?.state, o.s()?.year, o.token(), none(o.data)], ['signed-out', undefined, undefined, true])
        const r = await withYear('remove')
        ends('remove')
        await r.m.lookAgain('ada', TIME_LIMIT)
        r.m.remove('ada')
        same('account removed: its sign-in for a year goes too', [r.token(), none(r.data)], [undefined, true])

        for (const how of ['yearForget', 'logout'] as const) {
          const d = await withYear(`during-${how}`)
          ends(`during-${how}`)
          await d.m.refresh('ada')
          let go = (): void => {}
          d.answer.read = new Promise((r) => { go = r })
          const check1 = d.m.refresh('ada')
          await c.pause(300)
          const away = d.m[how]('ada')
          // Signing out takes a moment of its own; the check is still running when that is done.
          if (how === 'logout') await soon(c, () => fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').includes('during-logout logout'))
          await c.pause(how === 'logout' ? 1200 : 200)
          go()
          await Promise.all([check1, away])
          same(`${how} while a check is running: signed out, not left as working`, [d.s()?.state, d.s()?.year, d.token()], ['signed-out', undefined, undefined])
        }

        const gate = (t: Any): (() => void) => { let go = (): void => {}; t.answer.held = new Promise<void>((r) => { go = r }); return () => { t.answer.held = undefined; go() } }
        const files = (t: Any): string[] => { try { return fs.readdirSync(path.join(t.data, 'year-logins')) } catch { return [] } }
        const l = make('try-logout', status(40))
        await l.m.refresh('ada')
        const letL = gate(l)
        const keptL = l.m.yearKeep('ada', ONE) as Promise<Any>
        await l.m.logout('ada')
        letL()
        same('signed out while a new one is tried: it is not kept after that', [(await keptL).ok, l.s()?.state, l.s()?.year, l.token(), files(l)], [false, 'signed-out', undefined, undefined, []])
        const n = await withYear('try-forget')
        const letN = gate(n)
        const keptN = n.m.yearKeep('ada', TWO) as Promise<Any>
        await n.m.yearForget('ada')
        letN()
        same('removed while a new one is tried: gone, and it stays gone', [(await keptN).ok, n.s()?.state, n.s()?.year, files(n)], [false, 'ready', undefined, []])
        const v = make('try-person', status(40))
        await v.m.refresh('ada')
        const letV = gate(v)
        const keptV = v.m.yearKeep('ada', ONE) as Promise<Any>
        set('try-person', { status: status(40, { email: 'grace@example.com' }) })
        await v.m.refresh('ada')
        letV()
        const saidV = await keptV
        check('somebody else signed in while it was tried: not kept as theirs, and said', saidV.ok === false && /was changed while this one was tried/.test(saidV.message) && !files(v).length, JSON.stringify([saidV, files(v)]))
        const h = await withYear('two-pastes')
        const letH = gate(h)
        const older = h.m.yearKeep('ada', ONE) as Promise<Any>
        h.answer.held = undefined
        const newer = await h.m.yearKeep('ada', TWO) as Any
        letH()
        ends('two-pastes')
        same('two pasted one after the other: the later one counts, whichever is answered first', [newer.ok, (await older).ok, await h.m.refresh('ada'), h.token()], [true, false, undefined, TWO])

        const z = await withYear('still-in', 1)
        await z.m.lookAgain('ada', TIME_LIMIT)
        const using = z.s()?.year?.inUse
        await z.m.yearForget('ada')
        const after = [z.s()?.state, z.news()]
        await z.m.refresh('ada')
        same('removed while in use, and the usual one was refused although its program calls it good: signed out, as the question said, and no news', [using, after, z.s()?.state, z.news()], [true, ['signed-out', []], 'signed-out', []])
        set('still-in', { status: status(1), next: status(60) })
        z.m.login('ada')
        await soon(c, () => z.s()?.state === 'ready')
        same('signed in again: it works', [z.s()?.state, z.news()], ['ready', []])

        const k = await withYear('stuck')
        ends('stuck')
        await k.m.refresh('ada')
        const its = path.join(k.data, 'year-logins', 'ada.json')
        fs.rmSync(its)
        fs.mkdirSync(its)
        const no = async (run: () => unknown): Promise<string> => { try { await run(); return '' } catch (e) { return (e as Error).message } }
        const said = [await no(() => k.m.yearForget('ada')), await no(() => k.m.logout('ada')), await no(() => k.m.remove('ada'))]
        same('its file cannot be deleted: each of the three says so and changes nothing', [said.map((s) => /could not be deleted from this computer, so nothing was changed/.test(s)), k.m.accounts.length, k.s()?.year?.inUse, k.token(), fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').includes('stuck logout')], [[true, true, true], 1, true, ONE, false])
      }),
    ])
    const calls = fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').split('\n')
    same('what asks about, makes or ends the ordinary sign-in never had the other one', [calls.length > 20, calls.filter((l) => l.endsWith('WITH'))], [true, []])
    const said = JSON.stringify(all)
    const disk = everything(dir)
    same('nothing the window was told, and no file, holds a sign-in', [ONE, TWO, ONE.slice(13, 40)].filter((s) => said.includes(s) || disk.includes(s)), [])
  } finally {
    for (const m of open) m.dispose()
    for (const f of fs.readdirSync(dir)) useYearLogin(path.join(dir, f.replace(/\.json$/, '')), null)
    process.chdir(here)
    if (asNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = asNode
  }
}

async function hubWork(c: Ctx): Promise<void> {
  const { same, check } = c
  type T = Parameters<Parameters<typeof work>[3]>[0]
  /** From now on a refused reply finds that the account has changed its sign-in. */
  const changes = (t: T): string[] => {
    const looks: string[] = []
    const m = t.h.accounts as Any
    m.lookAgain = async (id: string): Promise<string> => {
      const base = m.baseId(id)
      looks.push(base)
      m.host.signInChanged(base)
      return 'changed'
    }
    return looks
  }
  await Promise.all([
    work(c, 'year: the lead', true, async (t) => {
      const looks = changes(t)
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      const first = t.now(t.lead)
      t.say('And add the second quarter')
      first?.refuse()
      await soon(c, () => !!t.now(t.lead) && t.now(t.lead) !== first)
      same('the lead goes on by itself: same lead, a new program, the message once more and in its place', [t.h.lead(t.chat)?.id, first?.gone, t.heard('Northwind report'), t.heard('second quarter'), looks.length], [t.lead.id, true, 2, 0, 1])
      same('it had done nothing yet, so it hears the same words', t.heard('partway through'), 0)
      t.now(t.lead)?.finish('Here is the report.')
      await soon(c, () => t.heard('second quarter') === 1)
      t.now(t.lead)?.finish('Added.')
      await soon(c, () => !t.s(t.lead).busy)
      const items = t.s(t.lead).items as Any[]
      same('the chat has each message once, one quiet line about it, and no error', [items.filter((i) => i.kind === 'user').length, items.filter((i) => i.kind === 'notice').map((i) => [i.level, /carries on with it/.test(i.text)])], [2, [['info', true]]])
    }),

    work(c, 'year: refused twice', true, async (t) => {
      const looks = changes(t)
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      const first = t.now(t.lead)
      first?.refuse()
      await soon(c, () => !!t.now(t.lead) && t.now(t.lead) !== first)
      t.now(t.lead)?.refuse()
      await soon(c, () => !t.s(t.lead).busy)
      await c.pause(60)
      same('refused on the next one too: it is not sent a third time, and the failure is shown', [t.heard('Northwind report'), looks.length, t.s(t.lead).busy], [2, 2, false])
    }),

    work(c, 'year: tasks', true, async (t) => {
      const [one, two] = t.claude
      const looks = changes(t)
      const task = t.give(one, 'Add up the invoices')
      await soon(c, () => !!t.now(one))
      const first = t.now(one)!
      first.host.emit({ type: 'tool-start', id: 'x1', name: 'Read', input: {} } as Any)
      first.host.emit({ type: 'tool-end', id: 'x1', output: 'ok' } as Any)
      first.refuse()
      await soon(c, () => !!t.now(one) && t.now(one) !== first)
      same('a task stays with its owner and goes on', [task.to, task.status, task.moves || 0, t.heard('Add up the invoices, all of it')], [one.id, 'running', 0, 2])
      same('it was under way, so it is told to look at what is done', t.heard('partway through', one), 1)
      t.now(one)?.finish()
      await soon(c, () => task.status === 'done')
      same('and is finished', [task.status, looks.length], ['done', 1])

      const letters = t.give(two, 'Send the letters')
      await soon(c, () => !!t.now(two))
      t.now(two)?.refuse({ noReplay: true })
      await soon(c, () => letters.status === 'failed')
      same('what may have been done already is not repeated by itself', [letters.status, letters.to, t.heard('Send the letters, all of it')], ['failed', two.id, 1])
    }),

    work(c, 'year: a program from before', true, async (t) => {
      const one = t.claude[0]
      const looks: string[] = []
      t.h.accounts.lookAgain = async (id: string) => { looks.push(id); return false }
      const task = t.give(one, 'Add up the invoices')
      await soon(c, () => !!t.now(one))
      const first = t.now(one)
      t.h.accounts.host.signInChanged(one.id)
      same('the account changes while a reply is written: the reply is not cut off', [first?.gone, task.status], [false, 'running'])
      first?.refuse()
      await soon(c, () => !!t.now(one) && t.now(one) !== first)
      same('refused after that: it goes on with the new one, and the account is not even looked at', [task.status, looks.length, Work.all.filter((w) => w.s === t.s(one)).length], ['running', 0, 2])
    }),

    work(c, 'year: removing the account', true, async (t) => {
      const one = t.claude[0]
      const task = t.give(one, 'Add up the invoices')
      await soon(c, () => !!t.now(one))
      const real = t.h.accounts.dropYear.bind(t.h.accounts)
      t.h.accounts.dropYear = () => { throw new Error('stuck') }
      const said = await t.hub.removeAccount(one.id).then(() => '', (e: Error) => e.message)
      same('its sign-in for a year cannot be deleted: the account and its work stay as they are', [said, !!t.h.accounts.get(one.id), task.status, t.now(one)?.gone], ['stuck', true, 'running', false])
      t.h.accounts.dropYear = real
    }),

    work(c, 'year: Stop', true, async (t) => {
      let go = (): void => {}
      t.h.accounts.lookAgain = () => new Promise((r) => { go = () => r('changed') })
      t.say('Go on with the Northwind report')
      await soon(c, () => !!t.now(t.lead))
      t.now(t.lead)?.refuse()
      await c.pause(30)
      await t.hub.stop(t.chat.id, t.lead.id)
      await soon(c, () => !t.s(t.lead).busy)
      go()
      await c.pause(80)
      same('Stop while it changes: nobody carries it on', [t.s(t.lead).busy, t.heard('Northwind report')], [false, 1])
    }),

    work(c, 'year: a question on the side', true, async (t) => {
      const programs: Any[] = []
      const real = t.h.sideRuntime.bind(t.hub)
      t.h.sideRuntime = (...a: Any[]) => {
        const { host } = real(...a).o
        const p: Any = { at: Date.now(), gone: false, prepare() {}, send() {}, interrupt: async () => {}, setPermission: async () => {}, dispose() { p.gone = true }, end: (ev: Any) => { if (!p.gone) host.emit({ type: 'turn-end', resultText: '', durationMs: 1, ...ev }) } }
        programs.push(p)
        return p
      }
      const froms: number[] = []
      let said: Any = 'changed'
      t.h.accounts.lookAgain = async (_id: string, _words: string, from: number) => { froms.push(from); return said }
      const turn = (): Any => t.hub.side.thread(t.chat.id).at(-1)
      const refused = { status: 'error', reason: 'auth', error: TIME_LIMIT }
      t.hub.side.ask(t.chat.id, 'How far is it?')
      programs.at(-1).end(refused)
      await soon(c, () => programs.length === 2)
      same('a question on the side is asked once more by itself', [turn().status, programs.map((p) => p.gone)], ['answering', [true, false]])
      check('and the look knows when the refused program had started', froms.length > 0 && froms.every((f) => typeof f === 'number' && f <= programs[1].at), JSON.stringify(froms))
      programs.at(-1).end({ status: 'done', resultText: 'Half way.' })
      same('its answer is the answer', [turn().status, turn().answer], ['done', 'Half way.'])
      t.hub.side.ask(t.chat.id, 'And now?')
      programs.at(-1).end(refused)
      await soon(c, () => programs.length === 4)
      programs.at(-1).end(refused)
      await c.pause(40)
      same('refused twice: it ends there and says why', [turn().status, /sign in again/.test(turn().error), programs.length], ['failed', true, 4])
      said = false
      t.hub.side.ask(t.chat.id, 'Still?')
      programs.at(-1).end(refused)
      await soon(c, () => turn().status === 'failed')
      same('without another sign-in it says so at once', [turn().status, /sign in again/.test(turn().error), programs.length], ['failed', true, 5])
    }),

    work(c, 'year: short questions', true, async (t) => {
      const o = { configDir: null, cwd: c.work, system: '', prompt: 'x' }
      const asked = async (words: string, said: Any, times = 1): Promise<Any> => {
        let n = 0
        t.h.accounts.lookAgain = async () => said
        const r = await t.h.askSignedIn(t.lead, o, async () => { if (n++ < times) throw new Error(words); return 'A title' }).catch((e: Error) => e.message)
        return [r, n]
      }
      same('a title or a rewrite is asked once more after the change', await asked(TIME_LIMIT, 'changed'), ['A title', 2])
      same('and only then, and only once', [await asked(TIME_LIMIT, false), await asked('socket hang up', 'changed'), await asked(TIME_LIMIT, 'changed', 5)], [[TIME_LIMIT, 1], ['socket hang up', 1], [TIME_LIMIT, 2]])
    }),
  ])
  check('stand-ins only', Work.all.length > 0, '')
}

export default async function year97(c: Ctx): Promise<void> {
  await part(c, 'reading', () => reading(c))
  await part(c, 'kept', () => kept(c))
  await part(c, 'given', () => given(c))
  await part(c, 'tried', () => tried(c))
  await part(c, 'windows', () => windows(c))
  await part(c, 'news', () => news(c))
  await part(c, 'the real window', () => realWindow(c))
  await accounts(c)
  await hubWork(c)
}
