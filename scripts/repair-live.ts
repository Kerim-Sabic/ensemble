// Dev only. The self-repair with real models, outside the app: small made-up projects (repair-live/cases.ts) go through the
// real hub, one case per process, inside Electron without a window so the app's own look at a page is the real one.
// Spends the plan of the Claude account in --config. Everything it writes is under --root: its data folder, a home and a
// temp folder of its own (so nothing of the installed app is seen or tidied), the project and dump.json.
//   npx rolldown scripts/repair-live.ts --platform node --format esm --no-codeSplitting --file out/test/repair-live.mjs --external electron <the other externals of "engine">
//   npx electron out/test/repair-live.mjs --case late --model opus --root <folder> --config <CLAUDE_CONFIG_DIR> --most 1.5
import { app, protocol } from 'electron'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { Hub } from '../src/main/hub'
import { drawLook } from '../src/main/preview/look'
import { pressAll } from '../src/main/preview/press'
import { SITE_PRIVILEGES } from '../src/main/preview/site'
import type { Item } from '../src/shared/types'
import { CASES } from './repair-live/cases'

const arg = (k: string): string => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] || '' : ''
}
const c = CASES.find((x) => x.id === arg('case'))
if (!c) throw new Error(`Cases: ${CASES.map((x) => x.id).join(', ')}`)
const model = arg('model') || 'sonnet'
const at = path.resolve(arg('root'), [c.id, model, arg('tag'), Date.now().toString(36)].filter(Boolean).join('-'))
const most = Number(arg('most')) || 1.5
const started = Date.now()
const said: string[] = []
const say = (line: string): void => {
  const t = `${String(Math.round((Date.now() - started) / 1000)).padStart(4)} s  ${line}`
  said.push(t)
  console.log(`[${c.id} ${model}] ${t}`)
}

const [home, temp, data, cwd] = [path.join('people', 'live'), 'temp', 'data', 'project'].map((d) => path.join(at, d))
for (const d of [home, temp, data, cwd]) fs.mkdirSync(d, { recursive: true })
const claude = arg('claude')
Object.assign(process.env, { USERPROFILE: home, HOME: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), TEMP: temp, TMP: temp, TMPDIR: temp })
for (const k of Object.keys(process.env)) if (/^(CLAUDE|ANTHROPIC|ENSEMBLE)/.test(k)) delete process.env[k]
// What a program would hand to its smallest model goes to the one that is asked for.
if (arg('small')) Object.assign(process.env, { ANTHROPIC_DEFAULT_HAIKU_MODEL: arg('small'), ANTHROPIC_SMALL_FAST_MODEL: arg('small') })
if (claude) process.env.PATH = `${path.dirname(claude)}${path.delimiter}${process.env.PATH}`
app.setPath('userData', path.join(at, 'profile'))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => undefined)
protocol.registerSchemesAsPrivileged([SITE_PRIVILEGES])

