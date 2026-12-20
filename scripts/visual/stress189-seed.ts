// Makes the demo data scripts/visual/stress189.mjs opens on: four chats whose checkpoints were written by the real
// engine (Hub, session, NativeTimeline) from a scripted model, then saved as the app saves them. The demo app is
// started on this folder afterwards, so the cards, the engine's put-back and the box are the real ones. Stand-in
// files, fixed timing, invented names: no account, provider, model, network or user file.
// Run via node scripts/visual/stress189.mjs. All data is created in a new demo directory.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Hub } from '../../src/main/hub'
import { NativeTimeline } from '../../src/main/providers/video-timeline'
import { resumeWords, type ReviewProgress } from '../../src/shared/review-progress'
import type { TimelineFacts } from '../../src/main/film-scan'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, TurnInput } from '../../src/main/providers/types'
import type { Item } from '../../src/shared/types'

const signal = new AbortController().signal
const frame = { type: 'image', data: 'x' }
const sound = { type: 'audio', data: 'x' }
const FACTS: TimelineFacts = { duration: 59.974, videoEnd: 59.9, audioEnd: 59.86, frames: 1797, fps: 30, hasAudio: true }
const labelled = (from: number, n: number): object[] => Array.from({ length: n }, (_, j) => [{ type: 'text', text: `Frame at ${((from + j) / 30).toFixed(9)} seconds.` }, frame]).flat()
const block = (a: number, b: number): object[] => [{ type: 'text', text: `Audio [${a.toFixed(3)}s, ${b.toFixed(3)}s]` }, sound]
const rest = (t: NativeTimeline, ref: string, fromFrame = 0, soundFrom = 0): void => {
  for (let w = Math.floor(fromFrame / 900); w < 2; w++) {
    const a = Math.max(fromFrame, w * 900)
    const b = Math.min(1797, (w + 1) * 900)
    t.view({ source_ref: ref, start: a / 30, end: w ? 59.9 : 30, fps: 30, modalities: ['frames'] }, labelled(a, b - a), {})
  }
  const blocks: object[] = []
  for (let s = soundFrom; s < 59.86; s += 10) blocks.push(...block(s, Math.min(59.86, s + 10)))
  t.view({ source_ref: ref, start: soundFrom, end: 59.86, modalities: ['audio'] }, blocks, {})
}
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const until = async (test: () => boolean): Promise<void> => {
  const end = Date.now() + 10_000
  while (!test()) {
    if (Date.now() > end) throw new Error('timed out')
    await pause(5)
  }
}

