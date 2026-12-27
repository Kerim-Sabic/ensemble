// The phone's view of a finished job: what was made, as one still picture or a few lines, and nothing more. No path, no
// page, no way to ask for a file; small enough for the relay; and the same thing above every OK it asks for.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { REMOTE_LIMITS, RemoteServer, type RemoteHub, type RemoteThing } from '../../src/main/remote'
import { thingOf, type Thing } from '../../src/shared/thing'
import type { Bootstrap, Chat, Item } from '../../src/shared/types'

export const NOW = Date.now()
const chat = (id: string, title: string, ago: number): Chat => ({ id, title, cwd: path.join(os.tmpdir(), 'storefront'), createdAt: NOW - ago, updatedAt: NOW - ago, permission: 'auto', sessions: {}, folderId: null }) as unknown as Chat

/** A computer with a finished page, a report and an agent that waits for an OK. No model, no network, nothing real. */
export function computer(dataDir: string, look: string): RemoteHub & { asked: string[] } {
  const chats = [chat('page1', 'Pricing page', 60_000), chat('ask1', 'Put the page online', 5_000), chat('doc1', 'Ferry report', 900_000), chat('none1', 'Tidy up', 1_900_000)]
  const row = (id: string, ts: number, rest: object): Item => ({ id, ts, ...rest }) as Item
  const items: Record<string, Item[]> = {
    page1: [row('u', NOW - 90_000, { kind: 'user', text: 'Add a pricing page with a checkout flow.' }), row('a', NOW - 60_000, { kind: 'assistant', text: 'The pricing page is built and the tests pass. Yearly prices are 20 % lower.' }), row('t', NOW - 60_000, { kind: 'turn', status: 'done', durationMs: 30_000 })],
    ask1: [row('u', NOW - 9_000, { kind: 'user', text: 'Put the pricing page online.' }), row('p', NOW - 5_000, { kind: 'permission', requestId: 'r1', toolName: 'Bash', title: 'Publish the pricing page to storefront.example', status: 'pending' })],
    doc1: [row('u', NOW - 990_000, { kind: 'user', text: 'Write a report about the ferries.' }), row('a', NOW - 900_000, { kind: 'assistant', text: 'The report compares three lines.' })],
    none1: [row('u', NOW - 1_990_000, { kind: 'user', text: 'Tidy up.' }), row('p', NOW - 1_900_000, { kind: 'permission', requestId: 'r2', toolName: 'Bash', title: 'Delete 3 folders', status: 'pending' })],
  }
  const base = { busy: false, since: NOW - 90_000, ended: NOW - 60_000, status: 'done' as const, request: '', files: [], checks: [], review: 0 }
  const page = { id: 'pp', chatId: 'page1', kind: 'page' as const, title: 'Pricing page', full: path.join(dataDir, 'site', 'pricing.html'), at: NOW - 60_000, from: 'found' as const, version: 1, versions: [{ v: 1, at: NOW - 60_000, look, looked: NOW, found: [] }] }
  const things: Record<string, Thing | null> = {
    page1: thingOf({ ...base, chatId: 'page1', chat: 'Pricing page', said: 'Three plans, with yearly prices.', shown: [page] as never }),
    ask1: thingOf({ ...base, chatId: 'ask1', chat: 'Put the page online', said: '', busy: true, shown: [page] as never }),
    doc1: { ...thingOf({ ...base, chatId: 'doc1', chat: 'Ferry report', said: 'It compares three lines.', shown: [{ ...page, id: 'dd', kind: 'document', title: 'Ferry report', full: path.join(dataDir, 'ferry.md'), versions: [] }] as never })!, sheet: [{ t: 'h', s: 'Ferries between the islands' }, { t: 'p', s: 'Three lines sail all year. The catamaran is the fastest, the car ferry the cheapest.' }, { t: 'li', s: 'Split to Supetar: 50 minutes' }, { t: 'li', s: 'Split to Hvar: 65 minutes' }] },
    none1: null,
  }
  const lead = { id: 'main', name: 'Main' } as never
  const asked: string[] = []
  return {
    asked,
    dataDir,
    chats: new Map(chats.map((c) => [c.id, c])),
    bootstrap: () => ({ states: ['ask1', 'none1'].map((chatId) => ({ chatId, accountId: 'main', phase: 'waiting', activity: 'Waiting for your OK' })), accounts: [{ id: 'main', name: 'Main' }], settings: {}, env: {} }) as unknown as Bootstrap,
    lead: () => lead,
    openChat: (id) => ({ chat: chats.find((c) => c.id === id)!, items: { main: items[id] || [] }, tasks: [], states: ['ask1', 'none1'].includes(id) ? ([{ chatId: id, accountId: 'main', phase: 'waiting', activity: 'Waiting for your OK' }] as never) : [] }),
    steer: () => 'sent',
    stop: async () => undefined,
    respondPermission: (id, d) => void asked.push(`${id}:${d}`),
    respondQuestion: () => undefined,
    resumeChat: async () => '',
    createChat: () => chats[0],
    things: { one: async (id) => things[id] ?? null },
  }
}

