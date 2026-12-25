// Drive the real review modal against a disposable Git project and a restarted demo Hub.
import { build } from 'rolldown'
import { execFileSync,spawnSync } from 'node:child_process'
import path from 'node:path'
import fs from 'node:fs'
import assert from 'node:assert/strict'

const name='Acceptance8-'+Date.now()
const root=path.resolve('.shots',name)
fs.mkdirSync(root,{recursive:true})
console.log(root)
const env={...process.env,ENSEMBLE_DEMO:'1',ENSEMBLE_PROOF_ROOT:root}
for(const k of Object.keys(env)) if(/^GIT_/i.test(k))delete env[k]
env.GIT_CONFIG_GLOBAL=path.join(root,'fixture-global')
env.GIT_CONFIG_NOSYSTEM='1'
fs.writeFileSync(env.GIT_CONFIG_GLOBAL,'')
const external=JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const file=path.join(root,'prepare.mjs')
await build({input:'scripts/replay/acceptance.ts',platform:'node',external,output:{file,format:'esm'}})

async function open({id,stage}) {
  window.st=()=>window.__ensemble.getState()
  if(!st().env.demo) throw Error('Use an isolated profile')
  window.sl=ms=>new Promise(r=>setTimeout(r,ms))
  window.button=label=>[...document.querySelectorAll('button')].find(el=>el.innerText.trim()===label)
  window.ensure=async(test,msg)=>{
    for(let i=0;i<120;i++){if(test())return; await sl(110)}
    throw Error(msg+' '+document.body.innerText.slice(-550))
  }
  for(let i=0;i<7;i++){
    const b=[...document.querySelectorAll('button')].find(b=>/^(Continue|Start with an empty chat|Skip|Start using Ensemble|Get started)/.test(b.innerText.trim()))
    if(!b)break
    b.click(); await sl(600)
  }
  await st().openChat(id)
  await sl(400)
  st().setModal({kind:'review',chatId:id,taskId:'t1'})
  window.action=stage==='normal'?'Add to your project':stage==='git'?'Record existing merge':'Check Git again'
  await ensure(()=>button(action)&&!document.body.innerText.includes('Reading the changes'),'Check the review action')
  if(stage==='intent') {
    if(button('Ask for changes') || button('Add to your project') || button('Record existing merge'))throw Error('Ambiguous operation allowed')
    await ensure(()=>!button(action).disabled,'Cannot recheck')
    button(action).click()
    await sl(300)
    await ensure(()=>!button(action).disabled && document.body.innerText.includes('Expected tree'),'Missing identities')
  } else {
    await ensure(()=>!button(action).disabled,'Review never became ready')
    if (!document.body.innerText.includes('Target ') || document.body.innerText.includes('Neighbor ')) throw Error('Expected literal file diff only')
    if (stage==='git') {
      if(button('Ask for changes') || !document.body.innerText.includes('Git already has merge'))throw Error('Wrong recovery state')
    } else if (!document.body.innerText.includes('Exact file changes')) throw Error('No comparison result')
  }
  return 'PASS open '+stage
}

async function verify() {
  const rect=button(action).getBoundingClientRect()
  if (rect.right>innerWidth || rect.left<0 || rect.bottom>innerHeight || rect.top<0) throw Error('Action is clipped')
  return 'PASS size'
}

async function apply({id}) {
  button(action).click()
  await ensure(()=>!st().modal && st().tasks[id][0].worktree.state==='merged','Merge was not acknowledged')
  return 'PASS recorded'
}

for(const [i,stage] of ['normal','git','intent'].entries()){
  const dir=path.join(root,'p'+(31+i))
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir,'fixture'),'demo')
  const run=(phase,rc)=>{
    const p=spawnSync(process.execPath,[file,dir,phase,stage,String(31+i)],{encoding:'utf8',env,windowsHide:true})
    assert.equal(p.status,rc,p.stderr)
  }
  run('setup',0)
  if(stage!=='normal')run('apply',stage==='git'?82:81)
  const meta=JSON.parse(fs.readFileSync(path.join(dir,'case.json'),'utf8'))
  const git=(...args)=>execFileSync('git',args,{cwd:path.join(dir,'project'),encoding:'utf8',env,windowsHide:true}).trim()
  const before=git('rev-parse','HEAD')
  const data=path.join(dir,'ensemble-demo-'+name)
  fs.cpSync(path.join(dir,'demo'),data,{recursive:true,errorOnExist:true,force:false})
  const js=fn=>'return ('+fn.toString()+')('+JSON.stringify({id:meta.id,stage})+')'
  const scenes=[{size:[1360,840],wait:1700,theme:'light'},
    {js:js(open),wait:380,shot:stage+'-light.png'},
    {js:js(verify),size:[960,680],wait:400,theme:'dark',shot:stage+'-dark.png'}]
  if(stage!=='intent')scenes.push({js:js(apply),wait:180})
  const script=path.join(root,stage+'.json')
  fs.writeFileSync(script,JSON.stringify(scenes))
  const output=execFileSync('powershell.exe',['-NoProfile','-File','scripts/shoot-own.ps1','-Name',name,'-Script',script,'-TimeoutSec','145',...(i?['-NoBuild']:[])],
    {encoding:'utf8',env:{...env,TEMP:dir,TMP:dir},windowsHide:true})
  console.log(output)
  assert.doesNotMatch(output,/\[script error\]|TIMED OUT|BUILD FAILED|\[unhandled|Error occurred in handler/i)
  assert.equal(output.match(/PASS /g)?.length,scenes.length-1)
  assert.equal(git('rev-list','--merges','--count','HEAD'),stage==='intent'?'0':'1')
  if(stage!=='normal')assert.equal(git('rev-parse','HEAD'),before)
}
