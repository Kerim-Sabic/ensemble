// It understands what is meant, not only what was typed (10.0): the lead says first how it took a job, the app shows it
// as one line under the person's words, and "Change" reaches everybody at work on it.
import type { AgentRuntime, RuntimeEvent, RuntimeHost } from '../../src/main/runtime'
import type { AgentSession } from '../../src/main/session'
import { cleanMeant, MEANT_NOTE, MeantGate, meantNews, meantWords, saysMeant, takeMeant } from '../../src/shared/meant'
import { taskProfile } from '../../src/shared/taskfit'
import type { Item } from '../../src/shared/types'
import type { Ctx } from './ctx'

/** Jobs of more than a few minutes. */
const JOBS = [
  'make me a website for my dog walking business', 'i need a pitch deck for thursday', 'build a small tool to split the bills in our flat', 'write a report about our sales this year',
  'plan the summer party for the office', 'create a landing page', 'napravi mi web stranicu za obrt', 'Erstelle eine Präsentation für den Elternabend', 'make a quiz game for my class', 'we need a handbook for new volunteers',
]
/** Small ones, questions, talk and changes to what is there. */
const NONE = [
  'thanks!', 'what is a landing page?', 'how do I build a website?', 'fix the typo on the home page', 'make the button on the page bigger', 'rename the report', 'why is the page slow?', 'hi', 'continue', 'change the title of the deck to Spring',
  'translate the report to German', 'delete the old plan', 'can you explain the plan?', 'yes, do that', 'review the report and tell me what is wrong',
]

/** A few vague words a chat begins with: written by somebody who had not seen the rule, for the proof of this (10.0). */
const VAGUE = ["can you do a sheet of mum's pills to print", 'Mach mir einen Zettel, dass wir ab Januar montags zu haben.', 'Naredi vabilo za Nejin 7. rojstni dan.', 'Trebam papir za goste u apartmanu.', 'write something to Mr Penhale, he still owes me', 'i need a page for my phone repair stall', "poster for our missing cat, he's called Biscuit"]
const NOT_FIRST = ['open the calculator', 'show me the last invoice', 'The sale starts on Monday, update the banner', 'Implement the cache without running anything', 'The PR looks good, merge it', 'run the tests again please', 'The settings page looks cluttered.', 'is it going to rain tomorrow?', 'that one is much nicer thanks', 'summarise this mail for me']

class Fake implements AgentRuntime {
  readonly host: RuntimeHost
  heard: string[] = []
  constructor(readonly s: AgentSession) { this.host = s.runtimeHost() }
  say(ev: RuntimeEvent): void { this.host.emit(ev) }
  send(i: { text: string }): void { this.heard.push(i.text); this.say({ type: 'session', sessionId: 'demo' }); this.say({ type: 'progress', kind: 'thinking' }) }
  write(id: string, text: string, by = 7): void {
    this.say({ type: 'text-start', id })
    for (let i = 0; i < text.length; i += by) this.say({ type: 'text-delta', id, text: text.slice(i, i + by) })
    this.say({ type: 'text-end', id, text })
  }
  finish(text = 'Done.'): void { this.say({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 }) }
  async interrupt(): Promise<void> { this.say({ type: 'turn-end', status: 'interrupted', resultText: '', durationMs: 1 }) }
  async setPermission(): Promise<void> {}
  dispose(): void {}
}

const BLOCK = '<understood>\na page that brings dog owners to book a first walk\nOne page with prices, area and a booking button\nI took it that most people open it on the phone\n</understood>\n\n'
const LINES = ['a page that brings dog owners to book a first walk', 'One page with prices, area and a booking button', 'I took it that most people open it on the phone']

