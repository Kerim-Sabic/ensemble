// The lead's own model where the person left it to the app (src/shared/lead-model.ts, src/main/lead-start.ts), and a
// chat that goes on with the briefing it began with. No program and no model; the scripted team only.
import { runsAfterCheck, writesAfterCheck } from '../../src/shared/trace'
import fs from 'node:fs'
import path from 'node:path'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import { Pictures, pngSize, smaller } from '../../src/main/saver/pictures'
import { Disk, parted } from '../../src/main/disk'
import { careNote, easyStart, outgrown, startsPay } from '../../src/shared/lead-model'
import { tierOfModel } from '../../src/shared/budget'
import type { Account, Chat } from '../../src/shared/types'
import type { Ctx } from './ctx'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

/** A PNG with a colour for every point, its lines written in all five ways a PNG knows. */
function png(w: number, h: number, n: 3 | 4, colour: (x: number, y: number) => number[]): Buffer {
  const row = w * n, px = Buffer.alloc(row * h), out = Buffer.alloc((row + 1) * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(colour(x, y)).copy(px, y * row + x * n)
  for (let y = 0; y < h; y++) {
    out[y * (row + 1)] = y % 5
    for (let i = 0; i < row; i++) {
      const a = i < n ? 0 : px[y * row + i - n], b = y ? px[(y - 1) * row + i] : 0, c = i < n || !y ? 0 : px[(y - 1) * row + i - n]
      const p = a + b - c, near = [a, b, c].reduce((best, v) => (Math.abs(p - v) < Math.abs(p - best) ? v : best))
      out[y * (row + 1) + 1 + i] = px[y * row + i] - [0, a, b, (a + b) >> 1, near][y % 5]
    }
  }
  const part = (kind: string, body: Buffer): Buffer => { const x = Buffer.concat([Buffer.from(kind, 'latin1'), body]), s = Buffer.alloc(8); s.writeUInt32BE(body.length); s.writeUInt32BE(crc32(x), 4); return Buffer.concat([s.subarray(0, 4), x, s.subarray(4)]) }
  const head = Buffer.alloc(13); head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = n === 3 ? 2 : 6
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(out)), part('IEND', Buffer.alloc(0))])
}

