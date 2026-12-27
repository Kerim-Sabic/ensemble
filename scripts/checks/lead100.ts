// The lead's own model where the person left it to the app (src/shared/lead-model.ts, src/main/lead-start.ts), and a
// chat that goes on with the briefing it began with. No program and no model; the scripted team only.
import { runsAfterCheck, writesAfterCheck } from '../../src/shared/trace'
import fs from 'node:fs'
import path from 'node:path'
import { Disk, parted } from '../../src/main/disk'
import { easyStart, outgrown, startsPay } from '../../src/shared/lead-model'
import { tierOfModel } from '../../src/shared/budget'
import type { Account, Chat } from '../../src/shared/types'
import type { Ctx } from './ctx'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

export default async function lead100(c: Ctx): Promise<void> {
  const { check, same } = c
  // ───────────── what starts lower ─────────────
  for (const t of [
    'npm test is red since yesterday, can you find out why and fix it?', 'Fix the failing test in cart.test.ts', 'Write an email to my team about the offsite',
    'Please write a letter to my landlord. The heating has been broken since 3 December.', 'I need the revenue per month and branch as a table in summary.csv, from orders.csv. Can you?',
    "Some customers get the same reminder mail twice. Why does that happen? Please don't change anything yet.", 'Please add tags to the notes, in the api and on the command line. The tests should stay green, add some for it.',
    'What is the difference between let and const?', 'Calculate the average of the numbers in data.csv',
  ]) check(`lead100: starts on the mid-sized model: ${t.slice(0, 44)}`, !!easyStart(t), easyStart(t))
  for (const t of [
    'Why does the app crash when I open settings?', 'Some customers get the same reminder mail twice. Why does that happen?', 'Can you make me a website, one page, for my bicycle workshop?',
    'Which database should we use for chat history?', 'Delete all old backups', 'Write me a contract with my landlord', 'Refactor the whole session handling', 'The login button does nothing',
    'Write a function that parses dates', 'Research the best laptops for students', 'It is slow sometimes, fix the failing test', 'Hello',
  ]) same(`lead100: starts on the usual one: ${t.slice(0, 44)}`, easyStart(t), null)
  for (const t of ['Thanks! And what were our three best products in November?', 'Good, but shorter please, and leave out the baby.', 'now make it bold', 'ok', 'Write a reply to that e-mail too'])
    same(`lead100: stays where it is: ${t.slice(0, 40)}`, outgrown(t), null)
  for (const t of ["That's wrong, the total should be 40", 'Now build a dashboard for it', 'Redesign the start page', 'Why does it crash on Windows?', 'Delete the old invoices in production'])
    check(`lead100: steps up: ${t.slice(0, 40)}`, !!outgrown(t), outgrown(t))
  const past = (n: number, fell: number): Any[] => Array.from({ length: n }, (_, i) => ({ createdAt: i, leadOn: { on: i < fell ? 'up' : 'mid', why: 'x', ...(i < fell ? { fell: true } : {}) } }))
  same('lead100: where such chats keep falling short, none starts lower any more', [startsPay([]), startsPay(past(20, 4)), startsPay(past(20, 6)), startsPay(past(20, 7)), startsPay(past(5, 5))], [true, true, true, false, false])

  // ───────────── in the hub ─────────────
  const { hub } = await c.freshHub('lead100')
  const h = hub as Any
  try {
    hub.updateSettings({ smartModels: true, economy: 'auto' })
    const lead: Account = h.lead()
    delete (lead as Any).model
    delete (lead as Any).effort
    const has = (t: string): string => h.choices(lead).find((m: Any) => tierOfModel(m.value) === t)?.value
    const chat: Chat = hub.createChat({ cwd: c.work, title: 'x' })
    const on = (): string | null => tierOfModel(h.smartRun(chat, lead)?.model)
    const strong = h.leadStarts.host.strong(lead)
    if (!strong) {
      // The scripted lead's usual model is the mid-sized one here: nothing to choose, nothing chosen.
      h.leadStarts.first(chat, lead, 'Fix the failing test in cart.test.ts', true)
      same('lead100: nothing to step down to, nothing is changed', chat.leadOn, undefined)
      h.leadStarts.host.strong = () => 'Opus 5.6'
    }
    const before = on()
    h.leadStarts.first(chat, lead, 'Fix the failing test in cart.test.ts', true)
    same('lead100: a plain first request runs on the mid-sized model, and says so', [chat.leadOn?.on, on(), /^.+\. Enough for this: a fault a test shows\./.test(h.smartRun(chat, lead)?.why || '')], ['mid', 'mid', true])
    h.leadStarts.first(chat, lead, 'Fix the failing test in cart.test.ts and redesign the whole site', true)
    same('lead100: while it is typed the choice follows the words', [chat.leadOn, on()], [undefined, before])
    h.leadStarts.first(chat, lead, 'Fix the failing test in cart.test.ts', false)
    same('lead100: with a way of working, files or a goal it starts as usual', chat.leadOn, undefined)
    h.leadStarts.first(chat, { ...lead, model: has('top') }, 'Fix the failing test in cart.test.ts', true)
    same('lead100: a model picked by hand is never touched', chat.leadOn, undefined)
    chat.leadOn = { on: 'mid', why: 'a plain question' }
    same('lead100: nor when it was picked later', h.smartRun(chat, { ...lead, model: has('strong') }), null)
    hub.updateSettings({ economy: 'quality' })
    check('lead100: with Best quality the lead is not held back', on() !== 'mid' || before === 'mid', on())
    hub.updateSettings({ economy: 'auto' })
    chat.ultra = true
    check('lead100: nor in Ultra', on() !== 'mid' || before === 'mid', on())
    chat.ultra = false

    const s = h.session(chat, lead)
    let renewed = 0
    const recycle = s.recycle.bind(s)
    s.recycle = (x?: boolean) => { renewed++; recycle(x) }
    h.leadStarts.next(chat, 'and the same for October?', false)
    same('lead100: a small next message changes nothing', [chat.leadOn?.on, renewed], ['mid', 0])
    h.leadStarts.next(chat, "That's wrong, the total should be 40", false)
    same('lead100: told that it is wrong, the chat goes on with the usual model and says so once', [chat.leadOn, renewed, on(), s.items.filter((i: Any) => i.kind === 'notice' && /goes on from here/.test(i.text)).length], [{ on: 'up', why: 'the last answer was not right', fell: true }, 1, before, 1])
    h.leadStarts.next(chat, 'and the same for October?', false)
    h.leadStarts.up(chat, 'again', true)
    same('lead100: and stays there', [chat.leadOn?.on, renewed], ['up', 1])
    chat.leadOn = { on: 'mid', why: 'x' }
    ;(chat as Any).repair = { state: 'active' }
    h.repairs.host.changed(chat)
    same('lead100: a check that did not pass steps it up before the repair begins', [chat.leadOn?.on, chat.leadOn?.fell], ['up', true])
    delete (chat as Any).repair

    // ───────────── the briefing a chat began with ─────────────
    const turn = (p: Any, spec: string): boolean => { s.current = p; s.spec = spec; const r = s.coding; s.current = null; return r }
    same('lead100: a turn of the app\'s own keeps the short briefing of a chat about code, and gives it to no other', [
      turn({ kind: 'auto' }, 'x|coding'), turn({ kind: 'team' }, 'x|coding'), turn({ kind: 'auto' }, 'x'), turn({ kind: 'user' }, 'x|coding'), turn({ kind: 'user', coding: true }, 'x'),
    ], [true, true, false, false, true])
  } finally {
    hub.dispose()
  }

  // ───────────── no alarm over nothing ─────────────
  same('lead100: files only copied to or taken from a temporary folder behind a check do not make it old', [
    'npm test; cp a.json /tmp/a.json; rm /tmp/a.json', 'npm test; t=$(mktemp -d); cp n.json "$t/n.json"; rm -rf "$t"', 'npm test; cp /tmp/x src/x.js', 'npm test && rm src/a.js', 'npm test; rm /tmp/a src/b.js', 'npm test; mv a.js b.js',
  ].map(writesAfterCheck), [false, false, true, true, true, true])
  if (process.platform === 'win32') {
    const dir = path.join(c.work, 'lead100-disk')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'a.js'), '1')
    const disk = new Disk()
    const other = dir[0] === dir[0].toUpperCase() ? dir[0].toLowerCase() + dir.slice(1) : dir[0].toUpperCase() + dir.slice(1)
    await disk.look('x', dir, { since: 0, opening: true })
    fs.writeFileSync(path.join(dir, 'a.js'), '22')
    const seen: string[][] = []
    for (const d of [other, dir, other]) await disk.look('x', d, { since: 0, found: (_r, files) => void seen.push(files) })
    same('lead100: one folder written in two ways is looked at once: what a check has seen is not new again', [seen, disk.of('x').length], [[['a.js']], 1])
  }
  same('lead100: a program behind it still counts', runsAfterCheck('node edit.mjs && npm test; node src/cli.js list'), { ahead: true })
  const at: Record<string, number> = { a: 1000, b: 1400, c: 3000 }
  same('lead100: still since the last file was written, the check came after all of them', [parted(['a', 'b'], (f) => at[f], 2400), parted(['a', 'b'], (f) => at[f], 1500), parted(['a', 'c'], (f) => at[f], 3100)], [{ ahead: ['a', 'b'], behind: [] }, { ahead: ['a'], behind: ['b'] }, { ahead: ['a'], behind: ['c'] }])
}
