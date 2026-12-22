// Settings, Work copies, in the isolated demo app: light, dark and compact, then the button and Bring back for real.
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
  put(at, 'node_modules/kit/data.js', 'x'.repeat(3_000_000 + id * 700_000))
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

const PRE = `const sl = (ms) => new Promise(r => setTimeout(r, ms)); const S = () => window.__ensemble.getState();
const dlg = () => document.querySelector('[role=dialog]'); const txt = (el) => (el?.innerText || '').replace(/\\s+/g, ' ').trim();
const P = () => document.querySelector('[data-work-copies]'); const btn = (re, at = P()) => [...at.querySelectorAll('button')].find(b => re.test(txt(b)));
const fold = async (re) => { const b = btn(re); if (b && b.getAttribute('aria-expanded') !== 'true') { b.click(); await sl(250) } return !!b };
const until = async (f, ms = 40000) => { const e = Date.now() + ms; while (!f()) { if (Date.now() > e) throw Error('timed out: ' + f); await sl(150) } };
const show = () => { const pane = dlg().querySelector('[data-st-pane]'); const row = P().closest('.srow').previousElementSibling; pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - 12 };
const wide = () => { const p = dlg().querySelector('[data-st-pane]'); return p.scrollWidth > p.clientWidth + 1 ? 'SCROLLS SIDEWAYS' : 'fits' };`
const steps = [
  { size: [1280, 900], theme: 'light', wait: 1500 },
  { js: `${PRE}
for (let i = 0; i < 8; i++) { const b = [...document.querySelectorAll('button')].find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim())); if (!b) break; b.click(); await sl(700) }
for (const cwd of ${JSON.stringify(projects)}) await ensemble.createChat({ cwd, title: cwd.split(/[\\\\/]/).pop() });
S().setModal({ kind: 'settings' }); await sl(700);
[...dlg().querySelectorAll('[data-st-nav] button')].find(b => txt(b).startsWith('Models')).click(); await sl(500);
await until(() => P() && btn(/^Free up/) && !btn(/^Free up/).disabled); await sl(800); show(); await sl(300);
return txt(P().closest('.srow')) + ' || ' + wide()`, wait: 300, shot: 'settings-light.png' },
  { js: `${PRE} await fold(/^Kept, and why/); await sl(200); show(); await sl(200); return 'KEPT: ' + txt(P().querySelector('ul')) + ' || ' + wide()`, wait: 300, shot: 'settings-kept-light.png' },
  { theme: 'dark', wait: 600, shot: 'settings-kept-dark.png' },
  { size: [760, 760], wait: 900, js: `${PRE} show(); await sl(300); return 'compact: ' + wide()`, shot: 'settings-compact-dark.png' },
  { theme: 'light', wait: 600, shot: 'settings-compact-light.png' },
  { size: [1280, 900], theme: 'light', wait: 700 },
  { js: `${PRE} const line = txt(btn(/^Free up/)); btn(/^Free up/).focus(); const focused = txt(document.activeElement); btn(/^Free up/).click(); await sl(400); const during = txt(P()).slice(0, 90);
await until(() => !btn(/Free up|Cleaning/)); await sl(1500); await fold(/^Removed/); show(); await sl(300);
return line + ' | focused: ' + focused + ' | during: ' + during + ' | after: ' + txt(P()).slice(0, 420) + ' | said: ' + [...document.querySelectorAll('[role=status],[role=alert]')].map(txt).filter(x => /freed/.test(x)).join(' ')`, wait: 200, shot: 'settings-removed-light.png' },
  { js: `${PRE} const b = btn(/^Bring back/); const name = b.getAttribute('aria-label'); b.click(); await until(() => /Brought back/.test(txt(P()))); await sl(300); return name + ' -> ' + txt([...P().querySelectorAll('ul')].at(-1)).slice(0, 200)`, wait: 300, shot: 'settings-back-light.png' },
  { js: `${PRE} const seg = [...dlg().querySelectorAll('[role=tab]')].find(b => txt(b) === 'Never'); seg.click(); await sl(500); return 'setting now: ' + JSON.stringify(S().settings.cleanWorkCopies) + ', shown: ' + seg.getAttribute('aria-selected')`, wait: 200 },
]
fs.writeFileSync(path.join(out, 'steps.json'), JSON.stringify(steps, null, 1))
const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'scripts', 'shoot-own.ps1'), '-Name', 'cleanup81', '-Script', path.join(out, 'steps.json'), '-Fresh', '-TimeoutSec', '150'],
  { cwd: root, encoding: 'utf8', env: { ...process.env, TEMP: temp, TMP: temp } })
fs.writeFileSync(path.join(out, 'visual-log.txt'), r.stdout + r.stderr)
console.log(r.stdout, r.stderr)
const left = projects.map((p) => execFileSync('git', ['worktree', 'list'], { cwd: p, encoding: 'utf8', env }).trim().split('\n').map((l) => l.replace(/\s+/g, ' ').split('/').pop()))
const branches = projects.map((p) => execFileSync('git', ['branch', '--list', 'task/*'], { cwd: p, encoding: 'utf8', env }).trim().split('\n').length)
console.log('on disk now:', JSON.stringify(left), 'task branches still there:', JSON.stringify(branches))
process.exit(/script error|BUILD FAILED|TIMED OUT|SIDEWAYS|blank frame/.test(r.stdout) ? 1 : 0)
