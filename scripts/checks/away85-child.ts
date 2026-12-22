// A move in a process of its own, for the check that ends it in the middle (away85.ts). It is killed by the system at
// the step it is told, so nothing of it gets to tidy up. Demo team only.
import fs from 'node:fs'
import { Hub } from '../../src/main/hub'
import type { Attachment, Item } from '../../src/shared/types'

export interface MoveOrder { dataDir: string; work: string; out: string; clip: string; step: string; waiting: boolean; text: string; send?: boolean }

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
  const hub = new Hub({ dataDir: o.dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} })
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
  if (o.send) hub.send({ chatId: there.id, to: lead.id, text: got.text, attachments: got.files, moves: [got.id] })
  // Not killed: the check says so.
  fs.writeSync(1, 'finished\n')
  process.exit(0)
})().catch((e) => {
  fs.writeSync(1, `failed ${(e as Error).stack}\n`)
  process.exit(1)
})
