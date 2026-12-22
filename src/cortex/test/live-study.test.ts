import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { LIVE_MAX, blindSpots, eventText, opened, newStudy, pageAddress, pageAt, pageCameBack, pageRefused, person, phaseAt, plain, proposed, checked, running, studyLine, summary, type LiveStudy } from '../../shared/live-study'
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
  return { dir, live: new LiveStudies(host), wait: (v: typeof ahead) => { ahead = v }, skip: (ms: number) => { clock += ms } }
}
const begin = (live: LiveStudies, chatId = 'c1', who = ada): { id: string; s: LiveStudy; key: string; work: object } => {
  const id = live.start({ chatId, itemId: 'i-' + chatId, topic: 'how to test a checkout', lead: who })
  const key = chatId + ':' + who.id
  const work = {}
  live.turnStart(key, { chatId, who, study: id, itemIds: [], reports: [] }, work as never)
  return { id, s: live.get(id)!, key, work }
}
/** Stop, in the order the hub does it: the turn ends as interrupted, then the chat is stopped. */
const halt = async (live: LiveStudies, chatId: string, key: string, work: object): Promise<void> => {
  live.turnEnd(key, { status: 'interrupted' }, { chatId, who: ada, itemIds: [], reports: [] }, work)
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
  live.turnStart('c1:bo', { chatId: 'c1', who: bo, study: id, itemIds: [], reports: [], angle: 'Study: real failures · how to test a checkout' }, {} as never)
  for (let i = 0; i < 3; i++) use(live, key, 'WebFetch', { url: page }, 'ok')
  use(live, 'c1:bo', 'WebSearch', { query: 'x', reading: true, opened: page }, 'ok')
  expect(s.sources).toHaveLength(1)
  expect(s.sources[0]).toMatchObject({ by: ['ada'], asked: ['bo'], opens: 3 })
  expect(s.events.filter((e) => e.kind === 'open')).toHaveLength(1)
  expect(s.people[1].angle).toBe('real failures')
  // Ada's program saw the page, so it is known to have loaded.
  expect(summary(s)).toMatchObject({ opened: 1, requested: 0 })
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
  live.turnStart('c1:gem', { chatId: 'c1', who: gem, study: id, itemIds: [], reports: [] }, {} as never)
  use(live, 'c1:gem', 'WebFetch', {}, 'Read https://example.org/guess and more')
  live.turnStart('c1:bo', { chatId: 'c1', who: bo, study: id, itemIds: [], reports: [] }, {} as never)
  use(live, 'c1:bo', 'WebSearch', { query: 'q', reading: true, opened: 'https://example.org/b' }, '')
  expect(s.sources.map((x) => [x.url, !!x.opened, !!x.requested])).toEqual([['https://example.org/b', false, true]])
  expect(studyLine(summary(s)).rest).toBe('1 page requested')
  expect(blindSpots(s).join(' ')).toMatch(/Gem read 1 page without .*not whether the page loaded/)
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
  expect(secret).toBe('https://example.org/p?page=2')
  expect(pageAt('https://example.org/p?token=one')).not.toEqual(pageAt('https://example.org/p?token=two'))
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
  expect([s.state, phaseAt(s), s.drafts[0].check?.late]).toEqual(['finished', 'learned', true])
  expect([studyLine(summary(s)).lead, s.why]).toEqual(['Learned how to test a checkout', 'You stopped it while the check was running. The check then passed, so the skill is in use.'])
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
  // Read again, the ones beyond the limit are still the same pages.
  for (let i = 0; i < 900; i++) opened(s, person(s, ada), 'https://example.org/p/' + i, i)
  expect(summary(s).opened).toBe(900)
  expect(s.events.length).toBeLessThanOrEqual(LIVE_MAX.events + 100)
  expect(s.events.every((e, i) => !i || e.seq > s.events[i - 1].seq)).toBe(true)
  expect(s.events.every((e) => !/undefined/.test(eventText(s, e)))).toBe(true)
})

const wait = (ms = 8): Promise<void> => new Promise((r) => setTimeout(r, ms))
const done = (live: LiveStudies, key: string, work: object): void => live.turnEnd(key, { status: 'done' }, { chatId: 'c1', who: ada, itemIds: [], reports: [] }, work)
const good = (name = 'test-checkout', description = 'Test a checkout.', sources = ['Pay, ' + page]): SkillFile => {
  const f = file('# T\n## Steps\n1. Pay once [1].\n', sources)
  return { ...f, meta: { ...f.meta, name, description } }
}
const pass = (ok = true) => ({ at: 9e6, ok, said: ok ? 'Good' : 'No', fix: ok ? [] : ['Step 1 is vague.'], by: 'A check' })

