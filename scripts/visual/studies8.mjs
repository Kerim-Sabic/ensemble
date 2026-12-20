// A real /learn through a demo Hub. All files live under the generated demo root.
// Nothing calls a provider, looks up a source or opens a link.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const name = 'Studies8-' + Date.now()
const dir = path.resolve('.shots', name)
const file = path.join(dir, 'steps.json')
fs.mkdirSync(dir, { recursive: true })
console.log(dir)
const steps = [
  { size:[1480,940],theme:'light',wait:1400 },
  { js: `
    window.sl = ms => new Promise(r => setTimeout(r, ms))
    window.st = () => window.__ensemble.getState()
    window.c = () => window.__cortex.getState()
    window.find = s => document.querySelector(s)
    window.until = async (fn, msg) => {
      for(let i=0; i<130; i++) { if (fn()) return; await sl(100) }
      throw Error(msg+' · '+(find('[data-cortex-studies]')?.innerText || 'no study view').slice(0,300))
    }
    if (!st().env.demo) throw Error('Demo only')
    for (let i = 0; i < 8; i++) {
      const first = [...document.querySelectorAll('button')].find(el => /^(Continue|Start with an empty chat|Skip)/.test(el.textContent.trim()))
      if (!first) break
      first.click(); await sl(700)
    }
    const library = await ensemble.cortexLibrary()
    if (!library?.path?.includes('ensemble-demo-Studies8-')) throw Error('Missing isolated demo library')
    window.demoVault = library.path
    const created = await ensemble.cortexSave('Projects/Payment testing.md','# Payment testing\\n\\n[Guide](https://example.com/guide)\\n',null)
    if (!created.ok) throw Error('No fixture note')
    window.ch = await ensemble.createChat({title:'Checkout tests',cwd:'scripts/visual/northwind57'})
    await st().openChat(ch.id)
    window.learn = async (text, key, count = 0) => {
      const to = ch.leadId || st().settings.leadId || st().accounts.find(a=>a.provider==='claude').id
      await ensemble.send({chatId:ch.id, to, text})
      await until(()=>st().skills.some(s => s.name===key && s.status==='active' && s.versions>=count),'No checked study '+key+' · '+st().skills.map(s=>s.name).join(','))
      await sl(900)
    }
    st().setView('memory')
    c().study(null)
    await until(()=>find('[data-cortex-studies]'),'Map did not mount')
    await learn('/learn how to test checkout flows','test-checkout-flows')
    await until(()=>find('.study-content h2')?.innerText==='Test checkout flows' && find('[data-neuron=n0]'),'Live skills and note link')
    const data = await ensemble.cortexStudy('test-checkout-flows')
    if (!data.neighbors.some(n=>n.ref==='Projects/Payment testing.md' && n.urls.includes('https://example.com/guide'))) throw Error('URL link missing')
    return 'Study passed and appeared live'
  `,wait:600,shot:'study-live-light.png' },
  { js:`
    await learn('/learn how to inspect payment forms','inspect-payment-forms')
    c().study('test-checkout-flows')
    await until(()=>find('.study-content h2')?.innerText==='Test checkout flows' && find('[data-neuron=n1]') && find('[data-neuron=s1]'),'Missing related study')
    window.click = s => { const el=find(s); if(!el) throw Error('Missing '+s); el.click() }
    click('[data-neuron=s1]')
    await until(()=>find('[data-evidence=s1]')?.innerText.includes('Payment testing'),'No link to payment test')
    window.bounds = () => {
      const host = find('[data-cortex-studies]')
      const p = find('.study-page')
      if(!p || host.scrollWidth>host.clientWidth+1 || p.scrollWidth>p.clientWidth+1) throw Error('Horizontal overflow')
      const canvas = find('.study-canvas').getBoundingClientRect()
      const boxes = [...document.querySelectorAll('.study-dot-title')].map(el=>el.getBoundingClientRect())
      for(const [i,a] of boxes.entries()) {
        if(a.left<canvas.left-1 || a.right>canvas.right+1) throw Error('Node clipped '+i)
        for(const b of boxes.slice(i+1)) if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1 && Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1) throw Error('Overlapping labels '+i)
      }
      return Math.round(canvas.width)
    }
    return 'Source and two kinds of connections '+bounds()
  `,theme:'dark',wait:500,shot:'source-dark.png' },
  { js:`
    click('[data-study-replay]')
    await sl(100)
    if(document.querySelectorAll('[data-neuron]').length!==1) throw Error('Timeline did not restart')
    click('[aria-label="Where the method cites them"]')
    await sl(160)
    if(find('[data-neuron=n0]') || !find('[data-neuron=s1]')) throw Error('Wrong intermediate nodes')
    click('[aria-label="Connections across your library"]')
    await until(()=>find('[data-neuron=n0]'),'Missing final nodes')
    click('[data-neuron=n0]')
    await sl(220)
    return 'Replay and link evidence '+bounds()
  `,size:[960,690],theme:'dark',wait:500,shot:'narrow-dark.png' },
  { js:`
    await learn('/learn how to test checkout flows','test-checkout-flows',1)
    await until(()=>find('[data-study-diff]'),'No comparison')
    window.pick = find('[aria-label="Saved versions"]')
    pick.value = '1'
    pick.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>find('[data-study-state]')?.innerText==='Earlier version','Wrong version')
    if (find('[data-study-preview]')) throw Error('Earlier version could be saved as current')
    return 'Earlier version inspected '+bounds()
  `,size:[700,720],theme:'light',wait:350,shot:'history-light.png' },
  { js:`
    pick.value='2'
    pick.dispatchEvent(new Event('change',{bubbles:true}))
    await until(()=>find('[data-study-preview]'),'Current version')
    click('[data-study-preview]')
    await sl(250)
    const p = find('[data-study-copy]')
    if(!p.innerText.includes('[[Projects/Payment testing]]')) throw Error('Preview missing link')
    const data=await ensemble.cortexStudy('test-checkout-flows')
    if(await ensemble.cortexRead(data.preview.path)) throw Error('Preview wrote to disk')
    return 'Linked preview writes nothing'
  `,size:[1340,860],theme:'light',wait:300,shot:'preview-light.png' },
  {js:`
    click('[data-study-add]')
    await until(()=>c().tab==='notes','Note not opened')
    const data=await ensemble.cortexStudy('test-checkout-flows')
    const note=await ensemble.cortexRead(data.preview.path)
    const other=await ensemble.cortexRead('Projects/Payment testing.md')
    const graph=await ensemble.cortexGraph({focus:data.preview.path})
    if (!note.links.some(n=>n.path===other.path) || !other.backlinks.some(n=>n.path===note.path) || !graph.edges.some(e=>e.source===note.path && e.target===other.path && !e.suggested)) throw Error('Missing real graph edge')
    return 'Note, backlink and graph confirmed'
  `,wait:650,shot:'created-note-light.png' },
  {js:`
    await ensemble.updateSettings({vaultPath:null})
    await sl(700)
    c().bump()
    c().study('test-checkout-flows')
    await until(()=>find('[data-cortex-network]')&&!find('[data-study-preview]'),'No folder mode')
    return 'No library needed '+bounds()
  `,size:[1200,800],theme:'dark',shot:'no-library-dark.png',wait:550}
]
fs.writeFileSync(file, JSON.stringify(steps))
const output = execFileSync('powershell.exe', ['-NoProfile','-File','scripts/shoot-own.ps1',
  '-Name',name,'-Script',file,'-Speed','5','-TimeoutSec','160'], {encoding:'utf8',windowsHide:true})
console.log(output)
assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled/i)
for (const marker of ['Study passed and appeared live','Source and two kinds','Replay and link','Earlier version inspected','Linked preview writes nothing','Note, backlink and graph confirmed','No library needed']) assert.ok(output.includes(marker),marker)
for (const {shot} of steps) if (shot) assert.ok(fs.statSync(path.join(dir,shot)).size>4096)
console.log('Learning map passed.')
