// The small things of 10.0 that are felt every day. The rules are checked here; the screens with a step script.
import fs from 'node:fs'
import path from 'node:path'
import { startsMessage } from '../../src/shared/details'
import type { Ctx } from './ctx'

const src = (f: string): string => fs.readFileSync(path.join(process.cwd(), 'src', f), 'utf8')
const press = (key: string, more: object = {}): boolean => startsMessage({ key, ctrlKey: false, metaKey: false, altKey: false, ...more })

export default async function details10({ check, same }: Ctx): Promise<void> {
  // ───────────── just start typing ─────────────
  same('typing: a letter, a digit, a slash, a letter with a mark and a dead key all start a message', ['a', 'B', '7', '/', 'č', 'Dead'].map((k) => press(k)), [true, true, true, true, true, true])
  same('typing: space, Enter, Tab, arrows and Escape do not', [' ', 'Enter', 'Tab', 'ArrowDown', 'Escape'].map((k) => press(k)), [false, false, false, false, false])
  same('typing: shortcuts do not, but AltGr letters do', [press('k', { ctrlKey: true }), press('k', { metaKey: true }), press('u', { altKey: true }), press('@', { ctrlKey: true, altKey: true, altGraph: true })], [false, false, false, true])
  check('typing: the message box listens for it, and only when it can be seen', /startsMessage\(/.test(src('renderer/src/components/chat/Composer.tsx')) && /elementFromPoint/.test(src('renderer/src/components/chat/Composer.tsx')))
}
