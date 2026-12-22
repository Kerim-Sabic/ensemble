// The brain component as the Graph tab mounts it (CortexGraphProps, see graphHost.ts), plus what the Graph tab adds:
// topics, tumors, the Rewire's suggested links, a request to focus a note, and the toolbar and panel slots.
import { useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import type { CortexGraphProps } from '@shared/cortex-types'
import { BrainView, type BrainTopic, type BrainTumor, type BrainViewProps } from './brain/BrainView'
import { agentEventsOf, fromCortexGraph } from './fromCortex'
import type { ColorBy, GraphNode, Suggestion } from './types'

export interface CortexGraphExtra {
  colorBy?: ColorBy
  onColorBy?: (c: ColorBy) => void
  topics?: BrainTopic[]
  lobeMeaning?: Record<string, string>
  tumors?: Map<string, BrainTumor>
  suggested?: Suggestion[]
  focusRequest?: { path: string; n: number } | null
  toolbar?: ReactNode
  panel?: ReactNode
  panelWidth?: number
  onClosePanel?: () => void
  /** Time travel (time/): see BrainViewProps. */
  time?: Pick<BrainViewProps, 'travel' | 'growth' | 'dock' | 'onSelect' | 'cardExtra'>
}

export function CortexGraph({ nodes, edges, activity, focus, depth, mode, onOpen, onAcceptSuggestion, colorBy, onColorBy, topics, lobeMeaning, tumors, suggested, focusRequest, toolbar, panel, panelWidth, onClosePanel, time }: Omit<CortexGraphProps, 'colorBy'> & CortexGraphExtra) {
  const data = useMemo(() => fromCortexGraph(nodes, edges), [nodes, edges])
  const events = useMemo(() => agentEventsOf(activity), [activity])
  const open = useCallback((n: GraphNode) => {
    if (!n.ghost && n.path) onOpen(n.path)
  }, [onOpen])
  const accept = useMemo(() => (onAcceptSuggestion ? (a: GraphNode, b: GraphNode) => onAcceptSuggestion(a.path, b.path) : undefined), [onAcceptSuggestion])
  const start = mode === 'local' && focus && data.nodes.some((n) => n.id === focus) ? focus : undefined
  return (
    <BrainView
      // A new starting note starts the view again on it.
      key={start || 'whole'}
      data={data}
      agentEvents={events}
      onOpen={open}
      onAcceptSuggestion={accept}
      focus={start}
      depth={depth ?? 2}
      // Agent activity is not wired yet (cortexActivity returns nothing): no Firing control until it is.
      firing={events.length > 0}
      intro={!start}
      colorBy={colorBy}
      onColorBy={onColorBy}
      topics={topics}
      lobeMeaning={lobeMeaning}
      tumors={tumors}
      suggested={suggested}
      focusRequest={focusRequest}
      toolbar={toolbar}
      panel={panel}
      panelWidth={panelWidth}
      onClosePanel={onClosePanel}
      {...time}
    />
  )
}

export default CortexGraph
