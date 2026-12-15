// Original cel animation. One clock for the in-app scene and the frame-by-frame export.
// The squadron is a motif, never a count of agents or a report about the job.
export const FPS = 60
export const FRAMES = 720
export const ink = '#090e30'
export const paper = '#fffcec'
export const colors = ['#ff532d', '#9166ff', '#16edce', '#ffb62d', '#389eff']
export const clamp = (x: number) => Math.max(0, Math.min(1, x))
export const out = (x: number) => 1 - (1 - clamp(x)) ** 3
export const noise = (i: number) => ((Math.sin(i * 321.1) * 41452.77) % 1 + 1) % 1
export type Pen = CanvasRenderingContext2D
type Paint = string | CanvasGradient
const paths = new Map<string, Path2D>()
export function cel(c: Pen, d: string, fill: Paint, width = 0, stroke = ink) {
  let shape = paths.get(d)
  if (!shape) {
    shape = new Path2D(d)
    paths.set(d, shape)
  }
  c.fillStyle = fill
  c.fill(shape)
  if (width) {
    c.lineWidth = width
    c.strokeStyle = stroke
    c.stroke(shape)
  }
}
export function dot(c: Pen, x: number, y: number, r: number, color: Paint) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = color
  c.fill()
}
export function star(c: Pen, x: number, y: number, size: number, color = paper) {
  c.save()
  c.translate(x, y)
  c.scale(size, size)
  cel(c, 'M0 -1 L.08 -.1 1.5 0 .08 .1 0 1 -.08 .1 -1.5 0 -.08 -.1Z', color)
  c.restore()
}
export function helmet(c: Pen, color: string, t: number) {
  // Swept antennae, ceramic shell, indigo shadow, visor with a reflection of the horizon.
  cel(c, 'M14 -55L-31 -126L45 -62Z', '#8095ea', 5)
  cel(c, 'M-82 22 Q-102 -33 -54 -70 Q-12 -102 47 -73 Q77 -60 87 -15 Q101 54 60 71 L8 83 Q-60 88 -82 22Z', paper, 6)
  cel(c, 'M-74 -39Q-41 -84 26 -72Q-57 -62 -24 -3L76 47L56 68L9 80Q-60 78 -79 22Q-93 -15 -74 -39Z', '#93acff')
  cel(c, 'M-72 -46 Q-22 -101 43 -72L22 -63 Q-6 -75 -50 -48Z', color)
  cel(c, 'M-67 -4L-20 -36L24 -44L66 -43L78 -52Q96 -21 91 15Q87 56 54 57L-14 51Z', ink, 4)
  const g = c.createLinearGradient(0, -39, 0, 52)
  g.addColorStop(0, '#293593')
  g.addColorStop(.55, '#0a0c31')
  g.addColorStop(1, '#18519a')
  cel(c, 'M-28 -22Q9 -44 72 -37Q97 -3 77 37Q59 59 2 37Z', g)
  cel(c, 'M-26 -23Q4 -39 64 -36L30 -31L-6 -9Z M65 -31L74 -32L81 -15Z', '#6385f9')
  cel(c, 'M-1 27Q48 51 78 29 Q65 52 13 38Z', '#37bde8')
  cel(c, 'M-49 28L6 45L37 58L70 55L58 72L7 80L-20 72Z', '#e2edff', 4)
  cel(c, 'M-23 48L10 63L38 69L15 76L-14 69Z', '#5367b9')
  cel(c, 'M-3 57L-6 64L-12 62L-9 54Z M7 61L4 68L-1 66L1 59Z', ink)
  // The near ear carries Ensemble's three lights.
  cel(c, 'M-81 7L-141 -78L-48 -20L-38 16Z', paper, 5)
  cel(c, 'M-82 1L-123 -58L-67 -12Z', color)
  dot(c, -59, 7, 34, ink)
  dot(c, -59, 7, 28, '#6173bd')
  dot(c, -59, 5, 26, paper)
  dot(c, -59, 7, 21, ink)
  dot(c, -59, 0, 8, colors[0])
  dot(c, -66, 12, 8, colors[1])
  dot(c, -52, 12, 8, colors[2])
  dot(c, -59, 8, 4, paper)
  c.save()
  c.translate(42, 6)
  c.scale(1, .09 + .91 * out((t - 6) / 10))
  cel(c, 'M-51 -19L7 -1L-3 13L-28 9Z M16 1L39 -16L33 7L21 12Z', '#3cfbff', 2, '#169cfa')
  cel(c, 'M-43 -14L4 0L-6 6L-24 4Z M20 2L35 -11L30 3L22 8Z', '#efffff')
  c.restore()
  const shine = Math.sin(Math.PI * clamp((t - 11) / 23))
  if (shine > 0) star(c, 12 + 2.3 * (t - 11), 2, 29 * shine)
}

