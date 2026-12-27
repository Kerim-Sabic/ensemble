import { useMemo, useState } from 'react'
import { Check, CirclePlay, Repeat2 } from 'lucide-react'
import { comesBack } from '@shared/button'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Spinner } from '../ui'
import { openButton, startButtons, useButtons } from './state'
import './buttons.css'

// Under a finished job that would make sense again: one quiet offer. While it is being made the same place says so,
// and then holds the button itself. Nothing is said where the job does not look like one that comes back.

const CODE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|cs|cpp|c|h|php|vue|svelte|css|scss|sql|sh|ps1|toml|ya?ml|lock)$/i

export function KeepAsButton({ chatId, accountId, turnId, request, since, made }: { chatId: string; accountId: string; turnId: string; request: string; /** When it was asked. */ since: number; /** Every file the job left or changed. */ made: string[] }) {
  startButtons()
  // Handing the steps over is a turn of its own, after the job's: what was made since the request is this job's.
  const mine = useButtons((s) => s.buttons.find((b) => b.chatId === chatId && (b.turnId === turnId || b.madeAt >= since)))
  const toast = useStore((s) => s.toast)
  const [asked, setAsked] = useState(false)
  const fits = useMemo(() => comesBack(request, made.filter((m) => !CODE.test(m)), made.filter((m) => CODE.test(m)).length), [request, made])
  if (mine?.state === 'ready')
    return <button type="button" className="fin-act" onClick={() => openButton(mine.id)}><CirclePlay aria-hidden /> {mine.name}</button>
  if (mine?.state === 'making') return <span className="fin-note keep-note"><Spinner className="size-3" /> Making the button. It is tried once before it is kept.</span>
  if (mine?.state === 'failed') return <span className="fin-note keep-note">Not kept as a button: {mine.why}</span>
  if (!fits) return null
  const keep = (): void => {
    setAsked(true)
    void api.keepButton({ chatId, accountId, turnId }).then((r) => {
      if (r.ok) return
      setAsked(false)
      toast(r.why, 'warn')
    }, () => setAsked(false))
  }
  return (
    <button type="button" className="fin-act fin-act-quiet" disabled={asked} onClick={keep} title="Next time you press it, choose what is new, and get the same kind of result">
      {asked ? <Check aria-hidden /> : <Repeat2 aria-hidden />} Keep this as a button
    </button>
  )
}
