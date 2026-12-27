// Pointing and talking at the result (src/renderer/src/components/result/talk.ts): twenty spoken changes on demo pages,
// with a scripted voice in the place of the microphone and the speech model. Time is played, not waited for: the words
// come back as late as on a slow computer, long after the next point was made.
import fs from 'node:fs'
import path from 'node:path'
import type { PointedAt, Shown } from '../../src/shared/preview'
import { marksNote, cleanMarks } from '../../src/main/preview/marks'
import { Tape } from '../../src/renderer/src/components/chat/composer/voice-audio'
import { VOICE_ERRORS } from '../../src/renderer/src/components/chat/composer/voice'
import { FakeVoice, type FakeVoiceSetup, type Stretch } from '../../src/renderer/src/components/result/fake-ears'
import { empty, renumber, said, tailOf, toMarks, type Pin } from '../../src/renderer/src/components/result/logic'
import { IDLE_LINE, Talk, newWords, notTyped, seenOf, type Clock } from '../../src/renderer/src/components/result/talk'
import type { Ctx } from './ctx'

/** Time that is played: each thing that is due happens in its order, and what it sets going has settled before the next. */
class Played implements Clock {
  t = 0
  private due: { at: number; n: number; fn: () => void }[] = []
  private n = 0
  now = (): number => this.t
  later = (fn: () => void, ms: number): void => { this.due.push({ at: this.t + ms, n: ++this.n, fn }) }
  async run(ms: number): Promise<void> {
    const end = this.t + ms
    for (;;) {
      const next = this.due.filter((d) => d.at <= end).sort((a, b) => a.at - b.at || a.n - b.n)[0]
      if (!next) break
      this.due.splice(this.due.indexOf(next), 1)
      this.t = Math.max(this.t, next.at)
      next.fn()
      await new Promise<void>((r) => setImmediate(r))
    }
    this.t = end
    await new Promise<void>((r) => setImmediate(r))
  }
}

interface Thing { id: string; name: string; text: string; tag: string }
interface Page { id: string; title: string; things: Thing[] }
const thing = (id: string, name: string, tag: string, text = ''): Thing => ({ id, name, tag, text })

// A web page, a report that is mostly words and pictures, and a table: what people point at.
const PAGES: Page[] = [
  { id: 'shop', title: 'Pricing page', things: [
    thing('title', 'heading', 'h1', 'Simple prices for every team in the world'), thing('lead', 'text', 'p', 'Start free. Pay when you grow.'), thing('buy', 'button', 'button', 'Start free trial'),
    thing('hero', 'picture', 'img'), thing('team', 'card', 'article', 'Team $29'), thing('faq', 'link', 'a', 'Questions'), thing('foot', 'footer', 'footer', 'Northwind 2026'),
  ] },
  { id: 'report', title: 'Quarter in review', things: [
    thing('head', 'heading', 'h1', 'Quarter in review'), thing('sum', 'text', 'p', 'Revenue grew in every region but one.'), thing('chart', 'drawing', 'svg'), thing('photo', 'picture', 'img'),
    thing('quote', 'quote', 'blockquote', 'We shipped more than we planned.'), thing('list', 'list', 'ul', 'Hiring Tools Travel'), thing('sign', 'text', 'p', 'Amira, head of sales'),
  ] },
  { id: 'table', title: 'Stock list', things: [
    thing('cols', 'cell', 'th', 'Item'), thing('price', 'cell', 'td', '14.50'), thing('low', 'cell', 'td', '3 left'), thing('total', 'cell', 'td', '1,204'), thing('add', 'button', 'button', 'Add a row'), thing('grid', 'table', 'table', 'Item Price Left'),
  ] },
]

const pointed = (t: Thing, i = 0): PointedAt => ({ box: { x: 40, y: 60 + i * 90, w: 320, h: 44 }, tag: t.tag, name: t.name, text: t.text, selector: `#${t.id}`, trail: 'main', styles: { 'font-size': '16px' }, html: `<${t.tag} id="${t.id}">` })