export default async function means100({ check, same, until, freshHub, work }: Ctx): Promise<void> {
  same('a job of more than a few minutes gets it', JOBS.filter((t) => !saysMeant(t, taskProfile(t))), [])
  same('small ones, questions, talk and changes get none of it', NONE.filter((t) => saysMeant(t, taskProfile(t))), [])
  same('a chat that begins with a few vague words gets it, and later in the chat they do not', [VAGUE.filter((t) => !saysMeant(t, taskProfile(t), true)), VAGUE.filter((t) => saysMeant(t, taskProfile(t))).length < VAGUE.length], [[], true])
  same('commands, work in code and changes do not get it, also as the first words', [...NONE, ...NOT_FIRST].filter((t) => saysMeant(t, taskProfile(t), true)), [])
  same('the block comes off the front of a reply', takeMeant(`${BLOCK}I begin.`), { lines: LINES, rest: 'I begin.' })
  same('a reply without one stays as it is, also one that only speaks of it', [takeMeant('I begin.'), takeMeant('The tag <understood>x</understood> is ours.')], [null, null])
  same('never more than three lines, no marks and no tags in them', cleanMeant('- **One** <b>x</b>\n2. Two\n\n"Understood as a card\nThree\nFour'), ['One x', 'Two', 'a card'])
  const through = (text: string, by: number): { shown: string; early: string; lines?: string[] } => {
    const g = new MeantGate()
    let shown = '', early = '', lines: string[] | undefined
    for (let i = 0; i < text.length; i += by) {
      const got = g.feed(text.slice(i, i + by))
      if (got.lines) lines = got.lines
      else if (!lines) early += got.show
      shown += got.show
    }
    return { shown: shown.trim(), early, lines }
  }
  same('while it is being written no letter of it is shown, in pieces of any size', [1, 2, 7, 40, 4000].map((n) => through(`${BLOCK}I begin.`, n)), [1, 2, 7, 40, 4000].map(() => ({ shown: 'I begin.', early: '', lines: LINES })))
  same('other text goes through at once, a tag of its own too', [through('<div>Hello</div>', 1).shown, through('Hello <understood>', 3).shown], ['<div>Hello</div>', 'Hello <understood>'])
  check('a block that never ends is shown in the end, not swallowed', through(`<understood>${'word '.repeat(400)}`, 50).shown.length > 1900)
  check('the news to those at work says what it was, what it is now and that only what it touches is done again', /Before: a \/ b[\s\S]*Now: c &lt;x[\s\S]*only what it touches/.test(meantNews(['a', 'b'], ['c <x'], true, (s) => s.replace(/</g, '&lt;'))))
  same('the line ends without a stop', meantWords({ lines: ['a card for Ana.'], at: 1 }), 'a card for Ana')

  const { hub: h } = await freshHub('means100')
  try {
    h.contextInDemo = true
    const programs = new Map<string, Fake>()
    h.buildRuntime = (s: AgentSession) => { const f = new Fake(s); programs.set(s.key, f); return f }
    const lead = h.lead()!
    const mate = h.accounts.accounts.find((a) => a.id !== lead.id)!
    const fresh = (text: string, level: 'full' = 'full') => {
      const chat = h.createChat({ cwd: work, permission: level })
      h.send({ chatId: chat.id, to: lead.id, text })
      return { chat, run: programs.get(`${chat.id}:${lead.id}`)! }
    }
    const rows = (id: string, who = lead.id): Item[] => h.openChat(id).items[who] || []
    const mine = (id: string) => rows(id).find((i): i is Item & { kind: 'user' } => i.kind === 'user')!
    const { chat, run } = fresh('make me a website for my dog walking business')
    await until('the lead to have it', () => run.heard.length === 1, 4000)
    check('the lead is asked for it with the message', run.heard[0].includes(MEANT_NOTE.trim()))
    run.say({ type: 'text-start', id: 't1' })
    run.say({ type: 'text-delta', id: 't1', text: BLOCK.slice(0, 60) })
    same('nothing of it is in the reply while it comes', [(rows(chat.id).find((i) => i.id === 't1') as { text: string }).text, mine(chat.id).meant], ['', undefined])
    run.say({ type: 'text-delta', id: 't1', text: `${BLOCK.slice(60)}I start with the page.` })
    same('as soon as it is whole it stands under the words that asked, while the reply goes on', mine(chat.id).meant?.lines, LINES)
    run.say({ type: 'text-end', id: 't1', text: `${BLOCK}I start with the page.` })
    same('and the reply is without it', (rows(chat.id).find((i) => i.id === 't1') as { text: string }).text, 'I start with the page.')
    run.write('t2', '<understood>\nagain\n</understood>\nMore.')
    same('it is taken once: the first stands', mine(chat.id).meant?.lines, LINES)

    // Somebody else is at work on a part of it.
    h.send({ chatId: chat.id, to: mate.id, text: 'Write the words for the prices.' })
    const other = programs.get(`${chat.id}:${mate.id}`)!
    await until('the other one to work', () => other.heard.length === 1, 4000)
    check('one who is not the lead is never asked for it', !other.heard[0].includes('<understand-first>'))
    same('the same words change nothing', h.changeMeant(chat.id, mine(chat.id).id, LINES.join('\n')), 'same')
    same('an empty box changes nothing', h.changeMeant(chat.id, mine(chat.id).id, '  '), 'same')
    same('said otherwise while they work, they are told', h.changeMeant(chat.id, mine(chat.id).id, 'a page for people who want to become walkers'), 'told')
    same('the line says the new words and keeps the first', [mine(chat.id).meant?.lines, mine(chat.id).meant?.was], [['a page for people who want to become walkers'], LINES])
    const sees = (f: Fake): boolean => f.heard.slice(1).some((t) => t.includes('<understood-changed>') && t.includes('want to become walkers'))
    // A program that cannot be spoken to in the middle of its work hears it as the next thing.
    run.finish(`${BLOCK}The page is there.`)
    other.finish()
    await until('both to have heard it', () => sees(run) && sees(other), 6000)
    check('everybody at work heard it', sees(run) && sees(other))
    run.finish(); other.finish()
    await until('nobody to be at work', () => !h.openChat(chat.id).chat || !(h as unknown as { sessionsOf(id: string): { busy: boolean }[] }).sessionsOf(chat.id).some((s) => s.busy), 4000)
    const before = run.heard.length
    same('with nobody at work it goes as a message of theirs', h.changeMeant(chat.id, mine(chat.id).id, 'a page for vets'), 'sent')
    await until('the lead to have the message', () => run.heard.length > before, 4000)
    check('which asks for no new line', run.heard.at(-1)!.includes('a page for vets') && !run.heard.at(-1)!.includes('<understand-first>'))
    run.finish()

    const small = fresh('fix the typo on the home page')
    await until('the small one to arrive', () => small.run.heard.length === 1, 4000)
    small.run.write('s1', '<understood>\nx\n</understood>\nFixed.')
    same('a small request is not asked for it, and what it writes is left alone', [small.run.heard[0].includes('<understand-first>'), mine(small.chat.id).meant, (rows(small.chat.id).find((i) => i.id === 's1') as { text: string }).text.includes('<understood>')], [false, undefined, true])
    small.run.finish()
    const none = fresh('build a small tool to split the bills in our flat')
    await until('the third to arrive', () => none.run.heard.length === 1, 4000)
    none.run.write('n1', 'I build it.')
    same('a lead that says nothing of it is shown as ever', [mine(none.chat.id).meant, (rows(none.chat.id).find((i) => i.id === 'n1') as { text: string }).text], [undefined, 'I build it.'])
    none.run.finish()
  } finally {
    await h.dispose()
  }
}
