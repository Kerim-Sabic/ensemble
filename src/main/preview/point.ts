// The short scripts that run inside the page beside the chat. Each is written out as text and handed to the frame from
// the main process, so the page gets nothing it could call. What they return is the page's word: cleanPoint() cuts it.

/** The element a person means at a spot: the button and not the span inside it, the card when its padding was hit. `up` goes to what it sits in, that many times. `q`: the element with this selector instead, just as it is. */
export const POINT = String.raw`function(px,py,up,q){
const D=document,W=window,cs=e=>W.getComputedStyle(e);
let e=null;try{e=q?D.querySelector(q):D.elementFromPoint(px,py)}catch(x){}if(!e)return null;
const svg=!q&&e.closest('svg');if(svg&&svg!==e)e=svg;
const act=!q&&e.closest('button,a[href],input,select,textarea,summary,label,option,[role=button],[role=link],[role=tab],[role=menuitem],[role=switch],[role=checkbox],[contenteditable=true]');
const seen=s=>{const b=s.backgroundColor;return (b&&b!=='transparent'&&!/,\s*0\)$/.test(b))||s.backgroundImage!=='none'||parseFloat(s.borderTopWidth)>0||s.boxShadow!=='none'};
const big=n=>n&&n.querySelector('h1,h2,h3,h4,p,ul,table,img,video');
if(act&&act!==e&&!(act.tagName==='A'&&big(act)&&e!==act&&/^(H[1-6]|P|IMG|VIDEO|LI)$/.test(e.tagName)))e=act;
else if(!q){let n=0;while(e.parentElement&&n++<6&&/^(SPAN|B|STRONG|EM|I|U|S|SMALL|CODE|SUP|SUB|MARK|FONT|BR|WBR|TSPAN|TIME|ABBR)$/.test(e.tagName)){
const p=e.parentElement;if(p===D.body||p===D.documentElement)break;const s=cs(e);if(seen(s))break;
if(!/^(SPAN|B|STRONG|EM|I|U|S|SMALL|CODE|SUP|SUB|MARK|A|P|H[1-6]|LI|TD|TH|DT|DD|BLOCKQUOTE|FIGCAPTION|CAPTION|LEGEND|LABEL)$/.test(p.tagName)&&s.display!=='inline')break;
let words=0;for(const c of p.childNodes)if(c.nodeType===3&&c.data.trim())words=1;
if(!words&&!/^(P|H[1-6]|LI|TD|TH|DT|DD|FIGCAPTION|A)$/.test(p.tagName))break;e=p}}
for(let u=up|0,k=0;u>0&&k++<60&&e!==D.body&&e.parentElement&&e.parentElement!==D.documentElement;){const a=e.getBoundingClientRect(),b=(e=e.parentElement).getBoundingClientRect();if(Math.abs(a.width-b.width)+Math.abs(a.height-b.height)>2)u--}
const T=(n,max)=>{const w=D.createTreeWalker(n,4);let s='',c,k=0;while(k++<400&&s.length<max&&(c=w.nextNode())){const q=c.parentElement;if(q&&/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(q.tagName))continue;s+=c.data.slice(0,max)+' '}return s.replace(/\s+/g,' ').trim().slice(0,max)};
const A=(n,a)=>(n.getAttribute(a)||'').slice(0,200);
const E=W.CSS&&CSS.escape?s=>CSS.escape(s):s=>s.replace(/[^\w-]/g,'\\$&');
const one=q=>{try{const f=D.querySelectorAll(q);return f.length===1&&f[0]===e}catch(x){return false}};
const plain=s=>s.length<41&&/^[a-zA-Z][\w-]*$/.test(s)&&!/\d{4,}|^(css|sc|jsx|svelte|emotion|chakra|mui)-|^:|[a-f0-9]{8,}|__[A-Za-z0-9]{5,}$/.test(s);
const self=n=>{const t=n.tagName.toLowerCase();if(n.id&&plain(n.id))return '#'+E(n.id);for(const a of['data-testid','data-test','name']){const v=A(n,a);if(v&&v.length<50)return t+'['+a+'="'+v.replace(/["\\]/g,'\\$&')+'"]'}
const c=[...n.classList].filter(plain).slice(0,2);return t+c.map(k=>'.'+E(k)).join('')};
const nth=n=>{const p=n.parentElement;if(!p)return '';let i=0,m=0;for(const c of p.children)if(c.tagName===n.tagName){m++;if(c===n)i=m}return m>1?':nth-of-type('+i+')':''};
let sel='';
if(e===D.body||e===D.documentElement)sel=e.tagName.toLowerCase();else{
let q=self(e);if(one(q))sel=q;else{let tail=q+nth(e);if(one(tail))sel=tail;
let n=e.parentElement,k=0;while(!sel&&n&&n!==D.documentElement&&k++<12){const s=n===D.body?'body':self(n);
if(one(s+' '+q))sel=s+' '+q;else if(one(s+' > '+tail))sel=s+' > '+tail;else if(one(s+' '+tail))sel=s+' '+tail;
else if(k<11){tail=(n===D.body?s:s+nth(n))+' > '+tail;if(one(tail))sel=tail}n=n.parentElement}}
if(!sel||sel.length>300){let t='',n=e;while(n&&n!==D.body){t=n.tagName.toLowerCase()+nth(n)+(t?' > '+t:'');if(n.id&&plain(n.id)){t=t.replace(/^[^ ]+/,'#'+E(n.id));break}n=n.parentElement}if(n===D.body)t='body > '+t;sel=t}}
if(sel.length>300||!one(sel)&&e!==D.body&&e!==D.documentElement)sel='';
const t=e.tagName.toLowerCase(),role=A(e,'role'),ty=(e.type||'')+'';
const N={a:'link',button:'button',img:'picture',picture:'picture',svg:'icon',video:'video',audio:'sound',canvas:'drawing',iframe:'frame',nav:'menu',header:'top bar',footer:'footer',main:'main part',section:'section',article:'card',aside:'side part',form:'form',label:'label',select:'choice',textarea:'text box',ul:'list',ol:'list',li:'list item',table:'table',td:'cell',th:'cell',tr:'row',p:'text',blockquote:'quote',summary:'heading',figure:'figure',figcaption:'caption',hr:'line',body:'page',html:'page',dialog:'dialog'};
const s=cs(e),r=e.getBoundingClientRect();
let name=/^h[1-6]$/.test(t)?'heading':t==='input'?(/^(button|submit|reset)$/.test(ty)?'button':/^(checkbox|radio)$/.test(ty)?'tick box':ty==='range'?'slider':'text box'):role==='button'?'button':role==='link'?'link':N[t]||'';
if(t==='a'&&seen(s)&&!big(e))name='button';
if(t==='svg'&&r.width>72&&r.height>72)name='picture';
if((!name||/^(section|figure)$/.test(name))&&r.width<innerWidth*.98&&/url\(/.test(s.backgroundImage)&&!T(e,3)&&!e.querySelector('img,video,button,input'))name='picture';
if(!name)name=e.childElementCount===0||/^(span|strong|em|b|i|small|code)$/.test(t)?(T(e,3)?(seen(s)?'badge':'text'):'box'):/card|tile|plan|panel/i.test(e.className&&e.className.baseVal===undefined?e.className:'')||(seen(s)&&r.width<innerWidth*.7)?'card':'section';
const text=A(e,'alt')||(/^(input|textarea)$/.test(t)?A(e,'placeholder')||(name==='button'?A(e,'value'):''):'')||T(e,400)||A(e,'aria-label')||A(e,'title');
const trail=[];let n=e.parentElement,k=0;while(n&&n!==D.documentElement&&k++<40&&trail.length<4){const g=n.tagName.toLowerCase();let w='';
const own=A(n,'aria-label');if(own)w=own.slice(0,40);else if(/^(section|article|aside|form|dialog|fieldset|li)$/.test(g)||/card|section|plan|hero|panel/i.test((n.getAttribute('class')||''))){const h=n.querySelector('h1,h2,h3,h4,legend');if(h&&h!==e&&!e.contains(h))w=T(h,40)}
if(!w&&/^(main|nav|header|footer|aside|form|dialog)$/.test(g))w=g==='main'?'main':N[g]||g;
if(w&&w!==trail[0])trail.unshift(w);n=n.parentElement}
const st={};for(const p of['color','background-color','font-size','font-weight','padding','border-radius','gap']){let v=s.getPropertyValue(p);if(v==='rgba(0, 0, 0, 0)')v='transparent';if(v&&v!=='normal'&&!(p==='gap'&&!/flex|grid/.test(s.display)))st[p]=v}
if(name==='picture'){const v=s.getPropertyValue('object-view-box');if(v&&v!=='none')st['object-view-box']=v}
// A few grey levels of the picture itself: the same file with something else in it is known by that.
let print='';if(t==='img'&&e.complete&&e.naturalWidth)try{const K=Symbol.for('ensemble.print');let m=W[K];if(!m){m=new WeakMap();Object.defineProperty(W,K,{value:m,configurable:true})}const had=m.get(e);
if(had&&had.src===e.currentSrc)print=had.v;else{const c=new OffscreenCanvas(24,24).getContext('2d',{willReadFrequently:true});c.drawImage(e,0,0,24,24);let h=2166136261;for(const b of c.getImageData(0,0,24,24).data)h=Math.imul(h^b,16777619);print=(h>>>0).toString(16);m.set(e,{src:e.currentSrc,v:print})}}catch(x){}
const o=e.cloneNode(false);let html=(o.outerHTML||'').slice(0,600);const z=html.lastIndexOf('</');if(z>0)html=html.slice(0,z);
return{box:{x:r.x,y:r.y,w:r.width,h:r.height},tag:t,name,text,selector:sel,trail:trail.join(' › '),styles:st,html,print}}`

