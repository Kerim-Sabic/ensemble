import { useEffect, useState } from 'react'
import { ArrowUpRight, RotateCcw, X } from 'lucide-react'
import { hasTour, notesFor, opensWith, releases, TOUR, type Release } from '@shared/changelog'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { Markdown } from '../Markdown'
import { Button, Modal } from '../ui'
import { openReleases } from '../updateControls'
import { go, useFacts } from './go'
import { SCENES } from './scenes'
import { CHAPTERS, stepTo, textOf, tryOf } from './tries'
import './tour.css'

// "What's new": seven short scenes of Ensemble 9, each with a button that opens the real thing, and every change in
// words in the same window. It never moves on by itself.

export default function Tour() {
  const { version, upgradedFrom, platform } = useStore((s) => s.env)
  const quickKey = useStore((s) => s.settings.globalHotkey)
  const setModal = useStore((s) => s.setModal)
  const tour = hasTour(version)
  const [page, setPage] = useState<'tour' | 'notes'>(() => opensWith(version, upgradedFrom))
  const [at, setAt] = useState(0)
  // Choosing a chapter plays its scene from the start, also when it is the one on show.
  const [play, setPlay] = useState(0)
  const facts = useFacts()
  const close = (): void => setModal(null)
  const show = (i: number): void => {
    setPage('tour')
    setAt(i)
    setPlay((n) => n + 1)
  }

  useEffect(() => {
    if (page !== 'tour') return
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
      const by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
      if (!by) return
      e.preventDefault()
      const to = stepTo(at, by)
      if (to !== at) show(to)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, at])

  const c = CHAPTERS[at]
  const Scene = SCENES[c.id]
  const last = at === CHAPTERS.length - 1
  const offer = tryOf(c.id, facts)

  return (
    <Modal open onClose={close} title="What’s new" description="A short tour of Ensemble 9, and every change in words" width={920} bare>
      <div className="wn" data-tour={page} data-plain={!tour || undefined}>
        <button type="button" aria-label="Close" onClick={close} className="wn-close"><X className="size-4" /></button>
        {tour && (
          <nav className="wn-rail" aria-label="Chapters">
            <h2>What’s new</h2>
            <ol>
              {CHAPTERS.map((x, i) => {
                const on = page === 'tour' && i === at
                return (
                  <li key={x.id}>
                    <button type="button" aria-current={on ? 'step' : undefined} title={on ? 'Play again' : undefined} onClick={() => show(i)}>
                      <span>{x.title}</span>
                      {on && <RotateCcw aria-label="Play again" strokeWidth={2} />}
                    </button>
                  </li>
                )
              })}
            </ol>
            <button type="button" className="wn-all" aria-current={page === 'notes' ? 'page' : undefined} onClick={() => setPage('notes')}>All changes</button>
          </nav>
        )}
        {page === 'tour' ? (
          <section className="wn-main">
            <div className="wn-scene" role="img" aria-label={c.scene}>
              <div className="wn-set" key={`${c.id}-${play}`} aria-hidden data-scene={c.id}><Scene mac={platform === 'darwin'} /></div>
            </div>
            <div className="wn-words" aria-live="polite">
              <h3>{c.title}</h3>
              <p>{textOf(c, { mac: platform === 'darwin', quickKey })}</p>
            </div>
            <footer className="wn-foot">
              {offer && ('act' in offer ? <Button onClick={() => void go(offer.act)} data-try={offer.act.kind}>{offer.label}</Button> : <span className="wn-hint">{offer.hint}</span>)}
              <span className="flex-1" />
              {at > 0 && <Button variant="ghost" onClick={() => show(at - 1)}>Back</Button>}
              <Button variant="primary" className="min-w-[72px]" onClick={() => (last ? close() : show(at + 1))}>{last ? 'Done' : 'Next'}</Button>
            </footer>
          </section>
        ) : (
          <Notes version={version} before={upgradedFrom} onTour={() => show(0)} onDone={close} />
        )}
      </div>
    </Modal>
  )
}

const day = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })

/** Every change in words, from the changelog that came with this version: no network, and right also when offline. */
function Notes({ version, before, onTour, onDone }: { version: string; before?: string; onTour(): void; onDone(): void }) {
  const [list, setList] = useState<Release[]>()
  useEffect(() => {
    void import('../../../../../CHANGELOG.md?raw').then((m) => setList(notesFor(releases(m.default), version, before)), () => setList([]))
  }, [version, before])
  return (
    <section className="wn-main">
      <h3 className="wn-notes-title">{hasTour(version) ? 'All changes' : 'What’s new'}</h3>
      <div className="wn-notes" tabIndex={0} role="region" aria-label="All changes">
        {list?.map((r) => (
          <section key={r.version}>
            <h4>
              Ensemble {r.version}
              {r.date && <span>{day(r.date)}</span>}
              {r.version === TOUR && <Button size="sm" className="ml-auto" onClick={onTour}>Take the tour</Button>}
            </h4>
            <Markdown text={r.body} compact className="selectable mt-1.5 text-[13px] text-ink-2" />
          </section>
        ))}
        {list?.length === 0 && <p className="py-6 text-[13px] text-ink-3">The notes for this version are on the release page.</p>}
      </div>
      <footer className={cn('wn-foot', 'wn-foot-line')}>
        <button type="button" onClick={openReleases} className="flex items-center gap-0.5 rounded px-1 text-[12px] text-ink-3 hover:text-ink">
          All versions and downloads <ArrowUpRight className="size-3" />
        </button>
        <span className="flex-1" />
        <Button variant="primary" onClick={onDone}>Done</Button>
      </footer>
    </section>
  )
}
