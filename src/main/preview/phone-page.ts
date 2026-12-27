// The few words of our own a phone gets: the first page behind the square, the script that keeps a result as it is on
// the computer, and a plain page around a result that is not one itself (a picture, a film, a paper, a text).
import type { ShownKind } from '@shared/preview'

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const HEAD = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'

/** Goes on to the result at once. A page and not a redirect: only then does the phone show what it was just given. */
export const firstPage = (to: string, nonce: string): string => `${HEAD}<title>Opening</title></head><body><script nonce="${nonce}">location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')})</script><noscript><a href="${esc(to)}">Open</a></noscript></body></html>`

/**
 * Reads the page again when it changed on the computer, tells that somebody is really looking (a touch, once a minute),
 * and says so when the computer has closed it. Nothing is kept open while the phone shows something else.
 */
export const liveScript = (v: number, nonce = ''): string => `<script${nonce && ` nonce="${nonce}"`}>(()=>{const D=document,E=window.EventSource,F=window.fetch,L=location;let s=null,lost=0,over=0,told=Date.now(),box=null;
const say=t=>{if(!t){if(box)box.remove();box=null;return}if(box||!D.body)return;box=D.createElement('div');const r=box.attachShadow({mode:'closed'}),p=D.createElement('p');p.textContent=t;p.setAttribute('role','status');p.style.cssText='position:fixed;z-index:2147483647;left:12px;right:12px;bottom:max(12px,env(safe-area-inset-bottom));margin:0;padding:10px 14px;border-radius:12px;background:#1b1b1d;color:#fff;box-shadow:0 0 0 1px rgba(255,255,255,.22),0 8px 24px rgba(0,0,0,.3);font:14px/1.4 system-ui,sans-serif;text-align:center';r.append(p);D.documentElement.append(box)};
const here=()=>{told=Date.now();F('/.ensemble/here',{method:'POST'}).catch(()=>{})};
const go=()=>{if(s||over||D.hidden)return;s=new E('/.ensemble/live');s.onmessage=e=>{lost=0;say('');if(e.data==='end'){over=1;s.close();say('This is no longer open on the computer.')}else if(Number(e.data)!==${v}){over=1;s.close();L.reload()}};s.onerror=()=>{lost=lost||Date.now();if(Date.now()-lost>5000)say('The computer cannot be reached.');s.close();s=null;setTimeout(go,1500)}};
D.addEventListener('visibilitychange',()=>{if(D.hidden){if(s)s.close();s=null;lost=0}else{here();go()}});
addEventListener('pageshow',e=>{if(e.persisted)L.reload()});
for(const k of ['pointerdown','keydown','scroll'])addEventListener(k,e=>{if(e.isTrusted&&Date.now()-told>60000)here()},{passive:true,capture:true});
go();D.currentScript.remove()})()</script>`.replace(/\n/g, '')

/** A text as the few shapes it is written in. No page's own words are ever taken for more than words. */
function textOf(file: string, text: string): string {
  if (!/\.(md|markdown)$/i.test(file)) return `<pre>${esc(text)}</pre>`
  let list = false
  return text.split(/\n/).map((l) => {
    const item = /^\s*[-*+]\s+(.*)/.exec(l)
    const open = item && !list ? '<ul>' : !item && list ? '</ul>' : ''
    list = !!item
    const head = /^(#{1,6})\s+(.*)/.exec(l)
    const words = (s: string): string => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    return open + (item ? `<li>${words(item[1])}</li>` : head ? `<h${head[1].length}>${words(head[2])}</h${head[1].length}>` : l.trim() ? `<p>${words(l)}</p>` : '')
  }).join('') + (list ? '</ul>' : '')
}

/** Around a result that is one file. `src`: where the phone gets it. */
export function around(kind: ShownKind, title: string, src: string, v: number, nonce: string, text?: string): string {
  const at = `${esc(src)}?v=${v}`
  const it = kind === 'picture' ? `<img src="${at}" alt="${esc(title)}">`
    : kind === 'video' ? `<video src="${at}" controls playsinline preload="auto"></video>`
    : kind === 'audio' ? `<h1>${esc(title)}</h1><audio src="${at}" controls preload="auto"></audio>`
    : text !== undefined ? `<article>${textOf(src, text)}</article>`
    : `<h1>${esc(title)}</h1><a data-open href="${at}">Open the paper</a>`
  return `${HEAD}<title>${esc(title)}</title><style>
:root{color-scheme:light dark;--g:#fff;--i:#18181b;--l:#e4e4e7}@media(prefers-color-scheme:dark){:root{--g:#141416;--i:#f4f4f5;--l:#333338}}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-content:center;justify-items:center;gap:20px;background:var(--g);color:var(--i);font:17px/1.55 system-ui,sans-serif;overflow-wrap:anywhere}
img,video{display:block;max-width:100vw;max-height:100vh;max-height:100dvh}audio{width:min(88vw,420px)}h1{margin:0;padding:0 20px;font-size:22px;line-height:1.25;text-align:center}
a{padding:12px 22px;border-radius:12px;background:var(--i);color:var(--g);text-decoration:none;font-weight:600}
body:has(article){display:block}article{box-sizing:border-box;max-width:680px;margin:0 auto;padding:28px 22px 60px}article h1{padding:0;font-size:28px;text-align:left}article h2{font-size:21px}pre{margin:0;overflow-x:auto;font:13px/1.5 ui-monospace,monospace}
</style></head><body>${it}${liveScript(v, nonce)}</body></html>`
}
