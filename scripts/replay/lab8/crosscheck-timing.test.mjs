import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from './crosscheck-timing.mjs'

function batch(arm='samples'){
  const labels=['a','b','b','a']
  const workers=['initial','sample1','sample2','sample3'].map((name,i)=>({
    name,key:labels[i].repeat(64),schema:true,correct:i===0||i===3,returned:i+1,
    prompt:500,decode:1000,capped:false
  }))
  return {arm,workers,selected:'initial',cost:6000,elapsed:5}
}

test('commits a complete wave or nothing, with stable tie breaking',()=>{
  assert.equal(evaluate(batch(),20479),null)
  const result = evaluate(batch(),20480,true)
  assert.equal(result.ok,1)
  assert.equal(result.discarded,1)
  assert.equal(result.repeats,2)
  assert.equal(result.repeat_tokens,3000)
  assert.equal(result.missed,0)
  const late = evaluate({...batch(),elapsed:120.01},20480,true)
  assert.equal(late.timeout,1)
  assert.equal(late.ok,0)
  assert.equal(late.penalty,120)
})

test('less than a full reservation cannot admit another serial candidate',()=>{
  assert.equal(evaluate(batch('serial'),6619).attempts,1)
  assert.equal(evaluate(batch('serial'),6620).attempts,2)
  assert.equal(evaluate(batch('serial'),6620).elapsed,2)
  assert.equal(evaluate(batch('serial'),6620).partial,1)
})

test('rejects a hidden-outcome selection, changed budget and extra retry',()=>{
  const fake = batch()
  fake.workers[3].key='b'.repeat(64)
  fake.workers[3].correct=false
  assert.throws(()=>evaluate(fake,20480,true))
  fake.selected='sample1'
  assert.equal(evaluate(fake,20480,true).missed,1)
  assert.throws(()=>evaluate({...fake,cost:5000},20480,true))
  assert.throws(()=>evaluate({...fake,arm:'solo'},20480,true))
})
