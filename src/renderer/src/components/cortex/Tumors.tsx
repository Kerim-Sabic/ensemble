import { useEffect, useState } from 'react'
import type { CortexTumor } from '@shared/cortex-types'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { useCortex } from './cortexStore'

export function useOpenTumors(active = true) {
  const rev = useCortex(s => s.rev)
  const library = useStore(s => s.vault?.path)
  const [tumors, setTumors] = useState<CortexTumor[]>([])
  useEffect(() => {
    if (!active) return
    let live = true
    void api.cortexTumors().then(items => live && setTumors(items.filter(item => item.state === 'open')), () => live && setTumors([]))
    return () => { live = false }
  }, [active, rev, library])
  return tumors
}

export function TumorMark() {
  return <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-bad"><span className="size-1.5 rounded-full bg-bad" />Harmful note</span>
}

export function TumorBanner({ tumor }: { tumor: CortexTumor }) {
  const { showInGraph, setEdit, bump } = useCortex.getState()
  const toast = useStore(s => s.toast)
  const [busy, setBusy] = useState(false)
  async function dismiss() {
    setBusy(true)
    try {
      const result = await api.cortexTumorAct(tumor.id, { do: 'dismiss' })
      if (result.refused) toast(result.refused, 'error')
      else bump()
    } catch { toast('Could not dismiss this finding.', 'error') }
    finally { setBusy(false) }
  }
  return <aside className="my-5 border-l-2 border-bad bg-bad-soft/45 px-4 py-3 text-[13px]">
    <TumorMark />
    <p className="my-1 leading-relaxed">This note may be hurting your results: {tumor.why}</p>
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] font-medium">
      <button onClick={() => showInGraph(tumor.path)}>Show on the map</button>
      <button onClick={() => setEdit(true)}>Rewrite</button>
      <button disabled={busy} onClick={() => void dismiss()}>Dismiss</button>
    </div>
  </aside>
}
