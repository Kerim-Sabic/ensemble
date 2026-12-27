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

const FIRST: Talk[] = [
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

const FIRST_NOTES: { key?: string; path: string; title: string; parts: [string, string][] }[] = [
  { key: 'guest-wifi', path: 'Home/Guests.md', title: 'Guests', parts: [['Wifi', 'The network for guests is called Lantern. The password stands on the card beside the door.'], ['Keys', 'The second key is with the neighbour.']] },
  { path: 'Home/Router.md', title: 'Router', parts: [['Setup', 'The wifi reaches the garden since the second box is there.']] },
  { key: 'sourdough', path: 'Kitchen/Sourdough.md', title: 'Sourdough', parts: [['Dough', 'Hydration 72 percent works best with our flour. Fold three times.'], ['Oven', 'Forty minutes, the first twenty with steam.']] },
  { path: 'Kitchen/Pancakes.md', title: 'Pancakes', parts: [['Recipe', 'Three eggs, a cup of milk, a cup of flour.']] },
  { key: 'tomatoes', path: 'Garden/Tomatoes.md', title: 'Tomatoes', parts: [['Sowing', 'Early March on the window sill, outside after the middle of May.']] },
  { path: 'Garden/Beds.md', title: 'Beds', parts: [['Plan', 'Beans beside corn, and the tomatoes along the wall.']] },
]
const NOTE_WORDS = ['Compost', 'Bike repair', 'Books to read', 'Piano practice', 'Board games', 'Car service', 'Insurance', 'First aid', 'Knitting', 'Bird list', 'Film list', 'Gift ideas', 'Coffee', 'Knots', 'Stars', 'Chess openings', 'Spanish words', 'Running shoes', 'Attic', 'Cellar']

const FIRST_PAPERS: { key?: string; path: string; title: string; name: string; page: number; text: string }[] = [
  { path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '1. Term', page: 1, text: 'The lease runs for five years from 1 May 2025.' },
  { key: 'lease-heating', path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '2. Heating', page: 2, text: 'The landlord services the boiler once a year. The tenant pays no more than 480 euros a year for it.' },
  { key: 'lease-notice', path: 'Contracts/Lease Mill Road.pdf', title: 'Lease of the workshop in Mill Road', name: '3. End of the lease', page: 3, text: 'Either side may end the lease with a notice period of nine months.' },
  { path: 'Contracts/Insurance.pdf', title: 'Insurance of the workshop', name: 'Costs', page: 1, text: 'The yearly costs are 640 euros, payable in January.' },
  { path: 'Contracts/Phone.pdf', title: 'Phone contract', name: 'Term', page: 1, text: 'The contract runs for 24 months and goes on by itself.' },
]

const FILES = ['src/shop/checkout.ts', 'src/shop/cart.ts', 'src/shop/checkout.test.ts', 'src/shop/prices.ts', 'tools/inventory.py', 'tools/export.py', 'data/inventory.csv', 'src/app.ts', 'README.md', 'package.json']

// ───────────── for the third set: words made of words, in both languages, with something close beside each ─────────────

const MORE_TALKS: Talk[] = [
  { title: 'Hausordnung', at: day(2026, 9, 21), said: [{ key: 'cellar-key', user: false, text: 'Der Schlüssel für den Keller hängt hinter der Tür im Flur.' }] },
  { title: 'Schlüsselanhänger', at: day(2026, 10, 9), said: [{ user: true, text: 'Zwanzig Anhänger aus Holz, was kostet das?' }] },
  { title: 'Papiere 2025', at: day(2026, 2, 5), things: [{ key: 'heating-bill', kind: 'document', title: 'Rechnung der Heizung', file: 'papiere/heizung-25.pdf', at: day(2026, 2, 5) }, { kind: 'document', title: 'Rechnung für das Wasser', file: 'papiere/wasser-25.pdf', at: day(2026, 2, 5) }] },
  { title: 'Bello zieht ein', at: day(2026, 7, 27), said: [{ key: 'dog-insurance', user: false, text: 'Die Versicherung für den Hund kostet 84 Euro im Jahr, bis zu fünf Millionen.' }] },
  { title: 'Versicherung vom Auto', at: day(2026, 11, 9), said: [{ user: true, text: 'Welche Versicherung ist die günstigste?' }] },
  { title: 'Before the winter', at: day(2026, 9, 30), said: [{ key: 'fence', user: true, text: 'The fence in the garden has to be painted before it gets cold. How much paint for 22 metres?' }] },
  { title: 'Garden party', at: day(2026, 6, 28), said: [{ user: true, text: 'Thirty guests, half of them children.' }] },
  { title: 'Kleine Reparaturen', at: day(2026, 10, 19), said: [{ key: 'lamp', user: true, text: 'Die Lampe im Wohnzimmer flackert, seit wir die neue Birne haben.' }] },
  { title: 'Lampen für das Büro', at: day(2026, 11, 12), said: [{ user: true, text: 'Sechs Lampen, warmes Licht.' }] },
  { title: 'Übergabe', at: day(2026, 8, 31), said: [{ key: 'power-meter', user: true, text: 'Der Zähler für den Strom steht auf 48210, bitte ins Protokoll.' }] },
  { title: 'Stromausfall', at: day(2026, 11, 14), said: [{ user: true, text: 'Seit acht Uhr ist alles dunkel.' }] },
  { title: 'Visit in Hamburg', at: day(2026, 10, 23), said: [{ key: 'train-ticket', user: false, text: 'The train ticket is booked: coach 7, seat 41, leaving at 9:06.' }] },
  { title: 'Karte der Wanderwege', at: day(2026, 8, 25), said: [{ user: true, text: 'Zeichne die drei Wege in eine Karte.' }] },
  { title: 'Room for Mika', at: day(2026, 9, 12), said: [{ key: 'bookshelf', user: true, text: 'The shelf for the books must not be wider than 180, there is a socket.' }] },
  { title: 'Bookshop reading', at: day(2026, 11, 6), said: [{ user: true, text: 'Forty chairs and a microphone.' }] },
  { title: 'Letter to the town', at: day(2026, 8, 17), said: [{ key: 'parking-ticket', user: true, text: 'I got a ticket for parking in Mill Road, 25 euros, but the sign was hidden by a tree.' }] },
  { title: 'Papers for the journey', at: day(2026, 3, 30), said: [{ key: 'passport-photo', user: false, text: 'The photo for the passport has to be 35 by 45 millimetres, without a smile.' }] },
  { title: 'Photo of the team', at: day(2026, 11, 18), said: [{ user: true, text: 'Everyone in the yard at noon, please.' }] },
  { title: 'Things for school', at: day(2026, 8, 28), said: [{ key: 'raincoat', user: true, text: 'Jo needs a coat for the rain, size 128, and boots.' }] },
  { title: 'Safety in the house', at: day(2026, 10, 12), said: [{ key: 'fire-alarm', user: false, text: 'The alarm for fire is tested every first Thursday, at ten.' }] },
  { title: 'Meter readings', at: day(2026, 1, 4), said: [{ key: 'water-meter', user: true, text: 'The meter for the water says 318, last year it was 262.' }, { user: true, text: 'The one for gas says 9120.' }] },
  { title: 'Water in the cellar', at: day(2026, 11, 21), said: [{ user: true, text: 'Two centimetres since the rain, whom do I call?' }] },
  { title: 'Club shirts', at: day(2026, 5, 27), things: [{ key: 'shirts', kind: 'picture', title: 'Shirts, screen print in two colours', file: 'club/shirts.png', at: day(2026, 5, 27) }, { kind: 'picture', title: 'Shirts, embroidered', file: 'club/shirts-2.png', at: day(2026, 5, 28) }] },
  { title: 'Summer at the hotel', at: day(2026, 6, 15), things: [{ key: 'pool-rules', kind: 'document', title: 'Rules for the pool', file: 'hotel/pool.docx', at: day(2026, 6, 15), note: 'Swimming from seven to nine' }, { kind: 'document', title: 'Rules for the sauna', file: 'hotel/sauna.docx', at: day(2026, 6, 15) }] },
  { title: 'Evening out', at: day(2026, 10, 17), said: [{ key: 'babysitter', user: true, text: 'Write it down for Kim: the number of the baby sitter is on the fridge, she comes at six.' }] },
  // For the ten that are run once.
  { title: 'Haus am See', at: day(2026, 7, 14), said: [{ key: 'roof-window', user: true, text: 'Das Fenster im Dach ist undicht, bei Regen steht eine Pfütze im Flur.' }] },
  { title: 'Fenster putzen', at: day(2026, 11, 3), said: [{ user: true, text: 'Wie oft im Jahr macht man das?' }] },
  { title: 'Winter is coming', at: day(2026, 10, 25), said: [{ key: 'winter-tyres', user: true, text: 'The tyres for the winter are in the shed, the garage needs them on the ninth.' }] },
  { title: 'Kinder und Bücher', at: day(2026, 6, 4), things: [{ key: 'colouring', kind: 'picture', title: 'Ein Buch zum Malen für Kinder', file: 'kinder/malen.png', at: day(2026, 6, 4) }] },
  { title: 'Buch über Vögel', at: day(2026, 9, 6), said: [{ user: true, text: 'Kapitel eins handelt von Amseln.' }] },
  { title: 'Club room', at: day(2026, 8, 7), said: [{ key: 'door-lock', user: false, text: 'The lock of the door sticks in the cold, a little graphite helps.' }] },
  { title: 'Doors open at seven', at: day(2026, 10, 2), said: [{ user: true, text: 'Write the invitation for the evening.' }] },
  { title: 'Arztbesuch', at: day(2026, 5, 12), said: [{ key: 'back-pain', user: true, text: 'Seit zwei Wochen habe ich Schmerzen im Rücken, vor allem morgens.' }] },
]
const MORE_NOTES: typeof FIRST_NOTES = [
  { key: 'birthday-cake', path: 'Kitchen/Cake for a birthday.md', title: 'Cake for a birthday', parts: [['Dough', 'Four eggs, and let it cool before the cream goes on.']] },
  { key: 'apple-cake', path: 'Kitchen/Apple cake.md', title: 'Apple cake', parts: [['Recipe', 'Six sour apples, cinnamon, fifty minutes.']] },
  { key: 'potato-soup', path: 'Kitchen/Soup with potatoes.md', title: 'Soup with potatoes', parts: [['Recipe', 'A leek, a carrot, and a little nutmeg at the end.']] },
  { path: 'Kitchen/Soup with lentils.md', title: 'Soup with lentils', parts: [['Recipe', 'Soak them for an hour.']] },
]
const MORE_PAPERS: typeof FIRST_PAPERS = [
  { key: 'garage', path: 'Contracts/Garage.pdf', title: 'Rental contract', name: 'Garage 14', page: 1, text: 'The garage is rented from 1 March for 70 euros a month.' },
  { path: 'Contracts/Cottage.pdf', title: 'Cottage by the lake', name: '1. Stay', page: 1, text: 'The guests stay from Saturday to Saturday.' },
  { key: 'cottage', path: 'Contracts/Cottage.pdf', title: 'Cottage by the lake', name: '2. Money', page: 2, text: 'The deposit of 300 euros is paid back within two weeks.' },
]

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

export interface World { dir: string; chats: { id: string; title: string; cwd: string; updatedAt: number; snippet: string }[]; answers: Map<string, string>; sheets: Map<string, string[][]>; project: string; files: string[]; notes: string; papers: string; messages: number; things: number }

/** Writes it all under `root`, as the app would keep it, and says what each planted thing is called there. */
export function makeWorld(root: string, size = { messages: 5000, things: 800, chats: 250 }, more = false): World {
  // `more`: the things the third set of searches is after stand in it too. Without them it is the world the first forty were written for.
  const TALKS = more ? [...FIRST, ...MORE_TALKS] : FIRST, NOTES = more ? [...FIRST_NOTES, ...MORE_NOTES] : FIRST_NOTES, PAPERS = more ? [...FIRST_PAPERS, ...MORE_PAPERS] : FIRST_PAPERS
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
  // The same documents as pages, for whoever wants them as files.
  const sheets = new Map<string, string[][]>()
  for (const p of PAPERS) sheets.set(p.path, [...(sheets.get(p.path) || []), [...(p.page === 1 ? [p.title] : []), p.name, ...p.text.split(/(?<=\.) /)]])
  return { dir: data, chats, answers, sheets, project, files, notes, papers, messages, things }
}
