# Draws made-up pages from known words and "photographs" them. Every word's place in the finished picture is known.
import cv2, json, math, os, random, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
F='C:/Windows/Fonts/'
FONT={'sans':'arial.ttf','sansb':'arialbd.ttf','serif':'times.ttf','serifb':'timesbd.ttf','mono':'cour.ttf','monob':'courbd.ttf','ui':'segoeui.ttf','uib':'segoeuib.ttf','cal':'calibri.ttf','calb':'calibrib.ttf','geo':'georgia.ttf','geob':'georgiab.ttf'}
def font(n,s): return ImageFont.truetype(F+FONT[n],int(s))
class Page:
    def __init__(s,w,h,bg=(253,253,251)):
        s.im=Image.new('RGB',(w,h),bg); s.d=ImageDraw.Draw(s.im); s.w,s.h=w,h; s.words=[]; s.y=0; s.line=0
    def words_at(s,x,y,text,f,fill=(25,25,28)):
        sp=f.getlength(' '); s.line+=1
        for w in text.split(' '):
            if w:
                s.d.text((x,y),w,font=f,fill=fill); b=s.d.textbbox((x,y),w,font=f); s.words.append({'t':w,'b':list(b),'l':s.line})
            x+=f.getlength(w)+sp
        return x
    def right(s,x,y,text,f,fill=(25,25,28)): s.words_at(x-f.getlength(text),y,text,f,fill)
    def para(s,x,y,w,text,f,lead=1.35,fill=(25,25,28)):
        for par in text.split('\n'):
            line=''
            for t in par.split(' '):
                n=(line+' '+t).strip()
                if f.getlength(n)>w and line: s.words_at(x,y,line,f,fill); y+=f.size*lead; line=t
                else: line=n
            if line: s.words_at(x,y,line,f,fill)
            y+=f.size*lead
        return y
def letter(c,W=1654,H=2339):
    p=Page(W,H); fam=c.get('font','sans'); f=font(fam,c.get('size',34)); b=font(fam+'b',f.size); x=180; w=W-360; y=170
    if c.get('head'): p.words_at(x,y,c['head'],font(fam+'b',f.size*1.6)); y+=f.size*2.4
    if c.get('from'): y=p.para(x,y,w,c['from'],font(fam,f.size*.8),1.3,(70,70,75))+f.size
    if c.get('to'): y=p.para(x,y,w,c['to'],f)+f.size
    if c.get('date'): p.right(x+w,y,c['date'],f); y+=f.size*2.2
    if c.get('subject'): y=p.para(x,y,w,c['subject'],b)+f.size*.8
    y=p.para(x,y,w,c['body'],f,1.45)
    p.end=y; return p
def table(c,W=1654,H=2339):
    p=Page(W,H); fam=c.get('font','cal'); f=font(fam,c.get('size',32)); b=font(fam+'b',f.size); x=150; w=W-300; y=150
    p.words_at(x,y,c['head'],font(fam+'b',f.size*1.5)); y+=f.size*2.4
    if c.get('note'): y=p.para(x,y,w,c['note'],f)+f.size*.6
    cols=c['cols']; tot=sum(cols); xs=[x]
    for k in cols: xs.append(xs[-1]+w*k/tot)
    top=y; rh=f.size*2
    for i,row in enumerate(c['rows']):
        if i==0: p.d.rectangle((x,y,x+w,y+rh),fill=(226,230,236))
        for j,t in enumerate(row):
            ff=b if i==0 else f
            if j and t[:1] in '0123456789-€$£': p.right(xs[j+1]-14,y+f.size*.42,t,ff)
            else: p.words_at(xs[j]+14,y+f.size*.42,t,ff)
        y+=rh; p.d.line((x,y,x+w,y),fill=(120,120,125),width=2)
    for xx in xs: p.d.line((xx,top,xx,y),fill=(120,120,125),width=2)
    if c.get('foot'): p.para(x,y+f.size,w,c['foot'],f)
    return p
