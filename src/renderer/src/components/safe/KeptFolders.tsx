import { useEffect, useState } from 'react'
import type { KeptCopy } from '@shared/safe'
import { useStore } from '@/store'
import { api, relative } from '@/lib/util'
import { Button } from '../ui'

/** Folders that are always kept, and the copies made outside a chat's folder, each with its way back. */
export function KeptFolders() {
  const folders = useStore((s) => s.settings.keepFolders) || []
  const toast = useStore((s) => s.toast)
  const [copies, setCopies] = useState<KeptCopy[]>([])
  const [all, setAll] = useState(false)
  const load = (): void => void api.keptList().then(setCopies, () => undefined)
  useEffect(load, [])
  const set = (keepFolders: string[]): void => void api.updateSettings({ keepFolders })
  const back = async (k: KeptCopy): Promise<void> => {
    const r = await api.keptBack(k.id)
    toast(r.ok ? `Put back: ${k.path}. What stood there before is kept too.` : r.error || 'It could not be put back.', r.ok ? 'info' : 'warn')
    load()
  }
  return (
    <div className="w-full min-w-0 space-y-2">
      {folders.map((f) => <p key={f} className="flex items-center gap-2 text-[12.5px]"><span className="min-w-0 flex-1 truncate" title={f}>{f}</span><Button size="sm" variant="ghost" onClick={() => set(folders.filter((x) => x !== f))} aria-label={`No longer always keep ${f}`}>Remove</Button></p>)}
      <Button size="sm" onClick={() => void api.pickFolder().then((f) => { if (f && !folders.includes(f)) set([...folders, f]) })}>Add a folder</Button>
      {copies.length > 0 && <div>
        <p className="text-[12px] text-ink-3">Copies made before a change</p>
        <ul>{(all ? copies : copies.slice(0, 4)).map((k) => <li key={k.id} className="flex items-center gap-2 text-[12.5px]"><span className="min-w-0 flex-1 truncate" title={k.path}>{k.path}</span><span className="shrink-0 text-ink-3">{relative(k.at)}</span><Button size="sm" variant="ghost" onClick={() => void back(k)} aria-label={`Put back ${k.path}`}>Put back</Button></li>)}</ul>
        {copies.length > 4 && !all && <button type="button" className="text-[12px] text-ink-3 hover:text-ink" onClick={() => setAll(true)}>Show all {copies.length}</button>}
      </div>}
    </div>
  )
}
