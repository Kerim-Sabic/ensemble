// Data only. No media, accounts, UI, provider, or local profile is accessed.
import assert from 'node:assert/strict'
import { readiness } from '../../src/shared/clip-readiness'
import { reviewWork, type ClipTiming } from '../../src/shared/review-estimate'

type Source = { size: number; frames: number; fps: number; seconds: number; sound: boolean }
function source(seconds: number, fps: number, size: number, sound: boolean) {
  return { seconds, fps, frames: Math.round(fps * seconds), size, sound }
}

function fixture(dev: boolean): Source[][] {
  if (dev) return Array.from({ length: 8 }, (_, i) => {
    const bytes = 60_000 + i * 100_000
    return [[source(30 + i, 30, bytes, true)], [source(62 * 60 + i, 30, bytes, true)]]
  }).flat()
  let s = 81063
  const pick = <T>(xs: T[]) => { s = (Math.imul(1664525, s) + 1013904223) >>> 0; return xs[Math.floor(s / (2 ** 32) * xs.length)] }
  return Array.from({ length: 512 }, () =>
    Array.from({ length: pick([1,1,1,2,2,3,4,5,6,12,16]) }, () => {
      const fps = pick([24,25,30,48,50,60])
      const seconds = pick([3,10,45,60,90,180,300,450,600,780,900,1200,1800,3600])
      const rate = pick([32,96,256,600,1024,3200,5000,8000,10000])
      return source(seconds, fps, seconds * rate * 125, pick([true,true,true,false]))
    }))
}

// Walk a stream until exhausted. Derive an independent reference from the published stop rule.
function consume(files: Source[], simultaneous: boolean, batch: number) {
  let total = 0, over = false, exact = false
  for (const f of files) {
    let remaining = f.frames, sound = f.sound ? f.seconds : 0, count = 0
    const cap = Math.max(32, Math.min(2048, 12 + Math.trunc((f.frames + 5) / 6) + 3 * Math.trunc((f.seconds + 29) / 30)))
    while (remaining > 0 || sound > 0) {
      if (simultaneous || remaining <= 0) sound -= 30
      remaining -= batch
      count++
    }
    if (count > cap) over = true
    if (count === cap) exact = true
    total += count
  }
  return { total, status: over || total > 4096 ? 'over' : exact || total === 4096 ? 'at' : 'below' }
}

const dev = process.argv.includes('--dev')
const cases = fixture(dev)
for (const batch of [12, 6, 24]) {
  for (const together of [true,false]) {
    let threatened = 0, missed = 0, unnecessary = 0, limit = 0, hits = 0
    for (const files of cases) {
      const expected = consume(files, together, batch)
      const prior = readiness(files.map(() => ({ name: 'synthetic.mp4' })),files,true)
      const advised = prior.heavy || prior.over.length > 0
      const estimate = reviewWork(files.map(f => ({
        facts: {
          duration: f.seconds, frames: f.frames, fps: f.fps, videoEnd: f.seconds,
          audioEnd: f.sound ? f.seconds : undefined, hasAudio: f.sound
        } satisfies ClipTiming
      })), batch)
      const status = together ? estimate.sharedLimit : estimate.splitLimit
      assert.equal(estimate.known, files.length)
      assert.equal(together ? estimate.together : estimate.separate, expected.total)
      assert.equal(status, expected.status)
      if (expected.status === 'over') {
        threatened++
        if (!advised) missed++
        if (status === 'over') hits++
      } else if (expected.status === 'at') limit++
      else if (advised) unnecessary++
    }
    console.log(JSON.stringify({ dev, cases: cases.length, batch, together, threatened, limit, missed, unnecessary, hits }))
    if (batch === 12) assert(missed / threatened >= .10)
  }
}
