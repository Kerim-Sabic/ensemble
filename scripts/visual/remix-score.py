"""Build four stand-in scores locally with NumPy, SciPy and FFmpeg. No samples.
Run from the repository root with the folder to write into. The edit sheet is also the percussion grid.
The app does not play these. Its four sounds are the approved cuts next to remix.ts, and this never writes there.
"""
from pathlib import Path
import re
import sys
import launch_instruments as inst
from launch_instruments import np, clock, layer, env, wave, air, chime, brass, pitch, drum, rush, slam, write

folder = Path('src/renderer/src/components/ultra')
dest = Path(sys.argv[1]) if len(sys.argv) > 1 else None
if not dest or dest.resolve() == folder.resolve():
    raise SystemExit('Give a folder for the stand-ins that is not the app. The app plays the approved cuts.')
score = (folder/'remix.ts').read_text(encoding='utf8')

def glide(start, key, duration, level):
    t = clock(duration)
    hz = pitch(key)
    f = hz * (1 + .93*np.exp(-t*43) - .04*t)
    body = wave(f) + .44*wave(2*f) + .16*wave(3*f)
    tone = np.tanh(2.5*body) * env(t, .012, 1.46)
    layer(start, level*tone)

def pluck(start, key, level, side, bright):
    t = clock(.49)
    phase = pitch(key)*t*2*np.pi
    voice = np.sin(phase + bright*np.sin(phase*2.004)*np.exp(-12*t))
    hit = env(t, .0012, 9.2)*(voice + .21*np.sin(phase*3.011))
    layer(start, level*hit, side)
    layer(start+.121, level*.21*hit, -side)

def build(name, key, drop, progression, melody, accents, color):
    inst.mix.fill(0)
    inst.rng = np.random.default_rng(272+key)
    part = score.split('  '+name+': {')[1].split('\n  },')[0]
    beats = [int(x) for x in re.search(r'beats: \[([\d,]+)\]', part)[1].split(',')]
    joins = [int(x) for x in re.findall(r"\[(\d+),'", part)]
    assert drop in joins and all(f in beats for f in joins[1:])
    # Pad and answering bells. The harmonic rhythm slows down during the vocal-like call in Eclipse.
    for bar, semis in enumerate(progression):
        i=bar*4
        if i>=len(beats): break
        start=beats[i]/60
        end=beats[i+4]/60 if i+4<len(beats) else 12
        root=key+semis
        chord=[0,7,15,26] if semis==0 else [0,7,16,23]
        for k, offset in enumerate(chord):
            brass(start+.009*k, root+12+offset, end-start-.08,
                  .058 if beats[i]<drop else .086, (.27*k)-.4, True)
        chime(start, pitch(root+36), .081, -.42 if bar%2 else .42)
    # Distinct melodic phrases and drum patterns over the exact frame accents.
    for i, frame in enumerate(beats):
        start=frame/60
        d=((beats+[720])[i+1]-frame)/60
        root=key+progression[i//4]
        index=(i-beats.index(drop))%8
        late=frame>=drop
        if drop-24 < frame < drop: continue
        if index in accents or frame in joins:
            drum(start,1.25 if late else .63)
            glide(start,root,d*.97,.305 if late else .152)
        if index in [2,6] and (name!='Eclipse' or late):
            drum(start,.97 if late else .56,True)
        if frame>drop-130:
            t=clock(.12)
            layer(start+d*.5,.061*air(t,6100,13100)*env(t,.001,34),.47*(-1)**i)
        n=melody[i%len(melody)]
        if n is None: continue
        pluck(start,key+n+35,.19 if late else .13,.29*(-1)**i,color)
        if late and index in [0,3,4,6]:
            brass(start+.012,key+n+23,d*.71,.137,0)
        elif name=='Eclipse':
            brass(start+.023,key+n+23,d*.8,.098,.2,True)
        elif name=='Relay':
            pluck(start+d*.5,key+n+47,.105,.52*(-1)**(i+1),color)
    # Shock fronts crest on the join. The air pulls away just ahead of the drop.
    for i, frame in enumerate(joins[1:]):
        at=frame/60
        rush(at-.34,.68,.15 if frame!=drop else .31,(-1)**i)
        if frame!=drop: slam(at,pitch(key),.28)
    t=clock(1.35)
    x=t/1.35
    riser=(wave(92+836*x**3)+air(t,500,4100))*x**2*np.clip((1-x)*13,0,1)
    layer(drop/60-1.45,.185*riser,np.sin(t*12)*.47)
    slam(drop/60,pitch(key),.52)
    for i, note in enumerate([24,31,38]):
        chime(10.98+.134*i,pitch(key+note),.14,.39*(i-1))
    write(str(dest/(name.lower()+'.mp3')))

build('Ignition',33,282,[0,-5,-2,0,-5,-2,0,-5,0],
      [1,8,16,8,13,None,11,8,1,13,8,1,6,None,8,11],[0,3,4,7],1.8)
build('Eclipse',38,593,[0,-4,-2,-5,0,0],
      [1,3,4,8,11,8,None,4,3,6,8,13,15,13,8,None],[0,3,4],.65)
build('Relay',35,120,[0,0,-2,-5,-2,0,0],
      [1,8,13,16,13,8,6,8,1,4,6,8,6,4,3,None],[0,1,3,4,7],3.45)
build('Gravity',31,307,[0,0,3,-2,0,3,-2,0,0],
      [1,None,1,8,4,None,3,1,1,1,8,None,6,4,3,None],[0,2,3,4,6],2.42)
