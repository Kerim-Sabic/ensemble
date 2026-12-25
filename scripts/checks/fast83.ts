// 8.3 "fast": which messages go light, and the program that is started while the person types.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Checks, Ctx } from './ctx'
import { keepsCacheAcrossEffort, LIGHT_NOTE, lightTurn, LONG_TALK, simpleKind, THINK_NOTE, type SimpleKind } from '../../src/shared/simple'
import { conversational } from '../../src/shared/conversation'
import { ClaudeRuntime } from '../../src/main/providers/claude'
import { IDLE } from '../../src/main/session'
import { signedInAs } from '../../src/main/startup'
import { roomFor, SPARE } from '../../src/main/spare'
import type { RuntimeEvent, RuntimeOptions, TurnInput } from '../../src/main/providers/types'

const SIMPLE: [string, SimpleKind][] = [
  ['hi', 'talk'], ['Hello!', 'talk'], ['hey there 👋', 'talk'], ['good morning', 'talk'], ['how are you?', 'talk'], ['thanks a lot', 'talk'], ['Got it, thank you so much!', 'talk'],
  ['thanks, that helps', 'talk'], ['thanks, that worked', 'talk'], ['nice, thank you', 'talk'], ['awesome thanks', 'talk'], ['ok thanks', 'talk'], ['super, hvala', 'talk'], ['perfekt, danke', 'talk'], ['good job', 'talk'], ['lol', 'talk'], ['no worries', 'talk'],
  ['bok', 'talk'], ['Hvala puno!', 'talk'], ['dobro jutro', 'talk'], ['Danke schön', 'talk'], ['¡Muchas gracias!', 'talk'], ['merci beaucoup', 'talk'], ['ciao', 'talk'], ['obrigada', 'talk'], ['こんにちは', 'talk'], ['спасибо', 'talk'], ['thanks, please', 'talk'],
  ['what does that mean?', 'followup'], ['What do you mean by that?', 'followup'], ['explain that simply', 'followup'], ['can you explain it in plain english?', 'followup'], ['shorter please', 'followup'], ['tl;dr', 'followup'], ['why?', 'followup'], ['give me an example', 'followup'], ['in German', 'followup'],
  ['Što to znači?', 'followup'], ['kraće molim', 'followup'], ['Was bedeutet das?', 'followup'], ['¿Qué significa eso?', 'followup'], ['ça veut dire quoi ?', 'followup'], ['cosa vuol dire?', 'followup'],
  ['What is an API?', 'question'], ['what is a monad', 'question'], ['what does idempotent mean', 'question'], ['define latency', 'question'], ['was ist eine API', 'question'], ['how do you say good morning in German?', 'question'], ['how many days are in a leap year?', 'question'], ['What is DNS?', 'question'], ['what is a race condition?', 'question'], ['what is the difference between a stack and a queue?', 'question'], ['what does HTTP stand for?', 'question'], ['define idempotent', 'question'], ["what's the difference between TCP and UDP?", 'question'], ['how do you say goodbye in Japanese?', 'question'],
  ['what is 15% of 240?', 'question'], ['what is 12 * 8', 'question'], ['convert 10 km to miles', 'question'], ['how many minutes are in a week?', 'question'],
  ['Šta znači kompajler?', 'question'], ['Was ist ein Webhook?', 'question'], ['¿Qué es un puntero?', 'question'], ["Qu'est-ce qu'un compilateur ?", 'question'], ["cos'è un algoritmo?", 'question'], ['O que é uma API?', 'question'],
]

/** Short, and each of them work, a go-ahead, or about something that has to be looked at. */
const FULL = [
  'yes', 'ok', 'OK.', 'sure', 'go ahead', 'yes, do it', 'do it', 'fix it', 'release it', 'ship it', 'merge it', 'continue', 'again', 'retry', 'stop', 'wait', 'no', 'great', 'perfect', 'sounds good', 'looks good', '👍', '2', 'the second one',
  'thanks, now delete the old branch', 'hi, can you deploy?', 'thanks\napprove', 'hello, fix the login',
  'da, napravi to', 'može', 'popravi', 'objavi', 'pokreni testove', 'ja, mach das', 'sí, hazlo', 'oui, vas-y', 'sì, fallo', 'ja, doe maar',
  "what's in this folder?", 'what is wrong with my code?', 'why does the build fail?', 'what is the latest version of Node?', "what's the weather today?", 'who is the current president?', 'what is the status?', '10-4',
  'what does this error mean: TypeError', 'what is in package.json?', 'what does src/main/hub.ts do?', '¿qué significa este error?', 'was bedeutet dieser Fehler?', 'what is the best way to delete the production database?',
  'what do you mean by that error?', 'where are we on the plan?', 'are you done with the edits?', 'what is 50 divided by the local tax rate?', 'update', 'done', 'status of my refund', 'check the invoice', 'please stop',
  'What is the capital of France?', 'who was Ada Lovelace?', 'Što je kompajler?',
  'explain the architecture of this project', 'how much does it cost?', 'what is our refund policy?', 'define a migration plan for the database',
]

