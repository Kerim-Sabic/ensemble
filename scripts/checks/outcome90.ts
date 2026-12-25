import type { Ctx } from './ctx'
import type { Item } from '../../src/shared/types'
import { outcomeOf } from '../../src/renderer/src/lib/outcome'
import { clockOf, roomFor, ticksOf } from '../../src/renderer/src/lib/timescale'
import { colourLines, langOf, splitHtml, unclosed } from '../../src/renderer/src/lib/colour'
import { columnsFor, interestOf, labelOf, pickStage, within, type Scene } from '../../src/renderer/src/lib/scene'

// What came out of a piece of work, whose window is the large one, and the live view's scale and colours.
export default async function checks(c: Ctx): Promise<void> {
  let n = 0
  const T = 1_800_000_000_000
  const at = (sec: number): number => T + sec * 1000
  const row = (sec: number, rest: object): Item => ({ id: `o${++n}`, ts: at(sec), ...rest }) as Item
  const tool = (sec: number, name: string, input: unknown, output = 'ok', more: object = {}): Item => row(sec, { kind: 'tool', name, input, output, status: 'done', durationMs: 1000, ...more })

  // ---- what came out ----
  const rows = {
    lead: [
      row(0, { kind: 'user', text: 'Go' }),
      tool(1, 'Write', { file_path: 'C:\\w\\old.ts', content: 'before' }),
      row(9, { kind: 'assistant', text: 'On it.' }),
      row(90, { kind: 'assistant', text: 'All done.' }),
      row(200, { kind: 'assistant', text: 'Later talk.' }),
    ],
    a: [
      tool(20, 'Write', { file_path: 'C:\\w\\src\\page.tsx', content: 'one\ntwo\nthree' }, 'File created successfully'),
      tool(25, 'Edit', { file_path: 'c:/w/src/page.tsx', old_string: 'one', new_string: 'uno\ndos' }),
      tool(30, 'Bash', { command: 'npx vitest run' }, ' Tests  2 failed | 12 passed (14)', { status: 'error' }),
      tool(40, 'Bash', { command: 'npx vitest run' }, ' Tests  14 passed (14)'),
      row(41, { kind: 'image', path: 'C:\\w\\hero.png' }),
      tool(42, 'Edit', { file_path: 'C:\\w\\src\\gone.ts', old_string: 'x', new_string: 'y' }, 'no such text', { status: 'error' }),
    ],
    b: [
      tool(50, 'Edit', { file_path: 'C:\\w\\src\\page.tsx', old_string: 'two', new_string: 'dos' }),
      tool(55, 'Write', { file_path: 'C:\\w\\big.ts', content: 'x\n… 9000 more characters' }),
      tool(56, 'Read', { file_path: 'C:\\w\\src\\page.tsx' }),
    ],
  }
  const out = outcomeOf(rows, at(10), at(100), 'lead')
  c.same('outcome: a file made here and changed by two agents is one file, as long as it became', out.files.map((f) => [f.path, f.plus, f.minus, f.counted, f.who.join()]), [['C:\\w\\src\\page.tsx', 4, 0, true, 'a,b'], ['C:\\w\\big.ts', 0, 0, false, 'b']])
  c.same('outcome: the last run of a check is the one that counts', out.checks.map((x) => [x.sum, x.ok]), [['14 passed', true]])
  c.same('outcome: the answer is the lead’s last words within the work', out.answer?.text, 'All done.')
  c.same('outcome: pictures, commands and look-ups', [out.pictures.map((p) => p.path), out.commands, out.lookups], [['C:\\w\\hero.png'], 2, 1])
  const stopped = outcomeOf({ a: rows.a.slice(0, 3) }, at(10), at(100), 'lead')
  c.same('outcome: a failed check says so, first', stopped.checks.map((x) => [x.sum, x.ok]), [['2 failed', false]])
  c.same('outcome: nothing on record is nothing', outcomeOf({}, at(0), at(9), undefined), { files: [], pictures: [], checks: [], answer: null, commands: 0, lookups: 0 })

  // ---- the scale ----
  c.same('scale: time as a clock says it', [clockOf(0), clockOf(42_400), clockOf(725_000), clockOf(3_800_000), clockOf(-5)], ['0:00', '0:42', '12:05', '1:03:20', '0:00'])
  c.same('scale: there is room ahead, and it stays put for a while', [roomFor(5_000), roomFor(29_000), roomFor(40_000), roomFor(3 * 86_400_000)].map((x) => x / 1000), [30, 60, 60, 4 * 86_400])
  const ticks = ticksOf(33_000, 1000)
  c.same('scale: marks are round and far enough apart', ticks, [0, 5000, 10000, 15000, 20000, 25000, 30000])
  c.check('scale: never closer than asked, for any length', [31_000, 240_000, 3_000_000, 40_000_000, 400_000_000].every((span) => { const t = ticksOf(span, 700, 84); return t.length >= 1 && t.length <= 9 }))
  c.same('scale: no width, no marks', ticksOf(1000, 0), [])

  // ---- colours ----
  const page = 'export function A() {\n  return (\n    <main className="a">\n      <h1>Hi</h1>\n      <p>'
  c.same('colours: a page being written lacks the tags that are still open', unclosed(page), ['main'])
  const lines = colourLines(page, langOf('src/A.tsx'))
  c.check('colours: as many lines as there are, each complete in itself', lines.length === 5 && lines.every((l) => (l.match(/<span/g) || []).length === (l.match(/<\/span>/g) || []).length), JSON.stringify(lines))
  c.check('colours: a tag is a tag before the page is finished', /hljs-(?:tag|name)/.test(lines[2]), lines[2])
  c.check('colours: what is written is never markup', !colourLines('<script>alert(1)</script>\n<img src=x>', undefined).join('').includes('<script') && !colourLines('const a = "<img src=x onerror=1>"', 'typescript').join('').includes('<img'))
  c.same('colours: a comment over two lines is coloured on both', splitHtml('<span class="c">/* a\nb */</span> x'), ['<span class="c">/* a</span>', '<span class="c">b */</span> x'])
  c.same('colours: languages by name', [langOf('a.py'), langOf('C:\\x\\Dockerfile'), langOf('Makefile'), langOf('a.unknown'), langOf('noext')], ['python', 'bash', 'makefile', undefined, undefined])

  // ---- what a window is called ----
  const code: Scene = { kind: 'code', id: '1', path: 'C:\\Work\\shop\\src\\a.ts', change: 'write', text: '', lines: 4, old: '', oldLines: 0, writing: true }
  c.same('label: a path from the chat’s folder on', labelOf(code, 'c:\\work\\shop\\'), { title: 'a.ts', dir: 'src/', mono: true, icon: 'write', plus: 4, word: 'Writing', state: 'live' })
  c.same('label: a file elsewhere keeps its whole path', [within('D:\\x\\a.ts', 'C:\\Work'), within('/home/a/b.ts', '/home/a'), within('/home/ab/b.ts', '/home/a')], ['D:/x/a.ts', 'b.ts', '/home/ab/b.ts'])
  const term = (state: 'running' | 'done' | 'failed', sum?: string): Scene => ({ kind: 'terminal', id: '2', command: 'npm test\nmore', about: '', output: '', state, since: 0, ...(sum ? { sum } : {}) })
  c.same('label: a command says how it went', [labelOf(term('running')), labelOf(term('done', 'Tests 14 passed')), labelOf(term('done', 'Tests 2 failed')), labelOf(term('failed'))].map((l) => [l.title, l.word, l.state]), [['npm test', 'Running', 'live'], ['npm test', '14 passed', 'done'], ['npm test', '2 failed', 'failed'], ['npm test', 'Failed', 'failed']])
  const words: Scene = { kind: 'words', id: '3', of: 'answer', text: 'x', streaming: true }
  c.same('label: the lead writes to the person, the others to the lead', [labelOf(words, undefined, true).title, labelOf(words, undefined, false).title], ['To you', 'Report'])

  // ---- whose window is large ----
  c.check('stage: what needs the person comes before anything', interestOf({ kind: 'need', id: 'x', item: {} as never }) > Math.max(interestOf(code), interestOf(term('running')), interestOf(words)))
  const w = (id: string, interest: number, busy = true): { id: string; busy: boolean; interest: number } => ({ id, interest, busy })
  c.same('stage: the most to see', pickStage([w('a', 1), w('b', 7), w('c', 5)], null), 'b')
  c.same('stage: it stays with an agent that still has something going on', pickStage([w('a', 2), w('b', 7)], 'a'), 'a')
  c.same('stage: and moves on from one that only thinks', pickStage([w('a', 1), w('b', 7)], 'a'), 'b')
  c.same('stage: a question takes it over', pickStage([w('a', 7), w('b', 9)], 'a'), 'b')
  c.same('stage: nobody at work keeps the last one', [pickStage([w('a', 2, false)], 'a'), pickStage([], 'a')], ['a', null])

  // ---- all the same size: the shape of a page, and no window left alone in a corner ----
  c.same('grid: 1 to 9 windows on an ordinary window', [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => columnsFor(n, 1130, 620)), [1, 2, 2, 2, 3, 3, 3, 3, 3])
  c.same('grid: a wide, low one puts more side by side, a tall one fewer', [columnsFor(4, 1900, 320), columnsFor(4, 520, 900)], [4, 1])
}
