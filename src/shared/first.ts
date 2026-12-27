// The first minute of somebody new: one question, who does the work, and what a plan allows, said in one honest sentence.
// Pure, so it can be checked without a window. The screens are in src/renderer/src/components/first.
import type { AccountCandidate, AccountStatus, AccountUsage, Provider } from './types'

export const MAKER: Record<string, string> = { claude: 'Claude', chatgpt: 'ChatGPT', gemini: 'Gemini', grok: 'Grok' }
export const makerName = (p: Provider): string => MAKER[p] || 'This account'

/** One thing somebody without any code to write may want finished today, and what the app shows for it without an account. */
export interface FirstExample {
  key: 'letter' | 'dinners' | 'invitation'
  /** What the person would type. */
  ask: string
  title: string
  /** What it is, as it is spoken of: "Your letter to the landlord is ready". */
  name: string
  lede: string
  parts: { head?: string; lines: string[] }[]
  /** What stays for the person to do. */
  check: string
}

/** Written by hand, beforehand. Facts nobody gave stand as gaps in brackets: no made-up names, dates or prices. */
export const FIRST_EXAMPLES: FirstExample[] = [
  {
    key: 'letter',
    ask: 'Write a letter to my landlord. The heating has been broken for two weeks.',
    title: 'The heating does not work',
    name: 'Letter to the landlord',
    lede: 'From [your name], [your address], on [date]',
    parts: [{
      lines: [
        'Dear [landlord’s name],',
        'The heating in my home has not worked for two weeks. The rooms stay cold, during the day too.',
        'Please have it repaired within seven days, and tell me by [date] who is coming and when.',
        'If the repair takes longer, please tell me how the rooms will be heated until then.',
        'Kind regards,',
        '[Your name]',
      ],
    }],
    check: 'Fill in the names, the address and the dates before you send it.',
  },
  {
    key: 'dinners',
    ask: 'Plan seven dinners for two people, with a shopping list.',
    title: 'Seven dinners for two',
    name: 'Dinner plan',
    lede: 'Quick on weekdays, more time at the weekend',
    parts: [
      {
        head: 'The week',
        lines: [
          'Monday: lentil soup with carrots, and bread',
          'Tuesday: pasta with tomato sauce, and a green salad',
          'Wednesday: omelette with mushrooms, and bread',
          'Thursday: rice with chickpeas and spinach',
          'Friday: baked salmon with potatoes',
          'Saturday: homemade pizza with mozzarella and mushrooms',
          'Sunday: roast chicken with carrots and potatoes',
        ],
      },
      {
        head: 'To buy',
        lines: [
          'Vegetables: 8 carrots, 1.5 kg potatoes, 400 g mushrooms, 250 g spinach, 1 green salad, 3 onions',
          'Cupboard: 250 g red lentils, 250 g pasta, 200 g rice, 2 tins of tomatoes, 1 tin of chickpeas, flour and yeast',
          'Fridge: 6 eggs, 1 mozzarella, 2 pieces of salmon, 1 small chicken',
          'Bakery: 1 loaf of bread',
        ],
      },
    ],
    check: 'Check what you already have at home, and what either of you cannot eat.',
  },
  {
    key: 'invitation',
    ask: 'Make an invitation to my birthday that I can print.',
    title: 'You are invited',
    name: 'Birthday invitation',
    lede: 'To a birthday, with cake and good company',
    parts: [{
      lines: [
        'When: [day and time]',
        'Where: [address]',
        'We start with coffee and cake, and there is something warm to eat later.',
        'Please say by [date] whether you are coming, and what you cannot eat.',
        '[Your name and number]',
      ],
    }],
    check: 'Fill in the day, the place and your number before you print it.',
  },
]

const KIND: [FirstExample['key'], RegExp][] = [
  ['invitation', /\binvit/i],
  ['dinners', /\bdinners\b|\bmeal plan|\bmeals\b/i],
  ['letter', /\blandlord\b|\bheating\b/i],
]

