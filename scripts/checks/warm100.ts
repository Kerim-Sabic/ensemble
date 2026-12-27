// A large conversation at rest is kept at hand (src/main/saver/warm.ts), and a new chat reads the briefing of the last one
// instead of writing it anew, whatever folder it is in. No program and no model; made-up data only.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ASK, keptSince, KeepWarm, LARGE, type Resting } from '../../src/main/saver/warm'
import type { Item, TurnUsage } from '../../src/shared/types'
import type { Ctx } from './ctx'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any
const MIN = 60_000

export default async function warm100(c: Ctx): Promise<void> {
  const { check, same, pause } = c
  // ───────────── when it asks ─────────────
  const world = (rest: Record<string, { ago: number; tokens: number }>, answer: (key: string) => { read: number; written: number } | null = (k) => ({ read: rest[k].tokens, written: 60 })) => {
    const t0 = Date.now()
    const list: Resting[] = Object.entries(rest).map(([key, r]) => ({ key, last: t0 - r.ago * MIN, tokens: r.tokens }))
    const asked: string[] = []
    const warm = new KeepWarm({ resting: () => list, ask: async (key) => (asked.push(key), answer(key)) })
    return { list, asked, warm }
  }
  const a = world({ fresh: { ago: 20, tokens: 2e5 }, small: { ago: 51, tokens: 1.1e5 }, large: { ago: 52, tokens: 3e5 }, late: { ago: 57, tokens: 3e5 }, old: { ago: 600, tokens: 3e5 } })
  await a.warm.look()
  same('warm100: asked shortly before the hour is up, the largest first; one that may be gone already is left alone', a.asked, ['large', 'small'])
  await a.warm.look()
  same('warm100: once asked, it waits for the next time', a.asked.length, 2)

  const [every, late] = [KeepWarm.everyMs, KeepWarm.lateMs]
  try {
    KeepWarm.everyMs = 15
    KeepWarm.lateMs = 10_000
    const b = world({ x: { ago: 0, tokens: 2e5 } })
    for (let i = 0; i < 6; i++) { await pause(25); await b.warm.look() }
    same('warm100: three times, then it may go', b.asked.length, 3)
    b.list[0].last = Date.now()
    await pause(25)
    await b.warm.look()
    same('warm100: after new work it begins again', b.asked.length, 4)

    const gone = world({ x: { ago: 0, tokens: 2e5 } }, () => null)
    for (let i = 0; i < 3; i++) { await pause(25); await gone.warm.look() }
    same('warm100: no answer, and this one is not asked again', gone.asked.length, 1)
    const dear = world({ x: { ago: 0, tokens: 2e5 }, y: { ago: 0, tokens: 3e5 }, z: { ago: 0, tokens: 1.5e5 } }, () => ({ read: 0, written: 2e5 }))
    await pause(25)
    for (let i = 0; i < 3; i++) { await dear.warm.look(); await pause(25) }
    same('warm100: a question that writes instead of reads is dear: after two of them none is asked any more', dear.asked, ['y', 'x'])
    const left = world({ x: { ago: 0, tokens: 2e5 }, y: { ago: 0, tokens: 3e5 } }, () => (left.list.pop(), left.list.pop(), { read: 3e5, written: 1 }))
    await pause(25)
    await left.warm.look()
    same('warm100: whoever went back to work meanwhile is not asked', left.asked, ['y'])
  } finally {
    KeepWarm.everyMs = every
    KeepWarm.lateMs = late
  }

  // ───────────── what the last reply says of it ─────────────
  const turn = (usage: Partial<TurnUsage> | undefined, status: 'done' | 'interrupted' = 'done'): Item => ({ id: 't', ts: 77, kind: 'turn', status, durationMs: 1, ...(usage ? { usage: { input: 1, cacheWrite: 500, cacheRead: 9, output: 1, ...usage } } : {}) })
  same('warm100: only what was written for an hour, and on the plan: never on credits, an API key or where it is not known', [
    keptSince([turn({ cacheWrite1h: 500, paid: 'plan' })]), keptSince([turn({ cacheWrite1h: 500, paid: 'plan' }), turn({ paid: 'plan' })]), keptSince([turn({ cacheWrite1h: 500, paid: 'credits' as Any })]),
    keptSince([turn({ cacheWrite1h: 500 })]), keptSince([turn({ cacheWrite1h: 500, paid: 'plan' }, 'interrupted')]), keptSince([turn(undefined)]), keptSince([]),
  ], [77, 0, 0, 0, 0, 0, 0])

  // ───────────── in the hub ─────────────
  const { hub } = await c.freshHub('warm100')
  const h = hub as Any
  try {
    const chat = hub.createChat({ cwd: c.work, title: 'Northwind stock' })
    const lead = h.lead(chat)
    const s = h.session(chat, lead)
    const last = Date.now() - 51 * MIN
    chat.sessions[lead.id] = { providerSessionId: 'conversation-1' } as Any
    s.items.push({ ...turn({ cacheWrite1h: 500, paid: 'plan' }), ts: last })
    s.state.context = { used: LARGE + 5, window: 1e6 }
    h.convChosen.set(s.key, lead.model || '')
    const rests = (): string[] => h.warm.host.resting().map((r: Resting) => r.key)
    same('warm100: a large conversation at rest is one of them', rests(), [s.key])
    const but = (what: string, change: () => () => void): void => {
      const back = change()
      same(`warm100: not ${what}`, rests(), [])
      back()
    }
    const put = (o: Any, k: string, v: unknown) => () => { const was = o[k]; o[k] = v; return () => { o[k] = was } }
    but('a small one', put(s.state, 'context', { used: LARGE - 5, window: 1e6 }))
    but('one with a message waiting', put(s.state, 'queued', 1))
    but('one whose model was changed since', put(lead, 'model', 'another'))
    but('one with nothing to copy', put(chat.sessions, lead.id, undefined))
    but('when the allowance runs low', put(h.accounts, 'supply', () => ({ state: 'low', until: null })))
    but('when it is used up', put(h.accounts, 'limitedUntil', () => Date.now() + 1000))
    but('a run nobody is watching', put(h.guard, 'unattended', () => true))

    const told: Any[] = []
    let ended = 0
    h.sideRuntime = (_c: Any, _a: Any, host: Any, copy: boolean, key: string) => ({
      send: (i: Any) => { told.push([copy, key, i.text]); host.emit({ type: 'session', sessionId: 'copy', model: 'claude-opus-5-6' }); host.emit({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1, steps: 1, usage: { input: 2, cacheWrite: 70, cacheRead: LARGE, output: 4 } }) },
      dispose: () => { ended++ },
    })
    const rows = s.items.length
    const used = hub.usageLedger(1).length
    await h.warm.look()
    same('warm100: the question goes to a copy, and its program is gone after it', [told, ended], [[[true, `warm:${s.key}`, ASK]], 1])
    same('warm100: nothing is added to the conversation, and what it used is on record', [s.items.length - rows, hub.usageLedger(1).length - used], [0, 1])
    check('warm100: the scripted team never asks by itself', !h.warm.timer)

    // ───────────── the briefing is the same in every folder ─────────────
    h.contextInDemo = true
    // With Git and without are two kinds: only in a repository do tasks get worktrees, and the lead is told what is true.
    const dirs = ['plain-1', 'plain-2', 'repo-1', 'repo-2'].map((n) => path.join(c.work, `warm100-${n}`))
    for (const d of dirs) fs.mkdirSync(d, { recursive: true })
    for (const d of dirs.slice(2)) execFileSync('git', ['init', '-q'], { cwd: d })
    const chats = dirs.map((cwd) => hub.createChat({ cwd, title: 'x' }))
    const mate = h.accounts.accounts.find((x: Any) => x.provider === 'claude' && x.id !== h.lead(chats[0]).id) || h.accounts.accounts.find((x: Any) => x.id !== h.lead(chats[0]).id && x.provider !== 'operator')
    for (const [kind, one, two] of [['without Git', chats[0], chats[1]], ['with Git', chats[2], chats[3]]] as Any[]) {
      for (const coding of [false, true]) same(`warm100: a lead is briefed alike in every folder ${kind}${coding ? ', for code' : ''}`, h.brief(one, h.lead(one), true, coding), h.brief(two, h.lead(two), true, coding))
      same(`warm100: and so is a teammate, ${kind}`, h.brief(one, mate, true), h.brief(two, mate, true))
    }
    same('warm100: a teammate reads the same with Git and without', h.brief(chats[0], mate, true), h.brief(chats[2], mate, true))
    check('warm100: no folder is named in it', chats.every((x: Any) => !h.brief(x, h.lead(x), true, true).includes('warm100-') && !h.brief(x, mate, true).includes('warm100-')))
  } finally {
    hub.dispose()
  }
}
