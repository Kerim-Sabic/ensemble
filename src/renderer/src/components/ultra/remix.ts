// Frame-accurate directing tracks. Each cut is a complete sequence, even with sound off.
// No text, media, timing data or paths are sent to a model or a service.
import { type Pen, FRAMES, FPS, ink, paper, colors, tau, out, smooth, clamp, noise, dot, star, cel, pilot, helmet, reactor, tunnel, title } from './launch'

type Stage = 'elevator' | 'sunrise' | 'panels' | 'eye' | 'parade' | 'gate' | 'flight' | 'lock' | 'dive' | 'ring'
type Score = {
  color: string
  rim: string
  deep: string
  lead: number
  beats: number[]
  edit: [number, Stage][]
}

// Absolute impulses, in frames. The gaps and half-time changes are deliberate.
export const scores = {
  Ignition: {
    color: '#ff472d', rim: '#ffe47a', deep: '#761058', lead: 0,
    beats: [0,22,65,88,109,130,152,174,196,217,239,282,304,325,347,368,391,412,434,455,478,499,521,542,564,585,607,628,651,673,694],
    edit: [[0,'sunrise'],[88,'panels'],[196,'eye'],[282,'flight'],[455,'gate'],[607,'lock']],
  },
  Eclipse: {
    color: '#aa6eff', rim: '#76fff5', deep: '#3e26aa', lead: 1,
    beats: [0,37,74,112,148,185,222,259,296,334,371,408,445,482,519,556,593,622,649,686],
    edit: [[0,'ring'],[112,'lock'],[222,'parade'],[371,'eye'],[445,'dive'],[593,'flight']],
  },
  Relay: {
    color: '#ff337d', rim: '#56ffef', deep: '#44209f', lead: 2,
    beats: [0,30,60,90,120,150,179,209,239,269,299,328,345,358,388,417,446,476,499,521,536,565,595,625,654,684],
    edit: [[0,'panels'],[120,'parade'],[239,'gate'],[358,'panels'],[476,'eye'],[521,'flight'],[625,'lock']],
  },
  Gravity: {
    color: '#fc912e', rim: '#fffa96', deep: '#852833', lead: 3,
    beats: [5,25,47,68,92,109,131,155,176,199,219,238,262,284,307,330,352,373,395,417,439,460,480,502,524,546,568,590,611,633,654,676,698],
    edit: [[0,'elevator'],[131,'dive'],[219,'eye'],[307,'gate'],[439,'flight'],[611,'lock']],
  },
} satisfies Record<string,Score>
export type Remix = keyof typeof scores

function arc(c: Pen, r: number, a: number, length: number, color: string, line = 1) {
  c.beginPath()
  c.arc(0,0,r,a,a+length)
  c.strokeStyle = color
  c.lineWidth = line
  c.stroke()
}

// A tilted accretion disk, split around the sphere so the front edge can occult the far one.
function disk(c: Pen, v: Score, f: number, near: boolean) {
  c.save()
  c.rotate((v.lead === 3 ? -.27 : .27) + .14*Math.sin(f*.011))
  c.scale(1,.17)
  c.beginPath()
  c.rect(-900,near ? -1 : -850,1800,851)
  c.clip()
  arc(c,352,0,tau,v.color+'46',170)
  for (let j=0;j<64;j++) {
    const r = 241 + 341*noise(601+j)**2
    const a = noise(j+218)*tau + f*(.006+.057*(1-r/620))
    arc(c,r,a,.45+2.9*noise(j+14),[v.color,v.rim+'a5',paper+'97',v.color+'91'][j%4],1+7*noise(j+5))
  }
  arc(c,272,0,tau,paper,12)
  arc(c,263,0,tau,v.rim,7)
  arc(c,503,0,tau,v.rim+'99',3)
  c.restore()
}

