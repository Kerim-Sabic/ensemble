import { seconds, validRange, type Playback, type Range } from './inspection'

export type SelectionResult = { playback?: Playback; message: string }

/** A bounded pass on the original player. No copy, stream capture, volume change or network service. */
export function playSelection(video: HTMLVideoElement, sha256: string, span: Range, by: string, done: (result: SelectionResult) => void): () => void {
  const [from, to] = span
  const doc = video.ownerDocument
  const win = doc.defaultView
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let frame = 0
  let started = false
  let running = false
  let dropped = 0
  let normal = true
  const audible = () => !video.muted && video.volume > 0 && video.playbackRate === 1
  const stop = () => {
    if (listeners.signal.aborted) return
    listeners.abort()
    win?.cancelAnimationFrame(frame)
    video.pause()
  }
  const finish = (message: string, playback?: Playback) => {
    if (listeners.signal.aborted) return
    stop()
    done({ message, playback })
  }
  const interrupt = () => finish('Playback interrupted. Replay the selection to check sync.')
  const check = () => {
    if (!running || listeners.signal.aborted) return
    if (doc.hidden || video.seeking || video.currentTime < from - 0.000001) return interrupt()
    normal &&= audible()
    if (seconds(video.currentTime) >= seconds(to)) {
      if (!normal) return finish('Selection ended. For a paired check, play at 1× with sound on.')
      const losses = video.getVideoPlaybackQuality().droppedVideoFrames - dropped
      if (losses !== 0) return finish('Frames dropped. Replay this range before recording sync.')
      if (!by.trim()) return finish('Selection ended. Enter your name and replay to record sync.')
      finish('Played at 1× with sound enabled. Record what you saw and heard.', {
        sha256, by: by.trim(), at: Date.now(), span, stoppedAt: seconds(video.currentTime), rate: 1, muted: false, dropped: 0,
      })
    } else if (video.paused || video.ended) interrupt()
  }
  const tick = () => {
    check()
    if (!listeners.signal.aborted && win) frame = win.requestAnimationFrame(tick)
  }
  function begin() {
    if (started || listeners.signal.aborted || video.seeking) return
    if (!win || doc.hidden || Math.abs(video.currentTime - from) > 0.000001) return interrupt()
    started = true
    normal = audible()
    dropped = video.getVideoPlaybackQuality().droppedVideoFrames
    video.addEventListener('seeking', interrupt, options)
    video.addEventListener('waiting', () => { if (running) interrupt() }, options)
    video.addEventListener('ratechange', () => { normal = false }, options)
    video.addEventListener('volumechange', () => { normal &&= audible() }, options)
    video.addEventListener('playing', () => { running = true }, options)
    video.addEventListener('pause', () => { if (video.paused) running ? check() : interrupt() }, options)
    video.addEventListener('ended', check, options)
    video.addEventListener('timeupdate', check, options)
    void video.play().catch(() => finish('Could not play this selection. Reload the cut and try again.'))
    frame = win.requestAnimationFrame(tick)
  }
  if (!validRange(span, video.duration)) {
    finish('Choose a start before the end of this cut.')
    return stop
  }
  video.pause()
  doc.addEventListener('visibilitychange', interrupt, options)
  video.addEventListener('error', interrupt, options)
  video.addEventListener('emptied', interrupt, options)
  const seek = () => {
    video.addEventListener('seeked', begin, options)
    video.currentTime = from
    if (!video.seeking) begin()
  }
  // A pending scrub can otherwise settle on a previous target during this pass.
  if (video.seeking) video.addEventListener('seeked', seek, { ...options, once: true })
  else seek()
  return stop
}
