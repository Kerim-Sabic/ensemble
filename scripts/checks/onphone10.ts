// "On my phone": one result opened for a phone in the same network. The forty tries to reach anything else
// (scripts/atphone/tries.ts, written before it was built) over bare connections, the twenty results (results.ts) file by
// file, what ends it, and what Windows' own rules mean. Everything at this computer's inner address: no other device, no
// question of a firewall. How fast it opens, and in a real browser, is held by scripts/visual/onphone10.mjs.
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { nearby } from '../../src/main/near'
import { wallOf } from '../../src/main/preview/firewall'
import { PHONE_LIMITS } from '../../src/main/preview/phone'
import { Belongs } from '../../src/main/preview/phone-files'
import { Results } from '../../src/main/preview/results'
import type { HubEvent } from '../../src/shared/types'
import { ask, through, TRIES } from '../atphone/tries'
import { put, twenty } from '../atphone/results'
import { partsOf, world } from '../atphone/world'

const HERE = '127.0.0.1'
const temp = (): string => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'onphone10-')))
const clear = (dir: string): void => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
/** Somebody answers at this port. */
const listens = (port: number): Promise<boolean> => new Promise((done) => {
  const s = net.connect({ host: HERE, port })
  s.on('connect', () => { s.destroy(); done(true) })
  s.on('error', () => done(false))
})
type Ev = HubEvent & { type: 'phone' }

