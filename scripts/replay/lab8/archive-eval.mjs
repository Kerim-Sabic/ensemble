// Run first-party, versioned, pure TypeScript. The candidate is a bounded
// JSON value and never enters a source string, command line or file name.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { readFileSync } from 'node:fs'
import { Script, createContext } from 'node:vm'
import assert from 'node:assert/strict'
import { rolldown, VERSION } from 'rolldown'
import { contracts } from './archive-cases.mjs'

const release = '0af96f853f470f446173451d7d977b19efddcddc'
const hash = txt => createHash('sha256').update(txt).digest('hex')
const git = (...args)=>execFileSync('git',['--no-replace-objects',...args],{encoding:'utf8',windowsHide:true})
const track = git('rev-list','--first-parent',release).trim().split('\n')
const verifiedFiles = new Map()
const compiled = new Map()
const allowed = new Set(['astra','auto','budget','channel-study','film-direction','github','links','shot-timing',
  'skills','taskfit','tools','trace','verify-fit','video-accounts'])
const revisions = change => {
  const ix=track.findIndex(s=>s.startsWith(change))
  assert.ok(ix>=0 && ix<track.length-1 && track.filter(s=>s.startsWith(change)).length===1)
  return [track[ix+1],track[ix]]
}
async function load(sha,subject) {
  const key = sha+':src/shared/'+subject+'.ts'
  assert.ok(allowed.has(subject) && track.includes(sha))
  if (compiled.has(key)) return compiled.get(key)
  const bundle = await rolldown({
    input:'./'+subject,platform:'neutral',tsconfig:false,
    plugins:[{
      name:'locked-source',
      resolveId(request) {
        if (!/^\.\/[a-z-]+$/.test(request) || !allowed.has(request.slice(2))) throw new Error('Unexpected import '+request)
        return '\0'+request.slice(2)+'.ts'
      },
      load(id) {
        const path = sha+':src/shared/'+id.slice(1)
        const code=git('show',path)
        verifiedFiles.set(path,hash(code))
        return {code,moduleType:'ts'}
      }
    }]
  })
  try {
    const {output}=await bundle.generate({format:'cjs'})
    assert.equal(output.length,1)
    const module={exports:{}}
    const context=createContext({exports:module.exports,module,URL,URLSearchParams,TextEncoder,TextDecoder},
      {codeGeneration:{strings:false,wasm:false}})
    new Script(output[0].code,{filename:key}).runInContext(context,{timeout:1000})
    compiled.set(key,module.exports)
    return module.exports
  } finally {
    await bundle.close()
  }
}

async function code(c) {
  const pair=[]
  for (const sha of revisions(c.change)) {
    const fn=(await load(sha,c.subject))[c.fn]
    if (typeof fn!=='function') throw new Error('Function not on both sides of change')
    pair.push(fn)
  }
  return pair
}

function verdict(c, pair, answer) {
  if (!answer || typeof answer!=='object'||Array.isArray(answer)||
      Object.keys(answer).sort().join('/')!=='expected/input'||typeof answer.input!=='string'||
      answer.input.length>128||!answer.input||!/^[\x20-\x7e]+$/.test(answer.input)||
      !['string','boolean','number'].includes(typeof answer.expected)) return 'shape'
  const target=c.expect(answer.input)
  if (target===undefined) return 'domain'
  if (answer.expected!==target) return 'prediction'
  // Candidates cannot supply the module, function or interpretation of the result.
  const [before,after]=pair.map(fn=>c.read(fn,answer.input))
  if (after!==target) return 'contract'
  if (before===target) return 'unchanged'
  return 'pass'
}

const groups = [...new Set(contracts.map(c=>c.group))]
const key = g=>hash('ens/8/archive/group/'+g)
groups.sort((a,b)=>key(a).localeCompare(key(b)))
const dev = new Set(groups.slice(0,Math.ceil(groups.length/4)))
const work = new Map()
const check = process.argv.includes('--qualify')
let errors=0
for (const c of contracts) {
  assert.ok(!work.has(c.id))
  try {
    const pair=await code(c)
    const x = {input:c.sample,expected:c.expect(c.sample)}
    const result=verdict(c,pair,x)
    if (result!=='pass') {
      if (check) console.error(c.id, result, 'expected',x.expected,'got',pair.map(fn=>c.read(fn,x.input)))
      throw new Error('Fixture did not distinguish both trees')
    }
    assert.strictEqual(verdict(c,[pair[1],pair[1]],x),'unchanged')
    assert.strictEqual(verdict(c,[pair[1],pair[0]],x),'contract')
    assert.strictEqual(verdict(c,pair,{...x,expected:'wrong answer'}),'prediction')
    assert.strictEqual(verdict(c,pair,{...x,input:''}),'shape')
    work.set(c.id,{c,pair})
  } catch(e) {
    errors++
    if (check) console.error(c.id,e.message)
  }
}
if (check) console.log('groups',groups.join(', '), 'cases',work.size,'unqualified',errors)
assert.equal(errors,0,'A trial has no qualified witness')
const cards = contracts.map(({id,question,group})=>({id,question,group,split:dev.has(group)?'dev':'test'}))
assert.ok(groups.length>=8 && cards.filter(c=>c.split==='test').length>=12)
const script=hash(readFileSync(new URL('archive-cases.mjs',import.meta.url)))
const manifest = {release,script,check:hash(readFileSync(new URL(import.meta.url))),rolldown:VERSION,
  code:hash(JSON.stringify([...verifiedFiles].sort())),cards}
if (check) {
  console.log('Fresh challenge',cards.filter(c=>c.split==='test').length,'commit pairs',new Set(contracts.map(c=>c.change)).size,
    'modules',verifiedFiles.size,'calibration groups',[...dev].join(', '))
  console.log('Manifest',hash(JSON.stringify(manifest)))
} else if (process.argv.includes('--worker')) {
  console.log(JSON.stringify(manifest))
  const stream = createInterface({input:process.stdin,crlfDelay:Infinity})
  for await (const line of stream) {
    assert.ok(line.length<=16384)
    const msg=JSON.parse(line)
    const {c,pair}=work.get(msg.id)
    const result=verdict(c,pair,msg.answer)
    console.log(JSON.stringify({id:c.id,result}))
  }
} else throw new Error('Specify --qualify or --worker')
