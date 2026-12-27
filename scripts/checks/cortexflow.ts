import type { Ctx } from './ctx'
import type { CortexImportEvent, CortexImportPreview, CortexImportResult, DetectedVault } from '../../src/shared/cortex-types'
import * as F from '../../src/renderer/src/components/cortex/importFlow'

// "Bring your knowledge to Cortex": the rules of the screen (which step, what Enter and Esc do, the numbers and
// words, the arriving-notes graph) as plain functions. The component only draws what these say.

const vault = (name: string, over: Partial<DetectedVault> = {}): DetectedVault => ({ path: `C:\\Notes\\${name}`, name, ...over })
const preview = (over: Partial<CortexImportPreview> = {}): CortexImportPreview => ({
  path: 'C:\\Notes\\Vault', name: 'Vault', notes: 1492, attachments: 117, bytes: 214 * 1024 * 1024, links: 19446, unresolvedLinks: 1021, unresolvedTargets: 435, orphans: 92, largeNotes: 10, largestBytes: 319 * 1024, bases: 32, canvases: 3, tags: 40, attention: [], scannedMs: 2000, ...over,
})
const ev = (phase: CortexImportEvent['phase'], done = 0, total = 100, over: Partial<CortexImportEvent> = {}): CortexImportEvent => ({ id: 'job1', phase, done, total, ...over })
const result = (over: Partial<CortexImportResult> = {}): CortexImportResult => ({
  id: 'job1', destination: 'C:\\Users\\a\\Cortex\\Vault', notes: { copied: 1492, checked: 1492, total: 1492 }, attachments: { copied: 117, checked: 117, total: 117 }, linksKept: 19446, linksRewritten: 0, sourceUntouched: true, elapsedMs: 72_000, review: 7, reportPath: 'C:\\Users\\a\\Cortex\\Vault\\.cortex\\import-report.md', ...over,
})

/** Runs actions through the reducer, one after another. */
const play = (actions: F.FlowAction[], from: F.FlowState = F.initialFlow): F.FlowState => actions.reduce(F.reduce, from)
const found = (): F.FlowState => play([{ type: 'detected', vaults: [vault('Vault', { lastOpened: 5 }), vault('Work', { lastOpened: 9 })] }])
const looked = (): F.FlowState => play([{ type: 'review' }, { type: 'scanStart', path: 'C:\\Notes\\Work' }, { type: 'previewed', path: 'C:\\Notes\\Work', preview: preview({ path: 'C:\\Notes\\Work', name: 'Work' }) }], found())
const running = (): F.FlowState => play([{ type: 'starting' }, { type: 'started', id: 'job1' }], looked())

