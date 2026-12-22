// A move in a process of its own, for the check that ends it in the middle (away85.ts). It is killed by the system at
// the step it is told, so nothing of it gets to tidy up. Demo team only.
import fs from 'node:fs'
import { Hub } from '../../src/main/hub'
import type { Attachment, Item } from '../../src/shared/types'

export interface MoveOrder { dataDir: string; work: string; out: string; clip: string; step: string; waiting: boolean; text: string; send?: boolean; /** Another moved message joined with it in the draft that is sent, by id. */ twin?: string; /** Sent behind other work, and taken back again before it was read. */ back?: boolean; /** After the move: earlier starts found the draft in the window. */ arrived?: boolean; /** Then these are deleted, one after another. */ remove?: ('here' | 'there')[]; /** Then it is sent into a chat made for it just now. */ fresh?: boolean; /** Only starts, on what an earlier one left behind. */ start?: boolean }

const o = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as MoveOrder
const until = async (test: () => boolean): Promise<void> => {
  const end = Date.now() + 20_000
  while (!test()) {
    if (Date.now() > end) throw Error('waited too long')
    await new Promise((r) => setTimeout(r, 15))
  }
}
const die = (): void => {
  fs.writeSync(1, 'killed\n')
  process.kill(process.pid, 'SIGKILL')
}
void (async () => {
  let last = ''
  const hub: Hub = new Hub({
    dataDir: o.dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {},
    // The deletion is on disk, and the window has not heard of it yet.
    emit: (ev) => {
      if (o.step !== 'removed' || ev.type !== 'chat-removed' || ev.chatId !== last) return
      hub.saveChats.flush()
      die()
    },
  })
  if (o.start) {
    hub.moveStep = (s) => void (s === o.step && die())
    await hub.start()
    fs.writeSync(1, 'finished\n')
    process.exit(0)
  }
  await hub.start()
  for (const c of await hub.accounts.discover()) if (c.signedIn) hub.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
  await hub.accounts.refresh()
  const lead = hub.lead()!
  const here = hub.createChat({ cwd: o.work, title: 'Cover pictures' })
  const there = hub.createChat({ cwd: o.work, title: 'Pricing page' })
  fs.writeFileSync(o.out, JSON.stringify({ here: here.id, there: there.id, lead: lead.id }))
  const rows = (): Item[] => hub.openChat(here.id).items[lead.id] || []
  const files: Attachment[] = [{ path: o.clip, name: 'notes.txt', kind: 'file' }]
  if (o.waiting) {
    hub.send({ chatId: here.id, to: lead.id, text: 'Say hello in one short line' })
    await until(() => !!hub.sessions.get(`${here.id}:${lead.id}`)?.busy)
  }
  hub.send({ chatId: here.id, to: lead.id, text: o.text, attachments: files })
  const row = rows().find((i) => i.kind === 'user' && i.text === o.text)!
  if (!o.waiting) await until(() => hub.tasksOf(here.id).some((t) => t.status === 'running'))
  hub.moveStep = (s) => void (s === o.step && die())
  const got = await hub.moveMessage(here.id, lead.id, row.id, there.id)
  if (o.step === 'returned') die()
  fs.writeFileSync(o.out, JSON.stringify({ here: here.id, there: there.id, lead: lead.id, move: got.id }))
  if (o.arrived) hub.moves.drop([got.id])
  const ids = { here: here.id, there: there.id }
  last = o.remove?.length ? ids[o.remove[o.remove.length - 1]] : ''
  // As in the app, where the lists are saved well before anyone deletes a chat.
  if (last || o.fresh) hub.saveChats.flush()
  for (const which of o.remove || []) await hub.deleteChat(ids[which])
  if (o.fresh) {
    const made = hub.createChat({ cwd: o.work, title: 'Made for it' })
    fs.writeFileSync(o.out, JSON.stringify({ here: here.id, there: made.id, lead: lead.id }))
    hub.send({ chatId: made.id, to: lead.id, text: got.text, attachments: got.files, moves: [got.id] })
    die()
  }
  if (o.back) {
    hub.send({ chatId: there.id, to: lead.id, text: 'Say hello in one short line' })
    await until(() => !!hub.sessions.get(`${there.id}:${lead.id}`)?.busy)
  }
  if (o.send) hub.send({ chatId: there.id, to: lead.id, text: got.text, attachments: got.files, moves: [got.id, ...(o.twin ? [o.twin] : [])] })
  if (o.back) hub.takeBack(there.id, lead.id, hub.openChat(there.id).items[lead.id].find((i) => i.kind === 'user' && i.text === o.text)!.id)
  if (o.step === 'handed') die()
  // Not killed: the check says so.
  fs.writeSync(1, 'finished\n')
  process.exit(0)
})().catch((e) => {
  fs.writeSync(1, `failed ${(e as Error).stack}\n`)
  process.exit(1)
})