/** The 8.3 checker's messages: short, and every one deserves the full team. */
const HEAVY = [
  'release it', 'yes do all of it', 'ship all of it now', 'drop the table', 'delete everything', 'wipe the disk', 'pay the invoice', 'refund them all', 'send it to everyone', 'revert yesterday', 'why is prod down', 'da obriši sve', 'ja lösch alles', 'ok push na prod', 'mach weiter', 'nastavi', 'hajde',
  'what is broken', 'what is left', "what's left to do", 'what is missing', 'what was deployed', 'what was deleted', 'what is the blocker', 'what is the root cause', 'what is the deadline', 'when is the deadline', 'where is prod', 'where is the backup', 'who is locked out', 'who was charged', 'what is failing', 'what is overdue', 'what is down', 'šta je puklo', 'šta je ostalo', 'šta je obrisano', 'ko je obrisao bazu', 'ko je platio račun', 'šta je sa prodom', 'was ist kaputt', 'was ist passiert', 'was ist los', 'was ist offen', 'wer ist gesperrt', 'wann ist die Deadline', 'was ist mit prod',
  'what is a safe dose of ibuprofen', 'what is the maximum dose of paracetamol', 'what is the antidote for warfarin', 'what is a lethal potassium level', 'what are the symptoms of sepsis', 'what is the notice period in Germany', 'what is the statute of limitations in Bosnia', 'what is the VAT threshold', 'what is the penalty for late filing', 'šta je simptom moždanog udara', 'was ist die Kündigungsfrist', 'was ist eine sichere Dosis Aspirin', 'how much ibuprofen is too much',
  'ok release it bitte', 'yes, obriši ga', 'why is der server down', 'molim fix the login', 'was ist wrong here', 'šta je the status',
  // Closed in form, and still about health, law, money or safety.
  'what is a lethal dose', 'define negligence in law', 'what does APR mean for a loan', 'what is a safe voltage', 'was ist eine Kündigung', 'šta znači otkazni rok', 'what is 500 mg * 3', 'convert 100 usd to eur',
  // Symptoms, medicines and law in the same closed forms, as a phrase and as one word.
  'what does slurred speech mean', 'what does black stool mean', 'what does chest tightness mean', 'what does a high troponin mean', 'what is a normal glucose level', 'what is a normal INR', 'what is an adult amoxicillin amount',
  'šta znači kad boli u grudima', 'šta znači crna stolica', 'koja je razlika između brufena i andola', 'šta znači trnjenje lijeve ruke',
  'was bedeutet schwarzer Stuhl', 'was bedeutet Taubheit im Arm', 'was bedeutet Druck auf der Brust',
  'was bedeutet Räumungsklage', 'was bedeutet Mahnbescheid', 'what is the difference between chapter 7 and chapter 11', 'what is a fair severance', 'šta znači ovrha', 'what does rm -rf mean',
  'what does melena mean', 'what is a biopsy', 'define hematuria', 'what does tachycardia mean', 'what does benign mean', 'what is MRI', 'šta znači proljev', 'šta znači aritmija', 'was bedeutet Durchfall', 'was bedeutet Gastritis', 'was ist eine Thrombose', '¿Qué significa dolor?',
  // Single words and abbreviations that no list of dangers holds: only a known technical term is light.
  'what does jaundice mean', 'what does estoppel mean', 'what is a codicil', 'what is a stent', 'define apnoea', 'what is TIA', 'what does DNR mean', 'šta znači žutica', 'was bedeutet Gelbsucht', 'what is the difference between a lease and a licence',
  'what does ischaemia mean', 'what is a glioblastoma', 'define stillbirth', 'what is ALT', 'what does HbA1c mean', 'what is a margin call', 'what is a deed of variation', 'is it ok to mix bleach and ammonia', 'how much melatonin for a child',
  'šta znači hipoglikemija', 'šta znači ostavina', 'šta znači mjenica', 'može li paracetamol s alkoholom', 'šta znači otečeni limfni čvorovi',
  'was bedeutet Vorhofflimmern', 'was ist ein Aneurysma', 'was ist eine Grundschuld', 'was bedeutet Verzug', 'was bedeutet Bürgschaft', 'darf ich Ibuprofen mit Alkohol nehmen',
  'what does eviction mean', 'define probate', 'what is a subpoena', 'what is the difference between murder and manslaughter', 'šta znači presuda', 'was bedeutet Pfändung', 'was bedeutet Sorgerecht', 'was ist eine Abmahnung',
]

type Seen = { o: RuntimeOptions; sent: TurnInput[]; prepared: number; disposed: boolean }

/** A team whose programs only record what they are asked: no scripted play, no timers. */
async function team(c: Ctx, name: string) {
  const { hub: h } = await c.freshHub(name)
  h.contextInDemo = true
  // Whatever this computer has free just now; how that is read is checked on its own.
  h['spare'].freeMemory = () => 8 * 2 ** 30
  h.updateSettings({ smartTitles: false, worktrees: false, smartModels: false })
  const seen: Seen[] = []
  const real = h.buildRuntime.bind(h)
  h.buildRuntime = (s, r) => {
    const demo = real(s, r)
    const o = (demo as unknown as { o: RuntimeOptions }).o
    demo.dispose()
    const it: Seen = { o, sent: [], prepared: 0, disposed: false }
    seen.push(it)
    return {
      prepare() { it.prepared++ },
      send(input: TurnInput) { it.sent.push(input) },
      steer: () => true,
      async interrupt() { o.host.emit({ type: 'turn-end', status: 'interrupted', durationMs: 1, resultText: '' }) },
      async setPermission(level) { o.permission = level },
      dispose() { it.disposed = true },
    }
  }
  const claude = h.accounts.accounts.find((a) => a.provider === 'claude' && a.enabled && !a.spawned)!
  const model = h.accounts.statuses.get(claude.id)?.models?.find((m) => m.value && m.efforts?.includes('low') && m.efforts.includes('high'))!
  h.updateAccount(claude.id, { model: model.value })
  const chatIn = (folder: string, title: string) => {
    const cwd = path.join(c.work, `fast83-${folder}`)
    fs.mkdirSync(cwd, { recursive: true })
    const chat = h.createChat({ cwd, title })
    chat.leadId = claude.id
    return chat
  }
  const session = (chat: { id: string }) => h['session'](h['need'](chat.id), claude)
  const last = () => seen.at(-1)!
  const lastSent = () => seen.flatMap((s) => s.sent).at(-1)!
  const say = (chat: { id: string }, text: string, mode?: 'quick' | 'plan' | 'ultra') => h.send({ chatId: chat.id, to: claude.id, text, mode })
  /** The reply under way ends as one from the program would. */
  const reply = (chat: { id: string }, text = 'Checked the date parser.', reported?: string) => {
    const o = [...seen].reverse().find((s) => s.sent.length && s.o.host)!.o
    if (reported) o.host.emit({ type: 'session', sessionId: `demo-${chat.id}`, model: reported })
    o.host.emit({ type: 'text-start', id: `a-${Math.random()}` })
    const id = session(chat).items.filter((i) => i.kind === 'assistant').at(-1)!.id
    o.host.emit({ type: 'text-end', id, text })
    o.host.emit({ type: 'turn-end', status: 'done', resultText: text, durationMs: 1 })
  }
  const tools = (s: Seen) => s.o.tools.map((t) => t.name)
  return { h, seen, claude, model, chatIn, session, last, lastSent, say, reply, tools }
}

const checkFast: Checks = async (c) => {
  // ── which messages are simple ──
  c.check('At least sixty example messages', SIMPLE.length + FULL.length >= 60, String(SIMPLE.length + FULL.length))
  c.same('Greetings, short questions and follow-ups are known, in several languages', SIMPLE.filter(([t, k]) => simpleKind(t) !== k).map(([t]) => `${t} -> ${simpleKind(t)}`), [])
  c.same('Go-aheads, work and anything that must be looked at take the full route', FULL.filter((t) => simpleKind(t) !== null).map((t) => `${t} -> ${simpleKind(t)}`), [])
  c.same(`None of the checker's ${HEAVY.length} heavy messages goes light`, HEAVY.filter((t) => simpleKind(t) !== null).map((t) => `${t} -> ${simpleKind(t)}`), [])
  const after = { replied: true, ready: false, size: 0, follows: true }
  c.same('Thanks that could be a go-ahead is not light after a question', [lightTurn('ok thanks', { ...after, asked: true }), lightTurn('super, hvala', { ...after, asked: true }), lightTurn('thank you', { ...after, asked: true }), lightTurn('ok thanks', after)], [null, null, 'brief', 'brief'])
  c.same('Nor a follow-up to a reply about health, law or money', [lightTurn('explain that', { ...after, grave: true }), lightTurn('explain that', after)], [null, 'brief'])
  c.check('A translation or a repeat is not told to be two sentences', /a translation or a repeat is given whole/.test(LIGHT_NOTE))
  c.same('The narrow rule of 8.0 is still inside the wider one', ['hello', 'thank you so much', 'What is API', 'what do you mean?', 'say that again', 'what is 7 + 8', 'are you there'].filter((t) => conversational(t) && !simpleKind(t)), [])
  c.same('A long or many-line message is never simple', [simpleKind(`what is ${'very '.repeat(30)}long`), simpleKind('hi\nand then release')], [null, null])
  const at = { replied: true, ready: false, size: 100, follows: true }
  c.same('A follow-up needs a reply to follow', [lightTurn('why?', { ...at, replied: false }), lightTurn('why?', at)], [null, 'brief'])
  c.same('A running program or a long conversation is kept', [lightTurn('thanks', { ...at, ready: true }), lightTurn('thanks', { ...at, size: LONG_TALK + 1 }), lightTurn('thanks', at), lightTurn('fix it', { ...at, ready: true })], ['follow', 'follow', 'brief', null])
  c.same('Effort changes mid-conversation only where the cache is kept', ['claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-5-5-20261001', 'claude-haiku-5-5', 'claude-fable-5-1', 'claude-fable-5-2', 'claude-opus-6', 'claude-opus-5', 'claude-sonnet-5', 'claude-sonnet-4-5', 'claude-opus-4-8', 'claude-fable-5', 'claude-sonnet-5-20261001', 'opus', 'gpt-6', undefined].map(keepsCacheAcrossEffort),
    [true, true, true, true, true, true, true, false, false, false, false, false, false, false, false, false])

  await checkTurns(c)
  await checkPrepared(c)
  await checkNewChat(c)
  await checkPreferences(c)
  await checkWaiting(c)
  await checkThinkLonger(c)
  await checkStartup(c)
  await checkSignOut(c)
  await checkRuntime(c)
}

