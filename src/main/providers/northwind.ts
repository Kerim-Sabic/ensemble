/** Interactive result of the demo's design contest. No network or external assets. */
export const WINNER_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Northwind · Weekly planning</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.4 system-ui,sans-serif}
button{font:inherit;color:inherit;cursor:pointer;border:0;background:transparent;padding:0}
button:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
[hidden]{display:none!important}
main{max-width:1100px;margin:auto;padding:0 22px 16px}
header,.brand,.hero,.price,.billing,.toggle,.days,.ticket{display:flex;align-items:center}
header,.price,.ticket{justify-content:space-between}
header{height:59px;padding:0 5px}
.brand{font-size:19px;letter-spacing:-.045em;font-weight:710;gap:7px}
.brand svg{width:27px;height:27px}
.use{font-size:13px;font-weight:590;display:flex;align-items:center;gap:7px}
.use svg{width:16px;height:16px}
.use:hover{text-decoration:underline}
.hero{position:relative;isolation:isolate;border-radius:22px;overflow:hidden;height:320px;background:#fff0d6;color:#092f3a}
.land{position:absolute;z-index:-1;right:0;bottom:0;height:100%;width:100%;background:linear-gradient(120deg,#fff1d7 25%,#ffdfb2 100%)}
.light{transform-origin:707px 133px;transition:transform .6s}
.year .light{transform:translateY(24px)}
.glider{transform-origin:776px 99px;animation:lift .85s cubic-bezier(.2,.9,.3,1) both;transition:translate .58s ease-in-out}
.year .glider{translate:13px -7px}
@keyframes lift{from{opacity:0;transform:translate(-70px,28px) rotate(6deg)}to{opacity:1;transform:none}}
.intro{padding:0 0 0 4.5%;width:55%}
h1{font:normal clamp(43px,6.2vw,64px)/.95 Georgia,serif;letter-spacing:-.065em;margin:0}
.intro p{max-width:30ch;font-size:15px;line-height:1.37;letter-spacing:-.017em;margin:16px 0 21px}
.primary{color:#fff;background:#073946;border-radius:999px;padding:11px 19px;font-weight:600;display:inline-flex;align-items:center;gap:18px}
.primary:hover{background:#0b5263}
.hero :focus-visible{outline-color:#005f68}
.price{padding:22px 8px 5px;gap:18px}
.plan{font-size:17px;font-weight:660;letter-spacing:-.028em}
.desc{font-size:13px;color:var(--ink-2);margin-top:3px}
.billing{gap:22px}
.summary{text-align:right;min-width:160px}
.amount{font-size:22px;font-weight:700;letter-spacing:-.02em}
.amount small{font-size:12px;color:var(--ink-2);font-weight:500}
.save{display:block;color:var(--ink-2);font-size:12px;font-weight:500}
.toggle{display:inline-flex;background:var(--surface);border:1px solid var(--line);border-radius:999px;padding:3px}
.toggle button{color:var(--ink-2);font:600 13px system-ui;padding:8px 15px;border-radius:999px}
.toggle button[aria-pressed="true"]{background:var(--bg);color:var(--ink)}
.toggle button:hover{color:var(--ink)}
.toggle button[aria-pressed=true]{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ink) 10%,transparent),0 1px 3px #0002}
.week{width:54%;padding:5px 4.5%;position:relative}
.ticket{margin-bottom:13px}
.ticket strong{font:normal 29px/1.22 Georgia,serif;letter-spacing:-.05em}
.ticket button{font-size:13px;text-decoration:underline;text-underline-offset:3px;padding:5px 0 5px 8px}
.days{gap:2px;justify-content:space-between;border-bottom:1px solid #0e364828;padding-bottom:10px}
.days button{padding:7px 2px;border-radius:20px;flex:1;font-size:13px}
.days button[aria-pressed=true]{color:white;background:#073946}
#agenda p{margin:10px 0;display:flex;gap:8px;font-size:14px;font-weight:550}
#agenda time{font-variant-numeric:tabular-nums;color:#366265;min-width:43px;font-weight:450}
@media(max-width:780px){.desc{display:none}.intro p{font-size:14px;max-width:27ch}.week{padding-left:3.5%}.ticket strong{font-size:24px}.billing{gap:11px}.price{gap:6px}.plan{font-size:15px}.hero{height:300px}}
@media(max-width:610px){
 main{padding:0 12px 13px}
 header{height:52px}
 .hero{min-height:332px;height:auto;align-items:flex-start}
 .land{height:205px;width:606px;bottom:-12px;right:-29px;mask-image:linear-gradient(transparent,black 16%);background:#fff0d6}
 .intro{width:100%;padding:24px 18px 130px}
 .intro p{font-size:14px;margin:13px 0 15px}
 .primary{font-size:13px;padding:9px 14px}
 h1{font-size:clamp(34px,9.8vw,46px)}
 .price{padding:15px 3px 0}
 .plan{display:none}.billing{justify-content:space-between;width:100%;gap:4px}.summary{text-align:left;min-width:0}
 .toggle button{font-size:12px;padding:8px 9px}
 .week{width:100%;padding:22px 18px 130px}
 .hero:has(.week:not([hidden])) .land{bottom:-66px}
}
@media(max-width:365px){.land{bottom:-33px}.billing{flex-wrap:wrap;justify-content:center;gap:10px}.summary{text-align:center;width:100%}.brand{font-size:16px}.use{font-size:12px}}
@media(prefers-reduced-motion:reduce){.glider,.light{transition:none;animation:none}}
</style></head>
<body><main>
<header>
  <div class="brand">
    <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M1 12 31 3 19 29 13 18Z" fill="#fc5a37"/><path d="M13 18 31 3 16 20 9 24Z" fill="#a93621"/></svg>
    Northwind
  </div>
  <button type="button" class="use" id="use">Use this design <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg></button>
</header>
<section class="hero" aria-label="Northwind planner">
  <svg class="land" aria-hidden="true" viewBox="0 0 920 320" preserveAspectRatio="xMaxYMax meet">
    <defs>
      <linearGradient id="sky" x2="0.75" y2="1"><stop stop-color="#fa5726"/><stop offset="1" stop-color="#ffbd6a"/></linearGradient>
      <linearGradient id="ice" x2="0.92" y2=".45"><stop stop-color="#a6d6c9"/><stop offset="1" stop-color="#4d9fa3"/></linearGradient>
      <linearGradient id="rock" x2=".2" y2=".94"><stop stop-color="#18758a"/><stop offset="1" stop-color="#043b55"/></linearGradient>
      <linearGradient id="ridge" x2=".76" y2="1"><stop stop-color="#0d5367"/><stop offset="1" stop-color="#042c45"/></linearGradient>
    </defs>
    <circle cx="707" cy="133" r="111" class="light" fill="url(#sky)"/>
    <path fill="#fffae8" d="M429 105h87l16-9 13 2 15-6 6 5 16 1 8 4 34 3H429Zm408 8h83V96l-19 7-22-1-17 8Z"/>
    <path fill="url(#ice)" d="M274 320 400 252l37-9 109-71 24-3 24-25 11 8 32-39 26 21 19-1 22 22 15 7 36 40 110-60 55 34v144Z"/>
    <path fill="#fdf3d7" d="m474 221 72-49 24-3 24-25 11 8 32-39 26 21 19-1 22 22-32-10 4 15-23-11-16-36-8 31-13 9 8-17-24 27-10-10-22 35-5-7-16 19 4-19Z"/>
    <path fill="#29838d" d="M326 320 494 237l79-18 54-41 13-3 15-19 14 12 16-5 34 14 21 43 180-51v151Z"/>
    <path fill="url(#rock)" d="M347 320 490 281l76-38 43 3 73-46 38-4 48-42 25-15 17-20 49 41 38 4 23 18v138Z"/>
    <path fill="#fff2d0" d="m511 273 55-30 43 3 73-46 38-4 49-43 24-14 17-20-11 25 2 10-19 13 6-12-42 35 4 3-45 10 28-3-52 27 4-9-26 15-19 2-24 21-13-4-7 5-19-8Z"/>
    <path fill="#063953" d="m810 119 49 41 38 4 23 18v94l-89-48-62 7 32-21-18-1 22-34-8-8 17-12Z"/>
    <path fill="#ffedc4" d="m810 119 51 40 36 5 23 18-25-11-25 1-12-7 2 10-22-15-4 7-17-27-2 12Z"/>
    <path fill="url(#ridge)" d="M533 320 696 253l32-21 26 2 53-27 26 3 43-17 44 12v115Z"/>
    <path fill="#28798a" d="m619 320 94-64 41-22 53-27 26 3 43-17-14 17-41 8-20 19-28-4-36 24 28-6-80 42Z"/>
    <path fill="#fff1cd" d="m653 291 44-37 31-22 26 2 53-27 26 3 43-17-19 11-17 9-26 2-19 10-31 8-25 12-13-4Z"/>
    <path fill="#05283c" d="M752 320q70-45 106-46l62-33v79Z"/>
    <path d="M374 333c59-53 161-62 112-126-55-72-72 35 35-18S633 61 747 75" fill="none" stroke="#a7523b" stroke-width="2.25" stroke-linecap="round" stroke-dasharray="1 8"/>
    <g class="glider">
      <path fill="#ff4622" d="m689 63 161-34-83 71-41-22Z"/>
      <path fill="#ad240b" d="m726 78 124-49-104 58-20 21Z"/>
      <path fill="#f5260c" d="m741 85 109-56-83 71Z"/>
      <path fill="#741e12" d="m741 85-15 23 26-16Z"/>
    </g>
  </svg>
  <div class="intro" id="intro">
    <h1>Plan the week<br>in five minutes.</h1>
    <p>Give every task a place.<br>Keep a little space for yourself.</p>
    <button class="primary" id="preview" aria-controls="week" aria-expanded="false">Preview a week <span aria-hidden="true">→</span></button>
  </div>
  <div class="week" id="week" hidden>
    <div class="ticket"><strong>Sample week</strong><button id="back">Back</button></div>
    <div class="days" role="group" aria-label="Day of the week">
      <button aria-pressed="true">Mon</button><button aria-pressed="false">Tue</button><button aria-pressed="false">Wed</button><button aria-pressed="false">Thu</button><button aria-pressed="false">Fri</button>
    </div>
    <div id="agenda" aria-live="polite"></div>
  </div>
</section>
<section class="price" aria-label="Northwind pricing">
  <div><div class="plan">Northwind Pro</div><div class="desc">A calmer calendar for one.</div></div>
  <div class="billing">
    <div class="summary" aria-live="polite" aria-atomic="true"><span class="amount" id="amt">$12<small> / month</small></span><span class="save" id="save">Billed monthly</span></div>
    <div class="toggle" role="group" aria-label="Billing frequency"><button id="m" aria-pressed="true">Monthly</button><button id="y" aria-pressed="false">Yearly</button></div>
  </div>
</section>
</main>
<script>
const byId=id=>document.getElementById(id);
function set(yearly){
  byId('m').setAttribute('aria-pressed',String(!yearly));
  byId('y').setAttribute('aria-pressed',String(yearly));
  byId('amt').firstChild.nodeValue=yearly?'$10':'$12';
  byId('save').textContent=yearly?'$120 yearly · Save $24':'Billed monthly';
  document.body.classList.toggle('year',yearly);
}
byId('m').onclick=()=>set(false);
byId('y').onclick=()=>set(true);
byId('use').onclick=()=>ensemble.propose('Use version B');
const weekPlan=[
  ['Plan the week','Sketch a storyboard','Walk by the river'],
  ['Record the voiceover','Edit the first cut','Swim outdoors'],
  ['Review with the team','Mix the soundtrack','Pick up fresh bread'],
  ['Check the captions','Export the film','Meet a friend'],
  ['Publish the film','Write a recap','Leave early']
];
const days=Array.from(document.querySelectorAll('.days button'));
function selectDay(index){
  days.forEach((d,i)=>d.setAttribute('aria-pressed',String(i===index)));
  byId('agenda').replaceChildren(...weekPlan[index].map((task,i)=>{
    const p=document.createElement('p'),clock=document.createElement('time');
    clock.textContent=['09:00','11:30','15:00'][i];p.append(clock,task);return p;
  }));
}
days.forEach((d,i)=>d.onclick=()=>selectDay(i));selectDay(0);
function showWeek(on){
  byId('intro').hidden=on;byId('week').hidden=!on;
  byId('preview').setAttribute('aria-expanded',String(on));
  (on?days.find(d=>d.getAttribute('aria-pressed')==='true'):byId('preview')).focus();
}
byId('preview').onclick=()=>showWeek(true);byId('back').onclick=()=>showWeek(false);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!byId('week').hidden)showWeek(false)});
</script>
</body></html>`