export default async function checks(c: Ctx): Promise<void> {
  // ── which vault starts chosen
  c.same('cortex flow: no vaults, nothing to choose', F.pickDefault([]), null)
  c.same('cortex flow: the vault open in Obsidian wins over a newer one', F.pickDefault([vault('Old', { lastOpened: 1, open: true }), vault('New', { lastOpened: 99 })])?.name, 'Old')
  c.same('cortex flow: otherwise the most recently opened', F.pickDefault([vault('A', { lastOpened: 5 }), vault('B', { lastOpened: 50 }), vault('C', { lastOpened: 7 })])?.name, 'B')
  c.same('cortex flow: a vault with no date comes last', F.sortVaults([vault('Undated'), vault('Dated', { lastOpened: 1 })]).map((v) => v.name), ['Dated', 'Undated'])
  c.same('cortex flow: a folder chosen by hand is listed once, whatever the slashes and capitals', F.allVaults({ vaults: [vault('Vault')], extra: { path: 'c:/notes/vault/', name: 'vault' } }).length, 1)

  // ── bytes, time and words
  c.same('cortex flow: bytes', [F.bytesLabel(0), F.bytesLabel(1023), F.bytesLabel(1024), F.bytesLabel(1536)], ['0 B', '1023 B', '1 KB', '1.5 KB'])
  c.same('cortex flow: bytes, whole from 100 up and one decimal below', [F.bytesLabel(214 * 1024 * 1024), F.bytesLabel(1.234 * 1024 * 1024), F.bytesLabel(3.2 * 1024 ** 3)], ['214 MB', '1.2 MB', '3.2 GB'])
  c.same('cortex flow: bytes roll over to the next unit, and nonsense is zero', [F.bytesLabel(1024 * 1023.9), F.bytesLabel(-5), F.bytesLabel(NaN)], ['1 MB', '0 B', '0 B'])
  c.same('cortex flow: time left', [F.etaLabel(undefined), F.etaLabel(NaN), F.etaLabel(300), F.etaLabel(3000), F.etaLabel(40_000), F.etaLabel(58_000), F.etaLabel(125_000), F.etaLabel(3_700_000)], ['', '', 'Almost done', 'A few seconds left', 'About 40 seconds left', 'About 1 minute left', 'About 2 minutes left', 'About 1 hour left'])
  c.same('cortex flow: how long it took', [F.tookLabel(72_000), F.tookLabel(8000), F.tookLabel(200), F.tookLabel(60_000), F.tookLabel(3_720_000)], ['1 minute 12 seconds', '8 seconds', 'under a second', '1 minute', '1 hour 2 minutes'])
  c.same('cortex flow: when a vault was opened', [F.openedLabel(undefined), F.openedLabel(Date.now()), F.openedLabel(Date.now() - 86_400_000), F.openedLabel(Date.now() - 3 * 86_400_000), F.openedLabel(Date.now() - 9 * 86_400_000)], ['', 'opened today', 'opened yesterday', 'opened 3 days ago', 'opened last week'])
  c.same('cortex flow: paths', [F.joinPath('C:\\Users\\a', 'Vault'), F.joinPath('/home/a/', 'Vault'), F.defaultDestination('C:\\Users\\a', 'Vault'), F.lastPart('C:\\Notes\\Vault\\')], ['C:\\Users\\a\\Vault', '/home/a/Vault', 'C:\\Users\\a\\Cortex\\Vault', 'Vault'])
  c.same('cortex flow: the first sentence follows the count', [F.foundLead(1).startsWith('Ensemble found an Obsidian vault'), F.foundLead(3).includes(`${(3).toLocaleString()} Obsidian vaults`), F.foundLead(0).startsWith('Choose the folder')], [true, true, true])
  c.same('cortex flow: an IPC error loses its wrapper, and nothing becomes the fallback', [F.errorSentence(new Error("Error invoking remote method 'cortex:import-preview': Error: ENOENT: no such file or directory, scandir 'C:\\x'"), 'fallback').includes('Error invoking'), F.errorSentence(undefined, 'Fallback.'), F.errorSentence(new Error(''), 'Fallback.')], [false, 'Fallback.', 'Fallback.'])

  // ── progress
  c.same('cortex flow: percent starts at 0 and ends at 100 only when done', [F.percent(null), F.percent(ev('read')), F.percent(ev('done', 100)), F.percent(ev('index', 100, 100))], [0, 0, 100, 99])
  c.same('cortex flow: percent across the phases', [F.percent(ev('copy', 50)), F.percent(ev('copy', 100)), F.percent(ev('check', 0)), F.percent(ev('check', 100)), F.percent(ev('links', 100))], [25, 50, 50, 90, 95])
  c.check('cortex flow: percent never moves backwards from one phase to the next', F.fraction(ev('copy', 100)) <= F.fraction(ev('check', 0)) && F.fraction(ev('check', 100)) <= F.fraction(ev('links', 0)) && F.fraction(ev('links', 100)) <= F.fraction(ev('index', 0)))
  c.same('cortex flow: the percent is not off by one on awkward fractions', [58, 29, 7, 70].map((d) => F.percent(ev('copy', d, 100))), [29, 14, 3, 35])
  c.same('cortex flow: done above total and an empty total do not break the percent', [F.percent(ev('copy', 500, 100)), F.percent(ev('copy', 5, 0))], [50, 0])
  const states = (e: CortexImportEvent | null): string => F.phaseSteps(e).map((s) => s.state[0]).join('')
  c.same('cortex flow: before any event the first step runs', states(null), 'ntttt')
  c.same('cortex flow: copying: read done, copy running', states(ev('copy', 5)), 'dnttt')
  c.same('cortex flow: indexing: four done, one running', states(ev('index', 1)), 'ddddn')
  c.same('cortex flow: when done all five are done', states(ev('done', 100)), 'ddddd')
  c.same('cortex flow: the steps keep the order read, copy, check, links, index', F.phaseSteps(null).map((s) => s.key), ['read', 'copy', 'check', 'links', 'index'])
  c.same('cortex flow: the line under a step', [F.stepDetail('copy', 'now', ev('copy', 3, 9, { file: 'A/b.md' })), F.stepDetail('check', 'todo', ev('copy', 3, 9, { file: 'A/b.md' })), F.stepDetail('read', 'done', null, preview()), F.stepDetail('links', 'now', ev('links', 1, 2, { message: '19,446 links' }))], ['A/b.md', undefined, `${(1492).toLocaleString()} notes, 117 files`, '19,446 links'])
  c.same('cortex flow: the count beside the percent and the ETA only when measured', [F.countLabel(ev('copy', 931, 1609)), F.countLabel(ev('copy', 0, 1)), F.countLabel(null), F.progressLead(ev('copy', 1, 2, { etaMs: 40_000 })), F.progressLead(ev('copy', 1, 2))], [`${(931).toLocaleString()} of ${(1609).toLocaleString()} files`, '0 of 1 file', '', 'About 40 seconds left. You can keep using Ensemble.', 'You can keep using Ensemble.'])

  // ── the preview and the result
  c.same('cortex flow: preview tiles say one or many', [F.previewTiles(preview({ notes: 1, links: 1, attachments: 1 })).map((t) => t.label), F.previewTiles(preview()).map((t) => t.label)], [['note', 'picture or file', 'in total', 'link between notes'], ['notes', 'pictures and files', 'in total', 'links between notes']])
  c.same('cortex flow: count grammar for singular and plural review lines', [F.plural(1, 'link'), F.plural(2, 'link'), F.reviewLine(1), F.reviewLine(2)], ['1 link', '2 links', '1 thing is worth a look: conflicting facts, missing sources, notes without links.', '2 things are worth a look: conflicting facts, missing sources, notes without links.'])
  c.same('cortex flow: the pills on a vault card', F.previewPills(preview()).map((p) => `${p.k} ${p.v}`), ['Notes ' + (1492).toLocaleString(), 'Attachments 117', 'Size 214 MB', 'Links ' + (19446).toLocaleString()])
  c.check('cortex flow: an empty folder is recognised, and one with only pictures is not', F.isEmptyVault(preview({ notes: 0, attachments: 0 })) && !F.isEmptyVault(preview({ notes: 0, attachments: 3 })))
  const rows = F.doneRows(result(), 'C:\\Notes\\Vault')
  c.check('cortex flow: a clean result is verified, in the words of the design', F.allVerified(rows) && rows[0].title === `${(1492).toLocaleString()} of ${(1492).toLocaleString()} notes` && rows[2].title === `${(19446).toLocaleString()} links kept, 0 rewritten` && rows[3].detail.startsWith('C:\\Notes\\Vault had the same fingerprint'), JSON.stringify(rows))
  c.check('cortex flow: a rewritten link is never called verified', !F.allVerified(F.doneRows(result({ linksRewritten: 2 }), 'x')) && /2 rewritten/.test(F.doneRows(result({ linksRewritten: 2 }), 'x')[2].title))
  c.check('cortex flow: a vault that changed during the copy says so', !F.allVerified(F.doneRows(result({ sourceUntouched: false }), 'C:\\Notes\\Vault')) && /changed while it was copied/.test(F.doneRows(result({ sourceUntouched: false }), 'x')[3].title))
  c.same('cortex flow: a folder path is shown with one kind of slash', [F.shownPath('C:/Users/ana/Cortex\\Notes'), F.shownPath('/home/ana/Cortex/Notes')], ['C:\\Users\\ana\\Cortex\\Notes', '/home/ana/Cortex/Notes'])
  c.check('cortex flow: a transfer that was stopped and carried on is all good when every file checks out', (() => { const r = F.doneRows(result({ notes: { copied: 993, checked: 998, total: 998 } }), 'x'); return r[0].ok && F.allVerified(r) && /998 of 998 notes/.test(r[0].title) })())
  c.check('cortex flow: files that were not checked are counted, not hidden', (() => { const r = F.doneRows(result({ notes: { copied: 1492, checked: 1490, total: 1492 } }), 'x'); return !r[0].ok && /2 could not be checked/.test(r[0].detail) && r[1].ok })())
  c.same('cortex flow: the review line', [F.reviewLine(0), F.reviewLine(1), F.reviewLine(7)], ['', '1 thing is worth a look: conflicting facts, missing sources, notes without links.', '7 things are worth a look: conflicting facts, missing sources, notes without links.'])

  // ── the screens, step by step
  c.same('cortex flow: the first screen is the scan', F.initialFlow.step, 'scan')
  const two = found()
  c.check('cortex flow: two vaults found: the more recent one is chosen and the screen is "found"', two.step === 'found' && two.picked === 'C:\\Notes\\Work' && two.vaults?.length === 2 && F.pickedVault(two)?.name === 'Work')
  c.same('cortex flow: no vaults found is the empty state', play([{ type: 'detected', vaults: [] }]).step, 'none')
  c.same('cortex flow: an unreadable Obsidian list is the same empty state, not an error', [play([{ type: 'detectFailed' }]).step, play([{ type: 'detectFailed' }]).error], ['none', null])
  const manual = play([{ type: 'detectFailed' }, { type: 'addFolder', vault: { path: 'D:\\Docs\\Notes', name: 'Notes' } }])
  c.check('cortex flow: a folder chosen by hand is chosen and shown', manual.step === 'found' && manual.picked === 'D:\\Docs\\Notes' && F.allVaults(manual).length === 1)
  c.check('cortex flow: a folder chosen while the scan is still running survives its answer', (() => { const s = play([{ type: 'addFolder', vault: { path: 'D:\\X', name: 'X' } }, { type: 'detected', vaults: [vault('Vault')] }]); return s.step === 'found' && s.picked === 'D:\\X' && F.allVaults(s).length === 2 })())
  c.same('cortex flow: choosing another card changes the choice and drops a custom destination', (() => { const s = play([{ type: 'destination', path: 'E:\\x' }, { type: 'pick', path: 'C:\\Notes\\Vault' }], two); return [s.picked, s.destination] })(), ['C:\\Notes\\Vault', null])
  c.check('cortex flow: the look at a vault starts once, and not again while it runs or after it answered', (() => {
    const a = two
    const b = play([{ type: 'scanStart', path: a.picked! }], a)
    const d = play([{ type: 'previewed', path: a.picked!, preview: preview() }], b)
    return F.needsScan(a) && !F.needsScan(b) && F.isScanning(b) && !F.needsScan(d) && !F.isScanning(d) && !!F.previewOf(d)
  })())
  const look = looked()
  c.check('cortex flow: "See what is inside" shows the preview from the one look already made', look.step === 'preview' && F.previewOf(look)?.name === 'Work' && !F.needsScan(look))
  c.check('cortex flow: a failed look on the first screen is silent and is not retried by itself', (() => { const s = play([{ type: 'previewFailed', path: two.picked!, message: 'no' }], two); return s.step === 'found' && s.error === null && !F.needsScan(s) })())
  c.check('cortex flow: a failed look on the second screen is the error card, and Try again looks again', (() => {
    const failed = play([{ type: 'review' }, { type: 'previewFailed', path: two.picked!, message: 'That folder cannot be read.' }], two)
    const again = F.reduce(failed, { type: 'retry' })
    return failed.step === 'error' && failed.error === 'That folder cannot be read.' && failed.returnTo === 'found' && again.step === 'preview' && F.needsScan(again) && F.reduce(failed, { type: 'back' }).step === 'found'
  })())
  c.same('cortex flow: the copy goes where the person said, else to Cortex in their home folder', [F.destinationOf(look, 'C:\\Users\\a'), F.destinationOf(F.reduce(look, { type: 'destination', path: 'E:\\Mine\\Work' }), 'C:\\Users\\a')], ['C:\\Users\\a\\Cortex\\Work', 'E:\\Mine\\Work'])
  c.check('cortex flow: Bring it in needs the numbers first and cannot be pressed twice', (() => { const early = F.reduce(play([{ type: 'review' }], two), { type: 'starting' }); const once = play([{ type: 'starting' }], look); return !early.starting && once.starting && F.reduce(once, { type: 'starting' }) === once })())

  // ── the copy
  const run = running()
  c.check('cortex flow: started: the screen is the progress', run.step === 'running' && run.jobId === 'job1' && run.pct === 0 && !run.starting)
  const mid = play([{ type: 'event', event: ev('copy', 50, 100, { file: 'A/one.md' }) }], run)
  c.check('cortex flow: an event moves the percent and keeps the file', mid.pct === 25 && mid.event?.file === 'A/one.md')
  c.check('cortex flow: an event of another run is ignored', F.reduce(mid, { type: 'event', event: { ...ev('copy', 99), id: 'other' } }) === mid)
  c.check('cortex flow: a late event of an earlier phase does not move the screen back', (() => { const s = play([{ type: 'event', event: ev('check', 10) }, { type: 'event', event: ev('copy', 99) }], run); return s.event?.phase === 'check' && s.pct === 54 })())
  c.check('cortex flow: the percent never falls inside a phase either', play([{ type: 'event', event: ev('copy', 80) }, { type: 'event', event: ev('copy', 60) }], run).pct === 40)
  c.check('cortex flow: an event that arrives before the run id is kept and used when the id lands', (() => {
    const early = play([{ type: 'starting' }, { type: 'event', event: ev('copy', 40, 100, { file: 'B/x.md' }) }, { type: 'started', id: 'job1' }], look)
    return early.step === 'running' && early.pct === 20 && early.seen.length === 1 && early.seen[0].file === 'B/x.md'
  })())
  c.check('cortex flow: an early event of some other run is dropped when the id lands', play([{ type: 'starting' }, { type: 'event', event: { ...ev('copy', 40), id: 'zzz' } }, { type: 'started', id: 'job1' }], look).event === null)
  c.check('cortex flow: the copy finishing waits for the verified result, then shows it', (() => {
    const last = play([{ type: 'event', event: ev('done', 100) }], run)
    const done = F.reduce(last, { type: 'resulted', result: result() })
    return last.step === 'running' && last.pct === 100 && done.step === 'done' && done.result?.review === 7 && F.reduce(last, { type: 'resulted', result: result({ id: 'other' }) }) === last
  })())
  c.check('cortex flow: a result that cannot be read is an error that says the copy finished', (() => { const s = play([{ type: 'event', event: ev('done', 100) }, { type: 'resultFailed' }], run); return s.step === 'error' && /finished/.test(s.error || '') && s.returnTo === 'preview' })())
  c.check('cortex flow: an error event stops the screen with its words, and Try again returns to the numbers', (() => {
    const s = play([{ type: 'event', event: ev('error', 10, 100, { message: 'The disk is full.' }) }], run)
    const again = F.reduce(s, { type: 'retry' })
    return s.step === 'error' && s.error === 'The disk is full.' && again.step === 'preview' && again.jobId === null && again.seen.length === 0 && !!F.previewOf(again)
  })())
  c.check('cortex flow: a start that fails says so and goes back to the numbers', (() => { const s = play([{ type: 'starting' }, { type: 'startFailed', message: 'No room.' }], look); return s.step === 'error' && s.error === 'No room.' && !s.starting && F.reduce(s, { type: 'back' }).step === 'preview' })())
  c.check('cortex flow: Cancel answers at once, and what the importer says afterwards changes nothing', (() => {
    const s = F.reduce(mid, { type: 'cancelling' })
    return s.step === 'cancelled' && F.reduce(s, { type: 'event', event: ev('copy', 90) }) === s && F.reduce(s, { type: 'event', event: ev('cancelled') }) === s && F.reduce(s, { type: 'retry' }).step === 'preview'
  })())
  c.check('cortex flow: Cancel before the copy started does nothing', F.reduce(look, { type: 'cancelling' }) === look)

  // ── keyboard
  c.same('cortex flow: Esc: close from the first screens and the end, back from the middle, nothing while copying', [F.escapeAction(F.initialFlow), F.escapeAction(two), F.escapeAction(look), F.escapeAction(run), F.escapeAction(F.reduce(run, { type: 'cancelling' })), F.escapeAction({ ...F.initialFlow, step: 'done' })], ['close', 'close', 'back', 'none', 'back', 'close'])
  c.same('cortex flow: Enter does what the main button does on every screen', [F.enterAction(F.initialFlow), F.enterAction(two), F.enterAction(play([{ type: 'detected', vaults: [] }])), F.enterAction(look), F.enterAction(play([{ type: 'review' }], two)), F.enterAction(run), F.enterAction({ ...F.initialFlow, step: 'done' }), F.enterAction({ ...F.initialFlow, step: 'error' }), F.enterAction({ ...F.initialFlow, step: 'cancelled' })], ['none', 'review', 'choose', 'start', 'none', 'none', 'open', 'retry', 'retry'])
  c.same('cortex flow: Enter does not start an empty vault', F.enterAction(play([{ type: 'review' }, { type: 'previewed', path: two.picked!, preview: preview({ notes: 0, attachments: 0 }) }], two)), 'none')

  // ── the arriving-notes graph
  const names = ['Knowledge/Sources/a.md', 'Knowledge/Sources/b.md', 'Knowledge/Concepts/c.md', 'Projects/p.md', 'Projects/q.md', 'Inbox.md']
  const seen = names.map((file, i) => ({ file, at: (i + 1) / 10 }))
  c.check('cortex flow: the same names draw the same picture every time', JSON.stringify(F.graphDots(seen)) === JSON.stringify(F.graphDots(seen.map((s) => ({ ...s })))))
  c.check('cortex flow: every dot stays inside the box, clear of the caption corner', F.graphDots(seen.concat(Array.from({ length: 300 }, (_, i) => ({ file: `F${i % 9}/n${i}.md`, at: 0.5 })))).every((d) => d.x >= 14 && d.x <= F.GRAPH_W - 14 && d.y >= 14 && d.y <= F.GRAPH_H - 30 && d.r > 2 && d.r < 5))
  const dots = F.graphDots(seen)
  c.check('cortex flow: notes of one top-level folder share a colour, another folder has another, top-level notes are slate', dots[0].accent === dots[1].accent && dots[0].accent === dots[2].accent && dots[0].accent !== dots[3].accent && dots[3].accent === dots[4].accent && dots[5].accent === 'slate' && !F.FOLDER_ACCENTS.includes(dots[5].accent as never))
  c.same('cortex flow: folders take colours in the order they first appear', F.folderColours(['Z/a.md', 'A/b.md', 'Z/c.md']).get('Z'), F.FOLDER_ACCENTS[0])
  c.check('cortex flow: a new file never moves or recolours the dots already there', (() => { const before = F.graphDots(seen.slice(0, 4)); const after = F.graphDots([...seen.slice(0, 4), { file: 'New/x.md', at: 0.9 }]); return before.every((d, i) => d.x === after[i].x && d.y === after[i].y && d.accent === after[i].accent) })())
  c.check('cortex flow: two files with different names do not land on the same spot', new Set(F.graphDots(Array.from({ length: 40 }, (_, i) => ({ file: `Same/note ${i}.md`, at: 0 }))).map((d) => `${d.x.toFixed(2)},${d.y.toFixed(2)}`)).size === 40)
  c.same('cortex flow: dots arrive in proportion to progress', [0, 0.25, 0.55, 1].map((p) => F.graphFrame(dots, p).arrived.length), [0, 2, 5, 6])
  c.check('cortex flow: the ring is on the newest arrival', F.graphFrame(dots, 0.55).newest?.file === 'Projects/q.md' && F.graphFrame(dots, 0).newest === null)
  c.check('cortex flow: lines join notes of the same folder only, never longer than the reach, at most one per dot', (() => {
    const crowd = F.graphDots(Array.from({ length: 120 }, (_, i) => ({ file: `${['A', 'B', 'C'][i % 3]}/n${i}.md`, at: i / 120 })))
    const f = F.graphFrame(crowd, 1)
    return f.edges.length > 60 && f.edges.length < 120 && f.edges.every(([a, b]) => a.accent === b.accent && Math.hypot(a.x - b.x, a.y - b.y) <= F.EDGE_REACH + 1e-9 && a.i < b.i) && new Set(f.edges.map(([, b]) => b.file)).size === f.edges.length
  })())
  c.check('cortex flow: progress outside 0 to 1 is held to it', F.graphFrame(dots, 9).arrived.length === 6 && F.graphFrame(dots, -3).arrived.length === 0)
  c.check('cortex flow: no names, no dots', F.graphDots([]).length === 0 && F.graphFrame([], 0.5).newest === null)
  c.same('cortex flow: the graph sees the copy phase only: nothing before it, all of it after', [F.copyProgress(ev('read')), F.copyProgress(ev('copy', 25)), F.copyProgress(ev('check', 3)), F.copyProgress(null)], [0, 0.25, 1, 0])
  const small = F.remember([], ev('copy', 5, 50, { file: 'A/x.md' }))
  c.check('cortex flow: a file is remembered once, with how far into the copy it came', small.length === 1 && small[0].at === 0.1 && F.remember(small, ev('copy', 6, 50, { file: 'A/x.md' })) === small && F.remember(small, ev('copy', 6, 50)) === small)
  c.check('cortex flow: a vault of thousands still draws a few hundred dots, spread over the run', (() => {
    let s: F.SeenFile[] = []
    for (let i = 0; i < 5000; i++) s = F.remember(s, ev('copy', i, 5000, { file: `Folder ${i % 12}/note ${i}.md` }))
    const early = s.filter((d) => d.at < 0.5).length
    return s.length > 300 && s.length < 500 && early > 100 && early < s.length - 100
  })())
}
