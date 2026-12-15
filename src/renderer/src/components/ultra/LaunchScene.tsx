import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '@/store'
import { drawLaunch, FPS, FRAMES } from './launch'

const SOUND = 'ensemble.launch.mp3'
function customSound() {
  try {
    const stored = localStorage.getItem(SOUND)
    if (stored?.startsWith('data:audio/mpeg;base64,')) return stored
  } catch { /* Storage disabled. Use the bundled track. */ }
  return null
}

export function LaunchTrack() {
  const [custom, setCustom] = useState(() => !!customSound())
  const [error, setError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const choose = async (file?: File) => {
    if (!file) return
    setError('')
    if (!/\.mp3$/i.test(file.name) || file.size > 512*1024) {
      setError('Choose an MP3 up to 512 KB.')
      return
    }
    const context = new OfflineAudioContext(1,1,44100)
    try {
      const buffer = await context.decodeAudioData(await file.arrayBuffer())
      if (buffer.duration > FRAMES/FPS + .1) {
        setError('Choose a clip up to 12 seconds.')
        return
      }
      const reader = new FileReader()
      reader.onerror = () => setError('Could not read this file.')
      reader.onload = () => {
        try {
          localStorage.setItem(SOUND, String(reader.result))
          setCustom(true)
        } catch { setError('No room to save this sound.') }
      }
      reader.readAsDataURL(new Blob([file], {type:'audio/mpeg'}))
    } catch { setError('This MP3 could not be played.') }
  }
  return <div className="text-right text-[12px]">
    <input ref={picker} type="file" accept=".mp3,audio/mpeg" hidden onChange={e => {
      void choose(e.target.files?.[0])
      e.target.value = ''
    }} />
    <button type="button" className="text-ink-2 hover:underline" onClick={() => picker.current?.click()}>{custom?'Change MP3':'Choose MP3'}</button>
    {custom && <button type="button" className="ml-3 text-ink-2 hover:underline" onClick={() => {
      localStorage.removeItem(SOUND); setCustom(false); setError('')
    }}>Use original</button>}
    {error && <div role="alert" className="mt-1 text-ink-2">{error}</div>}
  </div>
}

/** The hub has already sent the request. Nothing about rendering gates the run. */
export function LaunchScene() {
  const [playing, play] = useState<string | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const start = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      const state = useStore.getState()
      if (!motion.matches && !document.hidden && state.chatId === id && !state.modal && state.settings.launchAnimation !== false)
        play(id)
    }
    const stop = () => play(null)
    window.addEventListener('ensemble-launch', start)
    motion.addEventListener('change', stop)
    document.addEventListener('visibilitychange', stop)
    return () => {
      window.removeEventListener('ensemble-launch', start)
      motion.removeEventListener('change', stop)
      document.removeEventListener('visibilitychange', stop)
    }
  }, [])

  useLayoutEffect(() => {
    const el = canvas.current
    if (!playing || !el) return
    const c = el.getContext('2d', { alpha: false })
    if (!c) { play(null); return }
    const skip = () => play(null)
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      skip()
    }
    const blocked = () => {
      const s = useStore.getState()
      return s.chatId !== playing || s.modal || Object.values(s.agents).some(a => a.chatId === playing && a.phase === 'waiting')
    }
    if (blocked()) { skip(); return }
    const unsub = useStore.subscribe(() => { if (blocked()) skip() })
    const resize = () => {
      const ratio = Math.min(devicePixelRatio, 1920 / Math.max(1, el.clientWidth), 1080 / Math.max(1, el.clientHeight))
      el.width = Math.round(el.clientWidth * ratio)
      el.height = Math.round(el.clientHeight * ratio)
    }
    resize()
    const start = performance.now()
    const muted = useStore.getState().settings.launchSound === false
    const custom = muted ? null : customSound()
    let track: AudioContext | undefined
    if (custom) {
      try {
        const bytes = Uint8Array.from(atob(custom.split(',')[1]), ch => ch.charCodeAt(0))
        const ctx = new AudioContext()
        track = ctx
        void Promise.all([ctx.decodeAudioData(bytes.buffer), ctx.resume()]).then(([buffer]) => {
          const offset = (performance.now() - start) / 1000
          if (track !== ctx || offset >= buffer.duration) return
          const source = ctx.createBufferSource()
          source.buffer = buffer
          const level = ctx.createGain()
          level.gain.value = .72
          source.connect(level).connect(ctx.destination)
          source.start(0, offset)
        }).catch(() => {})
      } catch { /* Fall back to the bundled score if the local copy was damaged. */ }
    }
    const audio = muted || track ? null : new Audio(new URL('../../go-crazy.mp3', import.meta.url).href)
    if (audio) {
      audio.volume = .72
      // Keep a slow audio device from delaying the visual or playing a late sting.
      audio.onplaying = () => {
        const seconds = (performance.now() - start) / 1000
        if (seconds > .12 && seconds < FRAMES / FPS) audio.currentTime = seconds
        audio.onplaying = null
      }
      void audio.play().catch(() => {})
    }
    let last = -1, handle = 0
    const paint = (now: number) => {
      const f = Math.max(0, Math.floor((now - start) * FPS / 1000))
      if (f >= FRAMES) { skip(); return }
      if (f !== last) {
        drawLaunch(c, f)
        el.parentElement!.style.opacity = String(Math.min(1, (FRAMES-f)/18, (f+1)/6))
        last = f
      }
      handle = requestAnimationFrame(paint)
    }
    paint(start)
    window.addEventListener('resize', resize)
    window.addEventListener('keydown', key, true)
    return () => {
      if (audio) {
        audio.onplaying = null
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      if (track) {
        void track.close().catch(() => {})
        track = undefined
      }
      cancelAnimationFrame(handle)
      unsub()
      window.removeEventListener('resize', resize)
      window.removeEventListener('keydown', key, true)
    }
  }, [playing])
  if (!playing) return null
  return (
    <button type="button" data-go-launch aria-label="Skip Go crazy animation" onClick={() => play(null)}
      className="no-drag absolute inset-0 z-30 block size-full cursor-pointer overflow-hidden bg-[#090e30] text-white">
      <canvas className="block size-full" ref={canvas} aria-hidden />
      <span className="absolute right-4 bottom-4 flex items-center gap-2 rounded-full border border-white/25 bg-[#090e30]/85 px-3 py-1.5 text-xs font-medium">
        Skip <kbd className="text-white/75">Esc</kbd>
      </span>
    </button>
  )
}
