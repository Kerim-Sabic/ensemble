"""The first Go crazy score. The app no longer plays it. Run from the repository root with the MP3 to write."""
import sys
from launch_instruments import np, wave, layer, clock, slam, chime, rush, air, brass, bass, drum, pitch, write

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
write(sys.argv[1])