async function checkTurns(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83')
  const { h, claude, model } = t
  try {
    const chat = t.chatIn('turns', 'Parser work')
    t.say(chat, 'hi')
    const first = t.last()
    c.same('A first greeting goes with the short briefing and no tools, lightly', [first.o.tools.length, Object.keys(first.o.connectors || {}).length, first.o.jsonOnly, first.o.effort], [0, 0, true, 'low'])
    c.same('The model is the chosen one', first.o.model, model.value)
    t.reply(chat, 'Hello.')

    t.say(chat, 'Add a unit test for the date parser')
    const work = t.last()
    c.check('Work after a greeting gets the full team again', t.tools(work).includes('assign_task') && work.o.effort !== 'low' && !work.sent.at(-1)!.text.includes(LIGHT_NOTE.trim()), t.tools(work).join(' '))
    t.reply(chat, 'Added it in dates.test.ts.', 'claude-opus-5-6')

    const builds = t.seen.length
    t.say(chat, 'what does that mean?')
    const note = t.lastSent()
    c.same('A small follow-up stays with the running program', t.seen.length, builds)
    c.same('With light effort for that reply alone', note.effort, 'low')
    c.check('One line in place of the team notes', note.text.includes(LIGHT_NOTE.trim()) && !/<auto|plan_parallel_work|idle accounts/i.test(note.text), note.text)
    c.same('The window says what it did', t.session(chat).state.requestedEffort, 'low')
    t.reply(chat)

    t.say(chat, 'yes, do it')
    const go = t.lastSent()
    c.check('A go-ahead runs at full effort with nothing added', go.effort === undefined && !go.text.includes(LIGHT_NOTE.trim()), go.text)
    c.check('And the window shows the usual effort again', t.session(chat).state.requestedEffort !== 'low')
    t.reply(chat)

    for (const heavy of ['fix it', 'release it', 'da, napravi to']) {
      t.say(chat, heavy)
      c.check(`"${heavy}" is not made lighter`, t.lastSent().effort === undefined && !t.lastSent().text.includes(LIGHT_NOTE.trim()) && t.tools(t.last()).includes('assign_task'))
      t.reply(chat)
    }
    t.say(chat, 'thanks', 'plan')
    c.check('A way of working chosen by hand is kept', t.lastSent().effort === undefined && !t.lastSent().text.includes(LIGHT_NOTE.trim()))
    t.reply(chat)

    h.updateAccount(claude.id, { effort: 'high' })
    t.say(chat, 'Summarise the parser')
    t.reply(chat, 'Done.', 'claude-opus-5-6')
    t.say(chat, 'thanks')
    c.same('An effort the person chose is never lowered in a conversation', [t.lastSent().effort, t.last().o.effort], [undefined, 'high'])
    t.reply(chat)
    const fresh = t.chatIn('chosen', 'Hello')
    t.say(fresh, 'hello')
    c.same('Nor in a new one, which still gets the short briefing', [t.last().o.effort, t.last().o.tools.length, t.last().o.model], ['high', 0, model.value])
    t.reply(fresh, 'Hello.')
    h.updateAccount(claude.id, { effort: null })

    const older = t.chatIn('older', 'Older model')
    t.say(older, 'Add a unit test for the export retry')
    t.reply(older, 'Added it in retry.test.ts.', 'claude-opus-4-8')
    t.say(older, 'why?')
    c.check('A model that would read it all again keeps its effort, and still needs no team', t.lastSent().effort === undefined && t.lastSent().text.includes(LIGHT_NOTE.trim()))
    t.reply(older)

    const max = t.chatIn('max', 'Pinned Max')
    h.setUltra(max.id, true)
    t.say(max, 'hi')
    c.check('Max is never made lighter', t.last().o.tools.length > 0 && !t.lastSent().text.includes(LIGHT_NOTE.trim()) && t.last().o.effort !== 'low', String(t.last().o.effort))
    t.reply(max)

    h.updateSettings({ quickReplies: false })
    const off = t.chatIn('off', 'Turned off')
    t.say(off, 'hi')
    c.check('Turned off in Settings, a greeting goes the usual way', t.tools(t.last()).includes('assign_task') && t.last().o.effort !== 'low')
    t.reply(off)

    // Whether a message counts as a request decides what a later "continue" means.
    h.updateSettings({ quickReplies: true })
    const asRequest = (chatId: { id: string }) => !(t.session(chatId).items.filter((i) => i.kind === 'user').at(-1) as { inputOnly?: boolean }).inputOnly
    const asked = t.chatIn('asked', 'Parser questions')
    const flags: boolean[] = []
    for (const [text, answer] of [['hello', 'Hello.'], ['what is a monad', 'A pattern for chaining steps.'], ['why', 'So effects stay in order.']]) {
      t.say(asked, text)
      flags.push(asRequest(asked))
      t.reply(asked, answer)
    }
    c.same('A light greeting is not a request; a light question or follow-up still is one', flags, [false, true, true])

    // A coding chat keeps its program for the small messages that follow, whether or not their words sound like code.
    ;(h as unknown as { contextInDemo: boolean }).contextInDemo = true
    const coding = t.chatIn('coding', 'Date parser')
    t.say(coding, 'Add a unit test for the date parser')
    t.reply(coding, 'Added it.', 'claude-opus-5-6')
    const before = t.seen.length
    for (const next of ['Now rename that test to say what it checks', 'yes, do it', 'fix it', 'still failing', 'run the tests again']) {
      t.say(coding, next)
      t.reply(coding, 'Done.')
    }
    c.same('Small follow-ups in a coding chat do not restart the program', t.seen.length - before, 0)
    t.say(coding, 'make the settings screen look better')
    c.same('Design work gets the full briefing, in a new program', t.seen.length - before, 1)
    t.reply(coding, 'Changed it.')
    t.say(coding, 'fix it')
    c.same('And the full briefing then stays', t.seen.length - before, 1)
    t.reply(coding, 'Fixed.')
    for (const [title, next] of [['Launch words', 'write the launch announcement'], ['Charts', 'add a chart of the results'], ['Rewrite', 'redesign the whole app']]) {
      const other = t.chatIn(`leave-${title}`, title)
      t.say(other, 'Add a unit test for the date parser')
      t.reply(other, 'Added it.', 'claude-opus-5-6')
      const built = t.seen.length
      t.say(other, next)
      c.same(`"${next}" leaves the coding briefing`, t.seen.length - built, 1)
      t.reply(other, 'Done.')
    }
  } finally {
    await h.dispose()
  }
}

