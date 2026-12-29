// Going offline revokes approved media at once (t170, 7.0.7): approved sound and native video stop for the turn under
// way, for steers and for messages still waiting, the moment the person asks for offline work. Their words still arrive.
// Scripted runtimes and generated tones only: no account, model, upload or user file.
import fs from 'node:fs'
import path from 'node:path'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { Attachment, Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function tone(file: string, seconds: number, rate = 16000): void {
  const frames = Math.round(seconds * rate)
  const out = Buffer.alloc(44 + frames * 2)
  out.write('RIFF', 0); out.writeUInt32LE(out.length - 8, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16)
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(rate, 24); out.writeUInt32LE(rate * 2, 28)
  out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(frames * 2, 40)
  for (let f = 0; f < frames; f++) out.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * f) / rate) * 16000), 44 + f * 2)
  fs.writeFileSync(file, out)
}

/** A runtime that takes steered words, and records what it was sent, steered and told to revoke. */
class Fake implements AgentRuntime {
  static all: Fake[] = []
  sent: TurnInput[] = []
  steered: TurnInput[] = []
  revoked: string[] = []
  disposed = false
  constructor(public s: AgentSession, public run?: RunSpec) { Fake.all.push(this) }
  private say(ev: RuntimeEvent): void { if (!this.disposed) this.s.emit(ev) }
  send(input: TurnInput): void { this.sent.push(input); this.say({ type: 'session', sessionId: 'demo', model: this.run?.model || this.s.account.model || undefined }) }
  steer(input: TurnInput): boolean { this.steered.push(input); return true }
  revokeMedia(why: string): void { this.revoked.push(why) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  finish(): void { this.say({ type: 'turn-end', status: 'done', resultText: 'ok', durationMs: 1 }) }
  dispose(): void { this.disposed = true }
}

type Out = { text: string; audio?: { data: string }[]; isError?: boolean }

export default async function avrevoke707(c: Ctx): Promise<void> {
  const { check, same } = c
  const dir = fs.mkdtempSync(path.join(c.dataDir, 'ensemble-avrevoke707-'))
  fs.writeFileSync(path.join(dir, 'northwind.mp4'), 'Synthetic northwind clip')
  tone(path.join(dir, 'harbor-take.wav'), 1)
  tone(path.join(dir, 'big-take.wav'), 60, 48000)
  const { hub } = await c.freshHub('avrevoke707')
  const original = hub.buildRuntime
  try {
    hub.buildRuntime = (s: AgentSession, run?: RunSpec) => new Fake(s, run)
    const g = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    hub.updateAccount(g.id, { model: 'gpt-6.3-astra' })
    const wav = (name: string, who?: string): Attachment => ({ kind: 'file', name, path: path.join(dir, name), ...(who ? { nativeAudioFor: who } : {}) })
    const clip = (name: string, who?: string): Attachment => ({ kind: 'file', name, path: path.join(dir, name), ...(who ? { nativeVideoFor: who, nativeVideoModel: 'gpt-6.3-astra' } : {}) })
    const fresh = async (): Promise<{ chat: ReturnType<typeof hub.createChat>; s: AgentSession }> => {
      const chat = hub.createChat({ cwd: dir })
      await hub.setChatLead(chat.id, g.id)
      return { chat, s: hub['session'](chat, g) as AgentSession }
    }
    const live = (s: AgentSession): Fake => Fake.all.filter((f) => f.s === s && !f.disposed).at(-1)!
    const listen = (s: AgentSession) => (hub['toolsFor'](s) as { name: string; run: (a: Record<string, unknown>, sig?: AbortSignal) => Promise<Out> }[]).find((t) => t.name === 'listen_audio')
    const notices = (s: AgentSession): string[] => s.items.filter((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice').map((i) => i.text)
    const settle = async (s: AgentSession): Promise<void> => { live(s).finish(); await pause(10) }
    const OFFLINE = 'Please work offline from now on. Do not upload or share any more sound.'

    // ---- the reported case: an approved tone, then the person steers into offline work ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'What happens in this take?', attachments: [wav('harbor-take.wav', g.id)] })
      await c.until('the turn runs', () => s.busy)
      const tool = listen(s)!
      const before = await tool.run({ file: 'harbor-take.wav' })
      check('before: the approved tone is heard', !before.isError && !!before.audio?.length)
      same('the offline words are steered into the turn, not lost', hub.steer({ chatId: chat.id, to: g.id, text: OFFLINE }), 'steered')
      check('chat and turn are marked offline', !!hub.chats.get(chat.id)?.videoOffline && s.offlineTurn)
      const after = await tool.run({ file: 'harbor-take.wav' })
      check('after: listen_audio returns no sound, and says why', after.isError === true && !after.audio?.length && /work offline/.test(after.text), JSON.stringify(after).slice(0, 160))
      same('nothing approved can be heard any more', s.approvedSound, [])
      check('the runtime was told to put native media away', live(s).revoked.some((w) => /offline/.test(w)))
      check('the steered words reached the runtime', live(s).steered.some((i) => i.text.includes('Please work offline from now on')))
      await settle(s)

      // Online again: nothing is re-approved by itself.
      hub.send({ chatId: chat.id, to: g.id, text: 'You can go online again.' })
      await c.until('the turn runs', () => s.busy)
      check('allowing online again does not bring back an old approval', !hub.chats.get(chat.id)?.videoOffline && !live(s).sent.at(-1)?.audio && !s.approvedSound.length)
      await settle(s)
      hub.send({ chatId: chat.id, to: g.id, text: 'Listen to this take now', attachments: [wav('harbor-take.wav', g.id)] })
      await c.until('the turn runs', () => s.busy)
      check('a new approval after going online works as before', JSON.stringify(live(s).sent.at(-1)?.audio) === JSON.stringify([path.join(dir, 'harbor-take.wav')]) && !(await listen(s)!.run({ file: 'harbor-take.wav' })).isError)
      await settle(s)
    }

    // ---- a read under way is aborted, quickly, with nothing returned ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'Hear the long one', attachments: [wav('big-take.wav', g.id)] })
      await c.until('the turn runs', () => s.busy)
      const t0 = Date.now()
      const reading = listen(s)!.run({ file: 'big-take.wav', from: 0, to: 60 })
      hub.steer({ chatId: chat.id, to: g.id, text: 'Work offline now.' })
      const got = await Promise.race([reading, pause(3000).then(() => null)])
      check('an offline steer during a long read returns no sound', !!got && got.isError === true && !got.audio?.length && /offline/.test(got.text), JSON.stringify(got)?.slice(0, 160))
      check('and it ends within moments', Date.now() - t0 < 1500, `${Date.now() - t0} ms`)
      await settle(s)
    }

    // ---- a turn-only offline request ("keep this offline"): this turn only, the chat stays as it was ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'Describe the take', attachments: [wav('harbor-take.wav', g.id)] })
      await c.until('the turn runs', () => s.busy)
      hub.steer({ chatId: chat.id, to: g.id, text: 'Keep this offline and local only for now' })
      check('a local-only steer revokes the turn under way', s.offlineTurn && (await listen(s)!.run({ file: 'harbor-take.wav' })).isError === true)
      await settle(s)
    }

    // ---- media steered into an offline chat: words go, media stays ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: OFFLINE })
      await c.until('the turn runs', () => s.busy)
      same('steering words with a newly approved sound into an offline chat still delivers the words', hub.steer({ chatId: chat.id, to: g.id, text: 'And this take?', attachments: [wav('harbor-take.wav', g.id)] }), 'steered')
      const last = live(s).steered.at(-1)
      check('no sound rides with them', !!last && !last.audio && !last.audioFor && last.text.includes('And this take?'))
      check('the person is told the sound was not sent, and why', notices(s).some((n) => /sound was not sent/.test(n) && /offline/.test(n)))
      same('steering a clip approved for native review into an offline chat delivers the words without the approval', hub.steer({ chatId: chat.id, to: g.id, text: 'Review this clip natively', attachments: [clip('northwind.mp4', g.id)] }), 'steered')
      const local = live(s).steered.at(-1)
      check('the clip never opens native review', !local?.nativeVideoFor && !local?.nativeTimeline?.length && !local?.nativeSources?.length)
      await settle(s)
      hub.send({ chatId: chat.id, to: g.id, text: 'Review this clip natively', attachments: [clip('northwind.mp4', g.id)] })
      await c.until('the turn runs', () => s.busy)
      check('a new message in an offline chat sends no native video, and says so', !live(s).sent.at(-1)?.nativeVideoFor && notices(s).some((n) => /Native video review was not used/.test(n) && /offline/.test(n)))
      await settle(s)
    }

