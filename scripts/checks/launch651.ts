import type { Ctx } from './ctx'
import { FRAMES } from '../../src/renderer/src/components/ultra/launch'
import { scores } from '../../src/renderer/src/components/ultra/remix'
import { nextTrack, readTracks, originals, saveTracks, remixes } from '../../src/renderer/src/components/ultra/soundtrack'

export default async function launch651(c: Ctx) {
  const values = new Map<string,string>()
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key,value) },
    removeItem: (key: string) => { values.delete(key) },
  }
  const launches = (n: number) => Array.from({length:n}, () => nextTrack(store).cut)
  c.same('four launches take turns on a new profile', launches(5), [...remixes,'Ignition'])
  readTracks(store)
  c.same('opening settings does not advance the rotation', launches(1), ['Eclipse'])
  saveTracks(originals(3),store)
  c.same('a pinned scene repeats', launches(2), ['Gravity','Gravity'])
  const data='data:audio/mpeg;base64,YWJj'
  values.set('ensemble.launch.mp3',data)
  c.same('single MP3s saved by the previous version retain their scene', nextTrack(store), {cut:'Original',data})
  saveTracks({choice:-1,tracks:[{cut:'Relay',data},{cut:'Ignition',data}]},store)
  c.same('rotation follows the imported set and wraps',launches(3),['Relay','Ignition','Relay'])
  saveTracks(originals(4),store)
  c.check('restoring the original removes saved audio',!Array.from(values.values()).some(v=>v.includes(data)))
  c.same('the original is still available',launches(1),['Original'])
  for (const value of ['{','{"choice":99}','{"choice":0,"tracks":[]}', '{"choice":0,"tracks":[{"cut":"Relay","data":"https://example.org"}]}']) {
    values.set('ensemble.launch.mp3',value)
    c.same('invalid playlist falls back to local artwork '+value,readTracks(store),originals())
  }
  c.same('storage failure still plays a scene', nextTrack({...store,getItem:()=>{throw Error('Unavailable')}}),{cut:'Ignition'})
  for(const name of remixes) {
    const {beats,edit}=scores[name]
    c.check(name+' begins on the first frame with ordered shots and no gaps', edit[0][0]===0 &&
      edit.every(([f],i)=>f>=0 && f<FRAMES && (!i || f>edit[i-1][0] && beats.includes(f))))
    c.check(name+' has distinct accents in range',beats.every((b,i)=>b>=0 && b<FRAMES && (!i || b>beats[i-1])))
    c.check(name+' gives every panel a cue',edit.every(([f,shot],i)=>shot!=='panels' ||
      beats.filter(b=>b>=f && b<(edit[i+1]?.[0] ?? FRAMES)).length>=3))
    const title=edit.findIndex(s=>s[1]==='flight')
    c.check(name+' holds the title at least 1.5 seconds', title>=0 && (edit[title+1]?.[0] ?? FRAMES)-edit[title][0]>=90)
  }
}
