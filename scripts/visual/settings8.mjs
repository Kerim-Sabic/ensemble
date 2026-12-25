// Settings in the isolated demo app, wide and compact, light and dark.
//   node scripts/visual/settings8.mjs before   what Settings looked like (one long scroll under a wrapping link row)
//   node scripts/visual/settings8.mjs after    two-pane Settings: every section, search, keyboard, close and reopen
//   node scripts/visual/settings8.mjs use      finding a setting: real key presses, everyday words, rows that stay
//                                              put, the empty state, the narrow strip (no screenshots of every page)
//   node scripts/visual/settings8.mjs selftest the verdict itself, without the app: every way a run can go wrong must
//                                              be called a failure
// Screenshots go to .shots/settings8-<mode>/. The demo team is invented, nothing is signed in to, and no real
// settings, account or profile is touched: the demo keeps its data in a temp folder of this run's own, inside this
// checkout's ignored .shots folder (TEMP and TMP point there), so nothing collides with another capture.
//
// The exit code is the verdict. It is 0 only when the app was built whole in this run, every step of every window
// size reported back by its number, every key press was sent, every screenshot was written in this run and is not
// blank, and no step, page or runner reported a problem. Anything else prints what is wrong and exits 1 (2 for a
// mode that does not exist). SETTINGS8_TIMEOUT sets the seconds one window size may take (480).
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const MODES = ['before', 'after', 'use', 'selftest']
const mode = process.argv[2] || 'after'
if (!MODES.includes(mode)) {
  console.error(`Unknown mode "${mode}". Use one of: ${MODES.join(', ')}.`)
  process.exit(2)
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', `settings8-${mode}`)
const TIMEOUT = Number(process.env.SETTINGS8_TIMEOUT) > 0 ? Number(process.env.SETTINGS8_TIMEOUT) : 480
/** A screenshot of this window is never this small unless nothing was drawn (the smallest real one is about 60 KB). */
const BLANK_BYTES = 12_000

const SECTIONS = ['General', 'Team', 'Permissions', 'Operator', 'Models and allowance', 'Goals', 'Browser and computer', 'Knowledge', 'Phone and remote', 'On this computer', 'About']

const PRE = `window.sl = (ms) => new Promise(r => setTimeout(r, ms));
window.S = () => window.__ensemble.getState();
window.dlg = () => document.querySelector('[role=dialog]');
window.txt = (el) => (el?.innerText || '').replace(/\\s+/g, ' ').trim();
window.vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' };
window.box = () => dlg().querySelector('input[aria-label="Search settings"]');
window.pane = () => dlg().querySelector('[data-st-pane]');
window.cur = () => txt(dlg().querySelector('[data-st-nav] [aria-current=page]'));
window.who = () => { const a = document.activeElement; if (!a || a === document.body) return 'nothing'; if (a === dlg()) return 'the window itself, no control'; return (a.closest('[data-st-pane]') ? 'page: ' : a.closest('[data-st-nav]') ? 'sections: ' : '') + (a.getAttribute('aria-label') || txt(a) || a.tagName).slice(0, 50) };
window.ringRule = (want) => { for (const sh of document.styleSheets) { let found = false; const walk = (list) => { for (const r of list) { if (r.cssRules) walk(r.cssRules); if (r.selectorText && r.selectorText.trim() === want && (r.style.outline || r.style.boxShadow)) found = true } }; try { walk(sh.cssRules) } catch {} if (found) return true } return false };
window.ring = (a, rule) => document.hasFocus() ? (a.matches(':focus-visible') && (getComputedStyle(a).boxShadow !== 'none' || getComputedStyle(a).outlineStyle !== 'none') ? 'ring shown' : 'NO RING') : (ringRule(rule) ? 'ring rule present (this hidden window never has the focus, so no ring can be drawn in it)' : 'NO RING RULE');
window.rows = () => [...pane().querySelectorAll('.srow, .found')].filter(vis);
window.ask = async (v) => { const i = box(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(350); return rows().length };
window.nav = async (t) => { const b = [...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith(t)); if (!b) throw Error('No section ' + t); b.click(); await sl(450) };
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

/** Search results that should not be there: a piece of a row that stepped aside, an empty block, a group with nothing under its name. */
const STRAY = `(() => {
  const bad = [];
  for (const s of pane().querySelectorAll('section')) {
    if (!vis(s)) continue;
    if (!rows().some(r => s.contains(r))) bad.push('group "' + txt(s.querySelector('h3')) + '" has no row');
    for (const c of s.querySelector(':scope > div').children) if (vis(c) && !c.matches('.srow, .found') && !c.querySelector('.srow, .found')) bad.push('loose piece in "' + txt(s.querySelector('h3')) + '": ' + txt(c).slice(0, 50));
  }
  for (const f of pane().querySelectorAll('.found')) if (vis(f) && !txt(f)) bad.push('empty block');
  const heads = [...pane().querySelectorAll('section')].filter(vis); for (const [i, s] of heads.entries()) { if (!i) continue; const gap = s.getBoundingClientRect().top - heads[i - 1].getBoundingClientRect().bottom; if (gap < 12) bad.push('group "' + txt(s.querySelector('h3')) + '" sits ' + Math.round(gap) + ' px under the one before') }
  return bad.length ? 'PROBLEMS: ' + bad.join(' | ') : 'clean';
})()`

/** What a person types, and a setting it must bring up. */
const WORDS = [
  ['dark mode', 'Appearance'], ['theme', 'Appearance'], ['night', 'Appearance'], ['colors', 'Appearance'],
  ['mute', 'Launch sound'], ['dictation', 'Voice'], ['microphone', 'Voice'], ['language', 'Voice'], ['speech to text', 'Voice'],
  ['rename', 'Name chats automatically'], ['autocomplete', 'Suggest my next message'], ['notify', 'Notifications'], ['alerts', 'Notifications'],
  ['leader', 'Team lead'], ['subagents', 'Extra agents per chat'], ['parallel', 'Extra agents per chat'], ['remember', 'Shared memory'],
  ['approval', 'New chats start with'], ['sandbox', 'New chats start with'], ['full access', 'New chats start with'], ['ask if risky', 'New chats start with'],
  ['purchase', 'ask me before spending money'], ['payments', 'ask me before spending money'], ['email', 'ask me before sending messages'],
  ['api key', 'Use the Operator'], ['errands', 'Use the Operator'], ['wsl', 'The Operator’s computer'],
  ['quota', 'Choose models by allowance'], ['rate limit', 'Hand over when an account runs out'], ['failover', 'Hand over when an account runs out'],
  ['git', 'own copy of the project'], ['branches', 'own copy of the project'], ['worktree', 'own copy of the project'], ['handoffs', 'Save tasks in case of a crash'], ['timeout', 'Time for one task'], ['loop', 'Same step repeated'], ['stuck', 'Same step repeated'], ['budget', 'Cost of one task'],
  ['best quality', 'Saving allowance'], ['cheaper', 'Saving allowance'], ['ratings', 'What it has learned'],
  ['iterations', 'Rounds before it stops and asks'], ['checker', 'Who says a goal is met'], ['verify', 'Who says a goal is met'],
  ['internet', 'Give the team a browser'], ['mouse', 'Let the team use this computer'], ['desktop control', 'Let the team use this computer'], ['chrome', 'Let the team use your browser'],
  ['cookies', 'Sites the team is signed in to'], ['log out', 'Sites the team is signed in to'], ['passwords', 'Sites the team is signed in to'], ['privacy', 'Let the team use this computer'],
  ['obsidian', 'Vault'], ['markdown', 'Vault'], ['journal', 'Keep a note of every chat'], ['mcp', 'Use Cortex in'],
  ['iphone', 'Use Ensemble from your phone'], ['mobile', 'Use Ensemble from your phone'], ['qr', 'Use Ensemble from your phone'],
  ['upgrade', 'Software updates'], ['tray', 'Keep working when the window is closed'], ['background', 'Keep working when the window is closed'], ['minimize', 'Keep working when the window is closed'],
  ['hotkey', 'Ask from anywhere'], ['shortcuts', 'Ask from anywhere'], ['startup', 'Open when I'], ['autostart', 'Open when I'], ['boot', 'Open when I'],
  ['licenses', 'Licences'], ['open source', 'Licences'], ['credits', 'Brain model'], ['version', 'Software updates'],
]

function steps(w, h) {
  const p = `settings8-${mode}-${w}`
  const S = [{ size: [w, h], theme: 'light', wait: 2400 }, { js: PRE, wait: 600 }]
  const js = (code, wait = 150) => S.push({ js: code, wait })
  const keys = (...k) => S.push({ keys: k })
  const shot = (name, code, wait = 700) => {
    if (code) S.push({ js: code, wait })
    S.push({ theme: 'light', wait: 600, shot: `${p}-${name}-light.png` }, { theme: 'dark', wait: 600, shot: `${p}-${name}-dark.png` }, { theme: 'light', wait: 150 })
  }
  if (mode === 'before') {
    shot('01-top', OPEN)
    for (const [i, t] of ['Team', 'Operator', 'Browser and computer', 'Phone and remote', 'About'].entries()) {
      const id = 'settings-' + t.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      shot(`0${i + 2}-${id.slice(9)}`, `const sc = document.querySelector('[role=dialog] .overflow-y-auto'); const el = sc.querySelector('#${id}'); if (!el) return 'missing ${id}'; sc.scrollTo({ top: el.offsetTop - 70 }); await sl(400); return 'scrolled to ${t}'`)
    }
    shot('08-search-brave', `S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); const i = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'brave'); i.dispatchEvent(new Event('input', { bubbles: true })); await sl(600); return 'search: ' + txt(dlg()).slice(0, 200)`)
  } else if (mode === 'after') {
    shot('01-general', OPEN)
    js(`return 'audit general: ' + ${AUDIT}`, 100)
    // Every section through the navigation: it opens that page, the active mark follows, nothing is cut off.
    for (const [i, t] of SECTIONS.entries()) {
      const n = String(i + 2).padStart(2, '0')
      const slug = t.toLowerCase().replace(/[^a-z0-9]+/g, '-')
      js(`await nav(${JSON.stringify(t)});
        if (!cur().startsWith(${JSON.stringify(t)})) throw Error('Active mark is on ' + cur() + ', not ${t}');
        const h = pane().querySelector('h2'); if (!h || txt(h) !== ${JSON.stringify(t)}) throw Error('Page heading is ' + txt(h) + ', not ${t}');
        if (pane().innerText.trim().length < 40) throw Error('Nothing shown for ${t}');
        const a = ${AUDIT}; if (a !== 'clean') throw Error('${t}: ' + a);
        return '${t}: ' + pane().innerText.replace(/\\s+/g, ' ').slice(0, 110)`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-${n}-${slug}-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-${n}-${slug}-dark.png` }, { theme: 'light', wait: 100 })
      // The foot of the long pages, so nothing below the fold is left unseen.
      if (['General', 'Models and allowance', 'Browser and computer', 'On this computer'].includes(t)) {
        js(`pane().scrollTo({ top: pane().scrollHeight }); await sl(350); const a = ${AUDIT}; if (a !== 'clean') throw Error('${t} foot: ' + a); return '${t} foot reached (scrolls ' + (pane().scrollHeight > pane().clientHeight) + ')'`, 100)
        S.push({ theme: 'light', wait: 400, shot: `${p}-${n}-${slug}-foot-light.png` }, { theme: 'dark', wait: 400, shot: `${p}-${n}-${slug}-foot-dark.png` }, { theme: 'light', wait: 100 })
      }
    }
    // Search: grouped by section, finds across sections, clears back to the page that was open.
    shot('13-search-brave', `await nav('Knowledge'); box().focus(); await ask('brave'); if (!/Your browser|Brave/i.test(pane().innerText)) throw Error('Search for brave found nothing: ' + txt(pane()).slice(0, 200));
      return 'brave: ' + txt(pane()).slice(0, 200) + ' | ' + ${AUDIT} + ' | ' + ${STRAY}`)
    shot('14-search-phone', `await ask('phone'); if (!/Use Ensemble from your phone/.test(pane().innerText)) throw Error('Search for phone: ' + txt(pane()).slice(0, 200)); return 'phone: ' + txt(pane()).slice(0, 200) + ' | ' + ${STRAY}`)
    shot('15-search-operator', `await ask('operator'); if (!/Operator/.test(pane().innerText)) throw Error('Search for operator: ' + txt(pane()).slice(0, 200)); return 'operator: ' + txt(pane()).slice(0, 200) + ' | ' + ${STRAY}`)
    shot('16-search-none', `await ask('zzzqqq'); if (!/No setting matches/.test(txt(dlg()))) throw Error('No empty-search message: ' + txt(dlg()).slice(0, 200)); return 'empty search says so'`)
    js(`const clear = dlg().querySelector('button[aria-label="Clear search"]'); if (!clear) throw Error('No clear button'); clear.click(); await sl(500);
      if (box().value !== '') throw Error('Search not cleared'); if (!cur()) throw Error('No active page after clearing');
      if (document.activeElement !== box()) throw Error('Focus did not stay in the search box'); return 'cleared; back on ' + cur()`, 200)
    js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sl(500);
      if (dlg()) { S().setModal(null); await sl(300); return 'Escape did not close it; closed through the app' } return 'closed'`, 100)
    js(`S().setModal({ kind: 'settings' }); await sl(900); const d = dlg(); if (!d) throw Error('Did not reopen'); if (box().value !== '') throw Error('Search kept its words after closing');
      return 'reopened on ' + cur() + ' | ' + ${AUDIT}`, 200)
    // A deep entry: the page an outside link asks for.
    shot('17-deep-remote', `S().setModal(null); await sl(300); window.__settingsAt && window.__settingsAt('Phone and remote'); await sl(900); if (!cur().startsWith('Phone and remote')) throw Error('Deep entry landed on ' + cur()); return 'deep entry: ' + cur()`)
  } else {
    // ── Finding a setting, with the keyboard as it really is (key presses sent to the window, not made in the page).
    js(OPEN)
    js(`return 'focus on opening: ' + who()`)
    keys('Ctrl+F')
    js(`if (document.activeElement !== box()) throw Error('Ctrl+F right after opening did not reach the search box: ' + who()); return 'Ctrl+F right after opening: search box'`)
    js(OPEN)
    keys('d', 'a', 'r', 'k')
    js(`if (box().value !== 'dark') throw Error('Typing with nothing chosen did not search: box holds ' + JSON.stringify(box().value) + ', focus ' + who());
      if (!/Appearance/.test(txt(pane()))) throw Error('"dark" did not find Appearance: ' + txt(pane()).slice(0, 160)); return 'typed "dark" with nothing chosen: ' + txt(pane().querySelector('[role=status]')) + ' -> ' + rows().map(r => txt(r).slice(0, 24)).join(' / ')`)
    shot('01-typed-dark')
    keys('Enter')
    js(`if (!document.activeElement.closest('[data-st-pane]')) throw Error('Enter in the search box did not go to the first setting: ' + who()); return 'Enter from the search box: ' + who()`)
    keys('Escape')
    js(`if (!dlg()) throw Error('Escape closed Settings while a search was showing'); if (box().value !== '') throw Error('Escape did not clear the search'); if (document.activeElement !== box()) throw Error('After Escape the focus is on ' + who());
      if (!cur().startsWith('General')) throw Error('The open page did not come back: ' + cur()); return 'Escape with a search: search cleared, Settings open, back on ' + cur()`)
    keys('Escape')
    js(`if (dlg()) throw Error('A second Escape did not close Settings'); return 'second Escape: closed'`)
    // The list of sections: arrows open the next page, the arrow that points at the page goes into it.
    js(OPEN)
    keys('Tab', 'Tab')
    js(`const a = document.activeElement; if (!a.closest('[data-st-nav]')) throw Error('Two Tabs from opening: ' + who()); const g = ring(a, '.st-item:focus-visible'); if (/^NO/.test(g)) throw Error('The section the keyboard is on: ' + g); return 'two Tabs from opening: ' + who() + ', ' + g`)
    keys('Down', 'Down')
    js(`if (!cur().startsWith('Permissions') || txt(pane().querySelector('h2')) !== 'Permissions') throw Error('Two arrows down from General did not open Permissions: ' + cur()); if (!document.activeElement.closest('[data-st-nav]')) throw Error('Focus left the list: ' + who()); return 'Down, Down: ' + cur() + ' is open, focus ' + who()`)
    keys('Right')
    js(`const a = document.activeElement; if (!a.closest('[data-st-pane]')) throw Error('Right arrow did not go into the page: ' + who()); const g = ring(a, ':focus-visible'); if (/^NO/.test(g)) throw Error('The control the keyboard is on: ' + g); return 'Right from the list: ' + who() + ', ' + g`)
    js(`await nav('General'); box().focus(); await ask('notifications'); return 'searching notifications'`)
    keys('Down')
    js(`if (!/Notifications/.test(who())) throw Error('Down from the search box: ' + who()); return 'Down from the search box: ' + who()`)

    // Escape takes one step back at a time: an open menu first, then the search, then the window.
    js(`await ask('approval'); const t = [...pane().querySelectorAll('.srow')].find(r => /New chats start with/.test(txt(r))).querySelector('button'); t.focus(); return 'on the menu button: ' + who()`)
    keys('Enter')
    js(`if (!document.querySelector('[role=menu]')) throw Error('The menu did not open'); return 'menu open, focus ' + (document.activeElement.closest('[role=menu]') ? 'in the menu' : who())`)
    keys('Escape')
    js(`if (document.querySelector('[role=menu]')) throw Error('Escape did not close the menu'); if (!dlg()) throw Error('Escape closed Settings from an open menu'); if (box().value !== 'approval') throw Error('Escape in a menu cleared the search'); return 'Escape 1: menu closed, search and Settings kept'`)
    keys('Escape')
    js(`if (!dlg() || box().value !== '') throw Error('Second Escape: ' + (dlg() ? 'search ' + JSON.stringify(box().value) : 'Settings closed')); return 'Escape 2: search cleared, Settings kept'`)
    keys('Escape')
    js(`if (dlg()) throw Error('Third Escape did not close Settings'); S().setModal({ kind: 'settings' }); await sl(900); return 'Escape 3: Settings closed'`)

    // ── Everyday words.
    js(`const miss = []; for (const [w, want] of ${JSON.stringify(WORDS)}) { await ask(w); if (!txt(pane()).toLowerCase().includes(want.toLowerCase())) miss.push(w + ' (wanted ' + want + ', got ' + rows().length + ' rows)'); const st = ${STRAY}; if (st !== 'clean') miss.push(w + ': ' + st) }
      await ask(''); if (miss.length) throw Error('WORDS that do not find their setting: ' + miss.join('; ')); return '${WORDS.length} everyday words each find their setting, with no loose pieces in the results'`, 200)
    shot('02-search-startup', `await ask('startup'); return 'startup: ' + txt(pane()).slice(0, 140)`)
    shot('03-search-privacy', `await ask('privacy'); return 'privacy: ' + rows().length + ' rows | ' + ${STRAY} + ' | ' + ${AUDIT}`)

    // ── Results that are true: the count is right at the first paint, no piece of a hidden row is left behind.
    js(`const seen = []; for (const w of ['operator', 'browser', 'allowance', 'memory', 'lead']) { const i = box(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, w); i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => r())); const st = txt(pane().querySelector('[role=status]')); const n = rows().length; if (!st.startsWith(n + ' setting')) throw Error('At the first frame for "' + w + '" the line says "' + st + '" over ' + n + ' rows'); await sl(500); const st2 = txt(pane().querySelector('[role=status]')); if (!st2.startsWith(rows().length + ' setting')) throw Error('"' + w + '": line "' + st2 + '" over ' + rows().length + ' rows'); const a = ${STRAY}; if (a !== 'clean') throw Error(w + ': ' + a); seen.push(w + '=' + n) }
      if (/This computer can carry/.test(txt(pane())) && !/Extra agents per chat/.test(txt(pane()))) throw Error('The note under a hidden row is still shown'); return 'count right at the first frame and after: ' + seen.join(', ')`, 200)
    shot('04-search-memory', `await ask('memory'); if (/This computer can carry/.test(txt(pane()))) throw Error('The capacity note shows without its row'); return 'memory: ' + txt(pane()).slice(0, 120)`)

    // ── A setting stays put while it is used: its own line changes, the same words are still in the box.
    js(`await ask(''); await nav('Models and allowance'); const was = S().settings.economy; const n0 = await ask('adjusts'); if (was !== 'auto' || n0 !== 1) return 'SKIPPED kept-row check: economy is ' + was + ', "adjusts" finds ' + n0;
      const b = [...pane().querySelectorAll('[role=tab]')].find(b => txt(b) === 'Best quality'); b.click(); await sl(700);
      if (S().settings.economy !== 'quality') throw Error('Clicking Best quality in the results did not save: ' + S().settings.economy);
      if (rows().length !== 1 || !/Saving allowance/.test(txt(pane()))) throw Error('The row vanished once its control was used: ' + txt(pane()).slice(0, 120));
      const kept = txt(rows()[0]).slice(0, 80); await ask('adjust'); await ask('adjusts'); const again = rows().length;
      if (again !== 0) throw Error('Typed again, the words still bring up a row that no longer says them');
      await ask(''); await sl(200); const back = [...pane().querySelectorAll('[role=tab]')].find(b => txt(b) === 'Ensemble decides'); back.click(); await sl(600);
      if (S().settings.economy !== 'auto') throw Error('Could not put economy back: ' + S().settings.economy); return 'row kept while used (' + kept + '), saved quality, gone when typed again, put back to auto'`, 200)
    // A change made in the results is the same change as on the page, and is still there after closing.
    js(`await nav('General'); const was = S().settings.notifications; await ask('notify'); const t = pane().querySelector('[role=switch]'); t.click(); await sl(600);
      if (S().settings.notifications === was) throw Error('The switch in the results did not save'); await ask(''); await sl(300);
      const on = [...pane().querySelectorAll('.srow')].find(r => /^Notifications/.test(txt(r))).querySelector('[role=switch]').getAttribute('aria-checked');
      if (String(!was) !== on) throw Error('The page shows ' + on + ' after the results changed it to ' + !was);
      S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); if (S().settings.notifications === was) throw Error('The change was lost on reopening');
      [...pane().querySelectorAll('.srow')].find(r => /^Notifications/.test(txt(r))).querySelector('[role=switch]').click(); await sl(500);
      if (S().settings.notifications !== was) throw Error('Could not put notifications back'); return 'changed in the results, shown on the page, kept after reopening, put back (' + was + ')'`, 200)
    // Clearing a search puts the page back where it was.
    // Team with its Advanced open is long enough to scroll in this taller window.
    js(`await nav('Team'); pane().querySelector('[data-st-advanced]').click(); await sl(300); pane().scrollTo({ top: 240 }); await sl(250); window.wasAt = pane().scrollTop; if (window.wasAt < 20) throw Error('Team does not scroll here'); await ask('brave'); const mid = pane().scrollTop; box().focus(); return 'scrolled Team to ' + window.wasAt + ', results at ' + mid`, 100)
    keys('Escape')
    js(`const at = pane().scrollTop; if (Math.abs(at - window.wasAt) > 2) throw Error('After clearing, Team is at ' + at + ', not where it was (' + window.wasAt + ')'); return 'after clearing the page is back at ' + at`)
    // A block another file draws (a licence text that was opened) is not a result for unrelated words.
    js(`await nav('About'); const b = [...pane().querySelectorAll('button')].find(b => txt(b) === 'Credit'); b.click(); await sl(400); if (!/Brain for Blender/.test(txt(pane()))) throw Error('The credit did not open');
      const n = await ask('dark'); if (/Brain for Blender/.test(txt(pane())) || [...pane().querySelectorAll('section')].filter(vis).some(s => txt(s.querySelector('h3')) === 'About')) throw Error('An open credit text is listed as a result for "dark"');
      const m = await ask('blender'); if (!/Brain for Blender/.test(txt(pane()))) throw Error('"blender" does not find the open credit'); await ask(''); await sl(200);
      if (!/Brain for Blender/.test(txt(pane()))) throw Error('The credit was left hidden after the search'); return 'open credit text: not a result for "dark" (' + n + ' rows), found by "blender" (' + m + '), back on the page afterwards'`, 200)

    // ── The Operator switched on, with a model and its computer set up (the demo's stand-in; nothing real starts).
    // Its page fits, and the blocks it draws itself are results for their own words only.
    for (const state of ['ready', 'no-model']) {
      js(`await ask(''); const v = await window.ensemble.operatorDemo('${state}'); await window.ensemble.operatorComputerDemo('ready'); await sl(1500); await nav('Operator'); pane().scrollTo({ top: 0 });
        if (!/The model it thinks with/.test(txt(pane()))) throw Error('Operator ${state}: no model block: ' + txt(pane()).slice(0, 160)); const a = ${AUDIT}; if (a !== 'clean') throw Error('Operator ${state}: ' + a);
        pane().scrollTo({ top: pane().scrollHeight }); await sl(300); const b = ${AUDIT}; if (b !== 'clean') throw Error('Operator ${state} foot: ' + b); pane().scrollTo({ top: 0 }); return 'Operator on (${state}): engine ' + v.engine.state + ', model ' + v.model.ready + ', page ' + a`, 300)
      S.push({ theme: 'light', wait: 450, shot: `${p}-10-operator-${state}-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-10-operator-${state}-dark.png` }, { theme: 'light', wait: 100 })
    }
    js(`await window.ensemble.operatorDemo('ready'); await sl(1200); const n = await ask('dark'); if (/The model it thinks with/.test(txt(pane())) || n !== 1) throw Error('With the Operator on, "dark" lists ' + n + ': ' + txt(pane()).slice(0, 160));
      await ask('startup'); if (/The model it thinks with/.test(txt(pane()))) throw Error('With the Operator on, "startup" lists the model block');
      await ask('api key'); if (!/The model it thinks with/.test(txt(pane()))) throw Error('"api key" does not find the model block: ' + txt(pane()).slice(0, 160)); const st = ${STRAY}; if (st !== 'clean') throw Error('api key: ' + st);
      await ask('budget'); if (!/Monthly spending limit/.test(txt(pane()))) throw Error('"budget" does not find the monthly limit'); const a = ${AUDIT};
      return 'Operator on: "dark" finds only Appearance, "api key" finds the model block, "budget" the monthly limit, ' + a`, 200)
    shot('11-operator-on-api-key', `await ask('api key'); return 'api key: ' + txt(pane()).slice(0, 120)`)
    js(`await ask(''); await window.ensemble.operatorDemo('off'); await window.ensemble.operatorComputerDemo('not-installed'); await sl(600); await nav('General'); return 'Operator put back: off'`, 200)

    // ── Nothing found.
    shot('05-nothing-found', `await ask('zzzqqq'); const b = [...pane().querySelectorAll('button')].find(b => txt(b) === 'Clear search'); if (!b || !vis(b)) throw Error('No way back in the empty state');
      if (!/No setting matches “zzzqqq”/.test(txt(pane()))) throw Error('Empty state: ' + txt(pane()).slice(0, 100)); return 'nothing found: ' + txt(pane()).slice(0, 90)`)
    js(`[...pane().querySelectorAll('button')].find(b => txt(b) === 'Clear search').click(); await sl(400); if (box().value !== '' || document.activeElement !== box() || !cur()) throw Error('Clear search in the empty state: box ' + JSON.stringify(box().value) + ', focus ' + who()); return 'Clear search: back on ' + cur() + ', focus in the search box'`)

    // ── An outside link while Settings is already open goes there now, and is not left over for the next opening.
    js(`await nav('General'); await ask('brave'); window.__settingsAt('Goals'); await sl(500); if (!cur().startsWith('Goals') || box().value !== '') throw Error('Asked for Goals while open: on ' + cur() + ', search ' + JSON.stringify(box().value));
      await nav('Team'); S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); if (!cur().startsWith('Team')) throw Error('Reopened on ' + cur() + ', not the page it was left on (Team)'); return 'asked for Goals while open: shown at once; reopened where it was left (Team)'`, 200)

    // ── The narrow window. The app window cannot be made narrower than 960, so the dialog is set to the size it has
    // at 144% zoom in the smallest window (627 x 370) and to 480 wide. The sections become a strip over the page.
    for (const [nw, nh] of [[627, 370], [480, 520]]) {
      js(`S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); await nav('General'); dlg().style.width = '${nw}px'; dlg().querySelector('.st').style.height = '${nh}px'; await sl(600);
        const n = dlg().querySelector('[data-st-nav]'); if (getComputedStyle(n).flexDirection !== 'row') throw Error('Not a strip at ${nw}');
        const close = dlg().querySelector('button[aria-label="Close"]').getBoundingClientRect(), s = box().getBoundingClientRect(); if (s.right > close.left - 2 && s.bottom > close.top && s.top < close.bottom) throw Error('The search box runs under the close button');
        const foot = [...dlg().querySelectorAll('button')].filter(b => /Keyboard shortcuts/.test(b.textContent) && vis(b)); if (foot.length !== 1) throw Error('Footer shown ' + foot.length + ' times');
        if (n.dataset.more !== 'r') throw Error('At the start the strip should fade on the right only: ' + JSON.stringify(n.dataset.more));
        const r = n.getBoundingClientRect(), x0 = n.scrollLeft; n.dispatchEvent(new WheelEvent('wheel', { deltaY: 180, bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 12 })); await sl(300);
        if (n.scrollLeft <= x0) throw Error('The mouse wheel does not move the strip'); const mid = n.dataset.more; n.dispatchEvent(new WheelEvent('wheel', { deltaY: 4000, bubbles: true, cancelable: true })); await sl(300);
        const about = [...n.querySelectorAll('button')].at(-1).getBoundingClientRect(); if (about.right > r.right + 1) throw Error('The wheel cannot reach About'); if (n.dataset.more !== 'l') throw Error('At the end the strip should fade on the left only: ' + n.dataset.more);
        const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw}: ' + a); return 'strip ${nw}x${nh}: page gets ' + pane().clientHeight + ' px, wheel moves it (fade ' + mid + ' midway), About reachable, ' + a`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-06-strip${nw}-end-light.png` })
      js(`const n = dlg().querySelector('[data-st-nav]'); n.querySelector('[aria-current=page]').focus(); return 'focus on ' + who()`, 100)
      keys('Right', 'Right', 'Right')
      js(`const n = dlg().querySelector('[data-st-nav]'); const c = n.querySelector('[aria-current=page]'); const r = c.getBoundingClientRect(), s = n.getBoundingClientRect(); if (!cur().startsWith('Operator')) throw Error('Three arrows right from General: ' + cur());
        if (r.left < s.left - 1 || r.right > s.right + 1) throw Error('The open section is out of the strip'); if (txt(pane().querySelector('h2')) !== 'Operator') throw Error('Page heading ' + txt(pane().querySelector('h2'))); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} operator: ' + a); return 'Right x3 in the strip: ' + cur() + ' open and in view, fade ' + n.dataset.more`, 200)
      keys('Down')
      js(`if (!document.activeElement.closest('[data-st-pane]')) throw Error('Down from the strip did not go into the page: ' + who()); return 'Down from the strip: ' + who()`)
      S.push({ theme: 'light', wait: 450, shot: `${p}-07-strip${nw}-operator-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-07-strip${nw}-operator-dark.png` }, { theme: 'light', wait: 100 })
