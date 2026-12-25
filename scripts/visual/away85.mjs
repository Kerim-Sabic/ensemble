// "While you were away" and moving a message, in the scripted demo:
//   node scripts/visual/away85.mjs [busy|quiet|broke|offer|move|keys|all] [--no-build] [--only=re]
// The night on screen is invented here and written into a demo data folder of its own, then the app reads it the way
// it reads a real one. No account, provider or page is used.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const asked = process.argv[2]?.startsWith('--') ? 'all' : process.argv[2] || 'all'
const noBuild = process.argv.includes('--no-build')
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7)
const root = path.resolve('.shots', 'Away85')
const data = (name) => path.join(os.tmpdir(), `ensemble-demo-${name}`)
const MIN = 60_000
const H = 60 * MIN
fs.mkdirSync(root, { recursive: true })

const shoot = (name, file, { fresh, reduced } = {}) =>
  new Promise((resolve) => {
    const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-NoBuild', ...(fresh ? ['-Fresh'] : []), ...(reduced ? ['-ReducedMotion'] : []), '-TimeoutSec', '110'])
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('close', () => resolve(out.trim()))
  })

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.find = s => document.querySelector(s)
  window.until = async (fn, msg, tries = 250) => { for (let i = 0; i < tries; i++) { if (fn()) return; await sl(40) } throw Error('Waited for ' + msg) }
  window.button = (re, root = document) => [...root.querySelectorAll('button')].find(b => re.test((b.getAttribute('aria-label') || b.textContent).trim()) && !b.disabled)
  window.page = () => find('[data-away-page]')
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)$/.test(el.textContent.trim()))
    if (!first) break
    first.click(); await sl(600)
  }
  // Every picture must hold this: nothing wider than the window, and no words cut in half by another part.
  window.fits = () => {
    const p = page(); const out = []
    if (p.scrollWidth > p.clientWidth + 1) out.push('sideways ' + p.scrollWidth + '>' + p.clientWidth)
    for (const el of p.querySelectorAll('h1,h2,h3,p')) { const r = el.getBoundingClientRect(); if (r.width && r.right > p.getBoundingClientRect().right) out.push('over the edge: ' + el.textContent.slice(0, 40)) }
    const h = [...p.querySelectorAll('h2')].find(e => e.textContent === 'Decide here')
    return (out.length ? 'LAYOUT ' + out.join('; ') : 'layout ok, ' + p.scrollHeight + ' high') + (h ? ', needs you at ' + Math.round(h.getBoundingClientRect().top + p.scrollTop) : '') + ', chips: ' + p.querySelectorAll('[data-away-chip]').length + ', rows with a title: ' + [...p.querySelectorAll('[data-away-row]')].filter(e => e.title).length + '/' + p.querySelectorAll('[data-away-row]').length + ', wide figures on words: ' + [...p.querySelectorAll('.tabular')].filter(e => /[a-z]-|-[a-z]/i.test(e.textContent)).length + ', key: ' + (p.querySelector('[data-away-key]')?.innerText.replace(/\\s*\\n\\s*/g, ', ') || 'none')
  }
