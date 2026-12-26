// The small things of 10.0 that are felt every day. The rules are checked here; the screens with a step script.
import fs from 'node:fs'
import path from 'node:path'
import { HeldAnswers, onePress, startsMessage, TAKE_BACK_MS } from '../../src/shared/details'
import type { Ctx } from './ctx'

const src = (f: string): string => fs.readFileSync(path.join(process.cwd(), 'src', f), 'utf8')
const press = (key: string, more: object = {}): boolean => startsMessage({ key, ctrlKey: false, metaKey: false, altKey: false, ...more })

const ask = (question: string, labels: string[] = ['Blue', 'Green'], more: object = {}): Parameters<typeof onePress>[0] => [{ question, options: labels.map((label) => ({ label })), ...more }]

export default async function details10({ check, same, pause }: Ctx): Promise<void> {
  // ───────────── just start typing ─────────────
  same('typing: a letter, a digit, a slash, a letter with a mark and a dead key all start a message', ['a', 'B', '7', '/', 'č', 'Dead'].map((k) => press(k)), [true, true, true, true, true, true])
  same('typing: space, Enter, Tab, arrows and Escape do not', [' ', 'Enter', 'Tab', 'ArrowDown', 'Escape'].map((k) => press(k)), [false, false, false, false, false])
  same('typing: shortcuts do not, but AltGr letters do', [press('k', { ctrlKey: true }), press('k', { metaKey: true }), press('u', { altKey: true }), press('@', { ctrlKey: true, altKey: true, altGraph: true })], [false, false, false, true])
  check('typing: the message box listens for it, and only when it can be seen', /startsMessage\(/.test(src('renderer/src/components/chat/Composer.tsx')) && /elementFromPoint/.test(src('renderer/src/components/chat/Composer.tsx')))

  // ───────────── one press answers ─────────────
  same('answers: one question with one choice takes one press; several choices and several questions do not', [onePress(ask('Which colour?')), onePress(ask('Which colours?', ['a', 'b'], { multiSelect: true })), onePress([...ask('Colour?'), ...ask('Size?')]), onePress(ask('Which?', []))], [true, false, false, false])
  same('answers: anything that sounds final is still picked first and then sent', [onePress(ask('Delete the old database?', ['Yes', 'No'])), onePress(ask('What next?', ['Publish it', 'Wait'])), onePress(ask('How should I go on?', ['Keep', 'Overwrites the file'])), onePress([{ question: 'Which plan?', options: [{ label: 'Plan A', description: 'sends the mail to everyone' }] }])], [false, false, false, false])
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
}
