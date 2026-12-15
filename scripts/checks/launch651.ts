import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'
import { FRAMES } from '../../src/renderer/src/components/ultra/launch'
import { scores } from '../../src/renderer/src/components/ultra/remix'
import { nextTrack, remixes } from '../../src/renderer/src/components/ultra/soundtrack'

export default async function launch651(c: Ctx) {
  const values = new Map<string,string>()
  const store = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key,value) },
    removeItem: (key: string) => { values.delete(key) },
  }
  const launches = (n: number) => Array.from({length:n}, () => nextTrack(store).cut)
  // Kerim, 15 Dec 2026: the four cuts ship with the app, nobody picks one or swaps the sound, and every send plays the next.
  c.same('the scenes are the four cuts and nothing else', remixes, ['Ignition','Eclipse','Relay','Gravity'])
  c.same('four launches take turns on a new profile, and wrap', launches(9), [...remixes,...remixes,'Ignition'])
  const run = launches(40)
  c.check('two sends in a row never play the same cut', run.every((cut,i) => !i || cut !== run[i-1]), run.join())
  values.set('ensemble.launch.next','2')
  c.same('the rotation goes on from where the last send left it', launches(3), ['Relay','Gravity','Ignition'])
  for (const bad of ['-1','4','99','1.5','x','']) {
    values.set('ensemble.launch.next',bad)
    c.same('a damaged rotation mark starts again at the first cut: '+JSON.stringify(bad), launches(2), ['Ignition','Eclipse'])
  }

  // What 6.5.0 to 7.0.0 saved: a pinned scene (including the retired fifth, Original) or MP3s of the person's own.
  const data='data:audio/mpeg;base64,YWJj'
  const older = ['{"choice":4}', '{"choice":2}', '{"choice":0}', data, JSON.stringify({choice:0,tracks:[{cut:'Original',data}]}),
    JSON.stringify({choice:1,tracks:[{cut:'Gravity',data},{cut:'Relay',data}]}), JSON.stringify({choice:-1,tracks:[{cut:'Relay',data},{cut:'Ignition',data}]})]
  for (const value of older) {
    values.set('ensemble.launch.mp3',value)
    values.set('ensemble.launch.next','0')
    const played = Array.from({length:6}, () => nextTrack(store))
    c.same('an older saved choice no longer pins or replaces anything: '+value.slice(0,40), played, [...remixes,...remixes.slice(0,2)].map(cut=>({cut})))
    c.check('and it is removed from the profile: '+value.slice(0,40), !values.has('ensemble.launch.mp3'))
  }
  c.same('storage failure still plays a scene', nextTrack({...store,getItem:()=>{throw Error('Unavailable')}}),{cut:'Ignition'})

  // Nothing to change it with: no scene picker or MP3 import in Settings or anywhere in the window.
  const renderer = path.join(process.cwd(),'src','renderer','src')
  const settings = fs.readFileSync(path.join(renderer,'components','Dialogs.tsx'),'utf8')
  c.check('Settings has no launch scene picker', !/LaunchTrack|Launch scene|Choose MP3s/.test(settings))
  const windowCode = (fs.readdirSync(renderer,{recursive:true}) as string[]).filter(f=>/[.]tsx?$/.test(f)).map(f=>fs.readFileSync(path.join(renderer,f),'utf8')).join('\n')
  c.check('no code reads a saved soundtrack or imports one', !/importTracks|readTracks|saveTracks|audio\/mpeg;base64/.test(windowCode))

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