js(`await window.ensemble.operatorDemo('no-model'); await window.ensemble.operatorComputerDemo('ready'); await sl(1500); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} Operator on, no model: ' + a); pane().scrollTo({ top: pane().scrollHeight }); await sl(300); const b = ${AUDIT}; if (b !== 'clean') throw Error('${nw} Operator on, foot: ' + b); return 'strip ${nw}: Operator on with its key form, ' + a + ', foot ' + b`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-07-strip${nw}-operator-on-light.png` })
      js(`await window.ensemble.operatorDemo('off'); await window.ensemble.operatorComputerDemo('not-installed'); await sl(500); return 'Operator put back: off'`, 100)
      js(`await ask('zzzqqq'); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} nothing found: ' + a); return 'strip ${nw}: nothing found, ' + a`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-08-strip${nw}-nothing-light.png` })
      js(`await ask('startup'); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} startup: ' + a); if (!/Open when I/.test(txt(pane()))) throw Error('startup not found in the strip layout'); return 'strip ${nw}: "startup" found, ' + a`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-09-strip${nw}-startup-light.png` })
    }
  }
  // A narrow dialog (a small screen, a large zoom): the window cannot go below 960 wide, so the dialog's own width is
  // set by hand to 600 and 480. The list of sections becomes a strip over the page, the footer moves under the page.
  if (mode === 'after' && w === 960) {
    for (const nw of [600, 480]) {
      js(`S().setModal(null); await sl(300); S().setModal({ kind: 'settings' }); await sl(900); await nav('General'); dlg().style.width = '${nw}px'; await sl(500);
        const n = dlg().querySelector('[data-st-nav]'); if (getComputedStyle(n).flexDirection !== 'row') throw Error('The list of sections is not a strip at ${nw}: ' + getComputedStyle(n).flexDirection);
        const foot = [...dlg().querySelectorAll('button')].filter(b => /Keyboard shortcuts/.test(b.textContent) && vis(b)); if (foot.length !== 1) throw Error('Footer shown ' + foot.length + ' times at ${nw}');
        const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw}: ' + a); return 'narrow ${nw}: strip, one footer, ' + a`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-20-narrow${nw}-general-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-20-narrow${nw}-general-dark.png` }, { theme: 'light', wait: 100 })
      js(`await nav('Models and allowance'); const c = dlg().querySelector('[data-st-nav] [aria-current=page]'); const r = c.getBoundingClientRect(), n = dlg().querySelector('[data-st-nav]').getBoundingClientRect();
        if (r.left < n.left - 1 || r.right > n.right + 1) throw Error('Open section scrolled out of the strip ' + JSON.stringify({ chip: [r.left, r.right], strip: [n.left, n.right] })); const a = ${AUDIT}; if (a !== 'clean') throw Error('${nw} models: ' + a); return 'narrow ${nw} models: ' + a`, 200)
      S.push({ theme: 'light', wait: 450, shot: `${p}-21-narrow${nw}-models-light.png` }, { theme: 'dark', wait: 450, shot: `${p}-21-narrow${nw}-models-dark.png` }, { theme: 'light', wait: 100 })
    }
  }
  js(`S().setModal(null); return 'closed'`)
  return S
}