// Orbital establishing shot. The avatar, sun and skyline occupy independent depth planes.
function horizon(c: Pen,w: number,v: Score,f: number,u: number,p: number,city: boolean) {
  const a = Math.min(1,w/900)
  const g = c.createLinearGradient(0,-360,0,360)
  g.addColorStop(0,'#06071f')
  g.addColorStop(.52, v.deep)
  g.addColorStop(.87,v.color)
  g.addColorStop(1,v.rim)
  c.fillStyle=g
  c.fillRect(-w/2,-360,w,720)
  for(let i=0;i<215;i++){
    const x=(noise(i+23)-.5)*(w+300)-f*.19
    const y=noise(i+292)*710-370
    if(i%16===0) star(c,x,y,3.6+2.1*Math.sin(f*.097+i),v.rim)
    else dot(c,x,y,.4+1.1*noise(i+8),paper+'b4')
  }
  c.save()
  c.translate(city ? -w*.12 : 0,city ? 4-90*u : -19)
  const size = (.75+.25*a)*(city ? .82+.12*u : .86+.21*u+.015*p)
  c.scale(size,size)
  const glow = c.createRadialGradient(0,0,160,0,0,425)
  glow.addColorStop(0,v.rim)
  glow.addColorStop(.17,v.color)
  glow.addColorStop(1,v.color+'00')
  dot(c,0,0,425,glow)
  if(!city) disk(c,v,f,false)
  dot(c,0,0,195,paper)
  const body = c.createLinearGradient(0,-190,0,190)
  body.addColorStop(0,city ? paper : ink)
  body.addColorStop(.74,city ? v.rim : '#100c36')
  body.addColorStop(1,city ? v.color : v.deep)
  dot(c,0,0,191,body)
  if(city) {
    c.save()
    c.clip()
    for(let i=0;i<9;i++){
      c.fillStyle=v.color
      c.fillRect(-200,24+i*21,400,2+i*1.6)
    }
    c.restore()
  } else {
    disk(c,v,f,true)
    const angle= -2.7+u*2.4
    star(c,193*Math.cos(angle),193*Math.sin(angle),22+p*17)
  }
  c.restore()

  // Three tiers of towers and their signal lamps. Parallax accelerates into the next cut.
  for(let j=0;j<3;j++) {
    const dx=46+j*27
    const slide=u*(.5+u)*dx*(1+j)*.41
    c.fillStyle = [v.deep+'db','#19123d',ink][j]
    for(let i=-Math.ceil(w/dx/2)-1;i<=w/dx/2+5;i++){
      const id=550+88*j+i
      const h=(city?242:110)*(1.14-.29*j)*(.22+noise(id)*.79)
      const x=i*dx-slide
      const y=360-h+u*24*j
      c.fillStyle=[v.deep+'db','#19123d',ink][j]
      c.fillRect(x,y,dx+1,h+50)
      c.fillRect(x+dx*.31,y-h*.11,dx*.54,h*.14)
      if(i%3===0){
        c.fillRect(x+dx*.6,y-h*.27,2,h*.19)
        dot(c,x+dx*.6+1,y-h*.27,2,v.rim)
      }
      c.fillStyle=i%3 ? v.color+'bb' : v.rim+'c0'
      for(let k=0;k<5;k++) if(noise(id*5+k)>.5) c.fillRect(x+dx*.14,y+12+k*11,dx*.4,2)
    }
  }
  for(let i=0;i<(city?17:9);i++) {
    const h=clamp((u-.05-.46*noise(i+12))*1.45)
    const x=(noise(333+i)-.5)*w*.9
    if(!city && Math.abs(x)<w*.29) continue
    pilot(c,x+h*(x*.25+30),435-h*h*(520+noise(175+i)*370),.042+.066*noise(915+i),-1.55+x*.00045,f,i)
  }
  if(city) pilot(c,w*(w<600 ? .078+.061*u : .105+.1*u),170-272*out(u*.72),(.96+.44*u)*a,-1.19+.32*u,f,v.lead)
}

