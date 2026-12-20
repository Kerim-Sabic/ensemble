// Dev-only, isolated demo (scripts/shoot-own.ps1): the new-chat screen and Mission control with a busy team,
// before and after the attention work. Twelve chats in three projects come from the demo engine; who waits,
// what was cut short and what replied are set in the window only (simulated states, never an engine run),
// so the same picture can be taken of the old and the new screens.
//   node scripts/visual/attention160.mjs before|after
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const phase = process.argv[2] === 'before' ? 'before' : 'after'
const name = 'attention160'
const dir = resolve('.shots', name)
const shotsDir = resolve(dir, phase)
mkdirSync(shotsDir, { recursive: true })
for (const project of ['Harbor', 'Northwind', 'Atlas']) mkdirSync(resolve(dir, 'projects', project), { recursive: true })

export async function setup(root) {
  window.root = root
  window.sl = (ms) => new Promise((r) => setTimeout(r, ms))
  window.$ = (s) => document.querySelector(s)
  window.$$ = (s) => [...document.querySelectorAll(s)]
  window.S = () => window.__ensemble.getState()
  window.expect = (ok, message) => { if (!ok) throw Error(message) }
  for (let i = 0; i < 9; i++) {
    const b = $$('button').find((b) => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(b.textContent.trim()))
    if (!b) break
    b.click()
    await sl(850)
  }
  expect(!$('#opening'), 'Startup stuck')
  const titles = [
    ['Harbor', 'Plan the launch sequence'], ['Northwind', 'Polish the new search results'], ['Atlas', 'Check the accessibility report'],
    ['Harbor', 'Fix the flaky checkout test'], ['Northwind', 'Migrate billing webhooks to the new queue'], ['Atlas', 'Write the onboarding guide for the partner dashboard'],
    ['Harbor', 'Review the pricing page copy'], ['Northwind', 'Speed up the product image pipeline'], ['Atlas', 'Audit dependency licences'],
    ['Harbor', 'Draft the release notes for 2.4'], ['Northwind', 'Investigate slow search on mobile Safari'], ['Atlas', 'Clean up unused feature flags'],
  ]
  window.ids = []
  for (const [project, title] of titles) {
    const c = await window.ensemble.createChat({ cwd: root + 'projects\\' + project, title })
    ids.push(c.id)
    await sl(120)
  }
  await sl(500)
  window.simulate = () => {
    const s = S()
    const lead = s.accounts.find((a) => a.id === s.settings.leadId) || s.accounts.find((a) => a.enabled)
    const mate = s.accounts.find((a) => a.enabled && a.id !== lead.id) || lead
    const now = Date.now()
    const k = (chat, who) => chat + ':' + who
    const agents = {
      [k(ids[0], mate.id)]: { chatId: ids[0], accountId: mate.id, phase: 'waiting', activity: 'Wants to run "pnpm test --filter checkout"', queued: 0, pendingItemId: 'none', turnStartedAt: now - 240000 },
      [k(ids[1], lead.id)]: { chatId: ids[1], accountId: lead.id, phase: 'tool', activity: 'Reading src/search/rank.ts', queued: 0, turnStartedAt: now - 95000 },
      [k(ids[1], mate.id)]: { chatId: ids[1], accountId: mate.id, phase: 'thinking', activity: 'Comparing the two ranking variants', queued: 0, turnStartedAt: now - 60000 },
      [k(ids[2], lead.id)]: { chatId: ids[2], accountId: lead.id, phase: 'error', activity: '', queued: 0, error: 'The account ran out of usage' },
      [k(ids[4], lead.id)]: { chatId: ids[4], accountId: lead.id, phase: 'tool', activity: 'Editing queue/consumer.ts', queued: 0, turnStartedAt: now - 30000 },
    }
    const chats = s.chats.map((c) => {
      if (c.id === ids[8]) return { ...c, recovery: { at: now - 3 * 3600_000, tasks: ['t1', 't2'], agents: [lead.id] }, updatedAt: now - 3 * 3600_000 }
      if (c.id === ids[5]) return { ...c, goal: { id: 'g', text: 'Ship the partner onboarding guide', status: 'blocked', round: 4, maxRounds: 12, check: 'fresh', createdAt: now - 7200_000, log: [], note: 'Needs the partner API keys page signed off' } }
      if (c.id === ids[2] || c.id === ids[6]) return { ...c, updatedAt: now - 20 * 60_000, snippet: 'The copy is shorter and every claim now has a source.' }
      return { ...c, updatedAt: c.id === ids[11] ? now - 26 * 3600_000 : c.updatedAt }
    })
    window.__ensemble.setState({ agents: { ...s.agents, ...agents }, chats, unread: { ...s.unread, [k(ids[2], lead.id)]: 1, [k(ids[6], lead.id)]: 2 } })
  }
  simulate()
  S().newChat()
  window.__ensemble.setState({ draftCwd: root + 'projects\\Harbor' })
  await window.ensemble.updateSettings({ sidebarCollapsed: false })
  await sl(700)
  return 'Twelve chats, attention simulated'
}