export default async function lead100(c: Ctx): Promise<void> {
  const { check, same } = c
  // ───────────── what starts lower ─────────────
  for (const t of [
    'npm test is red since yesterday, can you find out why and fix it?', 'Fix the failing test in cart.test.ts', 'Write an email to my team about the offsite',
    'Please write a letter to my landlord. The heating has been broken since 3 December.', 'Please add tags to the notes, in the api and on the command line. The tests should stay green, add some for it.',
  ]) check(`lead100: starts on the mid-sized model: ${t.slice(0, 44)}`, !!easyStart(t), easyStart(t))
  for (const t of [
    'Why does the app crash when I open settings?', 'Some customers get the same reminder mail twice. Why does that happen?', 'Can you make me a website, one page, for my bicycle workshop?',
    'Which database should we use for chat history?', 'Delete all old backups', 'Write me a contract with my landlord', 'Refactor the whole session handling', 'The login button does nothing',
    'Write a function that parses dates', 'Research the best laptops for students', 'It is slow sometimes, fix the failing test', 'Hello',
    // Compared, and the strong model's answer was liked better; or never compared.
    'I need the revenue per month and branch as a table in summary.csv, from orders.csv. Can you?', 'Calculate the average of the numbers in data.csv', 'What is the difference between let and const?',
    "Some customers get the same reminder mail twice. Why does that happen? Please don't change anything yet.", "npm test is red, why? Don't change anything yet.",
  ]) same(`lead100: starts on the usual one: ${t.slice(0, 44)}`, easyStart(t), null)
  for (const t of ['Thanks! And what were our three best products in November?', 'Good, but shorter please, and leave out the baby.', 'now make it bold', 'ok', 'Write a reply to that e-mail too'])
    same(`lead100: stays where it is: ${t.slice(0, 40)}`, outgrown(t), null)
  for (const t of ["That's wrong, the total should be 40", 'Das stimmt nicht, es sind 40', 'Now build a dashboard for it', 'Redesign the start page', 'Why does it crash on Windows?', 'Delete the old invoices in production'])
    check(`lead100: steps up: ${t.slice(0, 40)}`, !!outgrown(t), outgrown(t))
  const past = (n: number, fell: number): Any[] => Array.from({ length: n }, (_, i) => ({ createdAt: i, leadOn: { on: i < fell ? 'up' : 'mid', why: 'x', ...(i < fell ? { fell: true } : {}) } }))
  same('lead100: where such chats keep falling short, none starts lower any more', [startsPay([]), startsPay(past(20, 4)), startsPay(past(20, 6)), startsPay(past(20, 7)), startsPay(past(5, 5))], [true, true, true, false, false])

  same('lead100: only a chat that starts lower is told what to look at once more', [undefined, { on: 'up', why: 'x' }, { on: 'mid', why: 'a fault a test shows' }].map((x) => !!careNote(x as Any)), [false, false, true])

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

    check('lead100: the folder the app gives an agent for its own files belongs to the chat, so clearing up in it asks nobody', h.safe.host.place(chat.id).own.some((d: string) => h.saver.outside.folder(chat.id, lead.id).startsWith(d + path.sep)))

    // ───────────── the briefing a chat began with ─────────────
    const turn = (p: Any, spec: string): boolean => { s.current = p; s.spec = spec; const r = s.coding; s.current = null; return r }
    same('lead100: a turn of the app\'s own keeps the short briefing of a chat about code, and gives it to no other', [
      turn({ kind: 'auto' }, 'x|coding'), turn({ kind: 'team' }, 'x|coding'), turn({ kind: 'auto' }, 'x'), turn({ kind: 'user' }, 'x|coding'), turn({ kind: 'user', coding: true }, 'x'),
    ], [true, true, false, false, true])
  } finally {
    hub.dispose()
  }

  // ───────────── pictures an agent made itself ─────────────
  for (const n of [3, 4] as const) {
    const colour = (x: number, y: number): number[] => [x < 40 ? 200 : 20, (y >> 1) * 5, 90, 128].slice(0, n)
    const half = await smaller(png(80, 60, n, colour), 0.5)
    const s = pngSize(half!)
    const at = half!.indexOf('IDAT'), px = inflateSync(half!.subarray(at + 4, at + 4 + half!.readUInt32BE(at - 4)))
    const point = (x: number, y: number): number[] => [...px.subarray(y * (40 * n + 1) + 1 + x * n, y * (40 * n + 1) + 1 + (x + 1) * n)]
    same(`lead100: a picture at half its size keeps its colours in their places (${n} bytes a point)`, [s, point(0, 0), point(19, 7), point(20, 29)], [{ w: 40, h: 30, n }, colour(0, 0), colour(38, 14), colour(40, 58)])
    same('lead100: and is a whole file any program can read', crc32(half!.subarray(at, at + 4 + half!.readUInt32BE(at - 4))), half!.readUInt32BE(at + 4 + half!.readUInt32BE(at - 4)))
  }
  same('lead100: what is no plain PNG is left alone', [await smaller(Buffer.from('GIF89a'), 0.5), pngSize(Buffer.alloc(40))], [null, null])
  const shots = path.join(c.work, 'lead100-shots')
  fs.mkdirSync(shots, { recursive: true })
  const put = (name: string, w: number, h: number): string => { const f = path.join(shots, name); fs.writeFileSync(f, png(w, h, 3, () => [250, 250, 250])); return f }
  const old = put('photo.png', 1500, 1500)
  fs.utimesSync(old, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
  const pics = new Pictures(path.join(shots, 'less'), Date.now() - 5000)
  const [full, phone] = [put('full.png', 1425, 2542), put('phone.png', 390, 2300)]
  const first = await pics.instead(full)
  const got = first && pngSize(fs.readFileSync(first.file))!
  check('lead100: a large picture it has just made is given smaller, with a word that it is', !!got && got.w * got.h < 1.62e6 && got.w * got.h > 1.5e6 && /shown at 66 % .*Open it again/.test(first!.note), first)
  same('lead100: opened again it comes in full; a phone shot, a very tall one the program itself makes smaller, an older picture and what is not there are left as they are', [await pics.instead(full), await pics.instead(phone), await pics.instead(put('tall.png', 800, 6000)), await pics.instead(old), await pics.instead(path.join(shots, 'none.png'))], [null, null, null, null, null])
  fs.writeFileSync(full, png(1425, 2542, 3, () => [1, 2, 3]))
  check('lead100: taken anew, it is a new picture', !!(await pics.instead(full)))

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
