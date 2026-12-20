/**
 * An observational count, never a task runner or an exporter. Read the original
 * replay selector's first gates only, before it calls Git or touches a workspace.
 * The output vocabulary is fixed in this file. Nothing read from the profile is
 * interpolated into a result key, diagnostic, path written to disk, or command.
 */
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { strict as assert } from 'node:assert'
import { cleanCheck } from './extract'
import { evidenceOf, proofOf, runOf, runVerdict, type TraceRecord } from '../../src/shared/trace'
import type { Task } from '../../src/shared/types'

const cutoff = Date.UTC(2026, 11, 20)
const hash = (value: string) => createHash('sha256').update(value).digest()
const half = (id: string) => hash('ensemble-v8/history/1|' + id)[0] < 128 ? 'discovery' : 'confirmation'
type Tool = Extract<TraceRecord, { t: 'tool' }>
type Start = Extract<TraceRecord, { t: 'turn-start' }>
type Row = Pick<Task, 'id' | 'to' | 'status' | 'createdAt'> & Partial<Task>
type Span = { task: Row; start: number; end: number; files: Set<string>; checks: Set<string> }

function empty() {
  return {
    chats: 0, chatsWithTasks: 0, chatsWithTurns: 0, malformed: 0, turns: 0, taskTurns: 0,
    geminiTurns: 0, geminiTaskTurns: 0, geminiChats: 0,
    tasks: 0, started: 0, done: 0, failed: 0, interruptedOrCancelled: 0, unresolved: 0,
    retriedOrMoved: 0, sameBriefAgain: 0, timed: 0, linkedTool: 0, linkedCheck: 0, knownPrice: 0,
    modelKnown: 0, geminiModel: 0, overlapping: 0, overlappingSameOwner: 0,
    sharedEdit: 0, sharedCheck: 0, sameCheckAgain: 0, anySavedPass: 0, anyFreshPass: 0,
    freshPassDone: 0, freshFailDone: 0, cleanSavedDone: 0, cleanSavedButNoFreshPass: 0,
    runRows: 0, recordedPass: 0, recordedPassReversed: 0, recordedPassUnclear: 0,
    changedWithChecks: 0, editAfterLastPass: 0, multipleTurns: 0
  }
}
type Counts = ReturnType<typeof empty>
const hidden = '<10'
function report(totals: Counts) {
  // Never emit a small nonzero cell. Also suppress when the complement would
  // identify a small nonzero cell of a disjoint breakdown.
  const suppress = new Set<string>()
  for (const partition of [
    ['done', 'failed', 'interruptedOrCancelled', 'unresolved']
  ] as const) {
    if (partition.some(k => totals[k] > 0 && totals[k] < 10)) {
      for (const k of partition) if (k !== 'done') suppress.add(k)
    }
  }
  return Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, v < 10 || suppress.has(k) ? hidden : v]))
}

