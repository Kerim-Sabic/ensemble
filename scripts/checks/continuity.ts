import type { Ctx } from './ctx'
import type { AgentState, Chat, Folder } from '../../src/shared/types'
import type { InboxItem } from '../../src/shared/watches'
import { needCount, chatOrder, nextWant, wantDetail, wantSignature, wants, type Want, type WantInput } from '../../src/renderer/src/lib/travel'
import { boardOf, findChats, pruneQuiet, RECENT_MAX, RECENT_MS } from '../../src/renderer/src/lib/board'
import { ASIDE_KEPT, createDrafts, draftLine, DRAFTS_KEPT, DRAFTS_KEY, failedTarget, hasBox, LEGACY_NEW, newSlot, onSlotChange, pathKey, restoreMode, type Draft } from '../../src/renderer/src/components/chat/drafts'
import { NO_EXTRAS } from '../../src/renderer/src/components/chat/composer/extras'

// Picking work up again (7.0.4 workflow): one list of where the user is wanted (the new-chat screen, Mission control
// and Alt+J share it), Mission control's board and search, and drafts kept per chat and per project so words and files
// never wait in the wrong project's new chat. Sums only; the screens are in NowView.tsx, ChatView.tsx and Composer.tsx.

const H = 3_600_000
const NOW = Date.parse('2026-12-17T15:00:00Z')
const chat = (id: string, extra: Partial<Chat> = {}): Chat => ({ id, title: id, cwd: 'C:\\work\\' + id, createdAt: NOW - 48 * H, updatedAt: NOW - 30 * H, permission: 'ask', sessions: {}, ...extra }) as Chat
type Agent = WantInput['agents'][string]
const agent = (chatId: string, accountId: string, phase: AgentState['phase'], extra: Partial<Agent> = {}): [string, Agent] => [`${chatId}:${accountId}`, { chatId, accountId, phase, ...extra }]
const show = (l: Want[]): string[] => l.map((w) => (w.kind === 'inbox' ? `inbox:${w.count}` : `${w.chatId}:${w.why}`))
const draft = (text: string, extra: Partial<Draft> = {}): Draft => ({ text, attachments: [], extras: NO_EXTRAS, undo: null, ...extra })

/** A storage that can be told to fail, as a full disk or a locked-down profile does. */
function memoryStorage(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed))
  const box = { failRead: false, failWrite: false, writes: 0, data }
  return Object.assign(box, {
    getItem(k: string): string | null {
      if (box.failRead) throw new Error('SecurityError: storage is disabled')
      return data.get(k) ?? null
    },
    setItem(k: string, v: string): void {
      if (box.failWrite) throw new Error('QuotaExceededError')
      box.writes++
      data.set(k, v)
    },
  })
}
const sync = { schedule: (fn: () => void) => (fn(), 0), cancel: () => undefined }

