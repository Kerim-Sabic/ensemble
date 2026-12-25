// A stand-in for the engine, for pictures and checks of the result view in the demo: pages given as text, drawn in
// the same locked frame as a mini app, answering the same questions (what is at this spot, where is this element
// now) through a small script of their own. Never used unless a demo's script asks for it by name.
import type { Box, DevRun, OpenPreview, PointedAt, ResultState, Shown } from '@shared/preview'
import { cleanBox, cleanPoint } from '@shared/preview'
import { api } from '@/lib/util'
import type { Engine } from './engine'

export interface FakeSetup {
  shown: (Shown & { html?: string; hangs?: boolean; asks?: string[] })[]
  scripts?: { name: string; command: string }[]
  run?: DevRun
  /** Set by the stand-in: the demo's script calls it to change what is on show. */
  tell?: () => void
  onStart?: (script: string) => DevRun
}

const AGENT = String.raw`<script>(()=>{const D=document,W=window;
const N={a:'link',button:'button',img:'picture',svg:'icon',nav:'menu',header:'top bar',footer:'footer',section:'section',article:'card',p:'text',li:'list item',ul:'list',input:'text box',label:'label',main:'main part',body:'page',html:'page',table:'table',td:'cell',th:'cell',span:'text',small:'text',strong:'text'};
const sel=e=>{if(e===D.body||e===D.documentElement)return'body';let t='',n=e;while(n&&n!==D.body){if(n.id){t='#'+n.id+(t?' > '+t:'');return t}let i=1,s=n;while(s=s.previousElementSibling)if(s.tagName===n.tagName)i++;t=n.tagName.toLowerCase()+':nth-of-type('+i+')'+(t?' > '+t:'');n=n.parentElement}return'body > '+t};
const tell=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e),t=e.tagName.toLowerCase(),st={};
for(const p of['color','background-color','font-size','font-weight','padding','border-radius']){const v=s.getPropertyValue(p);st[p]=v==='rgba(0, 0, 0, 0)'?'transparent':v}
const tr=[];let n=e.parentElement;while(n&&n!==D.body&&tr.length<3){const h=n.matches('section,article,header,footer,nav,main')&&(n.getAttribute('aria-label')||(n.querySelector('h1,h2,h3')||{}).innerText||N[n.tagName.toLowerCase()]);if(h)tr.unshift(String(h).slice(0,40));n=n.parentElement}
return{box:{x:r.x,y:r.y,w:r.width,h:r.height},tag:t,name:/^h[1-6]$/.test(t)?'heading':t==='a'&&s.backgroundColor!=='rgba(0, 0, 0, 0)'?'button':N[t]||(e.children.length?(/card|plan/.test(e.className)?'card':'section'):'text'),text:(e.innerText||e.alt||e.placeholder||'').replace(/\s+/g,' ').trim().slice(0,400),selector:sel(e),trail:tr.join(' › '),styles:st,html:e.cloneNode(false).outerHTML.slice(0,300)}};
const tried=new Map();
const ops={point:(x,y,up,q)=>{if(q){const f=D.querySelector(q);return f?tell(f):null}let e=D.elementFromPoint(x,y);if(!e)return null;const a=e.closest('button,a[href],label');if(a)e=a;for(let u=up|0;u>0&&e.parentElement&&e.parentElement!==D.documentElement;u--)e=e.parentElement;return tell(e)},
where:qs=>qs.map(q=>{let e;try{e=D.querySelector(q)}catch(x){return null}if(!e)return null;const r=e.getBoundingClientRect();return r.width||r.height?{x:r.x,y:r.y,w:r.width,h:r.height}:null}),
scroll:(x,y)=>{const r=D.scrollingElement;if(r.scrollHeight>r.clientHeight+1||r.scrollWidth>r.clientWidth+1){W.scrollBy({left:x,top:y,behavior:'instant'});return}let n=D.elementFromPoint(innerWidth/2,innerHeight/2);while(n&&!(n.scrollHeight>n.clientHeight+1&&/auto|scroll/.test(getComputedStyle(n).overflowY)))n=n.parentElement;if(n)n.scrollBy({left:x,top:y,behavior:'instant'})},
try:(q,c)=>{const e=D.querySelector(q);if(!e)return;const o=tried.get(e);if(o){if(o.style===null)e.removeAttribute('style');else e.setAttribute('style',o.style);if(o.node)o.node.data=o.text;tried.delete(e)}if(!c)return;const k={style:e.getAttribute('style')};tried.set(e,k);
for(const[p,v]of Object.entries(c.styles||{}))e.style.setProperty(p,v,'important');if(typeof c.words==='string'){const w=D.createTreeWalker(e,4);let b=null,n;while(n=w.nextNode())if(!b||n.data.trim().length>b.data.trim().length)b=n;if(b){k.node=b;k.text=b.data;b.data=c.words}}}};
addEventListener('message',e=>{const m=e.data;if(!m||m.ensembleFake!==1)return;let v=null;try{v=ops[m.op](...m.args)}catch(x){}parent.postMessage({ensembleFake:1,rid:m.rid,value:v===undefined?null:v},'*')});
let q=0,t=0;const say=k=>{const d=D.documentElement;parent.postMessage({ensemblePreview:1,kind:k,scroll:{x:scrollX,y:scrollY},page:{w:d.scrollWidth,h:d.scrollHeight}},'*')};
const now=()=>{if(q)return;q=requestAnimationFrame(()=>{q=0;say('moved')})};const soon=()=>{if(t)return;t=setTimeout(()=>{t=0;now()},150)};
addEventListener('scroll',now,{capture:true,passive:true});addEventListener('resize',now,{passive:true});
addEventListener('DOMContentLoaded',()=>{new ResizeObserver(soon).observe(D.body);say('ready')})})()</script>`

