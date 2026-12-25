// Dev-only, isolated demo (scripts/shoot-own.ps1): failed sends stay in the right place, a folder pick never joins
// two drafts, "See all" opens every waiting item, and search sits at the top. Each step checks what the window does
// and stops the run if it is wrong. The twelve chats come from the demo engine; who waits and what failed are set in
// the window only (simulated states), and a failing send is a stand-in for the store's send, except in the step that
// uses the real one with an account that does not exist.
//   node scripts/visual/attention161.mjs [--no-build]
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { setup } from './attention160.mjs'

const name = 'attention161'
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
for (const project of ['Harbor', 'Northwind', 'Atlas']) mkdirSync(resolve(dir, 'projects', project), { recursive: true })

async function helpers() {
  window.project = (n) => root + 'projects\\' + n
  window.box = () => $('.composer textarea')
  window.write = async (text) => {
    const q = box()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(q, text)
    q.dispatchEvent(new Event('input', { bubbles: true }))
    await sl(220)
  }
  window.enter = () => box().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
  window.realSend = S().send
  window.toasts = () => S().toasts.map((t) => t.text).join(' | ')
  return 'Helpers ready'
}

// Reviewer's case (Amrudin, t161): Usage left open, "See all", then a Harbor send that fails after the person moved to Northwind.
async function seeAll() {
  window.__ensemble.setState({ toasts: [] })
  sessionStorage.setItem('ensemble.now.tab', 'usage')
  S().newChat()
  S().setView('chat')
  await sl(500)
  const link = $$('button').find((b) => /See all .*in the Inbox/i.test(b.innerText))
  expect(link, 'No see-all link')
  link.click()
  await sl(800)
  const shown = [S().view, $('h1')?.innerText, $$('[data-inbox-part="needs"] [data-need]').length]
  // Four need the person; the fifth is a reply that is ready to read, which the Inbox lists by itself.
  const read = $$('[data-inbox-part="ready"] [data-need]').length
  expect(!/used/.test(shown[1]) && shown[2] === 4 && read === 1 && !$('[data-inbox-empty]'), 'See all: ' + JSON.stringify([...shown, read]))
  const top = $('[data-inbox-part="needs"]').getBoundingClientRect().top
  expect(top >= 0 && top < 200, 'Waiting list not scrolled into view: ' + top)
  expect(sessionStorage.getItem('ensemble.now.tab') === 'usage', 'See all forgot the tab the person chose')
  return 'See all: the Inbox, all 4 that need you in view and 1 to read, the chosen Usage tab still remembered'
}

async function usageRemembered() {
  S().setView('chat')
  await sl(300)
  S().setView('now')
  await sl(600)
  expect(/used/.test($('h1')?.innerText), 'Opening Mission control normally should keep the Usage tab: ' + $('h1')?.innerText)
  $$('button').find((b) => b.innerText.trim() === 'Now').click()
  await sl(400)
  expect(sessionStorage.getItem('ensemble.now.tab') === 'now', 'Picking Now by hand is remembered')
  return 'Usage stays when opened normally; a tab picked by hand is remembered'
}

async function failedElsewhere() {
  S().newChat()
  S().setView('chat')
  await sl(300)
  S().openDraft(project('Harbor'))
  await sl(350)
  await write('first, private to Harbor')
  window.defer = null
  window.__ensemble.setState({ send: () => new Promise((r) => (window.defer = r)) })
  await sl(220)
  enter()
  await sl(180)
  expect(defer, 'did not submit')
  S().openDraft(project('Northwind'))
  await sl(320)
  await write('newer, private to Northwind')
  defer(false)
  await sl(550)
  const out = [box().value]
  // Follow the user's actual route. A draft stored under the right key can still link to the wrong folder.
  const row = $$('[data-draft]').find((b) => b.innerText.includes('first, private to Harbor'))
  expect(row?.innerText.includes('Harbor') && row.title.endsWith('Harbor'), 'Incorrect draft link: ' + row?.title)
  row.click()
  await sl(450)
  out.push(box().value)
  window.__ensemble.setState({ send: realSend })
  expect(out[0] === 'newer, private to Northwind' && out[1] === 'first, private to Harbor', 'Failed send: ' + JSON.stringify(out))
  return 'Failed Harbor send: Northwind keeps its newer words, Harbor gets its message back'
}

async function failedInMissionControl() {
  S().openDraft(project('Atlas'))
  await sl(350)
  await write('Keep this when I open Mission control')
  window.defer = null
  window.__ensemble.setState({ send: () => new Promise((r) => (window.defer = r)) })
  await sl(200)
  enter()
  await sl(180)
  expect(defer, 'Did not start a send')
  S().setView('now')
  await sl(400)
  expect(!box(), 'Chat is still open')
  defer(false)
  await sl(600)
  window.__ensemble.setState({ send: realSend })
  S().setView('chat')
  await sl(450)
  expect(box().value === 'Keep this when I open Mission control', 'Message lost when the composer was closed')
  return 'Failed while in Mission control: returning to Chat restores the message'
}

