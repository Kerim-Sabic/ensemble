// Windows. Exercise Work in the demo with an isolated profile and a real renderer.
import './work8.mjs'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'WorkCheck' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
const steps = JSON.parse(readFileSync('.shots/work8/visual-steps.json', 'utf8'))

async function inspectRecord() {
  const panel = document.querySelector('.work-panel')
  const scroller = panel?.querySelector('.work-body')
  const actions = panel?.querySelector('.work-next')
  const show = [...(panel?.querySelectorAll('button') || [])].find(b => b.textContent === 'Show recorded steps')
  if (!scroller || !actions || !show) throw Error('Missing record controls')
  show.click()
  await new Promise(r => setTimeout(r, 320))
  const detail = panel.querySelector('.work-evidence')
  if (!detail || document.activeElement !== detail) throw Error('Opening the record lost focus')
  const area = scroller.getBoundingClientRect()
  const footer = actions.getBoundingClientRect()
  const top = detail.getBoundingClientRect().top
  if (area.bottom > footer.top + 1 || footer.bottom > innerHeight || top < area.top - 1 || top >= area.bottom)
    throw Error('The recorded steps or the actions are covered')
  if (panel.scrollWidth > panel.clientWidth + 1 || scroller.scrollWidth > scroller.clientWidth + 1)
    throw Error('Work scrolls sideways')
  return 'The compact record is in view with focus and unobstructed actions'
}

// Install a second completed request with the old evidence still in the renderer.
// A settled screenshot alone misses the stale task shown during the evidence debounce.
async function changeRequest() {
  const store = window.__ensemble
  const state = store.getState()
  const prefix = localStorage.getItem('shot.chat') + ':'
  const row = Object.entries(state.items).find(([key, items]) =>
    key.startsWith(prefix) && items.some(i => i.kind === 'user' && i.text.includes('Build the Northwind')))
  if (!row) throw Error('Lost the demo lead')
  const [key, items] = row
  const bar = () => document.querySelector('.work-wrap')?.innerText || ''
  // The interruption can happen during the lead's own work or during delegation.
  const old = /pricing page|called off|stopped|interrupted|cancelled/i
  if (!old.test(bar())) throw Error('Missing the interrupted job before the switch: ' + bar())
  document.querySelector('.work-panel [aria-label="Close"]')?.click()
  await new Promise(r => setTimeout(r, 200))
  const ts = Date.now() + 50
  store.setState({ items: { ...state.items, [key]: [
    ...items,
    { id: 'next-request', kind: 'user', ts, text: 'Check the cart animation in the storefront.' },
    { id: 'latest-answer', kind: 'assistant', ts: ts + 2, text: 'The cart is ready.' },
    { id: 'latest-end', kind: 'turn', ts: ts + 3, status: 'done', durationMs: 10, steps: 4 },
  ] } })
  const pause = ms => new Promise(r => setTimeout(r, ms))
  await pause(60)
  const early = bar()
  let stale = old.test(early)
  const observer = new MutationObserver(() => { stale ||= old.test(bar()) })
  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  await pause(1000)
  observer.disconnect()
  if (stale || old.test(bar())) throw Error('Cancelled task appeared during the next job: ' + early)
  return 'Changed requests without carrying over stale work'
}

steps.push({ js: 'return await (' + inspectRecord + ')()', shot: 'work-record-small-dark.png', wait: 250 })
steps.push({ js: 'return await (' + changeRequest + ')()', shot: 'new-request.png', wait: 250 })
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
console.log(dir)
const output = execFileSync('powershell.exe', ['-NoProfile', '-File', 'scripts/shoot-own.ps1',
  '-Name', name, '-Script', file, '-Speed', '0.5', '-TimeoutSec', '150'], { encoding: 'utf8', windowsHide: true })
console.log(output)
assert.doesNotMatch(output, /\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
assert.match(output, /messages sent before (\d+), after \1\b/)
assert.match(output, /aside shown: true/)
assert.match(output, /small panel open: true/)
assert.match(output, /The compact record is in view with focus and unobstructed actions/)
assert.match(output, /Changed requests without carrying over stale work/)
console.log('Work passed the draft, send, compact window and request isolation checks.')