type Play = (t: NativeTimeline, paths: string[]) => { ended: ReviewProgress['ended']; say: string }
let play: Play = () => ({ ended: 'done', say: 'Done.' })
let taken = 0
class Model implements AgentRuntime {
  constructor(public s: AgentSession) {}
  send(i: TurnInput): void {
    taken++
    this.s.emit({ type: 'session', sessionId: 'demo' })
    void (async () => {
      const t = new NativeTimeline(async () => FACTS)
      let out = { ended: 'done' as ReviewProgress['ended'], say: 'Noted.' }
      if (i.nativeVideoFor && i.nativeTimeline?.length) {
        await t.prepare(i.nativeTimeline, signal, i.nativeClips)
        out = play(t, i.nativeTimeline)
      }
      this.s.emit({ type: 'text-start', id: `t${taken}` })
      this.s.emit({ type: 'text-end', id: `t${taken}`, text: out.say })
      const r = t.receipt(out.ended)
      if (r) this.s.emit({ type: 'notice', ...r })
      this.s.emit({ type: 'turn-end', status: out.ended === 'stopped' ? 'interrupted' : 'done', resultText: out.say, durationMs: 1260000, steps: 96 })
    })()
  }
  async interrupt(): Promise<void> {}
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

async function main(): Promise<void> {
  const shots = path.resolve(process.argv[2])
  if (!/^ReviewBatch8-[a-zA-Z0-9_-]+$/.test(path.basename(shots))) throw new Error('Expected a fresh demo directory')
  const dataDir = path.join(os.tmpdir(), 'ensemble-demo-' + path.basename(shots))
  const clips = path.join(shots, 'clips')
  fs.mkdirSync(dataDir)
  fs.mkdirSync(clips)
  const names = ['atlas-open', 'birch-walk', 'cedar-talk', 'delta-night', 'ember-city', 'fjord-run', 'glade-dusk', 'harbor-dawn', 'iris-macro', 'juniper-rain', 'kestrel-air', 'lumen-studio', 'meadow-wide', 'north-pier', 'intro', 'intro']
  const make = (set: string): string[] => names.map((n, i) => {
    const f = path.join(clips, set, i === 14 ? 'set-a' : i === 15 ? 'set-b' : '', `${n}.mp4`)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, `stand-in clip ${i + 1} for a demo screenshot`.padEnd(1200 + i * 37, '.'))
    return f
  })
  const hub = new Hub({ dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as never)
  await hub.start()
  hub.updateSettings({ onboarded: true, smartTitles: false })
  for (const c of await hub.accounts.discover()) if (c.signedIn) hub.accounts.add({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })
  await hub.accounts.refresh()
  hub.buildRuntime = (s: AgentSession) => new Model(s)
  const acct = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
  hub.updateAccount(acct.id, { model: 'gpt-6.3-astra' })
  const approve = (p: string) => ({ kind: 'file' as const, name: path.basename(p), path: p, nativeVideoFor: acct.id, nativeTimeline: true })
  const stall: Play = (t, paths) => {
    paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `r${i}` }))
    const page = { source_ref: 'r0', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }
    for (let i = 0; i < 6; i++) t.view({ ...page, cursor: i ? `c${i}` : undefined }, labelled(i * 12, 12), { next_cursor: `c${i + 1}` })
    t.view({ ...page, modalities: ['audio'] }, [...block(0, 10), ...block(10, 20), ...block(20, 30)], {})
    for (let i = 0; i < 3; i++) t.view({ ...page, cursor: 'c6' }, [{ type: 'text', text: '{}' }], {})
    return { ended: 'paused', say: 'The review stopped on the first reference: three calls in a row returned nothing new, so native review was switched off for this reply. I received pictures through 2.367 s and sound through 30 s of it, and nothing of the other 15.' }
  }
  const open = async (title: string, cwd: string): Promise<{ id: string; s: AgentSession; turn: (send: () => void) => Promise<void> }> => {
    const chat = hub.createChat({ cwd, title })
    hub.setChatWorktrees(chat.id, false)
    await hub.setChatLead(chat.id, acct.id)
    const s = hub['session'](chat, acct) as AgentSession
    const turn = async (send: () => void): Promise<void> => {
      const n = taken
      send()
      await until(() => taken > n)
      await until(() => !s.busy)
      await pause(15)
    }
    return { id: chat.id, s, turn }
  }

  // 1. The failure as it is first met: 16 references approved, the review stalls on the first.
  const firstTakes = make('first')
  const first = await open('Sixteen references', path.join(clips, 'first'))
  play = stall
  await first.turn(() => hub.send({ chatId: first.id, to: acct.id, text: 'Review all 16 references in full, picture and sound, and note how each one opens.', mode: 'direct', attachments: firstTakes.map(approve) }))

  // 2. The same, carried on over several replies: clip 1 picked up and finished, a subset attached by hand in another order.
  const takes = make('carried')
  const carried = await open('Sixteen references, carried on', path.join(clips, 'carried'))
  play = stall
  await carried.turn(() => hub.send({ chatId: carried.id, to: acct.id, text: 'Review all 16 references in full, picture and sound, and note how each one opens.', mode: 'direct', attachments: takes.map(approve) }))
  await carried.turn(() => hub.send({ chatId: carried.id, to: acct.id, text: 'What did you notice so far?', mode: 'direct' }))
  const A = carried.s.items.find((i): i is Extract<Item, { kind: 'notice' }> => i.kind === 'notice' && !!i.review)!
  const back = hub.resumeClips(carried.id, A.id, [1])
  play = (t, paths) => {
    t.metadata({ path: paths[0] }, [], { source_ref: 'q0' })
    rest(t, 'q0', 72, 0)
    return { ended: 'done', say: 'The first reference is in: pictures from 2.4 s to the end and its sound in full, matched across the join.' }
  }
  await carried.turn(() => hub.send({ chatId: carried.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: back.files.map((f) => approve(f.path)) }))
  await carried.turn(() => hub.send({ chatId: carried.id, to: acct.id, text: 'Good. Keep the notes short.', mode: 'direct' }))
  play = (t, paths) => {
    paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `s${i}` }))
    rest(t, 's0')
    t.view({ source_ref: 's1', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 300), ...block(0, 10)], { next_cursor: 'cc' })
    return { ended: 'stopped', say: 'The macro reference is in. I was stopped ten seconds into the night one.' }
  }
  await carried.turn(() => hub.send({ chatId: carried.id, to: acct.id, text: 'Continue the review with these two.', mode: 'direct', attachments: [approve(takes[8]), approve(takes[3])] }))

  // 3. A chat from before checkpoints: a 7.0.8 receipt, words only.
  const olderTakes = make('older').slice(0, 3)
  const older = await open('Three references (before Ensemble 8)', path.join(clips, 'older'))
  const now = Date.now()
  older.s.add({ id: 'u-older', kind: 'user', ts: now - 86_400_000, text: 'Review these three in full, picture and sound.', attachments: olderTakes.map((f) => ({ kind: 'file' as const, name: path.basename(f), path: f })) })
  older.s.add({ id: 'a-older', kind: 'assistant', ts: now - 86_390_000, text: 'The first reference is in. The second stopped early and the third was not opened.' } as Item)
  older.s.add({ id: 'n-older', kind: 'notice', ts: now - 86_389_000, level: 'warn', text: 'Native video returned incomplete results. Counts do not confirm continuous playback.\nClip 1 · 1797 frames · 6 audio blocks\nClip 2 · 72 frames · 3 audio blocks · possible picture gap 2.4–59.9s, audio gap 30–59.974s, more pages pending for 0–30s, latest picture label 2.367s, latest audio label ends at 30s\nClip 3 · 0 frames · 0 audio blocks · no pictures returned, no sound returned' })
  older.s.add({ id: 'e-older', kind: 'turn', ts: now - 86_388_000, status: 'interrupted', durationMs: 840000, steps: 61 } as Item)

  const gaps = await open('A split in both tracks', path.join(clips, 'first'))
  play = (t, paths) => {
    t.metadata({ path: paths[0] }, [], { source_ref: 'split' })
    for (const [a,b] of [[0,7], [14,33], [41,59.9]]) {
      t.view({ source_ref: 'split', start: a, end: b, fps: 30, modalities: ['frames'] }, labelled(a * 30, Math.round((b-a) * 30)), {})
    }
    for (const [a,b] of [[0,20], [28,50], [50,59.86]]) {
      t.view({ source_ref: 'split', start: a, end: b, modalities: ['audio'] }, block(a,b), {})
    }
    return { ended: 'stopped', say: 'Two sections of the picture and one section of sound still need checking.' }
  }
  await gaps.turn(() => hub.send({ chatId: gaps.id, to: acct.id, text: 'Check picture and sound in full. Show me where to pick up if the review stops.', mode: 'direct', attachments: [approve(firstTakes[0])] }))
  await hub.dispose()
  fs.writeFileSync(path.join(shots, 'seed.json'), JSON.stringify({ dataDir, lead: acct.id, first: first.id, carried: carried.id, older: older.id, gaps: gaps.id, names }, null, 1))
  console.log('seeded', dataDir)
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1) })
