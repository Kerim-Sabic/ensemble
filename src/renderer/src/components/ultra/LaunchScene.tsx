import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { drawLaunch, FPS, FRAMES } from './launch'

import { drawRemix } from './remix'
import { type Playlist, type Track, cuts, readTracks, saveTracks, nextTrack, originals, importTracks } from './soundtrack'

const music = {
  Original: new URL('../../go-crazy.mp3',import.meta.url).href,
  Ignition: new URL('./ignition.mp3',import.meta.url).href,
  Eclipse: new URL('./eclipse.mp3',import.meta.url).href,
  Relay: new URL('./relay.mp3',import.meta.url).href,
  Gravity: new URL('./gravity.mp3',import.meta.url).href,
}

export function LaunchTrack() {
  const [list,setList] = useState(readTracks)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])
  const {tracks, choice}=list
  const local=!!tracks[0].data
  const single=tracks.length===1
  const save = (next: Playlist) => {
    try {
      saveTracks(next)
      setList(next)
      setError('')
    } catch { setError('No room to save this selection.') }
  }
  const choose = async (files: File[]) => {
    if (!files.length) return
    const id=++request.current
    setBusy(true)
    setError('')
    try {
      const next=await importTracks(files,tracks[choice]?.cut ?? 'Original')
      if (id===request.current) save(next)
    } catch (err) {
      if (id===request.current) setError(err instanceof Error ? err.message : 'Could not read this file.')
    } finally { if (id===request.current) setBusy(false) }
  }
  return <div className="w-44 text-right text-[12px]">
    <select className="no-drag h-8 w-full cursor-pointer rounded-lg bg-surface-2 px-2 text-ink"
      aria-label="Go crazy scene" disabled={busy}
      value={single ? cuts.indexOf(tracks[0].cut) : choice}
      onChange={e=>{
        const index=Number(e.currentTarget.value)
        save(single ? {tracks:[{...tracks[0],cut:cuts[index]}],choice:0} : {tracks,choice:index})
      }}>
      {!single && <option value={-1}>Rotate {local ? tracks.length : cuts.length-1} scenes</option>}
      {single ? cuts.map((cut,i)=><option key={cut} value={i}>{cut}</option>)
        : tracks.map(({cut},i)=><option key={i} value={i}>{local ? (i+1)+' · ' : ''}{cut}</option>)}
    </select>
    <input ref={picker} type="file" accept=".mp3,audio/mpeg" hidden multiple onChange={e => {
      void choose(Array.from(e.target.files ?? []))
      e.target.value = ''
    }} />
    <div className="mt-1.5 flex justify-end gap-3 whitespace-nowrap text-link">
      <button type="button" className="hover:underline" disabled={busy} onClick={()=>picker.current?.click()}>
        {busy ? 'Reading…' : local ? 'Change' : 'Choose MP3s'}
      </button>
      {local && <button type="button" className="hover:underline" disabled={busy} onClick={()=>save(originals(cuts.indexOf('Original')))}>Use original</button>}
    </div>
    {error && <div role="alert" className="mt-1 text-ink-2">{error}</div>}
  </div>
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
    const {cut,data}=playing.song
    const custom = muted ? null : data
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
    const audio = muted || track ? null : new Audio(music[cut])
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
        if(cut==='Original') drawLaunch(c,f)
        else drawRemix(c,f,cut)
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
      if (track) {
        void track.close().catch(() => {})
        track = undefined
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