async function board() {
  S().setView('now')
  await sl(900)
  return 'Mission control: ' + ($('h1')?.textContent || '')
}

async function search() {
  const box = $('input[type=search]')
  if (!box) {
    if (window.phase === 'after') throw Error('No search in Mission control')
    return 'No search on this version'
  }
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, 'north')
  box.dispatchEvent(new Event('input', { bubbles: true }))
  await sl(500)
  const rows = $$('[data-found] [data-found-row]')
  const northwind = S().chats.filter((c) => /Northwind$/.test(c.cwd)).map((c) => c.id).sort()
  expect(rows.length === 4 && JSON.stringify(rows.map((r) => r.dataset.foundRow).sort()) === JSON.stringify(northwind), 'Search for "north" should list the 4 Northwind chats: ' + rows.map((r) => r.innerText.split(String.fromCharCode(10))[0]).join(' | '))
  expect(box.getBoundingClientRect().top < 220 && $('[data-found]').getBoundingClientRect().top - box.getBoundingClientRect().bottom < 40, 'Search is not at the top with its results under it')
  return 'Searched: the 4 Northwind chats, right under the box'
}

async function clear() {
  const box = $('input[type=search]')
  if (box) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, '')
    box.dispatchEvent(new Event('input', { bubbles: true }))
  }
  await sl(300)
  return 'Cleared'
}

async function drafts() {
  // A draft written for Harbor, then a new chat opened from a Northwind chat.
  S().newChat()
  window.__ensemble.setState({ draftCwd: root + 'projects\\Harbor' })
  await sl(400)
  const box = $('.composer textarea')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Retry the checkout test with the new fixtures and tell me which step flakes.')
  box.dispatchEvent(new Event('input', { bubbles: true }))
  await sl(700)
  await S().openChat(ids[1])
  await sl(500)
  S().newChat()
  await sl(700)
  return 'Box after a new chat on Northwind: ' + JSON.stringify($('.composer textarea').value.slice(0, 40))
}

// After only: what the new screens do, checked in the real window.
async function jump() {
  S().setView('now')
  await sl(600)
  const s = S()
  const lead = s.accounts.find((a) => a.id === s.settings.leadId) || s.accounts.find((a) => a.enabled)
  const mate = s.accounts.find((a) => a.enabled && a.id !== lead.id) || lead
  const row = $('[data-want="' + ids[0] + ':ok"]')
  expect(row, 'No waiting row for the launch plan')
  row.click()
  await sl(900)
  expect(S().chatId === ids[0] && S().view === 'chat' && S().focus[ids[0]] === mate.id, 'Opened the wrong place: ' + JSON.stringify([S().chatId === ids[0], S().view, S().focus[ids[0]] === mate.id]))
  expect(S().agents[ids[0] + ':' + mate.id].phase === 'waiting', 'Opening it answered something')
  simulate()
  S().setView('now')
  await sl(500)
  $('[data-want="' + ids[8] + ':resume"]').click()
  await sl(900)
  expect(S().chatId === ids[8] && S().view === 'chat' && S().chats.find((c) => c.id === ids[8]).recovery, 'Interrupted chat: wrong chat, or the offer was taken')
  simulate()
  return 'Rows open the right chat and teammate, and answer nothing'
}