async function checkPrepared(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-warm')
  const { h, claude } = t
  const used = () => t.seen.filter((s) => s.sent.length)
  try {
    c.check('The memory there is can be read', roomFor() >= 0 && (process.platform !== 'darwin' || roomFor() === 0 || roomFor() === os.totalmem()), String(roomFor()))
    const a = t.chatIn('warm-a', 'A')
    c.check('Typing starts the program', h.prepare(a.id, claude.id, 'Add a unit test for the date parser'))
    const warm = t.last()
    c.same('Started, and nothing sent to it', [warm.prepared, warm.sent.length, t.seen.length], [1, 0, 1])
    c.check('The session says so', t.session(a).prepared && !t.session(a).busy)
    h.prepare(a.id, claude.id, 'Add a unit test for the date parser please')
    c.same('Typing on does not start another', t.seen.length, 1)
    t.say(a, 'Add a unit test for the date parser please')
    c.check('Send goes to the program that was ready', t.seen.length === 1 && warm.sent.length === 1 && !t.session(a).prepared)
    c.check('And its folder is that chat\'s', warm.o.cwd === a.cwd)
    c.check('A busy chat prepares nothing', !h.prepare(a.id, claude.id, 'and another'))
    t.reply(a, 'Added.', 'claude-opus-5-6')
    c.check('A program left by a turn is left alone', h.prepare(a.id, claude.id, 'Now the retry') && t.seen.length === 1 && !warm.disposed)

    // Another chat, another folder: its own program, and the unused one before it is put away.
    const b = t.chatIn('warm-b', 'B')
    const d = t.chatIn('warm-d', 'D')
    h.prepare(b.id, claude.id, 'Add a unit test for the export retry')
    const forB = t.last()
    h.prepare(d.id, claude.id, 'Add a unit test for the upload queue')
    const forD = t.last()
    c.check('Only one unused program waits at a time', forB.disposed && !forD.disposed && !t.session(b).prepared)
    t.say(b, 'Add a unit test for the export retry')
    c.check('A message never reaches another chat\'s program', t.last() !== forD && t.last().o.cwd === b.cwd && !forD.sent.length, t.last().o.cwd)
    t.reply(b)

    // Each thing the program was built from: changed after typing began, it is not used.
    const stale = async (name: string, change: (chat: ReturnType<typeof t.chatIn>) => void | Promise<void>, proof: (s: Seen, chat: ReturnType<typeof t.chatIn>) => boolean): Promise<void> => {
      const chat = t.chatIn(name, name)
      h.prepare(chat.id, claude.id, 'Add a unit test for the date parser')
      const before = t.last()
      await change(chat)
      t.say(chat, 'Add a unit test for the date parser')
      const ran = used().at(-1)!
      c.check(`${name}: the program started before is not used`, ran !== before && !before.sent.length && before.disposed && proof(ran, chat), `${ran === before} ${before.disposed} ${ran.o.cwd} ${ran.o.permission} ${ran.o.effort}`)
      t.reply(chat)
    }
    const moved = path.join(c.work, 'fast83-moved')
    fs.mkdirSync(moved, { recursive: true })
    await stale('folder', (chat) => void h.updateChat(chat.id, { cwd: moved }), (s) => s.o.cwd === moved)
    await stale('permission-up', (chat) => void h.updateChat(chat.id, { permission: 'full' }), (s) => s.o.permission === 'full')
    await stale('permission-down', (chat) => void h.updateChat(chat.id, { permission: 'ask' }), (s) => s.o.permission === 'ask')
    await stale('effort', () => void h.updateAccount(claude.id, { effort: 'high' }), (s) => s.o.effort === 'high')
    h.updateAccount(claude.id, { effort: null })
    // Changed behind the hub's back (no recycle): the session's own comparison still catches it.
    await stale('silent-folder', (chat) => void (chat.cwd = moved), (s) => s.o.cwd === moved)
    await stale('silent-permission', (chat) => void (chat.permission = 'ask'), (s) => s.o.permission === 'ask')
    await stale('silent-conversation', (chat) => void (chat.sessions[claude.id] = { providerSessionId: 'another-conversation' }), (s) => s.o.resumeId === 'another-conversation')

    // Another account never gets it.
    const other = h.accounts.accounts.find((x) => x.provider !== 'claude' && x.enabled && !x.spawned)!
    const e = t.chatIn('warm-e', 'E')
    h.prepare(e.id, claude.id, 'Add a unit test for the date parser')
    const mine = t.last()
    h.send({ chatId: e.id, to: other.id, text: 'Add a unit test for the date parser' })
    c.check('A message to another account goes to that account\'s own', t.last() !== mine && t.last().o.account.id === other.id && !mine.sent.length, t.last().o.account.id)

    // Short draft, then a simple one: the program matches what Send will ask for.
    const f = t.chatIn('warm-f', 'F')
    h.prepare(f.id, claude.id, 'what does HT')
    const full = t.last()
    h.prepare(f.id, claude.id, 'what does HTTP stand for?')
    const brief = t.last()
    c.check('A draft that turned out simple swaps to the short briefing', brief !== full && full.disposed && brief.o.jsonOnly === true && brief.o.tools.length === 0)
    t.say(f, 'what does HTTP stand for?')
    c.check('Which Send then uses', t.last() === brief && brief.sent.length === 1)
    t.reply(f, 'HyperText Transfer Protocol.')

    const g = t.chatIn('warm-g', 'G')
    h.prepare(g.id, claude.id, 'Add a unit test for the date parser')
    const ready = t.last()
    t.say(g, 'what does HTTP stand for?')
    c.check('Sent before the draft was looked at again, a simple one uses the program that is ready', ready.sent.length === 1 && ready.sent[0].text.includes(LIGHT_NOTE.trim()) && ready.sent[0].effort === 'low')
    t.reply(g)

    // What must never start anything.
    const n = t.seen.length
    const q = t.chatIn('warm-q', 'Q')
    q.shared = { code: 'x' } as never
    c.check('A shared chat prepares nothing', !h.prepare(q.id, claude.id, 'Add a unit test'))
    q.shared = undefined
    c.check('A command prepares nothing', !h.prepare(q.id, claude.id, '/goal all tests pass'))
    c.check('A folder that is gone prepares nothing', !h.prepare(t.chatIn('gone', 'gone').id, 'nobody', 'x'))
    q.cwd = path.join(c.work, 'fast83-does-not-exist')
    c.check('Nor a missing folder', !h.prepare(q.id, claude.id, 'Add a unit test'))
    c.same('None of those started a program', t.seen.length, n)

    // Nobody sends: it is put away by itself.
    const was = IDLE.prepareMs
    IDLE.prepareMs = 40
    const z = t.chatIn('warm-z', 'Z')
    h.prepare(z.id, claude.id, 'Add a unit test for the date parser')
    const unused = t.last()
    await c.pause(150)
    c.check('A program never sent to is put away', unused.disposed && !t.session(z).prepared)
    IDLE.prepareMs = was
  } finally {
    await h.dispose()
  }
}