export function pilot(c: Pen, x: number, y: number, scale: number, angle: number, t: number, i: number) {
  const color = colors[i % colors.length]
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  c.scale(scale, scale)
  // Engine plume tapers as it leaves the thrust collar. Smooth variation, no random frames.
  c.save()
  c.translate(-153, 10)
  c.scale(1 + .09 * Math.cos(t * .23 + i), 1 + .05 * Math.sin(t * .3 + i))
  cel(c,'M2 -31L-328 -19L-257 -15L-2100 9L-362 21L-419 29L2 33Z',color)
  cel(c,'M3 -23L-140 -17L-108 -13L-769 9L-179 18L-228 21L3 27Z',paper)
  cel(c,'M2 -13L-177 5L0 13Z','#ffef78')
  c.restore()
  if (scale < .105) {
    cel(c,'M-160 -40L-180 -98L-50 -47L10 55L-196 94L-158 32Z',color,9)
    dot(c,-13,-16,87,ink)
    dot(c,-13,-20,76,paper)
    cel(c,'M-58 -15Q-51 -66 67 -54L83 5L55 27H-17Z', ink)
    cel(c,'M-15 -27L56 -15L15 1Z','#4afcff')
    cel(c,'M-140 36L53 29L90 46L58 75L-79 72Z',paper,8)
    c.restore()
    return
  }
  cel(c,'M-104 -21L-211 -100L-198 -29L-152 1L-216 94L-99 44Z', '#536ada', 6)
  cel(c,'M-207 -89L-185 -29L-166 -23Z M-203 81L-172 34L-134 47Z',color)
  cel(c,'M-178 -12L-150 -43L-44 -38L11 44L-109 65L-169 43Z',ink,6)
  cel(c,'M-172 -9L-143 -35L-94 -33L-120 56L-168 39Z','#879aea',4)
  cel(c,'M-168 -7L-145 -31L-110 -28L-127 -12Z',paper)
  cel(c,'M-136 -32L-120 -32L-132 50L-148 46Z', color)
  c.save()
  c.translate(0, 4 * Math.sin(t * .14 + i))
  cel(c,'M-63 42Q-156 -8 -229 -35L-313 -83L-251 -27L-343 -48Q-255 -12 -201 -9Q-118 10 -60 65Z',color,4)
  cel(c,'M-72 51L-196 -7L-113 22Z',paper)
  c.restore()
  c.save()
  c.translate(10,-19)
  c.rotate(.18)
  helmet(c,color,t)
  c.restore()
  cel(c,'M-82 27L-34 47L2 57L-65 73L-105 46Z', color,5)
  cel(c,'M-108 57L-82 38L-34 51L27 60L40 91L-31 99L-82 86Z', '#7788db',5)
  cel(c,'M-103 57L-81 44L-36 57L-44 74L-85 69Z',paper)
  cel(c,'M-64 46L-27 56L-40 96L-66 91Z',color,4)
  cel(c,'M-32 51L54 46L68 88L-31 98Z',paper,5)
  cel(c,'M-28 82L56 61L57 88L-27 94Z','#a4bcff')
  cel(c,'M29 47L41 91L53 89L44 47Z',ink)
  cel(c,'M49 47L65 33L88 31L102 40L114 56L108 79L85 91L60 87Z',paper,5)
  cel(c,'M60 69L108 57L104 77L82 87L63 83Z','#738ae4')
  cel(c,'M72 49L99 41L76 53Z M81 65L110 56L85 69Z M79 78L107 69L83 81Z',ink)
  c.restore()
}

