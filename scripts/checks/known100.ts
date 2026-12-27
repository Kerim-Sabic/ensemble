// What Claude Code noted by itself read into the team's memory without losing one, and what is known about a project
// held against its files. Made-up folders only: never the notes of this computer.
import fs from 'node:fs'
import path from 'node:path'
import { MemoryStore } from '../../src/main/memory'
import { saverHooks } from '../../src/main/saver/claude-hooks'
import { FROM, homesOf, ownNotesLine, readOwnNote, takeOver } from '../../src/main/saver/claude-notes'
import { held, ProjectKnowledge, runnable } from '../../src/main/saver/known'
import { StepMeter } from '../../src/main/saver/meter'
import { receiptLine } from '../../src/shared/memory'
import type { Ctx } from './ctx'

const note = (name: string, type: string, about: string, body: string): string => `---\nname: ${name}\ndescription: ${about}\nmetadata:\n  type: ${type}\n---\n\n${body}\n`

export default async function known100({ check, same, work, freshHub }: Ctx): Promise<void> {
  const top = fs.mkdtempSync(path.join(work, 'known100-'))
  const cwd = path.join(top, 'harbour')
  const [one, two] = ['claude-a', 'claude-b'].map((n) => path.join(top, n))
  const slug = (f: string): string => f.replace(/[^a-zA-Z0-9]/g, '-')
  const folder = (config: string, of = cwd): string => {
    const dir = path.join(config, 'projects', slug(of), 'memory')
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true })
  fs.mkdirSync(one); fs.mkdirSync(two)
  const store = (): MemoryStore => new MemoryStore(fs.mkdtempSync(path.join(top, 'data-')), () => undefined)

  // Claude Code's own notes.
  const a = folder(one)
  const b = folder(two)
  const write = (dir: string, n: string, text: string): void => fs.writeFileSync(path.join(dir, `${n}.md`), text)
  write(a, 'MEMORY', '- [Tides](tides.md) — when boats leave\n')
  write(a, 'tides', note('tide-table', 'project', 'Boats leave two hours before high water', 'The table is in src/tides.csv.\n\n**Why:** the harbour is shallow.'))
  write(a, 'tone', note('plain-words', 'feedback', 'Answers stay short', 'The user wants plain words.'))
  write(a, 'long', note('long-story', 'reference', 'A long one', 'word '.repeat(2000)))
  write(b, 'tides', note('tide-table', 'project', 'Boats leave two hours before high water', 'The table is in src/tides.csv.\n\n**Why:** the harbour is shallow.'))
  write(b, 'other', note('tide-table', 'project', 'Another with the same name', 'Pier 4 is closed in winter.'))
  write(b, 'bare', 'No head at all: the crane is rented.')
  const before = fs.readdirSync(a).concat(fs.readdirSync(b)).length
  const s = store()
  const ledger = path.join(top, 'ledger.json')
  const take = (st = s, l = ledger): boolean => takeOver({ cwd, configDirs: [one, two], store: st, ledger: l })
  same('all notes of a folder are taken over', take(), true)
  same('each one once, one with the same name beside the other', s.notes.map((n) => n.title).sort(), ['Bare', 'Long story', 'Plain words', 'Tide table', 'Tide table (2)'])
  check('none counts as said by the person, each says where it came from', s.notes.every((n) => n.trust === 'inferred' && n.status === 'active') && receiptLine(s.notes[0]).startsWith(`Picked up from ${FROM}`), receiptLine(s.notes[0]))
  const long = s.notes.find((n) => n.title === 'Long story')!
  check('a long one says where the rest is', long.body.length < 4000 && long.body.endsWith(`${path.join(a, 'long.md')}]`), long.body.slice(-120))
  same('its description is kept with it', s.notes.find((n) => n.title === 'Tide table')!.body.startsWith('Boats leave two hours before high water\n\nThe table'), true)
  same('Claude Code’s files stay as they were', fs.readdirSync(a).concat(fs.readdirSync(b)).length, before)
  same('nothing twice the next time', [take(), s.notes.length], [true, 5])
  s.retire(s.notes.find((n) => n.title === 'Bare')!.id)
  same('what the person took away stays away', [take(), s.live().filter((n) => n.title === 'Bare' && n.status === 'active').length], [true, 0])
  write(a, 'tides', note('tide-table', 'project', 'Boats leave three hours before high water', 'The table is in src/tides.csv.'))
  take()
  check('a note Claude Code changed is a newer version of the same one', s.notes.filter((n) => n.title === 'Tide table').length === 1 && s.notes.find((n) => n.title === 'Tide table')!.body.includes('three hours'))
  const line = ownNotesLine(s.notes, cwd)
  check('a conversation starts with one line on each, as not confirmed', /not confirmed by the user/.test(line) && /Tide table: Boats leave three hours/.test(line) && line.length < 1400 && !line.includes('Bare'), line)
  same('another folder is told nothing of them', ownNotesLine(s.notes, path.join(top, 'elsewhere')), '')
  write(b, 'key', note('login', 'reference', 'The key', 'password: hunter2hunter2'))
  const safe = store()
  same('a secret is not copied, and then Claude Code keeps its own', [take(safe, path.join(top, 'l2.json')), safe.notes.some((n) => n.body.includes('hunter2'))], [false, false])
  fs.rmSync(path.join(b, 'key.md'))
  fs.writeFileSync(path.join(one, 'settings.json'), '{ "autoMemoryDirectory": "D:/mine" }')
  same('a place of the person’s own choosing is left alone', take(store(), path.join(top, 'l3.json')), false)
  fs.rmSync(path.join(one, 'settings.json'))
  same('a folder without any has nothing to lose', takeOver({ cwd: path.join(top, 'empty'), configDirs: [one], store: store(), ledger: path.join(top, 'l4.json') }), true)
  same('a note without words is none', readOwnNote('---\nname: x\n---\n', 'x.md'), null)
  // A worktree shares the notes of its repository.
  const main = path.join(top, 'main'), tree = path.join(top, 'tree')
  fs.mkdirSync(path.join(main, '.git', 'worktrees', 'tree'), { recursive: true }); fs.mkdirSync(path.join(tree, 'sub'), { recursive: true })
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${path.join(main, '.git', 'worktrees', 'tree').replace(/\\/g, '/')}\n`)
  same('a worktree finds those of its repository', homesOf(path.join(tree, 'sub')), [path.join(tree, 'sub'), tree, main])

  const env = (own: boolean | undefined, was?: string): string | undefined => {
    const o = { env: { ...(was === undefined ? {} : { CLAUDE_CODE_DISABLE_AUTO_MEMORY: was }) } } as Parameters<typeof saverHooks>[0]
    saverHooks(o, { folder: top, keep: () => null, handBack: () => '', ownNotes: own }, new StepMeter())
    return o.env!.CLAUDE_CODE_DISABLE_AUTO_MEMORY
  }
  same('only then Claude Code’s own rests, and the person’s own setting stands', [env(true), env(false), env(undefined), env(true, '0')], ['1', undefined, undefined, '0'])

  // What is known about a project.
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { 'check:tides': 'node x' } }))
  fs.writeFileSync(path.join(cwd, 'src', 'tides.csv'), 'a')
  const day = 86_400_000
  const now = Date.now()
  same('a file as it was says nothing', held(cwd, 'see src/tides.csv', now + 5000), '')
  check('one that changed since is said', /tides\.csv changed since/.test(held(cwd, 'see src/tides.csv', now - day) || ''))
  check('one that is gone is said', /old\.ts is not there/.test(held(cwd, 'src/old.ts and src/tides.csv', now + 5000) || ''))
  same('when all it speaks of is gone it is left out', held(cwd, 'see src/old.ts', now), null)
  same('a web address is no file', held(cwd, 'https://example.com/a/b.html', now), '')
  same('a command whose script is gone cannot run', [runnable(cwd, 'pnpm check:tides'), runnable(cwd, 'pnpm run gone'), runnable(cwd, 'node src/none.mjs'), runnable(cwd, 'npx tsc --noEmit'), runnable(cwd, 'npm test')], [true, false, false, true, true])
  const k = new ProjectKnowledge(path.join(top, 'known'))
  const mem = store()
  mem.save({ title: 'Tide table', body: 'Departure times come from src/tides.csv, two hours before high water.', scope: cwd, trust: 'user' }, 'you')
  mem.save({ title: 'Old crane', body: 'The crane plan is in src/crane.ts.', scope: cwd }, 'x')
  mem.save({ title: 'Waiting one', body: 'Departure times may change.', scope: cwd, waiting: true }, 'x')
  same('nothing known, nothing said', new ProjectKnowledge(path.join(top, 'none')).forWork(cwd, 'paint the boat', [], 1600), '')
  k.learn(cwd, [{ command: 'pnpm check:tides', ok: true, said: '' }, { command: 'pnpm gone', ok: true, said: '' }])
  const said = k.forWork(cwd, 'Show the departure times and the crane', mem.live())
  check('what bears on the work, the check that passed, and nothing that is gone', /Tide table: Departure/.test(said) && /`pnpm check:tides`/.test(said) && !/pnpm gone|crane plan|Waiting/.test(said), said)
  k.learn(cwd, [{ command: 'pnpm check:tides', ok: false, said: 'x' }])
  check('a check that fails now is not recommended', !/check:tides/.test(k.forWork(cwd, 'departure times', mem.live())))
  check('never more than it may take', k.forWork(cwd, 'departure times', Array.from({ length: 40 }, (_, i) => mem.save({ title: `Departure ${i}`, body: 'departure times '.repeat(60), scope: cwd, trust: 'user' }, 'you')), 1600).length < 1750)

  const { hub } = await freshHub('known100')
  try {
    const chat = hub.createChat({ cwd, title: 'Tides' } as never)
    hub.memory.save({ title: 'Tide table', body: 'Departure times come from src/tides.csv.', scope: cwd, trust: 'user' }, 'you')
    check('Hub.knownFor gives it for a brief', /Departure times come from/.test(hub.knownFor(chat, 'departure times')), hub.knownFor(chat, 'departure times'))
    same('the scripted app never looks at this computer’s own notes', hub.memory.notes.length, 1)
  } finally {
    hub.dispose()
  }
}