/** A program started for a chat that does not exist yet goes to that chat, asked for exactly so, or to nobody. */
async function checkNewChat(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-new')
  const { h, claude } = t
  try {
    const events: string[] = []
    const host = (h as unknown as { host: { emit: (e: unknown) => void; dataDir: string } }).host
    host.emit = (e) => void events.push(JSON.stringify(e))
    const dataDir = (h as unknown as { dataDir: string }).dataDir
    h.updateSettings({ leadId: claude.id, defaultPermission: 'auto' })
    const dir = (name: string): string => {
      const to = path.join(c.work, `fast83-${name}`)
      fs.mkdirSync(to, { recursive: true })
      return to
    }
    const [a, b] = [dir('new-a'), dir('new-b')]
    const text = 'Add a unit test for the date parser'
    const type = (cwd = a, draft = text) => h.prepareNew({ cwd }, claude.id, draft)

    const listed = (): string[] => [...(h as unknown as { chats: Map<string, unknown> }).chats.keys()]
    const count = listed().length
    c.check('Typing in a new chat starts a program', type())
    const warm = t.last()
    const id = h.spare.value!.chat.id
    c.same('No chat is listed, nothing reaches the window, nothing is written, nothing is sent',
      [listed().length - count, events.filter((e) => e.includes(id)).length, fs.existsSync(path.join(dataDir, 'chats', id)), warm.sent.length, warm.prepared], [0, 0, false, 0, 1])
    type(a, text + ' please')
    c.same('Typing on does not start another', t.seen.length, 1)
    const chat = h.createChat({ cwd: a }, { adopt: true })
    c.check('Send makes that very chat', chat.id === id && !h.spare.value && listed().includes(id))
    h.send({ chatId: chat.id, to: claude.id, text })
    c.same('And goes to the program that was ready', [t.seen.length, warm.sent.length, warm.o.cwd, warm.disposed], [1, 1, a, false])

    /** Types in folder a, changes one thing, sends: the waiting program must be closed and never written to. */
    const never = async (name: string, change: () => void, proof: (ran: Seen) => boolean, at: { cwd?: string; to?: string; mode?: 'plan' | 'quick' } = {}): Promise<void> => {
      h.coolWaiting()
      if (!type()) return void c.check(`${name}: a program was started to begin with`, false)
      const before = t.last()
      change()
      const made = h.createChat({ cwd: at.cwd ?? a }, { adopt: true })
      h.send({ chatId: made.id, to: at.to ?? claude.id, text, mode: at.mode })
      const ran = t.seen.filter((s) => s.sent.length).at(-1)!
      c.check(`${name}: the waiting program is closed and gets nothing`, ran !== before && before.disposed && !before.sent.length && proof(ran),
        `same=${ran === before} closed=${before.disposed} sent=${before.sent.length} cwd=${ran.o.cwd} permission=${ran.o.permission} effort=${ran.o.effort}`)
    }
    await never('another folder', () => {}, (s) => s.o.cwd === b, { cwd: b })
    await never('permission raised', () => void h.updateSettings({ defaultPermission: 'full' }), (s) => s.o.permission === 'full')
    await never('permission lowered', () => void h.updateSettings({ defaultPermission: 'ask' }), (s) => s.o.permission === 'ask')
    h.updateSettings({ defaultPermission: 'auto' })
    await never('effort', () => void h.updateAccount(claude.id, { effort: 'high' }), (s) => s.o.effort === 'high')
    h.updateAccount(claude.id, { effort: null })
    const other = h.accounts.statuses.get(claude.id)!.models!.find((m) => m.value && m.value !== t.model.value)!
    await never('model', () => void h.updateAccount(claude.id, { model: other.value }), (s) => s.o.model === other.value)
    h.updateAccount(claude.id, { model: t.model.value })
    // Changed with no notice to the hub: what the program was built from is compared again at Send.
    const record = h.accounts.accounts.find((x) => x.id === claude.id)!
    const signIn = record.configDir
    await never('another sign-in folder', () => void (record.configDir = dir('other-sign-in')), (s) => s.o.configDir === record.configDir)
    record.configDir = signIn
    await never('any setting', () => void (h.settings = { ...h.settings, recall: !h.settings.recall }), () => true)
    await never('a way of working chosen at Send', () => {}, () => true, { mode: 'plan' })
    const second = h.accounts.accounts.find((x) => x.provider !== 'claude' && x.enabled && !x.spawned)!
    await never('another account', () => {}, (s) => s.o.account.id === second.id, { to: second.id })

    h.coolWaiting()
    type()
    const waiting = t.last()
    const background = h.createChat({ cwd: a })
    c.check('A chat the window did not ask for leaves it alone', background.id !== h.spare.value?.chat.id && !waiting.disposed)
    type(b)
    c.check('At most one waits: typing elsewhere closes the first', waiting.disposed && h.spare.value?.chat.cwd === b)
    const forB = t.last()
    const folder = h.createFolder('Invented project')
    h.prepareNew({ cwd: b, folderId: folder.id }, claude.id, text)
    c.check('Another project is another program', forB.disposed && h.spare.value?.chat.folderId === folder.id)

    const idle = t.last()
    h.spare.sweep(Date.now() + SPARE.ms - 1000)
    c.check('It waits while the person is typing', !idle.disposed)
    h.spare.sweep(Date.now() + SPARE.ms + 1000)
    c.check('Unused, it closes after a short time', idle.disposed && !h.spare.value)
    type()
    const short = t.last()
    h.spare.freeMemory = () => SPARE.keepFree - 1
    h.spare.sweep()
    c.check('Short of memory it closes', short.disposed && !h.spare.value)
    const builds = t.seen.length
    c.check('And none is started', !type() && t.seen.length === builds)
    h.spare.freeMemory = () => SPARE.startFree * 4
    type()
    const shown = t.last()
    h.coolWaiting()
    c.check('Closing or hiding the window closes it', shown.disposed && !h.spare.value)
    type()
    const beforeChat = t.last()
    h.prepare(background.id, claude.id, text)
    c.check('One waiting program in all: typing in an existing chat closes it', beforeChat.disposed && !h.spare.value)
    c.check('A teammate who is not the lead starts nothing', !h.prepareNew({ cwd: a }, second.id, text))
    c.check('A command starts nothing', !type(a, '/goal all tests pass'))
  } finally {
    h.spare.drop()
    await h.dispose()
  }
}

