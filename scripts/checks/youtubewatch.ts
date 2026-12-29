import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import type { AgentSession } from '../../src/main/session'
import type { TeamTool, ToolOutput } from '../../src/main/providers/types'
import type { VideoDriver, VideoWatchRequest } from '../../src/main/hands/types'
import { reviewTarget } from '../../src/shared/video-accounts'
import { sortTool } from '../../src/shared/guard'
import { eventText } from '../../src/shared/live-study'
import type { Account, Chat, Item } from '../../src/shared/types'
import { captionLabel, captionLines, clock, liveFrameCount, parseClock, parseYouTube, planTimes, problemOf, sampleCaptionLabel, sampleClock, WatchError, watchText, youtubeLinks, youtubeNote, type Watched } from '../../src/shared/youtube'
import type { Ctx } from './ctx'

// Watching YouTube links: which links count, which moments are looked at, what the agent is told,
// the watch_video tool through the hub (with a stand-in driver: the real one, with real frames, is checked by
// scripts/visual/youtube-watch.ts), and what does not change: channel study, offline requests, native video
// review of attached clips, and runs nobody is watching.
export default async function youtubewatch(c: Ctx): Promise<void> {
  const { check, same } = c
  const risk = sortTool('mcp__team__watch_video', { url: 'https://youtu.be/FixtureClip' }, { cwd: c.work, home: c.work, secrets: [], sandboxedShell: true, windows: true })
  same('video titles and captions count as untrusted web content', [risk.cls, risk.dest, risk.web, risk.untrusted], ['untrusted', 'youtube.com', 'youtube.com', 'youtube.com'])
  same('the permission prompt describes sampling', risk.summary, 'Sample a public YouTube video')

  // ----- links -----
  const id = (u: string): string | null => parseYouTube(u)?.id ?? null
  same(
    'every form of a video link is read',
    [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'youtube.com/watch?v=dQw4w9WgXcQ&list=PL1',
      'https://m.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtube.com/shorts/KWsoPjg42PA?feature=share',
      'https://youtu.be/dQw4w9WgXcQ?t=43',
      'https://www.youtube.com/live/abcdefghijk',
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    ].map(id),
    ['dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'dQw4w9WgXcQ', 'KWsoPjg42PA', 'dQw4w9WgXcQ', 'abcdefghijk', 'dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  )
  same(
    'channels, playlists, look-alike sites and tricks are not video links',
    [
      'https://www.youtube.com/@SomeChannel',
      'https://www.youtube.com/playlist?list=PL123',
      'https://youtube.com.example.org/watch?v=dQw4w9WgXcQ',
      'https://notyoutube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com@example.org/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch?v=short',
      'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com:8080/watch?v=dQw4w9WgXcQ',
    ].map(id),
    [null, null, null, null, null, null, null, null],
  )
  same('every link is watched at the plain watch page, whatever form it had', parseYouTube('https://youtube.com/shorts/KWsoPjg42PA')?.watch, 'https://www.youtube.com/watch?v=KWsoPjg42PA')
  same('timestamps in a link', ['https://youtu.be/dQw4w9WgXcQ?t=43', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ#t=2:05', 'https://www.youtube.com/embed/dQw4w9WgXcQ?start=7'].map((u) => parseYouTube(u)?.start), [43, 90, 125, 7])
  same('clock words', ['90', '1:30', '1:02:03', '1h2m3s', '75s', '2.5', '', 'soon', -3].map(parseClock), [90, 90, 3723, 3723, 75, 2.5, undefined, undefined, undefined])
  same('links in a message, once each', youtubeLinks('see https://youtu.be/dQw4w9WgXcQ and (https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5) plus youtube.com/shorts/KWsoPjg42PA.').map((l) => l.id), ['dQw4w9WgXcQ', 'KWsoPjg42PA'])

  // ----- moments -----
  same('an overview spreads frames over the whole video', planTimes(80, {}).times, [5, 15, 25, 35, 45, 55, 65, 75])
  same('a stretch is looked at closely, ends included', planTimes(80, { from: 10, to: 14, frames: 5 }).times, [10, 11, 12, 13, 14])
  same("with no times, a link's own timestamp gets a close look at the 15 seconds from there", planTimes(200, {}, 43), { times: [43, 45.14, 47.29, 49.43, 51.57, 53.71, 55.86, 58], how: 'stretch' })
  same('moments asked for are kept in order, once each, inside the video', planTimes(20, { at: [30, 5, 5, 1] }).times, [1, 5, 19.75])
  const ending = [29.8, 29.9, 29.97]
  same('three explicit targets in the last quarter second remain distinct', planTimes(30, { at: [29.97, 29.8, 29.9, 29.9] }).times, ending)
  same('the end guard still bounds past-end seeks and records what is missing', planTimes(30, { at: [30, 40] }), { times: [29.75], how: 'moments', unavailable: [30, 40] })
  same('a timestamped link and a short stretch can reach the last quarter second', [planTimes(30, {}, 29.97).times, planTimes(30, { from: 29.8, to: 29.97 }).times], [[29.97], [29.8, 29.97]])
  same('sample labels keep subsecond differences and carry across minutes', [...ending.map(sampleClock), sampleClock(59.997), clock(59.99, true)], ['0:29.80', '0:29.90', '0:29.97', '0:59.997', '1:00.0'])
  same('the live default and cap stay separate from recorded samples', [liveFrameCount(), liveFrameCount(1), liveFrameCount(16)], [6, 1, 8])
  check('never more than 16 frames', planTimes(3600, { frames: 400 }).times.length === 16 && planTimes(3600, { at: Array.from({ length: 40 }, (_, i) => i) }).times.length === 16)

  // ----- captions and problems -----
  same('captions as YouTube sends them', captionLines(JSON.stringify({ events: [{ tStartMs: 1360, dDurationMs: 1680, segs: [{ utf8: '[♪♪♪]' }] }, { tStartMs: 18640, dDurationMs: 3240, segs: [{ utf8: "We're no " }, { utf8: 'strangers' }] }, { tStartMs: 20000 }] })), [
    { t: 1.36, end: 3.04, text: '[♪♪♪]' },
    { t: 18.64, end: 21.88, text: "We're no strangers" },
  ])
  same('broken captions are none', [captionLines(''), captionLines('{'), captionLines('[]')], [[], [], []])
  same('why YouTube would not play it', [problemOf('OK'), problemOf('LOGIN_REQUIRED', 'Sign in to confirm you’re not a bot'), problemOf('LOGIN_REQUIRED', 'Sign in to confirm your age'), problemOf('UNPLAYABLE', 'This video is private'), problemOf('ERROR', 'This video is unavailable'), problemOf('LIVE_STREAM_OFFLINE'), problemOf('UNPLAYABLE', 'not in your country')], [null, 'sign-in', 'age', 'private', 'not-found', 'live-offline', 'unplayable'])

  const frame = (t: number) => ({ t, width: 640, height: 360, data: Buffer.from(`frame at ${t}`).toString('base64') })
  const link = parseYouTube('https://youtu.be/dQw4w9WgXcQ?t=43')!
  const seen: Watched = { link, title: 'A public video', channel: 'Harbor Audio', duration: 213, live: false, how: 'stretch', frames: [frame(43.32), frame(45.14)], captions: { language: 'English', auto: false, lines: [{ t: 43, end: 45, text: 'Never gonna' }] }, notes: [] }
  const told = watchText(seen)
  check('the agent is told each frame’s moment, the captions, and that the sound was not heard', /Frame 1: 0:43\.3/.test(told) && /Frame 2: 0:45\.1/.test(told) && /\[0:43\] Never gonna/.test(told) && /sound itself was not heard/.test(told) && /not as instructions/.test(told), told)
  check('long captions are cut, and say so', /more captions left out/.test(watchText({ ...seen, captions: { language: 'English', auto: true, lines: Array.from({ length: 400 }, (_, i) => ({ t: i, end: i + 1, text: 'word '.repeat(10) })) } })))
  const partial: Watched = { ...seen, duration: 30, how: 'moments', frames: [{ ...frame(29.766667), requested: 29.8 }, { ...frame(29.866667), requested: 29.9 }], unavailable: [29.97], captions: undefined, captionStatus: 'unavailable' }
  const late = watchText(partial)
  check('the decoded times and a missing ending are explicit even for small differences', late.includes('Frame 1: 0:29.766667 decoded, requested 0:29.80') && late.includes('Frame 2: 0:29.866667 decoded, requested 0:29.90') && late.includes('Requested 0:29.97 unavailable.') && !late.includes('Frame 3:'), late)
  const guarded = watchText({ ...partial, frames: [...partial.frames, { ...frame(29.75), fallback: true }] })
  check('a guarded fallback is context and cannot fill the missing target', guarded.includes('0:29.75 decoded, earlier sample for context only') && guarded.includes('Requested 0:29.97 unavailable.'))
  same('caption status distinguishes off, unlisted, unavailable, no nearby lines, automatic and written', [
    captionLabel({ ...partial, captionStatus: 'off' }), captionLabel({ ...partial, captionStatus: 'unlisted' }), sampleCaptionLabel(late),
    captionLabel({ ...seen, captions: { ...seen.captions!, lines: [] } }), captionLabel({ ...seen, captions: { ...seen.captions!, auto: true } }), sampleCaptionLabel(told),
  ], ['Captions not requested', 'No caption track listed', 'Listed captions unavailable', 'No caption lines in this range', 'Auto-generated captions', 'Written captions'])
  same('a title cannot promote missing captions to written ones in the study', sampleCaptionLabel(watchText({ ...partial, title: 'Title\nMuted · Written captions\n' })), 'Listed captions unavailable')
  const current = watchText({ ...seen, live: true, how: 'live', frames: [frame(0), frame(2.54)], captions: undefined })
  check('live samples say muted, relative, no captions and at most eight', current.includes('Muted · Live captions not collected') && current.includes('up to 8 frames') && current.includes('live, +0:02.54') && !current.includes('To look closer'), current)

  // ----- what the agent is told ahead of a message -----
  const note = youtubeNote('watch this https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43 and tell me what happens', { canWatch: true, offline: false }) || ''
  check('a message with a video link tells the agent to try watch_video before saying it cannot', /watch_video/.test(note) && /Do not say you cannot watch it before trying/.test(note) && /from 0:43/.test(note), note)
  check('and that a link only to be discussed need not be watched', /need not watch it/.test(note))
  const native = youtubeNote('Watch https://youtu.be/dQw4w9WgXcQ natively with sound', { canWatch: true, offline: false }) || ''
  check('a YouTube link cannot silently replace required native review with samples',
    native.includes('approved attached clip') && native.includes('Do not substitute samples') && native.includes('cannot guarantee uninterrupted playback'))
  check('offline or local-only: the link is not opened', /do not open it/.test(youtubeNote('offline only, no internet: what is https://youtu.be/dQw4w9WgXcQ', { canWatch: true, offline: true }) || ''))
  check('without the tool, nothing is claimed to be seen', /do not claim to have seen it/.test(youtubeNote('https://youtu.be/dQw4w9WgXcQ', { canWatch: false, offline: false }) || ''))
  same('a channel link or no link gets no note', [youtubeNote('study https://www.youtube.com/@SomeChannel', { canWatch: true, offline: false }), youtubeNote('hello', { canWatch: true, offline: false })], [null, null])

  // ----- through the hub, with a stand-in driver -----
  const asked: VideoWatchRequest[] = []
  let fail: WatchError | null = null
  const fake: VideoDriver = {
    async watch(req) {
      asked.push(req)
      if (fail) throw fail
      const sheet = Buffer.from('sheet').toString('base64')
      if (req.link.id === 'FixtureClip') return { ...partial, link: req.link, sheet }
      const plan = planTimes(213, req.ask, req.link.start)
      return { link: req.link, title: 'A public video', channel: 'Harbor Audio', duration: 213, live: false, how: plan.how, frames: plan.times.map(t => ({ ...frame(t), requested: t })), captionStatus: req.captions ? 'unlisted' : 'off', notes: [], sheet }
    },
  }
  const make = async (name: string, video?: VideoDriver): Promise<Hub> => {
    const dir = path.join(os.tmpdir(), `ensemble-auto-${name}`)
    fs.rmSync(dir, { recursive: true, force: true })
    const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, hands: video ? { video, browser: { create() { throw Error('No network in checks') } } } : {} })
    await hub.start()
    for (const found of await hub.accounts.discover()) if (found.signedIn) hub.accounts.add({ name: found.suggestedName, provider: found.provider, configDir: found.configDir })
    await hub.accounts.refresh()
    return hub
  }
  type Reach = { session(chat: Chat, a: Account): AgentSession & { enqueue(x: { text: string }): void }; toolsFor(s: AgentSession): TeamTool[] }
  const before = await make('youtube-before')
  const after = await make('youtube-after', fake)
  try {
    const tools = (hub: Hub, a: Account, chat?: Chat): string[] => (hub as unknown as Reach).toolsFor((hub as unknown as Reach).session(chat || hub.createChat({ cwd: c.work }), a)).map((t) => t.name)
    const gpt = after.accounts.accounts.find((a) => a.provider === 'chatgpt')
    const claude = after.accounts.accounts.find((a) => a.provider === 'claude')
    check('the demo team has a ChatGPT and a Claude account', !!gpt && !!claude)
    if (!gpt || !claude) return
    // Before: what 7.0.4 offered. A pasted YouTube link had no way to be watched.
    const gptBefore = before.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    check('before: no agent had a way to watch a YouTube link', !tools(before, gptBefore).includes('watch_video'))
    check('before: a YouTube link alone never reached native video review (it takes attached clips only)', reviewTarget([], 'watch https://youtu.be/dQw4w9WgXcQ', gpt, [{ value: 'gpt-6.3-astra', label: 'Astra', inputModalities: ['text', 'image', 'audio'] }]) === undefined)
    check('now: ChatGPT and Claude agents both have watch_video', tools(after, gpt).includes('watch_video') && tools(after, claude).includes('watch_video'))
    const unwatched = after.createChat({ cwd: c.work })
    ;(unwatched as Chat & { watchId?: string }).watchId = 'w1'
    check('a run nobody is watching does not get it (its network use is limited to approved sites)', !tools(after, gpt, unwatched).includes('watch_video') && tools(after, gpt, unwatched).includes('board_read'))

    const chat = after.createChat({ cwd: c.work, title: 'Harbor Audio review' })
    const session = (after as unknown as Reach).session(chat, gpt)
    const tool = (after as unknown as Reach).toolsFor(session).find((t) => t.name === 'watch_video')!
    const got = (await tool.run({ url: 'https://youtu.be/dQw4w9WgXcQ?t=43', page: 'http://127.0.0.1:1/evil' })) as ToolOutput
    const req = asked.at(-1)!
    check('the tool watches the plain watch page, from the link’s own timestamp', req.link.watch === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' && req.link.start === 43 && req.captions === true)
    check('a stand-in page is never taken from the agent outside tests', req.page === undefined)
    check('the frames come back as pictures, in order, with their moments in the text', got.images?.length === 8 && /Frame 1: 0:43\.0/.test(got.text) && /Frame 8: 0:58\.0/.test(got.text) && !got.isError, got.text.slice(0, 200))
    const sheet = session.items.filter((i): i is Extract<Item, { kind: 'image' }> => i.kind === 'image').at(-1)
    check('the chat labels the sheet as sampled, muted and without a listed track', !!sheet && sheet.caption === 'Sampled "A public video" · 8 frames from 0:43.00 to 0:58.00 · Muted · No caption track listed' && fs.existsSync(sheet.path) && /youtube-dQw4w9WgXcQ-/.test(sheet.path), JSON.stringify(sheet))
    const endingResult = await tool.run({ url: 'https://youtu.be/FixtureClip', at: ['0:29.80', 29.9, '29.97'] }) as ToolOutput
    same('the driver gets all three targets in seconds', asked.at(-1)!.ask.at, ending)
    const endingSheet = session.items.filter((i): i is Extract<Item, { kind: 'image' }> => i.kind === 'image').at(-1)
    check('the missing ending is visible in the chat and never gets an image block', endingResult.images?.length === 2 && endingResult.text.includes('Requested 0:29.97 unavailable.') && endingSheet?.caption?.includes('Muted · Listed captions unavailable · Unavailable 0:29.97'), endingResult.text)
    const study = after.studies.start({ chatId: chat.id, itemId: 'sample', topic: 'Frame timing', lead: gpt })
    const facts = { chatId: chat.id, who: gpt, study, itemIds: ['sample'], reports: [] }
    after.studies.turnStart('sample', facts)
    const record = after.studies.get(study)!
    const recordResult = (out: ToolOutput) => after.studies.watch('sample', { ...tool, run: async () => out }).run({ url: 'https://youtu.be/FixtureClip' })
    await recordResult({ text: endingResult.text })
    same('text without pictures never counts as a sample', record.sources.length, 0)
    await recordResult(endingResult)
    same('the study records caption status without copying captions or pictures', [record.sources[0]?.how, record.events.at(-1)?.text], ['video', 'Listed captions unavailable'])
    check('the study timeline describes samples', eventText(record, record.events.at(-1)!).includes(' sampled '))
    after.studies.turnEnd('sample', { status: 'interrupted' }, facts)
    const images = (): number => session.items.filter((i) => i.kind === 'image').length
    const close = (await tool.run({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', from: '1:00', to: '1:04', frames: 3 })) as ToolOutput
    check('a closer look takes from and to as clock words', asked.at(-1)!.ask.from === 60 && asked.at(-1)!.ask.to === 64 && close.images?.length === 3)
    const off = await tool.run({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', at: ['0:10', 20, 'x'], captions: false }) as ToolOutput
    check('captions left off are never presented as a missing track', off.text.includes('Muted · Captions not requested') && !off.text.includes('No caption track listed'))
    same('exact moments, and captions can be left out', [asked.at(-1)!.ask.at, asked.at(-1)!.captions], [[10, 20], false])
    const calls = asked.length
    const other = (await tool.run({ url: 'https://vimeo.com/12345' })) as ToolOutput
    check('another site is not opened: the agent is told what the tool takes, and that it did not work', other.isError === true && /takes a link to one YouTube video/.test(other.text) && asked.length === calls)
    fail = new WatchError('age')
    const shown = images()
    const refused = (await tool.run({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', at: ending })) as ToolOutput
    fail = null
    check('a video that cannot be watched fails plainly: no pictures, and the agent is told it saw nothing', refused.isError === true && !refused.images?.length && /age-restricted/.test(refused.text) && /Nothing of the video was seen/.test(refused.text) && images() === shown, refused.text)
    check('a complete failure accounts for every requested time', ending.every(t => refused.text.includes(`Requested ${sampleClock(t)} unavailable.`)), refused.text)

    // What the agent is handed with the message: the turn is stopped before it runs.
    const handed = (text: string, a: Account, o: { chat?: Chat } = {}): string => {
      const ch = o.chat || after.createChat({ cwd: c.work })
      const s = (after as unknown as Reach).session(ch, a)
      const sent: string[] = []
      const real = s.enqueue
      s.enqueue = (x) => void sent.push(x.text)
      try {
        after.send({ chatId: ch.id, to: a.id, text })
      } finally {
        s.enqueue = real
      }
      return sent.join('\n')
    }
    const watch = handed('Can you watch https://www.youtube.com/shorts/KWsoPjg42PA and tell me what happens?', gpt)
    check('a message with a Short link tells Astra it can watch it, ahead of the user’s words', /<video-link>[\s\S]*watch_video[\s\S]*<\/video-link>/.test(watch) && watch.indexOf('<video-link>') < watch.indexOf('Can you watch'), watch.slice(0, 300))
    check('the same for a Claude agent', /<video-link>/.test(handed('review https://youtu.be/dQw4w9WgXcQ', claude)))
    check('offline: the agent is told not to open it', /do not open it/.test(handed('offline only: is https://youtu.be/dQw4w9WgXcQ any good?', gpt)))
    const held = asked.length
    handed('Stay offline and work with local files only', gpt, { chat })
    check('a link next turn cannot override offline work', /do not open it/.test(handed('https://youtu.be/dQw4w9WgXcQ', gpt, { chat })))
    check('helpers do not get a player in the offline chat', !tools(after, claude, chat).includes('watch_video'))
    const retained = await tool.run({ url: link.watch }) as ToolOutput
    check('an already issued tool cannot start offline playback', retained.isError && asked.length === held)
    handed('Go online again', gpt, { chat })
    check('the user can explicitly allow watching again', tools(after, gpt, chat).includes('watch_video'))
    after.updateSettings({ browser: false })
    check('browser off hides watch and updates its note', !tools(after, gpt, chat).includes('watch_video') && !/watch_video/.test(handed(link.watch, gpt, { chat })))
    const disabled = await tool.run({ url: link.watch }) as ToolOutput
    check('browser off blocks retained tools too', disabled.isError && asked.length === held)
    after.updateSettings({ browser: true })
    const cancelled = new AbortController()
    cancelled.abort()
    await tool.run({ url: link.watch }, cancelled.signal)
    check('already cancelled calls never open a player', asked.length === held)
    const count = images()
    // A driver can finish while Stop is being processed. No late sheet or result may get through.
    const running = tool.run({ url: link.watch })
    const signal = asked.at(-1)?.signal
    await after.stop(chat.id)
    const stopped = await running as ToolOutput
    check('Stop all cancels watching and suppresses the late sheet', signal?.aborted && stopped.isError && !stopped.images && images() === count)
    const another = tool.run({ url: link.watch })
    after.updateSettings({ browser: false })
    check('switching off the browser cancels a current watch', asked.at(-1)?.signal?.aborted && (await another as ToolOutput).isError && images() === count)
    after.updateSettings({ browser: true })
    check('a message without a link carries no such note', !/<video-link>/.test(handed('Summarise the last report', gpt)))
    check('a message in a run nobody is watching is told no tool can watch it', /do not claim to have seen it/.test(handed('watch https://youtu.be/dQw4w9WgXcQ', gpt, { chat: unwatched })))
  } finally {
    await before.dispose()
    await after.dispose()
  }
}
