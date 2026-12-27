// The one microphone of the pointing: its button in the strip under the page, and what keeps it honest. It is on only
// while its light is on, one press ends it, and it goes off by itself when the pointing, the chat, the window or the
// page is left. What is said is sorted to its points in talk.ts.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Mic, X } from 'lucide-react'
import type { Box } from '@shared/preview'
import { cn } from '@/lib/util'
import { useStore } from '@/store'
import { VOICE_ERRORS, chooseModel, voiceKey } from '../chat/composer/voice'
import { VOICE_MODELS, type VoiceTier } from '../chat/composer/voice-protocol'
import { Level, Light, VoiceCard, type Getting } from '../chat/composer/VoiceCard'
import { Kbd, Spinner, Tip } from '../ui'
import { askFirst, getModel, pointEars } from './ears'
import { usePins } from './engine'
import { said, tailOf, type Pin } from './logic'
import { Talk, type TalkState } from './talk'

export interface Speaking {
  talk: Talk<unknown>
  state: TalkState
  getting: Getting | null
  press(): void
  download(tier: VoiceTier): void
  keepSmall(): void
  later(): void
  onLevel(cb: (level: number) => void): () => void
}

const clock = { now: () => performance.now(), later: (fn: () => void, ms: number) => void setTimeout(fn, ms) }

export function useSpeaking({ chatId, pointing, setPointing, picked, held, type, send, say }: {
  chatId: string
  pointing: boolean
  setPointing(on: boolean): void
  /** What is picked at this moment. */
  picked(): string[]
  /** The points whose box is open: those stay, also without a word. */
  held(): string[]
  /** A letter was typed: opens the box of what is picked, for that letter to land in. False when there is none. */
  type(): boolean
  send(): void
  /** For somebody who does not see it. */
  say(words: string): void
}): Speaking {
  const now = useRef({ pointing, picked, held, type, send, say, here: true })
  Object.assign(now.current, { pointing, picked, held, type, send, say })
  const levels = useRef(new Set<(l: number) => void>())
  const talk = useMemo(() => new Talk<unknown>({
    ears: pointEars(),
    clock,
    pins: (change) => usePins.getState().setPins(chatId, change),
    held: () => (now.current.here ? now.current.held() : []),
    commands: () => useStore.getState().settings.voice?.commands !== false,
    send: () => now.current.here && now.current.send(),
    say: (words) => now.current.here && now.current.say(words),
    level: (l) => levels.current.forEach((cb) => cb(l)),
  }), [chatId])
  const state = useSyncExternalStore(talk.watch, talk.now)
  const [getting, setGetting] = useState<Getting | null>(null)
  const gettingRef = useRef(getting)
  gettingRef.current = getting

  const start = useCallback(() => {
    if (!now.current.here || !now.current.pointing) return
    void talk.start(now.current.picked())
  }, [talk])

  const press = useCallback(async () => {
    if (talk.state.mic !== 'off') return void talk.stop()
    const g = gettingRef.current
    if (g) return g.kind === 'asking' ? setGetting(null) : undefined
    talk.hush()
    if (!now.current.pointing) {
      setPointing(true)
      now.current.pointing = true
    }
    // Asked before any download, as in the message box: the first time, and once more when a better model can run here.
    const ask = await askFirst()
    if (ask) setGetting({ kind: 'asking', ...ask })
    else start()
  }, [talk, start, setPointing])

  const download = useCallback(async (tier: VoiceTier) => {
    setGetting({ kind: 'downloading', loaded: 0, total: VOICE_MODELS[tier].mb * 1e6 })
    try {
      await getModel(tier, (loaded, total) => setGetting({ kind: 'downloading', loaded, total }))
      start()
    } catch (e) {
      talk.trouble((e as Error)?.message || VOICE_ERRORS.failed)
    }
    setGetting(null)
  }, [talk, start])

  const keepSmall = useCallback(() => {
    chooseModel('small')
    setGetting(null)
    start()
  }, [start])
  const later = useCallback(() => setGetting(null), [])

  // Left: the microphone goes off with it, and what was said until then still finds its place.
  useEffect(() => {
    if (pointing) return
    void talk.stop()
    talk.forgetFirst()
    talk.hush()
    setGetting((g) => (g?.kind === 'asking' ? null : g))
  }, [pointing, talk])
  useEffect(() => {
    now.current.here = true
    return () => { now.current.here = false; void talk.stop() }
  }, [talk])
  const on = state.mic !== 'off'
  const covered = useStore((s) => !!s.modal || !!s.viewer)
  useEffect(() => { if (on && covered) void talk.stop() }, [on, covered, talk])
  useEffect(() => {
    if (!on) return
    const away = (): void => { if (document.hidden) void talk.stop() }
    // The window also loses the keyboard to a page inside it: only when the whole window has lost it, it was left.
    const blur = (): void => void setTimeout(() => { if (!document.hasFocus()) void talk.stop() }, 0)
    const gone = (): void => void talk.stop()
    document.addEventListener('visibilitychange', away)
    window.addEventListener('blur', blur)
    window.addEventListener('pagehide', gone)
    return () => {
      document.removeEventListener('visibilitychange', away)
      window.removeEventListener('blur', blur)
      window.removeEventListener('pagehide', gone)
    }
  }, [on, talk])

  // Alt+V is this microphone while the person points. Escape ends listening before it closes anything else.
  useEffect(() => {
    if (!pointing) return
    voiceKey.pointing = true
    return () => { voiceKey.pointing = false }
  }, [pointing])
  const pressRef = useRef(press)
  pressRef.current = press
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      if (s.modal || s.viewer) return
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV' && now.current.pointing) {
        e.preventDefault()
        if (!e.repeat) void pressRef.current()
      } else if (e.key === 'Escape' && !e.isComposing && (talk.state.mic !== 'off' || gettingRef.current?.kind === 'asking')) {
        e.preventDefault()
        e.stopPropagation()
        void talk.stop()
        setGetting((g) => (g?.kind === 'asking' ? null : g))
      } else if (now.current.pointing && !e.ctrlKey && !e.metaKey && !e.altKey && !e.isComposing && ((e.key.length === 1 && e.key !== ' ') || e.key === 'Backspace') && !(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')) {
        // A word was heard wrong: just type. The box opens under the letter, and nobody else takes it.
        if (now.current.type()) e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [talk])

  const onLevel = useCallback((cb: (l: number) => void) => {
    levels.current.add(cb)
    return () => { levels.current.delete(cb) }
  }, [])
  return { talk, state, getting, press: () => void press(), download: (t) => void download(t), keepSmall, later, onLevel }
}

