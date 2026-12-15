// Activity and tab ownership are different. A document may outlive its agent,
// and an agent may be working in a tab that the person opened themselves.
const $ = (id) => document.getElementById(id)
const validId = (id) => Number.isInteger(id) && id >= 0
let state = ''
let owned = new Map()
let refreshId = 0
let working = new Map()

function expand(open) {
  $('toggle-tabs').setAttribute('aria-expanded', String(open))
  $('owned-list').hidden = !open
}

// Keep the same button as the text changes so keyboard focus and a click in
// progress cannot move to a different tab.
function rows(list, items, update) {
  const old = new Map([...list.children].map(li => [Number(li.dataset.tabId),li]))
  for (const [id,item] of items) {
    let li = old.get(id)
    if (!li) {
      li = document.createElement('li')
      li.dataset.tabId = String(id)
      const button = document.createElement('button')
      button.type = 'button'
      button.addEventListener('click', () => visit(id, list === $('activity')))
      li.append(button)
      list.append(li)
    }
    update(li,item)
    old.delete(id)
  }
  for (const li of old.values()) li.remove()
}

function part(parent, name, value) {
  let span = parent.querySelector('.' + name)
  if (!span) {
    span = document.createElement('span')
    span.className = name
    parent.append(span)
  }
  if (span.textContent !== value) span.textContent = value
}

function activityRow(li,a) {
  const agent = a.agent || 'An agent'
  const title = a.title || ''
  li.dataset.agent = agent
  li.dataset.color = a.color || ''
  li.style.setProperty('--agent',a.color || '#7c5cff')
  const button = li.firstChild
  part(button,'agent',agent)
  part(button,'doing',a.doing || 'Working')
  part(button,'tab',title)
  part(button,'visit','View tab')
  button.title = [agent,a.doing,title].filter(Boolean).join(' · ')
  button.setAttribute('aria-label', 'View tab for ' + button.title)
}

function ownedRow(li,tab) {
  const button = li.firstChild
  const title = tab.title || 'Untitled tab'
  button.title = title
  part(button,'label',title)
  part(button,'site',tab.site)
  button.setAttribute('aria-label', 'Switch to ' + title + (tab.site ? ' on ' + tab.site : ''))
}

function setOwned(items) {
  owned = items
  $('agent-tabs').textContent = String(owned.size)
  $('toggle-tabs').disabled = !owned.size
  if (!owned.size) expand(false)
  rows($('owned-list'), owned, ownedRow)
}

function connected() {
  return state === 'connected' || state === 'stopped'
}

// The service worker records the ID at creation, before the first interaction.
// Read only those tabs. A tab may close during either asynchronous call.
async function refreshTabs() {
  if (!connected()) return
  const seq = ++refreshId
  try {
    const keys = await chrome.storage.session.get(null)
    const ids = Object.keys(keys).filter(k => /^owned:\d+$/.test(k) && keys[k] === true)
    const items = await Promise.all(ids.map(async k => {
      const id = Number(k.slice(6))
      const tab = await chrome.tabs.get(id).catch(() => null)
      if (!tab) return null
      let site = ''
      try { site = new URL(tab.url).hostname } catch { /* Page is still loading. */ }
      return [id,{ title: tab.title, site }]
    }))
    if (seq === refreshId) setOwned(new Map(items.filter(Boolean)))
  } catch {
    if (seq !== refreshId) return
    setOwned(new Map())
    $('agent-tabs').textContent = 'Unavailable'
  }
}

// Only an explicit click or keypress in the browser popup brings a window
// forward. No bridge command, page navigation, new approval or Resume.
async function visit(id, live) {
  $('tab-feedback').textContent = ''
  try {
    if (!connected() || !validId(id)) return
    if (live) {
      const agent = working.get(id)?.agent
      const latest = await chrome.runtime.sendMessage({t:'state'})
      if (!agent || latest?.view?.state !== 'connected' || state !== 'connected' ||
          !latest.view.activity.some(a=>a.tabId===id && a.agent===agent)) throw Error()
    } else {
      const key = 'owned:' + id
      if (!(await chrome.storage.session.get(key))[key] || !owned.has(id)) throw Error()
    }
    if (!connected()) return
    const tab = await chrome.tabs.update(id,{active:true})
    await chrome.windows.update(tab.windowId,{focused:true})
  } catch {
    $('tab-feedback').textContent = 'This tab is no longer available.'
    void refreshTabs()
  }
}

function show(view) {
  if (!view) return
  const before = state
  state = view.state || 'unpaired'
  document.body.dataset.state = state
  $('message').textContent = view.message || ''
  $('browser').textContent = view.browser ? 'Connected to Ensemble · ' + view.browser : 'Connected to Ensemble'
  const agents = state==='connected' && Array.isArray(view.activity) ? view.activity : []
  working = new Map(agents.filter(a=>validId(a.tabId)).map(a=>[a.tabId,a]))
  document.body.dataset.working = working.size ? 'yes' : 'no'
  rows($('activity'),working,activityRow)
  if (state !== before) {
    $('tab-feedback').textContent = ''
    if (connected()) void refreshTabs()
    else {
      refreshId++
      setOwned(new Map())
    }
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
  $('toggle-tabs').addEventListener('click', () => {
    expand($('owned-list').hidden)
    $('tab-feedback').textContent = ''
  })
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area === 'session' && Object.keys(changes).some(key => key.startsWith('owned:'))) void refreshTabs()
  })
  chrome.tabs.onRemoved.addListener(id => { if (owned.has(id)) void refreshTabs() })
  chrome.tabs.onUpdated.addListener((id,change) => {
    if (!('title' in change || 'url' in change)) return
    if (owned.has(id)) void refreshTabs()
    const who = working.get(id)
    if (who && change.title) {
      who.title = change.title
      rows($('activity'),working,activityRow)
    }
  })
  ask({ t: 'state' })
})
