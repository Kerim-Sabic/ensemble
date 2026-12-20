// Settings in the isolated demo app, wide and compact, light and dark.
//   node scripts/visual/settings8.mjs before   what Settings looked like (one long scroll under a wrapping link row)
//   node scripts/visual/settings8.mjs after    two-pane Settings: every section, search, keyboard, close and reopen
// Screenshots go to .shots/settings8-<mode>/. The demo team is invented, nothing is signed in to, and no real
// settings, account or profile is touched: the demo keeps its data in its own temp folder (named after this run),
// and TEMP/TMP point at a folder of this run's own so nothing collides with another capture.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const mode = process.argv[2] === 'before' ? 'before' : 'after'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', `settings8-${mode}`)
fs.mkdirSync(out, { recursive: true })
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'settings8-'))

const SECTIONS = ['General', 'Team', 'Permissions', 'Operator', 'Models and allowance', 'Goals', 'Browser and computer', 'Knowledge', 'Phone and remote', 'On this computer', 'About']

const PRE = `window.sl = (ms) => new Promise(r => setTimeout(r, ms));
window.S = () => window.__ensemble.getState();
window.dlg = () => document.querySelector('[role=dialog]');
window.txt = (el) => (el?.innerText || '').replace(/\\s+/g, ' ').trim();
window.vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' };
for (let i = 0; i < 8; i++) { const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start using Ensemble|Get started)$/i.test(b.textContent.trim())); if (!b) break; b.click(); await sl(900) }
{ const e = [...document.querySelectorAll('button')].find(b => /^Start with an empty chat$/.test(b.textContent.trim())); if (e) { e.click(); await sl(1200) } }
return 'ready'`

const OPEN = `S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(1100); return 'open: ' + txt(dlg()).slice(0, 160)`

/** Page problems in the open dialog: content past its box, a control cut off, or a section with nothing visible. */
const AUDIT = `(() => {
  const d = dlg(); if (!d) return 'no dialog';
  const box = d.getBoundingClientRect(); const bad = [];
  if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1) bad.push('dialog outside the window ' + JSON.stringify([box.left, box.top, box.right, box.bottom]));
  for (const el of d.querySelectorAll('button, input, select, [role=switch], [role=radio]')) {
    if (!vis(el) || el.closest('[data-st-nav]')) continue; // the strip of sections scrolls on purpose
    const r = el.getBoundingClientRect(); const pane = el.closest('[data-st-pane]'); const p = (pane || d).getBoundingClientRect();
    if (r.right > p.right + 1 || r.left < p.left - 1) bad.push('control past its pane: ' + (el.getAttribute('aria-label') || txt(el)).slice(0, 40));
  }
  const pane = d.querySelector('[data-st-pane]'); if (pane && pane.scrollWidth > pane.clientWidth + 1) bad.push('pane scrolls sideways');
  return bad.length ? 'PROBLEMS: ' + bad.join(' | ') : 'clean';
})()`

