import { type Remix, scores } from './remix'

export const remixes = Object.keys(scores) as Remix[]
const tracksKey = 'ensemble.launch.mp3'
const cursorKey = 'ensemble.launch.next'
const prefix = 'data:audio/mpeg;base64,'
const limit = 512*1024
export type Track = { cut: Remix; data?: string }
export type Playlist = { tracks: Track[]; choice: number }
/** The four scenes with the sound that ships with them. A choice of -1 takes turns. */
export const bundled = (choice = -1): Playlist => ({ tracks: remixes.map(cut => ({cut})), choice })
// Up to 7.0.0 there was a fifth scene, Original, with a score of its own. Both are gone and must not come back from an
// older profile: a saved pick of it returns to the rotation, and a person's own MP3 saved with it keeps playing on a scene that is left.
const retired = 'Original'
const own = (data: unknown): data is string => typeof data === 'string' && data.startsWith(prefix) && data.length > prefix.length &&
  data.length <= prefix.length+Math.ceil(limit/3)*4

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readTracks(store?: Store): Playlist {
  try {
    const raw = (store ?? localStorage).getItem(tracksKey)
    if (!raw) return bundled()
    // Preserve the single file a person saved in 6.5.0. Its scene was the retired one.
    if (own(raw)) return { tracks: [{cut:remixes[0],data:raw}], choice:0 }
    const {tracks, choice} = JSON.parse(raw)
    if (!Number.isInteger(choice) || choice < -1) return bundled()
    // A pick past the four scenes is the retired fifth one: it falls through to the rotation.
    if (!tracks && choice < remixes.length) return bundled(choice)
    if (Array.isArray(tracks) && tracks.length >= 1 && tracks.length <= remixes.length && choice < tracks.length) {
      const list: Track[] = tracks.map((t,i) => ({cut: t?.cut === retired ? remixes[i] : t?.cut, data: t?.data}))
      if (list.every(t => remixes.includes(t.cut) && own(t.data))) return {tracks:list, choice}
    }
  } catch { /* The player also works with disabled storage. */ }
  return bundled()
}

export function saveTracks(list: Playlist, store: Store = localStorage) {
  // Commit only after every file decoded. A failed import leaves the previous set playable.
  const {tracks,choice}=list
  store.setItem(tracksKey, JSON.stringify(tracks[0].data ? list : {choice}))
  try { store.removeItem(cursorKey) } catch { /* optional */ }
}

// Called once on an accepted send that will actually play, never on mode selection.
export function nextTrack(store?: Store): Track {
  const {tracks,choice} = readTracks(store)
  if (choice >= 0) return tracks[choice]
  const count = tracks.length
  let i=0
  try {
    const memory=store ?? localStorage
    const saved=Number(memory.getItem(cursorKey))
    if (Number.isInteger(saved) && saved>=0 && saved<count) i=saved
    memory.setItem(cursorKey,String((i+1)%count))
  } catch { /* Rotation is optional when storage is unavailable. */ }
  return tracks[i]
}

export async function importTracks(files: File[], fallback: Remix): Promise<Playlist> {
  if (files.length > remixes.length) throw Error('Choose up to four tracks.')
  if (!files.length || files.some(f => !/\.mp3$/i.test(f.name) || !f.size || f.size>limit))
    throw Error('Each MP3 must be 512 KB or smaller.')
  const context=new OfflineAudioContext(1,1,44100)
  const tracks: Track[] = []
  for (const [i,file] of files.entries()) {
    const bytes=await file.arrayBuffer()
    const audio=await context.decodeAudioData(bytes.slice(0)).catch(() => null)
    if (!audio) throw Error('One of these MP3s could not be played.')
    if (audio.duration>12.1) throw Error('Each track must be 12 seconds or shorter.')
    const data = await new Promise<string>((resolve,reject) => {
      const reader=new FileReader()
      reader.onerror=()=>reject(Error('Could not read this file.'))
      reader.onload=()=>resolve(String(reader.result))
      reader.readAsDataURL(new Blob([bytes],{type:'audio/mpeg'}))
    })
    // Names are only read here, never persisted. Other sets follow selection order.
    const cut=remixes.find(n => new RegExp('^(?:0?[1-4][- _])?'+n+'\\.mp3$','i').test(file.name))
    tracks.push({cut:cut ?? (files.length===1 ? fallback : remixes[i]), data})
  }
  return {tracks,choice:tracks.length===1 ? 0 : -1}
}
