// Stand-ins for Rewire and Diagnose, built from the notes of whatever library is open, for visual checks and demos
// (window.__cortexGraphApi.demo()). Loaded only when a check asks for them. All names and text here are invented.
import type { CortexDiagnoseProgress, CortexDiagnosis, CortexGraphNode, CortexResortProgress, CortexResortReport, CortexTumor, CortexTumorAction, CortexTumorResult } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { setGraphApi } from './graphApi'

const LOBES = [
  { region: 'Prefrontal cortex (plans, decisions and projects)', meaning: 'Plans, decisions and projects: what we are doing and why.', color: '#ff8a5c', keys: ['plan', 'roadmap', 'launch', 'decision', 'project', 'goal', 'strategy'] },
  { region: 'Temporal lobe (semantic memory)', meaning: 'Facts and reference: how things are, compared and explained.', color: '#5fd39a', keys: ['compared', 'guide', 'reference', 'engine', 'search', 'model', 'sqlite', 'api'] },
  { region: 'Hippocampus (episodic memory)', meaning: 'What happened: meetings, sessions and daily logs.', color: '#b197fc', keys: ['meeting', 'log', 'session', 'notes', 'daily', 'review', 'retro'] },
  { region: 'Parietal lobe (association)', meaning: 'How things connect: maps, comparisons and overviews.', color: '#ffd43b', keys: ['map', 'overview', 'index', 'compare', 'versus'] },
  { region: 'Visual cortex (visual)', meaning: 'Anything seen: designs, screenshots and animation.', color: '#4dabf7', keys: ['design', 'visual', 'animation', 'image', 'motion', 'film', 'video'] },
  { region: 'Cerebellum (procedural memory)', meaning: 'How to do things: routines, checklists and recipes.', color: '#f783ac', keys: ['how to', 'checklist', 'setup', 'install', 'recipe', 'routine'] },
] as const

const TOPICS = [
  { name: 'Pricing and plans', terms: ['pricing', 'plans', 'yearly'], color: '#ff8a5c' },
  { name: 'Search and retrieval', terms: ['search', 'index', 'ranking'], color: '#4dabf7' },
  { name: 'Launch planning', terms: ['launch', 'plan', 'schedule'], color: '#ffd43b' },
  { name: 'Design and motion', terms: ['design', 'animation', 'motion'], color: '#b197fc' },
  { name: 'Agents and models', terms: ['agent', 'model', 'prompt'], color: '#5fd39a' },
  { name: 'Team and meetings', terms: ['team', 'meeting', 'notes'], color: '#f783ac' },
  { name: 'Customer research', terms: ['customer', 'interview', 'survey'], color: '#3bc9db' },
] as const

const hash = (s: string): number => {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}
const titleOf = (p: string): string => p.replace(/\.md$/i, '').split('/').pop() || p
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function lobeOf(n: CortexGraphNode): (typeof LOBES)[number] {
  const text = `${n.title} ${n.folder}`.toLowerCase()
  return LOBES.find((l) => l.keys.some((k) => text.includes(k))) ?? LOBES[hash(n.folder || n.id) % LOBES.length]
}

export interface DemoOptions {
  /** How long the fake Rewire takes, in ms (to show the progress). Default 2400. */
  slow?: number
  /** The diagnosis says the cause is not in Cortex. */
  notInCortex?: boolean
  /** Rewrite and apply calls refuse, as if the note changed meanwhile. */
  refuse?: boolean
  /** Start with no kept Rewire (the "before" picture). */
  fresh?: boolean
  /** Stand in for one engine only: the other one is the real thing. */
  only?: 'resort' | 'diagnose'
}