/** Where these elements are now, in the page's own view. Null for one that is gone or not drawn. */
export const WHERE = String.raw`function(q){return q.map(s=>{try{const r=document.querySelector(s).getBoundingClientRect();return r.width||r.height?{x:r.x,y:r.y,w:r.width,h:r.height}:null}catch(x){return null}})}`

/** Tells the window, at most once a frame, that the page was read or that things on it moved, so pins stay on their elements. */
export const TELL = String.raw`function(){const r=document.documentElement;let w=0;
const say=k=>parent.postMessage({ensemblePreview:1,kind:k,scroll:{x:scrollX,y:scrollY},page:{w:r.scrollWidth,h:r.scrollHeight}},'*');
const moved=()=>{if(w)return;w=1;requestAnimationFrame(()=>{w=0;say('moved')})};
addEventListener('scroll',moved,{passive:true,capture:true});addEventListener('resize',moved,{passive:true});
for(const k of['transitionend','animationend','toggle'])addEventListener(k,moved,{passive:true,capture:true});
const o=new ResizeObserver(moved);o.observe(r);if(document.body)o.observe(document.body);
let t=0;new MutationObserver(()=>{if(!t)t=setTimeout(()=>{t=0;moved()},150)}).observe(r,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','open','hidden']});say('ready')}`

