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

def write(dest):
    global mix
    # Stereo space from early reflections and a dark, decaying diffuse tail.
    dry=mix.copy()
    for j in range(27):
        dt=int(R*(.033+j*.028+rng.uniform(-.005,.005)))
        gain=.08*np.exp(-j*.114)*(-1 if j%3 else 1)
        mix[dt:]+=gain*dry[:-dt,::-1]
    mix=sosfilt(butter(2,33,fs=R,btype='highpass',output='sos'),mix,axis=0)
    mix*=np.clip((12-clock(12))/.39,0,1)[:,None]
    mix=np.tanh(mix*1.24)
    sp.run(['ffmpeg','-loglevel','error','-y','-f','f32le','-ar',str(R),'-ac','2','-i','pipe:0','-af','loudnorm=I=-17:TP=-3:LRA=8','-ar','44100','-b:a','192k',dest],input=mix.astype('<f4').tobytes(),check=True)
