// A study watched as it happens, in the scripted demo: every picture is taken while it runs or from its own replay.
//   node scripts/visual/livestudy81.mjs [film|reduced|offer]
// Nothing calls a provider or opens a page, and all data lives in a demo folder of its own.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const mode = process.argv[2] || 'look'
const noBuild = process.argv.includes('--no-build')
const name = 'Live81' + mode
const dir = path.resolve('.shots', name)
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, 'steps.json')
const wide = [1480, 940]

const setup = `
  window.sl = ms => new Promise(r => setTimeout(r, ms))
  window.st = () => window.__ensemble.getState()
  window.c = () => window.__cortex.getState()
  window.find = s => document.querySelector(s)
  window.until = async (fn, msg, tries = 600) => {
    for (let i = 0; i < tries; i++) { if (fn()) return; await sl(40) }
    throw Error(msg + ' · ' + (find('[data-live-study]')?.innerText || find('[data-cortex-studies]')?.innerText || 'no study').slice(0, 300))
  }
  window.click = s => { const el = find(s); if (!el) throw Error('Missing ' + s); el.click() }
  if (!st().env.demo) throw Error('Demo only')
  for (let i = 0; i < 8; i++) {
    const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
    if (!first) break
    first.click(); await sl(600)
  }
  const library = await ensemble.cortexLibrary()
  if (!library?.path?.includes('ensemble-demo-Live81')) throw Error('Missing isolated demo library')
  await ensemble.updateSettings?.({ vaultNotes: 'auto' })
  window.ch = await ensemble.createChat({ title: 'Checkout tests', cwd: 'scripts/visual/northwind57' })
  await st().openChat(ch.id)
  window.ask = text => ensemble.send({ chatId: ch.id, to: ch.leadId || st().settings.leadId || st().accounts.find(a => a.provider === 'claude').id, text })
  window.rec = () => { const x = st().studies.filter(s => s.chatId === ch.id).sort((a, b) => b.startedAt - a.startedAt)[0]; return x && st().studyRecords[x.id] }
  window.phase = () => st().studies.find(s => s.id === rec()?.id)?.phase
  window.opened = () => rec()?.sources.filter(s => s.opened).length || 0
  // What must hold in every picture: nothing outside the plot, and no two labels over each other.
  window.bounds = () => {
    // As it stands on screen, not as it stood before the step's own click.
    const host = find('[data-live-study]')
    const issues = []
    if (host.scrollWidth > host.clientWidth + 1) issues.push('sideways scroll ' + host.scrollWidth + '>' + host.clientWidth)
    const box = find('[data-live-network]').getBoundingClientRect()
    const labels = [...document.querySelectorAll('.live-label > span')].map(el => [el.closest('[data-live-node]').dataset.liveNode, el.getBoundingClientRect()])
    const cores = [...document.querySelectorAll('.live-core')].map(el => [el.closest('[data-live-node]').dataset.liveNode, el.getBoundingClientRect()])
    for (const [id, a] of [...labels, ...cores]) if (a.left < box.left - 1 || a.right > box.right + 1 || a.top < box.top - 1 || a.bottom > box.bottom + 1) issues.push('outside ' + id)
    const hit = (a, b, by) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > by && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > by
    for (const [i, [id, a]] of labels.entries()) for (const [other, b] of labels.slice(i + 1)) if (hit(a, b, 1)) issues.push('labels ' + id + ' & ' + other)
    for (const [id, a] of labels) for (const [other, b] of cores) if (id !== other && hit(a, b, 3)) issues.push('label ' + id + ' on ' + other)
    for (const [i, [id, a]] of cores.entries()) for (const [other, b] of cores.slice(i + 1)) if (hit(a, b, 3)) issues.push('neurons ' + id + ' & ' + other)
    return cores.length + ' neurons' + (issues.length ? ' · LAYOUT ' + [...new Set(issues)].slice(0, 12).join('; ') : ' · layout ok')
  }
  window.at = async kindIndex => {
    // One real event of the finished record, through the same control a person has.
    const el = find('.live-replay input')
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    set.call(el, String(kindIndex)); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }))
    await sl(80)
  }
  window.moment = (kind, nth = 0) => { const l = rec().events.map((e, i) => [e.kind, i]).filter(([k]) => k === kind); return (nth < 0 ? l[l.length + nth] : l[nth])[1] }
`
const steps = [{ size: wide, theme: 'light', wait: 1300 }, { js: setup }]
const act = (js, o = {}) => steps.push({ js, ...o })
const shot = (js, name, o = {}) => steps.push({ js, wait: 900, shot: name + '.png', ...o })

