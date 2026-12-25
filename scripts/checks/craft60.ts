import type { Ctx } from './ctx'
import { autoNote, modeNote } from '../../src/main/prompts'
import { taskProfile, taskRoute, taskWords, type TaskProfile } from '../../src/shared/taskfit'
import { givenDesign, namesCode, seenFault } from '../../src/shared/verify-fit'
import outcome80 from './outcome80'

// What proves a change to a screen or to code, for requests that need more than one main check: a
// visual fault inside a code task is proved on the rendered screen as well as by its tests, a layout
// built to a given design is rendered beside that design, and a small change to named code is checked
// in scope with no claim for a check that did not run. Limits on editing and running still win, and
// simple turns still carry no note.
//
// Held out: none of these requests is in brief56 or intent60. Every row carries the reading of commit
// 611e7525 beside the reading wanted now, so the file is its own before-and-after. A reading is
// kind/size, the route with a team, the main check, what verify-fit adds, and what the Auto note asks
// as proof. Invented requests; pure, no hub, no model.

const proves = (note: string): string => {
  if (!note) return 'no note'
  const ev = /Evidence that counts: ([^\n]*)/.exec(note)?.[1] ?? ''
  return [
    /rendered screen/.test(ev) ? 'screen' : '',
    /tests?\b|what you ran/.test(ev) || /run the tests/i.test(note) ? 'tests' : '',
    /never claim an unrun check passed/i.test(note) ? 'no-false-pass' : '',
    /two (?:or three )?clearly different directions/.test(note) ? 'directions' : '',
    /restriction on edits/.test(note) ? 'no-edit' : '',
    /limits on execution/.test(note) ? 'no-run' : '',
  ].filter(Boolean).join(',') || 'note'
}
const team = { team: true, spawn: true }
const alone = { team: false, spawn: false }
const note = (text: string, ctx: typeof team = team): string => autoNote(taskProfile(text), ctx).note
const read = (text: string): string => {
  const p = taskProfile(text)
  const extra = [p.visual ? `visual:${p.visual}` : '', p.also ? `also:${p.also}` : ''].filter(Boolean).join(' ')
  return `${p.kind}/${p.size} ${taskRoute(p, { hands: true })} ${p.check}${extra ? ' ' + extra : ''} | ${proves(note(text))}`
}
/** [the request, how 611e7525 read it, how it reads now] */
type Row = [text: string, before: string, now: string]

