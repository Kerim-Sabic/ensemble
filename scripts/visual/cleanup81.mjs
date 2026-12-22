// The first notice, Settings and Discard in the isolated demo app: light, dark and compact, then every button for real.
//   node scripts/visual/cleanup81.mjs
// The two projects and their old work copies are made here, in this run's own temp folder under .shots, and are the only
// ones the scripted app may look at (it never sees a real checkout). Nothing is signed in to and no real folder is touched.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const out = path.join(root, '.shots', 'cleanup81')
const temp = path.join(out, 'visual-tmp')
fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
fs.mkdirSync(temp, { recursive: true })
const past = new Date(Date.now() - 16 * 86_400_000)
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)))
const git = (cwd, date, ...a) => execFileSync('git', ['-c', 'user.name=Demo', '-c', 'user.email=demo@localhost', ...a], { cwd, windowsHide: true, stdio: 'pipe', env: { ...env, GIT_AUTHOR_DATE: date.toISOString(), GIT_COMMITTER_DATE: date.toISOString() } })
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text) }
const age = (dir, date) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) { const at = path.join(dir, d.name); if (d.isDirectory()) age(at, date); fs.utimesSync(at, date, date) } fs.utimesSync(dir, date, date) }
const projects = ['harbor-shop', 'northwind-site'].map((name) => {
  const dir = path.join(temp, 'projects', name)
  put(dir, 'package.json', '{"name":"shop"}\n')
  put(dir, 'src/app.js', 'export const price = 10\n')
  put(dir, '.gitignore', 'node_modules\n.env\n*.mp4\n')
  git(path.dirname(dir), past, 'init', '-q', '-b', 'main', name)
  git(dir, past, 'config', 'core.autocrlf', 'false')
  git(dir, past, 'add', '-A')
  git(dir, past, 'commit', '-q', '-m', 'start')
  return dir
})
const copy = (project, id, slug, date = past, extra = () => {}) => {
  const at = `${project}-wt-t${id}`
  git(project, date, 'worktree', 'add', '-q', '-b', `task/t${id}-${slug}`, at)
  put(at, 'src/app.js', `export const price = ${id}\n`)
  git(at, date, 'commit', '-q', '-am', slug)
  put(at, 'node_modules/kit/package.json', '{"name":"kit"}')
  put(at, 'node_modules/kit/data.js', 'x'.repeat(3_000_000 + id * 700_000))
  put(at, 'node_modules/.package-lock.json', '{}')
  extra(at)
  age(at, date)
  fs.utimesSync(path.join(project, '.git', 'worktrees', path.basename(at), 'HEAD'), date, date)
}
const [shop, site] = projects
;['pricing-page', 'checkout-endpoint', 'search-box', 'order-emails'].forEach((s, i) => copy(shop, i + 1, s))
;['landing-hero', 'contact-form', 'blog-index'].forEach((s, i) => copy(site, i + 1, s))
copy(shop, 8, 'gift-cards', past, (at) => put(at, 'src/gift.js', 'not committed\n'))
copy(shop, 9, 'api-keys', past, (at) => put(at, '.env', 'KEY=invented\n'))
copy(site, 7, 'intro-film', past, (at) => put(at, 'intro.mp4', 'invented'))
copy(site, 8, 'newsletter', new Date(Date.now() - 2 * 86_400_000))
git(site, past, 'worktree', 'add', '-q', '-b', 'redesign', path.join(path.dirname(site), 'northwind-redesign'))

copy(shop, 5, 'gift-wrap', past, (at) => { put(at, '.env', 'KEY=invented\n'); put(at, 'src/wrap.js', 'not committed\n') })

