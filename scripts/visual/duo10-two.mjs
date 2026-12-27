// Two demo copies of the app on this computer, as two people on two computers: one bare Git repository
// between them, never both sure of the other. Everything stands in a folder of its own.
//   node scripts/visual/duo10-two.mjs <empty folder to work in> [folder for pictures]
// Needs a build in .shots/Duo (scripts/shoot-own.ps1 makes one, or electron-vite build --outDir .shots/Duo/out).
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '../..')
const own = path.join(root, '.shots', 'Duo')
const dir = path.resolve(process.argv[2] || '')
const shots = path.resolve(process.argv[3] || path.join(dir, 'shots'))
if (!process.argv[2] || (fs.existsSync(dir) && fs.readdirSync(dir).length)) throw new Error('Give a folder that is empty or not there yet.')
fs.mkdirSync(dir, { recursive: true })
fs.mkdirSync(shots, { recursive: true })
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@localhost', '-c', 'core.autocrlf=false', ...a], { cwd, encoding: 'utf8' }).trim()
const put = (base, f, t) => {
  fs.mkdirSync(path.dirname(path.join(base, f)), { recursive: true })
  fs.writeFileSync(path.join(base, f), t)
}
const remote = path.join(dir, 'website.git')
const his = path.join(dir, 'kerim', 'website')
fs.mkdirSync(his, { recursive: true })
git(dir, 'init', '-q', '--bare', '-b', 'main', remote)
git(his, 'init', '-q', '-b', 'main')
put(his, 'README.md', '# Website\n')
put(his, 'src/pricing.js', Array.from({ length: 24 }, (_, i) => `export const row${i + 1} = ${i + 1}`).join('\n') + '\n')
put(his, '.gitignore', '.env\nnode_modules/\n')
git(his, 'add', '-A')
git(his, 'commit', '-qm', 'Begin')
// Git goes to the network only, so the made-up repository answers as if over SSH.
const far = path.join(dir, 'far.sh').replace(/\\/g, '/')
fs.writeFileSync(far, `#!/bin/sh\nshift\ncd "${dir.replace(/\\/g, '/')}" || exit 1\ncase "$1" in git-upload-pack*|git-receive-pack*) eval "git \${1#git-}" ;; *) exit 1 ;; esac\n`, { mode: 0o755 })
Object.assign(process.env, { GIT_SSH_COMMAND: `sh "${far}"`, GIT_SSH_VARIANT: 'simple' })
git(his, 'remote', 'add', 'origin', 'shop@far.example:website.git')
git(his, 'push', '-q', '-u', 'origin', 'main')
put(his, 'src/header.js', 'export const header = "Kerim, not pushed"\n')
put(his, '.env', 'API_KEY=his-own\n')
put(his, 'deploy.pem', '-----BEGIN PRIVATE KEY-----\nx\n')

let failed = 0
const check = (name, ok, detail = '') => {
  if (!ok) failed++
  if (!ok) process.exitCode = 1
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${String(detail).slice(0, 600)}`}`)
}

