// The brain component as the Graph tab mounts it (CortexGraphProps, see graphHost.ts).
import { useCallback, useMemo } from 'react'
import type { CortexGraphProps } from '@shared/cortex-types'
import { BrainView } from './brain/BrainView'
import { agentEventsOf, fromCortexGraph } from './fromCortex'
import type { GraphNode } from './types'

export function CortexGraph({ nodes, edges, activity, focus, depth, mode, onOpen, onAcceptSuggestion }: CortexGraphProps) {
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
    />
  )
}

export default CortexGraph
