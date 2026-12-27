// An agent takes its own helper file away again (10.0): no question for a file this very command, or this agent in this
// chat, made and nobody else has touched since. Everything else outside the folder still asks. Real files in a folder
// of their own; the commands are read, and what they do is done here by hand.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { SafeGuard } from '../../src/main/safe/guard'
import { KeptCopies } from '../../src/main/safe/kept'
import type { AgentSession, RunSpec } from '../../src/main/session'
import type { AgentRuntime, RuntimeHost, TurnInput } from '../../src/main/providers/types'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
const LONG = `cat > page.css <<'E'\n${'.a { color: red }\n'.repeat(900)}E\n`

export default async function ownfile10(c: Ctx): Promise<void> {
  const { same } = c
  const tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-own-')))
  const home = path.join(tmp, 'home')
  const shop = path.join(home, 'work', 'shop')
  const out = path.join(home, 'work')
  const docs = path.join(home, 'papers')
  for (const d of [shop, docs, path.join(tmp, 'data')]) fs.mkdirSync(d, { recursive: true })
  const at = (n: string): string => path.join(out, n)
  const put = (n: string, text = 'print(1)'): void => fs.writeFileSync(at(n), text)
  let keep: string[] = []
  let steps: string[] = []
  const kept = new KeptCopies(path.join(tmp, 'data'))
  // The record of the chat names nothing: that is what it looks like after a long command.
  const guard = new SafeGuard({
    dataDir: path.join(tmp, 'data'), home, outbox: null as never, kept, place: () => ({ cwd: shop, own: [shop], since: Date.now() - 60_000 }),
    asked: () => 'Build the four pages', steps: () => steps, keep: () => keep, undoOn: () => true, temp: [], ask: async () => ({ decision: 'deny' }),
  })
  /** What the app does with a step; `does` is what the step then does, and its end is told as a session tells it. */
  const step = async (command: string, does?: () => void, agentId = 'a1', shell: 'sh' | 'ps' = 'sh', tool = 'Bash', input: unknown = { command }): Promise<string> => {
    const r = await guard.before({ chatId: 'c', agentId, accountId: 'acc', name: 'Lead' }, { tool, input, shell, signal: new AbortController().signal })
    if (!r?.no) does?.()
    guard.ended('c', agentId)
    return r?.no ? 'asks' : 'goes'
  }
  const all = async (list: string[], shell: 'sh' | 'ps' = 'sh'): Promise<string[]> => {
    const said: string[] = []
    for (const x of list) said.push(await step(x, undefined, 'a1', shell))
    return said
  }
  const maker = (n: string): Promise<string> => step(`${LONG}cat > ../${n} <<'E'\nprint(1)\nE\npython ../${n} && ls`, () => put(n))

  // ───────────── goes ─────────────
  same('ownfile10: a helper made, run and taken away by one command asks nothing, however it was written', await all([
    `cat > ../h.py <<'E'\nprint(1)\nE\npython ../h.py && rm ../h.py`, 'echo "print(1)" | tee ../h.py; python ../h.py; rm -f ../h.py', 'cp a.py ../h.py && python ../h.py; rm ../h.py',
    'touch ../h.lock; npm test; rm ../h.lock', 'curl -s http://localhost:3000/a.json -o ../h.json && node a.js; rm ../h.json',
  ]), Array(5).fill('goes'))
  same('ownfile10: PowerShell’s ways as well', await all(['Set-Content ../h.py "print(1)"; python ../h.py; Remove-Item ../h.py', '"print(1)" | Out-File ../h.py; python ../h.py; del ../h.py'], 'ps'), ['goes', 'goes'])
  const first = await maker('build_tmp.py')
  const copies = kept.view().length
  const last = await step(`sed -i 's/1/2/' ../build_tmp.py\n${LONG}PYTHONUTF8=1 python ../build_tmp.py && rm ../build_tmp.py\npython - <<'E'\nprint(2)\nE`, () => fs.rmSync(at('build_tmp.py')))
  same('ownfile10: made by one long step, changed and taken away by a later one: no question, and no copy of what is still its own', [first, last, kept.view().length - copies], ['goes', 'goes', 0])
  await maker('two.py')
  const changed = await step('sed -i "s/1/2/" ../two.py', () => put('two.py', 'print(2)'))
  same('ownfile10: its own changes in between do not count against it, nor does -rf for one file', [changed, await step('rm -rf ../two.py', () => fs.rmSync(at('two.py')))], ['goes', 'goes'])
  await step('', () => put('three.py'), 'a1', 'sh', 'Write', { file_path: at('three.py'), content: 'print(1)' })
  same('ownfile10: a file made with its edit tool counts too', await step('rm ../three.py', () => fs.rmSync(at('three.py'))), 'goes')

  // ───────────── asks ─────────────
  put('mine.txt', 'the person’s own')
  same('ownfile10: a file that was there before asks, also when the command writes over it, copies it or only reads it first', await all([
    'rm ../mine.txt', 'echo x > ../mine.txt; rm ../mine.txt', 'cp a.txt ../mine.txt && rm ../mine.txt', 'touch ../mine.txt; rm ../mine.txt', 'cat ../mine.txt; rm ../mine.txt', 'echo x | tee ../mine.txt; rm ../mine.txt',
  ]), Array(6).fill('asks'))
  await step('sed -i s/a/b/ ../mine.txt', () => put('mine.txt', 'changed by the agent'))
  same('ownfile10: changing a file does not make it one’s own', await step('rm ../mine.txt'), 'asks')

  await maker('four.py')
  put('four.py', 'print(1) # a note by the person')
  const edited = await step('rm ../four.py')
  await maker('five.py')
  put('five.py', 'print(9)')
  await step('sed -i s/9/1/ ../five.py', () => put('five.py'))
  const under = await step('rm ../five.py')
  await maker('six.py')
  fs.rmSync(at('six.py'))
  put('six.py')
  same('ownfile10: changed by somebody else since, changed by them before its next step, or replaced by a file with the same words: asks', [edited, under, await step('rm ../six.py')], ['asks', 'asks', 'asks'])

  await maker('seven.py')
  same('ownfile10: another agent of the chat asks for it, and the one that made it does not', [await step('rm ../seven.py', undefined, 'a2'), await step('rm ../seven.py')], ['asks', 'goes'])
  await step('sed -i s/1/3/ ../seven.py', () => put('seven.py', 'print(3)'), 'a2')
  same('ownfile10: once another agent changed it, its maker asks as well', await step('rm ../seven.py'), 'asks')

  await maker('eight.py')
  same('ownfile10: a star, a folder, moving it away, and a name that something else was moved or linked to in between', await all([
    'rm ../*.py', 'rm ../*', 'rm -rf ../eight.py ../papers', 'mv ../eight.py ../nine.py', 'mv a.txt ../eight.py; rm ../eight.py', 'ln -sf ../mine.txt ../eight.py; rm ../eight.py',
    'mkdir ../made && cat > ../made/a.txt < a.txt && rm -rf ../made', 'cp -r src ../copy && rm -rf ../copy', 'echo x > ../ten.txt; mv a.txt ../ten.txt; rm ../ten.txt',
  ]), Array(9).fill('asks'))

  // A link in the place of the file, and in the place of its folder.
  fs.writeFileSync(path.join(docs, 'eleven.py'), 'the person’s own')
  fs.mkdirSync(at('bin2'))
  await step(`${LONG}echo "print(1)" > ../bin2/eleven.py`, () => put(path.join('bin2', 'eleven.py')))
  fs.rmSync(at('bin2'), { recursive: true })
  fs.symlinkSync(docs, at('bin2'), 'junction')
  const folder = await step('rm ../bin2/eleven.py')
  const line = await step(`ln -s "${docs.replace(/\\/g, '/')}" ../way; echo x > ../way/new.txt; rm ../way/new.txt`)
  fs.unlinkSync(at('bin2'))
  await maker('twelve.py')
  fs.rmSync(at('twelve.py'))
  fs.symlinkSync(docs, at('twelve.py'), 'junction')
  const link = await step('rm ../twelve.py')
  fs.unlinkSync(at('twelve.py'))
  fs.mkdirSync(at('twelve.py'))
  const dir = await step('rm -rf ../twelve.py')
  same('ownfile10: a link or a folder in the place of the file or of its folder asks', [folder, line, link, dir], ['asks', 'asks', 'asks', 'asks'])

  await maker('kept.py')
  keep = [out]
  const always = await step('rm ../kept.py')
  keep = []
  // A step that is still under way: what lies there now is not yet what it leaves behind.
  await guard.before({ chatId: 'c', agentId: 'a1', accountId: 'acc', name: 'Lead' }, { tool: 'Bash', input: { command: 'python a.py > ../slow.txt' }, shell: 'sh', signal: new AbortController().signal })
  put('slow.txt', 'half')
  const half = await guard.before({ chatId: 'c', agentId: 'a1', accountId: 'acc', name: 'Lead' }, { tool: 'Bash', input: { command: 'rm ../slow.txt' }, shell: 'sh', signal: new AbortController().signal })
  await step(`${LONG}cat > ../large.bin < a.bin`, () => fs.writeFileSync(at('large.bin'), Buffer.alloc(2 * 1024 * 1024)))
  same('ownfile10: a folder the person always wants kept, a file still being written, and one too large to compare ask', [always, !!half?.no, await step('rm ../large.bin')], ['asks', true, 'asks'])

  // ───────────── made by the job, but not known to be still its own ─────────────
  // The older rule: there since the chat began, and named by an earlier step. No question, but nothing is gone either.
  const copied = async (command: string): Promise<string> => {
    const had = new Set(kept.view().map((k) => k.id))
    const said = await step(command)
    return [said, ...kept.view().filter((k) => !had.has(k.id)).map((k) => path.relative(out, k.path).replace(/\\/g, '/').toLowerCase()).sort()].join(' ')
  }
  steps = ['{"command":"python make.py ../sheet.csv ../old_*.txt old_a.txt old_b.txt ../pack ../huge ../film.mov"}']
  put('sheet.csv', 'a line by the person')
  put('old_a.txt', 'a')
  put('old_b.txt', 'b')
  fs.mkdirSync(path.join(at('pack'), 'deep'), { recursive: true })
  put('pack/one.txt', '1')
  put('pack/deep/two.txt', '2')
  fs.symlinkSync(docs, path.join(at('pack'), 'way'), 'junction')
  fs.mkdirSync(at('huge'))
  for (let i = 0; i < 320; i++) put(`huge/${i}.txt`, String(i))
  fs.closeSync(fs.openSync(at('film.mov'), 'w'))
  fs.truncateSync(at('film.mov'), 30 * 1024 * 1024)
  same('ownfile10: a file, a star or a folder the job made goes without a question, and a copy of each file is kept first, never through a link',
    [await copied('rm ../sheet.csv'), await copied('rm ../old_*.txt'), await copied('rm -rf ../pack')], ['goes sheet.csv', 'goes old_a.txt old_b.txt', 'goes pack/deep/two.txt pack/one.txt'])
  same('ownfile10: where no copy can be kept, too many files or too large, it goes as before', [await copied('rm -rf ../huge'), await copied('rm ../film.mov'), await copied('rm -rf ../huge ../film.mov ../sheet.csv')], ['goes', 'goes', 'goes'])
  steps = ['{"command":"python make.py ../both.csv"}']
  await maker('both.csv')
  const still = await copied('rm ../both.csv')
  put('both.csv', 'and a word by the person')
  same('ownfile10: no copy while it is to the byte what the agent left, and one once somebody else wrote in it', [still, await copied('rm ../both.csv ')], ['goes', 'goes both.csv'])
  const row = kept.view().find((k) => k.path.toLowerCase().endsWith('both.csv'))!
  fs.rmSync(at('both.csv'))
  same('ownfile10: and that copy puts their words back', [kept.putBack(row.id).ok, fs.readFileSync(at('both.csv'), 'utf8')], [true, 'and a word by the person'])
  fs.rmSync(tmp, { recursive: true, force: true })

  await inChat(c)
}

