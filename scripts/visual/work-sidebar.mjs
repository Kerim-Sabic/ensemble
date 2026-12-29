// Run after pnpm build. Scripted accounts and tasks in a fresh, hidden desktop profile.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

async function seed() {
  window.until = async (f, label) => {
    const end = performance.now() + 8000
    while (!f()) {
      if (performance.now() > end) throw Error(label + ' / ' + document.body.innerText.slice(-300))
      await new Promise(r => setTimeout(r, 60))
    }
    return f()
  }
  window.state = () => window.__ensemble.getState()
  await until(() => {
    const next = [...document.querySelectorAll('button')].find(b => /^(Continue|Start using Ensemble|Get started|Start with an empty chat|Skip)$/i.test(b.innerText.trim()))
    if (next) { next.click(); return false }
    return window.__ensemble && state().accounts.length
  }, 'demo')
  await window.ensemble.updateSettings({ inspector: true, autoStage: false })
  const [lead, agent] = state().accounts.filter(a => a.enabled)
  const { id } = await window.ensemble.createChat({ title: 'Release checks' })
  await state().openChat(id, lead.id)
  state().setView('chat')
  const now = Date.now()
  const job = (n, status, title) => ({
    chatId: id, id: 'job-' + n, title, brief: 'Check the release notes.', from: lead.id, to: agent.id,
    status, createdAt: now - n * 5000 - 4000, finishedAt: now - n * 5000, result: 'No preview available for this revision.',
  })
  const tasks = Array.from({ length: 513 }, (_, i) => i < 79
    ? job(i, 'failed', i ? 'Verify captions on sample ' + (i + 1) : 'Review the last frame and check the closing credits on the export')
    : job(i, 'done', 'Review change ' + (i + 1)))
  const key = id + ':' + agent.id
  window.fixture = { id, key, agent, lead, tasks, job }
  window.__ensemble.setState(s => ({ tasks: { ...s.tasks, [id]: tasks } }))
  window.work = () => [...document.querySelectorAll('aside section')].find(el => el.querySelector('button')?.textContent.trim() === 'Work')
  window.group = name => work()?.querySelector('section[aria-label="' + name + '"]')
  window.folded = name => group(name)?.querySelector('button')?.getAttribute('aria-expanded') === 'false'
  window.buttons = name => [...(group(name)?.querySelectorAll('button') || [])]
  window.fits = () => work() && [work(), ...work().querySelectorAll('button')].every(el => el.scrollWidth <= el.clientWidth + 1)
  await until(() => work()?.innerText.includes('513 tasks') && folded('Did not finish') && folded('Finished'), 'quiet history')
  if (group('Needs you') || !group('Did not finish').innerText.includes('79') || !group('Finished').innerText.includes('434') ||
      work().querySelectorAll('button').length !== 3 || !fits()) throw Error('Unexpected resting work panel')
  return work().innerText
}

async function historyCheck() {
  const name = 'Did not finish'
  const toggle = () => buttons(name)[0].click()
  const page = n => until(() => buttons(name).length === n + 2 && buttons(name).at(-1).innerText.includes((79 - n) + ' left'), 'page of ' + n)
  toggle()
  await page(6)
  buttons(name).at(-1).click()
  await page(12)
  toggle()
  await until(() => folded(name), 'close stopped')
  toggle()
  await page(6)
  if (!fits()) throw Error('History overflow')
  return 'First six, then twelve, then back to six on reopening'
}

async function report() {
  buttons('Did not finish')[1].click()
  await until(() => state().modal?.kind === 'task' && state().modal.taskId === 'job-0' &&
    document.body.innerText.includes('No preview available for this revision.'), 'open failed report')
  state().setModal(null)
  buttons('Did not finish')[0].click()
  buttons('Finished')[0].click()
  await until(() => folded('Did not finish') && buttons('Finished').length === 8, 'open completed history')
  buttons('Finished')[0].click()
  await until(() => folded('Finished'), 'close completed history')
  return 'Failure report and completed history accessible'
}

async function requests() {
  const { id, key, agent, tasks, job } = window.fixture
  const running = { ...job(600, 'running', 'Check the release notes'), startedAt: Date.now(), finishedAt: undefined }
  const review = { ...job(601, 'done', 'Preview the caption changes'), worktree: { state: 'active' } }
  window.request = (card, jobs = tasks) => window.__ensemble.setState(s => ({
    tasks: { ...s.tasks, [id]: jobs },
    chats: s.chats.map(c => c.id === id ? { ...c, toReview: jobs.includes(review) ? { n: 1, at: Date.now() } : undefined } : c),
    agents: { ...s.agents, [key]: { chatId: id, accountId: agent.id, phase: 'waiting', pendingItemId: 'ask', queued: 0 } },
    items: { ...s.items, [key]: card ? [{ id: 'ask', ts: Date.now(), status: 'pending', requestId: 'demo', ...card }] : [] },
  }))
  request({ kind: 'permission', title: 'Run the preview checks', toolName: 'Shell', input: { command: 'pnpm test' } }, [...tasks, running, review])
  await until(() => buttons('Needs you').length === 2 && group('Under way') && work().innerText.includes('2 need you'), 'live requests')
  if (!fits() || !folded('Did not finish') || !folded('Finished')) throw Error('Unexpected request layout')
  return work().innerText
}

