// The scripted team's three versions of a made-up café's start page. The second comes with a price that lies on its
// neighbour, so the demo and the checks show the app finding it and having it repaired before the person sees any.
const HEAD = (css: string): string => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Café Tern</title><style>*{box-sizing:border-box;margin:0}img,svg{display:block;max-width:100%}${css}</style></head><body>`
const HOURS = [['Tuesday to Friday', '7:30 to 17:00'], ['Saturday and Sunday', '9:00 to 16:00'], ['Monday', 'closed']]
const MENU = [['Filter coffee', '2.80'], ['Cappuccino', '3.60'], ['Cinnamon knot', '3.20'], ['Soup of the day', '6.50'], ['Breakfast plate', '11.80']]
const rows = (list: string[][]): string => list.map(([a, b]) => `<li><span>${a}</span><b>${b}</b></li>`).join('')

const one = `${HEAD(`body{background:#f3ead9;color:#2b1d12;font:18px/1.55 Georgia,serif}main{max-width:1120px;margin:auto;padding:64px 32px}h1{font-size:clamp(56px,11vw,150px);line-height:.95;font-weight:400;letter-spacing:-.03em}.say{max-width:32em;margin:28px 0 44px;font-size:21px}section{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:48px;border-top:2px solid;padding-top:28px}h2{font-size:15px;letter-spacing:.02em;margin-bottom:12px;color:#8a3b12}ul{list-style:none;padding:0}li{display:flex;justify-content:space-between;gap:16px;padding:7px 0;border-bottom:1px solid #d9c9ac}b{font-weight:400}`)}<main><h1>Café Tern</h1><p class="say">On the corner of Harbour Lane, by the tram stop. The bread comes from two doors along.</p><section><div><h2>Open</h2><ul>${rows(HOURS)}</ul></div><div><h2>From the counter</h2><ul>${rows(MENU)}</ul></div></section></main></body></html>`

export const LAPS = '.cards .price{margin-top:-30px}'
const two = `${HEAD(`body{background:#12302b;color:#f2f6ef;font:17px/1.5 'Segoe UI',system-ui,sans-serif}main{max-width:1180px;margin:auto;padding:48px 32px 80px}h1{font-size:26px}.now{font-size:clamp(40px,7vw,92px);line-height:1.04;font-weight:700;letter-spacing:-.03em;margin:72px 0 24px;max-width:12em}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:14px;margin-top:56px}.cards div{padding:22px;border-radius:16px;background:#1d463f}.cards p{font-size:18px}.cards .price{font-size:34px;font-weight:700;color:#ffd27a}${LAPS}`)}<main><h1>Café Tern</h1><p class="now">Open today until five. Come by.</p><p>Harbour Lane 8. Tuesday to Friday 7:30 to 17:00, Saturday and Sunday 9:00 to 16:00, closed on Monday.</p><div class="cards">${MENU.map(([a, b]) => `<div><p>${a}</p><p class="price">${b}</p></div>`).join('')}</div></main></body></html>`

const three = `${HEAD(`body{background:#fff;color:#141414;font:17px/1.5 'Trebuchet MS',Verdana,sans-serif}.top{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));min-height:640px}.pic{background:#e4572e;display:grid;place-items:center;padding:40px}.words{padding:64px 48px;align-self:center}h1{font-size:clamp(44px,6vw,76px);line-height:1;color:#e4572e}h2{font-size:20px;margin:34px 0 6px}ul{list-style:none;padding:0}li{display:flex;justify-content:space-between;gap:16px;max-width:24em;padding:4px 0}`)}<div class="top"><div class="pic"><svg width="360" viewBox="0 0 360 300" aria-hidden="true"><path d="M50 90h200v90a90 90 0 0 1-90 90h-20a90 90 0 0 1-90-90z" fill="#fff"/><path d="M250 115h30a40 40 0 0 1 0 80h-34" fill="none" stroke="#fff" stroke-width="20"/><path d="M110 60c-14-20 14-30 0-50M170 60c-14-20 14-30 0-50" fill="none" stroke="#ffd9c9" stroke-width="10" stroke-linecap="round"/></svg></div><div class="words"><h1>Café Tern</h1><p>A cup, a cinnamon knot and a seat by the window. Harbour Lane 8, by the tram stop.</p><h2>Open</h2><ul>${rows(HOURS)}</ul><h2>From the counter</h2><ul>${rows(MENU)}</ul></div></div></body></html>`

export const DEMO_WAYS = {
  title: 'Start page for Café Tern',
  name: 'index.html',
  first: ['The name first, as large as a shop sign', 'Whether it is open now comes first', 'The cup comes first, in one strong colour'],
  pages: `===VERSION 1===\n${one}\n===VERSION 2===\n${two}\n===VERSION 3===\n${three}`,
}
export const DEMO_WAYS_FIX = { fix: [{ version: 2, changes: [{ find: LAPS, replace: '' }] }] }
/** The first, with the colours of the third. */
export const DEMO_WAYS_MIX = (n: number) => ({
  first: ['The large name of the first, in the colours of the third'],
  fix: [{ version: n, from: 1, changes: [{ find: 'background:#f3ead9;color:#2b1d12', replace: 'background:#fff;color:#141414' }, { find: 'letter-spacing:-.03em}.say', replace: 'letter-spacing:-.03em;color:#e4572e}.say' }, { find: 'color:#8a3b12', replace: 'color:#e4572e' }] }],
})
