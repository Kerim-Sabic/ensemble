import type { Ctx } from './ctx'
import { autoNote, modeNote, oneNewPage, spareNote } from '../../src/main/prompts'
import { taskProfile, taskRoute, taskWords, type TaskProfile } from '../../src/shared/taskfit'
import { acceptSteps, coupling, listedParts, requirements, surfaceOf } from '../../src/shared/outcome-fit'

// The outcome the person asked for, as the thing to test (8.0). A request to build an app is proved by
// the app being used the way its user will use it: the main flow, and the states the request names (a
// reload that keeps what was entered, a failure it recovers from, an input it refuses, a phone). Parts
// that depend on each other are one piece of work, however they are listed. A failure to handle is not a
// failure that happened. And explicit limits (plan only, no code yet, offline, no runs) are kept.
//
// Held out: none of these requests is in brief56, intent60 or craft60, apart from the controls named as
// such. Every row carries the reading of 7.0.8 (commit 0af96f85) beside the reading wanted now, so the
// file is its own before-and-after. A reading is kind/size, the parts listed, the route with a team, the
// main check, what the request adds to it, and whether Auto sends a note. Invented requests; pure, no
// hub, no model.

const team = { team: true, spawn: true }
const alone = { team: false, spawn: false }
const told = new Set(['build', 'research'])
const p = (t: string): TaskProfile => taskProfile(t)
const note = (t: string, ctx: typeof team = team): string => autoNote(p(t), { ...ctx, told }).note
const read = (t: string): string => {
  const x = p(t)
  const extra = [x.visual ? `visual:${x.visual}` : '', x.coupled ? 'coupled' : '', x.film ? `film:${x.film}` : '', x.accept ? `accept:${x.accept.join('+')}${x.surface ? '@' + x.surface : ''}` : '', x.noEdit ? 'noedit' : '', x.skipRun ? 'norun' : '', x.offline ? 'offline' : '', x.coding ? 'coding' : ''].filter(Boolean).join(' ')
  return `${x.kind}/${x.size} ${x.parts > 1 ? `${x.parts} parts ` : ''}${taskRoute(x, { hands: true })} ${x.check}${extra ? ' ' + extra : ''} | ${autoNote(x, team).note ? 'note' : 'no note'}`
}
/** [the request, how 7.0.8 read it, how it reads now] */
type Row = [text: string, before: string, now: string]

