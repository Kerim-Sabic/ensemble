// Native review handoff under stress (8.0.0, t189): the 16-clip failure replayed end to end through the real Hub,
// session and NativeTimeline with a scripted model, then attacked: a resumed stream that starts exactly where its
// labels stopped, another message in between, the rest picked up in the first review's order, a subset attached by
// hand in another order, two files with one name, a file replaced after it was put back, a record that cannot be
// told apart, a receipt from 7.0.8, restart times a window claims, another model, chat and account, Stop, offline
// and a restart. Stand-in files and fixed timing only: no account, provider, model, network or user file.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { clipIdentity, NativeTimeline } from '../../src/main/providers/video-timeline'
import { CodexRuntime } from '../../src/main/providers/codex'
import { Hub } from '../../src/main/hub'
import { coveredThrough, olderReceipt, olderWords, openReview, resumePlan, resumeWords, reviewProgress, standing, unfinishedBefore, type ClipProgress, type ReviewProgress, type ReviewRecord } from '../../src/shared/review-progress'
import { workBrief, workState, type WorkInput } from '../../src/shared/work'
import { distinctNames } from '../../src/shared/clip-readiness'
import { asksNativeReview, localVideoOnly, requestsTimeline } from '../../src/shared/astra'
import { chatReviewRecords } from '../../src/renderer/src/components/chat/reviewRecords'
import type { TimelineFacts } from '../../src/main/film-scan'
import type { AgentSession } from '../../src/main/session'
import type { AgentRuntime, RuntimeEvent, TurnInput } from '../../src/main/providers/types'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

type Notice = Extract<Item, { kind: 'notice' }>
type Row = Extract<Item, { kind: 'user' }>
type Play = (t: NativeTimeline, paths: string[], input: TurnInput) => ReviewProgress['ended']

const signal = new AbortController().signal
const frame = { type: 'image', data: 'private-pixels' }
const sound = { type: 'audio', data: 'private-sound' }
// A 59.974 s container: pictures end at 59.9 s (1797 frames at 30 fps) and playable sound at 59.86 s.
const FACTS: TimelineFacts = { duration: 59.974, videoEnd: 59.9, audioEnd: 59.86, frames: 1797, fps: 30, hasAudio: true }
const labelled = (from: number, n: number, fps = 30): object[] => Array.from({ length: n }, (_, j) => [{ type: 'text', text: `Frame at ${((from + j) / fps).toFixed(9)} seconds.` }, frame]).flat()
const block = (a: number, b: number): object[] => [{ type: 'text', text: `Audio [${a.toFixed(3)}s, ${b.toFixed(3)}s]` }, sound]
/** Pictures from a frame number through the last (1796) in 30 s windows, and sound in 10 s blocks through 59.86 s. */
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
/** Nothing that names or reaches a file or a page: paths, names, source references, cursors, media bytes. */
const leaks = (x: unknown): boolean => /stress189|atlas|birch|cedar|delta|ember|fjord|glade|harbor|iris|juniper|kestrel|lumen|meadow|north|intro|set-[ab]|C:\\\\|\.mp4|private-|cursor-|ref-/i.test(JSON.stringify(x))

