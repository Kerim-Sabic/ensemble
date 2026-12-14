// Additional Windows setup captures. gemini-flow65.mjs covers a complete
// account session. Only this script injects helper availability, download
// progress and a failed transfer. All fixture state stays in the demo window.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'GeminiSetup' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)

async function prepare() {
  window.state = () => window.__ensemble.getState()
  if (!state().env.demo) throw Error('Demo only')
  window.until = async (test, message) => {
    for (let i = 0; i < 125; i++) {
      const r = test()
      if (r) return r
      await new Promise(r => setTimeout(r, 100))
    }
    throw Error(message)
  }
  window.click = async (re, scope = document) => {
    const b = await until(() => [...scope.querySelectorAll('button')].find(el => !el.disabled && re.test(el.textContent.trim())), 'Missing ' + re)
    b.click()
  }
  window.account = () => state().accounts.find(a => a.provider === 'gemini')
  window.card = () => document.querySelector('.onb [aria-label=Gemini]') || document.querySelector('[data-gemini]') || document.querySelector('[role=dialog]')
  window.inspect = async re => {
    const el = await until(() => card() && re.test(card().innerText) && card(), 'Expected ' + re)
    el.scrollIntoView({block:'center'})
    if (el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth + 1)
      throw Error('Setup overflows at ' + innerWidth)
    return 'Checked ' + re
  }
  window.changeHelper = async (available, download) => {
    window.__demoSetup = { gemini:available, geminiCanDownload:download }
    await click(/^Continue/)
    await click(/^Accounts$/)
    return inspect(download ? /Set up Gemini/ : /Open the install steps/)
  }
  window.cancel = async () => {
    await click(/Set up Gemini|Sign in with Google/,card())
    await until(() => account() && state().logins[account().id]?.state === 'waiting', 'No sign-in')
    await click(/^Cancel$/,card())
    return inspect(/Sign-in cancelled/)
  }
  window.progress = async (data, re) => {
    const accountId = account().id
    window.__ensemble.setState({logins:{...state().logins,[accountId]:{accountId,...data}}})
    return inspect(re)
  }
  return inspect(/Sign in with Google/)
}

async function add() {
  await click(/^Back$/,card())
  await click(/^Continue/)
  await click(/^Start with an empty chat$/)
  await until(() => !document.querySelector('.onb'), 'Still on first run')
  state().setModal({kind:'add-account'})
  return inspect(/Sign in with Google/)
}

const steps = []
function capture(js, label) {
  steps.push({js,wait:450})
  for (const [w,h] of [[960,720],[1440,900]]) for (const theme of ['light','dark']) {
    steps.push({size:[w,h],theme,wait:400})
    steps.push({js:'return await inspect(/./)',wait:250,shot:label+'-'+w+'-'+theme+'.png'})
  }
}
steps.push({size:[960,720],theme:'light',wait:2500})
capture('return await (' + prepare + ')()', 'first')
capture('return await changeHelper(false,false)', 'manual')
capture('return await changeHelper(false,true)', 'download')
capture('return await cancel()', 'cancelled')
capture("return await progress({state:'starting',pct:42},/42%/)",'downloading')
capture("return await progress({state:'failed',message:'The download stopped. Check the connection and try again.'},/Sign-in did not finish/)",'failed')
capture('return await (' + add + ')()', 'add')
capture('return await cancel()', 'retry')
capture("return await progress({state:'starting',pct:68},/68%/)",'progress')
const script = resolve(dir,'setup.json')
writeFileSync(script,JSON.stringify(steps))
const out = execFileSync('powershell.exe', ['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','240'],{ encoding:'utf8' })
console.log(out)
if (/\[script error|\[unhandled|BUILD FAILED|TIMED OUT/i.test(out) || steps.some(s=>s.shot && !out.includes('[shot] '+s.shot))) process.exitCode=1