export default async (c: Ctx): Promise<void> => {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-phone10-'))
  const look = path.join(dir, 'look.jpg')
  fs.writeFileSync(look, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(9000, 7)]))
  const server = new RemoteServer(computer(dir, look))
  server.bind = '127.0.0.1'
  server.wantPort = -1
  try {
    await server.setOn(true)
    const at = `http://127.0.0.1:${server.info().port}`
    const pair = await fetch(`${at}/api/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: server.pair().pairing!.code, name: 'Phone' }) })
    const { token } = (await pair.json()) as { token: string }
    const ask = async (p: string, init: RequestInit = {}): Promise<{ status: number; text: string; thing?: RemoteThing | null }> => {
      const r = await fetch(at + p, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) } })
      const text = await r.text()
      return { status: r.status, text, thing: (JSON.parse(text) as { thing?: RemoteThing | null }).thing }
    }
    const page = await ask('/api/chat/page1/thing')
    same('phone10: a finished page comes as its picture, a sentence and one step', [page.status, page.thing?.headline, page.thing?.line, page.thing?.step.label, page.thing?.picture?.slice(0, 23)], [200, 'Your pricing page is ready', 'Three plans, with yearly prices.', 'Change something', 'data:image/jpeg;base64,'])
    const own = [dir, dir.replace(/\\/g, '\\\\'), 'pricing.html', 'look.jpg', 'shownId']
    check('phone10: no path and no name of a file goes along', !own.some((x) => page.text.includes(x)), own.filter((x) => page.text.includes(x)).join())
    const doc = await ask('/api/chat/doc1/thing')
    same('phone10: a paper comes as its first lines', [doc.thing?.picture, doc.thing?.sheet?.map((l) => l.t).join()], [undefined, 'h,p,li,li'])
    same('phone10: nothing is nothing, and an unknown chat is refused', [(await ask('/api/chat/none1/thing')).thing, (await ask('/api/chat/nobody/thing')).status], [null, 404])
    same('phone10: it can only be read, and only by a paired phone', [(await ask('/api/chat/page1/thing', { method: 'POST', body: '{}' })).status, (await fetch(`${at}/api/chat/page1/thing`)).status], [405, 401])
    fs.writeFileSync(look, Buffer.alloc(REMOTE_LIMITS.picture + 1, 7))
    same('phone10: a picture too large for the relay stays at home, the words still come', [(await ask('/api/chat/page1/thing')).thing?.picture, (await ask('/api/chat/page1/thing')).thing?.headline], [undefined, 'Your pricing page is ready'])
    const html = await (await fetch(`${at}/`)).text()
    check('phone10: the page shows pictures only as part of an answer or its own, never from elsewhere', /img-src[^;]*data:/.test(String((await fetch(`${at}/`)).headers.get('content-security-policy'))) && !/img-src[^;]*https?:/.test(String((await fetch(`${at}/`)).headers.get('content-security-policy'))))
    // Every place that draws an approval puts what it is about above the buttons.
    const cards = html.split('\n').filter((l) => /aboutOf\(/.test(l) && !/function aboutOf/.test(l)).length
    check('phone10: every card that asks for an OK shows what it is about', cards >= 2, `${cards} places`)
  } finally {
    await server.setOn(false)
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
