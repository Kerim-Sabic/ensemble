// One search for everything (10.0, G22): how what is typed is read, what is found and what is not, that the app's own
// thread has nothing to do with it, and that it goes away again. All of it made up.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ChatIndex } from '../../src/cortex/chats'
import { FindDesk, findWorkerFile, type DeskHost } from '../../src/main/find'
import { docAt } from '../../src/shared/docs'
import { groups, opensAt, readQuery, together, type FindHit } from '../../src/shared/find'
import { COMMAND_WORDS } from '../../src/renderer/src/components/find/words'
import { settingOf } from '../../src/renderer/src/components/settings/list'
import { findSettings } from '../../src/renderer/src/components/settings/find'
import { docsWorkerFile, FolderDocs } from '../../src/main/docs/folder'
import { build, joined } from '../find10/searches'
import { makeWorld, NOW } from '../find10/world'
import { pdfOf } from './folderask10'
import type { Checks } from './index'

type Ctx = Parameters<Checks>[0]
const temp = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'ens-find10-'))
const own = COMMAND_WORDS.map((c) => ({ key: `cmd:${c.id}`, kind: 'cmd' as const, title: c.label, words: c.words }))

export async function findReads({ check, same }: Ctx): Promise<void> {
  const read = (q: string): string => readQuery(q, NOW).asks.map((a) => (a.when ? `when ${new Date(a.when.from).toLocaleDateString('sv')}` : a.sort ? `kind ${a.w}` : a.w)).join(' | ')
  const from = (q: string): string => read(q).split(' | ').find((x) => x.startsWith('when')) || read(q)
  same('find10: days in words are days', ['yesterday', 'gestern', 'from October', 'vom Oktober', 'vor drei Tagen'].map(from), ['when 2026-12-14', 'when 2026-12-14', 'when 2026-10-01', 'when 2026-10-01', 'when 2026-12-12'])
  check('find10: small words ask for nothing beside others', !/\b(the|from|for|der|von)\b/.test(read('the flyer for the choir')) && !/\bder\b/.test(read('der flyer von gestern')), read('the flyer for the choir'))
  check('find10: a kind of thing is known in both languages', ['table', 'tabelle', 'flyer', 'pdf'].every((w) => read(w).startsWith('kind')), ['table', 'tabelle', 'flyer', 'pdf'].map(read).join(', '))
  check('find10: nothing typed asks for nothing, and signs do no harm', ['', '   ', '"*', '--', ')(', 'NEAR/3'].every((q) => Array.isArray(readQuery(q, NOW).asks)))
  same('find10: no command stands there twice', new Set(COMMAND_WORDS.map((c) => c.id)).size, COMMAND_WORDS.length)
  const hit = (key: string, kind: FindHit['kind'], score: number): FindHit => ({ key, kind, title: key, marks: [[0, 1]], score })
  const parts = groups([...Array(9)].map((_, i) => hit(`c${i}`, i % 2 ? 'set' : 'chat', 1 - i / 100)))
  same('find10: the best come first whatever they are, the rest under calm names', parts.map((g) => `${g.name} ${g.hits.length}`), ['Best matches 6', 'Chats 2', 'Settings and commands 1'])
}

