// The first start in 10.0: one question, the one account it needs, a first result made from the person's own sentence, and
// an honest example for somebody without an account. The screens themselves are walked in scripts/visual/first100.mjs.
import fs from 'node:fs'
import path from 'node:path'
import { accountName, cannotWork, exampleFor, FIRST_EXAMPLES, FIRST_NOTE, firstAccount, planSentence, usedUp } from '../../src/shared/first'
import type { AccountCandidate, AccountUsage } from '../../src/shared/types'
import type { PageMarks } from '../../src/shared/preview'
import type { AgentRuntime, RuntimeHost, TurnInput } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { firstHtml } from '../../src/main/providers/demo-first'
import { turnOf } from '../../src/renderer/src/components/first/turn'
import type { Checks } from './ctx'

/** Keeps what it is sent and answers at once. */
class Hears implements AgentRuntime {
  static heard: string[] = []
  private host: RuntimeHost
  constructor(s: AgentSession) { this.host = s.runtimeHost() }
  send(t: TurnInput): void { Hears.heard.push(t.text); this.host.emit({ type: 'turn-end', status: 'done', resultText: 'Here it is', durationMs: 5 }) }
  async interrupt(): Promise<void> { /* nothing runs */ }
  async setPermission(): Promise<void> { /* the same */ }
  dispose(): void { /* nothing runs */ }
}
const found = (x: Partial<AccountCandidate>): AccountCandidate => ({ provider: 'claude', configDir: null, suggestedName: 'Main', signedIn: true, ...x })

