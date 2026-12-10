import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openVault, type Vault } from '../vault'
import { runEval } from '../eval'
import { REWIRE_NOTES } from './rewire-fixture'
import { AGENT_EVAL } from './agent-eval'
import type { Reranker } from '../rerank'

let base = ''
let vault: Vault
beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-agent-eval-'))
  for (const n of REWIRE_NOTES) {
    fs.mkdirSync(path.dirname(path.join(base, 'lib', n.path)), { recursive: true })
    fs.writeFileSync(path.join(base, 'lib', n.path), n.text)
  }
  vault = openVault(path.join(base, 'lib'), { indexDir: path.join(base, 'index'), embedder: false, watch: false })
})
afterAll(async () => {
  await vault.close()
  fs.rmSync(base, { recursive: true, force: true })
})

describe('the agent-question eval', () => {
  it('is 40 questions whose targets are notes of the invented library', () => {
    const paths = new Set(REWIRE_NOTES.map((n) => n.path))
    expect(AGENT_EVAL).toHaveLength(40)
    expect(new Set(AGENT_EVAL.map((q) => q.id)).size).toBe(40)
    for (const q of AGENT_EVAL) for (const t of q.targets) expect(paths.has(t), `${q.id}: ${t}`).toBe(true)
  })

  it('words-only search keeps its measured recall (0.89 at 5 on 2026-12-10): a guard against regressions', async () => {
    const r = await runEval(vault, { queries: AGENT_EVAL }, { mode: 'lexical', noTiming: true })
    const all = r.rows.find((x) => x.type === 'all')!
    expect(all.r5).toBeGreaterThanOrEqual(0.85)
  })

  it('context leaves out what the reranker finds far less relevant than the best passage', async () => {
    const sure: Reranker = { id: 'fake', ready: true, warm: async () => undefined, score: async (_q, ps) => ps.map((p) => (/memory foam/i.test(p) ? 8 : -9)) }
    const v = openVault(path.join(base, 'lib'), { indexDir: path.join(base, 'index'), embedder: false, watch: false, scan: false, reranker: sure })
    const r = await v.context('how much height did the cushions lose in the wear simulation', { budget: 4000 })
    expect(r.passages.length).toBeGreaterThan(0)
    expect(r.passages.every((p) => /memory foam/i.test(`${p.title} ${p.heading ?? ''}\n${p.text}`))).toBe(true)
    await v.close()
  })
})