export async function findFinds({ check, same, pause }: Ctx): Promise<void> {
  const tmp = temp(), w = makeWorld(path.join(tmp, 'world'), { messages: 1200, things: 200, chats: 60 })
  fs.mkdirSync(path.join(w.dir, 'cortex'), { recursive: true })
  const chat = w.chats[0], file = findWorkerFile()
  // A chat from before there was a list of what was made: only its rows know of the picture.
  const old = path.join(w.dir, 'chats', 'old1'), pic = path.join(tmp, 'lighthouse-poster.png')
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(pic, 'x')
  fs.writeFileSync(path.join(old, 'lead.json'), JSON.stringify([{ id: 'o1', kind: 'user', ts: NOW - 300 * 86_400_000, text: 'Draw it for the wall.' }, { id: 'o2', kind: 'tool', name: 'Write', input: { file_path: pic }, output: 'ok', status: 'done', ts: NOW - 300 * 86_400_000 + 1000 }]))
  const index = new ChatIndex(path.join(w.dir, 'cortex'))
  await index.syncFiles(path.join(w.dir, 'chats'))
  let chats = w.chats.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd, at: c.updatedAt, snippet: c.snippet }))
  chats.push({ id: 'old1', title: 'Drawing', cwd: tmp, at: NOW - 300 * 86_400_000, snippet: '' })
  let papers: string | null = w.papers, calls = 0
  const read: string[] = []
  const host = (over: Partial<DeskHost> = {}): DeskHost => ({
    dataDir: w.dir, worker: true, chats: () => { calls++; return chats }, names: async (root) => (root === w.project ? w.files : []), fresh: async () => { await index.syncFiles(path.join(w.dir, 'chats')) },
    notes: () => w.notes, papers: () => papers, read: (root) => void read.push(root), ...over,
  })
  const desk = new FindDesk(host())
  const all = async (q: string, d = desk): Promise<FindHit[]> => together((await d.ask(q))?.hits || [], findSettings(q).slice(0, 5).map((s) => ({ key: `set:${s.setting.label}`, title: s.setting.label, all: s.all })))
  const keys = async (q: string, d = desk): Promise<string[]> => (await all(q, d)).map((h) => h.key)
  try {
    check('find10: the thread is part of the build', file)
    check('find10: nothing is there before the first look', !desk.find.awake && calls === 0)
    let last = performance.now(), worst = 0
    const beat = setInterval(() => { const t = performance.now(); worst = Math.max(worst, t - last - 4); last = t }, 4)
    await desk.open(own, chat.id)
    let n = 0
    // By the day it is now "last week" means another week: those are left to the proof, which has a day of its own.
    const steady = build.filter((s) => !/yesterday|week|woche|today|heute|gestern/i.test(s.q))
    const missed: string[] = []
    for (const s of steady) { const at = (await keys(s.q)).indexOf(w.answers.get(s.want) ?? s.want); if (at >= 0 && at < 3) n++; else missed.push(`${s.q} (${at})`) }
    clearInterval(beat)
    check(`find10: the searches it was built with find the right thing among the first three (${n} of ${steady.length})`, n >= steady.length * 0.9, missed.join(' · '))
    check(`find10: the app's own thread never stands still for 50 ms (${Math.round(worst)} ms)`, !file || worst < 50)
    same('find10: the folder of the chat on screen is read for its documents, once', [...new Set(read)].length === read.length && read.length, 1)

    const flyer = await all('blue flyer harvest market')
    check('find10: a slip of the finger still finds it', (await keys('harvst markt flier')).slice(0, 3).includes(flyer[0].key) || (await keys('harvst market flyer')).slice(0, 3).includes(flyer[0].key), (await keys('harvst market flyer')).slice(0, 3).join())
    check('find10: the words found are marked where they stand', flyer[0].marks.some(([a, b]) => /flyer/i.test(flyer[0].title.slice(a, b))), JSON.stringify(flyer[0]))
    const doc = (await all('lease heating costs')).find((h) => h.kind === 'doc')
    check('find10: a document leads to its page in its folder', !!doc?.path && docAt(doc.path)?.exact && !!doc.chatId && !!doc.root, JSON.stringify(doc))
    const word = (await all('zahnarzt termin')).find((h) => h.kind === 'said')
    check('find10: a message leads to its row', !!word?.chatId && !!word.accountId && !!word.itemId && word.user === true, JSON.stringify(word))
    const set = (await all('dark mode')).find((h) => h.kind === 'set')
    check('find10: a setting leads to its row', !!set && !!settingOf(set.title), JSON.stringify(set))
    same('find10: signs and nonsense find nothing and break nothing', [await keys('"* ( ) -'), await keys('qqqzzzxx'), await keys('   ')].map((x) => x.length), [0, 0, 0])
    check('find10: words that mean something to the index mean nothing here', Array.isArray(await keys('"* OR ( NEAR/3 AND NOT flyer')))
    same('find10: a very long text is no trouble', Array.isArray(await keys('flyer '.repeat(2000))), true)

    const lit = (await all('lighthouse poster')).find((h) => h.kind === 'made')
    check('find10: what was made before things were listed is found too, and what was read is kept', lit?.path === pic && !lit.shownId && fs.existsSync(path.join(w.dir, 'cortex', 'made-before.json')), JSON.stringify(lit))

    // Fast typing: only the newest letter is answered, and it is.
    const fast = await Promise.all(['b', 'bl', 'blu', 'blue', 'blue f', 'blue flyer'].map((q) => desk.ask(q)))
    check('find10: letters that come faster than answers do not pile up', fast.at(-1)!.hits.length > 0 && fast.filter((x) => x === null).length >= 3, fast.map((x) => x?.hits.length ?? 'none').join())

    // What is gone is not found.
    const thing = flyer.find((h) => h.kind === 'made')!
    fs.rmSync(thing.path!)
    await desk.open(own, chat.id)
    check('find10: a thing whose file was deleted is not offered', !(await keys('blue flyer harvest market')).includes(thing.key))
    chats = chats.filter((c) => c.id !== word!.chatId)
    index.drop(word!.chatId!)
    await desk.open(own, chat.id)
    check('find10: nothing of a deleted chat is found', !(await all('zahnarzt termin')).some((h) => h.chatId === word!.chatId))
    papers = null
    await desk.open(own, chat.id)
    check('find10: with "Know my projects" off no document is found', !(await all('lease heating costs')).some((h) => h.kind === 'doc'))

    // Written a moment ago.
    const said = path.join(w.dir, 'chats', chat.id, 'lead.json'), rows = JSON.parse(fs.readFileSync(said, 'utf8')) as unknown[]
    fs.writeFileSync(said, JSON.stringify([...rows, { id: 'new1', kind: 'user', ts: Date.now(), text: 'The marmalade label needs a rounder corner.' }]))
    await desk.open(own, chat.id)
    same('find10: what was said a moment ago is found', (await all('marmalade label'))[0]?.itemId, 'new1')

    // A slow disk or a big project: the first letters find what is there, the rest joins.
    const slow = new FindDesk(host({ names: async (root) => { await pause(900); return root === w.project ? ['src/zebra-crossing.ts'] : [] } }))
    const t = performance.now()
    await slow.open(own, chat.id)
    check(`find10: names that take long are not waited for (${Math.round(performance.now() - t)} ms)`, performance.now() - t < 850)
    const before = await slow.ask('zebra-crossing.ts')
    check('find10: and it says that it is still reading', before?.reading === true && !before.hits.some((h) => h.kind === 'file'))
    await pause(1500)
    const after = await slow.ask('zebra-crossing.ts')
    check('find10: then they are there', after?.hits[0]?.key === 'file:src/zebra-crossing.ts' && !after.reading, JSON.stringify(after?.hits[0]))
    slow.close()

    // It rests, and wakes by itself for a box that was left open.
    desk.close()
    check('find10: put away, nothing of it is left in memory', !desk.find.awake)
    check('find10: a box left open is answered all the same', (await keys('pricing page')).length > 0 && desk.find.awake)
    const made = path.join(w.dir, 'cortex', 'made-before.json')
    fs.writeFileSync(made, '{}')
    desk.forget()
    check('find10: words taken out of the chats leave its own file too', !fs.existsSync(made) && !desk.find.awake)

    // Without its thread it does the same here.
    const near = new FindDesk(host({ worker: false }))
    await near.open(own, chat.id)
    check('find10: it finds the same without a thread', (await keys('pricing page', near))[0] === (await keys('pricing page'))[0])
    near.close()
  } finally {
    desk.close()
    index.close()
    await pause(400)
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

/** Words made of words, a list that is made again while somebody types, and what Enter opens. */
export async function findOpens({ check, same }: Ctx): Promise<void> {
  const tmp = temp(), w = makeWorld(path.join(tmp, 'world'), { messages: 1500, things: 250, chats: 120 }, true)
  fs.mkdirSync(path.join(w.dir, 'cortex'), { recursive: true })
  const index = new ChatIndex(path.join(w.dir, 'cortex'))
  await index.syncFiles(path.join(w.dir, 'chats'))
  index.close()
  const chats = w.chats.map((c) => ({ id: c.id, title: c.title, cwd: c.cwd, at: c.updatedAt, snippet: c.snippet }))
  const lease = path.join(tmp, 'world', 'work', 'papers'), put = (at: string, b: string | Buffer): void => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, b) }
  for (const [name, pages] of w.sheets) put(path.join(lease, name), pdfOf(pages))
  put(path.join(w.project, 'README.md'), '# The shop\n\nHow to start it.\n')
  const desk = new FindDesk({ dataDir: w.dir, worker: true, chats: () => chats, names: async (root) => (root === w.project ? w.files : []), fresh: async () => {}, notes: () => w.notes, papers: () => w.papers, read: () => {} })
  const docs = new FolderDocs({ dataDir: tmp, enabled: () => true, file: docsWorkerFile() ?? undefined })
  const find = async (q: string): Promise<FindHit[]> => (await desk.ask(q))?.hits || []
  try {
    await desk.open(own, chats[0].id)
    const missed: string[] = []
    for (const s of joined) { const at = (await find(s.q)).findIndex((h) => h.key === w.answers.get(s.want)); if (at < 0 || at > 2) missed.push(`${s.q} (${at})`) }
    check(`find10: words made of words find the right thing in both languages (${joined.length - missed.length} of ${joined.length})`, missed.length <= 1, missed.join(' · '))
    // What stands at the end of the list of all words is found as long as the new list is not whole.
    const again = desk.open(own, chats[0].id), during = await Promise.all([find('hundeversicherung'), find('hundeversicherung')])
    await again
    check('find10: letters find things while the lists are made again', during.at(-1)!.some((h) => h.key === w.answers.get('said:dog-insurance')) && (await find('hundeversicherung')).length > 0, during.map((x) => x.length).join())

    const doc = (await find('lease heating costs')).find((h) => h.kind === 'doc')!, at = opensAt(doc, 'lease heating costs')!
    const page = await docs.show(doc.root!, at.href, at.words)
    check('find10: Enter on a document opens its page with the passage marked', page.kind === 'pdf' && page.page === 2 && page.of === 3 && page.marked, JSON.stringify({ at, page }))
    const note = (await find('sourdough')).find((h) => h.kind === 'note')!
    check('find10: a note opens at the line of the words', Number.isInteger(note?.line) && note.line! >= 2 && (note.line! - 2) % 4 === 0, JSON.stringify(note))
    const read = (await find('readme')).find((h) => h.kind === 'file')!, code = (await find('checkout.ts')).find((h) => h.kind === 'file')!
    const words = await docs.show(read.root!, opensAt(read, 'readme')!.href, '')
    check("find10: a project's text file opens beside its chat", !!read.chatId && words.kind === 'text' && /How to start it/.test(words.pieces.map((p) => p.text).join(' ')), JSON.stringify({ read, words }))
    same('find10: code and pages open in their own program', [opensAt(code, ''), opensAt({ ...code, path: 'site/index.html' }, '')], [null, null])
  } finally {
    desk.close()
    docs.close()
    await new Promise((r) => setTimeout(r, 400))
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