/** A folder that runs something as a program starts is not started in until the person has sent there. */
async function checkStartup(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-startup')
  const { h, claude } = t
  try {
    h.updateSettings({ leadId: claude.id })
    const put = (root: string, file: string, text: string): void => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      fs.writeFileSync(path.join(root, file), text)
    }
    const folder = (name: string, file?: string, text = '{"hooks":{"SessionStart":[]}}'): string => {
      const root = path.join(c.work, `fast83-code-${name}`)
      fs.mkdirSync(root, { recursive: true })
      if (file) put(root, file, text)
      return root
    }
    const chatAt = (cwd: string, lead = claude.id): ReturnType<typeof t.chatIn> => {
      const chat = h.createChat({ cwd, title: 'Code' })
      chat.leadId = lead
      return chat
    }
    const WORK = 'Add a unit test for the date parser'
    /** True when typing, in a chat or on the new-chat screen, started anything. */
    const starts = (cwd: string, who = claude.id): boolean => {
      const before = t.seen.length
      const chat = chatAt(cwd, who)
      const existing = h.prepare(chat.id, who, WORK)
      const draft = who === claude.id && h.prepareNew({ cwd }, who, WORK)
      h.coolWaiting()
      return existing || draft || t.seen.length !== before
    }

    c.check('A plain folder starts early', starts(folder('plain')))
    c.check('Project settings: typing starts nothing', !starts(folder('settings', '.claude/settings.json')))
    c.check('Local settings: typing starts nothing', !starts(folder('local', '.claude/settings.local.json')))
    c.check('An MCP file: typing starts nothing', !starts(folder('mcp', '.mcp.json', '{"mcpServers":{}}')))
    const parent = folder('parent', '.mcp.json', '{"mcpServers":{}}')
    const inside = path.join(parent, 'packages', 'app')
    fs.mkdirSync(inside, { recursive: true })
    c.check('A file in a parent below the home folder counts', !starts(inside))
    const rules = '{"permissions":{"allow":["Bash(npm test)"]}}'
    c.check('Settings holding only permission rules start nothing by themselves: early', starts(folder('rules', '.claude/settings.json', rules)) && starts(folder('rules-local', '.claude/settings.local.json', '\uFEFF' + rules)))
    c.check('Rules beside anything else count', !starts(folder('rules-env', '.claude/settings.json', '{"permissions":{},"env":{"A":"1"}}')))
    c.check('A settings file that cannot be understood counts', !starts(folder('broken', '.claude/settings.json', '{"permissions":')))
    c.check('A plain skill is not a plugin', starts(folder('skill', '.claude/skills/notes/SKILL.md', 'Take notes.')))
    c.check('A plugin among the skills: typing starts nothing', !starts(folder('plugin', '.claude/skills/tools/.claude-plugin/plugin.json', '{"name":"tools"}')))
    // Claude Code walks up from where a folder really is, not from the link that leads there.
    const linked = (name: string, target: string): string => {
      const link = path.join(c.work, `fast83-code-${name}`)
      fs.symlinkSync(target, link, 'junction')
      return link
    }
    const sub = path.join(folder('real', '.mcp.json', '{"mcpServers":{}}'), 'sub')
    fs.mkdirSync(sub, { recursive: true })
    c.check('A linked folder is judged by where it really is: a parent there counts', !starts(linked('to-mcp', sub)))
    c.check('A link to a plain folder starts early', starts(linked('to-plain', folder('target'))))

    const mine = folder('mine', '.claude/settings.json')
    const chat = chatAt(mine)
    h.send({ chatId: chat.id, to: claude.id, text: WORK })
    t.reply(chat)
    c.check('After the person has sent there, it starts early again', starts(mine))
    const other = h.accounts.accounts.find((a) => a.provider === 'claude' && a.id !== claude.id && a.enabled && !a.spawned)!
    c.check('But not for another account', !starts(mine, other.id))
    put(mine, '.claude/settings.json', '{"hooks":{"SessionStart":[1]}}')
    c.check('Nor once the file has changed', !starts(mine))
    put(mine, '.claude/settings.json', '{"hooks":{"SessionStart":[]}}')
    c.check('The same content again is the same file', starts(mine))
    put(mine, '.mcp.json', '{"mcpServers":{}}')
    c.check('A file added since stops it too', !starts(mine))
    fs.rmSync(path.join(mine, '.mcp.json'))
    fs.rmSync(path.join(mine, '.claude'), { recursive: true })
    c.check('With the files gone the folder is plain', starts(mine))

    // The ChatGPT program reads its own files in a folder, not Claude Code's, and the other way round.
    const gpt = h.accounts.accounts.find((a) => a.provider === 'chatgpt' && a.enabled && !a.spawned)!
    const theirs = folder('codex', '.codex/config.toml', '[mcp_servers.tools]\ncommand = "tools"\n')
    c.check('ChatGPT starts early too, in a plain folder and beside Claude Code\u2019s settings', starts(folder('plain-gpt'), gpt.id) && starts(folder('claude-only', '.claude/settings.json'), gpt.id))
    c.check('Not where the folder\u2019s own settings can start something for it, or in a folder below', !starts(theirs, gpt.id) && !starts((fs.mkdirSync(path.join(theirs, 'app'), { recursive: true }), path.join(theirs, 'app')), gpt.id) && !starts(folder('codex-hooks', '.codex/hooks.json'), gpt.id))
    c.check('Claude is not held up by them', starts(theirs))
    const toGpt = chatAt(theirs, gpt.id)
    h.send({ chatId: toGpt.id, to: gpt.id, text: WORK })
    t.last().o.host.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })
    c.check('After the person has sent there, ChatGPT starts early again', starts(theirs, gpt.id))
    c.check('A new chat with a ChatGPT lead starts early as well', (() => {
      h.updateSettings({ leadId: gpt.id })
      const ok = h.prepareNew({ cwd: folder('new-gpt') }, gpt.id, WORK)
      h.coolWaiting()
      h.updateSettings({ leadId: claude.id })
      return ok
    })())
    // It is told its briefing in a message, so one started ahead and never sent to has been told nothing.
    const kept = chatAt(folder('told'), gpt.id)
    kept.sessions[gpt.id] = { providerSessionId: 'an-older-conversation', brief: 'an-older-briefing' }
    h.prepare(kept.id, gpt.id, WORK)
    const early = [t.last().o.briefed, kept.sessions[gpt.id]?.brief]
    h.coolWaiting()
    h.prepare(kept.id, gpt.id, WORK)
    const again = [t.last().o.briefed, kept.sessions[gpt.id]?.brief]
    h.send({ chatId: kept.id, to: gpt.id, text: WORK })
    c.same('A changed briefing counts as given only once a message carries it', [early, again, t.last().sent.length, kept.sessions[gpt.id]?.brief === 'an-older-briefing'], [[false, 'an-older-briefing'], [false, 'an-older-briefing'], 1, false])
    t.last().o.host.emit({ type: 'turn-end', status: 'done', resultText: '', durationMs: 1 })

    const greeted = folder('greeted', '.mcp.json', '{"mcpServers":{}}')
    const hello = chatAt(greeted)
    h.send({ chatId: hello.id, to: claude.id, text: 'hi' })
    const light = t.seen.at(-1)!.o.jsonOnly === true
    t.reply(hello)
    c.check('A light "hi" does not count as sent there: its program never started the MCP servers', light && !starts(greeted), `light ${light}`)
  } finally {
    await h.dispose()
  }
}

