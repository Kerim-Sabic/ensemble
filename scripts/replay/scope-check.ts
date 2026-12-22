/** Re-evaluate Auto. Re-score the saved outputs of the abandoned prototype.
 * Explicit result checks test transport fidelity with a known choice, never prediction. */
import assert from 'node:assert/strict'
import rejected from './request-rejected.json'
import { previous, situations } from './request-scope'
import { results, checks, requestScope, scopeFilm, scopeNote } from '../../src/shared/request-scope'
import { videoContext } from '../../src/shared/astra'

const draft: Record<string,unknown> = rejected.decisions
assert.deepEqual(Object.keys(draft),situations.map(s => s.id))
const totals = (predict: (i:number)=>unknown) => {
  let falseFilm = 0, wrongEdit = 0, correctFilm = 0, n = 0
  situations.forEach((s,i) => {
    const actual = predict(i)
    assert.ok(actual===null || ['review','edit','make'].includes(String(actual)))
    if (!s.desired && actual) falseFilm++
    if (s.desired) { n++; if (s.desired===actual) correctFilm++ }
    if (s.forbid && (actual==='make' || actual==='edit')) wrongEdit++
  })
  return {falseFilm,negatives:situations.length-n,wrongEdit,correctFilm,film:n}
}
assert.equal(situations.filter(s => s.forbid).length,84)
const baseline = totals(i=>previous.rows[i].predicted)
const prototype = totals(i=>draft[situations[i].id])
assert.deepEqual(baseline,{falseFilm:93,negatives:114,wrongEdit:40,correctFilm:48,film:54})
assert.deepEqual(prototype,{falseFilm:58,negatives:114,wrongEdit:26,correctFilm:48,film:54})
const summarize = (s:typeof rejected.software)=>({pairedSplit:s.joinedSplit,independentSplit:s.independentSplit,
  mentioned:s.mentions.filter(row=>row[1]).length,chars:s.charTotal})
console.log('Auto',baseline,summarize(previous.metrics.software))
console.log('Rejected candidate (saved decisions)',prototype,summarize(rejected.software))
let requests=0, subsets=0
const signatures={review:'Video review:',edit:'Video edit:',make:'Build editable scenes'}
for (const s of situations) for (const [kind] of results) {
  const choice = requestScope({kind})!
  const files = s.attachment ? [{kind:'file' as const,name:'test.mp4',path:'test.mp4'}] : []
  const text = videoContext(files,s.text,undefined,false,scopeFilm(choice))
  for (const [k,expected] of Object.entries(signatures)) assert.equal(text.includes(expected),kind===k,s.id+' '+kind+' '+k)
  assert.ok(!text.includes('The user enabled OpenAI'))
  requests++
}
for(let mask=0;mask<2**checks.length;mask++) for(const solo of [false,true]) {
  const selected = checks.filter((_,i)=>(1<<i)&mask).map(([key])=>key)
  const note = scopeNote(requestScope({ kind:'software', checks:selected, solo }))
  for(const [key,,words] of checks) assert.equal(note.includes(words),selected.includes(key))
  assert.equal(note.includes('Do not delegate.'),solo)
  subsets++
}
console.log('Verified', requests, 'explicit kind combinations and', subsets, 'check combinations. No model calls.')
