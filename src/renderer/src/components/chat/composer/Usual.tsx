import { useEffect, useState } from 'react'
import type { Attachment, WorkMode } from '@shared/types'
import { taskProfile } from '@shared/taskfit'
import { isTight, readsAsWork, tightWords, usualTip, wordStep, worthSaying, type Guess, type PaceAsk } from '@shared/pace'
import { api } from '@/lib/util'

/**
 * How long a message like the one in the box usually took, to say so when much less time was given for it (TightLine) and
 * for nothing else: how long it will take cannot be known before (src/shared/standing.ts). It is read a moment after the
 * typing stops, here in the window: the app is asked with what kind of work it is, never with its words.
 */
export function useUsual(o: { text: string; files: Attachment[]; way: WorkMode; readyIn: number | null; chatId: string | null; to?: string; cwd: string | null; /** A goal, a loop, or words for work already under way. */ off: boolean }): Guess | null {
  const [key, setKey] = useState('')
  const [guess, setGuess] = useState<Guess | null>(null)
  const { text, files, way, readyIn, chatId, to, cwd } = o
  const off = o.off || !text.trim() || text.trimStart().startsWith('/')
  useEffect(() => {
    if (off) return setKey('')
    const t = setTimeout(() => {
      const fit = taskProfile(text.slice(0, 20_000))
      const pictures = files.filter((f) => f.kind === 'image').length
      const ask: PaceAsk = { chatId, to, cwd, kind: fit.kind, size: fit.size, parts: fit.parts, way, words: wordStep(text), files: files.length - pictures, pictures, box: !!readyIn }
      setKey(readsAsWork(fit.kind, text) ? JSON.stringify(ask) : '')
    }, 450)
    return () => clearTimeout(t)
  }, [text, files, way, readyIn, chatId, to, cwd, off])
  useEffect(() => {
    if (!key) return setGuess(null)
    let on = true
    void api.paceFor(JSON.parse(key) as PaceAsk).then((g) => on && setGuess(g && worthSaying(g) ? g : null), () => on && setGuess(null))
    return () => {
      on = false
    }
  }, [key])
  return off ? null : guess
}

/** Said kindly, before it is sent, when much less time was given than such work takes. */
export function TightLine({ guess, readyIn }: { guess: Guess | null; readyIn: number | null }) {
  if (!guess || !isTight(guess, readyIn)) return null
  return <p role="status" title={usualTip(guess)} className="animate-fade-in px-[18px] pt-0.5 pb-1 text-[12px] leading-snug text-ink-3">{tightWords(guess)}</p>
}
