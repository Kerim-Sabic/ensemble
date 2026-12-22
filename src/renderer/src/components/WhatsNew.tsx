import { useEffect, useState } from 'react'
import { ArrowUpRight, Gift, X } from 'lucide-react'
import { newSince, releases, type Release } from '@shared/changelog'
import { useStore } from '@/store'
import { Button, Modal } from './ui'
import { Markdown } from './Markdown'
import { openReleases, useUpdate } from './updateControls'

/** What changed, from the changelog that came with this version: no network, and right also when offline. */
export function WhatsNewDialog() {
  const open = useStore((s) => s.modal?.kind === 'whats-new')
  const { version, upgradedFrom } = useStore((s) => s.env)
  const setModal = useStore((s) => s.setModal)
  const [list, setList] = useState<Release[]>()
  useEffect(() => {
    if (!open || list) return
    void import('../../../../CHANGELOG.md?raw').then((m) => setList(releases(m.default)), () => setList([]))
  }, [open, list])
  const shown = list && newSince(list, version, upgradedFrom)
  const day = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <Modal open={open} onClose={() => setModal(null)} title="What’s new" description={upgradedFrom && shown && shown.length > 1 ? `Since Ensemble ${upgradedFrom}` : undefined} width={620}>
      <div className="max-h-[62vh] overflow-y-auto px-6 pt-1 pb-4">
        {shown?.map((r) => (
          <section key={r.version} className="mt-3 first:mt-1">
            <h3 className="flex items-baseline gap-2 text-[14px] font-semibold">
              Ensemble {r.version}
              {r.date && <span className="text-[12px] font-normal text-ink-3">{day(r.date)}</span>}
            </h3>
            <Markdown text={r.body} compact className="selectable mt-1.5 text-[13px] text-ink-2" />
          </section>
        ))}
        {shown?.length === 0 && <p className="py-6 text-center text-[13px] text-ink-3">The notes for this version are on the release page.</p>}
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line px-6 py-3.5">
        <button onClick={openReleases} className="flex items-center gap-0.5 rounded px-1 text-[12px] text-ink-3 hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
          All versions and downloads <ArrowUpRight className="size-3" />
        </button>
        <Button variant="primary" onClick={() => setModal(null)}>Done</Button>
      </div>
    </Modal>
  )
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
