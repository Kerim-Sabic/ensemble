// Independent arithmetic on public flags in stock Node. No checker, network or model access.
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const digest = data => createHash('sha256').update(data).digest('hex')
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const spec = read(new URL('sw-order.json', import.meta.url))
const pins = read(new URL('sw-pins.json', import.meta.url))
const collected = path.join(process.env.ENS_LAB, 'public')
const actual = read(path.join(collected, 'results', 'software.json'))
const inputs = new Map()
for (const [dir, [bytes, sum]] of Object.entries(pins)) {
  const data = fs.readFileSync(path.join(collected, 'software', dir + '.json'))
  assert.equal(data.length, bytes)
  assert.equal(digest(data), sum)
  const model = dir.split('mini-v2.0.0_')[1]
  inputs.set(model, JSON.parse(data.toString('utf8')))
}
const names = [...inputs.keys()]
const ids = [...new Set([...inputs.values()].flatMap(d => Object.keys(d)))]
const project = id => id.slice(0, id.lastIndexOf('-'))
const key = id => digest('ensemble-v8/software/1|' + id)
const sum = numbers => numbers.reduce((a,b) => a+b,0)
const dev = [], test = []
for (const group of Object.values(Object.groupBy(ids, project))) {
  group.sort((a,b) => key(a) < key(b) ? -1 : 1).forEach((id, i) => (i%5 ? test : dev).push(id))
}
assert.equal(test.length,395)
assert.equal(dev.length,105)
assert.equal(digest(JSON.stringify(dev.sort())),spec.development_hash)
const correct = (name, id) => inputs.get(name)[id]?.resolved === true
const first = []
while (first.length < names.length) {
  const candidates = names.filter(k => !first.includes(k)).sort()
  const missed = dev.filter(id=>!first.some(k=>correct(k,id)))
  const score = k => missed.filter(id=>correct(k,id)).length
  first.push(candidates.sort((a,b)=>score(b)-score(a))[0])
}
assert.deepEqual(first,spec.by_novelty)
const rates = names.map(k => test.filter(id=>correct(k,id)).length)
const pairs = names.length*(names.length-1)
const missed = test.map(id=>names.filter(k=>!correct(k,id)).length)
const joint = sum(missed.map(n=>n*(n-1)))/test.length/pairs
const totals = rates.map(n=>1-n/test.length)
const independent = (sum(totals)**2 - sum(totals.map(t=>t*t)))/pairs
for (const [value,expected] of [[joint,actual.all_pairs.observed],[independent,actual.all_pairs.independent]]) assert.ok(Math.abs(value-expected)<1e-10)
const curve = []
for (const name of first) {
  const subset = first.slice(0,first.indexOf(name)+1)
  curve.push(test.filter(id=>subset.some(k=>correct(k,id))).length)
}
assert.deepEqual(curve,actual.novel.map(x=>x.solved))
const route = id => spec.by_project[project(id)]
for (const model of [actual.solo,actual.hindsight]) {
  const won = id => correct(route(id),id)
  const win = test.filter(id=> won(id) && !correct(model,id)).length
  const loss = test.filter(id=> !won(id) && correct(model,id)).length
  const cost = who => sum(test.map(id=>inputs.get(who(id))[id].cost))
  const pair = actual.paired[model]
  assert.deepEqual([win,loss],[pair.wins,pair.losses])
  assert.ok(Math.abs(cost(route)/cost(()=>model)-pair.ratio)<1e-10)
}
assert.equal(Math.max(...rates),test.filter(id=>correct(actual.hindsight,id)).length)
console.log('Verified',names.length,'submissions,',dev.length,'discovery cases,',test.length,'held out.')
console.log('Perfect selection ceiling',curve.join(', '),'Joint miss rate',joint,'under independence',independent)
console.log('Routed',actual.routed_ok,'best single',Math.max(...rates))