/** The result view as a person uses it, without its window: the same steps PageStage takes for a click, a key and a send. */
class Desk {
  pins: Pin[] = []
  open: string[] = []
  sent: string[] = []
  told: string[] = []
  /** The person is in another chat. */
  left = false
  voice: FakeVoice
  talk: Talk<Stretch>
  private n = 0

  constructor(readonly clock: Played, readonly page: Page, how: FakeVoiceSetup & { commands?: boolean } = {}) {
    this.voice = new FakeVoice(clock, how)
    this.talk = new Talk<Stretch>({
      ears: this.voice, clock,
      pins: (change) => { this.pins = change(this.pins) },
      held: () => (this.left ? [] : this.open),
      commands: () => how.commands !== false,
      send: () => void this.send(),
      say: (w) => this.told.push(w),
    })
  }

  close(): void {
    const gone = this.pins.filter((p) => this.open.includes(p.id) && p.state === 'draft' && empty(p) && !this.talk.awaits(p.id))
    this.open = []
    this.pins = renumber(this.pins.filter((p) => !gone.includes(p)))
  }

  click(id: string, more = false): void {
    const at = this.talk.moment()
    const i = this.page.things.findIndex((t) => t.id === id)
    const same = this.pins.find((p) => p.state === 'draft' && p.at?.selector === `#${id}`)
    const lead = more ? this.pins.find((p) => p.id === this.open[0]) : undefined
    const pin: Pin = same || { id: `${this.page.id}-${++this.n}`, n: 0, shownId: this.page.id, at: pointed(this.page.things[i], i), text: lead?.text || '', tried: {}, box: pointed(this.page.things[i], i).box, state: 'draft' }
    const open = more ? [...new Set([...this.open, pin.id])] : [pin.id]
    if (!more) this.close()
    if (!same) this.pins = renumber([...this.pins, pin])
    this.open = open
    this.talk.point(open, at)
  }

  /** What stands in the open box is changed by hand. */
  type(change: (was: string) => string): void {
    const text = change(said(this.pins.find((p) => p.id === this.open[0])!))
    this.pins = this.pins.map((p) => (this.open.includes(p.id) ? { ...p, text, hearing: undefined } : p))
    this.talk.typed(this.open)
  }

  of(id: string): string {
    const p = this.pins.find((x) => x.at?.selector === `#${id}`)
    return p ? said(p) : '(no point)'
  }
  words(): Record<string, string> {
    return Object.fromEntries(this.pins.map((p) => [p.at!.selector.slice(1), said(p)]))
  }

  async send(): Promise<void> {
    await this.talk.finish()
    this.close()
    const going = this.pins.filter((p) => p.state === 'draft' && !empty(p))
    if (!going.length) return
    this.sent.push(this.note(going))
    this.pins = this.pins.map((p) => (going.includes(p) ? { ...p, state: 'sent' as const } : p))
  }
  note(pins = this.pins): string {
    const shown = { id: this.page.id, title: this.page.title, path: `site/${this.page.id}.html` } as Shown
    return marksNote(cleanMarks(toMarks(shown, { w: 800, h: 700 }, pins), path.join(process.cwd(), 'none'))!, undefined)
  }
}

/** A slow computer: every reading takes one to three seconds, and not always the same. */
const slow = (secs: number, n: number): number => 900 + 110 * secs + (n % 3) * 550

const CHANGES: [string, string, string][] = [
  ['shop', 'title', 'Make this bigger and shorter.'],
  ['shop', 'buy', 'This one in our green.'],
  ['shop', 'hero', 'Something calmer here.'],
  ['shop', 'team', 'Put this first and give it a soft shadow.'],
  ['shop', 'lead', 'Say it in one sentence, please.'],
  ['shop', 'faq', 'Move it to the bottom.'],
  ['shop', 'foot', 'Take the year out.'],
  ['report', 'head', 'Name the quarter.'],
  ['report', 'sum', 'Say which region it was.'],
  ['report', 'chart', 'Bars instead of a line, and start at zero.'],
  ['report', 'photo', 'A picture of the whole team, not of an office.'],
  ['report', 'quote', 'Smaller.'],
  ['report', 'list', 'Two columns.'],
  ['report', 'sign', 'Add her phone number here.'],
  ['table', 'cols', 'Keep this row in sight.'],
  ['table', 'price', 'Euros, with two decimals.'],
  ['table', 'low', 'Red when it is under five.'],
  ['table', 'total', 'Bold, and to the right.'],
  ['table', 'add', 'Put it above the table.'],
  ['table', 'grid', 'Lighter lines between the rows.'],
]

