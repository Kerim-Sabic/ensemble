// The quiet message box (9.0): the "/" and "@" lists, what a paste is offered, where a list goes, and the names of a
// folder's files. Every name is invented; the folders are made here and nowhere else.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileNames, saveText } from '../../src/main/box-files'
import { addRecentCommand, askedFor, commandRows, findFiles, fuzzy, placeList, readRecentCommands, readyNames, thingsFor, thingText, type Thing } from '../../src/renderer/src/components/chat/composer/commands'
import { outWords } from '../../src/renderer/src/components/chat/composer/out'
import { offersSide, workGoesOn } from '../../src/renderer/src/components/chat/composer/side'
import { pasteOffer, pasteWords, stillFits } from '../../src/renderer/src/components/chat/composer/paste'
import { APP_COMMANDS } from '../../src/shared/auto'
import type { Account } from '../../src/shared/types'
import type { Shown } from '../../src/shared/preview'
import type { Ctx } from './ctx'

export default async function calmbox90(c: Ctx): Promise<void> {
  const { check, same } = c

  // ───────────── the "/" list ─────────────
  const names = (q: string, o?: Parameters<typeof commandRows>[2]): string[] => commandRows(q, [], o).map((r) => r.name)
  const all = APP_COMMANDS.flatMap((x) => commandRows(x.name).filter((r) => r.name === x.name))
  check('commands: every one of the app’s is found by its letters, and none is said in code', all.length === APP_COMMANDS.length && all.every((r) => !/[<>]|\//.test(r.title) && r.title.length < 48), all.map((r) => r.title).join(' | '))
  same('commands: with nothing typed there are eight, however many were used lately', [names('').length, names('', { recent: ['council', 'max', 'direct'] })], [8, ['council', 'max', 'direct', 'plan', 'goal', 'loop', 'watch', 'research']])
  same('commands: found by what it does, by a part of its name, and by letters with gaps', [names('every')[0], names('rese')[0], names('rsch')[0], names('second')[0]], ['loop', 'research', 'research', undefined])
  same('commands: the best find first, and the far ones left out', [names('re')[0], names('re').includes('direct')], ['research', false])
  const recent = addRecentCommand(addRecentCommand(addRecentCommand(addRecentCommand([], 'goal'), 'plan'), 'goal'), 'loop')
  same('commands: used lately comes first, once each', [recent, names('', { recent }).slice(0, 4), names('', { recent }).filter((n) => n === 'goal').length], [['loop', 'goal', 'plan'], ['loop', 'goal', 'plan', 'watch'], 1])
  same('commands: what was kept wrongly is no list', [readRecentCommands('{'), readRecentCommands('{"a":1}'), readRecentCommands('["goal",7]')], [[], [], ['goal']])
  const own = [{ name: 'review', description: 'Review the changes on this branch. Uses the diff.' }, { name: 'goal', description: 'Not the app’s' }]
  same('commands: a teammate’s own by the first thing it says, never one the app answers itself', [commandRows('rev', own)[0].title, commandRows('goal', own).filter((r) => r.name === 'goal').length], ['Review the changes on this branch', 1])
  same('commands: Go crazy cannot be taken until Max is pinned', [commandRows('gocrazy')[0].disabled, commandRows('gocrazy', [], { pinned: true })[0].disabled], [true, undefined])

  // ───────────── what is being typed ─────────────
  const ask = (t: string, at = t.length): string => { const a = askedFor(t, at); return a ? `${a.kind}:${a.q}:${a.from}-${a.to}` : '-' }
  same('typing: "/" only as the whole message, "@" at the cursor and at the start of a word', [ask('/'), ask('/Re'), ask('/goal ship'), ask('look at @che'), ask('look at @che now', 12), ask('ada@example'), ask('see (@src/a')], ['command::0-1', 'command:re:0-3', '-', 'thing:che:8-12', 'thing:che:8-12', '-', 'thing:src/a:5-11'])
  check('typing: a long message costs no more than a short one', askedFor(`${'word '.repeat(40_000)}@pri`, 200_004)?.q === 'pri')

  // ───────────── the "@" list ─────────────
  const team = [{ id: 'a', name: 'Main' }, { id: 'b', name: 'Scout', role: 'researches prices' }] as Account[]
  const results = [{ id: 'r', title: 'Pricing page', path: 'public/pricing.html' }] as Shown[]
  const files = readyNames(['src/pages/Pricing.tsx', 'src/api/checkout.ts', 'src/api/checkout.test.ts', 'docs/pricing/notes.md', 'README.md'])
  const list = (q: string): string[] => thingsFor(q, { team, leadId: 'a', results, touched: ['src/api/checkout.ts'], names: files }).map((t) => `${t.kind}:${t.name}`)
  same('at: with nothing typed, the people, what was made, then what was touched', list(''), ['agent:Main', 'agent:Scout', 'result:Pricing page', 'file:checkout.ts'])
  same('at: people, results and files in one list, best first', list('pri').slice(0, 2), ['result:Pricing page', 'file:Pricing.tsx'])
  same('at: a file by its folder too, a name before a folder, what was touched before its like', [list('api/che')[0], findFiles('pricing', files, 5).map((f) => f.path), list('check')[0]], ['file:checkout.ts', ['src/pages/Pricing.tsx', 'docs/pricing/notes.md'], 'file:checkout.ts'])
  same('at: an agent by what it does', list('research'), ['agent:Scout'])
  same('at: what stands in the message', [{ kind: 'agent', key: '', name: 'Scout', account: team[1] }, { kind: 'file', key: '', name: 'a b.md', path: 'docs/a b.md' }, { kind: 'result', key: '', name: 'Shop', url: 'http://localhost:4100' }].map((t) => thingText(t as Thing)), ['@Scout ', '@"docs/a b.md" ', 'Shop (http://localhost:4100) '])
  const many = readyNames(Array.from({ length: 12_000 }, (_, i) => `packages/part-${i % 90}/src/feature-${i}/component-${i}.tsx`))
  const times: number[] = []
  for (const q of ['c', 'co', 'com', 'comp', 'comp1', 'xyzzy', 'cmpnt', 'feature-77']) { const t = performance.now(); thingsFor(q, { team, results, touched: [], names: many }); times.push(performance.now() - t) }
  check('at: 12,000 files are searched between two keys', times.sort((a, b) => a - b)[4] < 12, `median ${times[4].toFixed(1)} ms, most ${times.at(-1)!.toFixed(1)} ms`)
  same('finding: whole, start, word, inside, not at all', [fuzzy('plan', 'plan'), fuzzy('pl', 'plan') > fuzzy('pl', 'the plan'), fuzzy('pl', 'the plan') > fuzzy('la', 'plan'), fuzzy('zz', 'plan')], [100, true, true, 0])

  // ───────────── where the list goes ─────────────
  same('place: above when it fits, below on the start page, never higher than the room there is', [placeList({ top: 575, bottom: 655 }, 700, 340), placeList({ top: 193, bottom: 298 }, 700, 340), placeList({ top: 300, bottom: 400 }, 560, 340)], [{ side: 'up', max: 340 }, { side: 'down', max: 340 }, { side: 'up', max: 244 }])

  // ───────────── what was pasted ─────────────
  const error = "TypeError: Cannot read properties of undefined (reading 'total')\n    at checkout (src/checkout.ts:42:17)"
  const kind = (t: string, box = t): string => pasteOffer(t, box)?.kind || '-'
  same('paste: a link, an error and a long text each get their own offer, plain words none', [kind('https://example.com/pricing'), kind(error), kind('word '.repeat(700)), kind('Please make the button blue'), kind('src/checkout.ts:42')], ['link', 'error', 'file', '-', '-'])
  same('paste: inside a message of their own, a link or an error is only words', [kind('https://example.com', 'Look at https://example.com'), kind(error, `Why? ${error}`)], ['-', '-'])
  const offer = pasteOffer(error, error)!
  same('paste: the offer goes once something else is typed', [stillFits(offer, error), stillFits(offer, `${error} why?`)], [true, false])
  check('paste: nothing of an error is lost, and its own fences cannot end the block', pasteWords({ kind: 'error', text: 'Error: x ``` y' }).includes('````\nError: x ``` y\n````'))

  // ───────────── a question on the side ─────────────
  const side = (o: Partial<Parameters<typeof offersSide>[0]>): boolean => offersSide({ working: true, words: 'In euros?', can: true, ...o })
  same('aside: offered in the box while somebody works and there are words, and never otherwise', [side({}), side({ working: false }), side({ words: '  \n' }), side({ can: false })], [true, false, false, false])
  const on = (phase: string, task = 'done', chatId = 'c'): boolean => workGoesOn({ agents: { 'c:a': { chatId: 'c', accountId: 'a', phase: 'idle', queued: 0 }, 'c:b': { chatId: 'c', accountId: 'b', phase, queued: 0 } }, tasks: { c: [{ status: task }] } } as unknown as Parameters<typeof workGoesOn>[0], chatId)
  same('aside: the lead may rest while another is at it, or a task is out; another chat’s work is not this one’s', [on('tool'), on('idle', 'running'), on('idle'), on('tool', 'running', 'other')], [true, true, false, false])
  const box = fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/chat/Composer.tsx'), 'utf8')
  check('aside: the box shows it by that rule, with its key on it', /offersSide\(\{ working: goesOn, words: text, can: canAside \}\) && <AskAside/.test(box) && /<Kbd[^>]*>Alt\+Enter<\/Kbd>/.test(fs.readFileSync(path.join(process.cwd(), 'src/renderer/src/components/chat/composer/When.tsx'), 'utf8')))

  same('out: the empty box says what Send does: a teammate takes over, someone else can be asked, or it waits', [
    outWords({ name: 'Main', standIn: 'Ada', handsOver: true }), outWords({ name: 'Main', standIn: 'Ada', handsOver: false }), outWords({ name: 'Main', handsOver: true }),
  ], ['Main is out for now. A teammate will answer…', 'Main is out for now. Ada can answer instead…', 'Main is out for now and answers when its allowance is back…'])

  // ───────────── files on this computer ─────────────
  const root = path.join(c.work, 'calmbox')
  const put = (f: string): void => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), 'x') }
  for (const f of ['plain/a.ts', 'plain/node_modules/x/b.js', 'plain/.env', 'repo/src/page.tsx', 'repo/.gitignore', 'repo/secret/out.log', 'repo/.env.local']) put(f)
  fs.writeFileSync(path.join(root, 'repo/.gitignore'), 'secret/\n')
  execFileSync('git', ['init', '-q'], { cwd: path.join(root, 'repo') })
  same('files: a plain folder without what was installed or is secret', await fileNames(path.join(root, 'plain')), ['a.ts'])
  same('files: a project as git sees it, without what it ignores or is secret', (await fileNames(path.join(root, 'repo'))).sort(), ['.gitignore', 'src/page.tsx'])
  same('files: never the home folder, a whole drive or half a path', [await fileNames(process.env.USERPROFILE || process.env.HOME || ''), await fileNames(path.parse(root).root), await fileNames('src')], [[], [], []])
  const [one, two] = [saveText(root, 'first'), saveText(root, 'second')]
  same('files: two texts pasted in one second are two files, a blank one is none', [one!.name, one!.path !== two!.path, fs.readFileSync(one!.path, 'utf8'), fs.readFileSync(two!.path, 'utf8'), saveText(root, '  ')], ['Pasted text.txt', true, 'first', 'second', null])
}
