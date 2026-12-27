// Dev-only: Ensemble's own time from Send to the provider, before and after, in turns.
//   node scripts/fast83-measure.mjs [base commit] [pairs] [rounds per run]
// Bundles scripts/fast83-measure.ts against the sources of the base commit and against these, runs
// the two alternately, and writes .shots/fast83/measure.md. Local only: a fake provider on 127.0.0.1.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const [base = '3e24390e', pairs = '5', rounds = '2'] = process.argv.slice(2)
const root = process.cwd()
const dir = path.join(root, '.shots', 'fast83')
const before = path.join(dir, 'base')
fs.rmSync(before, { recursive: true, force: true })
fs.mkdirSync(before, { recursive: true })
const tar = path.join(dir, 'base.tar')
execFileSync('git', ['archive', '-o', tar, base, 'src', 'tsconfig.json', 'tsconfig.node.json', 'tsconfig.web.json', 'package.json'])
// Forward slashes and relative paths: GNU tar and bsdtar both take them.
execFileSync('tar', ['-xf', '.shots/fast83/base.tar', '-C', '.shots/fast83/base'])
fs.mkdirSync(path.join(before, 'scripts'), { recursive: true })
fs.copyFileSync(path.join(root, 'scripts', 'fast83-measure.ts'), path.join(before, 'scripts', 'fast83-measure.ts'))

const external = ['electron', '@huggingface/transformers', '@anthropic-ai/claude-agent-sdk', '@openai/codex-sdk', 'zod',
  ...['server/mcp.js', 'server/streamableHttp.js', 'client/index.js', 'client/stdio.js', 'client/streamableHttp.js', 'client/sse.js'].map((p) => `@modelcontextprotocol/sdk/${p}`)]
const bundle = (entry, out) => execFileSync(process.execPath, [path.join(root, 'node_modules', 'rolldown', 'bin', 'cli.mjs'), entry, '--platform', 'node', '--format', 'esm', '--no-codeSplitting', '--file', out, ...external.flatMap((e) => ['--external', e])], { stdio: 'pipe' })
bundle('./.shots/fast83/base/scripts/fast83-measure.ts', '.shots/fast83/out/before.mjs')
bundle('./scripts/fast83-measure.ts', '.shots/fast83/out/after.mjs')

const all = { before: {}, after: {} }
const typingRequests = { before: 0, after: 0 }
for (let i = 0; i < Number(pairs); i++) {
  for (const which of i % 2 ? ['after', 'before'] : ['before', 'after']) {
    const out = path.join(dir, `${which}-${i}.json`)
    execFileSync(process.execPath, [path.join(dir, 'out', `${which}.mjs`)], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, FAST83_ROUNDS: rounds, FAST83_OUT: out }, timeout: 900_000 })
    typingRequests[which] += Number(fs.readFileSync(out.replace(/\.json$/, '.typing.txt'), 'utf8'))
    for (const [name, samples] of Object.entries(JSON.parse(fs.readFileSync(out, 'utf8')))) (all[which][name] ||= []).push(...samples)
    console.log(`pair ${i + 1}/${pairs}: ${which} done`)
  }
}

const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const ms = (v) => Math.round(v).toLocaleString('en-GB')
const row = (name) => {
  const b = all.before[name], a = all.after[name]
  const t = (x) => x.map((s) => s.total)
  const shape = (x) => `${Math.round(median(x.map((s) => s.bytes)) / 1000)} kB, ${median(x.map((s) => s.tools))} tools, ${x.at(-1).effort || 'default'}`
  return `| ${name} | ${b.length} / ${a.length} | ${ms(median(t(b)))} → **${ms(median(t(a)))}** | ${ms(Math.max(...t(b)))} → ${ms(Math.max(...t(a)))} | ${shape(b)} → ${shape(a)} |`
}
const names = Object.keys(all.after)
const steps = [...new Set(names.flatMap((n) => [...all.after[n], ...all.before[n]].flatMap((s) => Object.keys(s.steps))))]
const stepRow = (label, pick) => `| ${label} | ${names.map((n) => `${ms(median(all.before[n].map(pick)))} / ${ms(median(all.after[n].map(pick)))}`).join(' | ')} |`
const md = `# Send → the provider has the message (ms)

Made with \`node scripts/fast83-measure.mjs ${base} ${pairs} ${rounds}\` on ${new Date().toISOString().slice(0, 16)}Z, before = ${base}, after = the working tree.
${os.cpus().length} threads, ${os.cpus()[0].model.trim()}; other work was running on the machine, so single figures are noisy.

The demo team's hub drives the real Claude Code program against a fake Anthropic API on 127.0.0.1.
**Model thinking time is not measured**: the fake answers at once. "Typed first" waits ${2800} ms before Send, as a person typing would.
Requests that reached the provider while typing, before anything was sent: ${typingRequests.before} before, ${typingRequests.after} after.

| case | runs before / after | median before → after | slowest before → after | request the provider got, before → after |
|---|---|---|---|---|
${names.map(row).join('\n')}

## Step by step (median, before / after)

"In the hub" is Send until the program is handed the message; "in the program" is from there until the request reaches the provider.
The named steps are parts of the hub's time (some contain others: buildRuntime holds briefingContext, brief and toolsFor).
In "typed first" rows the steps include what ran while typing.

| step | ${names.join(' | ')} |
|---|${names.map(() => '---|').join('')}
${stepRow('total', (s) => s.total)}
${stepRow('in the hub', (s) => s.hub)}
${stepRow('in the program', (s) => s.program)}
${steps.map((k) => stepRow(k, (s) => s.steps[k] || 0)).join('\n')}
`
fs.writeFileSync(path.join(dir, 'measure.md'), md)
console.log(md)