// A fault seen on screen, often in named code whose tests pass. 611e7525 read most as a new design
// (directions, a reviewer) or as a test-only bug, and two not at all.
const FAULTS: Row[] = [
  ['The Save button in Header.tsx is misaligned on narrow windows; the unit tests still pass.', 'design/medium solo-review render | screen,directions', 'design/small solo render visual:fault also:tests | screen,tests,no-false-pass'],
  ['Fix the sidebar overlapping the chat on small screens in Sidebar.tsx', 'bug/small solo render | screen', 'bug/small solo render visual:fault also:tests | screen,tests,no-false-pass'],
  ['The modal close button is invisible in dark mode', 'other/small answer none | no note', 'design/small solo render visual:fault | screen'],
  ['The chart tooltip is cut off at the right edge of the Northwind dashboard', 'design/medium solo-review render | screen,directions', 'design/small solo render visual:fault | screen'],
  ['The tests pass but the checkout button is still misaligned in Firefox', 'design/medium solo-review render | screen,directions', 'design/small solo render visual:fault also:tests | screen,tests,no-false-pass'],
  ['The header looks off on mobile, fix it until the snapshot tests pass', 'bug/small solo tests | tests', 'bug/small solo tests visual:fault also:render | screen,tests,no-false-pass'],
  ['The order list overflows its card on phones, fix it in OrderList.tsx', 'bug/small solo tests | tests', 'bug/small solo render visual:fault also:tests | screen,tests,no-false-pass'],
  ['Labels in the Harbor Audio settings dialog are unreadable in light mode', 'other/small answer none | no note', 'design/small solo render visual:fault | screen'],
]
// A screen built in named code, to a given design or to a better look.
const MIXED: Row[] = [
  ['Implement the new pricing layout in PricingPage.tsx to match the mockup', 'build/small solo tests | no note', 'build/small solo render visual:match also:tests | screen,tests,no-false-pass'],
  ['Build the settings page in React with a dark theme that matches the design', 'design/medium solo-review render | screen,directions', 'design/medium solo render visual:match also:tests | screen,tests,no-false-pass'],
  ['Implement the Figma design for the onboarding screens in Onboarding.tsx', 'build/small solo tests | no note', 'build/small solo render visual:match also:tests | screen,tests,no-false-pass'],
  ['Restyle the sidebar in Sidebar.tsx', 'design/medium solo-review render | screen,directions', 'design/medium solo render visual:make also:tests | screen,tests,no-false-pass,directions'],
  ['Implement the new settings page and make it look great', 'build/small solo render | no note', 'build/small solo render visual:make | screen,tests,no-false-pass'],
]
// Small changes to named code: one short line on proof in scope.
const CODE: Row[] = [
  ['Add a parseDuration helper to src/shared/time.ts that accepts "1h30m"', 'build/small solo tests | no note', 'build/small solo tests | tests,no-false-pass'],
  ['Add unit tests for formatDate in date.ts', 'build/small solo tests | no note', 'build/small solo tests | tests,no-false-pass'],
  ['Implement the SQL module', 'build/small solo tests | no note', 'build/small solo tests | tests,no-false-pass'],
  ['Add a retry option to fetchOrders() in api.ts', 'build/small solo tests | no note', 'build/small solo tests | tests,no-false-pass'],
  ['Fix the off-by-one in paginate() in src/utils/page.ts', 'bug/small solo tests | tests', 'bug/small solo tests | tests,no-false-pass'],
]
// Read-only, no-change and no-run: the user's limits win over every check above.
const LIMITS: Row[] = [
  ['Review Header.tsx for layout bugs, read only, do not change anything', 'review/small answer challenge | no-edit', 'review/small answer challenge | no-edit'],
  ['Is the button cut off on Safari? Do not change anything.', 'question/small answer none | no-edit', 'question/small answer none | no-edit'],
  ['Why is the header misaligned on mobile?', 'question/small answer none | no note', 'question/small answer none | no note'],
  ['Fix the misaligned header in Header.tsx but do not run anything', 'bug/small solo render | no-false-pass,no-run', 'bug/small solo render visual:fault also:tests | no-false-pass,no-run'],
  ['Fix the race in sync.ts but do not run anything, I will run the tests myself', 'bug/small solo-review tests | no-false-pass,no-run', 'bug/small solo-review tests | no-false-pass,no-run'],
  ['Plan how to fix the overlapping tooltip in Chart.tsx. No code changes.', 'question/small answer none | no-edit', 'question/small answer none | no-edit'],
]
// Simple turns: nothing may be added to them.
const SIMPLE: Row[] = [
  ['thanks!', 'talk/small answer none | no note', 'talk/small answer none | no note'],
  ['What does the useSync hook do?', 'question/small answer none | no note', 'question/small answer none | no note'],
  ['Rename the variable cnt to count in stats.ts', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Fix the typo in README', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Make the button blue', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['Add a dark mode toggle to the settings page', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['Change the logo color to blue', 'design/small solo render | no note', 'design/small solo render visual:make | no note'],
  ['Add a loading spinner to the upload button in Upload.tsx', 'build/small solo tests | no note', 'build/small solo tests | no note'],
]
// Words that sound visual but are about data, memory or code: never a screen fault.
const NOT_SEEN: Row[] = [
  ['The API response is truncated after 1000 rows', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['The log output overflows the buffer on long runs', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['The memory usage overflows on large files', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Stack overflow in parser.ts when the input is deeply nested, fix it', 'bug/small solo tests | tests', 'bug/small solo tests | tests,no-false-pass'],
  ['Match the database schema to the spec', 'other/small answer tests | no note', 'other/small answer tests | no note'],
]

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const groups: [string, Row[]][] = [['visual faults', FAULTS], ['design and code', MIXED], ['small code changes', CODE], ['limits', LIMITS], ['simple turns', SIMPLE], ['not seen', NOT_SEEN]]
  const all = groups.flatMap(([, rows]) => rows)
  const short = (t: string): string => t.slice(0, 60)
  const p = (t: string): TaskProfile => taskProfile(t)
  for (const [name, rows] of groups) {
    const wrong = rows.filter(([t, , now]) => read(t) !== now).map(([t, , now]) => `"${short(t)}": got ${read(t)}, wanted ${now}`)
    check(`craft: ${rows.length} ${name} read as expected`, !wrong.length, wrong.join(' | '))
  }
  const changed = (rows: Row[]): number => rows.filter(([, before, now]) => before !== now).length
  same('before and after: the readings that changed from 611e7525, by group', Object.fromEntries(groups.map(([n, rows]) => [n, `${changed(rows)} of ${rows.length}`])), {
    'visual faults': '8 of 8',
    'design and code': '5 of 5',
    'small code changes': '5 of 5',
    limits: '1 of 6',
    'simple turns': '1 of 8',
    'not seen': '1 of 5',
  })
  // The changes in the last three groups only add a field or the no-false-pass clause; the note's shape is unchanged.
  const shapeOf = (r: string): string => r.replace(/ visual:\w+| also:\w+|,?no-false-pass/g, '')
  check('before and after: limits, simple turns and data words keep their kind, route, check and note shape', [...LIMITS, ...SIMPLE, ...NOT_SEEN].every(([, before, now]) => shapeOf(before) === shapeOf(now)), [...LIMITS, ...SIMPLE, ...NOT_SEEN].filter(([, b, n]) => shapeOf(b) !== shapeOf(n)).map(([t]) => short(t)).join(' | '))

  // ───────────── visual bugs are proved on the screen, even inside code tasks ─────────────
  check('faults: every visual fault asks for the rendered screen where it failed, before and after', FAULTS.every(([t]) => /Evidence that counts: [^\n]*the rendered screen where it failed, before and after/.test(note(t))), FAULTS.filter(([t]) => !/rendered screen where it failed/.test(note(t))).map(([t]) => short(t)).join(' | '))
  check('faults: reproduced on screen first, the cause fixed, then rendered again at another size and theme', FAULTS.every(([t]) => /Reproduce it on screen first/.test(note(t)) && /Fix the cause in the layout or styles/.test(note(t)) && /one other size and theme/.test(note(t))))
  check('faults: a fault is a fix, not a new design: no directions, no reviewer for a routine one', FAULTS.every(([t]) => !/different directions|strong references/.test(note(t)) && taskRoute(p(t), { hands: true }) === 'solo'))
  const named = FAULTS.filter(([t]) => namesCode(t))
  check('faults: where code or tests are named, the tests run as well, with a check that would have caught it', named.length >= 5 && named.every(([t]) => /Run the tests that cover what you changed, and add one that would have caught this/.test(note(t)) && /never claim an unrun check passed/.test(note(t))), `${named.length} named code`)
  check('faults: where nothing names code, no tests are asked for', FAULTS.filter(([t]) => !namesCode(t)).every(([t]) => !/tests/.test(note(t))))
  const snap = p('The header looks off on mobile, fix it until the snapshot tests pass')
  same('faults: a named test stays the main check (as intent60 reads it), and the screen is added beside it', [snap.check, snap.also, snap.visual], ['tests', 'render', 'fault'])
  check('faults: and its evidence names both, the tests first', /Evidence that counts: the failing case passing and the tests around it, with what you ran and what it printed, and the rendered screen where it failed, before and after; never claim an unrun check passed\./.test(note('The header looks off on mobile, fix it until the snapshot tests pass')))
  same('faults: in plain words', [taskWords(p(FAULTS[0][0])), taskWords(p(FAULTS[1][0])), taskWords(p('The modal flickers intermittently on Safari, fix it'))], ['a visual fault in something that exists, with something to run as the check', 'a visual bug', 'a hard visual bug'])

  // ───────────── a given design is matched, and its code still runs ─────────────
  const matched = MIXED.filter(([t]) => p(t).visual === 'match')
  check('match: a given design is rendered beside the result and matched, not reinterpreted, with no directions', matched.length === 3 && matched.every(([t]) => /The design is given: match it, do not reinterpret it/.test(note(t)) && /beside it at a small and a large size/.test(note(t)) && !/different directions/.test(note(t)) && /rendered screen beside the given design/.test(note(t))))
  check('match: the code that draws it is type-checked and tested, and nothing unrun is claimed', matched.every(([t]) => /Run the type check and the tests that cover the code you changed/.test(note(t)) && /never claim an unrun check passed/.test(note(t))))
  check('match: whoever builds it compares the screen with the design; with a team, someone else does too only where it is costly to get wrong', !/who did not build it/.test(note(MIXED[1][0])) && /who did not build it compare the rendered screen with the design/.test(note('Build the production payments page in React so that it matches the design')) && !/who did not build it/.test(note('Build the production payments page in React so that it matches the design', alone)))
  const restyle = note('Restyle the sidebar in Sidebar.tsx')
  check('make: a new look in named code keeps the design method and adds its tests', /two clearly different directions/.test(restyle) && /name the three weakest things and fix them/.test(restyle) && /Run the tests that cover the code you changed as well/.test(restyle) && /Evidence that counts: the rendered screen you looked at, not the code that draws it, and the tests/.test(restyle))
  same('match: the words that name a given design, and words that do not', [givenDesign('Implement the pricing layout to match the mockup'), givenDesign('Code up the attached wireframe'), givenDesign('Build it from the Figma file'), givenDesign('Match the database schema to the spec'), givenDesign('Build the design system'), givenDesign('Design a logo')], ['match the mockup', 'code up the attached wireframe', 'from the figma', null, null, null])

  // ───────────── small code changes: scoped proof, one short note ─────────────
  const smallCode = CODE.filter(([t]) => p(t).kind === 'build')
  check('code: a small change to named code gets one short note: the tests that cover it, a case that fails without it, what ran', smallCode.length === 4 && smallCode.every(([t]) => { const n = note(t); return n.length < 300 && /run the tests that cover what you changed, with a case that would fail without the change/.test(n) && /say what you ran and what it printed/.test(n) && /Never claim an unrun check passed/.test(n) }), smallCode.map(([t]) => note(t).length).join(','))
  check('code: alone, the same short note: it names no helper', smallCode.every(([t]) => note(t, alone) === note(t)))
  check('code: a bug in named code keeps the bug method and now rules out claiming an unrun check', /Keep it in one head/.test(note(CODE[4][0])) && /the failing case passing and the tests around it, with what you ran and what it printed; never claim an unrun check passed\./.test(note(CODE[4][0])))
  check('code: a risky or hard change keeps its reviewer and its run', /who did not build it review/.test(note('Refactor the auth middleware and keep the tests green')) && /never claim an unrun check passed/.test(note('Refactor the auth middleware and keep the tests green')))

  // ───────────── limits win ─────────────
  for (const [t] of LIMITS) {
    const n = note(t)
    const pr = p(t)
    if (pr.noEdit || pr.advice) check(`limits: "${short(t)}" asks for no render, no run and no fix`, !/Evidence that counts|Reproduce it on screen|render it|run the tests|Fix the cause/i.test(n), n)
  }
  const unrun = note('Fix the misaligned header in Header.tsx but do not run anything')
  check('limits: with running ruled out, a visual fix says nothing was rendered, asks for no run, and claims no pass', /limits on execution/.test(unrun) && /Nothing was rendered either: say so, and name what to look at on screen to confirm it\./.test(unrun) && /Never claim an unrun check passed/.test(unrun) && !/Run the tests|render it again|Reproduce it on screen/.test(unrun), unrun)
  check('limits: a no-run request with no screen gets no word about rendering', !/rendered/.test(note('Fix the race in sync.ts but do not run anything, I will run the tests myself')))
  check('limits: questions about a visual fault stay questions, with no visual work read into them', LIMITS.filter(([t]) => p(t).kind === 'question').every(([t]) => !p(t).visual && !p(t).also))

  // ───────────── simple turns stay bare ─────────────
  check('simple: no note at all, with a team or alone', SIMPLE.every(([t]) => note(t) === '' && note(t, alone) === ''), SIMPLE.filter(([t]) => note(t) !== '').map(([t]) => short(t)).join(' | '))
  const plain = modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8 })
  const maxFor = (t: string) => modeNote('ultra', { lead: true, ...team, task: p(t) })
  const maxProof = maxFor('Fix the misaligned save button in Header.tsx. Unit tests still pass.')
  check('Max requires both rendered evidence and regression tests for visual bugs in code', /rendered screen where it failed, before and after/.test(maxProof) && /tests/.test(maxProof), maxProof)
  check('Max respects no-run limits ahead of visual checks', !/rendered screen where it failed/.test(maxFor('Fix the misaligned header in Header.tsx but do not run anything')))
  check('simple: Max adds nothing for a small UI change either', modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8, task: p('Add a dark mode toggle to the settings page') }) === plain)
  const extra = [...FAULTS, ...MIXED, ...CODE].map(([t]) => note(t).length)
  check('every note is one closed block, under 900 characters, with nothing in capitals', [...all.map(([t]) => t), 'Fix these:\n- the export button is cut off on mobile\n- the totals are wrong in report.ts\n- the search box loses focus'].every((t) => { const n = note(t); return n === '' || (/^<way-of-working mode="auto">\n[\s\S]+\n<\/way-of-working>\n\n$/.test(n) && n.length < 900 && !/\b[A-Z]{4,}\b/.test(n)) }), `longest ${Math.max(...extra)}`)

  // ───────────── not about a screen ─────────────
  check('not seen: data, memory and stack words are never a screen fault', NOT_SEEN.every(([t]) => !p(t).visual && seenFault(t) === null))
  same('not seen: the fault words, and the subjects that make them about data', [seenFault('The Save button is misaligned'), seenFault('The API response is truncated'), seenFault('Stack overflow in the parser input'), seenFault('The text field is cut off'), seenFault('The test output is cut off in the terminal')], ['misaligned', null, null, 'cut off', null])
  check('a multi-part list keeps its parts and its split; the visual part adds the screen to its evidence', (() => {
    const t = 'Fix these:\n- the export button is cut off on mobile\n- the totals are wrong in report.ts\n- the search box loses focus'
    return taskRoute(p(t), { hands: true }) === 'split' && /in 3 parts/.test(taskWords(p(t))) && /These read as separate failures/.test(note(t)) && /rendered screen where it failed/.test(note(t))
  })())

  // ───────────── the shape, determinism and odd input ─────────────
  check('also is only ever the other check, and only for visual work', all.every(([t]) => { const x = p(t); return !x.also || (x.visual && x.also !== x.check && (x.check === 'tests' || x.check === 'render')) }))
  check('the same words always read the same', all.every(([t]) => JSON.stringify(p(t)) === JSON.stringify(p(t)) && note(t) === note(t)))
  const t0 = Date.now()
  const odd = ['', '   ', 'cut off', 'misaligned', 'overflow '.repeat(30_000), 'the button is '.repeat(20_000) + 'misaligned', 'match the mockup '.repeat(10_000), undefined as unknown as string]
  check('odd input never throws and stays fast', odd.every((t) => typeof taskProfile(t).kind === 'string' && typeof autoNote(taskProfile(t), team).note === 'string' && typeof seenFault(t) !== 'undefined') && Date.now() - t0 < 2000, `${Date.now() - t0} ms`)

  // What the person asked for, as the outcome to test (8.0): acceptance steps, coupled parts, limits, film or software.
  await outcome80(c)
}
