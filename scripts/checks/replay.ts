// The replay harness (scripts/replay), end to end and free: a made-up Ensemble data folder and
// git repository, extraction, an A/B run of the scripted demo team in alternating order, the
// harness's own rerun of each check, a scripted blind checker, and the Markdown report.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import type { Ctx } from './ctx'
import type { Chat } from '../../src/shared/types'
import { cleanCheck, extract, splitShell } from '../replay/extract'
import { runAttempt, fromTranscripts, projectDirName, transcriptsFor } from '../replay/attempt'
import { allTasks, arithmetic, parityReport, score, promptFor, tasks } from '../replay/parity'
import { abRun } from '../replay/ab'
import { median, paired, readResults, reportMarkdown, summarize, wilson } from '../replay/stats'
import type { ReplayCase, ReplaySet } from '../replay/types'
import { CHECKER, readVerdict } from '../../src/main/autopilot'

const GIT_ENV = { ...process.env, GIT_AUTHOR_NAME: 'Replay', GIT_AUTHOR_EMAIL: 'replay@example.invalid', GIT_COMMITTER_NAME: 'Replay', GIT_COMMITTER_EMAIL: 'replay@example.invalid' }
const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: GIT_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

export default async function (c: Ctx): Promise<void> {
  const { check, same, hub } = c

  // ───────────── reading the agents' commands ─────────────
  same('replay: a shell line splits at separators, never inside quotes', splitShell('cd app && grep -n "a|b" x.ts | head; npm test'), ['cd app', 'grep -n "a|b" x.ts', 'head', 'npm test'])
  same('replay: an open quote is not a line the harness can read', splitShell('echo "unterminated'), null)
  same('replay: the check inside a command, with its folder, and with timeouts and redirections taken off', cleanCheck('cd web && timeout 590 npm run build > /tmp/b.log 2>&1; echo $?'), { dir: 'web', command: 'npm run build', kind: 'Build' })
  same('replay: Git Bash paths become Windows paths', cleanCheck('cd /c/Users/x/app && pnpm typecheck')?.dir, 'C:/Users/x/app')
  same('replay: edits, $(…), quoted words that look like a runner, and absolute output paths are not rerunnable', [cleanCheck('sed -i "s/a/b/" x.ts && sed -n 1,3p x.ts'), cleanCheck('npx tsc $(cat files)'), cleanCheck('grep -n "Make a small tool" x.ts'), cleanCheck('npm run build -- --outDir /c/Users/x/out')], [null, null, null, null])

  // ───────────── the statistics ─────────────
  const w = wilson(5, 10)
  check('replay: Wilson interval for 5 of 10 is about 24% to 76%', Math.abs(w[0] - 0.2366) < 0.002 && Math.abs(w[1] - 0.7634) < 0.002, JSON.stringify(w))
  same('replay: medians', [median([3, 1, 2]), median([4, 1, 2, 3]), median([])], [2, 2.5, 0])

  // ───────────── a made-up data folder and repository ─────────────
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'replay-check-'))
  const proj = path.join(root, 'proj')
  fs.mkdirSync(proj)
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'proj', private: true, scripts: { test: 'node check.js' } }))
  fs.writeFileSync(path.join(proj, 'check.js'), "process.exit(require('fs').existsSync('done.txt') ? 0 : 1)\n")
  git(proj, 'init', '-q')
  git(proj, 'add', '.')
  git(proj, 'commit', '-q', '-m', 'start')
  const commit = git(proj, 'rev-parse', 'HEAD').trim()
  const data = path.join(root, 'data')
  const later = Date.now() + 5_000
  const chats = [
    { id: 'c1', title: 'Proj work', cwd: root },
    { id: 'c2', title: 'No repo', cwd: path.join(root, 'nogit') },
  ]
  fs.mkdirSync(path.join(root, 'nogit'))
  fs.mkdirSync(path.join(data, 'chats', 'c1'), { recursive: true })
  fs.mkdirSync(path.join(data, 'chats', 'c2'), { recursive: true })
  fs.writeFileSync(path.join(data, 'chats.json'), JSON.stringify(chats))
  const task = (id: string, brief: string, status = 'done', to = 'mate'): Record<string, unknown> => ({ id, title: `Task ${id}`, brief, from: 'lead', to, status, createdAt: later, startedAt: later, finishedAt: later + 60_000 })
  fs.writeFileSync(
    path.join(data, 'chats', 'c1', 'tasks.json'),
    JSON.stringify([task('t1', 'Make the test pass by adding done.txt.'), task('t2', 'Make the test pass by adding done.txt.'), task('t3', 'Tidy the readme.', 'done', 'writer'), task('t4', 'Edit with sed.', 'done', 'sedder'), task('t5', 'Stopped early.', 'cancelled')]),
  )
  fs.writeFileSync(path.join(data, 'chats', 'c2', 'tasks.json'), JSON.stringify([task('t6', 'Somewhere without git.', 'done', 'other')]))
  const tool = (agent: string, ts: number, command: string, passed: boolean): string => JSON.stringify({ t: 'tool', ts, agent, id: `x${ts}`, name: 'Bash', input: command, ok: true, command, run: { what: 'Tests', passed } })
  fs.writeFileSync(
    path.join(data, 'chats', 'c1', 'trace.jsonl'),
    [tool('mate', later + 1000, 'cd proj && npm test', false), tool('mate', later + 2000, 'cd proj && npm test 2>&1 | tail -5', true), tool('nobody', later + 3000, 'cd proj && npm test', true), JSON.stringify({ t: 'tool', ts: later + 4000, agent: 'sedder', id: 'y', name: 'Bash', input: 'x', ok: true, command: 'sed -i s/a/b/ x && npx tsc $(ls)', run: { what: 'Type check', passed: true } })].join('\n'),
  )
  fs.writeFileSync(path.join(data, 'chats', 'c2', 'trace.jsonl'), tool('other', later + 1000, 'npm test', true))
  const set = extract(data)
  same('replay: of six tasks, one qualifies (its duplicate, the unfinished, the uncheckable and the one without git do not)', [set.looked, set.qualified, set.cases[0]?.check.command, set.cases[0]?.subdir, set.cases[0]?.commit === commit], [6, 1, 'npm test', '', true])
  same('replay: why the others were left out', set.rejected, { duplicate: 1, 'no passing check in its own run': 1, 'check not rerunnable (pipes, scripts or no runner)': 1, 'not finished': 1, 'no git repository': 1 })

  // ───────────── an A/B run on the demo team, in alternating order ─────────────
  const pass: ReplayCase = { ...set.cases[0], id: 'r-pass', title: 'Already passing', check: { kind: 'Tests', command: 'node -e "process.exit(0)"', original: '' } }
  const fail: ReplayCase = { ...set.cases[0], id: 'r-fail', title: 'Never passes', check: { kind: 'Tests', command: 'node -e "process.exit(3)"', original: '' } }
  const casesFile = path.join(root, 'cases.json')
  fs.writeFileSync(casesFile, JSON.stringify({ ...set, cases: [pass, fail] } satisfies ReplaySet))
  const out = path.join(root, 'results.jsonl')
  const asked: string[] = []
  const order: string[] = []
  const h = hub as unknown as Record<string, unknown>
  const config = { cases: casesFile, out: path.join(root, 'invalid.jsonl'), trials: 1, minutes: 1, harness: process.cwd(), arms: ['A', 'B'].map(label => ({ label, dir: root })) }
  for (const [kind, line] of [['missing', ''], ['misattributed', '{"arm":"B","caseId":"r-pass","verified":true}'], ['duplicate', '{}\n{}']]) {
    let rejected = false
    try {
      const out = path.join(root, kind + '.jsonl')
      await abRun({ ...config, out, runOne: async () => { if (line) fs.appendFileSync(out, line + '\n') } })
    } catch (e) { rejected = /No result|Wrong result|JSON/.test(String(e)) }
    check('replay: refuses ' + kind + ' output instead of reporting partial results', rejected)
  }
  for (const task of tasks) for (const provider of ['chatgpt', 'claude'] as const) {
    const auto = promptFor(task.id, provider, true)
    const native = promptFor(task.id, provider, false)
    const array = task.id === 'timeline' || task.id === 'inventory'
    check('parity: preserves the whole request with only a brief array hint where needed, ' + provider + ' ' + task.id, auto.system === '' && auto.text.endsWith(native.text) && (array ? auto.text.startsWith('Return the JSON array') && auto.text.length - native.text.length <= 70 : auto.text === native.text))
  }
  for (const task of allTasks) {
    const auto = promptFor(task.id, 'chatgpt', true, true)
    const native = promptFor(task.id, 'chatgpt', false, true)
    const effort = ['release', 'proof'].includes(task.id) ? 'medium' : 'high'
    check('parity: matched effort with unmodified user text, ' + task.id, auto.effort === effort && native.effort === effort && auto.text.endsWith(native.text) && promptFor(task.id, 'claude', true, true).effort === 'medium')
  }
  const answers = [[45, 0], ['00:14', 32, 26], [91, 17, 74], { total: 615, held: 80, available: 535 }, [2, 5, 40], { onTime: 2, parcels: 4, percent: 50 }]
  check('parity: additional calculations accept exact answers and reject a wrong shape', arithmetic.every((t, i) => score(t.id, JSON.stringify(answers[i])) && !score(t.id, '[]')))
  const samples = ['sonnet', 'gpt-6-luna'].flatMap(model => [false, true].map(auto => JSON.stringify({
    model, provider: model === 'sonnet' ? 'claude' : 'chatgpt', auto, pass: auto, id: 'proof', tokens: 12, chars: 25, ms: 123, output: 4,
  })))
  const report = parityReport(samples.join('\n'), ['proof'])
  check('parity: native and Auto scores stay separate', report.includes('Native | 0/1') && report.includes('Auto | 1/1'))
  check('parity: reports overhead against the same model and task count', report.includes('sonnet | Auto minus Native | +0 input tokens across 1 task'))
  for (const bad of [samples.slice(1), [...samples, samples[0]], samples.slice(0, 2), [JSON.stringify({ ...JSON.parse(samples[0]), effort: 'high' }), ...samples.slice(1)]]) {
    let rejected = false
    try { parityReport(bad.join('\n'), ['proof']) } catch { rejected = true }
    check('parity: rejects incomplete pairs, duplicate results, mismatched effort or missing providers', rejected)
  }
  check('parity: checks actual patch effect', score('release', '[{"op":"replace","path":"/jobs/arm/required","value":true},{"op":"replace","path":"/jobs/intel/required","value":true},{"op":"replace","path":"/publish/draft","value":true},{"op":"replace","path":"/publish/needs","value":["win","arm","intel"]}]') && !score('release', '[]') && !score('release', '[{"op":"remove","path":"/jobs"}]'))
  check('parity: rejects prose or wrong types', !score('timeline', 'Result: ["10:20",25,4]') && !score('timeline', '["10:20","25",4]') && score('timeline', '["10:20",25,4]'))
  await abRun({
    cases: casesFile,
    out,
    arms: [
      { label: 'Alpha', dir: root },
      { label: 'Beta', dir: root },
    ],
    trials: 2,
    minutes: 2,
    harness: process.cwd(),
    runOne: async (arm, args) => {
      const get = (k: string): string => args[args.indexOf(`--${k}`) + 1]
      const one = [pass, fail].find((x) => x.id === get('id'))!
      order.push(`${get('trial')}:${one.id}:${arm.label}`)
      const attempt = await runAttempt(hub as never, one, {
        arm: arm.label,
        trial: Number(get('trial')),
        order: Number(get('order')),
        workRoot: path.join(root, 'trees'),
        minutes: 2,
        checkMinutes: 1,
        checker: CHECKER,
        readVerdict,
        // The scripted blind checker: it sees what the harness recorded, never the arm.
        judge: async (system, prompt) => {
          asked.push(prompt)
          return system === CHECKER && /exit 0\./.test(prompt) ? '{"met": true, "why": "the check passes"}' : '{"met": false, "why": "the check fails"}'
        },
        sessionsOf: (chatId) => ((h.chats as Map<string, Chat>).get(chatId)?.sessions || {}),
      })
      fs.appendFileSync(out, `${JSON.stringify(attempt)}\n`)
    },
  })
  const all = readResults(out)
  same('replay: 2 cases × 2 trials × 2 arms, the first arm alternating', [all.length, order.join(' ')], [8, '0:r-pass:Alpha 0:r-pass:Beta 0:r-fail:Beta 0:r-fail:Alpha 1:r-pass:Beta 1:r-pass:Alpha 1:r-fail:Alpha 1:r-fail:Beta'])
  check('replay: no attempt went wrong', all.every((a) => !a.error), all.map((a) => a.error).filter(Boolean).join('; '))
  same('replay: verified only where the harness\'s own rerun passed and the checker agreed', all.map((a) => `${a.caseId}:${a.verified}`).sort(), ['r-fail:false', 'r-fail:false', 'r-fail:false', 'r-fail:false', 'r-pass:true', 'r-pass:true', 'r-pass:true', 'r-pass:true'])
  check('replay: a check that passed before any work is flagged', all.filter((a) => a.caseId === 'r-pass').every((a) => a.alreadyPassing === true) && all.filter((a) => a.caseId === 'r-fail').every((a) => a.alreadyPassing === false))
  check('replay: the blind checker is told the brief, the change and the check, never the arm', asked.length === 8 && asked.every((p) => /The goal: Make the test pass/.test(p) && /The harness ran/.test(p) && !/Alpha|Beta/.test(p)))
  check('replay: every attempt carries the turns, tokens and cost of the demo team (from Ensemble\'s own turn records)', all.every((a) => a.usage.from === 'ensemble' && a.usage.turns >= 1 && a.usage.output > 0 && a.usage.usd > 0), JSON.stringify(all[0]?.usage))
  check('replay: worktrees are cleaned up after each attempt', !fs.existsSync(path.join(root, 'trees')) || fs.readdirSync(path.join(root, 'trees')).length === 0)
  const A = summarize(all, 'Alpha')
  same('replay: per arm, 2 verified of 4, at a cost', [A.verified, A.attempts, A.rate, A.usd > 0, A.costPerSuccess !== null && A.costPerSuccess > 0, Number.isFinite(A.perDollar) && A.perDollar > 0], [2, 4, 0.5, true, true, true])
  const p = paired(all, 'Alpha', 'Beta')
  same('replay: the paired comparison covers both cases and finds the same success rate', [p.cases, p.rateDiff], [2, 0])
  const md = reportMarkdown(all, { cases: [pass, fail], title: 'Demo replay' })
  check('replay: the report is Markdown with the table, intervals, the paired line and the per-case rows', /^## Demo replay/.test(md) && /\| Arm \| Verified \/ attempts \| Success rate \(95% CI\)/.test(md) && /\| Alpha \| 2 \/ 4 \| 50% \(/.test(md) && /paired over the 2 cases/.test(md) && /passed before any work/.test(md) && /\| Already passing \|/.test(md), md.slice(0, 600))

  // ───────────── the transcript fallback, for builds without cost logging ─────────────
  const conf = path.join(root, 'claude-config')
  fs.mkdirSync(path.join(conf, 'projects', 'C--x'), { recursive: true })
  const msg = (id: string, model: string, u: Record<string, number>): string => JSON.stringify({ type: 'assistant', message: { id, model, usage: u } })
  fs.writeFileSync(
    path.join(conf, 'projects', 'C--x', 'sess-1.jsonl'),
    [msg('m1', 'claude-sonnet-5-5', { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 100_000, output_tokens: 1000 }), msg('m1', 'claude-sonnet-5-5', { input_tokens: 1000, cache_creation_input_tokens: 0, cache_read_input_tokens: 100_000, output_tokens: 1000 }), msg('m2', 'mystery-model', { input_tokens: 5, output_tokens: 5 })].join('\n'),
  )
  const t = fromTranscripts([path.join(conf, 'projects', 'C--x', 'sess-1.jsonl')], 1)
  // The attempt's own worktree folder names its project folder, sub-agents' files included; another folder's files are not taken.
  const work = path.join(root, 'tree-xyz')
  fs.mkdirSync(path.join(conf, 'projects', projectDirName(work), 'subagents'), { recursive: true })
  fs.writeFileSync(path.join(conf, 'projects', projectDirName(work), 'main.jsonl'), '')
  fs.writeFileSync(path.join(conf, 'projects', projectDirName(work), 'subagents', 'helper.jsonl'), '')
  same('replay: an attempt is measured from the transcripts of its own worktree only', transcriptsFor([conf, conf], work).map((f) => path.basename(f)).sort(), ['helper.jsonl', 'main.jsonl'])
  // Sonnet 5.5: 1,000 × $2 + 100,000 × $0.10 + 1,000 × $10 per million = $0.022.
  same('replay: transcripts are read once per message and priced from the list, an unknown model counted as unpriced', [t.from, t.input, t.cacheRead, t.output, Math.round(t.usd * 1e6) / 1e6, t.unpriced], ['transcripts', 1005, 100_000, 1005, 0.022, 1])

  fs.rmSync(root, { recursive: true, force: true })
}