/** Moves the page, or the part of it that scrolls when the page itself does not. */
export const SCROLL = String.raw`function(x,y){const r=document.scrollingElement||document.documentElement;
const can=n=>{const o=getComputedStyle(n);return(n.scrollHeight>n.clientHeight+1&&/auto|scroll|overlay/.test(o.overflowY))||(n.scrollWidth>n.clientWidth+1&&/auto|scroll|overlay/.test(o.overflowX))};
if(r.scrollHeight>r.clientHeight+1||r.scrollWidth>r.clientWidth+1){scrollBy({left:x,top:y,behavior:'instant'});return}
let n=document.elementFromPoint(innerWidth/2,innerHeight/2);while(n&&!can(n))n=n.parentElement;
if(n)n.scrollBy({left:x,top:y,behavior:'instant'})}`

/** Styles and words tried on the page only. Each call starts from how the element was; null leaves it that way. */
export const TRY = String.raw`function(q,c){const K=Symbol.for('ensemble.tried');let m=window[K];if(!m){m=new Map();Object.defineProperty(window,K,{value:m,configurable:true})}
let e;try{e=document.querySelector(q)}catch(x){return false}
const back=k=>{const o=m.get(k);if(!o)return;if(o.style===null){k.getAttribute('style');k.removeAttribute('style')}else k.setAttribute('style',o.style);if(o.node&&o.node.data!==undefined)o.node.data=o.text;else if(o.text!==undefined&&o.attr)k.setAttribute(o.attr,o.text);if(o.src!==undefined){o.src===null?k.removeAttribute('src'):k.setAttribute('src',o.src);if(o.srcset)k.setAttribute('srcset',o.srcset)}m.delete(k)};
if(!e){for(const k of[...m.keys()])if(!k.isConnected)m.delete(k);return false}
back(e);if(!c)return true;const o={style:e.getAttribute('style')};m.set(e,o);
if(c.picture&&e.tagName==='IMG'){o.src=e.getAttribute('src');o.srcset=e.getAttribute('srcset');e.removeAttribute('srcset');
e.addEventListener('error',()=>{if(m.get(e)===o){o.src===null?e.removeAttribute('src'):e.setAttribute('src',o.src);o.src=undefined}},{once:true});e.src=c.picture}
for(const[p,v]of Object.entries(c.styles||{}))e.style.setProperty(p,v,'important');
if(c.words!==null&&c.words!==undefined){if(/^(INPUT|TEXTAREA)$/.test(e.tagName)){o.attr=/^(button|submit|reset)$/.test(e.type)?'value':'placeholder';o.text=e.getAttribute(o.attr)||'';e.setAttribute(o.attr,c.words)}
else{const w=document.createTreeWalker(e,4);let b=null,n;while(n=w.nextNode()){if(/^(SCRIPT|STYLE)$/.test(n.parentElement.tagName))continue;if(!b||n.data.trim().length>b.data.trim().length)b=n}
if(!b){b=document.createTextNode('');e.appendChild(b)}o.node=b;o.text=b.data;b.data=c.words}}return true}`

