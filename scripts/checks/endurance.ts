import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { readJson } from '../../src/main/util'
import type { Chat, Item } from '../../src/shared/types'
import type { Pending } from '../../src/main/session'
import type { Ctx } from './ctx'

// Reopen a real demo profile, with the last reply still in progress. Capture
// what reaches the provider boundary so a duplicate can't hide in the UI.
export default async function endurance(c: Ctx): Promise<void> {
  const { hub, dataDir } = await c.freshHub('endurance')
  const to = hub.lead()!.id
  const chat = hub.createChat({ cwd: c.work })
  const typed = hub.createChat({ cwd: c.work })
  const boundary = hub.createChat({ cwd: c.work })
  const watch = hub.createChat({ cwd: c.work })
  const icon = path.resolve('build/icon.png')
  const missing = path.join(dataDir, 'expired.png')
  const send = (chatId: string, text: string): void => { hub.send({ chatId, to, text }) }
  try {
    const s = hub['session'](watch, hub.lead()!)
    s.enqueue = () => {}
    hub.auto.addLoop(watch, { prompt: 'Check the demo', every: 60000, maxRuns: 1 })
    c.same('overnight: the final attempt is charged on disk before dispatch',
      readJson<Chat[]>(path.join(dataDir, 'chats.json'), []).find(row => row.id === watch.id)?.loops?.[0].runs, 1)
    for (const { id } of [chat, typed, boundary]) {
      send(id, 'Northwind draft')
      hub.send({ chatId: id, to, text: 'Keep the figures', attachments: [
        { name: 'icon.png', path: icon, kind: 'image' },
        { name: 'expired.png', path: missing, kind: 'image' },
      ] })
      send(id, 'Discarded request')
      const rows = hub.openChat(id).items[to]
      const item = rows.find(i => i.kind === 'user' && i.text === 'Discarded request')!
      c.check('restart: take back a queued request', hub.dequeue(id, to, item.id))
      const snapshot = readJson<Item[]>(path.join(dataDir, 'chats', id, to + '.json'), [])
      c.check('restart: the withdrawal reached disk before acknowledgement',
        snapshot.some(i => i.id === item.id && i.kind === 'user' && i.withdrawn))
      c.check('restart: a fast exit can find the conversation immediately',
        readJson<Record<string, string[]>>(path.join(dataDir, 'running.json'), {})[id]?.includes(to))
    }
    // A queued row can precede the previous reply's closing row on disk.
    hub['session'](boundary, hub.lead()!).emit({ type: 'turn-end', status: 'done', resultText: 'Draft ready', durationMs: 1 })
  } finally {
    const closing = hub.dispose()
    c.check('restart: duplicate shutdown requests share one close', hub.dispose() === closing)
    await closing
  }

  const h = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
  await h.start()
  h.auto.dispose() // Drive the ticks ourselves.
  try {
    const lead = h.lead()!
    const index = readJson<Chat[]>(path.join(dataDir, 'chats.json'), [])
    const disk = readJson<Item[]>(path.join(dataDir, 'chats', chat.id, lead.id + '.json'), [])
    c.check('restart: a second exit at startup keeps the offer and the chat index',
      index.find(row => row.id === chat.id)?.recovery?.agents.includes(to) &&
      disk.some(i => i.kind === 'notice' && i.action?.kind === 'resume' && !i.action.done))
    for (const { id } of [chat, typed, boundary]) {
      const current = h.chats.get(id)!
      const received: Pending[] = []
      h['session'](current, lead).enqueue = p => { received.push(p) }
      c.check('restart: the user is offered a choice', !!current.recovery)
      if (id === typed.id) h.send({ chatId: id, to, text: 'Continue please' })
      else await h.resumeChat(id)
      await h.resumeChat(id)
      const text = received.map(p => p.text).join('\n')
      c.check('restart: the last chat edit is never reported as a crash time', text.includes('running jobs') && !text.includes('closed unexpectedly at'))
      c.same('restart: only surviving images are sent, and the lost one is identified',
        [received[0]?.images, text.includes('expired.png (unavailable after restart)')], [[icon], true])
      const words = text.match(/Northwind draft|Keep the figures|Discarded request|Continue please/g) || []
      c.same('restart: accepted inputs arrive once in order and withdrawn words stay out', [received.length, ...words],
        [1, ...(id === boundary.id ? [] : ['Northwind draft']), 'Keep the figures', ...(id === typed.id ? ['Continue please'] : [])])
    }
    const saved = h.chats.get(watch.id)!
    const last = saved.loops![0]
    let calls = 0
    const session = h['session'](saved, lead)
    session.enqueue = p => {
      calls++
      p.onDone?.({ type: 'turn-end', status: 'error', error: 'offline', resultText: '', durationMs: 1 })
    }
    const tick = (): void => h.auto['tick']()
    if (last.status === 'active') last.nextAt = Date.now() - 1
    tick()
    c.same('overnight: interruption during the last allowed run gives no extra run on restart', [last.runs, calls], [1, 0])
    calls = 0
    const failed = h.auto.addLoop(saved, { prompt: 'Read the demo', every: 60000, maxRuns: 1 })
    if (failed.status === 'active') failed.nextAt = Date.now() - 1
    tick()
    c.same('overnight: a failed last attempt does not buy another run', [failed.runs, calls], [1, 1])
    h.auto.runLoop(saved, failed.id)
    c.same('overnight: Run now authorizes one more attempt and keeps the cap', [failed.runs, failed.maxRuns, failed.status], [2, 2, 'done'])
    // One run every five minutes for twelve hours, advancing due times
    // without sleeping. Two scheduler passes per interval must agree.
    calls = 0
    session.enqueue = p => {
      calls++
      p.onDone?.({ type: 'turn-end', status: 'done', resultText: 'No change', durationMs: 1 })
    }
    const loop = h.auto.addLoop(saved, { prompt: 'Review stock', every: 300000, maxRuns: 144 }, false)
    for (let n = 0; n < 150; n++) {
      if (loop.status === 'active') loop.nextAt = Date.now() - 1
      tick()
      tick()
    }
    c.same('overnight: 144 periods, no doubled runs or work beyond the budget', [loop.status, loop.runs, calls], ['done', 144, 144])
  } finally {
    await h.dispose()
  }
}
