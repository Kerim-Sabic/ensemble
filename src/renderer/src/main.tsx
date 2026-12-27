// First, so a measuring run can hear React's commits (see lib/perf.ts). Does nothing otherwise.
import './lib/perf'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionGlobalConfig } from 'motion/react'
import './styles/index.css'
import { App } from './App'
import { keepBeat } from './lib/beat'
import { coloursFrom } from './lib/highlight'
import { useStore } from './store'

// Handy from the developer console, and used by the screenshot harness.
;(window as unknown as { __ensemble: typeof useStore }).__ensemble = useStore

keepBeat()
coloursFrom(() => import('./lib/highlight-late'))

// Less motion, asked for on this computer: the styles hold still by themselves (index.css), and so does what components move.
const less = window.matchMedia('(prefers-reduced-motion: reduce)')
const hold = (): void => { MotionGlobalConfig.skipAnimations = less.matches }
hold()
less.addEventListener('change', hold)

// React unmounts the entire tree on an uncaught render error. The opening
// screen lives outside that tree and must remain usable after first paint.
const opening = document.getElementById('opening')!
const root = document.getElementById('root')!
const fresh = document.getElementById('open-empty')!
fresh.addEventListener('click', (event) => {
  event.preventDefault()
  // Only this navigation skips restoring the last conversation. Storage can
  // itself be unavailable, so keep this independent of localStorage.
  history.replaceState(null, '', '#open-empty')
  location.reload()
})
createRoot(root, {
  onUncaughtError(error, info) {
    console.error('Workspace render failed', error, info.componentStack)
    opening.setAttribute('data-failed', '')
    if (!opening.isConnected) document.body.prepend(opening)
    fresh.removeAttribute('hidden')
    opening.querySelector('a')?.focus()
  },
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