/** New styles in place of the old ones, without reading the page again. False when one of the files is not linked by the page itself. */
export const RESTYLE = String.raw`function(files){const L=[...document.querySelectorAll('link[rel~=stylesheet][href]')].filter(l=>{try{return new URL(l.href).host===location.host}catch(e){return false}});
const at=l=>decodeURIComponent(new URL(l.href).pathname).toLowerCase();const hit=new Set();
for(const f of files){const l=L.filter(x=>('/'+f.toLowerCase()).endsWith(at(x)));if(!l.length)return false;l.forEach(x=>hit.add(x))}
for(const l of hit){const n=l.cloneNode();const u=new URL(l.href);u.searchParams.set('v',Date.now().toString(36));n.href=u.href;n.onload=()=>l.remove();n.onerror=()=>n.remove();l.after(n)}return true}`

/** After a reload the page stands where it stood, also when its pictures arrive late. */
export const KEEP_SCROLL = String.raw`function(x,y){const r=document.documentElement,b=r.style.scrollBehavior;let n=0,off=0;const stop=()=>{off=1};
for(const k of['wheel','touchstart','keydown','pointerdown'])addEventListener(k,stop,{once:true,passive:true,capture:true});
const go=()=>{if(off)return;r.style.scrollBehavior='auto';scrollTo(x,y);r.style.scrollBehavior=b;if(!b&&!r.getAttribute('style'))r.removeAttribute('style');if(Math.abs(scrollY-y)>2&&n++<20)setTimeout(go,60)};go();addEventListener('load',go,{once:true})}`

/**
 * A pressed link to elsewhere is told to the window, which shows its address and asks before the person's browser opens
 * it (result/guard.ts). Nothing else gets out: no window.open, no form. A link meant for a new tab stays in the frame
 * when it is the page's own.
 */
export const LINKS = String.raw`function(){const away=h=>{try{const u=new URL(h,document.baseURI);return /^https?:$/.test(u.protocol)&&u.origin!==location.origin?u.href:null}catch(e){return null}};
const go=e=>{const a=e.composedPath().find(n=>/^(A|AREA)$/.test(n.tagName||'')&&n.href);if(!a||e.defaultPrevented)return;const u=away(a.href);
if(u){e.preventDefault();if(!e.isTrusted)return;const r=a.getBoundingClientRect(),k=!e.detail;parent.postMessage({ensemblePreview:1,kind:'link',url:u,x:k?r.x+r.width/2:e.clientX,y:k?r.bottom:e.clientY},'*')}
else if(a.target&&a.target!=='_self')a.target='_self'};
addEventListener('click',go);addEventListener('auxclick',e=>{if(e.button===1)go(e)});
document.addEventListener('submit',e=>{const f=e.target;if(f&&f.target&&f.target!=='_self')f.target='_self'},true);
window.open=h=>{try{if(h&&!away(h))location.href=h}catch(e){}return null}}`

/** Says that the person pressed inside the page, in it and in every frame it holds: only then may it have the keyboard. */
export const PRESS = String.raw`function(){addEventListener('pointerdown',e=>{if(e.isTrusted)top.postMessage({ensemblePreview:1,kind:'press'},'*')},{capture:true,passive:true})}`
