import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import { FRAMES } from '../../src/renderer/src/components/ultra/launch'
import { scores } from '../../src/renderer/src/components/ultra/remix'
import { nextTrack, readTracks, bundled, saveTracks, remixes } from '../../src/renderer/src/components/ultra/soundtrack'

export default async function launch651(c: Ctx) {
  const values = new Map<string,string>()
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key,value) },
    removeItem: (key: string) => { values.delete(key) },
  }
  const launches = (n: number) => Array.from({length:n}, () => nextTrack(store).cut)
  c.same('the scenes are the four cuts and nothing else', remixes, ['Ignition','Eclipse','Relay','Gravity'])
  c.same('four launches take turns on a new profile', launches(5), [...remixes,'Ignition'])
  readTracks(store)
  c.same('opening settings does not advance the rotation', launches(1), ['Eclipse'])
  saveTracks(bundled(3),store)
  c.same('a pinned scene repeats', launches(2), ['Gravity','Gravity'])
  const data='data:audio/mpeg;base64,YWJj'

  // Profiles written by 6.5.0 to 7.0.0, which had a fifth scene, Original, with a score of its own. Neither may come back.
  const saved = (value: string) => { values.set('ensemble.launch.mp3',value); values.delete('ensemble.launch.next') }
  saved('{"choice":4}')
  c.same('a saved pick of the retired Original is read as the rotation', readTracks(store), bundled())
  c.same('and takes turns over the four scenes', launches(5), [...remixes,'Ignition'])
  saved(data)
  c.same('a single MP3 saved by 6.5.0 keeps its sound and plays on the first scene', nextTrack(store), {cut:'Ignition',data})
  saved(JSON.stringify({choice:0,tracks:[{cut:'Original',data}]}))
  c.same('an own MP3 saved on the retired scene keeps its sound and plays on the first scene', readTracks(store), {tracks:[{cut:'Ignition',data}],choice:0})
  saved(JSON.stringify({choice:-1,tracks:[{cut:'Relay',data},{cut:'Original',data}]}))
  c.same('in a set, the retired scene gives way to the scene of its place', readTracks(store), {tracks:[{cut:'Relay',data},{cut:'Eclipse',data}],choice:-1})
  const older = ['{"choice":4}', '{"choice":5}', '{"choice":-1}', '{"choice":2}', data, JSON.stringify({choice:0,tracks:[{cut:'Original',data}]}),
    JSON.stringify({choice:-1,tracks:[{cut:'Original',data},{cut:'Original',data}]}), JSON.stringify({choice:1,tracks:[{cut:'Gravity',data},{cut:'Original',data}]})]
  const played = older.flatMap(value => { saved(value); return launches(6) })
  c.check('nothing an older version saved plays anything but the four scenes', played.length===older.length*6 && played.every(cut=>remixes.includes(cut)), played.join())

  saveTracks({choice:-1,tracks:[{cut:'Relay',data},{cut:'Ignition',data}]},store)
  c.same('rotation follows the imported set and wraps',launches(3),['Relay','Ignition','Relay'])
  saveTracks(bundled(),store)
  c.check('returning to the built-in sound removes saved audio',!Array.from(values.values()).some(v=>v.includes(data)))
  c.same('and the four scenes take turns again',launches(5),[...remixes,'Ignition'])
  for (const value of ['{','{"choice":99}','{"choice":0,"tracks":[]}', '{"choice":0,"tracks":[{"cut":"Relay","data":"https://example.org"}]}',
    '{"choice":0,"tracks":[{"cut":"Original","data":"https://example.org"}]}', '{"choice":0,"tracks":[null]}']) {
    values.set('ensemble.launch.mp3',value)
    c.same('invalid playlist falls back to local artwork '+value,readTracks(store),bundled())
  }
  c.same('storage failure still plays a scene', nextTrack({...store,getItem:()=>{throw Error('Unavailable')}}),{cut:'Ignition'})

  // The app itself: one sound per scene, and the retired score is not in it.
  const source = path.join(process.cwd(),'src')
  const ultra = path.join(source,'renderer','src','components','ultra')
  const player = fs.readFileSync(path.join(ultra,'LaunchScene.tsx'),'utf8')
  c.same('the player knows one sound per scene and no other', [...player.matchAll(/new URL\('([^']+[.]mp3)'/g)].map(m=>m[1]), remixes.map(n=>'./'+n.toLowerCase()+'.mp3'))
  c.check('the player does not name the retired scene or its score', !/go-crazy[.]mp3|['"]Original['"]|drawLaunch/.test(player))
  const sounds = (fs.readdirSync(source,{recursive:true}) as string[]).filter(f=>/[.]mp3$/i.test(f)).map(f=>f.split(path.sep).join('/')).sort()
  c.same('the app holds those four sounds and no other', sounds, remixes.map(n=>'renderer/src/components/ultra/'+n.toLowerCase()+'.mp3').sort())
  c.check('each of the four sounds is a real track', remixes.every(n=>fs.statSync(path.join(ultra,n.toLowerCase()+'.mp3')).size>100_000))
  // The four sounds are the approved cuts, the ones the finished videos of the scenes carry. A rebuilt stand-in must not replace one unnoticed.
  const approved = {
    Ignition: '9597a24f796db6a88cbb29f6a1969f54bd2ba804b19ac2a2176238680427c048',
    Eclipse: '34a447a3156db967b71a182aedd9d146add62170fb8afc1936bde1334c271392',
    Relay: 'a397537f39b6958a5c03939da219febb9e8fd244d1bb78bc07344ed27ac91f25',
    Gravity: 'caf413c531cc4805c761944ea29a8e5c314f3b673010141e92d7fce428d4e779',
  }
  c.same('each scene plays its approved cut', Object.fromEntries(remixes.map(n=>[n,createHash('sha256').update(fs.readFileSync(path.join(ultra,n.toLowerCase()+'.mp3'))).digest('hex')])), approved)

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