// Cut lettering keeps the silhouette identical on every Windows font installation.
const letters: Record<string, string> = {
  G: 'M68 0H19L0 21V100H54L68 85V40H33V59H44V79H25V21H68Z',
  O: 'M0 20L19 0H68V81L49 100H0ZM25 22V78H43V22Z',
  C: 'M68 0H20L0 21V100H52L68 80H26V22H68Z',
  R: 'M0 0H68V45L51 59L72 100H43L26 64V100H0ZM26 20V43H43V20Z',
  A: 'M0 21L20 0H66L70 100H44L43 74H26V100H0ZM26 21V54H42L41 21Z',
  Z: 'M0 0H71V15L31 79H75L60 100H-2V83L37 21H0Z',
  Y: 'M-6 0H22L34 35L48 0H75L47 61V100H21V61Z',
}
export function title(c: Pen, x: number, y: number, size: number, t: number) {
  const a = out((t - 76) / 18)
  if (a <= 0) return
  c.save()
  c.globalAlpha = a
  c.translate(x - 250 * (1 - a), y)
  c.rotate(-.095)
  c.transform(size, 0, -.23 * size, size, 0, 0)
  c.lineJoin = 'bevel'
  for (const [word, left, top] of [['GO', 0, 0], ['CRAZY', -6, 105]] as const) {
    c.save()
    c.translate(left, top)
    for (const letter of word) {
      cel(c, letters[letter], ink, 10)
      c.translate(76, 0)
    }
    c.translate(-word.length * 76, -4)
    for (const letter of word) {
      cel(c, letters[letter], word === 'GO' ? '#ff7046' : paper)
      c.translate(76, 0)
    }
    c.restore()
  }
  cel(c,'M155 75L286 44L148 95Z M143 98L241 85L186 98Z', '#ff7445')
  star(c,181,53,23 * clamp((t - 94) / 12))
  c.restore()
}

function sky(c: Pen, w: number, t: number) {
  const g = c.createLinearGradient(0, -360, 0, 360)
  g.addColorStop(0, '#060923')
  g.addColorStop(.48, '#201566')
  g.addColorStop(.8, '#4934ad')
  g.addColorStop(1, '#119bff')
  c.fillStyle = g
  c.fillRect(-w/2,-360,w,720)
  // Distant drifting stars and the curved, backlit edge of the planet.
  for (let i = 1; i <= 168; ++i) {
    const x = (noise(i) - .5) * (w + 240) - t * .42
    const y = (noise(i + 243) - .55) * 820 + t * .23
    if (i % 16 === 0) star(c, x, y, 4 + 2 * Math.cos(t / 10 + i), '#ceeeff')
    else dot(c, x, y, .5 + noise(i + 101) * 1.5, '#ccd6ff')
  }
  c.save()
  c.translate(-w * .28, 195 + (t - 83) * .92)
  c.rotate(.14)
  const r = Math.max(1150, w)
  const globe = c.createRadialGradient(0,r, r-184, 0,r,r+62)
  for (const [at, color] of [[0,'#24216d'],[.48,'#404dd5'],[.67,'#249fff'],[.73,'#72ffff'],[.747,paper],[.753,'#e2ffff'],[.79,'#0aa0ef'],[1,'#00abff00']] as const) globe.addColorStop(at, color)
  dot(c,0,r,r+62,globe)
  for (let i=0;i<32;i++) {
    c.save()
    c.translate(0,r)
    c.rotate(.68 - noise(176 + i) * 1.5)
    c.translate(0, -r + 23 + noise(471+i)*141)
    c.scale(.4 + noise(399+i) * 1.1, .3 + noise(602+i))
    cel(c,'M-133 6L-44 -7L-39 -12L29 -10L50 -5L112 -2L18 6L-9 12Z','#9bf1ff6b')
    c.restore()
  }
  c.restore()
}

