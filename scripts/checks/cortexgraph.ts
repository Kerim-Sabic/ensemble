import type { Ctx } from './ctx'
import type { CortexGraphNode, CortexResortReport, CortexTumor } from '../../src/shared/cortex-types'
import { DEFAULT_REWIRE, toEngine } from '../../src/renderer/src/components/cortex/graph/resort/options'
import { acceptPlan, applyReport, batchSentence, groupBySource, strongSummary, describeAccept, describeUndo, legendShapes, openSuggestions, resultSentences, unassigned, undonePairs } from '../../src/renderer/src/components/cortex/graph/resort/model'
import { confidenceWord, describeAction, diffLines, diffStats, linkKey, orderTumors, rewireSelection } from '../../src/renderer/src/components/cortex/graph/diagnose/model'
import { fromCortexGraph } from '../../src/renderer/src/components/cortex/graph/fromCortex'
import { keptPositions, placementKey } from '../../src/renderer/src/components/cortex/graph/positions'

// The Graph tab's rules for Rewire and Diagnose (what the window does with a report, an accept, a diagnosis), on invented notes.
// The drawing itself is checked by looking at screenshots; the same helpers have unit tests next to the graph's (graph/test).
export default async function checks(c: Ctx): Promise<void> {
  const node = (id: string, extra: Partial<CortexGraphNode> = {}): CortexGraphNode => ({ id, title: id.replace(/\.md$/, ''), folder: '', tags: [], links: 0, inlinks: 0, ...extra })
  const nodes = [node('Pricing.md', { region: 'Temporal lobe (semantic memory)' }), node('Plans.md'), node('Standup.md'), node('Orphan.md'), node('Missing', { ghost: true })]
  const report: CortexResortReport = {
    at: 1,
    elapsedMs: 900,
    notes: 4,
    mode: 'meaning',
    placed: { total: 4, wasUnplaced: 3, byNote: 1, byLinks: 1, byMeaning: 2 },
    regions: [],
    topics: [],
    placements: [
      { path: 'Pricing.md', region: 'Visual cortex (visual)', confidence: 1, source: 'note', topic: 't1' },
      { path: 'Plans.md', region: 'Prefrontal cortex (plans, decisions and projects)', confidence: 0.8, source: 'meaning', topic: 't1' },
      { path: 'Standup.md', region: 'Hippocampus (episodic memory)', confidence: 0.7, source: 'links', topic: 't2' },
    ],
    suggestions: [
      { source: 'Plans.md', target: 'Pricing.md', score: 0.93, why: 'Both are about pricing.' },
      { source: 'Plans.md', target: 'Standup.md', score: 0.9, why: 'Both are about the plan.' },
      { source: 'Standup.md', target: 'Orphan.md', score: 0.6, why: 'Close in meaning.' },
    ],
    orphans: [],
    duplicates: [],
    missing: [],
  }

  const sorted = applyReport(nodes, report)
  c.check('graph: a note without a region takes the lobe the Rewire gave it', sorted.find((n) => n.id === 'Plans.md')?.sortedRegion === 'Prefrontal cortex (plans, decisions and projects)' && sorted.find((n) => n.id === 'Plans.md')?.topic === 't1')
  c.check("graph: a note's own region always wins over the Rewire", sorted.find((n) => n.id === 'Pricing.md')?.sortedRegion === undefined && fromCortexGraph(sorted, []).nodes.find((n) => n.id === 'Pricing.md')?.region === 'Temporal lobe')
  c.check('graph: applying the same report twice builds nothing new (one scene)', applyReport(sorted, report) === sorted && applyReport(nodes, null) === nodes)
  c.same('graph: before and after, in notes with no lobe', unassigned(nodes, report), { notes: 4, before: 3, after: 1 })
  c.same('graph: the result says what happened in plain words', resultSentences(report, unassigned(nodes, report)).slice(0, 3), ['Placed 4 notes.', '3 notes had no region of their own; 2 now sit in one.', '3 better links found.'])

  const plan = acceptPlan(openSuggestions(report, new Set()), 0.85)
  c.check('graph: "accept all above 85%" counts the links and the notes that get a line appended', plan.pairs.length === 2 && plan.notes === 1)
  c.check('graph: an accept says what was written and what was refused and why', describeAccept({ batch: 'b', written: 1, refused: [{ source: 'Plans.md', target: 'Standup.md', reason: 'The note changed meanwhile' }] }).refused[0].text === 'Plans → Standup: the note changed meanwhile, open it again and retry')
  c.check('graph: an undo gives the links back as suggestions, except in notes that changed', undonePairs(plan.pairs, { undone: 1, refused: [{ source: 'Standup.md', reason: 'changed' }] }).length === 2 && describeUndo({ undone: 2, refused: [] }).headline === 'Took back 2 links.')

  c.check('graph: the strong links come with a plain summary: what is added, to how many notes, and the last batch can be undone', strongSummary(plan) === 'A [[link]] line is added to the end of 1 note. Nothing else in it changes.' && groupBySource(plan.pairs, (p) => p.replace(/\.md$/, ''))[0].targets.length === 2 && batchSentence({ pairs: plan.pairs }) === 'Added 2 links to 1 note.')
  c.same('graph: Rewire options become engine options (balanced leaves the default alone)', [toEngine(DEFAULT_REWIRE), toEngine({ strength: 'strict', most: 50, keep: false })], [{ keep: true, maxSuggestions: 100 }, { keep: false, maxSuggestions: 50, minScore: 0.8 }])

  const was = Object.fromEntries(fromCortexGraph(nodes, []).nodes.map((n) => [n.id, placementKey(n)]))
  const now = new Map(fromCortexGraph(sorted, []).nodes.map((n) => [n.id, placementKey(n)]))
  const kept = keptPositions({ 'Pricing.md': [1, 2, 3], 'Plans.md': [4, 5, 6], 'Standup.md': [7, 8, 9] }, was, now)
  c.check('graph: notes that did not change lobe keep their place; the ones that did are placed again', kept.has('Pricing.md') && !kept.has('Plans.md') && !kept.has('Standup.md'))
  c.check('graph: topic colours that are close get another marker shape (not colour alone)', legendShapes([{ id: 'a', color: '#e03131' }, { id: 'b', color: '#e03232' }]).get('b') !== 0)

  const t = (id: string, likelihood: number, state: CortexTumor['state'] = 'open'): CortexTumor => ({ id, path: `${id}.md`, title: id, kind: 'outdated', likelihood, confidence: likelihood >= 0.65 ? 'likely' : 'possible', why: 'Old.', evidence: [], rewriteHint: '', rewire: { cut: [{ source: 'a.md', target: 'b.md' }], add: [] }, state, diagnosisId: 'd', at: 1 })
  c.same('diagnose: open tumors come first, most likely first', orderTumors([t('a', 0.4), t('b', 0.9, 'removed'), t('c', 0.8)]).map((x) => x.id), ['c', 'a', 'b'])
  c.check('diagnose: never certain: "likely" or "possible"', confidenceWord(t('a', 0.99)) === 'Likely' && confidenceWord(t('b', 0.2)) === 'Possible')
  c.check('diagnose: a rewrite shows what changes, line by line', diffStats(diffLines('a\nb\nc', 'a\nB\nc\nd')).added === 2 && diffStats(diffLines('a\nb\nc', 'a\nB\nc\nd')).removed === 1)
  c.check('diagnose: a rewire sends only the ticked links', rewireSelection(t('a', 0.7), new Set(), new Set()).cut.length === 0 && rewireSelection(t('a', 0.7), new Set([linkKey({ source: 'a.md', target: 'b.md' })]), new Set()).cut.length === 1)
  c.same('diagnose: a refused action says so plainly', describeAction('apply-rewrite', { tumor: t('a', 0.7), refused: 'The note changed meanwhile.' }).text, 'Refused: the note changed meanwhile, reopen it')
}
