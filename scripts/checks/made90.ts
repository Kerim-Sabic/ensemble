// What an answer made: which version belongs to which stretch of work, the card under the answer, and the small
// pictures kept of each version. No window here: the side that draws is handed in.
import { toolText } from '../../src/main/providers/types'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Checks } from './index'
import type { HubEvent, Item } from '../../src/shared/types'
import type { Shown, ShownVersion } from '../../src/shared/preview'
import { Results } from '../../src/main/preview/results'
import { ShownStore } from '../../src/main/preview/shown'
import { CARDS, madeIn, madeLine, pictureOf } from '../../src/renderer/src/components/result/cards'

const made90: Checks = async (c) => {
  const { check } = c
  const same = (name: string, got: unknown, want: unknown): void => check(name, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} instead of ${JSON.stringify(want)}`)
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'made90-'))
  const work = path.join(base, 'work')
  fs.mkdirSync(work)

  try {
    // ───────────── one stretch of work is one version ─────────────
    const store = new ShownStore(() => path.join(base, 'kept'))
    const full = path.join(work, 'page.html')
    const found = (at: number, by = 'Ada'): number => store.put('c', { kind: 'page', title: 'Page', full, by, from: 'found', at }).version
    const shown = (at: number, note = '', by = 'Ada'): number => store.put('c', { kind: 'page', title: 'Page', full, by, note, from: 'shown', at }).version
    const id = store.put('c', { kind: 'page', title: 'Page', full, by: 'Ada', from: 'found', at: 1_000 }).id
    same('made90: twelve files written in one go are one version', [2_000, 3_000, 4_000].map((t) => found(t)), [1, 1, 1])
    same('made90: showing what was just made is still that version', shown(5_000, 'A first look'), 1)
    same('made90: the next change after it was shown is a new one, and the rest of that stretch belongs to it', [found(6_000), found(7_000)], [2, 2])
    store.settle('c', 'Bo')
    same('made90: another agent finishing changes nothing', found(8_000), 2)
    store.settle('c', 'Ada')
    same('made90: after the agent stopped, what it does next is new', found(9_000), 3)
    same('made90: another agent taking over is a new version too', found(10_000, 'Bo'), 4)
    store.settle('c')
    store.bump('c', id, 11_000, 'Bo')
    same('made90: after the person said something, a change of its styles alone is a new version', store.list('c')[0].version, 5)
    store.bump('c', id, 12_000, 'Bo')
    store.bump('c', id, 12_000, 'Bo')
    same('made90: and more of them are the same one', store.list('c')[0].version, 5)
    same('made90: told again of an old write, nothing is new', [found(12_000, 'Bo'), found(3_000)], [5, 5])
    same('made90: the lead showing what a teammate just made is that same version, and it stays the teammate\'s', [shown(13_000), store.list('c')[0].by], [5, 'Bo'])
    same('made90: said again by an agent, it is a new one', shown(14_000, 'Bigger prices'), 6)
    same('made90: each version keeps when it was, who made it and what was said about it',
      store.list('c')[0].versions!.map((v) => [v.v, v.at, v.by, v.note || '']),
      [[1, 5_000, 'Ada', 'A first look'], [2, 8_000, 'Ada', ''], [3, 9_000, 'Ada', ''], [4, 10_000, 'Bo', ''], [5, 13_000, 'Bo', ''], [6, 14_000, 'Ada', 'Bigger prices']])
    for (let i = 0; i < 20; i++) shown(20_000 + i * 1_000)
    same('made90: the last twelve are kept', [store.list('c')[0].versions!.length, store.list('c')[0].version, store.list('c')[0].versions!.at(-1)!.v], [12, 26, 26])
    const moved = store.put('c', { kind: 'page', title: 'Page', full: path.join(work, 'in.html'), by: 'Ada', from: 'shown', at: 41_000, was: store.list('c')[0] })
    same('made90: a page of a merged work copy brings its versions along', [moved.version, moved.versions!.length], [26, 12])
    check('made90: a picture belongs to its version', store.drawn('c', id, 26, 'a.jpg', 50_000) && store.list('c').find((s) => s.id === id)!.versions!.at(-1)!.look === 'a.jpg' && !store.drawn('c', id, 1, 'b.jpg', 1))
    store.drawn('c', id, 26, '', 51_000)
    check('made90: a page that shows nothing for once does not take the picture away', store.list('c').find((s) => s.id === id)!.versions!.at(-1)!.look === 'a.jpg')
    store.flush()
    same('made90: all of it is there after a restart', new ShownStore(() => path.join(base, 'kept')).list('c').find((s) => s.id === id)!.versions!.length, 12)

    // ───────────── the card under an answer ─────────────
    const thing = (over: Partial<Shown>, versions?: ShownVersion[]): Shown => ({ id: over.title || 'x', chatId: 'c', kind: 'page', title: 'x', at: 100, from: 'shown', version: versions?.at(-1)?.v || 1, ...over, ...(versions ? { versions } : {}) })
    const page = thing({ title: 'Page' }, [{ v: 1, at: 100_000, by: 'Ada', note: 'First' }, { v: 2, at: 200_000, by: 'Bo' }, { v: 3, at: 300_000, by: 'Ada' }])
    const one = madeIn([page], 50_000, 250_000)
    same('made90: an answer shows the version it left, and says that it is not the newest', [one[0].at.v, one[0].newest, madeLine(one[0])], [2, false, 'Changed since · Bo'])
    same('made90: an answer before it was made shows nothing', madeIn([page], 1, 90_000), [])
    same('made90: in a teammate\'s own chat only what that teammate made', madeIn([page], 50_000, 250_000, 'Ada').map((m) => m.at.v), [1])
    same('made90: a file written as the answer ended still belongs to it', madeIn([page], 299_000, 299_500).map((m) => m.at.v), [3])
    same('made90: while the work goes on, whatever there is by now', madeIn([page], 150_000, Number.MAX_SAFE_INTEGER).map((m) => [m.at.v, m.newest]), [[3, true]])
    const mix = [thing({ title: 'photo', kind: 'picture', from: 'found' }), thing({ title: 'plan', kind: 'document', from: 'found' }), thing({ title: 'chart', kind: 'picture' }), thing({ title: 'found page', from: 'found', at: 120 }), thing({ title: 'shown page', at: 90 })]
    same('made90: what an agent put there comes first, then pages; generated pictures have a row of their own already', madeIn(mix, 0, 200).map((m) => m.shown.title), ['shown page', 'chart', 'found page'])
    same('made90: a paper on its own is what was made', madeIn([mix[1]], 0, 200).map((m) => m.shown.title), ['plan'])
    const looks = { ...page, title: 'Prices', path: 'site/a.html', versions: [{ v: 1, at: 100, look: 'one.png' }, { v: 2, at: 200 }, { v: 3, at: 300, look: 'three.png' }] } as typeof page
    same('made90: how a thing put on show looked: that version, or the next one with a picture', [{ ts: 90, input: { path: 'site\\a.html' } }, { ts: 150, input: { title: 'Prices' } }, { ts: 90, input: { title: 'Other' } }].map((it) => pictureOf([looks], it)), ['one.png', 'three.png', undefined])
    same('made90: the words', [madeLine(madeIn([thing({ by: 'Ada' })], 0, 200)[0]), madeLine(madeIn([thing({})], 0, 200)[0]), madeLine(madeIn([page], 50_000, 150_000)[0]), CARDS], ['Ada', '', 'Changed since · Ada', 3])

    // ───────────── pictures, one after another, once it is still ─────────────
    const events: HubEvent[] = []
    const rows: Item[] = []
    const r = new Results({ dataDir: path.join(base, 'data'), emit: (e) => events.push(e), folders: (chat) => (chat === 'gone' ? null : [work]), rows: () => rows, name: () => 'Ada' })
    const asked: string[] = []
    let busy = 1
    let at = 0
    let most = 0
    r.draw = async (kind, file) => {
      most = Math.max(most, ++at)
      await c.pause(20)
      at--
      asked.push(`${kind} ${path.basename(file)}`)
      if (file.endsWith('slow.html') && busy-- > 0) throw new Error('not ready')
      return file.endsWith('blank.html') ? null : { jpg: Buffer.from(`jpg of ${fs.readFileSync(file, 'utf8').length}`) }
    }
    const put = (f: string, s: string): void => fs.writeFileSync(path.join(work, f), s)
    put('look.html', '<title>Look</title><p>1</p>')
    put('blank.html', '<title>Blank</title>')
    const say = async (p: string): Promise<string> => toolText(await r.show('c1', 'Ada', { title: p, path: p }))
    await Promise.all([say('look.html'), say('blank.html')])
    const lookOf = async (p: string): Promise<ShownVersion[]> => (await r.state('c1')).shown.find((s) => s.path === p)?.versions || []
    for (let i = 0; i < 60 && !(await lookOf('look.html')).at(-1)?.look; i++) await c.pause(100)
    const first = (await lookOf('look.html')).at(-1)!
    check('made90: a page gets its picture once it has been still for a moment', !!first.look && fs.readFileSync(first.look, 'utf8') === 'jpg of 27', JSON.stringify(first))
    check('made90: a page that shows nothing has none, and is not drawn over and over', !(await lookOf('blank.html')).at(-1)?.look && asked.filter((a) => a.includes('blank')).length === 1)
    const heard = (): boolean => events.some((e) => e.type === 'result' && e.result.shown.some((s) => s.versions?.some((v) => v.look)))
    for (let i = 0; i < 40 && !heard(); i++) await c.pause(50)
    check('made90: the window hears of the picture', heard())
    put('look.html', '<title>Look</title><p>12</p>')
    await say('look.html')
    for (let i = 0; i < 60 && !(await lookOf('look.html')).at(-1)?.look; i++) await c.pause(100)
    const two = await lookOf('look.html')
    check('made90: the version before keeps its own', two.length === 2 && two[0].look === first.look && two[1].look !== first.look && fs.existsSync(first.look!), JSON.stringify(two))
    fs.writeFileSync(path.join(path.dirname(first.look!), 'look-0a-1-zz.jpg'), 'x')
    r.store.drop('c1', new Set([(await r.state('c1')).shown.find((s) => s.path === 'look.html')!.id]))
    put('slow.html', '<title>Slow</title><p>x</p>')
    await say('slow.html')
    for (let i = 0; i < 300 && !(await lookOf('slow.html')).at(-1)?.look; i++) await c.pause(100)
    check('made90: a page that was not ready in time is tried once more', !!(await lookOf('slow.html')).at(-1)?.look && asked.filter((a) => a.includes('slow')).length === 2, asked.join())
    for (let i = 0; i < 30 && fs.readdirSync(path.dirname(first.look!)).filter((f) => f.startsWith('look-')).length > 1; i++) await c.pause(50)
    check('made90: pictures nothing refers to any more are removed', !fs.existsSync(first.look!) && fs.readdirSync(path.dirname(first.look!)).filter((f) => f.startsWith('look-')).length === 1, fs.readdirSync(path.dirname(first.look!)).join())
    check('made90: one is drawn at a time', most === 1, String(most))
    await r.dispose()

    // ───────────── nothing that was made gets lost (t289) ─────────────
    const shop = path.join(base, 'shop')
    const page1 = path.join(shop, 'dist', 'index.html')
    const wrote = (n: number): void => { fs.mkdirSync(path.dirname(page1), { recursive: true }); fs.writeFileSync(page1, `<title>Shop</title><h1>${n}</h1>`) }
    fs.mkdirSync(shop)
    wrote(1)
    const old: Item[] = [{ id: 't', kind: 'tool', ts: Date.now() - 1e6, name: 'Write', input: { file_path: page1 }, status: 'done' } as Item]
    const open = (data: string): Results => new Results({ dataDir: path.join(base, data), emit: () => {}, folders: () => [shop], rows: () => old, name: () => 'Ada' })
    const seen = async (x: Results): Promise<[string, number, number | undefined][]> => (await x.state('c')).shown.map((s) => [s.title, s.version, s.versions?.length])
    const kept = (data: string): string => path.join(base, data, 'chats', 'c', 'result', 'shown.json')
    const one1 = [['Shop', 1, 1]]
    const f1 = open('f1')
    f1.lookSince('c', 0)
    same('made90: a chat from 8.7 the start page asked about first still has its results', await seen(f1), one1)
    await f1.dispose()
    const f2 = open('f2')
    f2.draw = async () => null
    f2.tell('c')
    await c.pause(1_500)
    f2.store.list('c')
    same('made90: and one whose picture was wanted first', await seen(f2), one1)
    await f2.dispose()
    const f3 = open('f3')
    fs.renameSync(shop, `${shop}-off`)
    await f3.state('c')
    f3.store.flush()
    fs.renameSync(`${shop}-off`, shop)
    same('made90: and one that was opened while its folder was away', await seen(f3), one1)
    await f3.dispose()

    const four = async (x: Results): Promise<void> => { for (let i = 0; i < 3; i++) await x.show('c', 'Ada', { path: 'dist/index.html' }) }
    const g = open('g')
    await g.state('c')
    await four(g)
    const all4 = await seen(g)
    fs.rmSync(path.dirname(page1), { recursive: true })
    const none = await seen(g)
    wrote(2)
    same('made90: a build that empties its folder hides the page for that moment, and it comes back with every version', [all4[0].slice(1), none, await seen(g)], [[3, 3], [], all4])
    fs.renameSync(shop, `${shop}-off`)
    await g.state('c')
    await g.dispose()
    const g2 = open('g')
    same('made90: a project folder that is away shows nothing', await seen(g2), [])
    await g2.dispose()
    fs.renameSync(`${shop}-off`, shop)
    const g3 = open('g')
    same('made90: and has all of it when it is back, after a restart too', await seen(g3), all4)
    const s0 = g3.store.list('c')[0]
    const t0 = Date.now()
    same('made90: a file that stays away goes from the list after a day, not before, and not while its whole folder is away', [
      g3.store.seen('c', s0, false, true, t0), g3.store.seen('c', s0, false, true, t0 + 86_000_000), g3.store.seen('c', s0, false, false, t0 + 9e8), g3.store.seen('c', s0, false, true, t0 + 86_500_000),
    ], [false, false, false, true])
    await g3.dispose()

    fs.writeFileSync(kept('g'), fs.readFileSync(kept('g'), 'utf8').slice(0, 60))
    const h = open('g')
    same('made90: a list cut short on disk is filled from the transcript again', await seen(h), one1)
    await h.dispose()

    const w = open('w')
    await w.state('c')
    await c.pause(600)
    fs.mkdirSync(`${kept('w')}.tmp`) // no write gets through
    await four(w)
    await c.pause(700)
    const onDisk = (): number => { try { return (JSON.parse(fs.readFileSync(kept('w'), 'utf8')) as { shown: Shown[] }).shown[0].version } catch { return 0 } }
    const during = onDisk()
    fs.rmdirSync(`${kept('w')}.tmp`)
    for (let i = 0; i < 80 && onDisk() !== 3; i++) await c.pause(100)
    same('made90: a write the disk refused is made up for, without another change', [during, onDisk()], [1, 3])
    await w.dispose()
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}
export default made90
