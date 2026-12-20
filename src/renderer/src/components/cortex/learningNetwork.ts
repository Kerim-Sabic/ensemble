import { skillTitle, sourceName, type StudyLine, type StudyRevision, type relatedStudies } from '../../../../shared/study-map'

export type LinkMatch = ReturnType<typeof relatedStudies>[number]
export type Neuron = {
  id: string
  kind: 'study' | 'source' | 'line' | 'skill' | 'note'
  label: string
  detail: string
  eyebrow: string
  refs: number[]
  index: number
  step: number
  fresh?: boolean
  neighbor?: LinkMatch
}

export interface LearningNet {
  root: Neuron
  sources: Neuron[]
  lines: Neuron[]
  connected: Neuron[]
  all: Neuron[]
}

export function learningNetwork(rev: StudyRevision, lines: StudyLine[], matches: LinkMatch[], added: StudyLine[], addedSources: string[]): LearningNet {
  const meta = rev.file.meta
  const root: Neuron = {
    id: 'study', kind: 'study', label: skillTitle(meta.name), detail: meta.description,
    eyebrow: rev.role === 'proposal' ? 'Proposal' : rev.role === 'past' ? 'Earlier version' : 'Study', refs: [], index: 0, step: 0,
  }
  const sources: Neuron[] = meta.sources.map((s, i) => ({
    id: 's' + i, kind: 'source', label: sourceName(s), detail: s, eyebrow: 'Source ' + (i + 1), index: i, refs: [i + 1], step: 1,
    fresh: addedSources.includes(s),
  }))
  const additions = new Set(added)
  const lessons: Neuron[] = lines.map((l, i) => ({
    id: 'l' + l.line, kind: 'line', label: l.text.replace(/\s*\[[\d, ]+\]/g, '').replace(/[*_]/g, '') || l.section, detail: l.text,
    eyebrow: l.section + ' · line ' + l.line, index: i, refs: l.refs, step: 2, fresh: additions.has(l),
  }))
  const connected: Neuron[] = matches.map((m, i) => ({
    id: 'n' + i, kind: m.kind, label: m.title, detail: m.kind === 'note' ? m.ref : m.title, index: i, refs: m.refs, step: 3,
    eyebrow: m.copy ? 'Study note' : m.kind === 'note' ? 'Related note' : 'Related skill', neighbor: m,
  }))
  return { root, sources, lines: lessons, connected, all: [root, ...sources, ...lessons, ...connected] }
}

type Dot = { node: Neuron; x: number; y: number; side: 'left' | 'right' | 'below' | 'center' }
type Link = { a: Dot; b: Dot; kind: 'listed' | 'part' | 'cites' | 'copy' | 'shared' }
const intersects = (a: Neuron, b: Neuron): boolean => a.refs.some(r => b.refs.includes(r))
export function adjacent(a: Neuron, b: Neuron): boolean {
  if (a === b) return true
  if (a.kind === 'study' || b.kind === 'study') {
    const other = a.kind === 'study' ? b : a
    return other.kind === 'source' || other.kind === 'line' || !!other.neighbor?.copy
  }
  return (a.kind === 'source' || b.kind === 'source') && intersects(a, b)
}

function priority(list: Neuron[], focus: Neuron, max: number): Neuron[] {
  // Keep a selected item in view regardless of list length. A cited line is more
  // useful to display than a heading. Stable slots avoid moving targets on hover.
  const rank = (node: Neuron) => node === focus ? 0
    : focus.kind !== 'study' && adjacent(focus, node) ? 1
    : node.fresh && node.refs.length ? 2 : node.refs.length ? 3 : node.fresh ? 4 : 5
  return [...list].sort((a, b) => rank(a) - rank(b) || a.index - b.index).slice(0, max).sort((a, b) => a.index - b.index)
}

/** A bounded, deterministic neighborhood for the canvas. Full lists remain available separately. */
export function projectNetwork(net: LearningNet, focus: Neuron) {
  const root: Dot = { node: net.root, x: 50, y: 41, side: 'center' }
  const related = priority(net.connected, focus, 2)
  const column = (nodes: Neuron[], left: boolean): Dot[] => nodes.map((node, i) => {
    const mid = related.length ? 40 : 47
    const distance = i - (nodes.length - 1) / 2
    const offset = 23 - Math.abs(distance) * 1.75
    return { node, x: left ? 50 - offset : 50 + offset, y: mid + distance * (related.length ? 15 : 17), side: left ? 'left' : 'right' }
  })
  if (!related.length) root.y = 47
  const notes: Dot[] = related.map((node, i) => ({ node, x: related.length === 1 ? 50 : i ? 67 : 33, y: 82, side: 'below' }))
  const right = column(priority(net.lines, focus, 5), false)
  // Give every visible neighbor at least one actual edge. A line with no citation
  // still has a membership edge. No such fallback exists for an outside note.
  const required = [...new Set([...notes, ...right].flatMap(d => d.node.refs.slice(0, 1)))].flatMap(r => net.sources[r - 1] || [])
  const first = focus.kind === 'source' ? [focus] : []
  const sources = [...new Set([...first, ...required, ...priority(net.sources, focus, 5)])]
    .slice(0, 5).sort((a, b) => a.index - b.index)
  const left = column(sources, true)
  const dots = [root, ...left, ...right, ...notes]
  const links: Link[] = []
  for (const a of left) links.push({ a, b: root, kind: 'listed' })
  for (const b of right) links.push({ a: root, b, kind: 'part' })
  for (const b of [...right, ...notes]) {
    if (b.node.neighbor?.copy) links.push({ a: root, b, kind: 'copy' })
    for (const a of left) {
      if (intersects(a.node, b.node)) links.push({ a, b, kind: b.node.kind === 'line' ? 'cites' : 'shared' })
    }
  }
  return { dots: dots.filter(d => d === root || links.some(l => l.a === d || l.b === d)), links }
}