export default async function point10({ check, same }: Ctx): Promise<void> {
  const play = new Played()
  const desk = (page = 0, how: FakeVoiceSetup & { commands?: boolean } = {}): Desk => new Desk(play, PAGES[page], how)

  // ───────────── twenty spoken changes, on a page, a report and a table ─────────────
  {
    let right = 0
    let late = 0
    const wrong: string[] = []
    for (const [i, page] of PAGES.entries()) {
      const d = desk(i, { delay: slow })
      void d.talk.start()
      await play.run(400)
      const mine = CHANGES.filter(([p]) => p === page.id)
      for (const [k, [, id, words]] of mine.entries()) {
        d.click(id)
        await play.run(150 + (k % 3) * 120)
        const secs = d.voice.say(words)
        // The hand is at the next thing a moment after the last word, long before the words are there.
        await play.run(secs * 1000 + 180 + (k % 4) * 170)
        if (d.pins.find((p) => p.at?.selector === `#${id}`)?.text !== words) late++
      }
      void d.send()
      await play.run(15_000)
      for (const [, id, words] of mine) {
        const got = d.pins.find((p) => p.at?.selector === `#${id}`)?.text
        if (got === words) right++
        else wrong.push(`${page.id}/${id}: ${JSON.stringify(got)}`)
      }
      // What the agent gets: every wish stands under its own spot.
      const note = d.sent[0] || ''
      const spots = note.split(/\n\n(?=\d+\. )/).slice(1)
      const placed = mine.filter(([, id, words]) => spots.some((s) => s.includes(`Selector: #${id}\n`) && s.includes(`Wants: ${words}\n`))).length
      same(`point10: ${page.title}: one message with every wish under its own spot`, [d.sent.length, spots.length, placed], [1, mine.length, mine.length])
      check(`point10: ${page.title}: the microphone is off once it is sent`, !d.voice.live && d.talk.state.mic === 'off')
    }
    same('point10: twenty spoken changes, each at its own thing', [right, wrong], [20, []])
    check('point10: most of the words came after the next point was made', late >= 15, `${late} of 20`)
  }

  // ───────────── the same as typed ─────────────
  {
    const a = desk()
    void a.talk.start()
    await play.run(300)
    a.click('title')
    a.voice.say('Make this bigger.')
    await play.run(2_000)
    a.click('buy')
    a.voice.say('Our green.')
    await play.run(1_500)
    void a.talk.finish()
    await play.run(6_000)
    const b = desk()
    b.click('title'); b.type(() => 'Make this bigger.'); b.click('buy'); b.type(() => 'Our green.')
    same('point10: a spoken change reaches the agent exactly as a typed one', a.note(), b.note())
  }

  // ───────────── the words while they are spoken ─────────────
  {
    const d = desk()
    void d.talk.start()
    await play.run(300)
    d.click('title')
    const secs = d.voice.say('Make this a good deal bigger and a little bit shorter than it is now.')
    await play.run(secs * 600)
    const half = d.of('title')
    check('point10: the words stand at the point while they are still being said', half.startsWith('Make this a good') && !half.includes('now'), half)
    same('point10: until they are final they are not part of what stands there', d.pins[0].text, '')
    await play.run(6_000)
    same('point10: then the final words take their place, once', [d.pins[0].text, d.pins[0].hearing, d.pins[0].due], ['Make this a good deal bigger and a little bit shorter than it is now.', undefined, undefined])
    d.voice.say('And in blue.')
    await play.run(5_000)
    same('point10: after a pause it still belongs to the same point', d.of('title'), 'Make this a good deal bigger and a little bit shorter than it is now. And in blue.')
    check('point10: a pause does not send and does not switch it off', !d.sent.length && d.voice.live)
    check('point10: somebody who does not see it hears what was written where', d.told.includes('Change 1: And in blue.'), d.told.join(' | '))
    void d.talk.stop()
    check('point10: one press and the microphone is off, at once', !d.voice.live && d.talk.state.mic === 'off')
    await play.run(5_000)
  }

  {
    // From a second of sound a speech model may make up a whole sentence: nobody says ten words in it.
    const d = desk(0, { misheard: (_s, n) => (n === 1 ? 'Make sure you are not going to get the right answer.' : undefined) })
    void d.talk.start()
    await play.run(300)
    d.click('title')
    const secs = d.voice.say('Make this heading bigger and shorter.')
    const stood: string[] = []
    for (let i = 0; i < 40; i++) { await play.run((secs * 1000 + 4_000) / 40); stood.push(d.of('title')) }
    same('point10: words the model made up from too little sound are never shown', [stood.filter((x) => /answer/.test(x)), d.of('title')], [[], 'Make this heading bigger and shorter.'])
    void d.talk.stop()
    await play.run(3_000)
  }

  // ───────────── a correction by hand ─────────────
  {
    const d = desk(0, { delay: () => 2_400 })
    void d.talk.start()
    await play.run(300)
    d.click('buy')
    d.voice.say('This one in our grain.')
    await play.run(4_200)
    const saw = d.of('buy')
    d.type(() => 'This one in our green.')
    await play.run(9_000)
    same('point10: who does not wait and types the rest has it once, as typed', d.of('buy'), 'This one in our green.')
    same('point10: there were only the first words of it', saw, 'This one in')
    d.voice.say('And rounder.')
    await play.run(9_000)
    same('point10: what is said after a correction comes after it', d.of('buy'), 'This one in our green. And rounder.')
    void d.talk.stop()

    // The first half is on the screen and is corrected while the person goes on speaking.
    const e = desk(0, { delay: () => 500 })
    void e.talk.start()
    await play.run(300)
    e.click('title')
    const secs = e.voice.say('Make this read and much larger than everything else on this page')
    await play.run(2_700)
    const shown = e.of('title')
    e.type((was) => was.replace('read', 'red'))
    await play.run(secs * 1000 + 8_000)
    const got = e.of('title')
    check('point10: typed over in the middle of a sentence: the rest still arrives, and nothing twice', /^Make this red\b/.test(got) && got.endsWith('everything else on this page') && !got.includes('read') && (got.match(/much/g) || []).length === 1, `${shown} → ${got}`)
    // Letters go in one by one while late words arrive: they wait until the hand rests.
    e.click('buy')
    e.voice.say('Round corners.')
    for (const c of 'Blue. ') { e.type((was) => was + c); await play.run(260) }
    same('point10: nothing moves under the hand while it types', e.of('buy'), 'Blue. ')
    await play.run(6_000)
    same('point10: typed and spoken words stand together', e.of('buy'), 'Blue. Round corners.')
    void e.talk.stop()
    await play.run(5_000)
  }

  // ───────────── words before the first point, and points without words ─────────────
  {
    const d = desk(0, { delay: slow })
    void d.talk.start()
    await play.run(200)
    d.voice.say('All of this is too loud.')
    await play.run(7_000)
    same('point10: words before the first point wait for it, and can be read', d.talk.state.first, 'All of this is too loud.')
    d.voice.say('Make it')
    await play.run(700)
    d.click('hero')
    d.voice.say('calmer.')
    await play.run(9_000)
    same('point10: and then they belong to it', [d.of('hero'), d.talk.state.first], ['All of this is too loud. Make it calmer.', ''])

    d.click('title')
    await play.run(300)
    d.click('buy')
    await play.run(200)
    d.voice.say('In our green.')
    await play.run(9_000)
    same('point10: two quick points: the words are at the second, and the first leaves by itself', d.words(), { hero: 'All of this is too loud. Make it calmer.', buy: 'In our green.' })
    same('point10: the numbers close up', d.pins.map((p) => p.n), [1, 2])

    // "This one" is said as the hand goes there, a moment before it is down.
    d.voice.say('This one')
    await play.run(420)
    d.click('faq')
    await play.run(300)
    d.voice.say('goes to the bottom.')
    await play.run(9_000)
    same('point10: a sentence begun as the hand goes down belongs to the new point', [d.of('buy'), d.of('faq')], ['In our green.', 'This one goes to the bottom.'])

    d.click('team')
    await play.run(300)
    d.click('foot', true)
    await play.run(300)
    d.voice.say('Both the same height.')
    await play.run(9_000)
    same('point10: two things picked with Shift both get the words', [d.of('team'), d.of('foot')], ['Both the same height.', 'Both the same height.'])
    void d.talk.stop()
    await play.run(5_000)
    // Words, and then the microphone is off before anything was pointed at.
    const e = desk()
    void e.talk.start()
    await play.run(200)
    e.voice.say('Warmer colours.')
    await play.run(1_300)
    void e.talk.stop()
    await play.run(3_000)
    e.click('hero')
    same('point10: they wait also when it stopped listening', e.of('hero'), 'Warmer colours.')
  }

  // ───────────── the page is read again, or another one is there ─────────────
  {
    const d = desk(0, { delay: slow })
    void d.talk.start()
    await play.run(200)
    d.click('title')
    const secs = d.voice.say('Half as long and twice as large.')
    await play.run(secs * 500)
    // A reload: for a moment nothing is where it was.
    d.pins = d.pins.map((p) => ({ ...p, box: null }))
    await play.run(secs * 500 + 200)
    d.pins = d.pins.map((p) => ({ ...p, box: p.at!.box }))
    d.click('buy')
    d.voice.say('Darker.')
    await play.run(700)
    // It went to another page, where none of it is.
    d.pins = d.pins.map((p) => ({ ...p, box: null }))
    await play.run(9_000)
    same('point10: a reload and another page in the middle: every word is at its point', d.words(), { title: 'Half as long and twice as large.', buy: 'Darker.' })
    check('point10: and it still listens', d.voice.live)
    void d.talk.stop()
    await play.run(3_000)
  }

  // ───────────── a very long sentence ─────────────
  {
    const d = desk(1, { delay: slow })
    const long = Array.from({ length: 28 }, (_, i) => `then part ${i + 1} should follow quietly`).join(' ') + ' and that is all.'
    void d.talk.start()
    await play.run(200)
    d.click('sum')
    const secs = d.voice.say(long)
    await play.run(secs * 1000 + 200)
    d.click('photo')
    d.voice.say('Brighter.')
    await play.run(20_000)
    check('point10: the sentence is longer than the speech model hears at once', secs > 40, `${Math.round(secs)} s`)
    same('point10: a very long sentence keeps every word, in order', d.of('sum'), long)
    same('point10: and the next point has only its own', d.of('photo'), 'Brighter.')
    void d.talk.stop()
    await play.run(5_000)
  }

  // ───────────── taken back, left, taken over ─────────────
  {
    const d = desk(0, { delay: slow })
    void d.talk.start()
    await play.run(200)
    d.click('title')
    d.voice.say('Shorter.')
    await play.run(1_100)
    d.click('buy')
    const secs = d.voice.say('In our green. Send it.')
    await play.run(secs * 1000 + 100)
    void d.talk.stop()
    check('point10: Escape: the microphone is off at once', !d.voice.live)
    await play.run(9_000)
    same('point10: Escape: what was said is kept, and nothing is sent, whatever the last words were', [d.words(), d.sent.length], [{ title: 'Shorter.', buy: 'In our green.' }, 0])

    // A point taken away takes its words with it, also those that are still on their way.
    const e = desk(0, { delay: slow })
    void e.talk.start()
    await play.run(200)
    e.click('title')
    e.voice.say('No, not this one.')
    await play.run(1_800)
    const gone = e.open
    e.pins = renumber(e.pins.filter((p) => !gone.includes(p.id)))
    e.open = []
    e.talk.drop(gone)
    await play.run(400)
    e.click('buy')
    e.voice.say('This one.')
    await play.run(9_000)
    same('point10: a point that is taken away takes its late words with it', e.words(), { buy: 'This one.' })

    // Another chat is opened while it listens.
    const other = desk(1)
    e.click('hero')
    const more = e.voice.say('Something calmer here.')
    await play.run(more * 1000 + 80)
    e.left = true
    void e.talk.stop()
    check('point10: another chat is opened: the microphone is off before it is on the screen', !e.voice.live)
    await play.run(9_000)
    same('point10: what was said is in the chat it was said in, and not in the other', [e.words(), other.words(), e.sent.length], [{ buy: 'This one.', hero: 'Something calmer here.' }, {}, 0])

    // The message box, or the quick window, opens the microphone.
    const f = desk()
    void f.talk.start()
    await play.run(200)
    f.click('title')
    f.voice.say('Shorter.')
    await play.run(1_000)
    f.voice.taken()
    await play.run(4_000)
    same('point10: opened elsewhere: this one is off, and keeps what was said', [f.voice.live, f.talk.state.mic, f.words()], [false, 'off', { title: 'Shorter.' }])

    // Left again before the microphone was open.
    const g = desk()
    void g.talk.start()
    await play.run(50)
    void g.talk.stop()
    await play.run(2_000)
    same('point10: left before it was open: it never stays on', [g.voice.live, g.talk.state.mic], [false, 'off'])
  }

  // ───────────── spoken commands ─────────────
  {
    const run = async (commands: boolean, words: string): Promise<Desk> => {
      const d = desk(0, { commands, delay: () => 600 })
      void d.talk.start()
      await play.run(200)
      d.click('title')
      d.voice.say(words)
      await play.run(9_000)
      return d
    }
    const on = await run(true, 'Make it shorter. Send it.')
    same('point10: "Send it" sends where spoken commands are on, as in the message box', [on.sent.length, /Wants: Make it shorter\.\n/.test(on.sent[0] || ''), on.voice.live], [1, true, false])
    const off = await run(false, 'Make it shorter. Send it.')
    same('point10: with spoken commands off they are only words', [off.sent.length, off.of('title')], [0, 'Make it shorter. Send it.'])
    void off.talk.stop()
    const goal = await run(true, 'Make this a goal.')
    same('point10: the commands of the message box that mean nothing here are only words', [goal.sent.length, goal.of('title'), goal.voice.live], [0, 'Make this a goal.', true])
    goal.voice.say('Stop.')
    await play.run(4_000)
    same('point10: "Stop" stops listening', [goal.of('title'), goal.voice.live], ['Make this a goal.', false])
    // Said, and then the person points on: it is not over.
    const d = desk(0, { delay: () => 2_500 })
    void d.talk.start()
    await play.run(200)
    d.click('title')
    const secs = d.voice.say('Shorter. Send it.')
    await play.run(secs * 1000 + 300)
    d.click('buy')
    d.voice.say('In green.')
    await play.run(12_000)
    same('point10: "Send it" from before the next point does not send', [d.sent.length, d.words()], [0, { title: 'Shorter.', buy: 'In green.' }])
    void d.talk.stop()
    await play.run(5_000)
  }

  // ───────────── when it cannot listen ─────────────
  {
    const d = desk(0, { noMic: VOICE_ERRORS.noMic })
    d.click('title')
    void d.talk.start(d.open)
    await play.run(500)
    same('point10: no microphone: one sentence, and it can be pressed again', [d.talk.state.trouble, d.talk.state.mic], [VOICE_ERRORS.noMic, 'off'])
    d.type(() => 'Shorter')
    same('point10: typing goes on meanwhile', d.of('title'), 'Shorter')
    d.click('buy')
    same('point10: the sentence leaves with the next point', d.talk.state.trouble, '')

    const e = desk(0, { noWords: VOICE_ERRORS.download })
    void e.talk.start()
    await play.run(200)
    e.click('title')
    e.voice.say('Shorter.')
    await play.run(5_000)
    same('point10: no words can be had: it says why, and the microphone is off', [e.talk.state.trouble, e.voice.live], [VOICE_ERRORS.download, false])

    const f = desk()
    void f.talk.start()
    await play.run(95_000)
    same('point10: nothing said and nothing pointed at for a minute and a half: it goes off by itself, and says so', [f.voice.live, f.talk.state.trouble], [false, IDLE_LINE])
    check('point10: every way it can fail is one sentence or two, plain', Object.values(VOICE_ERRORS).every((l) => l.length < 125 && !/error|exception/i.test(l)))
  }

  // ───────────── the arithmetic ─────────────
  same('point10: what is new after a correction', [
    newWords('Make this green and shorter', seenOf('Make this great')), newWords('Make this a grain', seenOf('make this')), newWords('Make this.', seenOf('Make this')), newWords('One two', undefined), newWords('Make thus one bigger', seenOf('make this one')),
  ], ['and shorter', 'a grain', '', 'One two', 'bigger'])
  same('point10: late words that were typed already do not come twice', [notTyped('This one in our green.', 'our grain.'), notTyped('This one in our green', 'our grain and rounder'), notTyped('Blue.', 'Round corners.'), notTyped('', 'Smaller.'), notTyped('Make it blue and', 'and round')], ['', 'and rounder', 'Round corners.', 'Smaller.', 'round'])
  same('point10: the newest words of a long wish', [tailOf('short'), tailOf('one two three four five six seven eight nine ten', 16)], ['short', '… eight nine ten'])

  const tape = new Tape()
  const sound = (secs: number, on: boolean): void => {
    const d = new Float32Array(Math.round(secs * 16_000))
    for (let i = 0; i < d.length; i++) d[i] = on ? 0.2 * Math.sin(i * 0.3) : 0.001 * Math.sin(i * 1.7)
    tape.push(d)
  }
  sound(1, false); sound(1.5, true); sound(0.5, false); sound(1.5, true); sound(1, false)
  const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.15
  check('point10: parted in the pause where the hand went down', near(tape.part(2.8), 2.8))
  check('point10: a sentence begun just before is not cut', near(tape.part(3.4), 2.9), String(tape.part(3.4)))
  check('point10: a word that ends just after is not cut', near(tape.part(2.3), 2.6), String(tape.part(2.3)))
  same('point10: where somebody spoke', [tape.spoke(0, 0.9), tape.spoke(1, 2), tape.spoke(2.55, 2.95), tape.spoke(4.6)], [false, true, false, false])
  check('point10: for how long somebody spoke, without the pauses', near(tape.voiced(0), 3) && near(tape.voiced(2, 3.5), 1), String(tape.voiced(0)))
  check('point10: how long it is quiet', near(tape.quiet(), 1), String(tape.quiet()))
  same('point10: a piece is as long as its time, and what is let go is gone', [tape.piece(1, 2).length, (tape.forget(3), tape.piece(3, 4).length)], [16_000, 16_000])

  // ───────────── one voice engine ─────────────
  const root = path.join(process.cwd(), 'src/renderer/src')
  const files: string[] = []
  const walk = (dir: string): void => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) f.isDirectory() ? walk(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) && files.push(path.join(dir, f.name)) }
  walk(root)
  same('point10: the microphone is opened at one place in the app, behind one lock', files.filter((f) => /getUserMedia\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f)), ['voice.ts'])
  const voice = fs.readFileSync(path.join(root, 'components/chat/composer/voice.ts'), 'utf8')
  check('point10: and nobody opens it without taking it from the one before', voice.indexOf('await takeMicrophone(') > 0 && voice.indexOf('await takeMicrophone(') < voice.indexOf('await navigator.mediaDevices.getUserMedia('))
}
