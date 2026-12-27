// Runs Cortex Diagnose end to end with a real model, the way the app does it (cortexDiagnose → ctx.ask →
// askClaudeOnce on the everyday model), on a COPY of a library and of the app's chat data. Not shipped.
//
//   rolldown scripts/diagnose-real.ts --platform node --format esm --no-codeSplitting --file out/test/diagnose-real.mjs --external electron
//     --external @anthropic-ai/claude-agent-sdk --external @huggingface/transformers
//   node out/test/diagnose-real.mjs --library <copy of a library> --data <copy of a data folder> --config <Claude account folder>
//     [--out <folder for the raw answers>] [--max-calls 6] "symptom one" "symptom two" ...
//
// The data copy needs chats.json, chats/<id>/trace*.jsonl and cortex/chats.sqlite. Diagnose keeps its state in
// <library>/.cortex/, so point --library at a copy, never at the real library. Nothing is rewritten or removed:
// for the first tumor it asks for a rewrite proposal and only shows its size.
import fs from 'node:fs'
import path from 'node:path'
import { cortexApi } from '../src/main/cortex/ipc'
import { askClaudeOnce } from '../src/main/providers/claude'
import { findClaude } from '../src/main/locate'
import { ChatIndex } from '../src/cortex/chats'
import { openVault } from '../src/cortex/vault'
import { readJudged, verbatimIn, LIKELY, MAX_LIKELIHOOD, EVIDENCE_ONLY_MAX } from '../src/cortex/diagnose'
import type { CortexDiagnoseProgress } from '../src/shared/cortex-types'

