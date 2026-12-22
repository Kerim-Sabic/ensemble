import { useEffect, useRef, useState } from 'react'
import { ArrowRight, X } from 'lucide-react'
import { awayFor, countsOf, headline } from '@shared/away'
import { useStore } from '@/store'
import { useWants } from '@/lib/goto'
import { api } from '@/lib/util'
import { Sky } from './Night'
import { dismissAway, openAway, useAway } from './state'

/** No key pressed in a text box for this long: whoever was writing has paused. */
const TYPING_MS = 5_000
/** Left alone this long while the person works on, it has had its chance: the page stays in Mission control. */
const LONG_ENOUGH = 10 * 60_000

const writing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')

/**
 * The offer to see what happened, once after a real absence. It never takes the keyboard or covers the box people
 * write in, waits while someone is typing or a dialog is open, and does not come back once answered.
 */
export function AwayOffer() {
  const offer = useAway((s) => s.offer)
  const setOffer = useAway((s) => s.setOffer)
  const modal = useStore((s) => !!s.modal || !!s.viewer)
  const view = useStore((s) => s.view)
  const typed = useRef(0)
  const [shown, setShown] = useState<string | null>(null)

  useEffect(() => {
    void api.awayOffer().then((o) => o && setOffer(o), () => undefined)
    const off = api.onEvent((ev) => {
      if (ev.type === 'away') setOffer(ev.offer)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (writing(e.target)) typed.current = Date.now()
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      off()
      document.removeEventListener('keydown', onKey, true)
    }
  }, [setOffer])

  // Already looking at the page: there is nothing left to offer.
  useEffect(() => {
    if (offer && view === 'away') {
      dismissAway()
      void useAway.getState().load('last')
    }
  }, [offer, view])

  const id = offer?.id
  useEffect(() => {
    if (!id || shown === id || modal) return
    let t: ReturnType<typeof setTimeout>
    const look = (): void => {
      const wait = typed.current + TYPING_MS - Date.now()
      if (wait > 0) t = setTimeout(look, wait + 50)
      else setShown(id)
    }
    // A breath first, so it does not land in the same moment as the window.
    t = setTimeout(look, 700)
    return () => clearTimeout(t)
  }, [id, shown, modal])
  useEffect(() => {
    if (!id || shown !== id) return
    const t = setTimeout(dismissAway, LONG_ENOUGH)
    return () => clearTimeout(t)
  }, [id, shown])

  const wants = useWants()
  if (!offer || shown !== offer.id || modal || view === 'away') return null
  // The same sums as on the page, with what waits right now.
  const known = new Set(offer.chats.map((c) => c.chatId))
  const waiting = new Set(offer.chats.filter((c) => c.review).map((c) => c.chatId))
  for (const w of wants) {
    if (w.kind === 'chat' && w.why !== 'reply' && w.why !== 'failed' && (w.why === 'ok' || known.has(w.chatId) || (w.at ?? 0) >= offer.from)) waiting.add(w.chatId)
  }
  const gone = awayFor(offer.to - offer.from)
  return (
    <div className="pointer-events-none fixed top-[54px] right-4 z-[60] w-[352px] max-w-[calc(100vw-32px)]">
      <section
        role="status"
        data-away-offer
        className="away-offer away-sky no-drag pointer-events-auto rounded-[16px] shadow-[0_18px_44px_-14px_rgba(8,12,32,.55),0_2px_8px_rgba(8,12,32,.22)]"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          dismissAway()
        }}
      >
        <Sky from={offer.from} to={offer.to} />
        <div className="px-4 pt-3.5 pb-4">
          <div className="flex items-start justify-between gap-3">
            <p className="tabular pt-0.5 text-[12.5px] text-white/80">{offer.kind === 'gone' ? `You were away ${gone}` : `${gone} since you were last here`}</p>
            <button type="button" aria-label="Dismiss. It stays in Mission control" title="Dismiss. It stays in Mission control" onClick={dismissAway} className="-mt-1 -mr-1.5 flex size-7 shrink-0 items-center justify-center rounded-[8px] text-white/75 outline-none hover:bg-white/10 hover:text-white focus-visible:shadow-[0_0_0_2px_#fff]">
              <X className="size-4" />
            </button>
          </div>
          <p className="mt-1 text-[17px] leading-snug font-semibold tracking-[-0.018em] text-balance">{headline(countsOf(offer.chats, waiting))}</p>
          <button type="button" onClick={openAway} className="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-[9px] bg-white px-3 text-[13px] font-semibold text-[#141b38] outline-none transition-opacity hover:opacity-90 focus-visible:shadow-[0_0_0_2px_#141b38,0_0_0_4px_#fff]">
            See what happened <ArrowRight className="size-3.5" />
          </button>
        </div>
      </section>
    </div>
  )
}
