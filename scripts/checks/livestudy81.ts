import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import { Hub } from '../../src/main/hub'
import type { LiveStudy } from '../../src/shared/live-study'
import { blindSpots, eventText, pageCounts, pagesText, phaseAt, running, studyLine, summary } from '../../src/shared/live-study'
import { shapes } from './liveshapes81'
import { liveFrame } from '../../src/renderer/src/components/cortex/liveFrame'

// A study watched from "/learn" to the note, through the real hub with the scripted team: every moment below was
// recorded because it happened. No provider is called and no page is opened.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const study = (hub: Hub, chatId: string): LiveStudy => {
    const s = hub.studies.list().find((x) => x.chatId === chatId)
    if (!s) throw new Error('No study in this chat')
    return hub.studies.get(s.id)!
  }
  const over = (hub: Hub, chatId: string): boolean => hub.studies.list().some((x) => x.chatId === chatId && !running(x))
  const learn = (hub: Hub, text: string, cwd = c.work): string => {
    const chat = hub.createChat({ cwd })
    hub.send({ chatId: chat.id, to: hub.lead(hub.chats.get(chat.id))!.id, text })
    return chat.id
  }

  // ───────────── one whole study ─────────────
  const { hub, dataDir } = await c.freshHub('livestudy81')
  const heard: string[] = []
  const emit = hub.emit.bind(hub)
  hub.emit = (ev) => {
    if (ev.type === 'study') heard.push(ev.study.phase)
    emit(ev)
  }
  const a = learn(hub, '/learn how to test checkout flows')
  check('live study: it is there the moment it was asked for', running(study(hub, a)) && study(hub, a).topic === 'how to test checkout flows')
  // A second study in another chat at the same time.
  const b = learn(hub, "study Revit's API")
  await c.until('both studies to end', () => over(hub, a) && over(hub, b), 120_000)
  await c.pause(400)
  const s = study(hub, a)
  const kinds = s.events.map((e) => e.kind)
  same('live study: it ended as learned, after a check that passed', [s.state, phaseAt(s), s.drafts.map((d) => d.check?.ok)], ['finished', 'learned', [false, true]])
  check('live study: every moment is in the order it happened', s.events.every((e, i) => !i || (e.seq > s.events[i - 1].seq && e.at >= s.events[i - 1].at)))
  const at = (k: string): number => kinds.indexOf(k as never)
  check('live study: start, search, open, propose, check, revise, check, link, note, end', kinds[0] === 'start' && at('search') < at('open') && at('open') < at('propose') && at('propose') < at('check') && kinds.lastIndexOf('propose') > at('check') && kinds.lastIndexOf('check') < at('link') && at('link') < at('saved') && kinds[kinds.length - 1] === 'end', kinds.join(' '))
  same('live study: two teammates joined, each for an angle', s.people.slice(1).map((p) => p.angle), ['the official payment docs', 'real failures from shops'])
  check('live study: a page that did not come back is not a source', !s.sources.some((x) => x.url?.includes('archive.example.net') && x.opened), JSON.stringify(s.sources.map((x) => [x.url, x.opened])))
  const listed = s.sources.find((x) => x.url?.includes('talks.example.org'))
  check('live study: a source on the list that nobody opened says so', !!listed && !listed.opened, JSON.stringify(listed))
  check('live study: opened sources and method lines meet by address', s.drafts[1].listed.length === 8 && s.drafts[1].lines.some((l) => l.refs.length > 1) && s.drafts[1].listed.every((l) => l.source))
  same('live study: the failed check marks the step it named, and only that', s.drafts[0].lines.filter((l) => l.bad).map((l) => l.text), ['Everyone prefers a single page, so test that layout first.'])
  check('live study: while it was failing it was not called learned', heard.includes('revising') && heard.indexOf('learned') > heard.indexOf('revising'), heard.join(' '))
  const note = s.notes[0]
  const root = hub.vaultInfo()!.path
  const file = path.join(root, note?.path || 'none')
  check('live study: with automatic notes, the note is in the library by itself', !!note?.made && fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('ensemble_skill: test-checkout-flows'), JSON.stringify(s.notes))
  check('live study: it links to the note that cites the same page, and that note is untouched', fs.readFileSync(file, 'utf8').includes('[[Knowledge/Checkout flows]]') && s.links.some((l) => l.ref === 'Knowledge/Checkout flows.md' && l.sources?.length === 1) && !fs.readFileSync(path.join(root, 'Knowledge/Checkout flows.md'), 'utf8').includes('Study - '))
  check('live study: nothing a page said is kept', !JSON.stringify(s).includes('Events can arrive twice'))
  same('live study: the line in the chat', studyLine(summary(s)), { lead: 'Learned how to test checkout flows', rest: `${pagesText(pageCounts(s))} · saved in Cortex` })
  const other = study(hub, b)
  check('live study: two at once stay apart', other.state === 'finished' && !other.sources.some((x) => /payments|checkout/.test(x.url || '')) && !s.sources.some((x) => /revit/.test(x.url || '')) && other.chatId === b)

  // ───────────── the replay is the real order ─────────────
  let placed = new Map<string, string>()
  let steady = true
  for (const e of s.events) {
    const now = new Map(liveFrame(s, e.seq).nodes.map((n) => [n.id, `${n.x},${n.y}`]))
    for (const [id, xy] of now) if (placed.has(id) && placed.get(id) !== xy) steady = false
    placed = now
  }
  check('live study: watched again, no neuron moves once it is placed', steady && placed.size > 12, String(placed.size))
  check('live study: before the first proposal there is no method, and before the check nothing is learned', liveFrame(s, s.drafts[0].seq - 1).nodes.every((n) => n.kind !== 'line') && phaseAt(s, s.drafts[1].check!.seq - 1) === 'checking')
  check('live study: every event has words', s.events.every((e) => eventText(s, e).length > 5 && !/undefined|\[object/.test(eventText(s, e))))

  // ───────────── undo, and a changed note ─────────────
  same('live study: undo removes that note', [hub.studies.undoNote(s.id).ok, fs.existsSync(file), summary(study(hub, a)).offer], [true, false, 'save'])
  const again = await hub.studies.saveNote(s.id)
  fs.appendFileSync(file, '\nMine now.\n')
  same('live study: a note you changed is not removed', [again.ok, hub.studies.undoNote(s.id).ok, fs.readFileSync(file, 'utf8').endsWith('Mine now.\n')], [true, false, true])

  // ───────────── a note of the same name, asking first, no library ─────────────
  const taken = path.join(root, 'Study - Label prints (v1).md')
  fs.writeFileSync(taken, 'My own note')
  const d = learn(hub, '/learn how to label prints')
  await c.until('the study with a taken name to end', () => over(hub, d), 90_000)
  same('live study: a note that is already there is left alone, and it says so', [fs.readFileSync(taken, 'utf8'), study(hub, d).state, summary(study(hub, d)).offer, study(hub, d).events.some((e) => e.kind === 'unsaved' && /already has that name/.test(e.text || ''))], ['My own note', 'finished', 'save', true])
  hub.updateSettings({ vaultNotes: 'ask' })
  const e = learn(hub, '/learn how to fold maps')
  await c.until('the asking study to end', () => over(hub, e), 90_000)
  const ask = study(hub, e)
  same('live study: with "ask", nothing is written until you say so', [summary(ask).offer, ask.notes.length, fs.readdirSync(root).some((f) => /Fold maps/.test(f))], ['save', 0, false])
  same('live study: then one yes saves it', [(await hub.studies.saveNote(ask.id)).ok, fs.readdirSync(root).filter((f) => /Fold maps/.test(f)).length, summary(ask).offer], [true, 1, undefined])
  hub.updateSettings({ vaultPath: null })
  const f = learn(hub, '/learn how to bind books')
  await c.until('the study without a library to end', () => over(hub, f), 90_000)
  const none = study(hub, f)
  same('live study: without a library it still learned, and offers to make one', [none.state, summary(none).offer, (await hub.studies.saveNote(none.id)).ok, hub.vaultInfo()], ['finished', 'library', false, null])
  const made = await hub.studies.saveNote(none.id, true)
  check('live study: made on request, with the note in it', made.ok && !!hub.vaultInfo() && fs.existsSync(path.join(hub.vaultInfo()!.path, study(hub, f).notes[0].path)))

  // ───────────── stopping ─────────────
  const g = learn(hub, '/learn how to sharpen chisels')
  await c.until('some reading', () => study(hub, g).sources.length > 0, 30_000)
  await hub.stop(g)
  await c.until('the stop to land', () => over(hub, g), 10_000)
  const stopped = study(hub, g)
  const had = stopped.seq
  const key = `${g}:${hub.lead(hub.chats.get(g))!.id}`
  hub.studies.step(key, { type: 'tool-start', id: 'late', name: 'WebFetch', input: { url: 'https://late.example.com/page' } })
  hub.studies.step(key, { type: 'tool-end', id: 'late', output: 'Late words', isError: false })
  await c.pause(1200)
  same('live study: stopped is stopped, and nothing late is added', [stopped.state, stopped.seq, stopped.drafts.length], ['stopped', had, 0])

  // ───────────── a restart in the middle ─────────────
  const h = learn(hub, '/learn how to plan a garden')
  await c.until('reading before the restart', () => study(hub, h).sources.length > 0, 30_000)
  const j = learn(hub, '/learn how to prune roses')
  await c.until('reading in the other chat', () => study(hub, j).sources.length > 0, 30_000)
  const before = study(hub, h).sources.length
  await hub.dispose()
  const next = new Hub({ ...(hub as unknown as { host: ConstructorParameters<typeof Hub>[0] }).host })
  await next.start()
  const cut = study(next, h)
  same('live study: after a restart it is said to be cut short, with what it had', [cut.state, !!cut.cut, cut.sources.length >= before, study(next, a).state], ['stopped', true, true, 'finished'])
  // In the other chat the person asks for something else: that is not the study, and it is not left waiting.
  const left = study(next, j)
  const was = [left.sources.length, left.events.length]
  next.send({ chatId: j, to: next.lead(next.chats.get(j))!.id, text: 'Tidy the readme file please, then tell me what changed in it' })
  await c.pause(1500)
  same('live study: after a restart, other work in the chat does not join the study, which is over', [left.state, left.cut, left.sources.length, left.events.length], ['stopped', undefined, ...was])
  await next.stop(j)
  await next.resumeChat(h)
  await c.until('the study to carry on', () => study(next, h).state === 'running', 20_000)
  check('live study: picked up again, it is the same study', next.studies.list().filter((x) => x.chatId === h).length === 1 && study(next, h).events.some((x) => x.kind === 'resume'))
  await next.stop(h)

  // ───────────── a chat that is deleted ─────────────
  const gone = study(next, b).id
  await next.deleteChat(b)
  check('live study: deleting the chat deletes its record, not the skill', !next.studies.get(gone) && !fs.existsSync(path.join(dataDir, 'studies', gone + '.json')) && next.skills.list().some((x) => x.name === 'revit-api'))
  await next.dispose()

  // ───────────── what the real programs send ─────────────
  const mate = s.people.find((p) => p.provider === 'chatgpt')
  if (mate) check('live study: where ChatGPT opened pages, it says what is not known', blindSpots(s).some((x) => /not whether the page loaded/.test(x)))
  await shapes(c)
}
