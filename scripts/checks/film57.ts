import type { Ctx } from './ctx'
import { filmDirection, filmTask } from '../../src/shared/film-direction'

// Video and animation requests get compact, task-shaped direction; everything else gets nothing.
// Invented examples only.

// ───────────── a film, or software that handles film (8.0) ─────────────
// A request to fix an app's video features, to build software about film, or one that quotes a
// failure is software work: it gets no film brief. Every row carries the reading of 7.0.8 (commit
// 0af96f85) beside the reading wanted now, so the rows whose two readings differ are the outcomes
// that changed. [the request, a video is attached, how 7.0.8 read it, how it reads now]
type Row = [text: string, video: boolean, before: ReturnType<typeof filmTask>, now: ReturnType<typeof filmTask>]

// Software whose subject is video: fixing it, building it, reviewing its code.
const SOFTWARE: Row[] = [
  ['Fix the native video review so a 16-clip review does not show a false gap after trimmed audio samples', false, 'review', null],
  ['When I attach 16 clips the review shows a false gap and I had to reattach 15 clips. Fix it.', false, 'review', null],
  ['The video review feature reports the wrong track end, fix it', false, 'review', null],
  ['Why is the video review slow when I attach 16 clips?', false, 'review', null],
  ['Fix the app\'s video features: trimming crashes and the export button does nothing', false, null, null],
  ['Video export in my app is broken, the exported mp4 has no audio. Fix the export code.', false, 'edit', null],
  ['Our video editor app crashes when I trim a clip longer than 10 minutes. Find the cause and fix it.', false, 'edit', null],
  ['Refactor the video pipeline so trimming and export share one ffmpeg wrapper', false, 'edit', null],
  ['Build a film analysis app: upload a clip, detect cuts, show a timeline', false, 'make', null],
  ['Build an app that analyzes films and scores pacing', false, null, null],
  ['Build me a TikTok clone with a vertical video feed', false, 'make', null],
  ['Build a video streaming service with HLS playback and a watch history', false, 'make', null],
  ['Build a video app: record a clip, trim it, add captions and share', false, null, null],
  ['The app should let users record a video, edit a clip and share it', false, 'edit', null],
  ['Add video upload to the dashboard with a progress bar and resumable uploads', false, null, null],
  ['Add a video trimming feature to the mobile app', false, null, null],
  ['Add a video to the landing page hero', false, null, null],
  ['Create a tool that extracts captions from YouTube videos', false, null, null],
  ['Write a function that cuts a video into 10 second segments with ffmpeg', false, null, null],
  ['Review the code that handles video uploads', false, 'review', null],
  ['Review my PR for the clip trimming feature', false, 'review', null],
  ['Analyze why video review is slow in our app', false, 'review', null],
  ['Our launch video page 404s, fix the route', false, null, null],
  ['The animation on the pricing page stutters on Android, fix it', false, null, null],
  ['Create an animation for the app\'s onboarding screen', false, 'make', null],
  ['Animate the button on hover', false, 'make', null],
  ['Create an ad campaign in Meta Ads for the spring sale', false, 'make', null],
  ['Napravi aplikaciju za montažu videa', false, null, null],
  ['Build a subtitle editor for video creators', false, 'make', null],
  ['Review the pull request that adds video thumbnails', false, 'review', null],
  ['Rewrite the native video review', false, 'review', null],
  ['Build the thumbnail generator for clips', false, 'make', null],
]
// The same kind of request with a video attached: a recording of the behaviour, or a file the software must handle.
const EVIDENCE: Row[] = [
  ['Fix the native video review so a 16-clip review does not show a false gap after trimmed audio samples', true, 'review', null],
  ['When I attach 16 clips the review shows a false gap and I had to reattach 15 clips. Fix it.', true, 'review', null],
  ['Fix the video features of this app', true, 'review', null],
  ['Here is a screen recording of the bug. The upload button does nothing.', true, null, null],
  ['Watch this recording, the app freezes when I attach 16 clips, fix it', true, 'review', null],
  ['Review this video of the crash and tell me which component fails', true, null, null],
  ['Debug why this clip fails to upload', true, 'review', null],
  ['Fix the sound in the player', true, 'review', null],
  ['Here is a recording of the login bug, fix the redirect', true, null, null],
]
// A quoted failure is evidence, not the request. A relayed request, a caption's words and a film's own fault stay film work.
const QUOTED: Row[] = [
  ['The user said "the video freezes after 3 seconds and audio keeps going". Reproduce and fix.', false, null, null],
  ['A customer wrote: "I tried to make a video of my screen and the app crashed". Look into the crash.', false, 'make', null],
  ['A user wrote "I can\'t make a video longer than 10 minutes". Raise the limit.', false, 'make', null],
  ['Bug report: "when I trim this clip the editor hangs"', false, null, null],
  ['Fix: "TypeError: Cannot read properties of null (reading \'duration\')" when the trailer loads', false, null, null],
  ['My client said: "make me a 30 second ad for the bakery". Do it.', false, 'make', 'make'],
  ['Add the caption "Fix your video bugs faster" to this clip', true, 'edit', 'edit'],
  ['The director says "the logo animation is broken at 0:12, it pops". Fix the film.', true, 'review', 'edit'],
]
// Film work that names software, or sits beside it: nothing here may lose its brief.
const KEPT: Row[] = [
  ['Make a demo video for our app showing the new upload feature', false, 'make', 'make'],
  ['Create an animated explainer about how our API works', false, 'make', 'make'],
  ['Make a short film about our app', false, 'make', 'make'],
  ['Make a video ad for our mobile game', false, 'make', 'make'],
  ['Create a 15 second TikTok for our app\'s new feature', false, 'make', 'make'],
  ['Shoot a 20s promo of the dashboard', false, 'make', 'make'],
  ['Animate our app logo', false, 'make', 'make'],
  ['Make an animated intro for our app', false, 'make', 'make'],
  ['Make a short video explaining how the checkout page works', false, 'make', 'make'],
  ['Napravi reklamu za našu aplikaciju, 20 sekundi', false, 'make', 'make'],
  ['make best demo app so we can present to other restaurants and then make demo video for it and presentation please', false, 'make', 'make'],
  ['Fix the upload bug, then make a short demo video of the fix', false, 'make', 'make'],
  ['Watch the launch film in renders/v3.mp4 and give timestamps for fixes', false, 'review', 'review'],
  ['Give me feedback on the trailer for our app', false, 'review', 'review'],
  ['Tell me what is wrong with the pacing of the promo for our app', false, 'review', 'review'],
  ['Review this demo video of our app: is the upload feature clear?', true, 'review', 'review'],
  ['Watch this demo of our app and tell me if the pacing works', true, 'review', 'review'],
  ['Pogledaj ovaj snimak aplikacije i reci šta ne valja', true, 'review', 'review'],
  ['What do you think of this for the app launch?', true, 'review', 'review'],
  ['Trim this clip, the export in our app crashed when I tried', true, 'edit', 'edit'],
  ['Export with the same video settings as before', true, 'edit', 'edit'],
  ['Fix it', true, 'review', 'review'],
  ['Edit a launch video showing the bug fix', false, 'edit', 'edit'],
  ['Make an animation for the settings page redesign', false, 'make', 'make'],
  ['Add music to the trailer for our app', true, 'edit', 'edit'],
  ['Give me feedback on an animation for our app', false, 'review', 'review'],
  ['Trim an animation for the website', false, 'edit', 'edit'],
]
// Film work that 7.0.8 misread: a cut looked at was edited, a repair was reviewed, a film to make got nothing.
const BETTER: Row[] = [
  ['Review this cut and tell me where the pacing drags', true, 'edit', 'review'],
  ['Go through the launch cut and note what drags', true, 'edit', 'review'],
  ['Fix the pacing of this video, the middle drags', true, 'review', 'edit'],
  ['Fix the audio sync in this clip', true, 'review', 'edit'],
  ['Fix the pacing of this video, the middle drags', false, null, 'edit'],
  ['The captions in my reel are off by half a second, fix them', false, null, 'edit'],
  ['Add b-roll to my reel', false, null, 'edit'],
  ['Replace the music in this clip with something calmer', true, 'review', 'edit'],
  ['Make a demo video for our React app', false, null, 'make'],
  ['i need you to make launch video for my startup Northwind and this app write me launch video script for my product four short lines', false, null, 'make'],
  ['I need a 30 second launch video for the app', false, null, 'make'],
  ['Turn this blog post into a 60 second video', false, null, 'make'],
  ['Give me notes on the rough cut in renders/rough.mp4', false, 'edit', 'review'],
  ['Add our logo sting to the end of this video', true, 'review', 'edit'],
  ['Fix the colour in this clip, it looks washed out', true, 'review', 'edit'],
]

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c

  // ----- what kind of work it is -----
  const cases: [string, boolean, ReturnType<typeof filmTask>][] = [
    ['Make a 30 second launch video for the Northwind app, 16:9 and a 9:16 cutdown', false, 'make'],
    ['Create a short animated explainer of how Harbor Audio pairs headphones', false, 'make'],
    ['Napravi kratki promo video za Northwind, vertikalno, sa titlovima', false, 'make'],
    ['Napravi animaciju logotipa za Harbor Audio', false, 'make'],
    ['Watch this video and tell me what is wrong with the pacing', true, 'review'],
    ['What do you think?', true, 'review'],
    ['Review the cuts in this video', true, 'review'],
    ['Make subtitles for this video', false, 'edit'],
    ['Make a launch video for this app with music', false, 'make'],
    ['Pogledaj ovaj snimak i reci šta ne valja', true, 'review'],
    ['Review the launch film draft in renders/northwind-v2.mp4', false, 'review'],
    ['Trim this clip to 15 seconds and add captions', true, 'edit'],
    ['Skrati ovaj video na 20 sekundi i dodaj titlove', true, 'edit'],
    ['Add a voice over to my reel and export it as 9:16', false, 'edit'],
  ]
  same('video work is told apart: make, review, edit (English and Bosnian)', cases.map(([t, v]) => filmTask(t, v)), cases.map(([, , want]) => want))

  const unrelated: [string, boolean][] = [
    ['Fix the bug where the video player component freezes on Safari', false],
    ['Add a CSS fade-in animation to the pricing button', false],
    ['The React transition on the modal flickers, can you fix it?', false],
    ['Set up a video call with Ada tomorrow at 10', false],
    ['Which graphics card is best for video games?', false],
    ['Write the unit tests for the upload endpoint', false],
    ['Summarise the Northwind quarterly report', false],
    ['Write a short email to the team', false],
    ['Review this React hook', false],
    ['Write a script for our launch video', false],
    ['Design a static ad', false],
    ['Build an app that creates launch videos', false],
    ['Make a website for our animation studio', false],
    ['Design a video editor for movies', false],
    ['Zakaži video poziv sa Adom', false],
    ['', false],
  ]
  same('unrelated requests, including code that mentions video or animation, get nothing', unrelated.map(([t, v]) => filmDirection(t, v)), unrelated.map(() => ''))

  // ----- what the direction says -----
  const make = filmDirection('Make a 30 second launch video for the Northwind app with music, 9:16', false)
  check('ambitious films compare openings and inspect the export', make.includes('two short opening renders') && make.includes('film-production') && make.includes('local export check'))
  check('making a film: intent, beats, visual direction, a real render, review, fix, export check, honest report', ['Intent', 'Beats', 'Visual direction', 'actually render', 'frame by frame', 'Fix and render again', 'final export', 'honest gaps'].every((w) => make.includes(w)), make)
  check('a launch film shows the real product; vertical and music notes are added because they were asked for', make.includes('Show the real product') && make.includes('Vertical:') && make.includes('Sound:') && !make.includes('Animation:') && !make.includes('Captions:'))
  const review = filmDirection('Watch this video and tell me what is wrong', true)
  check('reviewing: timestamps, motion, sound, cuts and readability, ranked fixes', ['timestamps', 'pacing and cuts', 'motion', 'sound', 'read twice', 'Rank fixes'].every((w) => review.includes(w)), review)
  check('it never claims a tool is there, and says what to do if the video cannot be watched', /If you cannot watch or hear the video itself, say so/.test(review) && !/you (?:can|have) (?:a|the) (?:tool|ability)|use the video tool/i.test(review + make))
  check('with a video attached: no upload or online service without explicit permission', /no upload and no online service unless the user has said so explicitly/.test(review) && !/\bupload (?:it|the video) to\b/i.test(review + make))
  const edit = filmDirection('Trim this clip to 15 seconds and add captions', true)
  check('editing: target first, work on a copy, render and watch the export, report path and changes', ['pin down the target', 'Work on a copy', 'watch the whole export', 'output path'].every((w) => edit.includes(w)) && edit.includes('Captions:'), edit)
  const offline = filmDirection('Make an animation of the Harbor Audio logo, offline only, do not upload anything', false)
  check('an offline request keeps every step local', offline.includes('keep every step local') && offline.includes('no upload') && offline.includes('Animation:'), offline)
  const bs = filmDirection('Napravi kratki promo video za Northwind, vertikalno, sa titlovima', false)
  check('a Bosnian request is answered in Bosnian, with its notes', bs.includes('answer in Bosnian') && bs.includes('Vertical:') && bs.includes('Captions:'), bs)
  const sizes = [make, review, edit, offline, bs].map((s) => s.length)
  check('compact: each direction stays under 1,600 characters', sizes.every((n) => n < 1600), sizes.join(','))

  // ───────────── a film, or software that handles film ─────────────
  const groups: [string, Row[]][] = [['software about video', SOFTWARE], ['a video attached to software work', EVIDENCE], ['quoted', QUOTED], ['film work kept', KEPT], ['film work read better', BETTER]]
  const short = (t: string): string => t.slice(0, 60)
  for (const [name, rows] of groups) {
    const wrong = rows.filter(([t, v, , now]) => filmTask(t, v) !== now).map(([t, v, , now]) => `"${short(t)}": got ${filmTask(t, v)}, wanted ${now}`)
    check(`film or software: ${rows.length} ${name} read as expected`, !wrong.length, wrong.join(' | '))
  }
  const changed = (rows: Row[]): number => rows.filter(([, , before, now]) => before !== now).length
  same('before and after: the readings that changed from 7.0.8, by group', Object.fromEntries(groups.map(([n, rows]) => [n, `${changed(rows)} of ${rows.length}`])), {
    'software about video': '21 of 32',
    'a video attached to software work': '6 of 9',
    quoted: '3 of 8',
    'film work kept': '0 of 27',
    'film work read better': '15 of 15',
  })
  const briefed = (rows: Row[]): number => rows.filter(([, , before]) => before).length
  check('before: 7.0.8 sent a film brief with most of these software requests', briefed(SOFTWARE) === 21 && briefed(EVIDENCE) === 6, `${briefed(SOFTWARE)} of ${SOFTWARE.length} and ${briefed(EVIDENCE)} of ${EVIDENCE.length}`)
  check('software about video gets no film brief at all', SOFTWARE.every(([t, v]) => filmDirection(t, v) === ''), SOFTWARE.filter(([t, v]) => filmDirection(t, v) !== '').map(([t]) => short(t)).join(' | '))
  // A video attached to software work: what it is there for, and the two lines that protect it. No film brief.
  const material = EVIDENCE.map(([t, v]) => filmDirection(t, v))
  check('a video attached to software work is material for it: no review rubric, no edit steps, no render', material.every((d) => /about software, not about making, editing or critiquing a film/.test(d) && /a recording of the behaviour, or a file the software must handle/.test(d) && !/Rank fixes|does it hook|Work on a copy|actually render|film-production/.test(d)), material.find((d) => !/about software/.test(d)) || '')
  check('and it keeps both protections: nothing unseen is described, and nothing is uploaded without the user saying so', material.every((d) => /If you cannot watch or hear the video itself, say so plainly/.test(d) && /no upload and no online service unless the user has said so explicitly/.test(d) && /give a timestamp for anything you cite/.test(d)))
  check('it is shorter than any film brief', material.every((d) => d.length < 720 && d.length < review.length), material.map((d) => d.length).join(','))
  const kept = filmDirection('Fix the video features of this app, offline only, do not upload the recording', true)
  check('an offline request on software work keeps every step local', /keep every step local/.test(kept) && /about software/.test(kept), kept)
  same('without a video, software work says nothing', [filmDirection('Fix the video features of this app', false), filmDirection('Set up a video call with Ada tomorrow at 10', true)], ['', ''])
  // Real film work keeps its brief, whatever software it names.
  check('film work that names an app, an API or a feature keeps its whole brief', KEPT.every(([t, v, , now]) => { const d = filmDirection(t, v); return now === 'make' ? /actually render the film/.test(d) : now === 'edit' ? /Work on a copy/.test(d) : /Rank fixes by impact/.test(d) }), KEPT.filter(([t, v]) => !filmDirection(t, v)).map(([t]) => short(t)).join(' | '))
  check('a film about a product still shows the real product', /Show the real product/.test(filmDirection('Make a demo video for our app showing the new upload feature', false)))
  same('what the instruction acts on decides: the film, or software around it', [
    filmTask('Make a launch video for our app', false), filmTask('Make an app for launch videos', false),
    filmTask('Fix the pacing of this clip', true), filmTask('Fix the clip trimming feature', true),
    filmTask('Review this cut', true), filmTask('Review the code that cuts clips', false),
    filmTask('Add captions to this video', true), filmTask('Add a captions toggle to the video player', false),
  ], ['make', null, 'edit', null, 'review', null, 'edit', null])
  same('a failure someone quoted is evidence; a request someone relayed is still the request', [
    filmTask('QA says "the video freezes at 3 seconds". Please fix.', false),
    filmTask('The client says "make it 15 seconds and vertical". Recut this clip.', true),
  ], [null, 'edit'])
  check('a cut that is looked at is reviewed, and a film that is repaired is edited', /Rank fixes by impact/.test(filmDirection('Review this cut and tell me where the pacing drags', true)) && !/Work on a copy/.test(filmDirection('Review this cut and tell me where the pacing drags', true)) && /Work on a copy/.test(filmDirection('Fix the audio sync in this clip', true)))
  check('a film to make with its script is a film to make; a script alone is still writing', filmTask('Make a launch video for Northwind and write me its script', false) === 'make' && filmTask('Write a script for our launch video', false) === null)
  // A sweep in many wordings. Film work that names software as its topic always keeps a brief; software about video never gets one.
  const filmed: string[] = []
  for (const verb of ['Make', 'Create', 'Produce', 'Trim', 'Review', 'Give me feedback on', 'Fix the pacing of', 'Add captions to'])
    for (const thing of ['a launch video', 'this clip', 'my reel', 'the trailer', 'an animation', 'the rough cut'])
      for (const topic of ['', ' for our app', ' about the new feature', ' for the Chrome extension', ' showing the bug fix', ' for the settings page redesign']) filmed.push(`${verb} ${thing}${topic}`)
  // With no file attached, "the rough cut" names no medium at all: nothing is said, as before.
  const lost = filmed.filter((t) => !filmTask(t, true) || (!filmTask(t, false) && !/the rough cut/.test(t)))
  check(`sweep: ${filmed.length} film requests that name software as their topic all keep a brief, with a video attached and without`, !lost.length, lost.slice(0, 8).join(' | '))
  const coded: string[] = []
  for (const verb of ['Fix', 'Debug', 'Build', 'Add', 'Refactor', 'Rewrite'])
    for (const thing of ['the video player', 'video upload', 'the clip trimming feature', 'our video editor app', 'the native video review', 'the captions renderer'])
      for (const tail of ['', ' on Safari', ' when I attach 16 clips', ' in our app']) coded.push(`${verb} ${thing}${tail}`)
  const briefedNow = coded.filter((t) => filmTask(t, false) || filmTask(t, true))
  check(`sweep: ${coded.length} software requests about video get no film brief, with or without a video attached`, !briefedNow.length, briefedNow.slice(0, 8).join(' | '))
  const all = groups.flatMap(([, rows]) => rows)
  check('the same words always read the same', all.every(([t, v]) => filmTask(t, v) === filmTask(t, v) && filmDirection(t, v) === filmDirection(t, v)))
  const t0 = Date.now()
  const odd = ['a'.repeat(200_000), 'A'.repeat(20_000), 'video '.repeat(40_000), 'fix the video player, '.repeat(20_000), 'make a video and '.repeat(20_000), '"' + 'the video crashes '.repeat(20_000), 'x.mp4 '.repeat(30_000), 'TypeError: clip '.repeat(5_000), 'this my the '.repeat(30_000) + 'clip', undefined as unknown as string]
  check('odd and huge input never throws and stays fast', odd.every((t) => typeof filmDirection(t, false) === 'string' && typeof filmDirection(t, true) === 'string') && Date.now() - t0 < 2000, `${Date.now() - t0} ms`)
}
