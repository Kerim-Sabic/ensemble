import type { Ctx } from './ctx'
import { autoNote } from '../../src/main/prompts'
import { SMALL_TALK, taskProfile, taskRoute, taskWords, type TaskCheck, type TaskKind, type TaskProfile, type TaskRoute, type TaskSize } from '../../src/shared/taskfit'

// An answer, or a change: what a request reads as when it asks about work instead of asking for it
// ("How do I fix this?"), when it asks for both ("Why does it fail? Fix it."), and when the user
// rules something out ("No code changes", "Do not edit or run anything"). Also work that is judged
// by eye ("make the startup screen look good"), whose check is the rendered screen.
//
// Every row carries the reading of Ensemble 5.9 (commit 90e04400) beside the reading wanted now, so
// the file is its own before-and-after: the rows whose two readings differ are the outcomes that
// changed. Invented requests; pure, no hub, no model.

/** kind/size, the way of working (Auto with a team, Auto alone, Max with a team) and the check that proves it. */
const core = (p: TaskProfile): string => `${p.kind}/${p.size} ${taskRoute(p, { hands: true })} ${taskRoute(p, { hands: false })} ${taskRoute(p, { hands: true, max: true })} ${p.check}`
/** The same, with what the words asked for and ruled out. */
const read = (text: string): string => {
  const p = taskProfile(text)
  const flags = [p.skipRun ? 'norun' : '', p.noEdit ? 'noedit' : '', p.advice ? 'advice' : '', p.about ? `about:${p.about}` : ''].filter(Boolean).join(' ')
  return core(p) + (flags ? ` +${flags}` : '')
}
/** [the request, how 5.9 read it, how it reads now] */
type Row = [text: string, before: string, now: string]

