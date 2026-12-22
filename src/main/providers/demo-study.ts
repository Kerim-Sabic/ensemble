// What the scripted team studies when "/learn X" is tried in the demo: the searches, the pages, the angles two
// teammates take, a first version the check sends back and the one that passes. Every name and page is made up
// (example domains), so nothing here is ever looked up.
export interface DemoPage {
  title: string
  url: string
  says: string
  /** The page does not come back, as real ones sometimes do not. */
  gone?: boolean
}

export interface DemoAngle {
  title: string
  search: string
  pages: DemoPage[]
  report: string
}

export interface DemoStudy {
  name: string
  description: string
  /** What the lead looks at before handing out the angles. */
  first: { search: string; pages: DemoPage[] }
  angles: DemoAngle[]
  sources: string[]
  draft: string
  final: string
}

const SPLIT = ' · '
export const angleTitle = (angle: string, topic: string): string => `Study: ${angle}${SPLIT}${topic}`
/** The angle and the topic of a study task, from its title. */
export function readAngle(title: string): { angle: string; topic: string } | null {
  const m = /^Study: (.+?) · (.+)$/.exec(title)
  return m && { angle: m[1], topic: m[2] }
}

export function skillName(topic: string): string {
  const words = topic.toLowerCase().replace(/^(?:how to|how|to)\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter((w) => w.length > 2).slice(0, 4)
  return (words.length ? words : ['new', 'skill']).join('-').slice(0, 44)
}

/** A search answer in the shape Claude's web search gives one. */
export const results = (query: string, pages: DemoPage[]): string =>
  `Web search results for query: "${query}"\n\nLinks: ${JSON.stringify(pages.map((p) => ({ title: p.title, url: p.url })))}`

const cite = (p: DemoPage, day: string): string => `${p.title}, ${p.url}, ${day}`

export function demoStudy(topic: string): DemoStudy {
  const name = skillName(topic)
  if (/thumbnail/i.test(topic)) return thumbnails(name)
  if (/checkout|payment/i.test(topic)) return checkout(name)
  const title = topic.replace(/^(?:how to|how|to)\s+/i, '').replace(/^./, (c) => c.toUpperCase())
  const slug = name
  const docs: DemoPage = { title: 'Official documentation', url: 'https://example.com/docs', says: 'What it is for, the order of the steps and the limits.' }
  const guide: DemoPage = { title: 'A practitioner write-up', url: 'https://example.com/guide', says: 'One full example with what went wrong the first time.' }
  const study: DemoPage = { title: 'A study of common mistakes', url: 'https://example.com/study', says: 'Forty attempts, sorted by why they failed.' }
  const ref: DemoPage = { title: 'Reference and limits', url: `https://docs.example.org/${slug}/reference`, says: 'Every option, with its default.' }
  const old: DemoPage = { title: 'An older handbook', url: `https://archive.example.net/${slug}`, says: '', gone: true }
  const sample: DemoPage = { title: 'Worked example, start to finish', url: `https://northwind.example.com/notes/${slug}`, says: 'Each step with its result beside it.' }
  const body = (four: string, extra: string): string =>
    `# ${title}\n\n## Steps\n1. State the outcome the work must reach and how it will be checked [1].\n2. Start from the official documentation, not from memory [1][4].\n3. Do the smallest real exercise first and look at the result [2].\n4. ${four}\n5. Write down what failed and why before the next attempt [3].\n${extra}\n## Mistakes\n- Skipping the check at the end [3]\n- Trusting one source for an important claim\n`
  return {
    name,
    description: `A checked method for ${topic}: steps, a checklist and the common mistakes.`,
    first: { search: `${topic} guide official documentation`, pages: [docs] },
    angles: [
      { title: 'the official guidance', search: `${topic} reference limits`, pages: [ref, old], report: 'The reference gives the order of the steps and the limits. The older handbook is no longer online.' },
      { title: 'worked examples and mistakes', search: `${topic} worked example common mistakes`, pages: [guide, study, sample], report: 'Two full examples and one study of mistakes. All three put the check first.' },
    ],
    sources: [cite(docs, '2025-11-01'), cite(guide, '2025-10-12'), cite(study, '2025-09-01'), cite(ref, '2025-10-30'), cite(sample, '2025-08-19')],
    draft: body('Everyone prefers the shortest route, so take it first.', ''),
    final: body('Compare the result with a worked example and note the difference [2][5].', '6. Try it once more from the notes alone, to see what is missing [5].\n'),
  }
}

function checkout(name: string): DemoStudy {
  const guide: DemoPage = { title: 'Testing a checkout, step by step', url: 'https://example.com/guide', says: 'Test the whole path with test cards, and read the order in the database, not on the page.' }
  const hooks: DemoPage = { title: 'Webhooks: order, retries and signatures', url: 'https://docs.example.org/payments/webhooks', says: 'Events can arrive twice and out of order.' }
  const cards: DemoPage = { title: 'Test cards and what each one does', url: 'https://docs.example.org/payments/test-cards', says: 'Approved, declined, and asks for a second step.' }
  const access: DemoPage = { title: 'Accessible payment forms', url: 'https://standards.example.net/forms/payment', says: 'Errors are tied to their field and read out.' }
  const case1: DemoPage = { title: 'Harbor Audio: the order that was paid twice', url: 'https://harbor-audio.example.com/blog/paid-twice', says: 'A double click made two orders. An idempotency key stopped it.' }
  const case2: DemoPage = { title: 'Northwind: what we test before every sale', url: 'https://northwind.example.com/engineering/sale-checklist', says: 'Nine checks, in the order they fail most.' }
  const data: DemoPage = { title: 'Why carts are abandoned: 1,200 sessions', url: 'https://journal.example.net/checkout/abandonment', says: 'Unexpected cost comes first, then a forced account.' }
  const lost: DemoPage = { title: 'Payment form benchmark', url: 'https://archive.example.net/benchmarks/payment-forms', says: '', gone: true }
  const start = [
    'Pay for one real cart with a test card, from the product page to the receipt [1][3].',
    'Read the order where it is stored. The page can say "paid" before the payment has arrived [1][2].',
    'Send the same payment event twice, then two events in the wrong order. There must still be one order [2].',
  ]
  const end = ['Press Pay twice, quickly. One charge, one order [5].', 'Decline a card and check the message names the field and can be corrected without starting again [3][4].']
  const text = (steps: string[], more: string): string =>
    `# Test a checkout flow\n\n## Steps\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}\n\n## Mistakes\n- Testing only the card that always works [6]\n${more}`
  return {
    name,
    description: 'Test a checkout from cart to receipt: test cards, repeated events, double clicks and a declined card.',
    first: { search: 'how to test a checkout flow end to end', pages: [guide] },
    angles: [
      { title: 'the official payment docs', search: 'payment webhooks retries test cards documentation', pages: [hooks, cards, access], report: 'Events can arrive twice and out of order, so that has to be tested. There are test cards for every outcome.' },
      { title: 'real failures from shops', search: 'checkout failures case study double charge', pages: [case1, lost, case2, data], report: 'The two write-ups agree: double clicks and repeated events cause most wrong orders. One benchmark is no longer online.' },
    ],
    sources: [
      cite(guide, '2025-11-04'), cite(hooks, '2025-10-21'), cite(cards, '2025-10-21'), cite(access, '2025-06-12'), cite(case1, '2025-09-02'), cite(case2, '2025-08-27'),
      'Payments at scale, a talk, https://talks.example.org/payments-at-scale, 2025-05-14',
    ],
    draft: text([...start, 'Everyone prefers a single page, so test that layout first.', ...end], ''),
    final: text([...start, 'Show every cost before the card is asked for, and test the cart with the highest delivery price [6][8].', ...end], '- Trusting the return page instead of the payment event [2][7]\n'),
  }
}

/** The second version also lists what its corrected step rests on. */
export const finalSources = (s: DemoStudy): string[] =>
  s.name.includes('thumbnail') || !s.final.includes('[8]') ? s.sources : [...s.sources, 'Why carts are abandoned: 1,200 sessions, https://journal.example.net/checkout/abandonment, 2025-07-30']

function thumbnails(name: string): DemoStudy {
  const help: DemoPage = { title: 'YouTube Help: Add video thumbnails', url: 'https://support.google.com/youtube/answer/72431', says: '1280x720, under 2 MB, JPG, PNG or GIF.' }
  const breakdown: DemoPage = { title: 'Thumbnail breakdown by a leading creator', url: 'https://example.com/creators/thumbnail-breakdown', says: 'One subject, one emotion, three words at most.' }
  const clicks: DemoPage = { title: 'Click-through study of 1,000 thumbnails', url: 'https://www.example.com/thumbnail-study', says: 'High contrast at phone size wins most often.' }
  const safe: DemoPage = { title: 'Where the duration badge sits', url: 'https://docs.example.org/player/overlays', says: 'The lower right corner is covered.' }
  const gone: DemoPage = { title: 'Colour in small pictures', url: 'https://archive.example.net/colour-small', says: '', gone: true }
  const text = (two: string): string =>
    `# Make a thumbnail that gets clicked\n\n## Steps\n1. Write the one-line promise the video makes, in under six words. The thumbnail shows that promise [2].\n2. ${two}\n3. Make the picture 1280x720 (16:9), under 2 MB, as JPG, PNG or GIF [1].\n4. Keep text to three words or fewer, large enough to read in a phone feed; leave the lower right free for the duration badge [2][4].\n5. Use strong contrast between subject and background; shrink the picture to 150 px wide and check it still reads [3].\n6. Make two variants that differ in one thing (the text, the face, the colour) and keep the stronger [3].\n\n## Mistakes\n- A busy background behind the text\n- Text that repeats the title word for word\n- A promise the video does not keep\n`
  return {
    name,
    description: 'Make a video thumbnail that gets clicked: promise, one subject, size, text, contrast and a two-variant test.',
    first: { search: 'make viral thumbnails guide official documentation', pages: [help] },
    angles: [
      { title: 'the platform’s own rules', search: 'thumbnail size limits player overlay', pages: [safe, gone], report: 'The size and format limits are published, and the lower right corner is covered by the badge.' },
      { title: 'what the best creators do', search: 'thumbnail breakdown worked examples', pages: [breakdown, clicks], report: 'One subject and strong contrast hold up in both the breakdown and the study.' },
    ],
    sources: [cite(help, '2025-11-20'), cite(breakdown, '2025-10-02'), cite(clicks, '2025-09-14'), cite(safe, '2025-08-08')],
    draft: text('Everyone prefers a face with an open mouth, so use one.'),
    final: text('Pick one subject and one emotion: a face with a clear expression, or one object. Two focal points compete [2].'),
  }
}