// The scripted app's own records of most of these: tasks that ended, and one that waits for review. The rest have none.
const data = path.join(temp, 'ensemble-demo-cleanup81')
const at = past.getTime()
const task = (chatId, project, id, slug, title, status = 'cancelled', made = at) => ({
  id: `t${id}`, chatId, title, brief: 'Scripted.', from: 'main', to: 'main', status, createdAt: at, startedAt: at, finishedAt: at, result: 'Scripted.',
  worktree: { path: `${project}-wt-t${id}`, branch: `task/t${id}-${slug}`, base: 'main', baseSha: execFileSync('git', ['rev-parse', 'main'], { cwd: project, encoding: 'utf8', env }).trim(), repo: project, state: 'active', createdAt: made },
})
const chats = [
  ['cvisualshop01', shop, [[1, 'pricing-page', 'Pricing page'], [2, 'checkout-endpoint', 'Checkout endpoint'], [3, 'search-box', 'Search box'], [4, 'order-emails', 'Order emails'], [5, 'gift-wrap', 'Gift wrapping', 'done'], [8, 'gift-cards', 'Gift cards'], [9, 'api-keys', 'Keys for the shipping API']]],
  ['cvisualsite01', site, [[7, 'intro-film', 'Film for the front page'], [8, 'newsletter', 'Newsletter sign-up', undefined, Date.now()]]],
]
put(data, 'chats.json', JSON.stringify(chats.map(([id, cwd]) => ({ id, title: path.basename(cwd), titleLocked: true, cwd, createdAt: at, updatedAt: at, permission: 'auto', sessions: {}, folderId: null }))))
for (const [id, cwd, list] of chats) put(data, `chats/${id}/tasks.json`, JSON.stringify(list.map(([n, slug, title, status, made]) => task(id, cwd, n, slug, title, status, made))))

// One that went before, of a project whose folder has another name by now.
const old = path.join(temp, 'projects', 'spring-catalogue')
const oldHeld = path.join(temp, 'projects', '.ensemble-set-aside', '0a1b2c3d4e', 'spring-catalogue-wt-t1')
put(oldHeld, 'prices.xlsx', 'invented '.repeat(300_000))
put(data, 'work-copies.json', JSON.stringify({ v: 2, journals: [], history: [{ id: 'wcvisual01', at: Date.now() - 6 * 86_400_000, path: `${old}-wt-t1`, repo: old, branch: 'task/t1-price-list', sha: 'c'.repeat(40), bytes: 2_600_000, auto: false, key: '0a1b2c3d4e', title: 'Price list for spring', aged: 6 * 86_400_000, held: { dir: oldHeld, bytes: 2_700_000, files: 1, items: [{ name: 'prices.xlsx', bytes: 2_700_000 }], more: 0 } }] }))

