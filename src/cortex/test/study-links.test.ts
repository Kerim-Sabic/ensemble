import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { expect, test, beforeAll, afterAll } from 'vitest'
import { studyAddresses, studyLines, relatedStudies } from '../../shared/study-map'
import { Library } from '../../main/cortex/library'
import { saveStudy, studySnapshot } from '../../main/cortex/study'
import type { SkillInfo } from '../../shared/skills'

// The left-hand side is the independent key. The library index and the study
// text reader both have to honour it. All names and examples are synthetic.
const source = 'https://spec.example/papers/See_(2026)?sort=up&v=2#detail'
const distractor = source + '-new'
const study = 'filter-provenance'
const urlCases: [string, string, number][] = [
  ['period', 'Look at $1.',1],
  ['balanced', 'An argument (see $1).',1],
  ['title', '[The details]($1 "The title")',1],
  ['bracket', '[@1]($1), twice.',1],
  ['two-links', '[unrelated]($2),[relevant]($1)',1],
  ['wrapper', 'Text → <$1>.',1],
  ['emphasis', 'See **$1** now',1],
  ['query', '$2',0],
  ['query-case', source.replace('sort=up', 'sort=Up'),0],
  ['different-anchor', source.replace('#detail', '#DETAIL'),0],
  ['inactive', '%% hidden $1 %%',0],
  ['inactive-lines', '%%\r\n$1\r\n%%',0],
  ['comment', '<!-- $1 -->',0],
  ['comment-body', 'one <!--\n$1\n--> $1',3],
  ['nested-fence', '> ~~~text\n> $1\n> ~~~',0],
  ['indented', '    $1',0],
  ['backticks', 'As in \x60$1\x60',0],
  ['nested-ticks', 'Try \x60\x60alpha \x60 $1 \x60\x60 to show the example',0],
  ['multiline-inline', 'Try \x60this example\n$1\nnow\x60 instead',0],
  ['fenced-example', '~~~~code\n~~~\n$1\n~~~~\n$1',5],
  ['fence-comment', '~~~\n<!--\n~~~\n$1',4],
  ['comment-fence', '<!--\n~~~\n-->\n$1',4],
  ['same-file', '[go]($2)\r\n\r\n[go]($1)\r\n$1',3],
  ['bare-auth', source.replace('spec.', 'user:key@spec.'),0],
  ['malformed', 'link $1\\rest',0],
  ['embed', '![](https://other.example/P.png "$1")',0],
  ['ordinary', 'First.\n\nText $1; next.',3],
  ['reference', 'A claim [ref].\n\n[ref]: $1',3],
  ['line-break', '> Claim in a quote.\n> $1',2],
  ['not-a-link', 'file:thing$1',0],
]
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-study-cases-'))
let found: Map<string,number | undefined>
beforeAll(() => {
  for (const [id, format] of urlCases) {
    fs.writeFileSync(path.join(root,id+'.md'), format.replaceAll('$1',source).replaceAll('$2',distractor))
  }
  const lib = new Library(root)
  found = new Map([...lib.studyNotes(study,new Set([source]))].map(n=>[n.ref,n.locations?.[0]]))
})
afterAll(()=> fs.rmSync(root, {recursive:true,force:true}))

test.each(urlCases)('Exact link and first line for %s', (id, _format, expected) => {
  expect(found.get(id+'.md') ?? 0).toBe(expected)
})

const item: SkillInfo = {
  name: study, learned:'2026-12-01', description:'Trace evidence', origin:'studied', usage:{reads:0,last:null,good:0,bad:0,corrected:0},
  sources: [source, distractor], status:'active', curated:false, versions:0, lessons:0, lines:1, checked:'Local fixture',
}
const file = { meta:item, body:'Follow the trail [1].' }
const current = { n:1, role:'current' as const, file }
const skills = {list:()=>[item],studyRevisions:()=>({revisions:[current],missing:0}),scan:()=>{}}

test.each<[string,string,number[]]>([
  ['inline','Diverse [2, 1, 2].',[2,1]],
  ['example','> ~~~js\n> arr[1]\n> ~~~\nRead [2].',[2]],
  ['footnote','Compare [^2].',[]],
  ['reference label','Study [text][2].\n\n[2]: https://a.example',[]],
  ['link text','See [2](https://b.example).',[]],
  ['escaped','Escaped \\[1] next to [2]',[2]],
  ['removed','Proposed %% remember [2] %% and [1]',[1]],
  ['unavailable','Number [3, 1, 0].',[1]],
  ['methods after sources','## Sources\nItem [2]\n## Method\nSee [1].',[1]],
  ['newline span','\x60check\n[2]\x60 then [1]',[1]],
  ['wiki','The book [[1]] describes it.',[]],
  ['calendar','2025 [1][2]',[1,2]],
])('Numbered sources for %s', (_id,body,expected)=>{
  expect(studyLines({...file,body}).flatMap(l=>l.refs)).toEqual(expected)
})

test('An explicit later copy remains reachable in a saturated neighborhood and no duplicate is written', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(),'ens-study-links-'))
  try {
    for (let i=0;i<520;i++) fs.writeFileSync(path.join(d,'Fact-'+i+'.md'),source)
    const lib = new Library(d)
    const before = studySnapshot(skills,lib,study)!
    const p = before.preview!
    expect(before.neighbors.length + before.extra).toBe(520)
    expect(saveStudy(skills,lib,study,p.fingerprint)).toEqual({ok:true,existing:false,path:p.path})
    const after = studySnapshot(skills,lib,study)!
    const connected = relatedStudies(current,after.neighbors)
    expect(connected.find(n=>n.copy)?.ref).toBe(p.path)
    expect(after.neighbors.length + after.extra).toBe(521)
    expect(saveStudy(skills,lib,study,p.fingerprint)).toEqual({ok:true,existing:true,path:p.path})
    expect(fs.readFileSync(path.join(d,p.path),'utf8')).toBe(p.content)
  } finally { fs.rmSync(d,{recursive:true,force:true}) }
})

test('Bracketed URL punctuation is part of its address, unlike sentence punctuation', () => {
  const explicit = 'https://a.example/check?what=now!'
  expect(studyAddresses('<'+explicit+'>')).toEqual([explicit])
  expect(studyAddresses('See '+explicit)).toEqual([explicit.slice(0,-1)])
})
