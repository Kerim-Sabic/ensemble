// Three tools for agents (10.0): several exact changes at once, the tests named after a change, and a check's result
// that still holds. The attacks: a change that fits only half, the app ended in the middle, links and settings files,
// and every way a result can have gone stale without being seen.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { small, type Small } from './runner10-kit'
import { coveredBy } from '../../src/main/code/covers'
import { onlyChecks } from '../../src/main/engine/still'
import { editRules, shellRules } from '../../src/main/engine/shell-rights'
import { tellTests } from '../../src/main/providers/claude'
import { toolText } from '../../src/main/providers/types'
import { changeFiles, finishEdits } from '../../src/main/safe/edits'
import { Steps } from '../../src/main/undo/steps'
import { describeTool } from '../../src/shared/tools'

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-tools-')))
  const data = path.join(tmp, 'data')
  const shop = path.join(tmp, 'shop')
  const put = (rel: string, text: string): void => { const f = path.join(shop, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text) }
  const read = (rel: string): string => fs.readFileSync(path.join(shop, rel), 'utf8')
  const edit = (list: { path: string; old?: string; new: string; all?: boolean }[]) => changeFiles(shop, data, list)
  const litter = (): string[] => [...fs.readdirSync(shop), ...fs.readdirSync(path.join(shop, 'src')), ...(fs.existsSync(path.join(data, 'edits')) ? fs.readdirSync(path.join(data, 'edits')) : [])].filter((f) => /ensemble-|\.json/.test(f))

  // ───────────── several changes in one step ─────────────
  put('src/a.ts', 'export const price = 1\nexport const tax = 2\n')
  put('src/b.ts', 'import { price } from "./a"\r\nlog(price)\r\nlog(price)\r\n')
  const r = edit([{ path: 'src/a.ts', old: 'price = 1', new: 'cost = 1' }, { path: 'src/a.ts', old: 'cost = 1\nexport const tax', new: 'cost = 3\nexport const vat' }, { path: 'src/b.ts', old: '{ price } from "./a"\nlog(price)', new: '{ cost } from "./a"\nlog(cost)' }, { path: 'src/new/c.ts', new: 'export {}\n' }])
  same('changes: several in several files at once, in order, line ends kept, a new file too', [r.ok && r.files, read('src/a.ts'), read('src/b.ts'), read('src/new/c.ts'), litter()], [['src/a.ts', 'src/b.ts', 'src/new/c.ts'], 'export const cost = 3\nexport const vat = 2\n', 'import { cost } from "./a"\r\nlog(cost)\r\nlog(price)\r\n', 'export {}\n', []])
  check('changes: the difference is shown with its place', r.ok && /src\/b\.ts:1\n-\{ price \}[\s\S]*\+\{ cost \}/.test(r.diff), r.ok ? r.diff : r.error)
  const was = [read('src/a.ts'), read('src/b.ts')]
  const half = [
    edit([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', old: 'not there', new: 'y' }]),
    edit([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', old: 'log(', new: 'say(' }]),
    edit([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', new: 'all of it' }]),
  ]
  same('changes: one that does not fit, or fits in two places, or would write over a file: nothing is changed anywhere', [half.map((x) => x.ok), read('src/a.ts'), read('src/b.ts')], [[false, false, false], ...was])
  check('changes: and it says which one, why and where', !half[0].ok && /Change 2 \(src\/b\.ts\).*not there/.test(half[0].error) && !half[1].ok && /there 2 times \(first at lines 2 and 3\)/.test(half[1].error))
  same('changes: every place when asked', [edit([{ path: 'src/b.ts', old: 'log(', new: 'say(', all: true }]).ok, read('src/b.ts').split('say(').length], [true, 3])
  // What an agent's own tool would ask about does not slip through here.
  const outside = path.join(tmp, 'outside')
  fs.mkdirSync(outside)
  fs.writeFileSync(path.join(outside, 'x.txt'), 'one')
  fs.symlinkSync(outside, path.join(shop, 'link'), 'junction')
  const refused = ['../outside/x.txt', 'link/x.txt', 'link/new.txt', path.join(outside, 'x.txt'), '.git/hooks/pre-commit', '.claude/settings.json', '.claude-second/settings.json', '.env', '.env.local', '.github/workflows/x.yml', '.vscode/tasks.json', '.mcp.json', '.husky/pre-commit', 'sub/.git/config', '.GIT/config']
  same('changes: nothing outside the folder, through a link, or in settings, keys and what runs by itself', [refused.filter((f) => changeFiles(shop, data, [{ path: f, new: 'x' }]).ok || changeFiles(shop, data, [{ path: f, old: 'one', new: 'x' }]).ok), fs.readFileSync(path.join(outside, 'x.txt'), 'utf8'), fs.readdirSync(outside)], [[], 'one', ['x.txt']])
  same('changes: an example of settings is an ordinary file', edit([{ path: '.env.example', new: 'KEY=\n' }]).ok, true)
  // The drive gives up at the second file.
  const before = [read('src/a.ts'), read('src/b.ts')]
  const rename = fs.renameSync
  let swaps = 0
  fs.renameSync = ((a: string, b: string) => { if (String(a).includes('.~ensemble-') && ++swaps === 2) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); rename(a, b) }) as typeof fs.renameSync
  let broke
  try { broke = edit([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', old: '{ cost }', new: '{ x }' }]) } finally { fs.renameSync = rename }
  same('changes: a file that cannot be written: the ones before it are put back', [broke.ok, read('src/a.ts'), read('src/b.ts'), litter()], [false, ...before, []])
  // The app is ended after the first of two files: the next start takes it back, but not what somebody wrote since.
  const stop = new Error('ended')
  const cutOff = (list: Parameters<typeof edit>[0]): void => {
    let n = 0
    const rm = fs.rmSync, write = fs.writeFileSync
    let dead = false
    fs.renameSync = ((a: string, b: string) => { if (String(a).includes('.~ensemble-') && n++ === 1) { dead = true; throw stop } rename(a, b) }) as typeof fs.renameSync
    fs.rmSync = ((...a: Parameters<typeof rm>) => { if (!dead) rm(...a) }) as typeof fs.rmSync
    fs.writeFileSync = ((...a: Parameters<typeof write>) => { if (!dead) write(...a) }) as typeof fs.writeFileSync
    try { edit(list) } finally { fs.renameSync = rename; fs.rmSync = rm; fs.writeFileSync = write }
  }
  cutOff([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', old: '{ cost }', new: '{ x }' }])
  const torn = read('src/a.ts') !== before[0] && read('src/b.ts') === before[1]
  same('changes: the app ended in the middle: the next start leaves none of it', [torn, finishEdits(data), read('src/a.ts'), read('src/b.ts'), litter(), finishEdits(data)], [true, 1, ...before, [], 0])
  cutOff([{ path: 'src/a.ts', old: 'cost', new: 'x' }, { path: 'src/b.ts', old: '{ cost }', new: '{ x }' }])
  put('src/a.ts', 'mine\n')
  same('changes: what somebody wrote since stays theirs', [finishEdits(data), read('src/a.ts')], [0, 'mine\n'])
  // The rest of the app knows it for what it is.
  const steps = new Steps()
  put('src/a.ts', 'one\ntwo\n')
  const input = { changes: [{ path: 'src/a.ts', old: 'one', new: '1' }, { path: 'src/a.ts', old: 'two', new: '2' }] }
  steps.begin('s1', shop, 'mcp__team__change_files', input)
  edit(input.changes)
  check('changes: undo knows which file the step touched', JSON.stringify(steps.end('s1')).replace(/\\+/g, '/').includes('src/a.ts'))
  same('changes: said in words', [describeTool('mcp__team__change_files', input).done, describeTool('mcp__team__change_files', input).target], ['Changed', 'a.ts'])
  const cfg = path.join(tmp, 'account'), bare = path.join(tmp, 'bare')
  fs.mkdirSync(cfg); fs.mkdirSync(bare)
  const rules = (o: unknown): boolean[] => { fs.writeFileSync(path.join(cfg, 'settings.json'), JSON.stringify(o)); return [editRules([cfg], bare), shellRules([cfg], bare)] }
  same('changes: where an account has rules or a formatter for its edits, they stay with its own tool', [rules({ permissions: { deny: ['Edit(./secrets/**)'] } }), rules({ hooks: { PostToolUse: [{ matcher: 'Edit|Write' }] } }), rules({ permissions: { deny: ['Bash(rm:*)'] } }), rules({})], [[true, false], [true, false], [false, true], [false, false]])

  // ───────────── the tests that cover it ─────────────
  const map = { usable: () => true, find: async (_: string, __: string, f: string) => (f === 'src/a.ts' ? 'src/a.ts, 2 lines\nTests that cover it (2): tests/a.test.ts, tests/all.test.ts' : f === 'slow.ts' ? await new Promise<string>(() => undefined) : `${f}, 1 lines`) }
  const began = Date.now()
  same('tests: named after a change; none known, or no answer in time: nothing is said', [await coveredBy(map, shop, ['src/a.ts']), await coveredBy(map, shop, ['src/b.ts']), await coveredBy(map, shop, ['slow.ts'], 200), await coveredBy(map, shop, ['../x.ts'])], ['Tests that cover src/a.ts: tests/a.test.ts, tests/all.test.ts.', '', '', ''])
  check('tests: a map that hangs holds nobody up', Date.now() - began < 2000)
  const o: Parameters<typeof tellTests>[0] = {}
  tellTests(o, async (f) => (f === 'a' ? 'Tests that cover a: b.' : ''))
  const hook = o.hooks!.PostToolUse![0]
  const said = (f: string) => hook.hooks[0]({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: { file_path: f }, tool_response: {} } as never, undefined, { signal: new AbortController().signal })
  same('tests: Claude hears it beside the answer, which stays as it is', [await said('a'), await said('b'), ['Edit', 'Write', 'Bash'].map((t) => new RegExp(`^(?:${hook.matcher})$`).test(t))], [{ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'Tests that cover a: b.' } }, {}, [true, true, false]])

  // ───────────── a result that still holds ─────────────
  same('reused: only a check and nothing else', [['npm test', 'npx tsc --noEmit -p tsconfig.node.json', 'cargo test 2>&1', 'node --test'].filter((x) => !onlyChecks(x, shop)), ['npm test && git push', 'npm test; rm x', 'npm test > out.txt', 'npm run deploy', 'npx eslint --fix .', 'npx vitest -u', 'npx playwright test e2e', 'npm test $X', 'echo hi', 'npm install', 'node build.js'].filter((x) => onlyChecks(x, shop))], [[], []])
  const git = (dir: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const model = path.join(tmp, 'model')
  fs.mkdirSync(path.join(model, 'cache', 'deep'), { recursive: true })
  for (const [f, t] of [['a.mjs', 'export const a = 1\n'], ['.gitignore', 'cache/\n.env\nran.txt\n'], ['cache/deep/x.txt', 'x'], ['.env', 'A=1'], ['a.test.mjs', "import test from 'node:test'\nimport fs from 'node:fs'\ntest('x', async () => { fs.appendFileSync(process.env.RAN_AT || '../ran-' + process.cwd().split(/[\\\\/]/).pop() + '.txt', 'x'); await new Promise((r) => setTimeout(r, 1500)); if (fs.existsSync('bad.txt')) throw new Error('bad') })\n"]]) fs.writeFileSync(path.join(model, f), t)
  git(model, 'init', '-q'); git(model, 'add', '-A'); git(model, 'commit', '-qm', 'one')
  const all: Small[] = []
  const project = (name: string) => {
    const dir = path.join(tmp, name)
    fs.cpSync(model, dir, { recursive: true })
    const s = small(path.join(tmp, `data-${name}`), dir)
    s.rights.permission = 'full'
    s.runs.times.worth = 0
    all.push(s)
    const session = { chat: s.engine.host.chat('c1'), account: { id: 'a', provider: 'gemini' }, cause: undefined } as never
    return {
      dir, s, ran: (): number => { try { return fs.readFileSync(path.join(tmp, `ran-${name}.txt`), 'utf8').length } catch { return 0 } },
      run: async (more: object = {}, signal?: AbortSignal) => toolText(await s.runs.run(session, { command: 'node --test', what: 'Tests', wait: 60, ...more } as never, signal)),
      write: (f: string, t: string) => fs.writeFileSync(path.join(dir, f), t),
    }
  }
  // Each in a project of its own, side by side: passed once, then something happens, then the same command again.
  type P = ReturnType<typeof project>
  const happens: [string, (p: P) => void | Promise<unknown>][] = [
    ['a file changed', (p) => p.write('a.mjs', 'export const a = 2\n')],
    ['a new file', (p) => p.write('b.mjs', 'x')],
    ['a file Git leaves out', (p) => p.write('.env', 'A=2')],
    ['deep in a folder Git leaves out', (p) => p.write('cache/deep/x.txt', 'y')],
    ['one removed there', (p) => fs.rmSync(path.join(p.dir, 'cache/deep/x.txt'))],
    ['a commit', (p) => git(p.dir, 'commit', '-qm', 'two', '--allow-empty')],
    ['a file Git was told not to look at', (p) => { git(p.dir, 'update-index', '--skip-worktree', 'a.mjs'); p.write('a.mjs', 'export const a = 3\n') }],
  ]
  const again = async ([name, does]: (typeof happens)[number], n: number): Promise<string> => {
    const p = project(`p${n}`)
    await p.run()
    await does(p)
    const second = await p.run()
    return p.ran() === 2 && !/Not run again/.test(second) ? '' : `${name}: ran ${p.ran()}: ${second.slice(0, 200)}`
  }
  const holds = async (): Promise<unknown> => {
    const p = project('holds')
    const one = await p.run()
    // On a very busy computer the look may take too long, and then it rightly runs: a few tries.
    let two = '', before = 0
    for (let i = 0; i < 4 && !/^Not run again/.test(two); i++) { before = p.ran(); two = await p.run() }
    const ranTwo = p.ran() - before
    const three = await p.run({ fresh: true })
    const ids = p.s.engine.jobs.get(p.s.job())!.runs.length
    return [/passed|code 0|Finished|ended/i.test(one), /^Not run again: this check passed 1 min ago \(\w+\)/.test(two) && /not a fresh proof/.test(two), ranTwo, !/Not run again/.test(three), p.ran() - before, ids - p.ran()]
  }
  const during = async (): Promise<unknown> => {
    const p = project('during')
    const first = p.run()
    await c.until('the check is at work', () => p.ran() === 1, 20_000)
    p.write('a.mjs', 'export const a = 9\n')
    await first
    await p.run()
    return p.ran()
  }
  const failing = async (): Promise<unknown> => {
    const p = project('failing')
    p.write('bad.txt', 'x')
    await p.run(); await p.run()
    return p.ran()
  }
  const [h, d, f, ...rest] = await Promise.all([holds(), during(), failing(), ...happens.map(again)])
  same('reused: nothing changed: the result is given again, marked, without a new record; with fresh it runs', h, [true, true, 0, true, 1, 0])
  same(`reused: never a stale one: ${happens.map(([n]) => n).join(', ')}: it runs`, rest.filter(Boolean), [])
  same('reused: changed while it ran, or it did not pass: it runs again', [d, f], [2, 2])
  for (const s of all) s.runs.dispose()

  fs.unlinkSync(path.join(shop, 'link'))
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* a temp folder the system cleans */ }
}

/** The same in the app: the tool an agent holds, the question at “Ask”, the tests named, the tray told to the agent. */
export async function safe10chat(c: Ctx): Promise<void> {
  const { check, same } = c
  const shop = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-tools-app-')))
  for (const [f, t] of [['src/price.ts', 'export function priceOf(n: number): number {\n  return n\n}\n'], ['tests/price.test.ts', "import { priceOf } from '../src/price'\ntest('priceOf', () => { priceOf(1) })\n"], ['package.json', '{"name":"shop"}']]) { fs.mkdirSync(path.dirname(path.join(shop, f)), { recursive: true }); fs.writeFileSync(path.join(shop, f), t) }
  const { hub } = await c.freshHub('safe10chat')
  try {
    hub['host'].projectMap = true
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd: shop, title: 'Shop' })
    const session = hub['session'](chat, lead)
    await hub.map.warm(shop, 'priceOf in src/price.ts')
    await hub.map.settled(shop)
    const tool = () => hub['toolsFor'](session).find((t) => t.name === 'change_files')
    const go = async (to: string) => toolText(await tool()!.run({ changes: [{ path: 'src/price.ts', old: fs.readFileSync(path.join(shop, 'src/price.ts'), 'utf8').match(/return .+/)![0], new: `return ${to}` }] }, new AbortController().signal))
    chat.permission = 'edits'
    const done = await go('n * 2')
    check('app: the change is made, and the tests that cover it are named', /Changed src\/price\.ts\. Tests that cover src\/price\.ts: tests\/price\.test\.ts/.test(done) && fs.readFileSync(path.join(shop, 'src/price.ts'), 'utf8').includes('n * 2'), done)
    const turn = {}
    same('app: after its own edit they are named once in a reply', [/tests\/price\.test\.ts/.test(await hub.edited(session, path.join(shop, 'src/price.ts'), turn)), await hub.edited(session, 'src/price.ts', turn)], [true, ''])
    chat.permission = 'ask'
    const asking = go('n * 3')
    const card = () => session.items.find((i) => i.kind === 'permission' && i.status === 'pending') as { requestId: string; title: string } | undefined
    await c.until('a question is on the screen', () => !!card())
    const title = card()!.title
    hub.respondPermission(card()!.requestId, 'deny')
    const no = await asking
    check('app: at “Ask” the person is asked first, and a no changes nothing', title.includes('price.ts') && /said no/.test(no) && fs.readFileSync(path.join(shop, 'src/price.ts'), 'utf8').includes('n * 2'), `${title}\n${no}`)

    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt' && a.enabled)!
    const holds = (): boolean => hub['toolsFor'](hub['session'](chat, gpt)).some((t) => t.name === 'change_files')
    const atAsk = holds()
    chat.permission = 'edits'
    same('app: ChatGPT, which can only read at “Ask”, gets no way round that', [atAsk, holds()], [false, true])

    // The tray, through the app itself.
    chat.permission = 'full'
    const held = await hub.before(session, { tool: 'mcp__gmail__send_email', input: { to: 'ana@example.com', subject: 'Offer' }, signal: new AbortController().signal })
    const item = hub.outbox.view().items.find((i) => i.state === 'waiting')
    check('app: what an agent wants to send waits in the tray, at Full access too', !!held && 'no' in held && !!item && item.chatId === chat.id, JSON.stringify(held))
    hub.outbox.drop([item!.id])
    check('app: “Don’t send” stands in the chat, and the agent hears of it with its next message', session.items.some((i) => i.kind === 'notice' && /Not sent, as you wished/.test(i.text)) && (hub['outNews'].get(session.key) || []).length === 1)
    const said = (): string[] => session.items.flatMap((i) => (i.kind === 'notice' && /put back|way back/.test(i.text) ? [i.text] : []))
    await hub['saySafe'](session)
    const quiet = said().length
    hub.updateSettings({ keepUndo: false })
    await hub['saySafe'](session)
    await hub['saySafe'](session)
    same('app: a folder that can be put back needs no word; one that cannot is named, once', [quiet, said().length, /switched off/.test(said()[0] || '')], [0, 1, true])
  } finally { await hub.dispose(); try { fs.rmSync(shop, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) } catch { /* a temp folder the system cleans */ } }
}
