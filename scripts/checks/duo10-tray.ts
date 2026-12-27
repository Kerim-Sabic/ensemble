// What an agent hands to the other person waits for its own person's press, and two hands never write
// into one project folder at once. Two hubs and a bare repository, as in duo10.ts.
import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import type { Hub } from '../../src/main/hub'
import type { Account, Chat, Task } from '../../src/shared/types'
import { goesOut, outLine } from '../../src/shared/outbox'
import { again } from './duo10'
import { pair, world, type Side } from './duo10-kit'

const last = (s: Side): ReturnType<Side['tray']>[number] => s.hub.outbox.view().items.at(-1)!
const line = (s: Side, n: number, by: string): void => s.write('src/app.js', s.read('src/app.js')!.replace(new RegExp(`line ${n}\\b.*`), `line ${n} by ${by}`))

const notices = (s: Side): string[] => (s.hub.openChat(s.chat.id).items[s.hub.lead()!.id] || []).flatMap((i) => (i.kind === 'notice' ? [i.text] : []))

/** Offered by an agent: nothing leaves before the press, and only what was shown leaves with it. */
export async function duoTray(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'tray')
  try {
    const { kerim, ana } = await pair(c, w)
    const lead = kerim.hub.lead()!
    line(kerim, 2, 'Kerim')
    kerim.write('src/pricing.js', 'one\n')
    kerim.write('.env', `KEY=${KEYLIKE}\n`)
    const heard = await kerim.tool('shared_work', { do: 'offer', title: 'Prices', summary: 'Tests pass.', files: ['src'] })
    await kerim.tool('shared_memory_save', { title: 'Port', body: '8080' })
    await kerim.sync()
    await ana.sync()
    const i = kerim.tray()[0]
    check('the agent hears that it waits, and what to do', /Not sent yet/.test(heard) && /Do not send it another way/.test(heard), heard)
    same('nothing of it is with the other person, but a note went at once', [ana.info().pieces.some((p) => p.title === 'Prices'), ana.info().notes.map((n) => n.title)], [false, ['Port']])
    same('the tray shows the title, the words, who gets it and the files', [outLine(i), JSON.parse(i.payload), i.piece!.files], ['Finished piece to Ana: Prices', { to: 'Ana', project: 'Site', title: 'Prices', description: 'Tests pass.' }, [{ path: 'src/app.js', how: 'changed' }, { path: 'src/pricing.js', how: 'new' }]])
    const look = (f: string): Promise<string> => kerim.hub.duo.calls.held(kerim.chat.id, kerim.tray()[0].id, f)
    same('and every change to read; nothing else can be read through it', [/\+line 2 by Kerim/.test(await look('src/app.js')), /\+one/.test(await look('src/pricing.js')), await look('.env'), await look('README.md')], [true, true, '', ''])
    check('no name of a tool stands for it, and it is never allowed for good', goesOut('shared-project', 'shared_work', { do: 'offer' }) === null && !kerim.hub.outbox.allow({ id: i.id, digest: i.digest }))

    // ───── a file changes between the offer and the press ─────
    kerim.write('src/pricing.js', 'one\nnot looked at\n')
    kerim.write('src/later.js', 'later\n')
    const old = { id: i.id, digest: i.digest }
    same('a press on what is not there any more sends nothing', await kerim.press(), { sent: 0, not: 1 })
    const now = kerim.tray()[0]
    check('it waits as it is now, and says so', now.id === old.id && now.digest !== old.digest && /changed after this was put here/.test(now.note || ''), JSON.stringify(now))
    same('the look shows the new state; what the piece never held is not in it', [/\+not looked at/.test(await look('src/pricing.js')), now.piece!.files.map((f) => f.path)], [true, ['src/app.js', 'src/pricing.js']])
    same('the old press is worth nothing now', [await kerim.hub.outbox.send([old]), kerim.info().pieces.some((p) => p.title === 'Prices')], [{ sent: 0, not: 1 }, false])
    same('pressed twice at once it goes once', (await Promise.all([kerim.press(), kerim.press()])).map((r) => r.sent).sort(), [0, 1])
    await kerim.sync()
    await ana.sync()
    const p = ana.piece('Prices')
    await ana.hub.duo.calls.take(ana.chat.id, p.id)
    same('exactly that arrives, from the agent by name', [p.agent, ana.info().pieces.filter((x) => x.title === 'Prices').length, ana.read('src/pricing.js'), ana.read('src/later.js')], [lead.name, 1, 'one\nnot looked at\n', null])
    check('the person sees in the chat that it went', kerim.said(/^Sent · Finished piece to Ana: Prices/))

    // ───── handed in again, not wanted, given by the person ─────
    await kerim.tool('shared_work', { do: 'offer', title: 'Later' })
    kerim.write('src/later.js', 'later, better\n')
    await kerim.tool('shared_work', { do: 'offer', title: 'Later' })
    same('handed in again after more work, the newer one takes its place', [kerim.tray().length, /later, better/.test(await kerim.hub.duo.calls.held(kerim.chat.id, kerim.tray()[0].id, 'src/later.js'))], [1, true])
    kerim.hub.outbox.drop([kerim.tray()[0].id])
    const news = (kerim.hub as unknown as { outNews: Map<string, string[]> }).outNews.get(`${kerim.chat.id}:${lead.id}`) || []
    same('not wanted: it stays here and the agent is told', [last(kerim).state, news.some((t) => /does not want this sent/.test(t)), kerim.info().pending.map((f) => f.path)], ['dropped', true, ['src/later.js']])
    await kerim.tool('shared_work', { do: 'offer', title: 'Later' })
    check('what the person hands over goes at once: that is the press', /^Handed over/.test(await kerim.hub.duo.calls.share(kerim.chat.id, { title: 'By hand' })) && kerim.tray().length === 1)
    same('and what waited with the same files says that they have them', [await kerim.press(), /as the others have it/.test(last(kerim).note || '')], [{ sent: 0, not: 1 }, true])

    // ───── somebody else than was shown would get it ─────
    line(kerim, 20, 'Kerim')
    await kerim.tool('shared_work', { do: 'offer', title: 'For Ana' })
    const bo = await w.hub('bo')
    await bo.hub.duo.calls.join(kerim.info().code!, { me: 'Bo', agreed: true, into: path.join(w.dir, 'bo') })
    await kerim.sync()
    same('a third person came meanwhile: it is asked again, with both names', [(await kerim.press()).sent, String(JSON.parse(kerim.tray()[0].payload).to).split(', ').sort()], [0, ['Ana', 'Bo']])
    await kerim.hub.duo.calls.end(kerim.chat.id)
    same('the space ended: nothing goes', [(await kerim.press()).sent, /not in that shared project/.test(last(kerim).note || '')], [0, true])
  } finally {
    await w.close()
  }
}
const KEYLIKE = `sk-ant-${'api03-zyxwvutsrqponmlkjihgfedcba'}`

