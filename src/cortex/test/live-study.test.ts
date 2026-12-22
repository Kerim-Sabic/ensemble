import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { LIVE_MAX, blindSpots, eventText, opened, newStudy, pageAddress, pageCameBack, person, phaseAt, plain, proposed, checked, running, studyLine, summary, type LiveStudy } from '../../shared/live-study'
import { LiveStudies, type LiveHost, type LiveWho } from '../../main/live-study'
import type { SkillFile } from '../../shared/skills'
import { liveFrame } from '../../renderer/src/components/cortex/liveFrame'

const dirs: string[] = []
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }) })
const ada: LiveWho = { id: 'ada', name: 'Ada', provider: 'claude' }
const bo: LiveWho = { id: 'bo', name: 'Bo', provider: 'chatgpt' }
const gem: LiveWho = { id: 'gem', name: 'Gem', provider: 'gemini' }

function studies(dir?: string) {
  if (!dir) { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-live-test-')); dirs.push(dir) }
  let clock = 1_000_000
  let ahead: 'working' | 'waiting' | null = null
  const host: LiveHost = {
    dataDir: dir, emit: () => {}, skills: () => ({ scan: () => {}, list: () => [], studyRevisions: () => null }) as never, library: () => null,
    makeLibrary: () => false, noted: () => {}, ahead: () => ahead, now: () => (clock += 1000),
  }
  return { dir, live: new LiveStudies(host), wait: (v: typeof ahead) => { ahead = v } }
}
const begin = (live: LiveStudies, chatId = 'c1', who = ada): { id: string; s: LiveStudy; key: string; work: object } => {
  const id = live.start({ chatId, itemId: 'i-' + chatId, topic: 'how to test a checkout', lead: who })
  const key = chatId + ':' + who.id
  const work = {}
  live.turnStart(key, { chatId, who, study: id, itemIds: [], reports: [], recovered: false }, work as never)
  return { id, s: live.get(id)!, key, work }
}
/** Stop, in the order the hub does it: the turn ends as interrupted, then the chat is stopped. */
const halt = async (live: LiveStudies, chatId: string, key: string, work: object): Promise<void> => {
  live.turnEnd(key, { status: 'interrupted' }, { chatId, who: ada, itemIds: [], reports: [], recovered: false }, work)
  live.stopped(chatId)
  await new Promise((r) => setTimeout(r, 5))
}
let n = 0
const use = (live: LiveStudies, key: string, name: string, input: unknown, output: string, isError = false): void => {
  const id = 'x' + ++n
  live.step(key, { type: 'tool-start', id, name, input } as never)
  live.step(key, { type: 'tool-end', id, output, isError } as never)
}
const file = (body: string, sources: string[]): SkillFile => ({ body, meta: { name: 'test-checkout', description: 'Test a checkout.', sources, learned: '2026-01-02', checked: '', origin: 'studied', status: 'proposed' } }) as unknown as SkillFile
const page = 'https://example.org/pay'

test('A page in search results is not a source until somebody opens it, and then it has the name the search gave it', () => {
  const { live } = studies()
  const { s, key } = begin(live)
  use(live, key, 'WebSearch', { query: 'checkout tests' }, `Links: [{"title":"Pay well","url":"${page}"},{"title":"Never opened","url":"https://example.org/other"}]`)
  expect(s.sources).toEqual([])
  expect(phaseAt(s)).toBe('starting')
  use(live, key, 'WebFetch', { url: page + '#top' }, 'Words of the page')
  expect(s.sources.map((x) => [x.url, x.title, !!x.opened])).toEqual([[page, 'Pay well', true]])
  expect(JSON.stringify(s)).not.toContain('Never opened')
  expect(JSON.stringify(s)).not.toContain('Words of the page')
})

test('The same address is one source, with everyone who opened it', () => {
  const { live } = studies()
  const { s, id, key } = begin(live)
  live.turnStart('c1:bo', { chatId: 'c1', who: bo, study: id, itemIds: [], reports: [], recovered: false, angle: 'Study: real failures · how to test a checkout' }, {} as never)
  for (let i = 0; i < 3; i++) use(live, key, 'WebFetch', { url: page }, 'ok')
  use(live, 'c1:bo', 'WebSearch', { query: 'x', opened: page }, 'ok')
  expect(s.sources).toHaveLength(1)
  expect(s.sources[0]).toMatchObject({ by: ['ada', 'bo'], opens: 4 })
  expect(s.events.filter((e) => e.kind === 'open')).toHaveLength(1)
  expect(s.people[1].angle).toBe('real failures')
  // Ada's program saw the page, so it is known to have loaded.
  expect(s.sources[0].unconfirmed).toBeUndefined()
})

test('A refused or moved page is not a source, and each program is only trusted with what it says', () => {
  const { live } = studies()
  const { s, id, key } = begin(live)
  use(live, key, 'WebFetch', { url: page }, 'blocked', true)
  use(live, key, 'WebFetch', { url: page }, 'REDIRECT DETECTED: The URL redirects to a different host.')
  use(live, key, 'WebFetch', { url: page }, 'The server returned HTTP 404 Not Found.')
  expect(s.sources).toEqual([])
  expect(s.events.filter((e) => e.kind === 'missed')).toHaveLength(3)
  expect(pageCameBack('Errors are tied to their field.')).toBe(true)
  live.turnStart('c1:gem', { chatId: 'c1', who: gem, study: id, itemIds: [], reports: [], recovered: false }, {} as never)
  use(live, 'c1:gem', 'WebFetch', {}, 'Read https://example.org/guess and more')
  live.turnStart('c1:bo', { chatId: 'c1', who: bo, study: id, itemIds: [], reports: [], recovered: false }, {} as never)
  use(live, 'c1:bo', 'WebSearch', { query: 'q', opened: 'https://example.org/b' }, '')
  expect(s.sources.map((x) => [x.url, x.unconfirmed])).toEqual([['https://example.org/b', true]])
  expect(blindSpots(s).join(' ')).toMatch(/Gem read 1 page without .*not whether they loaded/)
})

test('Markup, direction marks and keys do not get into the record', () => {
  const { live } = studies()
  const { s, key } = begin(live)
  const nasty = '<img src=x onerror=alert(1)>\u202e [[Secret]] \u0000'
  use(live, key, 'WebSearch', { query: 'q' }, JSON.stringify([{ title: nasty, url: page }]))
  use(live, key, 'WebFetch', { url: page }, 'ok')
  // Kept as plain words: the window draws text, never markup.
  expect(s.sources[0].title).toBe('<img src=x onerror=alert(1)> [[Secret]]')
  expect(plain('a\u0007b\n\nc', 20)).toBe('a b c')
  const secret = pageAddress('https://ada:pw@example.org/p?api_key=abcdefgh12345678&page=2#x')!
  expect(secret).toMatch(/^https:\/\/example\.org\/p\?api_key=hidden-\w{3}&page=2$/)
  expect(pageAddress('https://example.org/p?token=one')).not.toBe(pageAddress('https://example.org/p?token=two'))
  for (const no of ['file:///c:/x', 'http://localhost:3000/', 'http://192.168.1.4/a', 'javascript:alert(1)', 'nonsense']) expect(pageAddress(no)).toBeNull()
})

test('Two studies at once keep their own pages, and a stopped one takes nothing more', async () => {
  const { live } = studies()
  const a = begin(live, 'c1'), b = begin(live, 'c2')
  use(live, a.key, 'WebFetch', { url: page }, 'ok')
  use(live, b.key, 'WebFetch', { url: 'https://example.org/b' }, 'ok')
  expect([a.s.sources.length, b.s.sources[0].url]).toEqual([1, 'https://example.org/b'])
  live.step(a.key, { type: 'tool-start', id: 'late', name: 'WebFetch', input: { url: 'https://example.org/late' } } as never)
  await halt(live, 'c1', a.key, a.work)
  const at = a.s.seq
  live.step(a.key, { type: 'tool-end', id: 'late', output: 'ok', isError: false } as never)
  use(live, a.key, 'WebFetch', { url: 'https://example.org/later' }, 'ok')
  expect([a.s.state, a.s.seq, running(b.s)]).toEqual(['stopped', at, true])
})

test('A check that ends after Stop is told as it was, and one that never came is not called learned', async () => {
  const { live } = studies()
  const { s, key, work } = begin(live)
  const p = live.proposing(key, 'c1', ada, 'test-checkout')
  const f = file('# T\n## Steps\n1. Pay once [1].\n', ['Pay, ' + page])
  p.draft(f)
  await halt(live, 'c1', key, work)
  expect(phaseAt(s)).toBe('unchecked')
  expect(studyLine(summary(s)).lead).toBe('Stopped learning how to test a checkout')
  p.checked(f, { at: 9e6, ok: true, said: 'Good', fix: [], by: 'A check' })
  expect([s.state, phaseAt(s), s.drafts[0].check?.late]).toEqual(['stopped', 'learned', true])
})

test('Closed in the middle, it opens as cut short with everything it had', () => {
  const { live, dir } = studies()
  const { id, key } = begin(live)
  use(live, key, 'WebFetch', { url: page }, 'ok')
  live.close()
  const again = studies(dir).live
  expect(again.get(id)).toMatchObject({ state: 'stopped', cut: true, topic: 'how to test a checkout' })
  expect(again.get(id)!.sources).toHaveLength(1)
  fs.writeFileSync(path.join(dir, 'studies', 'st-broken.json'), '{"v":1')
  expect(studies(dir).live.list()).toHaveLength(1)
})

test('A failed check marks the lines it names, and the corrected version puts them right in the same place', () => {
  const s = newStudy({ id: 'st1', chatId: 'c', itemId: 'i', topic: 'pay', at: 1, lead: ada })
  const who = person(s, ada)
  opened(s, who, page, 2)
  const one = file('# T\n## Steps\n1. Pay once [1].\n2. Everyone likes red.\n3. Read the order [1].\n', ['Pay, ' + page, 'A talk, https://example.org/talk'])
  const d1 = proposed(s, who, one, 3)
  checked(s, d1, one, { at: 4, ok: false, said: 'No', fix: ['Step 2 has no source.'], by: 'A check' })
  // The window gets a new copy with every change.
  const failed = liveFrame(structuredClone(s))
  expect(failed.nodes.filter((x) => x.bad).map((x) => x.label)).toEqual(['Everyone likes red.'])
  expect(phaseAt(s)).toBe('revising')
  const talk = failed.nodes.find((x) => x.source?.url?.endsWith('/talk'))!
  expect(talk).toMatchObject({ unopened: true, n: 2 })
  const two = file(one.body.replace('Everyone likes red.', 'Decline a card [2].'), one.meta.sources)
  const d2 = proposed(s, who, two, 5)
  checked(s, d2, two, { at: 6, ok: true, said: 'Yes', fix: [], by: 'A check' })
  const good = liveFrame(structuredClone(s))
  const spot = (f: typeof good, t: string): number[] => { const x = f.nodes.find((q) => q.label === t)!; return [x.x, x.y] }
  expect(spot(good, 'Decline a card.')).toEqual(spot(failed, 'Everyone likes red.'))
  expect(spot(good, 'Pay once.')).toEqual(spot(failed, 'Pay once.'))
  // Passing the check does not make a page nobody opened look opened.
  expect(good.nodes.find((x) => x.id === talk.id)).toMatchObject({ unopened: true, firm: false })
  expect(phaseAt(s, d2.check!.seq - 1)).toBe('checking')
})

test('150 sources: every one is drawn, none moves or sits on another, and the record stays bounded', () => {
  for (const shape of ['wide', 'tall'] as const) {
    const s = newStudy({ id: 'st1', chatId: 'c', itemId: 'i', topic: 'pay', at: 1, lead: ada })
    const people = [person(s, ada), person(s, bo, s.seq, 'one'), person(s, gem, s.seq, 'two')]
    const placed = new Map<string, string>()
    for (let i = 0; i < 150; i++) {
      opened(s, people[i % 3], 'https://example.org/p/' + i, i)
      const now = { ...s, sources: [...s.sources] }
      if (i % 10 === 9) for (const x of liveFrame(now, Infinity, shape).nodes) {
        const at = x.x + ',' + x.y
        expect(placed.get(x.id) ?? at).toBe(at)
        placed.set(x.id, at)
      }
    }
    const f = liveFrame({ ...s }, Infinity, shape)
    const drawn = f.nodes.filter((x) => x.kind === 'source').length
    expect(drawn + f.hidden.sources).toBe(150)
    expect(drawn).toBeGreaterThan(125)
    expect(new Set(f.nodes.map((x) => x.x + ',' + x.y)).size).toBe(f.nodes.length)
  }
  const s = newStudy({ id: 'st1', chatId: 'c', itemId: 'i', topic: 'pay', at: 1, lead: ada })
  for (let i = 0; i < 900; i++) opened(s, person(s, ada), 'https://example.org/p/' + i, i)
  expect(s.sources).toHaveLength(LIVE_MAX.sources)
  expect(summary(s).opened).toBe(900)
  expect(s.events.length).toBeLessThanOrEqual(LIVE_MAX.events + 100)
  expect(s.events.every((e, i) => !i || e.seq > s.events[i - 1].seq)).toBe(true)
  expect(s.events.every((e) => !/undefined/.test(eventText(s, e)))).toBe(true)
})
