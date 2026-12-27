import { useEffect, useState } from 'react'
import { HardDrive } from 'lucide-react'
import { CLEAN_DAYS_DEFAULT, sizeWords, type CopiesOffer } from '@shared/work-copies'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Button } from '../ui'
import { openSettingsAt } from '../Dialogs'

/**
 * Asked once, and never in the way: old work copies are there, and may they go by themselves from now on? Nothing is
 * ever removed by itself before this (or the setting) was answered with yes.
 */
export function CopiesNotice() {
  const tick = useStore((s) => s.copiesTick)
  const toast = useStore((s) => s.toast)
  const [offer, setOffer] = useState<CopiesOffer | null>(null)
  useEffect(() => {
    let live = true
    void api.workCopiesOffer().then((o) => live && setOffer(o), () => {})
    return () => {
      live = false
    }
  }, [tick])
  if (!offer) return null
  const done = (): void => {
    setOffer(null)
    void api.workCopiesAnswered()
  }
  const n = offer.count || offer.loose
  const known = offer.count > 0
  return (
    <section aria-label="Old work copies" data-copies-notice className="mt-1.5 rounded-[12px] bg-surface px-3 py-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-2">
        <HardDrive aria-hidden className="mt-px size-3.5 shrink-0 text-ink-3" />
        <p role="status" className="min-w-0 flex-1 leading-snug font-medium text-ink">
          {known ? `${n} finished work ${n === 1 ? 'copy uses' : 'copies use'} ${sizeWords(offer.bytes)}` : `${n} ${n === 1 ? 'folder looks like an old work copy and uses' : 'folders look like old work copies and use'} ${sizeWords(offer.looseBytes)}`}
        </p>
      </div>
      <p className="mt-1 leading-snug text-ink-3">{known ? `They can go by themselves after ${CLEAN_DAYS_DEFAULT} days without use. Work saved in your project stays there. Everything else in a copy is kept for 30 days, then deleted.` : 'Ensemble has no record of them, so only you can remove them.'}</p>
      <div className="mt-2 grid grid-cols-2 gap-1">
        {known && (
          <Button size="sm" variant="secondary" className="col-span-2 justify-center" onClick={() => {
            setOffer(null)
            void api.updateSettings({ cleanWorkCopies: CLEAN_DAYS_DEFAULT })
            toast(`On, after ${CLEAN_DAYS_DEFAULT} days without use. The first clean-up starts in a few minutes, when nobody is working.`)
          }}>
            Clean up automatically
          </Button>
        )}
        <Button size="sm" variant={known ? 'ghost' : 'secondary'} className="justify-center" onClick={() => openSettingsAt('On this computer', 'Storage')}>Look first</Button>
        <Button size="sm" variant="ghost" className="justify-center" onClick={done}>Not now</Button>
      </div>
    </section>
  )
}
