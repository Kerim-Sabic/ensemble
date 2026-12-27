// The microphone in the message box. Press it (or Alt+V) and speak; press again, or simply stop
// speaking, and the words appear in the box to be read before they are sent. Esc cancels.
// Speech becomes text on this computer: the first use downloads a speech model once.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, X } from 'lucide-react'
import { useStore } from '@/store'
import { cn } from '@/lib/util'
import { IconButton, Spinner, Tip } from '../../ui'
import { pauseBeforeEnd, readSpoken, type Heard } from './voice-commands'
import { VOICE_MODELS, type VoiceTier } from './voice-protocol'
import { chooseModel, decodeTo16k, getModel, listen, loadVoice, modelToAsk, resetVoice, transcribe, VOICE_ERRORS, VoiceError, voiceKey, type Listening } from './voice'
import { Level, Light, VoiceCard, type Getting } from './VoiceCard'

type Phase =
  | { kind: 'idle' }
  | Getting
  | { kind: 'listening'; since: number }
  | { kind: 'writing' }

// The button that is on screen, so a test can feed it speech the way the microphone would.
let active: { heard(h: Heard): void; language: string; commands: boolean; press(): void } | null = null

/** The same as pressing the microphone, for the menu that offers it while the button itself is not in the box. */
export const startVoice = (): void => active?.press()

