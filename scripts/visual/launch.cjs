// Run with the development Electron binary. --openings exports both first seconds.
// Otherwise render the full first flight at 1280x720, silent unless an MP3 is given. No app data or network.
// The app no longer plays this scene or its score: it plays the four cuts in remix.ts.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { stripTypeScriptTypes } = require('node:module')
const { execFileSync } = require('node:child_process')
const source = path.resolve(__dirname, '../../src/renderer/src/components/ultra/launch.ts')
const dest = path.resolve('.shots', 'launch-' + Date.now())
const openings = process.argv.includes('--openings')
const sound = process.argv.slice(2).find(a => a.toLowerCase().endsWith('.mp3'))
fs.mkdirSync(dest,{recursive:true})
app.setPath('userData', path.join(dest,'profile'))
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show:false, webPreferences:{sandbox:true, contextIsolation:true, nodeIntegration:false} })
  const js = stripTypeScriptTypes(fs.readFileSync(source,'utf8')).replace(/^export /gm,'')
  await w.loadURL('data:text/html,<canvas></canvas>')
  const run = s => w.webContents.executeJavaScript(s)
  const [fps,total] = await run('(()=>{' + js + '\n;window.draw=drawLaunch;return [FPS,FRAMES]})()')
  console.log(dest)
  for (const shot of openings ? ['pilot','fleet'] : ['launch']) {
    const folder = path.join(dest,shot)
    fs.mkdirSync(folder)
    const width = openings ? 800 : 1280
    await run('window.c=document.querySelector("canvas");c.width='+width+';c.height='+width*9/16)
    for(let i=0;i<(openings?fps:total);i++) {
      const png = await run('window.draw(c.getContext("2d"),'+i+',"'+ (shot === 'fleet' ? shot : 'pilot') +'");c.toDataURL().split(",")[1]')
      fs.writeFileSync(path.join(folder, String(i).padStart(3,'0')+'.png'),Buffer.from(png,'base64'))
    }
    execFileSync('ffmpeg',['-v','error','-framerate',String(fps),'-i',path.join(folder,'%03d.png'),...(openings||!sound?[]:['-i',path.resolve(sound),'-af','apad','-t',String(total/fps),'-c:a','aac','-b:a','192k']),'-c:v','libx264','-pix_fmt','yuv420p','-crf','15','-movflags','+faststart',path.join(dest,shot+'.mp4')])
    // Check normal-speed playback in the runtime that ships with the app as well as the encoder.
    const clip = fs.readFileSync(path.join(dest,shot+'.mp4')).toString('base64')
    const report = await run(`new Promise((resolve,reject)=>{
      const player = document.createElement('video')
      player.muted=true
      document.body.append(player)
      const started=performance.now()
      player.onended=()=>resolve({seconds:player.duration, elapsedMs:Math.round(performance.now()-started), rate:player.playbackRate, decoded:player.getVideoPlaybackQuality().totalVideoFrames, dropped:player.getVideoPlaybackQuality().droppedVideoFrames})
      player.onerror=()=>reject(new Error('Playback error'))
      player.src='data:video/mp4;base64,${clip}'
      player.play().catch(reject)
      setTimeout(()=>reject(new Error('Playback timeout')),26000)
    })`)
    if (report.rate !== 1 || !report.decoded || Math.abs(report.seconds-(openings?1:total/fps))>.001) throw Error('Invalid playback')
    console.log(shot+' ready',report)
  }
  app.exit(0)
}).catch(e=>{console.error(e);app.exit(1)})
