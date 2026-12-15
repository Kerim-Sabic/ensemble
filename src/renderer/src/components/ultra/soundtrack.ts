import { type Remix, scores } from './remix'

export const remixes = Object.keys(scores) as Remix[]
export type Cut = Remix | 'Original'
export const cuts: Cut[] = [...remixes, 'Original']
const tracksKey = 'ensemble.launch.mp3'
const cursorKey = 'ensemble.launch.next'
const prefix = 'data:audio/mpeg;base64,'
const limit = 512*1024
export type Track = { cut: Cut; data?: string }
export type Playlist = { tracks: Track[]; choice: number }
export const originals = (choice = -1): Playlist => ({ tracks: cuts.map(cut => ({cut})), choice })

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readTracks(store?: Store): Playlist {
  try {
    const raw = (store ?? localStorage).getItem(tracksKey)
    if (!raw) return originals()
    // Preserve single-file soundtracks from 6.5.0 and the artwork they were synced to.
    if (raw.startsWith(prefix) && raw.length>prefix.length && raw.length<=prefix.length+Math.ceil(limit/3)*4) return { tracks: [{cut:'Original',data:raw}], choice:0 }
    const {tracks, choice} = JSON.parse(raw)
    if (!Number.isInteger(choice) || choice < -1) return originals()
    if (!tracks && choice < cuts.length) return originals(choice)
    if (Array.isArray(tracks) && tracks.length >= 1 && tracks.length <= remixes.length && choice < tracks.length &&
        tracks.every(t => cuts.includes(t.cut) && typeof t.data === 'string' && t.data.length > prefix.length && t.data.startsWith(prefix) &&
          t.data.length <= prefix.length+Math.ceil(limit/3)*4)) return {tracks, choice}
  } catch { /* The player also works with disabled storage. */ }
  return originals()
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
  const count = tracks[0].data ? tracks.length : remixes.length
  let i=0
  try {
    const memory=store ?? localStorage
    const saved=Number(memory.getItem(cursorKey))
    if (Number.isInteger(saved) && saved>=0 && saved<count) i=saved
    memory.setItem(cursorKey,String((i+1)%count))
  } catch { /* Rotation is optional when storage is unavailable. */ }
  return tracks[i]
}

export async function importTracks(files: File[], fallback: Cut): Promise<Playlist> {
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
