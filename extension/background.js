// Ensemble's browser extension: a small, locked-down relay between the Ensemble app on this computer and the
// tabs its agents use. The app sends requests over a local WebSocket (127.0.0.1 only); this worker answers them
// with the browser's own extension APIs (tabs, tab groups, debugger). It obeys only a program that proves it holds
// the secret made when the person paired it, runs only the DevTools commands in allow.js, keeps agents' tabs in
// their own window and "Ensemble" tab group, and stops everything the moment the person presses Stop.
import { CDP_ALLOWED, CDP_EVENTS, cleanCode } from './allow.js'
import { MARK_JS } from './mark.js'

const PORTS = [47118, 47119, 47120, 47121]
const PROTOCOL = 1
const GROUP = 'Ensemble'
const enc = new TextEncoder()

/** What the popup shows. */
const view = { state: 'unpaired', message: '', browser: '', agentTabs: 0, activity: [] }
let secret = null
let stopped = false
let agentWindowId = null
let pendingCode = null
let ws = null
let connected = false
let generation = 0
let tryAt = 0
let pinger = null
let ready = null

const attached = new Set()
/** Who is working in which tab, and what they are doing now: shown on the tab and in the popup. */
const activity = new Map()

// ───────────── state the popup sees ─────────────

function setView(patch) {
  Object.assign(view, patch)
  view.agentTabs = attached.size
  view.activity = [...activity].map(([tabId, a]) => ({ tabId, ...a }))
  chrome.runtime.sendMessage({ t: 'state-changed', view }).catch(() => {})
  const text = stopped ? 'OFF' : connected && attached.size ? 'ON' : ''
  chrome.action.setBadgeText({ text }).catch(() => {})
  chrome.action.setBadgeBackgroundColor({ color: stopped ? '#8a8f98' : '#7c5cff' }).catch(() => {})
}

function refreshView(message) {
  const state = stopped ? 'stopped' : connected ? 'connected' : secret || pendingCode ? 'connecting' : 'unpaired'
  setView({ state, message: message ?? view.message })
}

async function load() {
  const s = await chrome.storage.local.get(['secret', 'stopped', 'agentWindowId'])
  secret = typeof s.secret === 'string' ? s.secret : null
  stopped = !!s.stopped
  agentWindowId = typeof s.agentWindowId === 'number' ? s.agentWindowId : null
  // Never adopt a target owned by DevTools or another extension.
  const kept = await chrome.storage.session.get('activity')
  for (const [tabId, a] of Array.isArray(kept.activity) ? kept.activity : []) activity.set(tabId, a)
  refreshView(secret ? 'Looking for Ensemble on this computer…' : '')
}

// ───────────── proving who is who ─────────────

async function hmac(key, label, a, b) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(`${label}|${a}|${b}`))
  return [...new Uint8Array(sig)].map((x) => x.toString(16).padStart(2, '0')).join('')
}

