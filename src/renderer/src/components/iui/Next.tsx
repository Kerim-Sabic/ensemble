// The next thing, in one press. Each button is the message itself: what it says is exactly what is sent, as an
// ordinary message from the person, and nothing is sent without the press.
import { useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import { WishButton } from '../wishes/WishButton'
import { Spinner } from '../ui'
import { SentTo, useAnswer, useKeepKey, useKept } from './kit'

export function Next({ say, source }: { say: string[]; source: string }) {
  const { send, to, name } = useAnswer()
  const [sent, setSent] = useKept<string[]>(useKeepKey('next', source), [])
  const [busy, setBusy] = useState<string | null>(null)
  const chatId = useStore((s) => s.chatId)
  const go = async (t: string): Promise<void> => {
    if (busy) return
    setBusy(t)
    if (await send(t)) setSent((s) => [...s, t])
    setBusy(null)
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5" role="group" aria-label="Go on from here" data-nopic data-next>
      {say.map((t) => {
        const done = sent.includes(t)
        return (
          <span key={t} className="next-one inline-flex max-w-full items-center">
          <button
            type="button"
            disabled={!!busy || done}
            onClick={() => void go(t)}
            title={done ? 'Sent' : `Sends this message${name ? ` to ${name}` : ''}`}
            className={cn('inline-flex max-w-full items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-left text-[13px] leading-snug font-medium text-ink shadow-[inset_0_0_0_1px_var(--line-2)] transition-colors enabled:hover:bg-hover disabled:cursor-default', done && 'text-ink-3')}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{t}</span>
            {busy === t ? <Spinner /> : !done && <ArrowUp className="size-3.5 shrink-0 text-ink-3" aria-hidden />}
          </button>
          {!done && <WishButton text={t} chatId={chatId} className="next-room size-7" />}
          </span>
        )
      })}
      {sent.length > 0 && <span className="text-[12.5px]"><SentTo to={to} name={name} /></span>}
    </div>
  )
}