for (const [name, text] of Object.entries(c.files)) {
  fs.mkdirSync(path.dirname(path.join(cwd, name)), { recursive: true })
  fs.writeFileSync(path.join(cwd, name), text)
}
const git = (...a: string[]): string => execFileSync('git', ['-c', 'user.name=Live', '-c', 'user.email=live@example.invalid', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8' })
git('init', '-q')
git('add', '-A')
git('commit', '-qm', 'Start')

async function main(): Promise<void> {
  await app.whenReady()
  const rounds: unknown[] = []
  let last = ''
  const hub = new Hub({
    dataDir: data, version: '10.0.0', demo: false, mica: false, engine: true, isFocused: () => false,
    notify: (title, body) => say(`NOTIFIED: ${title} | ${body.slice(0, 160)}`),
    emit: (ev) => {
      const r = ev.type === 'chat' ? ev.chat.repair : undefined
      const now = JSON.stringify(r || null)
      if (ev.type !== 'chat' || now === last || (!r && !last)) return
      last = now
      rounds.push({ ms: Date.now() - started, ...r })
      say(`repair: ${r ? `${r.state}${r.how ? ` (${r.how})` : ''} round ${r.round ?? 0} · ${r.title || ''} · ${(r.text || '').replace(/\s+/g, ' ').slice(0, 200)}` : 'none'}`)
    },
  })
  hub.results.draw = async (kind, target, bound) => {
    const seen = await drawLook(kind, target, bound)
    say(`opened ${path.basename(target)}: ${seen ? JSON.stringify(seen.found || 'not sure of anything').slice(0, 300) : 'nothing to see'}`)
    return seen
  }
  hub.results.press = async (kind, target, bound) => {
    const seen = await pressAll(kind, target, bound)
    say(`pressed ${path.basename(target)}: ${seen ? `${seen.tried} tried, ${JSON.stringify(seen.found || 'not sure of anything').slice(0, 300)}` : 'nothing to press'}`)
    return seen
  }
  await hub.start()
  const account = hub.accounts.add({ name: 'Live', provider: 'claude', configDir: arg('config') })
  hub.updateAccount(account.id, { model, ...(arg('effort') ? { effort: arg('effort') as never } : {}) })
  await hub.accounts.refresh()
  const chat = hub.createChat({ cwd })
  const items = (): Item[] => Object.values(hub.openChat(chat.id).items).flat().sort((a, b) => a.ts - b.ts)
  const usd = (): number => items().reduce((sum, i) => sum + (i.kind === 'turn' ? i.usage?.usd || 0 : 0), 0)
  hub.send({ chatId: chat.id, to: account.id, text: c!.brief })
  say('sent')
  let calm = 0
  let end = ''
  let shown = 0
  let next = c!.then
  while (calm < 4 || next) {
    if (calm >= 4 && next) {
      hub.send({ chatId: chat.id, to: account.id, text: next })
      say(`THE PERSON: ${next}`)
      next = undefined
      calm = 0
    }
    await new Promise((r) => setTimeout(r, 1000))
    const all = items()
    for (const i of all.slice(shown)) if (i.kind === 'user' && shown) say(`TO THE AGENT: ${i.text.replace(/\s+/g, ' ').slice(0, 260)}`)
    shown = all.length
    const { states } = hub.openChat(chat.id)
    const asks = states.some((s) => s.phase === 'waiting')
    const busy = states.some((s) => !['idle', 'error', 'waiting'].includes(s.phase) || (s.queued || 0) > 0) || hub.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued') || hub.repairs.busy(chat.id)
    calm = asks ? calm + 0.2 : busy ? 0 : calm + 1
    if (asks && calm >= 4) end = 'waits for the person'
    if (Date.now() - started > 9 * 60_000 || usd() > most) {
      end = usd() > most ? 'stopped by the harness: too dear' : 'stopped by the harness: 9 minutes'
      await hub.stop(chat.id)
      break
    }
  }
  const now = hub.chats.get(chat.id)!
  const test = c!.check ? spawnSync(c!.check, { cwd, shell: true, encoding: 'utf8', timeout: 60_000 }) : null
  const page = fs.existsSync(path.join(cwd, 'index.html')) ? await drawLook('page', path.join(cwd, 'index.html'), cwd).catch((e) => ({ found: String(e) })) : null
  const out = {
    case: c!.id, model, what: c!.what, want: c!.want, end: end || 'ended', ms: Date.now() - started, usd: usd(), repair: now.repair || null, rounds,
    check: test && { exit: test.status, tail: `${test.stdout || ''}`.slice(-1200) }, page: page && (page as { found?: unknown }).found,
    git: git('status', '--porcelain'), diff: git('diff'), said, items: items(), results: await hub.results.state(chat.id).catch(() => null),
  }
  fs.writeFileSync(path.join(at, 'dump.json'), JSON.stringify(out, null, 1))
  fs.appendFileSync(path.join(path.dirname(at), 'all.jsonl'), JSON.stringify({ case: out.case, model, tag: arg('tag'), end: out.end, usd: out.usd, ms: out.ms, repair: out.repair, check: test?.status, page: out.page }) + '\n')
  say(`END ${out.end} · $${out.usd.toFixed(3)} · check ${test ? test.status : JSON.stringify(out.page)} · repair ${JSON.stringify(now.repair || null).slice(0, 400)}`)
  await hub.dispose()
}
main().then(() => app.exit(0), (e) => {
  console.error(`[${c.id} ${model}]`, e)
  app.exit(1)
})
