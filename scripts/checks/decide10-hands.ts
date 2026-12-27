// "You decide" with several hands at once, on real git in a throwaway folder: the parts join by themselves, two change the
// same line, one breaks the check, teammates ask, and none of it comes before the person but in the one list at the end.
// Their branch changes with "Take it" and with nothing else.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import type { Item } from '../../src/shared/types'
import { awaitsReview, reviewsDue } from '../../src/shared/work-copies'
import type { Ctx } from './ctx'

const until = async (what: () => boolean, ms: number): Promise<boolean> => {
  const end = Date.now() + ms
  while (!what()) { if (Date.now() > end) return false; await sleep(10) }
  return true
}
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const git = (cwd: string, ...a: string[]): string => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
const never = (): AbortSignal => new AbortController().signal
const q = (question: string, ...options: string[]) => ({ question, options: options.map((label) => ({ label })) }) as never

class Program implements AgentRuntime {
  private readonly host: RuntimeHost
  private gone = false
  constructor(readonly s: AgentSession, private readonly play: (s: AgentSession, text: string, host: RuntimeHost) => Promise<string>) { this.host = s.runtimeHost() }
  private emit(ev: RuntimeEvent): void { if (!this.gone) this.host.emit(ev) }
  send(i: { text: string }): void {
    this.emit({ type: 'session', sessionId: 'scripted' })
    void this.play(this.s, i.text, this.host).then((reply) => this.emit({ type: 'turn-end', status: 'done', resultText: reply, durationMs: 1, tools: 3 }),
      (e) => this.emit({ type: 'turn-end', status: 'error', resultText: '', durationMs: 1, reason: 'other', error: String(e) }))
  }
  async interrupt(): Promise<void> { this.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void { this.gone = true }
}

/** Four parts: b changes the line a changed, c puts in a price that is none, d asks something only the person can say. */
const PARTS = [['a', 'menu page'], ['b', 'booking form'], ['c', 'price list'], ['d', 'contact card']] as const

export default async function decide10hands(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = path.join(os.tmpdir(), `ensemble-auto-decide10h-${process.pid}`)
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  const shop = path.join(root, 'shop')
  fs.mkdirSync(shop, { recursive: true })
  git(shop, 'init', '-q', '-b', 'main')
  for (const [k, v] of [['core.autocrlf', 'false'], ['user.name', 'Demo'], ['user.email', 'demo@localhost']]) git(shop, 'config', k, v)
  fs.writeFileSync(path.join(shop, 'menu.txt'), 'top\nmiddle\nend\n')
  fs.writeFileSync(path.join(shop, 'package.json'), JSON.stringify({ name: 'shop', scripts: { typecheck: 'node check.mjs' } }))
  fs.writeFileSync(path.join(shop, 'check.mjs'), "import fs from 'node:fs'\nfor (const f of fs.readdirSync('.')) if (f.endsWith('.price') && !(Number(fs.readFileSync(f, 'utf8')) > 0)) { console.error(f + ' is no price'); process.exit(1) }\n")
  git(shop, 'add', '.')
  git(shop, 'commit', '-qm', 'The shop')
  const main = git(shop, 'rev-parse', 'main')

  const told: string[] = []
  const phases: string[] = []
  const hub = new Hub({ dataDir: path.join(root, 'data'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: (t: string, b: string) => void told.push(`${t} | ${b}`), emit: (ev: { type: string; state?: { phase: string } }) => void (ev.type === 'agent' && phases.push(ev.state!.phase)), engine: true } as never)
  try {
    await hub.start()
    for (const a of await hub.accounts.discover()) if (a.signedIn && a.provider !== 'operator') hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir } as never)
    await hub.accounts.refresh()
    hub.contextInDemo = true
    hub.updateSettings({ notifications: true, quickReplies: false, smartTitles: false, worktreeRoot: path.join(root, 'copies') })
    const chat = hub.createChat({ cwd: shop, title: 'Northwind shop' })
    hub.updateChat(chat.id, { permission: 'auto' })
    const lead = hub['lead'](chat)!
    const back: string[] = []
    const heard: string[] = []
    const handed: string[] = []
    let merged = 0
    hub.buildRuntime = (s: AgentSession) => new Program(s, async (_s, text, host) => {
      const task = s.currentTaskId ? hub['findTask'](chat.id, s.currentTaskId) : undefined
      if (s.account.id === lead.id && !task) {
        heard.push(text)
        if (/parts are in one result/.test(text)) { merged++; return 'All four parts are in and checked.\n\n```chosen\nOpening hours | In the contact card | people look there first\n```' }
        if (heard.length > 1) return 'Good, the others are still at it.'
        const mates = hub.accounts.accounts.filter((a) => a.enabled && a.id !== lead.id && a.provider !== 'gemini' && a.provider !== 'grok' && a.provider !== 'operator')
        for (const [i, [id, name]] of PARTS.entries()) handed.push(hub['assign'](chat, s.account, { to: mates[i % mates.length].name, title: `Build the ${name}`, brief: `Build the ${name} of the shop. Change ${id}.txt.`, worktree: true }))
        return 'Four parts are with the team.'
      }
      if (!task?.worktree) return 'Understood.'
      const at = task.worktree.path
      const id = PARTS.find((p) => task.title.endsWith(p[1]))![0]
      const branch = /run `git merge (ensemble\/\S+)`/.exec(text)?.[1]
      if (branch) {
        back.push(`${id} ${/is no price/.test(text) ? 'red' : 'clash'}`)
        try { git(at, 'merge', '--no-edit', branch) } catch { /* the clash that was announced */ }
        if (id === 'c') fs.writeFileSync(path.join(at, 'tea.price'), '4')
        else fs.writeFileSync(path.join(at, 'menu.txt'), 'top\nmiddle, a, b\nend\n')
        git(at, 'add', '-A')
        git(at, 'commit', '-qm', 'Together with the others')
        return 'Outcome: done. The two are put together.'
      }
      if (id === 'a') await host.askQuestion([q('Which look should the menu have?', 'Warm paper', 'Dark roast')], never())
      if (id === 'b') await sleep(150)
      if (id === 'd') await host.askQuestion([q('Send the address to the map service?', 'Yes', 'No')], never())
      fs.writeFileSync(path.join(at, `${id}.txt`), `${id}\n`)
      if (id === 'a' || id === 'b') fs.writeFileSync(path.join(at, 'menu.txt'), fs.readFileSync(path.join(at, 'menu.txt'), 'utf8').replace(/^middle.*$/m, `middle, ${id}`))
      if (id === 'c') fs.writeFileSync(path.join(at, 'tea.price'), 'much')
      return `Outcome: done. The part is built.${id === 'c' ? '\n\n```chosen\nPrices | With VAT | the law asks for it\n```' : ''}`
    })
    const words = 'Build the menu page, the booking form, the price list and the contact card, split between several helpers. I dont want you to ask me anything.'
    hub.send({ chatId: chat.id, to: lead.id, text: words, typed: words })
    const job = (): ReturnType<Hub['engine']['jobOf']> => hub.engine.jobs.lastOf(chat.id)
    const rows = (): Item[] => hub['sessionsOf'](chat.id).flatMap((s) => s.items)
    const quiet = (): boolean => hub['sessionsOf'](chat.id).every((s) => !s.busy && !s.state.queued) && hub.tasksOf(chat.id).every((t) => t.status !== 'running' && t.status !== 'queued')
    await c.until('four parts are in, and the work is over', () => merged > 0 && quiet() && job()?.state === 'ready', 150_000).catch((e: Error) => { throw new Error(`${e.message} ${JSON.stringify([job()?.state, job()?.waiting, job()?.parts, handed, back, hub.tasksOf(chat.id).map((t) => `${t.id} ${t.status}`)])}`) })
    const j = job()!
    if (process.env.ENSEMBLE_HANDS) fs.writeFileSync(process.env.ENSEMBLE_HANDS, JSON.stringify({ told, back, handed, phases: [...new Set(phases)], notices: rows().filter((i) => i.kind === 'notice' || i.kind === 'auto'), asks: rows().filter((i) => ['question', 'permission', 'signin'].includes(i.kind)), asides: j.asides, log: j.log, standing: chat.standing, result: j.result, away: j.away }, null, 1))
    check('hands: the scene is real: a clash and a red check each went back once', back.filter((b) => b === 'b clash' || b === 'a clash').length >= 1 && back.includes('c red'), back.join(', '))
    same('hands: all of it is in one result', j.parts.map((p) => p.state), ['joined', 'joined', 'joined', 'joined'])
    // The notice looks for the picture of what was made first, so it comes a moment later.
    await until(() => told.length > 0, 5000)
    same('hands: one notice, that it is finished, and none while others are at it', told, ['Main finished | All four parts are in and checked.'])
    check('hands: nobody was shown as waiting for them', phases.length > 5 && !phases.includes('waiting'))
    same('hands: the list has what teammates and lead chose, and what waits', j.asides.map((a) => [a.question, a.how]).sort(), [['Opening hours', 'default'], ['Prices', 'default'], ['Send the address to the map service?', 'set-aside'], ['Which look should the menu have?', 'default']])
    // A part in a joined result is nobody's review of its own: pressing Merge on it is refused.
    same('hands: four parts are one thing to take, not four to review', [hub.tasksOf(chat.id).filter(awaitsReview).length, reviewsDue(chat)], [0, 1])
    await until(() => !chat.standing?.wait, 5000)
    same('hands: once it is over it waits for nothing', chat.standing?.wait, undefined)
    same('hands: until they take it, their branch and their folder are as they were', [git(shop, 'rev-parse', 'main'), git(shop, 'status', '--porcelain')], [main, ''])
    const took = await hub.engine.api.jobTake(j.id)
    same('hands: then nothing is left to take', [job()?.state, reviewsDue(chat)], ['taken', 0])
    same('hands: “Take it” brings all four parts', [took.ok, ...PARTS.map(([id]) => fs.existsSync(path.join(shop, `${id}.txt`)))], [true, true, true, true, true])
  } finally {
    await hub.dispose().catch(() => undefined)
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}
