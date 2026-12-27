// A made-up life with Ensemble, for the searches of G22: 250 chats with 5,000 messages, 800 things made, notes, documents
// and files of a project. The things the forty searches are after are planted among others that are nearly them: the same
// flyer in another colour or another month, the same word in another sense. Nobody in here is real.
import fs from 'node:fs'
import path from 'node:path'
import { openDb } from '../../src/cortex/store'
import { fold } from '../../src/cortex/text'

export const NOW = new Date(2026, 11, 15, 10, 0).getTime()
const DAY = 86_400_000
const day = (y: number, m: number, d: number, h = 11): number => new Date(y, m - 1, d, h).getTime()

/** The same numbers on every run. */
function dice(seed: number): () => number {
  let a = seed
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

type Kind = 'page' | 'picture' | 'table' | 'document' | 'video' | 'audio'
interface Thing { key?: string; kind: Kind; title: string; file: string; at: number; note?: string; ask?: string }
interface Said { key?: string; user: boolean; text: string; at?: number }
interface Talk { key?: string; title: string; at: number; things?: Thing[]; said?: Said[] }

const TALKS: Talk[] = [
  { title: 'Harvest market', at: day(2026, 10, 14), things: [
    { key: 'flyer-blue', kind: 'picture', title: 'Harvest market flyer', file: 'flyers/harvest-market-2.png', at: day(2026, 10, 14), note: 'Now on a deep blue ground, with the opening hours larger', ask: 'Please make the flyer for the harvest market blue instead of orange.' },
  ] },
  { title: 'Summer sale', at: day(2026, 7, 9), things: [{ kind: 'picture', title: 'Summer sale flyer', file: 'flyers/summer-sale-blue.png', at: day(2026, 7, 9), note: 'Blue with a white sun' }] },
  { title: 'Halloween evening', at: day(2026, 10, 27), things: [{ kind: 'picture', title: 'Halloween flyer', file: 'flyers/halloween.png', at: day(2026, 10, 27), note: 'Black and orange' }] },
  { title: 'Studio website', at: day(2026, 11, 20), things: [{ key: 'pricing', kind: 'page', title: 'Pricing page', file: 'site/pricing.html', at: day(2026, 11, 20), note: 'Three plans, the middle one is marked' }, { kind: 'page', title: 'Contact page', file: 'site/contact.html', at: day(2026, 11, 19) }],
    said: [{ user: true, text: 'The pricing should not frighten people away, start with the small plan.' }, { user: false, text: 'The prices on the page now start at 9 a month.' }] },
  { title: 'Things for the town hall', at: day(2026, 9, 3), said: [{ key: 'permit', user: false, text: 'The parking permit for residents costs 60 euros a year. You need the registration of the car and a proof of address, and it takes about two weeks.' }, { user: true, text: 'And where do I park until then?' }] },
  { title: 'Office car park', at: day(2026, 11, 2), said: [{ user: true, text: 'The parking lot is full every morning, write a kind note to everyone.' }] },
  { key: 'plumber', title: 'Offer of the plumber', at: day(2026, 10, 6), said: [{ user: true, text: 'Is 1,850 for the new pipes a fair price?' }, { user: false, text: 'It is a little above what is usual for four metres of pipe.' }] },
  { title: 'Numbers of the shop', at: day(2026, 10, 2), things: [
    { key: 'revenue-sep', kind: 'table', title: 'Umsatz September', file: 'zahlen/umsatz-2026-09.csv', at: day(2026, 10, 2) },
    { kind: 'table', title: 'Umsatz August', file: 'zahlen/umsatz-2026-08.csv', at: day(2026, 9, 2) },
    { kind: 'table', title: 'Umsatz Juli', file: 'zahlen/umsatz-2026-07.csv', at: day(2026, 8, 3) },
    { kind: 'document', title: 'Bericht September', file: 'zahlen/bericht-2026-09.md', at: day(2026, 10, 3) },
  ] },
  { title: 'Paperwork for customers', at: day(2026, 6, 11), things: [{ key: 'invoice', kind: 'document', title: 'Invoice template', file: 'office/invoice-template.docx', at: day(2026, 6, 11) }, { kind: 'document', title: 'Offer template', file: 'office/offer-template.docx', at: day(2026, 6, 12) }] },
  { title: 'Bakery portrait', at: day(2026, 12, 14), things: [{ key: 'bakery-film', kind: 'video', title: 'A morning in the bakery', file: 'film/bakery-final.mp4', at: day(2026, 12, 14, 16) }] },
  { title: 'Bakery website', at: day(2026, 5, 4), things: [{ kind: 'page', title: 'Bakery start page', file: 'bakery/index.html', at: day(2026, 5, 4) }, { kind: 'video', title: 'Bakery teaser', file: 'bakery/teaser.mp4', at: day(2026, 5, 6) }] },
  { title: 'Look of the rowing club', at: day(2026, 12, 9), things: [{ key: 'logo-draft', kind: 'picture', title: 'Logo draft, two oars', file: 'club/logo-draft-3.png', at: day(2026, 12, 9) }] },
  { title: 'Look of the choir', at: day(2026, 8, 19), things: [{ kind: 'picture', title: 'Choir logo', file: 'choir/logo.svg.png', at: day(2026, 8, 19) }] },
  { title: 'Holiday week for the children', at: day(2026, 6, 22), said: [{ key: 'allergy', user: true, text: 'For the summer camp we need the allergy list: Mika nuts, Jo milk, Sam nothing, Lin bee stings.' }, { user: false, text: 'I put the four children in one table for the kitchen.' }] },
  { title: 'Camp games', at: day(2026, 6, 24), said: [{ user: true, text: 'Ten games for the summer camp that work in the rain.' }] },
  { title: 'Woche planen', at: day(2026, 11, 23), said: [{ key: 'dentist', user: true, text: 'Mein Termin beim Zahnarzt ist am Donnerstag um 8:30, plane den Rest darum herum.' }, { user: false, text: 'Donnerstag ist bis zehn Uhr frei gehalten.' }] },
  { title: 'Termine im Verein', at: day(2026, 11, 25), said: [{ user: true, text: 'Der Termin für die Sitzung ist verschoben.' }] },
  { title: 'Kim and Robin', at: day(2026, 5, 18), things: [{ key: 'wedding-menu', kind: 'document', title: 'Wedding menu', file: 'wedding/menu.pdf', at: day(2026, 5, 18), note: 'Four courses, one of them without meat' }, { kind: 'picture', title: 'Table cards', file: 'wedding/cards.png', at: day(2026, 5, 19) }] },
  { title: 'Lunch menu', at: day(2026, 9, 9), things: [{ kind: 'document', title: 'Lunch menu', file: 'cafe/lunch.pdf', at: day(2026, 9, 9) }] },
  { key: 'lisbon', title: 'Lisbon in spring', at: day(2026, 3, 2), said: [{ user: true, text: 'Four days, we like walking and good food. The trip should not cost more than 700 each.' }, { user: false, text: 'Day one stays in Alfama, day two goes along the river to Belém.' }] },
  { title: 'Trip to the mountains', at: day(2026, 8, 1), said: [{ user: true, text: 'Two nights in a hut with children.' }] },
  { title: 'Concert in the park', at: day(2026, 8, 12), things: [{ key: 'poster-green', kind: 'picture', title: 'Concert poster', file: 'poster/concert-v4.png', at: day(2026, 8, 12), note: 'Green like the trees, the names in white', ask: 'The poster should be green, not red.' }] },
  { title: 'Spring concert', at: day(2026, 4, 12), things: [{ kind: 'picture', title: 'Spring concert poster', file: 'poster/spring-green.png', at: day(2026, 4, 12) }] },
  { title: 'Fire brigade party', at: day(2026, 8, 20), things: [{ kind: 'picture', title: 'Fire brigade poster', file: 'poster/fire.png', at: day(2026, 8, 20), note: 'Red with a ladder' }] },
  { title: 'Quiet Tree', at: day(2026, 7, 2), things: [{ key: 'yoga', kind: 'page', title: 'Start page of Quiet Tree', file: 'quiet-tree/index.html', at: day(2026, 7, 2), ask: 'I need a landing page for my yoga studio, calm and with the course times.' }], said: [{ user: false, text: 'The page for the studio is ready.' }] },
  { title: 'Kitchen', at: day(2026, 10, 21), said: [{ key: 'dishwasher', user: true, text: 'The dishwasher is broken again, it stops in the middle and shows E24. Is it worth a repair after nine years?' }, { user: false, text: 'E24 means the water does not run off. Clean the filter and the hose first.' }] },
  { title: 'Sportverein', at: day(2026, 9, 28), things: [{ key: 'members', kind: 'table', title: 'Mitglieder 2026', file: 'verein/mitglieder.xlsx', at: day(2026, 9, 28), note: 'Die Liste ist nach Abteilungen sortiert' }, { kind: 'document', title: 'Satzung', file: 'verein/satzung.docx', at: day(2026, 9, 29) }] },
  { key: 'tax', title: 'Tax return 2025', at: day(2026, 4, 27), said: [{ user: true, text: 'Which receipts do I still need?' }, { user: false, text: 'The two of the workshop and the one for the train.' }] },
  { title: 'Return of the shoes', at: day(2026, 11, 11), said: [{ user: true, text: 'Write to the shop that I send the shoes back, tax included.' }] },
  { title: 'Things to sell', at: day(2026, 6, 3), things: [{ key: 'bicycle', kind: 'picture', title: 'Red bicycle, from the side', file: 'sell/bicycle-red.jpg', at: day(2026, 6, 3) }, { kind: 'picture', title: 'Red armchair', file: 'sell/armchair.jpg', at: day(2026, 6, 3) }] },
  { title: 'News of the garden centre', at: day(2026, 11, 4), things: [{ key: 'newsletter-nov', kind: 'page', title: 'Newsletter November', file: 'news/2026-11.html', at: day(2026, 11, 4) }, { kind: 'page', title: 'Newsletter October', file: 'news/2026-10.html', at: day(2026, 10, 5) }, { kind: 'page', title: 'Newsletter September', file: 'news/2026-09.html', at: day(2026, 9, 4) }] },
  { title: 'Round of money', at: day(2026, 11, 17), things: [{ key: 'investor-deck', kind: 'document', title: 'Talk for the investors', file: 'round/investors.pptx', at: day(2026, 11, 17) }] },
  { title: 'First round', at: day(2026, 2, 17), things: [{ kind: 'document', title: 'Investor presentation, first try', file: 'round/old.pptx', at: day(2026, 2, 17) }] },
  { title: 'Holiday house', at: day(2026, 8, 6), said: [{ key: 'gate', user: true, text: 'Write the guests a welcome: the code for the gate is on the blue card, the bins go out on Monday.' }] },
  { title: 'Wohnung streichen', at: day(2026, 9, 15), said: [{ key: 'painter', user: true, text: 'Die Rechnung vom Maler ist da, 2.300 Euro. Im Angebot standen 1.900. Was schreibe ich ihm?' }, { user: false, text: 'Frag zuerst nach den Stunden, die dazugekommen sind.' }] },
  { title: 'Rechnungen schreiben', at: day(2026, 7, 15), said: [{ user: true, text: 'Wie sieht eine richtige Rechnung aus?' }] },
  { title: 'Handing over the flat', at: day(2026, 11, 26), said: [{ user: true, text: 'What is still open for the flat?' }, { key: 'keys', user: false, text: 'Robin picks up the keys on Friday at four, and the meter is read before that.' }] },
  { title: 'Running', at: day(2026, 1, 12), things: [{ key: 'marathon', kind: 'table', title: 'Training plan, marathon in 16 weeks', file: 'sport/marathon.xlsx', at: day(2026, 1, 12) }, { kind: 'table', title: 'Training plan for the swimmers', file: 'sport/swim.xlsx', at: day(2026, 1, 20) }] },
  { title: 'Oma wird 80', at: day(2026, 3, 21), things: [{ key: 'grandma-card', kind: 'picture', title: 'Einladung zum 80. Geburtstag', file: 'familie/einladung.png', at: day(2026, 3, 21) }] },
  { title: 'Geburtstag Mika', at: day(2026, 5, 21), things: [{ kind: 'picture', title: 'Einladung Dino-Party', file: 'familie/dino.png', at: day(2026, 5, 21), ask: 'Eine Einladung zum Geburtstag mit Dinos.' }] },
  { title: 'Two chairs, the podcast', at: day(2026, 10, 30), things: [{ key: 'podcast-jingle', kind: 'audio', title: 'Opening jingle', file: 'podcast/intro.mp3', at: day(2026, 10, 30), note: 'Eight seconds, piano and a clap' }] },
  { key: 'move', title: 'Moving in January', at: day(2026, 12, 3), said: [{ user: true, text: 'How many boxes do we need for three rooms?' }, { user: false, text: 'About forty, and ten small ones for books.' }] },
  { title: 'Shelf from old crates', at: day(2026, 4, 3), said: [{ user: true, text: 'The boxes are 40 by 60, moving them should be easy.' }] },
]

const NOTES: { key?: string; path: string; title: string; parts: [string, string][] }[] = [
  { key: 'guest-wifi', path: 'Home/Guests.md', title: 'Guests', parts: [['Wifi', 'The network for guests is called Lantern. The password stands on the card beside the door.'], ['Keys', 'The second key is with the neighbour.']] },
  { path: 'Home/Router.md', title: 'Router', parts: [['Setup', 'The wifi reaches the garden since the second box is there.']] },
  { key: 'sourdough', path: 'Kitchen/Sourdough.md', title: 'Sourdough', parts: [['Dough', 'Hydration 72 percent works best with our flour. Fold three times.'], ['Oven', 'Forty minutes, the first twenty with steam.']] },
  { path: 'Kitchen/Pancakes.md', title: 'Pancakes', parts: [['Recipe', 'Three eggs, a cup of milk, a cup of flour.']] },
  { key: 'tomatoes', path: 'Garden/Tomatoes.md', title: 'Tomatoes', parts: [['Sowing', 'Early March on the window sill, outside after the middle of May.']] },
  { path: 'Garden/Beds.md', title: 'Beds', parts: [['Plan', 'Beans beside corn, and the tomatoes along the wall.']] },
]
const NOTE_WORDS = ['Compost', 'Bike repair', 'Books to read', 'Piano practice', 'Board games', 'Car service', 'Insurance', 'First aid', 'Knitting', 'Bird list', 'Film list', 'Gift ideas', 'Coffee', 'Knots', 'Stars', 'Chess openings', 'Spanish words', 'Running shoes', 'Attic', 'Cellar']

const PAPERS: { key?: string; path: string; title: string; name: string; page: number; text: string }[] = [
  { path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '1. Term', page: 1, text: 'The lease runs for five years from 1 May 2025.' },
  { key: 'lease-heating', path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '2. Heating', page: 2, text: 'The landlord services the boiler once a year. The tenant pays no more than 480 euros a year for it.' },
  { key: 'lease-notice', path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '3. End of the lease', page: 3, text: 'Either side may end the lease with a notice period of nine months.' },
  { path: 'Contracts/Insurance.pdf', title: 'Insurance of the workshop', name: 'Costs', page: 1, text: 'The yearly costs are 640 euros, payable in January.' },
  { path: 'Contracts/Phone.pdf', title: 'Phone contract', name: 'Term', page: 1, text: 'The contract runs for 24 months and goes on by itself.' },
]

const FILES = ['src/shop/checkout.ts', 'src/shop/cart.ts', 'src/shop/checkout.test.ts', 'src/shop/prices.ts', 'tools/inventory.py', 'tools/export.py', 'data/inventory.csv', 'src/app.ts', 'README.md', 'package.json']

// ───────────── everything around it ─────────────

const WHO = ['the bookshop', 'the café', 'the rowing club', 'the choir', 'the school', 'the museum', 'the bike workshop', 'the garden centre', 'the theatre', 'the dentist', 'the florist', 'the hotel', 'the bakery', 'the library', 'the kindergarten', 'the brewery', 'the vet', 'the hairdresser', 'the farm shop', 'the sailing school']
const WHAT: [Kind, string, string][] = [
  ['page', 'page', 'html'], ['page', 'landing page', 'html'], ['page', 'opening hours page', 'html'], ['page', 'newsletter', 'html'], ['picture', 'flyer', 'png'], ['picture', 'poster', 'png'], ['picture', 'banner', 'png'], ['picture', 'logo', 'png'],
  ['picture', 'postcard', 'png'], ['table', 'price list', 'csv'], ['table', 'stock list', 'xlsx'], ['table', 'shift plan', 'xlsx'], ['document', 'report', 'docx'], ['document', 'letter', 'docx'], ['document', 'handbook', 'pdf'], ['document', 'presentation', 'pptx'], ['video', 'film', 'mp4'], ['audio', 'announcement', 'mp3'],
]
const LOOK = ['blue', 'green', 'red', 'yellow', 'white', 'black', 'orange', 'purple', 'grey', 'pink']
const ASKS = [
  'Make the {what} for {who} a little {adj}.', 'Can you write a short text about {who} for the {what}?', 'What would {who} need on the {what}?', 'The {what} for {who} should be {look}, with larger letters.', 'Please look over the {what} once more, {who} opens on Monday.',
  'Wie lang soll der Text für {who} werden?', 'How long does it take to print the {what}?', 'I like the second one better, but the title is too long.', 'Compare the two offers for {who}.', 'Put the opening hours of {who} at the top.', 'Is there a simpler way to say this?', 'Bitte kürzer, und ohne Fremdwörter.',
]
const TELLS = [
  'The {what} for {who} is ready. I kept the {look} and made the title shorter.', 'I compared both: the first is cheaper, the second is quicker.', 'The text has 120 words now and says first what matters.', 'Done. The opening hours stand at the top, the address below them.', 'Two things are still open for {who}: the date and the price.',
  'I would leave the {look} out, it is hard to read on paper.', 'Der Text ist jetzt halb so lang und nennt zuerst den Preis.', 'The {what} is checked: every link works, and it fits on a phone.', 'There are three ways to do it. The easiest is to begin with the list.', 'I found no mistake in the numbers for {who}.', 'The costs are lower than last year, mostly because of the heating.', 'Next would be the pictures. Shall I go on with them?',
]
const ADJ = ['calmer', 'shorter', 'brighter', 'simpler', 'warmer', 'larger']

export interface World { dir: string; chats: { id: string; title: string; cwd: string; updatedAt: number; snippet: string }[]; answers: Map<string, string>; project: string; files: string[]; notes: string; papers: string; messages: number; things: number }

/** Writes it all under `root`, as the app would keep it, and says what each planted thing is called there. */
export function makeWorld(root: string, size = { messages: 5000, things: 800, chats: 250 }): World {
  const r = dice(22)
  const pick = <T>(l: readonly T[]): T => l[Math.floor(r() * l.length)]
  const data = path.join(root, 'data'), work = path.join(root, 'work'), project = path.join(work, 'shop')
  fs.rmSync(root, { recursive: true, force: true })
  fs.mkdirSync(path.join(data, 'chats'), { recursive: true })
  const answers = new Map<string, string>()
  const chats: World['chats'] = []
  let messages = 0, things = 0
  const planted = TALKS.reduce((n, t) => n + (t.things?.length || 0), 0)
  const says = (talk: Talk): number => (talk.said?.length || 0) + (talk.things || []).filter((t) => t.ask).length
  const saidPlanted = TALKS.reduce((n, t) => n + says(t), 0)
  const others = size.chats - TALKS.length
  const talks: Talk[] = [...TALKS]
  for (let i = 0; i < others; i++) {
    const [kind, what, ext] = pick(WHAT), who = pick(WHO)
    const at = NOW - Math.floor((0.2 + r() * 400) * DAY)
    talks.push({ title: `${what[0].toUpperCase()}${what.slice(1)} for ${who}`, at, things: [{ kind, title: `${what[0].toUpperCase()}${what.slice(1)} for ${who}`, file: `${what.replace(/ /g, '-')}-${i}.${ext}`, at }] })
  }
  const fillMore = size.things - planted - others
  for (let i = 0; i < fillMore; i++) {
    const t = talks[TALKS.length + (i % others)]
    const [kind, what, ext] = pick(WHAT), who = pick(WHO), look = pick(LOOK)
    t.things!.push({ kind, title: `${what[0].toUpperCase()}${what.slice(1)} for ${who}`, file: `${what.replace(/ /g, '-')}-${look}-${i}m.${ext}`, at: t.at - Math.floor(r() * 5 * DAY), ...(r() < 0.5 ? { note: `The ${look} one, with the title ${pick(ADJ)}` } : {}) })
  }
  const each = Math.floor((size.messages - saidPlanted) / size.chats)
  let rest = size.messages - saidPlanted - each * size.chats
  for (const [n, t] of talks.entries()) {
    const id = `chat${String(n).padStart(4, '0')}`
    const cwd = t.key || t.said || t.things?.some((x) => x.key) ? path.join(work, 'papers') : project
    const rows: { id: string; kind: string; ts: number; text: string }[] = []
    const add = (user: boolean, text: string, ts: number, key?: string): void => {
      const row = `m${n}-${rows.length}`
      rows.push({ id: row, kind: user ? 'user' : 'assistant', ts, text })
      messages++
      if (key) answers.set(`said:${key}`, `said:${id}:${row}`)
    }
    if (t.key) answers.set(`chat:${t.key}`, `chat:${id}`)
    const fill = (s: string): string => s.replace('{what}', pick(WHAT)[1]).replace('{who}', pick(WHO)).replace('{look}', pick(LOOK)).replace('{adj}', pick(ADJ))
    const count = each + (rest-- > 0 ? 1 : 0)
    const begin = t.at - 3 * 3600_000
    for (let i = 0; i < count / 2; i++) add(i % 2 === 0, fill(pick(i % 2 === 0 ? ASKS : TELLS)), begin + i * 60_000)
    for (const s of t.said || []) add(s.user, s.text, t.at - 1800_000 + rows.length * 1000, s.key)
    for (const x of t.things || []) if (x.ask) add(true, x.ask, x.at - 600_000)
    for (let i = Math.ceil(count / 2); i < count; i++) add(i % 2 === 0, fill(pick(i % 2 === 0 ? ASKS : TELLS)), t.at + 600_000 + i * 60_000)
    rows.sort((a, b) => a.ts - b.ts)
    const dir = path.join(data, 'chats', id)
    fs.mkdirSync(path.join(dir, 'result'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'lead.json'), JSON.stringify(rows))
    const shown = (t.things || []).map((x, i) => {
      things++
      const full = path.join(cwd, id, x.file)
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, '')
      if (x.key) answers.set(`made:${x.key}`, `made:${id}:t${i}`)
      return { id: `t${i}`, chatId: id, kind: x.kind, title: x.title, path: `${id}/${x.file}`, full, by: 'Lead', at: x.at, ...(x.note ? { note: x.note } : {}), from: 'shown', version: 1, versions: [{ v: 1, at: x.at }] }
    })
    fs.writeFileSync(path.join(dir, 'result', 'shown.json'), JSON.stringify({ shown }))
    chats.push({ id, title: t.title, cwd, updatedAt: Math.min(NOW - 60_000, Math.max(t.at, rows.at(-1)?.ts || 0)), snippet: rows.at(-1)?.text.slice(0, 120) || '' })
  }

  // The notes and the documents stand in stores of the app's own making (src/cortex/store.ts).
  const notes = path.join(root, 'notes'), papers = path.join(root, 'folder-docs')
  const db = openDb(notes)
  const note = (p: string, title: string, parts: [string, string][], key?: string): void => {
    const nid = Number(db.prepare('insert into notes(path, lpath, base, title, folder, mtime, size, hash) values (?, ?, ?, ?, ?, ?, 1, ?)').run(p, p.toLowerCase(), title.toLowerCase(), title, path.posix.dirname(p), NOW - 30 * DAY, '').lastInsertRowid)
    parts.forEach(([h, text], i) => {
      const c = Number(db.prepare('insert into chunks(note_id, ord, heading, line, text, thash) values (?, ?, ?, ?, ?, ?)').run(nid, i, h, i * 4 + 3, text, '').lastInsertRowid)
      db.prepare('insert into fts(rowid, title, aliases, headings, path, body) values (?, ?, ?, ?, ?, ?)').run(c, fold(title), '', fold(h), fold(p), fold(text))
    })
    if (key) answers.set(`note:${key}`, `note:${p}`)
  }
  for (const n of NOTES) note(n.path, n.title, n.parts, n.key)
  for (const w of NOTE_WORDS) for (let i = 0; i < 10; i++) note(`Misc/${w} ${i + 1}.md`, `${w} ${i + 1}`, [['Notes', pick(TELLS).replace(/\{\w+\}/g, 'garden')]])
  db.close()
  const dp = openDb(papers, undefined, false, 'papers.sqlite')
  dp.exec('create table if not exists places(id integer primary key, place text not null)')
  dp.prepare("insert into meta(key, value) values ('root', ?)").run(path.join(work, 'papers'))
  const ids = new Map<string, number>()
  for (const p of PAPERS) {
    let nid = ids.get(p.path)
    if (!nid) ids.set(p.path, (nid = Number(dp.prepare('insert into notes(path, lpath, base, title, folder, mtime, size, hash) values (?, ?, ?, ?, ?, ?, 1, ?)').run(p.path, p.path.toLowerCase(), path.basename(p.path, '.pdf').toLowerCase(), p.title, path.dirname(p.path), NOW - 90 * DAY, '').lastInsertRowid)))
    const c = Number(dp.prepare('insert into chunks(note_id, ord, heading, line, text, thash) values (?, ?, ?, ?, ?, ?)').run(nid, p.page, p.name, p.page, p.text, '').lastInsertRowid)
    dp.prepare('insert into places(id, place) values (?, ?)').run(c, JSON.stringify({ kind: 'page', n: p.page }))
    dp.prepare('insert into fts(rowid, title, aliases, headings, path, body) values (?, ?, ?, ?, ?, ?)').run(c, fold(p.title), '', fold(p.name), fold(p.path.replace(/[/.]/g, ' ')), fold(p.text))
    if (p.key) answers.set(`doc:${p.key}`, `doc:${p.path}#page=${p.page}`)
  }
  dp.close()
  const files = [...FILES, ...Array.from({ length: 1500 }, (_, i) => `src/${pick(['shop', 'admin', 'lib', 'mail'])}/${pick(['list', 'form', 'card', 'store', 'route', 'table', 'model', 'query'])}-${i}.ts`)]
  return { dir: data, chats, answers, project, files, notes, papers, messages, things }
}
