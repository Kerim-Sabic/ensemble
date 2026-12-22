// Run from the repository root. In-process scripted providers. No sign-ins or network.
import { build } from 'rolldown'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
const here = process.cwd()
const scratch = path.resolve(here, 'out', 'replay')
fs.mkdirSync(scratch, { recursive:true })
const dir = fs.mkdtempSync(path.join(scratch, 'chat-'))
const external = JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const compile = async (root, name, label) => {
  const file = path.join(dir, label+'.mjs')
  await build({ input:path.resolve(root,'scripts/replay',name+'.ts'), platform:'node', external, output:{format:'esm',file} })
  return file
}
const run = (file,...args) => {
  const text = execFileSync(process.execPath,[file,...args],{ encoding:'utf8', windowsHide:true, timeout:120000 })
  return text.trim().split('\n').filter(s => s.startsWith('{')).map(s => JSON.parse(s))
}
console.log('regressions',run(await compile(here,'pace-cases','cases')))
if (process.argv.includes('--public')) {
  assert.ok(process.env.ENS_LAB, 'Set ENS_LAB to the external experiment folder and prepare pace_holdout.py first')
  console.log('public samples',run(await compile(here,'pace-holdout','holdout')))
}
const current = await compile(here,'pace-chat','current')
const before = '258b6fc127de2812bf9b6e5deb7e34578621224f'
const base = path.join(dir, 'baseline')
fs.mkdirSync(path.join(base,'scripts/replay'),{recursive:true})
const snapshot = path.join(dir,'src.tar')
execFileSync('git',['archive','--format=tar','--output='+snapshot,before,'src','tsconfig.json','tsconfig.node.json','tsconfig.web.json','package.json'],{windowsHide:true})
execFileSync('tar',['-xf',snapshot,'-C',base],{windowsHide:true})
fs.copyFileSync('scripts/replay/pace-chat.ts',path.join(base,'scripts/replay/pace-chat.ts'))
const prior = await compile(base,'pace-chat','prior')
const [control] = run(prior,'--before')
const [candidate] = run(current)
assert.equal(control.steers,100)
assert.equal(control.local,0)
assert.equal(control.results.length,18)
assert.equal(candidate.results.length,18)
assert.equal(candidate.local,100)
const pairs = []
for (let i=0; i<18; i++) {
  const a = control.results[i], b = candidate.results[i]
  const {provider,optional,kind} = a
  assert.deepEqual([provider,optional,kind,a.model],[b.provider,b.optional,b.kind,b.model])
  const characters = x => x.brief + x.extra
  if (kind === 'manual' || (optional && kind === 'greeting')) {
    assert.equal(a.effort,'high')
    assert.equal(b.effort,'low')
    assert.ok(a.workerTools > 0 && b.tools === 0)
    assert.ok(characters(b) < .1*characters(a))
  } else {
    // Ordinary briefings evolve. Check the route instead of freezing a prompt length.
    assert.equal(a.effort,b.effort)
    assert.ok(a.workerTools > 0 && b.workerTools > 0)
  }
  pairs.push({provider,kind,optional,old:characters(a),now:characters(b),effort:b.effort})
}
const brief = ({results,...r}) => r
console.log(JSON.stringify({pairs,before:brief(control),after:brief(candidate)}))
