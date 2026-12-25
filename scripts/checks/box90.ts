import type { Item } from '../../src/shared/types'
import { leftOf } from '../../src/shared/timebox'
import { runsOf, stretchesOf } from '../../src/shared/worktime'
import { statusOf } from '../../src/renderer/src/components/team/model'
import { hasBox } from '../../src/renderer/src/components/chat/drafts'
import { NO_EXTRAS, readyLabel, READY_IN } from '../../src/renderer/src/components/chat/composer/extras'
import { build } from '../../src/renderer/src/components/chat/blocks'
import { settle } from '../../src/renderer/src/components/chat/settle'
import type { Ctx } from './ctx'

// The message box and the time the person gives: what is kept with a draft, what the message shows of it, what is left
// of the time, and an agent whose reply is over while something it started still runs. Every name is invented.
const MIN = 60_000

export default async function box90(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── what is left of the time ─────────────
  const box = { from: 0, at: 20 * MIN }
  same('time left: in whole minutes, the last fifth stands out, and over is said as over', [0, 5.5, 16, 19.5, 20, 23.2, 200].map((m) => { const l = leftOf(box, m * MIN); return `${l.text}/${l.tone}` }),
    ['20 min left/plenty', '15 min left/plenty', '4 min left/near', '1 min left/near', 'Time is up/over', '3 min over/over', '3 h over/over'])
  same('time left: hours once minutes get long', [leftOf({ from: 0, at: 90 * MIN }, 0).text, leftOf({ from: 0, at: 89 * MIN }, 0).text], ['1.5 h left', '89 min left'])

  // ───────────── the draft keeps what was chosen ─────────────
  const draft = (extras: object): boolean => hasBox({ text: '', attachments: [], extras: { ...NO_EXTRAS, ...extras } })
  same('draft: a time or a speed chosen before a word is typed is kept, nothing chosen is not', [draft({ readyIn: 20 }), draft({ pace: 'fast' }), draft({})], [true, true, false])
  same('draft: each time on offer is said as it is offered, any other in minutes or hours', [...READY_IN.filter((r) => r.minutes).map((r) => readyLabel(r.minutes!)), readyLabel(30), readyLabel(150)], ['10 min', '20 min', '45 min', '1.5 h', '30 min', '2.5 h'])

  // ───────────── the message says by when, and follows a change ─────────────
  const { hub } = await c.freshHub('box90')
  try {
    const lead = hub.accounts.accounts[0]
    const other = hub.accounts.accounts[1]
    const chat = hub.createChat({ cwd: c.work })
    const said = (who: string): Extract<Item, { kind: 'user' }>[] => (hub.openChat(chat.id).items[who] || []).filter((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user')
    const about = (ts: number | undefined, min: number): boolean => !!ts && Math.abs(ts - Date.now() - min * MIN) < 5000
    hub.send({ chatId: chat.id, to: lead.id, text: 'Add a pricing page', readyIn: 20 })
    check('message: it shows by when it was asked for', about(said(lead.id)[0]?.readyBy, 20) && said(lead.id)[0].readyBy === chat.timeBox?.at, String(said(lead.id)[0]?.readyBy))
    hub.setTimeBox(chat.id, 45)
    check('message: more time while the work runs shows there too', about(said(lead.id)[0].readyBy, 45) && said(lead.id)[0].readyBy === chat.timeBox?.at)
    hub.setTimeBox(chat.id, null)
    same('message: and with the limit off it shows none', [said(lead.id)[0].readyBy, chat.timeBox?.ended], [0, 'cleared'])
    hub.send({ chatId: chat.id, to: other.id, text: 'Look over the checkout', readyIn: 10 })
    check('message: a time given to one teammate is its own, not the chat’s', about(said(other.id)[0]?.readyBy, 10) && chat.timeBox?.ended === 'cleared')
    await hub.stop(chat.id)
  } finally {
    await hub.dispose()
  }

  // ───────────── the end of the work, against that time ─────────────
  const T = 1_800_000_000_000
  let n = 0
  const row = (rest: object, at: number): Item => ({ id: `b${++n}`, ts: T + at, ...rest }) as Item
  const ends = (items: Item[], busy = false): unknown[] => [...settle(build(items).blocks, { busy, going: new Set(), hand: new Map(), may: new Set(), fresh: true, free: true, prev: new Map() }).ends.values()].map((e) => [e.interim, e.from - T, e.due ? e.due - T : 0])
  const work = [row({ kind: 'user', text: 'Do it', readyBy: T + 20 * MIN }, 0), row({ kind: 'assistant', text: 'Done.' }, 5 * MIN), row({ kind: 'turn', status: 'done', durationMs: 5 * MIN }, 5 * MIN)]
  same('end: it knows when the work was wanted', ends(work), [[false, 0, 20 * MIN]])
  same('end: nothing is said of time where none was given', ends([row({ kind: 'user', text: 'Do it' }, 0), row({ kind: 'turn', status: 'done', durationMs: 9000 }, 9000)]), [[false, 0, 0]])

  // ───────────── a reply that is over while a command of its own still runs ─────────────
  const resting = { chatId: 'c', accountId: 'a', phase: 'idle', waitsFor: [{ what: 'npm test', since: T + 4 * MIN }] } as never
  const lane = stretchesOf(work, resting, T + 8 * MIN)
  same('waiting: the time after the reply is drawn as waiting, and says for what', lane.slice(-1).map((s) => [s.kind, s.text, (s.from - T) / MIN, (s.to - T) / MIN, s.live]), [['wait', 'Waiting for npm test', 5, 8, true]])
  same('waiting: the piece of work is still under way', runsOf({ a: work }, { a: resting }, [], T + 8 * MIN).map((r) => [r.live, (r.to - T) / MIN]), [[true, 8]])
  const later = [...work, row({ kind: 'assistant', text: 'All 87 pass.' }, 31 * MIN), row({ kind: 'turn', status: 'done', durationMs: MIN }, 31 * MIN)]
  same('waiting: what the agent did once the command had ended belongs to the same piece of work', runsOf({ a: later }, {}, [], T + 40 * MIN).map((r) => [r.live, (r.to - T) / MIN]), [[false, 31]])
  const asked = [...work, row({ kind: 'user', text: 'Now the docs' }, 30 * MIN), row({ kind: 'turn', status: 'done', durationMs: MIN }, 31 * MIN)]
  same('waiting: a new message still begins a new one', runsOf({ a: asked }, {}, [], T + 40 * MIN).length, 2)
  same('waiting: the team view says it is at work, unless it has a problem or is signed out', [statusOf({ id: 'a' } as never, resting, undefined, false), statusOf({ id: 'a' } as never, resting, undefined, true), statusOf({ id: 'a' } as never, { ...(resting as object), phase: 'error' } as never, undefined, false)], ['working', 'off', 'problem'])
}