export async function installDemo(opts: DemoOptions = {}): Promise<string> {
  const g = await api.cortexGraph({ max: 1_000_000, orphans: true })
  const notes = g.nodes.filter((n) => !n.ghost)
  const ghosts = g.nodes.filter((n) => n.ghost)
  const byId = new Map(notes.map((n) => [n.id, n]))
  const linked = new Set<string>()
  for (const e of g.edges) {
    linked.add(e.source)
    linked.add(e.target)
  }
  const slow = opts.slow ?? 2400
  let kept: CortexResortReport | null = null
  let listenR: ((p: CortexResortProgress) => void) | null = null
  let listenD: ((p: CortexDiagnoseProgress) => void) | null = null

  const buildReport = (): CortexResortReport => {
    const placements = notes.map((n) => {
      const own = !!n.region
      const lobe = lobeOf(n)
      const topic = TOPICS.findIndex((t) => t.terms.some((w) => `${n.title} ${n.folder}`.toLowerCase().includes(w)))
      return { path: n.id, region: own ? n.region! : lobe.region, confidence: own ? 1 : 0.55 + (hash(n.id) % 40) / 100, source: (own ? 'note' : hash(n.id) % 3 ? 'meaning' : 'links') as 'note' | 'meaning' | 'links', topic: `t${topic >= 0 ? topic : hash(n.folder || 'x') % TOPICS.length}` }
    })
    const used = new Set(placements.map((p) => p.topic))
    const regions = LOBES.map((l) => ({ region: l.region, meaning: l.meaning, color: l.color, notes: placements.filter((p) => p.region === l.region).length })).filter((r) => r.notes > 0)
    const topics = TOPICS.map((t, i) => ({ id: `t${i}`, name: t.name, color: t.color, terms: [...t.terms], notes: placements.filter((p) => p.topic === `t${i}`).length, region: LOBES[i % LOBES.length].region })).filter((t) => used.has(t.id) && t.notes > 0)
    const pool = notes.filter((n) => !n.ghost)
    const suggestions: CortexResortReport['suggestions'] = []
    for (let i = 0; i < pool.length && suggestions.length < 34; i++) {
      const a = pool[i]
      const b = pool[(i * 7 + 3) % pool.length]
      if (!b || a.id === b.id || g.edges.some((e) => (e.source === a.id && e.target === b.id) || (e.source === b.id && e.target === a.id))) continue
      const shared = a.title.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && b.title.toLowerCase().includes(w))
      suggestions.push({ source: a.id, target: b.id, score: Math.max(0.55, 0.97 - suggestions.length * 0.012), why: shared.length ? `Both are about ${shared.slice(0, 2).join(' and ')}; they share: ${shared.join(', ')}.` : `Close in meaning: both read as ${topics[i % Math.max(1, topics.length)]?.name?.toLowerCase() ?? 'the same subject'}.` })
    }
    const orphans = notes.filter((n) => !linked.has(n.id)).slice(0, 12).map((n) => ({ path: n.id, best: suggestions.filter((s) => s.target === n.id || s.source === n.id).slice(0, 1) }))
    const duplicates = pool.length > 5 ? [{ a: pool[1].id, b: pool[4].id, score: 0.93 }, { a: pool[2].id, b: pool[pool.length - 2].id, score: 0.88 }] : []
    const missing = ghosts.slice(0, 8).map((m) => ({ target: m.title, from: g.edges.filter((e) => e.target === m.id).map((e) => e.source).slice(0, 3) }))
    return { at: Date.now(), elapsedMs: slow, notes: notes.length, mode: 'meaning', placed: { total: notes.length, wasUnplaced: notes.filter((n) => !n.region).length, byNote: notes.filter((n) => n.region).length, byLinks: Math.round(notes.length / 3), byMeaning: Math.round(notes.length / 2) }, regions, topics, placements, suggestions, orphans, duplicates, missing }
  }

  const progress = async (): Promise<void> => {
    const steps: CortexResortProgress['phase'][] = ['reading', 'placing', 'linking', 'naming']
    for (let i = 0; i < steps.length; i++) {
      listenR?.({ phase: steps[i], done: (i + 1) * 20, total: 100 })
      await wait(slow / steps.length)
    }
  }

  // ── diagnosis ──
  const pick = notes.filter((n) => linked.has(n.id)).sort((a, b) => b.links + b.inlinks - (a.links + a.inlinks))
  const tumors: CortexTumor[] = []
  const makeTumors = (symptom: string, id: string): CortexTumor[] => {
    const t = (i: number, kind: CortexTumor['kind'], likelihood: number, why: string, extra: Partial<CortexTumor> = {}): CortexTumor | null => {
      const n = pick[i]
      if (!n) return null
      return { id: `${id}-${i}`, path: n.id, title: n.title, kind, likelihood, confidence: likelihood >= 0.65 ? 'likely' : 'possible', why, evidence: [], rewriteHint: 'Say what is true now and cut what is no longer true.', state: 'open', diagnosisId: id, at: Date.now(), ...extra }
    }
    const a = t(0, 'misleading', 0.84, `Agents read this note in most of the chats where ${symptom.toLowerCase().replace(/^my /, 'your ')} went wrong. It states a frame rate that the current tools no longer use, so the first thing they do is the wrong thing.`, {
      evidence: [
        { kind: 'read-in-bad-chat', text: 'Read by 4 of the 6 chats where the animations came out wrong.', chatId: 'demo-chat-1', chatTitle: 'Harbor Audio intro animation' },
        { kind: 'quote', text: 'The line that leads them astray:', quote: 'Always render at 12 frames per second so the result feels hand-made.', path: pick[0]?.id },
        { kind: 'contradiction', text: 'The note “' + (pick[1]?.title ?? 'Render settings') + '” says to use 30 frames per second.', path: pick[1]?.id },
      ],
    })
    const b = t(1, 'outdated', 0.71, 'Last edited 14 months ago. The tools it describes have been replaced, but five other notes still link to it as the place to start.', {
      evidence: [{ kind: 'stale', text: 'Last edited 14 months ago; the tools it names were replaced since.' }, { kind: 'link', text: 'Five notes send agents here first.', path: pick[2]?.id }],
      rewire: pick[1] && pick[2] && pick[3] ? { cut: [{ source: pick[2].id, target: pick[1].id }], add: [{ source: pick[2].id, target: pick[3].id, why: `“${pick[3].title}” is the current note on this.` }, { source: pick[1].id, target: pick[3].id, why: 'Points readers on to the current guide.' }] } : undefined,
    })
    const c = t(2, 'duplicate', 0.48, 'Says almost the same as another note, but with older numbers. Agents may pick either.', { evidence: [{ kind: 'duplicate', text: 'About 90% of the text matches another note.', path: pick[4]?.id }] })
    return [a, b, c].filter((x): x is CortexTumor => !!x)
  }

  let lastDiag: CortexDiagnosis | null = null
  const act = async (id: string, action: CortexTumorAction): Promise<CortexTumorResult> => {
    const t = tumors.find((x) => x.id === id)
    if (!t) throw new Error('That tumor is not known any more.')
    await wait(500)
    if (opts.refuse && action.do !== 'dismiss' && action.do !== 'restore') return { tumor: t, refused: 'The note changed meanwhile.' }
    if (action.do === 'propose-rewrite') {
      const note = await api.cortexRead(t.path)
      const before = (note?.content ?? '# ' + t.title + '\n\nNotes.').replace(/\r\n/g, '\n')
      const lines = before.split('\n')
      const at = Math.min(lines.length - 1, Math.max(1, lines.findIndex((l, i) => i > 0 && l.trim() && !l.startsWith('---') && !l.startsWith('#'))))
      const after = [...lines.slice(0, at), `${lines[at] ?? ''}`.replace(/\b\d+ ?(fps|frames per second)\b/i, '30 frames per second'), '', '> Updated: use 30 frames per second for everything. Older figures in this note no longer apply.', ...lines.slice(at + 1)].join('\n')
      return { tumor: t, proposal: { before, after: after === before ? before + '\n\n> Updated: this note was reviewed and its older figures no longer apply.\n' : after, summary: 'Replaces the old frame rate and says plainly that the older figures no longer apply.', hash: 'demo-hash' } }
    }
    const state: CortexTumor['state'] = action.do === 'apply-rewrite' ? 'rewritten' : action.do === 'apply-rewire' ? 'rewired' : action.do === 'remove' ? 'removed' : action.do === 'dismiss' ? 'dismissed' : 'open'
    t.state = state
    return { tumor: { ...t } }
  }

  const all = {
    cortexResortLast: async () => (opts.fresh ? null : kept),
    cortexResort: async () => {
      await progress()
      kept = buildReport()
      listenR?.({ phase: 'done', done: 100, total: 100 })
      return kept
    },
    onCortexResort: (cb: (p: CortexResortProgress) => void) => {
      listenR = cb
      return () => (listenR = null)
    },
    cortexAcceptLinks: async (pairs: { source: string; target: string }[]) => {
      await wait(400)
      const refused = opts.refuse && pairs.length ? [{ source: pairs[pairs.length - 1].source, target: pairs[pairs.length - 1].target, reason: 'The note changed meanwhile' }] : []
      return { batch: `demo-${Date.now()}`, written: pairs.length - refused.length, refused }
    },
    cortexUndoLinks: async () => {
      await wait(300)
      return { undone: 3, refused: [] }
    },
    cortexDiagnosisLast: async () => lastDiag,
    cortexTumors: async () => tumors.filter((t) => t.state === 'open'),
    onCortexDiagnose: (cb: (p: CortexDiagnoseProgress) => void) => {
      listenD = cb
      return () => (listenD = null)
    },
    cortexDiagnose: async (symptom: string) => {
      const steps: CortexDiagnoseProgress['phase'][] = ['chats', 'notes', 'judging']
      for (const s of steps) {
        listenD?.({ phase: s, done: 1, total: 3 })
        await wait(opts.slow ? opts.slow / 3 : 700)
      }
      const id = `d${Date.now()}`
      tumors.length = 0
      if (!opts.notInCortex) tumors.push(...makeTumors(symptom, id))
      lastDiag = {
        id,
        symptom,
        at: Date.now(),
        elapsedMs: 2100,
        looked: { chats: 38, chatsWithSymptom: 6, notes: notes.length, judged: true },
        verdict: opts.notInCortex
          ? 'The notes agents read in those chats are current and agree with each other. The problem is most likely in the prompts or the tools, not in the notes.'
          : `Two notes are likely behind this. One still tells agents to use an old frame rate and was read in most of the chats where it went wrong; the other has not been updated in over a year and is still the place five notes point to.`,
        inCortex: opts.notInCortex ? 'no' : 'yes',
        tumors: tumors.map((t) => ({ ...t })),
      }
      return lastDiag
    },
    cortexTumorAct: act,
  }
  const pickKeys = (re: RegExp): Record<string, unknown> => Object.fromEntries(Object.entries(all).filter(([k]) => re.test(k)))
  setGraphApi((opts.only === 'resort' ? pickKeys(/Resort|AcceptLinks|UndoLinks/) : opts.only === 'diagnose' ? pickKeys(/Diagnos|Tumor/) : all) as never)
  void byId
  return `demo installed: ${notes.length} notes`
}