test('A helper left working in the background belongs to the study until it reported back', async () => {
  const { live } = studies()
  const { s, key, work } = begin(live)
  live.step(key, { type: 'tool-start', id: 'h1', name: 'Agent', input: {} })
  live.step(key, { type: 'background', helpers: ['h1'] })
  live.step(key, { type: 'tool-end', id: 'h1', output: 'Launched', isError: false })
  done(live, key, work)
  await wait()
  expect([s.state, live.waits(key)]).toEqual(['running', true])
  // The agent goes on to something else meanwhile: the helper's page is the study's, the agent's own is not.
  const other = {}
  live.turnStart(key, { chatId: 'c1', who: ada, itemIds: ['x'], reports: [] }, other)
  use(live, key, 'WebFetch', { url: 'https://example.org/weather' }, 'ok')
  live.step(key, { type: 'tool-start', id: 'p1', name: 'WebFetch', input: { url: page }, parentId: 'h1' })
  live.step(key, { type: 'tool-end', id: 'p1', output: 'ok', isError: false })
  expect(s.sources.map((x) => x.url)).toEqual([page])
  live.turnEnd(key, { status: 'done' }, { chatId: 'c1', who: ada, itemIds: ['x'], reports: [] }, other)
  // It reports back, and the program acts on that by itself: a skill proposed then is this study's.
  live.step(key, { type: 'background', helpers: [], waking: 'h1' })
  await wait()
  expect(s.state).toBe('running')
  const p = live.proposing(key, 'c1', ada, 'test-checkout')
  p.draft(good())
  live.step(key, { type: 'background', helpers: [], waking: null })
  await wait()
  expect([s.state, phaseAt(s)]).toEqual(['running', 'checking'])
  p.checked(good(), pass())
  await wait()
  expect([s.state, live.waits(key)]).toEqual(['finished', false])
})

test('A helper that never comes back does not keep a study open for ever, and the reason says so', async () => {
  for (const how of ['silent', 'gone'] as const) {
    const { live, skip } = studies()
    const { s, key, work } = begin(live)
    live.step(key, { type: 'tool-start', id: 'h1', name: 'Agent', input: {} })
    live.step(key, { type: 'background', helpers: ['h1'] })
    done(live, key, work)
    await wait()
    expect(s.state).toBe('running')
    if (how === 'gone') live.step(key, { type: 'background', helpers: [], gone: true })
    else {
      skip(11 * 60_000)
      ;(live as unknown as { sweep(): void }).sweep()
      ;(live as unknown as { sweep(): void }).sweep()
    }
    await wait()
    expect([s.state, s.why]).toEqual(['failed', 'It ended without proposing a skill. A helper it left working in the background never reported back.'])
    expect(live.waits(key)).toBe(false)
  }
})

test('After a restart only its own message, tasks and reports carry a study on', () => {
  const { live, dir } = studies()
  const { id, key } = begin(live)
  live.taskMade(key, 't7')
  live.close()
  const again = studies(dir).live
  const turn = (o: object): void => { again.turnStart(key, { chatId: 'c1', who: ada, itemIds: [], reports: [], ...o }, {}) }
  turn({ itemIds: ['other'] })
  use(again, key, 'WebFetch', { url: 'https://example.org/tax' }, 'ok')
  expect([again.get(id)!.state, again.get(id)!.sources.length]).toEqual(['stopped', 0])
  again.movedOn('c1')
  expect(again.get(id)!.cut).toBeUndefined()
  turn({ reports: ['t7'] })
  use(again, key, 'WebFetch', { url: page }, 'ok')
  expect([again.get(id)!.state, again.get(id)!.sources.length]).toEqual(['running', 1])
})

