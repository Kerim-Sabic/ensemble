// The quick ask bar's own small page (the window is made by src/main/quick.ts). It uses the app's store for one
// chat at a time, but never the app's start-up: nothing here restores a chat or moves the main window.
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../styles/index.css'
import './quick.css'
import { Tooltip } from 'radix-ui'
import { useStore } from '@/store'
import { coloursFrom } from '@/lib/highlight'
import { Quick } from './Quick'

// Handy from the developer console, and used by the screenshot harness.
;(window as unknown as { __ensemble: typeof useStore }).__ensemble = useStore

coloursFrom(() => import('@/lib/highlight-late'))
document.documentElement.classList.toggle('dark', useStore.getState().dark)
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Tooltip.Provider delayDuration={400}>
      <Quick />
    </Tooltip.Provider>
  </StrictMode>,
)