export type Opening = 'pilot' | 'fleet'
function sortie(c: Pen, frame: number, opening: Opening = 'pilot') {
  const t = Math.max(0, Math.min(191, frame))
  const {width, height} = c.canvas
  if (!width || !height) return
  const w = width * 720 / height
  const fit = Math.min(1, w / 1140)
  c.save()
  c.setTransform(height/720, 0, 0, height/720, width/2, height/2)
  c.lineJoin = 'round'
  const close = opening === 'pilot' && t <= 50
  const wipe = (t-43)*(w*.065 + 72)
  sky(c, w, t)
  // A perspective fan on the diagonal of flight. The lines all keep their own phase.
  const vx = w * .53, vy = -454
  for (let i=1;i<93;i++) {
    const u = 1.48 * (1 - ((noise(791+i) + t * (.006 + noise(74+i) * .015)) % 1))
    const dx = -(.17 + noise(191+i)) * w * 1.27
    const dy = (1 - noise(191+i)) * 1240 + 155
    const len = (.04 + noise(820+i)*.31) * Math.min(1, u*5)
    c.fillStyle = i % 4 ? '#8594ff47' : '#9ffbff91'
    c.beginPath()
    c.moveTo(vx + dx*u, vy + dy*u)
    c.lineTo(vx + dx*(u+len), vy + dy*(u+len))
    c.lineTo(vx + dx*(u+len) + 6*len, vy + dy*(u+len)+10*len)
    c.fill()
  }
  // Clip the first panel to the passing trail so both shots share a moving edge.
  const mask = (incoming: boolean) => {
    c.rotate(-.48)
    c.beginPath()
    c.rect(-w-720, incoming ? wipe-2*w-1440 : wipe, 2*w+1440, 2*w+1440)
    c.clip()
    c.rotate(.48)
  }
  if (close) {
    c.save()
    if (t >= 36) mask(false)
    c.save()
    const scale = (3.86 + .022*t - 1.94*clamp((t-32)/11)**2) * Math.max(.66,fit)
    c.translate(-74*fit + 21*out(t/26), 16)
    c.scale(scale,scale)
    c.rotate(-.19)
    helmet(c, colors[0], t-8)
    c.restore()
    // Inked manga panel.
    const inset = 128 - 86*out(t/17)
    c.save()
    c.rotate(-.1)
    for (const side of [1,-1]) {
      c.scale(1,side)
      c.fillStyle = ink
      c.fillRect(-w,360-inset,w*2,500)
      c.fillStyle = '#83ffff'
      c.fillRect(-w,360-inset,w*2,3)
    }
    c.restore()
    c.restore()
  }
  if (!close || t >= 36) {
    c.save()
    if (close) mask(true)
    const time = opening === 'pilot' ? t : t + 43
    const rush = clamp((time-146)/41)**2
    for (let i = 1; i <= 29; i++) {
      const u = (time - 22 - noise(i+52)*64) / (84 + noise(i+156)*61)
      if (u < 0 || u > 1.85) continue
      c.globalAlpha = clamp((1.85-u)*5)
      const x = (u*1.25 - .75)*w
      const y = 375 - u*810 + (noise(i+381)-.5)*800
      pilot(c, x, y, (.055 + i*.006)*fit, -.51 - noise(i+155)*.34, t, i)
    }
    c.globalAlpha = 1
    const burst = out((time-41)/40)
    const pass = (time-90)*.61
    const x = (w * .213 - (1-burst)*w*.67) + pass + rush*w*.74
    const y = -28 + (1-burst)*416 - pass*.54 - rush*615
    // Formation, then a close fly-by across the planet.
    for (const [dx,dy,s,i] of [[-354,-178,.54,2],[271,111,.41,3],[-158,212,.75,1],[60,-228,.36,4]]) {
      const offset = 1-out((time-51-i*5)/39)
      pilot(c,x+(dx-450*offset)*fit,y+(dy+330*offset)*fit, s*fit,-.62,t,i)
    }
    pilot(c,x,y+5*Math.sin(time*.092),(1.29 + burst*.23 + time*.0019)*fit,-.59+.043*Math.cos(time*.053),t,0)
    title(c, -Math.min(w*.397,540), -151*fit, 1.05*fit, time)
    c.restore()
  }
  // A single passing trail carries the close-up into the wide shot.
  if (opening === 'pilot' && t >= 36 && t <= 50) {
    c.save()
    c.rotate(-.48)
    c.translate(0,wipe)
    c.scale(w / 560, 1)
    cel(c, 'M-790 -185L790 -34L790 184L-790 42Z', '#ff512c')
    cel(c, 'M-790 -111L790 -27L790 163L-790 33Z', '#fff392')
    cel(c, 'M-790 -77L790 -13L790 120L-790 11Z', paper)
    c.restore()
  }
  c.restore()
}