async function carry() {
  S().newChat()
  window.__ensemble.setState({ draftCwd: root + 'projects\\Harbor' })
  await sl(400)
  const box = () => $('.composer textarea')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), 'Summarise the flaky test runs from last week.')
  box().dispatchEvent(new Event('input', { bubbles: true }))
  await sl(600)
  S().setDraftCwd(root + 'projects\\Atlas')
  await sl(600)
  expect(box().value === 'Summarise the flaky test runs from last week.', 'A folder pick dropped the message: ' + JSON.stringify(box().value))
  S().setDraftCwd(root + 'projects\\Harbor')
  await sl(600)
  expect(box().value === 'Summarise the flaky test runs from last week.', 'Picking back lost it')
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box(), '')
  box().dispatchEvent(new Event('input', { bubbles: true }))
  await sl(500)
  return 'A folder picked for the message takes it along'
}

async function resumeDraft() {
  const row = $('[data-draft]')
  expect(row, 'No row for the Harbor draft')
  row.click()
  await sl(700)
  const box = $('.composer textarea')
  expect(box.value.startsWith('Retry the checkout test') && /Harbor$/.test(S().draftCwd), 'The draft row did not bring the Harbor draft back: ' + JSON.stringify([box.value.slice(0, 30), S().draftCwd]))
  return 'The draft row brings the Harbor message back, in Harbor'
}

async function back() {
  S().newChat()
  await sl(300)
  S().setView('chat')
  await sl(500)
  return 'Launchpad again'
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'))) {
const shots = [
  { size: [960, 640], theme: 'light', wait: 1800 },
  { js: 'window.phase = ' + JSON.stringify(phase) + '; return await (' + setup + ')(' + JSON.stringify(dir + '\\') + ')', shot: phase + '/launchpad-960-light.png' },
  { theme: 'dark', wait: 400, shot: phase + '/launchpad-960-dark.png' },
  { size: [1440, 900], theme: 'light', wait: 500 },
  { js: 'return await (' + board + ')()', shot: phase + '/mission-1440-light.png' },
  { theme: 'dark', wait: 400, shot: phase + '/mission-1440-dark.png' },
  { js: 'return await (' + search + ')()', shot: phase + '/mission-1440-search-dark.png' },
  { js: 'return await (' + clear + ')()' },
  { size: [960, 700], theme: 'light', wait: 500, shot: phase + '/mission-960-light.png' },
  { size: [960, 620] },
  { theme: 'dark', wait: 600, shot: phase + '/mission-960x620-dark.png' },
  ...(phase === 'after' ? [{ js: 'return await (' + jump + ')()' }, { js: 'return await (' + carry + ')()' }] : []),
  { size: [960, 640], theme: 'light', wait: 300 },
  { js: 'return await (' + drafts + ')()', shot: phase + '/draft-other-project-960-light.png' },
  { js: 'return await (' + back + ')()', shot: phase + '/launchpad-after-drafts-960-light.png' },
  ...(phase === 'after' ? [{ js: 'return await (' + resumeDraft + ')()', shot: phase + '/draft-resumed-960-light.png' }] : []),
  { size: [960, 620], theme: 'dark', wait: 400, shot: phase + '/launchpad-960x620-dark.png' },
]
const script = resolve(dir, phase + '.json')
writeFileSync(script, JSON.stringify(shots))
const args = ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '150', '-Fresh']
if (process.argv.includes('--no-build')) args.push('-NoBuild')
const out = execFileSync('powershell.exe', args, { encoding: 'utf8' })
console.log(out)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || shots.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) process.exitCode = 1
}
