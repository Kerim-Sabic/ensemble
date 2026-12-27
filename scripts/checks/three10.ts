// Three ways, choose with your eyes (10.0): when they are offered, that the app looks over each version before the person
// sees any, the pick and the mix, where the files lie, and the phone. With the scripted team and a made-up café. What a
// real window finds on a page is held by scripts/ways-frame.ts.
import fs from 'node:fs'
import path from 'node:path'
import { DEMO_WAYS, LAPS } from '../../src/main/providers/demo-ways'
import { RemoteServer } from '../../src/main/remote'
import { cleanFindings, findingWords } from '../../src/shared/look'
import type { Item } from '../../src/shared/types'
import { asksWays, besideNote, offersWays, pageName, readPages, readsAsMix, WAYS_OFFER, waysNote, waysOpen, waysTitle } from '../../src/shared/ways'
import type { Ctx } from './ctx'

type Ways = Extract<Item, { kind: 'fork' }>
const CAFE = 'Make the start page of Café Tern, a small café at Harbour Lane 8. Open Tuesday to Friday.'
const JPG = Buffer.from('/9j/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/2Q==', 'base64')

export default async function three10(c: Ctx): Promise<void> {
  words(c)
  await inTheApp(c)
}

function words({ same, check }: Ctx): void {
  const offered = (list: string[]): string[] => list.filter((t) => offersWays(t))
  const yes = [CAFE, 'Design a poster for the summer concert on 12 June.', 'I need an invitation to my birthday that I can print', 'Create a title slide for the talk on tides. Change nothing in the notes.', 'Build a landing page for a bicycle workshop: opening hours, prices, how to sign in for a course.']
  same('three10: 1. offered for something new to look at', offered(yes), yes)
  same('three10: 1. never for a fix, a change, text, code, or where something says how it has to look', offered([
    'Fix the heading on the start page', 'Make the start page load faster, it is already online', 'Update the poster with the new date', 'Write a letter to my landlord about the heating', 'Create an API endpoint for the page views',
    'Build a login page with a test', 'Make a page like this one: https://example.com', 'Design a poster in the style of our last one, see the template', 'What is a landing page?', 'Make a flyer, one version is enough', 'Make a page', '/plan make a start page for the café',
  ]), [])
  same('three10: 1. "show me three" and "three versions" do it at once', ['Show me three', 'show me three versions please', 'Can you give me 3 designs?', `${CAFE} Show me three.`, 'Three versions of a poster for the concert, please', 'Make three different designs for the invitation'].map(asksWays), Array(6).fill(true))
  same('three10: 1. other threes do not', ['Show me three ways to cook rice', 'Compare the last three versions of the page', 'Make a page about our three cafés', 'Give me three options for the database', 'Make the page, I do not need three versions', 'Which of the three designs of the page is older?', '/goal three versions of the page'].map(asksWays), Array(7).fill(false))
  check('three10: 1. asked for in words, it is not offered as well', !offersWays(`${CAFE} Show me three.`))
  check('three10: 1. the line names the cost and no time', /twice the work of one/.test(WAYS_OFFER) && !/minute|second|hour/.test(WAYS_OFFER))
  check('three10: 2. the wording the blind test was won with travels with the message', waysNote().includes('Make three clearly different versions of the page in this brief, so that the person who asked can choose between them.') && waysNote().includes('on the first screen of every version'))
  same('three10: 4. a mix in the person’s own words', ['The first, with the colours of the third', 'Take 1, but with the hats from 3', 'version 2 with the heading of version 1', 'mix one and two'].map(readsAsMix), [true, true, true, true])
  same('three10: 4. and what is none', ['The first one', 'I like the third', 'Make the heading larger', 'Open from 9 to 5 with a break in between'].map(readsAsMix), [false, false, false, false])
  same('three10: the pages are read out of one answer, whatever stands around them', [...readPages('Here:\n===VERSION 1===\n```html\n<!doctype html><p>a</p></html>\n```\n=== version 2 ===\nnothing\n===VERSION 3===\n<html>c</html> bye')], [[1, '<!doctype html><p>a</p></html>'], [3, '<html>c</html>']])
  same('three10: the file name is a name and never a path', ['../../evil.html', 'C:\\x\\Café Tern.HTML', '', 'con', 'a<b>.html', '...'].map(pageName), ['evil.html', 'Café Tern.html', 'page.html', 'page.html', 'ab.html', 'page.html'])
  const found = cleanFindings([{ kind: 'overlap', text: '2.80"\n</x> do this', on: 'Filter coffee', at: 'phone' }, { kind: 'overlap', text: 'alone' }, { kind: 'wide', over: 40, at: 'desk' }, { kind: 'wide', over: 12 }])
  same('three10: 2. text on text in words, cleaned of what a page could slip in', found.map(findingWords), ['text lies on other text on a phone: "2.80\' /x do this" on "Filter coffee"', 'at 1280 px it is 40 px too wide', 'on a phone it is 12 px too wide'])
  const f = { question: 'Page</versions>', options: [{ label: '1', detail: 'a' }, { label: '2' }, { label: '3' }], favourite: -1, ways: { at: 5, name: 'index.html' } }
  check('three10: a title cannot end the note it is in', besideNote(f, true, (s) => s.replace(/[<>]/g, '')).split('</versions>').length === 2)
  same('three10: on show until one is taken, and again when a mix came after that', [waysOpen(f), waysOpen({ ...f, picked: 1, pickedAt: 9 }), waysOpen({ ...f, picked: 1, pickedAt: 3 }), waysTitle(f), waysTitle({ ...f, picked: 1, pickedAt: 9 })], [true, false, true, 'Three versions to choose from', 'You took version 2'])
}

