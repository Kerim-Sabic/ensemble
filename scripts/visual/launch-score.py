"""Original Go crazy score. Requires NumPy, SciPy and FFmpeg. No samples."""
import numpy as np
from scipy.signal import butter,sosfilt
import subprocess as sp
R=48000
n=12*R
mix=np.zeros((n,2))
rng=np.random.default_rng(602)
def clock(d):
    return np.arange(round(d*R))/R
def wave(freq):
    return np.sin(np.cumsum(freq)*2*np.pi/R)
def air(t,lo,hi):
    s=sosfilt(butter(2,[lo,hi],fs=R,btype="band",output="sos"),rng.normal(size=len(t)))
    return s/np.std(s)
def layer(start,s,pan=0):
    i=round(start*R)
    p=np.asarray(pan)*np.pi/4+np.pi/4
    mix[i:i+len(s)] += np.stack((s*np.cos(p),s*np.sin(p)),axis=1)[:n-i]
def env(t,a=.02,decay=3):
    return (1-np.exp(-t/a))*np.exp(-t*decay)*np.clip((t[-1]-t)/.08,0,1)
def chime(start,hz,amp,pan):
    t=clock(1.57)
    note=sum(np.sin(t*2*np.pi*hz*k)*v*np.exp(-t*d) for k,v,d in [(1,1,1),(2.003,.31,4),(3.02,.11,7),(5.22,.07,12)])
    dry=amp*env(t,.004,1.4)*note
    layer(start,dry,pan)
    layer(start+.154,.18*dry,-pan)
def rush(start,d,amp,dir=1):
    t=clock(d);u=t/d
    p=np.tanh(7*(u-.48))
    s=wave(158-74*p)*.45+air(t,240,1410)*.36+air(t,1300,4900)*.14
    layer(start,amp*s*np.sin(u*np.pi)**3,p*dir*.86)
def slam(start,note,amp):
    t=clock(1.8)
    layer(start,amp*(wave(note+151*np.exp(-t*26))*env(t,.003,3)+air(t,380,5100)*env(t,.001,33)*.53))
# Three opposing orbital paths lock into an open fifth.
t=clock(1.57)
for i in range(3):
    a=t*t*6+2*np.pi*i/3
    layer(0,.11*wave((110+220*t**2)*(i+1))*np.sin(t*2)**2*(.56+.4*np.cos(a)),np.sin(a))

slam(1.52,55,.54)
chime(1.53,880,.135,.1)
chime(2.42,1760,.19,-.3)
rush(2.34,1.11,.41)
rush(2.85,1.02,.25,-1)
slam(3.94,73.42,.74)
# Sustained engine, quiet stereo thrusters and four near passes.
t=clock(4.6)
for p in [-.54,.54]:
    u=t/4.6
    layer(2.66,.18*(air(t,67,290)+.25*air(t,780,3760)+.48*wave(110+u*48+p))*np.sin(np.pi*u)**1.4*(.76+.22*np.sin(9*t+p)),p)
for x,d,v,k in [(3.3,.75,.2,1),(4.16,1,.18,-1),(4.74,1.24,.26,1),(5.43,1.44,.47,-1)]:rush(x,d,v,k)
for i,f in enumerate([146.83,220,293.66,440]):chime(3.97+i*.067,f,.14,i*.35-.52)
# Accelerating gates, Doppler tails and the three-note resolve.
t=clock(3.85); u=t/3.85
layer(6.2,.144*(air(t,92,560)+wave(73+u*u*225))*np.sin(np.pi*u),np.sin(u*14)*.65)
for i,x in enumerate([6.48,7.2,7.79,8.28,8.68,9.02,9.28]):
    rush(x-.24,.62,.28,(-1)**i)

t=clock(1.22)
layer(9.46,air(t,510,5600)*np.sin(t/1.22*np.pi*.67)**7*.155*np.clip((1.22-t)*13,0,1))
slam(10.68,55,.48)
for i,f in enumerate([440,659.25,987.77]):chime(10.68+i*.156,f,.31,i*.4-.4)
# Eight bars at 160 BPM. The three notes A, E and B are the orbital paths.
# The fanfare keeps those intervals while the bass moves underneath.
beat=60/160
def pitch(key):
    return 440*2**((key-69)/12)