function randomNonce() {
  const b = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function browserName() {
  const brands = (navigator.userAgentData && navigator.userAgentData.brands) || []
  const pick = (re) => brands.find((b) => re.test(b.brand))
  const b = pick(/brave/i) || pick(/edge/i) || pick(/opera/i) || pick(/vivaldi/i) || pick(/google chrome/i) || pick(/chromium/i)
  if (b) return `${b.brand.replace(/^Google /, '')} ${b.version}`
  const m = /Chrome\/(\d+)/.exec(navigator.userAgent)
  return m ? `Chromium ${m[1]}` : 'Chromium'
}

// ───────────── the connection ─────────────

function send(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
}

function drop(message) {
  generation++
  connected = false
  if (pinger) clearInterval(pinger)
  pinger = null
  const old = ws
  ws = null
  if (old && old.readyState <= WebSocket.OPEN) old.close()
  refreshView(message)
}

/** Tries each port in turn until a program there proves it is the Ensemble this browser paired with. */
async function connect() {
  if (ws || stopped || (!secret && !pendingCode)) return
  if (Date.now() < tryAt) return
  tryAt = Date.now() + 2000
  const run = ++generation
  for (const port of PORTS) {
    if (connected || stopped || run !== generation) return
    const ok = await attempt(port)
    if (ok) return
  }
  if (run !== generation) return
  // A pasted code lives for one sweep of the loopback ports, never for alarm retries.
  pendingCode = null
  if (secret) setView({ state: 'error', message: 'Open Ensemble to reconnect. If you disconnected this profile in Settings, paste a new pairing code.' })
  else refreshView('Check that Ensemble is open, then paste a fresh code.')
}

function attempt(port) {
  return new Promise((resolve) => {
    let settled = false
    let authenticated = false
    let serverNonce = '', extNonce = ''
    const done = (ok) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(ok)
    }
    let sock
    try {
      sock = new WebSocket(`ws://127.0.0.1:${port}/ensemble`)
    } catch {
      return resolve(false)
    }
    ws = sock
    const timer = setTimeout(() => {
      if (ws === sock) ws = null
      try {
        sock.close()
      } catch {
        /* already gone */
      }
      done(false)
    }, 4000)
    sock.onerror = () => {
      if (ws === sock) ws = null
      done(false)
    }
    sock.onclose = () => {
      if (ws === sock) {
        ws = null
        if (connected) {
          connected = false
          if (pinger) clearInterval(pinger)
          pinger = null
          refreshView('Ensemble closed the connection. It reconnects by itself.')
          setTimeout(() => connect(), 1500)
        }
      }
      done(false)
    }
    sock.onmessage = async (ev) => {
      if (ws !== sock || (settled && !authenticated)) return
      let msg
      try {
        msg = JSON.parse(ev.data)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.t === 'hello') {
        if (serverNonce || typeof msg.nonce !== 'string' || !msg.nonce.startsWith(port + ':')) {
          sock.close()
          return done(false)
        }
        if (msg.v !== PROTOCOL || typeof msg.nonce !== 'string') {
          setView({ message: 'This Ensemble is a different version. Update Ensemble or this extension.' })
          sock.close()
          return done(false)
        }
        serverNonce = msg.nonce
        extNonce = randomNonce()
        const key = secret || pendingCode
        const mode = secret ? 'auth' : 'pair'
        const proof = await hmac(key, 'ext', serverNonce, extNonce)
        if (ws !== sock || settled) return
        sock.send(JSON.stringify({ t: mode, v: PROTOCOL, nonce: extNonce, proof, ext: chrome.runtime.getManifest().version, browser: browserName() }))
        return
      }
      if (msg.t === 'ok' || msg.t === 'paired') {
        if (!extNonce || settled) return
        const key = msg.t === 'ok' ? secret : pendingCode
        const want = key ? await hmac(key, 'srv', extNonce, serverNonce) : ''
        if (ws !== sock || settled) return
        if (!key || msg.proof !== want) {
          // Whatever answered on this port does not know the secret: it is not this browser's Ensemble.
          sock.close()
          return done(false)
        }
        if (msg.t === 'paired') {
          if (typeof msg.secret !== 'string' || msg.secret.length < 32) {
            sock.close()
            return done(false)
          }
          secret = msg.secret
          pendingCode = null
          await chrome.storage.local.set({ secret })
        }
        if (ws !== sock || settled) return
        authenticated = true
        connected = true
        pinger = setInterval(() => send({ t: 'ping' }), 20000)
        refreshView('')
        sendTabs()
        return done(true)
      }
      if (msg.t === 'denied') {
        if (!authenticated) {
          sock.close()
          return done(false)
        }
        if (msg.why === 'unknown') {
          // Ensemble no longer knows this browser (it was disconnected there): pair again.
          secret = null
          await chrome.storage.local.remove('secret')
          refreshView('Ensemble forgot this browser. Get a new code in Ensemble and type it here.')
        } else if (msg.why === 'code') {
          pendingCode = null
          refreshView('That code did not match. Get a fresh code in Ensemble and try again.')
        } else refreshView(String(msg.message || 'Ensemble said no.'))
        sock.close()
        return done(true)
      }
      if (!authenticated || !connected) return
      if (msg.t === 'req') return answer(msg, sock)
    }
  })
}