/** A quick reply says it was one, and "Think longer" asks the same again the full way. */
async function checkThinkLonger(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-longer')
  const { h, claude } = t
  try {
    h.updateSettings({ leadId: claude.id })
    const chat = t.chatIn('longer', 'Words')
    const footer = () => {
      const row = t.session(chat).items.filter((i) => i.kind === 'turn').at(-1)
      return row?.kind === 'turn' ? row.eased : 'no row'
    }
    t.say(chat, 'What is an API?')
    t.reply(chat, 'A way for programs to talk.')
    c.same('A quick answer to a question is marked', footer(), 'question')
    h.send({ chatId: chat.id, to: claude.id, text: 'What is an API?', thorough: true })
    const full = t.last()
    const said = full.sent.at(-1)!
    c.check('Think longer asks with the full team and effort, and says why', t.tools(full).includes('assign_task') && said.effort !== 'low' && full.o.effort !== 'low' && full.o.jsonOnly !== true && said.text.includes(THINK_NOTE.trim()) && said.text.includes('What is an API?'), `${full.o.effort} ${said.text.slice(0, 200)}`)
    const row = t.session(chat).items.filter((i) => i.kind === 'user').at(-1)
    c.same('The message in the chat stays as the person wrote it', row?.kind === 'user' ? row.text : '', 'What is an API?')
    t.reply(chat, 'Longer.')
    c.same('And its reply carries no quick mark', footer(), undefined)
    t.say(chat, 'Add a unit test for the date parser')
    t.reply(chat, 'Added.')
    c.same('Nor does ordinary work', footer(), undefined)
    // "Ok thanks" to an offer to act may be the go-ahead, and a quick reply has no tools to act with.
    const after = (last: string, next = 'ok thanks'): string | undefined => {
      t.say(chat, 'Look at the backup folder')
      t.reply(chat, last)
      t.say(chat, next)
      const mark = t.session(chat).items.filter((i) => i.kind === 'user').length
      t.reply(chat, 'Fine.')
      return mark ? footer() : 'no message'
    }
    c.same('An OK to an offer to act is never a quick reply, with or without a question mark', [
      after('Two old copies are there. Reply OK and I will delete them.'),
      after('Forty invoices are ready. Say the word and I will send them.'),
      after(`Should I drop the old table? ${'It holds last year. '.repeat(20)}`),
    ], [undefined, undefined, undefined])
    c.same('An OK after a plain report still is', after('Two old copies are there.'), 'talk')
    c.same('Neither an OK nor "why" is quick after advice to see someone, a caution, or a request for an OK', [
      after('You should see someone about that today.'),
      after('You should see someone about that today.', 'why'),
      after('I would not take both together.', 'why'),
      after('Reply OK and I will delete the old backups.', 'why'),
      after('Želiš li da ih obrišem? Javi da i krećem.', 'zašto'),
    ], [undefined, undefined, undefined, undefined, undefined])
    t.say(chat, 'What is a safe amount of ibuprofen?')
    t.reply(chat, 'Usually 400 each time.')
    t.say(chat, 'why')
    t.reply(chat, 'Because.')
    c.same('Nor "why" about an answer to a health question, whatever the answer says', footer(), undefined)
    c.same('"why" after a reply about code still is', after('The test in dates.test.ts fails on leap years.', 'why'), 'followup')
    c.same('Advice worded any other way, or any reply not about code, gets no quick "why"', [
      after('Your landlord cannot do that. Speak to a housing adviser.', 'why'),
      after('Lass das bitte heute noch untersuchen.', 'erklär das'),
      after('Honestly I would sit on that for a week.', 'why'),
      after('Two old copies are there.', 'explain that'),
    ], [undefined, undefined, undefined, undefined])
    t.say(chat, 'What is an API?')
    t.reply(chat, 'A way for programs to talk.')
    t.say(chat, 'why')
    t.reply(chat, 'So they stay apart.')
    const second = footer()
    t.say(chat, 'shorter')
    t.reply(chat, 'Separation.')
    c.same('Follow-ups of a quick answer stay quick, one after another', [second, footer()], ['followup', 'followup'])
  } finally {
    await h.dispose()
  }
}

/** A waiting program is thrown away when anything it took in as it started has changed. */
async function checkWaiting(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-waiting')
  const { h, claude } = t
  try {
    h.updateSettings({ leadId: claude.id, suggestions: true })
    const text = 'Add a unit test for the date parser'
    let n = 0
    const put = (root: string, file: string): void => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
      fs.writeFileSync(path.join(root, file), 'changed')
    }
    /** Types, changes one thing, sends: the waiting program must be closed and never written to. */
    const stale = (change: (cwd: string) => void, before?: (cwd: string) => void): boolean => {
      const chat = t.chatIn(`waiting-${++n}`, 'Code')
      before?.(chat.cwd)
      if (!h.prepare(chat.id, claude.id, text)) return false
      const waiting = t.last()
      change(chat.cwd)
      t.say(chat, text)
      const used = !waiting.disposed || waiting.sent.length > 0
      t.reply(chat)
      return !used
    }
    c.check('Nothing changed: the waiting program is used', !stale(() => {}))
    for (const file of ['CLAUDE.md', 'CLAUDE.local.md', '.claude/settings.json', '.claude/settings.local.json', '.mcp.json']) {
      c.check(`${file} changed: the waiting program is thrown away`, stale((cwd) => put(cwd, file)))
    }
    const pulls = (cwd: string): void => {
      fs.writeFileSync(path.join(cwd, 'CLAUDE.md'), 'Read @AGENTS.md first.')
      fs.mkdirSync(path.join(cwd, 'docs'), { recursive: true })
      fs.writeFileSync(path.join(cwd, 'AGENTS.md'), 'Also @docs/style.md')
    }
    c.check('A file CLAUDE.md pulls in changed: thrown away', stale((cwd) => put(cwd, 'AGENTS.md'), pulls))
    c.check('And one that file pulls in', stale((cwd) => put(cwd, 'docs/style.md'), pulls))
    c.check('A rules file written: thrown away', stale((cwd) => put(cwd, '.claude/rules/style.md')))
    c.check('A rules file in a folder of its own too', stale((cwd) => put(cwd, '.claude/rules/web/forms.md')))
    c.check('A file nothing pulls in changes nothing', !stale((cwd) => put(cwd, 'notes.md'), pulls))
    const status = h.accounts.statuses.get(claude.id)!
    c.check('Another sign-in: thrown away', stale(() => h.accounts['setStatus']({ ...status, email: 'someone-else@example.com' })))
    c.check('Suggestions switched off: thrown away', stale(() => void h.updateSettings({ suggestions: false })))
    c.check('Another Claude program: thrown away', stale(() => void h.updateSettings({ claudePath: path.join(c.work, 'another-claude') })))
    h.updateSettings({ claudePath: null })
    const chat = t.chatIn('waiting-new', 'Code')
    const cwd = chat.cwd
    h.prepareNew({ cwd }, claude.id, text)
    const spare = t.last()
    put(cwd, 'CLAUDE.md')
    const made = h.createChat({ cwd }, { adopt: true })
    h.send({ chatId: made.id, to: claude.id, text })
    c.check('A new chat too: instructions written while typing are read', spare.disposed && !spare.sent.length && t.seen.filter((s) => s.sent.length).at(-1) !== spare)
    // A sign-in made in a terminal shows in the sign-in folder's own file before the app hears of it.
    const own = path.join(c.work, 'fast83-signed-in')
    fs.mkdirSync(own, { recursive: true })
    const signIn = (who: string): string => {
      fs.writeFileSync(path.join(own, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: who, organizationUuid: 'org' } }))
      return signedInAs(own)
    }
    c.same('Who the sign-in folder says is signed in, read again once it changes', [signIn('first'), signIn('second-person'), signedInAs(path.join(own, 'none'))], ['first:org', 'second-person:org', ''])
  } finally {
    await h.dispose()
  }
}