// The same three light centres and radii as ensemble.svg, relative to its white core.
// Each light banks into its orbit with a coloured wake before the three beams overlap.
export const tau = Math.PI * 2
export const smooth = (x: number) => { const u = clamp(x); return u*u*(3-2*u) }
export function reactor(c: Pen, w: number, f: number, ending: boolean) {
  const fit = Math.min(1,w/820)
  const join = smooth((f-12)/68)
  const punch = ending ? 0 : clamp((f-99)/33)**3
  const spin = ending ? -tau*(1-out(f/97)) : tau*(1.9*smooth(f/99)+.1*out(f/38)-2)
  const zoom = ending ? 1.48-.57*out(f/93)+.07*Math.sin(Math.PI*smooth((f-82)/35)) : .7+.31*out(f/72)+punch*6
  const r = (ending ? 1 : 1+2.8*(1-join))*76
  const g = c.createRadialGradient(0,0,0,0,0,535)
  g.addColorStop(0,'#362483')
  g.addColorStop(.58,'#111344')
  g.addColorStop(1,'#04071b')
  c.fillStyle=g
  c.fillRect(-w/2,-360,w,720)
  for(let i=0;i<205;i++) {
    const d = (noise(667+i)+f*(.0006+.003*noise(i)))%1
    const a = noise(872+i)*tau
    const x = Math.cos(a), y = Math.sin(a)
    const z = d * Math.hypot(w/2,360)
    const len = 1.6 + (ending ? 62*(1-out(f/54)) : 8+120*punch)*d
    c.globalAlpha = Math.min(1,d*3)*(.25+noise(i)*.72)
    c.beginPath()
    c.moveTo(z*x,z*y)
    c.lineTo((z+len)*x,(z+len)*y)
    c.strokeStyle = i%3 ? '#bfbfff' : '#78fff4'
    c.lineWidth = .7+noise(i)*1.6
    c.stroke()
  }
  c.globalAlpha = 1
  c.save()
  c.scale(zoom*fit,zoom*fit)
  // Two counter-rotating banks of slotted metal and a travelling ignition wave.
  for(let j=0;j<3;j++) {
    c.save()
    c.rotate((j===1?-1:1)*(.008*f+spin*.35))
    const n=[48,12,72][j]
    const ring=218+34*j+38*(1-join)
    for(let i=0;i<n;i++) {
      c.rotate(tau/n)
      c.strokeStyle=i%4===0?'#b9f9ff':'#8c90ff'
      c.globalAlpha=(j===1?.57:.39)*(ending?1-smooth(f/78):1)
      c.lineWidth=[4,2,1][j]
      c.beginPath()
      c.arc(0,0,ring,0,tau/n*(j===0?.7:.88))
      c.stroke()
      if(j===2 && i%3===0){
        c.fillStyle='#c9edff'
        c.fillRect(ring+6,-1,i%9===0?24:9,2)
      }
    }
    c.restore()
  }
  c.globalCompositeOperation='screen'
  const radius = 112*(ending?1:.39+.61*join)
  for(let i=0;i<3;i++){
    const angle = spin-Math.PI/2-i*tau/3
    const tint = ['#ff5222','#7145ff','#00cbbb'][i]
    c.save()
    c.rotate(angle)
    const wake = ending ? 1-out(f/42) : Math.sin(Math.PI*clamp(f/88))
    for (let k=0;k<24 && wake>.01;k++){
      c.globalAlpha=wake*(1-k/24)*.78
      c.beginPath()
      c.arc(0,0,r,-(k+1)*.071,-k*.071+.008)
      c.strokeStyle=tint
      c.lineWidth=1+radius*.64*(1-k/24)**2
      c.stroke()
    }
    c.restore()
    const x=Math.cos(angle)*r,y=Math.sin(angle)*r
    const glow=c.createRadialGradient(x,y,0,x,y,radius*1.65)
    glow.addColorStop(0,tint)
    glow.addColorStop(1,tint+'00')
    dot(c,x,y,radius*1.65,glow)
    const ball=c.createRadialGradient(x*.53,y*.53,0,x,y,radius)
    ball.addColorStop(0,['#ffe5bb','#e4cbff','#bbfff5'][i])
    ball.addColorStop(.77,tint)
    ball.addColorStop(1,['#db3414','#4118db','#008f96'][i])
    dot(c,x,y,radius,ball)
    c.beginPath()
    c.arc(x,y,radius,angle-.85,angle+.65)
    c.strokeStyle=paper
    c.lineWidth=1.7
    c.stroke()
  }
  const hit = Math.sin(Math.PI*smooth((f-(ending?78:72))/38))
  if(hit>0){
    c.save()
    c.scale(3,.42)
    star(c,0,0,128*hit)
    c.restore()
    c.beginPath()
    c.arc(0,0,115+out((f-(ending?78:72))/38)*340,0,tau)
    c.strokeStyle='#9efbff'
    c.lineWidth=5*hit
    c.stroke()
  }
  c.restore()
}
export function drawLaunch(c: Pen, frame: number, opening: Opening = 'pilot') {
  const f = Math.max(0, Math.min(FRAMES-1,Math.floor(frame)))
  const {width,height} = c.canvas
  if (!width || !height) return
  const w = width*720/height
  c.save()
  c.setTransform(height/720,0,0,height/720,width/2,height/2)
  if(f<132) reactor(c,w,opening === 'fleet' ? 70+f*.35 : f,false)
  if(f>=354) {
    if(f>=546) reactor(c,w,f-546,true)
    if(f<606){
      c.save()
      c.globalAlpha=1-smooth((f-546)/60)
      tunnel(c,w,f-354)
      c.restore()
    }
  }
  if(f>=108 && f<396) {
    c.save()
    if(f<132 || f>=354){
      // The iris opens from the centre of the mark, then closes behind the squadron.
      const open = f<132?smooth((f-108)/24):1-smooth((f-354)/42)
      const radius = open*Math.hypot(w/2,360)
      c.beginPath()
      c.arc(0,0,radius,0,tau)
      c.strokeStyle='#94faff'
      c.lineWidth=6
      c.stroke()
      c.clip()
    }
    sortie(c,(f-108)*191/287,opening)
    c.restore()
  }
  c.restore()
}

