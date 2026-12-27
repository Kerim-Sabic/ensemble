import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { cortexApi, type CortexCtx } from '../../src/main/cortex/ipc'
import { Vault } from '../../src/main/vault'
import { LOBES, lobeKeyOf } from '../../src/cortex/organize'
import { ToyEmbedder } from '../../src/cortex/test/helpers'
import { REWIRE_NOTES } from '../../src/cortex/test/rewire-fixture'
import type { CortexResortProgress } from '../../src/shared/cortex-types'

// Cortex Rewire, through the calls the window makes: every note placed, topics, better connections, what is kept,
// what the graph and the reader get, links written and taken back, and stopping. On an invented library made here
// (Northwind, Harbor Audio, Ada). Nothing touches a real library.
export default async function checks(c: Ctx): Promise<void> {
  const made: string[] = []
  const library = (): string => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-rewire-'))
    made.push(root)
    for (const n of REWIRE_NOTES) {
      fs.mkdirSync(path.dirname(path.join(root, n.path)), { recursive: true })
      fs.writeFileSync(path.join(root, n.path), n.text)
    }
    return root
  }
  const sums = (root: string): string => {
    const h = crypto.createHash('sha1')
    for (const n of [...REWIRE_NOTES].sort((a, b) => (a.path < b.path ? -1 : 1))) h.update(n.path).update(fs.readFileSync(path.join(root, n.path)))
    return h.digest('hex')
  }
  const api = (root: string, more: Partial<CortexCtx> = {}): { api: ReturnType<typeof cortexApi>; events: CortexResortProgress[] } => {
    const events: CortexResortProgress[] = []
    const state = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-rewire-state-'))
    made.push(state)
    return { events, api: cortexApi({ vaultPath: () => root, stateDir: state, send: (channel, payload) => void (channel === 'cortex:resort' && events.push(payload as CortexResortProgress)), ...more }) }
  }

  try {
    // ── one Rewire, kept
    const root = library()
    const before = sums(root)
    const a = api(root)
    c.check('rewire: nothing is kept before the first Rewire', (await a.api.cortexResortLast()) === null && (await a.api.cortexGraph({ orphans: true })).nodes.every((n) => !n.sortedRegion && !n.topic))
    const report = await a.api.cortexResort()
    c.check('rewire: every note is placed, in one of the lobes or a region of its own', report.notes === REWIRE_NOTES.length && report.placements.length === REWIRE_NOTES.length && report.placements.every((p) => report.regions.some((r) => r.region === p.region)), `${report.placements.length} of ${REWIRE_NOTES.length}`)
    c.check('rewire: all ten lobes are in the legend, each with a plain meaning and a colour', LOBES.every((l) => report.regions.some((r) => lobeKeyOf(r.region) === l.key && r.meaning.length > 3 && /^#[0-9a-f]{6}$/.test(r.color))), report.regions.map((r) => r.region).join(' | '))
    const own = report.placements.filter((p) => p.source === 'note')
    c.check("rewire: a note's own brain_region wins", own.length === 4 && own.every((p) => p.confidence === 1 && REWIRE_NOTES.find((n) => n.path === p.path)!.text.includes(`brain_region: ${p.region}`)), JSON.stringify(own))
    const told = report.placements.filter((p) => p.source !== 'note' && REWIRE_NOTES.find((n) => n.path === p.path)?.lobe && !REWIRE_NOTES.find((n) => n.path === p.path)!.neutral)
    const right = told.filter((p) => lobeKeyOf(p.region) === REWIRE_NOTES.find((n) => n.path === p.path)!.lobe).length
    c.check('rewire: notes whose folder or type says what they are land in that lobe (9 in 10 or better)', right / told.length >= 0.9, `${right}/${told.length}`)
    c.check('rewire: 6 to 14 topics, named in two to four words, each its own colour', report.topics.length >= 6 && report.topics.length <= 14 && report.topics.every((t) => { const w = t.name.split(' ').filter((x) => x !== 'and').length; return w >= 2 && w <= 4 }) && new Set(report.topics.map((t) => t.color)).size === report.topics.length, report.topics.map((t) => t.name).join(' | '))
    const linked = new Set<string>()
    for (const e of (await a.api.cortexGraph({ orphans: true })).edges) if (!e.suggested) linked.add([e.source, e.target].sort().join('\n'))
    c.check('rewire: 30 or more suggested links, strongest first, none already written, each with a reason', report.suggestions.length >= 30 && report.suggestions.every((s, i) => !linked.has([s.source, s.target].sort().join('\n')) && /^[A-Z].*\.$/.test(s.why) && (!i || s.score <= report.suggestions[i - 1].score)), `${report.suggestions.length}`)
    c.check('rewire: orphans get links, twins are found, and the notes nobody wrote are listed by how often they are asked for', report.orphans.length >= 12 && report.orphans.filter((o) => o.best.length >= 1 && o.best.length <= 3).length >= report.orphans.length * 0.7 && report.duplicates.length >= 2 && report.missing[0]?.target === 'Pricing FAQ' && report.missing[0].from.length === 3, `${report.orphans.length} orphans, ${report.duplicates.length} twins, ${report.missing.length} missing`)
    c.check('rewire: progress goes reading, placing, linking, naming, done', ['reading', 'placing', 'linking', 'naming', 'done'].every((p) => a.events.some((e) => e.phase === p)) && a.events[a.events.length - 1].phase === 'done' && /^Rewired \d+ notes$/.test(a.events[a.events.length - 1].message || ''), a.events.map((e) => e.phase).join(','))
    const said = [...a.events.map((e) => e.message || ''), ...report.suggestions.map((s) => s.why), ...report.topics.map((t) => t.name), ...report.regions.map((r) => r.meaning)].join('\n')
    c.check('rewire: what a person reads says Rewire, never Re-sort', !/re-?sort/i.test(said) && /Rewired/.test(said))
    c.check('rewire: the result is kept in <library>/.cortex/resort.json and no note was touched', fs.existsSync(path.join(root, '.cortex', 'resort.json')) && sums(root) === before)
    const last = await a.api.cortexResortLast()
    c.same('rewire: the kept report is the one that was returned', last, report)
    const again = await a.api.cortexResort()
    c.same('rewire: a second Rewire of an unchanged library gives the same topics, ids and colours', again.topics, report.topics)
    c.same('rewire: and the same placements', again.placements, report.placements)

    // ── what the graph and the reader get
    const graph = await a.api.cortexGraph({ orphans: true })
    const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
    c.check('rewire: the graph carries where each note was placed and its topic', report.placements.every((p) => (p.source === 'note' ? !nodes.get(p.path)?.sortedRegion && !!nodes.get(p.path)?.region : nodes.get(p.path)?.sortedRegion === p.region) && nodes.get(p.path)?.topic === p.topic))
    const soft = graph.edges.filter((e) => e.suggested)
    c.check('rewire: the suggested links are on the graph as suggested edges with their strength', soft.length === report.suggestions.length && soft.every((e) => (e.weight || 0) > 0 && (e.weight || 0) <= 1 && !linked.has([e.source, e.target].sort().join('\n'))), `${soft.length}`)
    const related = await a.api.cortexRelated('Tide launch checklist', 6)
    c.check('rewire: the reader gets a note’s closest notes, and whether they are linked already', related.length >= 3 && related.length <= 6 && related[0].path === 'Inbox/Tide launch checklist copy.md' && related.every((r) => r.score > 0 && r.score <= 1 && r.title && typeof r.linked === 'boolean') && related.some((r) => r.linked) === related.some((r) => linked.has(['Playbooks/Tide launch checklist.md', r.path].sort().join('\n'))), JSON.stringify(related.slice(0, 3)))
    c.check('rewire: a note that is not there has no related notes', (await a.api.cortexRelated('No such note')).length === 0)

    // ── writing links, and taking them back
    const pick = report.suggestions.slice(0, 5)
    const files = [...new Set(pick.map((s) => s.source))]
    const was = new Map(files.map((f) => [f, fs.readFileSync(path.join(root, f))]))
    const wrote = await a.api.cortexAcceptLinks(pick.map((s) => ({ source: s.source, target: s.target })))
    c.check('rewire: accepted links are written, in one batch', wrote.written === pick.length && wrote.refused.length === 0 && /^b-/.test(wrote.batch), JSON.stringify(wrote))
    c.check('rewire: writing only adds lines at the end', files.every((f) => { const now = fs.readFileSync(path.join(root, f)); const old = was.get(f)!; return now.length > old.length && now.subarray(0, old.length).equals(old) && /^(\r?\n)+(\[\[[^\]]+\]\]\r?\n)+$/.test(now.subarray(old.length).toString()) }))
    const after = await a.api.cortexGraph({ orphans: true })
    c.check('rewire: the graph sees the new links at once, and no longer suggests them', pick.every((s) => after.edges.some((e) => !e.suggested && e.source === s.source && e.target === s.target) && !after.edges.some((e) => e.suggested && [e.source, e.target].sort().join() === [s.source, s.target].sort().join())))
    const lastNow = (await a.api.cortexResortLast())!
    c.check('rewire: the kept report stops offering links that were written', lastNow.suggestions.length === report.suggestions.length - pick.length && pick.every((s) => !lastNow.suggestions.some((x) => x.source === s.source && x.target === s.target)), `${lastNow.suggestions.length} of ${report.suggestions.length}`)
    const twice = await a.api.cortexAcceptLinks([{ source: pick[0].source, target: pick[0].target }, { source: 'Nowhere.md', target: pick[0].target }])
    c.check('rewire: a link that is there, or a note that is gone, is refused in plain words', twice.written === 0 && twice.refused.length === 2 && twice.refused.some((r) => /already linked/.test(r.reason)) && twice.refused.some((r) => /no longer in the library/.test(r.reason)), JSON.stringify(twice.refused))
    fs.appendFileSync(path.join(root, files[0]), 'A line the person wrote afterwards.\n')
    const edited = fs.readFileSync(path.join(root, files[0]))
    const undone = await a.api.cortexUndoLinks(wrote.batch)
    const own0 = pick.filter((s) => s.source === files[0]).length
    c.check('rewire: undo takes back exactly what was added, byte for byte', undone.undone === pick.length - own0 && files.slice(1).every((f) => fs.readFileSync(path.join(root, f)).equals(was.get(f)!)), JSON.stringify(undone))
    c.check('rewire: a note that changed since is left alone on undo, and listed', undone.refused.length === 1 && undone.refused[0].source === files[0] && /changed/.test(undone.refused[0].reason) && fs.readFileSync(path.join(root, files[0])).equals(edited))
    c.check('rewire: a batch is undone once', (await a.api.cortexUndoLinks(wrote.batch)).undone === 0 && (await a.api.cortexUndoLinks('b-none')).undone === 0)

    // ── a preview keeps nothing
    const root2 = library()
    const b = api(root2)
    const preview = await b.api.cortexResort({ keep: false, minScore: 0.5, maxSuggestions: 10 })
    c.check('rewire: a preview (keep: false) writes nothing into the library', preview.notes === REWIRE_NOTES.length && !fs.existsSync(path.join(root2, '.cortex')) && (await b.api.cortexResortLast()) === null)
    c.check('rewire: the bar and the cap it is given are kept', preview.suggestions.length <= 10 && preview.suggestions.every((s) => s.score >= 0.5))

    // ── stopping
    const run = b.api.cortexResort()
    const stop = b.api.cortexResortCancel()
    let stopped = ''
    try {
      await run
    } catch (e) {
      stopped = e instanceof Error ? e.message : String(e)
    }
    await stop
    c.check('rewire: stopping ends the run, says so, and keeps nothing', /Rewire was stopped/.test(stopped) && !fs.existsSync(path.join(root2, '.cortex')) && b.events[b.events.length - 1].phase === 'error' && /stopped/.test(b.events[b.events.length - 1].message || ''), stopped || 'it finished')
    const afterStop = await b.api.cortexResort({ keep: false })
    c.check('rewire: a Rewire after a stopped one runs as usual', afterStop.notes === REWIRE_NOTES.length)
    const none = api(path.join(root2, 'not-there'))
    let refusal = ''
    try {
      await none.api.cortexResort()
    } catch (e) {
      refusal = e instanceof Error ? e.message : String(e)
    }
    c.check('rewire: with no library open it says so', /Rewire needs a library/.test(refusal) && none.events[0]?.phase === 'error')

    // ── with the engine: vectors, the lobes as vectors, and the wiring handed to search
    const root3 = library()
    const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-rewire-data-'))
    made.push(data)
    const vault = new Vault(root3, { dataDir: data, worker: false, embedder: new ToyEmbedder() })
    try {
      await vault.warm()
      await c.until('rewire: the engine made its vectors', () => vault.state?.phase === 'ready' && (vault.state?.vectors || 0) > 0 && vault.state.vectors >= vault.state.total, 30000)
      const engine = vault.engine()!
      const e = api(root3, { engine: () => vault.engine(), embed: (texts) => vault.embedTexts(texts), find: (q, o) => vault.find(q, o).then((r) => r.hits), noted: (rel) => vault.noted(rel) })
      const meant = await e.api.cortexResort()
      c.check('rewire: with vectors in the index it works by meaning', meant.mode === 'meaning' && meant.placements.length === REWIRE_NOTES.length && engine.model === 'toy', `${meant.mode}, model ${engine.model}`)
      c.check('rewire: the lobes are made into vectors once and kept beside the index', fs.existsSync(path.join(engine.indexDir, 'rewire-lobes.json')))
      c.check('rewire: the wiring is handed to search (beside the index, not in the library)', fs.existsSync(path.join(engine.indexDir, 'wiring.json')) && !fs.existsSync(path.join(root3, '.cortex', 'wiring.json')))
      const hits = (await vault.find('tide launch checklist', { limit: 10 })).hits.map((h) => h.path)
      c.check('rewire: search still answers, with the wired twin beside the note', hits.includes('Playbooks/Tide launch checklist.md') && hits.includes('Inbox/Tide launch checklist copy.md'), hits.slice(0, 4).join(' | '))
      const s0 = meant.suggestions[0]
      const w = await e.api.cortexAcceptLinks([{ source: s0.source, target: s0.target }])
      c.check('rewire: a written link reaches the engine’s index at once', w.written === 1 && (vault.read(s0.source)?.links || []).some((l) => vault.resolve(l)[0] === s0.target), JSON.stringify(vault.read(s0.source)?.links))
      await e.api.cortexUndoLinks(w.batch)
      c.check('rewire: and leaves it again on undo', !(vault.read(s0.source)?.links || []).some((l) => vault.resolve(l)[0] === s0.target))
    } finally {
      await vault.close()
    }
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true })
  }
}