/** The app closes while a piece waits, and in the moment it leaves. */
export async function duoTrayRestart(c: Ctx): Promise<void> {
  const { same } = c
  const w = await world(c, 'tray-restart')
  const open: Hub[] = []
  try {
    const { kerim, ana } = await pair(c, w)
    let him = kerim
    const restart = async (state?: 'before' | 'after'): Promise<void> => {
      const file = path.join(him.dataDir, 'outbox.json')
      await him.hub.dispose()
      if (state) {
        // Written down as leaving, and then the computer went off.
        const v = JSON.parse(fs.readFileSync(file, 'utf8')) as { items: { state: string; note?: string }[] }
        Object.assign(v.items.at(-1)!, { state: 'sending' })
        fs.writeFileSync(file, JSON.stringify(v))
        fs.rmSync(`${file}.sum`, { force: true })
      }
      const h = await again(him.dataDir)
      open.push(h)
      him = w.side({ hub: h, dataDir: him.dataDir }, him.chat.id)
    }
    const arrived = async (title: string): Promise<number> => {
      await him.sync()
      await ana.sync()
      return ana.info().pieces.filter((p) => p.title === title).length
    }
    him.write('a.txt', 'a\n')
    await him.tool('shared_work', { do: 'offer', title: 'Waiting' })
    await restart()
    same('after a start it waits as before, to look at and unsent', [him.tray().map((i) => i.piece!.files.map((f) => f.path)), /\+a/.test(await him.hub.duo.calls.held(him.chat.id, him.tray()[0].id, 'a.txt')), await arrived('Waiting')], [[['a.txt']], true, 0])
    await restart('before')
    same('closed before it left: it waits again and nothing went', [him.tray().length, await arrived('Waiting')], [1, 0])
    same('one press, and it is there', [(await him.press()).sent, await arrived('Waiting')], [1, 1])
    await restart('after')
    same('closed after it left: known as sent, and there once', [him.tray().length, last(him).state, await arrived('Waiting')], [0, 'sent', 1])
  } finally {
    for (const h of open) await h.dispose().catch(() => {})
    await w.close()
  }
}

