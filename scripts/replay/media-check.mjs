// Run from the repository root. Synthetic pages only. No video, model, SDK, ffmpeg or internet.
import { build } from 'rolldown'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
const here = process.cwd()
const scratch = path.resolve(here, 'out', 'replay')
fs.mkdirSync(scratch, { recursive: true })
const dir = fs.mkdtempSync(path.join(scratch, 'media-'))
const external = JSON.parse(fs.readFileSync('package.json','utf8')).scripts['auto-test'].split(' && ')[0].split(' --external ').slice(1)
const compile = async (root, name, label) => {
  const file = path.join(dir, label+'.mjs')
  await build({ input: path.resolve(root,'scripts/replay',name+'.ts'), platform:'node', external, output:{format:'esm',file} })
  return file
}
const run = (bundle,...flags) => {
  const p = spawnSync(process.execPath,[bundle,...flags], { encoding:'utf8', windowsHide:true, timeout:120000 })
  if (p.error) throw p.error
  const failExpected = flags.includes('--mutate')
  if (failExpected) {
    assert.notEqual(p.status,0)
    assert.match(p.stderr,/AssertionError/)
  } else if (p.status!==0) throw Error(p.stderr)
  return JSON.parse(p.stdout.trim().split('\n').at(-1))
}
const check = await compile(here,'native-intervals','intervals')
const long = await compile(here,'native-long','long')
const paired = process.argv.includes('--timing')
const confirmation = process.argv.includes('--confirm') ? ['--confirm'] : []
const sample = run(check,...confirmation)
console.log(JSON.stringify(sample))
const mutation = run(check,...confirmation,'--mutate')
assert.equal(mutation.precise.bad, sample.cases)
console.log('PASS caught all', mutation.precise.bad, 'plans omitting picture gaps')
if (!paired) {
  console.log(JSON.stringify(run(long)))
  console.log(JSON.stringify(run(long,'--line')))
} else {
  // Use the test instrument from this checkout against each version of the production code.
  const before = '59bf697e'
  const base = path.join(dir, 'baseline')
  fs.mkdirSync(path.join(base, 'scripts/replay'), { recursive:true })
  const snapshot = path.join(dir, 'source.tar')
  const git = (...args) => execFileSync('git',args,{windowsHide:true,encoding:'utf8'})
  git('archive','--format=tar','--output='+snapshot,before,'src','tsconfig.json','tsconfig.node.json','tsconfig.web.json','package.json')
  execFileSync('tar',['-xf',snapshot,'-C',base],{windowsHide:true})
  fs.copyFileSync('scripts/replay/native-long.ts',path.join(base,'scripts/replay/native-long.ts'))
  const prior = await compile(base,'native-long','prior')
  // Ensure the measurement really used an earlier adapter.
  assert.notEqual(fs.readFileSync(long,'utf8'),fs.readFileSync(prior,'utf8'))
  assert.match(fs.readFileSync(prior,'utf8'),/if \(clip\.seen\.has\(page\)/)
  const same = ({ms,...r})=>r
  for(const flags of [[], ['--line']]) {
    const arms = [prior, long]
    const control = run(prior,...flags)
    const candidate = run(long,...flags)
    assert.deepEqual(same(candidate),same(control))
    const pairs = []
    for (let i=0;i<12;++i) {
      const values = []
      for(const k of (i % 2 ? [1,0] : [0,1])) {
        const r = run(arms[k],...flags)
        assert.deepEqual(same(r),same(control))
        values[k] = r.ms
      }
      pairs.push(values)
    }
    console.log(JSON.stringify({before,...same(candidate),pairs}))
  }
}
