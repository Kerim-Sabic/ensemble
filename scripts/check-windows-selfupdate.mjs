// A published Ensemble updates itself to this branch's version with nothing but its own updater, as on a person's computer:
// it finds the new version, fetches what is different, makes it ready, is cut off in the middle of that, does it again,
// restarts into it, and is removed at the end. The way from an old version works with what THAT version does, so this drives
// the published app itself. Only the address it looks at is changed: a feed on this machine instead of GitHub.
//
// This installs, kills and removes the real app, so it runs on GitHub's throwaway machines only ("Windows setup" under
// Actions): node scripts/check-windows-selfupdate.mjs <published setup.exe> <this branch's setup.exe>
// Beside each installer lies its .blockmap, beside the second one its latest.yml.
import './github-machine-only.mjs'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { setTimeout as sleep } from 'node:timers/promises'

const asar = createRequire(import.meta.url)('@electron/asar')
const [from, to] = process.argv.slice(2).map((f) => path.resolve(f))
const feed = path.join(path.dirname(to), 'latest.yml')
for (const f of [from, `${from}.blockmap`, to, `${to}.blockmap`, feed]) assert(fs.existsSync(f), `${f} is there`)
const local = process.env.LOCALAPPDATA
const app = path.join(local, 'Programs', 'ensemble')
const exe = path.join(app, 'Ensemble.exe')
const cache = path.join(local, 'ensemble-updater')
const data = path.join(process.env.APPDATA, 'Ensemble')
const first = path.join(app, 'first-start.txt')
assert(!fs.existsSync(app), 'nothing is installed yet')

const began = Date.now()
const since = (t) => ((Date.now() - t) / 1000).toFixed(1) + ' s'
const mb = (n) => (n / 1e6).toFixed(1) + ' MB'
const ok = (what) => console.log(`OK  ${what}  (${since(began)})`)
const version = (dir = app) => {
  const file = path.join(dir, 'resources/app.asar')
  asar.uncache(file)
  return JSON.parse(asar.extractFile(file, 'package.json').toString('utf8')).version
}
const running = () => (spawnSync('tasklist', ['/FI', 'IMAGENAME eq Ensemble.exe', '/NH'], { encoding: 'utf8', windowsHide: true }).stdout.match(/Ensemble\.exe/g) ?? []).length
const end = (...what) => spawnSync('taskkill', ['/F', '/T', ...what], { stdio: 'ignore', windowsHide: true })
const until = async (what, test, ms) => {
  for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) {
    const r = await test()
    if (r) return r
  }
  throw new Error(`Not within ${ms / 1000} s: ${what}`)
}