export function fakeEngine(setup: FakeSetup): Engine {
  const listeners = new Set<(r: ResultState) => void>()
  const open = new Map<string, OpenPreview & { online: boolean }>()
  const waiting = new Map<number, (v: unknown) => void>()
  let rid = 0
  let asked = ''
  const chat = (): string => asked || setup.shown[0]?.chatId || ''
  const state = (chatId: string): ResultState => ({
    chatId,
    shown: setup.shown.map(({ html: _h, hangs: _n, asks: _a, ...s }) => ({ ...s, chatId })).sort((a, b) => b.at - a.at),
    scripts: setup.scripts || [],
    ...(setup.run ? { run: { ...setup.run, chatId } } : {}),
  })
  setup.tell = () => listeners.forEach((cb) => cb(state(chat())))
  window.addEventListener('message', (e) => {
    const d = e.data as { ensembleFake?: unknown; rid?: unknown; value?: unknown } | null
    if (!d || d.ensembleFake !== 1 || typeof d.rid !== 'number') return
    waiting.get(d.rid)?.(d.value)
    waiting.delete(d.rid)
  })
  const frame = (id: string): HTMLIFrameElement | null => document.querySelector(`iframe[data-preview="${id}"]`)
  const ask = <T,>(id: string, op: string, args: unknown[]): Promise<T | null> =>
    new Promise((resolve) => {
      const w = frame(id)?.contentWindow
      if (!w) return resolve(null)
      const n = ++rid
      const t = setTimeout(() => { waiting.delete(n); resolve(null) }, 400)
      waiting.set(n, (v) => { clearTimeout(t); resolve(v as T) })
      w.postMessage({ ensembleFake: 1, rid: n, op, args }, '*')
    })
  const pub = (o: OpenPreview): OpenPreview => ({ ...o, asked: [...o.asked] })
  return {
    watch: (chatId, cb) => {
      asked = chatId
      setup.shown.forEach((s) => { s.chatId = chatId })
      listeners.add(cb)
      void Promise.resolve().then(() => cb(state(chatId)))
      return () => { listeners.delete(cb) }
    },
    back: async () => ({ ok: false, why: 'gone', files: [] }),
    open: async (chatId, shownId, v) => {
      if (v !== undefined) return { error: 'Only a picture of this version was kept.' }
      const s = setup.shown.find((x) => x.id === shownId)
      if (!s?.html) return { error: 'This is no longer on show.' }
      if (s.hangs) return new Promise(() => undefined)
      const id = `fake-${shownId}`
      const was = open.get(id)
      const dark = document.documentElement.classList.contains('dark')
      const src = await api.appFrame({ html: s.html.replace(/<\/head>/i, `${AGENT}</head>`), theme: {}, dark })
      const o = { id, chatId, shownId, src, kind: 'page' as const, asked: was?.online ? [] : s.asks || [], online: !!was?.online }
      open.set(id, o)
      return pub(o)
    },
    close: () => undefined,
    online: async (id, on) => {
      const o = open.get(id)
      if (!o) throw new Error('This page is not open any more.')
      o.online = on
      o.asked = on ? [] : o.asked
      return pub(o)
    },
    point: async (id, at) => cleanPoint(await ask<PointedAt>(id, 'point', [at.x, at.y, at.up || 0, at.selector || ''])),
    where: async (id, selectors) => {
      const got = await ask<(Box | null)[]>(id, 'where', [selectors])
      return got ? selectors.map((_, i) => (got[i] ? cleanBox(got[i]) : null)) : null
    },
    scroll: async (id, by) => void (await ask(id, 'scroll', [by.x, by.y])),
    attempt: async (id, selector, change) => void (await ask(id, 'try', [selector, change])),
    shot: async () => null,
    devStart: async (chatId, script) => {
      setup.run = setup.onStart?.(script) || { chatId, script, command: setup.scripts?.find((s) => s.name === script)?.command || script, state: 'starting', startedAt: Date.now() }
      setup.tell?.()
      return setup.run
    },
    devStop: async () => {
      if (setup.run) setup.run = { ...setup.run, state: 'stopped' }
      setup.tell?.()
    },
    sandbox: 'allow-scripts',
  }
}