test('Nothing private in an address is kept, whatever it is called there', () => {
  const kept = (a: string): string | undefined => pageAt(a)?.url
  for (const q of ['accessToken=AbC123', 'idToken=abc', 'resetToken=abc', 'clientSecret=hunter2', 'email=ada@northwind.example', 'next=https%3A%2F%2Fx.example%2F%3Ftoken%3Dabc', 'q=my+words', 'id=ada%40northwind.example'])
    expect(pageAt('https://example.org/a?' + q)).toMatchObject({ url: 'https://example.org/a', mark: expect.any(String) })
  for (const w of ['reset/9f8e7d6c', 'invite/Xy7Pq2', 'verify/abc/def', 'magic-link/abc', 'confirmEmail/abc', 'password-reset/abc']) expect(kept('https://example.org/' + w)).toMatch(/^https:\/\/example\.org\/[\w-]+(?:\/hidden)+$/)
  expect(kept('https://example.org/u/ada@northwind.example/x')).toBe('https://example.org/u/hidden/x')
  expect(kept('https://example.org/share/aB3dE5fG7h')).toBe('https://example.org/share/hidden')
  // What says which page it is stays, and so does ordinary documentation.
  for (const a of ['https://www.youtube.com/watch?v=abcDEF12345', 'https://forum.example.org/viewtopic.php?f=2&t=314', 'https://wiki.example.org/index.php?title=Card+tests', 'https://example.org/docs/auth/scopes', 'https://example.org/docs/tokens/overview', 'https://example.org/blog/how-to-verify-a-webhook-signature/part-two']) expect(pageAt(a)).toEqual({ url: a })
  expect(pageAt('https://example.org/a?utm_source=x&hl=en')).toEqual({ url: 'https://example.org/a' })
  for (const no of ['https://100.101.102.103/', 'https://nas.home/', 'https://router.home.arpa/', 'https://localhost./x', 'https://wiki.corp/x', 'http://127.0.0.1.nip.io/', 'http://[::1]/', 'http://2130706433/']) expect(pageAt(no)).toBeNull()
  expect(plain('Mail ada@northwind.example today', 60)).toBe('Mail [email] today')
  // Two pages that look the same without it stay two, and one is not taken for the other.
  const { live } = studies()
  const { s, key } = begin(live)
  use(live, key, 'WebSearch', { query: 'q' }, '[{"title":"One","url":"https://example.org/a?doc=one"},{"title":"Two","url":"https://example.org/a?doc=two"}]')
  for (const d of ['one', 'two', 'one']) use(live, key, 'WebFetch', { url: 'https://example.org/a?doc=' + d }, 'ok')
  expect(s.sources.map((x) => [x.title, x.opens])).toEqual([['One', 2], ['Two', 1]])
  expect(JSON.stringify(s)).not.toMatch(/doc=/)
})

test('A late answer of the check changes how it ended, why, and its line together', async () => {
  for (const ok of [true, false]) {
    const { live } = studies()
    const { s, key, work } = begin(live)
    const p = live.proposing(key, 'c1', ada, 'test-checkout')
    p.draft(good())
    await halt(live, 'c1', key, work)
    p.checked(good(), pass(ok))
    await wait()
    expect([s.state, phaseAt(s), studyLine(summary(s)).lead]).toEqual(ok ? ['finished', 'learned', 'Learned how to test a checkout'] : ['stopped', 'ended', 'Stopped learning how to test a checkout'])
    expect(s.why).toMatch(ok ? /then passed, so the skill is in use/ : /then did not pass, so the skill is not in use/)
    expect(eventText(s, s.events[s.events.length - 1])).toBe(s.why)
  }
})

test('A browser page that is missing or a wall is not opened, and the person’s own browser leaves only the site', () => {
  for (const t of ['404 Not Found', 'Page not found | Northwind', '404 | Northwind', 'Error 403: Forbidden', 'Just a moment...', 'Attention Required! | Northwind', 'Access Denied', 'Are you a robot?', '503 Service Unavailable', 'This site can’t be reached']) expect([t, pageRefused(t, 'https://example.org/x')]).toEqual([t, true])
  for (const [t, u] of [['404 Not Found - HTTP', 'https://example.org/Status/404'], ['Designing a good page for errors', 'https://example.org/x'], ['Error handling | Northwind docs', 'https://example.org/x'], ['Webhooks', 'https://example.org/x'], ['Access denied errors explained in ten steps', 'https://example.org/x'], ['500 words on checkout', 'https://example.org/x'], ['Errors', 'https://example.org/x']]) expect([t, pageRefused(t, u)]).toEqual([t, false])
  const { live } = studies()
  const { s, key } = begin(live)
  const show = (tool: string, action: string, title: string, address: string): void => live.tool(key, tool, { action }, `<page title="${title}" address="${address}">\nwords\n</page>`, false)
  show('browser', 'open', '404 Not Found', 'https://gone.example.org/x')
  show('browser', 'scroll', 'After a redirect', 'https://example.org/final')
  show('your_browser', 'open', 'Inbox (3) - ada@northwind.example', 'https://mail.example.org/u/0/inbox?id=7')
  live.tool(key, 'watch_video', { url: 'https://www.youtube.com/@channel' }, 'watch_video takes a link to one YouTube video', false)
  live.tool(key, 'watch_video', { url: 'https://youtu.be/abcDEF12345' }, 'YouTube player captured pictures from "Paying by card" by Harbor (4:10) in a separate signed-out browser.', false)
  expect(s.sources.map((x) => [x.url, x.title])).toEqual([['https://example.org/final', 'After a redirect'], ['https://mail.example.org/', undefined], ['https://youtu.be/abcDEF12345', 'Paying by card']])
  expect(JSON.stringify(s)).not.toMatch(/Inbox|northwind/)
})

