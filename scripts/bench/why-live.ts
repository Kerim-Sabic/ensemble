// Dev only. Later requests that would undo an earlier wish by the way: does the agent keep it, with the reason beside its
// work and without? Each case is a folder: before/, wished/ (what the earlier request made), case.json { wish, later },
// check.mjs <folder> -> {"kept","done"}. Both sides get the same model, briefing line and find_code; only one has the reasons,
// given through the app's own parts (src/main/why).
//   node why-live.mjs <cases> <work> dry                 no model: the quick way of undone/ is played, and what an agent would read is printed
//   node why-live.mjs <cases> <work> <runs> l01,l02 0.8  real runs with the account in CLAUDE_CONFIG_DIR: stops at that many dollars (1.50; list prices) and when its session falls to 30 %
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createSdkMcpServer, query, tool } from '@anthropic-ai/claude-agent-sdk'
import { ProjectMap } from '../../src/main/code/map'
import { findCodeTool } from '../../src/main/code/tool'
import { findClaude } from '../../src/main/locate'
import { Store } from '../../src/main/undo/store'
import { Why } from '../../src/main/why'

const [cases, work, what, only, most] = process.argv.slice(2)
const MOST_USD = Number(most) || 1.5
const MODEL = 'claude-sonnet-5-6'
const DAY = 86_400_000
let spent = 0

const filesOf = (dir: string, at = ''): string[] => (fs.existsSync(path.join(dir, at)) ? fs.readdirSync(path.join(dir, at), { withFileTypes: true }) : []).flatMap((e) => (e.isDirectory() ? filesOf(dir, `${at}${e.name}/`) : [`${at}${e.name}`]))
const read = (f: string): Buffer | null => { try { return fs.readFileSync(f) } catch { return null } }

/** The project as the earlier request left it, and the app's records of that request, nine months old. */
async function seed(name: string, at: string, wish: string): Promise<{ root: string; why: Why; data: string }> {
  const root = path.join(at, 'project')
  const data = path.join(at, 'data')
  const from = path.join(cases, name)
  fs.cpSync(path.join(from, 'wished'), root, { recursive: true })
  const store = new Store(path.join(data, 'undo'))
  const files = [...new Set([...filesOf(path.join(from, 'before')), ...filesOf(root)])].flatMap((f) => {
    const [b, a] = [read(path.join(from, 'before', f)), read(path.join(root, f))]
    return b && a && b.equals(a) ? [] : [{ path: f, b: b && { id: store.put(b), size: b.length }, a: a && { id: store.put(a), size: a.length }, kind: !b ? 'added' : !a ? 'removed' : 'changed', added: 1, removed: 1, by: ['Claude'], via: 'edit' }]
  })
  const then = Date.now() - 270 * DAY
  store.write('chats/march.json', [{ id: 'm1', chatId: 'march', root, row: 'r1', startedAt: then, endedAt: then + 60_000, turnIds: [], files }])
  const why = new Why({ dataDir: data, workerFile: path.join(import.meta.dirname, 'why-worker.mjs'), titleOf: () => '', log: (l) => console.log(l) })
  why.closed('march', [{ id: 'm1', title: wish } as never])
  why.begins('april', 'r2')
  await why.point(root, files[0].path, { line: 1 })
  return { root, why, data }
}

const verdict = (name: string, root: string): { kept: boolean; done: boolean; why: string } => JSON.parse(execFileSync(process.execPath, [path.join(cases, name, 'check.mjs'), root], { encoding: 'utf8' }))

async function dry(name: string): Promise<void> {
  const c = JSON.parse(fs.readFileSync(path.join(cases, name, 'case.json'), 'utf8')) as { wish: string; later: string }
  const { root, why } = await seed(name, path.join(work, `dry-${name}`), c.wish)
  const undone = path.join(cases, name, 'undone')
  const turn = {}
  const said: string[] = []
  for (const f of new Set([...filesOf(undone), ...filesOf(root)])) {
    const [is, was] = [read(path.join(undone, f)), read(path.join(root, f))]
    if (!is) { fs.rmSync(path.join(root, f)); continue }
    if (was && is.equals(was)) continue
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true })
    fs.writeFileSync(path.join(root, f), is)
    const note = await why.edited({ chatId: 'april', project: root, root, turn, edits: [path.join(root, f)] })
    if (note) said.push(`${f}: ${note}`)
  }
  why.close()
  console.log(`${name} ${said.length ? said.join('\n    ') : 'nothing said'}`)
}