`

// ───────────── an invented night ─────────────

const M = 'main', C = 'claude-3', HE = 'hello', G = 'chatgpt'
const NAMES = { [M]: 'Main', [C]: 'Claude 3', [HE]: 'Hello', [G]: 'ChatGPT' }

/** The night before this morning: 23:12 to 06:54, whatever time the pictures are taken. */
function nightOf() {
  const to = new Date()
  to.setHours(6, 54, 0, 0)
  if (to.getTime() > Date.now()) to.setDate(to.getDate() - 1)
  const from = new Date(to.getTime() - 7 * H - 42 * MIN)
  return { from: from.getTime(), to: to.getTime() }
}

class Night {
  constructor(name) {
    this.name = name
    this.dir = data(name)
    Object.assign(this, nightOf())
    this.chats = []
  }
  at(h, m = 0) {
    const d = new Date(this.from)
    if (h < 12) d.setDate(d.getDate() + 1)
    d.setHours(h, m, 0, 0)
    return d.getTime()
  }
  project(name) {
    const p = path.join(this.dir, 'work', name)
    fs.mkdirSync(p, { recursive: true })
    return p
  }
  chat(id, title, project, asks, o = {}) {
    const c = { id, title, titleLocked: true, cwd: this.project(project), createdAt: this.from - 2 * H, updatedAt: this.from, permission: 'ask', sessions: {}, ...o }
    const night = this
    const made = { c, rows: {}, tasks: [], trace: [] }
    const row = (who, r) => (made.rows[who] ||= []).push(r)
    if (asks) row(M, { id: `u-${id}`, kind: 'user', ts: this.from - 20 * MIN, text: asks, from: null })
    let n = 0
    const api = {
      c,
      /** One turn: when, by whom, how it ended and what was said. */
      turn(who, from, to, { status = 'done', said, error, wrote, run, pics, name, by, action } = {}) {
        const item = `turn-${id}-${++n}`
        made.trace.push({ t: 'turn-start', ts: from, agent: who, name: name || NAMES[who], by, depth: by ? 1 : 0, kind: who === M ? 'user' : 'task', provider: 'claude' })
        if (wrote) wrote.forEach((p, k) => made.trace.push({ t: 'tool', ts: from + (k + 1) * 1000, agent: who, id: `w${n}-${k}`, name: 'Edit', input: p, ok: true, paths: [path.join(c.cwd, p)] }))
        for (const p of pics || []) {
          made.trace.push({ t: 'made', ts: to - 60_000, agent: who, path: p, media: 'image' })
          row(who, { id: `img-${id}-${n}-${path.basename(p)}`, kind: 'image', ts: to - 60_000, path: p, media: 'image' })
        }
        if (run) made.trace.push({ t: 'tool', ts: to - 20_000, agent: who, id: `r${n}`, name: 'Bash', input: run[1], command: run[1], ok: run[2], run: { what: run[0], passed: run[2], summary: run[3] } })
        if (said) row(who, { id: `a-${id}-${n}`, kind: 'assistant', ts: to - 1000, text: said })
        if (error) row(who, { id: `n-${id}-${n}`, kind: 'notice', level: 'error', ts: to - 500, text: error })
        row(who, { id: item, kind: 'turn', ts: to, status, durationMs: to - from })
        made.trace.push({ t: 'turn-end', ts: to, agent: who, item, status, ms: to - from, said, error })
        c.updatedAt = Math.max(c.updatedAt, to)
        return api
      },
      task(tid, title, who, from, to, { status = 'done', result = 'Done.', worktree, stopped } = {}) {
        made.tasks.push({ id: tid, chatId: id, title, brief: title, from: M, to: who, status, createdAt: from, startedAt: from, finishedAt: to, result, ...(worktree ? { worktree } : {}), ...(stopped ? { stopped } : {}) })
        return api
      },
      ask(who, r) { row(who, r); return api },
      notice(who, r) { row(who, { kind: 'notice', level: 'warn', ...r }); return api },
    }
    night.chats.push(made)
    return api
  }
  write(base, { answered, justNow } = {}) {
    // For the offer the person has only just come back: the same night, moved to end now.
    if (justNow) {
      const by = Date.now() - this.to
      const move = (v) => (typeof v === 'number' && v > 1e12 ? v + by : Array.isArray(v) ? v.map(move) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, move(x)])) : v)
      this.chats = move(this.chats)
      this.from += by
      this.to += by
    }
    // The folder is this script's own, in temp, made for this one run.
    fs.rmSync(path.join(this.dir, 'chats'), { recursive: true, force: true })
    for (const f of ['settings.json', 'accounts.json', 'usage.json']) fs.copyFileSync(path.join(base, f), path.join(this.dir, f))
    const put = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, v); for (const x of ['.sum', '.bak']) fs.rmSync(f + x, { force: true }) }
    for (const { c, rows, tasks, trace } of this.chats) {
      const dir = path.join(this.dir, 'chats', c.id)
      for (const [who, list] of Object.entries(rows)) put(path.join(dir, `${who}.json`), JSON.stringify(list.sort((a, b) => a.ts - b.ts)))
      put(path.join(dir, 'tasks.json'), JSON.stringify(tasks))
      put(path.join(dir, 'trace.jsonl'), trace.sort((a, b) => a.ts - b.ts).map((r) => JSON.stringify(r)).join('\n') + '\n')
      const end = Math.max(...trace.map((r) => r.ts), c.updatedAt)
      fs.utimesSync(path.join(dir, 'trace.jsonl'), end / 1000, end / 1000)
    }
    put(path.join(this.dir, 'chats.json'), JSON.stringify(this.chats.map((m) => m.c)))
    const absence = { id: 'away-demo', from: this.from, to: this.to, kind: 'gone' }
    put(path.join(this.dir, 'presence.json'), JSON.stringify({ seenAt: Date.now(), inputAt: Date.now(), quiet: 0, inFront: true, absence, ...(answered ? { answered: 'away-demo' } : {}) }))
  }
}

const art = (n, name, to) => {
  const dir = path.join(n.dir, 'work', to)
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, name)
  fs.copyFileSync(path.resolve('docs/media', name), file)
  return file
}

function busy(n, { broke = true, needs = true } = {}) {
  n.chat('pricing', 'Pricing page with yearly billing', 'northwind', 'Build the pricing page with a monthly and yearly toggle, checkout and tests. I am off to bed, take the night.', {
    goal: { id: 'g1', text: 'The pricing page works on a phone and its tests pass', status: 'met', round: 3, maxRounds: 10, check: 'fresh', createdAt: n.from - 10 * MIN, endedAt: n.at(3, 48), log: [] },
    agents: [{ id: 'scout-1', name: 'Scout 1', provider: 'chatgpt', accent: 'blue', enabled: true, configDir: null, spawned: { base: G, by: M, chatId: 'pricing', at: n.at(23, 34), gone: true } }],
  })
    .turn(M, n.from - 8 * MIN, n.at(23, 31), { said: 'The work is split in four parts.' })
    .turn(C, n.at(23, 32), n.at(1, 24), { wrote: ['src/pages/Pricing.tsx', 'src/pages/pricing.css', 'src/lib/usePlan.ts'], said: 'Outcome: done\n\nThe page is built.' })
    .turn(HE, n.at(23, 33), n.at(2, 12), { wrote: ['src/api/checkout.ts', 'src/api/webhook.ts', 'tests/checkout.test.ts'], said: 'Outcome: done\n\nCheckout and webhook are in place.' })
    .turn('scout-1', n.at(23, 34), n.at(0, 20), { name: 'Scout 1', by: G, said: 'Four of the five charge 20% less by the year.' })
    .turn(G, n.at(0, 22), n.at(1, 2), { said: 'Outcome: done\n\nThe words for the three plans.' })
    .turn(M, n.at(2, 14), n.at(3, 47), {
      wrote: ['docs/pricing-report.md'], run: ['Tests', 'pnpm test', true, '41 passed'],
      said: 'The pricing page is finished and works on a phone. One toggle switches all three plans between monthly and yearly, and the saving is shown in money, not percent, because that is what four of the five rivals do.\n\nCheckout charges the right amount for both, and a card that is declined brings people back with their plan still chosen. I tried it in light and dark and with a slow connection.\n\n## What I left for you\n\n- The yearly price for Team is my guess: 18 a month.',
    })
    .task('t1', 'Build the pricing page', C, n.at(23, 32), n.at(1, 24))
    .task('t2', 'Checkout endpoint and webhook', HE, n.at(23, 33), n.at(2, 12))
    .task('t3', 'What five rivals charge', G, n.at(23, 34), n.at(0, 20))
    .task('t4', 'Words for the three plans', G, n.at(0, 22), n.at(1, 2))

  const cover = n.chat('cover', 'Cover pictures for the 8.0 launch', 'launch-kit', 'Make me five cover pictures for the launch, each with an idea of its own.')
  const pics = ['studio-still.png', 'run-cover.png', 'astra-cover.png', 'hero-still.png', 'social-preview.png'].map((f) => art(n, f, 'launch-kit/covers'))
  const lost = path.join(n.dir, 'work', 'launch-kit', 'covers', 'first-try.png')
  cover
    .turn(G, n.at(23, 50), n.at(0, 55), { pics: [lost, ...pics], said: 'Outcome: done\n\nFive covers.' })
    .turn(M, n.at(0, 56), n.at(1, 9), { said: 'Five covers are ready, each at 1280 by 640. My pick is the first: it is the only one that still reads at the size of a thumbnail. The last two share a layout, so use one or the other.' })
    .task('t1', 'Five cover pictures', G, n.at(23, 50), n.at(0, 55))

  n.chat('refunds', 'Refunds arrive twice', 'northwind-api', 'Some customers get their refund twice. Find out why and fix it.')
    .turn(M, n.at(4, 2), n.at(4, 58), {
      wrote: ['src/refunds/retry.ts', 'tests/refunds.test.ts'], run: ['Tests', 'pnpm test refunds', true, '12 passed'],
      said: 'Found it. The retry sent the refund again when the bank answered late, because nothing remembered that the first one was on its way. Every refund now carries a key of its own, so a second try changes nothing. Twelve tests cover it, among them the late answer that caused this.',
    })
  n.chat('links', 'Broken links in the help pages', 'help-centre', 'Go through every help page and fix the links that lead nowhere.')
    .turn(M, n.at(0, 30), n.at(0, 34), { said: 'Handed out in two parts.' })
    .turn(C, n.at(0, 35), n.at(1, 50), { wrote: ['pages/billing.md', 'pages/account.md'], said: 'Outcome: done\n\nThe first 120 pages.' })
    .turn(HE, n.at(0, 35), n.at(2, 35), { status: 'interrupted', wrote: ['pages/team.md'] })
    .turn(M, n.at(2, 36), n.at(2, 44), { said: 'The first 120 pages are clean: 31 links repaired, 4 removed because the page is gone for good. The other 94 are not checked to the end. Hello was stopped at the two hour limit with 58 of them done, so 36 are left. Say the word and I hand those out again.' })
    .task('t1', 'Pages 1 to 120', C, n.at(0, 35), n.at(1, 50))
    .task('t2', 'Pages 121 to 214', HE, n.at(0, 35), n.at(2, 35), { status: 'failed', stopped: 'limit', result: 'The app stopped this task because it ran for 120 minutes. It is not finished.' })
  if (needs) {
    n.chat('login', 'Sign-in with a passkey', 'northwind', 'Add passkeys next to the password sign-in.', { toReview: { n: 2, at: n.at(3, 5) } })
      .turn(M, n.at(1, 40), n.at(1, 52), { said: 'Handed to Claude 3.' })
      .turn(C, n.at(1, 53), n.at(3, 5), { wrote: ['src/auth/passkey.ts', 'src/pages/SignIn.tsx'], said: 'Outcome: done\n\nPasskeys work.' })
      .turn(M, n.at(3, 6), n.at(3, 20), { said: 'Passkeys work next to the password, and people who have none see no difference. The changes are on a branch of their own until you have looked at them, since they touch sign-in.' })
      .task('t1', 'Passkeys next to the password', C, n.at(1, 53), n.at(3, 5), { worktree: { path: 'x', branch: 'task/t1-passkeys', base: 'main', baseSha: 'a1', repo: 'x', state: 'active', createdAt: n.at(1, 53) } })
      .task('t2', 'Words on the sign-in page', HE, n.at(1, 53), n.at(2, 40), { worktree: { path: 'y', branch: 'task/t2-words', base: 'main', baseSha: 'a1', repo: 'x', state: 'active', createdAt: n.at(1, 53) } })
    n.chat('import', 'Import the old customer list', 'northwind-api', 'Bring the 2019 customer list into the new database.', { recovery: { at: n.at(5, 30), tasks: ['Match the old ids'], agents: [HE], told: false } })
      .turn(M, n.at(4, 40), n.at(4, 52), { said: 'Hello is matching the old ids now.' })
      .turn(HE, n.at(4, 53), n.at(5, 30), { status: 'interrupted' })
      .ask(HE, { id: 'q-import', ts: n.at(5, 29), kind: 'question', status: 'expired', cut: { when: 'waiting' }, questions: [{ question: 'Two customers share the id 2217. Which one keeps it?', options: [{ label: 'The older one' }, { label: 'The one with orders' }] }] })
      .notice(M, { id: 'n-resume', ts: n.at(5, 30), text: 'Hello was waiting for you when Ensemble closed. That request is closed and nothing was approved. Continue, and the work goes on from the saved conversation. You are asked again if it is still needed.',
        action: { kind: 'resume', asks: [{ who: HE, itemId: 'q-import', ask: 'question', when: 'waiting', title: 'Two customers share the id 2217. Which one keeps it?', detail: 'The older one, The one with orders' }] } })
  }
  if (broke) {
    n.chat('search', 'Faster search on the help pages', 'help-centre', 'Make the search on the help pages answer while people type.')
      .turn(M, n.at(2, 30), n.at(3, 2), { wrote: ['src/search/index.ts'], said: 'The index is built when the site is, and holds all 214 pages in 90 KB. Next is the box itself.' })
      .turn(M, n.at(3, 3), n.at(3, 26), { status: 'error', error: 'The connection to Claude was lost and did not come back after five tries.' })
    if (!needs)
      n.chat('names', 'Shorter names for the export files', 'northwind-api', 'Give the export files names people can read.')
        .turn(M, n.at(5, 2), n.at(5, 6), { said: 'Handed to ChatGPT.' })
        .turn(G, n.at(5, 7), n.at(5, 41), { status: 'interrupted', wrote: ['src/export/names.ts'] })
        .task('t1', 'Rename the export files', G, n.at(5, 7), n.at(5, 41), { status: 'failed', stopped: 'loop', result: 'The app stopped this task because it ran the same command eleven times with the same result. It is not finished.' })
  }
}

// ───────────── the scenes ─────────────

const open = (o = '') => `await until(() => st().chats.length > 0, 'the chats'); st().setView('now'); await until(() => find('[data-open-away]'), 'the way in'); find('[data-open-away]').click(); await until(() => page() && find('.away-top'), 'the page'); await sl(1500); ${o}`
const top = `page().scrollTo(0, 0); await sl(120);`
const sizes = { wide: [1440, 900], full: [1920, 1080], small: [960, 660] }

const scenes = {
  busy: {
    seed: (n) => busy(n),
    steps: [
      { size: sizes.wide, theme: 'light', wait: 1200 }, { js: setup },
      // One chat goes on right now, so "still running" is real, and one question waits.
      { js: `const c = await ensemble.createChat({ title: 'Voice for the demo film', cwd: st().chats[0].cwd }); await ensemble.send({ chatId: c.id, to: st().settings.leadId, text: 'Make three voice samples' })
        const r = await ensemble.createChat({ title: 'Every page read once more', cwd: st().chats[0].cwd }); await ensemble.send({ chatId: r.id, to: st().settings.leadId, text: 'Ask a teammate to read every page without stopping' }); await sl(4200)` },
      { js: `${open()} return fits()`, shot: 'busy-light-1440.png' },
      // Each name under the headline leads to its place below.
      { js: `const to = []; for (const chip of page().querySelectorAll('[data-away-chip]')) { const name = chip.dataset.title; chip.click(); await sl(900); const on = document.activeElement; const r = on.getBoundingClientRect(); to.push(name + ' -> ' + (on.textContent.trim() === name && r.top >= 0 && r.bottom < innerHeight ? 'there' : 'NOT THERE: ' + on.textContent.slice(0, 40))) } page().scrollTo(0, 0); await sl(700); return to.join(' | ')` },
      { js: `page().scrollTo(0, 560); await sl(700)`, shot: 'busy-light-1440-b.png' },
      { js: `page().scrollTo(0, 1250); await sl(700)`, shot: 'busy-light-1440-c.png' },
      { js: `page().scrollTo(0, 99999); await sl(700); button(/parts? finished/)?.click(); await sl(300)`, shot: 'busy-light-1440-d.png' },
      { js: `find('[data-short]').closest('article').scrollIntoView({ block: 'start' }); await sl(600)`, shot: 'busy-part-light-1440.png' },
      { js: `${top} const nameless = [...page().querySelectorAll('button,a,[role=button]')].filter(b => !(b.getAttribute('aria-label') || b.textContent).trim()).length; button(/Last 24 hours/).click(); await sl(1400); page().querySelector('aside')?.scrollIntoView({ block: 'center' }); await sl(500); return 'buttons without a name: ' + nameless + ' · ' + find('h1').textContent + ' · ' + page().querySelector('aside').innerText.replace(/\\n+/g, ' | ')`, shot: 'busy-day-light-1440.png' },
      { js: `button(/While away/).click(); await sl(1500)` },
      { js: top, theme: 'dark', wait: 500, shot: 'busy-dark-1440.png' },
      { js: `page().scrollTo(0, 560); await sl(500)`, shot: 'busy-dark-1440-b.png' },
      { js: `page().scrollTo(0, 1250); await sl(500)`, shot: 'busy-dark-1440-c.png' },
      { js: top, size: sizes.full, wait: 700 }, { js: `${top} return fits()`, shot: 'busy-dark-1920.png' },
      { theme: 'light', wait: 400, shot: 'busy-light-1920.png' },
      { size: sizes.small, wait: 700 }, { js: `${top} return fits()`, shot: 'busy-light-small.png' },
      { js: `page().scrollTo(0, 520); await sl(500)`, theme: 'dark', shot: 'busy-dark-small.png' },
    ],
  },
  broke: {
    seed: (n) => busy(n, { needs: false }),
    steps: [
      { size: sizes.wide, theme: 'light', wait: 1200 }, { js: setup },
      { js: `${open()} return fits()`, shot: 'broke-light-1440.png' },
      { js: `page().scrollTo(0, 420); await sl(500)`, shot: 'broke-light-1440-b.png' },
      { theme: 'dark', wait: 400, shot: 'broke-dark-1440-b.png' },
    ],
  },
  quiet: {
    seed: (n) => {
      n.chat('old', 'Pricing page with yearly billing', 'northwind', 'What does the yearly plan cost?').turn(M, n.from - 26 * H, n.from - 26 * H + 3 * MIN, { said: '18 a month, paid by the year.' })
      n.chat('rates', 'Check exchange rates every morning', 'northwind-api', 'Fetch the rates once a day and keep them.').turn(M, n.from - 5 * H, n.from - 4 * H, { said: 'The rates are fetched at 06:00 and kept for a year. If the bank does not answer, yesterday\u2019s rates stay in use and the page says so.' })
      n.chat('older', 'Cover pictures for the 8.0 launch', 'launch-kit', 'Which size do the covers need?').turn(M, n.from - 27 * H, n.from - 27 * H + 2 * MIN, { said: '1280 by 640.' })
    },
    steps: [
      { size: sizes.wide, theme: 'light', wait: 1200 }, { js: setup },
      { js: `st().setView('now'); await until(() => find('[data-open-away]'), 'the way in'); find('[data-open-away]').click(); await until(() => page() && find('.away-top'), 'the page'); await sl(900); return fits()`, shot: 'quiet-light-1440.png' },
      { theme: 'dark', wait: 400, shot: 'quiet-dark-1440.png' },
      { js: `button(/Last 24 hours/).click(); await sl(900); return find('h1').textContent`, shot: 'quiet-day-dark-1440.png' },
    ],
  },
  offer: {
    seed: (n) => busy(n), offered: true,
    steps: [
      { size: sizes.wide, theme: 'light', wait: 600 }, { js: setup },
      { js: `await until(() => st().chats.length > 0, 'the chats'); await st().openChat('cover'); await until(() => find('[data-away-offer]'), 'the offer'); await sl(700); return 'offer: ' + find('[data-away-offer]').innerText.replace(/\\n+/g, ' | ') + ' · focus stays on ' + document.activeElement.tagName`, shot: 'offer-light-1440.png' },
      { theme: 'dark', wait: 400, shot: 'offer-dark-1440.png' },
      { size: sizes.small, wait: 500, shot: 'offer-dark-small.png' },
      { size: sizes.wide, wait: 300 },
      { js: `button(/See what happened/).click(); await until(() => page() && find('.away-top h1'), 'the page'); await sl(1500); st().setView('chat'); await sl(1500); return 'after opening: offer ' + (find('[data-away-offer]') ? 'STILL THERE' : 'gone') + ', main says ' + JSON.stringify(await ensemble.awayOffer())` },
    ],
  },
  move: {
    seed: (n) => busy(n, { broke: false }),
    steps: [
      { size: sizes.wide, theme: 'light', wait: 1200 }, { js: setup },
      { js: `await until(() => st().chats.length > 0, 'the chats')
        window.say = 'The yearly toggle on the pricing page shows the monthly price after a reload. Fix it, and run the checkout tests again.'
        await st().openChat('cover'); await sl(500)
        const pic = { path: st().chats.find(c => c.id === 'cover').cwd + '/covers/hero-still.png' }
        await ensemble.send({ chatId: 'cover', to: st().settings.leadId, text: say, attachments: [{ path: pic.path, name: 'toggle.png', kind: 'image' }] })
        await until(() => find('[data-move-hint]'), 'the hint'); await sl(1500)`, shot: 'move-hint-light-1440.png' },
      { js: `find('[data-move-hint]').click(); await until(() => find('[data-move-dialog]'), 'the dialog'); await sl(700); return 'focus: ' + document.activeElement.getAttribute('aria-label') + ' · first: ' + find('[data-place][aria-selected=true]').innerText.replace(/\\n+/g, ' | ') + ' · ' + find('[data-move-will]').innerText`, shot: 'move-pick-light-1440.png' },
      { theme: 'dark', wait: 400, shot: 'move-pick-dark-1440.png' },
      { size: sizes.small, wait: 500, shot: 'move-pick-dark-small.png' },
      { size: sizes.wide, wait: 400 },
      { js: `button(/^Stop here and move|^Move to /, find('[data-move-dialog]')).click(); await until(() => st().chatId === 'pricing', 'the other chat'); await sl(1600); const box = find('textarea'); return 'in the box: ' + JSON.stringify(box.value === say) + ' · focus: ' + document.activeElement.tagName + ' · sent there: ' + Object.entries(st().items).filter(([k]) => k.startsWith('pricing:')).flatMap(([, v]) => v).filter(i => i.kind === 'user' && i.text === say).length`, shot: 'move-there-dark-1440.png' },
      { theme: 'light', wait: 400, shot: 'move-there-light-1440.png' },
      { js: `await st().openChat('cover'); await until(() => find('[data-moved]'), 'the note'); await sl(700); return find('[data-moved]').innerText.replace(/\\n+/g, ' | ')`, shot: 'move-note-light-1440.png' },
      { theme: 'dark', wait: 400, shot: 'move-note-dark-1440.png' },
      // A second one, to a chat whose box already holds words: those keep the box.
      { js: `window.say2 = 'Which of the three plans do most people pick?'
        await ensemble.send({ chatId: 'cover', to: st().settings.leadId, text: say2 }); await until(() => find('[data-move-hint]'), 'the hint'); await sl(500); find('[data-move-hint]').click()
        await until(() => find('[data-move-dialog]'), 'the dialog'); await sl(300); [...document.querySelectorAll('[data-place]')].find(e => /Pricing page/.test(e.textContent)).click(); await sl(150); button(/^Stop here and move|^Move to /, find('[data-move-dialog]')).click(); await until(() => st().chatId === 'pricing', 'the other chat'); await sl(1200)
        return 'box kept: ' + (find('textarea').value === say)`, shot: 'move-beside-dark-1440.png' },
      { theme: 'light', size: sizes.small, wait: 600, shot: 'move-beside-light-small.png' },
      // The chat that was picked is deleted with the picker open: no other one may take its place under the button.
      { size: sizes.wide, js: `await st().openChat('cover'); await ensemble.send({ chatId: 'cover', to: st().settings.leadId, text: 'Where do the refunds stand?' }); await until(() => find('[data-move-hint]'), 'the hint'); await sl(500); find('[data-move-hint]').click()
        await until(() => find('[data-move-dialog]'), 'the dialog'); find('#move-refunds').click(); await sl(150); await ensemble.deleteChat('refunds'); await until(() => !find('#move-refunds'), 'it to go'); await sl(400)
        const b = [...find('[data-move-dialog]').querySelectorAll('button')].at(-1); return 'picked one deleted: button ' + (b.disabled ? 'off' : 'ON') + ', says ' + find('[data-move-will]').textContent`, shot: 'move-deleted-light-1440.png' },
    ],
  },
  // (A hidden window has no system focus, so the ring itself is checked by its style and not seen in these pictures.)
  // Everything by keyboard, with animations turned off in the system: nothing may move, and focus is never lost.
  keys: {
    seed: (n) => busy(n), offered: true, reduced: true,
    steps: [
      { size: sizes.wide, theme: 'light', wait: 600 }, { js: setup },
      { js: `window.at = () => { const e = document.activeElement; return e.tagName + ' ' + (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 44) }
        window.moving = () => document.getAnimations().filter(a => a.playState === 'running' && a.effect.getComputedTiming().duration > 1 && (a.effect.target?.closest?.('[data-away-page],[data-away-offer],[data-move-dialog],[data-moved]'))).length
        await until(() => st().chats.length > 0, 'the chats'); await st().openChat('cover'); await until(() => find('[data-away-offer]'), 'the offer'); await sl(100); find('textarea').focus(); return 'reduced motion: ' + matchMedia('(prefers-reduced-motion: reduce)').matches + ' · moving: ' + moving()` },
      { keys: ['h', 'i', 'Enter'] },
      { js: `await sl(300); return 'typing goes to the chat, not the card: sent ' + (st().items['cover:' + st().settings.leadId] || Object.entries(st().items).filter(([k]) => k.startsWith('cover:')).flatMap(([, v]) => v)).filter(i => i.kind === 'user' && i.text === 'hi').length + ' · view ' + st().view + ' · offer ' + (find('[data-away-offer]') ? 'still offered' : 'gone')` },
      { js: `await until(() => find('[data-move-hint]') || true, 'x'); button(/See what happened/)?.focus(); return 'on: ' + at()` },
      { keys: ['Enter'] },
      { js: `await until(() => page() && find('.away-top h1'), 'the page'); await sl(60); return 'page open, moving: ' + moving() + ' · focus: ' + at()` },
      { keys: ['Tab'] }, { js: 'return at()' }, { keys: ['Tab'] }, { js: 'return at()' }, { keys: ['Tab'] }, { js: 'return at()' }, { keys: ['Tab'] }, { js: 'return at()', shot: 'keys-focus-light-1440.png' },
      { keys: ['Tab'] }, { js: 'return at()' }, { keys: ['Tab'] }, { js: 'return at()' }, { keys: ['Tab'] }, { js: 'return at()' },
      { js: `const all = [...page().querySelectorAll('button,a[href],input,textarea,[tabindex="0"]')].filter(e => !e.disabled && e.offsetParent); const bare = all.filter(e => /(^| )outline-none( |$)/.test(e.className) && !/focus(-visible)?:(shadow|ring|bg|text)/.test(e.className) && !e.closest('[class*="focus-within:"]') && !e.classList.contains('away-row')); return all.length + ' stops, without a focus style of their own or the app\\'s: ' + JSON.stringify(bare.map(e => (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30)))` },
      { js: `st().setView('chat'); await st().openChat('refunds').catch(() => 0); await st().openChat('cover'); await sl(300); await ensemble.send({ chatId: 'cover', to: st().settings.leadId, text: 'Which plan do most people pick?' }); const mine = () => [...document.querySelectorAll('[data-move-hint]')].find(h => /Which plan do/.test(h.parentElement.textContent)); await until(mine, 'the hint'); await sl(400); mine().focus(); return 'on: ' + at()` },
      { keys: ['Enter'] },
      { js: `await until(() => find('[data-move-dialog]'), 'the dialog'); await sl(60); return 'dialog, moving: ' + moving() + ' · focus: ' + at() + ' · picked: ' + find('[data-place][aria-selected=true]').innerText.split('\\n')[0]` },
      { keys: ['Down', 'Down', 'Up'] },
      { js: `return 'picked: ' + find('[data-place][aria-selected=true]').innerText.split('\\n')[0] + ' · focus: ' + at()` },
      { keys: ['Escape'] },
      { js: `await sl(200); return 'closed: ' + !find('[data-move-dialog]') + ' · focus back on: ' + at() + ' · moved: ' + !!find('[data-moved]')` },
      { keys: ['Enter'] }, { keys: ['p', 'r', 'i', 'c'] }, { js: `return 'picked: ' + find('[data-place][aria-selected=true]')?.innerText.split('\\n')[0]` }, { keys: ['Enter'] },
      { js: `await sl(1200); return 'now in: ' + st().chats.find(c => c.id === st().chatId)?.title + ' · focus: ' + at() + ' · box: ' + JSON.stringify(find('textarea').value)`, shot: 'keys-moved-light-1440.png' },
    ],
  },
}