// The camera drops through a rotating elevator. Rings expand with perspective,
// two outriders overtake us and the core clears the way on the last bass pulse.
function elevator(c: Pen,w: number,v: Score,f: number,u: number,p: number) {
  const g=c.createRadialGradient(0,0,0,0,0,600)
  g.addColorStop(0,v.rim)
  g.addColorStop(.16,v.color)
  g.addColorStop(.48,'#5e1d3b')
  g.addColorStop(1,'#070920')
  c.fillStyle=g
  c.fillRect(-w/2,-360,w,720)
  c.save()
  const fit=Math.min(1,w/920)
  c.translate(52*fit*Math.sin(u*tau),75-125*u)
  c.rotate(-.46+u*.48+u*u*.48)
  const bound=Math.hypot(w/2+60,450)
  for(let i=0;i<32;i++) {
    c.rotate(tau/32)
    c.save()
    c.scale(bound/660,bound/660)
    const side=i%4===0
    cel(c,side ? 'M88 -7L888 -85L888 85L88 7Z' : 'M90 0L900 -37L900 49Z',side ? '#24152e' : '#120e2798')
    if(side) cel(c,'M110 -3L820 -29L820 -8Z M109 4L820 34L820 12Z',v.color)
    c.restore()
  }
  for(let j=0;j<8;j++) {
    const phase=(j+((u*2+u*u*2.6)%1))/8
    const r=65/(1-.992*phase)
    if(r>bound*1.27) continue
    c.save()
    c.globalAlpha=smooth(phase*5)
    c.scale(r/100,r/100)
    arc(c,103,0,tau,ink,5)
    arc(c,101,0,tau,v.color,1.1)
    for(let i=0;i<12;i++){
      c.rotate(tau/12)
      cel(c,'M95 -22L104 -27L109 -23L109 23L104 26L95 21Z',ink, .5, v.color)
      cel(c,'M96 -21L100 -18L100 -6L96 -2Z M96 2L100 6L100 18L96 21Z','#563249')
      cel(c,'M93 -18L96 -15L96 14L93 18Z',i%3 ? v.color : v.rim)
      cel(c,'M103 -18L104 -16L104 17L103 15Z',paper)
    }
    c.restore()
  }
  for(let i=0;i<3;i++){
    c.rotate(tau/3)
    c.save()
    c.rotate(u*3.9)
    const a=36*(1-smooth((u-.69)/.29))
    dot(c,a,0,20+p*3,ink)
    dot(c,a,0,17+p*3,colors[i])
    star(c,a,0,12)
    c.restore()
  }
  c.restore()
  for(let i=0;i<2;i++) {
    const d=out((u-i*.18)/.95)
    const z=(.2+d*.75)*fit
    pilot(c,(i===0?1:-1)*w*(.11+d*(w<650 ? .081 : .21)),421-437*d+55*i,z,-1.39+i*.55,f,3+i)
  }
}

function streaks(c: Pen,w: number,v: Score,f: number,p: number) {
  for(let i=0;i<91;i++){
    const d=(noise(i+91)+f*(.008+.021*noise(i+21)))%1
    const len=32+407*noise(i+121)
    const y=-602+noise(i+231)*1210
    const x=w*.68+490-d*(w*1.36+1050)
    c.fillStyle=i%7 ? paper+'45' : v.rim+'cc'
    c.beginPath()
    c.moveTo(x,y)
    c.lineTo(x+len,y-1-p)
    c.lineTo(x+len*1.27,y+1)
    c.fill()
  }
}