const args = process.argv.slice(2)
const opt = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`)
  if (i < 0) return undefined
  const v = args[i + 1]
  args.splice(i, 2)
  return v
}
const library = opt('library')
const data = opt('data')
const config = opt('config')
const out = opt('out') || path.join(process.cwd(), 'out', 'test', 'diagnose-real')
const maxCalls = Number(opt('max-calls') || 6)
const symptoms = args
if (!library || !data || !config || !symptoms.length) {
  console.error('usage: --library <copy> --data <copy> --config <Claude account folder> "symptom" ...')
  process.exit(2)
}
if (!fs.existsSync(path.join(data, 'cortex', 'chats.sqlite'))) throw new Error('No chat index in the data copy.')
fs.mkdirSync(out, { recursive: true })

const titles = new Map((JSON.parse(fs.readFileSync(path.join(data, 'chats.json'), 'utf8')) as { id: string; title: string }[]).map((c) => [c.id, c.title]))
const index = new ChatIndex(path.join(data, 'cortex'))
const vault = openVault(library, { indexDir: path.join(out, 'vault-index'), embedder: false, watch: false, rescanEveryMs: 0 })

interface Call {
  n: number
  system: string
  ms: number
  chars: { prompt: number; answer: number }
  parsed: boolean
  error?: string
}
const calls: Call[] = []
const executable = findClaude(null)

async function ask(system: string, prompt: string): Promise<string | null> {
  if (calls.length >= maxCalls) {
    console.log(`  (call refused: the limit of ${maxCalls} calls is used)`)
    return null
  }
  const n = calls.length + 1
  const started = Date.now()
  const call: Call = { n, system: system.slice(0, 40), ms: 0, chars: { prompt: prompt.length, answer: 0 }, parsed: false }
  calls.push(call)
  fs.writeFileSync(path.join(out, `call-${n}-prompt.txt`), `${system}\n\n=====\n\n${prompt}`)
  try {
    // The same call hub.cortexAsk makes through askLight for a Claude account: the everyday model, 180 s.
    const answer = await askClaudeOnce({ configDir: config!, cwd: out, executable, system, prompt, model: 'sonnet', timeoutMs: 180_000 })
    call.ms = Date.now() - started
    call.chars.answer = answer.length
    call.parsed = system.startsWith('You help') ? readJudged(answer) !== null : /<<<NOTE[\s\S]*NOTE>>>/.test(answer)
    fs.writeFileSync(path.join(out, `call-${n}-answer.txt`), answer)
    return answer
  } catch (e) {
    call.ms = Date.now() - started
    call.error = (e as Error).message
    console.log(`  call ${n} failed: ${call.error}`)
    return null
  }
}

const events: CortexDiagnoseProgress[] = []
const api = cortexApi({
  vaultPath: () => library,
  stateDir: path.join(out, 'state'),
  send: (ch, p) => {
    if (ch === 'cortex:diagnose') events.push(p as CortexDiagnoseProgress)
  },
  chatsDir: path.join(data, 'chats'),
  chats: async (q, limit) => index.search(q, { limit }).map((m) => ({ chatId: m.chatId, title: titles.get(m.chatId) || '', user: m.user, ts: m.ts, text: m.text })),
  find: async (q, o) => (await vault.search(q, { limit: o.limit, mode: 'lexical' })).map((h) => ({ ...h, score: h.score })),
  ask,
  asksPerDay: maxCalls,
})

const line = (s = ''): void => console.log(s)
let proposed = false
for (const symptom of symptoms) {
  line(`\n=== "${symptom}"`)
  const before = calls.length
  const t0 = Date.now()
  events.length = 0
  const d = await api.cortexDiagnose(symptom)
  const ms = Date.now() - t0
  line(`took ${ms} ms, ${calls.length - before} model call(s); chats ${d.looked.chats}, symptom in ${d.looked.chatsWithSymptom}, notes in the pack ${d.looked.notes}, judged ${d.looked.judged}, inCortex ${d.inCortex}`)
  line(`progress: ${[...new Set(events.map((e) => e.phase))].join(' > ')}`)
  line(`verdict: ${d.verdict}`)
  for (const t of d.tumors) {
    const text = fs.readFileSync(path.join(library, t.path), 'utf8')
    const quotes = t.evidence.filter((e) => e.kind === 'quote' && e.quote)
    const fake = quotes.filter((e) => !verbatimIn(text, e.quote!))
    const capOk = t.likelihood <= MAX_LIKELIHOOD && (t.confidence === 'likely') === t.likelihood >= LIKELY && (d.looked.judged || t.likelihood <= EVIDENCE_ONLY_MAX)
    line(`- ${t.kind} ${t.likelihood} ${t.confidence} ${t.path}`)
    line(`  why: ${t.why}`)
    line(`  hint: ${t.rewriteHint}`)
    line(`  evidence: ${t.evidence.length} rows (${[...new Set(t.evidence.map((e) => e.kind))].join(', ')}); quotes ${quotes.length}, not verbatim ${fake.length}; caps ${capOk ? 'ok' : 'BROKEN'}`)
    if (t.rewire) line(`  rewire: cut ${t.rewire.cut.length}, add ${t.rewire.add.length}`)
  }
  if (!proposed && d.tumors.length) {
    proposed = true
    const t = d.tumors[0]
    const t1 = Date.now()
    const r = await api.cortexTumorAct(t.id, { do: 'propose-rewrite' })
    line(`propose-rewrite for ${t.path}: ${Date.now() - t1} ms; ${r.refused ? `refused: ${r.refused}` : `before ${r.proposal!.before.length} chars, after ${r.proposal!.after.length} chars; summary: ${r.proposal!.summary}`}`)
    if (r.proposal) fs.writeFileSync(path.join(out, 'proposal-after.md'), r.proposal.after)
    const now = fs.readFileSync(path.join(library, t.path), 'utf8')
    line(`  the note itself is unchanged: ${r.proposal ? now === r.proposal.before : 'n/a'}`)
  }
}
line(`\ncalls: ${calls.map((c) => `#${c.n} ${c.system.startsWith('You help') ? 'judge' : 'rewrite'} ${c.ms} ms, prompt ${c.chars.prompt} chars, answer ${c.chars.answer} chars, parsed ${c.parsed}${c.error ? `, error ${c.error}` : ''}`).join('\n       ')}`)
index.close()
await vault.close()
