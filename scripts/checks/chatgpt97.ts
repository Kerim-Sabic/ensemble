// A ChatGPT account stays signed in (9.7): its sign-in is renewed long before it runs out, by one program that is left to
// finish; signing in again keeps the old one until the new one is there; and a refused reply has it renewed and goes on.
// Invented sign-ins only. The bundled Codex itself is asked too, against a stand-in server on this computer: it reaches nothing else.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { AccountManager, type ChatgptTools } from '../../src/main/accounts'
import { findCodex } from '../../src/main/locate'
import { probeCodex } from '../../src/main/providers/codex-probe'
import { askCodexOnce } from '../../src/main/providers/codex'
import { codexFresh, codexLeave, codexSignedAt, codexSignIn, PATIENCE, renewCodex, type Renewed } from '../../src/main/providers/codex-signin'
import { CodexWire } from '../../src/main/providers/codex-wire'
import { isChatgptSignInText, signInNews } from '../../src/shared/signin'
import type { Account, HubEvent, LoginProgress } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { part, soon } from './signin97'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const DAY = 86_400_000
/** What Codex and OpenAI say when a ChatGPT sign-in is over, word for word. */
const REVOKED = 'Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.'

function words(c: Ctx): void {
  c.same('words: every way of saying that the sign-in is over is known', [
    REVOKED, 'Your access token could not be refreshed.', 'Your access token could not be refreshed because your refresh token was already used. Please log out and sign in again.', 'Encountered invalidated oauth token for user, failing request', 'unexpected status 401 Unauthorized: Missing bearer or basic authentication in header', 'Your session has ended. Please log in again.', 'Not logged in',
    'Not logged in. Run `codex login` or set CODEX_API_KEY.', 'exceeded retry limit, last status: 401 Unauthorized', 'Your authentication session could not be refreshed automatically. Please log out and sign in again.', 'Your authentication token has been invalidated. Please try signing in again.',
  ].filter((t) => !isChatgptSignInText(t)), [])
  c.same('words: other failures are not taken for it', ['You’ve hit your usage limit. Try again at 4:01 PM.', 'stream disconnected before completion', 'Selected model is at capacity. Please try a different model.', '', undefined,
    'MCP server "tracker" failed: 401', 'The tracker MCP server is not logged in. Run `codex mcp login tracker`.', 'error loading src/pages/login.tsx: file is locked', 'tool call failed: HTTP 401 from https://api.example.com', 'context window exceeded while reading LoginForm'].filter((t) => isChatgptSignInText(t)), [])
}

