// The right number of hands (10.0): one agent until a second one pays. Forty-six made-up requests with the shape a
// careful lead would give them, thirty of them written down before the reader existed; then the same thirty through the
// whole app, with a scripted lead that tries to hand work out every time.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { gist, owns } from '../../src/main/engine/lead'
import { Learning, PROVEN_POLICY } from '../../src/main/learning'
import type { RunsPart } from '../../src/main/engine/part'
import type { AgentRuntime, RuntimeHost } from '../../src/main/providers/types'
import type { AgentSession } from '../../src/main/session'
import { filesIn, shapeOf, shared } from '../../src/shared/shape'
import { taskProfile } from '../../src/shared/taskfit'
import type { Account, Chat, Task } from '../../src/shared/types'
import type { Ctx } from './ctx'
import { FRESH } from './lead10-fresh'
import { REQUESTS } from './lead10-requests'

const root = path.join(os.tmpdir(), `ensemble-auto-lead10-${process.pid}`)

export default async function lead10(c: Ctx): Promise<void> {
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(root, { recursive: true })
  try {
    reading(c)
    await through(c)
  } finally {
    try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }) } catch { /* the next run takes it away */ }
  }
}

const SHAPE = /at work|side by side/
function reading(c: Ctx): void {
  const { check, same } = c
  for (const [name, list] of [['thirty requests written down before the reader', REQUESTS], ['sixteen more', FRESH]] as const) {
    const miss = list.filter((r) => { const s = shapeOf(r.text, { room: r.room ?? 6 }); return s.kind !== r.want || (r.want === 'split' && s.atOnce !== r.parts) })
    same(`shape: ${name}: each gets the shape it should`, miss.map((r) => r.text.slice(0, 60)), [])
  }
  const say = (t: string, room = 6): string => shapeOf(t, { room }).why
  same('shape: the reason is one plain line that names the parts', [
    say(REQUESTS[20].text), say(REQUESTS[27].text), say(REQUESTS[14].text), say(REQUESTS[8].text),
  ], [
    'Two can work side by side: the product gallery page and the import do not touch each other.',
    'Three can work side by side: the search, the export and the calendar sync do not touch each other.',
    'One at work, and one who checks it afterwards: a mistake here is hard to take back.',
    'One at work: one step builds on the other.',
  ])
  same('shape: the hardest unknown part comes first', shapeOf('Two separate things: build a landing page for the bakery, and also find out why the nightly export crashes and fix it.').parts.map((p) => p.unknown), [true, false])
  const t0 = performance.now()
  for (let i = 0; i < 20; i++) for (const r of REQUESTS) shapeOf(r.text)
  const each = (performance.now() - t0) / 20 / REQUESTS.length
  check('shape: it takes no time a person could notice', each < 10, `${each.toFixed(2)} ms`)
  check('shape: odd input never throws and stays quick', ['', '   ', '\n\n', '1. ', '- a\n- b', 'a/b '.repeat(5000), '('.repeat(5000), 'and '.repeat(5000), undefined as unknown as string].every((t) => shapeOf(t).kind === 'alone') && performance.now() - t0 < 20_000)
  same('shape: files are told from other words with a dot or a slash', filesIn('Change src/cart.ts, .\\lib\\tax.ts and extension/. See https://a.b/c.ts, and/or 24/7, e.g. version 2.5'), ['src/cart.ts', 'lib/tax.ts', 'extension/'])
  same('shape: the same file, or one inside a folder of the other, is shared', [shared(['src/a.ts'], ['src']), shared(['a.ts'], ['src/a.ts']), shared(['src/a.ts'], ['src/ab.ts'])], [['src/a.ts'], ['a.ts'], []])
  const long = `Build the gallery page. ${'It shows our work with a picture and a line of text. '.repeat(20)}The colours are warm. Do not touch the checkout. ${'We like it calm. '.repeat(20)}Use only the pictures in assets/.`
  check('brief: a long request is shortened, and its limits are not lost', gist(long).length <= 700 && /^Build the gallery page/.test(gist(long)) && /Do not touch the checkout\..*Use only the pictures in assets\/\.$/.test(gist(long)) && gist('Short.') === 'Short.', gist(long))
  same('shape: a brief owns what it says to change, not what it only points at', owns('Build the tax page in src/tax.ts.\nRead src/types.ts first.\nDo not touch src/cart.ts.\nAdd its check to checks/tax.ts.'), ['src/tax.ts', 'checks/tax.ts'])
  // Wordings of a real lead (the comparison with real models, 27 Dec 2026): who has what is said for the others too.
  const real = (only: string, rest: string): string => `Read it, src/orders.js, public/orders.*. Match the style.\nYou work at the same time as Lead and Third. Touch ONLY these files: ${only}. Do not commit. Lead owns src/server.js, src/cart.js, public/shop.js. ${rest}`
  same('shape: what a brief says somebody else has is not this one’s', [owns(real('src/csv.js (new), public/orders.html', 'Third owns src/stats.js, public/figures.*.')), owns('Build the page in web/page.ts. Mira is changing web/nav.ts at this moment.')], [['src/csv.js', 'public/orders.html'], ['web/page.ts']])
  same('shape: where the brief draws the line itself, that line counts', [owns('Your files, the only ones you may change: pages/style.css and a new test/style.test.js.\nThe build is in build.mjs. Build into a temp folder.'), owns('Change only these files:\n- src/a.ts\n- src/b.ts\n\nThen src/c.ts gets them by itself.')], [['pages/style.css', 'test/style.test.js'], ['src/a.ts', 'src/b.ts']])
}

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  constructor(readonly s: AgentSession, private heard: (s: AgentSession, text: string) => void) { this.host = s.runtimeHost() }
  send(i: { text: string }): void { this.host.emit({ type: 'session', sessionId: 'demo' }); this.heard(this.s, i.text) }
  async interrupt(): Promise<void> { this.host.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

async function through(c: Ctx): Promise<void> {
  const { check, same } = c
  const make = async (engine: boolean): Promise<Hub> => {
    const hub = new Hub({ dataDir: path.join(root, engine ? 'on' : 'off'), version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, engine })
    hub.contextInDemo = true
    await hub.start()
    for (const a of await hub.accounts.discover()) if (a.signedIn) hub.accounts.add({ name: a.suggestedName, provider: a.provider, configDir: a.configDir })
    await hub.accounts.refresh()
    hub.updateSettings({ smartTitles: false, handover: false })
    return hub
  }
  const heard = new Map<string, string>()
  const hub = await make(true)
  let cap = 10
  hub.engine.use({ runs: { agents: () => cap, open: () => 0, lined: () => 0, list: () => [] } as unknown as RunsPart })
  hub.buildRuntime = (s: AgentSession) => new Fake(s, (at, text) => void heard.set(at.key, text))
  const work = path.join(root, 'work')
  fs.mkdirSync(work)
  const open = async (text: string, cwd = work): Promise<{ chat: Chat; lead: Account; mates: Account[]; give: (o: { title: string; brief: string }, i?: number) => string; note: string; lines: string[] }> => {
    const chat = hub.createChat({ cwd, title: 'Made up' })
    const lead = hub['lead'](chat)!
    hub.send({ chatId: chat.id, to: lead.id, text })
    await c.until('the lead has it', () => heard.has(`${chat.id}:${lead.id}`), 20_000)
    const mates = hub.accounts.accounts.filter((a) => a.enabled && a.id !== lead.id && !['gemini', 'operator', 'grok'].includes(a.provider))
    return {
      chat, lead, mates, note: heard.get(`${chat.id}:${lead.id}`)!,
      lines: hub['session'](chat, lead).items.flatMap((i) => (i.kind === 'notice' ? [i.text] : [])),
      give: (o, i = 0) => hub['assign'](chat, lead, { to: mates[i % mates.length].name, worktree: false, ...o }),
    }
  }

  // Each of the thirty: the lead tries to hand a part to somebody at once, whatever it is.
  const wrong: string[] = []
  let helpers = 0
  let without = 0
  for (const r of REQUESTS) {
    cap = r.room === 0 ? 1 : 10
    const { chat, give, lines, note } = await open(r.text)
    const parts = shapeOf(r.text, { room: r.room ?? 6 }).parts
    // Where it is several parts, all but one of them; else what a lead does by habit: one part of it.
    const tries = parts.length > 1 ? parts.slice(1).map((p) => ({ title: p.name, brief: `${p.text}. This part is yours.` })) : [{ title: 'Part of it', brief: 'Take care of one part of this.' }]
    tries.forEach((t, i) => give(t, i))
    const out = hub.tasksOf(chat.id).length
    helpers += out
    without += tries.length
    const want = r.want === 'split' ? r.parts! - 1 : 0
    const said = r.want === 'alone' ? !lines.some((l) => SHAPE.test(l)) : lines.some((l) => SHAPE.test(l))
    const told = r.want === 'split' ? /independent|separate|one angle each|at the same time, and the person was told so/.test(note) : r.want === 'checked' ? /who did(?: not| none)/.test(note) : !/hand (?:out|the independent)|one angle each/i.test(note)
    if (out !== want || !said || !told) wrong.push(`${r.text.slice(0, 50)}: ${out} for ${want}${said ? '' : ', the line'}${told ? '' : `, the note: ${note.slice(0, 700)}`}`)
    await hub.deleteChat(chat.id)
  }
  cap = 10
  same(`lead: thirty requests through the app, the lead handing out every time: ${helpers} helpers begin where ${without} were asked for, each where it pays`, wrong, [])

  // The person asks for several at once, though the parts build on each other: they decide, and no line says "One at work".
  const asks = await open('Please split it up: let the others work on it at the same time as you. 1. Vouchers for the basket. 2. Shipping, and nothing once the goods are 50 euros after the voucher. 3. The orders page shows both.')
  same('lead: asked for several at once, it says so, and hands go out at the first try', [asks.lines.filter((l) => SHAPE.test(l)), /^Task t1 is with/.test(asks.give({ title: 'Orders page', brief: 'Build the orders page in public/orders.html.' }))], [['Several side by side, because you ask for it.'], true])
  same('shape: "at the same time as you" is no fault that hides, "at the same second" is', [shapeOf('Work on it at the same time as you like, build a page about our cats.').kind, shapeOf('Orders are sometimes wrong when two people buy at the same second, find it and fix it.').kind], ['alone', 'checked'])

  // Turned away once, never twice: the lead has seen the work, the app only the words.
  const one = await open(REQUESTS[2].text)
  const first = one.give({ title: 'The switch', brief: 'Build the switch.' })
  const second = one.give({ title: 'The switch', brief: 'Build the switch.' })
  check('lead: one piece of work is not handed on, and asked for again it goes through', /^Not handed out\. This reads as one piece/.test(first) && /^Task t1 is with/.test(second) && hub.tasksOf(one.chat.id).length === 1, `${first} | ${second}`)
  const begun = hub['spawn']((await open(REQUESTS[1].text)).chat, one.lead, { role: 'fixes the date', brief: 'Fix it.' })
  check('lead: nor is anybody started for it', /^Not handed out/.test(begun) && !hub.accounts.accounts.some((a) => a.spawned && !a.spawned.gone && a.role === 'fixes the date'), begun)
  const risky = await open(REQUESTS[14].text)
  check('lead: work with stakes: the review goes to somebody else at once, the work itself does not', /^Not handed out.*hand its review/.test(risky.give({ title: 'Migrate', brief: 'Move the table.' })) && /^Task t1 is with/.test(risky.give({ title: 'Review the migration', brief: 'Review what was done.' })))
  const named = await open('Use three agents: rename the button on the contact page.')
  check('lead: the person who asks for several gets several', /^Task t1 is with/.test(named.give({ title: 'Rename', brief: 'Rename it.' })))

  // Two that change the same files come one after the other; one that only reads them does not wait.
  const repo = path.join(root, 'repo')
  fs.mkdirSync(repo)
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  const files = await open(REQUESTS[23].text, repo)
  files.give({ title: 'Build the cart', brief: 'Build the cart in src/cart.ts.' }, 0)
  const line = files.give({ title: 'Build the discount', brief: 'Build the discount in src/cart.ts.' }, 1)
  const apart = files.give({ title: 'Build the mail', brief: 'Build the mail in src/mail.ts. Read src/cart.ts for how the cart looks.' }, 2)
  const list = (): Task[] => hub.tasksOf(files.chat.id)
  check('lead: a second one for the same file waits for the first, and says so; one that only reads it does not', /lined up/.test(line) && !/lined up/.test(apart) && JSON.stringify(list().map((t) => t.waitingOn || [])) === '[[],["t1"],[]]', `${line} | ${apart} | ${JSON.stringify(list().map((t) => t.waitingOn))}`)

  // The same work is not done twice by accident.
  const same1 = { title: 'Why visitors leave checkout', brief: 'Research why visitors leave the checkout page: read analytics exports, session notes, support mails, and list causes by weight.' }
  cap = 1000
  const fresh = await open(REQUESTS[20].text)
  const once = fresh.give(same1, 0)
  const again = fresh.give(same1, 1)
  check('lead: the same work handed out twice is noticed, once', /^Not handed out\..* is at work on the same: t1/.test(again) && /^Task t2 is with/.test(fresh.give(same1, 1)), `${once} | ${again}`)

  // Spare the lead's own allowance: the one named for the whole of it gets it at once, nobody else does.
  const spared = await open(REQUESTS[2].text)
  hub.engine.spared(spared.chat.id, spared.mates[0].name)
  check('lead: told to spare its own allowance, the lead may hand the whole to the one it was told', /^Task t1 is with/.test(spared.give({ title: 'The switch', brief: 'Build the switch.' }, 0)))

  // Nobody waits behind somebody busy while another sits free.
  const claude = files.mates.filter((a) => a.provider === 'claude')
  const names = (chat: Chat): (string | undefined)[] => hub.tasksOf(chat.id).map((t) => hub.accounts.get(t.to)?.name)
  const at = (chat: Chat, a: Account): AgentSession => hub['session'](chat, a)
  const line2 = await open('Use the team for these: the four guides.')
  const to = (title: string, brief: string, a: Account): string => hub['assign'](line2.chat, line2.lead, { to: a.name, worktree: false, title, brief })
  check('lead: the scripted team has two of one kind to share work', claude.length >= 2, claude.map((a) => a.name).join())
  to('Guide one', 'Write the guide about baking bread at home.', claude[0])
  const moved = to('Guide two', 'Write the guide about repairing an old bicycle.', claude[0])
  same('lead: work for somebody busy goes to somebody free of the same kind', [names(line2.chat), new RegExp(`is with ${claude[1].name}, who was free`).test(moved)], [[claude[0].name, claude[1].name], true])
  for (const a of claude.slice(2)) to(`Filler for ${a.name}`, `Write down the opening hours for ${a.name}.`, a)
  to('Guide three', 'Write the guide about growing tomatoes on a balcony.', claude[0])
  const three = (): Task => hub.tasksOf(line2.chat.id).find((t) => t.title === 'Guide three')!
  const waits = three().status
  ;(at(line2.chat, claude[1])['runtime'] as unknown as Fake)?.host.emit({ type: 'turn-end', status: 'done', resultText: 'Outcome: done\nThe guide is written.', durationMs: 1 })
  await c.until('the first one free has the third guide', () => three().status === 'running', 10_000)
  same('lead: with everybody busy it waits, and the first one free takes it', [waits, hub.accounts.get(three().to)?.name], ['queued', claude[1].name])
  to('Guide four', 'Write the guide about sharpening kitchen knives.', claude[0])
  const four = hub.tasksOf(line2.chat.id).find((t) => t.title === 'Guide four')!
  await hub.stop(line2.chat.id)
  await c.pause(50)
  same('lead: Stop ends what was waiting too', [four.status, hub.tasksOf(line2.chat.id).filter((t) => t.status === 'queued' || t.status === 'running').length], ['cancelled', 0])

  // What the app knows goes with the brief, and only that.
  await c.until('the cart is at work', () => list()[0].status === 'running', 20_000)
  const told = hub.engine.brief(list()[2])
  check('lead: a brief brings the person’s own words and who is at work on what', told.includes('The person\'s own words: “') && /At work at the same time, leave these to them: “Build the cart” has src\/cart\.ts/.test(told), told.slice(-900))
  const first3 = heard.get(`${files.chat.id}:${list()[0].to}`) || ''
  check('lead: it stays short, and reaches the agent with its task', told.length < 1500 && /<task id="t1"[^]*what it knows of this:[^]*own words/.test(first3), `${told.length} ${first3.slice(-600)}`)

  // The person adds something: the lead sees who has what. A “yes” goes on with what was asked before it.
  const more = await open(REQUESTS[20].text)
  more.give({ title: 'The import', brief: 'Build the import in src/import.ts.' })
  const before = hub.engine.shape(more.chat, 'Ja, mach das bitte.', taskProfile('Ja, mach das bitte.'), 6)
  const note = hub.engine.underway(more.chat)
  same('lead: a yes keeps the shape of what it says yes to, a new request gets its own', [before?.kind, hub.engine.shape(more.chat, REQUESTS[2].text, taskProfile(REQUESTS[2].text), 6)?.kind], ['split', 'alone'])
  check('lead: what is under way goes with the person’s next words, so only the part it touches changes', /Still at work: t1 “The import” with .+ \(src\/import\.ts\)\. If what the person says now changes one of these, tell only that one/.test(note) && note.length < 500, note)

  // What the team learned about the project before goes along, where it bears on the work.
  hub.memory.save({ title: 'Gallery pictures', body: 'The gallery pictures are at most 1200 pixels wide.', scope: work, kind: 'decision', quote: 'at most 1200 pixels wide' } as never)
  const aware = await open('Use the team: the gallery pictures.')
  aware.give({ title: 'Gallery pictures', brief: 'Write down which gallery pictures are missing on the gallery page.' })
  const sent = (): string => heard.get(`${aware.chat.id}:${hub.tasksOf(aware.chat.id)[0].to}`) || ''
  await c.until('the brief is there', () => !!sent(), 10_000)
  check('lead: what is known about the project from earlier work goes with the brief', /at most 1200 pixels wide/.test(sent()), sent().slice(-1500))

  // What was proven decides, not what was said.
  const praise = new Learning(path.join(root, 'praise'), Date.now, PROVEN_POLICY)
  const proof = new Learning(path.join(root, 'proof'), Date.now, PROVEN_POLICY)
  const old = new Learning(path.join(root, 'old'))
  const job = (i: number): { title: string; brief: string; chatId: string; id: string } => ({ title: `Build page ${i}`, brief: 'Build the page.', chatId: 'c', id: `t${i}` })
  for (let i = 0; i < 120; i++) {
    for (const l of [praise, proof, old]) l.outcome('claude-sonnet-5-6', true, job(i))
    praise.vote('claude-sonnet-5-6', 'enough', 'code', job(i))
    old.vote('claude-sonnet-5-6', 'enough', 'code', job(i))
    proof.proven('claude-sonnet-5-6', job(i), i % 2 === 0)
  }
  const pick = (l: Learning): string => l.decide('mid', job(999)).tier
  same('hands: checks that fail half the time move this kind of work up a model; praise alone moves nothing', [pick(proof), pick(praise)], ['strong', 'mid'])
  await hub.dispose()

  const off = await make(false)
  off.buildRuntime = (s: AgentSession) => new Fake(s, (at, text) => void heard.set(at.key, text))
  const chat = off.createChat({ cwd: work, title: 'Off' })
  const lead = off['lead'](chat)!
  off.send({ chatId: chat.id, to: lead.id, text: REQUESTS[2].text })
  await c.until('the lead has it', () => heard.has(`${chat.id}:${lead.id}`), 20_000)
  const mate = off.accounts.accounts.find((a) => a.enabled && a.id !== lead.id && a.provider === 'claude')!
  check('lead: with the engine off nothing of it is there', /^Task t1 is with/.test(off['assign'](chat, lead, { to: mate.name, title: 'The switch', brief: 'Build the switch.' })) && !off['session'](chat, lead).items.some((i) => i.kind === 'notice' && /at work/.test(i.text)))
  await off.dispose()
}
