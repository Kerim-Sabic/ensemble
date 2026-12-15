// Run with dev Electron and a directory of numbered MP3s. No app, account or network.
// --openings for two seconds per cut. --frames for a storyboard. --portrait for 9:16.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { stripTypeScriptTypes } = require('node:module')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const args = process.argv.slice(2)
if (!args[0] || args[0].startsWith('--')) throw Error('Supply the input folder first')
const dir = path.resolve(args[0])
const opening = args.includes('--openings')
const storyboard = args.includes('--frames')
const portrait = args.includes('--portrait')
const dest = args.includes('--out') ? path.resolve(args[args.indexOf('--out')+1]) : dir
fs.mkdirSync(dest,{recursive:true})
const profile = path.resolve('.shots','remix-'+Date.now())
fs.mkdirSync(profile,{recursive:true})
app.setPath('userData',profile)
app.whenReady().then(async () => {
  const win = new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
  const js = ['launch','remix'].map(file => {
    const source = path.resolve(__dirname,'../../src/renderer/src/components/ultra/'+file+'.ts')
    return stripTypeScriptTypes(fs.readFileSync(source,'utf8')).replace(/^export /gm,'').replace(/^import .*$/gm,'')
  }).join('\n')
  await win.loadURL('data:text/html,<canvas></canvas>')
  const run = s => win.webContents.executeJavaScript(s)
  const [fps,frames,cuts] = await run('(()=>{'+js+'\n;window.paint=drawRemix;return [FPS,FRAMES,scores]})()')
  const [width,height] = portrait ? [720,1280] : [1280,720]
  await run('window.c=document.querySelector("canvas");c.width='+width+';c.height='+height+';window.pen=c.getContext("2d",{alpha:false})')
  const names = Object.keys(cuts)
  for (const [index,cut] of names.entries()) {
    if(args.includes('--only') && cut!==args[args.indexOf('--only')+1]) continue
    const base = '0'+(index+1)+'-'+cut
    const sound = path.join(dir,base+'.mp3')
    const file = path.join(dest,base+(portrait?'-vertical':'')+(opening?'-opening':'')+'.mp4')
    const image = async f=> Buffer.from(await run('paint(pen,'+f+',"'+cut+'");c.toDataURL("image/jpeg",.98).split(",")[1]'),'base64')
    if(storyboard) {
      const boundaries=cuts[cut].edit.map(([frame])=>frame).concat(frames)
      for(let k=0;k<boundaries.length-1;k++) {
        const f=boundaries[k]+Math.floor((boundaries[k+1]-boundaries[k])*.62)
        fs.writeFileSync(path.join(dest,base+'-'+k+'.jpg'),await image(f))
      }
      continue
    }
    if(!fs.existsSync(sound)) throw Error('Missing '+base+'.mp3')
    const n=opening?fps*2:frames
    if(!args.includes('--play')) {
      const job = spawn('ffmpeg',['-v','error','-y','-f','image2pipe','-framerate',String(fps),'-i','pipe:0','-i',sound,
        '-af','apad','-t',String(n/fps),'-c:v','libx264','-threads','5','-preset','veryfast','-crf','15','-pix_fmt','yuv420p',
        '-c:a','aac','-b:a','192k','-movflags','+faststart',file],{windowsHide:true,stdio:['pipe','ignore','inherit']})
      const done = once(job,'close')
      for(let i=0;i<n;i++) if(!job.stdin.write(await image(i))) await once(job.stdin,'drain')
      job.stdin.end()
      const [code]=await done
      if(code!==0) throw Error('ffmpeg exit '+code)
      console.log('Encoded',file)
    }
    if(args.includes('--encode')) continue
    const clip = fs.readFileSync(file).toString('base64')
    const report=await run(`new Promise((resolve,reject)=>{
      const player = document.createElement('video')
      player.muted=true
      document.body.append(player)
      const timer=setTimeout(()=>reject(new Error('Playback timeout')),26000)
      const started=performance.now()
      player.onended=()=>{
        clearTimeout(timer)
        const q=player.getVideoPlaybackQuality()
        resolve({seconds:player.duration,elapsedMs:Math.round(performance.now()-started),rate:player.playbackRate,decoded:q.totalVideoFrames,dropped:q.droppedVideoFrames})
        player.remove()
      }
      player.onerror=()=>reject(new Error('Playback error'))
      player.src='data:video/mp4;base64,${clip}'
      player.play().catch(reject)
    })`)
    console.log(cut,JSON.stringify(report))
    if(report.rate!==1 || report.decoded<n-1 || Math.abs(report.seconds-n/fps)>.02) throw Error('Invalid playback')
  }
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})