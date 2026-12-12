import type { Ctx } from './ctx'
import { filmDirection, filmTask } from '../../src/shared/film-direction'

// Video and animation requests get compact, task-shaped direction; everything else gets nothing.
// Invented examples only.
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
}