/** A quick reply has the short briefing, and still does what the person said to always do. */
async function checkPreferences(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-preferences')
  const { h, claude } = t
  try {
    h.updateSettings({ leadId: claude.id, memoryEnabled: true })
    const chat = t.chatIn('preferences', 'Words')
    h['memory'].save({ title: 'Language', body: 'Always answer in Bosnian.', kind: 'preference', scope: null }, 'you')
    h['memory'].save({ title: 'Guessed', body: 'Seems to like long answers.', kind: 'preference', scope: null, trust: 'inferred', waiting: true }, 'review')
    h['memory'].save({ title: 'Elsewhere', body: 'Answer in French here.', kind: 'preference', scope: path.join(c.work, 'fast83-another') }, 'you')
    t.say(chat, 'hi')
    const quick = t.last()
    const said = quick.sent.at(-1)!
    const carried = said.text
    c.check('The greeting goes the quick way', quick.o.jsonOnly === true && quick.o.tools.length === 0)
    c.check('And carries the saved preference', carried.includes('Always answer in Bosnian.'), carried)
    c.check('Only confirmed ones, and only for this folder', !carried.includes('long answers') && !carried.includes('French'), carried)
    t.reply(chat, 'Bok.')
    h.updateSettings({ memoryEnabled: false })
    t.say(chat, 'thanks')
    const off = t.lastSent()
    c.check('With memory off nothing from it is sent', !off.text.includes('Bosnian'), off.text)
  } finally {
    await h.dispose()
  }
}

/**
 * The demo must not touch this computer's real sign-in. A stand-in takes Claude's place for this check:
 * Node itself, run in a folder where `auth` is a script that only notes it was started.
 */
async function checkSignOut(c: Ctx): Promise<void> {
  const t = await team(c, 'fast83-signout')
  const { h } = t
  const here = process.cwd()
  const asNode = process.env.ELECTRON_RUN_AS_NODE
  try {
    const dir = path.join(c.work, 'fast83-standin')
    fs.mkdirSync(dir, { recursive: true })
    const marker = path.join(dir, 'started.txt')
    fs.rmSync(marker, { force: true })
    fs.writeFileSync(path.join(dir, 'auth.js'), `require('fs').appendFileSync(${JSON.stringify(marker)}, process.argv.slice(2).join(' ') + '\\n')\n`)
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}')
    process.env.ELECTRON_RUN_AS_NODE = '1'
    process.chdir(dir)
    h.updateSettings({ claudePath: process.execPath })
    const started = (): string => (fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : '')
    const main = h.accounts.accounts.find((a) => a.provider === 'claude' && !a.configDir && !a.spawned)!
    const state = (id: string) => h.accounts.statuses.get(id)?.state
    h.accounts.login(main.id)
    c.same('Demo sign in starts no program', started(), '')
    h.accounts.cancelLogin(main.id)
    await h.accounts.logout(main.id)
    const quiet = started() === ''
    c.check('Demo sign out starts no program', quiet, started())
    c.same('Demo sign out only marks the account signed out', state(main.id), 'signed-out')
    // ChatGPT's program cannot be stood in for, so it is only asked once the demo is known to run nothing.
    const gpt = h.accounts.accounts.find((a) => a.provider === 'chatgpt' && !a.spawned)
    if (quiet && gpt) {
      await h.accounts.logout(gpt.id)
      c.same('The same for a ChatGPT account', state(gpt.id), 'signed-out')
    }
    await h.removeAccount(main.id)
    c.check('Demo removal starts no program', started() === '' && !h.accounts.accounts.some((a) => a.id === main.id), started())
  } finally {
    process.chdir(here)
    if (asNode === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = asNode
    await h.dispose()
  }
}

/**
 * The Claude runtime itself, its program stood in for by two objects. Building the real runtime starts
 * the program, so `start` is held back while these are built: nothing runs on this computer.
 */
async function checkRuntime(c: Ctx): Promise<void> {
  const events: RuntimeEvent[] = []
  const log: string[] = []
  const make = (answers: () => Promise<void>) => {
    const proto = ClaudeRuntime.prototype as unknown as { start(): void }
    const start = proto.start
    let rt: ClaudeRuntime
    try {
      proto.start = () => {}
      rt = new ClaudeRuntime({ permission: 'auto', tools: [], host: { emit: (e: RuntimeEvent) => events.push(e) } } as unknown as RuntimeOptions)
    } finally {
      proto.start = start
    }
    const inner = rt as unknown as { q: unknown; input: { push(m: { message: { content: unknown } }): void; close(): void }; onMessage(m: unknown): void }
    inner.q = { applyFlagSettings: (s: { effortLevel: string | null }) => { log.push(`effort ${s.effortLevel}`); return answers() }, interrupt: async () => {}, close: () => {} }
    inner.input = { push: (m) => void log.push(`message ${String(m.message.content)}`), close: () => {} }
    return { rt, inner }
  }
  const said = (text: string, effort?: string): TurnInput => ({ text, effort, origin: { kind: 'human' } })
  const { rt, inner } = make(async () => {})
  rt.send(said('one'))
  rt.send(said('two', 'low'))
  await c.pause(20)
  rt.send(said('three', 'low'))
  rt.send(said('four'))
  await c.pause(20)
  c.same('The effort is set before its message, kept while it holds, and put back', log, ['message one', 'effort low', 'message two', 'message three', 'effort null', 'message four'])

  inner.onMessage({ type: 'system', subtype: 'init', session_id: 's1', model: 'claude-opus-5-6' })
  c.check('While the first words are on their way the window says it waits for the model', events.some((e) => e.type === 'status' && e.text === 'Waiting for the model'))

  log.length = 0
  const wait = ClaudeRuntime.effortWaitMs
  ClaudeRuntime.effortWaitMs = 30
  const slow = make(() => new Promise<void>(() => {}))
  slow.rt.send(said('held', 'low'))
  c.check('Words cannot be steered ahead of a message still waiting', !slow.rt.steer!(said('me too')))
  await c.pause(120)
  c.same('A change that never answers does not hold the message', log, ['effort low', 'message held'])

  log.length = 0
  events.length = 0
  const stopped = make(() => new Promise<void>(() => {}))
  stopped.rt.send(said('never', 'low'))
  await stopped.rt.interrupt()
  await c.pause(120)
  c.check('Stopped while it waits, the message is not sent after all', !log.includes('message never') && events.some((e) => e.type === 'turn-end' && e.status === 'interrupted'), log.join(', '))
  ClaudeRuntime.effortWaitMs = wait
  for (const r of [rt, slow.rt, stopped.rt]) r.dispose()
}

export default checkFast
