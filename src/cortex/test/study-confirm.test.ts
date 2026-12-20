import { expect, test } from 'vitest'
import { noteAddresses, studyLines } from '../../shared/study-map'
import type { SkillFile } from '../../shared/skills'

// A fixed cross product of eight unrelated distractions and six ways to cite a
// source. Expected addresses come from generation, not the parser or a model.
const excluded = [
  '~~ examples\n\n~~~~~text\n$d\n~~~~~',
  '> > \x60\x60\x60conf\n> > $d\n> > \x60\x60\x60',
  'Title\n\n    $d\n\nEnd.',
  'Alpha \x60\x60first\n$d\n\x60 last\x60\x60 omega.',
  'Preamble. <!--\n# Example\n$d\n--> End.',
  'Mark %%\n$d\n%% in a comment.',
  '![Preview]($d "an image")',
  '[the label $d](no-reference.md)',
]
const included = [
  'Read [part II]($u "section 3").',
  '> In the review <$u>, the author says...',
  'Appendix.\n\n[link-3]: <$u>\n\nSee [link-3].',
  'Third trial\n\n- Link $u.',
  'Check (see $u), then reply.',
  '### Proof\n\nOn the first line\nthen [result]($u).',
]
const fixtures = excluded.flatMap((before, b) => included.map((after, a) => {
  const index = a * excluded.length + b
  const source = 'https://ref.example/works/Graph_' + (index+1) + '_(Appendix)?rev=' + (index%4+1) + '&color=teal#item-' + b
  const decoy = 'https://ref.example/Appendix?' + (index + 20)
  const text = before.replaceAll('$d', decoy) + '\n\n' + after.replaceAll('$u', source) + '\n\n' + before.replaceAll('$d', decoy)
  const line = text.split('\n').findIndex(l=>l.includes(source))+1
  return { b, a, line, source, doc: index%2 ? text.replaceAll('\n','\r\n') : text }
}))

test.each(fixtures)('Crossed distractions $b and source form $a', ({doc, source, line}) => {
  expect([...noteAddresses(doc)]).toEqual([[source, line]])
})

test('Switching versions reconstructs numbered citations from the version displayed', () => {
  const body = '# Origin\n\nAlways read [2, 4] and [1].\n> Then apply [2] and [8].\n\n## References\n[1] Body'
  const file = (k: number) => ({body,meta:{sources:Array.from({length:k},(_,i)=>'Evidence '+i)}} as SkillFile)
  for (const n of [8,1,4,2,0,8]) {
    const rows = studyLines(file(n))
    expect(rows.map(r=>r.refs)).toEqual([[2,4,1],[2,8]].map(a=>a.filter(x=>x<=n)))
    expect(rows.map(r=>r.invalid)).toEqual([[2,4,1],[2,8]].map(a=>a.filter(x=>x>n)))
    expect(rows.map(r=>r.line)).toEqual([3,4])
  }
})
