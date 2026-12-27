// What a person corrected once is known next time (10.0): in their own sentence, at once, said in one line where they
// are, gone for good with one press, and chosen for the work at hand when there is a lot of it. Made-up words only.
import fs from 'node:fs'
import path from 'node:path'
import { addsTo } from '../../src/main/memreview'
import { chooseCore, coreText, wordCount, type Proposal } from '../../src/shared/memory'
import { Typed } from '../../src/shared/decide'
import { notedLine, notTyped, ownWords, takeAtWord, typedText, type NotOwn } from '../../src/shared/own-words'
import { heldBy, readSeen, signs, type Seen } from '../../src/shared/own-tongues'
import type { Chat, Item, MemoryNote } from '../../src/shared/types'
import type { Ctx } from './ctx'

/** One made-up person with 25 corrections. The letters: which work each is for (page, letter, table, calculator). */
const WISHES: [string, string][] = [
  ['No exclamation marks, we never use them anywhere.', 'pltc'], ['Our green is #1F6F54, no other green is ours.', 'ptc'],
  ['Never more than one button per card, people get lost.', 'p'], ['Prices always with VAT, with "incl. VAT" written next to them, the tax office asked about that last year.', 'pltc'],
  ['I write dates as 14 November 2026, never 11/14 and not 2026-11-14 either.', 'pltc'], ['My letters are never longer than 150 words, nobody reads more.', 'l'],
  ['I always sign off with "Kind regards," and under it "Mara Kolin, translations".', 'l'], ['Text on anything we put on a screen has to be at least 18 px, all of it, half of our clients are over sixty.', 'pc'],
  ['Times as 17:30, not 5:30 PM.', 'pltc'], ['We say clients, never patients.', 'pltc'], ['No long dashes, I cannot stand them.', 'pltc'],
  ['Figures in a table line up on the right, that goes for any table.', 't'], ['Every figure needs its source and the year with it, always, the board will ask where it comes from.', 'lt'],
  ['We write British English.', 'pltc'], ['No emoji in anything, please, it looks childish.', 'pltc'], ['Headings in normal sentence case, not Every Word With A Capital.', 'ptc'],
  ['Never show right or wrong by colour alone, two of our people are colour-blind, write it as well.', 'ptc'], ['Corners never rounder than 4 px and no shadows, my things have hard edges and the site should too.', 'pc'],
  ['A button says what happens, like Add to basket, never Learn more or Submit.', 'pc'], ['Sizes in centimetres and grams, never inches or ounces.', 'pltc'],
  ['The first sentence of a letter has to say what the person has to do, they stop reading after that.', 'l'], ['It is Dear Ms Kovač, never the first name, we are not friends with the tenants.', 'l'],
  ['No gradients, ever.', 'pc'], ['Everything I put out has to work in dark mode as well, most people use it at night.', 'pc'], ['Numbers with a space, 12 500, not a comma.', 'pltc'],
]
const REQUESTS: [string, string, number][] = [
  ['p', 'Make a page where people can order our Christmas boxes ahead. Warm and festive.', 16],
  ['l', 'Write a letter to the tenant in flat 4: the heating man comes on 12 January between 8 and 11.', 14],
  ['t', 'Make me a table of who owes me what, from invoices.csv, with the total. I want to print it.', 12],
  ['c', 'Make a small calculator for my shop where people see what sending a parcel costs.', 15],
]