if (mode === 'film') {
  act(`st().setView('memory'); c().setTab('studies'); await sl(500); await ask('/learn how to test checkout flows'); await until(() => rec() && find('[data-live-study]'), 'No live view')`)
  // One picture after another until well after the end. ffmpeg makes the film from the real times.
  act(`window.t0 = performance.now()`)
  for (let i = 0; i < 330; i++) steps.push({ js: `if (rec().state === 'finished') window.done ??= performance.now(); return 'T ' + Math.round(performance.now() - t0) + (window.done && performance.now() - window.done > 3500 ? ' end' : '')`, wait: 25, shot: `f${String(i).padStart(4, '0')}.png` })
} else if (mode === 'offer') {
  // Asking first, then no library at all: one clear button each, in the chat and in the view.
  act(`await ensemble.updateSettings({ vaultNotes: 'ask' }); await ask('/learn how to fold maps'); await until(() => rec()?.state === 'finished' && find('[data-study-save=save]'), 'No offer in the chat')`)
  shot(`return find('[data-study-line]').innerText.replace(/\\n/g, ' ')`, '1-ask-chat-light')
  shot(`click('[data-study-watch]'); await until(() => find('[data-live-save]'), 'No offer in the view'); return bounds()`, '2-ask-view-dark', { theme: 'dark' })
  shot(`click('[data-live-save]'); await until(() => find('[data-live-undo]'), 'It was not saved'); const n = rec().notes[0]; click('[data-live-undo]'); await until(() => find('[data-live-save]'), 'It was not undone'); return 'saved and undone: ' + n.path + ' · ' + bounds()`, '3-undone-light', { theme: 'light' })
  act(`await ensemble.updateSettings({ vaultPath: null }); await sl(300); await ask('/learn how to bind books'); await until(() => c().liveId && rec()?.topic === 'how to bind books', 'Not started'); await sl(200); if (!find('[data-learning-now]')) throw Error('The new study is not announced'); click('[data-learning-now]'); await until(() => rec().state === 'finished' && find('[data-live-library]'), 'No offer of a library')`)
  shot(`return bounds()`, '4-no-library-light')
} else {
  act(`st().setView('memory'); c().setTab('studies'); await sl(400); await ask('/learn how to test checkout flows'); await until(() => rec() && find('[data-live-study]'), 'The live view did not come up by itself')`)
  shot(`return 'start: ' + phase() + ' · ' + bounds()`, '1-start-light', { wait: 500 })
  shot(`st().setView('chat'); await until(() => find('[data-study-line]') && opened() > 1, 'No line in the chat'); await sl(300)
    const before = document.activeElement?.tagName; return 'chat: ' + find('[data-study-line]').innerText.replace(/\\n/g, ' ')`, '2-chat-line-light', { wait: 50 })
  act(`click('[data-study-watch]'); await until(() => find('[data-live-network]'), 'Watch did not open the live view'); if (c().liveId !== rec().id) throw Error('Wrong study')`)
  shot(`await until(() => opened() >= 6, 'No six sources'); await sl(700); return 'sources: ' + opened() + ' · ' + phase() + ' · ' + bounds()`, '3-sources-light', { wait: 10 })
  shot(`await until(() => phase() === 'checking', 'No check'); await sl(1300); return 'method: ' + phase() + ' · ' + bounds()`, '4-method-light', { wait: 10 })
  shot(`await until(() => phase() === 'revising', 'No failed check'); await sl(700); if (!find('[data-live-verdict]')) throw Error('The failed check is not shown'); return 'failed: ' + phase() + ' · ' + bounds() + ' · ' + document.querySelectorAll('.live-dot.is-bad').length + ' lines marked'`, '5-failed-light', { wait: 10 })
  shot(`await until(() => rec().state === 'finished', 'It did not finish'); await sl(1800); return 'finished: ' + find('[data-live-state]').innerText + ' · ' + bounds() + ' · ' + opened() + ' opened'`, '6-finished-light', { wait: 10 })
  if (mode === 'reduced') {
    act(`const moving = document.getAnimations().filter(a => a.effect?.target?.closest?.('[data-live-study]')); return 'reduced ' + matchMedia('(prefers-reduced-motion: reduce)').matches + ' · animations in the live view: ' + moving.length`)
    act(`click('[data-live-again]'); let most = 0; for (let i = 0; i < 40; i++) { most = Math.max(most, document.getAnimations().filter(a => a.effect?.target?.closest?.('[data-live-study]')).length); await sl(50) }; return 'reduced, during the replay: ' + most + ' animations, ' + document.querySelectorAll('[data-live-node]').length + ' neurons'`)
    shot(`await at(moment('check')); return bounds()`, '7-reduced-failed-dark', { theme: 'dark' })
  } else {
    shot(`click('[data-live-node="s2"]'); await sl(200); return 'evidence: ' + find('[data-live-evidence]').innerText.replace(/\\n+/g, ' | ').slice(0, 300)`, '7-source-evidence-light', { wait: 400 })
    shot(`const l = [...document.querySelectorAll('[data-kind=line]')][1]; l.focus(); l.click(); await sl(200); return 'line: ' + find('[data-live-evidence]').innerText.replace(/\\n+/g, ' | ').slice(0, 300)`, '8-line-evidence-dark', { theme: 'dark', wait: 500 })
    act(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await sl(100); const x = document.activeElement.dataset.liveNode; if (!x) throw Error('Arrow keys lost the focus'); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await sl(100); if (find('[data-live-evidence]')) throw Error('Escape did not go back'); return 'keyboard: ' + x`)
    shot(`click('[data-live-again]'); await sl(500); click('[data-live-again]'); await at(1); return 'replay: ' + find('[data-live-state]').innerText + ' · ' + bounds()`, '9-start-dark')
    shot(`await at(moment('open', 6)); return bounds()`, '10-sources-dark')
    shot(`await at(moment('propose')); return bounds()`, '11-method-dark')
    shot(`await at(moment('check')); return bounds()`, '12-failed-dark')
    shot(`[...document.querySelectorAll('.live-replay button')].pop().click(); await sl(300); return bounds()`, '13-finished-dark')
    shot(`await sl(400); return bounds()`, '14-compact-dark', { size: [960, 690] })
    shot(`await sl(400); return bounds()`, '15-compact-light', { size: [960, 640], theme: 'light' })
    shot(`find('.live-side').scrollIntoView(); return bounds()`, '16-compact-side-light')
    shot(`find('.live-study').scrollTop = 0; click('[data-live-node="s2"]'); await sl(400); const r = find('[data-live-evidence]').getBoundingClientRect(); if (r.bottom > innerHeight || r.top < 60) throw Error('Evidence out of sight in a small window'); click('[data-live-evidence] button'); await sl(100); click('[data-kind=line]'); await sl(300); return 'evidence in view'`, '16b-compact-evidence-light')
    shot(`st().setView('chat'); await until(() => find('[data-study-line]'), 'No closing line'); return 'chat after: ' + find('[data-study-line]').innerText.replace(/\\n/g, ' ')`, '17-chat-after-light', { size: wide })
    shot(`click('[data-study-watch]'); await until(() => find('[data-live-map]'), 'No way to the finished map'); click('[data-live-map]'); await until(() => find('[data-study-again]') && find('[data-neuron=s1]'), 'No finished map'); return 'finished map: ' + find('.study-content h2').innerText`, '18-map-light')
    shot(`click('[data-study-again]'); await until(() => find('[data-live-graph]'), 'No way to the graph'); click('[data-live-graph]'); await sl(3500); return 'graph: ' + c().tab`, '19-graph-light', { wait: 1500 })
    // 150 more sources on this same record, given to the window only, one by one as they would arrive.
    act(`c().watch(rec().id); await sl(300)
      const base = structuredClone(rec()); base.state = 'running'; delete base.endedAt; base.drafts = []; base.links = []; base.notes = []
      base.events = base.events.filter(e => ['start','join','search','open'].includes(e.kind)); base.sources = base.sources.filter(s => s.opened)
      window.busy = base; let slow = 0, last = performance.now(), frames = 0, going = true
      const tick = () => { const n = performance.now(); if (n - last > 50) slow++; last = n; frames++; if (going) requestAnimationFrame(tick) }; requestAnimationFrame(tick)
      const places = new Map(); let moved = 0
      const t = performance.now()
      for (let i = 0; i < 150; i++) {
        const who = base.people[i % base.people.length], seq = ++base.seq, at = Date.now(), id = 's' + (base.sources.length + 1)
        base.sources.push({ id, url: 'https://pages.example.org/p/' + i, title: 'Field notes on checkout tests, part ' + (i + 1), seq, at, opened: seq, by: [who.id], opens: 1 })
        base.events.push({ seq, at, kind: 'open', by: who.id, ref: id })
        const record = { ...base, sources: [...base.sources], events: [...base.events] }
        st(); window.__ensemble.setState(s => ({ studyRecords: { ...s.studyRecords, [base.id]: record }, studies: s.studies.map(x => x.id === base.id ? { ...x, state: 'running', phase: 'reading', opened: base.sources.length } : x) }))
        await sl(40)
        for (const el of document.querySelectorAll('[data-live-node]')) { const p = el.style.left + el.style.top, k = el.dataset.liveNode; if (places.has(k) && places.get(k) !== p) moved++; places.set(k, p) }
      }
      going = false
      return '150 sources in ' + Math.round(performance.now() - t) + ' ms · frames ' + frames + ', over 50 ms ' + slow + ' · moved ' + moved`)
    shot(`return 'busy: ' + bounds()`, '20-busy-light')
    shot(`await sl(400); return 'busy: ' + bounds()`, '21-busy-compact-dark', { size: [960, 690], theme: 'dark' })
  }
}
fs.writeFileSync(file, JSON.stringify(steps))
const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', file, '-Fresh', '-Speed', mode === 'film' ? '1.6' : mode === 'offer' ? '5' : '1.2', '-TimeoutSec', '240']
if (noBuild) args.push('-NoBuild')
if (mode === 'reduced') args.push('-ReducedMotion')
const out = execFileSync('powershell.exe', args, { encoding: 'utf8', maxBuffer: 1e8 })
if (mode === 'film') fs.writeFileSync(path.join(dir, 'log.txt'), out)
else console.log(out)
console.log(dir)
assert(!/\[script error\]|page error|renderer gone|TIMED OUT|LAYOUT|\[blank frame\]/.test(out), 'Something in the pictures needs a look')