const checks: Checks = async (c) => {
  const { check, same } = c

  // ───────────── the examples ─────────────
  same('three examples, each found by its own sentence', FIRST_EXAMPLES.map((x) => exampleFor(x.ask)?.key), FIRST_EXAMPLES.map((x) => x.key))
  same('a sentence nothing was prepared for gets none, near misses too', ["Write a short speech for my sister's birthday", 'Write a letter to my grandmother', 'A dinner speech', 'Plan a party for ten', 'Make a small website', ''].map((t) => exampleFor(t)?.key ?? null), [null, null, null, null, null, null])
  check('no example is about code', FIRST_EXAMPLES.every((x) => !/\b(code|app|website|software|repo|bug|script|api)\b/i.test(JSON.stringify(x))))
  check('its page says at the top that it is an example, and holds nothing from the web', FIRST_EXAMPLES.every((x) => { const h = firstHtml(x); return h.indexOf('Example. Written beforehand') < h.indexOf('<h1>') && !/https?:/.test(h) }))
  check('missing facts are gaps, not inventions', /\[your name\]/i.test(JSON.stringify(FIRST_EXAMPLES.find((x) => x.key === 'letter'))))

  // ───────────── who does it ─────────────
  const other = found({ configDir: 'C:/x', suggestedName: 'Work', plan: 'Max' })
  same('the usual account of a program does it, and goes by the name the person knows', [firstAccount([other, found({ plan: 'Pro' })])].map((a) => a && accountName(a)), ['Claude'])
  same('another folder keeps its own name', accountName(other), 'Work')
  same('one that is signed out is not chosen', firstAccount([found({ signedIn: false })]), null)
  same('nor one whose plan cannot work here: the next one is', firstAccount([found({ plan: 'Free' }), found({ provider: 'chatgpt', plan: 'free' })])?.provider, 'chatgpt')
  check('and why is said', /Claude Pro/.test(cannotWork({ provider: 'claude', plan: 'free' }) || '') && !cannotWork({ provider: 'chatgpt', plan: 'free' }) && !cannotWork({ provider: 'claude' }))
  const costs = [planSentence({ provider: 'claude', plan: 'Max' }), planSentence({ provider: 'chatgpt', plan: 'ChatGPT Plus' }), planSentence({ provider: 'grok' }), planSentence({ provider: 'claude', pays: 'api' })]
  check('what a plan allows: the plan by name once, or that it is not known, or that it is billed', /your Claude Max plan/.test(costs[0]) && /your ChatGPT Plus plan/.test(costs[1]) && !/plan/.test(costs[2]) && /bills this sign-in by use/.test(costs[3]), costs.join(' | '))
  const u = (supply: unknown): AccountUsage => ({ supply }) as unknown as AccountUsage
  same('a used-up plan says until when, a refilled or unknown one nothing', [usedUp(u({ state: 'out', until: 200 }), 100, String), usedUp(u({ state: 'out' }), 100, String), usedUp(u({ state: 'out', until: 50 }), 100, String), usedUp(undefined, 100, String)], ['has no room left until 200', 'has no room left right now', null, null])

  // ───────────── the line for the person's own hands ─────────────
  same('the line: only in the first chat, after the first answer, thanks once after the change, then never', [
    turnOf({ first: false, busy: false, answered: true, asks: 1 }), turnOf({ first: true, busy: true, answered: false, asks: 1 }), turnOf({ first: true, busy: false, answered: true, asks: 1 }),
    turnOf({ first: true, busy: false, answered: true, asks: 2 }), turnOf({ first: true, busy: false, answered: true, asks: 3 }),
  ], ['none', 'none', 'change', 'changed', 'none'])

  // ───────────── the first request ─────────────
  {
    const { hub } = await c.freshHub('first100-note')
    hub.buildRuntime = (s: AgentSession) => new Hears(s)
    try {
      const chat = hub.createChat({ cwd: c.work, title: 'First' })
      const lead = (hub as unknown as { lead(x: unknown): { id: string } }).lead(chat)
      hub.send({ chatId: chat.id, to: lead.id, text: 'Plan seven dinners', first: true })
      await c.until('the first request arrives', () => Hears.heard.length === 1)
      hub.send({ chatId: chat.id, to: lead.id, text: 'And one more' })
      await c.until('the second one too', () => Hears.heard.length === 2)
      check('the first request goes with what a new person needs, and with their own sentence', Hears.heard[0].includes(FIRST_NOTE.trim()) && Hears.heard[0].includes('Plan seven dinners'))
      check('no later one does', !Hears.heard[1].includes('<first-request>'))
      const rows = (hub.openChat(chat.id).items[lead.id] || []).flatMap((i) => (i.kind === 'user' ? [i.text] : []))
      same('the chat shows only the sentences', rows, ['Plan seven dinners', 'And one more'])
    } finally { await hub.dispose() }
  }

  // ───────────── the scripted team: a real page, changed by pointing ─────────────
  {
    const { hub } = await c.freshHub('first100-demo')
    try {
      const cwd = path.join(c.work, 'first100'); fs.mkdirSync(cwd, { recursive: true })
      const chat = hub.createChat({ cwd, title: 'Letter' })
      const lead = (hub as unknown as { lead(x: unknown): { id: string } }).lead(chat)
      const quiet = (): boolean => { const s = hub.openChat(chat.id).states.find((x) => x.accountId === lead.id); return s?.phase === 'idle' && !s.queued }
      hub.send({ chatId: chat.id, to: lead.id, text: FIRST_EXAMPLES[0].ask, first: true })
      await c.until('the first turn begins', () => !quiet())
      await c.until('and is over', quiet, 30_000)
      const { shown: all } = await hub.results.state(chat.id)
      same('one page is on show, by its own name', all.map((s) => s.title), [FIRST_EXAMPLES[0].title])
      const shown = all[0]
      const file = shown.full!
      check('the page is there, marked as an example, with its own look', fs.readFileSync(file, 'utf8').includes('Example. Written beforehand') && fs.existsSync(path.join(path.dirname(file), 'first.css')))
      const marks: PageMarks = { shownId: shown.id, title: shown.title, target: file, view: { w: 1280, h: 800 }, marks: [{ n: 1, text: '', words: { from: FIRST_EXAMPLES[0].title, to: 'No heating' }, at: { selector: 'main > h1', tag: 'h1', name: 'heading', text: FIRST_EXAMPLES[0].title, html: `<h1>${FIRST_EXAMPLES[0].title}</h1>`, box: { x: 0, y: 0, w: 10, h: 10 }, trail: 'main', styles: {} } }] }
      hub.send(await hub.results.marked({ chatId: chat.id, to: lead.id, text: 'One change', marks }))
      await c.until('new words over the old ones change the page', () => fs.readFileSync(file, 'utf8').includes('<h1>No heating</h1>'), 30_000)
      check('and it still says what it is', fs.readFileSync(file, 'utf8').includes('Example. Written beforehand'))
    } finally { await hub.dispose() }
  }
}
export default checks