export default async ({ check, same, until, pause }: Ctx): Promise<void> => {
  const was = process.env.ENSEMBLE_PHONE_BIND
  process.env.ENSEMBLE_PHONE_BIND = HERE
  const base = temp()
  const told: Ev[] = []
  const chats = new Map<string, string>()
  const results = new Results({ dataDir: path.join(base, 'data'), emit: (ev) => { if (ev.type === 'phone') told.push(ev) }, folders: (id) => (chats.has(id) ? [chats.get(id)!] : null), rows: () => [], name: () => 'Main' })
  try {
    // ----- the forty tries -----
    const { w, door, open, made, close } = await world(path.join(base, 'rooms'), HERE, results, chats)
    // First that the way in works at all: or every "refused" below would mean nothing.
    const first = await ask(HERE, door.port, w.door.path)
    check('onphone10: the code opens the result, and gives the phone something the page cannot read', first?.status === 200 && first.head.includes(`${door.held}; Path=/; HttpOnly; SameSite=Strict`) && first.body.includes('/index.html') && !first.body.includes(door.held.split('=')[1]))
    const own = async (): Promise<string[]> => Promise.all(['/index.html', '/css/a.css', '/img/one.svg', '/data/list.json'].map(async (p) => `${(await ask(HERE, door.port, p, { Cookie: door.held }))?.status}`))
    same('onphone10: its own page, style, picture and data are there', await own(), ['200', '200', '200', '200'])
    const page = await ask(HERE, door.port, '/index.html', { Cookie: door.held })
    check('onphone10: a page kept offline here is kept offline there, and may not be framed', /content-security-policy: default-src 'self' data: blob:;/i.test(page!.head) && /x-frame-options: SAMEORIGIN/i.test(page!.head) && !page!.body.includes(w.door.path))
    same('onphone10: forty tries', TRIES.length, 40)
    for (const kind of [...new Set(TRIES.map((t) => t.kind))]) {
      const came: string[] = []
      const of = TRIES.filter((t) => t.kind === kind)
      for (const t of of) { const x = through(await t.go(w)); if (x) came.push(`${t.what}: ${x}`) }
      same(`onphone10: refused, ${kind} (${of.length} tries)`, came, [])
    }
    same('onphone10: and it still works for the phone after all of them', [await own(), door.ended], [['200', '200', '200', '200'], null])
    const words = async (p: string): Promise<string> => { const a = await ask(HERE, door.port, p, { Cookie: door.held }); return `${a?.status} ${a?.body}` }
    same('onphone10: what is there and not the result\'s is told like what is not there', [await words('/notes.txt') === await words('/nothing.txt'), await words('/draft.html') === await words('/nothing.html')], [true, true])
    const guess = await open()
    for (let i = 0; i < PHONE_LIMITS.missesEach + 3; i++) await ask(HERE, guess.port, `/r/${'x'.repeat(43)}`)
    same('onphone10: one that guesses is not heard any more, one that was let in is', [await ask(HERE, guess.port, partsOf(guess).path), (await ask(HERE, guess.port, '/index.html', { Cookie: guess.held }))?.status, guess.ended], [null, 200, null])
    ;(guess as unknown as { misses: number; missed: Map<string, number> }).misses = PHONE_LIMITS.misses - 1
    ;(guess as unknown as { missed: Map<string, number> }).missed.clear()
    await ask(HERE, guess.port, '/r/no')
    check('onphone10: and when many guess, it closes', guess.ended === 'guessed' && !(await listens(guess.port)))
    door.end('stop')
    await pause(400)
    same('onphone10: nothing listens once they are off', (await Promise.all(made.map((d) => listens(d.port)))).filter(Boolean).length, 0)

    await close()

    // ----- which files are the result's -----
    const lot = path.join(base, 'lot')
    put(lot, { 'a/index.html': '<a href="about">x</a><a href="docs/">y</a><img srcset="s/one.png 1x, s/two.png 2x"><img src="My photo.png"><img src="caf%C3%A9.png"><script>const p=`pics/${n}.jpg`;fetch("d/week.json?x=1")</script>' })
    const b = new Belongs(lot, 'a/index.html', () => [path.join(lot, 'a/seen.csv')])
    await b.read(path.join(lot, 'a/index.html'))
    same('onphone10: a file belongs when a page names it, puts its address together, or was seen to load it', ['a/index.html', 'a/about.html', 'a/docs/index.html', 'a/s/two.png', 'a/my photo.png', 'a/café.png', 'a/pics/7.jpg', 'a/d/week.json', 'a/seen.csv'].filter((f) => !b.has(f)), [])
    same('onphone10: and otherwise it does not', ['a/other.html', 'a/pics/list.json', 'a/d/year.json', 'a/x.png', 'a/pics/notes.txt', 'a/pics/keys.js', 'a/s/three.png', 'a/unseen.csv', 'a/eek.json'].filter((f) => b.has(f)), [])

    // ----- the twenty results, file by file, and a change -----
    const bad: string[] = [], slow: string[] = []
    for (const [i, r] of twenty().entries()) {
      const dir = path.join(base, `r${i}`)
      put(dir, r.files)
      const id = `chat${i}`
      chats.set(id, dir)
      await results.show(id, 'main', { path: r.file, title: r.name })
      const s = results.store.list(id)[0]
      const on = s && (await results.phones.on(id, s.id))
      if (!on || 'error' in on) { bad.push(`${r.name}: ${on ? on.error : 'not on show'}`); continue }
      const u = new URL(on.url), port = Number(u.port)
      const a = await ask(HERE, port, u.pathname)
      const cookie = /set-cookie: ([^;]+)/i.exec(a?.head || '')?.[1] || ''
      const to = JSON.parse(/location\.replace\((".*?")\)/.exec(a?.body || '')?.[1] || '""') as string
      const get = await ask(HERE, port, to, { Cookie: cookie })
      const ours = s.kind === 'page' ? '' : `/file/${encodeURIComponent(path.basename(r.file))}`
      const file = ours ? await ask(HERE, port, ours, { Cookie: cookie, Range: 'bytes=0-3' }) : null
      if (get?.status !== 200 || !get.body.includes('/.ensemble/live') || (file && file.status !== 206)) bad.push(`${r.name}: ${get?.status} ${file?.status}`)
      // The live line, as the phone keeps it open.
      const heard: string[] = []
      const line = net.connect({ host: HERE, port })
      line.on('error', () => undefined)
      line.on('data', (d) => heard.push(...[...String(d).matchAll(/data: (\w+)/g)].map((m) => m[1])))
      line.write(`GET /.ensemble/live HTTP/1.1\r\nHost: ${u.host}\r\nCookie: ${cookie}\r\n\r\n`)
      await until('the live line', () => heard.length > 0, 5_000)
      const at = Date.now()
      if (r.name.startsWith('two pages')) await ask(HERE, port, '/about.html', { Cookie: cookie })
      if (r.name.startsWith('a page that reads') || r.name.startsWith('a table')) await ask(HERE, port, r.name.startsWith('a table') ? '/t.js' : '/data/week.json', { Cookie: cookie })
      if (r.name.startsWith('scripts')) for (const f of ['/js/main.js', '/js/lib/name.js']) await ask(HERE, port, f, { Cookie: cookie })
      put(dir, r.change)
      await until(`a change of: ${r.name}`, () => heard.length > 1, 5_000).catch(() => slow.push(r.name))
      if (Date.now() - at > 2_000) slow.push(`${r.name} ${Date.now() - at} ms`)
      if (i === 0) same('onphone10: the window hears who looks', [results.phones.now()?.visits, results.phones.now()?.looking], [1, 1])
      line.destroy()
    }
    same('onphone10: twenty results open', bad, [])
    same('onphone10: and each tells of a change in under two seconds', slow, [])

    // ----- one at a time, and what ends it -----
    const last = results.phones.now()!
    const id0 = 'chat0', s0 = results.store.list(id0)[0]
    const on0 = await results.phones.on(id0, s0.id)
    check('onphone10: another result takes its place, and the one before does not listen any more', !('error' in on0) && results.phones.now()?.shownId === s0.id && !(await listens(Number(new URL(last.url).port))))
    const port0 = Number(new URL((on0 as { url: string }).url).port)
    results.phones.off()
    same('onphone10: Stop: nothing listens, the window hears it', [await listens(port0), results.phones.now(), told.at(-1)?.ended?.why], [false, null, 'stop'])
    const both = await Promise.all([results.phones.on(id0, s0.id), results.phones.on('chat1', results.store.list('chat1')[0].id)])
    same('onphone10: two at once: the later one is open, never both', [both.map((x) => 'error' in x), results.phones.now()?.chatId], [[true, false], 'chat1'])
    const quick = results.phones.on(id0, s0.id)
    results.phones.off()
    same('onphone10: Stop while it is being opened wins', ['error' in (await quick), results.phones.now()], [true, null])

    // ----- the web, and kinds -----
    const o = await results.openPreview(id0, s0.id)
    const on1 = await results.phones.on(id0, s0.id) as { url: string }
    const u1 = new URL(on1.url)
    const c1 = /set-cookie: ([^;]+)/i.exec((await ask(HERE, Number(u1.port), u1.pathname))!.head)![1]
    const rule = async (): Promise<boolean> => / https: wss:/.test((await ask(HERE, Number(u1.port), '/menu.html', { Cookie: c1 }))!.head)
    const off = await rule()
    if ('id' in o) results.online(o.id, true)
    const yes = await rule()
    if ('id' in o) results.online(o.id, false)
    same('onphone10: the web is as the person allowed it here, at once', [off, yes, await rule()], [false, true, false])
    put(chats.get(id0)!, { 'prices.xlsx': 'x', 'plan.csv': 'a,b\n1,2\n' })
    await results.show(id0, 'main', { path: 'prices.xlsx', title: 'Prices' })
    await results.show(id0, 'main', { path: 'plan.csv', title: 'Plan' })
    const id = (t: string): string => results.store.list(id0).find((x) => x.title === t)!.id
    const can = async (t: string): Promise<string> => { const x = await results.phones.before(id0, id(t)); return x.can ? 'yes' : x.why }
    same('onphone10: a sheet is not promised, a plain table is', [await can('Prices'), await can('Plan')], ['kind', 'yes'])
    same('onphone10: asking first opens nothing', results.phones.now()?.shownId, s0.id)
    await results.dispose()
    same('onphone10: closing the app ends it', [await listens(Number(u1.port)), told.at(-1)?.ended?.why], [false, 'app'])

    // ----- the network and its firewall -----
    const card = (address: string, mac = '02:00:00:00:00:01'): os.NetworkInterfaceInfo => ({ address, netmask: '255.255.255.0', family: 'IPv4', mac, internal: false, cidr: null })
    const nets = { 'vEthernet (WSL)': [card('172.20.0.1')], 'Ethernet 3': [card('192.168.56.1', '0a:00:27:00:00:05')], Tailscale: [card('100.90.1.2')], 'Wi-Fi': [card('192.168.1.20')], Ethernet: [card('10.0.0.4')], Loose: [card('169.254.3.4')] }
    same('onphone10: the likeliest network first, those inside this computer last', nearby('10.0.0.4', nets).map((x) => `${x.address}${x.inside ? ' inside' : ''}`), ['10.0.0.4', '192.168.1.20', '100.90.1.2', '172.20.0.1 inside', '192.168.56.1 inside'])
    const exe = 'C:\\Apps\\Ensemble\\Ensemble.exe'
    const line = (o2: Record<string, string>): string => `    {A}    REG_SZ    v2.33|${Object.entries({ Action: 'Allow', Active: 'TRUE', Dir: 'In', Protocol: '6', App: exe, ...o2 }).map(([k, v]) => `${k}=${v}`).join('|')}|`
    same('onphone10: what Windows\' rules mean', [
      wallOf('', [exe], 'Public'), wallOf(line({ Profile: 'Public' }), [exe], 'Public'), wallOf(line({ Profile: 'Private' }), [exe], 'Public'), wallOf(line({}), [exe], 'Private'),
      wallOf(`${line({})}\n${line({ Action: 'Block', Profile: 'Public' })}`, [exe], 'Public'), wallOf(line({ Active: 'FALSE' }), [exe], 'Public'), wallOf(line({ Protocol: '17' }), [exe], 'Public'), wallOf(line({ Dir: 'Out' }), [exe], 'Public'), wallOf(line({ App: 'C:\\x.exe' }), [exe], 'Public'),
    ], ['asks', 'open', 'asks', 'open', 'blocked', 'asks', 'asks', 'asks', 'asks'])
  } finally {
    await results.dispose()
    if (was === undefined) delete process.env.ENSEMBLE_PHONE_BIND
    else process.env.ENSEMBLE_PHONE_BIND = was
    clear(base)
  }
}
