import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { LIVE_CHARS, lineCount, liveTail, screenText, type StepLive } from '../../src/shared/live'
import { PartialInput } from '../../src/shared/partial-input'
import { ran } from '../../src/shared/trace'
import { CommandOutput, tempRoots } from '../../src/main/providers/claude-output'

// What a running step writes and prints, as it happens: the reader of half-written input, and the follower of a
// command's output file. No account and no program: the input is cut into pieces here, the files are made here.
export default async function checks(c: Ctx): Promise<void> {
  let seed = 11
  const rnd = (n: number): number => ((seed = (seed * 16807) % 2147483647), seed % n)
  const pieces = (s: string, max: number): string[] => {
    const out: string[] = []
    for (let i = 0; i < s.length; ) {
      const n = 1 + rnd(max)
      out.push(s.slice(i, i + n))
      i += n
    }
    return out
  }
  const read = (name: string, input: unknown, max = 9): { last: StepLive | null; seen: StepLive[] } => {
    const r = new PartialInput(name)
    const seen: StepLive[] = []
    for (const p of pieces(typeof input === 'string' ? input : JSON.stringify(input), max)) {
      r.push(p)
      const live = r.live()
      if (live) seen.push(live)
    }
    return { last: r.live(), seen }
  }

  // ---- a file being written ----
  const code = 'import { a } from "./a"\n\n// "quotes", back\\slashes, tabs\tand é ü 漢字 😀\nexport const x = { y: [1, 2] }\n'
  const w = read('Write', { file_path: 'C:\\work\\src\\a.ts', content: code }, 3)
  c.same('live: a written file reads exactly as it was sent, whatever the pieces', w.last, { kind: 'file', path: 'C:\\work\\src\\a.ts', change: 'write', text: code, lines: 4 })
  const texts = w.seen.map((x) => (x.kind === 'file' ? x.text : ''))
  c.check('live: the text only ever grows', texts.every((t, i) => !i || t.startsWith(texts[i - 1])) && texts.length > 20)
  c.check('live: it is always the start of the real file', texts.every((t) => code.startsWith(t)))
  c.same('live: escapes written as codes come out as characters', read('Write', '{"file_path":"a.txt","content":"\\u00e9\\ud83d\\ude00\\n\\u0041"}', 1).last, { kind: 'file', path: 'a.txt', change: 'write', text: 'é😀\nA', lines: 2 })
  c.same('live: the path may come after the content', read('Write', '{"content":"one\\ntwo","file_path":"b.txt"}').last, { kind: 'file', path: 'b.txt', change: 'write', text: 'one\ntwo', lines: 2 })

  // ---- an edit ----
  const e = read('Edit', { replace_all: false, file_path: 'src/a.ts', old_string: 'let a = 1\nlet b = 2', new_string: 'const a = 1\nconst b = 2\nconst c = 3' }, 4)
  c.same('live: an edit shows what goes and what comes', e.last, { kind: 'file', path: 'src/a.ts', change: 'edit', text: 'const a = 1\nconst b = 2\nconst c = 3', lines: 3, old: 'let a = 1\nlet b = 2', oldLines: 2 })
  c.check('live: the old text shows first, while the new one is still to come', e.seen.some((x) => x.kind === 'file' && !!x.old && !x.text))
  const many = read('MultiEdit', { file_path: 'a.ts', edits: [{ old_string: 'a\nb', new_string: 'A\nB\nC' }, { old_string: 'x', new_string: 'X {"not": "a key"}' }] }, 2)
  c.same('live: of several edits the one being written shows, and the lines of all count', many.last, { kind: 'file', path: 'a.ts', change: 'edit', text: 'X {"not": "a key"}', lines: 4, old: 'x', oldLines: 3 })
  c.same('live: a connected file tool counts as a file too', read('mcp__filesystem__edit_file', { path: 'n.md', edits: [{ oldText: 'q', newText: 'r' }] }).last, { kind: 'file', path: 'n.md', change: 'edit', text: 'r', lines: 1, old: 'q', oldLines: 1 })

  // ---- commands, briefs and the rest ----
  c.same('live: a command shows while it is written', read('Bash', { command: 'npm test -- --run', description: 'Run the tests' }).last, { kind: 'input', text: 'npm test -- --run', title: 'Run the tests' })
  c.same('live: a brief shows who it is for', read('mcp__team__assign_task', { to: 'Work', title: 'Build the page', brief: 'Make **it**.' }).last, { kind: 'input', text: 'Make **it**.', title: 'Build the page', to: 'Work' })
  c.same('live: a step with nothing to read shows nothing', read('Read', { limit: 40, offset: 2, deep: { text: 'inside' } }).last, null)
  c.same('live: lists of things are not taken for the step\'s words', read('TodoWrite', { todos: [{ content: 'one', status: 'pending' }] }).last, null)
  let threw = false
  try {
    for (const bad of ['', '}}}]]', '{"a', '{"a":"\\', '{"a":"\\u12', '[[[{"text":"x"}', '"text"', '{"content":"x"}}}}{"content":"y"']) read('Write', bad, 2)
  } catch {
    threw = true
  }
  c.check('live: broken input never throws', !threw)

  // ---- a big file costs no more to follow than a small one ----
  const big = Array.from({ length: 30_000 }, (_, i) => `line ${i} of a very long file, with "quotes"`).join('\n')
  const json = JSON.stringify({ file_path: 'big.txt', content: big })
  const r = new PartialInput('Write')
  const t0 = performance.now()
  let n = 0
  let longest = 0
  for (let i = 0; i < json.length; i += 24) {
    r.push(json.slice(i, i + 24))
    if (n++ % 40 === 0) longest = Math.max(longest, (r.live() as { text: string }).text.length)
  }
  const took = performance.now() - t0
  const end = r.live()
  c.check('live: 1.3 MB of code in 60,000 pieces is followed in under a second', took < 1000, `${Math.round(took)} ms`)
  c.check('live: only the end of it travels', longest <= LIVE_CHARS && end?.kind === 'file' && end.text === liveTail(big) && end.lines === 30_000, `${longest}`)
  c.same('live: lines are counted as an editor counts them', [lineCount(''), lineCount('a'), lineCount('a\n'), lineCount('a\nb')], [0, 1, 1, 2])

  // ---- the terminal ----
  c.same('live: colour codes and lines written over are cleaned', screenText('\u001b[32m✓\u001b[0m ok\r\n10%\r50%\r100%\nab\bc\n\u001b]0;title\u0007done'), '✓ ok\n100%\nac\ndone')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-live90-'))
  const session = '11111111-2222-3333-4444-555555555555'
  const dir = path.join(root, 'abcdef0123456789', session, 'tasks')
  fs.mkdirSync(dir, { recursive: true })
  const at = (name: string): string => path.join(dir, `${name}.output`)
  try {
    fs.writeFileSync(at('older'), 'from an earlier command\n')
    await c.pause(500)
    const shown: [string, string][] = []
    const out = new CommandOutput(() => session, (id, text) => shown.push([id, text]), [root])
    const last = (id: string): string | undefined => shown.filter((x) => x[0] === id).at(-1)?.[1]
    out.start('one')
    out.start('two')
    fs.writeFileSync(at('b-one'), 'RUN\n')
    fs.writeFileSync(at('empty'), '')
    await c.until('the first output shows', () => last('one') === 'RUN\n', 4000)
    fs.appendFileSync(at('b-one'), ' ok 1\n')
    await c.until('the output grows as the command prints', () => last('one') === 'RUN\n ok 1\n', 4000)
    c.check('live: a command that waits its turn shows nothing yet', last('two') === undefined)
    out.end('one')
    const count = shown.length
    fs.writeFileSync(at('b-two'), 'second\n')
    await c.until('the next command shows its own output', () => last('two') === 'second\n', 4000)
    c.check('live: nothing more comes for a command that has ended', shown.slice(count).every((x) => x[0] === 'two'))
    // The program's own word wins over the guess.
    fs.writeFileSync(at('b-three'), 'the right one\n')
    out.known('two', 'b-three')
    await c.until('the file the program names is the one followed', () => last('two') === 'the right one\n', 4000)
    out.known('two', '../../secret')
    fs.appendFileSync(at('b-three'), `${'x'.repeat(50)}\n`.repeat(2000))
    await c.until('a long output shows its end only', () => (last('two')?.length || 0) > 3000, 4000)
    c.check('live: a long output is cut to its end', (last('two')?.length || 0) <= LIVE_CHARS && last('two')!.endsWith('x\n'), String(last('two')?.length))
    out.end('two')
    fs.unlinkSync(at('b-three'))
    out.start('three')
    await c.pause(700)
    c.check('live: with no output of its own a command shows nothing, never an older one\'s', last('three') === undefined, last('three'))
    out.close()
    const after = shown.length
    fs.writeFileSync(at('b-four'), 'late\n')
    await c.pause(500)
    c.check('live: closed means closed', shown.length === after)
    // No such folder, no such session: quiet.
    const none = new CommandOutput(() => 'not/a/session', (id, text) => shown.push([id, text]), [path.join(root, 'missing')])
    none.start('x')
    await c.pause(600)
    none.close()
    c.check('live: without the folder nothing shows and nothing breaks', shown.length === after)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
  c.check('live: the program\'s temp folder is looked for where it says, then where it usually is', tempRoots({ CLAUDE_CODE_TMPDIR: path.join('D:', 'tmp') })[0].startsWith(path.join('D:', 'tmp', 'claude')) && tempRoots({}).length >= 1)

  // ---- a step's own time ----
  c.same('live: a step\'s time is its own, without the time the model took to write it', [ran(9000, 6500), ran(9000, undefined), ran(undefined, 5), ran(5, 9)], [2500, 9000, undefined, 0])
}
