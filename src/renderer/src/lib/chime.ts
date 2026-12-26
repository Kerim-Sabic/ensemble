// The two soft sounds (src/shared/details.ts), made here: nothing is downloaded or shipped as a file.
import { CHIMES, type Chime } from '@shared/details'
import { api } from './util'

let last = 0

export function chime(kind: Chime): void {
  // Several notices at once make one sound, not a chord.
  if (Date.now() - last < 1500) return
  last = Date.now()
  const audio = new AudioContext()
  const start = audio.currentTime + 0.02
  for (const [pitch, after] of CHIMES[kind]) {
    const tone = audio.createOscillator()
    const volume = audio.createGain()
    tone.frequency.value = pitch
    volume.gain.setValueAtTime(0.0001, start + after)
    volume.gain.exponentialRampToValueAtTime(0.08, start + after + 0.02)
    volume.gain.exponentialRampToValueAtTime(0.0001, start + after + 0.45)
    tone.connect(volume).connect(audio.destination)
    tone.start(start + after)
    tone.stop(start + after + 0.5)
  }
  setTimeout(() => void audio.close(), 1200)
}

/** Plays what the app asks for when it puts a notice on the screen. */
export const installChimes = (): (() => void) => api.onChime(chime)
