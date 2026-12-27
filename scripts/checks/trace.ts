import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { TRACE_KEEP_FILES, Tracer } from '../../src/main/trace'
import { admitted, commandOf, doubtsOf, evidenceLine, evidenceOf, evidenceShown, evidenceStamp, evidenceWanted, exitOf, factsOf, gapsIn, goalEvidence, inputLine, pathsOf, proofOf, redact, replySpan, runOf, runPassed, runSummary, runVerdict, type TraceRecord } from '../../src/shared/trace'
import type { Chat, Item } from '../../src/shared/types'
import { JOIN_NOTE } from '../../src/shared/join'

// The execution trace and the evidence drawn from it.
export default async function (c: Ctx): Promise<void> {
  const { check, same } = c

  // ----- reading a step -----
  same('test, build, lint and type-check runs are told from the command', [runOf('pnpm test'), runOf('npx vitest run src/api'), runOf('pytest -q'), runOf('cargo test --all'), runOf('npm run build'), runOf('npx tsc --noEmit -p tsconfig.json'), runOf('pnpm lint'), runOf('git status'), runOf('cat vitest.config.ts'), runOf('ls && pnpm auto-test')], ['Tests', 'Tests', 'Tests', 'Tests', 'Build', 'Type check', 'Lint', null, null, 'Tests'])
  same('the line that says how a run went', [runSummary('RUN v2\n ✓ a\n Tests  14 passed (14)\n Duration 2s'), runSummary('...\nFound 3 errors in 2 files.'), runSummary('hello\nworld')], ['Tests  14 passed (14)', 'Found 3 errors in 2 files.', undefined])
  const secret = redact('curl -H "Authorization: Bearer abcdef0123456789abcdef" https://x.test?api_key=sk-live-AAAABBBBCCCCDDDDEEEE && export GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123 PASSWORD="hunter two" name=Ada')
  check('keys, tokens and passwords never reach the trace', !/abcdef0123456789abcdef|sk-live|ghp_abc|hunter two/.test(secret) && /name=Ada/.test(secret) && /\[hidden\]/.test(secret), secret)
  same('branch names and paths made of words stay readable', [redact('git switch -c fix/issue-142-annual-toggle-shows-monthly-prices-after'), redact('git push origin feature/utf8-decoding-breaks-on-windows-11-and-v2')], ['git switch -c fix/issue-142-annual-toggle-shows-monthly-prices-after', 'git push origin feature/utf8-decoding-breaks-on-windows-11-and-v2'])
  same('but keys split by separators are still hidden', [redact('token aB3dEf9GhIj2KlMnOp4QrStUvWx/Yz5aBcDeF7gHiJkLmN+oP8q'), redact('id 9f8a7b6c-5d4e3f2a-1b0c9d8e-7f6a5b4c-3d2e1f0a'), redact('ref a1b2c3d4e5-f6a7b8c9d0-e1f2a3b4c5-d6e7f8a9b0')], ['token [hidden]', 'id [hidden]', 'ref [hidden]'])
  check('a long key-shaped string is hidden, ordinary words are not', redact('key 9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e and a perfectly ordinary sentence about internationalization') === 'key [hidden] and a perfectly ordinary sentence about internationalization')
  same('a step in one line', inputLine('Edit', { file_path: 'src/a.ts', old_string: 'x'.repeat(500), new_string: 'y' }), 'src/a.ts')
  same('commands and files of a step', [commandOf('Bash', { command: ' pnpm  test ' }), commandOf('Read', { command: 'x' }), pathsOf('Write', { file_path: 'a.ts' }), pathsOf('FileChange', { changes: [{ path: 'b.ts' }, { path: 'c.ts' }] }), pathsOf('Read', { file_path: 'a.ts' })], ['pnpm test', undefined, ['a.ts'], ['b.ts', 'c.ts'], []])
  same('what a reply admits it did not check', admitted('Done. **Checked:** tests pass. **Not checked:** how it looks on a phone. It should now work in Safari too.'), ['how it looks on a phone', 'It should now work in Safari too'])
  same('"Not checked: nothing" admits nothing', admitted('Checked: everything. Not checked: nothing.'), [])

  // ----- the four lists, from records made by hand -----
  const t0 = 1_000_000
  const rec: TraceRecord[] = [
    { t: 'turn-start', ts: t0, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude', model: 'claude-opus-5-5' },
    { t: 'tool', ts: t0 + 10, agent: 'lead', id: 'a', name: 'Write', input: 'src/pay.ts', ok: true, paths: ['src/pay.ts'], hashes: ['aaaa'] },
    { t: 'tool', ts: t0 + 20, agent: 'lead', id: 'b', name: 'Bash', input: 'pnpm test', ok: false, command: 'pnpm test', run: { what: 'Tests', passed: false, summary: '2 failed' }, tail: '2 failed' },
    { t: 'tool', ts: t0 + 30, agent: 'bob', id: 'c', name: 'Edit', input: 'src/pay.ts', ok: true, paths: ['src\\pay.ts'], hashes: ['bbbb'] },
    // A step is recorded when it ends (ts = start + ms): this run began after Bob's edit at +30.
    { t: 'tool', ts: t0 + 40, agent: 'lead', id: 'd', name: 'Bash', input: 'pnpm test', ok: true, command: 'pnpm test', ms: 9, run: { what: 'Tests', passed: true, summary: '14 passed' } },
    { t: 'tool', ts: t0 + 50, agent: 'lead', id: 'e', name: 'Bash', input: 'curl https://api.test/health', ok: false, command: 'curl https://api.test/health', tail: 'could not resolve host' },
    { t: 'tool', ts: t0 + 55, agent: 'lead', id: 'f', name: 'WebFetch', input: 'https://docs.test', ok: false, tail: 'timed out' },
    { t: 'task', ts: t0 + 56, id: 't1', from: 'lead', to: 'bob', title: 'Review the checkout flow', status: 'failed' },
    { t: 'turn-end', ts: t0 + 60, agent: 'lead', item: 'e1', status: 'done', model: 'claude-opus-5-5', said: 'All in. Not checked: the webhook against the live provider.' },
    { t: 'tool', ts: t0 + 70, agent: 'lead', id: 'g', name: 'Write', input: 'later.ts', ok: true, paths: ['later.ts'] },
  ]
  const span = replySpan(rec, 'lead', 'e1')
  same('a reply covers the work since the message it answers', span, { from: t0, to: t0 + 60, own: false })
  const taskTurns: TraceRecord[] = [
    { t: 'turn-start', ts: 10, agent: 'bob', name: 'Bob', depth: 1, kind: 'task', task: 't1', permission: 'auto', provider: 'claude' },
    { t: 'turn-end', ts: 20, agent: 'bob', item: 'b1', status: 'done' },
    { t: 'turn-start', ts: 30, agent: 'bob', name: 'Bob', depth: 1, kind: 'task', task: 't2', permission: 'auto', provider: 'claude' },
    { t: 'turn-start', ts: 40, agent: 'bob', name: 'Bob', depth: 1, kind: 'team', permission: 'auto', provider: 'claude' },
    { t: 'turn-end', ts: 50, agent: 'bob', item: 'b2', status: 'done' },
  ]
  same('the reply of a teammate covers its task, with the reports that came in, and no earlier task', replySpan(taskTurns, 'bob', 'b2'), { from: 30, to: 50, own: true })
  const ev = evidenceOf(rec, t0, t0 + 60, (id) => (id === 'lead' ? 'Main' : 'Bob'))
  same('changed: one file, edited twice, by both, with its last hash', ev.changed, [{ path: 'src/pay.ts', edits: 2, by: ['Main', 'Bob'], hash: 'bbbb' }])
  same('ran: every command in order with how it ended', ev.ran.map((r) => `${r.command}:${r.ok}`), ['pnpm test:false', 'pnpm test:true', 'curl https://api.test/health:false'])
  same('passed: only the run that was seen to pass, with its own summary', ev.passed.map((p) => `${p.what} (${p.detail})`), ['Tests passed (14 passed)'])
  const unc = ev.uncertain.map((u) => u.what)
  check('uncertain: the failed command that was never put right', unc.some((u) => u.startsWith('A command failed: curl')), unc.join(' | '))
  check('uncertain: the failed step, the task that did not finish, and what the reply admits', unc.some((u) => u.startsWith('A step failed: Reading docs.test')) && unc.includes('"Review the checkout flow" did not finish (Bob)') && ev.uncertain.some((u) => u.what === 'The reply says' && /webhook/.test(u.detail || '')), unc.join(' | '))
  check('a test run that failed and then passed is not held against the result', !unc.some((u) => /Tests failed/.test(u)))
  same('what happened after the reply is not counted', ev.changed.some((x) => x.path === 'later.ts'), false)
  const stale = evidenceOf([...rec.slice(0, 5), { t: 'tool', ts: t0 + 45, agent: 'lead', id: 'h', name: 'Edit', input: 'src/pay.ts', ok: true, paths: ['src/pay.ts'] }], t0, t0 + 60)
  check('a change after the last passing run is called out', stale.uncertain.some((u) => u.what === 'Files changed after the last tests run'))
  const bare = evidenceOf(rec.slice(0, 2), t0, t0 + 15)
  check('changes with no run at all are called out', bare.uncertain.some((u) => u.what.startsWith('Files changed, and no test')))
  same('the one-line summary', evidenceLine(ev), '1 task not finished · 1 thing not verified · tests passed · 1 file changed')
  check('a look at a server or a page that failed stays in the record, and is no doubt about the work', ev.uncertain.filter((u) => u.minor).map((u) => u.what.slice(0, 16)).join('|') === 'A command failed|A step failed: R', JSON.stringify(ev.uncertain))
  same('in words: what was left unfinished first, then what the reply admits', doubtsOf(ev).map((d) => `${d.kind}: ${d.text.slice(0, 44)}`), ['unfinished: “Review the checkout flow” (Bob)', 'said: the webhook against the live provider'])
  same('nothing to show gives an empty line', evidenceLine(evidenceOf([], 0, 1)), '')
  const goal = evidenceOf([{ t: 'auto', ts: 5, agent: 'lead', of: 'goal', event: 'check', title: 'Check 1', text: 'No test run shown.' }, { t: 'auto', ts: 9, agent: 'lead', of: 'goal', event: 'met', title: 'Goal met', text: 'Tests pass.' }], 0, 10)
  check('a goal that is met clears the checker\'s earlier objection', goal.passed.some((p) => p.what === 'The goal was checked and is met') && !goal.uncertain.length, JSON.stringify(goal.uncertain))

  // ----- what a check run really showed: no pass that could not have failed -----
  same('a run\'s exit is its own, hidden by a pipe, or masked', [exitOf('pnpm test'), exitOf('cd web && pnpm test'), exitOf('pnpm test 2>&1 | tail -20'), exitOf('pnpm test | Select-Object -Last 20'), exitOf('set -o pipefail; pnpm test | tee out.log'), exitOf('pnpm test || true'), exitOf('npx vitest run; echo done'), exitOf('pnpm test && echo ok')], ['direct', 'direct', 'piped', 'piped', 'direct', 'masked', 'masked', 'direct'])
  same('only an enabled pipefail setting in the same shell counts', [
    'set -euo pipefail; pnpm test | tee result', 'set +o pipefail; pnpm test | tee result',
    'set -o pipefail; set +o pipefail; pnpm test | tee result', 'pnpm test | tee pipefail.txt',
    'echo "set -o pipefail"; pnpm test | tee result', 'set -o pipefail; bash -c "pnpm test | tail"',
  ].map(exitOf), ['direct', 'piped', 'piped', 'piped', 'piped', 'piped'])
  same('optional commands need evidence they ran', [
    runVerdict('true || pnpm test', true), runVerdict('test -f marker || pytest -q', true),
    runVerdict('npm run test --if-present', true), runVerdict('pnpm --if-present test', true, '3 passed'),
    runVerdict('pnpm --filter missing test', true, runSummary('No projects matched the filters in "app"')),
    runVerdict('pnpm install && pnpm test || echo "4 passed"', true, '4 passed'),
    runVerdict('npm test --if-present', true, '3 failed'),
  ].map(v => v.state), ['unknown', 'unknown', 'unknown', 'passed', 'unknown', 'unknown', 'failed'])
  same('verdicts: a real pass, a real failure, and the false passes', [
    runVerdict('pnpm test', true, 'Tests  14 passed (14)').state,
    runVerdict('pnpm test', false, '2 failed').state,
    runVerdict('pnpm test 2>&1 | tail -20', true).state,
    runVerdict('pnpm test 2>&1 | tail -20', true, 'Tests  14 passed (14)').state,
    runVerdict('pnpm test 2>&1 | tail -20', true, 'Tests  2 failed | 12 passed (14)').state,
    runVerdict('pnpm test || true', true).state,
    runVerdict('pnpm test || true', true, '3 failed').state,
    runVerdict('npx vitest run; echo done', true).state,
    runVerdict('npx vitest run', true, 'Tests  3 failed | 11 passed (14)').state,
    runVerdict('pytest', true, 'no tests ran in 0.01s').state,
    runVerdict('npx jest --listTests', true).state,
    runVerdict('pnpm build --dry-run', true).state,
    runVerdict('set -o pipefail; pnpm test | tee out.log', true).state,
  ], ['passed', 'failed', 'unknown', 'passed', 'failed', 'unknown', 'failed', 'unknown', 'failed', 'unknown', 'not-run', 'not-run', 'passed'])
  check('a contradiction is said in words: exit 0 with failures counted', /although the command ended without an error/.test(runVerdict('npx vitest run', true, 'Tests  3 failed | 11 passed (14)').why || ''))
  same('runPassed: exit and summary alone, and with the command', [runPassed(true, 'Tests  14 passed (14)'), runPassed(true), runPassed(false, '14 passed'), runPassed(true, 'Tests  3 failed | 11 passed (14)'), runPassed(true, 'no tests ran in 0.01s'), runPassed(true, undefined, 'pnpm test 2>&1 | tail -5'), runPassed(true, 'Tests  14 passed (14)', 'pnpm test 2>&1 | tail -5'), runPassed(true, undefined, 'npx jest --listTests')], [true, true, false, false, false, false, true, false])
  check('echo is not a run, whatever it says', runOf('echo "pnpm test: 14 passed"') === null && runOf('Write-Output "tests passed"') === null)

  const T = 2_000_000
  const tool = (ts: number, command: string, ok: boolean, summary?: string, agent = 'lead'): TraceRecord => ({ t: 'tool', ts, agent, id: `x${ts}`, name: 'Bash', input: command, ok, command, run: runOf(command) ? { what: runOf(command) as string, passed: ok, summary } : undefined, tail: ok ? undefined : summary })
  const edit = (ts: number, p: string): TraceRecord => ({ t: 'tool', ts, agent: 'lead', id: `e${ts}`, name: 'Edit', input: p, ok: true, paths: [p] })
  const say = (rs: TraceRecord[]) => evidenceOf(rs, T, T + 1000)

  // 1. A pass of one suite never hides the failure of another.
  const two = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test:unit', false, '3 failed'), tool(T + 20, 'pnpm test:e2e', true, '8 passed')])
  check('a different suite passing does not hide the failed one', two.passed.some((p) => p.what === 'Tests passed' && /test:e2e/.test(p.detail || '')) && two.uncertain.some((u) => u.what === 'Tests failed on the last run' && /test:unit/.test(u.detail || '')), JSON.stringify([two.passed, two.uncertain]))
  same('and the work is not proven', [proofOf(two), /tests failed/.test(evidenceLine(two))], ['fail', true])
  check('a failed suite takes precedence in the headline', !evidenceLine(two).includes('tests passed'))
  same('what failed comes first, and is not counted again as something not verified', factsOf(two).map((f) => `${f.tone}: ${f.text}`), ['bad: tests failed', 'plain: 1 file changed'])
  same('and is said in words', doubtsOf(two), [{ kind: 'failed', text: 'Tests failed: pnpm test:unit: 3 failed' }])
  // 2. A retry of the same command that passes is kept as the pass.
  const retry = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test', false, '1 failed'), edit(T + 15, 'src/cart.ts'), tool(T + 20, 'pnpm test', true, '14 passed')])
  same('a same-command retry that passes stands', [retry.passed.map((p) => p.what), retry.uncertain.map((u) => u.what), proofOf(retry)], [['Tests passed'], [], 'pass'])
  // 3. The whole suite passing covers one file of it failing earlier; not the other way round.
  const broad = say([tool(T + 10, 'npx vitest run src/cart.test.ts', false, '1 failed'), tool(T + 20, 'npx vitest run', true, '40 passed')])
  const narrow = say([tool(T + 10, 'npx vitest run', false, '2 failed'), tool(T + 20, 'npx vitest run src/cart.test.ts', true, '5 passed')])
  same('a broader passing run covers a narrower failure, a narrower pass does not cover a broader failure', [proofOf(broad), proofOf(narrow)], ['pass', 'fail'])
  // 3b. The whole suite passing on the final code covers a narrowed run of the test tool from before the last change (the demo team's own pattern); a named part like test:e2e covers nothing else.
  const whole = say([tool(T + 5, 'npx vitest run src/pages', true, '6 passed'), edit(T + 10, 'src/api/checkout.ts'), tool(T + 20, 'npx vitest run src/api', true, '14 passed'), tool(T + 30, 'npm test', true, 'Tests  87 passed (87)')])
  same('the whole suite after the last change settles an earlier narrowed run', [whole.uncertain.map((u) => u.what), whole.runs?.map((r) => r.state), proofOf(whole)], [[], ['passed'], 'pass'])
  const wholeEarly = say([tool(T + 5, 'npx vitest run src/pages', true, '6 passed'), tool(T + 6, 'npm test', true, '87 passed'), edit(T + 10, 'src/pages/Pricing.tsx')])
  check('a whole-suite pass from before the change settles nothing', wholeEarly.runs?.every((r) => r.state === 'stale') && proofOf(wholeEarly) === null, JSON.stringify(wholeEarly.runs))
  const named = say([tool(T + 5, 'pnpm test:unit', false, '3 failed'), tool(T + 6, 'npm test', true, '87 passed')])
  same('a plain "npm test" does not settle a failed named part (test:unit)', proofOf(named), 'fail')
  same('a package test cannot hide a failing Python suite', proofOf(say([tool(T + 5, 'pytest -k cart', false), tool(T + 6, 'npm test', true)])), 'fail')
  same('same shell prefix does not merge unrelated runs', proofOf(say([tool(T + 5, 'cd app; npm test:unit', false), tool(T + 6, 'cd app; npm test:e2e', true)])), 'fail')
  same('the recorded line preserves empty runs, contradictions and TAP failures', [
    runSummary('hello\nno tests ran in 0.01s'), runSummary('3 failed\nok cleanup'), runSummary('# pass 8\n# fail 2\n# skipped 0'),
  ], ['no tests ran in 0.01s', '3 failed', '# fail 2'])
  same('node test execution is recognised', runOf('node --test tests/cart.mjs'), 'Tests')
  check('the goal checker sees failed and passing suites without private arguments', goalEvidence(two).includes('Tests failed') && goalEvidence(two).includes('Tests passed') && !goalEvidence(two).includes('pnpm'))
  // 4. Code changed after the pass: the pass is out of date, and it says so.
  const outdated = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test', true, '14 passed'), edit(T + 20, 'src/pay.ts')])
  check('a pass followed by a code change is not shown as passed', !outdated.passed.length && outdated.runs?.[0]?.state === 'stale' && outdated.uncertain.some((u) => u.what === 'Files changed after the last tests run' && /src\/pay\.ts changed after it passed/.test(u.detail || '')), JSON.stringify(outdated.uncertain))
  same('it reads "not run again after changes", once and first, and proves nothing', [evidenceLine(outdated), proofOf(outdated)], ['tests not run again after changes · 2 files changed', null])
  // 5. Words and pictures are not code: they neither make a pass stale nor call for a test.
  const docs = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test', true, '14 passed'), edit(T + 20, 'README.md'), edit(T + 21, 'docs/shot.png')])
  same('a doc edit after the pass leaves it standing', [docs.passed.map((p) => p.what), proofOf(docs)], [['Tests passed'], 'pass'])
  const benign = say([edit(T + 1, 'notes/plan.md')])
  same('changing only a note asks for no test: nothing is held against it', [benign.uncertain, evidenceLine(benign), doubtsOf(benign)], [[], '1 file changed', []])
  const letter = say([edit(T + 1, 'letter.html')])
  same('a letter or a page of its own asks for no test either, with its styles or as a document', [letter.uncertain, evidenceLine(letter), say([edit(T + 1, 'offer/index.html'), edit(T + 2, 'offer/look.css')]).uncertain, say([edit(T + 1, 'prices.xlsx')]).uncertain], [[], '1 file changed', [], []])
  same('a page together with code does, and so do styles alone', [say([edit(T + 1, 'index.html'), edit(T + 2, 'app.js')]), say([edit(T + 1, 'src/app.css')])].map((e) => e.uncertain.length), [1, 1])
  const code = say([edit(T + 1, 'src/cart.ts')])
  check('changing code with nothing run says "not tested"', code.uncertain.some((u) => u.what.startsWith('Files changed, and no test')) && /not tested/.test(evidenceLine(code)))
  same('it says so once, first, and in words a person would use', [evidenceLine(code), doubtsOf(code)], ['not tested · 1 file changed', [{ kind: 'untested', text: 'no test, build or check ran after the changes' }]])
  // 6. A run whose result was hidden: not a pass, and the Ran list knows it.
  const piped = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test 2>&1 | tail -5', true)])
  check('a piped run with no count of passes is not a pass', !piped.passed.length && piped.uncertain.some((u) => u.what === 'Tests ran, but did not show a result') && piped.ran[0].verdict === 'unknown' && proofOf(piped) === null, JSON.stringify(piped.uncertain))
  const pipedOk = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test 2>&1 | tail -5', true, 'Tests  14 passed (14)')])
  same('a piped run whose output counts passes is a pass', [pipedOk.passed.map((p) => p.what), proofOf(pipedOk)], [['Tests passed'], 'pass'])
  const masked = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pnpm test || true', true)])
  same('"|| true" is not a pass', [masked.passed.length, masked.ran[0].verdict, proofOf(masked)], [0, 'unknown', null])
  // 7. Exit 0 with failures in the output is a failure, said plainly.
  const contra = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'npx vitest run', true, 'Tests  3 failed | 11 passed (14)')])
  check('exit 0 with "3 failed" is a failure, not a pass', !contra.passed.length && contra.ran[0].ok && contra.ran[0].verdict === 'failed' && contra.uncertain.some((u) => u.what === 'Tests failed on the last run' && /although the command ended without an error/.test(u.detail || '')) && proofOf(contra) === 'fail', JSON.stringify(contra.uncertain))
  // 8. Listing the tests is not running them; no tests at all is not a pass.
  const listed = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'npx jest --listTests', true)])
  check('listing the tests does not count as running them', !listed.passed.length && listed.uncertain.some((u) => u.what === 'Tests were not actually run'), JSON.stringify(listed.uncertain))
  const empty = say([edit(T + 1, 'src/cart.ts'), tool(T + 10, 'pytest -k checkout', true, 'no tests ran in 0.01s')])
  same('"no tests ran" is not a pass', [empty.passed.length, proofOf(empty)], [0, null])
  // 9. A benign answer with no work in it has nothing against it.
  const quiet = say([{ t: 'turn-start', ts: T, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' }, { t: 'turn-end', ts: T + 5, agent: 'lead', item: 'q1', status: 'done', said: 'Here is the summary you asked for.' }])
  same('a reply that only talked has an empty line and no doubts', [evidenceLine(quiet), quiet.uncertain], ['', []])
  same('how many commands ran is said only when there is nothing else to say', [evidenceLine(say([tool(T + 5, 'ls', true), tool(T + 6, 'pwd', true)])), /ran$/.test(evidenceLine(retry))], ['2 commands ran', false])

  // ----- 8.0.0: running a check, not naming it; results that tested nothing; changes during a run -----
  {
    // What the engine writes (src/main/trace.ts): the run, read from the command and the whole output, ts at the end of the step.
    const step = (ts: number, command: string, output = '', ok = true, ms?: number, agent = 'lead'): TraceRecord => {
      const what = runOf(command)
      const summary = output ? runSummary(output) : undefined
      return { t: 'tool', ts, agent, id: `s${ts}${command.length}`, name: 'PowerShell', input: command, ok, command, ms, ...(what ? { run: { what, passed: runPassed(ok, summary, command), summary } } : {}), ...(!ok && output ? { tail: output.slice(-400) } : {}) }
    }
    const fix = edit(T + 1, 'src/cart.ts')
    const proof = (rs: TraceRecord[]) => proofOf(say(rs))
    const after = (command: string, output = '', ok = true) => proof([fix, step(T + 10, command, output, ok)])

    // Naming, installing, looking up or echoing a runner is not running it, behind a PowerShell header or not.
    const named = [
      'git log --oneline --grep="pytest flake"', 'git diff -- tests/vitest.setup.ts', 'gh pr create --title "make npm test green"', 'pnpm add -D jest', 'yarn why vitest', 'npm ls vitest', 'pip install pytest',
      'Get-Command vitest', 'command -v tsc', 'where.exe pytest', 'Write-Host "npm test passed"', 'echo pnpm test',
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Content .\\jest.config.js",
      "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Select-String -Path package.json -Pattern 'vitest'",
      'python -c "import pytest; print(pytest.__version__)"', `node -e "console.log('pnpm test')"`, 'bash scripts/tsc-report.sh',
    ]
    same('a command that only names, installs, looks up or echoes a runner is not a run', named.map(runOf), named.map(() => null))
    same('and an "ok" for it proves nothing, even with "passed" in its output', named.map((c) => after(c, 'Tests  14 passed (14)')), named.map(() => null))
    const real = [
      "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm test", 'cd api && uv run python -m pytest -x', 'CI=1 pnpm --filter web exec vitest run', 'bash -lc "cd web && npm test"',
      '& "C:\\Program Files\\nodejs\\npx.cmd" tsc --noEmit', 'docker compose run --rm api pytest', 'node --import tsx --test test/cart.test.ts', 'timeout 900 yarn workspace web test', '.\\node_modules\\.bin\\vitest.cmd run',
      'powershell -NoProfile -Command "npm run lint"',
    ]
    same('real runs behind headers, cd, environment, wrappers and other shells are still runs', real.map(runOf), ['Tests', 'Tests', 'Tests', 'Tests', 'Type check', 'Tests', 'Tests', 'Tests', 'Tests', 'Lint'])
    same('and they pass when they pass', real.map((c) => after(c, '12 passed')), real.map(() => 'pass'))
    same('a pipe inside a quoted argument or another shell is read where it is', [exitOf('pytest -k "cart|pay"'), exitOf('bash -c "pnpm test | tail -5"')], ['direct', 'piped'])

    // Listing the tests or the files is not running them; the type check itself is.
    same('listing tests or files is not a run', [runVerdict('npx vitest list', true).state, runVerdict('pnpm exec tsc --noEmit --listFilesOnly', true).state, runVerdict('pnpm exec tsc --noEmit', true).state], ['not-run', 'not-run', 'passed'])

    // A run that tested nothing (all skipped, none selected, no test files) is not a pass; a mixed one is.
    const empty = {
      'jest, all skipped': 'Test Suites: 2 skipped, 0 of 2 total\nTests:       9 skipped, 9 total',
      'vitest, all skipped': ' Test Files  3 skipped (3)\n      Tests  12 skipped (12)',
      'vitest, only todo': ' Test Files  1 skipped (1)\n      Tests  4 todo (4)',
      'pytest, none selected': 'collected 12 items / 12 deselected / 0 selected\n=== 12 deselected in 0.04s ===',
      'pytest, all skipped': '=== 5 skipped in 0.02s ===',
      'mocha, only pending': '  0 passing (3ms)\n  4 pending',
      'node, all skipped': '# tests 3\n# suites 1\n# pass 0\n# fail 0\n# skipped 3',
      'go, no test files': '?   \texample.com/shop/api\t[no test files]',
    }
    same('a run in which every test was skipped, none selected, or there were no test files proves nothing', Object.values(empty).map((o) => after('pnpm test', o)), Object.values(empty).map(() => null))
    const mixed = {
      'jest, some skipped': 'Test Suites: 1 skipped, 2 passed, 3 total\nTests:       2 skipped, 7 passed, 9 total',
      'vitest, some skipped': ' Test Files  2 passed | 1 skipped (3)\n      Tests  18 passed | 2 skipped (20)',
      'pytest, some deselected': 'collected 20 items / 2 deselected / 18 selected\n=== 18 passed, 2 deselected in 0.31s ===',
      'mocha, some pending': '  5 passing (20ms)\n  3 pending',
      'node, some skipped': '# tests 3\n# pass 1\n# fail 0\n# skipped 2',
      'go, one package without tests': 'ok  \texample.com/shop/api\t0.21s\n?   \texample.com/shop/web\t[no test files]',
    }
    same('a run that tested some and skipped others is still a pass', Object.values(mixed).map((o) => after('pnpm test', o)), Object.values(mixed).map(() => 'pass'))

    // Exit 0 with a failure total higher up than the last lines; test names and app logs are not totals.
    const tailOf = (n: number) => Array.from({ length: n }, (_, k) => `  coverage  src/file${k}.ts  100 |`).join('\n')
    same('a failure total before a long tail of output is still a failure', [
      after('pnpm test', `Tests:       2 failed, 18 passed, 20 total\n${tailOf(60)}`),
      after('pytest', `=== 1 failed, 9 passed in 2.10s ===\n${tailOf(60)}`),
      after('npx mocha', `  9 passing (40ms)\n  1 failing\n${tailOf(60)}`),
      after('npx tsc --noEmit', `Found 3 errors in 2 files.\n${tailOf(60)}`),
    ], ['fail', 'fail', 'fail', 'fail'])
    same('but words about failures that are not a runner\'s total do not fail a pass', [
      after('pnpm test', `server: 2 failed login attempts are logged\n${tailOf(60)}\n Tests  14 passed (14)`),
      after('pnpm test', '✓ shows 2 failed payments as a warning\n✓ counts 3 errors in the form\n Tests  14 passed (14)'),
    ], ['pass', 'pass'])

    // Started in the background: the result was not waited for. A failure it printed still counts.
    same('a run started in the background is not a pass', [after('pnpm test &', 'Tests  14 passed (14)'), after('Start-Job { npx vitest run }', '14 passed'), after('start /b npm test', '14 passed'), after('pnpm test &', '3 failed')], [null, null, null, 'fail'])
    same('"&&" and redirections are not the background', [after('pnpm test && echo ok', '14 passed'), after('pnpm test > out.log 2>&1', '14 passed')], ['pass', 'pass'])

    // Records written by an earlier version: the command is read again, and its recorded "passed" is not taken on trust.
    const legacy = (command: string, summary: string | undefined, ok = true): TraceRecord => ({ t: 'tool', ts: T + 10, agent: 'lead', id: 'old', name: 'Bash', input: command, ok, command, run: { what: 'Tests', passed: true, summary } })
    const oldNamed = say([fix, legacy('git log --grep="fix pnpm test"', '14 passed')])
    same('an old record that took a named runner for a run is not a run', [proofOf(oldNamed), oldNamed.runs?.length, oldNamed.ran[0].verdict, oldNamed.uncertain.some((u) => u.what.startsWith('Files changed, and no test'))], [null, 0, undefined, true])
    same('an old record of a real run is read again: all skipped is not a pass, a real pass still is', [proof([fix, legacy('pnpm test', 'Tests  20 skipped (20)')]), proof([fix, legacy('pnpm test', 'Tests  14 passed (14)')])], [null, 'pass'])

    // A change made while a run was going, or recorded after it in the same millisecond, leaves it out of date.
    const during = say([edit(T + 10, 'src/cart.ts'), step(T + 20, 'pnpm test', '14 passed', true, 15, 'bob')])
    // Asked for in one message, an agent's edits and its check run one after the other, though the check's time counts from the asking.
    same('an agent\'s own edits and check in one message: the check has seen them', proof([edit(T + 10, 'src/cart.ts'), step(T + 20, 'pnpm test', '14 passed', true, 15)]), 'pass')
    check('code changed while the tests ran: the pass is out of date, and says so', proofOf(during) === null && during.runs?.[0]?.state === 'stale' && during.uncertain.some((u) => u.what === 'Files changed after the last tests run' && /src\/cart\.ts changed while it was running/.test(u.detail || '')), JSON.stringify(during.uncertain))
    const otherAgent = say([step(T + 5, 'npx vitest run', '', true, 0), edit(T + 300, 'src/pay.ts'), step(T + 900, 'pnpm test', 'Tests  14 passed (14)', true, 800, 'bob')])
    same('a teammate\'s change during a long run leaves that run out of date', otherAgent.runs?.find((r) => r.command === 'pnpm test')?.state, 'stale')
    same('in the same millisecond, record order decides', [proof([step(T + 10, 'pnpm test', '14 passed'), edit(T + 10, 'src/cart.ts')]), proof([edit(T + 10, 'src/cart.ts'), step(T + 10, 'pnpm test', '14 passed')])], [null, 'pass'])
    same('a run that started after the change is current', [proof([edit(T + 10, 'src/cart.ts'), step(T + 50, 'pnpm test', '14 passed', true, 25)]), proof([edit(T + 10, 'src/cart.ts'), step(T + 50, 'pnpm test', '14 passed', true, 40)])], ['pass', 'pass'])
    same('a wider run overlapped by a change does not cover an earlier failure', proof([step(T + 10, 'npx vitest run src/cart.test.ts', '1 failed', false), edit(T + 15, 'src/cart.ts'), step(T + 20, 'npx vitest run', '40 passed', true, 10, 'bob')]), 'fail')
    same('one that started after the change does', proof([step(T + 10, 'npx vitest run src/cart.test.ts', '1 failed', false), edit(T + 15, 'src/cart.ts'), step(T + 40, 'npx vitest run', '40 passed', true, 10)]), 'pass')

    // A task's latest status is where it stands: one taken up again after it failed or was stopped, and finished, is not unfinished.
    const task = (ts: number, status: 'queued' | 'running' | 'done' | 'failed' | 'interrupted' | 'cancelled'): TraceRecord => ({ t: 'task', ts, id: 'k1', from: 'lead', to: 'bob', title: 'Fix the cart', status })
    const tasksSay = (...statuses: Parameters<typeof task>[1][]) => say(statuses.map((s, k) => task(T + 1 + k, s))).uncertain.map((u) => u.what)
    same('a task retried after it was interrupted or failed, and finished, is not held against the result', [tasksSay('running', 'interrupted', 'running', 'done'), tasksSay('running', 'failed', 'queued', 'running', 'done')], [[], []])
    same('one whose last word is still a failure or a stop is', [tasksSay('running', 'done', 'running', 'failed'), tasksSay('running', 'interrupted')], [['"Fix the cart" did not finish (bob)'], ['"Fix the cart" was stopped before finishing (bob)']])
  }

  // ----- the writer: rotation, damage, and never failing a turn -----
  const dir = path.join(os.tmpdir(), 'ensemble-auto-trace')
  fs.rmSync(dir, { recursive: true, force: true })
  const fake = { dataDir: dir, chat: (): Chat => ({ id: 'c1', cwd: dir, permission: 'auto', sessions: {} }) as unknown as Chat, who: () => undefined, items: (): Item[] => [], tasks: () => [] }
  const small = new Tracer(fake, 2000)
  for (let i = 0; i < 40; i++) small.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: { id: `x${i}`, kind: 'tool', ts: 1000 + i, name: 'Bash', input: { command: `echo step ${i} token=abc123SECRETabc123` }, status: 'done', output: 'ok' } as Item })
  await small.flush()
  const sizes = [small.file('c1'), small.file('c1', true)].map((f) => (fs.existsSync(f) ? fs.statSync(f).size : -1))
  check('the trace file is started afresh at its limit, and the full one is kept', sizes[0] > 0 && sizes[0] <= 2000 && sizes[1] > 0 && sizes[1] <= 2000, sizes.join(','))
  const early = await small.read('c1')
  check(`a run that fills a few files keeps its start: all of it is read back, oldest first (up to ${TRACE_KEEP_FILES} kept files)`, early.length === 40 && (early[0] as { id: string }).id === 'x0' && early.every((r, i) => i === 0 || r.ts >= early[i - 1].ts), String(early.length))
  for (let i = 40; i < 240; i++) small.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: { id: `x${i}`, kind: 'tool', ts: 1000 + i, name: 'Bash', input: { command: `echo step ${i}` }, status: 'done' } as Item })
  await small.flush()
  const kept = Array.from({ length: TRACE_KEEP_FILES + 2 }, (_, n) => small.file('c1', n)).filter((f) => fs.existsSync(f))
  const back = await small.read('c1')
  check('past the kept files only the oldest goes: at most that many files, each within its limit, newest last', kept.length === TRACE_KEEP_FILES + 1 && kept.every((f) => fs.statSync(f).size <= 2000) && back.length > 40 && back.length < 240 && back.every((r, i) => i === 0 || r.ts >= back[i - 1].ts) && (back[back.length - 1] as { id: string }).id === 'x239', `${kept.length} files, ${back.length} records`)
  check('nothing secret-looking was written', !fs.readFileSync(small.file('c1'), 'utf8').includes('SECRET'))
  fs.appendFileSync(small.file('c1'), '{"t":"tool","ts":99999,"agent":"a","id":"cut')
  same('a line cut short by a crash is skipped, the rest is read', (await small.read('c1')).length, back.length)
  same('no write failed', small.failures, 0)
  {
    const two = new Tracer({ ...fake, dataDir: path.join(dir, 'two') }, 100_000)
    const t1 = (chatId: string) => ({ id: 't1', chatId, title: 'Write the copy', brief: '', from: 'a', to: 'b', status: 'running' as const, createdAt: 1 })
    two.hubEvent({ type: 'task', task: t1('c1') })
    two.hubEvent({ type: 'task', task: t1('c2') })
    const n = async (id: string): Promise<number> => (await two.read(id)).filter((r) => r.t === 'task').length
    same('task t1 of one chat does not hide task t1 of another (ids start again in every chat)', [await n('c1'), await n('c2')], [1, 1])
    two.hubEvent({ type: 'task', task: t1('c2') })
    same('and the same status again in the same chat is still written once', await n('c2'), 1)
  }
  small.breakWrites = true
  small.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: { id: 'y', kind: 'tool', ts: 1, name: 'Bash', input: { command: 'x' }, status: 'done' } as Item })
  small.hubEvent({ type: 'task', task: { id: 't', chatId: 'c1', title: 'T', brief: '', from: 'a', to: 'b', status: 'queued', createdAt: 1 } })
  await small.flush()
  check('a trace that cannot be written is counted, and throws nothing', small.failures === 2)

  // ----- the real hub with the scripted team -----
  const { hub, lead, leadId } = c
  const chat = hub.createChat({ cwd: c.work })
  // Exercise the real Auto dispatch with a scripted team, including the first runtime start.
  const request = 'Build a pricing app with:\n- a pricing page\n- a checkout flow\n- an illustration'
  const session = hub['session'](chat, lead)
  const enqueue = session.enqueue
  let submitted = ''
  session.enqueue = function (next) { submitted = next.text; return enqueue.call(this, next) }
  hub.contextInDemo = true
  try {
    hub.send({ chatId: chat.id, to: leadId, text: request })
  } finally {
    session.enqueue = enqueue
    hub.contextInDemo = false
  }
  check('the scripted team receives the Auto build method before the exact request', submitted.includes('mode="auto"') && submitted.includes('For a project or a feature') && submitted.endsWith(request))
  const allIdle = (): boolean => hub.openChat(chat.id).states.every((s) => s.phase === 'idle' && !s.queued) && !hub.tasksOf(chat.id).some((t) => t.status === 'running' || t.status === 'queued')
  await c.until('the team to finish the pricing page', () => c.rows(chat).filter((i) => i.kind === 'turn').length >= 1 && allIdle() && c.rows(chat).some((i) => i.kind === 'assistant' && /tests pass/i.test(i.text)), 90_000)
  check('runtime startup retains the method for the next request', hub['methodsTold'].get(session)?.has('build') === true)
  hub.tracer.breakWrites = false
  const all = await hub.trace(chat.id)
  const starts = all.filter((r) => r.t === 'turn-start') as Extract<TraceRecord, { t: 'turn-start' }>[]
  const first = starts[0]
  check('the first turn: the lead, set off by the person, with provider and permission', !!first && first.agent === leadId && first.kind === 'user' && first.depth === 0 && first.provider === lead.provider && first.permission === chat.permission && first.name === lead.name, JSON.stringify(first))
  const started = starts.filter((r) => !!r.by)
  check('an agent started in the chat is recorded with who started it and how deep it is', started.length > 0 && started.some((r) => r.by === leadId && r.depth === 1) && starts.some((r) => !r.by && r.agent !== leadId), JSON.stringify(started.slice(0, 2)))
  const tasks = all.filter((r) => r.t === 'task') as Extract<TraceRecord, { t: 'task' }>[]
  const oneTask = tasks.find((t) => t.status === 'done')
  check('tasks: from, to and every change of status, in order', !!oneTask && tasks.filter((t) => t.id === oneTask.id).map((t) => t.status).join('>').endsWith('running>done') && oneTask.from === leadId, tasks.filter((t) => t.id === oneTask?.id).map((t) => t.status).join('>'))
  const tools = all.filter((r) => r.t === 'tool') as Extract<TraceRecord, { t: 'tool' }>[]
  check('steps: files written with their paths, and commands recognised as runs', tools.some((t) => t.name === 'Write' && t.paths?.length === 1 && t.ok) && tools.some((t) => !!t.command && t.run?.what === 'Tests' && t.run.passed), tools.map((t) => t.name).slice(0, 12).join(','))
  const ends = all.filter((r) => r.t === 'turn-end') as Extract<TraceRecord, { t: 'turn-end' }>[]
  const lastTurn = [...c.rows(chat)].reverse().find((i) => i.kind === 'turn')
  const leadEnd = ends.find((e) => e.item === lastTurn?.id)
  check('a turn ends with its row id, its model and the start of what was said', !!leadEnd && leadEnd.status === 'done' && !!leadEnd.model && /tests pass/i.test(leadEnd.said || ''), JSON.stringify(leadEnd))
  check('the file is where the app says, one record per line', fs.existsSync(hub.tracePath(chat.id)) && fs.readFileSync(hub.tracePath(chat.id), 'utf8').trim().split('\n').length === all.length)
  const e = await hub.evidence(chat.id, { kind: 'turn', accountId: leadId, itemId: lastTurn?.id || '' })
  check('evidence for the lead\'s final reply covers the whole team\'s work', e.changed.length >= 2 && e.ran.length >= 1 && e.passed.some((p) => p.what === 'Tests passed') && e.agents.length >= 3, `${evidenceLine(e)} | ${e.agents.join(',')}`)
  if (oneTask) {
    const te = await hub.evidence(chat.id, { kind: 'task', taskId: oneTask.id })
    const owner = hub.accounts.get(oneTask.to)?.name || ''
    check('evidence for one task is its owner\'s work only', te.agents.length >= 1 && te.agents.includes(owner) && te.changed.every((x) => x.by.every((b) => te.agents.includes(b))), `${owner} | ${te.agents.join(',')}`)
  }
  same('a reply that is not in the trace has no evidence', evidenceLine(await hub.evidence(chat.id, { kind: 'turn', accountId: leadId, itemId: 'nope' })), '')

  // A goal: every check is written down, and the met goal counts as passed.
  const g = hub.createChat({ cwd: c.work })
  hub.send({ chatId: g.id, to: leadId, text: 'Add a pricing page', goal: { doneWhen: 'the tests pass and the page was opened' } })
  await c.until('the goal to be met', () => g.goal?.status === 'met', 60_000)
  const gt = (await hub.trace(g.id)).filter((r) => r.t === 'auto') as Extract<TraceRecord, { t: 'auto' }>[]
  same('goal events are in the trace: set, a check that failed, met', gt.map((r) => r.event).filter((x) => x === 'set' || x === 'check' || x === 'met'), ['set', 'check', 'met'])
  const ge = await hub.evidence(g.id, { kind: 'goal' })
  check('the goal\'s evidence: checked and met, with the earlier objection cleared', ge.passed.some((p) => p.what === 'The goal was checked and is met') && !ge.uncertain.some((u) => u.what.startsWith('The checker said')), JSON.stringify(ge.uncertain))
  const gTurn = [...c.rows(g)].reverse().find((i) => i.kind === 'turn')
  const gReply = await hub.evidence(g.id, { kind: 'turn', accountId: leadId, itemId: gTurn?.id || '' })
  check('the last reply of a goal carries the check that judged it', gReply.passed.some((p) => p.what === 'The goal was checked and is met'), evidenceLine(gReply))
  // ----- acceptance fixes (t83): what the window shows, through the pure decisions it uses -----
  // Evidence.tsx decides with evidenceWanted, evidenceShown, evidenceStamp and evidenceLine from
  // src/shared/trace.ts; these checks run those same functions.
  const ended = (status: 'done' | 'interrupted' | 'error', steps?: number, durationMs = 1500) => ({ status, steps, durationMs })

  // 1. A goal met after an earlier "not there yet": the current state says met.
  const rounds: TraceRecord[] = [
    { t: 'turn-start', ts: 100, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' },
    { t: 'turn-end', ts: 200, agent: 'lead', item: 'r1', status: 'done' },
    { t: 'auto', ts: 210, agent: 'lead', of: 'goal', event: 'check', title: 'Check 1 of 12', text: 'The page was not opened.', round: 1 },
    { t: 'turn-start', ts: 220, agent: 'lead', name: 'Main', depth: 0, kind: 'auto', permission: 'auto', provider: 'claude' },
    { t: 'turn-end', ts: 300, agent: 'lead', item: 'r2', status: 'done' },
    { t: 'auto', ts: 310, agent: 'lead', of: 'goal', event: 'met', title: 'Goal met', text: 'Tests pass and the page opened.', round: 2 },
  ]
  const met = evidenceOf(rounds, 100, 310, undefined, undefined, { reply: 'r2' })
  check('goal met after "not yet": the current state is met, with no objection left standing', met.passed.some((p) => p.what === 'The goal was checked and is met') && !met.uncertain.some((u) => /checker said/i.test(u.what)) && !/unverified/.test(evidenceLine(met)), `${evidenceLine(met)} | ${JSON.stringify(met.uncertain)}`)
  same('the earlier "not yet" stays as an earlier round, the met one is current', met.reviewed.map((r) => `${r.what}:${r.ok}:${!!r.earlier}`), ['Round 1:false:true', 'Round 2:true:false'])
  // The window read this reply's evidence when the reply ended, before the check: it must read again.
  const before = evidenceStamp({ goal: { status: 'active', checking: true, log: [{}] }, tasks: [], records: 40 })
  const after = evidenceStamp({ goal: { status: 'met', checking: false, log: [{}, {}] }, tasks: [], records: 41 })
  check('the window reads the evidence again once the goal is checked', before !== after)
  check('and again when a task reports', evidenceStamp({ goal: null, tasks: [{ id: 't', status: 'running' }], records: 5 }) !== evidenceStamp({ goal: null, tasks: [{ id: 't', status: 'done' }], records: 5 }))
  {
    // The same with the real hub: an early read (as the window did when the reply ended) and a later one.
    const g2 = hub.createChat({ cwd: c.work })
    hub.send({ chatId: g2.id, to: leadId, text: 'Add a pricing page', goal: { doneWhen: 'the tests pass and the page was opened' } })
    await c.until('the second round to end', () => c.rows(g2).filter((i) => i.kind === 'turn').length >= 2, 60_000)
    const t2 = c.rows(g2).filter((i) => i.kind === 'turn')[1]
    const stamp = (): string => evidenceStamp({ goal: hub.chats.get(g2.id)?.goal, tasks: hub.tasksOf(g2.id), records: c.rows(g2).length })
    const early = stamp()
    await c.until('the goal to be met', () => g2.goal?.status === 'met', 60_000)
    const late = await hub.evidence(g2.id, { kind: 'turn', accountId: leadId, itemId: t2.id })
    check('real goal: what the window depends on changed between the reply and the check', early !== stamp(), `${early} -> ${stamp()}`)
    check('real goal: read again, the reply shows the goal met and the earlier objection only as an earlier round', late.passed.some((p) => p.what === 'The goal was checked and is met') && !late.uncertain.some((u) => /checker said/i.test(u.what)) && late.reviewed.some((r) => r.earlier && !r.ok) && late.reviewed.some((r) => !r.earlier && r.ok), `${evidenceLine(late)} | ${JSON.stringify(late.reviewed)}`)
  }

  // 2. A stopped run that changed one file shows its evidence, and says it was stopped.
  const stopped: TraceRecord[] = [
    { t: 'turn-start', ts: 10, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' },
    { t: 'tool', ts: 20, agent: 'lead', id: 'w', name: 'Write', input: 'src/a.ts', ok: true, paths: ['src/a.ts'] },
    { t: 'turn-end', ts: 30, agent: 'lead', item: 's1', status: 'interrupted' },
  ]
  const se = evidenceOf(stopped, 10, 30, undefined, undefined, { reply: 's1' })
  check('a stopped run is looked at even with no steps counted', evidenceWanted(ended('interrupted')), 'the old rule only looked at replies with steps or 4 s of work, and never at failed ones')
  check('a stopped run that changed a file shows the block, with "Stopped before finishing"', evidenceShown(ended('interrupted'), se) && se.changed.length === 1 && se.uncertain.some((u) => u.what === 'Stopped before finishing'), JSON.stringify(se.uncertain))
  {
    const st = hub.createChat({ cwd: c.work })
    hub.send({ chatId: st.id, to: leadId, text: 'Add a pricing page with a checkout flow' })
    await c.until('a file to be written', () => hub.tracer.failures >= 0 && c.rows(st).length > 0 && hasWrite(st.id), 60_000)
    await hub.stop(st.id)
    await c.until('everyone to stop', () => hub.openChat(st.id).states.every((x) => x.phase === 'idle' || x.phase === 'error'), 30_000)
    const turn = [...c.rows(st)].reverse().find((i) => i.kind === 'turn')
    const ev2 = turn ? await hub.evidence(st.id, { kind: 'turn', accountId: leadId, itemId: turn.id }) : null
    const end = turn && turn.kind === 'turn' ? ended(turn.status, turn.steps, turn.durationMs) : ended('done')
    check('real Stop: the stopped reply shows what changed before Stop, and that it was stopped', !!ev2 && evidenceWanted(end) && evidenceShown(end, ev2) && ev2.changed.length >= 1 && ev2.uncertain.some((u) => u.what === 'Stopped before finishing' || / was stopped before finishing/.test(u.what)) && !ev2.uncertain.some((u) => /^A step failed: (Write|Edit)/.test(u.what)), `${turn && turn.kind === 'turn' ? turn.status : '?'} | ${ev2 ? evidenceLine(ev2) : ''} | ${JSON.stringify(ev2?.uncertain)}`)
  }

  {
    // A teammate's step cut short by Stop is told with the stop, not as a failure; a task that never ran was called off.
    const team: TraceRecord[] = [
      { t: 'turn-start', ts: 10, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' },
      { t: 'turn-end', ts: 20, agent: 'lead', item: 'h1', status: 'done' },
      { t: 'task', ts: 21, id: 'b', from: 'lead', to: 'bob', title: 'Build the page', status: 'running' },
      { t: 'task', ts: 22, id: 'r', from: 'lead', to: 'bob', title: 'Review the page', status: 'queued' },
      { t: 'tool', ts: 25, agent: 'bob', id: 'w1', name: 'Write', input: 'src/a.ts', ok: true, paths: ['src/a.ts'] },
      { t: 'tool', ts: 26, agent: 'bob', id: 'w2', name: 'Write', input: 'src/b.ts', ok: false, paths: ['src/b.ts'] },
      { t: 'turn-end', ts: 30, agent: 'bob', item: 'bx', status: 'interrupted' },
      { t: 'task', ts: 31, id: 'b', from: 'lead', to: 'bob', title: 'Build the page', status: 'cancelled' },
      { t: 'task', ts: 31, id: 'r', from: 'lead', to: 'bob', title: 'Review the page', status: 'cancelled' },
    ]
    const te = evidenceOf(team, 10, 40, (id) => (id === 'bob' ? 'Bob' : 'Main'), undefined, { reply: 'h1' })
    same('after Stop: what was written stays, the cut step is told with the stop, the task that never ran was called off', [te.changed.map((x) => x.path), te.uncertain.map((u) => `${u.what}${u.detail ? ` [${u.detail}]` : ''}`)], [['src/a.ts'], ['Files changed, and no test, build or check was run [Nothing in the record shows the change working.]', '"Build the page" was stopped before finishing (Bob) [while writing b.ts]', '"Review the page" was called off before it started (Bob)']])
  }

  // 3. A failed run: what it ran is shown with the error; one that did nothing shows no block.
  const failed: TraceRecord[] = [
    { t: 'turn-start', ts: 10, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' },
    { t: 'tool', ts: 20, agent: 'lead', id: 'b', name: 'Bash', input: 'pnpm install', ok: true, command: 'pnpm install' },
    { t: 'turn-end', ts: 30, agent: 'lead', item: 'f1', status: 'error', error: 'Usage limit reached.' },
  ]
  const fe = evidenceOf(failed, 10, 30, undefined, undefined, { reply: 'f1' })
  check('a failed run that ran something shows the block, with the error', evidenceWanted(ended('error')) && evidenceShown(ended('error'), fe) && fe.uncertain.some((u) => u.what === 'Ended with an error: Usage limit reached.'), JSON.stringify(fe.uncertain))
  const idleFail = evidenceOf([failed[0], failed[2]], 10, 30, undefined, undefined, { reply: 'f1' })
  same('a failed run that did nothing shows no block', evidenceShown(ended('error'), idleFail), false)
  {
    // The error text reaches the trace from the row the person saw.
    const rows: Item[] = [
      { id: 'n', kind: 'notice', ts: 1, level: 'error', text: 'Main has used up its allowance.' } as Item,
      { id: 'tt', kind: 'turn', ts: 2, status: 'error', durationMs: 900 } as Item,
    ]
    const tr = new Tracer({ ...fake, dataDir: path.join(dir, 'err'), items: () => rows }, 100_000)
    tr.hubEvent({ type: 'item', chatId: 'c1', accountId: 'a', item: rows[1] })
    await tr.flush()
    const end = (await tr.read('c1')).find((r) => r.t === 'turn-end') as Extract<TraceRecord, { t: 'turn-end' }> | undefined
    same('a failed turn is written down with the error the person saw', end?.error, 'Main has used up its allowance.')
  }

  // 4. A Verified run whose reviewer names a gap: the review is its own line, the gap is uncertain.
  const report = 'Reviewed, and I found nothing that should block it.\n\n- `src/api/checkout.ts:18` the webhook checks the event type before it activates a plan\n- One gap: nobody tested what happens when a payment arrives twice. It is harmless today, but worth a test\n\nChecked with `npx vitest run src/api --coverage`: 14 tests pass.'
  same('the gaps a review names', gapsIn(report), ['nobody tested what happens when a payment arrives twice'])
  same('a review with nothing open names no gap', gapsIn('Reviewed it end to end. No problems found, and nothing blocks it.'), [])
  const verified: TraceRecord[] = [
    { t: 'turn-start', ts: 10, agent: 'lead', name: 'Main', depth: 0, kind: 'user', permission: 'auto', provider: 'claude' },
    { t: 'tool', ts: 20, agent: 'lead', id: 'r', name: 'Bash', input: 'npx vitest run', ok: true, command: 'npx vitest run', run: { what: 'Tests', passed: true, summary: '14 passed' } },
    { t: 'task', ts: 30, id: 'rv', from: 'lead', to: 'hello', title: 'Review the checkout flow', status: 'done', result: report },
    { t: 'turn-end', ts: 40, agent: 'lead', item: 'v1', status: 'done' },
  ]
  const ve = evidenceOf(verified, 10, 40, (id) => (id === 'hello' ? 'Hello' : 'Main'), undefined, { reply: 'v1' })
  check('a reviewer is its own line: who, what they concluded', ve.reviewed.length === 1 && ve.reviewed[0].by === 'Hello' && ve.reviewed[0].verdict === 'Reviewed, and I found nothing that should block it.' && !ve.reviewed[0].ok, JSON.stringify(ve.reviewed))
  check('the gap the reviewer named is under what remains uncertain, and the line says who reviewed', ve.uncertain.some((u) => u.what === "Hello's review named a gap" && /arrives twice/.test(u.detail || '')) && /reviewed by Hello/.test(evidenceLine(ve)), `${evidenceLine(ve)} | ${JSON.stringify(ve.uncertain)}`)
  {
    // The real team run above has a reviewer that names that gap.
    const rv = e.reviewed.find((r) => /review/i.test(r.what))
    check('real Verified run: the reviewer, its conclusion, and its gap reach the lead reply\'s evidence', !!rv && e.uncertain.some((u) => /review named a gap/.test(u.what) && /twice/.test(u.detail || '')), `${JSON.stringify(e.reviewed)} | ${JSON.stringify(e.uncertain)}`)
  }

  // 5. A reply that changed nothing and ran nothing shows no block, finished or stopped.
  const nothing: TraceRecord[] = [stopped[0], { t: 'turn-end', ts: 30, agent: 'lead', item: 'z', status: 'done' }]
  same('a finished reply that did nothing shows no block', evidenceShown(ended('done', 2), evidenceOf(nothing, 10, 30, undefined, undefined, { reply: 'z' })), false)
  same('a stopped reply that did nothing shows no block', evidenceShown(ended('interrupted'), evidenceOf([stopped[0], stopped[2]], 10, 30, undefined, undefined, { reply: 's1' })), false)

  // 6. A started agent whose account ran out moves before its turn runs: the turn is recorded on the account it really ran on.
  {
    const mv = hub.createChat({ cwd: c.work })
    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt' && a.enabled)
    if (gpt) {
      hub['spawn'](mv, lead, { name: 'Mover', role: 'shows where a moved agent is recorded', model: 'luna' })
      const agent = (mv.agents || []).find((a) => a.name === 'Mover')
      const before = hub.accounts.usage.get(gpt.id)
      hub.accounts.setUsage(gpt.id, { session: { utilization: 1, resetsAt: Date.now() + 3600e3, status: 'rejected' } })
      try {
        if (agent) {
          hub['onTurnStart'](hub['session'](mv, agent), { kind: 'task', text: 'x', itemIds: [], origin: { kind: 'human' } })
          await hub.tracer.flush(mv.id)
          const rec = (await hub.trace(mv.id)).filter((r) => r.t === 'turn-start' && r.agent === agent.id).pop() as Extract<TraceRecord, { t: 'turn-start' }> | undefined
          check("a moved agent's turn is recorded on the account it moved to, not the one that ran out", agent.provider === 'claude' && rec?.provider === 'claude', `${agent.provider} / ${rec?.provider}`)
        } else check("a moved agent's turn is recorded on the account it moved to", false, 'the agent was not started')
      } finally {
        hub.accounts.setUsage(gpt.id, { session: before?.session?.status === 'rejected' ? { utilization: 0.1, resetsAt: Date.now() + 3600e3 } : before?.session || { utilization: 0.1, resetsAt: Date.now() + 3600e3 } })
        ;(hub['running'] as Map<string, Set<string>>).delete(mv.id)
      }
    } else check("a moved agent's turn is recorded on the account it moved to", false, 'the demo team has no ChatGPT account')
  }

  // A report that reaches the lead after it has put the work together is read, and nothing is done over. Each round
  // over again wrote the same files again, and at the third the app stopped the reply for going in circles: a finished
  // answer was then on record as interrupted. It takes reports that arrive one by one, as on a slow computer, so two
  // are handed over here, each as the picture is written.
  {
    const late = hub.createChat({ cwd: c.work })
    const at = hub['session'](late, lead)
    const guard = at['loops']
    const record = guard.record.bind(guard)
    let reports = 0
    let written = 0
    guard.record = (name, input, failed, spare, wait) => {
      if (name === 'Write' && /hero\.svg$/.test(String((input as { file_path?: unknown } | undefined)?.file_path))) {
        written++
        if (reports < 2 && at['runtime']!.steer!({ text: `${JOIN_NOTE}\n\n<task-result id="t${3 + reports}" title="Create the hero illustration">Done.</task-result>`, ref: `late${reports}`, origin: { kind: 'peer', name: 'the team' } })) reports++
      }
      return record(name, input, failed, spare, wait)
    }
    hub.send({ chatId: late.id, to: leadId, text: request })
    await c.until('the team to finish beside late reports', () => hub.openChat(late.id).states.every((s) => s.phase === 'idle' && !s.queued) && !hub.tasksOf(late.id).some((t) => t.status === 'running' || t.status === 'queued') && c.rows(late).some((i) => i.kind === 'turn') && c.rows(late).some((i) => i.kind === 'assistant' && /tests pass/i.test(i.text)), 90_000)
    const turns = c.rows(late).flatMap((i) => (i.kind === 'turn' ? [i.status] : []))
    const stops = c.rows(late).flatMap((i) => (i.kind === 'notice' && /stopped this reply/.test(i.text) ? [i.text] : []))
    check('a report read after the work is put together does not have it done over: the files are written once and the reply ends done', reports >= 1 && written === 1 && !stops.length && turns.every((s) => s === 'done'), JSON.stringify({ reports, written, turns, stops }))
  }
  same('tracing never failed during these runs', hub.tracer.failures, 0)

  async function hasWriteNow(chatId: string): Promise<boolean> {
    return (await hub.trace(chatId)).some((r) => r.t === 'tool' && !!r.paths?.length && r.ok)
  }
  // c.until polls synchronously: keep the last answer of an asynchronous look at the trace.
  function hasWrite(chatId: string): boolean {
    void hasWriteNow(chatId).then((v) => (seenWrite[chatId] = v))
    return !!seenWrite[chatId]
  }
}
const seenWrite: Record<string, boolean> = {}