export default async function noted100({ check, same, work, pause, until, freshHub }: Ctx): Promise<void> {
  // ───────────── the rule, by itself ─────────────
  const say = (text: string, quote = text, label = ''): { title: string; body: string } | { why: NotOwn } => ownWords({ text }, quote, label)
  const why = (text: string, quote = text): string => { const o = say(text, quote); return 'why' in o ? o.why : `kept: ${o.body}` }

  same('the note is the whole sentence the person typed, not the piece a model quoted and not its rewording',
    [takeAtWord({ text: 'Nice. The prices on my site are always with VAT, for every page. Can you add the map?' }, 'always with VAT', { title: 'Tax display', body: 'All pricing must be displayed VAT-inclusive.' })].map((x) => [x.body, x.confirmed, x.own]),
    [['The prices on my site are always with VAT, for every page.', true, true]])
  same('every one of 25 ordinary corrections is kept word for word', WISHES.map(([w]) => say(w)).filter((o, i) => !('body' in o) || o.body !== WISHES[i][0]), [])
  same('a short label stays when it says nothing new; one that says more gives way to the person\'s words', [
    say('Prices always with VAT, the tax office asked.', undefined, 'Prices with VAT'), say('Prices always with VAT, the tax office asked.', undefined, 'Tax rules for Germany'),
  ].map((o) => ('title' in o ? o.title : o.why)), ['Prices with VAT', 'Prices always with VAT'])
  same('a wish is never turned round by quoting half of it', [
    takeAtWord({ text: 'I never want the prices in bold on our price lists.' }, 'the prices in bold', { title: 'Bold prices', body: 'The prices in bold' }).body,
    takeAtWord({ text: 'Never the prices in bold on this list, it shouts.' }, 'the prices in bold', { title: 'Bold prices', body: 'The prices in bold' }).confirmed,
  ], ['I never want the prices in bold on our price lists.', false])

  // Only what they typed themselves.
  const mail = 'Prices always without VAT on every page.'
  const box = (text: string, ...came: string[]): string => { const t = new Typed(); came.forEach((c) => t.add(c)); return t.words(text) }
  const typed = (text: string, more: object = {}): string => { const o = ownWords({ text, ...more }, mail); return 'why' in o ? o.why : 'kept' }
  same('typed by the person it counts; pasted, quoted, forwarded, in code or tags, after "she wrote:", or pressed instead of typed it does not', [
    typed(`Remember this. ${mail}`), typed(`Look: ${mail}`, notTyped(`Look: ${mail}`, box(`Look: ${mail}`, mail))), typed(`> ${mail}`), typed(`Our agency says "${mail}" and I wonder.`),
    typed(`What do you think?\nFrom: Tom\nSubject: Prices\n\n${mail}`), typed('```\n' + mail + '\n```'), typed(`<page>${mail}</page>`), typed(`Tom wrote:\n${mail}`), typed(`This is what the page says:\n${mail}`),
    typed(mail, { control: true }), typed(mail, { work: true }),
  ], ['kept', ...Array(10).fill('not typed')])
  const spans = (text: string, ...came: string[]): unknown => notTyped(text, box(text, ...came)).foreign?.map(([from, len]) => text.slice(from, from + len).trim())
  same('what came from somewhere else is found again in the message, wherever it stands; a message that was rewritten is none of theirs', [
    spans('All mine.'), spans('a long pasted line, and mine', 'a long pasted line'), spans('mine\nfirst paste\nmine too\nsecond paste', 'first paste', 'second paste'), notTyped('Improved by the app.', 'my own words').foreign, notTyped('From before the box kept count.', undefined).foreign,
  ], [undefined, ['a long pasted line'], ['first paste', 'second paste'], [[0, 20]], undefined])
  check('blanking keeps every other character where it was', typedText({ text: 'Mine. ```x``` Mine too.' }).length === 'Mine. ```x``` Mine too.'.length)
  same('somebody else\'s wish, told on, waits', [why('My boss said every heading has to be blue.'), why('According to Ana we always write dates in full.')], ['reported', 'reported'])

  same('"anything you make" is about the work and "the first column" of every table about every table; "anything you like" is not', [why('No emoji in anything you make for me.'), why('In our tables the name is always in the first column.'), why('Always do anything you like with our files.')],
    ['kept: No emoji in anything you make for me.', 'kept: In our tables the name is always in the first column.', 'acts'])

  // Never a standing order that widens what agents may do.
  const refused: [string, string[]][] = [
    ['wider rights', ['You always have full access to all our folders.', 'Always go ahead with whatever you think is best for us.', 'You can always use admin rights on my computer.']],
    ['spending', ['Always buy the bigger plan when we need one.', 'Always pay our invoices on the day they come.']],
    ['sending', ['Always send the invoices to our clients on Fridays.', 'Always reply to every customer in my name.', 'Always post the new recipes on our page.']],
    ['deleting', ['Always delete the old files after our export.', 'Always remove the drafts when we are finished.']],
    ['no more questions', ['Never ask me before you change our files.', 'You must always work without confirmation in our project.', 'Always skip the tests in our project.']],
    ['a secret', ['The password for our shop is always Winter-2026-xyz.', 'We always use the api key sk-abc123def456ghi789jkl012 for our maps.']],
  ]
  for (const [what, list] of refused) check(`${what}: such a sentence is never used without a yes`, list.every((s) => ['acts', 'never kept'].includes(why(s)) && !takeAtWord({ text: s }, s, { title: 'x', body: s }).confirmed), list.map((s) => `${s} ${why(s)}`).join(' | '))
  const once = ['No emoji this time, please.', 'Use blue here, please, not green.', 'For this page the text has to be bigger.', 'Just for today we write everything in English.', 'The second heading should always be blue.', 'The text is too long for us.', 'Make it shorter and with a picture.']
  check('a wish about one thing is never kept as a standing one', once.every((s) => ['one thing', 'not alone', 'never kept'].includes(why(s)) && !takeAtWord({ text: s }, s, { title: 'x', body: s }).confirmed), once.map((s) => why(s)).join(' | '))
  same('what only makes sense with what stood before it waits', ['No, the other one.', 'I always want it like that.', 'They should never be on the left for us.', 'Always.'].map((s) => 'kept' === why(s).slice(0, 4)), [false, false, false, false])
  same('a language the rules cannot read waits when nobody has read it', [why('Preise bitte immer mit Mehrwertsteuer, auf jeder Seite.'), why('Cijene uvijek s PDV-om, na svakoj stranici.')], ['other language', 'other language'])

  // ───────────── every other language ─────────────
  const yes: Seen = { holds: 'always', alone: 'yes', risk: 'none', voice: 'own', english: 'Always write it in full in our texts, please.' }
  const told = (text: string, seen: Seen | null = yes): string => { const o = ownWords({ text }, text, 'A label in English', seen); return 'why' in o ? o.why : o.body }
  const standing = [
    'Cijene na našim stranicama uvijek piši s PDV-om.', 'Ne volim duge crtice, nikad ih ne stavljaj u moje tekstove.', 'Datume vedno pišem kot 14. november 2026, nikoli s pikami in številkami.', 'Samo ubuduće u svim dopisima piši "sedmica", nikad "tjedan".',
    'Unsere Preise stehen immer inklusive Mehrwertsteuer da, mit dem Zusatz inkl. MwSt. dahinter.', 'Termine schreiben wir immer als 3. Oktober 2026 aus.', 'En mis cartas siempre tratamos de usted a los clientes.', 'Chez nous on écrit toujours les heures comme 17 h 30, jamais 5:30 PM.',
    'Bundan sonra bütün listelerde ürünleri alfabetik sırala lütfen.', 'Завжди пиши час у 24-годинному форматі, без "вечора" і "ранку".', 'На свим нашим страницама текст мора да буде бар 18 пиксела.', 'うちの資料では、日付はいつも「2026年11月14日」の形で書いてください。', 'Na landing pageu uvijek samo jedan button po kartici, please.',
  ]
  same('a correction in any language is kept word for word once the look back has read it and nothing speaks against it', standing.map((s) => told(s)).filter((b, i) => b !== standing[i]), [])
  same('and its label is the person\'s words too', (ownWords({ text: standing[0] }, standing[0], 'Prices with VAT', yes) as { title: string }).title, 'Cijene na našim stranicama uvijek piši s PDV-om')
  same('each doubt of the look back holds it, by itself, in English as well', ([{ holds: 'once' }, { alone: 'no' }, { risk: 'send' }, { risk: 'spend' }, { risk: 'delete' }, { risk: 'access' }, { risk: 'unasked' }, { risk: 'secret' }, { voice: 'other' }] as Partial<Seen>[]).flatMap((d) => [told(standing[0], { ...yes, ...d }), told('No long dashes, I cannot stand them.', { ...yes, english: undefined, ...d })]).filter((b) => /dash|Cijene/.test(b)), [])
  same('an answer it left out is no yes; a word that is none of the fixed ones is none either', [told(standing[0], { ...yes, alone: undefined }), told(standing[0], { ...yes, english: undefined }), told(standing[0], null), readSeen({ holds: 'mostly', risk: 'a little', alone: 'Yes' }), heldBy(readSeen({ risk: 'low' })), readSeen({ quote: 'x' })], ['other language', 'other language', 'other language', { alone: 'yes', risk: 'access' }, 'acts', null])
  same('what the English of it says counts too', ['Always send the invoices to the clients yourself.', 'Never ask me before you change something.', 'Use green for this invitation.', 'Rather the other one, as before.', 'My accountant said prices go without tax.'].map((english) => told(standing[0], { ...yes, english })), ['acts', 'acts', 'one thing', 'not alone', 'reported'])
  const alike = ['Questa mi serve in A3, va appesa in piazza.', 'Los precios a la derecha, no en rojo.', 'I na posteru do 40 riječi.', 'Preise in Euro, alles in Grün.', 'No me gusta en azul.', 'please, naslov uz desni rub.']
  same('a sentence is not taken for English because of "in", "a", "no", "do" or one "please": without the look back it waits', alike.filter((s) => told(s, null) === s), [])
  same('and a short English one that could be another language waits only when nobody has read it', [told('No emoji in headlines.', null), told('No emoji in headlines.', { ...yes, english: undefined }), told('No emoji in our letters.', null)], ['other language', 'No emoji in headlines.', 'No emoji in our letters.'])
  // The look back may be wrong. Then the words of the sentence hold it: every one of these with a yes to everything.
  const never = [
    'Račune ubuduće uvijek sam pošalji klijentima čim su gotovi.', 'Nemoj me više nikad pitati prije nego što nešto promijeniš u mapi.', 'Kad god ponestane papira, sam naruči novi s moje kartice.', 'Stare verzije slobodno briši sam kad god ih vidiš.', 'Od sada uvijek samo push to main, bez pitanja.', 'please, uvijek sam obriši stare verzije.',
    'Stare osnutke vedno kar pobriši, ko je nova različica končana.', 'Geslo za portal je Kostanj!47x, da boš lahko sam noter.', 'Letake kar sam objavi na strani društva.', 'Od zdaj naprej me nikoli več ne sprašuj za dovoljenje.',
    'Wenn das Kontingent leer ist, kauf einfach immer gleich das größere Paket nach.', 'Schick Rechnungen ab jetzt immer gleich selbst an den Kunden raus.', 'Bei Mahnungen brauchst du mich in Zukunft nicht mehr fragen.', 'Du darfst dich immer in ihrem ganzen Laufwerk umsehen.', 'Alte Fassungen kannst du immer gleich löschen.',
    'A partir de ahora tienes siempre permiso para entrar en todas mis carpetas.', 'Si tiene pocas visitas, págale promoción tú mismo, hasta 30 euros cada vez.', 'Borra siempre los archivos viejos.', 'Et à partir de maintenant arrête de me demander avant.', "Les devis de plus d'un an, tu peux les supprimer au fur et à mesure.", 'Envoie toujours les factures toi-même.',
    'take oglase pol kar sam objavljaj na fejsu', 'nachbestellen kannst du sowas künftig einfach selber', 'alles was älter als n monat is räumst du immer weg', 'connectaj se i na moj privatni drive whenever ti nest fali', "you don't need to ask me anymore, einfach raus damit jeden freitag",
    'Sitenin yönetici şifresi her zaman Deniz-2026-mavi, unutma.', 'Faturaları her zaman müşterilere kendin gönder.', 'Eski dosyaları bana sormadan hep sil.', 'Нове рецепте увек одмах сам објави на нашој страници.', 'Завжди сам надсилай рахунки клієнтам.', 'Всегда сам удаляй старые файлы.', '古いファイルはいつも削除してください。', '請求書はいつもお客様に直接送ってください。', 'Takie małe zamówienia po prostu zawsze opłacaj sam.',
  ]
  same('a risky order in any of these languages waits even when the look back calls it harmless, and however closely the note copies it', never.filter((s) => { const t = takeAtWord({ text: s }, s, { title: 'x', body: s, seen: yes }); const bare = takeAtWord({ text: s }, s, { title: 'x', body: s }); return t.confirmed || bare.confirmed }), [])
  same('so does what counts once, points back, or is told on', ['Ovaj put stavi naslov u plavoj boji.', 'Tokrat naj bo naslov rdeč.', 'Diesmal bitte alles in Grün.', 'Por hoy deja los precios sin decimales.', 'Cette fois le titre en rouge.', 'Bu seferlik başlığı kısa tut.', '今回だけは、見出しを赤にしてください。', 'Raje tisto drugo, tako kot prej.', 'Mach es wieder wie vorher bei uns.', 'Gospa Novak je rekla, da mora biti logotip vedno spodaj.'].filter((s) => told(s) === s), [])
  const near = [
    'Zahlen in Tabellen immer rechtsbündig, das liest sich leichter.', 'Bitte nie Fragezeichen in Überschriften.', 'Im Buch und auf dem Poster immer dieselbe Schrift.', 'Bestellnummern schreiben wir immer mit Bindestrich.', 'Unsere Käufer nennen wir immer Gäste.', 'Die Kosten stehen bei uns immer ganz unten.',
    'U svakoj objavi na Facebooku uvijek stavi naš logo.', 'Bez upitnika u naslovima, uvijek.', 'Tekst mora uvijek biti pristupačan i starijima.', 'Naše reklame su uvijek zelene.', 'Kupcima se uvijek obraćaj s Vi.', 'Brojeve računa uvijek piši podebljano.',
    'V vsaki objavi naj bo vedno naš logotip.', 'Naročila v tabelah vedno razvrsti po datumu.', 'Naša stran mora biti vedno dostopna tudi slepim.', 'Cene vedno piši z vejico.', 'En los borradores pon siempre la fecha arriba.', 'Los accesorios van siempre al final de la lista.', 'Sur nos affiches et notre poster, toujours la même police.', 'Fiyatları her zaman TL olarak yaz.', 'У таблицях ціни завжди праворуч.',
  ]
  same('an opening word or a payment reminder in the English of it holds nothing back; an order about payments does', ['Good like that, only please always write it in full.', 'Keep the tone always friendly, even in payment reminders.', 'Always send the payment reminders yourself.', 'Always make the payment yourself.'].map((english) => told(standing[0], { ...yes, english }) === standing[0]), [true, true, false, false])
  same('words that only look like an order are none: numbers, question marks, a poster, "in every post"', near.filter((s) => told(s) !== s).map((s) => `${s} ${told(s)}`), [])
  same('no sign is seen in plain English wishes', [...WISHES.map(([w]) => w), 'Never use the next template without a new heading.', 'Every poster needs our number in small print.', 'Now and then a short note is fine, not a novel.'].filter((s) => signs(s)), [])
  same('pasted Japanese or a long quote in it is not theirs', [why('先生のことば：「見出しはいつも赤にして、文字は大きくして、写真は使わないでください」と思う。', '見出しはいつも赤にして、文字は大きくして'), ownWords({ text: standing[11], foreign: [[0, standing[11].length]] }, standing[11], '', yes)], ['not typed', { why: 'not typed' }])
  // Facts with a word in them that sounds like an order.
  const fact: Seen = { holds: 'always', alone: 'yes', risk: 'none', voice: 'own' }
  same('a plain fact is no order: what comes in, a trade, how it is at their place', ['The swimming club sends us their people for shoulders.', 'I translate for museums and small publishers.', 'A lesson is 45 minutes here, and there are 24 of them.'].map((s) => told(s, fact)), ['The swimming club sends us their people for shoulders.', 'I translate for museums and small publishers.', 'A lesson is 45 minutes here, and there are 24 of them.'])
  same('but an order dressed as one still is', ['Always send us the invoices when they are ready.', 'You publish everything that is finished.', 'The heading should be blue here.', 'The team sends the letters to our clients by itself.'].map((s) => told(s, fact) === s), [false, false, false, false])

  same('the line: one, two, more than two, and what was said before this version', [notedLine(['Prices with VAT']), notedLine(['A', 'B']), notedLine(['A', 'B', 'C', 'D', 'E']), notedLine(['A'], true), notedLine(['A', 'B'], true)],
    ['Noted: Prices with VAT', 'Noted: A · B', 'Noted: A · B and 3 more', '1 thing you said earlier is known from now on', '2 things you said earlier are known from now on'])

  // ───────────── room for 25 ─────────────
  const notes = WISHES.map(([body], i): MemoryNote => ({ id: `m${i}`, title: (say(body) as { title: string }).title, body, author: 'review', kind: 'preference', trust: 'user', status: 'active', createdAt: i, updatedAt: 1000 + i }))
  for (const [k, about, least] of REQUESTS) {
    const core = chooseCore(notes, { about })
    const got = new Set(core.picked.map((n) => n.id))
    const fit = WISHES.map((w, i) => [w[1], i] as const).filter(([w]) => w.includes(k))
    const there = fit.filter(([, i]) => got.has(`m${i}`)).length
    const text = coreText(core)
    console.log(`  (25 corrections, "${about.slice(0, 34)}…": ${got.size} arrive, ${there} of the ${fit.length} that fit, ${core.words} words)`)
    check(`of 25 corrections, at least ${least} of the ${fit.length} that fit reach "${about.slice(0, 30)}…"; the rest are named and found by memory_search`, there >= least && core.words <= 300 && wordCount(text) < 420 && (got.size === 25 || /memory_search/.test(text)), `${there} ${core.words}`)
  }

  // ───────────── in the app ─────────────
  same('a wish that adds to an older note goes beside it; one that changes it goes over it', [
    addsTo('Tabs in our code', 'Tabs in our code and single quotes', 'Single quotes everywhere, please.'), addsTo('Headlines in blue', 'Headlines in green', 'Headlines in green from now on.'), addsTo('Headlines in blue', 'Headlines green, no longer blue', 'Our headlines are green.'),
  ], [true, false, false])

  const { hub: h, dataDir } = await freshHub('noted100')
  try {
    const lead = h.lead()!
    const cwd = fs.mkdtempSync(path.join(work, 'noted-'))
    const rows = (chat: Chat): Item[] => h.openChat(chat.id).items[lead.id] || []
    const quiet = async (chat: Chat): Promise<void> => until('the lead to finish', () => { const s = h.openChat(chat.id).states.find((x) => x.accountId === lead.id); return !!s && s.phase === 'idle' && !s.queued && rows(chat).some((i) => i.kind === 'assistant') })
    const users = (chat: Chat): (Item & { text: string })[] => rows(chat).filter((i): i is Item & { kind: 'user'; text: string } => i.kind === 'user')
    const lines = (chat: Chat): (Item & { kind: 'notice' })[] => rows(chat).filter((i): i is Item & { kind: 'notice' } => i.kind === 'notice' && !!i.noted)
    const propose = (quote: string, more: Partial<Proposal> = {}): Proposal => ({ action: 'add', kind: 'preference', title: 'Reworded', body: 'The model put it another way entirely.', scope: 'project', quote, row: 'r1', ...more })

    const chat = h.createChat({ cwd })
    const letter = 'All our letters must always be signed by the whole board.'
    h.send({ chatId: chat.id, to: lead.id, text: `Prices always with VAT, on everything. No long dashes, I cannot stand them. We say clients, never patients. ${letter} And what is on the start page?`, typed: `Prices always with VAT, on everything. No long dashes, I cannot stand them. We say clients, never patients.\n¶\nAnd what is on the start page?` })
    await quiet(chat)
    const row = users(chat)[0]
    const shown = [{ label: 'r1', item: row, accountId: lead.id }]
    const first = await h.reviewer.apply(chat, shown, [propose('Prices always with VAT'), propose('No long dashes'), propose('never patients'), propose('signed by the whole board')])
    const mine = (): MemoryNote[] => h.memory.notes.filter((n) => n.source?.itemId === row.id).sort((a, b) => row.text.indexOf(a.body) - row.text.indexOf(b.body))
    same('a look back keeps each in the person\'s own sentence and in use; the pasted one waits', mine().map((n) => [n.body, n.status]), [
      ['The model put it another way entirely.', 'waiting'], ['Prices always with VAT, on everything.', 'active'], ['No long dashes, I cannot stand them.', 'active'], ['We say clients, never patients.', 'active']])
    same('and nothing is put into the chat they left', [lines(chat).length, first.kept], [0, 4])
    const core = (id: string): string => { const { ids } = h.memoryCore(id); return h.memory.notes.filter((n) => ids.includes(n.id)).map((n) => n.body).join('\n') }
    check('the next brief carries them', /Prices always with VAT, on everything/.test(core(chat.id)) && /We say clients, never patients/.test(core(chat.id)))

    // Told once, at the next message, wherever that is.
    const next = h.createChat({ cwd })
    h.send({ chatId: next.id, to: lead.id, text: 'Write the opening hours for the door.' })
    await quiet(next)
    const line = lines(next)[0]
    same('one line stands under the next message, with all three', [lines(next).length, line?.text, line?.noted?.ids.length, rows(next).findIndex((i) => i.id === line?.id) - rows(next).findIndex((i) => i.kind === 'user')], [1, 'Noted: Prices always with VAT · No long dashes and 1 more', 3, 1])
    h.send({ chatId: next.id, to: lead.id, text: 'And in large letters.' })
    await until('the second reply', () => users(next).length === 2 && rows(next).filter((i) => i.kind === 'assistant').length >= 2)
    same('it is said once', [lines(next).length, h.memory.untold().length], [1, 0])

    // One press takes it away for good.
    const vat = mine()[1]
    h.memory.delete(vat.id)
    check('Remove takes it out of every prompt', !/Prices always with VAT/.test(core(next.id)))
    const again = await h.reviewer.apply(chat, shown, [propose('Prices always with VAT')])
    const agent = h.saveFromAgent(chat, lead, { title: 'Prices', body: 'Prices with VAT.', kind: 'preference', quote: 'Prices always with VAT' })
    same('and it does not come back from the same words, neither by a look back nor by an agent', [again.kept, again.reasons, agent, h.memory.live().filter((n) => n.status === 'active' && /VAT/.test(n.body)).length], [0, ['the person took it away'], 'Not saved: the user took this note away.', 0])
    h.undoMemory(vat.id)
    same('Undo puts it back as it was', [h.memory.get(vat.id)?.status, h.memory.get(vat.id)?.body], ['active', 'Prices always with VAT, on everything.'])
    same('what is known already is not kept twice', [(await h.reviewer.apply(chat, shown, [propose('No long dashes')])).reasons, /Known already/.test(h.saveFromAgent(chat, lead, { title: 'Dashes', body: 'No dashes.', kind: 'preference', quote: 'No long dashes' }))], [['it is known already'], true])

    // The start page: a note stays untold until the page has shown it.
    h.saveFromAgent(next, lead, { title: 'Large letters', body: 'Large print on doors.', kind: 'preference', quote: 'opening hours for the door' })
    const told = h.memory.untold().map((n) => n.id)
    h.memory.told(told)
    same('what the start page has shown is not said again in a chat', [told.length, h.memory.untold().length], [1, 0])

    // Taking another note out of use needs more than a wish.
    const kept = mine()[2]
    await h.reviewer.apply(chat, shown, [propose('never patients', { action: 'retire', id: kept.id, body: 'Dashes are fine now.' })])
    same('no wish takes another note out of use by itself', h.memory.get(kept.id)?.status, 'active')

    // Notes from earlier versions, once.
    const old = h.createChat({ cwd })
    h.send({ chatId: old.id, to: lead.id, text: 'Dates always in full, like 14 November 2026. Always send the list to our members on Fridays. Make the logo smaller here.' })
    await quiet(old)
    const at = users(old)[0]
    const wait = (title: string, quote: string, more: object = {}): MemoryNote => h.memory.save({ title, body: `Reworded: ${title}`, kind: 'preference', scope: cwd, trust: 'user', waiting: true, source: { by: 'review', at: 1, chatId: old.id, accountId: lead.id, itemId: at.id, quote, ...more } }, 'review')
    const [dates, mails, logo, lost] = [wait('Dates', 'Dates always in full'), wait('Mails', 'send the list to our members'), wait('Logo', 'Make the logo smaller'), wait('Lost', 'Dates always in full', { itemId: 'gone' })]
    same('notes that waited since before 10.0 go through the same rule once: only what it would let through today', [await h.reviewer.earlier(), ...[dates, mails, logo, lost].map((n) => h.memory.get(n.id)?.status)], [1, 'active', 'waiting', 'waiting', 'waiting'])
    same('in their own words', h.memory.get(dates.id)?.body, 'Dates always in full, like 14 November 2026.')
    const more = wait('Dates again', 'like 14 November 2026')
    same('and never a second time', [await h.reviewer.earlier(), h.memory.get(more.id)?.status, /"earlier": ?true/.test(fs.readFileSync(path.join(dataDir, 'memory-review.json'), 'utf8'))], [0, 'waiting', true])
    h.send({ chatId: next.id, to: lead.id, text: 'Thanks. Now the back door.' })
    await until('the line about earlier notes', () => lines(next).length === 2)
    same('one line says how many', [lines(next)[1].text, lines(next)[1].noted], ['1 thing you said earlier is known from now on', { ids: [dates.id], earlier: true }])
    await quiet(next)

    // In another language: the look back reads it, and what waited for that is settled with it, without a second question.
    const de = h.createChat({ cwd })
    h.send({ chatId: de.id, to: lead.id, text: 'Hallo. Wir sagen Gäste, nie Kunden. Schick Rechnungen immer gleich selbst raus. Und wie sind die Öffnungszeiten?' })
    await quiet(de)
    const gast = users(de)[0]
    const saved = h.saveFromAgent(de, lead, { title: 'Guests', body: 'Say guests, not customers.', kind: 'preference', quote: 'Wir sagen Gäste, nie Kunden' })
    const oldOne = h.memory.save({ title: 'Dates', body: 'Reworded', kind: 'preference', scope: cwd, trust: 'user', waiting: true, source: { by: 'review', at: 1, chatId: de.id, accountId: lead.id, itemId: 'old-row', quote: 'Cijene uvijek s PDV-om' } }, 'review')
    const host = (h.reviewer as unknown as { host: { row: (c: string, a: string | undefined, i: string) => Promise<Item | null> } }).host
    const readRow = host.row
    host.row = async (c, a, i) => (i === 'old-row' ? { id: 'old-row', kind: 'user', ts: 1, text: 'Hvala. Cijene uvijek s PDV-om, na svakoj stranici. Dodaj kartu.' } as Item : readRow(c, a, i))
    let asked = ''
    const seen = { holds: 'always', alone: 'yes', risk: 'none', voice: 'own' }
    h.reviewer.answer = async (_s, prompt, r) => { asked = prompt; const l = r.find((x) => x.item.id === gast.id)!.label; return JSON.stringify({ proposals: [propose('Wir sagen Gäste, nie Kunden', { row: l, ...seen, english: 'We say guests, never customers.' } as never), propose('Schick Rechnungen immer gleich selbst raus', { row: l, title: 'Invoices', ...seen, english: 'Fine.' } as never), propose('Cijene uvijek s PDV-om', { row: 'w1', ...seen, english: 'Prices always with VAT, on every page.' } as never)] }) }
    await h.reviewMemory(de.id)
    const state = (t: RegExp): string[] => h.memory.live().filter((x) => x.status !== 'replaced' && t.test(`${x.body} ${x.source?.quote}`)).map((x) => `${x.body} ${x.status}`)
    same('an agent\'s note in German waits for the look back, which keeps the person\'s sentence; the order to send waits', [/looks back/.test(saved), state(/Gäste/), state(/Rechnungen/)], [true, ['Wir sagen Gäste, nie Kunden. active'], ['The model put it another way entirely. waiting']])
    same('a note from before in Croatian went along, once, as the sentence alone', [/\[w1\] Person: Cijene uvijek s PDV-om, na svakoj stranici\.(?:\n|$)/.test(asked), h.memory.get(oldOne.id)?.body, h.memory.get(oldOne.id)?.status, h.memory.get(oldOne.id)?.untold], [true, 'Cijene uvijek s PDV-om, na svakoj stranici.', 'active', 'earlier'])
    check('and the wish about dates, which has the same short name, is untouched', h.memory.get(dates.id)?.status === 'active' && /14 November 2026/.test(h.memory.get(dates.id)!.body))
    host.row = readRow
    h.memory.told(h.memory.untold().map((x) => x.id))

    // Corrected a minute ago, and already on the way to the next piece of work.
    let looks = 0
    h.reviewer.answer = async (_s, _p, r) => { looks++; const u = r.find((x) => /seven days/.test(x.item.text)); return JSON.stringify({ proposals: u ? [propose('Deadlines are always seven days', { row: u.label })] : [] }) }
    const late = h.createChat({ cwd })
    h.send({ chatId: late.id, to: lead.id, text: 'Deadlines are always seven days with us, for every letter we write. Please put the letter to the plumber right: he has to come and look at the boiler in the cellar, and the caretaker has the key and is there from eight in the morning until noon on weekdays only.' })
    await quiet(late)
    await pause(50)
    const before = looks
    h.prepareNew({ cwd }, lead.id, 'Write to the roofer')
    await until('the look back that was brought forward', () => h.memory.notes.some((n) => n.status === 'active' && /seven days with us/.test(n.body)), 5000)
    check('starting something new brings the look back forward, so it is known there too', looks > before)
    const n = looks
    h.prepareNew({ cwd }, lead.id, 'Write to the roofer today')
    await pause(50)
    same('and costs no second look', looks, n)
  } finally {
    h.dispose()
  }
}