// ── Holding a run to account ───────────────────────────────────────────────────────────────────────────────────

/**
 * Numbers every step, so each one has to report back by its number: a step that passes prints "[script] #7 …", one
 * that fails prints "[script error] #7 …", and one that never ran prints nothing and is missed. Returns what the run
 * owes: the numbered steps, how many key presses, which screenshots.
 */
function numbered(S) {
  const owed = { steps: [], keys: 0, shots: [] }
  for (const s of S) {
    if (s.js) {
      const id = owed.steps.length + 1
      owed.steps.push({ id, what: s.js.replace(/\s+/g, ' ').slice(0, 90) })
      s.js = `try { const r = await (async () => { ${s.js} })(); return '#${id} ' + (typeof r === 'string' ? r : JSON.stringify(r)) } catch (e) { throw new Error('#${id} ' + ((e && e.message) || e)) }`
    }
    if (s.keys) owed.keys++
    if (s.shot) owed.shots.push(s.shot)
  }
  return owed
}

/**
 * What one window size's run really did, against what it owed. `ran` is what the runner printed and how it ended,
 * `shotInfo(name)` says whether a screenshot is there, was written in this run, and how big it is. Returns every
 * problem in plain words; an empty list is the only pass.
 */
function judge(owed, ran, shotInfo) {
  const bad = []
  const ok = new Set()
  const failed = new Set()
  const shots = new Set()
  let keys = 0
  if (ran.error) bad.push(`the runner did not run to its end: ${ran.error}`)
  else if (ran.status !== 0) bad.push(`the runner ended with exit code ${ran.status}${ran.signal ? ` (${ran.signal})` : ''}`)
  for (const line of String(ran.output || '').split(/\r?\n/)) {
    let m
    if ((m = /^\[script\] #(\d+) (.*)$/.exec(line))) {
      ok.add(Number(m[1]))
      if (/PROBLEMS|SKIPPED/.test(m[2]) || /^missing /.test(m[2])) bad.push(`step #${m[1]} reports a problem: ${m[2].slice(0, 200)}`)
    } else if ((m = /^\[script error\] #(\d+) (.*)$/.exec(line))) {
      failed.add(Number(m[1]))
      bad.push(`step #${m[1]} failed: ${m[2].slice(0, 240)}`)
    } else if (/^\[script error\]/.test(line)) bad.push(`a step failed outside its own check: ${line.slice(15, 240)}`)
    else if ((m = /^\[script\] keys (.*): window (\w+)/.exec(line))) {
      keys++
      if (m[2] !== 'open') bad.push(`after the keys ${m[1]} the window was ${m[2]}`)
    } else if (/^\[script\] page error:/.test(line)) bad.push(`the page logged an error: ${line.slice(21, 240)}`)
    else if (/^\[script\] (renderer gone|window: close asked)/.test(line)) bad.push(`the app did not stay up: ${line.slice(9)}`)
    else if ((m = /^\[shot\] (.+)$/.exec(line))) shots.add(m[1].trim())
    else if (/BUILD FAILED/.test(line)) bad.push('the app did not build')
    else if (/TIMED OUT/.test(line)) bad.push(`the run was cut off: ${line.trim()}`)
    else if (/^\[unhandled/.test(line)) bad.push(`the app reported: ${line.slice(0, 240)}`)
  }
  const never = owed.steps.filter((s) => !ok.has(s.id) && !failed.has(s.id))
  if (never.length) bad.push(`${never.length} of ${owed.steps.length} steps never reported back, from #${never[0].id} (${never[0].what}…)`)
  if (keys !== owed.keys) bad.push(`${keys} of ${owed.keys} key presses were sent`)
  // Screenshots: one line for each way they can be wrong, naming the first few.
  const wrong = { 'not taken': [], 'not on disk': [], 'left over from an earlier run': [], 'blank or cut short': [] }
  let written = 0
  for (const name of owed.shots) {
    const f = shotInfo(name)
    if (!shots.has(name)) wrong['not taken'].push(name)
    else if (!f.exists) wrong['not on disk'].push(name)
    else if (!f.fresh) wrong['left over from an earlier run'].push(name)
    else if (f.bytes < BLANK_BYTES) wrong['blank or cut short'].push(`${name} (${f.bytes} bytes)`)
    else written++
  }
  for (const [how, names] of Object.entries(wrong)) if (names.length) bad.push(`${names.length} of ${owed.shots.length} screenshots ${how}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more` : ''}`)
  return { bad, steps: ok.size, keys, shots: written }
}

/** A whole app, built in this run: the main process, the bridge and the window with its code and its styles. */
function builtProblems(dir, since) {
  const bad = []
  const assets = path.join(dir, 'renderer', 'assets')
  const need = [path.join(dir, 'main', 'index.js'), path.join(dir, 'preload', 'index.cjs'), path.join(dir, 'renderer', 'index.html')]
  for (const f of need) {
    const rel = path.relative(dir, f).replace(/\\/g, '/')
    if (!fs.existsSync(f)) bad.push(`the build has no ${rel}`)
    else if (fs.statSync(f).size === 0) bad.push(`the build's ${rel} is empty`)
    else if (fs.statSync(f).mtimeMs < since) bad.push(`the build's ${rel} is from an earlier run`)
  }
  const made = fs.existsSync(assets) ? fs.readdirSync(assets).filter((n) => fs.statSync(path.join(assets, n)).mtimeMs >= since) : []
  for (const ext of ['.js', '.css']) if (!made.some((n) => n.endsWith(ext))) bad.push(`the build wrote no ${ext} for the window`)
  return bad
}

function run() {
  fs.mkdirSync(out, { recursive: true })
  const tmp = fs.mkdtempSync(path.join(root, '.shots', 'settings8-tmp-'))
  const sizes = mode === 'use' ? [[1440, 900], [960, 620]] : [[1440, 900], [960, 620], [640, 720]]
  const problems = []
  const totals = []
  try {
    for (const [i, [w, h]] of sizes.entries()) {
      const size = `${w}x${h}`
      const S = steps(w, h)
      const owed = numbered(S)
      const file = path.join(out, `steps-${w}.json`)
      fs.writeFileSync(file, JSON.stringify(S, null, 1))
      const since = Date.now() - 2000
      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'Settings8' + mode, '-Script', file, '-Fresh', '-TimeoutSec', String(TIMEOUT), ...(i === 0 ? [] : ['-NoBuild'])]
      // The first size also builds the app, which takes a few minutes of its own.
      const r = spawnSync('powershell.exe', args, { cwd: root, encoding: 'utf8', env: { ...process.env, TEMP: tmp, TMP: tmp }, maxBuffer: 64 * 1024 * 1024, timeout: (TIMEOUT + (i === 0 ? 900 : 120)) * 1000 })
      const output = `${r.stdout || ''}${r.stderr || ''}`
      console.log(`--- ${size}`)
      for (const line of output.split(/\r?\n/)) if (/\[script|\[shot|BUILD|error|TIMED|unhandled|PROBLEMS/i.test(line) && !/^\[script\] keys /.test(line)) console.log(line.slice(0, 420))
      const unbuilt = /BUILD FAILED/.test(output)
      const built = i === 0 && !unbuilt ? builtProblems(path.join(root, '.shots', 'Settings8' + mode, 'out'), since) : []
      const verdict = judge(owed, { output, status: r.status, signal: r.signal, error: r.error ? r.error.message : '' }, (name) => {
        const f = path.join(out, name)
        const st = fs.existsSync(f) ? fs.statSync(f) : null
        return { exists: !!st, fresh: !!st && st.mtimeMs >= since, bytes: st ? st.size : 0 }
      })
      totals.push(`${size}: ${verdict.steps} of ${owed.steps.length} steps reported back, ${verdict.keys} of ${owed.keys} key presses sent, ${verdict.shots} of ${owed.shots.length} screenshots written`)
      for (const b of [...built, ...verdict.bad]) problems.push(`${size}: ${b}`)
      // Without a whole build of this run there is nothing to trust in the sizes that would reuse it.
      if (i === 0 && (built.length || unbuilt)) {
        problems.push(`the other ${sizes.length - 1} window sizes were not run: they would have used an old or broken build`)
        break
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  console.log(`Screenshots: ${out}`)
  for (const t of totals) console.log(t)
  if (!problems.length) {
    console.log('All steps passed')
    return
  }
  for (const p of problems) console.log(`PROBLEM ${p}`)
  console.log(`FAILED: ${problems.length} problem(s) above`)
  process.exitCode = 1
}

/**
 * The verdict, tried on runs that went wrong in every way it must catch, and on one that went right. It runs no app.
 * A verdict that lets a broken run pass (or fails a clean one) exits 1.
 */
function selftest() {
  const S = [{ js: `return 'ready'` }, { keys: ['Tab', 'Tab'] }, { js: `return 'two'`, shot: 'a.png' }, { js: `return 'three'` }, { shot: 'b.png' }]
  const owed = numbered(S)
  const clean = ['[script] #1 ready', '[script] keys Tab, Tab: window open', '[script] #2 two', '[shot] a.png', '[script] #3 three', '[shot] b.png'].join('\n')
  const good = () => ({ exists: true, fresh: true, bytes: 64_000 })
  const end = { status: 0, signal: null, error: '' }
  const cases = [
    ['a clean run', clean, end, good, true],
    ['a check that failed', clean.replace('[script] #2 two', '[script error] #2 The row vanished'), end, good, false],
    ['a failure with no step number', `${clean}\n[script error] Cannot read properties of null`, end, good, false],
    ['a step that never ran', clean.replace('[script] #3 three\n', ''), end, good, false],
    ['nothing printed at all (the app never started)', '', end, good, false],
    ['a step reporting PROBLEMS', clean.replace('#2 two', '#2 audit: PROBLEMS: control past its pane: Save key'), end, good, false],
    ['a step that was SKIPPED', clean.replace('#2 two', '#2 SKIPPED kept-row check'), end, good, false],
    ['a step that found its page missing', clean.replace('#2 two', '#2 missing settings-team'), end, good, false],
    ['a key press that was not sent', clean.replace('[script] keys Tab, Tab: window open\n', ''), end, good, false],
    ['a window gone after a key press', clean.replace('window open', 'window gone'), end, good, false],
    ['a screenshot that was not taken', clean.replace('[shot] b.png', ''), end, good, false],
    ['a screenshot missing from disk', clean, end, (n) => (n === 'b.png' ? { exists: false, fresh: false, bytes: 0 } : good()), false],
    ['a screenshot left over from an earlier run', clean, end, (n) => (n === 'a.png' ? { exists: true, fresh: false, bytes: 64_000 } : good()), false],
    ['a blank screenshot', clean, end, (n) => (n === 'a.png' ? { exists: true, fresh: true, bytes: 3_100 } : good()), false],
    ['an app that did not build', `BUILD FAILED\n${clean}`, end, good, false],
    ['a run cut off by its time limit', `${clean.split('\n').slice(0, 3).join('\n')}\nTIMED OUT after 480 s (killed)`, end, good, false],
    ['an error on the page', `${clean}\n[script] page error: Uncaught TypeError: x is not a function`, end, good, false],
    ['a renderer that crashed', `${clean}\n[script] renderer gone: crashed`, end, good, false],
    ['a window that was asked to close', `${clean}\n[script] window: close asked`, end, good, false],
    ['a runner that exited with an error', clean, { status: 1, signal: null, error: '' }, good, false],
    ['a runner that could not be started', '', { status: null, signal: null, error: 'spawnSync powershell.exe ENOENT' }, good, false],
    ['a runner killed for taking too long', clean, { status: null, signal: 'SIGTERM', error: 'spawnSync powershell.exe ETIMEDOUT' }, good, false],
  ]
  let wrong = 0
  let tried = 0
  const say = (name, bad, wantClean) => {
    const right = (bad.length === 0) === wantClean
    tried++
    if (!right) wrong++
    console.log(`${right ? 'ok   ' : 'WRONG'} ${name}: ${bad.length ? `failed (${bad[0].slice(0, 110)})` : 'passed'}`)
  }
  for (const [name, output, ended, info, wantClean] of cases) say(name, judge(owed, { output, ...ended }, info).bad, wantClean)
  // The build check, on folders made for it.
  const dir = fs.mkdtempSync(path.join(root, '.shots', 'settings8-selftest-'))
  try {
    const whole = ['main/index.js', 'preload/index.cjs', 'renderer/index.html', 'renderer/assets/index-1.js', 'renderer/assets/index-1.css']
    const builds = [
      ['a whole build made in this run', whole, Date.now() - 60_000, true],
      ['a build with no window code', whole.filter((f) => f !== 'renderer/assets/index-1.js'), Date.now() - 60_000, false],
      ['a build with no window styles', whole.filter((f) => f !== 'renderer/assets/index-1.css'), Date.now() - 60_000, false],
      ['a build with no main process', whole.filter((f) => f !== 'main/index.js'), Date.now() - 60_000, false],
      ['a build with no window page', whole.filter((f) => f !== 'renderer/index.html'), Date.now() - 60_000, false],
      ['a build left over from an earlier run', whole, Date.now() + 60_000, false],
      ['no build at all', [], Date.now() - 60_000, false],
    ]
    for (const [name, files, since, wantClean] of builds) {
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir, { recursive: true })
      for (const f of files) {
        fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
        fs.writeFileSync(path.join(dir, f), 'x')
      }
      say(name, builtProblems(dir, since), wantClean)
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  // The numbering itself: a wrapped step keeps its own words behind its number.
  const numberedRight = S[0].js.includes(`return 'ready'`) && S[0].js.includes(`return '#1 '`) && S[2].js.includes(`new Error('#2 '`) && owed.steps.length === 3 && owed.keys === 1 && owed.shots.join() === 'a.png,b.png'
  say('steps are numbered (3 steps, 1 key press, 2 screenshots owed)', numberedRight ? [] : ['the steps were not numbered as expected'], true)
  console.log(wrong ? `FAILED: the verdict is wrong in ${wrong} of ${tried} cases` : `All ${tried} verdict cases are judged rightly`)
  process.exitCode = wrong ? 1 : 0
}

if (mode === 'selftest') selftest()
else run()