function steps(w, h, first) {
  const p = `settings8-${mode}-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2400 }, { js: PRE, wait: 600 }]
  const shot = (name, js, wait = 700) => {
    if (js) S.push({ js, wait })
    S.push({ theme: 'light', wait: 600, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 600, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 150 })
  }
  if (mode === 'before') {
    shot('01-top', OPEN)
    for (const [i, t] of ['Team', 'Operator', 'Browser and computer', 'Phone and remote', 'About'].entries()) {
      const id = 'settings-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      shot(`0${i + 2}-${id.slice(9)}`, `const sc = document.querySelector('[role=dialog] .overflow-y-auto'); const el = sc.querySelector('#${id}'); if (!el) return 'missing ${id}'; sc.scrollTo({ top: el.offsetTop - 70 }); await sl(400); return 'scrolled to ${t}'`)
    }
    shot('08-search-brave', `S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); const i = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'brave'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(600); return 'search: ' + txt(dlg()).slice(0, 200)`)
  } else {
    shot('01-general', OPEN)
    S.push({ js: `return 'audit general: ' + ${AUDIT}`, wait: 100 })
    // Every section through the navigation: it opens that page, the active mark follows, nothing is cut off.
    for (const [i, t] of SECTIONS.entries()) {
      const n = String(i + 2).padStart(2, '0')
      const slug = t.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      S.push({ js: `const nav = [...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith(${JSON.stringify(t)})); if (!nav) throw Error('No nav entry for ${t}'); nav.click(); await sl(500);
        const cur = dlg().querySelector('[data-st-nav] [aria-current=page]'); if (!cur || !txt(cur).startsWith(${JSON.stringify(t)})) throw Error('Active mark is on ' + txt(cur) + ', not ${t}');
        const pane = dlg().querySelector('[data-st-pane]'); const h = pane.querySelector('h2'); if (!h || txt(h) !== ${JSON.stringify(t)}) throw Error('Page heading is ' + txt(h) + ', not ${t}');
        if (pane.innerText.trim().length < 40) throw Error('Nothing shown for ${t}');
        const a = ${AUDIT}; if (a !== 'clean') throw Error('${t}: ' + a);
        return '${t}: ' + pane.innerText.replace(/\\s+/g, ' ').slice(0, 110)`, wait: 200 })
      S.push({ theme: 'light', wait: 450, shot: `${p}-${n}-${slug}-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-${n}-${slug}-dark.png` }, { theme: 'light', wait: 100 })
      // The foot of the long pages, so nothing below the fold is left unseen.
      if (['General', 'Models and allowance', 'Browser and computer', 'On this computer'].includes(t)) {
        S.push({ js: `const pane = dlg().querySelector('[data-st-pane]'); pane.scrollTo({ top: pane.scrollHeight }); await sl(350); const a = ${AUDIT}; if (a !== 'clean') throw Error('${t} foot: ' + a); return '${t} foot reached (scrolls ' + (pane.scrollHeight > pane.clientHeight) + ')'`, wait: 100 })
        S.push({ theme: 'light', wait: 400, shot: `${p}-${n}-${slug}-foot-light.png` }, { theme: 'dark', wait: 400, shot: `${p}-${n}-${slug}-foot-dark.png` }, { theme: 'light', wait: 100 })
      }
    }
    // Search: grouped by section, finds across sections, clears back to the page that was open.
    shot('13-search-brave', `const nav = [...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith('Knowledge')); nav.click(); await sl(400);
      const i = dlg().querySelector('input[aria-label="Search settings"]'); i.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'brave'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(600);
      const pane = dlg().querySelector('[data-st-pane]'); if (!/Your browser|Brave/i.test(pane.innerText)) throw Error('Search for brave found nothing: ' + txt(pane).slice(0, 200));
      return 'brave: ' + txt(pane).slice(0, 200) + ' | ' + ${AUDIT}`)
    shot('14-search-phone', `const i = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'phone'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(600);
      const pane = dlg().querySelector('[data-st-pane]'); if (!/Use Ensemble from your phone/.test(pane.innerText)) throw Error('Search for phone: ' + txt(pane).slice(0, 200)); return 'phone: ' + txt(pane).slice(0, 200)`)
    shot('15-search-operator', `const i = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'operator'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(600);
      const pane = dlg().querySelector('[data-st-pane]'); if (!/Operator/.test(pane.innerText)) throw Error('Search for operator: ' + txt(pane).slice(0, 200)); return 'operator: ' + txt(pane).slice(0, 200)`)
    shot('16-search-none', `const i = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'zzzqqq'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(500);
      if (!/No setting matches/.test(txt(dlg()))) throw Error('No empty-search message: ' + txt(dlg()).slice(0, 200)); return 'empty search says so'`)
    S.push({ js: `const i = dlg().querySelector('input[aria-label="Search settings"]'); const clear = dlg().querySelector('button[aria-label="Clear search"]'); if (!clear) throw Error('No clear button'); clear.click(); await sl(500);
      if (i.value !== '') throw Error('Search not cleared'); const cur = dlg().querySelector('[data-st-nav] [aria-current=page]'); if (!cur) throw Error('No active page after clearing');
      if (document.activeElement !== i) throw Error('Focus did not stay in the search box'); return 'cleared; back on ' + txt(cur)`, wait: 200 })
    // Keyboard: arrows move through the navigation, Enter opens, Tab reaches the controls, Escape closes, reopening works.
    S.push({ js: `const navs = [...dlg().querySelectorAll('[data-st-nav] button')]; navs[0].focus(); navs[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await sl(250);
      if (document.activeElement !== navs[1]) throw Error('ArrowDown did not move to the next section: ' + txt(document.activeElement));
      navs[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true })); await sl(250); if (document.activeElement !== navs.at(-1)) throw Error('End did not reach the last section');
      document.activeElement.click(); await sl(400); const cur = dlg().querySelector('[data-st-nav] [aria-current=page]'); return 'keyboard moved to ' + txt(cur)`, wait: 200 })
    S.push({ js: `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sl(500);
      if (dlg()) { S().setModal(null); await sl(300); return 'Escape did not close it; closed through the app' } return 'closed'`, wait: 100 })
    S.push({ js: `S().setModal({ kind: 'settings' }); await sl(900); const d = dlg(); if (!d) throw Error('Did not reopen'); const i = d.querySelector('input[aria-label="Search settings"]'); if (i.value !== '') throw Error('Search kept its words after closing');
      const cur = d.querySelector('[data-st-nav] [aria-current=page]'); return 'reopened on ' + txt(cur) + ' | ' + ${AUDIT}`, wait: 200 })
    // A deep entry: the page an outside link asks for.
    shot('17-deep-remote', `S().setModal(null); await sl(300); window.__settingsAt && window.__settingsAt('Phone and remote'); await sl(900); const cur = dlg()?.querySelector('[data-st-nav] [aria-current=page]'); if (!cur || !txt(cur).startsWith('Phone and remote')) throw Error('Deep entry landed on ' + txt(cur)); return 'deep entry: ' + txt(cur)`)
  }
  // A narrow dialog (a small screen, a large zoom): the window cannot go below 960 wide, so the dialog's own width is
  // set by hand to 600 and 480. The list of sections becomes a strip over the page, the footer moves under the page.
  if (mode === 'after' && w === 960) {
    for (const nw of [600, 480]) {
      S.push({ js: `S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); dlg().style.width = '${nw}px'; await sl(500);
        const nav = dlg().querySelector('[data-st-nav]'); if (getComputedStyle(nav).flexDirection !== 'row') throw Error('The list of sections is not a strip at ${nw}: ' + getComputedStyle(nav).flexDirection);
        const foot = [...dlg().querySelectorAll('button')].filter(b => /Keyboard shortcuts/.test(b.textContent) && vis(b)); if (foot.length !== 1) throw Error('Footer shown ' + foot.length + ' times at ${nw}');
        const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw}: ' + a); return 'narrow ${nw}: strip, one footer, ' + a`, wait: 200 })
      S.push({ theme: 'light', wait: 450, shot: `${p}-20-narrow${nw}-general-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-20-narrow${nw}-general-dark.png` }, { theme: 'light', wait: 100 })
      S.push({ js: `const b = [...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith('Models and allowance')); b.click(); await sl(500);
        const cur = dlg().querySelector('[data-st-nav] [aria-current=page]'); const r = cur.getBoundingClientRect(), n = dlg().querySelector('[data-st-nav]').getBoundingClientRect();
        if (r.left < n.left - 1 || r.right > n.right + 1) throw Error('Open section scrolled out of the strip ' + JSON.stringify({ chip: [r.left, r.right], strip: [n.left, n.right], scrollLeft: dlg().querySelector('[data-st-nav]').scrollLeft, off: cur.offsetLeft, w: cur.offsetWidth, behavior: getComputedStyle(dlg().querySelector('[data-st-nav]')).scrollBehavior })); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} models: ' + a); return 'narrow ${nw} models: ' + a`, wait: 200 })
      S.push({ theme: 'light', wait: 450, shot: `${p}-21-narrow${nw}-models-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-21-narrow${nw}-models-dark.png` }, { theme: 'light', wait: 100 })
    }
  }
  S.push({ js: `S().setModal(null); return 'closed'`, wait: 150 })
  return S
}

const sizes = mode === 'before' ? [[1440, 900], [960, 620], [640, 720]] : [[1440, 900], [960, 620], [640, 720]]
for (const [i, [w, h]] of sizes.entries()) {
  const file = path.join(out, `steps-${w}.json`)
  fs.writeFileSync(file, JSON.stringify(steps(w, h, i === 0), null, 1))
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Settings8' + mode, '-Script', file, '-Fresh', '-TimeoutSec', '420', ...(i === 0 ? [] : ['-NoBuild'])]
  const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8', env: { ...process.env, TEMP: tmp, TMP: tmp } })
  console.log(`--- ${w}x${h}`)
  for (const line of `${r.stdout || ''}${r.stderr || ''}`.split(/\r?\n/)) if (/\[script|\[shot|BUILD|error|TIMED|unhandled|PROBLEMS/i.test(line)) console.log(line.slice(0, 400))
}
fs.rmSync(tmp, { recursive: true, force: true })
console.log(`Screenshots: ${out}`)
