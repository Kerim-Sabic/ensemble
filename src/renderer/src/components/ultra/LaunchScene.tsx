import { useLayoutEffect, useRef, useState } from 'react'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { FPS, FRAMES } from './launch'

import { type Remix, drawRemix } from './remix'
import { type Track, nextTrack } from './soundtrack'

// One sound per scene and no other: there is no sound here that a scene does not own.
const music: Record<Remix,string> = {
  Ignition: new URL('./ignition.mp3',import.meta.url).href,
  Eclipse: new URL('./eclipse.mp3',import.meta.url).href,
  Relay: new URL('./relay.mp3',import.meta.url).href,
  Gravity: new URL('./gravity.mp3',import.meta.url).href,
}

/** The hub has already sent the request. Nothing about rendering gates the run. */
export function LaunchScene() {
  const [playing, play] = useState<{id: string; song: Track} | null>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const start = (event: Event) => {
      const id = (event as CustomEvent<string>).detail
      const state = useStore.getState()
      if ((state.settings.launchAnimation ?? !motion.matches) && !document.hidden && state.chatId === id && !state.modal &&
          !Object.values(state.agents).some(a=>a.chatId===id && a.phase==='waiting'))
        play({id,song:nextTrack()})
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
      if (e.key !== 'Escape' || e.repeat) return
      e.preventDefault()
      e.stopImmediatePropagation()
      skip()
    }
    const blocked = () => {
      const s = useStore.getState()
      return s.chatId !== playing.id || s.modal || Object.values(s.agents).some(a => a.chatId === playing.id && a.phase === 'waiting')
    }
    if (blocked()) { skip(); return }
    const unsub = useStore.subscribe(() => { if (blocked()) skip() })
    const resize = () => {
      const ratio = Math.min(devicePixelRatio, 1920 / Math.max(1, el.clientWidth), 1080 / Math.max(1, el.clientHeight))
      el.width = Math.round(el.clientWidth * ratio)
      el.height = Math.round(el.clientHeight * ratio)
    }
    resize()
    void api.presentLaunch(true).catch(() => {}) // The viewport overlay also works without native fullscreen.
    const start = performance.now()
    const muted = useStore.getState().settings.launchSound === false
    const {cut}=playing.song
    const audio = muted ? null : new Audio(music[cut])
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
        drawRemix(c,f,cut)
        el.parentElement!.style.opacity = String(Math.min(1, (FRAMES-f)/18))
        last = f
      }
      handle = requestAnimationFrame(paint)
    }
    paint(start)
    const repaint = () => { resize(); last = -1 }
    window.addEventListener('resize', repaint)
    el.addEventListener('contextlost', skip)
    window.addEventListener('keydown', key, true)
    return () => {
      if (audio) {
        audio.onplaying = null
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
      }
      cancelAnimationFrame(handle)
      unsub()
      void api.presentLaunch(false).catch(() => {})
      el.removeEventListener('contextlost', skip)
      window.removeEventListener('resize', repaint)
      window.removeEventListener('keydown', key, true)
    }
  }, [playing])
  if (!playing) return null
  return (
    <button type="button" data-go-launch data-launch-cut={playing.song.cut} aria-label="Skip Go crazy animation" onClick={() => play(null)}
      className="no-drag fixed inset-0 z-[9999] block size-full cursor-pointer overflow-hidden bg-[#090e30] text-white">
      <canvas className="block size-full" ref={canvas} aria-hidden />
      <span className="absolute right-4 bottom-4 flex items-center gap-2 rounded-full border border-white/25 bg-[#090e30]/85 px-3 py-1.5 text-xs font-medium">
        Skip <kbd className="text-white/75">Esc</kbd>
      </span>
    </button>
  )
}