// Parts that use each other, share their subject or are layers of one change. 7.0.8 handed them out as
// independent; one read a build as a bug because its last step was "retry on failure".
const COUPLED: Row[] = [
  ['Add a "remember me" checkbox to login: update the form, the API endpoint and also the session cookie; plus add tests', 'build/large 3 parts split tests | note', 'build/medium 3 parts solo tests coupled accept:persist | note'],
  ['Implement password reset: add the API route, also the email template, and also the reset form that calls the route', 'build/large 3 parts split tests | note', 'build/medium 3 parts solo-review tests coupled | note'],
  ['Add an orders table migration, also the repository that reads it, and also the endpoint that returns orders, plus the page that lists them', 'build/large 4 parts split tests coding | note', 'build/medium 4 parts solo-review tests coupled coding | note'],
  ['Rename the field userId to accountId across the API and also the client; plus update the tests', 'other/large 3 parts split tests | note', 'other/medium 3 parts solo tests coupled | no note'],
  ['Refactor the auth module, also update every caller, and also fix the tests that break', 'bug/large 3 parts split tests coding | note', 'build/medium 3 parts solo-review tests coupled coding | note'],
  ['Add stripe checkout to the app; also handle the webhook; also show the receipt page after payment', 'build/large 3 parts split tests | note', 'build/medium 3 parts solo-review tests coupled | note'],
  ['Implement the upload flow: 1) presigned URL endpoint 2) client uploader that uses it 3) progress UI 4) retry on failure', 'bug/small solo tests | note', 'build/medium 4 parts solo tests coupled accept:recover | note'],
  ['Build a todo app with:\n- a list of todos\n- adding a todo\n- marking a todo done\n- persistence in localStorage', 'build/large 4 parts split tests | note', 'build/large 4 parts solo tests coupled accept:flow+persist@screen | note'],
  ['Build a booking app for a hair salon with:\n- a calendar to pick a slot\n- a booking form\n- an admin page to see bookings\n- email confirmation', 'build/large 4 parts split tests | note', 'build/large 4 parts solo tests coupled accept:flow@screen | note'],
  ['Fix these:\n- the cart total ignores discounts\n- the checkout page shows the wrong total\n- the order email shows the wrong total', 'bug/large 3 parts split render visual:fault | note', 'bug/medium 3 parts solo tests coupled | note'],
  ['Build a chat app with rooms; messages must survive a refresh and reconnect after the network drops', 'build/large 2 parts split tests | note', 'build/large solo tests accept:flow+persist+recover@screen | note'],
  ['Add tags to notes: a tags column, also the endpoint to set them, and also the tag chips in the editor', 'build/large 3 parts split tests coding | note', 'build/medium 3 parts solo tests coupled coding | note'],
  ['Add CSV import: parse the file, also validate each row, and also show the rows that failed', 'bug/large 3 parts split tests | note', 'build/medium 3 parts solo tests coupled accept:refuse | note'],
  ['Set up CI: lint, also unit tests, also a build step', 'build/large 3 parts split tests coding | note', 'build/medium 3 parts solo tests coupled coding | note'],
]
// Controls: parts that read as independent are still handed out at once.
const SEPARATE: Row[] = [
  ['Build a dashboard app for Harbor Audio with:\n- a sales chart\n- a returns table\n- CSV export\n- sign-in', 'build/large 4 parts split tests | note', 'build/large 4 parts split tests accept:flow@screen | note'],
  ['Implement the new pricing page and also add the yearly toggle; plus update the docs', 'build/large 3 parts split tests | note', 'build/large 3 parts split tests | note'],
  ['Build a pricing app with:\n- a pricing page\n- a checkout flow\n- an illustration', 'build/large 3 parts split tests | note', 'build/large 3 parts split tests accept:flow@screen | note'],
  ['Build a site with:\n- a home page\n- an about page\n- a contact page', 'build/large 3 parts split tests | note', 'build/large 3 parts split tests visual:make accept:flow@screen | note'],
  ['Fix these:\n- the export button crashes on empty lists\n- dates show in UTC on the report page\n- the search box loses focus after each key', 'bug/large 3 parts split tests | note', 'bug/large 3 parts split tests accept:refuse+interact | note'],
  ['Write docs for the API and also a changelog; plus a migration guide', 'other/large 3 parts split none | note', 'other/large 3 parts split none | note'],
  ['Research pricing of Vercel and also Netlify; plus Cloudflare Pages', 'research/large 3 parts split sources | note', 'research/large 3 parts split sources | note'],
  ['Fix these:\n- the map does not load on Firefox\n- the newsletter form sends twice\n- the footer links are stale', 'bug/large 3 parts split tests | note', 'bug/large 3 parts split tests | note'],
  ['Build a backend with:\n- an orders API\n- a users API\n- a billing API', 'build/large 3 parts split tests coding | note', 'build/large 3 parts split tests accept:flow@api coding | note'],
]
// A failure to handle, in something to be built, is not a failure that happened. The last five are
// failures that did happen, and stay bugs.
const STATES: Row[] = [
  ['Make a landing page with a signup form that validates email and shows an error when the server rejects it', 'bug/small solo tests | note', 'design/medium solo render visual:make accept:refuse | note'],
  ['Add error handling to the importer', 'bug/small solo tests | note', 'build/small solo tests | no note'],
  ['Add retry on failure to the upload', 'bug/small solo tests | note', 'build/small solo tests | no note'],
  ['Create an alert when the job fails', 'bug/small solo tests | note', 'build/small solo tests | no note'],
  ['Build a form that does not submit when the email is invalid', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['The login form shows an error when I enter the right password', 'bug/small solo-review tests | note', 'bug/small solo-review tests accept:refuse | note'],
  ['Fix the form so it shows an error when the email is invalid', 'bug/small solo tests | note', 'bug/small solo tests accept:refuse | note'],
  ['Make it stop crashing on empty input', 'bug/small solo tests | note', 'bug/small solo tests accept:refuse | note'],
  ['Build fails on CI with an error when I push', 'bug/small solo tests | note', 'bug/small solo tests | note'],
  ['Add a retry to the uploader. It currently fails on flaky networks.', 'bug/small solo-review tests | note', 'bug/small solo-review tests accept:recover | note'],
]
// Something whole to build: its main flow comes first, then the states the request names.
const APPS: Row[] = [
  ['Build a habit tracker web app. Users can add habits, check them off each day, see streaks, and data should persist after reload.', 'build/large solo-review tests | note', 'build/large solo tests accept:flow+persist@screen | note'],
  ['Build an expense tracker for me: add expenses, categories, monthly totals, and export to CSV. It must work on my phone.', 'build/small solo tests | no note', 'build/large solo tests accept:flow+mobile@screen | note'],
  ['Create a kanban board app with drag and drop between columns, saved to the backend', 'build/large solo-review tests | note', 'build/large solo tests accept:flow+persist@screen | note'],
  ['Build a full-stack notes app with sign-in, a notes list, an editor and sync across devices', 'build/large solo-review tests | note', 'build/large solo-review tests accept:flow+persist@screen | note'],
  ['Build a notes app that works offline', 'build/large solo-review tests | note', 'build/large solo tests accept:flow+recover@screen | note'],
  ['Build a quiz game for kids with 10 questions and a score at the end', 'build/large solo-review tests | note', 'build/large solo tests accept:flow@screen | note'],
  ['Build me a simple website for my bakery with a menu and contact form', 'build/large solo-review tests | note', 'build/large solo tests visual:make accept:flow@screen | note'],
  ['Build a CLI tool that converts CSV to JSON', 'build/large solo-review tests | note', 'build/large solo tests accept:flow@cli | note'],
  ['Build a REST API for a library: books, members, loans, with tests', 'build/large solo-review tests coding | note', 'build/large solo tests accept:flow@api coding | note'],
  ['Build an app that analyzes films and scores pacing', 'build/large solo-review tests | note', 'build/large solo tests accept:flow@screen | note'],
  ['Build a plant-watering reminder app; reminders must survive a phone restart', 'build/large 2 parts split tests | note', 'build/large solo tests accept:flow+persist+mobile@screen | note'],
  ['Make a tip calculator that is easy to use with one thumb on a small screen', 'build/small solo tests | no note', 'build/large solo tests accept:flow+mobile@screen | note'],
]
// Failures, some reported with none of the usual words: each is proved in the state it names.
const FAILURES: Row[] = [
  ['The app loses my draft when I refresh the page, fix it', 'bug/small solo tests | note', 'bug/small solo tests accept:persist | note'],
  ['After the app crashes the chat is gone when I reopen it. Make it recover the unsent message.', 'bug/small solo tests | note', 'bug/small solo tests accept:persist+recover | note'],
  ['On my phone the menu does not open when I tap it, fix it', 'bug/small solo tests | note', 'bug/small solo tests accept:mobile+interact | note'],
  ['The checkout works on desktop but on iPhone the Pay button does nothing', 'other/small answer none | no note', 'bug/small solo tests accept:mobile+interact | note'],
  ['Fix the offline mode: when the network drops the queue should retry and not duplicate orders', 'bug/small solo tests | note', 'bug/small solo tests accept:recover | note'],
  ['Nothing happens when I click Save', 'other/small answer none | no note', 'bug/small solo tests accept:interact | note'],
  ['The page keeps loading forever', 'other/small answer none | no note', 'bug/small solo tests | note'],
  ['The app is unresponsive after login', 'other/small answer none | no note', 'bug/small solo tests | note'],
  ['Settings looks broken, fix it', 'bug/small solo tests | note', 'bug/small solo render visual:fault | note'],
  ['The login button does nothing when clicked, fix it', 'bug/small solo tests | note', 'bug/small solo tests accept:interact | note'],
  ['Sync keeps creating duplicate entries after the connection drops', 'other/small answer none | no note', 'bug/small solo tests accept:recover | note'],
  ['The cart forgets my items after I log out and back in, fix it', 'bug/small solo tests | note', 'bug/small solo tests accept:persist | note'],
]
// What the user ruled out or limited. The last four are controls: words that sound like a limit and are not one.
const LIMITS: Row[] = [
  ['Plan the onboarding redesign only, no code yet', 'design/small solo render visual:make | no note', 'design/small solo render visual:make noedit | note'],
  ['Research and plan only: how should we build the notifications service? Do not edit anything.', 'research/small solo sources noedit | note', 'research/small solo sources noedit | note'],
  ['Outline the approach only; I will build it', 'build/medium 2 parts solo tests | note', 'question/small 2 parts answer none noedit | note'],
  ['No code yet, just think about the data model', 'other/small answer none | no note', 'other/small answer none noedit | note'],
  ['Build a chat app with rooms; messages must survive a refresh. Do not run anything, I will try it myself.', 'build/large 2 parts split tests norun | note', 'build/large solo tests accept:flow+persist@screen norun | note'],
  ['Work offline only: fix the import script, no network calls', 'bug/small solo tests coding | note', 'bug/small solo tests offline coding | note'],
  ['Compare the two charting libraries in node_modules in depth, with sources, without the internet', 'research/medium solo-review sources | note', 'research/medium solo sources offline | note'],
  ['Only the plan needs fixing.', 'bug/small solo tests | note', 'bug/small solo tests | note'],
  ['Plan the migration first, then implement it', 'build/small solo-review tests | note', 'build/small solo-review tests | note'],
  ['The app should work offline', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Investigate the crash only in Safari', 'bug/small solo tests | note', 'bug/small solo tests | note'],
  ['Build the export but skip running the tests, CI will do it', 'build/small solo tests coding | note', 'build/small solo tests norun coding | note'],
  ['Fix the parser, and don\'t skip the tests', 'bug/small solo tests coding | note', 'bug/small solo tests coding | note'],
]
// A film to make or edit is not software; software whose subject is video is.
const FILM: Row[] = [
  ['Make a 30 second launch video for the Northwind app, 16:9 and a 9:16 cutdown', 'build/large solo-review tests | note', 'build/large solo render film:make | note'],
  ['Make a launch video and also a 9:16 cutdown; plus add captions', 'build/large 3 parts split tests | note', 'build/medium 3 parts solo render coupled film:make | note'],
  ['Fix the audio sync in this clip', 'bug/small solo tests | note', 'bug/small solo render film:edit | note'],
  ['Create an animated explainer about how our API works', 'build/small solo tests coding | note', 'build/small solo render film:make | no note'],
  ['Fix the native video review so a 16-clip review does not show a false gap after trimmed audio samples', 'bug/small solo tests | note', 'bug/small solo tests | note'],
  ['Add video upload to the dashboard with a progress bar', 'build/medium solo tests | note', 'build/medium solo tests | note'],
  ['Implement subtitle rendering in player.ts', 'build/small solo tests coding | note', 'build/small solo tests coding | note'],
  ['Build an app that creates launch videos', 'build/large solo-review tests | note', 'build/large solo tests accept:flow@screen | note'],
  ['Add a trim handle to the clip timeline component', 'build/small solo tests coding | note', 'build/small solo tests coding | note'],
]
// Simple turns, and words that only sound like a failure or a product: nothing may be added to them.
const SIMPLE: Row[] = [
  ['Thanks!', 'talk/small answer none | no note', 'talk/small answer none | no note'],
  ['status?', 'talk/small answer none | no note', 'talk/small answer none | no note'],
  ['What does the retry helper do?', 'question/small answer none | no note', 'question/small answer none | no note'],
  ['Fix the typo in the README title', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Make the button blue', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['Add a dark mode toggle to the settings page', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['The sale will not start until Monday, update the banner', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['The store is not open on Sundays, add that to the footer', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['She is stuck in traffic, reschedule the call', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['This doesn\'t update the docs, add that', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['Create a tool tip for the save button', 'build/small solo tests | no note', 'build/small solo tests | no note'],
  ['Rename the Northwind helper to routeHelper', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Deploy the site', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['Write a script that renames files', 'other/small answer none | no note', 'other/small answer none | no note'],
  ['How do I make the form show an error when the email is invalid?', 'question/small answer none | no note', 'question/small answer none | no note'],
]

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const groups: [string, Row[]][] = [['coupled parts', COUPLED], ['separate parts', SEPARATE], ['states to build or failures', STATES], ['apps', APPS], ['failures', FAILURES], ['limits', LIMITS], ['film or software', FILM], ['simple turns', SIMPLE]]
  const all = groups.flatMap(([, rows]) => rows)
  const short = (t: string): string => t.split('\n')[0].slice(0, 60)
  for (const [name, rows] of groups) {
    const wrong = rows.filter(([t, , now]) => read(t) !== now).map(([t, , now]) => `"${short(t)}": got ${read(t)}, wanted ${now}`)
    check(`outcome: ${rows.length} ${name} read as expected`, !wrong.length, wrong.join(' | '))
  }
  const changed = (rows: Row[]): number => rows.filter(([, before, now]) => before !== now).length
  same('before and after: the readings that changed from 7.0.8, by group', Object.fromEntries(groups.map(([n, rows]) => [n, `${changed(rows)} of ${rows.length}`])), {
    'coupled parts': '14 of 14',
    'separate parts': '5 of 9',
    'states to build or failures': '8 of 10',
    apps: '12 of 12',
    failures: '12 of 12',
    limits: '7 of 13',
    'film or software': '5 of 9',
    'simple turns': '0 of 15',
  })

  // ───────────── coupled work stays in one head ─────────────
  const routes = (t: string): string[] => [taskRoute(p(t), { hands: true }), taskRoute(p(t), { hands: false }), taskRoute(p(t), { hands: true, max: true })]
  check('coupled: 7.0.8 handed thirteen of these out as independent parts', COUPLED.filter(([, before]) => / split /.test(before)).length === 13, String(COUPLED.filter(([, before]) => / split /.test(before)).length))
  check('coupled: none is split now, in Auto or in Max, with a team or alone', COUPLED.every(([t]) => !routes(t).includes('split')), COUPLED.filter(([t]) => routes(t).includes('split')).map(([t]) => short(t)).join(' | '))
  const tied = COUPLED.filter(([t]) => p(t).coupled)
  check('coupled: the note keeps them in one head and builds one path through all of them first', tied.length === 13 && tied.filter(([t]) => p(t).kind === 'build').every(([t]) => /depend on each other, so keep them in one head: get one path working through all of them first/.test(note(t)) && !/hand the independent parts out/.test(note(t))), tied.filter(([t]) => p(t).kind === 'build' && !/one path working/.test(note(t))).map(([t]) => short(t)).join(' | '))
  check('coupled: failures that share their subject are looked at for one cause before each is fixed', /look for one shared cause before fixing each/.test(note(COUPLED[9][0])) && !/These read as separate failures/.test(note(COUPLED[9][0])), note(COUPLED[9][0]))
  same('coupled: in plain words, with why', [taskWords(p(COUPLED[1][0])), p(COUPLED[1][0]).signals.includes('one part uses another'), p(COUPLED[7][0]).signals.includes('parts share a subject'), p(COUPLED[0][0]).signals.includes('layers of one change')], ['a piece of building, in 3 parts that depend on each other, costly to get wrong', true, true, true])
  check('coupled: a clause that states a requirement is not a part at all', p(COUPLED[10][0]).parts === 1 && !p(COUPLED[10][0]).coupled && p('Implement an LRU cache with tests; the existing test suite must stay green').parts === 1)
  check('coupled: size comes from the work, not from how many steps were listed', COUPLED.slice(0, 7).every(([t]) => p(t).size === 'medium') && [7, 8, 10].every((i) => p(COUPLED[i][0]).size === 'large'))
  // The lead's account is still spared: every one of these is still work a teammate with more allowance takes whole.
  const substantial = (t: string): boolean => p(t).size !== 'small' && !['answer', 'attempts'].includes(taskRoute(p(t), { hands: true }))
  check('team balance: coupled work and whole apps are still substantial work to hand to the teammate with more allowance', [...COUPLED, ...APPS].every(([t]) => substantial(t)), [...COUPLED, ...APPS].filter(([t]) => !substantial(t)).map(([t]) => short(t)).join(' | '))
  check('team balance: and that note still hands it over as one whole task', /as one whole task when its steps depend on each other/.test(spareNote({ lead: 'Ada', leadLeft: 0.3, mate: 'Bo', mateLeft: 0.8 })) && /<team-balance>/.test(spareNote({ lead: 'Ada', leadLeft: 0.3, mate: 'Bo', mateLeft: 0.8 })))
  check('separate: parts that read as independent are still split, with the same note', SEPARATE.every(([t]) => taskRoute(p(t), { hands: true }) === 'split' && !p(t).coupled) && /parts that look independent/.test(note(SEPARATE[0][0])) && /These read as separate failures/.test(note(SEPARATE[4][0])))
  same('the parts a request lists, and what ties them', [
    listedParts('Fix these:\n- a\n- b\n- c').length, listedParts('Do x; also y; plus z').length, listedParts('1) the endpoint 2) the client that uses it 3) the bar').length,
    coupling(['the API route', 'the form that calls the route']), coupling(['the cart total', 'the wrong total']), coupling(['update the form', 'the API endpoint']), coupling(['a sales chart', 'CSV export']), coupling(['a home page', 'an about page']),
    requirements(['Build the cache', 'the suite must stay green']), requirements(['Build the cache', 'add the docs']),
  ], [3, 3, 3, 'uses', 'shares', 'layers', null, null, 1, 0])

  // ───────────── a failure to handle is not a failure that happened ─────────────
  const asked = STATES.slice(0, 5)
  const happened = STATES.slice(5)
  check('states: 7.0.8 read four requests to build a failure state as bugs to track down', asked.filter(([, before]) => /^bug\//.test(before)).length === 4)
  check('states: a failure to handle, in something to build, is building', asked.every(([t]) => p(t).kind === 'build' || p(t).kind === 'design'), asked.filter(([t]) => p(t).kind === 'bug').map(([t]) => short(t)).join(' | '))
  check('states: and no note tells the lead to reproduce a failure that never happened', asked.every(([t]) => !/Reproduce the failure|fix the cause rather than the symptom/.test(note(t))))
  check('states: a failure that did happen is still a bug, whatever verb reports it', happened.every(([t]) => p(t).kind === 'bug'), happened.filter(([t]) => p(t).kind !== 'bug').map(([t]) => short(t)).join(' | '))
  check('states: the state asked for is what the built thing is shown doing', /the bad input it names, with what the user then sees/.test(note(STATES[0][0])) && p(STATES[0][0]).accept?.join() === 'refuse')

  // ───────────── an app is proved by using it ─────────────
  check('apps: every one is proved by its main flow first', APPS.every(([t]) => p(t).accept?.[0] === 'flow'), APPS.filter(([t]) => p(t).accept?.[0] !== 'flow').map(([t]) => short(t)).join(' | '))
  check('apps: 7.0.8 asked only for what was run and its tests, and read one whole app as a small change with no note', APPS.every(([, before]) => !/accept/.test(before)) && /^build\/small solo tests \| no note$/.test(APPS[1][1]))
  same('apps: the flow is done where the thing is used', [p(APPS[0][0]).surface, p(APPS[7][0]).surface, p(APPS[8][0]).surface], ['screen', 'cli', 'api'])
  check('apps: on a screen, in the running app; from a terminal, the real command; over HTTP, each endpoint', /Evidence that counts: the main flow done in the running app as its user would/.test(note(APPS[0][0])) && /Evidence that counts: the real command run on a good input and on a bad one/.test(note(APPS[7][0])) && /Evidence that counts: each endpoint called over HTTP with a valid and an invalid request/.test(note(APPS[8][0])))
  check('apps: then only the states the request names: a reload, a phone, a dropped network', /a reload or restart that still shows what was entered/.test(note(APPS[0][0])) && /the same at phone width with touch/.test(note(APPS[1][0])) && /the failure it names forced, then recovery with nothing lost or doubled/.test(note(APPS[4][0])) && !/reload|phone|failure it names/.test(note(APPS[5][0])))
  check('apps: the tests still run, and nothing unrun is claimed', APPS.every(([t]) => /then the tests that could break, with what each showed(?:, and the rendered screen you looked at[^;]*)?; never claim an unrun check passed\./.test(note(t))), APPS.map(([t]) => note(t)).filter((n) => !/then the tests that could break/.test(n)).map((n) => n.slice(-330)).join(' | '))
  const first = autoNote(p(APPS[0][0]), { ...team, browser: true })
  check('apps: the method that comes with the first one says finished is what the person will do with it', first.method === 'build' && /Say what finished looks like as the steps the person will take with the result/.test(first.note) && /start it fresh and walk those steps \(for anything with a screen, open it in the browser and do them there\), then run its tests/.test(first.note) && /Done means the person can use it, not that it was written or that it compiles/.test(first.note))
  same('the states a request names, in the order they are proved', [
    acceptSteps('Data should persist after reload and it must work on my phone', { product: true }), acceptSteps('Reconnect after the network drops', { product: false }),
    acceptSteps('Show an error when the email is invalid', { product: false }), acceptSteps('The menu does not open when I tap it', { product: false }), acceptSteps('Make the button blue', { product: false }),
    surfaceOf('a CLI tool'), surfaceOf('a REST API'), surfaceOf('a parsing library'), surfaceOf('the thing'),
  ], [['flow', 'persist', 'mobile'], ['recover'], ['refuse'], ['interact'], [], 'cli', 'api', 'library', undefined])

  // ───────────── a failure is proved where it failed ─────────────
  const fixed = (t: string): string => /proved where it failed: ([^;]*);/.exec(note(t))?.[1] ?? ''
  same('failures: each is proved in the state it names', [fixed(FAILURES[0][0]), fixed(FAILURES[1][0]), fixed(FAILURES[2][0]), fixed(FAILURES[4][0]), fixed(FAILURES[5][0])], [
    'after a reload or restart',
    'after a reload or restart, after the failure it names is forced, with nothing lost or doubled',
    'at phone width with touch, by doing the interaction in the running app',
    'after the failure it names is forced, with nothing lost or doubled',
    'by doing the interaction in the running app',
  ])
  check('failures: the failing case and the tests around it come first, as before', FAILURES.filter(([t]) => p(t).check === 'tests').every(([t]) => /Evidence that counts: the failing case passing and the tests around it, with what you ran and what it printed/.test(note(t)) && /never claim an unrun check passed/.test(note(t))))
  check('failures: 7.0.8 answered five reports of a failure as if nothing was to be done', FAILURES.filter(([, before]) => /^other\/small answer none \| no note$/.test(before)).length === 5 && FAILURES.every(([t]) => p(t).kind === 'bug'))
  check('failures: "looks broken" is seen, so it is proved on the rendered screen', p(FAILURES[8][0]).visual === 'fault' && /the rendered screen where it failed, before and after/.test(note(FAILURES[8][0])))
  check('failures: a wrong value is proved by its tests, not judged by eye', p(COUPLED[9][0]).check === 'tests' && !p(COUPLED[9][0]).visual)
  check('failures: a question about one is still answered, with nothing to prove', p('Why does the app lose my draft when I refresh?').accept === undefined && p('Is it normal that the app loses my draft when I refresh?').kind === 'question')

  // ───────────── limits ─────────────
  const limit = (t: string): string => [p(t).noEdit ? 'noedit' : '', p(t).skipRun ? 'norun' : '', p(t).offline ? 'offline' : ''].filter(Boolean).join(' ')
  same('limits: what each request rules out', LIMITS.map(([t]) => limit(t)), ['noedit', 'noedit', 'noedit', 'noedit', 'norun', 'offline', 'offline', '', '', '', '', 'norun', ''])
  check('limits: "skip the tests" rules running out; "do not skip the tests" asks for them', p(LIMITS[11][0]).skipRun === true && /limits on execution/.test(note(LIMITS[11][0])) && !p(LIMITS[12][0]).skipRun && /run the failing case again/.test(note(LIMITS[12][0])))
  check('limits: "plan only" and "no code yet" get the note that respects them, with nothing to build or run', LIMITS.slice(0, 4).every(([t]) => /Respect the restriction on edits/.test(note(t)) && !/Evidence that counts|run the|Render it|Reproduce/.test(note(t))), LIMITS.slice(0, 4).map(([t]) => note(t).length).join(','))
  const unrun = note(LIMITS[4][0])
  check('limits: with running ruled out, what the result would have been seen doing is named for the user to try', /limits on execution/.test(unrun) && /Name what is left for the user to try: the main flow done in the running app as its user would; a reload or restart that still shows what was entered\./.test(unrun) && /Never claim an unrun check passed/.test(unrun) && !/Evidence that counts/.test(unrun), unrun)
  check('limits: work kept offline is told so once, in the note', (note(LIMITS[5][0]).match(/Stay offline as asked/g) || []).length === 1 && /no web, no downloads and no outside service/.test(note(LIMITS[5][0])))
  const local = autoNote(p(LIMITS[6][0]), team)
  check('limits: research kept offline works from local files, and is not handed the web method', /Work only from what is on this computer/.test(local.note) && /the local file each claim rests on/.test(local.note) && local.method === undefined && !/primary source|Checking facts on the web|a link and a date/.test(local.note), local.note)
  check('limits: "works offline" asks for a state to prove; it limits nothing', !p('Build a notes app that works offline').offline && p('Build a notes app that works offline').accept?.includes('recover') === true && !p(LIMITS[9][0]).offline)
  check('limits: Max keeps them too', /restriction on edits/.test(modeNote('ultra', { lead: true, ...team, task: p(LIMITS[0][0]) })) && /Stay offline as asked/.test(modeNote('ultra', { lead: true, ...team, task: p('Why does the import fail? Work offline, no network calls.') })))

  // ───────────── a film, or software ─────────────
  const films = FILM.slice(0, 4)
  const software = FILM.slice(4)
  check('film: a film to make or edit is read as film work, proved by its export', films.every(([t]) => !!p(t).film && p(t).check === 'render' && !p(t).coding && !p(t).visual && !p(t).accept), films.filter(([t]) => !p(t).film).map(([t]) => short(t)).join(' | '))
  check('film: its note names it a film, follows the film direction, and leaves the software method out', films.slice(0, 3).every(([t]) => /not as software/.test(note(t)) && /Follow the film direction that comes with the message/.test(note(t)) && /Evidence that counts: the exported file itself, watched end to end/.test(note(t)) && !/tests that could break|Reproduce the failure|For a project or a feature/.test(autoNote(p(t), team).note)))
  check('film: 7.0.8 asked for tests of the launch video, and read an animated explainer as plain coding', /build\/large solo-review tests/.test(FILM[0][1]) && /coding/.test(FILM[3][1]))
  same('film: in plain words', [taskWords(p(FILM[0][0])), taskWords(p(FILM[2][0])), taskWords(p(FILM[1][0]))], ['a large film to make', 'an edit of a film that exists', 'a film to make, in 3 parts'])
  check('film: listed deliverables come from the one cut and are not split', taskRoute(p(FILM[1][0]), { hands: true }) !== 'split')
  check('software about video is software: no film reading, and its own check', software.every(([t]) => !p(t).film && p(t).check === 'tests') && /a routine bug/.test(note(FILM[4][0])) && p(FILM[6][0]).coding === true)

  // ───────────── simple turns stay bare ─────────────
  check('simple: no note at all, with a team or alone', SIMPLE.every(([t]) => note(t) === '' && note(t, alone) === ''), SIMPLE.filter(([t]) => note(t) !== '').map(([t]) => short(t)).join(' | '))
  check('simple: nothing to prove is added to them', SIMPLE.every(([t]) => !p(t).accept && !p(t).coupled && !p(t).film && !p(t).offline))
  const plain = modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8 })
  check('simple: Max adds nothing to them either', SIMPLE.slice(2).every(([t]) => modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8, task: p(t) }) === plain || p(t).kind === 'question'), SIMPLE.slice(2).filter(([t]) => modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8, task: p(t) }) !== plain).map(([t]) => short(t)).join(' | '))
  const maxApp = modeNote('ultra', { lead: true, team: true, spawn: true, cap: 8, task: p(APPS[0][0]) })
  check('Max names the same acceptance for an app, once', maxApp.length > plain.length && (maxApp.match(/For this request, check the main flow done in the running app as its user would; a reload or restart that still shows what was entered/g) || []).length === 1)

  // ───────────── the shape, the size of a note, determinism and odd input ─────────────
  const notes = all.map(([t]) => note(t))
  // One new page brings its own way of writing it (brief56).
  check('every note is one closed block, under 900 characters (1,900 for one new page), with nothing in capitals', notes.every((n, i) => n === '' || (/^<way-of-working mode="auto">\n[\s\S]+\n<\/way-of-working>\n\n$/.test(n) && n.length < (oneNewPage(p(all[i]![0])) ? 1900 : 900) && !/\b[A-Z]{5,}\b/.test(n))), `longest ${Math.max(...notes.map((n) => n.length))}`)
  check('the note quotes none of the request', all.every(([t]) => !note(t).includes(t.split('\n')[0].slice(0, 24))))
  check('the profile gained optional fields and lost none', ['kind', 'size', 'parts', 'objective', 'hard', 'risky', 'check', 'signals'].every((k) => k in p('Fix the login bug')) && Object.keys(p('Thanks!')).every((k) => !['coupled', 'film', 'accept', 'surface', 'offline'].includes(k)))
  check('the same words always read the same', all.every(([t]) => JSON.stringify(p(t)) === JSON.stringify(p(t)) && note(t) === note(t)))
  const t0 = Date.now()
  const odd = ['', '   ', 'also', 'plus', '1) 2) 3)', 'also '.repeat(30_000), '1) a 2) b '.repeat(20_000), 'the total '.repeat(30_000), 'build an app that '.repeat(15_000), 'it does not open, '.repeat(15_000), 'shows an error when '.repeat(15_000), 'a'.repeat(200_000), undefined as unknown as string]
  check('odd input never throws and stays fast', odd.every((t) => typeof taskProfile(t).kind === 'string' && typeof autoNote(taskProfile(t), team).note === 'string') && Date.now() - t0 < 2500, `${Date.now() - t0} ms`)
}