// Questions about work. Each asks for an answer: how to do it, which way to choose, whether to.
const ADVICE: Row[] = [
  ['Which model should I use to fix the checkout bug?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['How do I fix this CSS animation?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['What should we improve about our onboarding design?', 'design/medium solo-review solo solo-review render', 'question/small answer answer answer none +advice about:design'],
  ['How would you fix the login bug?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['How would you design the onboarding flow?', 'design/medium solo-review solo solo-review render', 'question/small answer answer answer none +advice about:design'],
  ['How can I add a dark mode toggle to the settings page?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ["What's the best way to implement retries in the sync job?", 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Should we fix the flaky test or delete it?', 'bug/small solo-review solo attempts tests', 'question/small answer answer answer none +advice about:bug'],
  ['Is there a way to fix the flaky checkout test?', 'bug/small solo-review solo attempts tests', 'question/small answer answer answer none +advice about:bug'],
  ['Does this fix look right?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Did the build fail last night?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Is the login broken on staging?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['What would it take to add SSO?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Why should we refactor the data layer?', 'question/small answer answer answer none', 'question/small answer answer answer none +advice about:build'],
  ['Do you think we should redesign the dashboard?', 'question/small answer answer answer none', 'question/small answer answer answer none +advice about:design'],
  ['Can we add a dark mode toggle?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Could we make the export faster?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Tell me how to add a webhook to the billing service', 'build/medium solo-review solo solo-review tests', 'question/small answer answer answer none +advice about:build'],
  ['Explain how the retry helper handles errors', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Describe how you would implement SSO', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Can you tell me how to fix the header?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Can you recommend a fix for the header bug?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Could you suggest improvements to the onboarding design?', 'design/medium solo-review solo solo-review render', 'question/small answer answer answer none +advice about:design'],
  ['Would you mind explaining how to add and remove items?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Any tips for writing a good README?', 'question/small answer answer answer none', 'question/small answer answer answer none +advice about:writing'],
  ['Thoughts on the new header design?', 'design/medium solo-review solo solo-review render', 'question/small answer answer answer none +advice about:design'],
  ["What's a good colour palette for a finance app?", 'question/small answer answer answer none', 'question/small answer answer answer none +advice about:design'],
  ['I want to add dark mode, how would I do it?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['The build is red. How do I fix it?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Kako da popravim grešku u korpi?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['What do you think of the cart refactor?', 'question/small answer answer answer none', 'question/small answer answer answer none +advice about:build'],
  ['How should we fix the login bug?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ["I'm wondering whether we should rewrite the importer", 'writing/medium solo solo solo reread', 'question/small answer answer answer none +advice about:writing'],
  ['Not sure if I should fix this in the parser or the lexer', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Why does it fail and how do I fix it?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Why not just add a cache here?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['How about we add a dark mode toggle?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['How can you tell if the build is green?', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['Could it be the cache that breaks the build?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['The build is red, explain why', 'build/small solo solo solo tests', 'question/small answer answer answer none +advice about:build'],
  ['how to fix login', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['fix?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
  ['Fix it?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +advice about:bug'],
]

// Questions that are a decision or a lookup: still that kind of work, but a short one, with no handoff.
const DECISIONS: Row[] = [
  ['Which library should I use to build the charts?', 'technical/small solo solo solo challenge', 'technical/small solo solo solo challenge +advice'],
  ['Which is better for this app, SQLite or Postgres?', 'research/medium solo-review solo solo-review sources', 'research/small solo solo solo sources +advice'],
  ['What are the best options for caching route results?', 'research/medium solo-review solo solo-review sources', 'research/small solo solo solo sources +advice'],
  // Asked for as work, with sources: still checked by someone who did not find them.
  ['Compare SQLite and Postgres for this app with sources', 'research/medium solo-review solo solo-review sources', 'research/medium solo solo solo-review sources'],
]

// Questions about what went wrong. Answering one is real work (a diagnosis), and still not a fix.
const DIAGNOSIS: Row[] = [
  ['why is the build failing?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
  ['Why does the checkout test fail intermittently on CI?', 'bug/small solo-review solo attempts tests', 'bug/small solo solo solo tests +advice'],
  ['Can you explain why this build fails?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
  ['The export button crashes on empty lists. Any idea why?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
  ['How come the tests pass locally but fail on CI?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
  ['Help me understand why the build fails', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
  ['Build fails on CI. Why?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +advice'],
]

// Requests, however politely or tersely they are put. None of these may turn into a question.
const REQUESTS: Row[] = [
  ['Could you fix the progress bar?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Can you fix the progress bar?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Would you fix the flaky checkout test?', 'bug/small solo-review solo attempts tests', 'bug/small solo-review solo attempts tests'],
  ['Would you mind fixing the header alignment?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Please add a dark mode toggle to the settings page', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Can you add a dark mode toggle to the settings page?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['I need you to implement the export endpoint', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Any chance you could fix the header?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['any way you could add an export button?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Can someone look at the failing build?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Fix the login bug', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['fix login', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['login broken', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['pls fix', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['can u fix the login', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['can you fix', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['yes, fix it', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Fix it please?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Add a dark mode toggle to the settings page?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Can you help me fix the cart total?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Help me fix the build', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Can you take a look at why the tests fail?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Can you make sure the tests pass?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['We need to fix the login bug', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ["Let's add a retry to the sync job", 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Do you mind adding a test for the parser?', 'question/small answer answer answer tests', 'other/small answer answer answer tests'],
  ['This has to be fixed before the release: the cart total is wrong', 'bug/small solo-review solo solo-review tests', 'bug/small solo-review solo solo-review tests'],
  ['popravi grešku u korpi, ne radi dugme za plaćanje', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
]

// A question and a request in one message: the request is kept.
const MIXED: Row[] = [
  ['Why does the build fail? Fix it.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['How do I fix this CSS animation? Never mind, just fix it.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Explain why the build fails, then fix it.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Explain the failure and add a regression test.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Fix the flaky test, and explain what caused it.', 'bug/small solo-review solo attempts tests', 'bug/small solo-review solo attempts tests'],
  ['Can you explain the retry helper and then add a test for it?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ["What's wrong with the header, fix it", 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['What is wrong with the login page? Please fix it.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ["Don't explain, just fix the build.", 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Can you tell me if the build is green and fix it if not?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Which is better, an index or a cache? Implement the better one.', 'research/medium solo-review solo solo-review sources', 'research/medium solo solo solo-review sources'],
  ['What does the retry helper do? Also rename it to backoff.', 'question/small answer answer answer none', 'other/medium solo solo solo none'],
  ['The checkout is broken again. Can you look into it?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Why is this still failing?? Please fix.', 'bug/small solo-review solo attempts tests', 'bug/small solo-review solo attempts tests'],
  ['Is it possible to add a dark mode toggle? If so, add it.', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Add dark mode. Does that make sense?', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Tests are failing after the last merge, what happened? I need this fixed today.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ["Getting a 500 on /checkout. Ideas? Fix if it's quick.", 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Could you please look at why the header is broken and fix it?', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Do we have tests for the parser? If not, write some.', 'question/small answer answer answer tests', 'other/small answer answer answer tests'],
  ['Where is the retry helper defined? I want you to rename it.', 'question/small answer answer answer none', 'other/small answer answer answer none'],
  ['The app crashes on start — why? Logs attached. Fix asap.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
]

// What the user ruled out. Only a rule about everything counts; a constraint on the work is not a ban on doing it.
const LIMITS: Row[] = [
  ['Can you explain why this build fails? No code changes.', 'bug/small solo solo solo tests', 'question/small answer answer answer none +noedit advice about:bug'],
  ['Write a migration plan only. Do not edit or run anything.', 'technical/small solo-review solo solo-review challenge', 'technical/small solo-review solo solo-review challenge +norun noedit'],
  ["Fix the bug but don't run the tests.", 'bug/small solo solo solo tests', 'bug/small solo solo solo tests +norun'],
  ["Review the cart module. Don't change anything.", 'review/small answer answer answer challenge', 'review/small answer answer answer challenge +noedit'],
  ['Diagnose the crash without touching the code.', 'bug/small solo solo solo tests', 'question/small answer answer answer none +noedit advice about:bug'],
  ['Plan the fix for the login bug. Do not edit anything.', 'bug/small solo solo solo tests', 'question/small answer answer answer none +noedit advice about:bug'],
  ["Just give me a plan for the migration, don't implement it yet.", 'build/small solo-review solo solo-review tests', 'question/small answer answer answer none +noedit advice about:build'],
  ["Why is the login failing? Don't fix it yet, just tell me.", 'bug/small solo solo solo tests', 'question/small answer answer answer none +noedit advice about:bug'],
  ['What went wrong with the deploy? Explanation only.', 'question/small answer answer answer none', 'question/small answer answer answer none +noedit advice'],
  ["What's your take on the cart refactor? Don't change anything yet.", 'question/small answer answer answer none', 'question/small answer answer answer none +noedit advice about:build'],
  ['Not asking you to fix it, what would it take to fix the importer?', 'bug/small solo solo solo tests', 'question/small answer answer answer none +noedit advice about:bug'],
  ['I just want to understand why the cache misses. No changes.', 'other/small answer answer answer none', 'question/small answer answer answer none +noedit advice'],
  ['Read-only: audit the entire auth system for security holes.', 'review/large solo-review solo solo-review challenge', 'review/large solo-review solo solo-review challenge +noedit'],
  ['Implement the cache without running anything.', 'build/small solo solo solo tests', 'build/small solo solo solo tests +norun'],
  ["Don't run or edit anything, just outline how you would build the importer.", 'build/small solo solo solo tests', 'question/small answer answer answer none +norun noedit advice about:build'],
  ['Do not change files. Run the tests.', 'question/small answer answer answer tests', 'other/small answer answer answer tests +noedit'],
  ['Fix the failing test without changing the public API.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ["Fix the code, don't change the tests.", 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ["Add a retry, but don't commit it.", 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Refactor the parser. No changes to the public API.', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ["Deprecate the old endpoint but don't remove it yet.", 'other/small answer answer answer none', 'other/small answer answer answer none'],
  ['Only the plan needs fixing.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['Never mind the plan, fix the build.', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
]

// Work judged by eye, and small changes to how something looks.
const LOOKS: Row[] = [
  ['Please make our startup screen look good.', 'build/small solo solo solo tests', 'design/medium solo solo solo-review render'],
  ['Polish the onboarding flow', 'other/small answer answer answer none', 'design/medium solo solo solo-review render'],
  ['Can you make the pricing page feel more premium?', 'build/small solo solo solo tests', 'design/medium solo solo solo-review render'],
  ['Restyle the sidebar', 'other/small answer answer answer none', 'design/medium solo solo solo-review render'],
  ['The settings page looks cluttered.', 'other/small answer answer answer none', 'design/medium solo solo solo-review render'],
  ['The modal is misaligned on small screens', 'other/small answer answer answer none', 'design/small solo solo solo render'],
  ['The header looks off on mobile, fix it', 'bug/small solo solo solo tests', 'bug/small solo solo solo render'],
  ['Implement the new settings page and make it look great', 'build/small solo solo solo tests', 'build/small solo solo solo render'],
  ['Make the dashboard look better and add a chart', 'build/large solo-review solo solo-review tests', 'build/large solo solo solo-review render'],
  ['Change the logo color to blue', 'design/medium solo-review solo solo-review render', 'design/small solo solo solo render'],
  ['Update the icon in the sidebar', 'design/medium solo-review solo solo-review render', 'design/small solo solo solo render'],
  ['Could you review the onboarding design and suggest improvements?', 'design/medium solo-review solo solo-review render', 'review/small answer answer answer challenge'],
  ['Make the code look cleaner', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Translate the README to Polish.', 'writing/small answer answer answer reread', 'writing/small answer answer answer reread'],
  ['The PR looks good, merge it.', 'other/small answer answer answer none', 'other/small answer answer answer none'],
]

// The requests scripts/checks/brief56.ts has always read, and a few short replies: nothing here may change, except that
// since 9.0 Auto sends only risky or hard work to a second pair of eyes (the first of the three routes).
const KEPT: Row[] = [
  ['Thanks!', 'talk/small answer answer answer none', 'talk/small answer answer answer none'],
  ['status?', 'talk/small answer answer answer none', 'talk/small answer answer answer none'],
  ['continue', 'other/small answer answer answer none', 'other/small answer answer answer none'],
  ['What does the retry helper do?', 'question/small answer answer answer none', 'question/small answer answer answer none +advice'],
  ['Fix the typo in the README title', 'other/small answer answer answer none', 'other/small answer answer answer none'],
  ['Rename the Northwind helper to routeHelper', 'other/small answer answer answer none', 'other/small answer answer answer none'],
  ['Add a dark mode toggle to the settings page', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Make the button blue', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['The login button does nothing when clicked, fix it', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['TypeError: cannot read properties of undefined (reading "id")\n    at loadCart (src/cart.ts:41:17)\nfix this', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
  ['The checkout test fails intermittently on CI, find the root cause and fix it', 'bug/small solo-review solo attempts tests', 'bug/small solo-review solo attempts tests'],
  ['The solver is too slow on large depots, optimize it until the benchmark passes under 2 seconds', 'build/small solo-review solo attempts tests', 'build/small solo-review solo attempts tests'],
  ['Fix the payment rounding bug in production invoices', 'bug/small solo-review solo solo-review tests', 'bug/small solo-review solo solo-review tests'],
  ['Migrate the customers table to the new schema in production', 'build/small solo-review solo solo-review tests', 'build/small solo-review solo solo-review tests'],
  ['Fix these:\n- the export button crashes on empty lists\n- dates show in UTC on the report page\n- the search box loses focus after each key', 'bug/large split solo split tests', 'bug/large split solo split tests'],
  ['Build a dashboard app for Harbor Audio with:\n- a sales chart\n- a returns table\n- CSV export\n- sign-in', 'build/large split solo split tests', 'build/large split solo split tests'],
  ['Implement the new pricing page and also add the yearly toggle; plus update the docs', 'build/large split solo split tests', 'build/large split solo split tests'],
  ['Refactor the entire data layer to use the new client across the whole app', 'build/large solo-review solo solo-review tests', 'build/large solo solo solo-review tests'],
  ['Implement an LRU cache with tests; the existing test suite must stay green', 'build/medium solo solo solo tests', 'build/medium solo solo solo tests'],
  ['Design a landing page for Harbor Audio headphones', 'design/medium solo-review solo solo-review render', 'design/medium solo solo solo-review render'],
  ['Design the schema for multi-tenant billing, which approach should we use?', 'technical/small solo-review solo solo-review challenge', 'technical/small solo-review solo solo-review challenge'],
  ['How should we cache route results? Compare the trade-offs', 'technical/small solo solo solo challenge', 'technical/small solo solo solo challenge'],
  ['Research the best noise-cancelling headphones under 300 dollars and compare them with sources', 'research/medium solo-review solo solo-review sources', 'research/medium solo solo solo-review sources'],
  ['Write a blog post announcing the Tide headphones', 'writing/small answer answer answer reread', 'writing/small answer answer answer reread'],
  ['Review my pull request for the cart refactor', 'review/small answer answer answer challenge', 'review/small answer answer answer challenge'],
  ['Deploy the site', 'other/small answer answer answer none', 'other/small answer answer answer none'],
  ['Build a pricing app with:\n- a pricing page\n- a checkout flow\n- an illustration', 'build/large split solo split tests', 'build/large split solo split tests'],
  ['Continue yesterday’s work', 'resume/small solo solo solo none', 'resume/small solo solo solo none'],
  ['Analyze this CSV and calculate the conversion rate', 'analysis/small solo solo solo recalculate', 'analysis/small solo solo solo recalculate'],
  ['Summarize this file for me', 'writing/small answer answer answer reread', 'writing/small answer answer answer reread'],
  ['This layout engine is tricky and complex, implement the new wrapping rules', 'build/small solo-review solo solo-review tests', 'build/small solo-review solo solo-review tests'],
  ['Implement the SQL module', 'build/small solo solo solo tests', 'build/small solo solo solo tests'],
  ['Fix this failing Python test', 'bug/small solo solo solo tests', 'bug/small solo solo solo tests'],
]

export default async function (c: Ctx): Promise<void> {
  const groups: [string, Row[]][] = [['questions about work', ADVICE], ['decisions and lookups', DECISIONS], ['diagnoses', DIAGNOSIS], ['requests', REQUESTS], ['mixed', MIXED], ['limits', LIMITS], ['looks', LOOKS], ['kept', KEPT]]
  const all = groups.flatMap(([, rows]) => rows)
  const short = (text: string): string => text.split('\n')[0].slice(0, 60)
  for (const [name, rows] of groups) {
    const wrong = rows.filter(([text, , now]) => read(text) !== now).map(([text, , now]) => `"${short(text)}": got ${read(text)}, wanted ${now}`)
    c.check(`intent: ${rows.length} ${name} read as expected`, wrong.length === 0, wrong.join(' | '))
  }
  const p = (text: string): TaskProfile => taskProfile(text)
  const routes = (text: string): TaskRoute[] => [taskRoute(p(text), { hands: true }), taskRoute(p(text), { hands: false }), taskRoute(p(text), { hands: true, max: true })]
  const makes = (reading: string): boolean => /^(?:bug|build|design|writing)\//.test(reading)
  // What 9.0 changed on purpose is left out of the comparison: ordinary work no longer goes past a second pair of eyes in Auto.
  const moved = (before: string, now: string): boolean => before !== now.split(' +')[0] && before.replace(' solo-review solo solo-review ', ' solo solo solo-review ') !== now.split(' +')[0]
  const changed = (rows: Row[]): number => rows.filter(([, before, now]) => moved(before, now)).length

  // ───────────── the five readings that were wrong in 5.9 ─────────────
  c.same('probe: "Which model should I use to fix the checkout bug?" is a question about a bug, answered, not bug work', [p('Which model should I use to fix the checkout bug?').kind, p('Which model should I use to fix the checkout bug?').about, ...routes('Which model should I use to fix the checkout bug?')], ['question', 'bug', 'answer', 'answer', 'answer'])
  c.same('probe: "How do I fix this CSS animation?" asks how, and is answered', [p('How do I fix this CSS animation?').kind, ...routes('How do I fix this CSS animation?')], ['question', 'answer', 'answer', 'answer'])
  c.same('probe: "What should we improve about our onboarding design?" is answered, with no design task and no reviewer', [p('What should we improve about our onboarding design?').kind, p('What should we improve about our onboarding design?').about, ...routes('What should we improve about our onboarding design?')], ['question', 'design', 'answer', 'answer', 'answer'])
  const explain = p('Can you explain why this build fails? No code changes.')
  c.check('probe: "Can you explain why this build fails? No code changes." is a question with edits ruled out, not a bug to fix', explain.kind === 'question' && explain.about === 'bug' && explain.noEdit === true && explain.advice === true && explain.check === 'none', JSON.stringify(explain))
  const plan = p('Write a migration plan only. Do not edit or run anything.')
  c.check('probe: "Write a migration plan only. Do not edit or run anything." keeps its work and rules out both running and editing', plan.kind === 'technical' && plan.skipRun === true && plan.noEdit === true && !plan.advice, JSON.stringify(plan))
  const startup = p('Please make our startup screen look good.')
  c.check('probe: "Please make our startup screen look good." is design work proved on the rendered screen', startup.kind === 'design' && startup.check === 'render' && !startup.advice && routes('Please make our startup screen look good.').join() === 'solo,solo,solo-review', JSON.stringify(startup))

  // ───────────── an answer is not a change ─────────────
  c.check('advice: every question about work is answered, in Auto and in Max, with nothing to run and nothing handed out', ADVICE.every(([text]) => p(text).kind === 'question' && p(text).advice === true && p(text).check === 'none' && routes(text).every((r) => r === 'answer')))
  c.check('advice: each says what it is about, so a note can speak of the subject without making it a task', ADVICE.filter(([text]) => !p(text).about).length <= 3 && ADVICE.every(([text]) => p(text).about !== 'question'), ADVICE.filter(([text]) => !p(text).about).map(([text]) => short(text)).join(' | '))
  c.check('advice: Auto sends no way-of-working note ahead of any of them', ADVICE.every(([text]) => autoNote(p(text), { team: true, spawn: true }).note === ''))
  c.check('advice: before, most of them read as work to do', ADVICE.filter(([, before]) => makes(before)).length >= ADVICE.length * 0.7, `${ADVICE.filter(([, before]) => makes(before)).length} of ${ADVICE.length} read as a bug, a build, a design or writing in 5.9; ${ADVICE.filter(([, before]) => /solo-review|attempts/.test(before)).length} of them with a reviewer or competing attempts`)
  c.check('advice: a short question that is a decision or a lookup stays one head, with no reviewer; asked for as research, it is checked by the one who did it, and by another only in Max', DECISIONS.slice(0, 3).every(([text]) => p(text).advice === true && routes(text).every((r) => r === 'solo' || r === 'answer')) && !p(DECISIONS[3][0]).advice && routes(DECISIONS[3][0]).join() === 'solo,solo,solo-review')
  c.check('"How would you …" asks; the same words as an instruction ask for the work', p('How would you fix the login bug?').kind === 'question' && p('Fix the login bug').kind === 'bug' && p('How would you design the onboarding flow?').kind === 'question' && p('Design the onboarding flow').kind === 'design')

  // ───────────── a diagnosis ─────────────
  c.check('diagnosis: asking what went wrong stays a failure to look into, marked as a question', DIAGNOSIS.every(([text]) => p(text).kind === 'bug' && p(text).advice === true && !p(text).about))
  c.check('diagnosis: one head, in Auto and in Max: no reviewer and no competing attempts at a fix nobody asked for', DIAGNOSIS.every(([text]) => routes(text).every((r) => r === 'solo')), DIAGNOSIS.filter(([, before]) => /solo-review|attempts/.test(before)).length + ' of them had a reviewer or attempts in 5.9')
  c.check('diagnosis: the note names it a diagnosis, not a fix', /a question about a failure \(a diagnosis is asked for, not a fix\)/.test(taskWords(p('why is the build failing?'))) && /a diagnosis is asked for, not a fix/.test(autoNote(p('why is the build failing?'), { team: true, spawn: true }).note))
  c.same('diagnosis: with how to fix it asked as well, it is a question to answer', [p('Why does it fail and how do I fix it?').kind, p('Why does it fail and how do I fix it?').about], ['question', 'bug'])

  // ───────────── a request stays a request ─────────────
  c.check('requests: none turns into a question, and none is marked as asking for an answer', REQUESTS.every(([text]) => p(text).kind !== 'question' && !p(text).advice), REQUESTS.filter(([text]) => p(text).kind === 'question' || p(text).advice).map(([text]) => short(text)).join(' | '))
  c.check('requests: "Could you fix …?", "Can you fix …?" and "Would you fix …?" are bugs to fix', ['Could you fix the progress bar?', 'Can you fix the progress bar?', 'Would you mind fixing the header alignment?', 'Any chance you could fix the header?'].every((t) => p(t).kind === 'bug' && routes(t)[0] === 'solo'))
  c.check('mixed: the request in a message that also asks is kept', MIXED.every(([text]) => p(text).kind !== 'question' && !p(text).advice), MIXED.filter(([text]) => p(text).kind === 'question' || p(text).advice).map(([text]) => short(text)).join(' | '))
  c.same('mixed: each half alone reads as itself', [p('Why does the build fail?').advice, p('Fix it.').advice, p('Why does the build fail? Fix it.').advice, p('Explain the failure and add a regression test.').kind, p('Explain how to add and remove items').kind], [true, undefined, undefined, 'bug', 'question'])
  c.same('mixed: "Don\'t explain, just fix the build." is the fix', [p("Don't explain, just fix the build.").kind, p("Don't explain, just fix the build.").noEdit], ['bug', undefined])

  // ───────────── what is ruled out ─────────────
  const limit = (text: string): string => [p(text).skipRun ? 'norun' : '', p(text).noEdit ? 'noedit' : ''].filter(Boolean).join(' ')
  c.same('limits: editing and running are ruled out separately, and together', ['Do not edit or run anything.', "Don't run or edit anything.", 'Do not change files. Run the tests.', "Fix the bug but don't run the tests.", 'Implement the cache without running anything.', 'Diagnose the crash without touching the code.', 'No code changes.', 'Plan only.', 'Read-only: audit the auth module.'].map(limit), ['norun noedit', 'norun noedit', 'noedit', 'norun', 'norun', 'noedit', 'noedit', 'noedit', 'noedit'])
  c.same('limits: a constraint on the work is not a ban on doing it', ['Fix the failing test without changing the public API.', "Fix the code, don't change the tests.", "Add a retry, but don't commit it.", 'Refactor the parser. No changes to the public API.', "Deprecate the old endpoint but don't remove it yet.", 'Only the plan needs fixing.', 'There are no changes in the diff, why?', 'Never mind the plan, fix the build.', "Make the header blue, don't make it bold."].map(limit), ['', '', '', '', '', '', '', '', ''])
  c.check('limits: the limits brief56 already read still read the same', p("Write my tests. Please don't run the tests.").skipRun === true && !p('Fix this build. ```Do not run code.```').skipRun && !p('Do not change files. Run the tests.').skipRun && p('Implement two modules:\n- generate orders\n- read orders\nDo not use external services or run code. Tests run elsewhere.').skipRun === true)
  c.check('limits: with every change ruled out, a fix or a build is a question to answer, never a task', ['Plan the fix for the login bug. Do not edit anything.', "Just give me a plan for the migration, don't implement it yet.", "Why is the login failing? Don't fix it yet, just tell me."].every((t) => p(t).kind === 'question' && p(t).noEdit === true && routes(t).every((r) => r === 'answer')))
  c.check('limits: Max never starts competing attempts where editing or running is ruled out, or only an answer was asked', all.every(([text]) => routes(text)[2] !== 'attempts' || (!p(text).noEdit && !p(text).skipRun && !p(text).advice)))
  const planNote = autoNote(plan, { team: true, spawn: true }).note
  c.check('limits: the plan-only request gets the note that respects limits, with no instruction to run or to fix', /Respect the user’s limits on execution/.test(planNote) && !/run the|run it|run everything|fix the cause/i.test(planNote), planNote)
  c.check('limits: in plain words, the reading says nothing is to be edited', /with nothing to be edited/.test(taskWords(p('Read-only: audit the entire auth system for security holes.'))), taskWords(p('Read-only: audit the entire auth system for security holes.')))

  // ───────────── judged by eye ─────────────
  c.check('looks: work on how something looks is proved on the rendered screen, whatever verb asks for it', ['Please make our startup screen look good.', 'Polish the onboarding flow', 'Can you make the pricing page feel more premium?', 'Restyle the sidebar', 'The header looks off on mobile, fix it', 'Implement the new settings page and make it look great', 'Make the dashboard look better and add a chart'].every((t) => p(t).check === 'render'))
  c.check('looks: and the note for it asks for the rendered screen', /rendered screen/.test(autoNote(startup, { team: true, spawn: true }).note) && /Evidence that counts: the rendered screen you looked at/.test(autoNote(startup, { team: true, spawn: true }).note))
  c.check('looks: a named test still wins, and words about code or a language are not about a screen', p('The header looks off on mobile, fix it until the snapshot tests pass').check === 'tests' && p('Make the code look cleaner').kind === 'build' && p('Make the code look cleaner').check === 'tests' && p('Translate the README to Polish.').kind === 'writing' && p('The PR looks good, merge it.').kind === 'other')
  c.same('looks: changing one named property is a small change in one head; designing something is not', [core(p('Change the logo color to blue')), core(p('Update the icon in the sidebar')), core(p('Design a landing page for Harbor Audio headphones'))], ['design/small solo solo solo render', 'design/small solo solo solo render', 'design/medium solo solo solo-review render'])
  c.check('looks: a simple request for a review is one answer, with no handoff', core(p('Could you review the onboarding design and suggest improvements?')) === 'review/small answer answer answer challenge')

  // ───────────── nothing else moved ─────────────
  c.check(`kept: all ${KEPT.length} requests brief56 reads, and the short replies, read exactly as in 5.9`, KEPT.every(([, before, now]) => !moved(before, now)), KEPT.filter(([, before, now]) => moved(before, now)).map(([text]) => short(text)).join(' | '))
  c.check('kept: and the only ones that no longer go past a second pair of eyes are neither risky nor hard', KEPT.filter(([, before, now]) => before !== now.split(' +')[0]).length === 3 && all.every(([text]) => taskRoute(p(text), { hands: true }) !== 'solo-review' || p(text).risky || p(text).hard))
  c.check('kept: requests read as in 5.9, except where 5.9 read a request as a question or missed that it is about looks', changed(REQUESTS) <= 4, `${changed(REQUESTS)} of ${REQUESTS.length} changed`)
  c.same('before and after: the readings that changed from 5.9, by group', Object.fromEntries(groups.map(([name, rows]) => [name, `${changed(rows)} of ${rows.length}`])), {
    'questions about work': '38 of 43',
    'decisions and lookups': '2 of 4',
    diagnoses: '1 of 7',
    requests: '1 of 28',
    mixed: '3 of 22',
    limits: '9 of 23',
    looks: '12 of 15',
    kept: '0 of 33',
  })
  c.check('the reading is the same every time, and says why in the request\'s own words', all.every(([text]) => JSON.stringify(p(text)) === JSON.stringify(p(text))) && p('How do I fix this CSS animation?').signals.includes('how do i') && p('Can you explain why this build fails? No code changes.').signals.includes('no code changes'), JSON.stringify([p('How do I fix this CSS animation?').signals, p('Can you explain why this build fails? No code changes.').signals]))
  c.check('odd input never throws and never hangs', ['', '   ', '?', '???', 'why?', 'fix?', 'don\'t', 'do not', 'no', 'without', 'can you', 'could you please', 'just', 'only.', 'how '.repeat(20_000), 'do not edit or run '.repeat(5_000), 'fix it, '.repeat(20_000), 'a'.repeat(200_000), undefined as unknown as string].every((t) => !!taskProfile(t).kind && !!taskRoute(taskProfile(t), { hands: true, max: true })))
  c.same('a short reply is still small talk, and the exports brief56 uses are all here', [p('Thanks!').signals[0], typeof taskWords, typeof taskRoute], [SMALL_TALK, 'function', 'function'])
  // The shapes other files import, so a rename fails here at type-check.
  const shapes: [TaskKind, TaskSize, TaskCheck, TaskRoute] = ['question', 'small', 'render', 'answer']
  c.check('the profile gained three optional fields and lost none', shapes.length === 4 && ['kind', 'size', 'parts', 'objective', 'hard', 'risky', 'check', 'signals'].every((k) => k in p('Fix the login bug')) && Object.keys(p('Can you explain why this build fails? No code changes.')).filter((k) => ['advice', 'noEdit', 'about'].includes(k)).length === 3)
}