// Rear tracking shot. The camera banks through the formation, then overtakes it.
// Projection uses a shared vanishing point, with separate depth for every gate.
export function tunnel(c:Pen,w:number,t:number) {
  const fade = c.globalAlpha
  const fit = Math.min(1,w/960)
  const a = smooth((t-36)/165)
  const speed = t*.009 + 2.6*a
  const vx = 117*Math.sin(t*.027)*(1-a)*fit
  const vy = 68*Math.cos(t*.034)*(1-a)
  const field = c.createRadialGradient(vx,vy,0,vx,vy,530)
  field.addColorStop(0,'#81fcff')
  field.addColorStop(.075,'#2867f9')
  field.addColorStop(.19,'#4a2fbc')
  field.addColorStop(.48,'#14134c')
  field.addColorStop(1,'#050925')
  c.fillStyle=field
  c.fillRect(-w/2,-360,w,720)
  c.translate(vx,vy)
  c.rotate(-.42+.59*Math.sin(t*.024))
  const far = Math.hypot(w/2+120,440)
  for(let i=0;i<260;i++){
    const angle = noise(71+i)*tau
    const d = (noise(i+812)+speed*(.44+noise(i)*.6))%1
    const z = 21+far*d*d
    const trail = z*(.04+noise(i+361)*.61)
    const x=Math.cos(angle),y=Math.sin(angle)
    c.globalAlpha=fade*smooth(d*6)*(.31+noise(i+341)*.65)
    c.fillStyle=i%3?'#b3fcff':'#9780ff'
    c.beginPath()
    c.moveTo(x*z,y*z)
    c.lineTo(x*(z+trail)-y*d*3,y*(z+trail)+x*d*3)
    c.lineTo(x*(z+trail),y*(z+trail))
    c.fill()
  }
  for(let i=0;i<8;i++){
    const d=(i/8+speed*.36)%1
    const size=43/(1-d*.977)
    c.save()
    c.rotate(t*.003+2*d)
    c.scale(size/100,size/100)
    c.globalAlpha=fade*smooth(d*3)*.85
    const light=i%2?'#61ffff':'#b995ff'
    for(let j=0;j<12;j++){
      c.rotate(Math.PI/6)
      cel(c,'M96 -24L106 -23L109 -17L109 17L106 23L96 24L92 16L92 -16Z','#090c2d')
      cel(c,'M95 -18L97 -20L97 20L95 18Z M104 -15L105 -12L105 13L104 15Z',light)
      cel(c,'M98 -14L103 -10L103 10L98 14Z','#423c93')
      if(j%3===0)cel(c,'M92 -9L89 -5L89 5L92 9Z','#ffb74e')
    }
    c.restore()
  }
  // Hot engines, swept wings and long ribbons wind along three interleaved helices.
  for(let i=17;i>=0;i--){
    const row=Math.floor(i/3)
    const phase=(i%3)*tau/3+row*.36
    const depart=smooth((t-135+row*11)/69)
    const radius=fit*(226-22*row+41*Math.sin(t*.033+row))*(1-depart)
    if(depart===1) continue
    const angle=phase+t*.022+1.65*depart
    c.save()
    c.rotate(angle)
    c.translate(radius,0)
    c.globalAlpha=fade*(1-depart)*smooth((t-2-row*6)/38)
    const s=fit*(1-row*.137)*(1-depart)*(.6+.47*out(t/74))
    c.scale(s,s)
    const tint=colors[i%3]
    cel(c,'M-15 -13Q116 -11 313 -155L985 -442Q516 -174 261 -33L306 -46Q93 28 -15 12Z',tint)
    cel(c,'M-8 -7Q144 -9 270 -106Q138 -2 -8 8Z',paper)
    cel(c,'M-44 0L-5 -19L11 -66L17 -63L12 -19L21 -9L21 10L12 19L17 63L11 66L-5 19Z',paper,3)
    cel(c,'M-37 0L-5 -9L2 0L-5 9Z M3 -22L12 -53L8 -20Z M3 22L12 53L8 20Z',tint)
    dot(c,10,0,18,ink)
    dot(c,10,0,14,tint)
    dot(c,10,0,9,paper)
    star(c,10,0,18+4*Math.sin(t*.28+i))
    c.restore()
  }
}