/** The bars, moving with the voice without a new pass of the view around them. */
export function VoiceLevel({ from }: { from: Speaking['onLevel'] }) {
  const [level, setLevel] = useState(0)
  useEffect(() => from((l) => setLevel((p) => p * 0.55 + l * 0.45)), [from])
  return <Level level={level} />
}

/**
 * What was said about a thing, over it and its own words, never on them: beside the number while others are talked
 * about, whole while it is this one's turn. It is only there to be read: the hand goes through it to the page.
 */
export function SaidNote({ pin, now, box, page, is, children }: { pin: Pin; /** It is what the person talks about at this moment. */ now: boolean; /** The part of the thing that can be seen, in the stage. */ box: Box; page: Box; is: Speaking; children: React.ReactNode }) {
  const wish = said(pin)
  const hears = now && is.state.mic === 'on'
  const most = Math.min(now ? 320 : 280, page.w - 12)
  const x = Math.round(Math.max(page.x + 6, Math.min(box.x, page.x + page.w - Math.min(most, 200) - 6)))
  const need = now ? 30 : 28
  // Above it, the short ones a little over its edge, so that the line before it can be read; under it when there is no
  // room above; on its corner when it fills the view. A long one grows down from the top of the page, and stays in view.
  const side = box.y - page.y >= need ? 'above' : page.y + page.h - (box.y + box.h) >= (now ? 86 : 28) ? 'below' : 'on'
  const y = side === 'above' ? `max(${Math.round(page.y + 4)}px, calc(${Math.round(box.y + (now ? -4 : 3))}px - 100%))` : `${Math.round(side === 'below' ? box.y + box.h + 5 : box.y + 6)}px`
  return (
    <div className="rv-said" data-rv-said={pin.n} data-now={now ? '' : undefined} title={wish} style={{ transform: `translate(${x}px, ${y})`, maxWidth: Math.min(most, page.x + page.w - x - 6) }}>
      {children}
      {hears && <span className="rv-said-level"><VoiceLevel from={is.onLevel} /></span>}
      {wish ? <span className="rv-said-words">{now ? tailOf(wish, 200) : pin.hearing ? tailOf(wish) : wish}</span>
        : pin.due ? <span className="rv-dots" aria-hidden><i /><i /><i /></span>
        : hears ? <span className="rv-said-words opacity-85">Say what should change</span> : null}
    </div>
  )
}

