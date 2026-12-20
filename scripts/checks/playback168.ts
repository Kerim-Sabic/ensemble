// YouTube playback permissions, Stop, and caption provenance.
// - Offline: a direction from the person keeps the chat offline (said in the chat, undone by saying so); a passing
//   mention keeps only its own turn offline, and never poisons the chat; words steered into a turn count too.
// - A tool handed to a program that was stopped never runs again, nor in the reply that comes next.
// - Captions are labelled only with the track they are: this video, this language, written or automatic, and
//   never a translation.
// The driver's own failure modes (stale, advert, other video, no frame callback, a hung page, a stopped queued
// watch) run in Electron via scripts/visual/youtube-watch.ts --edge. Stand-in driver and runtimes only here.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { captionMatches, offlineDirection, planTimes, type Watched } from '../../src/shared/youtube'
import type { VideoDriver, VideoWatchRequest } from '../../src/main/hands/types'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { AgentRuntime, TeamTool, ToolOutput, TurnInput } from '../../src/main/providers/types'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  disposed = false
  constructor(public s: AgentSession, public run?: RunSpec) { Fake.all.push(this) }
  send(i: TurnInput): void { this.sent.push(i); if (!this.disposed) this.s.emit({ type: 'session', sessionId: 'demo' }) }
  steer(): boolean { return true }
  async interrupt(): Promise<void> { if (!this.disposed) this.s.emit({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  finish(): void { if (!this.disposed) this.s.emit({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1 }) }
  dispose(): void { this.disposed = true }
}

export default async function playback168(c: Ctx): Promise<void> {
  const { check, same } = c

  // ---- a direction, not a mention ----
  same('directions from the person change the chat', [
    'Please work offline from now on.', 'Stay offline and use the clips I gave you', 'Keep this offline.', 'Local files only.',
    'Do not go online for this.', 'Summarise it. No internet.', 'you can go online again', 'Internet is allowed now',
  ].map(offlineDirection), ['offline', 'offline', 'offline', 'offline', 'offline', 'offline', 'online', 'online'])
  same('a passing mention does not', [
    'Is the app usable offline?', 'Make the app work offline for travellers', 'The offline cache is broken', 'What does "go online" mean here?', 'https://youtu.be/dQw4w9WgXcQ',
  ].map(offlineDirection), [null, null, null, null, null])
  same('discussion, a local file or conflicting instructions cannot enable online video', [
    'Can you go online?', 'You can watch it again.', 'The screen says: go online', 'If we go online, what changes?',
    'Go online again, but work offline.', 'Please stay offline and use the web only if asked.',
  ].map(offlineDirection), [null, null, null, null, 'offline', 'offline'])

  // ---- captions are the track they are labelled as ----
  const track = { code: 'en', auto: false }
  const base = 'https://www.youtube.com/api/timedtext?v=FixtureClip&lang=en&fmt=json3'
  same('only this video, this language, this kind, never a translation', [
    captionMatches(base, 'FixtureClip', track),
    captionMatches(base + '&tlang=de', 'FixtureClip', track),
    captionMatches(base.replace('FixtureClip', 'OtherFilm01'), 'FixtureClip', track),
    captionMatches(base + '&kind=asr', 'FixtureClip', track),
    captionMatches(base + '&kind=asr', 'FixtureClip', { code: 'en', auto: true }),
    captionMatches(base.replace('lang=en', 'lang=fr'), 'FixtureClip', track),
    captionMatches(base.replace('www.youtube.com', 'youtube.com.example.org'), 'FixtureClip', track),
    captionMatches(base.replace('https:', 'http:'), 'FixtureClip', track),
    captionMatches(base.replace('/api/timedtext', '/api/other'), 'FixtureClip', track),
  ], [true, false, false, false, true, false, false, false, false])

  // ---- through the hub, with a stand-in driver and runtimes ----
  const asked: VideoWatchRequest[] = []
  let hold = false
  const frame = (t: number) => ({ t, width: 640, height: 360, data: Buffer.from(`frame ${t}`).toString('base64') })
  const fake: VideoDriver = {
    async watch(req) {
      asked.push(req)
      if (hold) await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 2000)
        req.signal?.addEventListener('abort', () => { clearTimeout(timer); resolve() }, { once: true })
      })
      const plan = planTimes(213, req.ask, req.link.start)
      return { link: req.link, title: 'Harbor Audio teaser', duration: 213, live: false, how: plan.how, frames: plan.times.map(frame), notes: [] } as Watched
    },
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-auto-playback168-'))
  const hub = new Hub({ dataDir: dir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {}, hands: { video: fake, browser: { create() { throw Error('No network in checks') } } } } as never)
  await hub.start()
  for (const found of await hub.accounts.discover()) if (found.signedIn) hub.accounts.add({ name: found.suggestedName, provider: found.provider, configDir: found.configDir })
  await hub.accounts.refresh()
  try {
    hub.buildRuntime = (s: AgentSession, run?: RunSpec) => new Fake(s, run)
    hub.updateSettings({ browser: true })
    const gpt = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    const claude = hub.accounts.accounts.find((a) => a.provider === 'claude')!
    const chat = hub.createChat({ cwd: dir, title: 'Harbor Audio teaser' })
    await hub.setChatLead(chat.id, gpt.id)
    const s = hub['session'](chat, gpt) as AgentSession
    const live = (): Fake => Fake.all.filter((f) => f.s === s && !f.disposed).at(-1)!
    const watchTool = (x = s): TeamTool | undefined => (hub['toolsFor'](x) as TeamTool[]).find((t) => t.name === 'watch_video')
    const notices = (): string[] => s.items.filter((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice').map((i) => i.text)
    const settle = async (): Promise<void> => { live().finish(); await pause(10) }
    const link = 'https://youtu.be/dQw4w9WgXcQ'

    // A passing mention keeps its own turn offline, and only that turn.
    hub.send({ chatId: chat.id, to: gpt.id, text: `Is this app usable offline? Also, what happens in ${link}` })
    await c.until('the turn runs', () => s.busy)
    const n = asked.length
    const blocked = (await watchTool()!.run({ url: link })) as ToolOutput
    check('a turn whose words ask for offline work does not open the video', blocked.isError === true && asked.length === n, blocked.text)
    check('and the chat is not made offline by a passing mention', !chat.videoOffline && !notices().some((t) => /Online video is off/.test(t)))
    await settle()
    hub.send({ chatId: chat.id, to: gpt.id, text: `What happens in ${link}?` })
    await c.until('the turn runs', () => s.busy)
    const ok = (await watchTool()!.run({ url: link })) as ToolOutput
    check('the next ordinary message can watch again', !ok.isError && asked.length === n + 1)
    await settle()

    // Words steered into a turn under way count for the rest of it.
    hub.send({ chatId: chat.id, to: gpt.id, text: `Review ${link}` })
    await c.until('the turn runs', () => s.busy)
    hub.steer({ chatId: chat.id, to: gpt.id, text: 'Actually use only the offline footage I have here' })
    const steered = (await watchTool()!.run({ url: link })) as ToolOutput
    check('offline words steered into the turn stop playback in it', steered.isError === true && asked.length === n + 1 && s.offlineTurn)
    await settle()

    // A follow-up can also join an in-progress reply via Send now. Stop any pictures already on their way.
    hub.send({ chatId: chat.id, to: gpt.id, text: 'Check the clip again' })
    await c.until('the turn runs', () => s.busy)
    hold = true
    const prior = asked.length
    const running = watchTool()!.run({ url: link })
    await c.until('the watch has started', () => asked.length > prior)
    hub.send({ chatId: chat.id, to: gpt.id, text: 'Is this usable offline?' })
    const row = s.items.find(i => i.kind === 'user' && i.queued && i.text === 'Is this usable offline?')!
    same('the offline follow-up was sent into the active turn', await hub.sendNow(chat.id, gpt.id, row.id), 'steered')
    const cancelled = await running as ToolOutput
    hold = false
    check('Send now cancels a watch already running and returns no pictures', s.offlineTurn && !chat.videoOffline &&
      !!asked[prior].signal?.aborted && !!cancelled.isError && !cancelled.images?.length)
    const denied = await watchTool()!.run({ url: link }) as ToolOutput
    check('the tool cannot restart in that reply', !!denied.isError && asked.length === prior + 1)
    await settle()

    // A direction keeps the chat offline, for every agent here, says so, and is undone by saying so.
    hub.send({ chatId: chat.id, to: gpt.id, text: 'Please work offline from now on.' })
    await c.until('the turn runs', () => s.busy)
    check('a direction makes the chat offline and the chat says how to undo it', chat.videoOffline === true && notices().some((t) => /Online video is off in this chat/.test(t) && /you can go online/.test(t)))
    check('no agent in the chat is offered the player, a helper included', !watchTool() && !watchTool(hub['session'](chat, claude) as AgentSession))
    await settle()
    hub.send({ chatId: chat.id, to: gpt.id, text: `Now look at ${link}` })
    await c.until('the turn runs', () => s.busy)
    check('a later message with only a link does not reopen it', chat.videoOffline === true && /do not open it/.test(live().sent.at(-1)?.text || ''))
    await settle()
    hub.send({ chatId: chat.id, to: gpt.id, text: 'You can go online again.' })
    await c.until('the turn runs', () => s.busy)
    check('saying so allows it again, and the chat says that too', !chat.videoOffline && !!watchTool() && notices().some((t) => /Online video is allowed again/.test(t)))
    await settle()

    // A tool handed to a program that was stopped never runs again, not even in the next reply.
    hub.send({ chatId: chat.id, to: gpt.id, text: `Watch ${link}` })
    await c.until('the turn runs', () => s.busy)
    const old = watchTool()!
    await hub.stop(chat.id, gpt.id)
    await pause(200)
    hub.send({ chatId: chat.id, to: gpt.id, text: `Watch ${link} again` })
    await c.until('the next turn runs', () => s.busy)
    const before = asked.length
    const late = (await old.run({ url: link })) as ToolOutput
    check('a stopped program’s tool is refused in the next reply, and opens nothing', late.isError === true && /Stopped/.test(late.text) && asked.length === before)
    const fresh = (await watchTool()!.run({ url: link })) as ToolOutput
    check('the next reply’s own tool works', !fresh.isError && asked.length === before + 1)
    await settle()
  } finally {
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
