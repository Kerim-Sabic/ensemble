// The things a person does in a long chat while an agent writes, tried on a built app. Every value should be the same
// for the build before and the one after (except `loops`: endless animations the browser has to draw by itself).
//   node scripts/light90/bench.mjs before=.shots/before after=.shots/after --only feel
export async function feel({ js, door, cdp }) {
  const out = {}
  await js(`window.view = () => document.querySelector('[data-b]').closest('[data-view-scope]').parentElement; window.gap = () => { const v = view(); return Math.round(v.scrollHeight - v.scrollTop - v.clientHeight) }
    window.sum = () => { let n = 0, h = 0; for (const [k, l] of Object.entries(S().items)) if (k.startsWith('c_long:')) for (const i of l) { n++; const t = i.id + (i.kind === 'turn' ? '' : (i.output || i.text || '').length); for (let j = 0; j < t.length; j++) h = (h * 31 + t.charCodeAt(j)) | 0 } return n + ':' + h }`)
  out.rows = await js('return sum()')
  out.opensAtEnd = await js('return gap() < 90')
  await door('start', { ada: 'talk', helper0: 'step' })
  out.staysAtEnd = await js('const l = []; for (let i = 0; i < 12; i++) { await sl(200); l.push(gap()) } return l.every((x) => x < 90)')
  out.loops = await js(`return document.getAnimations().filter((a) => a.playState === 'running' && a.effect.getTiming().iterations === Infinity).length`)
  out.moving = await js(`const a = document.getAnimations().find((a) => a.animationName === 'turn'); const t = Number(a?.currentTime); await sl(400); const d = Number(a?.currentTime) - t; return d > 200 && d < 700`)
  out.staysWhereLeft = await js(`view().scrollTop -= 3000; await sl(600); const first = [...document.querySelectorAll('[data-b]')].find((e) => e.getBoundingClientRect().bottom > 200); const y = first.getBoundingClientRect().top; await sl(1500); return Math.abs(first.getBoundingClientRect().top - y) < 2`)
  out.selection = await js(`const p = [...document.querySelectorAll('[data-b] p')].find((e) => { const r = e.getBoundingClientRect(); return r.top > 150 && r.bottom < 700 }); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); const t = String(s); await sl(1500); return t.length > 10 && String(getSelection()) === t`)
  out.openedStep = await js(`const find = () => [...document.querySelectorAll('button[aria-expanded]')].find((e) => e.closest('[data-b]') && (!window.kept || e.closest('[data-b]').dataset.b === kept)); const b = find(); if (!b) return 'none'; window.kept = b.closest('[data-b]').dataset.b; const was = b.getAttribute('aria-expanded'); b.click(); await sl(300); const now = find().getAttribute('aria-expanded'); const at = view().scrollTop; view().scrollTop = at - 20000; await sl(500); const away = !find(); view().scrollTop = at; await sl(600); return [was !== now, away, find()?.getAttribute('aria-expanded') === now]`)
  out.jumpToLatest = await js(`const b = document.querySelector('[aria-label="Jump to latest"]'); if (!b) return 'no button'; b.click(); await sl(900); return [gap() < 90, !document.querySelector('[aria-label="Jump to latest"]')]`)
  await door('stop')
  await js('await sl(1500)')
  out.restsAfter = await js(`return document.getAnimations().filter((a) => a.effect.getTiming().iterations === Infinity && a.playState !== 'idle').length`)
  // A finished change far up, chosen in the chat's history: the row is found, drawn and marked.
  const before = await js('return view().scrollTop')
  await js(`S().setModal({ kind: 'history', chatId: 'c_long' }); await sl(800)`)
  out.toRow = await js(`const b = [...document.querySelectorAll('[role=dialog] button')].find((e) => /chat|reply|conversation/i.test(e.textContent + (e.title || '')) && !e.hasAttribute('aria-pressed')); if (!b) { S().setModal(null); return 'nothing to click: ' + [...document.querySelectorAll('[role=dialog] button')].map((e) => e.textContent).join('|').slice(0, 200) } const rows = [...document.querySelectorAll('[role=dialog] button[aria-pressed]')]; rows.at(-1)?.click(); await sl(300); [...document.querySelectorAll('[role=dialog] button')].find((e) => e.textContent === b.textContent && !e.hasAttribute('aria-pressed')).click(); await sl(900); const f = document.querySelector('.row-flash'); const r = f?.getBoundingClientRect(); return [!!f, !!r && r.bottom > 0 && r.top < 900]`)
  out.moved = (await js('return view().scrollTop')) !== before
  // Six other chats, one after the other, and back.
  await js(`for (let i = 0; i < 6; i++) { await S().openChat('c_more' + i); await sl(120) } await sl(5600)`)
  out.kept = await js('return Object.keys(S().loaded).length')
  await js(`await S().openChat('c_long', 'ada'); await sl(500)`)
  out.back = await js('return [sum().split(":")[0], gap() < 90, !!document.querySelector("[data-b]")]')
  await door('start', { ada: 'talk' })
  await js('await sl(1500)')
  out.goesOn = await js('return [gap() < 90, S().items["c_long:ada"].at(-1).streaming === true]')
  await door('stop')
  return out
}