def brass(start,key,length,level,pan=0,soft=False):
    t=clock(length+.24)
    hz=pitch(key)
    # Detuned voices with a short pitch scoop and a filter envelope.
    for side in (-1,1):
        bend=1-.022*np.exp(-t*36)+.0019*side+.0018*np.sin(t*32)
        phase=np.cumsum(bend)*hz*(2*np.pi/R)
        bright=(.23+.77*(1-np.exp(-t*45))*np.exp(-2.8*t))*(.4 if soft else 1)
        sound=np.sin(phase)
        for k in range(2,10):
            sound+=np.sin(k*phase+.07*k)*bright**(k*.44)/k
        body=(1-np.exp(-t*(13 if soft else 85)))*np.exp(-.38*t)
        tail=np.clip((length+.24-t)/.24,0,1)**2
        layer(start,sound*level*body*tail*.63,pan+side*.32)
def bass(start,key,length):
    t=clock(length)
    p=t*2*np.pi*pitch(key)
    tone=np.tanh(1.55*np.sin(p)+.36*np.sin(2*p)+.15*np.sin(3*p))
    layer(start,.285*tone*env(t,.026,.56))
def drum(start,level,high=False):
    t=clock(.64)
    if high:
        hit=.5*air(t,1100,7400)*env(t,.002,16)+wave(187+144*np.exp(-39*t))*env(t,.001,19)
        layer(start,.28*level*hit)
        layer(start+.019,.125*level*hit,.38)
    else:
        hit=wave(55+147*np.exp(-t*32))*env(t,.001,8)
        layer(start,level*(.71*hit+.19*air(t,430,2900)*env(t,.001,74)))
# Sparse opening, a suspension under the visor, then a half-time downbeat.
chords=[(33,[57,64,71]),(26,[50,57,64]),(30,[54,61,69,76]),(26,[50,57,64,66]),
        (33,[52,57,61,71]),(30,[54,61,69,73]),(28,[52,59,66,68]),(33,[52,57,61,71])]
for bar,(root,notes) in enumerate(chords):
    start=bar*4*beat
    length=[1.36,1.21,1.42,1.39,1.39,1.4,1.08,1.28][bar]
    for j,note in enumerate(notes):
        brass(start+j*.012,note,length,.084 if bar<2 else .128,(j-1.5)*.28,bar<2)
    bass(start+.04,root,length-.04)
    if bar in (2,3,4,5,6):
        drum(start,.95)
        drum(start+beat*1.5,.67)
        drum(start+beat*2,.87,True)
        if bar!=6: drum(start+3.5*beat,.47)
        # Bowed ostinato follows each gate, alternating sides.
        for j in range(8 if bar!=6 else 6):
            key=notes[[0,1,2,1,0,2,1,2][j]]
            brass(start+beat*.5*j,key+12,.052,.086 if j%2 else .116,.32*(-1)**j)
            t=clock(.085)
            layer(start+beat*.5*j,.043*air(t,6200,11200)*env(t,.001,47),.45*(-1)**j)
# A / E / B call, response over the rocket pass and an octave lift at the title.
for j,key in enumerate([69,76,83]):
    chime(.045+j*beat,pitch(key),.245,j*.52-.52)
for start,key,length in [(2.89,69,.29),(3.27,76,.32),(3.94,83,.49),(4.51,81,.46),
                         (5.21,76,.26),(5.56,78,.28),(5.98,81,.64),(6.73,76,.53),
                         (7.49,73,.34),(7.87,76,.31),(8.25,81,.52),(9,83,.82)]:
    brass(start,key,length,.14)
    brass(start,key-12,length,.125)
# Stereo space from early reflections and a dark, decaying diffuse tail.
dry=mix.copy()
for j in range(27):
    dt=int(R*(.033+j*.028+rng.uniform(-.005,.005)))
    gain=.08*np.exp(-j*.114)*(-1 if j%3 else 1)
    mix[dt:]+=gain*dry[:-dt,::-1]
mix=sosfilt(butter(2,33,fs=R,btype='highpass',output='sos'),mix,axis=0)
mix*=np.clip((12-clock(12))/.39,0,1)[:,None]
mix=np.tanh(mix*1.24)
sp.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(R),'-ac','2','-i','pipe:0','-af','loudnorm=I=-17:TP=-3:LRA=8','-ar','44100','-b:a','192k','src/renderer/src/go-crazy.mp3'],input=mix.astype('<f4').tobytes(),check=True)
