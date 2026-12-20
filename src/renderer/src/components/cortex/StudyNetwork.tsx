import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { BookOpen, Brain, ChevronRight, FileText, GitFork, ListTree, Pause, Play, RotateCcw } from 'lucide-react'
import { cn } from '@/lib/util'
import { Button } from '../ui'
import { adjacent, projectNetwork, type LearningNet, type Neuron } from './learningNetwork'

export const glyph = { study: Brain, source: BookOpen, line: ListTree, note: FileText, skill: GitFork }
const stages = ['The study', 'Sources it lists', 'Where the method cites them', 'Connections across your library']

export function StudyNetwork({ net, selected, select }: { net: LearningNet; selected: Neuron; select(n: Neuron): void }) {
  const [stage, at] = useState(3)
  const [playing, play] = useState(false)
  const [over, setOver] = useState<Neuron | null>(null)
  useEffect(() => {
    if (selected.id !== 'study') { play(false); at(3) }
  }, [selected.id])
  useEffect(() => {
    if (!playing) return
    if (stage === 3) { play(false); return }
    const timer = window.setTimeout(() => at(stage + 1), 1400)
    return () => clearTimeout(timer)
  }, [playing, stage])
  const { dots, links } = useMemo(() => projectNetwork(net, selected), [net, selected])
  const hot = over && dots.some(d => d.node === over) ? over : selected
  const show = (node: Neuron) => { play(false); at(3); select(node) }
  const chooseStage = (i: number) => { play(false); setOver(null); select(net.root); at(i) }
  const counts = dots.filter(d => d.node.step <= stage).length
  const lines = links.filter(l => l.a.node.step <= stage && l.b.node.step <= stage)
  return (
    <div className="study-canvas" data-cortex-network>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 text-[12px]">
        <div className="flex flex-wrap gap-x-4 gap-y-1 font-medium text-ink-2">
          {([['source', 'Sources'], ['line', 'Method'], ['note', 'Connections']] as const).map(([k, title]) =>
            <span key={k} className="flex items-center gap-1.5"><i className={'study-' + k + ' study-key'} />{title}</span>)}
        </div>
        <span className="tabular text-ink-3" data-cortex-node-count>{counts} of {net.all.length} nodes · {lines.length} links shown</span>
      </div>
      <div className="study-plot" role="group" aria-label="Study connections. Select a node for its evidence.">
        <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {lines.map(({ a, b, kind }) => {
            const across = kind === 'cites'
            const active = hot !== net.root && (a.node === hot || b.node === hot)
            const bend = (a.y + b.y) / 2 < 42 ? 6 : 86
            const x = (a.x + b.x) / 2
            // Bend down the source column before crossing underneath the study's label.
            const controls = kind === 'shared' ? [a.x + 6, a.y + 5, 30, b.y - 1]
              : kind === 'copy' ? [b.x < 50 ? 24 : 76, a.y + 3, b.x < 50 ? 31 : 69, b.y - 8]
              : [x, across ? bend : a.y, x, across ? bend : b.y]
            const d = 'M' + a.x + ',' + a.y + ' C' + controls.join(' ') + ' ' + b.x + ',' + b.y
            return <path key={a.node.id + b.node.id} d={d} vectorEffect="non-scaling-stroke" fill="none"
              className={'study-link study-' + (kind === 'listed' || across ? 'source' : b.node.kind)}
              strokeWidth={active ? 2.8 : across ? 1.15 : 1.8} strokeDasharray={across ? '3 4' : undefined}
              style={{ opacity: active ? 1 : hot !== net.root ? 0.11 : across ? 0.36 : 0.65 }} />
          })}
        </svg>
        {dots.filter(d => d.node.step <= stage).map(({ node, x, y, side }) => {
          const Icon = glyph[node.kind]
          const selectedHere = node === selected
          return (
            <button type="button" key={node.id} data-neuron={node.id} aria-pressed={selectedHere} title={node.detail}
              aria-label={node.eyebrow + ' · ' + node.label}
              style={{ left: x + '%', top: y + '%' } as CSSProperties}
              className={cn('study-dot', 'study-' + node.kind, 'study-' + side, hot !== net.root && !adjacent(node, hot) && 'study-muted')}
              onMouseEnter={() => setOver(node)} onMouseLeave={() => setOver(null)}
              onBlur={() => setOver(null)} onFocus={() => setOver(node)} onClick={() => show(node)}>
              <span className="study-core">{node.kind === 'study' ? <Icon size={23} strokeWidth={1.7} /> : node.kind === 'source' ? node.index + 1 : <Icon size={13} />}</span>
              <span className="study-dot-title"><span>{node.label}</span></span>
            </button>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line bg-surface px-3 py-2">
        <Button variant="soft" size="sm" data-study-replay onClick={() => {
          if (stage === 3) chooseStage(0)
          play(!playing)
        }}>
          {playing ? <Pause size={14} /> : stage === 3 ? <RotateCcw size={14}/> : <Play size={14} />}
          {playing ? 'Pause' : stage === 3 ? 'Trace links' : 'Continue'}
        </Button>
        <div className="flex gap-1" aria-label="Stages">
          {stages.map((label, i) => <button key={label} type="button" className="flex h-7 w-5 items-center" aria-label={label}
            title={label} onClick={() => chooseStage(i)} aria-pressed={i === stage}>
            <i className={cn('h-1.5 w-full rounded-full', i <= stage ? 'bg-ink-2' : 'bg-active')} />
          </button>)}
        </div>
        <span aria-live="polite" className="min-w-[140px] flex-1 text-[12px] text-ink-2">
          {stage === 3 && !playing ? 'Dotted lines follow numbered citations.' : stages[stage]}
        </span>
        {stage < 3 && <Button size="sm" variant="ghost" onClick={() => chooseStage(3)}>All <ChevronRight size={14}/></Button>}
      </div>
    </div>
  )
}