function inspect(tasks: Row[], records: Array<Tool | Start>, count: Counts) {
  count.chats++
  const tools = new Map<string, Tool[]>()
  const turns = new Map<string, number>()
  let sawGemini = false
  let sawTurn = false
  for (const r of records) {
    if (!Number.isFinite(r.ts) || r.ts >= cutoff) continue
    if (r.t === 'turn-start') {
      sawTurn = true
      count.turns++
      if (r.kind === 'task') count.taskTurns++
      if (r.task) turns.set(r.task, (turns.get(r.task) || 0) + 1)
      if (r.provider === 'gemini') {
        sawGemini = true
        count.geminiTurns++
        if (r.kind === 'task') count.geminiTaskTurns++
      }
    } else if (r.t === 'tool') {
      const own = tools.get(r.agent) || []
      own.push(r)
      tools.set(r.agent, own)
      if (r.run && r.command) {
        count.runRows++
        if (r.run.passed) {
          count.recordedPass++
          const current = runOf(r.command) && runVerdict(r.command, r.ok, r.run.summary).state
          if (current === 'failed') count.recordedPassReversed++
          else if (current !== 'passed') count.recordedPassUnclear++
        }
      }
    }
  }
  if (sawGemini) count.geminiChats++
  if (sawTurn) count.chatsWithTurns++
  const seen = new Set<string>()
  const intervals: Span[] = []
  const before = tasks.filter(t => t.createdAt > 0 && t.createdAt < cutoff)
  if (before.length) count.chatsWithTasks++
  for (const t of before) {
    count.tasks++
    const start = t.startedAt || t.createdAt
    const end = t.finishedAt || 0
    if (t.startedAt && start < cutoff) count.started++
    if ((turns.get(t.id) || 0) > 1) count.multipleTurns++
    const brief = t.brief?.trim()
    if (brief) {
      const key = hash(brief).toString('hex')
      if (seen.has(key)) count.sameBriefAgain++
      seen.add(key)
    }
    if (!end || end < start || end >= cutoff) {
      count.unresolved++
      continue
    }
    if (t.status === 'done') count.done++
    else if (t.status === 'failed') count.failed++
    else if (t.status === 'cancelled' || t.status === 'interrupted') count.interruptedOrCancelled++
    else count.unresolved++
    if (t.retried || t.moves || t.movedFrom) count.retriedOrMoved++
    if (t.ranOn) {
      count.modelKnown++
      if (/\bgemini\b/i.test(t.ranOn)) count.geminiModel++
    }
    if (t.usage && t.usage.turns > 0 && t.usage.unpriced === 0 && Number.isFinite(t.usage.usd)) count.knownPrice++
    if (!t.to) continue
    const own = (tools.get(t.to) || []).filter(r => r.ts >= start && r.ts <= end).sort((a,b) => a.ts-b.ts)
    if (own.length) count.linkedTool++
    const checks = new Set<string>()
    const files = new Set<string>()
    let edited = 0
    let saved = 0
    let clean = false
    let again = false
    for (const r of own) {
      if (r.ok && r.paths?.length) {
        edited = r.ts
        for (const f of r.paths) files.add(f.replace(/\\/g,'/'))
      }
      if (!r.command) continue
      if (r.run?.passed) {
        saved = r.ts
        if (cleanCheck(r.command)) clean = true
      }
      if (runOf(r.command)) {
        const key = hash(r.command.trim()).toString('hex')
        if (checks.has(key)) again = true
        checks.add(key)
      }
    }
    if (t.startedAt && end > start) intervals.push({task:t,start,end,files,checks})
    if (checks.size) count.linkedCheck++
    if (again) count.sameCheckAgain++
    if (checks.size && files.size) count.changedWithChecks++
    if (saved) count.anySavedPass++
    if (saved && edited > saved) count.editAfterLastPass++
    const proof = proofOf(evidenceOf(own,start,end))
    if (proof === 'pass') count.anyFreshPass++
    if (t.status === 'done') {
      if (proof === 'pass') count.freshPassDone++
      if (proof === 'fail') count.freshFailDone++
      if (brief && clean) {
        count.cleanSavedDone++
        if (proof !== 'pass') count.cleanSavedButNoFreshPass++
      }
    }
  }
  count.timed += intervals.length
  const active: Span[] = []
  const same = new Set<Span>(), together = new Set<Span>(), edit = new Set<Span>(), check = new Set<Span>()
  for (const a of intervals.sort((s,t) => s.start-t.start)) {
    for (let i=active.length-1;i>=0;i--) {
      const b=active[i]
      if (b.end <= a.start) { active.splice(i,1); continue }
      if (a.task.to === b.task.to) same.add(a).add(b)
      else {
        together.add(a).add(b)
        if (Array.from(a.files).some(f => b.files.has(f))) edit.add(a).add(b)
        if (Array.from(a.checks).some(c => b.checks.has(c))) check.add(a).add(b)
      }
    }
    active.push(a)
  }
  count.overlapping += together.size
  count.overlappingSameOwner += same.size
  count.sharedEdit += edit.size
  count.sharedCheck += check.size
}

