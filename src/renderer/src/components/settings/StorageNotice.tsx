import { useEffect, useState } from 'react'
import { HardDrive } from 'lucide-react'
import type { StorageLine } from '@shared/disk-map'
import { sizeWords } from '@shared/work-copies'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Button } from '../ui'
import { openSettingsAt } from './at'

/** The one line, only while a drive is short. Asking for it starts no look through the folders. */
export function StorageNotice() {
  const tick = useStore((s) => s.storageTick)
  const [gone, setGone] = useState<string | null>(null)
  const [v, setV] = useState<StorageLine | null>(null)
  useEffect(() => {
    let live = true
    // For the screenshot run.
    const shown = useStore.getState().env.demo && (window as unknown as { __storageLine?: StorageLine }).__storageLine
    if (shown) return setV(shown)
    void api.storageLine().then((x) => live && setV(x), () => {})
    return () => {
      live = false
    }
  }, [tick])
  if (!v || gone === v.name + v.level) return null
  return (
    <section aria-label="Room on your drives" data-storage-notice className="mt-1.5 rounded-[12px] bg-surface px-3 py-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-2">
        <HardDrive aria-hidden className="mt-px size-3.5 shrink-0 text-warn" />
        <p role="status" className="min-w-0 flex-1 leading-snug font-medium text-ink">{sizeWords(v.free)} left on {v.name}{v.win ? `, ${sizeWords(v.win)} can be won` : ''}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1">
        <Button size="sm" variant="secondary" className="justify-center" onClick={() => openSettingsAt('On this computer')}>Make room</Button>
        <Button size="sm" variant="ghost" className="justify-center" onClick={() => setGone(v.name + v.level)}>Not now</Button>
      </div>
    </section>
  )
}