async function accounts(c: Ctx): Promise<void> {
  const { same, check } = c
  const root = path.join(c.work, 'chatgpt97-accounts')
  fs.rmSync(root, { recursive: true, force: true })
  const open: AccountManager[] = []
  const make = async (name: string, days: number, method = 'ChatGPT') => {
    const data = path.join(root, name)
    fs.mkdirSync(data, { recursive: true })
    fs.writeFileSync(path.join(data, 'accounts.json'), JSON.stringify([{ id: 'gpt', provider: 'chatgpt', name: 'Grace', role: '', accent: 'green', configDir: path.join(data, 'home'), enabled: true, createdAt: 1 }]))
    /** `at`: when the sign-in was made. `says`: what a renewal comes to. */
    const now = { at: Date.now() - days * DAY as number | null, says: 'renewed' as Renewed, email: 'grace@example.com', atWork: false, sign: async (_stop: AbortSignal): Promise<string | null> => null, hold: undefined as Promise<void> | undefined }
    const states: string[] = [], changes: string[] = [], opened: string[] = [], progress: LoginProgress[] = []
    let renewals = 0
    const tools: ChatgptTools = {
      find: () => process.execPath,
      status: async () => (now.at === null ? { signedIn: false } : { signedIn: true, method }),
      probe: async () => ({ models: [], usage: null, email: now.email, plan: 'Pro', pays: method === 'ChatGPT' ? 'plan' : 'api' }) as Any,
      signedAt: () => now.at,
      renew: async () => { renewals++; await now.hold; if (now.says === 'renewed') now.at = Date.now(); return now.says },
      signIn: async (_exe, _dir, stop, show) => { show('https://auth.example.com/sign-in'); return now.sign(stop) },
    }
    const m = new (AccountManager as Any)({ dataDir: data, claudePath: () => process.execPath, atWork: () => now.atWork, openLink: (u: string) => opened.push(u), signInChanged: (id: string) => changes.push(id), emit: (e: HubEvent) => { if (e.type === 'account-status') states.push(e.status.state); if (e.type === 'login') progress.push(e.progress) } }, undefined, undefined, undefined, undefined, tools) as AccountManager
    open.push(m)
    await m.refresh('gpt')
    return { m, now, states, changes, opened, progress, renewals: () => renewals, s: () => m.statuses.get('gpt'), news: () => signInNews(m.accounts, Object.fromEntries(m.statuses), undefined, Date.now()).map((n) => n.kind) }
  }
  try {
    await Promise.all([
      part(c, 'renewing in time', async () => {
        const [young, due] = [await make('young', 4), await make('due', 6)]
        same('renewed days before it runs out, and not before that', [young.renewals(), due.renewals(), due.s()?.state, Math.abs(Date.now() - (due.s()?.renewedAt || 0)) < 5000], [0, 1, 'ready', true])
        const busy = await make('busy', 1)
        busy.now.atWork = true
        busy.now.at = Date.now() - 6 * DAY
        await busy.m.refresh('gpt')
        const waited = busy.renewals()
        busy.now.at = Date.now() - 8 * DAY
        await busy.m.refresh('gpt')
        same('while somebody works on the account it waits, but not for ever', [waited, busy.renewals()], [0, 1])
        const dead = await make('dead', 1)
        dead.now.at = Date.now() - 6 * DAY
        dead.now.says = 'over'
        for (let i = 0; i < 3; i++) await dead.m.refresh('gpt')
        same('turned down ahead of time: what it has still works, so nobody is signed out for it, and it is not asked again and again', [dead.s()?.state, dead.renewals(), dead.states.includes('signed-out')], ['ready', 1, false])
        same('it is said days before it has run out, with the day', [dead.s()?.endsAt, dead.s()?.renewedAt, dead.news(), signInNews(dead.m.accounts, Object.fromEntries(dead.m.statuses), undefined, Date.now())[0]?.again], [dead.now.at! + 10 * DAY, dead.now.at, ['ends'], true])
        const again = await make('dead-again', 6)
        fs.copyFileSync(path.join(root, 'dead', 'sign-ins.json'), path.join(root, 'dead-again', 'sign-ins.json'))
        same('and it is forgotten once there is a new one', [again.s()?.endsAt, again.news()], [undefined, []])
        const past = await make('past', 1)
        past.now.at = Date.now() - 10.1 * DAY
        past.now.says = 'over'
        await past.m.refresh('gpt')
        same('turned down after it had run out: signed out, before anybody works on it', [past.s()?.state, past.news()], ['signed-out', ['ended']])
        past.now.says = 'renewed'
        ;(past.m as Any).renewNext.clear()
        await past.m.refresh('gpt')
        same('taken after all: back', [past.s()?.state, past.s()?.endsAt, past.news()], ['ready', undefined, []])
        const slow = await make('slow', 1)
        slow.now.at = Date.now() - 6 * DAY
        slow.states.length = 0
        let go = (): void => {}
        slow.now.hold = new Promise((r) => { go = r })
        const check1 = slow.m.refresh('gpt')
        await soon(c, () => slow.states.length > 0)
        same('while it is renewed the account can be worked on', slow.states, ['ready'])
        go()
        await check1
        const key = await make('key', 40, 'an API key - sk-***')
        same('an API key has no date, and says none', key.s()?.renewedAt, undefined)
      }),

      part(c, 'a refused reply', async () => {
        const t = await make('refused', 1)
        const look = (): Promise<Any> => t.m.lookAgain('gpt', REVOKED)
        same('two refused together: renewed once, and both can be sent again', [await Promise.all([look(), look()]), t.renewals(), t.changes], [['changed', 'changed'], 1, ['gpt']])
        same('the account never counted as signed out', [t.s()?.state, t.states.includes('signed-out'), t.news()], ['ready', false, []])
        same('refused right after that: it is not the sign-in, so it is not tried for ever', [await look(), t.s()?.state, t.changes.length], [false, 'ready', 1])
        t.now.at = Date.now() - DAY
        t.now.says = 'unsure'
        same('nothing is settled: nothing changes', [await look(), t.s()?.state], [false, 'ready'])
        t.now.says = 'over'
        same('OpenAI does not take it any more: signed out at once, and that is told', [await look(), t.s()?.state, t.news()], [true, 'signed-out', ['ended']])
        await t.m.refresh('gpt')
        await t.m.refresh('gpt')
        const asked = t.renewals()
        await t.m.refresh('gpt')
        same('it stays out although its program still finds one there, and OpenAI is not asked at every check', [t.s()?.state, t.renewals() - asked], ['signed-out', 0])
        t.now.says = 'renewed'
        ;(t.m as Any).renewNext.clear()
        await t.m.refresh('gpt')
        same('a mistake at its end passes by itself', [t.s()?.state, t.news()], ['ready', []])
        t.now.at = Date.now() - DAY
        t.now.says = 'over'
        await look()
        t.now.at = Date.now()
        await t.m.refresh('gpt')
        same('signed in again somewhere else: that counts', t.s()?.state, 'ready')
        t.now.at = null
        same('gone from the computer: signed out', [await look(), t.s()?.state], [true, 'signed-out'])
        const key = await make('refused-key', 30, 'an API key - sk-***')
        same('an API key is not renewed', [await key.m.lookAgain('gpt', '401 Unauthorized'), key.renewals()], [false, 0])
      }),

      part(c, 'signing in', async () => {
        const t = await make('sign', 1)
        const at = t.now.at
        let stop: AbortSignal | undefined
        t.now.sign = (s) => new Promise((r) => { stop = s; s.addEventListener('abort', () => r('Cancelled.')) })
        t.m.login('gpt')
        await soon(c, () => t.opened.length > 0)
        same('the page opens in the browser, and the account works on meanwhile', [t.opened, t.progress.at(-1)?.state, t.progress.at(-1)?.url, t.s()?.state], [['https://auth.example.com/sign-in'], 'waiting', 'https://auth.example.com/sign-in', 'ready'])
        t.m.cancelLogin('gpt')
        await c.pause(30)
        same('called off: still signed in, as before', [stop?.aborted, t.progress.at(-1)?.state, t.s()?.state, t.now.at === at, t.states.includes('signed-out')], [true, 'cancelled', 'ready', true, false])
        t.now.sign = async () => 'Nobody finished it in the browser within ten minutes.'
        t.m.login('gpt')
        await soon(c, () => t.progress.at(-1)?.state === 'failed')
        check('not finished: said, with what still works', /ten minutes\. The sign-in you have still works\./.test(t.progress.at(-1)?.message || ''), t.progress.at(-1)?.message || '')
        t.now.sign = async () => { t.now.at = Date.now(); t.now.email = 'ada@example.com'; return null }
        t.m.login('gpt')
        await soon(c, () => t.progress.at(-1)?.state === 'success')
        same('finished, with another address: both are named', t.progress.at(-1)?.other, { was: 'grace@example.com', now: 'ada@example.com' })
        t.now.says = 'over'
        t.now.at = Date.now() - DAY
        await t.m.lookAgain('gpt', REVOKED)
        t.now.sign = async () => { t.now.at = Date.now(); return null }
        t.m.login('gpt')
        await soon(c, () => t.s()?.state === 'ready')
        same('after it had ended: back, and the notice is gone', [t.s()?.state, t.news()], ['ready', []])
      }),
    ])
  } finally {
    for (const m of open) m.dispose()
  }
}