export default async function stress189(c: Ctx): Promise<void> {
  const { check, same, until } = c
  const fresh = await c.freshHub('stress189')
  let hub = fresh.hub
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-stress189-clips-'))
  const got: TurnInput[] = []
  const notes: string[] = []
  let play: Play = () => 'done'
  // A reply held open, for a message that has to wait its turn behind it.
  let hold: Promise<void> | null = null
  class Model implements AgentRuntime {
    constructor(public s: AgentSession) {}
    send(i: TurnInput): void {
      got.push(i)
      this.s.emit({ type: 'session', sessionId: 'demo' })
      // The script and any hold are those in force when the message is taken.
      const run = play
      const wait = hold
      void (async () => {
        // As the provider's adapter does it: one timeline for the turn, the file's own timing, then the receipt.
        const t = new NativeTimeline(async () => FACTS)
        let ended: ReviewProgress['ended'] = 'done'
        if (i.nativeVideoFor && i.nativeTimeline?.length) {
          notes.push(await t.prepare(i.nativeTimeline, signal, i.nativeClips))
          if (wait) await wait
          ended = run(t, i.nativeTimeline, i)
        } else notes.push('')
        const r = t.receipt(ended)
        if (r) this.s.emit({ type: 'notice', ...r })
        this.s.emit({ type: 'turn-end', status: ended === 'stopped' ? 'interrupted' : 'done', resultText: 'ok', durationMs: 1, steps: 12 })
      })()
    }
    async interrupt(): Promise<void> {}
    async setPermission(): Promise<void> {}
    dispose(): void {}
  }
  try {
    hub.buildRuntime = (s: AgentSession) => new Model(s)
    // Sixteen stand-in references. The last two share a file name in two folders.
    const names = ['atlas-open', 'birch-walk', 'cedar-talk', 'delta-night', 'ember-city', 'fjord-run', 'glade-dusk', 'harbor-dawn', 'iris-macro', 'juniper-rain', 'kestrel-air', 'lumen-studio', 'meadow-wide', 'north-pier', 'intro', 'intro']
    const takes = names.map((n, i) => path.join(dir, i === 14 ? 'set-a' : i === 15 ? 'set-b' : '', `${n}.mp4`))
    takes.forEach((f, i) => {
      fs.mkdirSync(path.dirname(f), { recursive: true })
      fs.writeFileSync(f, `stand-in clip ${i + 1}`)
    })
    const acct = hub.accounts.accounts.find((a) => a.provider === 'chatgpt')!
    hub.updateAccount(acct.id, { model: 'gpt-6.3-astra' })
    const chat = hub.createChat({ cwd: dir, title: 'Sixteen references' })
    const other = hub.createChat({ cwd: dir, title: 'Another chat' })
    await hub.setChatLead(chat.id, acct.id)
    await hub.setChatLead(other.id, acct.id)
    let s = hub['session'](chat, acct) as AgentSession
    const approve = (p: string, to = acct.id) => ({ kind: 'file' as const, name: path.basename(p), path: p, nativeVideoFor: to, nativeTimeline: true })
    const idle = (x: AgentSession = s): Promise<void> => until('the reply ends', () => !x.busy)
    const turn = async (send: () => void, x: AgentSession = s): Promise<TurnInput> => {
      const n = got.length
      send()
      await until('the message is taken', () => got.length > n)
      await idle(x)
      return got[n]
    }
    const cards = (x: AgentSession = s): Notice[] => x.items.filter((i): i is Notice => i.kind === 'notice' && !!i.review)
    const last = (x: AgentSession = s): { notice: Notice; p: ReviewProgress } => {
      const notice = cards(x).at(-1)!
      return { notice, p: reviewProgress(notice.review)! }
    }
    const records = (): ReviewRecord[] => hub['reviewRecords'](chat.id)
    const names16 = (files: { path: string }[]): number[] => files.map((f) => takes.indexOf(f.path) + 1)

    // ───── the failure: 16 approved references, the review stalls on the first ─────
    // 72 frames through 2.367 s with pages to come, sound through 30 s, one unreadable (shortened) page, then three
    // empty pages: the connector is switched off for the rest of the reply.
    let stalled: unknown
    play = (t, paths) => {
      paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `ref-${i}` }))
      const page = { source_ref: 'ref-0', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }
      for (let i = 0; i < 6; i++) t.view({ ...page, cursor: i ? `cursor-${i}` : undefined }, labelled(i * 12, 12), { next_cursor: `cursor-${i + 1}` })
      t.view({ ...page, modalities: ['audio'] }, [...block(0, 10), ...block(10, 20), ...block(20, 30)], {})
      t.view({ ...page, cursor: 'cursor-6' }, [{ type: 'text', text: '{"content":[{"type":"image","data":"prefix\u20262097152 chars truncated\u2026suffix' }], { next_cursor: 'cursor-7' })
      for (let i = 0; i < 3 && !stalled; i++) stalled = t.view({ ...page, cursor: 'cursor-7' }, [{ type: 'text', text: '{}' }], {})?.stop
      return 'paused'
    }
    const first = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Review all 16 references in full, picture and sound', mode: 'direct', attachments: takes.map((p) => approve(p)) }))
    const row = s.items.find((i): i is Row => i.kind === 'user')!
    const A = last()
    const a1 = A.p.clips[0]
    check('three pages with nothing new switch the connector off for the reply', /no new video or audio for three calls/.test(String(stalled)))
    same('the checkpoint lists all 16 in their order: the first open, the rest with nothing back', [A.p.ended, A.p.clips.map((x) => x.state).join()], ['paused', ['open', ...Array(15).fill('empty')].join()])
    same('pictures are accounted for through 2.4 s and sound through 30 s; past the unreadable page the timing is unconfirmed, not a gap',
      [a1.picture.count, a1.picture.through, a1.picture.covered, a1.picture.unconfirmedFrom, a1.picture.gap, a1.sound.covered, a1.sound.unconfirmedFrom, a1.pending], [72, 2.367, 2.4, 2.4, undefined, 30, 30, [[0, 30]]])
    same('it restarts just before each: pictures at 1.9 s, sound at 29.5 s', [resumePlan(a1).picture.from, resumePlan(a1).sound.from, resumePlan(a1).needed], [1.9, 29.5, true])
    check('the first message had no record to count: nothing earlier, and no record line in what the model is told', first.nativeClips?.length === 16 && first.nativeClips.every((x) => !x.earlier && !x.fresh) && !/record of this same file/.test(notes.at(-1)!))
    check('nothing in the checkpoint names or reaches a file', !leaks(A.p))

    // ───── another message, then clip 1 picked up: the model continues exactly where its labels stopped ─────
    await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'What did you notice so far?', mode: 'direct' }))
    const back1 = hub.resumeClips(chat.id, A.notice.id, [1])
    same('Resume clip 1 puts back that very file, as a plain attachment', [back1.files.map((f) => f.path), back1.files.map((f) => Object.keys(f).sort().join()), back1.clips, back1.left], [[takes[0]], ['kind,name,path'], [{ n: 1 }], []])
    const words = resumeWords(1)
    check('resume asks for synchronization and separate coverage including gaps', [words, resumeWords(16), olderWords(2)].every(w => w.includes('Match picture and sound by timestamp') && w.includes('each track and any gaps')))
    check('the message is plain words: no time, number, count, path, name or tool in it, for one clip or many', [words, resumeWords(15)].every((w) => !/\d/.test(w) && !leaks(w) && !/get_metadata|video_view|source_ref|cursor/.test(w)))
    check('it asks for a native review of the full timeline in so many words, so the box warns whenever no clip is approved for it', [words, resumeWords(15)].every((w) => asksNativeReview(w) && requestsTimeline(w) && !localVideoOnly(w)))
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-b' })
      rest(t, 'ref-b', 72, 0) // pictures from 2.4 s (the next frame), not from the 1.9 s it was offered; sound from 0
      return 'done'
    }
    const second = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: words, mode: 'direct', attachments: back1.files.map((f) => approve(f.path)) }))
    same('approved again, the engine finds the file\u2019s own record by its fingerprint: labels through 2.4 s and 30 s', second.nativeClips?.map((x) => x.earlier), [{ picture: 2.4, sound: 30 }])
    const told = notes.at(-1)!
    check('the model is told that record, the restarts and the file, and that it is not a record of what was reviewed',
      /File "atlas-open\.mp4"\./.test(told) && /pictures: labels from 0 through 2\.4, restart at 1\.9; sound: labels from 0 through 30, restart at 29\.5/.test(told) && /what came back, not what was reviewed/.test(told) && /whole clip again, start at 0/.test(told))
    const B = last()
    const b1 = B.p.clips[0]
    same('continuing at 2.4 s leaves no gap: both reviews are counted together, and the clip is clear',
      [b1.state, b1.picture.carried, b1.picture.count, b1.picture.covered, b1.picture.gap, b1.sound.covered, b1.sound.gap, resumePlan(b1).needed], ['clear', 2.4, 1725, 59.9, undefined, 59.86, undefined, false])
    check('its text receipt agrees: media, not incomplete results, and it says an earlier review is counted', B.notice.level === 'info' && /^Native video returned media\./.test(B.notice.text) && /counted with an earlier review of this file: picture labels through 2\.4s, sound labels through 30s/.test(B.notice.text))
    check('that record still names nothing', !leaks(B.p))

    // ───── another message, then the rest: only what remains, in the first review's order ─────
    await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Good. Anything odd in the sound?', mode: 'direct' }))
    const remain = hub.resumeClips(chat.id, A.notice.id)
    same('the first card puts back clips 2 to 16 and not the one finished since', [names16(remain.files), remain.clips.map((x) => x.n), remain.left], [[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], []])
    same('asked for by number, a clip finished since says so instead of coming back', hub.resumeClips(chat.id, A.notice.id, [1]), { files: [], clips: [], left: [{ n: 1, why: 'finished since' }] })
    const st1 = standing(records(), A.notice.id)[0]
    check('the first card shows clip 1 as finished in a later review', st1.later === B.notice.id && !st1.needed && st1.latest.state === 'clear')
    same('and the newest card points at the 15 still open in the review it continues', unfinishedBefore(records(), B.notice.id), { id: A.notice.id, open: 15, total: 16 })

    // ───── a subset attached by hand in another order: clip 9 before clip 4, stopped part way ─────
    play = (t, paths) => {
      paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `ref-c${i}` }))
      rest(t, 'ref-c0')
      t.view({ source_ref: 'ref-c1', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 300), ...block(0, 10)], { next_cursor: 'cursor-c' })
      return 'stopped'
    }
    const byHand = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Continue the review with these two', mode: 'direct', attachments: [approve(takes[8]), approve(takes[3])] }))
    const C = last()
    same('attached by hand, each file is still linked to its own row and place', byHand.nativeClips?.map((x) => [x.path, x.source?.index, x.source?.id === clipIdentity(x.path)]), [[takes[8], 0, true], [takes[3], 1, true]])
    same('that checkpoint numbers them as attached: the first clear, the second open after Stop', [C.p.ended, C.p.clips.map((x) => `${x.n}:${x.state}`).join()], ['stopped', '1:clear,2:open'])
    const afterC = standing(records(), A.notice.id)
    check('the first card follows each file, not its number: its clip 9 is finished, its clip 4 picked up and still open through 10 s',
      afterC[8].later === C.notice.id && !afterC[8].needed && afterC[3].later === C.notice.id && afterC[3].needed && coveredThrough(afterC[3].latest, 'picture') === 10 && coveredThrough(afterC[3].latest, 'sound') === 10)
    const remain2 = hub.resumeClips(chat.id, A.notice.id)
    same('what remains is 14 files in the first review\u2019s order, whatever order the subset was attached in', names16(remain2.files), [2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16])

    // ───── those 14 sent: each file gets its own record, by fingerprint; the reply stops after the first ─────
    play = (t, paths) => {
      paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `ref-d${i}` }))
      rest(t, 'ref-d0')
      return 'paused'
    }
    const fourteen = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(14), mode: 'direct', attachments: remain2.files.map((f) => approve(f.path)) }))
    same('only the clip with labels on record carries any: the third attached (clip 4 of the first review), through 10 s', fourteen.nativeClips?.map((x) => x.earlier), [undefined, undefined, { picture: 10, sound: 10 }, ...Array(11).fill(undefined)])
    const told14 = notes.at(-1)!
    check('every line names its file, so a selection in a new order cannot be mistaken; only clip 3 has restarts, and the other 13 are said to start at 0',
      (told14.match(/ File "/g) || []).length === 14 && /Clip 3 \(seconds\)[^\n]*File "delta-night\.mp4"\.[^\n]*restart at 9\.5; sound: labels from 0 through 10, restart at 9\.5/.test(told14) && (told14.match(/restart at/g) || []).length === 2 &&
      (told14.match(/no record of an earlier review of it in this chat: start it at 0/g) || []).length === 13)
    const D = last()
    same('a clip nothing came back for this time keeps what it had: still open from 10 s, never empty of its record',
      [D.p.clips[2].state, D.p.clips[2].picture.count, D.p.clips[2].picture.carried, D.p.clips[2].picture.gap, resumePlan(D.p.clips[2]).picture.from], ['empty', 0, 10, [10, 59.9], 9.5])
    same('13 remain: clip 2 is finished, clip 4 still restarts at 9.5 s', [names16(hub.resumeClips(chat.id, A.notice.id).files), resumePlan(standing(records(), A.notice.id)[3].latest).picture.from], [[3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16], 9.5])

    // ───── two files with one name: each keeps its own record ─────
    const twins = hub.resumeClips(chat.id, A.notice.id, [15, 16])
    same('both come back, two different files with the same name', [twins.files.map((f) => f.name), new Set(twins.files.map((f) => f.path)).size], [['intro.mp4', 'intro.mp4'], 2])
    same('and the box and the card tell them apart by folder', distinctNames(twins.files), ['intro.mp4 \u00b7 set-a', 'intro.mp4 \u00b7 set-b'])
    same('names that differ are left alone, and a shared folder name goes one level up', [distinctNames([{ name: 'a.mp4', path: 'C:\\x\\a.mp4' }, { name: 'b.mp4', path: 'C:\\x\\b.mp4' }]), distinctNames([{ name: 'a.mp4', path: 'C:\\one\\cut\\a.mp4' }, { name: 'a.mp4', path: 'C:\\two\\cut\\a.mp4' }])],
      [['a.mp4', 'b.mp4'], ['a.mp4 \u00b7 one/cut', 'a.mp4 \u00b7 two/cut']])
    play = (t, paths) => {
      paths.forEach((p, i) => t.metadata({ path: p }, [], { source_ref: `ref-e${i}` }))
      t.view({ source_ref: 'ref-e0', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 150), ...block(0, 10)], { next_cursor: 'cursor-e' })
      rest(t, 'ref-e1')
      return 'stopped'
    }
    await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(2), mode: 'direct', attachments: twins.files.map((f) => approve(f.path)) }))
    // Sent again the other way round: the record follows the file, never its name or its place.
    play = () => 'stopped'
    const swapped = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(2), mode: 'direct', attachments: [approve(takes[15]), approve(takes[14])] }))
    same('attached the other way round, each still gets its own: the whole clip for one, 5 s for the other', swapped.nativeClips?.map((x) => [path.basename(path.dirname(x.path)), x.earlier]), [['set-b', { picture: 59.9, sound: 59.86 }], ['set-a', { picture: 5, sound: 10 }]])

    // ───── a file replaced after it was put back ─────
    const before6 = hub.resumeClips(chat.id, C.notice.id, [2])
    same('clip 4 comes back unchanged from the card that last held it', before6.files.map((f) => f.path), [takes[3]])
    fs.writeFileSync(takes[3], 'a different export under the same name, longer than before')
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-f' })
      rest(t, 'ref-f', 285, 9.5) // a model that goes by the old place anyway
      return 'done'
    }
    const replaced = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: before6.files.map((f) => approve(f.path)) }))
    check('replaced before sending, it gets no earlier record, and the model is told the old review does not apply',
      !replaced.nativeClips?.[0].earlier && replaced.nativeClips?.[0].fresh === 'changed' && /has changed since an earlier review[^\n]*Start it at 0/.test(notes.at(-1)!) && !/restart at/.test(notes.at(-1)!))
    check('the chat says so in plain words', s.items.some((i) => i.kind === 'notice' && /^delta-night\.mp4 has changed since the earlier review in this chat, so that review is not counted for it: it is reviewed from the start\.$/.test(i.text)))
    const F = last()
    same('so a review that skipped its start is open from 0, never clear', [F.p.clips[0].state, F.p.clips[0].picture.carried, F.p.clips[0].picture.gap, F.p.clips[0].picture.covered], ['open', undefined, [0, 9.5], 0])
    same('and the old cards no longer put that file back', [hub.resumeClips(chat.id, C.notice.id, [2]).left, hub.resumeClips(chat.id, A.notice.id, [4]).left], [[{ n: 2, why: 'changed or missing' }], [{ n: 4, why: 'changed or missing' }]])
    // The same while a message waits its turn: the file is looked at again when its review starts.
    const waiting = new NativeTimeline(async () => FACTS)
    const stale = { item: row.id, index: 1, id: '0'.repeat(32) }
    const lateNote = await waiting.prepare([takes[1]], signal, [{ path: takes[1], source: stale, earlier: { picture: 20, sound: 20 } }])
    const late = waiting.progress()!.clips[0]
    check('a file that changed between sending and starting keeps no record, and its checkpoint is linked to the file as it is now',
      late.picture.carried === undefined && late.source?.id === clipIdentity(takes[1]) && /has changed since an earlier review/.test(lateNote) && !/restart at/.test(lateNote))

    // ───── restart times a window claims ─────
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-g' })
      rest(t, 'ref-g', 1770, 50)
      return 'done'
    }
    const claimed = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[2])], resume: { clips: [{ index: 0, picture: 59, sound: 50 }] } } as never))
    check('numbers sent with a message are not read: the engine has no record of clip 3, so there is nothing to carry', !claimed.nativeClips?.[0].earlier && !('start' in claimed.nativeClips![0]) && !/restart at|resume it/.test(notes.at(-1)!))
    const G = last()
    same('27 frames from 59 s on are a clip open from 0, not a clear one', [G.p.clips[0].state, G.p.clips[0].picture.gap, G.p.clips[0].sound.gap, resumePlan(G.p.clips[0]).picture.from], ['open', [0, 59], [0, 50], 0])

    // ───── the words changed, or cleared: nothing hidden rides along ─────
    play = () => 'stopped'
    const reworded = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Continue where we left off. Look at the colour in this one.', mode: 'direct', attachments: [approve(takes[14])] }))
    check('with other words the same record goes as a fact, and the choice stays with the person\u2019s words', JSON.stringify(reworded.nativeClips?.[0].earlier) === '{"picture":5,"sound":10}' && /If the person asks to resume, use those restarts/.test(notes.at(-1)!) && /If they ask for the whole clip again, start at 0/.test(notes.at(-1)!))
    const unapproved = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [{ kind: 'file', name: 'intro.mp4', path: takes[14] }] }))
    check('sent without approving the clip again, nothing is armed: no native video, no timeline, no record', !unapproved.nativeVideoFor && !unapproved.nativeTimeline?.length && !unapproved.nativeClips?.length)
    check('no message row in the chat keeps an approval', !s.items.some((i) => i.kind === 'user' && i.attachments?.some((f) => 'nativeVideoFor' in f || 'nativeTimeline' in f || 'nativeVideoModel' in f)))

    // ───── a record that cannot be told apart, and one of the same file twice ─────
    const forge = (sources: (object | undefined)[], clips?: Partial<ClipProgress>[]): string => {
      const id = `n-forged-${Math.random().toString(36).slice(2)}`
      s.add({ id, kind: 'notice', ts: Date.now(), level: 'warn', text: 'Native video returned incomplete results.', review: { v: 1, ended: 'stopped', clips: sources.map((source, i) => ({ n: i + 1, state: 'open', picture: { count: 72, covered: 2.4, gap: [2.4, 59.9], end: 59.9 }, sound: { count: 0 }, pending: [], source, ...clips?.[i] })) } as ReviewProgress })
      return id
    }
    const id5 = clipIdentity(takes[4])!
    const twice = forge([{ item: row.id, index: 4, id: id5 }, { item: row.id, index: 4, id: id5 }])
    same('two clips of one checkpoint that are the same file are both left to the person', hub.resumeClips(chat.id, twice).left.map((l) => l.why), ['ambiguous', 'ambiguous'])
    play = () => 'stopped'
    const unsure = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[4])] }))
    check('and a record that holds a file twice gives the engine nothing to carry for it', !unsure.nativeClips?.[0].earlier && !unsure.nativeClips?.[0].fresh)
    const doubled = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Review this in full', mode: 'direct', attachments: [approve(takes[5]), approve(takes[5])] }))
    same('one file attached twice to a message is one clip', [doubled.nativeTimeline?.length, doubled.nativeClips?.length], [1, 1])
    const spoof = hub.resumeClips(chat.id, forge([{ item: s.items.find((i) => i.kind !== 'user')!.id, index: 0, id: id5 }, { item: 'u-elsewhere', index: 0, id: id5 }, { item: row.id, index: 4, id: 'f'.repeat(32) }, undefined]))
    same('a source that is a reply, another chat\u2019s row, a wrong fingerprint or missing puts nothing back', [spoof.files.length, spoof.left.map((l) => l.why)], [0, ['not found', 'not found', 'changed or missing', 'not recorded']])

    // ───── an unreadable page with nothing pending ─────
    const u = new NativeTimeline(async () => FACTS)
    await u.prepare(['u.mp4'], signal)
    u.metadata({ path: 'u.mp4' }, [], { source_ref: 'ref-u' })
    u.view({ source_ref: 'ref-u', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 900), ...block(0, 10), ...block(10, 20), ...block(20, 30)], {})
    u.view({ source_ref: 'ref-u', start: 30, end: 59.9, fps: 30, modalities: ['frames', 'audio'] }, [{ type: 'text', text: '{"content":[{"type":"image","data":"prefix\u20262097152 chars truncated\u2026suffix' }], {})
    const uc = u.progress('paused')!.clips[0]
    same('a clip whose second half is an unreadable record is open and can be picked up from where its labels stop, 30 s',
      [uc.state, uc.picture.unconfirmedFrom, uc.picture.gap, resumePlan(uc).needed, resumePlan(uc).picture.why, resumePlan(uc).picture.from, resumePlan(uc).sound.from], ['open', 30, undefined, true, 'unconfirmed', 29.5, 29.5])
    const e = new NativeTimeline(async () => undefined)
    await e.prepare(['e.mp4'], signal)
    e.metadata({ path: 'e.mp4' }, [], { source_ref: 'ref-e' })
    e.view({ source_ref: 'ref-e', start: 0, end: 30, modalities: ['frames', 'audio'] }, [frame, ...block(0, 10)], {})
    same('a clip whose own timing was never read claims no end, and is picked up from the start rather than left with no way on', [e.progress()!.clips[0].state, resumePlan(e.progress()!.clips[0]).needed, resumePlan(e.progress()!.clips[0]).picture.from], ['open', true, 0])
    const p = new NativeTimeline(async () => FACTS)
    await p.prepare(['p.mp4'], signal)
    p.metadata({ path: 'p.mp4' }, [], { source_ref: 'ref-p' })
    p.view({ source_ref: 'ref-p', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 900), ...block(0, 10), ...block(10, 20), ...block(20, 30)], { next_cursor: 'cursor-p' })
    rest(p, 'ref-p', 900, 30)
    same('labels to the end of both streams are clear even with a page cursor left over', [p.progress()!.clips[0].state, p.progress()!.clips[0].pending.length, resumePlan(p.progress()!.clips[0]).needed], ['clear', 1, false])

    // ───── a receipt from 7.0.8: words only ─────
    const oldText = 'Native video returned incomplete results. Counts do not confirm continuous playback.\nClip 1 \u00b7 1797 frames \u00b7 6 audio blocks\nClip 2 \u00b7 72 frames \u00b7 3 audio blocks \u00b7 possible picture gap 2.4\u201359.9s, audio gap 30\u201359.974s, more pages pending for 0\u201330s, latest picture label 2.367s, latest audio label ends at 30s\nClip 3 \u00b7 0 frames \u00b7 0 audio blocks \u00b7 no pictures returned, no sound returned'
    same('its words give two counts and nothing else', [olderReceipt(oldText), olderReceipt('Native video returned media. Counts do not confirm continuous playback.\n1797 frames \u00b7 no audio track'), olderReceipt('The review stopped.'), olderReceipt(undefined)], [{ clips: 3, complete: 1 }, { clips: 1, complete: 1 }, undefined, undefined])
    const so = hub['session'](other, acct) as AgentSession
    const three = [takes[10], takes[11], takes[12]]
    so.add({ id: 'u-old', kind: 'user', ts: Date.now() - 5000, text: 'Review these in full', attachments: three.slice(0, 2).map((f) => ({ kind: 'file' as const, name: path.basename(f), path: f })) })
    so.add({ id: 'u-old-steered', kind: 'user', ts: Date.now() - 4000, text: 'and this one', steered: true, attachments: [{ kind: 'file', name: path.basename(three[2]), path: three[2] }, { kind: 'file', name: 'notes.txt', path: path.join(dir, 'notes.txt') }] })
    so.add({ id: 'a-old', kind: 'assistant', ts: Date.now() - 3000, text: 'Stopped part way.' } as Item)
    so.add({ id: 'n-old', kind: 'notice', ts: Date.now() - 2000, level: 'warn', text: oldText })
    so.add({ id: 'n-plain', kind: 'notice', ts: Date.now() - 1000, level: 'info', text: 'Online video is allowed again in this chat.' })
    const older = hub.olderClips(other.id, 'n-old')
    same('the clips of the message it followed come back, with the one added while that reply ran, unapproved and in order', [older.files.map((f) => f.path), older.files.map((f) => Object.keys(f).sort().join()), older.clips], [three, Array(3).fill('kind,name,path'), []])
    same('a checkpoint has no way to resume it by number, and other notices or other chats give nothing', [hub.resumeClips(other.id, 'n-old'), hub.olderClips(other.id, 'n-plain').files.length, hub.olderClips(chat.id, 'n-old').files.length, hub.olderClips(other.id, A.notice.id).files.length], [{ files: [], clips: [], left: [] }, 0, 0, 0])
    const ow = olderWords(3)
    check('its message asks for each clip from the start and says what the record cannot tell', /each from its start/.test(ow) && /does not say which file was which or where each one stopped/.test(ow) && !/resume|\d/i.test(ow) && [ow, olderWords(1)].every((w) => asksNativeReview(w) && requestsTimeline(w) && !localVideoOnly(w)))
    play = () => 'stopped'
    const fromOld = await turn(() => hub.send({ chatId: other.id, to: acct.id, text: ow, mode: 'direct', attachments: older.files.map((f) => approve(f.path)) }), so)
    check('sent, those clips carry nothing from it: no labels, no restart, and none from the other chat\u2019s checkpoints', fromOld.nativeClips?.length === 3 && fromOld.nativeClips.every((x) => !x.earlier && !x.fresh) && !/restart at|record of this same file/.test(notes.at(-1)!))
    fs.rmSync(three[1])
    same('one that has gone since is named, not put back', [hub.olderClips(other.id, 'n-old').files.length, hub.olderClips(other.id, 'n-old').left], [2, [{ n: 2, why: 'changed or missing' }]])
    fs.writeFileSync(three[1], 'stand-in clip 12')

    // ───── another chat ─────
    same('a checkpoint puts nothing back in another chat', hub.resumeClips(other.id, A.notice.id), { files: [], clips: [], left: [] })
    const elsewhereChat = await turn(() => hub.send({ chatId: other.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[14])] }), so)
    check('the same file approved in another chat starts with no record: nothing crosses chats', !elsewhereChat.nativeClips?.[0].earlier && !elsewhereChat.nativeClips?.[0].fresh)

    // ───── another account in the same chat ─────
    const acct2 = hub.accounts.add({ name: 'Astra two', provider: 'chatgpt', create: true })
    // The scripted team signs a new account in only through its sign-in screen: here it is given the first one's standing.
    hub.accounts.statuses.set(acct2.id, { ...hub.accounts.statuses.get(acct.id)!, accountId: acct2.id })
    hub.updateAccount(acct2.id, { model: 'gpt-6.3-astra' })
    const s2 = hub['session'](chat, acct2) as AgentSession
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-h' })
      t.view({ source_ref: 'ref-h', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 300), ...block(0, 10)], {})
      return 'stopped'
    }
    const cross = await turn(() => hub.send({ chatId: chat.id, to: acct2.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[14], acct2.id)] }), s2)
    check('on another account nothing partial is carried: it reviewed none of it, and the model is told to start at 0',
      !cross.nativeClips?.[0].earlier && cross.nativeClips?.[0].fresh === 'elsewhere' && /with another account: nothing of it reached you\. Start it at 0/.test(notes.at(-1)!))
    const wrongAccount = await turn(() => hub.send({ chatId: chat.id, to: acct2.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[13])] }), s2)
    check('an approval given for one account is not used on another, and the chat says so', !wrongAccount.nativeVideoFor && !wrongAccount.nativeClips?.length && s2.items.some((i) => i.kind === 'notice' && /approval was given for another account/.test(i.text)))
    check('a part review on another account does not take a clip over on the first account\u2019s card', standing(records(), A.notice.id)[14].later !== last(s2).notice.id)
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-i' })
      rest(t, 'ref-i')
      return 'done'
    }
    await turn(() => hub.send({ chatId: chat.id, to: acct2.id, text: 'Review this one in full', mode: 'direct', attachments: [approve(takes[12], acct2.id)] }), s2)
    const crossDone = standing(records(), A.notice.id)[12]
    check('a whole review of a file on another account does: the first card stops offering it', crossDone.later === last(s2).notice.id && !crossDone.needed && !names16(hub.resumeClips(chat.id, A.notice.id).files).includes(13))

    // ───── another model, offline, and Stop before anything came back ─────
    hub.updateAccount(acct.id, { model: 'gpt-6-astra' })
    const noVideo = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[6])] }))
    check('on a model without video the approval does not hold: nothing is armed, and the chat says the clips stayed local', !noVideo.nativeVideoFor && !noVideo.nativeClips?.length && s.items.some((i) => i.kind === 'notice' && /Native video review was not used for this message/.test(i.text) && /nothing was uploaded/.test(i.text)))
    hub.updateAccount(acct.id, { model: 'gpt-6.3-astra' })
    await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Please work offline in this chat.', mode: 'direct' }))
    const offline = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[6])] }))
    check('with the chat offline an approved resume is not used and nothing leaves the computer', !!hub.chats.get(chat.id)?.videoOffline && !offline.nativeVideoFor && !offline.nativeTimeline?.length && !offline.nativeClips?.length)
    same('the checkpoint still puts the files back while offline: that is local', [names16(hub.resumeClips(chat.id, A.notice.id, [7]).files), hub.resumeClips(chat.id, A.notice.id, [7]).left], [[7], []])
    await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'You can go online again', mode: 'direct' }))
    play = () => 'stopped'
    const again = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[14])] }))
    same('online again, a fresh approval works and the record is still found; a reply stopped before anything came back keeps it', [again.nativeClips?.[0].earlier, last().p.clips[0].state, coveredThrough(last().p.clips[0], 'picture'), resumePlan(last().p.clips[0]).picture.from], [{ picture: 5, sound: 10 }, 'empty', 5, 4.5])

    // ───── Work: an open review is carried on from its own checkpoint, never by a bare "continue" ─────
    const two = hub.createChat({ cwd: dir, title: 'Two references' })
    await hub.setChatLead(two.id, acct.id)
    const st = hub['session'](two, acct) as AgentSession
    play = (t, paths) => {
      paths.forEach((x, i) => t.metadata({ path: x }, [], { source_ref: `ref-w${i}` }))
      t.view({ source_ref: 'ref-w0', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 300), ...block(0, 10)], { next_cursor: 'cursor-w' })
      return 'paused' // the reply itself ends normally: nothing in it says "stopped"
    }
    await turn(() => hub.send({ chatId: two.id, to: acct.id, text: 'Review both references in full, picture and sound', mode: 'direct', attachments: [approve(takes[0]), approve(takes[1])] }), st)
    const twoCard = last(st).notice
    const input = (): WorkInput => hub['workInput'](two, st, null)
    const ws = workState(input())
    same('a review that ended with clips open is the chat\u2019s open work, even though its reply finished', [openReview(hub['reviewRecords'](two.id))?.open, ws.show, ws.tone, ws.headline, ws.gaps.map((g) => g.kind)], [2, true, 'attention', 'A native review has 2 clips still open', ['review-open']])
    same('its first move is the review\u2019s own Resume, pointed at that checkpoint, with no words to send', [ws.next[0]?.id, ws.next[0]?.label, ws.next[0]?.prompt, ws.next[0]?.target], ['resume-review', 'Resume the 2 open clips', '', { kind: 'item', accountId: acct.id, itemId: twoCard.id }])
    const cont = await turn(() => hub.send({ chatId: two.id, to: acct.id, text: 'continue' }), st)
    check('a typed "continue" arms nothing, and the model is told why and where the person can resume, not to ask for paths or times',
      !cont.nativeVideoFor && !cont.nativeClips?.length && /<work-record>/.test(cont.text) && /A native review has 2 clips still open/.test(cont.text) && /reach you only for clips the person attaches and approves with a message/.test(cont.text) && /Resume action on that review\u2019s checkpoint/.test(cont.text))
    check('that record names no file and no path', !leaks(workBrief(workState(input()))))
    const talk = await turn(() => hub.send({ chatId: two.id, to: acct.id, text: 'Go on with the second reference then', mode: 'direct' }), st)
    check('a message about the review with no clip approved tells the model the same in a short note: no native video in this reply, Resume is on the checkpoint',
      !talk.nativeVideoFor && /<native-review-open>/.test(talk.text) && /still has 2 clips open/.test(talk.text) && /Do not ask for file paths, lists or timestamps/.test(talk.text) && !leaks(talk.text.slice(0, talk.text.indexOf('</native-review-open>'))))
    const aside = await turn(() => hub.send({ chatId: two.id, to: acct.id, text: 'Thanks. What time is it in Lisbon?', mode: 'direct' }), st)
    check('a message about something else carries no such note', !/<native-review-open>/.test(aside.text))
    play = (t, paths) => {
      paths.forEach((x, i) => t.metadata({ path: x }, [], { source_ref: `ref-x${i}` }))
      rest(t, 'ref-x0', 285, 9.5)
      rest(t, 'ref-x1')
      return 'done'
    }
    const both = hub.resumeClips(two.id, twoCard.id)
    const resumedTwo = await turn(() => hub.send({ chatId: two.id, to: acct.id, text: resumeWords(2), mode: 'direct', attachments: both.files.map((f) => approve(f.path)) }), st)
    check('a message that does carry approved clips gets no such note: it has native video', !!resumedTwo.nativeVideoFor && !/<native-review-open>/.test(resumedTwo.text))
    const done = await turn(() => hub.send({ chatId: two.id, to: acct.id, text: 'Anything left of the review?', mode: 'direct' }), st)
    check('once the review is finished the note is gone', !/<native-review-open>/.test(done.text))
    same('picked up and finished, nothing of the review is open, and Work says no more about it', [last(st).p.clips.map((x) => x.state), openReview(hub['reviewRecords'](two.id)), workState(input()).gaps.some((g) => g.kind === 'review-open')], [['clear', 'clear'], undefined, false])
    same('a review older than the job at hand is not that job\u2019s open work', workState({ ...input(), review: { accountId: acct.id, itemId: twoCard.id, ts: 1, open: 3 } }).gaps.some((g) => g.kind === 'review-open'), false)

    // ───── a message that waits its turn behind a review of the same file ─────
    const queue = hub.createChat({ cwd: dir, title: 'One reference, twice' })
    await hub.setChatLead(queue.id, acct.id)
    const sq = hub['session'](queue, acct) as AgentSession
    let release: () => void = () => {}
    hold = new Promise<void>((r) => { release = r })
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-q1' })
      t.view({ source_ref: 'ref-q1', start: 0, end: 30, fps: 30, modalities: ['frames', 'audio'] }, [...labelled(0, 300), ...block(0, 10)], { next_cursor: 'cursor-q' })
      return 'stopped'
    }
    const before = got.length
    hub.send({ chatId: queue.id, to: acct.id, text: 'Review this reference in full, picture and sound', mode: 'direct', attachments: [approve(takes[9])] })
    await until('the first review is under way', () => got.length === before + 1)
    // Sent while that review runs: nothing is on record for the file yet.
    hub.send({ chatId: queue.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[9])] })
    check('a second message for the same file waits its turn', sq.items.some((i) => i.kind === 'user' && i.queued) && got.length === before + 1)
    play = () => 'stopped'
    hold = null
    release()
    await until('the waiting message starts', () => got.length === before + 2)
    await idle(sq)
    same('when it starts, it counts the review that finished while it waited: labels through 10 s, read then and not when it was sent', got[before + 1].nativeClips?.map((x) => x.earlier), [{ picture: 10, sound: 10 }])

    // ───── a restart ─────
    const beforeRestart = names16(hub.resumeClips(chat.id, A.notice.id).files)
    await hub.dispose()
    hub = new Hub({ dataDir: fresh.dataDir, version: 'test', demo: true, mica: false, isFocused: () => false, notify: () => {}, emit: () => {} } as never)
    await hub.start()
    hub.buildRuntime = (x: AgentSession) => new Model(x)
    hub.openChat(chat.id)
    s = hub['session'](hub.chats.get(chat.id)!, hub.accounts.get(acct.id)!) as AgentSession
    same('after a restart the first card still knows what remains, in the same order', names16(hub.resumeClips(chat.id, A.notice.id).files), beforeRestart)
    check('and no approval came through the restart', !s.items.some((i) => i.kind === 'user' && i.attachments?.some((f) => 'nativeVideoFor' in f || 'nativeTimeline' in f)))
    play = (t, paths) => {
      t.metadata({ path: paths[0] }, [], { source_ref: 'ref-j' })
      rest(t, 'ref-j', 135, 9.5)
      return 'done'
    }
    const restarted = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: resumeWords(1), mode: 'direct', attachments: [approve(takes[14])] }))
    same('approved again after the restart, the record is read from the saved chat and the clip finishes clear', [restarted.nativeClips?.[0].earlier, last().p.clips[0].state, last().p.clips[0].picture.carried], [{ picture: 5, sound: 10 }, 'clear', 5])

    // ───── through the provider's own adapter ─────
    const events: RuntimeEvent[] = []
    const Base = CodexRuntime as unknown as new (o: unknown) => CodexRuntime
    const call = (id: string, tool: string, args: Record<string, unknown>, content: object[]): object =>
      ({ type: 'item.completed', item: { id, type: 'mcp_tool_call', server: 'codex_apps', tool, status: 'completed', arguments: args, result: { content } } })
    class Scripted extends Base {
      makeThread() {
        return { runStreamed: async () => ({ events: (async function* () {
          yield call('m', 'video_understanding.get_metadata', { path: takes[7] }, [{ type: 'text', text: JSON.stringify({ source_ref: 'ref-k' }) }])
          // The observed call may omit its input cursor while the labelled pictures keep advancing.
          for (let at=72;at<900;at+=12) yield call('v1-'+at,'video_understanding.video_view',
            {source_ref:'ref-k',start:2.4,end:30,fps:30,modalities:['frames']}, labelled(at,12))
          yield call('v2', 'video_understanding.video_view', { source_ref: 'ref-k', start: 30, end: 59.9, fps: 30, modalities: ['frames'] }, labelled(900, 897))
          yield call('v3', 'video_understanding.video_view', { source_ref: 'ref-k', start: 29.5, end: 59.86, modalities: ['audio'] }, [...block(29.5, 39.5), ...block(39.5, 49.5), ...block(49.5, 59.86)])
          yield { type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1, cached_input_tokens: 0 } }
        })() }) }
      }
    }
    const timing = CodexRuntime.clipTiming
    CodexRuntime.clipTiming = async () => FACTS
    try {
      const rt = new Scripted({ account: { id: 'acct-astra', name: 'Astra', provider: 'chatgpt', model: 'gpt-6.3-astra' }, model: 'gpt-6.3-astra', permission: 'ask', host: { emit: (ev: RuntimeEvent) => events.push(ev) }, configDir: null, cwd: '.', executable: 'nonexistent-demo-only' })
      await (rt as unknown as { run(i: TurnInput): Promise<void> }).run({ text: resumeWords(1), origin: { kind: 'human' }, nativeVideoFor: 'acct-astra', nativeTimeline: [takes[7]], nativeClips: [{ path: takes[7], earlier: { picture: 2.4, sound: 30 } }] } as TurnInput)
    } finally {
      CodexRuntime.clipTiming = timing
    }
    const viaAdapter = (events.find((ev) => ev.type === 'notice' && (ev as { review?: unknown }).review) as { review: ReviewProgress } | undefined)?.review.clips[0]
    check('69 advancing native replies with identical outer arguments never trip the duplicate limit',
      viaAdapter?.picture.count === 1725 && !events.some(e=>e.type==='notice' && e.text.includes('review paused')))
    same('the adapter counts the earlier labels with what came back: clear from 2.4 s and 29.5 s on', [viaAdapter?.state, viaAdapter?.picture.carried, viaAdapter?.picture.gap, viaAdapter?.sound.carried, viaAdapter?.sound.gap], ['clear', 2.4, undefined, 30, undefined])

    // ───── the card's list while a reply streams, and many checkpoints ─────
    const key = `${chat.id}:${acct.id}`
    const list = s.items
    const seen = chatReviewRecords({ [key]: list }, chat.id)
    const streaming = [...list, { id: 'a-stream', kind: 'assistant', ts: Date.now(), text: 'still writing' } as Item]
    check('the window reads the same checkpoints, and hands back the same list while a reply only adds words', seen.length === cards().length && chatReviewRecords({ [key]: streaming }, chat.id) === seen && chatReviewRecords({ [key]: [...streaming.slice(0, -1), { ...streaming.at(-1)!, text: 'more words' } as Item] }, chat.id) === seen)
    const withNew = [...streaming, { id: 'n-new', kind: 'notice', ts: Date.now(), level: 'info', text: 'x', review: B.notice.review } as Item]
    same('a new checkpoint is added to it, and a transcript cut short is read again', [chatReviewRecords({ [key]: withNew }, chat.id).length, chatReviewRecords({ [key]: list.slice(0, 5) }, chat.id).length], [seen.length + 1, cards().filter((n) => list.indexOf(n) < 5).length])
    play = () => 'stopped'
    const freshPass = await turn(() => hub.send({ chatId: chat.id, to: acct.id, text: 'Look at the colour in this one, the whole clip again', mode: 'direct', attachments: [approve(takes[14])] }))
    same('an explicit fresh pass has no earlier labels, even after a complete review and the second lookup at dispatch',
      [freshPass.nativeClips?.[0].earlier, freshPass.nativeClips?.[0].fresh, last().p.clips[0].picture.carried, last().p.clips[0].sound.carried,
        resumePlan(last().p.clips[0]).picture.from, notes.at(-1)?.includes('This is a new review. Start it at 0.')], [undefined, 'again', undefined, undefined, 0, true])
    const many: ReviewRecord[] = Array.from({ length: 200 }, (_, i) => ({ id: `r${i}`, ts: i, by: 'a', progress: { v: 1, ended: 'done', clips: Array.from({ length: 16 }, (_, j) => ({ n: j + 1, state: i === 199 ? 'clear' : 'open', picture: i === 199 ? { count: 1800, covered: 60, end: 60 } : { count: 30, covered: 1, gap: [1, 60], end: 60 }, sound: i === 199 ? { count: 6, covered: 60, end: 60 } : { count: 0 }, pending: [], source: { item: 'u', index: j, id: j.toString(16).padStart(32, '0') } })) } as ReviewProgress }))
    const t0 = performance.now()
    const stood = standing(many, 'r0')
    const took = performance.now() - t0
    check('where 16 clips stand across 200 checkpoints is worked out at once', stood.every((x) => x.later === 'r199' && !x.needed) && took < 100, `${took.toFixed(1)} ms`)
  } finally {
    await hub.dispose()
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(fresh.dataDir, { recursive: true, force: true })
  }
}