    // ---- waiting messages approved before the chat went offline ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'Start working' })
      await c.until('the turn runs', () => s.busy)
      hub.send({ chatId: chat.id, to: g.id, text: 'Queued sound', attachments: [wav('harbor-take.wav', g.id)] })
      hub.send({ chatId: chat.id, to: g.id, text: 'Queued second sound', attachments: [wav('harbor-take.wav', g.id)] })
      const first = s.items.find((i) => i.kind === 'user' && i.text === 'Queued sound')!
      hub.steer({ chatId: chat.id, to: g.id, text: OFFLINE })
      check('the turn under way is marked offline', s.offlineTurn && !!hub.chats.get(chat.id)?.videoOffline)
      same('Send now on a message waiting with sound gives it back to edit, words kept', await hub.sendNow(chat.id, g.id, first.id, true), 'edit')
      await settle(s)
      await c.until('the next waiting message runs', () => s.busy && live(s).sent.some((i) => i.text.includes('Queued')))
      const ran = live(s).sent.find((i) => i.text.includes('Queued'))!
      check('a waiting message that runs after going offline keeps its words and sends no sound', !ran.audio && !ran.audioFor)
      check('and the person is told the sound stayed local because of offline work', notices(s).some((n) => /Sound stayed local: this chat is set to work offline/.test(n)))
      check('nothing can be heard in that turn', (await listen(s)?.run({ file: 'harbor-take.wav' }))?.isError !== false && !s.approvedSound.length)
      await settle(s)
    }

    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'Start working' })
      hub.send({ chatId: chat.id, to: g.id, text: 'Previously queued', attachments: [wav('harbor-take.wav', g.id), clip('northwind.mp4', g.id)] })
      const queued = s.items.find(i => i.kind === 'user' && i.text === 'Previously queued')
      const original = queued && s.waitingFor(queued.id)?.pending
      check('the waiting message originally had a bound quick video', original?.nativeVideoFor === g.id &&
        original.nativeSources?.[0]?.path === path.join(dir, 'northwind.mp4') && !!original.nativeSources[0].id)
      hub.steer({ chatId: chat.id, to: g.id, text: 'Media approval was withdrawn. Keep all clips local and do not use online media tools.' })
      check('the explicit withdrawal reaches running and future turns', chat.videoOffline && s.offlineTurn)
      hub.steer({ chatId: chat.id, to: g.id, text: 'You can go online again.' })
      await settle(s)
      await c.until('previously queued text is delivered', () => live(s).sent.some(i => i.text.includes('Previously queued')))
      const sent = live(s).sent.at(-1)!
      check('going online before the queue drains cannot revive prior audio or video grants', !sent.audio && !sent.nativeVideoFor && !sent.nativeSources?.length)
      await settle(s)
    }

    // ---- ordinary steering is untouched ----
    {
      const { chat, s } = await fresh()
      hub.send({ chatId: chat.id, to: g.id, text: 'Listen', attachments: [wav('harbor-take.wav', g.id)] })
      await c.until('the turn runs', () => s.busy)
      same('a plain steer still steers', hub.steer({ chatId: chat.id, to: g.id, text: 'Also note the tempo' }), 'steered')
      check('and the approved sound stays usable for its own turn', !s.offlineTurn && !(await listen(s)!.run({ file: 'harbor-take.wav' })).isError && !live(s).revoked.length)
      check('a question about offline use is not a direction', hub.steer({ chatId: chat.id, to: g.id, text: 'Does the app work offline?' }) === 'steered' && !hub.chats.get(chat.id)?.videoOffline)
      await settle(s)
    }
  } finally {
    hub.buildRuntime = original
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