const PRE = `const sl = (ms) => new Promise(r => setTimeout(r, ms)); const S = () => window.__ensemble.getState();
const dlg = () => document.querySelector('[role=dialog]'); const txt = (el) => (el?.innerText || '').replace(/\\s+/g, ' ').trim();
const P = () => document.querySelector('[data-work-copies]'); const btn = (re, at = P()) => [...at.querySelectorAll('button')].find(b => re.test(txt(b)));
const fold = async (re) => { const b = btn(re); if (b && b.getAttribute('aria-expanded') !== 'true') { b.click(); await sl(250) } return !!b };
const until = async (f, ms = 40000) => { const e = Date.now() + ms; while (!f()) { if (Date.now() > e) throw Error('timed out: ' + f); await sl(150) } };
const show = () => { const pane = dlg().querySelector('[data-st-pane]'); const row = P().closest('.srow').previousElementSibling; pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12 };
const low = () => { const pane = dlg().querySelector('[data-st-pane]'); pane.scrollTop += btn(/^Set aside/).getBoundingClientRect().top - pane.getBoundingClientRect().top - 12 };
const wide = () => { const p = dlg().querySelector('[data-st-pane]'); return p.scrollWidth > p.clientWidth + 1 ? 'SCROLLS SIDEWAYS' : 'fits' };`
const N = `const note = () => document.querySelector('[data-copies-notice]'); const nb = (re) => [...note().querySelectorAll('button')].find(b => re.test(txt(b)) || re.test(b.getAttribute('aria-label') || ''));`
const steps = [
  { size: [1280, 900], theme: 'light', wait: 1500 },
  { js: `${PRE} ${N}
for (let i = 0; i < 8; i++) { const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim())); if (!b) break; b.click(); await sl(700) }
await ensemble.workCopies(true); await until(note); await sl(400);
return 'NOTICE: ' + txt(note()) + ' | focus stays: ' + !note().contains(document.activeElement) + ' | chosen: ' + JSON.stringify(S().settings.cleanWorkCopies)`, wait: 300, shot: 'notice-light.png' },
  { theme: 'dark', wait: 600, shot: 'notice-dark.png' },
  { size: [760, 760], wait: 900, js: `${PRE} ${N} const r = note()?.getBoundingClientRect(); return 'compact notice: ' + (r ? [r.left, r.top, r.right, r.bottom].map(Math.round).join(',') : 'none')`, shot: 'notice-compact-dark.png' },
  { size: [1280, 900], theme: 'light', wait: 700 },
  { js: `${PRE} ${N} nb(/^Look first/).click(); await until(() => dlg() && P()); await sl(900); show(); await sl(300); return 'LOOK FIRST: ' + txt(P().closest('.srow').previousElementSibling) + ' || ' + txt(P().closest('.srow')) + ' || ' + wide()`, wait: 300, shot: 'settings-light.png' },
  { js: `${PRE} await fold(/^Look like/); await fold(/^Kept, and why/); await sl(200); show(); await sl(200); return 'GROUPS: ' + txt(P()) + ' || ' + wide()`, wait: 300, shot: 'settings-kept-light.png' },
  { theme: 'dark', wait: 600, shot: 'settings-kept-dark.png' },
  { size: [760, 760], wait: 900, js: `${PRE} show(); await sl(300); return 'compact: ' + wide()`, shot: 'settings-compact-dark.png' },
  { theme: 'light', wait: 600, shot: 'settings-compact-light.png' },
  { size: [1280, 900], theme: 'light', wait: 700 },
  { js: `${PRE} const box = dlg().querySelector('input[aria-label="Search settings"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; const seen = [];
for (const q of ['disk space', 'worktree', 'clean up', 'free space', 'storage']) { set.call(box, q); box.dispatchEvent(new Event('input', { bubbles: true })); await sl(350); seen.push(q + ': ' + (/Work copies/.test(txt(dlg().querySelector('[data-st-pane]') || dlg())) ? 'found' : 'NOT FOUND')) }
return seen.join(', ')`, wait: 200, shot: 'settings-search-light.png' },
  { js: `${PRE} const box = dlg().querySelector('input[aria-label="Search settings"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, ''); box.dispatchEvent(new Event('input', { bubbles: true })); await sl(400);
const nav = [...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith('On this computer')); nav && nav.click(); await until(P); await sl(500);
const line = txt(btn(/^Clean up/).parentElement); btn(/^Clean up/).focus(); const focused = txt(document.activeElement); btn(/^Clean up/).click(); await sl(400); const during = txt(P()).slice(0, 90);
await until(() => !btn(/^Clean/), 90000); await sl(1200); await fold(/^Look like/); btn(/^Remove these/).click(); await until(() => !btn(/^Look like/), 60000); await sl(1200); await fold(/^Set aside/); low(); await sl(300);
return line + ' | focused: ' + focused + ' | during: ' + during + ' | after: ' + txt(P()).slice(0, 1100) + ' | said: ' + [...document.querySelectorAll('[role=status],[role=alert]')].map(txt).filter(x => /freed .* now|and freed/.test(x)).join(' ')`, wait: 200, shot: 'settings-aside-light.png' },
  { theme: 'dark', wait: 600, shot: 'settings-aside-dark.png' },
  { js: `${PRE} const li = [...P().querySelectorAll('li')].find(x => /Price list for spring/.test(txt(x))); btn(/^Bring back/, li).click(); await until(() => btn(/^Open the folder/, li)); document.querySelectorAll('[aria-label="Dismiss"]').forEach(b => b.click()); await sl(300); low(); return 'PROJECT AWAY: ' + txt(li) + ' || ' + wide()`, wait: 300, shot: 'settings-away-dark.png' },
  { theme: 'light', wait: 600, shot: 'settings-away-light.png' },
  { js: `${PRE} btn(/^Delete all now/).click(); btn(/^Delete now/).click(); await sl(400); low(); return 'DELETE NOW: ' + [...P().querySelectorAll('[role=group] [role=status]')].map(txt).join(' || ') + ' || ' + wide()`, wait: 300, shot: 'settings-delete-light.png' },
  { theme: 'dark', wait: 600, shot: 'settings-delete-dark.png' },
  { size: [760, 760], wait: 900, js: `${PRE} low(); await sl(300); return 'compact: ' + wide()`, shot: 'settings-delete-compact-dark.png' },
  { size: [1280, 900], theme: 'light', wait: 700, js: `${PRE} const g = [...P().querySelectorAll('li [role=group]')][0]; btn(/^Delete for good/, g).click(); await until(() => btn(/^Removed/)); await sl(500); btn(/^Keep/).click(); await sl(300); await fold(/^Removed/); return 'after Delete now: ' + txt([...P().querySelectorAll('ul')].at(-1)).slice(0, 300)`, shot: 'settings-deleted-light.png' },
  { js: `${PRE} const b = btn(/^Bring back/); const name = b.getAttribute('aria-label'); b.click(); await until(() => /Brought back/.test(txt(P()))); await sl(300); return name + ' -> ' + [...P().querySelectorAll('li')].map(txt).find(x => /Brought back/.test(x)) + ' | said: ' + [...document.querySelectorAll('[role=status],[role=alert]')].map(txt).filter(x => /It is back/.test(x)).join(' ')`, wait: 300, shot: 'settings-back-light.png' },
  { js: `${PRE} const seg = (t) => [...dlg().querySelectorAll('[role=tab]')].find(b => txt(b) === t); seg('30 days').click(); await sl(400); const on = S().settings.cleanWorkCopies; seg('Never').click(); await until(() => S().settings.cleanWorkCopies === null, 8000); return 'setting: ' + JSON.stringify([on, S().settings.cleanWorkCopies]) + ', notice after an answer: ' + !!document.querySelector('[data-copies-notice]')`, wait: 200 },
  { js: `${PRE} S().setModal(null); await sl(400); [...document.querySelectorAll('button,[role=button],a')].find(b => /^harbor-shop/.test(txt(b))).click(); await sl(1500); S().setModal({ kind: 'review', chatId: 'cvisualshop01', taskId: 't5' }); await until(() => dlg() && [...dlg().querySelectorAll('button')].some(b => /^Discard/.test(txt(b)))); await until(() => [...dlg().querySelectorAll('p')].some(p => /^Merging also/.test(txt(p)))); await sl(300); return 'MERGE: ' + [...dlg().querySelectorAll('p')].map(txt).find(x => /^Merging also/.test(x))`, wait: 300, shot: 'merge-light.png' },
  { theme: 'dark', wait: 600, shot: 'merge-dark.png' },
  { theme: 'light', wait: 600 },
  { js: `${PRE} const d = [...dlg().querySelectorAll('button')].find(b => /^Discard/.test(txt(b))); d.click(); await until(() => /Only here/.test(txt(dlg())), 15000); await sl(300);
return 'DISCARD: ' + txt([...dlg().querySelectorAll('[role=status]')].find(x => /Only here/.test(txt(x))))`, wait: 300, shot: 'discard-light.png' },
  { theme: 'dark', wait: 600, shot: 'discard-dark.png' },
]
fs.writeFileSync(path.join(out, 'steps.json'), JSON.stringify(steps, null, 1))
const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'cleanup81', '-Script', path.join(out, 'steps.json'), '-TimeoutSec', '300'],
  { cwd: root, encoding: 'utf8', env: { ...process.env, TEMP: temp, TMP: temp, GIT_CEILING_DIRECTORIES: temp } })
fs.writeFileSync(path.join(out, 'visual-log.txt'), r.stdout + r.stderr)
console.log(r.stdout, r.stderr)
const left = projects.map((p) => execFileSync('git', ['worktree', 'list'], { cwd: p, encoding: 'utf8', env }).trim().split('\n').map((l) => l.replace(/\s+/g, ' ').split('/').pop()))
const branches = projects.map((p) => execFileSync('git', ['branch', '--list', 'task/*'], { cwd: p, encoding: 'utf8', env }).trim().split('\n').length)
console.log('on disk now:', JSON.stringify(left), 'task branches still there:', JSON.stringify(branches))
process.exit(/script error|BUILD FAILED|TIMED OUT|SIDEWAYS|blank frame|NOT FOUND/.test(r.stdout) ? 1 : 0)