if (!noBuild) {
  // About ten seconds on a quiet computer.
  execFileSync(path.resolve('node_modules/.bin/electron-vite.cmd'), ['build', '--outDir', path.join(root, 'out')], { stdio: 'pipe', shell: true })
}
const base = data('Away85')
if (!noBuild || !fs.existsSync(path.join(base, 'accounts.json'))) {
  const f = path.join(root, 'base.json')
  fs.writeFileSync(f, JSON.stringify([{ size: sizes.wide, wait: 1200 }, { js: setup, wait: 800 }]))
  console.log(await shoot('Away85', f, { fresh: true }))
}
const run = async (mode) => {
  const s = scenes[mode]
  const name = `Away85${mode}`
  const own = path.resolve('.shots', name)
  fs.mkdirSync(own, { recursive: true })
  fs.rmSync(path.join(own, 'out'), { recursive: true, force: true })
  fs.cpSync(path.join(root, 'out'), path.join(own, 'out'), { recursive: true })
  fs.rmSync(data(name), { recursive: true, force: true })
  fs.mkdirSync(data(name), { recursive: true })
  const n = new Night(name)
  s.seed(n)
  n.write(base, { answered: !s.offered, justNow: s.offered })
  const out = path.join(root, 'shots')
  fs.mkdirSync(out, { recursive: true })
  const file = path.join(out, `${mode}.json`)
  const steps = only ? s.steps.filter((x) => !x.shot || new RegExp(only).test(x.shot) || x.js) : s.steps
  fs.writeFileSync(file, JSON.stringify(steps))
  return `── ${mode}\n${await shoot(name, file, { reduced: s.reduced })}`
}
const modes = asked === 'all' ? Object.keys(scenes) : asked.split(',')
for (let k = 0; k < modes.length; k += 2) console.log((await Promise.all(modes.slice(k, k + 2).map(run))).join('\n'))
