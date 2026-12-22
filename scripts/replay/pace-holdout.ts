// First presentation of two public datasets as counterexamples. Do not tune from these results.
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { localStatusQuestion, conversational } from '../../src/shared/conversation'
const doc: Record<string, [string, string][]> = JSON.parse(fs.readFileSync(path.join(process.env.ENS_LAB!, 'public', 'pace-holdout.json'), 'utf8'))
let blocked = 0
for (const [source, list] of Object.entries(doc)) {
  // No intent on either benchmark is known to mean Ensemble progress.
  // In CLINC only a greeting, thanks or arithmetic can clearly use Quick.
  const light = (label:string) => source.startsWith('clinc') && ['greeting','thank_you','calculator'].includes(label)
  const counts: Record<string, number> = {}
  let positives = 0, quick = 0, local = 0, excluded = 0
  for (const [text, label] of list) {
    if (light(label)) positives++
    const status = localStatusQuestion(text)
    const short = conversational(text)
    if (short) quick++
    if (status) local++
    if (status || short) {
      counts[label] = (counts[label] || 0) + 1
      if (source !== 'oos' && (status || !light(label))) excluded++
    }
  }
  console.log(JSON.stringify({source,n:list.length,positives,quick,local,excluded,counts}))
  if(source !== 'oos') blocked += excluded
}
assert.equal(blocked,0,'Do not ship automatic classification with an unexpected in-scope interception')