def receipt(c,W=760):
    n=len(c['lines']); f=font(c.get('font','mono'),34); fb=font(c.get('font','mono')+'b',40); H=int(300+f.size*1.45*(n+len(c['top'])+len(c['foot'])))
    p=Page(W,H,(250,250,246)); y=60
    for i,t in enumerate(c['top']): ff=fb if i==0 else f; p.words_at((W-ff.getlength(t))/2,y,t,ff,(45,45,50)); y+=ff.size*1.45
    y+=20
    for a,b in c['lines']:
        ff=fb if a.isupper() and len(a)<9 else f; p.words_at(50,y,a,ff,(45,45,50)); p.right(W-50,y,b,ff,(45,45,50)); y+=ff.size*1.45
    y+=30
    for t in c['foot']: p.words_at((W-f.getlength(t))/2,y,t,f,(45,45,50)); y+=f.size*1.45
    return p
def form(c,W=1654,H=2339):
    p=Page(W,H); f=font('sans',26); v=font(c.get('hand','mono'),36); x=150; w=W-300; y=140
    p.words_at(x,y,c['head'],font('sansb',46)); y+=110
    if c.get('note'): y=p.para(x,y,w,c['note'],f)+20
    for a,b in c['fields']:
        p.words_at(x,y,a,f,(80,80,90)); p.d.rectangle((x,y+34,x+w,y+100),outline=(110,110,120),width=2); p.words_at(x+18,y+46,b,v,(20,30,90)); y+=128
    return p
def chat(c,W=1080,H=1920):
    p=Page(W,H,(236,239,243)); f=font('ui',38); s=font('ui',26); p.d.rectangle((0,0,W,150),fill=(28,94,84)); p.words_at(60,55,c['head'],font('uib',44),(255,255,255)); y=200
    for who,t,at in c['msgs']:
        mine=who=='me'; lines=[]; line=''
        for q in t.split(' '):
            n=(line+' '+q).strip()
            if f.getlength(n)>700: lines.append(line); line=q
            else: line=n
        lines.append(line); bw=max(f.getlength(l) for l in lines)+60; bh=len(lines)*52+70; x=W-bw-40 if mine else 40
        p.d.rounded_rectangle((x,y,x+bw,y+bh),24,fill=(214,246,205) if mine else (255,255,255))
        for i,l in enumerate(lines): p.words_at(x+30,y+18+i*52,l,f)
        p.words_at(x+30,y+bh-42,at,s,(120,125,130)); y+=bh+26
    return p
def app(c,W=1600,H=1000):
    p=Page(W,H,(255,255,255)); p.d.rectangle((0,0,W,54),fill=(240,241,244)); f=font('ui',c.get('size',22)); p.words_at(20,10,c['bar'],font('ui',20),(60,60,70)); p.words_at(60,90,c['head'],font('uib',36)); y=p.para(60,160,W-120,c['body'],f,1.6); return p