declare global {
  interface Window {
    /** For checks: run a recording (WAV bytes, base64) through the same transcriber the button uses. */
    __voiceTest?: (wavBase64: string, apply?: boolean) => Promise<{ text: string; ms: number; device: string; language: string; seconds: number; heard: Heard }>
    /** For checks: run on the processor only ('wasm') or the best there is ('auto'), with a fresh worker. */
    __voiceDevice?: (to: 'auto' | 'wasm') => void
  }
}
window.__voiceDevice = resetVoice
window.__voiceTest = async (b64, apply = false) => {
  const bin = atob(b64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const audio = await decodeTo16k(bytes.buffer)
  const seconds = audio.length / 16000
  const pause = pauseBeforeEnd(audio)
  const r = await transcribe(audio, active?.language || 'english')
  const heard = readSpoken(r.text, active?.commands ?? true, { pause })
  if (apply) active?.heard(heard)
  return { ...r, seconds, heard }
}

/** `quiet`: only what it is doing is shown, not the button to start it. */
export function VoiceButton({ onHeard, language, commands, disabled, quiet }: { onHeard(h: Heard): void; language: string; commands: boolean; disabled?: boolean; quiet?: boolean }) {
  const toast = useStore((s) => s.toast)
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' })
  const [level, setLevel] = useState(0)
  const [, tick] = useState(0)
  const rec = useRef<Listening | null>(null)
  const phaseRef = useRef(phase)
  const pressRef = useRef<() => unknown>(() => undefined)
  phaseRef.current = phase

  useEffect(() => {
    active = { heard: onHeard, language, commands, press: () => void pressRef.current() }
    return () => {
      active = null
    }
  }, [onHeard, language, commands])

  const fail = useCallback(
    (e: unknown) => {
      rec.current?.cancel()
      rec.current = null
      setPhase({ kind: 'idle' })
      setLevel(0)
      toast(e instanceof VoiceError ? e.message : VOICE_ERRORS.failed, 'warn')
    },
    [toast],
  )

  /** Listening is over: what was said goes to the speech model, and its words to the box. */
  const finish = useCallback(async () => {
    const r = rec.current
    if (!r || phaseRef.current.kind !== 'listening') return
    rec.current = null
    setLevel(0)
    const audio = r.finish()
    if (!audio) {
      setPhase({ kind: 'idle' })
      toast(VOICE_ERRORS.silent, 'info')
      return
    }
    setPhase({ kind: 'writing' })
    try {
      // Measured before the audio goes to the worker (handing it over empties it here).
      const pause = pauseBeforeEnd(audio)
      const out = await transcribe(audio, language)
      const heard = readSpoken(out.text, commands, { pause })
      setPhase({ kind: 'idle' })
      if (!heard.text && !heard.command) toast(VOICE_ERRORS.silent, 'info')
      else onHeard(heard)
    } catch (e) {
      fail(e)
    }
  }, [language, commands, onHeard, toast, fail])

  const cancel = useCallback(() => {
    rec.current?.cancel()
    rec.current = null
    setLevel(0)
    setPhase({ kind: 'idle' })
  }, [])

  const startListening = useCallback(async () => {
    try {
      // The model warms up while the person speaks.
      void loadVoice().catch(() => undefined)
      const r = await listen({
        onLevel: (l) => setLevel((p) => p * 0.55 + l * 0.45),
        onQuiet: () => void finishRef.current(),
        onTooLong: () => void finishRef.current(),
      })
      rec.current = r
      setPhase({ kind: 'listening', since: Date.now() })
    } catch (e) {
      fail(e)
    }
  }, [fail])

  const finishRef = useRef(finish)
  finishRef.current = finish

  /** The first use (or the first with a better model): download the model, then listen. */
  const download = useCallback(async (tier: VoiceTier) => {
    setPhase({ kind: 'downloading', loaded: 0, total: VOICE_MODELS[tier].mb * 1e6 })
    try {
      await getModel(tier, (loaded, total) => setPhase({ kind: 'downloading', loaded, total }))
      setPhase({ kind: 'idle' })
      await startListening()
    } catch (e) {
      fail(e)
    }
  }, [startListening, fail])

  /** Keeps the small model that is already here instead of downloading the large one. */
  const keepSmall = useCallback(() => {
    chooseModel('small')
    setPhase({ kind: 'idle' })
    void startListening()
  }, [startListening])

  const press = useCallback(async () => {
    const p = phaseRef.current
    if (p.kind === 'listening') return void finish()
    if (p.kind === 'asking') return setPhase({ kind: 'idle' })
    if (p.kind !== 'idle' || disabled) return
    // Asked before any download: the first time, and once more when this computer can run a better model.
    const ask = await modelToAsk()
    if (!ask) void startListening()
    else setPhase({ kind: 'asking', ...ask })
  }, [finish, startListening, disabled])

  // Alt+V from anywhere; Esc cancels listening (before anything else hears it, so it does not also stop the agent).
  pressRef.current = press
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const s = useStore.getState()
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyV') {
        if (s.modal || s.viewer || voiceKey.pointing) return
        e.preventDefault()
        void pressRef.current()
      } else if (e.key === 'Escape' && (phaseRef.current.kind === 'listening' || phaseRef.current.kind === 'asking')) {
        e.preventDefault()
        e.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [cancel])

  // The clock while listening.
  useEffect(() => {
    if (phase.kind !== 'listening') return
    const t = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(t)
  }, [phase.kind])

  // Leaving the chat (or closing the box) lets go of the microphone.
  useEffect(() => () => rec.current?.cancel(), [])

  const card = (phase.kind === 'asking' || phase.kind === 'downloading') && <VoiceCard is={phase} label="Speak to the message box" onDownload={(tier) => void download(tier)} onKeepSmall={keepSmall} onLater={() => setPhase({ kind: 'idle' })} />

  if (phase.kind === 'listening' || phase.kind === 'writing') {
    const secs = phase.kind === 'listening' ? Math.floor((Date.now() - phase.since) / 1000) : 0
    return (
      <span className="relative mr-1 flex shrink-0 animate-pop items-center gap-0.5">
        <Tip label={phase.kind === 'listening' ? 'Listening. Click or press Alt+V when you are done' : 'Turning speech into text on this computer'} kbd={phase.kind === 'listening' ? 'Esc cancels' : undefined} side="top">
          <button
            type="button"
            onClick={() => void finish()}
            aria-label={phase.kind === 'listening' ? 'Listening. Click when you are done' : 'Writing it down'}
            aria-live="polite"
            className="flex h-7 items-center gap-2 rounded-full bg-[color-mix(in_oklab,var(--bad)_10%,transparent)] pr-2.5 pl-2 text-[12px] font-medium text-ink shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_28%,transparent)]"
          >
            {phase.kind === 'listening' ? (
              <>
                <Light />
                <Level level={level} />
                <span className="tabular w-7 text-left text-ink-2">
                  {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
                </span>
              </>
            ) : (
              <>
                <Spinner className="size-3" />
                <span className="text-ink-2">Writing it down</span>
              </>
            )}
          </button>
        </Tip>
        {phase.kind === 'listening' && (
          <IconButton label="Cancel" kbd="Esc" side="top" onClick={cancel} className="size-6">
            <X className="size-3.5" />
          </IconButton>
        )}
      </span>
    )
  }

  return (
    <span className="relative flex shrink-0">
      {card}
      {!quiet && <IconButton
        label={phase.kind === 'downloading' ? 'Getting the speech model' : 'Speak instead of typing. Audio stays on this computer'}
        kbd="Alt+V"
        side="top"
        disabled={disabled || phase.kind === 'downloading'}
        aria-pressed={phase.kind === 'asking'}
        onClick={() => void press()}
        className={cn(phase.kind === 'asking' && 'bg-hover text-ink')}
      >
        <Mic className="size-[15px]" strokeWidth={1.75} />
      </IconButton>}
    </span>
  )
}