/** The details of an account are asked in passing, by a program that may be renewing the sign-in at that moment. */
async function gently(c: Ctx): Promise<void> {
  const dir = path.join(c.work, 'chatgpt97-gently')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}')
  fs.writeFileSync(path.join(dir, 'app-server.js'), `let buf = ''
process.stdin.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); if (m.id) console.log(JSON.stringify({ id: m.id, result: { data: [] } })) } })
process.stdin.on('end', () => setTimeout(() => { require('fs').writeFileSync(require('path').join(__dirname, 'saved.txt'), 'yes'); process.exit(0) }, 300))`)
  const [here, asNode] = [process.cwd(), process.env.ELECTRON_RUN_AS_NODE]
  try {
    process.env.ELECTRON_RUN_AS_NODE = '1'
    process.chdir(dir)
    await probeCodex(process.execPath, dir, 'models')
    await soon(c, () => fs.existsSync(path.join(dir, 'saved.txt')))
    c.same('a program that was only asked something may finish what it is saving', fs.existsSync(path.join(dir, 'saved.txt')), true)
  } finally {
    process.chdir(here)
    if (asNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = asNode
  }
}

async function real(c: Ctx): Promise<void> {
  const { same, check } = c
  const exe = findCodex()
  if (!exe) return check('the bundled Codex is there', false)
  const root = path.join(c.work, 'chatgpt97-real')
  fs.rmSync(root, { recursive: true, force: true })
  const seconds = (): number => Math.floor(Date.now() / 1000)
  const b64 = (o: Any): string => Buffer.from(JSON.stringify(o)).toString('base64url')
  const invented = (n: number, days: number): string => `${b64({ alg: 'none' })}.${b64({ n, iat: seconds(), exp: seconds() + days * 86400, email: 'ada@example.com', 'https://api.openai.com/auth': { chatgpt_plan_type: 'pro', chatgpt_user_id: 'user-1', chatgpt_account_id: 'acc-1' } })}.c2ln`
  const servers: http.Server[] = []
  const ports = new Map<string, number>()
  /** Gives each key once, as OpenAI does. */
  const make = async (name: string, days: number, refuse?: [number, Any], delay = 0) => {
    let turn = 1
    const says = { refuse, hang: false }
    const asked: string[] = []
    const srv = http.createServer((q, r) => {
      let text = ''
      q.on('data', (d) => (text += d))
      q.on('end', () => {
        const say = (code: number, j: Any): void => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(j)) }
        if (!q.url?.split('?')[0].endsWith('/oauth/token')) return say(404, {})
        const v = text.startsWith('{') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text))
        // Codex asks for a key for OpenAI's API too when somebody signs in. A plan alone has none.
        if (!['refresh_token', 'authorization_code'].includes(v.grant_type)) return say(400, {})
        asked.push(v.grant_type)
        if (says.hang) return
        if (says.refuse) return say(...says.refuse)
        if (v.grant_type === 'refresh_token' && v.refresh_token !== `key-${turn}`) return say(400, { error: { code: 'refresh_token_reused' } })
        turn++
        const n = turn
        setTimeout(() => say(200, { id_token: invented(n, 1), access_token: invented(n, 10), refresh_token: `key-${n}` }), delay)
      })
    })
    servers.push(srv)
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
    const port = (srv.address() as { port: number }).port
    const home = path.join(root, name)
    const file = path.join(home, 'auth.json')
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(path.join(home, 'config.toml'), `chatgpt_base_url = "http://127.0.0.1:${port}/backend-api/"\ncli_auth_credentials_store = "file"\n[analytics]\nenabled = false\n`)
    fs.writeFileSync(file, JSON.stringify({ auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens: { id_token: invented(1, 1), access_token: invented(1, 10 - days), refresh_token: 'key-1', account_id: 'acc-1' }, last_refresh: new Date().toISOString() }))
    const then = seconds() - days * 86400
    fs.utimesSync(file, then, then)
    ports.set(home, port)
    return { home, file, asked, says, cut: (): void => srv.closeAllConnections(), last: (): string => `key-${turn}`, key: (): string => JSON.parse(fs.readFileSync(file, 'utf8')).tokens.refresh_token }
  }
  const launch = CodexWire.launch
  const { other } = PATIENCE
  /** A program of somebody else's, or an agent's: started like ours, and left to the check. */
  const program = (home: string): CodexWire => {
    const w = new CodexWire(exe, home, { note: () => {}, gone: () => {}, ask: async () => null })
    void w.call('initialize', { clientInfo: { name: 'check', title: 'check', version: '1' }, capabilities: null }, 60_000).then(() => { w.notify('initialized'); return w.call('account/read', { refreshToken: true }, 60_000) }).catch(() => undefined)
    return w
  }
  try {
    PATIENCE.other = 8000
    CodexWire.launch = (program, env) => {
      const at = `http://127.0.0.1:${ports.get(env.CODEX_HOME)}`
      return spawn(program, ['app-server'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...env, CODEX_REFRESH_TOKEN_URL_OVERRIDE: `${at}/oauth/token`, CODEX_REVOKE_TOKEN_URL_OVERRIDE: `${at}/oauth/revoke`, CODEX_APP_SERVER_LOGIN_ISSUER: at, HTTP_PROXY: 'http://127.0.0.1:9', HTTPS_PROXY: 'http://127.0.0.1:9', NO_PROXY: '127.0.0.1,localhost' } })
    }
    await Promise.all([
      part(c, 'Codex renews', async () => {
        const t = await make('renew', 6)
        same('Codex renews it, saves it, and is left to finish', [await renewCodex(exe, t.home), t.key(), Date.now() - (codexSignedAt(t.home) || 0) < 20_000, t.asked], ['renewed', 'key-2', true, ['refresh_token']])
      }),
      part(c, 'Codex is turned down', async () => {
        const [over, busy] = [await make('over', 6, [401, { error: { code: 'refresh_token_invalidated' } }]), await make('away', 6, [503, {}])]
        same('turned down for good, and only not reachable, are told apart, and neither costs what is there', [...await Promise.all([over, busy].map((t) => renewCodex(exe, t.home))), over.key(), busy.key()], ['over', 'unsure', 'key-1', 'key-1'])
      }),
      part(c, 'Codex could not save', async () => {
        const t = await make('held', 6)
        const win = process.platform === 'win32'
        const holder = win ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'Read'); 'open'; Start-Sleep 30"], { windowsHide: true, env: { ...process.env, HELD: t.file }, stdio: ['ignore', 'pipe', 'ignore'] }) : null
        if (holder) await new Promise((r) => holder.stdout!.once('data', r))
        else fs.chmodSync(t.file, 0o400)
        const said = await renewCodex(exe, t.home)
        same('another program holds the file: the key is not used up for one that would be lost', [said, t.asked, t.key()], ['unsure', [], 'key-1'])
        if (holder) { holder.kill(); await new Promise((r) => holder.once('exit', r)) } else fs.chmodSync(t.file, 0o600)
        same('and the next time it is renewed', [await renewCodex(exe, t.home), t.key()], ['renewed', 'key-2'])
      }),
      part(c, 'a slow answer', async () => {
        const t = await make('slow', 12, undefined, 3000)
        same('run out, and OpenAI takes its time: the program renews it as it starts, and it is not asked once more', [await codexFresh(exe, t.home), t.asked, t.key()], ['renewed', ['refresh_token'], 'key-2'])
      }),
      part(c, 'a program that is closed', async () => {
        const [old, young] = [await make('closed', 12, undefined, 2500), await make('closed-young', 6)]
        same('only a sign-in that may have run out gives a program longer to leave', [codexLeave(old.home), codexLeave(young.home), codexLeave(path.join(root, 'nobody'))], [PATIENCE.answer, undefined, undefined])
        const w = program(old.home)
        await soon(c, () => old.asked.length > 0)
        await w.close(codexLeave(old.home))
        same('an agent’s program closed while it renews saves the new one first', [old.key(), await renewCodex(exe, old.home)], ['key-2', 'renewed'])
      }),
      part(c, 'another program was quicker', async () => {
        const t = await make('quicker', 6, undefined, 4000)
        const w = program(t.home)
        await soon(c, () => t.asked.length > 0)
        same('its new one is waited for, and nobody counts as signed out', [await renewCodex(exe, t.home), t.key()], ['renewed', 'key-2'])
        await w.close()
      }),
      part(c, 'not reachable at first', async () => {
        const t = await make('first', 12, [503, {}])
        const first = await codexFresh(exe, t.home)
        t.says.refuse = undefined
        const waits = [1, 2, 3].map(() => codexFresh(exe, t.home))
        t.asked.length = 0
        same('one try fails: those that start after it wait for one renewal once more', [first, await Promise.all(waits), t.asked, t.key()], ['unsure', ['renewed', 'renewed', 'renewed'], ['refresh_token'], 'key-2'])
        const key = await make('api', 12)
        fs.writeFileSync(key.file, JSON.stringify({ auth_mode: 'apikey', OPENAI_API_KEY: 'sk-invented' }))
        const then = seconds() - 12 * 86400
        fs.utimesSync(key.file, then, then)
        same('an API key has nothing to renew, and that is asked once', [await codexFresh(exe, key.home), codexFresh(exe, key.home), key.asked], ['unsure', undefined, []])
        const no = await make('no', 9.5, [401, { error: { code: 'refresh_token_invalidated' } }])
        same('turned down for good while it still works: the next program does not wait for that again', [await renewCodex(exe, no.home), codexFresh(exe, no.home)], ['over', undefined])
        const away = await make('away-long', 12)
        away.says.hang = true
        const stop = new AbortController()
        const ask = (more: Any): Promise<string> => askCodexOnce({ configDir: away.home, cwd: root, executable: exe, system: '', prompt: 'x', ...more }).then(() => 'answered', (e: Error) => e.message)
        const asked = [ask({ signal: stop.signal }), ask({ timeoutMs: 400 })]
        await soon(c, () => away.asked.length > 0)
        stop.abort()
        const at = Date.now()
        same('a short question does not outlast its own end while it waits for that', [await Promise.all(asked), Date.now() - at < 3000], [['Cancelled.', 'Timed out.'], true])
        away.says.hang = false
        away.says.refuse = [503, {}]
        away.cut()
      }),
      part(c, 'several start together', async () => {
        const [t, young] = [await make('together', 12), await make('young', 6)]
        const waits = [1, 2, 3].map(() => codexFresh(exe, t.home))
        same('after a long time off, three that start together all wait, and use the key once', [await Promise.all(waits), t.asked, t.key(), codexFresh(exe, t.home)], [['renewed', 'renewed', 'renewed'], ['refresh_token'], 'key-2', undefined])
        same('and nobody waits when there is time left, or no sign-in in a file', [codexFresh(exe, young.home), codexFresh(exe, path.join(root, 'nobody'))], [undefined, undefined])
      }),
      // Codex's sign-in page needs a fixed port, and would call off one the person has open. So only where nobody sits.
      process.env.GITHUB_ACTIONS ? part(c, 'Codex signs in', async () => {
        const t = await make('sign-in', 1)
        const off = new AbortController()
        let kept = ''
        const cancelled = await codexSignIn(exe, t.home, off.signal, () => { kept = t.key(); off.abort() })
        same('while the browser is open, and after it was called off, the sign-in there is stays', [kept, cancelled, t.key()], ['key-1', 'Cancelled.', 'key-1'])
        const late = await make('sign-in-late', 12)
        const leave = new AbortController()
        const left = await codexSignIn(exe, late.home, leave.signal, () => setTimeout(() => leave.abort(), 9000))
        same('the old one had run out and was renewed as Codex started: that is not taken for the new one', [left, late.key(), late.asked], ['Cancelled.', 'key-2', ['refresh_token']])
        const finish = async (redirect: 'follow' | 'manual'): Promise<Any> => {
          const from = Date.now()
          const done = await codexSignIn(exe, t.home, new AbortController().signal, (url) => {
            const u = new URL(url)
            void fetch(`${u.searchParams.get('redirect_uri')}?code=abc&state=${u.searchParams.get('state')}`, { redirect }).catch(() => undefined)
          })
          const took = Date.now() - from
          await soon(c, () => t.key() === t.last())
          return [done, t.key() === t.last(), t.asked.filter((x) => x === 'authorization_code').length, took < 60_000]
        }
        same('finished in the browser: the new one takes its place, also when OpenAI says nothing more about the account just then', await finish('follow'), [null, true, 1, true])
        same('finished, and the tab closed before its last page: that counts too', await finish('manual'), [null, true, 2, true])
      }) : undefined,
    ])
    await soon(c, () => CodexWire.running.size === 0, 20_000)
    same('no program is left', CodexWire.running.size, 0)
  } finally {
    CodexWire.launch = launch
    PATIENCE.other = other
    for (const s of servers) s.close()
  }
}

export default async function chatgpt97(c: Ctx): Promise<void> {
  await part(c, 'words', () => words(c))
  await accounts(c)
  await part(c, 'gently', () => gently(c))
  await part(c, 'the real Codex', () => real(c))
}
