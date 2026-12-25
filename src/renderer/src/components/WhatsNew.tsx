import { lazy, Suspense, useState } from 'react'
import { Gift, X } from 'lucide-react'
import { useStore } from '@/store'
import { useUpdate } from './updateControls'

const Tour = lazy(() => import('./whatsnew/Tour'))

/** What is new, as a tour to watch and try, with every change in words behind it. Fetched only when it is opened. */
export function WhatsNewDialog() {
  const open = useStore((s) => s.modal?.kind === 'whats-new')
  return open ? <Suspense fallback={null}><Tour /></Suspense> : null
}

const SEEN = 'ensemble.whatsnew.seen'
const seen = (): string | null => {
  try {
    return localStorage.getItem(SEEN)
  } catch {
    return null
  }
}

/** After an update: one quiet line that it worked, and where to read what changed. Gone once read or put away. */
export function UpdatedNotice() {
  const { version, upgraded } = useStore((s) => s.env)
  const setModal = useStore((s) => s.setModal)
  const { view } = useUpdate()
  const [closed, setClosed] = useState(() => seen() === version)
  // The next update's own card has the word when there is one.
  if (!upgraded || closed || view.card) return null
  const put = (): void => {
    try {
      localStorage.setItem(SEEN, version)
    } catch {
      /* It shows once more next time. */
    }
    setClosed(true)
  }
  return (
    <section aria-label="Ensemble was updated" className="mt-1.5 flex items-center gap-2 rounded-[12px] bg-surface py-1.5 pr-1.5 pl-3 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
      <Gift className="size-3.5 shrink-0 text-ok" />
      <button onClick={() => { put(); setModal({ kind: 'whats-new' }) }} className="min-w-0 flex-1 rounded text-left focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
        <span className="block truncate font-medium text-ink">Updated to {version}</span>
        <span className="block text-link hover:underline">See what’s new</span>
      </button>
      <button onClick={put} aria-label="Put away" className="flex size-7 shrink-0 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink">
        <X className="size-3.5" />
      </button>
    </section>
  )
}
