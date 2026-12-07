import { lazy, type ComponentType } from 'react'
import type { CortexGraphProps } from '@shared/cortex-types'

/**
 * The mount point of the brain component (./graph, moved in from a standalone package). It is
 * registered below as a lazy component, so three.js and the mesh load only when the Graph tab opens.
 * Without a registered component the Graph tab draws a first version of the same data itself (GraphTab.tsx, Placeholder).
 */
let registered: ComponentType<CortexGraphProps> | null = null
export const registerGraphComponent = (c: ComponentType<CortexGraphProps> | null): void => {
  registered = c
}
export const graphComponent = (): ComponentType<CortexGraphProps> | null => registered

registerGraphComponent(lazy(() => import('./graph/CortexGraph')))