// ───────────── requests ─────────────

async function answer(msg, sock) {
  const reply = (ok, r, e) => ws === sock && connected && send({ t: 'res', id: msg.id, ok, r, e })
  try {
    const fn = handlers[msg.m]
    if (!fn) throw new Error(`This extension does not do "${msg.m}".`)
    if (stopped && msg.m !== 'info') throw new Error('The person pressed Stop in the Ensemble extension. Nothing more can be done in their browser until they press Resume.')
    reply(true, await fn(msg.p || {}))
  } catch (e) {
    reply(false, undefined, friendly(e))
  }
}

function friendly(e) {
  const text = String((e && e.message) || e || 'Something went wrong.')
  if (/Cannot access a chrome|chrome-extension:|Cannot attach to this target|brave:\/\//i.test(text)) return "The browser's own pages (brave://, settings, the extension store) cannot be used by agents."
  if (/No tab with id/i.test(text)) return 'That tab is closed.'
  if (/Another debugger is already attached/i.test(text)) return 'Another tool is already controlling that tab (DevTools may be open on it). Close it there and try again.'
  return text
}

// A group name is cosmetic. Only tabs this extension created in this session
// are eligible for activation or closing. Separate keys avoid lost concurrent writes.
async function oursSet() {
  const state = await chrome.storage.session.get(null)
  return new Set(Object.keys(state).filter(k => /^owned:\d+$/.test(k)).map(k => Number(k.slice(6))))
}

function remember(tabId) {
  return chrome.storage.session.set({ ['owned:' + tabId]: true })
}

function info(t, ours) {
  return { id: t.id, windowId: t.windowId, url: t.url || t.pendingUrl || '', title: t.title || '', active: !!t.active, ours: ours.has(t.id) }
}

/** Waits until a tab has finished loading, or for `ms`, whichever comes first. */
function loaded(tabId, ms) {
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      chrome.tabs.onUpdated.removeListener(watch)
      clearTimeout(timer)
      resolve()
    }
    const watch = (id, change) => {
      if (id === tabId && change.status === 'complete') finish()
    }
    const timer = setTimeout(finish, ms)
    chrome.tabs.onUpdated.addListener(watch)
    chrome.tabs.get(tabId).then((t) => t.status === 'complete' && t.url && t.url !== 'about:blank' && finish(), finish)
  })
}

async function agentWindow() {
  if (agentWindowId !== null) {
    try {
      const w = await chrome.windows.get(agentWindowId)
      if (w && w.type === 'normal') return w.id
    } catch {
      /* closed */
    }
  }
  return null
}