/** One run of one person's app. `on` answers lines it prints; resolves with what the steps returned. */
function run(who, name, steps, on = () => {}) {
  const script = path.join(shots, `${name}.json`)
  fs.writeFileSync(script, JSON.stringify([{ size: [1120, 800], theme: 'light', wait: 1500 }, { js: START, wait: 500 }, ...steps]))
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CLAUDE_CODE_|CLAUDE_CONFIG_DIR$|CLAUDE_PID$|ELECTRON_RUN_AS_NODE$)/.test(k)))
  Object.assign(env, { ENSEMBLE_SCRIPT: script, ENSEMBLE_DATA: path.join(dir, who, 'data'), ENSEMBLE_DEMO: '1', ENSEMBLE_NO_MICA: '1', ENSEMBLE_HIDDEN: '1', ENSEMBLE_DEMO_SPEED: '4' })
  const p = spawn(path.join(root, 'node_modules/electron/dist', process.platform === 'win32' ? 'electron.exe' : 'electron'), [own], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  return new Promise((done) => {
    const got = {}
    let rest = ''
    const timer = setTimeout(() => p.kill(), 170_000)
    p.stdout.on('data', (d) => {
      rest += d
      const lines = rest.split('\n')
      rest = lines.pop()
      for (const l of lines) {
        const m = /^\[script\] (\w+)=(.*)$/.exec(l.trim())
        if (m) {
          got[m[1]] = JSON.parse(m[2])
          on(m[1], got[m[1]])
        } else if (/^\[(script error|unhandled)|page error|look took/.test(l)) console.log(`     ${name}: ${l.trim().slice(0, 300)}`)
      }
    })
    p.on('exit', () => {
      clearTimeout(timer)
      fs.rmSync(script, { force: true })
      done(got)
    })
  })
}
const START = `for (let i = 0; i < 10; i++) { if (window.__ensemble.getState().settings.onboarded) break; const all = [...document.querySelectorAll('button')].filter(b => !b.disabled); const find = re => all.find(b => re.test(b.textContent.trim())); const b = find(/^(Continue|Start using|Start with|Get started|Start working|Done|Finish|Open Ensemble)/) || find(/^Skip/); if (!b) break; b.click(); await new Promise(r => setTimeout(r, 700)); }
window.press = (re) => { const b = [...document.querySelectorAll('[role=dialog] button, [role=menuitem]')].filter(b => re.test(b.textContent.trim()) && !b.disabled).pop(); if (!b) throw new Error('no button ' + re + ' among ' + [...document.querySelectorAll('[role=dialog] button')].map(b => b.textContent.trim()).join(' / ')); b.click(); return true };
window.write = (el, v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })) };
window.box = (re) => [...document.querySelectorAll('[role=dialog] input, [role=dialog] textarea')].find(e => re.test(e.placeholder));
window.till = async (f, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await new Promise(r => setTimeout(r, 250)) } return null };
window.rooms = (d) => window.dispatchEvent(new CustomEvent('ensemble:rooms', { detail: d }));
window.mine = async () => { for (const c of window.__ensemble.getState().chats) { const i = await window.ensemble.space('info', c.id); if (i) return i } return null };`
const say = (key, js, more = {}) => ({ js: `const v = await (async () => { ${js} })(); return ${JSON.stringify(`${key}=`)} + JSON.stringify(v ?? null)`, wait: 300, ...more })

// 1. Kerim: one press, one code. Then his computer goes off.
const a1 = await run('kerim', 'a1', [
  say('chat', `const c = await window.ensemble.createChat({ cwd: ${JSON.stringify(his)}, title: 'Website' }); await window.__ensemble.getState().openChat(c.id); window.chat = c.id; const t = Date.now(); const l = await window.ensemble.space('look', c.id); console.warn('look took ' + (Date.now() - t) + ' ms, ok: ' + l.ok); rooms({ kind: 'share', chatId: c.id }); if (!(await till(() => box(/Kerim/), 40000))) return document.querySelector('[role=dialog]').innerText; write(box(/Kerim/), 'Kerim'); return document.querySelector('[role=dialog]').innerText`, { wait: 50, shot: 'duo-1-looking.png' }),
  say('looked', `await till(() => [...document.querySelectorAll('[role=dialog] button')].some(b => /Agree and get/.test(b.textContent) && !b.disabled)); return document.querySelector('[role=dialog]').innerText`, { wait: 600, shot: 'duo-1-agree.png' }),
  say('code', `press(/Agree and get the code/); const i = await till(async () => { const i = await mine(); return i && i.code && !i.waiting ? i : null }); return i && i.code`, { wait: 1200 }),
])
check('Kerim reads what goes and what stays before anything is sent', /Goes to/.test((a1.looked || '')) && /deploy\.pem/.test((a1.looked || '')) && /1 file you changed/.test((a1.looked || '')), (a1.looked || ''))
check('the window can be used while the project is still being looked at', /Your name/.test(a1.chat || ''), a1.chat)
check('one press gives one code', /^ensemble-join:/.test(a1.code || ''), a1.code)

const stop = () => {
  if (!failed) return
  console.log('Stopped: the next steps stand on this one.')
  process.exit(1)
}
stop()

// 2. Ana, while Kerim is off.
let hers = ''
const b1 = await run(
  'ana',
  'b1',
  [
    say('ask', `rooms({ kind: 'join' }); await till(() => box(/ensemble-join/)); write(box(/ensemble-join/), ${JSON.stringify(a1.code)}); await till(() => box(/Ana/)); write(box(/Ana/), 'Ana'); return document.querySelector('[role=dialog]').innerText`, { wait: 600, shot: 'duo-2-join.png' }),
    say('joined', `press(/Agree and join/); return await till(async () => { const i = await mine(); return i && i.pieces.some(p => p.first && p.state === 'taken') ? i : null })`, { wait: 3000 }),
    say('handed', `const i = await mine(); rooms({ kind: 'share', chatId: i.chatId }); await till(() => document.querySelector('[role=dialog]')); await window.ensemble.space('sync', i.chatId); await till(() => [...document.querySelectorAll('[role=dialog] button')].some(b => /^Hand over$/.test(b.textContent.trim()))); press(/^Hand over$/); await till(() => box(/What is finished/)); write(box(/What is finished/), 'Yearly prices'); await new Promise(r => setTimeout(r, 200)); press(/^Hand over$/); return !!(await till(async () => (await mine()).pieces.some(p => p.mine && p.title === 'Yearly prices')))`, { wait: 2500 }),
    say('said', `const i = await mine(); const c = i.chatId; const r = [await window.ensemble.space('share', c, { title: 'Contact form' }), await window.ensemble.space('part', c, { what: 'Checkout page', state: 'doing', mine: true, files: ['src/checkout'] }), await window.ensemble.space('note', c, 'Currency', 'All prices are in euro, with tax.'), await window.ensemble.space('say', c, 'Yearly prices are in. I start on the checkout.')]; await till(async () => { const i = await window.ensemble.space('sync', c); return !i.waiting }); return r`, { wait: 300 }),
  ],
  (key, v) => {
    if (key === 'joined' && v) {
      hers = v.folder
      put(hers, '.env', 'API_KEY=her-own\n')
      put(hers, 'src/pricing.js', fs.readFileSync(path.join(hers, 'src/pricing.js'), 'utf8').replace('row10 = 10', 'row10 = 10 * 12 // a year'))
    }
    if (key === 'handed') put(hers, 'src/contact.js', 'export const contact = "form"\n')
  },
)
check('Ana sees where it goes before she joins', /Goes to/.test(b1.ask) && /starts none of its programs/.test(b1.ask), b1.ask)
check('with Kerim off, the project is with her, as it stood with him', b1.joined && fs.readFileSync(path.join(hers, 'src/header.js'), 'utf8').includes('Kerim, not pushed'), JSON.stringify(b1))
check('his keys are not', hers && fs.readFileSync(path.join(hers, '.env'), 'utf8').includes('her-own') && !fs.existsSync(path.join(hers, 'deploy.pem')))
check('she handed over two pieces and wrote', b1.handed && b1.said?.length === 4, JSON.stringify(b1.said))
stop()

// 3. He changed the same line meanwhile, and comes back while she is off.
put(his, 'src/pricing.js', fs.readFileSync(path.join(his, 'src/pricing.js'), 'utf8').replace('row10 = 10', 'row10 = 9 // cheaper'))
const a2 = await run('kerim', 'a2', [
  say('self', `const t = Date.now(); const i = await till(async () => { const i = await mine(); return i && i.pieces.filter(p => !p.mine).length === 2 && i.messages.length ? i : null }); return i && { ms: Date.now() - t, states: i.pieces.filter(p => !p.mine).map(p => p.title + ' ' + p.state).sort(), notes: i.notes.map(n => n.title), parts: i.parts.map(p => p.what + ' ' + p.state + ' ' + p.name), said: i.messages.map(m => m.from + ': ' + m.text), chat: i.chatId }`),
  say('panel', `const i = await mine(); await window.__ensemble.getState().openChat(i.chatId); rooms({ kind: 'share', chatId: i.chatId }); await till(() => [...document.querySelectorAll('[role=dialog] button')].some(b => /Take it/.test(b.textContent))); return document.querySelector('[role=dialog]').innerText`, { wait: 1500, shot: 'duo-3-arrived.png' }),
  { theme: 'dark', wait: 500, shot: 'duo-3-arrived-dark.png' },
  say('took', `press(/^Take it$/); return await till(async () => { const i = await mine(); return i.pieces.some(p => p.title === 'Contact form' && p.state === 'taken') })`, { theme: 'light', wait: 300 }),
  say('work', `[...document.querySelectorAll('[role=tab]')].find(b => /Who does what/.test(b.textContent)).click(); await new Promise(r => setTimeout(r, 400)); return document.querySelector('[role=dialog]').innerText`, { wait: 300, shot: 'duo-4-work.png' }),
  say('msgs', `[...document.querySelectorAll('[role=tab]')].find(b => /Messages/.test(b.textContent)).click(); await new Promise(r => setTimeout(r, 400)); const i = await mine(); await till(async () => !(await window.ensemble.space('sync', i.chatId)).waiting); return document.querySelector('[role=dialog]').innerText`, { wait: 300 }),
  { size: [760, 640], wait: 700, shot: 'duo-5-small.png' },
])
check('back on: all of it is there by itself', a2.self && a2.self.states.join() === 'Contact form fits,Yearly prices clash' && a2.self.notes.includes('Currency') && a2.self.said.length === 1, JSON.stringify(a2.self))
if (a2.self) console.log(`     ${a2.self.ms} ms after the window was ready`)
check('the clash is said in plain words, and nothing was written', /You and Ana changed the same lines in src\/pricing\.js/.test(a2.panel || '') && fs.readFileSync(path.join(his, 'src/pricing.js'), 'utf8').includes('cheaper'), a2.panel)
check('one press takes what fits', a2.took && fs.existsSync(path.join(his, 'src/contact.js')))
check('who does what names her and her part', /Checkout page/.test(a2.work || '') && /Ana/.test(a2.work || ''), a2.work)
stop()

// 3b. His agent hands something over: it waits in the tray, and a file changes before he presses.
put(his, 'src/footer.js', 'export const footer = "seen"\n')
const tray = `const w = await till(async () => (await window.ensemble.outboxView()).items.find(i => i.state === 'waiting')); if (!w) return null;`
const a2b = await run('kerim', 'a2b', [
  say('waits', `const i = await mine(); await window.__ensemble.getState().openChat(i.chatId); await window.ensemble.send({ chatId: i.chatId, to: window.__ensemble.getState().settings.leadId || Object.values(window.__ensemble.getState().members).find(a => a.name === 'Main').id, mode: 'direct', text: 'Hand over src/footer.js: Footer' }); ${tray} window.__ensemble.getState().setModal({ kind: 'outbox' }); await till(() => document.querySelector('[data-out-tray] li button')); await new Promise(r => setTimeout(r, 900)); [...document.querySelectorAll('[data-out-tray] button')].find(b => /src\\/footer/.test(b.textContent)).click(); await till(() => /seen/.test(document.querySelector('[data-out-tray]').innerText)); await window.ensemble.space('sync', i.chatId); return { text: document.querySelector('[role=dialog]').innerText, given: (await mine()).pieces.some(p => p.title === 'Footer') }`, { wait: 600, shot: 'duo-6-tray.png' }),
  { theme: 'dark', wait: 500, shot: 'duo-6-tray-dark.png' },
  say('again', `await new Promise(r => setTimeout(r, 1500)); press(/^Send$/); await till(() => /changed after this was put here/.test(document.querySelector('[data-out-tray]').innerText)); await till(() => /not seen yet/.test(document.querySelector('[data-out-tray]').innerText)); return { text: document.querySelector('[data-out-tray]').innerText, given: (await mine()).pieces.some(p => p.title === 'Footer') }`, { theme: 'light', wait: 1200, shot: 'duo-7-changed.png' }),
  say('gone', `press(/^Send$/); await till(async () => (await mine()).pieces.some(p => p.title === 'Footer')); const i = await mine(); await till(async () => !(await window.ensemble.space('sync', i.chatId)).waiting); return (await window.ensemble.outboxView()).items.map(x => x.state)`, { wait: 500 }),
], (k) => k === 'waits' && put(his, 'src/footer.js', 'export const footer = "not seen yet"\n'))
check('what his agent hands over waits in the tray, with who gets it and the change to read', a2b.waits && !a2b.waits.given && /Footer/.test(a2b.waits.text) && /Ana/.test(a2b.waits.text) && /seen/.test(a2b.waits.text), JSON.stringify(a2b))
check('a file changed before the press: nothing goes, and the new state is shown', a2b.again && !a2b.again.given && /not seen yet/.test(a2b.again.text), JSON.stringify(a2b.again))
check('pressed again it goes', a2b.gone?.includes('sent'), JSON.stringify(a2b.gone))
stop()

// 4. Both on at the same time, nobody presses anything.
let wrote = 0
const [a3, b2] = await Promise.all([
  run('kerim', 'a3', [
    say('part', `const i = await till(async () => { const i = await mine(); return i && i.people.some(p => !p.me && p.online) ? i : null }, 90000); if (!i) return null; await window.ensemble.space('part', i.chatId, { what: 'Landing page', state: 'doing', mine: true }); return i.people.map(p => p.name + ' ' + p.online)`),
    { wait: 75_000 },
  ], (k) => k === 'part' && (wrote = Date.now())),
  run('ana', 'b2', [say('saw', `const i = await till(async () => { const i = await mine(); return i && i.parts.some(p => p.what === 'Landing page') ? i : null }, 130000); return i && { people: i.people.map(p => p.name + ' ' + p.online).sort(), footer: i.pieces.some(p => p.title === 'Footer' && p.state === 'fits'), taken: i.pieces.filter(p => p.mine).map(p => p.title + ' ' + (p.takenBy || []).join()) }`)], (k) => k === 'saw' && (wrote = Date.now() - wrote)),
])
check('each sees the other here, and a new line on the list arrives by itself', a3.part && b2.saw && b2.saw.people.join() === 'Ana true,Kerim true', JSON.stringify([a3, b2]))
if (b2.saw) console.log(`     ${Math.round(wrote / 1000)} s from his press to her list`)
check('what he sent from the tray is there for her to take', b2.saw?.footer, JSON.stringify(b2.saw))
check('she sees what he took', b2.saw?.taken.includes('Contact form Kerim'), JSON.stringify(b2.saw))
check('branches and history on the remote are as they were', git(remote, 'for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/tags') === 'refs/heads/main' && git(remote, 'rev-list', '--count', 'main') === '1')
const kept = execFileSync('git', ['cat-file', '--batch-all-objects', '--batch'], { cwd: remote, maxBuffer: 1 << 28 }).toString('latin1')
check('nothing readable of the space lies on the remote', !/Yearly prices|Checkout page|in euro|not pushed|her-own|his-own/.test(kept))
stop()

// 5. The end, and a new beginning.
const a4 = await run('kerim', 'a4', [
  say('over', `const i = await mine(); await window.__ensemble.getState().openChat(i.chatId); await window.ensemble.space('end', i.chatId); rooms({ kind: 'share', chatId: i.chatId }); await till(() => /ended/.test(document.querySelector('[role=dialog]')?.innerText || '')); const t = document.querySelector('[role=dialog]').innerText; press(/Begin a new one/); return [t, !!(await till(() => box(/Kerim/)))]`),
])
check('ended: said, its notes still there to read, and a new one can begin', a4.over && /This space was ended/.test(a4.over[0]) && a4.over[1], JSON.stringify(a4))
check('one ref is left on the remote', git(remote, 'for-each-ref', '--format=%(refname)', 'refs/ensemble').split('\n').length === 1)
console.log(`${failed ? `${failed} FAILED` : 'All fine'}. Pictures: ${shots}`)
process.exit(failed ? 1 : 0)