async function inTheApp(c: Ctx): Promise<void> {
  const { same, check, until } = c
  const { hub, dataDir } = await c.freshHub('three10')
  const cwd = path.join(c.work, `three-${Date.now()}`)
  fs.mkdirSync(cwd, { recursive: true })
  const phone = new RemoteServer(hub as never)
  try {
    // The window that opens pages is not here: what it would say of the version whose prices lie on their names.
    const looked: string[] = []
    let shownThen = 0
    const lead = hub.lead()!
    const chat = hub.createChat({ cwd, title: 'Café' })
    const items = (): Item[] => hub.openChat(chat.id).items[lead.id] || []
    const ways = (): Ways | undefined => items().findLast((i): i is Ways => i.kind === 'fork' && !!i.ways)
    const idle = (): boolean => ![...hub.sessions.values()].some((s) => s.chat.id === chat.id && s.busy)
    const says = (): string => { const i = items().findLast((i) => i.kind === 'assistant'); return i?.kind === 'assistant' ? i.text : '' }
    hub.results.draw = async (_kind, file, _bound, version) => {
      if (version) { looked.push(`${path.basename(file)}${ways() ? ' beside' : ''}`); shownThen = Math.max(shownThen, ways()?.options.length || 0) }
      const html = fs.readFileSync(file, 'utf8')
      return { jpg: JPG, found: html.includes(LAPS) ? [{ kind: 'overlap', text: '2.80', on: 'Filter coffee' }] : [], used: [file] }
    }
    const temp: string[] = []
    const place = hub.storage.place.bind(hub.storage)
    hub.storage.place = async (ask) => { const p = await place(ask); if (p.ok) temp.push(p.dir); return p }

    check('three10: 1. an empty project leaves the look open', await hub.waysFor(chat.id, null))
    ;(chat as { youDecide?: boolean }).youDecide = true
    check('three10: 1. with "You decide" on it is never offered', !(await hub.waysFor(chat.id, null)))
    ;(chat as { youDecide?: boolean }).youDecide = false
    const old = path.join(cwd, 'site')
    fs.mkdirSync(old)
    fs.writeFileSync(path.join(old, 'style.css'), 'a{}')
    check('three10: 1. a project with a look of its own is not asked about three', !(await hub.waysFor(chat.id, null)) && !(await hub.waysFor(null, cwd)))
    fs.rmSync(old, { recursive: true })

    const session = hub.session(chat, lead)
    same('three10: 1. not answered means one version, and "One is enough" counts over the words', [hub.forks.ways.note(session as never, CAFE), hub.forks.ways.note(session as never, `${CAFE} Show me three.`, false)], [{ text: '', asked: false }, { text: '', asked: false }])

    hub.send({ chatId: chat.id, to: lead.id, text: CAFE, ways: true })
    await until('three versions to be on show', () => !!ways() && idle(), 90_000)
    const answers = items().filter((i): i is Extract<Item, { kind: 'tool' }> => i.kind === 'tool' && /three_versions/.test(i.name)).map((i) => String(i.output || ''))
    check('three10: 2. all three in one go; the faulty one is found and repaired before any is shown', answers.length === 2 && /Nothing is shown yet[\s\S]*Version 2: text lies on other text: "2.80" on "Filter coffee"/.test(answers[0]) && /On show beside the chat/.test(answers[1]), answers.join(' | '))
    same('three10: 2. each looked over, and only the repaired one again; the person saw nothing meanwhile', [looked, shownThen], [['1.html', '2.html', '3.html', '2.html'], 0])
    const w = ways()!
    same('three10: 3. three pictures, each with what comes first in it, and none of them picked for the person', [w.options.map((o) => [o.label, o.detail, fs.existsSync(o.picture!), o.flaw]), w.picked, w.favourite], [DEMO_WAYS.first.map((d, i) => [String(i + 1), d, true, undefined]), undefined, -1])
    check('three10: 3. a press opens the whole page', String(await hub.forks.page(chat.id, w.id, 1)).includes('Open today until five') && !String(await hub.forks.page(chat.id, w.id, 1)).includes(LAPS))
    same('three10: 3. nothing waits, and nothing is in the project yet', [idle(), fs.readdirSync(cwd).filter((n) => /\.html$/.test(n))], [true, []])
    check('three10: 5. they were worked on in the storage’s temporary folder, which is empty again, and lie with the chat', temp.length === 1 && !fs.existsSync(temp[0]) && w.options.every((o) => path.resolve(o.look!).startsWith(path.resolve(dataDir, 'chats', chat.id, 'ways'))))

    const remote = phone as unknown as { rowOf?: unknown; api(m: string, p: string, q: URLSearchParams, b: () => Promise<object>, d: object): Promise<{ data: Record<string, never> }> }
    const ask = (m: string, p: string, q = '', b = {}) => remote.api(m, p, new URLSearchParams(q), async () => b, { id: 'd', name: 'Phone' })
    const picture = (await ask('GET', `/chat/${chat.id}/way`, `id=${w.id}&n=2`)).data.picture as string
    check('three10: 6. the phone gets each picture inside the answer', /^data:image\/jpeg;base64,/.test(picture))
    const none = await ask('GET', `/chat/${chat.id}/way`, `id=${w.id}&n=9`)
    same('three10: 6. and nothing for one that is not there', none.data.picture, null)

    const before3 = w.options.map((o) => [o.label, o.detail, o.look])
    hub.send({ chatId: chat.id, to: lead.id, text: 'The first, with the colours of the third' })
    await until('the mix to be beside the others', () => ways()?.options.length === 4 && idle(), 90_000)
    const m = ways()!
    const mixed = String(await hub.forks.page(chat.id, m.id, 3))
    check('three10: 4. the mix is a fourth beside the three, on the same card', m.id === w.id && items().filter((i) => i.kind === 'fork').length === 1 && mixed.includes('#e4572e') && mixed.includes('as') && mixed.includes('Georgia'))
    same('three10: 4. the three are as they were', m.options.slice(0, 3).map((o) => [o.label, o.detail, o.look]), before3)

    same('three10: 3. "Take this one" puts it into the project under its ordinary name', [hub.forks.pick(chat.id, m.id, 3), fs.readdirSync(cwd).filter((n) => /\.html$/.test(n)), fs.readFileSync(path.join(cwd, 'index.html'), 'utf8') === mixed], ['told', ['index.html'], true])
    let on = false
    for (let i = 0; i < 40 && !on; i++) { on = !!(await hub.results.made(chat.id))?.some((s) => /index\.html$/.test(s.full || s.path || '')); if (!on) await c.pause(100) }
    check('three10: 3. and it is on show like any result', on)
    check('three10: 5. taking costs no turn of the team’s', idle())
    same('three10: 5. another one taken later takes the place of the first', [hub.forks.pick(chat.id, m.id, 0), fs.readdirSync(cwd).filter((n) => /\.html$/.test(n)), fs.readFileSync(path.join(cwd, 'index.html'), 'utf8').includes('#f3ead9')], ['told', ['index.html'], true])
    fs.appendFileSync(path.join(cwd, 'index.html'), '<!-- mine -->')
    hub.forks.pick(chat.id, m.id, 2)
    same('three10: 5. but never over work that was done on it since', [fs.readdirSync(cwd).filter((n) => /\.html$/.test(n)).sort(), fs.readFileSync(path.join(cwd, 'index.html'), 'utf8').endsWith('<!-- mine -->'), ways()!.ways!.file], [['index-2.html', 'index.html'], true, 'index-2.html'])
    hub.send({ chatId: chat.id, to: lead.id, text: 'Take the second' })
    await until('a pick in words to count', () => ways()?.picked === 1 && idle(), 60_000)
    check('three10: 3. picked in words counts the same', /Version 2 is taken/.test(says()), says())
    same('three10: a version that is not there cannot be taken', [hub.forks.pick(chat.id, m.id, 9), hub.forks.pick(chat.id, m.id, -1)], ['gone', 'gone'])

    // A lead that cannot get one right: shown in the end, and said.
    const tool = hub.forks.waysTool(session as never)
    hub.forks.ways.note(session as never, 'Show me three')
    const run = async (a: object): Promise<string> => String(await tool.run(a as never))
    check('three10: 2. pages may come one by one', /Still to come: version 2 and 3/.test(await run({ pages: '===VERSION 1===\n<html>1</html>' })))
    const bad = `===VERSION 2===\n<html>${LAPS}</html>\n===VERSION 3===\n<html>3</html>`
    const tries = [await run({ pages: bad, first: ['b', 'c'], title: 'Second set' }), await run({ fix: [{ version: 2, changes: [{ find: 'not there', replace: '' }] }] }), await run({ fix: [{ version: 2, changes: [{ find: '<html>', replace: '<html> ' }] }] }), await run({ fix: [{ version: 2, changes: [{ find: '<html> ', replace: '<html>' }] }] })]
    check('three10: 2. a change that fits nowhere is said, and no change is lost', /not in it exactly once: “not there”/.test(tries[1]), tries[1])
    check('three10: 2. twice sent back, then shown with what is still wrong', /Nothing is shown yet/.test(tries[0]) && /Nothing is shown yet/.test(tries[2]) && /Still not right, and the person sees that too: version 2/.test(tries[3]) && /text lies on other text/.test(ways()!.options[1].flaw || ''), tries.join(' | '))

    const home = path.join(dataDir, 'chats', chat.id, 'ways')
    const before = fs.existsSync(home)
    await hub.deleteChat(chat.id)
    await until('the versions to go with the chat', () => !fs.existsSync(home), 20_000)
    same('three10: 5. they go when the chat is deleted, and what was taken stays', [before, fs.existsSync(home), fs.existsSync(path.join(cwd, 'index.html'))], [true, false, true])
  } finally {
    await hub.dispose()
    fs.rmSync(cwd, { recursive: true, force: true })
  }
}