function audit(root: string, split: string) {
  const count = empty()
  const folders = path.join(root,'chats')
  function file(p: string): string | undefined {
    try {
      const s = lstatSync(p)
      if (!s.isFile() || s.isSymbolicLink()) throw Error()
      return readFileSync(p,'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') count.malformed++
      return undefined
    }
  }
  if (lstatSync(folders).isSymbolicLink()) throw Error()
  const index = JSON.parse(file(path.join(root,'chats.json')) || 'null')
  if (!Array.isArray(index)) throw Error()
  for (const {id,createdAt} of index) {
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) { count.malformed++; continue }
    if (half(id) !== split || createdAt >= cutoff) continue
    const d = path.join(folders,id)
    try {
      if (!lstatSync(d).isDirectory()) throw Error()
      const raw = JSON.parse(file(path.join(d, 'tasks.json')) || '[]')
      const tasks = Array.isArray(raw) ? raw : raw?.tasks
      if (!Array.isArray(tasks)) throw Error()
      const records: Array<Tool | Start> = []
      for (const name of readdirSync(d).filter(s=>/^trace(\.\d+)?\.jsonl$/.test(s))) {
        const text = file(path.join(d,name))
        if (!text) continue
        for (const line of text.split('\n')) {
          if (!line.includes('"tool"') && !line.includes('"turn-start"')) continue
          try {
            const row = JSON.parse(line)
            if (row.t === 'tool' || row.t === 'turn-start') records.push(row)
          } catch { count.malformed++ }
        }
      }
      const local = empty()
      inspect(tasks, records, local)
      for (const k of Object.keys(local) as (keyof Counts)[]) count[k] += local[k]
    } catch { count.malformed++ }
  }
  if (count.chats < 10) throw Error()
  return report(count)
}

function test() {
  const secret = 'NOT_FOR_OUTPUT'
  const task: Row = { id:'t1', to:'x', brief:secret, status:'done', createdAt:1,startedAt:2,finishedAt:14 }
  const tool: Tool = { t:'tool', ts:5, id:'1',agent:'x',name:'shell', input:'',ok:true,command:'pnpm test', run:{what:'test',passed:true} }
  const edit: Tool = { ...tool,run:undefined,command:undefined,paths:[secret],ts:7 }
  const gem = { t:'turn-start', ts:1, agent:'x', kind:'task',provider:'gemini',task:'t1' } as Start
  const totals=empty()
  for (let i=0;i<20;i++) {
    inspect([task,{...task,id:'t2',to:'y',status:'failed'}, {...task,createdAt:cutoff}, {...task,finishedAt:cutoff}],
      [tool,edit,{...tool,agent:'y'},{...edit,agent:'y'},{...tool,ts:20,run:{...tool.run!,summary:'1 failed'}},
        {...gem, ts:cutoff},...(i<3?[gem]:[])],totals)
  }
  const output=report(totals)
  assert.equal(output.tasks,60)
  assert.equal(output.cleanSavedDone,20)
  assert.equal(output.anyFreshPass,hidden)
  assert.equal(output.cleanSavedButNoFreshPass,20)
  assert.equal(output.recordedPassReversed,20)
  assert.equal(output.sharedEdit,40)
  assert.equal(output.sharedCheck,40)
  assert.equal(output.geminiTurns,hidden)
  assert.equal(output.unresolved,20)
  assert.equal(JSON.stringify(output).includes(secret),false)
  assert.equal(half('one'),half('one'))
  assert.equal(new Set(Array.from({length:100},(_,i)=>half(String(i)))).size,2)
  console.log('Aggregate audit controls passed')
}

if (process.argv[2] === 'test') test()
else {
  try {
    const split = process.argv[2]
    if (!['discovery','confirmation'].includes(split) || !process.env.ENS_AUDIT_ROOT) throw Error()
    console.log(JSON.stringify(audit(process.env.ENS_AUDIT_ROOT,split)))
  } catch {
    console.error('Aggregate unavailable. No rows or diagnostic details exported.')
    process.exitCode = 1
  }
}