/** In the strip: the microphone, or its light and the one press that ends it. */
export function Speak({ is, narrow, pointing }: { is: Speaking; narrow: boolean; pointing: boolean }) {
  const { state, getting } = is
  const on = state.mic !== 'off'
  return (
    <>
      {getting && <VoiceCard is={getting} label="Speak while you point" className="right-2 z-30 mb-2 max-w-[calc(100%-16px)]" onDownload={is.download} onKeepSmall={is.keepSmall} onLater={is.later} />}
      {state.trouble && !on && !getting && (
        <div role="alert" data-rv-trouble className="absolute right-2 bottom-full z-30 mb-2 flex w-[300px] max-w-[calc(100%-16px)] animate-pop items-start gap-2 rounded-[14px] bg-raised py-2.5 pr-2 pl-3.5 text-[12.5px] leading-snug text-ink shadow-pop">
          <span className="min-w-0 flex-1 py-0.5">{state.trouble}</span>
          <button aria-label="Close" onClick={() => is.talk.hush()} className="rv-focus grid size-6 shrink-0 place-items-center rounded-[7px] text-ink-3 hover:bg-hover hover:text-ink"><X className="size-3.5" /></button>
        </div>
      )}
      {on ? (
        <Tip label="Turns the microphone off. What you said stays" side="top">
          <button
            onClick={is.press}
            data-rv-speak="on"
            aria-label="Stop listening"
            className="rv-focus flex h-8 shrink-0 items-center gap-2 rounded-[9px] bg-[color-mix(in_oklab,var(--bad)_10%,transparent)] pr-2.5 pl-2.5 text-[12.5px] font-medium text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_28%,transparent)] hover:bg-[color-mix(in_oklab,var(--bad)_15%,transparent)]"
          >
            {state.mic === 'opening' ? <Spinner className="size-3" /> : <><Light /><VoiceLevel from={is.onLevel} /></>}
            <span>{narrow ? 'Stop' : 'Stop listening'}</span>
            {!narrow && <Kbd>Esc</Kbd>}
          </button>
        </Tip>
      ) : state.writing ? (
        <span role="status" data-rv-speak="writing" className="flex h-8 shrink-0 items-center gap-2 px-2.5 text-[12.5px] text-ink-2"><Spinner className="size-3" /> {narrow ? 'Writing' : 'Writing it down'}</span>
      ) : (
        <Tip label="Point and say what should change. Audio stays on this computer" kbd={pointing ? 'Alt+V' : undefined} side="top">
          <button
            onClick={is.press}
            data-rv-speak="off"
            aria-label="Speak while you point"
            disabled={getting?.kind === 'downloading'}
            aria-expanded={getting?.kind === 'asking'}
            className={cn('rv-focus flex h-8 shrink-0 items-center gap-1.5 rounded-[9px] px-2.5 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink disabled:opacity-50', getting && 'bg-hover text-ink')}
          >
            <Mic className="size-3.5" strokeWidth={2} />
            {!narrow && 'Speak'}
          </button>
        </Tip>
      )}
    </>
  )
}