export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── where the user is wanted ─────────────
  const folders: Folder[] = [{ id: 'f-harbor', name: 'Harbor', order: 0 } as Folder]
  const chats = [
    chat('plan', { folderId: 'f-harbor', title: 'Plan the launch sequence', cwd: 'C:\\work\\harbor' }),
    chat('search', { title: 'Polish the new search results', cwd: 'C:\\work\\northwind' }),
    chat('a11y', { title: 'Check the accessibility report', cwd: 'C:\\work\\atlas', updatedAt: NOW - 20 * 60_000 }),
    chat('audit', { title: 'Audit dependency licences', cwd: 'C:\\work\\atlas', recovery: { at: NOW - 3 * H, tasks: ['t1'], agents: ['lead'] } }),
    chat('guide', { title: 'Write the onboarding guide', cwd: 'C:\\work\\atlas', goal: { id: 'g', text: 'Ship the guide', status: 'blocked', round: 4, maxRounds: 12, check: 'fresh', createdAt: NOW - 2 * H, log: [], note: 'Needs the API keys page signed off' } }),
    chat('pricing', { folderId: 'f-harbor', title: 'Review the pricing page copy', cwd: 'C:\\work\\harbor', updatedAt: NOW - 25 * 60_000 }),
    chat('old', { title: 'Clean up unused feature flags', cwd: 'C:\\work\\atlas', updatedAt: NOW - 26 * H }),
  ]
  const leads = Object.fromEntries(chats.map((x) => [x.id, 'lead']))
  const agents = Object.fromEntries([
    agent('plan', 'mate', 'waiting', { activity: 'Wants to run "pnpm test --filter checkout"', pendingItemId: 'q1' }),
    agent('plan', 'mate2', 'waiting', { activity: 'Wants to open a pull request', pendingItemId: 'q2' }),
    agent('search', 'lead', 'tool', { activity: 'Reading src/search/rank.ts' }),
    agent('a11y', 'lead', 'error'),
  ])
  const order = chatOrder(chats, folders)
  const input: WantInput = { order, agents, inbox: [], unread: new Set(['a11y', 'pricing']), chats, leads, now: NOW }
  const list = wants(input)
  same('attention: every kind of waiting work, most pressing first, one row per chat', show(list), ['plan:ok', 'guide:goal', 'audit:resume', 'a11y:failed', 'pricing:reply'])
  const plan = list[0] as Extract<Want, { kind: 'chat' }>
  same('attention: a waiting teammate opens on that teammate, at the question it waits on, with the question in its words', [plan.accountId, plan.itemId, plan.text, plan.more], ['mate', 'q1', 'Wants to run "pnpm test --filter checkout"', 1])
  same('attention: work cut short carries when it was cut, a failed reply the chat\'s last change', [list[2].kind === 'chat' && list[2].at, list[3].kind === 'chat' && list[3].at], [NOW - 3 * H, NOW - 20 * 60_000])
  same('attention: a stopped goal says why it stopped', list[1].kind === 'chat' && list[1].text, 'Needs the API keys page signed off')
  check('attention: work under way, an old quiet chat and a chat nobody waits on are not listed', !show(list).some((s) => /^(search|old):/.test(s)))
  same('attention: everything but a reply to read needs the person, one per chat', needCount(list), 4)
  same('attention: a new user with nothing going on sees nothing', wants({ order: [], agents: {}, inbox: null, unread: new Set(), chats: [], leads: {}, now: NOW }), [])
  same('attention: the Inbox unavailable (offline) or empty changes nothing else', show(wants({ ...input, inbox: null })), show(list))

  // Changes between states: each entry leaves the moment the real state does.
  const answered = { ...agents, ...Object.fromEntries([agent('plan', 'mate', 'tool', { activity: 'Running pnpm test' }), agent('plan', 'mate2', 'idle')]) }
  same('attention: once the questions are answered the chat leaves the list', show(wants({ ...input, agents: answered }))[0], 'guide:goal')
  const resumed = chats.map((x) => (x.id === 'audit' ? { ...x, recovery: null } : x))
  check('attention: once Continue has picked the work up (recovery cleared) it leaves the list', !show(wants({ ...input, chats: resumed })).includes('audit:resume'))
  check('attention: a reply that has been read (unread cleared) leaves the list', !show(wants({ ...input, unread: new Set(['a11y']) })).includes('pricing:reply'))
  same('attention: a lead that failed and then answered again is a reply, not a failure', show(wants({ ...input, agents: { ...agents, ...Object.fromEntries([agent('a11y', 'lead', 'idle')]) } })).includes('a11y:reply'), true)
  check('attention: a chat that was deleted is never listed, even with a stale unread mark', !show(wants({ ...input, unread: new Set(['gone', 'pricing']) })).some((s) => s.startsWith('gone')))

  // The Inbox: questions tied to a chat show on that chat; the others as one row with their count.
  const item = (id: string, extra: Partial<InboxItem> = {}): InboxItem => ({ id, kind: 'needs-you', title: id, body: '', at: NOW, read: false, done: false, ...extra }) as InboxItem
  const inbox = [item('perm', { approval: { chatId: 'pricing', requestId: 'r', expiresAt: NOW + H }, title: 'Allow a deploy preview?' }), item('w1'), item('w2'), item('lapsed', { approval: { chatId: 'old', requestId: 'x', expiresAt: NOW - 1 } }), item('done', { done: true })]
  const withInbox = wants({ ...input, inbox })
  same('attention: Inbox questions tied to a chat sit with the chat; the rest are one counted row after the decisions', show(withInbox), ['plan:ok', 'pricing:asked', 'guide:goal', 'inbox:2', 'audit:resume', 'a11y:failed'])
  same('attention: each question of the Inbox counts by itself, a chat once', needCount(withInbox), 7)
  same('attention: Alt+J still steps past the chat already open', show([nextWant(list, { chatId: 'plan', view: 'chat' })!]), ['guide:goal'])
  same('attention: Alt+J from Mission control goes to the first', show([nextWant(list, { chatId: 'plan', view: 'now' })!]), ['plan:ok'])
  same('attention: consecutive jumps reach every item and wrap', list.map(w => nextWant(list, { chatId: w.kind === 'chat' ? w.chatId : null, view: 'chat' })), [...list.slice(1), list[0]])
  same('attention: the Inbox can be in the middle of the list', nextWant(withInbox, { chatId: null, view: 'inbox' }), withInbox[4])
  const removed = wants({ ...input, chats: chats.filter(c => c.id !== 'plan' && c.id !== 'pricing'), inbox })
  same('attention: a missing chat cannot be opened and its pending Inbox question stays in the Inbox', show(removed), ['guide:goal', 'inbox:3', 'audit:resume', 'a11y:failed'])

  // How a row reads.
  same('attention: rows say what is asked and the step it leads to', [wantDetail(plan, 'Hello'), wantDetail(list[3], 'Main'), wantDetail({ kind: 'inbox', count: 2 })], [
    { reason: 'Hello needs your OK: wants to run "pnpm test --filter checkout" · 1 more here', action: 'Decide', tone: 'warn' },
    { reason: "Main's last reply ended with a problem", action: 'See why', tone: 'bad' },
    { reason: '2 questions in the Inbox', action: 'Open Inbox', tone: 'warn' },
  ])

  // Redraws: the list's signature ignores what streams in, and follows what matters.
  const lead = (): string => 'lead'
  const base = { agents, unread: { 'a11y:lead': 1, 'pricing:lead': 2 }, chats }
  const sig = wantSignature(base, lead)
  const streaming = { ...base, agents: { ...agents, ...Object.fromEntries([agent('search', 'lead', 'tool', { activity: 'Reading src/search/index.ts', steps: 9 } as Partial<Agent>)]) } }
  same('attention: a teammate at work writing and reading leaves the signature alone (no redraw per word)', wantSignature(streaming, lead), sig)
  const moreUnread = { ...base, unread: { ...base.unread, 'pricing:lead': 3 } }
  same('attention: a second unread reply in the same chat does not redraw either', wantSignature(moreUnread, lead), sig)
  check('attention: a new question does change it', wantSignature({ ...base, agents: { ...agents, ...Object.fromEntries([agent('search', 'lead', 'waiting', { activity: 'Allow?' })]) } }, lead) !== sig)

  // Many chats: a busy team stays quick and complete.
  const many = Array.from({ length: 400 }, (_, i) => chat(`c${i}`, { updatedAt: NOW - i * 60_000, recovery: i % 50 === 0 ? { at: NOW - i * 1000, tasks: [], agents: ['lead'] } : null }))
  const manyAgents = Object.fromEntries(Array.from({ length: 120 }, (_, i) => agent(`c${i}`, 'lead', i % 30 === 0 ? 'waiting' : 'tool', { activity: 'Working' })))
  const t0 = performance.now()
  const big = wants({ order: chatOrder(many, []), agents: manyAgents, inbox: [], unread: new Set(many.slice(0, 40).map((x) => x.id)), chats: many, leads: Object.fromEntries(many.map((x) => [x.id, 'lead'])), now: NOW })
  const took = performance.now() - t0
  same('attention: 400 chats and 120 agents, every waiting chat listed once', [big.filter((w) => w.kind === 'chat' && w.why === 'ok').length, big.filter((w) => w.kind === 'chat' && w.why === 'resume').length, new Set(show(big).map((s) => s.split(':')[0])).size === big.length], [4, 7, true])
  check(`attention: and in well under a frame (${took.toFixed(1)} ms)`, took < 50, `${took} ms`)

  // ───────────── Mission control's board ─────────────
  const board = (now: number, quietAt: Record<string, number> = {}) => boardOf({ chats, live: new Set(['search', 'plan']), quietAt, now }, ['plan'])
  const b1 = board(NOW)
  same('board: chats at work, the one waiting for you first', b1.live.map((x) => x.id), ['plan', 'search'])
  same('board: recent means changed in the last 45 minutes, newest first', b1.recent.map((x) => x.id), ['a11y', 'pricing'])
  same('board: the window moves with the clock, so a chat leaves when its time is up', board(NOW + 21 * 60_000).recent.map((x) => x.id), ['a11y'])
  same('board: a chat seen at work stays for 45 minutes from when it stopped, not from its last write', board(NOW, { audit: NOW - 10 * 60_000 }).recent.map((x) => x.id), ['audit', 'a11y', 'pricing'])
  same('board: and goes when that is over', board(NOW + RECENT_MS, { audit: NOW - 10 * 60_000 }).recent.map((x) => x.id), [])
  same('board: at most six recent chats', boardOf({ chats: many, live: new Set(), quietAt: {}, now: NOW }).recent.length, RECENT_MAX)
  same('board: a clock set wrong (a time far ahead) does not keep a chat on the board', boardOf({ chats: [chat('future', { updatedAt: NOW + 5 * H })], live: new Set(), quietAt: {}, now: NOW }).recent.length, 0)
  same('board: times past the window are dropped, the rest kept', pruneQuiet({ a: NOW - 10 * 60_000, b: NOW - 2 * H }, NOW), { a: NOW - 10 * 60_000 })

  // ───────────── search across every chat ─────────────
  const ids = (l: Chat[]): string[] => l.map((x) => x.id)
  same('search: nothing typed, nothing listed', findChats(chats, '  ', { folders }), [])
  same('search: by project folder, those waiting for you first, then the newest', ids(findChats(chats, 'atlas', { folders, wanted: ['guide', 'audit'] })), ['guide', 'audit', 'a11y', 'old'])
  same('search: by sidebar folder name', ids(findChats(chats, 'harbor', { folders })), ['pricing', 'plan'])
  same('search: every word must match, in any order and case', ids(findChats(chats, 'REPORT check', { folders })), ['a11y'])
  same('search: accents do not matter', ids(findChats([chat('cafe', { title: 'Café menu redesign' })], 'cafe menu', { folders })), ['cafe'])
  same('search: by the last words said in it', ids(findChats([chat('s', { snippet: 'The flaky step is the webhook retry' })], 'webhook', { folders })), ['s'])
  same('search: at work before quiet when nothing waits', ids(findChats(chats, 'work', { folders, live: new Set(['search']) }))[0], 'search')

  // ───────────── drafts per chat and per project ─────────────
  same('drafts: two ways of writing the same Windows folder are one project', [pathKey('C:/Work/Harbor/', true), newSlot('c:\\work\\harbor', true)], ['c:\\work\\harbor', 'new:c:\\work\\harbor'])
  check('drafts: on other systems case matters', newSlot('/Users/a/Harbor', false) !== newSlot('/Users/a/harbor', false))
  const store = memoryStorage({ [DRAFTS_KEY]: JSON.stringify({ [LEGACY_NEW]: { text: 'Retry the checkout test' }, chatA: { text: 'keep going', attachments: [{ path: 'C:\\work\\harbor\\a.png', name: 'a.png' }] } }) })
  let clock = NOW
  const d = createDrafts(store, { now: () => clock, ...sync })
  const harbor = newSlot('C:\\work\\harbor', true)
  const atlas = newSlot('C:\\work\\atlas', true)
  const northwind = newSlot('C:\\work\\northwind', true)
  same('drafts: a chat keeps its own draft and its files across a restart', [d.get('chatA')?.text, d.get('chatA')?.attachments.length], ['keep going', 1])
  same('drafts: the one shared new-chat draft of earlier versions goes to the first project that opens a new chat, with that folder', [d.load(harbor, 'C:\\work\\harbor')?.text, d.get(harbor)?.cwd, d.get(LEGACY_NEW)], ['Retry the checkout test', 'C:\\work\\harbor', undefined])
  same('drafts: and only to that one', d.load(atlas, 'C:\\work\\atlas'), undefined)
  same('drafts: switching away without typing, the adopted draft is still listed with its folder (Continue working)', d.list().map(([slot, x]) => [slot, x.cwd || null]), [[harbor, 'C:\\work\\harbor'], ['chatA', null]])
  const fixtures = { path: 'C:\\work\\harbor\\fixtures.json', name: 'fixtures.json' } as Draft['attachments'][number]
  d.set(harbor, draft('Retry the checkout test with the new fixtures', { cwd: 'C:\\work\\harbor', attachments: [fixtures] }))
  same('drafts: a new chat opened on another project shows that project\'s (empty) draft, not Harbor\'s words and files', d.load(northwind, 'C:\\work\\northwind'), undefined)
  same('drafts: and Harbor\'s draft is still there to go back to, with its folder and time', [d.get(harbor)?.cwd, d.get(harbor)?.at], ['C:\\work\\harbor', NOW])

  // The box: which slot changes carry the message along, which show the other slot's own draft.
  const pick = (seq: number, from: string, to: string) => ({ seq, from, to })
  same('drafts: picking another folder for the message being written carries it', onSlotChange(harbor, atlas, pick(3, 'C:\\work\\harbor', 'C:/Work/Atlas'), 2, true), 'carry')
  same('drafts: a pick already handled does not carry twice', onSlotChange(harbor, atlas, pick(3, 'C:\\work\\harbor', 'C:\\work\\atlas'), 3, true), 'load')
  same('drafts: a new chat opened from another chat (no pick) does not carry', onSlotChange(harbor, atlas, null, 0, true), 'load')
  same('drafts: an old pick does not carry a later, unrelated switch', onSlotChange(atlas, northwind, pick(3, 'C:\\work\\harbor', 'C:\\work\\atlas'), 2, true), 'load')
  same('drafts: opening a chat never carries a new chat\'s message into it', onSlotChange(harbor, 'chatA', pick(4, 'C:\\work\\harbor', 'C:\\work\\atlas'), 3, true), 'load')
  // The box marks the newest pick as seen on every change of slot (Composer.tsx): a pick made while a chat was open
  // (handled = its seq after the chat → new chat switch) cannot carry a later new-chat switch that happens to match it.
  same('drafts: a stale pick, seen on the switch that followed it, does not carry a later matching switch', onSlotChange(harbor, atlas, pick(5, 'C:\\work\\harbor', 'C:\\work\\atlas'), 5, true), 'load')

  clock = NOW + 60_000
  same('drafts: carrying into an empty folder moves the message and its files', [d.carry(harbor, atlas, 'C:\\work\\atlas'), d.get(harbor), d.get(atlas)?.text, d.get(atlas)?.attachments.length, d.get(atlas)?.cwd], ['moved', undefined, 'Retry the checkout test with the new fixtures', 1, 'C:\\work\\atlas'])
  const coupon = { path: 'C:\\work\\harbor\\coupon.png', name: 'coupon.png' } as Draft['attachments'][number]
  d.set(harbor, draft('Also check the coupon field', { attachments: [coupon], extras: { ...NO_EXTRAS, mode: 'thorough' } }))
  d.set(atlas, { ...d.get(atlas)!, extras: { ...NO_EXTRAS, kind: 'goal' } })
  const both = d.carry(harbor, atlas, 'C:\\work\\atlas')
  const at = d.get(atlas)!
  same('drafts: carried onto a folder that has its own draft, both are kept apart: the carried one in the box, the folder\'s own set aside', [both, at.text, at.attachments.map((a) => a.name), at.aside?.map((a) => [a.why, a.text, a.attachments.map((f) => f.name)])], ['kept-both', 'Also check the coupon field', ['coupon.png'], [['earlier', 'Retry the checkout test with the new fixtures', ['fixtures.json']]]])
  same('drafts: and each keeps its own options (the way of working, the goal)', [at.extras.mode, at.aside?.[0].extras.kind], ['thorough', 'goal'])
  same('drafts: an empty box carries nothing, and the folder\'s own draft shows', d.carry(harbor, atlas, 'C:\\work\\atlas'), 'none')

  const equalText = createDrafts(null, { ...sync })
  equalText.set(harbor, draft('Check the logs'))
  equalText.set(atlas, draft('Check the logs', { extras: { ...NO_EXTRAS, kind: 'loop', every: 300000 } }))
  same('drafts: identical wording does not erase a scheduled version', [equalText.carry(harbor, atlas, '/Atlas'), equalText.get(atlas)?.aside?.[0]?.extras.every], ['kept-both', 300000])
  equalText.set(harbor, draft('Check the logs'))
  same('drafts: an exact duplicate does not add a second copy', [equalText.carry(harbor, atlas, '/Atlas'), equalText.get(atlas)?.aside?.length], ['moved', 1])

  // Sent, and messages set aside.
  d.clearBox(atlas)
  same('drafts: sending empties the box, and what was set aside stays', [hasBox(d.get(atlas)), d.get(atlas)?.aside?.length], [false, 1])
  same('drafts: putting it back takes it out of the slot\'s set-aside list', [d.takeAside(atlas, 0)?.text, d.get(atlas)], ['Retry the checkout test with the new fixtures', undefined])
  for (let i = 0; i < ASIDE_KEPT + 2; i++) d.setAside('chatA', { text: `failed ${i}`, attachments: [], extras: NO_EXTRAS, why: 'failed' })
  same('drafts: at most five set aside in one slot, the newest kept, the box untouched', [d.get('chatA')?.aside?.length, d.get('chatA')?.aside?.[0].text, d.get('chatA')?.text], [ASIDE_KEPT, 'failed 2', 'keep going'])
  d.set('chatA', { ...d.get('chatA')!, text: 'keep going, newer' })
  same('drafts: typing in the box keeps what is set aside', d.get('chatA')?.aside?.length, ASIDE_KEPT)
  same('drafts: a row that names a slot with only a failed message says so', draftLine({ text: '', attachments: [], aside: [{ text: 'first, private to Harbor', attachments: [], extras: NO_EXTRAS, at: NOW, why: 'failed' }] }), 'Did not send: first, private to Harbor')

  // A message that did not send: where it goes back to.
  same('failed send: back to where it was written, or to the chat made for it', [failedTarget(harbor, null), failedTarget(harbor, 'chatNew')], [harbor, 'chatNew'])
  same('failed send: into the box only when that box is still showing and empty', [restoreMode(harbor, harbor, false), restoreMode(harbor, harbor, true), restoreMode(harbor, northwind, false), restoreMode('chatNew', harbor, false)], ['box', 'aside', 'aside', 'aside'])
  same('failed send: keep it outside React when the message box is closed', restoreMode(harbor, null, false), 'aside')

  // Saved and survived: the signature follows which slots hold a draft and how much is set aside, not each key typed.
  const sig1 = d.signature()
  let told = 0
  const off = d.subscribe(() => told++)
  d.set('chatA', { ...d.get('chatA')!, text: d.get('chatA')!.text + ' now' })
  same('drafts: typing in a draft does not tell the lists to redraw', [d.signature(), told], [sig1, 0])
  d.takeAside('chatA', 0)
  same('drafts: a message put back or discarded does', [d.signature() !== sig1, told], [true, 1])
  const sig2 = d.signature()
  const one = d.takeAside('chatA', 0)!
  d.setAside('chatA', { ...one, text: 'swapped in' })
  check('drafts: a swap (one out, one in, same count) still tells the box to redraw its notice', d.signature() !== sig2 && told === 3)
  d.takeAside('chatA', d.get('chatA')!.aside!.length - 1)
  d.setAside('chatA', one)
  off()
  const saved = JSON.parse(store.data.get(DRAFTS_KEY) || '{}')
  same('drafts: what is saved is what is worth keeping, with what is set aside', [Object.keys(saved).sort(), saved.chatA.aside.length], [['chatA'], ASIDE_KEPT - 1])
  const again = createDrafts(store, sync)
  same('drafts: a restart reads it back, set-aside messages included', [again.get('chatA')?.text, again.get('chatA')?.aside?.length], ['keep going, newer now', ASIDE_KEPT - 1])
  same('drafts: set-aside entries of the wrong shape are dropped on reading', createDrafts(memoryStorage({ [DRAFTS_KEY]: JSON.stringify({ c: { text: 'x', aside: [1, null, { text: '' }, { text: 'ok', why: 'odd' }] } }) }), sync).get('c')?.aside?.map((a) => [a.text, a.why]), [['ok', 'failed']])

  // Storage that fails: drafts keep working for as long as the window is open.
  const broken = memoryStorage()
  broken.failRead = true
  broken.failWrite = true
  let survived = true
  try {
    const b = createDrafts(broken, sync)
    b.set('chatB', draft('still here'))
    b.setAside('chatB', { text: 'did not send', attachments: [], extras: NO_EXTRAS, why: 'failed' })
    survived = b.get('chatB')?.text === 'still here' && b.get('chatB')?.aside?.length === 1 && b.list().length === 1
  } catch {
    survived = false
  }
  check('drafts: storage that cannot be read or written (disabled, full) never loses the draft or a failed message in the open window', survived)
  same('drafts: unreadable saved data starts empty instead of failing', createDrafts(memoryStorage({ [DRAFTS_KEY]: '{not json' }), sync).list(), [])
  same('drafts: saved data of the wrong shape is ignored', createDrafts(memoryStorage({ [DRAFTS_KEY]: '[1,2,3]' }), sync).list(), [])
  const cap = memoryStorage()
  const capped = createDrafts(cap, sync)
  for (let i = 0; i < DRAFTS_KEPT + 15; i++) capped.set(`chat${i}`, draft(`draft ${i}`))
  const kept = Object.keys(JSON.parse(cap.data.get(DRAFTS_KEY) || '{}'))
  same('drafts: at most sixty are saved, the most recently changed', [kept.length, kept.includes('chat0'), kept.includes(`chat${DRAFTS_KEPT + 14}`)], [DRAFTS_KEPT, false, true])
}