// Three live panels. Each visor opens on its own drum accent.
function lineup(c: Pen,w: number,v: Score,f: number,u: number,starts: number[],reverse: boolean) {
  const across=w>830
  const width=across ? w/3 : w
  const height=across ? 720 : w<620 ? 145 : 240
  if(height<240){
    c.fillStyle=ink
    c.fillRect(-w/2,-360,w,720)
    streaks(c,w,v,f,0)
    c.translate(0,-30)
  }
  for(let j=0;j<3;j++) {
    const i=reverse?2-j:j
    const elapsed=f-starts[i]+(i===0?13:0)
    const color=colors[(i+v.lead+(reverse?2:0))%5]
    const slide=1-out(elapsed/21)
    const slant=across ? -78 : 0
    c.save()
    c.translate((j-1)*(across ? width : 0), (j-1)*(across ? 0 : height))
    c.beginPath()
    c.moveTo((j===0?-width:-width/2)-slant,-height/2)
    c.lineTo((j===2?width:width/2)-slant,-height/2)
    c.lineTo((j===2?width:width/2)+slant,height/2)
    c.lineTo((j===0?-width:-width/2)+slant,height/2)
    c.closePath()
    c.clip()
    const g=c.createLinearGradient(-width/2,-height/2,width/2,height/2)
    g.addColorStop(0,ink)
    g.addColorStop(.57,color)
    g.addColorStop(1,v.deep)
    c.fillStyle=g
    c.fillRect(-width,-height,width*2,height*2)
    c.save()
    c.rotate(-.32)
    streaks(c,width,v,f+i*31,0)
    c.restore()
    c.save()
    c.translate(-width*(height<240 ? .22 : .12)-slide*width*.32,(j-1)*height*.1+slide*height*.29)
    c.rotate(-.18 + .085*j - u*.09)
    const z=Math.min(width/122,height/79)*(.82+.16*u)
    c.scale(z,z)
    helmet(c,color,Math.max(0,elapsed+3))
    c.restore()
    c.fillStyle=ink+'b4'
    c.globalAlpha=slide*.94
    c.fillRect(-width,-height,width*2,height*2)
    c.restore()
    if(j<2) {
      c.save()
      c.translate((j-1)*(across ? width : 0), (j-1)*(across ? 0 : height))
      c.beginPath()
      if(across) { c.moveTo(width/2-slant,-360); c.lineTo(width/2+slant,360) }
      else { c.moveTo(-width/2,height/2); c.lineTo(width/2,height/2) }
      c.strokeStyle=ink
      c.lineWidth=12
      c.stroke()
      c.strokeStyle=paper
      c.lineWidth=3
      c.stroke()
      c.restore()
    }
  }
}

// The impact ring travels through the edge of frame. A kick only affects the
// exhaust and halo, never the exposure of the whole screen or the playback rate.
function sparks(c: Pen,w: number,v: Score,t: number) {
  if(t<0 || t>45) return
  const u=t/45
  const r=out(u)*Math.hypot(w/2,410)
  c.save()
  c.globalAlpha=1-smooth(u)
  arc(c,r,0,tau,v.rim,2+7*(1-u))
  arc(c,r*.86,-.4,tau*.83,paper,2)
  for(let i=0;i<55;i++){
    const x=r*(.42+.83*noise(i+61))
    c.save()
    c.rotate(i*2.399+u*.13)
    c.translate(x,0)
    c.scale(.21+noise(12+i)*u, .28+noise(i+42)*.79)
    cel(c,'M-30 0L78 -5L142 -1L68 4Z',i%3 ? v.rim : paper)
    c.restore()
  }
  c.restore()
}

