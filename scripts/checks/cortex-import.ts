import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { cortexImportApi } from '../../src/main/cortex-import'
import type { CortexImportEvent } from '../../src/shared/cortex-import-types'
import type { VaultCandidate } from '../../src/cortex/import/types'
import { makeVault, put, rmrf, snapshot, tmpDir, vaultNotes } from '../../src/cortex/import/test/fixtures'

// Bring your knowledge to Cortex, main-process side: the IPC contract, cancel and resume, the refusal
// rules, the "should we ask?" signal, and what gets recorded when a transfer verifies.

const METHODS = ['cortexImportDetect', 'cortexImportPreview', 'cortexImportStart', 'cortexImportUpdate', 'cortexImportCancel', 'cortexImportResult', 'cortexImportStatus', 'cortexImportDefaultDestination', 'cortexImportPickDestination', 'cortexImportVerify', 'cortexImportReport', 'cortexImportLibraries', 'cortexImportAsk', 'cortexImportDismiss']

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const made: string[] = []
  const dir = (l: string): string => {
    const d = tmpDir(l)
    made.push(d)
    return d
  }

  // ───────────── the contract: every method is handled, bridged, typed, and the app registers it ─────────────
  const repo = process.cwd() // `pnpm auto-test` runs from the repo root
  const read = (rel: string): string => fs.readFileSync(path.join(repo, rel), 'utf8')
  let settings: Record<string, unknown> = {}
  let sent: { channel: string; payload: CortexImportEvent }[] = []
  const vaults: VaultCandidate[] = []
  const src = dir('ci-src')
  makeVault(src)
  // 20 on NTFS and Linux; 19 on a Mac, whose file system keeps one name for the two Unicode forms of "café.md".
  const NOTES = vaultNotes(src)
  const home = dir('ci-home')
  const api = cortexImportApi({
    settings: () => settings as never,
    updateSettings: (p) => void (settings = { ...settings, ...p }),
    send: (channel, payload) => void sent.push({ channel, payload: payload as CortexImportEvent }),
    pickFolder: async () => path.join(home, 'Picked'),
    detectVaults: () => vaults,
    defaultDestination: (n) => path.join(home, 'Cortex', n),
  })
  check('cortex import: every method of the contract exists on the main side', METHODS.every((m) => typeof (api as Record<string, unknown>)[m] === 'function'), METHODS.filter((m) => typeof (api as Record<string, unknown>)[m] !== 'function').join(', '))
  const preload = read('src/preload/index.ts')
  check('cortex import: every method is bridged by the preload and the event channel is cortex:import', METHODS.every((m) => preload.includes(`'${m}',`)) && /api\.onCortexImport[\s\S]*'cortex:import'/.test(preload))
  const types = read('src/shared/types.ts')
  check('cortex import: the preload typings declare every method and the event', METHODS.every((m) => new RegExp(`\\b${m}\\(`).test(types)) && /onCortexImport\(cb/.test(types))
  check('cortex import: the main process registers the API', /\.\.\.cortexImportApi\(/.test(read('src/main/index.ts')))

  // ───────────── detect and preview, in the shapes the window expects ─────────────
  const when = Date.UTC(2026, 9, 20)
  vaults.push({ path: src, name: path.basename(src), exists: true, source: 'registry', lastOpened: new Date(when).toISOString(), open: true }, { path: path.join(home, 'Gone'), name: 'Gone', exists: false, source: 'registry' })
  same('cortex import: detect lists only vaults that exist, with milliseconds', await api.cortexImportDetect(), [{ path: src, name: path.basename(src), lastOpened: when, open: true }])
  const pv = await api.cortexImportPreview(src)
  check('cortex import: preview has the fields the window reads', ['path', 'name', 'notes', 'attachments', 'bytes', 'links', 'unresolvedLinks', 'unresolvedTargets', 'orphans', 'largeNotes', 'largestBytes', 'bases', 'canvases', 'tags', 'attention', 'scannedMs'].every((k) => k in pv) && pv.notes === NOTES && pv.bases === 1 && pv.canvases === 1 && pv.unresolvedLinks === 1, JSON.stringify(pv).slice(0, 300))
  let missing = ''
  await api.cortexImportPreview(path.join(src, 'nope')).catch((e: Error) => (missing = e.message))
  check('cortex import: a preview of a folder that is not there is refused', /does not exist/.test(missing), missing)

  // ───────────── the ask signal ─────────────
  const ask0 = await api.cortexImportAsk()
  check('cortex import: asks when a vault was found that has not been transferred', ask0.ask && ask0.vaults.length === 1)
  await api.cortexImportDismiss(src)
  check('cortex import: stops asking about a vault once dismissed', !(await api.cortexImportAsk()).ask)
  const other = dir('ci-other')
  makeVault(other)
  vaults.push({ path: other, name: 'Other', exists: true, source: 'scan' })
  const ask1 = await api.cortexImportAsk()
  check('cortex import: a new vault after a dismissal asks again, only about the new one', ask1.ask && ask1.vaults.length === 1 && ask1.vaults[0].path === other)
  await api.cortexImportDismiss()
  check('cortex import: dismissing without a path covers every vault found now', !(await api.cortexImportAsk()).ask && (settings.cortexImportDismissed as string[]).length === 2)
  settings = {}

  // ───────────── a transfer: events, result, the vault untouched, the library recorded ─────────────
  const vaultPathBefore = 'C:\\somewhere\\team-vault'
  settings = { vaultPath: vaultPathBefore }
  const dest = path.join(home, 'Cortex', 'lib1')
  const before = snapshot(src)
  const { id } = await api.cortexImportStart(src, dest)
  await until(c, () => !!api.cortexImportResult(id), 'the transfer to finish')
  const res = api.cortexImportResult(id)!
  const evs = sent.filter((s) => s.payload.id === id).map((s) => s.payload)
  check('cortex import: progress events go out on cortex:import in phase order and end with done', sent.every((s) => s.channel === 'cortex:import') && evs[0].phase === 'read' && evs.at(-1)?.phase === 'done' && ['copy', 'check', 'links'].every((p) => evs.some((e) => e.phase === p)), [...new Set(evs.map((e) => e.phase))].join(','))
  check('cortex import: the result says everything came over, was read back, and the vault is untouched', res.notes.total === NOTES && res.notes.checked === NOTES && res.notes.copied === NOTES && res.attachments.checked === res.attachments.total && res.attachments.total === 5 && res.linksRewritten === 0 && res.sourceUntouched && res.linksKept > 30 && fs.existsSync(res.reportPath), JSON.stringify(res))
  same('cortex import: the vault is byte for byte and time for time as it was', snapshot(src), before)
  const libs = (await api.cortexImportLibraries())
  check('cortex import: a finished, verified transfer is recorded as a Cortex library', libs.length === 1 && libs[0].path === path.resolve(dest) && libs[0].source === path.resolve(src) && libs[0].notes === NOTES && libs[0].verifiedAt >= libs[0].importedAt, JSON.stringify(libs))
  same('cortex import: the team vault path is not switched', settings.vaultPath, vaultPathBefore)
  check('cortex import: the recorded library stops the ask for that vault', !(await api.cortexImportAsk()).vaults.some((v) => v.path === src))
  const rep = await api.cortexImportReport(dest)
  check('cortex import: the last report can be read back', !!rep && /Import complete/.test(rep.summary) && /Your original vault was not changed/.test(rep.summary), rep?.summary.slice(0, 80))
  same('cortex import: no report for a folder that has none', await api.cortexImportReport(path.join(home, 'nothing')), null)
  const ver = await api.cortexImportVerify(src, dest)
  check('cortex import: verify proves the library matches, by hash and by links', ver.ok && ver.identical === ver.checked && ver.linksIdentical === true && ver.damaged === 0 && ver.missing === 0, JSON.stringify(ver))
  same('cortex import: status of a finished library', (await api.cortexImportStatus(src, dest)).state, 'complete')

  // ───────────── update, and verify noticing damage and a vault that moved on ─────────────
  await c.pause(30)
  put(src, 'Home.md', '# Home, changed in Obsidian\n[[Links/Wikilinks]]\n')
  put(src, 'New/Added later.md', '[[Home]]')
  const stale = await api.cortexImportVerify(src, dest)
  check('cortex import: verify notices the vault changed after the transfer', !stale.ok && stale.sourceChanged === 1 && stale.notImported === 1, JSON.stringify(stale))
  const up = await api.cortexImportUpdate(src, dest)
  await until(c, () => !!api.cortexImportResult(up.id), 'the update to finish')
  const ur = api.cortexImportResult(up.id)!
  check('cortex import: an update copies only what changed and the library verifies again', ur.notes.copied === 2 && ur.notes.total === NOTES + 1 && (await api.cortexImportVerify(src, dest)).ok)
  check('cortex import: the library record is refreshed, not duplicated', (await api.cortexImportLibraries()).length === 1)
  fs.appendFileSync(path.join(dest, 'Home.md'), 'damage')
  const dmg = await api.cortexImportVerify(src, dest)
  check('cortex import: verify finds a damaged file', !dmg.ok && dmg.damaged === 1 && dmg.examples.includes('Home.md'), JSON.stringify(dmg))

  // ───────────── the refusal rules ─────────────
  const refuse = async (what: string, run: () => unknown): Promise<string> => {
    let m = ''
    try {
      await run()
    } catch (e) {
      m = (e as Error).message
    }
    check(`cortex import: refuses ${what}`, !!m, m)
    return m
  }
  check('cortex import: a library inside the vault is refused at once, with the reason', /inside the vault/.test(await refuse('a library inside the vault', () => api.cortexImportStart(src, path.join(src, 'Library')))))
  await refuse('the vault folder itself as the library', () => api.cortexImportStart(src, src))
  await refuse('a vault inside the library folder', () => api.cortexImportStart(src, path.dirname(src)))
  await refuse('a vault that is not there', () => api.cortexImportStart(path.join(src, 'nope'), path.join(home, 'x')))
  sent = []
  put(path.join(home, 'Cortex', 'taken'), 'Mine.md', 'x')
  const taken = await api.cortexImportStart(src, path.join(home, 'Cortex', 'taken'))
  await until(c, () => sent.some((s) => s.payload.id === taken.id && s.payload.phase === 'error'), 'the error for a destination with files')
  check('cortex import: a destination that already has files ends in an error event, and the files stay', /not empty/.test(sent.at(-1)?.payload.message || '') && fs.readFileSync(path.join(home, 'Cortex', 'taken', 'Mine.md'), 'utf8') === 'x' && api.cortexImportResult(taken.id) === null)
  sent = []
  const again = await api.cortexImportStart(src, dest)
  await until(c, () => sent.some((s) => s.payload.id === again.id && s.payload.phase === 'error'), 'the error for a second new transfer')
  check('cortex import: a second new transfer into a finished library points to update', /update/i.test(sent.at(-1)?.payload.message || ''), sent.at(-1)?.payload.message)
  sent = []
  const wrong = await api.cortexImportUpdate(other, dest)
  await until(c, () => sent.some((s) => s.payload.id === wrong.id && s.payload.phase === 'error'), 'the error for an update from another vault')
  check('cortex import: an update from a different vault than the library came from is refused', /imported from/.test(sent.at(-1)?.payload.message || ''), sent.at(-1)?.payload.message)

  // ───────────── cancel and resume ─────────────
  sent = []
  const dest2 = path.join(home, 'Cortex', 'lib2')
  let cancelled: string | null = null
  const api2 = cortexImportApi({
    settings: () => settings as never,
    updateSettings: (p) => void (settings = { ...settings, ...p }),
    send: (channel, payload) => {
      const e = payload as CortexImportEvent
      sent.push({ channel, payload: e })
      if (e.phase === 'copy' && e.done >= 2 && !cancelled) {
        cancelled = e.id
        api2.cortexImportCancel(e.id)
      }
    },
    pickFolder: async () => null,
    detectVaults: () => vaults,
    defaultDestination: (n) => path.join(home, 'Cortex', n),
  })
  const lib2Before = (settings.cortexLibraries as unknown[]).length
  const run1 = await api2.cortexImportStart(src, dest2)
  await until(c, () => sent.some((s) => s.payload.id === run1.id && s.payload.phase === 'cancelled'), 'the cancel to take effect')
  check('cortex import: cancel ends in a cancelled event with no result and nothing recorded', api2.cortexImportResult(run1.id) === null && (settings.cortexLibraries as unknown[]).length === lib2Before)
  same('cortex import: status of a cancelled transfer says it can be resumed', (await api2.cortexImportStatus(src, dest2)).state, 'interrupted')
  const run2 = await api2.cortexImportStart(src, dest2)
  await until(c, () => !!api2.cortexImportResult(run2.id), 'the resumed transfer to finish')
  const r2 = api2.cortexImportResult(run2.id)!
  check('cortex import: starting again resumes and finishes, every file read back', r2.notes.checked === r2.notes.total && r2.attachments.checked === r2.attachments.total && (await api2.cortexImportVerify(src, dest2)).ok, JSON.stringify(r2))
  check('cortex import: the resumed library is recorded too', (settings.cortexLibraries as unknown[]).length === lib2Before + 1)

  // ───────────── the index step, and defaults ─────────────
  sent = []
  let indexed = ''
  const api3 = cortexImportApi({
    settings: () => settings as never,
    updateSettings: (p) => void (settings = { ...settings, ...p }),
    send: (channel, payload) => void sent.push({ channel, payload: payload as CortexImportEvent }),
    pickFolder: async () => null,
    detectVaults: () => vaults,
    defaultDestination: (n) => path.join(home, 'Cortex', n),
    afterImport: async ({ destination, progress }) => {
      indexed = destination
      progress(1, 2, 'Building the search index')
      return { review: 3 }
    },
  })
  const dflt = await api3.cortexImportDefaultDestination(src)
  same('cortex import: the default destination is the Cortex folder plus the vault name', dflt, path.join(home, 'Cortex', path.basename(src)))
  same('cortex import: choosing another folder goes through the picker', await api.cortexImportPickDestination(), path.join(home, 'Picked'))
  const s3 = await api3.cortexImportStart(src)
  await until(c, () => !!api3.cortexImportResult(s3.id), 'the transfer with an index step')
  check('cortex import: with no destination given, the library goes to the default one', api3.cortexImportResult(s3.id)?.destination === path.resolve(dflt))
  check('cortex import: the index step runs after the files are verified and adds its review items', indexed === path.resolve(dflt) && sent.some((s) => s.payload.phase === 'index' && s.payload.message === 'Building the search index') && api3.cortexImportResult(s3.id)!.review >= 3)

  // ───────────── the settings round-trip on a real hub ─────────────
  const { hub, dataDir } = await c.freshHub('cortex-import')
  try {
    hub.updateSettings({ cortexLibraries: [{ path: dest, name: 'lib1', source: src, importedAt: 1, verifiedAt: 2, notes: 20, attachments: 5, bytes: 1, reportPath: 'x' }], cortexImportDismissed: ['c:\\v'] })
    const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'))
    check('cortex import: libraries and dismissals are saved with the app settings', saved.cortexLibraries?.[0]?.path === dest && saved.cortexImportDismissed?.[0] === 'c:\\v')
  } finally {
    await hub.dispose()
  }

  made.forEach(rmrf)
  rmrf(path.join(os.tmpdir(), 'cortex-import-leftover'))
}

async function until(c: Ctx, test: () => boolean, what: string): Promise<void> {
  // The suite's own until() looks again only when a hub emits something. A transfer emits nothing
  // there, so this one polls (the full suite timed out here whenever the hub happened to be quiet).
  for (let waited = 0; waited < 60000 && !test(); waited += 25) await c.pause(25)
  if (!test()) throw new Error(`timed out waiting for: ${what}`)
}
