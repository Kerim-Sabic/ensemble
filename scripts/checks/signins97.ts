// A website signed in to in the agents' browser stays signed in after the app is closed and started again
// (src/main/hands/site-signins.ts). Every start here is a real, hidden Electron running the app's own browser code
// (signins97-app.ts) against pages served from this check. Invented cookies, a data folder of its own each time.
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'

interface Cookie {
  name: string
  value: string
  domain: string
  path: string
  session: boolean
  secure: boolean
  httpOnly: boolean
  sameSite?: string
  partitionKey?: unknown
  [field: string]: unknown
}

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  // On a Mac the first use of the keychain by an unsigned Electron asks the person: these starts are for Windows.
  if (process.platform !== 'win32') return console.log('  (the restarts in a real Electron are checked on Windows)')

  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-signins-'))
  const asked: { url: string; cookie: string }[] = []
  const pages: Record<string, string[]> = {
    'localhost/in': [
      '__Host-zzn-sid=zzv-host; Path=/; Secure; HttpOnly; SameSite=Strict',
      '__Secure-zzn-pref=zzv-secure; Path=/; Secure; SameSite=Lax',
      'zzn-part=zzv-part; Path=/; Secure; SameSite=None; Partitioned',
      'zzn-text="zzv quoted"; Path=/',
      'zzv-nameless; Path=/',
      'zzn-long=zzv-' + 'l'.repeat(3900) + '; Path=/; HttpOnly',
      'zzn-gone=zzv-gone; Path=/',
      'zzn-turned=zzv-before; Path=/',
      'zzn-space=zzv-space; Path=/a b',
      'zzn-dated=zzv-dated; Path=/; Max-Age=86400',
    ],
    'www.example.test/in': ['zzn-wide=zzv-wide; Domain=example.test; Path=/', 'zzn-deep=zzv-deep; Path=/deep; SameSite=Lax'],
    'localhost/out': ['zzn-gone=; Path=/; Max-Age=0', 'zzn-turned=zzv-after; Path=/'],
  }
  const server = http.createServer((req, res) => {
    const host = String(req.headers.host).replace(/:\d+$/, '')
    if (req.url === '/who') asked.push({ url: host, cookie: req.headers.cookie || '' })
    res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store', ...(pages[host + req.url] ? { 'set-cookie': pages[host + req.url] } : {}) })
    res.end('<!doctype html><title>page</title><p>page</p>')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as { port: number }).port
  const here = `http://localhost:${port}`
  const there = `http://www.example.test:${port}`

  try {
    const bundle = path.join(root, 'app')
    execFileSync(process.execPath, [path.join(process.cwd(), 'node_modules/rolldown/bin/cli.mjs'), path.join(process.cwd(), 'scripts/checks/signins97-app.ts'), '--platform', 'node', '--format', 'cjs', '--external', 'electron', '--dir', bundle], { cwd: process.cwd(), windowsHide: true, stdio: 'pipe' })
    const electron = createRequire(path.join(process.cwd(), 'package.json'))('electron') as unknown as string

    let printed = ''
    let starts = 0
    /** One start of the app's browser. `dir` is its data folder. */
    const start = async (dir: string, steps: unknown[][], end = 'quit', more: object = {}): Promise<Record<string, any>> => {
      const data = path.join(root, dir)
      const out = path.join(root, `run-${++starts}.json`)
      const env: NodeJS.ProcessEnv = { ...process.env, TEMP: root, TMP: root, SIGNINS_RUN: JSON.stringify({ data, file: path.join(data, 'browser-signins'), out, steps, end, ...more }) }
      delete env.ELECTRON_RUN_AS_NODE
      const began = Date.now()
      const code = await new Promise<unknown>((r) => execFile(electron, [path.join(bundle, 'signins97-app.js')], { env, timeout: 60_000, windowsHide: true }, (e, stdout, stderr) => {
        printed += stdout + stderr
        r(e ? (e.killed ? 'timeout' : e.code) : 0)
      }))
      if (process.env.SIGNINS_TIMES) fs.appendFileSync(process.env.SIGNINS_TIMES, `${starts} ${dir} ${(steps as string[][]).map((s) => s[0]).join()} ${end} ${Date.now() - began} ms exit ${String(code)}\n`)
      const told = fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : {}
      if (!told.done || (end !== 'kill' && code !== 0)) check(`sign-ins: start ${starts} ran to its end`, false, `exit ${String(code)} ${told.error || ''}`)
      return told
    }
    const kept = (dir: string): string => path.join(root, dir, 'browser-signins')
    const look = [['open', `${here}/who`], ['open', `${there}/who`], ['dump', 'jar']]
    // One line a cookie, fields in a fixed order; a very long value by its digest, so that a difference can still be read.
    const short = (v: unknown): unknown => (typeof v === 'string' && v.length > 100 ? createHash('sha256').update(v).digest('hex') : v)
    const flat = (jar: Cookie[] = []): string[] => jar.map((k) => JSON.stringify(Object.entries(k).sort(([a], [b]) => a.localeCompare(b)).map(([field, v]) => [field, short(v)]))).sort()
    const called = (told: Record<string, any>, name: string): Cookie | undefined => (told.jar as Cookie[] | undefined)?.find((k) => k.name === name)
    const names = (told: Record<string, any>): string => ((told.jar || []) as Cookie[]).map((k) => k.name).sort().join()

    // 1. Signed in, closed, started again.
    const first = await start('a', [['open', `${here}/in`], ['open', `${there}/in`], ['elsewhere', here, 'zzn-elsewhere'], ['elsewhere?', 'other'], ['dump', 'jar']])
    const file = fs.existsSync(kept('a')) ? fs.readFileSync(kept('a')) : Buffer.alloc(0)
    check('sign-ins: what is kept is written as the app closes', file.length > 100)
    check('sign-ins: the file holds no cookie name, value or site in the clear', file.length > 0 && !['zzn-', 'zzv', 'example.test', 'localhost'].some((s) => file.includes(s) || file.includes(Buffer.from(s, 'utf16le'))))
    asked.length = 0
    const second = await start('a', [...look, ['elsewhere?', 'other']])
    const sent = (host: string): string => asked.find((a) => a.url === host)?.cookie || ''
    check('sign-ins: the first page after a restart is sent the sign-in of the run before', sent('localhost').includes('__Host-zzn-sid=zzv-host') && sent('www.example.test').includes('zzn-wide=zzv-wide'))
    const were = ((first.jar || []) as Cookie[]).filter((k) => k.path !== '/a%20b' && k.path !== '/a b')
    check('sign-ins: the pages set every kind there is to keep', were.length === 11 && were.some((k) => k.partitionKey) && were.some((k) => k.domain === '.example.test') && were.some((k) => k.domain === 'www.example.test') && were.some((k) => k.name === ''), String(were.length))
    same('sign-ins: every cookie comes back as it was, field by field, partitioned and __Host- ones too', flat(second.jar), flat(were))
    check('sign-ins: a cookie whose path cannot be set again exactly is left out, and no end date is invented', !called(second, 'zzn-space') && called(second, '__Host-zzn-sid')?.session === true && called(second, 'zzn-dated')?.session === false)
    check('sign-ins: the other profiles keep nothing, as before', first.other === 2 && second.other === 0, `${first.other} ${second.other}`)

    // 2. Forgotten in Settings, with a write still waiting, and the app gone the next moment without its quit hooks.
    await start('a', [['set', { url: here, name: 'zzn-late', value: 'zzv-late' }], ['forget', 'example.test']], 'exit')
    const third = await start('a', look)
    check('sign-ins: a forgotten site stays forgotten though the app ends at once', !!third.jar && !third.jar.some((k: Cookie) => k.domain.endsWith('example.test')) && !!called(third, '__Host-zzn-sid') && !!called(third, 'zzn-late'), names(third))

    // 3. The site's own sign-out, then the app is closed at once.
    await start('a', [['open', `${here}/out`]])
    const fourth = await start('a', look)
    check('sign-ins: a site’s own sign-out stays, and so does the value it put in place of another', !!fourth.jar && !called(fourth, 'zzn-gone') && called(fourth, 'zzn-turned')?.value === 'zzv-after' && !!called(fourth, '__Host-zzn-sid'), names(fourth))

    // 4. Ended by the system. A change that waited a moment is kept; one cut off before its write costs only itself.
    await start('a', [['set', { url: here, name: 'zzn-waited', value: 'zzv-waited' }], ['wait', 2500]], 'kill')
    await start('a', [['set', { url: here, name: 'zzn-cut', value: 'zzv-cut' }]], 'kill')
    fs.writeFileSync(`${kept('a')}.tmp`, 'half a copy')
    const fifth = await start('a', look)
    check('sign-ins: a change is written while the app runs, not only as it closes', !!called(fifth, 'zzn-waited'), names(fifth))
    check('sign-ins: the app ended between a change and its write: the copy before it is whole', !!called(fifth, '__Host-zzn-sid') && !called(fifth, 'zzn-cut'), names(fifth))

    // 5. What the profile holds is newer than what was kept: a dated cookie the site has since put there.
    const older = fs.existsSync(kept('a')) ? fs.readFileSync(kept('a')) : Buffer.alloc(0)
    await start('a', [['set', { url: here, name: 'zzn-turned', value: 'zzv-newest', expirationDate: Date.now() / 1000 + 3600 }]])
    fs.writeFileSync(kept('a'), older)
    const sixth = await start('a', look)
    check('sign-ins: a cookie the profile already holds wins over the kept one', called(sixth, 'zzn-turned')?.value === 'zzv-newest' && sixth.jar.filter((k: Cookie) => k.name === 'zzn-turned').length === 1)

    // 6. A file that is damaged, or was sealed for another data folder, is started without.
    const good = fs.existsSync(kept('a')) ? fs.readFileSync(kept('a')) : Buffer.alloc(0)
    const bad: [string, Buffer][] = [['cut short', good.subarray(0, good.length >> 1)], ['overwritten', Buffer.concat([Buffer.from('ensemble-signins-1\n'), Buffer.alloc(300, 7)])], ['another file', Buffer.from('[{"name":"zzn-x"}]')], ['empty', Buffer.alloc(0)]]
    for (const [what, data] of bad) {
      fs.writeFileSync(kept('a'), data)
      const told = await start('a', look)
      check(`sign-ins: a kept file that is ${what}: the browser starts without it`, !!told.jar && !called(told, '__Host-zzn-sid'), names(told))
    }
    fs.mkdirSync(path.join(root, 'b'), { recursive: true })
    fs.writeFileSync(kept('b'), good)
    const foreign = await start('b', look)
    check('sign-ins: a file sealed for another data folder is not read', good.length > 0 && !!foreign.jar && foreign.jar.length === 0, names(foreign))

    // 7. No encryption here: nothing is kept, and no old copy stays behind to sign anybody in later.
    fs.writeFileSync(kept('a'), good)
    const unsealed = await start('a', [['open', `${here}/in`], ['dump', 'jar']], 'quit', { plain: true })
    check('sign-ins: without encryption nothing is read and nothing is kept', !!called(unsealed, '__Host-zzn-sid') && !fs.existsSync(kept('a')))

    // 8. Bounds: a site is kept whole or left out, the small ones first.
    const many = (sites: number, each: number, size: number): object[] => Array.from({ length: sites * each }, (_, i) => ({ url: `http://zzn-site${Math.floor(i / each)}.test/`, name: `zzn-${i % each}`, value: 'v'.repeat(size) }))
    for (const [dir, sites, each, size] of [['c', 5, 150, 3500], ['d', 20, 160, 10]] as const) {
      await start(dir, [['dump', 'before'], ['many', [...many(sites, each, size), { url: `${here}/`, name: 'zzn-small', value: 'zzv-small' }]]])
      const told = await start(dir, [['dump', 'jar']])
      const per = new Map<string, number>()
      for (const k of (told.jar || []) as Cookie[]) per.set(k.domain, (per.get(k.domain) || 0) + 1)
      const whole = [...per].every(([domain, n]) => n === (domain === 'localhost' ? 1 : each))
      const bytes = JSON.stringify(told.jar || []).length
      check(`sign-ins: ${sites * each} cookies of ${size} letters: whole sites are kept, within the bounds`, whole && per.has('localhost') && per.size > 1 && per.size <= sites && told.jar.length <= 3000 && bytes < 2_300_000, `${per.size - 1} of ${sites} sites, ${told.jar?.length} cookies, ${bytes} bytes`)
    }

    check('sign-ins: no cookie name or value was printed', !/zzn-|zzv/.test(printed), printed.slice(0, 400))
  } finally {
    server.close()
    server.closeAllConnections()
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
}
