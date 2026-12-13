// Exercise the actual Windows updater with inert bytes over localhost. Run with
// pnpm update:loopback. No application UI, live release, or installer execution.
import { app } from 'electron'
import { CancellationToken, NsisUpdater } from 'electron-updater'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { startUpdateChecks } from '../src/main/updates'
import type { UpdateStatus } from '../src/shared/types'

const root = mkdtempSync(join(tmpdir(), 'ensemble-update-check-'))
app.setPath('userData', root)
app.setPath('sessionData', root)
const inert = Buffer.alloc(256 * 1024, 65)
const digest = createHash('sha512').update(inert).digest('base64')
let mode: 'stall' | 'corrupt' | 'valid' | 'withdrawn' = 'stall'
let downloads = 0
const server = createServer((request, response) => {
  const path = request.url?.split('?')[0]
  if (path === '/latest.yml') {
    const version = mode === 'withdrawn' ? app.getVersion() : '99.0.0'
    response.setHeader('Cache-Control', 'no-store')
    response.end(JSON.stringify({ version, files: [{ url: 'sample.exe', size: inert.length, sha512: digest }], path: 'sample.exe', sha512: digest }))
  } else if (path === '/sample.exe') {
    downloads++
    response.writeHead(200, { 'Content-Length': inert.length, 'Cache-Control': 'no-store' })
    if (mode === 'stall') response.write(inert.subarray(0, 128))
    else response.end(mode === 'corrupt' ? Buffer.alloc(inert.length, 66) : inert)
  } else response.writeHead(404).end()
})

async function exercise() {
  await app.whenReady()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const config = join(root, 'update.yml')
  writeFileSync(config, 'updaterCacheDirName: isolated-cache\n')
  class Probe extends NsisUpdater {
    constructor() {
      super()
      Object.defineProperty(this.app, 'baseCachePath', { value: root })
    }
    // Stop even an accidental call to the library's install-on-quit handler.
    override install(): never { throw new Error('Unexpected installation attempt') }
    override quitAndInstall(): never { throw new Error('Unexpected restart') }
  }
  const updater = new Probe()
  updater.forceDevUpdateConfig = true
  updater.disableDifferentialDownload = true
  updater.disableWebInstaller = true
  updater.logger = null
  updater.updateConfigPath = config
  updater.setFeedURL({ provider: 'generic', url: 'http://127.0.0.1:' + address.port })
  const events: UpdateStatus[] = []
  const errors: string[] = []
  const actions = startUpdateChecks(updater, {
    createToken: () => new CancellationToken(),
    show: state => events.push(state),
    current: () => {},
    log: err => errors.push(String(err)),
    schedule: (fn, ms) => {
      // Compress only the inactivity deadline. Every retry is triggered explicitly.
      const timer = setTimeout(fn, ms === 300000 ? 1200 : ms)
      return () => clearTimeout(timer)
    }
  })
  async function check(want: UpdateStatus['state']) {
    const before = events.length
    actions.check()
    for (let i = 0; i < 200; i++) {
      const last = events.at(-1)
      if (events.length > before && last && ['failed', 'current', 'retry', 'ready'].includes(last.state)) {
        assert.equal(last.state, want, JSON.stringify({ events, errors }))
        console.log(mode, last)
        return last
      }
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error(JSON.stringify({ events, errors }))
  }
  try {
    const stalled = await check('retry')
    assert(stalled.state === 'retry' && stalled.reason === 'download' && !updater.autoInstallOnAppQuit)
    mode = 'corrupt'
    const corrupt = await check('failed')
    assert(corrupt.state === 'failed' && corrupt.reason === 'verification' && !updater.autoInstallOnAppQuit)
    mode = 'valid'
    await check('ready')
    assert(updater.autoInstallOnAppQuit)
    assert.deepEqual(readFileSync(join(root, 'isolated-cache', 'pending', 'sample.exe')), inert)
    await check('ready')
    assert.equal(downloads, 3)
    mode = 'withdrawn'
    await check('current')
    assert(!updater.autoInstallOnAppQuit)
    console.log('Passed stalled transfer, checksum, clean retry, reuse and withdrawal.')
  } finally {
    actions.stop()
    server.closeAllConnections()
    server.close()
  }
}

exercise().then(() => app.exit(0), error => { console.error(error); app.exit(1) })