const handlers = {
  async info() {
    return { browser: browserName(), ext: chrome.runtime.getManifest().version, stopped }
  },
  async 'tabs.list'() {
    const ours = await oursSet()
    return (await chrome.tabs.query({})).filter((t) => t.id !== undefined).map((t) => info(t, ours))
  },
  async 'tabs.create'({ url }) {
    const target = typeof url === 'string' && url ? url : 'about:blank'
    let windowId = await agentWindow()
    let tab
    if (windowId === null) {
      // Agents get a window of their own, so the person's own tabs are left as they are.
      const w = await chrome.windows.create({ url: target, focused: false, type: 'normal' })
      windowId = w.id
      agentWindowId = windowId
      await chrome.storage.local.set({ agentWindowId })
      tab = w.tabs && w.tabs[0]
    } else {
      tab = await chrome.tabs.create({ windowId, url: target, active: true })
    }
    await remember(tab.id)
    const existing = (await chrome.tabGroups.query({ title: GROUP, windowId }))[0]
    const groupId = await chrome.tabs.group(existing ? { tabIds: [tab.id], groupId: existing.id } : { tabIds: [tab.id], createProperties: { windowId } })
    if (!existing) await chrome.tabGroups.update(groupId, { title: GROUP, color: 'purple' })
    // Answered once the page has loaded (or after 15 seconds), so the agent can read it straight away.
    if (target !== 'about:blank') await loaded(tab.id, 15000)
    const fresh = await chrome.tabs.get(tab.id)
    return info(fresh, await oursSet())
  },
  async 'tabs.activate'({ tabId }) {
    const ours = await oursSet()
    const t = ours.has(tabId) ? await chrome.tabs.update(tabId, { active: true }) : await chrome.tabs.get(tabId)
    return info(t, ours)
  },
  async 'tabs.close'({ tabId }) {
    const ours = await oursSet()
    if (!ours.has(tabId)) throw new Error('Agents can close only the tabs they opened.')
    await chrome.tabs.remove(tabId)
    return true
  },
  async 'cdp.attach'({ tabId }) {
    await attach(tabId)
    return true
  },
  async 'cdp.detach'({ tabId }) {
    if (attached.has(tabId)) await chrome.debugger.detach({ tabId }).catch(() => {})
    attached.delete(tabId)
    refreshView()
    return true
  },
  async 'cdp.send'({ tabId, method, params }) {
    if (!CDP_ALLOWED.includes(method)) throw new Error(`"${method}" is not allowed through the Ensemble extension.`)
    if (method === 'Page.navigate' && !/^https?:\/\//i.test(params?.url)) throw new Error('Only web addresses can be opened.')
    await attach(tabId)
    // The agent sees the page, not Ensemble's own mark on it.
    if (method === 'Page.captureScreenshot' && activity.has(tabId)) {
      await mark(tabId, 'hide')
      try {
        return await chrome.debugger.sendCommand({ tabId }, method, params || {})
      } finally {
        await mark(tabId, 'show')
      }
    }
    return chrome.debugger.sendCommand({ tabId }, method, params || {})
  },
  async 'ui.activity'({ tabId, who }) {
    if (typeof tabId !== 'number') return false
    if (who && typeof who === 'object') {
      const tab = await chrome.tabs.get(tabId).catch(() => null)
      if (!tab) return false
      activity.set(tabId, {
        agent: String(who.agent || '').slice(0, 40),
        doing: String(who.doing || '').slice(0, 120),
        color: /^#[0-9a-f]{3,8}$/i.test(who.color || '') ? who.color : '',
        title: tab.title || tab.url || '',
      })
      if (attached.has(tabId)) await mark(tabId, activity.get(tabId))
    } else {
      activity.delete(tabId)
      if (attached.has(tabId)) await mark(tabId, null)
    }
    await chrome.storage.session.set({ activity: [...activity] })
    refreshView()
    return true
  },
  async reload() {
    setTimeout(() => chrome.runtime.reload(), 150)
    return true
  },
}

async function attach(tabId) {
  if (attached.has(tabId)) return
  await chrome.debugger.attach({ tabId }, '1.3')
  attached.add(tabId)
  // Keep the renderer responsive to input without focusing the person's desktop window.
  if ((await oursSet()).has(tabId)) {
    await chrome.debugger.sendCommand({ tabId }, 'Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  }
  await chrome.debugger.sendCommand({ tabId }, 'Page.enable', {}).catch(() => {})
  // Stop on the tab's own pill reaches the extension through this binding.
  await chrome.debugger.sendCommand({ tabId }, 'Runtime.enable', {}).catch(() => {})
  await chrome.debugger.sendCommand({ tabId }, 'Runtime.addBinding', { name: '__ensembleStop' }).catch(() => {})
  if (activity.has(tabId)) await mark(tabId, activity.get(tabId))
  refreshView()
}

/** Shows, updates, hides or removes the mark on a tab (extension/mark.js). Never fails the work it goes with. */
async function mark(tabId, state) {
  if (!attached.has(tabId)) return
  const arg = state === 'hide' || state === 'show' ? JSON.stringify(state) : state ? JSON.stringify({ agent: state.agent, doing: state.doing, color: state.color }) : 'null'
  await chrome.debugger
    .sendCommand({ tabId }, 'Runtime.evaluate', { expression: `${MARK_JS};window.__ensembleMark && window.__ensembleMark(${arg})`, returnByValue: true })
    .catch(() => {})
}

/** Stops everything: from the popup, or from the Stop on a tab's pill. */
async function stopAll() {
  stopped = true
  await chrome.storage.local.set({ stopped: true })
  for (const tabId of [...attached]) {
    await mark(tabId, null)
    await chrome.debugger.detach({ tabId }).catch(() => {})
  }
  attached.clear()
  activity.clear()
  await chrome.storage.session.set({ activity: [] })
  send({ t: 'ev', e: 'stopped', stopped: true })
  refreshView('Agents cannot use this browser until you press Resume.')
}

// ───────────── events ─────────────

chrome.debugger.onEvent.addListener((source, method, params) => {
  if (source.tabId === undefined) return
  if (method === 'Runtime.bindingCalled' && params && params.name === '__ensembleStop') return void stopAll()
  // A new page in a tab an agent is working in gets its mark again.
  if (method === 'Page.domContentEventFired' && activity.has(source.tabId)) void mark(source.tabId, activity.get(source.tabId))
  if (!connected || !CDP_EVENTS.includes(method)) return
  send({ t: 'ev', e: 'cdp', tabId: source.tabId, method, params })
})

chrome.debugger.onDetach.addListener((source, reason) => {
  if (source.tabId === undefined) return
  attached.delete(source.tabId)
  // "canceled_by_user": the person pressed Cancel on the browser's "is debugging this browser" bar.
  send({ t: 'ev', e: 'detached', tabId: source.tabId, reason })
  refreshView()
})

let tabsTimer = null
function sendTabs() {
  if (!connected || tabsTimer) return
  tabsTimer = setTimeout(async () => {
    tabsTimer = null
    if (!connected) return
    try {
      send({ t: 'ev', e: 'tabs', tabs: await handlers['tabs.list']() })
    } catch {
      /* the next change sends them again */
    }
  }, 250)
}
chrome.tabs.onCreated.addListener(sendTabs)
chrome.tabs.onRemoved.addListener((tabId) => {
  void chrome.storage.session.remove('owned:' + tabId)
  attached.delete(tabId)
  if (activity.delete(tabId)) chrome.storage.session.set({ activity: [...activity] }).catch(() => {})
  refreshView()
  sendTabs()
})
chrome.tabs.onUpdated.addListener((_id, change) => {
  if (change.url || change.title || change.status) sendTabs()
})
chrome.tabs.onActivated.addListener(sendTabs)
chrome.windows.onRemoved.addListener((windowId) => {
  if (windowId === agentWindowId) {
    agentWindowId = null
    chrome.storage.local.remove('agentWindowId')
  }
})

// ───────────── the popup ─────────────

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return
  ;(async () => {
    await ready
    if (msg.t === 'pair') {
      const code = cleanCode(msg.code)
      if (!/^[A-Z0-9]{28}$/.test(code)) return respond({ ok: false, view: { ...view, message: 'The code has 28 letters and digits. Copy it from Ensemble.' } })
      pendingCode = code
      secret = null
      await chrome.storage.local.remove('secret')
      drop('Connecting to Ensemble…')
      tryAt = 0
      await connect()
    } else if (msg.t === 'stop') {
      await stopAll()
    } else if (msg.t === 'resume') {
      stopped = false
      await chrome.storage.local.set({ stopped: false })
      send({ t: 'ev', e: 'stopped', stopped: false })
      refreshView('')
      tryAt = 0
      await connect()
    } else if (msg.t === 'unpair') {
      secret = null
      pendingCode = null
      await chrome.storage.local.remove('secret')
      for (const tabId of [...attached]) await chrome.debugger.detach({ tabId }).catch(() => {})
      attached.clear()
      drop('Disconnected. Get a new code in Ensemble to connect again.')
    } else if (msg.t === 'state') {
      tryAt = 0
      void connect()
    }
    if (connected) view.browser = browserName()
    respond({ ok: true, view })
  })()
  return true
})

// ───────────── staying in touch ─────────────

chrome.alarms.create('reconnect', { periodInMinutes: 0.5 })
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === 'reconnect') ready.then(() => connect())
})
chrome.runtime.onStartup.addListener(() => ready.then(() => connect()))
chrome.runtime.onInstalled.addListener(() => ready.then(() => connect()))

ready = load().then(() => connect())
