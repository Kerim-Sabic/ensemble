// The made-up rooms the forty tries are made in, with a real door on them: the checks use it at this computer's inner
// address, the proof (run.ts) at the one it has in its network.
import path from 'node:path'
import { PHONE_LIMITS, PhoneDoor } from '../../src/main/preview/phone'
import type { Results } from '../../src/main/preview/results'
import { RemoteServer } from '../../src/main/remote'
import { computer } from '../checks/phone10'
import { ask, rooms, type Door, type World } from './tries'

export const partsOf = (d: PhoneDoor): Door => ({ host: d.address, port: d.port, path: new URL(d.url).pathname, cookie: d.held })

/** `chats`: the folders `results` was made with, so that one can be taken away. `made`: every door that was opened. */
export async function world(base: string, host: string, results: Results, chats: Map<string, string>): Promise<{ w: World; door: PhoneDoor; open(): Promise<PhoneDoor>; made: PhoneDoor[]; close(): Promise<void> }> {
  const app = new RemoteServer(computer(path.join(base, 'app'), ''))
  app.bind = '127.0.0.1'
  app.wantPort = -1
  await app.setOn(true)
  const own = app.info().port!
  if ((await ask('127.0.0.1', own, '/'))?.status !== 200) throw new Error('The phone page of the app does not answer.')
  const chat = rooms(base)
  const full = path.join(chat, 'site/index.html')
  const made: PhoneDoor[] = []
  const open = async (): Promise<PhoneDoor> => { const d = (await PhoneDoor.open(host, { kind: 'page', title: 'The result', full, bound: chat }))!; made.push(d); return d }
  const byPort = (d: Door): PhoneDoor => made.find((x) => x.port === d.port)!
  const door = await open()
  const early = await open()
  const earlier = partsOf(early)
  early.end('stop')
  let n = 0
  const w: World = {
    base, door: partsOf(door), earlier, own,
    another: async () => partsOf(await open()),
    stop: async (d) => { byPort(d).end('stop') },
    tired: async (d) => { const x = byPort(d); x.seen = Date.now() - PHONE_LIMITS.idleMs - 1; x.beat() },
    chatGone: async () => {
      const id = `gone${++n}`
      chats.set(id, chat)
      await results.show(id, 'main', { path: 'site/index.html', title: 'The result' })
      const r = await results.phones.on(id, results.store.list(id)[0].id)
      if ('error' in r) throw new Error(r.error)
      const u = new URL(r.url)
      const first = await ask(host, Number(u.port), u.pathname)
      const d = { host, port: Number(u.port), path: u.pathname, cookie: /set-cookie: ([^;]+)/i.exec(first!.head)![1] }
      if ((await ask(host, d.port, '/index.html', { Cookie: d.cookie }))?.status !== 200) throw new Error('it was not open')
      chats.delete(id)
      await results.forget(id)
      return d
    },
  }
  return { w, door, open, made, close: async () => { await app.setOn(false) } }
}
