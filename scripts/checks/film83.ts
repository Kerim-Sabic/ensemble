// 8.3: software and repair work must not be read as a film, and a film asked for beside it keeps its help.
import type { Checks } from './ctx'
import { taskProfile } from '../../src/shared/taskfit'
import { filmDirection, filmTask } from '../../src/shared/film-direction'

type Row = [text: string, hasVideo: boolean]

/** Software or repair work. Video is what it handles, or a recording is its evidence: no film brief. */
export const SOFTWARE_ONLY: Row[] = [
  ['Create a video editing web app with a timeline and export to MP4', false],
  ['Make a tool that turns blog posts into short videos', false],
  ['Build an app that turns my photos into a slideshow video', false],
  ['Develop a web app that converts long podcasts into short clips', false],
  ['Create a Chrome extension that records the tab and saves it as MP4', false],
  ['write a script that converts all videos in a folder to MP4', false],
  ['Build a desktop app where I can trim clips and export them as MP4', false],
  ['make an app that records video clips and lets me trim them', false],
  ['add an export to MP4 button to the app', false],
  ['make the server export the reports as MP4', false],
  ['record a video of the crash so I can send it to support', false],
  ['can you record a video showing how the login fails?', false],
  ['record a screen video of the bug and send me the steps', false],
  ['the checkout is broken. fix it and record a video showing it works', false],
  ['fix the login and record a short screen recording showing that it works', false],
  ['reproduce the bug and capture a video of it for the ticket', false],
  ['Make an app for launch videos', false],
  ['implement video upload in the app', false],
  ['popravi grešku na stranici i snimi video kako radi', false],
  ['napravi aplikaciju koja od fotografija pravi video', false],
  ['Erstelle eine App, die aus Fotos ein Video macht', false],
  ['fix the crash and send me a screen recording of it working', false],
  ['set up a pipeline that turns release notes into a video every Friday', false],
  ['Build me a video editor for my YouTube channel', false],
  ['our export to MP4 fails with a codec error, fix it', false],
]

/** Software or repair work and a film, both: the software method and its tests, with film help beside it. */
export const BESIDE: Row[] = [
  ['make a launch page for the app, and a 30 second promo video for it', false],
  ['fix the signup bug and then make a 20 second demo video of the flow', false],
  ['build the landing page and also make a promo video for it', false],
  ['make a launch video and a launch page for the app', false],
  ['make a launch video for our app and build the landing page', false],
  ['Create a habit tracker app and then make a 15 second teaser for it', false],
  ['add dark mode to the app and make a short video announcing it', false],
  ['fix the checkout bug, then record a 30 second promo video for the relaunch', false],
  ['Build a video editing web app, then make a launch video for it', false],
]

/** Plain film requests, several of them about software. They stay films. */
export const PLAIN_FILM: Row[] = [
  ['make a 60 second launch film for Ensemble', false],
  ['make a launch video for our app', false],
  ['make a demo video for our app showing the new upload feature', false],
  ['cut these three clips into a reel with music', true],
  ['we need a teaser for the app launch next week, 20 seconds, vertical', false],
  ['animate an explainer about how our triage works', false],
  ['make a TikTok about the new feature', false],
  ['turn this screen recording into a product demo video with captions', true],
  ['make a video about how we fixed the bug that cost us a week', false],
  ['create a trailer for our game', false],
  ['make a promo video for our bug tracking tool', false],
  ['record a 30 second ad for the website', false],
  ['Make a video that shows how our app works', false],
  ['make a short film about a developer fixing a bug at 3am', false],
  ['I want a short movie about our clinic, around two minutes', false],
  ['add captions to this video', true],
  ['add big text on screen in this reel', true],
  ['add our logo to the background of this clip', true],
  ['add a title card to the end of this video', true],
  ['add music to the reel for our app', true],
]

export default async function checkFilm83(c: Checks): Promise<void> {
  const brief = (d: string): boolean => /actually render the film|Work on a copy|Rank fixes by impact/.test(d)
  const short = (t: string): string => t.slice(0, 60)
  const wrong = (rows: Row[], ok: (t: string, v: boolean) => boolean): string => rows.filter(([t, v]) => !ok(t, v)).map(([t]) => short(t)).join(' | ')
  const software = wrong(SOFTWARE_ONLY, (t, v) => !brief(filmDirection(t, v)) && !taskProfile(t).film)
  c.check(`${SOFTWARE_ONLY.length} software requests that name video get no film brief`, !software, software)
  const beside = wrong(BESIDE, (t, v) => brief(filmDirection(t, v)) && !taskProfile(t).film)
  c.check(`${BESIDE.length} with software and a film get film help and keep the software method`, !beside, beside)
  const tests = wrong(BESIDE, (t) => taskProfile(t).check === 'tests')
  c.check('and their check is still the tests', !tests, tests)
  const said = BESIDE.every(([t, v]) => /software work too/.test(filmDirection(t, v)))
  c.check('the film help says it is for the film part only', said)
  const alone = wrong(PLAIN_FILM, (t, v) => !/software work too/.test(filmDirection(t, v)))
  c.check('a plain film request is not told it holds software work', !alone, alone)
  const films = wrong(PLAIN_FILM, (t, v) => !!filmTask(t, v) && brief(filmDirection(t, v)))
  c.check(`${PLAIN_FILM.length} plain film requests stay films`, !films, films)
}