// ───────────── the feed ─────────────
const served = new Map([
  ['latest.yml', feed],
  [path.basename(to), to], [`${path.basename(to)}.blockmap`, `${to}.blockmap`],
  [path.basename(from), from], [`${path.basename(from)}.blockmap`, `${from}.blockmap`],
])
let fetched = 0
const server = http.createServer((q, a) => {
  const file = served.get(decodeURIComponent(new URL(q.url, 'http://x').pathname.slice(1)))
  if (!file) return a.writeHead(404).end()
  const size = fs.statSync(file).size
  const m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '')
  const start = m ? Number(m[1]) : 0
  const last = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  a.writeHead(m ? 206 : 200, { 'content-length': last - start + 1, 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${start}-${last}/${size}` } : {}) })
  const s = fs.createReadStream(file, { start, end: last })
  if (file === to) s.on('data', (b) => { fetched += b.length })
  s.on('error', () => a.destroy())
  a.on('close', () => s.destroy())
  s.pipe(a)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))

// ───────────── the app, as a person has it open ─────────────
let port = 9400
/** Opens the app and answers how to ask its window something: the same calls its own buttons make. */
const open = async () => {
  const at = ++port
  const child = spawn(exe, [`--remote-debugging-port=${at}`], { cwd: local, stdio: 'ignore' })
  const page = await until('the window of the app', async () => {
    assert(child.exitCode === null, `the app stays open, it ended with ${child.exitCode}`)
    const list = await fetch(`http://127.0.0.1:${at}/json/list`).then((r) => r.json(), () => [])
    return list.find((p) => p.type === 'page' && /index\.html/.test(p.url))
  }, 90_000)
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, x) => { ws.onopen = r; ws.onerror = () => x(new Error('no way to the window')) })
  let id = 0
  const open = new Map()
  ws.onmessage = (m) => { const d = JSON.parse(m.data); open.get(d.id)?.(d); open.delete(d.id) }
  const ask = async (js) => {
    const n = ++id
    const answer = new Promise((r) => { open.set(n, r); ws.onclose = () => r({ gone: true }) })
    ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression: `(async () => JSON.stringify(await (${js})))()`, awaitPromise: true, returnByValue: true } }))
    const d = await Promise.race([answer, sleep(30_000, { gone: true })])
    if (d.gone) return undefined
    assert(!d.result?.exceptionDetails, JSON.stringify(d.result?.exceptionDetails))
    return d.result.result.value === undefined ? undefined : JSON.parse(d.result.result.value)
  }
  await until('the app answers', () => ask('window.ensemble.bootstrap().then((b) => !!b.settings)').catch(() => false), 60_000)
  return { child, ask, close: () => ws.close() }
}
/** Watches the update until it is in one of these states. Says each state once, with its time. */
const watch = async (at, states, ms) => {
  const t = Date.now()
  let was = ''
  return until(`the update is ${states.join(' or ')}`, async () => {
    const u = await at.ask('window.ensemble.bootstrap().then((b) => b.update || null)')
    if (u && u.state !== was) console.log(`    ${since(t).padStart(8)}  ${was = u.state}${u.reason ? ` (${u.reason})` : ''}${u.quick ? ' (ready beside)' : ''}`)
    assert(!u || u.state !== 'failed' || states.includes('failed'), `the update failed: ${JSON.stringify(u)}`)
    return u && states.includes(u.state) && u
  }, ms)
}
const logs = () => {
  for (const f of [path.join(cache, 'setup-log.txt'), path.join(data, 'data', 'ensemble.log')]) {
    if (fs.existsSync(f)) console.log(`--- ${path.basename(f)}\n` + fs.readFileSync(f, 'utf8').trim().split(/\r?\n/).slice(-25).map((l) => '      ' + l.slice(0, 300)).join('\n'))
  }
}