/** Finished work of the own team and a piece from the other person want into one folder. */
export async function duoOneLock(c: Ctx): Promise<void> {
  const { check, same } = c
  const w = await world(c, 'lock')
  try {
    const { kerim, ana } = await pair(c, w)
    for (const n of ['one', 'two', 'three', 'four']) {
      ana.write(`${n}.txt`, `${n}\n`)
      await ana.hub.duo.calls.share(ana.chat.id, { title: n })
    }
    await ana.sync()
    await kerim.sync()
    const hub = kerim.hub
    const H = hub as unknown as { assign(chat: Chat, from: Account, a: object): string; tasksOf(id: string): Task[] }
    const take = (t: string): Promise<{ ok: boolean; said: string }> => hub.duo.calls.take(kerim.chat.id, kerim.piece(t).id)
    const member = hub.accounts.accounts.find((x) => x.id !== hub.lead()!.id && x.enabled && !x.spawned)!
    const id = /Task (t\d+) is with/.exec(H.assign(kerim.chat, hub.lead()!, { to: member.name, title: 'Build the pricing page', brief: 'Build the pricing page with three tiers.', worktree: true }))![1]
    const task = (): Task => H.tasksOf(kerim.chat.id).find((t) => t.id === id)!
    await c.until('the teammate to have finished', () => task().status === 'done', 60_000)

    // Each of the two is stopped in the middle of its work, holding what it holds.
    const join = hub.undo.join.bind(hub.undo)
    const inside = (): { reached: Promise<void>; go(): void } => {
      let go = (): void => {}
      let at = (): void => {}
      const reached = new Promise<void>((r) => (at = r))
      const gate = new Promise<void>((r) => (go = r))
      hub.undo.join = ((chat, about, work, files) => {
        hub.undo.join = join
        return join(chat, about, async () => (at(), await gate, work()), files)
      }) as typeof hub.undo.join
      return { reached, go }
    }
    const waits = async (p: Promise<unknown>): Promise<boolean> => (await Promise.race([p.then(() => false, () => false), new Promise<boolean>((r) => setTimeout(() => r(true), 4000))]))
    // ───── a take during a join ─────
    const a = inside()
    const merging = hub.worktreeMerge(kerim.chat.id, id)
    await a.reached
    const one = take('one')
    same('during a join a piece waits, and nothing of it is written', [await waits(one), kerim.read('one.txt')], [true, null])
    check('the chat says who is at it', kerim.said(new RegExp(member.name)), JSON.stringify(notices(kerim).slice(-4)))
    a.go()
    const m = await merging
    same('the join is whole, and the piece comes in after it', [m.ok, kerim.read('src/pages/Pricing.tsx') !== null, (await one).ok, kerim.read('one.txt')], [true, true, true, 'one\n'])
    // ───── a join during a take ─────
    const second = /Task (t\d+) is with/.exec(H.assign(kerim.chat, hub.lead()!, { to: member.name, title: 'Second page', brief: 'Build the pricing page again.', worktree: true }))![1]
    await c.until('the second to have finished', () => H.tasksOf(kerim.chat.id).find((t) => t.id === second)!.status === 'done', 60_000)
    const b = inside()
    const two = take('two')
    await b.reached
    const joining = hub.worktreeMerge(kerim.chat.id, second)
    same('during a take the join waits as well', await waits(joining), true)
    b.go()
    same('then both are through', [(await two).ok, kerim.read('two.txt'), H.tasksOf(kerim.chat.id).find((t) => t.id === second)!.worktree!.state !== 'active' || !(await joining).ok], [true, 'two\n', true])
    await joining
    // ───── two takes at the same moment ─────
    const both = await Promise.all([take('three'), take('three'), take('four')])
    same('two takes at the same moment: one after the other, each piece once', [both.map((r) => r.ok), both[1].said, kerim.read('three.txt'), kerim.read('four.txt')], [[true, true, true], 'You have it already.', 'three\n', 'four\n'])
  } finally {
    await w.close()
  }
}
