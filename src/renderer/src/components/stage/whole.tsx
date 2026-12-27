// The views that take the whole window, and those beside the chat that nobody sees at the start: read once the window can be used, or at once when one is opened before that.
import { useEffect, useState, type ComponentType, type ReactElement } from 'react'
import type { View } from '@/store'

type Views = typeof import('./Views')
let views: Views | null = null
let coming: Promise<void> | null = null

/** Reads them, once. A read that failed is tried again by whoever asks next. */
export function loadViews(): Promise<void> {
  return (coming ??= import('./Views').then((m) => void (views = m), (e) => {
    coming = null
    console.error('The views did not load', e)
  }))
}

const OF: Partial<Record<View, keyof Views>> = { memory: 'CortexView', library: 'Made', now: 'NowView', inbox: 'NowView', away: 'AwayView', live: 'LiveHub', team: 'LiveHub', flow: 'LiveHub', sources: 'SourcesView' }

/** One of them. Nothing stands there for the moment it is still being read. */
export function WholeView({ view, ...more }: { view: View; chatId?: string; beside?: boolean }): ReactElement | null {
  const [, there] = useState(0)
  useEffect(() => {
    if (views) return
    let on = true
    void loadViews().then(() => on && there(1))
    return () => { on = false }
  }, [])
  const name = OF[view]
  const One = views && name ? (views[name] as ComponentType<{ at: View; chatId?: string; beside?: boolean }>) : null
  // The page Running has two addresses, and starts further down for the one that means what the watches found.
  return One && <One at={view} {...more} />
}
