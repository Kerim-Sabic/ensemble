// Everything you started elsewhere is here (10.0, H9): conversations of the other apps on this computer are found by
// project, come in only when chosen, go on without explaining again, and nothing in the other app changes. Made-up files
// in the real formats (elsewhere10-kit.ts), in a home folder of their own.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { lookElsewhere, talkRows } from '../../src/main/elsewhere'
import type { Account, Chat, Item } from '../../src/shared/types'
import type { AgentSession } from '../../src/main/session'
import { antigravity, claude, codex, desktop, gemini, grok, KEY, put, uuid } from './elsewhere10-kit'
import type { Checks } from './ctx'

/** Every file with its content and times: what must be the same afterwards. */
function print(dir: string): string {
  const h = createHash('sha256')
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f)
      else h.update(`${f}\n${fs.statSync(f).mtimeMs}\n`).update(fs.readFileSync(f))
    }
  }
  walk(dir)
  return h.digest('hex')
}

const checks: Checks = async (c) => {
  const { hub, dataDir } = await c.freshHub('elsewhere10')
  const home = path.join(dataDir, 'their-home')
  // The other apps note a folder by where it lies; the checks' own may be reached through a link (a Mac's temp folder is).
  const lies = fs.realpathSync.native(dataDir)
  const shop = path.join(lies, 'work', 'Northwind shop')
  const site = path.join(lies, 'work', 'Harbor site')
  const copy = path.join(lies, 'conductor', 'workspaces', 'northwind', 'oslo')
  for (const d of [path.join(shop, '.git', 'worktrees', 'oslo'), site, copy]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(copy, '.git'), `gitdir: ${path.join(shop, '.git', 'worktrees', 'oslo')}\n`)
  const now = Date.now()
  const M = 60_000
  try {
    claude(home, shop, uuid(1), now - 10 * M, [[`The checkout is slow. The test key is ${KEY}`, 'I found the slow query in cart.ts.']], { title: 'Speed up the checkout' })
    claude(home, shop, uuid(2), now - 5 * M, [['Reply with ok', 'ok']], { entrypoint: 'sdk-ts' })
    claude(home, shop, uuid(3), now - 6 * M, [['Look for the cart', 'Found.']], { side: true })
    claude(home, copy, uuid(4), now - 20 * M, [['Add gift cards', 'Gift cards are in.']], { entrypoint: 'sdk-ts' })
    claude(home, site, uuid(5), now - 90 * M, [['Fix the harbor map', 'The map loads.']], { entrypoint: 'claude-desktop' })
    claude(home, site, uuid(6), now - 95 * M, [['Put away', 'Yes.']], { entrypoint: 'claude-desktop' })
    desktop(home, [{ id: 'local_map', cli: uuid(5), cwd: site, title: 'Harbor map', at: now - 90 * M }, { id: 'local_old', cli: uuid(6), cwd: site, title: 'Put away', at: now - 95 * M, archived: true }], { name: 'Client work', of: ['local_map'] })
    codex(home, shop, uuid(11), now - 15 * M, [['Write the tests for the cart', `Eleven tests, all pass. Set OPENAI_API_KEY=${KEY}`]], { name: 'Cart tests' })
    codex(home, shop, uuid(12), now - 2 * M, [['Hello', 'Hi']], { originator: 'ensemble' })
    codex(home, shop, uuid(13), now - 3 * M, [['Look', 'Seen']], { source: { subagent: { thread_spawn: {} } } })
    const zstd = (zlib as unknown as { zstdCompressSync?: (b: Buffer) => Buffer }).zstdCompressSync
    codex(home, site, uuid(14), now - 40 * 24 * 60 * M, [['Move the harbor site to the new host', 'It is moved.']], zstd ? { pack: zstd } : {})
    gemini(home, shop, uuid(21), now - 25 * M, [['Check the shop in Italian', 'Two words were wrong.']], { rewound: 'Never mind this' })
    gemini(home, shop, uuid(22), now - 24 * M, [['Part of a job', 'Done']], { kind: 'subagent' })
    gemini(home, site, uuid(23), now - 200 * M, [['Shrink the harbor pictures', 'They are a third of the size.']], { old: true, summary: 'Smaller harbor pictures' })
    antigravity(home, site, uuid(31), now - 30 * M, [['Test the booking form', 'The form works.']])
    grok(home, shop, uuid(41), now - 35 * M, [['Write the docs for the cart', 'The docs are in docs/cart.md.']], { title: 'Docs for the cart', rewound: 'Delete everything' })
    grok(home, shop, uuid(42), now - 34 * M, [['Helper', 'Ok']], { hidden: true })
    put(path.join(home, '.codex', 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${uuid(15)}.jsonl`), '{"broken', now - M)
    const before = print(home)

    // ───────────── what is found ─────────────
    const all = await lookElsewhere({ home, known: new Set() })
    const by = (n: number) => all.find((t) => t.nativeId === uuid(n))
    c.same('Found in every app, the latest first; helpers, scripts, Ensemble’s own, put-away and broken ones are not',
      all.map((t) => `${t.app}: ${t.title}`),
      ['Claude Code: Speed up the checkout', 'Codex: Cart tests', 'Claude Code in Conductor: Add gift cards', 'Gemini CLI: Check the shop in Italian', 'Gemini in Antigravity: Test the booking form', 'Grok: Docs for the cart', 'Claude Code: Harbor map', 'Gemini CLI: Smaller harbor pictures', 'Codex: Move the harbor site to the new host'])
    c.same('A copy of a repository belongs to its project, and the older Gemini files find their folder', [by(4)?.project, by(23)?.cwd, by(31)?.cwd].map((p) => p && path.basename(p)), ['Northwind shop', 'Harbor site', 'Harbor site'])
    c.same('What began in Ensemble is not offered back', (await lookElsewhere({ home, known: new Set([uuid(1), uuid(41)]) })).some((t) => [uuid(1), uuid(41)].includes(t.nativeId)), false)
    c.same('For one folder only its own, with those of its copies', (await lookElsewhere({ home, known: new Set(), cwd: shop })).map((t) => t.nativeId.slice(-2)), ['01', '11', '21', '41'])
    const linked = `${shop} by link`
    fs.symlinkSync(shop, linked, 'junction')
    c.same('and the same when it was opened through a link', (await lookElsewhere({ home, known: new Set(), cwd: linked })).map((t) => t.nativeId.slice(-2)), ['01', '11', '21', '41'])

    // ───────────── what comes in ─────────────
    const brief = async (n: number): Promise<string[]> => (await talkRows(by(n)!)).map((r) => (r.kind === 'tool' ? `[${r.name} ${(r.input as { command?: string }).command}]` : r.kind === 'user' || r.kind === 'assistant' ? `${r.kind}: ${r.text}` : r.kind))
    c.same('Codex: said, done and answered, without the words written for the model', await brief(11), ['user: Write the tests for the cart', '[Bash npm run build]', 'assistant: Eleven tests, all pass. Set OPENAI_API_KEY=[hidden]'])
    c.same('A packed Codex conversation is read too', (await brief(14))[0], 'user: Move the harbor site to the new host')
    c.same('Gemini CLI: what was taken back is not there', await brief(21), ['user: Check the shop in Italian', 'assistant: Two words were wrong.', '[Bash npm run lint]'])
    c.same('Gemini CLI, the older files', (await brief(23)).length, 3)
    c.same('Antigravity: the request alone, without what the program added', await brief(31), ['user: Test the booking form', 'assistant: The form works.', '[Bash npm run e2e]'])
    c.same('Grok: pieces become one answer, what was taken back is not there', await brief(41), ['user: Write the docs for the cart', 'assistant: The docs are in docs/cart.md.', '[Bash npm run docs]'])
    const held = JSON.stringify(await Promise.all(all.map((t) => talkRows(t)))) + JSON.stringify(all)
    c.check('No key comes in, in a title or a row', !held.includes(KEY) && held.includes('[hidden]'))
    fs.writeFileSync(path.join(dataDir, 'gone.jsonl'), '')
    c.same('A file that went away gives nothing, and no error', await talkRows({ ...by(11)!, file: path.join(dataDir, 'not-there.jsonl') }), [])

    // ───────────── in the app ─────────────
    ;(hub as unknown as { host: { elsewhereHome: string } }).host.elsewhereHome = home
    const scan = await hub.importScan()
    c.same('Listed by the section it was filed under, then by project', scan.sections.map((s) => [s.name, s.sessions.length, !!s.project]), [['Client work', 1, false], ['Northwind shop', 5, true], ['Harbor site', 3, true]])
    c.same('Looking brings nothing in', [...hub['chats'].values()].filter((x: Chat) => x.imported).length, 0)

    const accounts = hub.accounts.accounts as Account[]
    const gpt = accounts.find((a) => a.provider === 'chatgpt')!
    const was = gpt.configDir
    gpt.configDir = path.join(home, '.codex')
    const lead = hub['lead']()!
    const facts = await hub.next.home(shop)
    const steps = facts.steps.length ? facts.steps : (await hub.next.home(shop)).steps
    c.same('The start page offers the latest two of the chosen folder', steps.filter((s) => s.kind === 'elsewhere').map((s) => [s.title, s.evidence, s.action.label]), [['Go on with “Speed up the checkout”', 'Begun in Claude Code · 10 min ago', 'Go on here'], ['Go on with “Cart tests”', 'Begun in Codex · 15 min ago', 'Go on here']])
    const one = await hub.importRun([`codex:${uuid(11)}`], 'continue', false)
    const chat = hub['chats'].get(one.chatId!)!
    c.same('One press: a chat in its folder, at the top, led by the account that holds it, in a copy', [one.chats, one.folders, chat.cwd, chat.leadId ?? lead.id, chat.sessions[gpt.id], chat.folderId, chat.imported?.resumed, hub['chatList']()[0]?.id === chat.id], [1, 0, shop, gpt.id, { providerSessionId: uuid(11), fork: true }, null, true, true])
    const again = await hub.importRun([`codex:${uuid(11)}`], 'continue', false)
    c.same('Pressed again it opens the same chat', [again.chats, again.chatId], [0, chat.id])
    c.same('And the start page does not offer it any more', (await (async () => { hub.next['farCache'].clear(); return hub.next.home(shop) })()).steps.filter((s) => s.kind === 'elsewhere').map((s) => s.title), ['Go on with “Speed up the checkout”', 'Go on with “Check the shop in Italian”'])
    const told = await hub.importRun([`grok:${uuid(41)}`], 'continue', false)
    const second = hub['chats'].get(told.chatId!)!
    const digest = (hub as unknown as { importDigest(s: AgentSession): string }).importDigest(hub['session'](second, hub['lead'](second)!))
    c.check('Where no account can carry it on, the lead is told what was said, and where', second.imported?.resumed === false && digest.includes('from="Grok"') && digest.includes('User: Write the docs for the cart') && digest.includes('The docs are in docs/cart.md.'), digest.slice(0, 300))
    const many = await hub.importRun(scan.sections.flatMap((s) => s.sessions.map((x) => x.id)))
    c.same('Several at once are filed under their section or project, and those already here are skipped', [many.chats, many.skipped, hub['folders'].filter((f) => ['Client work', 'Northwind shop', 'Harbor site'].includes(f.name)).length], [7, 2, 3])
    c.same('Then everything stands as already here', (await hub.importScan()).sections.flatMap((s) => s.sessions).every((s) => s.imported), true)
    const file = path.join(dataDir, 'chats', chat.id, `${gpt.id}.json`)
    const rows = JSON.parse(fs.readFileSync(file, 'utf8')) as Item[]
    c.check('The chat says where it is from and that nothing changed there', rows.some((r) => r.kind === 'notice' && /Brought in from Codex\..*copy.*not touched/.test(r.text)) && !JSON.stringify(rows).includes(KEY))
    gpt.configDir = was
    c.same('Nothing in the other apps changed: every file, to the byte and the second', print(home), before)

    // The demo and the checks never look in the person's own folders.
    ;(hub as unknown as { host: { elsewhereHome?: string } }).host.elsewhereHome = undefined
    c.same('A demo looks in a home of its own', [(await hub.importScan()).found, hub['elsewhereHome'].startsWith(dataDir)], [false, true])
  } finally {
    hub.dispose()
  }
}
export default checks
