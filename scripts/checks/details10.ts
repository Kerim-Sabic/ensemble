// The small things of 10.0 that are felt every day. The rules are checked here; the screens with a step script.
import fs from 'node:fs'
import path from 'node:path'
import { chimeFor, CHIMES, cleanAnswer, costlyModelChange, HeldAnswers, onePress, taskbarProgress, startsMessage, TAKE_BACK_MS } from '../../src/shared/details'
import { draggable } from '../../src/main/drag-out'
import { helperModelEnv } from '../../src/main/providers/claude'
import { CARRY_ON, QUIET_MS } from '../../src/shared/quiet'
import type { AgentSession } from '../../src/main/session'
import type { Ctx } from './ctx'

const src = (f: string): string => fs.readFileSync(path.join(process.cwd(), 'src', f), 'utf8')
const press = (key: string, more: object = {}): boolean => startsMessage({ key, ctrlKey: false, metaKey: false, altKey: false, ...more })

const ask = (question: string, labels: string[] = ['Blue', 'Green'], more: object = {}): Parameters<typeof onePress>[0] => [{ question, options: labels.map((label) => ({ label })), ...more }]

export default async function details10({ check, same, pause, until, freshHub, work }: Ctx): Promise<void> {
  // ───────────── just start typing ─────────────
  same('typing: a letter, a digit, a slash, a letter with a mark and a dead key all start a message', ['a', 'B', '7', '/', 'č', 'Dead'].map((k) => press(k)), [true, true, true, true, true, true])
  same('typing: space, Enter, Tab, arrows and Escape do not', [' ', 'Enter', 'Tab', 'ArrowDown', 'Escape'].map((k) => press(k)), [false, false, false, false, false])
  same('typing: shortcuts do not, but AltGr letters do', [press('k', { ctrlKey: true }), press('k', { metaKey: true }), press('u', { altKey: true }), press('@', { ctrlKey: true, altKey: true, altGraph: true })], [false, false, false, true])
  check('typing: the message box listens for it, and only when it can be seen', /startsMessage\(/.test(src('renderer/src/components/chat/Composer.tsx')) && /elementFromPoint/.test(src('renderer/src/components/chat/Composer.tsx')))

  // ───────────── one press answers ─────────────
  same('answers: one question with one choice takes one press; several choices and several questions do not', [onePress(ask('Which colour?')), onePress(ask('Which colours?', ['a', 'b'], { multiSelect: true })), onePress([...ask('Colour?'), ...ask('Size?')]), onePress(ask('Which?', []))], [true, false, false, false])
  same('answers: anything that sounds final is still picked first and then sent', [onePress(ask('Delete the old database?', ['Yes', 'No'])), onePress(ask('What next?', ['Publish it', 'Wait'])), onePress(ask('How should I go on?', ['Keep', 'Overwrites the file'])), onePress([{ question: 'Which plan?', options: [{ label: 'Plan A', description: 'sends the mail to everyone' }] }])], [false, false, false, false])
  const final = ['Deleting the old rows is next, fine?', 'Is removing it right?', 'Was the order cancelled?', 'It is overwritten then, fine?', 'Can it be sent?', 'Dropping the table, yes?', 'Start the deployment?', 'This can’t be undone. Go on?', 'Datenbank löschen?', 'Izbriši bazu?']
  same('answers: a word that sounds final counts in every form, and a text with letters English does not have is never judged', final.filter((q) => onePress(ask(q))), [])
  const plain = ['Postgres or SQLite?', 'A dropdown or tabs?', 'Show the bookmarks “first”, or last?', 'Is the payload small – or large?', 'Which signal colour?']
  same('answers: words that only begin like one of them still take one press', plain.filter((q) => !onePress(ask(q))), [])
  same('answers: the time to take it back is five seconds', TAKE_BACK_MS, 5000)
  const given: string[] = []
  const held = new HeldAnswers(60)
  held.hold('q1', 'Blue', () => given.push('Blue'))
  held.hold('q1', 'Green', () => given.push('Green'))
  held.hold('q2', 'Red', () => given.push('Red'))
  held.takeBack('q2')
  same('answers: nothing is sent at once, and a second press takes the place of the first', [given.length, held.get('q1')?.label, held.get('q2')], [0, 'Green', undefined])
  await pause(200)
  same('answers: after the wait only the last press is sent, once, and what was taken back never is', [given, held.get('q1')], [['Green'], undefined])

  const cards = src('renderer/src/components/chat/Cards.tsx')
  check('answers: an answer key does one thing, so with Live open it does not also open an agent’s window', /e\.preventDefault\(\)\n[^\n]*\n\s*e\.stopPropagation\(\)/.test(cards.slice(cards.indexOf('function useAnswerKeys'), cards.indexOf('export const QuestionCard')).replace(/\r/g, '')))
  check('typing: while Live is on show its digits stay its own', /\[1-9\][^\n]*querySelector\('\.lv/.test(src('renderer/src/components/chat/Composer.tsx')))

  // ───────────── drag a result out ─────────────
  check('drag: no handle while an earlier moment is on show, as the file on the disk is the newest one', /current\.full && !old \? \(/.test(src('renderer/src/components/result/Bar.tsx')))
  const there = path.join(process.cwd(), 'package.json')
  same('drag: a file that is there goes out; a missing one, a name that is not a full path and nothing at all do not', [draggable(there), draggable(path.join(process.cwd(), 'no-such-file.png')), draggable('package.json'), draggable(''), draggable({ file: there })], [there, null, null, null, null])
  check('drag: only the main window may start one', /ipcMain\.on\('drag-out'[\s\S]{0,200}senderFrame !== win\.webContents\.mainFrame/.test(src('main/index.ts')))
  check('drag: the file list, the result bar and the viewer name their file to drag', ['components/DeliverablesList.tsx', 'components/result/Bar.tsx', 'components/Viewer.tsx'].every((f) => src(`renderer/src/${f}`).includes('data-drag-path')))

  // ───────────── the person's model for hidden helpers ─────────────
  same('helpers: with a model picked by hand they run on the agent\u2019s model, forced', helperModelEnv('opus', 'sonnet'), { CLAUDE_CODE_SUBAGENT_MODEL: 'sonnet', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' })
  same('helpers: with nothing named for the run it is the picked model', helperModelEnv('opus', undefined), { CLAUDE_CODE_SUBAGENT_MODEL: 'opus', CLAUDE_CODE_SUBAGENT_MODEL_FORCE: '1' })
  same('helpers: with no model picked by hand Claude chooses as before', [helperModelEnv(null, 'opus'), helperModelEnv(undefined, undefined), helperModelEnv('default', 'default')], [{}, {}, {}])
  check('helpers: a conversation is started with it', src('main/providers/claude.ts').includes('...helperModelEnv(o.account.model, o.model)'))

  // ───────────── a silent program ─────────────
  {
    const { hub } = await freshHub('details10-quiet')
    try {
      const lead = hub.lead()!
      const chat = hub.createChat({ cwd: work, title: 'Quiet' })
      hub.send({ chatId: chat.id, to: lead.id, text: 'Please stop answering' })
      const session = hub['session'](chat, lead) as AgentSession
      const notices = (): string[] => (hub.openChat(chat.id).items[lead.id] || []).flatMap((i) => (i.kind === 'notice' ? [i.text] : []))
      await until('the hung turn is under way', () => !!session['current'])
      await session.lookAtSilence(Date.now() + QUIET_MS - 60_000)
      same('silent: nothing happens before the wait is over', notices().filter((t) => /stopped answering|still answers/.test(t)), [])
      await session.lookAtSilence(Date.now() + QUIET_MS + 1000)
      check('silent: a program that does not answer is started again, and the person is told', notices().some((t) => /stopped answering\. It was started again/.test(t)), notices().join(' | '))
      await until('the turn ends by itself', () => !session['current'])
      check('silent: it carries on in the same turn, told to look before repeating anything', (hub.openChat(chat.id).items[lead.id] || []).some((i) => i.kind === 'assistant' && /carrying on/.test(i.text)) && /Before you repeat any step/.test(CARRY_ON))
    } finally {
      await hub.dispose()
    }
  }

  // ───────────── a costly change of model ─────────────
  same('model: an idle agent, or a short conversation, is changed without a word', [costlyModelChange('Main', 0), costlyModelChange('Main', 30_000)], [null, null])
  check('model: in the middle of a long task it is asked about first, with the size', /Main is in the middle of a task.*about 190,000 tokens/.test(costlyModelChange('Main', 187_300) || ''))
  check('model: the picker under the box and the account page both ask', src('renderer/src/components/chat/composer/ModelPill.tsx').includes('changeModel(account, patch)') && src('renderer/src/components/Accounts.tsx').includes('changeModel(account, { model:'))

  // ───────────── looks ─────────────
  check('looks: the Library waits and stands empty on the same ground as the pictures', (src('renderer/src/components/LibraryView.tsx').match(/page-ground[^"]*bg-surface-2/g) || []).length === 3)
  check('looks: the phone page lets the browser draw dark scroll bars in dark mode', fs.readFileSync(path.join(process.cwd(), 'resources/remote/index.html'), 'utf8').includes('color-scheme: light dark;'))
  check('looks: Sources has no letter tiles', !/SiteLetter/.test(src('renderer/src/components/sources/SourcesView.tsx') + src('renderer/src/components/sources/SourceMark.tsx')))
  check('words: the graph says notes without links, not orphans', src('renderer/src/components/cortex/GraphTab.tsx').includes("'note' : 'notes'} without links"))

  // ───────────── the taskbar ─────────────
  const t = (status: string, createdAt = 100, finishedAt?: number): { status: string; createdAt: number; finishedAt?: number } => ({ status, createdAt, finishedAt })
  same('taskbar: with nothing handed out it only says that work goes on; earlier work does not count', [taskbarProgress([], 50), taskbarProgress([t('done', 10, 20)], 50)], [null, null])
  same('taskbar: three of four tasks over, failed ones included', taskbarProgress([t('done'), t('failed'), t('cancelled'), t('running')], 50), 0.75)
  same('taskbar: never empty and never full while the team works', [taskbarProgress([t('queued'), t('running')], 50), taskbarProgress([t('done')], 50)], [0.03, 0.97])

  // ───────────── a copied answer ─────────────
  same('copy: the outcome line, app notes and Markdown marks are gone', cleanAnswer('Outcome: done\n\n## Your plan\n\nThe **Team** plan is `$29`.\n\nNote from the app: this work is on branch `task/x`, not in the project.\n\nSee [the page](https://example.com/p) and [notes](docs/a.md).'), 'Your plan\n\nThe Team plan is $29.\n\nSee the page (https://example.com/p) and notes.')
  same('copy: a live chart leaves only its title, code stays exactly as written', cleanAnswer('Sales:\n```ui\n{"type":"chart","title":"Sales by month","x":[1]}\n```\n```js\nconst a = `**x**` // [b](c)\n# not a heading\n```'), 'Sales:\n[Sales by month]\nconst a = `**x**` // [b](c)\n# not a heading')
  same('copy: plain words are untouched', cleanAnswer('Hello,\n\nall three tiers are on the page.'), 'Hello,\n\nall three tiers are on the page.')
  check('copy: the answer and the side answer are copied this way, the person\u2019s own words as written', src('renderer/src/components/chat/Transcript.tsx').includes('side="left" clean') && src('renderer/src/components/side/SideSheet.tsx').includes('className="size-7" clean'))

  // ───────────── two soft sounds ─────────────
  same('sounds: finished work has one, everything that wants a look the other', ['Main finished', 'Goal met', 'Loop ended', 'Main stopped with a problem', 'Main has a question', 'The goal needs you', 'Goal stopped before it was met', 'Loop paused'].map(chimeFor), ['done', 'done', 'done', 'needs', 'needs', 'needs', 'needs', 'needs'])
  check('sounds: the two are different, and short', JSON.stringify(CHIMES.done) !== JSON.stringify(CHIMES.needs) && [...CHIMES.done, ...CHIMES.needs].every(([, at]) => at < 0.5))
  check('sounds: a notice plays ours instead of the system\u2019s, and there is a switch', /silent: soft \|\| hub\.settings\.sounds === false/.test(src('main/index.ts')) && src('renderer/src/components/Dialogs.tsx').includes('label="Notice sounds"'))
}
