import type { Ctx } from './ctx'
import type { AgentState, Item } from '../../src/shared/types'
import { kindOfStep, progressAt, restsOf, runsOf, spentOn, stretchAt, stretchesOf, waitsInCommand } from '../../src/shared/worktime'

// Who did what when, from rows already on record. Made-up rows, exact times.
export default async function checks(c: Ctx): Promise<void> {
  let n = 0
  const id = (): string => `i${++n}`
  const T = 1_800_000_000_000
  const s = (sec: number): number => T + sec * 1000
  const tool = (at: number, sec: number, name: string, input: unknown, wrote?: number, more: object = {}): Item =>
    ({ id: id(), ts: s(at), kind: 'tool', name, input, status: 'done', durationMs: sec * 1000, ...(wrote === undefined ? {} : { wroteMs: wrote * 1000 }), ...more }) as Item
  const turn = (end: number, sec: number): Item => ({ id: id(), ts: s(end), kind: 'turn', status: 'done', durationMs: sec * 1000 })
  const user = (at: number, text: string): Item => ({ id: id(), ts: s(at), kind: 'user', text })
  const st = (phase: string, started?: number): AgentState => ({ chatId: 'c', accountId: 'a', phase, queued: 0, turnStartedAt: started === undefined ? undefined : s(started) }) as AgentState
  const short = (x: { kind: string; from: number; to: number }[]): string => x.map((y) => `${y.kind} ${(y.from - T) / 1000}-${(y.to - T) / 1000}`).join(', ')

  // ---- one agent ----
  const rows: Item[] = [
    user(0, 'Build the page'),
    { id: id(), ts: s(1), kind: 'thinking', text: 'Look first', durationMs: 4000 },
    tool(5, 1, 'Read', { file_path: 'a.ts' }, 0.5),
    tool(8, 20, 'Write', { file_path: 'b.ts', content: 'x' }, 19),
    tool(30, 12, 'Bash', { command: 'npm test' }, 2),
    tool(42, 10, 'Bash', { command: 'sleep 300; cat log' }, 1),
    { id: id(), ts: s(52), kind: 'assistant', text: 'Done.' },
    turn(55, 55),
  ]
  const lane = stretchesOf(rows, st('idle'), s(100))
  c.same('timeline: every second of a reply is accounted for, once', short(lane), 'think 0-5.5, look 5.5-6, think 6-8, write 8-28, think 28-32, run 32-42, think 42-43, wait 43-52, write 52-55')
  c.check('timeline: a file counts as made while it was written, a command only while it ran', lane.some((x) => x.text === 'Wrote b.ts') && lane.some((x) => x.text === 'Ran npm test' && x.to - x.from === 10_000))
  c.same('timeline: outside a reply there is nothing', stretchesOf([user(0, 'x'), tool(5, 1, 'Read', {})], st('idle'), s(9)), [])
  c.same('timeline: a part of it can be asked for', short(stretchesOf(rows, st('idle'), s(100), s(40))), 'run 40-42, think 42-43, wait 43-52, write 52-55')

  // ---- steps side by side, helpers, a reply under way ----
  const side = [user(0, 'x'), tool(2, 4, 'Read', { file_path: 'a' }), tool(2, 6, 'Read', { file_path: 'b' }), tool(3, 1, 'Grep', { pattern: 'q' }), tool(4, 2, 'Bash', { command: 'ls' }, 0, { parentId: 'h' }), turn(10, 10)]
  c.same('timeline: steps side by side count once, a helper\'s own steps not at all', short(stretchesOf(side, st('idle'), s(50))), 'think 0-2, look 2-6, look 6-8, think 8-10')
  const live = [user(0, 'x'), { ...tool(4, 0, 'Bash', { command: 'npm test' }, 1), status: 'running', durationMs: undefined } as Item]
  const now = stretchesOf(live, st('tool', 0), s(30))
  c.same('timeline: the step under way runs up to now', short(now), 'think 0-5, run 5-30')
  c.check('timeline: and is marked as live', now[1].live === true && !now[0].live)
  const ask = [user(0, 'x'), { id: id(), ts: s(3), kind: 'permission', requestId: 'r', toolName: 'Bash', title: 'Push', status: 'allowed' } as Item, tool(20, 2, 'Bash', { command: 'git push' }, 0), turn(23, 23)]
  c.same('timeline: a request to the person is waiting until something follows', short(stretchesOf(ask, st('idle'), s(99))), 'think 0-3, wait 3-20, run 20-22, think 22-23')
  const brief = [user(0, 'x'), tool(1, 1, 'Read', { file_path: 'a' }), { id: id(), ts: s(30), kind: 'delegate', taskId: 't1', to: 'b', title: 'Page', brief: '…' } as Item, turn(31, 31)]
  const handed = stretchesOf(brief, st('idle'), s(99))
  c.check('timeline: the time before a handoff went into its brief', handed.some((x) => x.kind === 'write' && x.from === s(2) && x.to === s(30) && x.text.includes('Page')), short(handed))
  c.check('timeline: no stretch overlaps the next, whatever the rows', [lane, handed, stretchesOf(side, st('idle'), s(50))].every((l) => l.every((x, i) => x.to > x.from && (!i || x.from >= l[i - 1].to))))

  // ---- kinds ----
  c.same('timeline: each step has its kind', [
    kindOfStep('Edit', {}), kindOfStep('FileChange', {}), kindOfStep('Bash', { command: 'npm run build' }), kindOfStep('PowerShell', { command: 'Start-Sleep -Seconds 60' }), kindOfStep('WebSearch', {}), kindOfStep('mcp__team__vault_read', {}), kindOfStep('mcp__github__search', {}), kindOfStep('ImageGen', {}), kindOfStep('TodoWrite', {}),
  ], ['write', 'write', 'run', 'wait', 'look', 'look', 'look', 'screen', 'think'])
  c.same('timeline: waiting in a command is told from working', ['sleep 30', 'npm test && sleep 5', 'gh run watch 1', 'echo asleep', 'node sleep.js', 'git log --grep "sleep"', 'until curl x; do sleep 2; done'].map(waitsInCommand), [true, true, true, false, false, false, true])

  // ---- pieces of work across the team ----
  const lead = [user(0, 'Build the shop\nwith a page'), turn(20, 20), { id: id(), ts: s(200), kind: 'peer', from: 'm', tag: 'result', text: 'ok' } as Item, turn(230, 28), user(240, 'Thanks. And the footer?'), turn(260, 19), user(4000, '## New: *logo*'), turn(4100, 99)]
  const mate = [{ id: id(), ts: s(21), kind: 'peer', from: 'l', tag: 'task', text: 'do' } as Item, turn(190, 168)]
  const tasks = [{ createdAt: s(15), finishedAt: s(190), status: 'done' as const }]
  const runs = runsOf({ lead, mate }, {}, tasks, s(9000))
  c.same('timeline: a piece of work lasts from the message until the team has ended', runs.map((r) => [(r.from - T) / 1000, (r.to - T) / 1000, r.title, r.live]), [[0, 230, 'Build the shop', false], [240, 260, 'Thanks. And the footer?', false], [4000, 4100, 'New: *logo*', false]])
  const going = runsOf({ lead: lead.slice(0, 2), mate: [] }, {}, [{ createdAt: s(15), status: 'running' }], s(60))
  c.same('timeline: with a task out it goes on, though nobody is typing', going.map((r) => [(r.to - T) / 1000, r.live]), [[60, true]])
  c.same('timeline: nothing done, nothing listed', runsOf({ lead: [user(0, 'hi')] }, {}, [], s(5)), [])

  // ---- where the time went ----
  const lanes = { lead: stretchesOf(lead, undefined, s(9000)), mate: stretchesOf([mate[0], tool(30, 40, 'Bash', { command: 'npm test' }, 0), tool(80, 60, 'Bash', { command: 'npm test' }, 0), mate[1]], undefined, s(9000)) }
  const spent = spentOn(lanes, runs[0].from, runs[0].to)
  c.same('timeline: the clock and the work add up', [spent.wall, spent.work, spent.most], [230_000, (20 + 28 + 168) * 1000, 1])
  c.same('timeline: the longest step is one line however often it ran', spent.longest.map((x) => [x.text, x.ms, x.times, x.who]), [['Ran npm test', 100_000, 2, 'mate']])
  c.check('timeline: the shares add up to the work', spent.shares.reduce((a, x) => a + x.ms, 0) === spent.work && spent.people.every((p) => p.shares.reduce((a, x) => a + x.ms, 0) === p.ms))
  c.same('timeline: two at once are counted as two', spentOn({ a: stretchesOf([turn(10, 10)], undefined, s(99)), b: stretchesOf([turn(12, 6)], undefined, s(99)) }, s(0), s(20)).most, 2)

  // ---- when nobody worked ----
  const waited = spentOn({ a: stretchesOf(ask, st('idle'), s(99)) }, s(0), s(23))
  c.same('timeline: waiting is no work, and is counted on its own', [waited.work, waited.waited, waited.shares.some((x) => x.kind === 'wait'), waited.longest[0].text], [6000, 17_000, false, 'Waited for you'])
  const span = (from: number, to: number, kind: 'think' | 'run' | 'wait', text = 'x'): ReturnType<typeof stretchesOf>[number] => ({ id: id(), kind, from: s(from), to: s(to), text })
  const quiet = [[span(0, 20, 'run'), span(20, 90, 'wait', 'Waited for you'), span(90, 95, 'think')], [span(5, 40, 'think'), span(200, 230, 'run')]]
  c.same('timeline: where nobody was at work, for how long, and what for', restsOf(quiet, s(0), s(240)).map((r) => [(r.from - T) / 1000, (r.to - T) / 1000, r.why]), [[40, 90, 'Waited for you'], [95, 200, undefined]])
  c.same('timeline: a short gap is no rest, and one at the end counts', restsOf(quiet, s(0), s(250)).length + restsOf([[span(0, 10, 'run'), span(20, 30, 'run')]], s(0), s(30)).length, 3)
  c.same('timeline: a command that only waits is a rest too', restsOf([stretchesOf([user(0, 'x'), tool(1, 60, 'Bash', { command: 'sleep 60' }, 0), turn(63, 63)], st('idle'), s(99))], s(0), s(63)).map((r) => r.to - r.from), [60_000])

  // ---- going back ----
  c.same('timeline: what was under way at a moment', [stretchAt(lane, s(15))?.text, stretchAt(lane, s(35))?.text, stretchAt(lane, s(-5))], ['Wrote b.ts', 'Ran npm test', null])
  const w = rows[3] as Extract<Item, { kind: 'tool' }>
  c.same('timeline: a file half written at half its time', [progressAt(w, s(8)), progressAt(w, s(17.5)), progressAt(w, s(28))], [{ wrote: 0, ran: 0 }, { wrote: 0.5, ran: 0 }, { wrote: 1, ran: 1 }])
  c.same('timeline: a row from before the split still replays', progressAt({ ...w, wroteMs: undefined }, s(18)), { wrote: 0.5, ran: 0 })

  // ---- a long chat ----
  const many: Item[] = []
  for (let i = 0; i < 4000; i++) many.push(user(i * 100, `m${i}`), tool(i * 100 + 2, 30, 'Bash', { command: 'npm test' }, 1), tool(i * 100 + 40, 20, 'Edit', { file_path: 'a.ts' }, 19), turn(i * 100 + 70, 69))
  const t0 = performance.now()
  const all = runsOf({ lead: many }, {}, [], s(9e6))
  const last = stretchesOf(many, undefined, s(9e6), all[all.length - 1].from)
  const took = performance.now() - t0
  c.check('timeline: a chat of 16,000 rows is read in a blink', all.length === 4000 && last.length > 3 && took < 120, `${Math.round(took)} ms, ${all.length} runs`)
}