try {
  let t = Date.now()
  assert.equal(spawnSync(from, ['/S'], { windowsHide: true, timeout: 600_000 }).status, 0)
  const was = version()
  console.log(`    ${path.basename(from)} /S: ${since(t)}, ${fs.readdirSync(app, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length} files`)
  fs.writeFileSync(path.join(app, 'resources', 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${server.address().port}\nuseMultipleRangeRequest: false\nupdaterCacheDirName: ensemble-updater\n`)

  let at = await open()
  await at.ask(`window.ensemble.updateSettings({ theme: 'dark' })`)
  fs.writeFileSync(path.join(data, 'kept by the person.txt'), 'still here')
  ok(`Ensemble ${was}, as published, is installed and open`)

  // Cut off while the new version is made ready: the app and the installer at its side, as when the computer goes off.
  await at.ask('window.ensemble.checkUpdates()')
  await watch(at, ['preparing'], 400_000)
  const share = fetched / fs.statSync(to).size
  console.log(`    fetched ${mb(fetched)} of ${mb(fs.statSync(to).size)}`)
  await sleep(12_000)
  at.close()
  end('/IM', path.basename(to))
  end('/IM', 'Ensemble.exe')
  spawnSync('powershell.exe', ['-NoProfile', '-C', `Get-CimInstance Win32_Process | ? { $_.Path -like '*\\ensemble-updater\\*' -or $_.Path -like '*\\ensemble.next\\*' } | % { Stop-Process -Id $_.ProcessId -Force }`], { stdio: 'ignore', windowsHide: true })
  await sleep(2000)
  assert.equal(running(), 0)
  assert.equal(version(), was, 'the version that was there is untouched')
  ok(`${was}, cut off while it made the new version ready, is as it was`)

  at = await open()
  assert.equal(await at.ask('window.ensemble.bootstrap().then((b) => b.settings.theme)'), 'dark')
  await at.ask('window.ensemble.checkUpdates()')
  t = Date.now()
  const ready = await watch(at, ['ready'], 900_000)
  assert(ready.quick, 'the new version is ready beside it, so the restart only changes places')
  assert.equal(version(app + '.next'), ready.version)
  ok(`opened again it makes ${ready.version} ready by itself, in ${since(t)}`)

  // Restart now, as the button does it.
  const gone = new Promise((r) => at.child.once('exit', () => r(Date.now())))
  void at.ask('window.ensemble.installUpdate()').catch(() => {})
  const closed = await Promise.race([gone, sleep(60_000, 0)])
  assert(closed, 'the app closes')
  at.close()
  await until('the new version is in place', () => fs.existsSync(first), 120_000)
  await until('the new version has opened', () => !fs.existsSync(first), 120_000)
  const away = (Date.now() - closed) / 1000
  console.log(`    Restart now: Ensemble was away for ${away.toFixed(1)} s`)
  await sleep(3000)
  logs()
  assert.equal(version(), ready.version)
  assert(running() > 0)
  assert(away < 20, `away for ${away} s`)
  ok(`its own Restart now takes ${was} to ${ready.version}, which opens`)

  end('/IM', 'Ensemble.exe')
  await sleep(1500)
  at = await open()
  const now = await at.ask(`window.ensemble.bootstrap().then((b) => ({ theme: b.settings.theme, version: b.env.version, from: b.env.upgradedFrom }))`)
  assert.deepEqual([now.theme, now.version], ['dark', ready.version])
  assert.equal(fs.readFileSync(path.join(data, 'kept by the person.txt'), 'utf8'), 'still here')
  ok('the settings of before are there')

  // Removed. The start with Windows, the kept installer and what updates left go too. What the person made stays.
  const RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
  const starts = () => (spawnSync('reg', ['query', RUN], { encoding: 'utf8', windowsHide: true }).stdout || '').split(/\r?\n/).filter((l) => /Ensemble\.exe/i.test(l))
  spawnSync('reg', ['add', RUN, '/v', 'somebody else', '/d', 'C:\\Other\\Ensemble.exe', '/f'], { stdio: 'ignore', windowsHide: true })
  await at.ask('window.ensemble.updateSettings({ launchAtLogin: true })')
  await sleep(1000)
  at.close()
  assert.equal(starts().length, 2, `Ensemble starts with Windows: ${starts().join(' | ')}`)
  assert(fs.existsSync(path.join(cache, 'installer.exe')))
  end('/IM', 'Ensemble.exe')
  await sleep(1500)
  t = Date.now()
  spawnSync(path.join(app, 'Uninstall Ensemble.exe'), ['/S', '_?=' + app], { windowsHide: true, windowsVerbatimArguments: true, timeout: 300_000 })
  console.log(`    uninstalling: ${since(t)}`)
  // Started with "_?=", so that it can be waited for, it cannot delete itself.
  const left = fs.existsSync(app) ? fs.readdirSync(app, { recursive: true }).map(String).filter((f) => f !== 'Uninstall Ensemble.exe') : []
  assert.deepEqual(left, [])
  for (const f of [app + '.old', app + '.next', cache]) assert(!fs.existsSync(f), `${f} is gone`)
  assert.deepEqual(starts().map((l) => /somebody else/.test(l)), [true], 'only its own line is taken from what starts with Windows')
  assert.equal(fs.readFileSync(path.join(data, 'kept by the person.txt'), 'utf8'), 'still here')
  assert(fs.existsSync(path.join(data, 'data')))
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
  ok('removed: the app, the kept installer and the start with Windows are gone, what the person made is there')
  // Last, so that everything else is known when it is not so: only a part was fetched. The files are packed in one
  // archive, so a release that changes much of it fetches more.
  console.log(`\nfetched ${(share * 100).toFixed(0)}% of the installer`)
  console.log('all passed')
} catch (error) {
  logs()
  throw error
} finally {
  end('/IM', 'Ensemble.exe')
  spawnSync('reg', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', 'somebody else', '/f'], { stdio: 'ignore', windowsHide: true })
  server.close()
  server.closeAllConnections()
}