async function failedSameBox() {
  window.__ensemble.setState({ toasts: [] })
  S().openDraft(project('Atlas'))
  await sl(350)
  await write('A: the first message')
  window.__ensemble.setState({ send: () => new Promise((r) => (window.defer = r)) })
  await sl(200)
  enter()
  await sl(180)
  await write('B: typed while the first was on its way')
  defer(false)
  await sl(500)
  expect(box().value === 'B: typed while the first was on its way', 'Newer typing was overwritten: ' + box().value)
  const notice = $('[data-aside]')
  expect(notice && /Did not send: A: the first message/.test(notice.innerText), 'No notice for the failed message: ' + notice?.innerText)
  window.__ensemble.setState({ send: realSend })
  return 'Same box: newer typing stays, the failed message waits above the box'
}

async function swap() {
  const btn = $$('[data-aside] button').find((b) => /Swap with the box/.test(b.innerText))
  expect(btn, 'No swap button')
  btn.click()
  await sl(400)
  const notice = $('[data-aside]')
  expect(box().value === 'A: the first message' && /Kept aside: B: typed while/.test(notice?.innerText || ''), 'Swap: ' + JSON.stringify([box().value, notice?.innerText]))
  return 'Swap puts the failed message back and keeps the newer one aside'
}

async function failedAfterCreate() {
  S().openDraft(project('Harbor'))
  await sl(350)
  expect(box().value === 'first, private to Harbor', 'Harbor box: ' + box().value)
  window.made = null
  window.__ensemble.setState({
    send: async (text, att, to, opts) => {
      const c = await window.ensemble.createChat({ cwd: project('Harbor'), title: 'Made before the send failed' })
      window.made = c.id
      opts?.onCreated?.(c.id)
      await sl(300)
      return false
    },
  })
  await sl(200)
  enter()
  await sl(120)
  S().openDraft(project('Northwind'))
  await sl(700)
  window.__ensemble.setState({ send: realSend })
  expect(made && S().chatId === null && /Northwind$/.test(S().draftCwd), 'Moved somewhere unexpected: ' + JSON.stringify([S().chatId, S().draftCwd]))
  expect(box().value === 'newer, private to Northwind', 'Northwind box changed: ' + box().value)
  await S().openChat(made)
  await sl(700)
  expect(box().value === 'first, private to Harbor', 'The chat made for it does not have the message back: ' + box().value)
  return 'Chat made before the send failed: the message comes back in that chat, nowhere else'
}

async function realNoHop() {
  S().openDraft(project('Atlas'))
  await sl(300)
  const before = S().chats.length
  const done = S().send('real send to an account that does not exist', [], 'no-such-account')
  S().openDraft(project('Northwind'))
  const ok = await done
  await sl(400)
  expect(S().chatId === null && /Northwind$/.test(S().draftCwd), 'The real send moved the screen into the chat it made: ' + JSON.stringify([S().chatId, S().draftCwd]))
  return 'Real send (fails, unknown account): returned ' + ok + ', screen stayed on Northwind, chats ' + before + ' → ' + S().chats.length
}

async function collide() {
  S().openDraft(project('Harbor'))
  await sl(400)
  await write('Harbor plan, with its own options')
  S().setDraftCwd(project('Northwind'))
  await sl(600)
  const notice = $('[data-aside]')
  expect(box().value === 'Harbor plan, with its own options', 'The carried message: ' + box().value)
  expect(/Kept aside: newer, private to Northwind/.test(notice?.innerText || ''), 'Northwind\'s own draft was not kept apart: ' + notice?.innerText)
  expect(/kept just above the box/.test(toasts()), 'No explanation: ' + toasts())
  window.__ensemble.setState({ toasts: S().toasts.filter((t) => /kept just above the box/.test(t.text)) })
  await sl(200)
  return 'Folder pick onto a folder with its own draft: both kept apart, and said so'
}

async function projectsOnRows() {
  window.__ensemble.setState({ toasts: [] })
  S().newChat()
  S().setView('chat')
  await sl(500)
  const rows = $$('.continue-needs [data-want]')
  const labels = rows.map((r) => r.querySelector('[data-project]')?.innerText || '')
  expect(rows.length && labels.every((l) => /Harbor|Atlas|Northwind/.test(l)), 'Compact rows without a project: ' + JSON.stringify(labels))
  return 'Compact rows name their project: ' + labels.join(', ')
}