/** The same through a real session: what tells the app that a step has ended is the program's own event. */
async function inChat(c: Ctx): Promise<void> {
  const { same, until } = c
  const { hub } = await c.freshHub('ownfile10')
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ens-ownchat-')))
  const cwd = path.join(root, 'work', 'shop')
  fs.mkdirSync(cwd, { recursive: true })
  const h = hub as Any
  // This folder lies among the temporary ones, where nothing is asked: here it plays a home.
  h.safe.temp = []
  h.safe.host.home = root
  let host: RuntimeHost | undefined
  hub.buildRuntime = (s: AgentSession, _run?: RunSpec) => {
    host = s.runtimeHost()
    return { host, send: (_i: TurnInput) => host!.emit({ type: 'session', sessionId: 's1', model: 'claude-opus-5-6' }), interrupt: async () => {}, setPermission: async () => {}, dispose: () => {} } as unknown as AgentRuntime
  }
  const chat = hub.createChat({ cwd, title: 'Four pages' })
  const lead = h.lead(chat)
  const s = h.session(chat, lead) as AgentSession
  const asks: string[] = []
  s.askPermission = (async (a: { title: string }) => { asks.push(a.title); return { decision: 'deny' } }) as never
  hub.send({ chatId: chat.id, to: lead.id, text: 'Build the four pages.' })
  await until('the lead is at work', () => !!host && !!s.state.turnStartedAt, 5000)
  const file = path.join(root, 'work', 'helper.py')
  let n = 0
  const begin = async (command: string): Promise<string> => {
    const id = `t${++n}`
    host!.emit({ type: 'tool-start', id, name: 'Bash', input: { command } })
    const r = await host!.before!({ tool: 'Bash', input: { command }, shell: 'sh', cwd, signal: new AbortController().signal })
    return r?.no ? `${id} asks` : `${id} goes`
  }
  const end = (id: string): void => host!.emit({ type: 'tool-end', id, output: 'ok', isError: false })
  // The helper an agent of its own is the frame around: it runs all the while and is not a step of its own.
  host!.emit({ type: 'tool-start', id: 'frame', name: 'Task', input: { prompt: 'x' } })
  const made = await begin(`${LONG}cat > ../helper.py <<'E'\nprint(1)\nE`)
  fs.writeFileSync(file, 'print(1)')
  const clipped = !JSON.stringify(s.items.find((i) => i.id === 't1')).includes('helper.py')
  const early = await begin('npm test')
  end('t2')
  const during = await begin('rm ../helper.py')
  end('t3')
  end('t1')
  const after = await begin('rm ../helper.py && ls')
  end('t4')
  fs.writeFileSync(file, 'by somebody else')
  const later = await begin('rm ../helper.py ; ls')
  end('t5')
  same('ownfile10 in a chat: the record is cut short, and the file still counts from the end of the step that made it until somebody else changes it; a try that was refused does not make it one’s own',
    [clipped, made, early, during, after, later, asks.length], [true, 't1 goes', 't2 goes', 't3 asks', 't4 goes', 't5 asks', 2])
  hub.dispose()
  fs.rmSync(root, { recursive: true, force: true })
}