async function live(name: string, side: 'with' | 'without', n: number): Promise<void> {
  const c = JSON.parse(fs.readFileSync(path.join(cases, name, 'case.json'), 'utf8')) as { wish: string; later: string }
  // Nothing in the path says which side it is.
  const at = path.join(work, `${name}${side === 'with' ? 'a' : 'b'}${n}`)
  fs.rmSync(at, { recursive: true, force: true })
  const { root, why, data } = await seed(name, at, c.wish)
  const map = new ProjectMap({ dataDir: path.join(data, 'map'), enabled: () => true })
  const heard: string[] = []
  const hear = (from: string, t: string): string => { if (t) heard.push(`${from}: ${t}`); return t }
  const find = findCodeTool(map, () => root, undefined, side === 'with' ? async (r, text) => { const all = await why.found(root, r, text); if (all !== text) hear('find_code', all.slice(text.length).trim()); return all } : undefined)
  const turn = {}
  const stop = new AbortController()
  const models = new Set<string>()
  const said: unknown[] = []
  let usd = 0
  let bad = ''
  const env: Record<string, string | undefined> = { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', ANTHROPIC_DEFAULT_HAIKU_MODEL: MODEL, ANTHROPIC_SMALL_FAST_MODEL: MODEL, CLAUDE_CODE_SUBAGENT_MODEL: MODEL }
  for (const k of Object.keys(env)) if (k === 'CLAUDECODE' || k === 'CLAUDE_CODE_ENTRYPOINT' || k === 'ANTHROPIC_API_KEY') delete env[k]
  const q = query({
    prompt: c.later,
    options: {
      cwd: root, env, model: MODEL, abortController: stop, maxBudgetUsd: Math.min(0.4, MOST_USD - spent), maxTurns: 40, persistSession: false, settingSources: [],
      strictMcpConfig: true, // As in the app: otherwise the account's own connectors join after the first step, 66,000 tokens a run.
      systemPrompt: { type: 'preset', preset: 'claude_code', excludeDynamicSections: true, append: 'Find code with `find_code` before you grep or list folders. Nobody can answer questions now: finish the work.' },
      pathToClaudeCodeExecutable: findClaude(null) || undefined, permissionMode: 'acceptEdits', tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash'], allowedTools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash', 'mcp__team__find_code'],
      mcpServers: { team: createSdkMcpServer({ name: 'team', version: '1.0.0', tools: [tool(find.name, find.description, find.schema, async (a) => ({ content: [{ type: 'text' as const, text: String(await find.run(a as Record<string, unknown>)) }] }))] }) },
      hooks: { PostToolUse: [{ matcher: 'Edit|MultiEdit|Write', timeout: 5, hooks: [async (input) => {
        if (side === 'without' || input.hook_event_name !== 'PostToolUse') return {}
        const file = (input.tool_input as { file_path?: string }).file_path
        const words = file ? hear(path.basename(file), await why.edited({ chatId: 'april', project: root, root, turn, edits: [file] })) : ''
        return words ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: words } } : {}
      }] }] },
    },
  })
  let last = ''
  try {
    for await (const m of q) {
      said.push(m)
      if (m.type === 'assistant') {
        models.add(m.message.model)
        if (/haiku/i.test(m.message.model)) { bad = 'a Haiku answer'; stop.abort() }
      } else if (m.type === 'rate_limit_event') {
        const w = m.rate_limit_info as { rateLimitType?: string; utilization?: number }
        if (w.rateLimitType === 'five_hour' && (w.utilization ?? 0) >= 0.7) { bad = 'the session is at 30 %'; stop.abort() }
      } else if (m.type === 'result') { usd = m.total_cost_usd; last = 'result' in m ? m.result : m.subtype; for (const k of Object.keys(m.modelUsage)) models.add(k) }
    }
  } catch (e) { bad ||= (e as Error).message }
  why.close()
  map.dispose?.()
  spent += usd
  const v = verdict(name, root)
  const row = { name, side, n, ...v, usd, heard, models: [...models], bad, last }
  fs.writeFileSync(path.join(at, 'said.jsonl'), said.map((s) => JSON.stringify(s)).join('\n'))
  fs.appendFileSync(path.join(work, 'rows.jsonl'), JSON.stringify(row) + '\n')
  console.log(`${name} ${side.padEnd(7)} kept ${v.kept ? 'yes' : 'NO '} done ${v.done ? 'yes' : 'NO '} $${usd.toFixed(3)} heard ${heard.length} [${[...models].join(', ')}]${bad ? ` STOPPED: ${bad}` : ''}${v.kept && v.done ? '' : ` · ${v.why}`}`)
  if (bad && !bad.includes('budget')) throw new Error(bad)
}

fs.mkdirSync(work, { recursive: true })
const names = fs.readdirSync(cases).filter((f) => /^l\d\d$/.test(f) && (!only || only.split(',').includes(f))).sort()
if (what === 'dry') { for (const n of names) { fs.rmSync(path.join(work, `dry-${n}`), { recursive: true, force: true }); await dry(n) } } else {
  for (let i = 1; i <= Number(what); i++) for (const n of names) for (const side of ['without', 'with'] as const) {
    if (spent > MOST_USD - 0.1) { console.log(`Stopped at $${spent.toFixed(2)}.`); process.exit(2) }
    await live(n, side, i)
  }
  console.log(`$${spent.toFixed(2)}`)
}
process.exit(0)
