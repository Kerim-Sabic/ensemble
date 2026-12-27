// The other end of "Work on this with somebody": what the code brings, where it goes, one press.
import { useState } from 'react'
import { ArrowDownToLine, FolderOpen } from 'lucide-react'
import { DUO_LIMITS, folderRemote, remoteLabel, type DuoCode, type DuoInfo } from '@shared/duo'
import { api, cn } from '@/lib/util'
import { Button, Segmented, Spinner } from '../ui'
import { GoesAndStays, errorOf, field, keepName, label, savedName } from './parts'

export function JoinSpace({ text, code, onJoined, onClose }: { text: string; code: DuoCode; onJoined(i: DuoInfo): void; onClose(): void }) {
  const [me, setMe] = useState(savedName)
  const [how, setHow] = useState<'bring' | 'have'>('bring')
  const [into, setInto] = useState<string | null>(null)
  const [have, setHave] = useState<string | null>(null)
  const [through, setThrough] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pick = async (set: (f: string) => void): Promise<void> => {
    const f = await api.pickFolder()
    if (f) set(f)
  }
  const join = async (): Promise<void> => {
    setBusy(true)
    setError('')
    keepName(me.trim())
    try {
      onJoined(await api.space('join', text, { me: me.trim(), agreed: true, ...(how === 'have' ? { folder: have! } : into ? { into } : {}), ...(through ? { through } : {}) }))
    } catch (e) {
      setError(errorOf(e))
      setBusy(false)
    }
  }
  const where = remoteLabel(code.u)
  const chosen = how === 'have' ? have : into
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>Your name, as the other person sees it</span>
          <input className={field} value={me} maxLength={DUO_LIMITS.name} placeholder="For example: Ana" onChange={(e) => setMe(e.target.value)} />
        </label>
        <div>
          <span className={label}>The project on this computer</span>
          <Segmented<'bring' | 'have'> value={how} onChange={setHow} options={[{ value: 'bring', label: 'Bring it here' }, { value: 'have', label: 'I have it already' }]} className="h-9 rounded-[9px]" />
        </div>
      </div>
      <button className={cn(field, 'flex items-center gap-2 text-left')} onClick={() => void pick(how === 'have' ? setHave : setInto)}>
        <FolderOpen className="size-3.5 shrink-0 text-ink-3" />
        <span className={cn('min-w-0 flex-1 truncate', !chosen && 'text-ink-3')}>{chosen || (how === 'have' ? 'Choose the project folder' : `A new folder "${code.n}" in Documents`)}</span>
        <span className="text-[12px] font-medium text-accent">{chosen ? 'Change' : 'Choose'}</span>
      </button>
      {folderRemote(code.u) && (
        <button className={cn(field, 'flex items-center gap-2 text-left')} onClick={() => void pick(setThrough)}>
          <FolderOpen className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate">{through || `The folder you both open: ${code.u}`}</span>
          <span className="text-[12px] font-medium text-accent">{through ? 'Change' : 'It lies elsewhere here'}</span>
        </button>
      )}
      <GoesAndStays
        where={through ? remoteLabel(through) : where}
        goes={['Your name and which files you are changing', 'Finished pieces, notes, the list of work, messages']}
        stays={['Your accounts, their sign-ins and what they have left', 'Everything Git ignores, and files that look like keys']}
      />
      <p className="text-[12.5px] leading-relaxed text-ink-2">Bringing the project over starts none of its programs. What the others send is shown to you and changes a file only when you take it.</p>
      {error && <p className="text-[12.5px] text-bad">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy || !me.trim() || (how === 'have' && !have)} onClick={() => void join()}>
          {busy ? <Spinner /> : <ArrowDownToLine className="size-3.5" />}
          {busy ? 'Bringing it over…' : 'Agree and join'}
        </Button>
      </div>
    </>
  )
}
