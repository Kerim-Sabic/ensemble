import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import rehypeHighlight from 'rehype-highlight'
import { ownConnectors } from '../../src/main/connectors'
import { lookElsewhere } from '../../src/main/elsewhere'
import { HandoffStore } from '../../src/main/handoff-store'
import { accountServices } from '../../src/main/shelf'
import { neverSaved, readJson, writeJson } from '../../src/main/util'
import { coloursFrom, hasCode, loadColours, rehypeColour } from '../../src/renderer/src/lib/highlight'
import * as library from '../../src/renderer/src/lib/highlight-late'
import type { Account, Chat } from '../../src/shared/types'
import { builtBeside, THREADS } from '../../src/main/beside'
import type { Ctx } from './ctx'

// 10.0 is no slower than 9.0, though ten large parts came in. What is counted here is work, not time: what is read
// before the window can be used, how often the disk is asked, and which clocks tick while nobody works. A figure here
// goes up only on purpose, by whoever added to it, with the measuring scripts of scripts/speed90 at hand.

const source = path.resolve('src')
/** Imports that are followed when a file is read: not `import type`, not `import()`. */
const atStart = (text: string): string[] => [...text.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)(?:[^'"();]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1]!)
/** Everything a program reads before its first line runs: our own files with their sizes, and the names of the packages. */
function reads(entry: string): { files: Map<string, number>; packages: Set<string> } {
  const files = new Map<string, number>(), packages = new Set<string>()
  const go = (file: string): void => {
    if (files.has(file)) return
    const text = fs.readFileSync(file, 'utf8')
    files.set(file, text.length)
    for (const name of atStart(text)) {
      const to = name.startsWith('.') ? path.resolve(path.dirname(file), name) : name.startsWith('@shared/') ? path.join(source, 'shared', name.slice(8)) : name.startsWith('@/') ? path.join(source, 'renderer/src', name.slice(2)) : ''
      if (!to) {
        packages.add(/^(?:@[^/]+\/)?[^/]+/.exec(name)![0])
        continue
      }
      const hit = [`${to}.ts`, `${to}.tsx`, path.join(to, 'index.ts'), path.join(to, 'index.tsx')].find((f) => fs.existsSync(f))
      if (hit) go(hit)
    }
  }
  go(path.resolve(entry))
  return { files, packages }
}
const kB = (r: { files: Map<string, number> }): number => Math.round([...r.files.values()].reduce((a, b) => a + b, 0) / 1000)

const ASKS = ['statSync', 'lstatSync', 'existsSync', 'accessSync', 'readFileSync', 'readdirSync', 'openSync'] as const
/** How often the disk is asked while something runs, by the names of the calls. A read that opens its file itself counts once. */
function asked(work: () => void): string[] {
  const own = fs as unknown as Record<string, (...a: unknown[]) => unknown>
  const was = ASKS.map((n) => own[n]!)
  const seen: string[] = []
  let inside = false
  ASKS.forEach((n, i) => {
    own[n] = (...a) => {
      if (!inside) seen.push(`${n} ${path.basename(String(a[0]))}`)
      const outer = inside
      inside = true
      try { return was[i]!(...a) } finally { inside = outer }
    }
  })
  syncBuiltinESMExports()
  try { work() } finally {
    ASKS.forEach((n, i) => { own[n] = was[i]! })
    syncBuiltinESMExports()
  }
  return seen
}

export default async function (c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-swift100-'))
  try {
    // ───── what is read before the window can be used ─────
    const win = reads('src/renderer/src/main.tsx')
    const names = [...win.files.keys()].map((f) => path.relative(source, f).replace(/\\/g, '/'))
    check('the search goes through the window, from its first file to its last', names.includes('renderer/src/components/chat/Composer.tsx') && names.includes('shared/iui.ts') && win.packages.has('react'), String(names.length))
    same('the window opens without the library that colours code', [...win.packages].filter((p) => /highlight|lowlight/.test(p)), [])
    const late = ['Later', 'Dialogs', 'ConnectorsDialog', 'ReviewDialog', 'DeliverablesDialog', 'ImportDialog', 'studio/StudioDialog', 'studio/FilmPlanner', 'cortex/BringKnowledge', 'settings/Storage', 'settings/Keys', 'chat/KeyCard', 'cortex/Editor', 'cortex/graph/CortexGraph', 'stage/Views', 'NowView', 'LibraryView', 'cortex/CortexView', 'watches/InboxView', 'away/AwayView', 'live/LiveHub', 'sources/SourcesView', 'phone/PhonePanel']
    same('and without the dialogs nobody has opened', late.filter((n) => names.includes(`renderer/src/components/${n}.tsx`)), [])
    check('our own code in it stays within its measure', kB(win) <= WINDOW_KB, `${kB(win)} kB of ${WINDOW_KB}`)
    // Fading the start page's large picture takes 12 MB of graphics memory, and keeps it: its words fade, the picture is there.
    const front = fs.readFileSync('src/renderer/src/components/home/front.css', 'utf8')
    same('the start page fades in its words and not its large picture', [/\.front-(?:in|main|lead|pic)\s*\{[^}]*animation:/.test(front), /\.front-words[^{]*\{ animation: home-in/.test(front)], [false, true])
    const main = reads('src/main/index.ts')
    check('and so does the main program', kB(main) <= MAIN_KB, `${kB(main)} kB of ${MAIN_KB}`)

    // ───── the disk is not asked for what was never there ─────
    const none = path.join(dir, 'chat', 'tasks.json')
    fs.mkdirSync(path.dirname(none))
    const empty = asked(() => same('a list that was never saved is empty', readJson(none, []), []))
    check('to find that out takes two looks, not a dozen', empty.length <= 2, empty.join(', '))
    const store = new HandoffStore()
    const tasks = asked(() => same('nor are there tasks in a chat that never handed any out', store.read(none, 'chat'), []))
    check('which takes one look', tasks.length <= 1, tasks.join(', '))
    check('also when the chat has no folder', asked(() => store.read(path.join(dir, 'gone', 'tasks.json'), 'gone')).length <= 1)
    // Whatever is left of a file counts as something, so that nothing that could be brought back is passed over.
    for (const left of ['tasks.json.bak', 'tasks.json.pending', 'tasks.json.sum', 'tasks.json.log', 'tasks.json.bak.log', 'tasks.json.handoffs', 'tasks.json.4242.tmp', 'TASKS.JSON']) {
      fs.writeFileSync(path.join(path.dirname(none), left), '[]')
      check(`${left} left alone is looked at`, !neverSaved(none))
      fs.rmSync(path.join(path.dirname(none), left))
    }
    writeJson(none, [{ id: 'T1' }])
    fs.renameSync(none, `${none}.bak`)
    same('and a list of which only the copy is left comes back', readJson(none, []), [{ id: 'T1' }])

    // ───── the threads are found, also by what is read later ─────
    const config = fs.readFileSync('electron.vite.config.ts', 'utf8')
    same('every thread that is built is known to the app, so that the packed app looks for each', [...config.matchAll(/'([\w-]+-worker)': resolve/g)].map((m) => m[1]).sort(), [...THREADS].sort())
    const inSrc = fs.readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => f.replace(/\\/g, '/'))
    same('nobody asks by themselves where the program lies: what is read later lies one folder deeper', inSrc.filter((f) => /import\.meta\.dirname/.test(fs.readFileSync(path.join(source, f), 'utf8')) && !/^main\/(?:beside|index|providers\/demo-(?:button|stay))\.ts$/.test(f)), [])
    const built = path.join(dir, 'built', 'chunks')
    fs.mkdirSync(built, { recursive: true })
    fs.writeFileSync(path.join(dir, 'built', 'find-worker.js'), '')
    same('found from the program and from what it reads later, and not where there is none', [builtBeside('find-worker', path.dirname(built)), builtBeside('find-worker', built), builtBeside('undo-worker', built)], [path.join(dir, 'built', 'find-worker.js'), path.join(dir, 'built', 'find-worker.js'), null])

    // ───── a program's own settings ─────
    const home = path.join(dir, 'home'), account = { id: 'a', provider: 'claude', configDir: home } as Account, file = path.join(home, '.claude.json')
    fs.mkdirSync(home)
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { 'my notes': { command: 'x' } }, projects: 'x'.repeat(100_000) }))
    const each = (): unknown[] => [[...ownConnectors(account)], accountServices(account).map((s) => s.name)]
    const first = each()
    same('what an account has by itself is found', first, [['my_notes'], ['my notes']])
    const again = asked(() => { for (let i = 0; i < 10; i++) same('and stays so', each(), first) })
    check('asked for again, the file is not read again', !again.some((x) => /^(?:read|open)/.test(x)), again.join(', '))
    fs.writeFileSync(file, JSON.stringify({ mcpServers: { tickets: { command: 'x' } } }))
    same('until it has changed', each(), [['tickets'], ['tickets']])

    // ───── the start page and what other apps hold ─────
    const shop = path.join(dir, 'shop'), sessions = path.join(home, '.codex', 'sessions', '2026', '12', '01')
    const uuid = (n: number): string => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`
    for (const d of [shop, sessions]) fs.mkdirSync(d, { recursive: true })
    for (let i = 0; i < 120; i++) fs.writeFileSync(path.join(sessions, `rollout-2026-12-01T10-00-00-${uuid(i)}.jsonl`), [
      { type: 'session_meta', payload: { id: uuid(i), cwd: i % 40 ? path.join(dir, 'other') : shop, originator: 'codex_cli', source: 'cli', timestamp: '2026-12-01T10:00:00Z' } },
      { type: 'event_msg', payload: { type: 'user_message', message: `Fix table ${i}` } },
    ].map((x) => JSON.stringify(x)).join('\n'))
    const p = fs.promises as unknown as Record<string, (...a: unknown[]) => unknown>
    const calls = ['stat', 'readdir', 'open'], were = calls.map((n) => p[n]!)
    let n = 0, looked = 0
    calls.forEach((name, i) => { p[name] = (...a) => { n++; if (String(a[0]).includes('rollout-')) looked++; return were[i]!.apply(fs.promises, a) } })
    try {
      const found = (await lookElsewhere({ home, known: new Set(), cwd: shop })).map((t) => t.title).sort()
      same('a folder’s page finds what was begun there in another app', found, ['Fix table 0', 'Fix table 40', 'Fix table 80'])
      const before = n, all = looked
      n = looked = 0
      same('shown again, it says the same without what is known by now', (await lookElsewhere({ home, known: new Set([uuid(40)]), cwd: shop })).map((t) => t.title).sort(), ['Fix table 0', 'Fix table 80'])
      check('and does not go through all the files again', looked === 0 && all >= 120 && n <= 24, `${before} disk calls, ${all} of them for the 120 files, then ${n} and ${looked}`)
    } finally { calls.forEach((name, i) => { p[name] = were[i]! }) }

    // ───── while nobody works ─────
    const every: number[] = []
    const real = globalThis.setInterval
    globalThis.setInterval = ((f: () => void, ms?: number, ...a: unknown[]) => { every.push(ms || 0); return real(f, ms, ...a) }) as typeof setInterval
    let own: Awaited<ReturnType<Ctx['freshHub']>>
    try { own = await c.freshHub('swift100') } finally { globalThis.setInterval = real }
    const { hub, dataDir } = own
    try {
      // In demo mode what waits five seconds outside it waits one.
      check('of the clocks that start with the app one ticks more often than every half minute', every.filter((ms) => ms < 30_000).length <= 1, every.join(', '))
      const parts = hub as unknown as { repairs: { timer: unknown }; sweepStale(chat: Chat): number; chats: Map<string, Chat>; tasks: Map<string, unknown> }
      same('repairs keep no clock while there is nothing to repair', parts.repairs.timer, null)
      const chat = hub.createChat({ cwd: c.work })
      parts.tasks.delete(chat.id)
      const others = Array.from({ length: 200 }, (_, i): Chat => ({ ...chat, id: `c_other${i}` }))
      const looks = asked(() => { for (const x of others) parts.sweepStale(x) })
      same('the look for stuck work leaves chats alone in which nothing was handed out since the start', looks, [])
    } finally {
      await hub.dispose()
      fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }

    // ───── code in colours ─────
    for (const f of ['main.tsx', 'quick/main.tsx']) check(`${f} says where the colours come from`, /coloursFrom\(\(\) => import\(/.test(fs.readFileSync(path.join('src/renderer/src', f), 'utf8')))
    coloursFrom(async () => library)
    await loadColours()
    const node = (lang: string | null, value: string): object => ({ type: 'root', children: [{ type: 'element', tagName: 'p', properties: {}, children: [{ type: 'text', value: 'a < b' }] }, { type: 'element', tagName: 'blockquote', properties: {}, children: [{ type: 'element', tagName: 'pre', properties: {}, children: [{ type: 'element', tagName: 'code', properties: lang ? { className: [`language-${lang}`] } : {}, children: [{ type: 'text', value }] }] }] }] })
    const samples: [string | null, string][] = [
      ['ts', fs.readFileSync('src/main/repair.ts', 'utf8').slice(0, 9000)], ['html', '<style>a { color: red }</style>\n<b title="x &amp; y">1 < 2</b><script>let a = `${1}`</script>'],
      ['python', 'def f(x):\n    """one\n    two"""\n    return \'a"b&c\' # <tag>\n'], ['c++', 'int a = 1 < 2;'], ['nosuchthing', 'x < "1"'], [null, 'plain <b>'], ['diff', '+ a\n- b'],
    ]
    const old = rehypeHighlight({ detect: false }) as unknown as (tree: object, file: object) => void
    const said = samples.map(([lang, text]) => { const a = node(lang, text), b = node(lang, text); old(a, { message: () => undefined }); rehypeColour()(b); return JSON.stringify(a) === JSON.stringify(b) ? 'same' : `${lang} differs` })
    same('code comes out as it did with the plugin that was slower, element for element', said, samples.map(() => 'same'))
    same('only a text with a block of code in a named language waits for its colours', ['```ts\na\n```', 'so:\n\n> ~~~ sh\n> ls\n> ~~~', '1. a\n   ```c++\n   x\n   ```', '```\nplain\n```', 'a `b` c', ''].map(hasCode), [true, true, true, false, false, false])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
}

/** Our own source that is read before the window can be used, in thousands of characters: 10.0 and a little more. */
const WINDOW_KB = 4200
const MAIN_KB = 7200