async function settle() {
  const { id, key, agent } = window.fixture
  buttons('Needs you')[1].click()
  await until(() => state().modal?.kind === 'review' && state().modal.taskId === 'job-601', 'open review')
  state().setModal(null)
  buttons('Needs you')[0].click()
  await until(() => state().focus[id] === agent.id && state().view === 'chat', 'follow permission')
  request({ kind: 'question', questions: [{ question: 'Which cut?', options: [{ label: 'A' }, { label: 'B' }] }] })
  await until(() => buttons('Needs you').length === 1 && group('Needs you').innerText.includes('Which cut?'), 'question')
  request({ kind: 'signin', site: 'Preview', url: 'https://example.invalid/' })
  await until(() => group('Needs you')?.innerText.includes('needs you to sign in'), 'sign-in')
  request({ kind: 'signin', site: 'Preview', url: 'https://example.invalid/', status: 'expired' })
  const quiet = () => !group('Needs you') && work()?.innerText.includes('513 tasks') && folded('Did not finish') &&
    !/Needs your OK|needs you to sign in|Preview/.test(work().closest('aside').innerText)
  await until(quiet, 'expired sign-in')
  // Keep the agent waiting. Each negative case follows a visible, live request.
  request({ kind: 'permission', title: 'Run again', toolName: 'Shell' })
  await until(() => group('Needs you')?.innerText.includes('Run again'), 'fresh permission')
  request(null)
  await until(quiet, 'missing request')
  request({ kind: 'question', questions: [{ question: 'Which edit?', options: [] }] })
  await until(() => group('Needs you')?.innerText.includes('Which edit?'), 'fresh question')
  request({ kind: 'question', id: 'different', questions: [{ question: 'Other edit?', options: [] }] })
  await until(quiet, 'mismatched request')
  window.__ensemble.setState(s => ({
    agents: { ...s.agents, [key]: { chatId: id, accountId: agent.id, phase: 'idle', queued: 0 } },
    items: { ...s.items, [key]: [] },
  }))
  await until(() => quiet() && !work().closest('aside').innerText.includes('Waiting'), 'agent back at rest')
  return 'Review opened, live request focused, question and sign-in visible, expired and missing cards cleared'
}

const run = fn => 'return await (' + fn + ')()'
const steps = [
  { size: [1440, 900], theme: 'dark', focus: true, wait: 800 },
  { js: run(seed), wait: 400, shot: 'work-dark.png' },
  { js: run(historyCheck), wait: 350, shot: 'history-dark.png' },
  { js: run(report), wait: 300 },
  { size: [1200, 720], theme: 'light', wait: 400, shot: 'work-light.png' },
  { js: run(requests), wait: 400, shot: 'requests-light.png' },
  { size: [1440, 900], theme: 'dark', wait: 400, shot: 'requests-dark.png' },
  { js: run(settle), wait: 300, shot: 'settled-dark.png' },
  { size: [960, 720], wait: 300 },
  { js: "await until(() => !work(), 'narrow chat'); return 'Panel yields on narrow windows'" },
  { size: [1440, 900], wait: 300 },
  { js: "await until(() => folded('Did not finish') && folded('Finished') && fits() && !group('Needs you'), 'restore history'); return 'History stays folded after resizing'" },
]
const electron = createRequire(import.meta.url)('electron')
mkdirSync('.shots', { recursive: true })
const dir = mkdtempSync(resolve('.shots', 'work-'))
const file = resolve(dir, 'steps.json')
writeFileSync(file, JSON.stringify(steps))
const env = { ...process.env, ENSEMBLE_DATA: resolve(dir, 'profile'), ENSEMBLE_DEMO: '1', ENSEMBLE_HIDDEN: '1',
  ENSEMBLE_NO_MICA: '1', ENSEMBLE_SCRIPT: file, ENSEMBLE_SCRIPT_EXIT: '1' }
delete env.ELECTRON_RUN_AS_NODE
const r = spawnSync(electron, ['.', '--mute-audio'], { env, windowsHide: true, timeout: 75000, encoding: 'utf8' })
console.log(dir, r.stdout)
if (r.error || r.status !== 0 || /script error|blank frame|unhandled/i.test(r.stdout + r.stderr) ||
    !r.stdout?.includes('expired and missing cards cleared') || !r.stdout.includes('History stays folded after resizing') ||
    steps.some(s => s.shot && !existsSync(resolve(dir, s.shot)))) {
  console.error(r.error || r.stderr?.slice(-1200))
  process.exitCode = 1
}