function chase(c: Pen,w: number,v: Score,t: number,u: number,p: number,stage: Stage) {
  const tall=w<840
  const fit=Math.min(1,w/1040)
  const close=stage==='eye'
  const dive=stage==='dive'
  const end=stage==='flight'
  const vx = end&&!tall ? w*.18 : 0
  const vy = end&&tall ? 69 : 0
  const b=c.createRadialGradient(vx,vy,15,vx,vy,Math.hypot(w/2,360))
  b.addColorStop(0,v.rim)
  b.addColorStop(.23,v.color)
  b.addColorStop(.58,v.deep)
  b.addColorStop(1,ink)
  c.fillStyle=b
  c.fillRect(-w/2,-360,w,720)
  c.save()
  c.translate(vx,vy)
  // Corona, speed wedges and registration rings behind the lead pilot.
  c.save()
  c.rotate(.18*u)
  for(let j=0;j<57;j++){
    c.rotate(tau/57)
    const z=1+noise(j+63)*1.4
    c.save()
    c.scale(z,z)
    cel(c,'M101 0L925 -38L1020 55Z',j%4 ? ink+'52' : v.rim+'61')
    c.restore()
  }
  c.restore()
  for(let i=0;i<3;i++) {
    const r=(192+i*48+p*13)*fit
    arc(c,r,-1.2+t*.009+i*1.64,4.8,v.rim+'9b',i===0?7:2)
  }
  const angle=dive ? -1.58+.98*smooth(u) : (end ? -.55+.072*Math.sin(u*5) : -.24-.45*u)
  c.save()
  c.rotate(angle)
  streaks(c,w,v,t,p)
  c.restore()

  if(close) {
    c.rotate(-.15+.12*u)
    const z=Math.min(1,w/(w<620 ? 1190 : 965))*(3.72+out(u*1.5)*1.62+u**5*1.65)
    c.scale(z,z)
    c.translate((w<620 ? -27 : -11)-17*u,2)
    helmet(c,colors[v.lead],t*(v.lead===2 ? 1.04 : .57))
    c.restore()
    return
  }

  // Separate lanes fan out in waves, with the closest pilots always drawn last.
  c.save()
  c.rotate(angle)
  for(let i=0;i<34;i++){
    const row=i%2?1:-1
    const y=row*(90+(i%17)*24+41*noise(494+i))
    const d=noise(i+63)
    const phase=(noise(311+i)+u*(.75+.6*d))%1
    const x=(phase-.5)*(w*1.55+660)
    const z=(.052+.20*d)*Math.min(1,w/670)
    c.globalAlpha=smooth(Math.min(phase,1-phase)*8)
    pilot(c,x,y*(.65+.35*out(u*2)),z,.04*row+.044*Math.cos(i+u*8),t,i)
  }
  c.restore()
  sparks(c,w,v,t)
  const scale = end ? (1.35+.39*out(t/28)+.09*u) : (1.03+.31*out(t/21)+.22*u)
  const bringIn=1-out(t/21)
  const x=(end && !tall ? .073*w : 0) - Math.cos(angle)*bringIn*285*fit
  const y=-Math.sin(angle)*bringIn*205*fit + 6*Math.sin(t*.064)
  pilot(c,x,y,scale*fit,angle,t,v.lead)
  c.restore()
  if(end){
    const s=tall ? Math.min(1.12,w/631) : Math.min(1.34,w/1030)
    title(c,tall ? -s*182 : -w*.385, tall ? -241 : -131, s, 78+t)
  }
}

// One timebase for interactive play, seeking and export. No accumulated state.
export function drawRemix(c: Pen,frame: number,cut: Remix) {
  const v:Score=scores[cut]
  const {width,height}=c.canvas
  if(!width || !height) return
  const f=Math.min(FRAMES-1,Math.max(0,frame))
  const w=width*720/height
  const hit=v.beats.findLast(b=>b<=f) ?? 0
  const pulse=Math.exp(-(f-hit)/(FPS*.116))
  const scene=v.edit.findLastIndex(([start])=>f>=start)
  const [start,stage]=v.edit[scene]
  const end=v.edit[scene+1]?.[0] ?? FRAMES
  const t=f-start
  const u=t/(end-start)
  c.save()
  c.setTransform(height/720,0,0,height/720,width/2,height/2)
  c.lineJoin='round'
  switch(stage) {
    case 'elevator':
      elevator(c,w,v,t,u,pulse)
      break
    case 'sunrise':
    case 'ring':
      horizon(c,w,v,t,u,pulse,stage==='sunrise')
      break
    case 'panels': {
      const hits=v.beats.filter(b=>b>=start && b<end)
      lineup(c,w,v,t,u,[0,hits[1]-start,hits[2]-start],start>200)
      break
    }
    case 'gate':
      c.save()
      tunnel(c,w,8+u*179)
      c.restore()
      sparks(c,w,v,t)
      break
    case 'lock':
      reactor(c,w,u*(end===FRAMES ? 145 : 119),end===FRAMES)
      break
    default: chase(c,w,v,t,u,pulse,stage)
  }
  // Cel wipe across the join. Its bright edge crosses the centre on the attack.
  if((scene>0 && t<6) || (end<FRAMES && end-f<6)) {
    const phase=(t<6 ? t : f-end)/6
    c.translate(phase*(w*.5+355),0)
    c.rotate(.35)
    cel(c,'M-121 -900L66 -900L128 900L-10 900Z',v.color)
    cel(c,'M-46 -900L48 -900L105 900L62 900Z',v.rim)
    cel(c,'M-4 -900L15 -900L82 900L62 900Z',paper)
  }
  c.restore()
}
