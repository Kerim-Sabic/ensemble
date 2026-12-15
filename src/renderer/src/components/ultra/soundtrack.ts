import { type Remix, scores } from './remix'

/**
 * The four Go crazy cuts, each with the sound its finished video was approved with. They ship with the app and are
 * not a setting: nobody picks one or swaps in another sound, and every send that plays takes the next one, so it is
 * always a different cut (Kerim, 15 Dec 2026).
 */
export const remixes = Object.keys(scores) as Remix[]
export type Track = { cut: Remix }
const cursorKey = 'ensemble.launch.next'
// Up to 7.0.0 a person could pin one scene or load MP3s of their own, saved under this key. Both are gone; whatever an
// older version saved there is removed on the next send and never read.
const retiredKey = 'ensemble.launch.mp3'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

// Called once on an accepted send that will actually play, never on mode selection.
export function nextTrack(store?: Store): Track {
  let i = 0
  try {
    const memory = store ?? localStorage
    memory.removeItem(retiredKey)
    const saved = Number(memory.getItem(cursorKey))
    if (Number.isInteger(saved) && saved >= 0 && saved < remixes.length) i = saved
    memory.setItem(cursorKey, String((i + 1) % remixes.length))
  } catch { /* Rotation is optional when storage is unavailable. */ }
  return { cut: remixes[i] }
}