async function search() {
  window.__ensemble.setState({ toasts: [] })
  S().setView('now')
  await sl(700)
  const input = $('input[type=search]')
  expect(input, 'No search in Mission control')
  expect(input.getBoundingClientRect().top < 200, 'Search is not at the top: ' + input.getBoundingClientRect().top)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'north')
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await sl(500)
  const rows = $$('[data-found] [data-found-row]')
  const northwind = S().chats.filter((c) => /Northwind$/.test(c.cwd)).map((c) => c.id).sort()
  expect(JSON.stringify(rows.map((r) => r.dataset.foundRow).sort()) === JSON.stringify(northwind), 'Search for north: ' + rows.length + ' rows, expected ' + northwind.length)
  expect($('[data-found]').getBoundingClientRect().top - input.getBoundingClientRect().bottom < 40, 'Results are not right under the search')
  return 'Search: the ' + rows.length + ' Northwind chats, right under the box at the top'
}

async function escape() {
  const input = $('input[type=search]')
  input.focus()
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await sl(400)
  expect(!$('[data-found]') && input.value === '' && $$('[data-waiting] [data-want]').length > 0, 'Esc did not clear back to the board')
  // Navigation alone never answered, sent or continued anything.
  const s = S()
  const waiting = Object.values(s.agents).filter((a) => a.phase === 'waiting').length
  expect(waiting === 1 && s.chats.some((c) => c.recovery), 'Something was answered or continued by navigating')
  return 'Esc clears; the waiting question and the interrupted work are untouched'
}

async function jumpThroughAll() {
  // Load the demo transcripts first so a late snapshot cannot undo the simulated pending items.
  for (const id of ids) await S().ensureLoaded(id)
  simulate()
  S().setView('now')
  await sl(500)
  const order = $$('[data-waiting] [data-want]').map((b) => b.dataset.want.split(':')[0])
  expect(order.length === 5, 'Incomplete waiting list')
  const opened = []
  for (const expected of [...order, order[0]]) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', altKey: true, bubbles: true, cancelable: true }))
    await sl(350)
    opened.push(order.indexOf(S().chatId) + 1)
    expect(S().chatId === expected, 'Alt+J stopped making progress: ' + opened.join(', '))
  }
  return 'Alt+J visited all pending items, including unread replies, then wrapped: ' + opened.join(', ')
}

const shots = [
  { size: [960, 620], theme: 'light', wait: 1800 },
  { js: 'window.phase = "after"; return await (' + setup + ')(' + JSON.stringify(dir + '\\') + ')' },
  { js: 'return await (' + helpers + ')()' },
  { js: 'return await (' + seeAll + ')()', shot: 'see-all-960x620-light.png' },
  { js: 'return await (' + usageRemembered + ')()' },
  { js: 'return await (' + failedElsewhere + ')()', shot: 'failed-back-in-harbor-960x620-light.png' },
  { js: 'return await (' + failedInMissionControl + ')()' },
  { js: 'return await (' + failedSameBox + ')()', shot: 'failed-same-box-960x620-light.png' },
  { theme: 'dark', wait: 300, shot: 'failed-same-box-960x620-dark.png' },
  { js: 'return await (' + swap + ')()', shot: 'swapped-960x620-dark.png' },
  { js: 'return await (' + failedAfterCreate + ')()' },
  { js: 'return await (' + realNoHop + ')()' },
  { js: 'return await (' + collide + ')()', shot: 'collision-960x620-dark.png' },
  { theme: 'light', wait: 300 },
  { js: 'return await (' + projectsOnRows + ')()', shot: 'launchpad-rows-960x620-light.png' },
  { js: 'return await (' + search + ')()', shot: 'search-960x620-light.png' },
  { theme: 'dark', wait: 300, shot: 'search-960x620-dark.png' },
  { js: 'return await (' + escape + ')()' },
  { size: [1440, 900], theme: 'light', wait: 600, shot: 'board-1440-light.png' },
  { theme: 'dark', wait: 300, shot: 'board-1440-dark.png' },
  { js: 'return await (' + search + ')()', shot: 'search-1440-dark.png' },
  { js: 'return await (' + escape + ')()' },
  { js: 'S().newChat(); S().setView("chat"); return "launchpad"', theme: 'light', wait: 500, shot: 'launchpad-1440-light.png' },
  { js: 'return await (' + jumpThroughAll + ')()' },
]
const script = resolve(dir, 'steps.json')
writeFileSync(script, JSON.stringify(shots))
const args = ['-NoProfile', '-File', 'scripts/shoot-own.ps1', '-Name', name, '-Script', script, '-Speed', '6', '-TimeoutSec', '200', '-Fresh']
if (process.argv.includes('--no-build')) args.push('-NoBuild')
const out = execFileSync('powershell.exe', args, { encoding: 'utf8' })
console.log(out)
const asserted = shots.filter((s) => s.js).length
const okSteps = (out.match(/^\[script\] /gm) || []).length
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(out) || okSteps < asserted || shots.some((s) => s.shot && !out.includes('[shot] ' + s.shot))) {
  console.log(`FAILED: ${okSteps} of ${asserted} steps reported`)
  process.exitCode = 1
} else console.log(`All ${asserted} steps passed`)
