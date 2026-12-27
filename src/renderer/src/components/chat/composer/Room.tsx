// Before a big job starts: who has room, and what happens when it runs out. One line, and none for anything small.
import { useEffect, useState } from 'react'
import type { WorkMode } from '@shared/types'
import { readsAsWork } from '@shared/pace'
import { taskProfile } from '@shared/taskfit'
import { api } from '@/lib/util'

const BIG: WorkMode[] = ['plan', 'thorough', 'council', 'research', 'ultra', 'gocrazy']

/** `off`: work is under way already, or the words are for something else. */
export function RoomLine({ text, way, chatId, to, off }: { text: string; way: WorkMode; chatId: string | null; to?: string; off: boolean }) {
  const [line, setLine] = useState<string | null>(null)
  const quiet = off || !text.trim() || text.trimStart().startsWith('/')
  useEffect(() => {
    if (quiet) return setLine(null)
    let on = true
    // Read here, a moment after the typing stops: the app is asked about the accounts and never sees the words.
    const t = setTimeout(() => {
      const fit = taskProfile(text.slice(0, 20_000))
      if (!readsAsWork(fit.kind, text) || (fit.size !== 'large' && !BIG.includes(way))) return setLine(null)
      void api.roomFor(chatId, to).then((l) => on && setLine(l), () => on && setLine(null))
    }, 450)
    return () => {
      on = false
      clearTimeout(t)
    }
  }, [text, way, chatId, to, quiet])
  if (quiet || !line) return null
  return <p role="status" data-room className="animate-fade-in px-[18px] pt-0.5 pb-1 text-[12px] leading-snug text-ink-3">{line}</p>
}
