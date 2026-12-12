// Dev only: one tiny real turn through Ensemble's own Codex route (probeCodex for the model list,
// askCodexOnce for an answer), on the default ChatGPT sign-in. Spends one small call.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { probeCodex } from '../src/main/providers/codex-probe'
import { askCodexOnce } from '../src/main/providers/codex'
import { findCodex } from '../src/main/locate'

const exe = findCodex()
console.log(`codex: ${exe}`)
const probe = await probeCodex(exe, null)
console.log(`models: ${probe.models.map((m) => `${m.value}${m.isDefault ? '*' : ''}`).join(', ')}`)
const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-smoke-'))
const model = process.argv[2] || 'gpt-6.3-astra'
const t = Date.now()
const text = await askCodexOnce({ configDir: null, cwd, executable: exe, system: 'Answer with one word.', prompt: 'Say OK.', model, timeoutMs: 120_000 })
console.log(`${model}: "${text.trim()}" in ${Date.now() - t} ms`)
try { fs.rmSync(cwd, { recursive: true, force: true }) } catch { /* Codex may still hold it on Windows */ }
