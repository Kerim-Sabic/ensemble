// Isolated demo UI only. No external connections or credentials.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const name = 'Connect70' + Date.now()
const dir = resolve('.shots', name)
mkdirSync(dir, { recursive: true })
console.log(dir)
async function setup() {
  window.pause70 = ms => new Promise(r => setTimeout(r,ms))
  window.act70 = text => {
    const b=[...document.querySelectorAll('button')].find(x => x.textContent.trim() === text)
    if(!b) throw Error('Missing button '+text)
    b.click()
  }
  for(let i=0;i<9;i++) {
    const b=[...document.querySelectorAll('button')].find(x => /^(Continue|Start using Ensemble|Get started|Start with an empty chat)$/i.test(x.textContent.trim()))
    if(!b) break
    b.click()
    await pause70(800)
  }
  window.__ensemble.getState().setModal({kind:'connectors'})
  await pause70(550)
  window.query70 = async value => {
    const field=document.querySelector('input[aria-label^="Search connectors"]')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,value)
    field.dispatchEvent(new Event('input',{bubbles:true}))
    await pause70(200)
  }
  window.fit70 = () => {
    const d=document.querySelector('[role=dialog]')
    const box=d.getBoundingClientRect()
    if(box.bottom>innerHeight+1 || box.top< -1 || box.left<0 || box.right>innerWidth+1 || d.scrollWidth>d.clientWidth+1) throw Error('Overflow '+JSON.stringify(box))
    return 'fits '+innerWidth
  }
  act70('Explore services')
  await pause70(300)
  return fit70()
}
const steps=[{size:[1440,900],theme:'dark',wait:2000},{js:'return await ('+setup+')()',shot:'catalog-dark.png'}]
for(const theme of ['light','dark']){
  steps.push({theme,size:theme==='light'?[960,720]:[1440,900],wait:500},
    {js:'return fit70()',shot:'all-'+theme+'.png'})
  for(const [id,q] of [['vercel','hosting'],['youtube-public','viral'],['youtube','google'],['linear','backlog']]){
    steps.push({js:`await query70('${q}');document.querySelector('[data-service="${id}"]').click();await pause70(400);const first = document.querySelector('[role=dialog] button[title="Main"]'); if (!first || first.getAttribute('aria-pressed') !== 'false') throw Error('Default account selection'); first.click(); await pause70(150); if(first.getAttribute('aria-pressed') !== 'true') throw Error('Cannot choose an account'); return fit70()`,shot:id+'-'+theme+'.png'},
      {js:"act70('All connectors');await pause70(350);await query70('');return fit70()"})
  }
}
steps.push({js:"await query70('https://tools.example.org/mcp');act70('Review MCP connection to tools.example.org');await pause70(300);if(![...document.querySelectorAll('input')].some(el=>el.value==='https://tools.example.org/mcp')) throw Error('URL missing');return fit70()",shot:'custom.png'})
const file = resolve(dir,'checks.json')
writeFileSync(file,JSON.stringify(steps))
const log=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',file,'-TimeoutSec','135','-Fresh'],{encoding:'utf8'})
console.log(log)
if (/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i.test(log) || steps.some(s=>s.shot&&!log.includes('[shot] '+s.shot))) process.exitCode=1