KIND=dict(letter=letter,table=table,receipt=receipt,form=form,chat=chat,app=app)
def noise2(h,w,cell,rng):
    s=rng.normal(size=(max(2,h//cell+2),max(2,w//cell+2))).astype(np.float32); return cv2.resize(s,(w,h),interpolation=cv2.INTER_CUBIC)
def photograph(p,how,seed):
    rng=np.random.default_rng(seed); src=cv2.cvtColor(np.array(p.im),cv2.COLOR_RGB2BGR).astype(np.float32); h,w=src.shape[:2]
    W,H=how.get('size',[3024,4032]); disp=None
    if how.get('crumple'):
        a=how['crumple']; hf=noise2(h,w,int(w/6),rng)+.5*noise2(h,w,int(w/13),rng)
        for _ in range(int(5*a)): # sharp folds
            t=rng.uniform(0,math.pi); d=rng.uniform(.2,.8)*w; yy,xx=np.mgrid[0:h,0:w].astype(np.float32); hf+=.5*np.abs((xx*math.cos(t)+yy*math.sin(t)-d)/w*3).clip(0,1)
        gx=cv2.Sobel(hf,cv2.CV_32F,1,0,ksize=5); gy=cv2.Sobel(hf,cv2.CV_32F,0,1,ksize=5); k=1/(np.abs(gx).std()*2+1e-6); gx*=k; gy*=k
        gx=cv2.GaussianBlur(gx,(0,0),4); gy=cv2.GaussianBlur(gy,(0,0),4)
        dx,dy=gx*5*a,gy*5*a; yy,xx=np.mgrid[0:h,0:w].astype(np.float32); src=cv2.remap(src,xx+dx,yy+dy,cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE); src*=(1+.10*a*np.clip(gx+gy*.6,-2,2))[...,None]; disp=(dx,dy)
    fill=how.get('fill',.86); s=min(W*fill/w,H*fill/h); t=math.radians(how.get('tilt',0)); c,sn=math.cos(t),math.sin(t); per=how.get('angle',0)
    pts=[]
    for (x,y) in ((0,0),(w,0),(w,h),(0,h)):
        X,Y=(x-w/2)*s,(y-h/2)*s; z=1+per*(-Y/(h*s)+.45*X/(w*s)); X,Y=X/z,Y/z; pts.append((W/2+X*c-Y*sn,H/2+X*sn+Y*c))
    M=cv2.getPerspectiveTransform(np.float32([(0,0),(w,0),(w,h),(0,h)]),np.float32(pts))
    desk=np.ones((H,W,3),np.float32)*np.float32(how.get('desk',[70,95,125])); desk*=(1+.06*noise2(H,W,40,rng))[...,None]
    if how.get('scan'): desk=np.ones((H,W,3),np.float32)*245
    if s<1: src=cv2.GaussianBlur(src,(0,0),max(.01,.35/s))
    out=cv2.warpPerspective(src,M,(W,H),flags=cv2.INTER_LINEAR); m=cv2.warpPerspective(np.ones((h,w),np.float32),M,(W,H)); out=out*m[...,None]+desk*(1-m[...,None])
    yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
    if how.get('shadow'):
        a=rng.uniform(0,2*math.pi); d=(xx/W-.5)*math.cos(a)+(yy/H-.5)*math.sin(a)+.08*np.sin(yy/H*7+a); out*=(1-how['shadow']/(1+np.exp(-d*how.get('edge',18))))[...,None]
    if how.get('dim'): out*=1-how['dim']
    if how.get('warm'): out*=np.float32([1-how['warm'],1-how['warm']*.35,1])
    if how.get('blur'): out=cv2.GaussianBlur(out,(0,0),how['blur'])
    if how.get('noise'): out+=cv2.GaussianBlur(rng.normal(size=out.shape).astype(np.float32),(0,0),.7)*how['noise']*1.8
    out=out.clip(0,255).astype(np.uint8); ws=[]
    for q in p.words:
        x0,y0,x1,y1=q['b']; dx=dy=0
        if disp is not None: cx,cy=int(min(w-1,(x0+x1)/2)),int(min(h-1,(y0+y1)/2)); dx,dy=float(disp[0][cy,cx]),float(disp[1][cy,cx])
        k=cv2.perspectiveTransform(np.float32([[(x0-dx,y0-dy),(x1-dx,y0-dy),(x1-dx,y1-dy),(x0-dx,y1-dy)]]),M)[0]
        ws.append({'t':q['t'],'l':q['l'],'q':[[round(float(a),1),round(float(b),1)] for a,b in k]})
    return out,ws
def make(spec,out):
    os.makedirs(out,exist_ok=True); p=KIND[spec['kind']](spec); how=spec.get('photo')
    seed=spec.get('seed',sum(map(ord,spec['file'])))
    if how is None: im=cv2.cvtColor(np.array(p.im),cv2.COLOR_RGB2BGR); ws=[{'t':q['t'],'l':q['l'],'q':[[q['b'][0],q['b'][1]],[q['b'][2],q['b'][1]],[q['b'][2],q['b'][3]],[q['b'][0],q['b'][3]]]} for q in p.words]
    else: im,ws=photograph(p,how,seed)
    return im,ws
def write(path,im,q=82):
    os.makedirs(os.path.dirname(path),exist_ok=True); ok,b=cv2.imencode(os.path.splitext(path)[1],im,[cv2.IMWRITE_JPEG_QUALITY,q]); assert ok; open(path,'wb').write(b.tobytes())
