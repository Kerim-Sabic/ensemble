// "Work on this with somebody": one look at what goes where, one press, one code.
import { useEffect, useState } from 'react'
import { FolderOpen, Link2 } from 'lucide-react'
import { DUO_LIMITS, type DuoInfo, type DuoLook } from '@shared/duo'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { GoesAndStays, count, errorOf, field, keepName, label, savedName } from './parts'

export function StartBody({ chatId, onStarted, onNetwork, onClose }: { chatId: string; onStarted(i: DuoInfo): void; onNetwork(): void; onClose(): void }) {
  const chat = useStore((s) => s.chats.find((c) => c.id === chatId))
  const [look, setLook] = useState<DuoLook | null>(null)
  const [me, setMe] = useState(savedName)
  const [name, setName] = useState('')
  const [folder, setFolder] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    void api.space('look', chatId).then(
      (l) => {
        if (!live) return
        setLook(l)
        setName((n) => n || (chat?.title && chat.title !== 'New chat' ? chat.title : l.name || ''))
      },
      (e) => live && setLook({ ok: false, why: errorOf(e) }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId])

  const start = async (): Promise<void> => {
    setBusy(true)
    setError('')
    keepName(me.trim())
    try {
      onStarted(await api.space('start', chatId, { me: me.trim(), name: name.trim() || undefined, agreed: true, folder: folder || undefined }))
    } catch (e) {
      setError(errorOf(e))
      setBusy(false)
    }
  }
  const pick = async (): Promise<void> => {
    const f = await api.pickFolder()
    if (f) setFolder(f)
  }

  if (look && !look.ok && !folder)
    return (
      <div className="space-y-4 px-6 pt-3 pb-5">
        <p className="rounded-[11px] bg-surface-2 px-3.5 py-3 text-[13px] leading-relaxed text-ink-2">{look.why}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onNetwork}>Notes and messages over one network</Button>
          {look.noRemote && (
            <Button variant="primary" onClick={() => void pick()}>
              <FolderOpen className="size-3.5" />
              Choose a folder we both open
            </Button>
          )}
        </div>
      </div>
    )

  const where = folder || look?.remote || 'the Git remote'
  const left = look?.leftOut || []
  const keys = left.filter((l) => l.why === 'secret')
  const large = left.filter((l) => l.why === 'large')
  return (
    <div className="space-y-4 overflow-y-auto px-6 pt-3 pb-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className={label}>Your name, as the other person sees it</span>
          <input className={field} value={me} maxLength={DUO_LIMITS.name} placeholder="For example: Kerim" onChange={(e) => setMe(e.target.value)} />
        </label>
        <label>
          <span className={label}>Project name</span>
          <input className={field} value={name} maxLength={80} placeholder="For example: Website relaunch" onChange={(e) => setName(e.target.value)} />
        </label>
      </div>
      <GoesAndStays
        where={where}
        goes={[
          !look ? <span key="look" role="status" className="flex items-start gap-1.5 text-ink-3"><Spinner className="mt-0.5 size-3 shrink-0" />Reading which files you changed and did not push yet. On a busy computer this takes a while.</span> : look.files ? `${count(look.files, 'file')} you changed and did not push yet` : 'What you change from now on, once it is handed over',
          'Finished pieces, notes, the list of work, messages',
          'Which files each of you is changing, by name',
        ]}
        stays={[
          'Your accounts, their sign-ins and what they have left',
          'Everything Git ignores',
          keys.length ? `Files that look like keys: ${keys.slice(0, 3).map((k) => k.path).join(', ')}${keys.length > 3 ? ` and ${keys.length - 3} more` : ''}` : 'Files that look like keys or passwords',
          ...(large.length ? [`${count(large.length, 'file')} over 20 MB: ${large[0].path}${large.length > 1 ? ' and others' : ''}`] : []),
        ]}
      />
      <p className="text-[12.5px] leading-relaxed text-ink-2">
        It is sealed here with a key that only stands in the code, and kept beside your branches: they and the history are not touched. {folder ? 'The other person needs to be able to open that folder too.' : 'The other person needs their own access to that repository, as for any Git project.'}
      </p>
      {error && <p className="text-[12.5px] text-bad">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button className="mr-auto text-[12px] text-ink-3 hover:text-ink hover:underline" onClick={onNetwork}>
          Only notes and messages, over one network
        </button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" disabled={busy || !look || !me.trim()} onClick={() => void start()}>
          {busy ? <Spinner /> : <Link2 className="size-3.5" />}
          {busy ? 'Sealing it and sending it there…' : 'Agree and get the code'}
        </Button>
      </div>
    </div>
  )
}