test('Only a program’s own words for a refusal are one', () => {
  for (const yes of ['Error handling in TypeScript: a guide', 'Error: a history of the word', 'HTTP 404 explained: what it means', 'Not allowed goods: customs rules', 'Failed to fetch is a common TypeError…', 'Access denied is what users see when…']) expect([yes, pageCameBack(yes)]).toEqual([yes, true])
  for (const no of ['', 'HTTP 404 Not Found', 'Request failed with status code 404', 'Not fetched: this is the link of an invitation', 'Web fetch is not available here.', 'The server returned HTTP 403 Forbidden.', 'REDIRECT DETECTED: The URL redirects', 'Failed to fetch https://example.org/', 'connect ECONNREFUSED 10.0.0.1:443']) expect([no, pageCameBack(no)]).toEqual([no, false])
})

test('A skill about something else does not finish a study, and what was learned has its own name', async () => {
  const { live } = studies()
  const { s, key, work } = begin(live)
  const other = good('write-release-notes', 'How to write release notes.', ['Docs, https://example.org/notes'])
  const p = live.proposing(key, 'c1', ada, 'write-release-notes')
  p.draft(other)
  p.checked(other, pass())
  expect([phaseAt(s), s.sources.length, summary(s).skills]).toEqual(['starting', 0, []])
  done(live, key, work)
  await wait()
  expect([s.state, s.why]).toEqual(['failed', 'It ended without proposing a skill about this. “Write release notes” is about something else.'])
  // Asked in one language and answered in another: a page both name is enough.
  const two = begin(live, 'c2')
  two.s.topic = 'kako naplatiti karticom'
  use(live, two.key, 'WebFetch', { url: page }, 'ok')
  const mine = live.proposing(two.key, 'c2', ada, 'card-payments')
  mine.draft(good('card-payments', 'Take cards.'))
  mine.checked(good('card-payments', 'Take cards.'), pass())
  live.turnEnd(two.key, { status: 'done' }, { chatId: 'c2', who: ada, itemIds: [], reports: [] }, two.work)
  await wait()
  expect([two.s.state, studyLine(summary(two.s)).lead]).toEqual(['finished', 'Learned Card payments'])
})

test('Every search and every address of one step counts, and a page without a name stays without one', () => {
  const { live } = studies()
  const { s, id, key } = begin(live)
  live.turnStart('c1:bo', { chatId: 'c1', who: bo, study: id, itemIds: [], reports: [] }, {})
  use(live, 'c1:bo', 'WebSearch', { query: 'a', queries: ['card tests', 'refund tests'] }, '')
  use(live, 'c1:bo', 'WebSearch', { query: '', reading: true }, '')
  use(live, key, 'WebFetch', { prompt: 'Compare https://one.example.org/a and https://two.example.org/b' }, 'Both')
  expect(s.events.filter((e) => e.kind === 'search').map((e) => e.text)).toEqual(['card tests', 'refund tests'])
  expect([s.people[1].searches, s.people[1].unnamed, summary(s).opened, summary(s).requested]).toEqual([2, 1, 0, 2])
})

test('A question asked in between is not part of the study, and what belongs to it is', () => {
  const { live } = studies()
  const { s, key } = begin(live)
  live.said(key, 'Before that, what is the weather in Lisbon?')
  use(live, key, 'WebSearch', { query: 'weather Lisbon today' }, '')
  use(live, key, 'WebFetch', { url: 'https://weather.example.org/lisbon' }, 'Sunny')
  use(live, key, 'WebFetch', { url: 'https://example.org/checkout-tests' }, 'ok')
  live.said(key, 'Can you also include refunds?')
  use(live, key, 'WebFetch', { url: 'https://example.org/refunds' }, 'ok')
  expect(s.sources.map((x) => x.url)).toEqual(['https://example.org/checkout-tests', 'https://example.org/refunds'])
  expect(s.events.some((e) => e.kind === 'search')).toBe(false)
})
