import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { ConnectorStore, allTools, safeError, type ConnectFn, type ToolLister } from '../../src/main/connectors'
import { NeedsSignIn } from '../../src/main/connector-auth'
import type { Account } from '../../src/shared/types'

// Connector tests that hold up with many accounts and connections changing under them: every page
// of tools, one test per connector at a time, nothing written over a newer connection, errors that
// never carry a secret. Fakes only: no network, no real sign-in.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-mcp57-'))
  const later = (): { promise: Promise<void>; open(): void } => {
    let open = (): void => undefined
    const promise = new Promise<void>((r) => (open = r))
    return { promise, open }
  }
  const pages = (list: string[][], o: { gate?: Promise<void>; closed?: { n: number } } = {}): ToolLister => ({
    async listTools(p) {
      if (o.gate) await o.gate
      const i = p?.cursor ? Number(p.cursor) : 0
      return { tools: list[i].map((name) => ({ name })), nextCursor: i + 1 < list.length ? String(i + 1) : undefined }
    },
    async close() {
      if (o.closed) o.closed.n++
    },
  })
  try {
    // ----- every page, within bounds -----
    same('all pages are read, duplicates once', await allTools(pages([['render_video', 'list_assets'], ['upload_clip'], ['list_assets', 'export_film']])), { tools: ['render_video', 'list_assets', 'upload_clip', 'export_film'], more: false })
    const loop: ToolLister = { listTools: async () => ({ tools: [{ name: 'a' }], nextCursor: 'same' }), close: async () => undefined }
    same('a server that repeats its cursor is stopped, and the list is marked partial', await allTools(loop), { tools: ['a'], more: true })
    let calls = 0
    const endless: ToolLister = { listTools: async () => ({ tools: [{ name: `t${calls}` }], nextCursor: `c${++calls}` }), close: async () => undefined }
    const capped = await allTools(endless, 5, 100)
    same('pages are bounded', [calls, capped.tools.length, capped.more], [5, 5, true])
    same('tools are bounded', (await allTools(pages([Array.from({ length: 30 }, (_, i) => `tool_${i}`)]), 50, 10)).tools.length, 10)
    same('an exact last page is complete', await allTools(pages([['film', 'edit']]), 1, 2), { tools: ['film', 'edit'], more: false })

    // ----- the store, with a fake connection -----
    const store = new ConnectorStore(dir)
    // Real SDK transport with a local two-page fixture. No sign-in or network.
    const child = `
      require('node:readline').createInterface({input:process.stdin}).on('line', line => {
        const { id, method, params } = JSON.parse(line)
        if (id === undefined) return
        const second = params?.cursor === 'next'
        const result = method === 'initialize'
          ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: {name:'studio',version:'1'} }
          : { tools: [{name: second ? 'check_audio' : 'render', inputSchema: {type:'object'}}], nextCursor: second ? undefined : 'next' }
        console.log(JSON.stringify({jsonrpc:'2.0',id,result}))
      })`
    const local = store.put({ source: 'custom', name: 'Local Studio', spec: { kind: 'stdio', command: process.execPath, args: ['-e', child] } })
    store.testMs = 10000
    const connected = await store.test(local.id)
    same('the real client reads both pages from a local program', [connected.ok, connected.tools, connected.error], [true, ['render', 'check_audio'], undefined])
    store.remove(local.id)
    store.testMs = 90000
    const conn = store.put({ source: 'custom', name: 'Northwind Media', spec: { kind: 'http', url: 'https://media.northwind.example/mcp' } })
    let connects = 0
    const gate = later()
    const closed = { n: 0 }
    store.connect = (async () => {
      connects++
      return pages([['render_video'], ['export_film']], { gate: gate.promise, closed })
    }) as ConnectFn
    const a = store.test(conn.id)
    const b = store.test(conn.id)
    gate.open()
    const [ra, rb] = await Promise.all([a, b])
    same('two tests at once share one connection and one result', [connects, ra === rb, ra.tools], [1, true, ['render_video', 'export_film']])
    check('the result is saved and the connection closed', store.all()[0].test?.ok === true && closed.n === 1)
    store.connect = async () => loop
    check('the window can distinguish partial discovery', (await store.test(conn.id)).partial)

    // An edit while a test runs: the old result is not written over the new connection.
    const slow = later()
    store.connect = (async () => pages([['old_tool']], { gate: slow.promise })) as ConnectFn
    const stale = store.test(conn.id)
    store.put({ source: 'custom', id: conn.id, name: 'Northwind Media', spec: { kind: 'http', url: 'https://media2.northwind.example/mcp' } })
    slow.open()
    const sr = await stale
    check('a test of the old connection is not saved after an edit, and says so', store.all()[0].test === undefined && !sr.ok && /changed while it was being tried/.test(sr.error || ''), JSON.stringify(sr))
    // A test after the edit is a new one, not the old one shared.
    store.connect = (async () => pages([['new_tool']])) as ConnectFn
    same('a test after the edit tries the new connection', (await store.test(conn.id)).tools, ['new_tool'])

    // Removed while a test runs: nothing is written back.
    const gone = store.put({ source: 'custom', name: 'Harbor Audio Stems', spec: { kind: 'stdio', command: 'harbor-stems' } })
    const hold = later()
    store.connect = (async () => pages([['stems']], { gate: hold.promise })) as ConnectFn
    const removed = store.test(gone.id)
    store.remove(gone.id)
    hold.open()
    const rr = await removed
    check('a removed connector gets no result written back', !store.all().some((x) => x.id === gone.id) && !rr.ok && /no longer exists/.test(rr.error || ''), JSON.stringify(rr))

    // ----- time limit: the timer goes, and a late connection is closed -----
    store.testMs = 60
    const lateClose = { n: 0 }
    store.connect = (async () => {
      await new Promise((r) => setTimeout(r, 150))
      return pages([['x']], { closed: lateClose })
    }) as ConnectFn
    const timed = await store.test(conn.id)
    await new Promise((r) => setTimeout(r, 200))
    check('a test that runs out of time says so, and a connection arriving later is closed', !timed.ok && /did not answer within/.test(timed.error || '') && lateClose.n === 1, JSON.stringify(timed))
    const hungClose = { n: 0 }
    store.connect = (async () => pages([['x']], { gate: new Promise(() => undefined), closed: hungClose })) as ConnectFn
    await store.test(conn.id)
    check('a connection that hangs while listing is closed at the time limit', hungClose.n === 1)
    store.testMs = 90_000

    // ----- errors carry no secrets -----
    const keyed = store.put({ source: 'custom', name: 'Ada Captions', spec: { kind: 'http', url: 'https://captions.example/mcp', headers: { 'X-Api-Key': 'cap-live-7f3a9b2c41d0' } } })
    store.connect = (async () => {
      throw new Error('connect ECONNRESET https://captions.example/mcp?key=cap-live-7f3a9b2c41d0&sig=abc while sending X-Api-Key cap-live-7f3a9b2c41d0')
    }) as ConnectFn
    const er = await store.test(keyed.id)
    check('a failure message keeps its meaning and loses the key', !er.ok && /ECONNRESET/.test(er.error || '') && !/cap-live-7f3a9b2c41d0|sig=abc/.test(er.error || ''), er.error)
    same('safeError hides bearer tokens, address queries and key-shaped strings', safeError('401 Bearer eyJhbGciOiJIUzI1NiJ9.payload at https://x.example/a?token=zzz and key sk_9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d'), '401 Bearer [hidden] at https://x.example/a?[hidden] and key [hidden]')

    // ----- sign-ins and renewals that finish after a change are dropped -----
    const online = store.put({ source: 'custom', name: 'Northwind Studio', spec: { kind: 'http', url: 'https://studio.northwind.example/mcp' } })
    const seal = (st: unknown): string => `plain:${JSON.stringify(st)}`
    store.all().find((x) => x.id === online.id)!.oauth = seal({ tokens: { access_token: 'tok-old', refresh_token: 'r-old' } })
    const renewGate = later()
    store.renewer = (async (_url: string, _st: unknown, save: (s: unknown) => void) => {
      await renewGate.promise
      save({ tokens: { access_token: 'tok-new', refresh_token: 'r-new' } })
      return true
    }) as never
    let postRefresh = 0
    store.connect = async () => { postRefresh++; return pages([['studio']]) }
    const during = store.test(online.id)
    store.signOut(online.id)
    renewGate.open()
    await during
    same('no connection starts after sign-out during a renewal', postRefresh, 0)
    check('a renewal that finishes after a sign-out does not sign it back in', store.all().find((x) => x.id === online.id)!.oauth === undefined)
    store.all().find((x) => x.id === online.id)!.oauth = seal({ tokens: { access_token: 'tok-a', refresh_token: 'r-a' } })
    const rGate = later()
    store.renewer = (async (_u: string, _s: unknown, save: (s: unknown) => void) => {
      await rGate.promise
      save({ tokens: { access_token: 'tok-b' } })
      return true
    }) as never
    const all = store.renewAll()
    store.put({ source: 'custom', id: online.id, name: 'Northwind Studio', spec: { kind: 'http', url: 'https://studio2.northwind.example/mcp' } })
    rGate.open()
    same('renewAll does not save a token for an address that has since changed, nor report a change', [await all, store.all().find((x) => x.id === online.id)!.oauth], [false, undefined])
    store.all().find((x) => x.id === online.id)!.oauth = seal({ tokens: { access_token: 'tok-c' } })
    store.renewer = (async () => {
      throw new NeedsSignIn()
    }) as never
    await store.renewAll()
    check('a sign-in that ran out is marked for the window', store.all().find((x) => x.id === online.id)!.test?.needsSignIn === true)
    store.testMs = 20
    const hung = later()
    let rotations = 0
    store.renewer = async () => { rotations++; await hung.promise; return false }
    const timeout = await store.test(online.id)
    // A timed-out caller leaves the issuer's token rotation in flight. Join
    // it explicitly before installing a different fake for the next check.
    const completing = store.renewAll()
    hung.open()
    same('timed-out tests still share the pending rotation with background renewal', [await completing, rotations], [false, 1])
    check('the time limit covers sign-in renewal too', !timeout.ok && /did not answer/.test(timeout.error || '') && postRefresh === 0)
    store.renewer = async (_url, state, save) => { save({ ...state, redirect: 'https://studio.example/return' }); return true }
    const scopes: unknown[] = []
    await store.renewAll(scope => scopes.push(scope))
    same('renewal identifies only changed connector scopes', scopes, ['all'])

    // ----- scoping is unchanged -----
    const scoped = store.put({ source: 'custom', name: 'Harbor Audio Voices', spec: { kind: 'stdio', command: 'voices' }, accounts: ['acc-ada'] })
    const ada = { id: 'acc-ada' } as Account
    const other = { id: 'acc-other' } as Account
    check('a connector scoped to one account goes to that account only', !!store.forClaude(ada)[scoped.slug] && !store.forClaude(other)[scoped.slug] && !!store.forCodex(ada)[scoped.slug] && !store.forCodex(other)[scoped.slug])
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