/** The prepared example a sentence is about. Null when none is: nobody is shown one thing as if it were the other. */
export function exampleFor(text: string): FirstExample | null {
  const key = KIND.find(([, re]) => re.test(text))?.[0]
  return FIRST_EXAMPLES.find((x) => x.key === key) || null
}

// ───────────── who does it ─────────────

/** Why this account cannot do any work here, in words. Null when it can, or when nobody said that it cannot. */
export function cannotWork(a: { provider: Provider; plan?: string }): string | null {
  // code.claude.com/docs/en/setup, read 27 Dec 2026: the free plan does not include Claude Code, which does the work here.
  return a.provider === 'claude' && /^free$/i.test(a.plan || '') ? 'Claude’s free plan does not include work in other apps. It takes Claude Pro or a higher plan.' : null
}

const PAID = /\b(max|ultra|pro|plus|team|enterprise|business|premium|supergrok)\b/i

/** The account that does the first job when the person has not picked one: signed in, able to, the usual one of its program first. */
export function firstAccount(found: AccountCandidate[]): AccountCandidate | null {
  const score = (c: AccountCandidate): number => (c.configDir === null ? 0 : 2) + (PAID.test(c.plan || '') || !c.plan ? 0 : 1)
  return found.filter((c) => c.signedIn && !cannotWork(c)).sort((a, b) => score(a) - score(b))[0] || null
}

/** What it is called on the team. The usual account of a program goes by the program's own name: a new person knows no other. */
export const accountName = (c: AccountCandidate): string => (c.configDir === null ? makerName(c.provider) : c.suggestedName)

/** What the work costs, in one sentence that promises nothing the app does not know. */
export function planSentence(a: { provider: Provider; plan?: string; pays?: AccountStatus['pays'] }): string {
  const name = makerName(a.provider)
  if (a.pays === 'api') return `${name} bills this sign-in by use, so this job adds to that bill. Ensemble itself costs nothing.`
  if (!a.plan) return `It counts on that account, as if you used ${name} itself. Ensemble itself costs nothing.`
  const plan = new RegExp(`\\b${name}\\b|grok`, 'i').test(a.plan) ? a.plan : `${name} ${a.plan}`
  return `It counts toward your ${plan} plan, as if you used ${name} itself. When that is used up, work waits until it refills.`
}

/** When a used-up account has room again, in words. Null while it can work. */
export function usedUp(u: AccountUsage | undefined, now: number, clock: (ms: number) => string): string | null {
  if (u?.supply?.state !== 'out' || (u.supply.until && u.supply.until <= now)) return null
  return u.supply.until ? `has no room left until ${clock(u.supply.until)}` : 'has no room left right now'
}

// ───────────── the first job ─────────────

/**
 * Goes ahead of a new person's very first request (SendRequest.first). They judge the app by what comes now: something to
 * look at within minutes, made from their own words, in words they know.
 */
export const FIRST_NOTE = `<first-request>
This is the first thing this person ever asks here. They may never have worked with an AI. What follows is their own sentence.
- Have a first version on show within about three minutes. Do it yourself: start nobody else, and ask nothing first unless nothing at all can be made without the answer.
- Whatever can be read or looked at (a letter, a plan, a list, an invitation, a comparison, a small tool) becomes one web page in a new file with a name of its own in this folder: it works offline, prints well, reads well on a phone, and its text can be selected. Put it on show with show_result, under a title that says what it is, such as "Letter to the landlord". A question gets its answer in the chat instead. Work on their own files or code is done the usual way.
- Write in the language of their sentence. Use only what they told you. Where a fact is missing leave a clear gap such as [your name]. Make up no names, dates, prices, addresses or sources, and look up what has to be true.
- Finish with two or three short sentences: what it is, what they should check or fill in, and that they can say what should be different. No file names, no commands, no words from programming.
</first-request>

`
