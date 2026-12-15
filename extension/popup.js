// The extension's popup: pair with Ensemble, see whether agents are using this browser, stop them.
// The look is popup.html and popup.css; this file only fills in the elements below and sets body[data-state]
// to one of: unpaired, connecting, connected, stopped, error.
const $ = (id) => document.getElementById(id)

function show(view) {
  if (!view) return
  document.body.dataset.state = view.state || 'unpaired'
  const message = $('message')
  if (message) message.textContent = view.message || ''
  const browser = $('browser')
  if (browser) browser.textContent = view.browser ? `Connected to Ensemble · ${view.browser}` : 'Connected to Ensemble'
  const tabs = $('agent-tabs')
  if (tabs) tabs.textContent = String(view.agentTabs || 0)
  // Who is working in this browser right now, and on what: one row per agent's tab.
  const working = Array.isArray(view.activity) ? view.activity : []
  document.body.dataset.working = working.length ? 'yes' : 'no'
  const list = $('activity')
  if (list) {
    list.replaceChildren(
      ...working.map((a) => {
        const li = document.createElement('li')
        li.dataset.agent = a.agent || ''
        li.dataset.color = a.color || ''
        li.style.setProperty('--agent', a.color || '#7c5cff')
        const part = (cls, text) => {
          const s = document.createElement('span')
          s.className = cls
          s.textContent = text || ''
          return s
        }
        li.append(part('agent', a.agent || 'An agent'), part('doing', a.doing || 'Working'), part('tab', a.title || ''))
        return li
      }),
    )
  }
}

async function ask(msg) {
  try {
    const r = await chrome.runtime.sendMessage(msg)
    if (r && r.view) show(r.view)
    return r
  } catch {
    show({ state: 'error', message: 'The extension is restarting. Close this and open it again.' })
    return null
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.t === 'state-changed') show(msg.view)
})

function pair() {
  const input = $('code')
  const code = input ? input.value : ''
  const button = $('pair')
  if (button) button.disabled = true
  show({ state: 'connecting', message: 'Connecting to Ensemble…' })
  ask({ t: 'pair', code }).finally(() => {
    if (button) button.disabled = false
  })
}

document.addEventListener('DOMContentLoaded', () => {
  $('pair')?.addEventListener('click', pair)
  $('code')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') pair()
  })
  $('stop')?.addEventListener('click', () => ask({ t: 'stop' }))
  $('resume')?.addEventListener('click', () => ask({ t: 'resume' }))
  $('unpair')?.addEventListener('click', (e) => {
    e.preventDefault()
    ask({ t: 'unpair' })
  })
  ask({ t: 'state' })
})
