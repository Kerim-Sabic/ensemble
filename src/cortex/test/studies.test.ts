import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { expect, test, afterEach } from 'vitest'
import { studyAddresses, studyLines, studyDelta, relatedStudies, type StudyNeighbor, type StudyRevision } from '../../shared/study-map'
import { saveStudy, studySnapshot, studyNoteText } from '../../main/cortex/study'
import { Library } from '../../main/cortex/library'
import { learningNetwork, projectNetwork } from '../../renderer/src/components/cortex/learningNetwork'
import type { SkillInfo } from '../../shared/skills'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
const root = () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-study-test-')); dirs.push(dir); return dir }
const name = 'checkout-flow'
const source = 'https://example.org/pay?country=gb#final'
const raw = 'Payment test, ' + source + ', 2026-08-22'
function fixture(sources = [raw], body = '# Checkout\n## How\n1. Confirm the receipt [1].\n2. Wait for the webhook.\n') {
  const item: SkillInfo = {
    name, sources, learned: '2026-10-02', checked: 'Checked', origin: 'studied', curated: false, status: 'active', description: 'Test a checkout.',
    versions: 0, lines: 2, lessons: 0, usage: { reads: 0, last: null, good: 0, bad: 0, corrected: 0 },
  }
  const current: StudyRevision = { n: 1, file: { body, meta: item }, role: 'current' }
  const records: SkillInfo[] = [item]
  const skills = { list: () => records, scan: () => {}, studyRevisions: () => ({ revisions: [current], missing: 0 }) }
  return { skills, current, item, records }
}

test('Match canonical addresses, retain query, path and fragment and reject misleading strings', () => {
  expect(studyAddresses('Link [final](https://EXAMPLE.org/pay?country=gb#final).')).toEqual([source])
  expect(studyAddresses('ref, https://example.org/Thing_(book), 2025-03-28')).toEqual(['https://example.org/Thing_(book)'])
  expect(studyAddresses('data:text/html badhttps://example.org https://user:key@example.org file:///first https://\\example.org')).toEqual([])
  expect(studyAddresses('https://example.org/pay?country=GB#final')).not.toContain(source)
  expect(studyAddresses('https://example.org/pay?country=gb#last')).not.toContain(source)
})

test('Real numbered citations only, including adjacent references, malformed indexes and a duplicate sentence', () => {
  const { current } = fixture([raw, 'Other'], [
    '# Heading', '## Steps', 'A [1][2].', 'A [1][2].', 'B [0, 1, 3, 1].', '![1](local.jpg)', 'See [2](https://example.org)',
    '<!-- comment [1]', 'still hidden [1] --> Actual [2]', 'Inline ' + '\x60[1]\x60', '~~~~js', '~~~', 'Example [1]', '~~~~',
    '## References', '[1] A citation', '[2] Second item',
  ].join('\n'))
  const lines = studyLines(current.file)
  expect(lines.map(l => l.refs)).toEqual([[1,2], [1,2], [1], [], [], [2], []])
  expect(lines[2].invalid).toEqual([0,3])
  const before = { ...current.file, body: current.file.body.replace('A [1][2].\n', '') }
  expect(studyDelta(current.file, before).added).toHaveLength(1)
  expect(studyDelta(before, current.file).removed).toHaveLength(1)
})

test('The saved revision controls the links and line anchors, including old and new evidence in one note', () => {
  const { current } = fixture()
  const other = 'https://example.org/earlier'
  const n: StudyNeighbor = { title: 'First', urls: [other, source], locations: [3,9], kind: 'note', ref: 'First.md' }
  expect(relatedStudies(current, [n])[0].line).toBe(9)
  const past: StudyRevision = { role: 'past', n: 2, file: { ...current.file, meta: { ...current.file.meta, sources:[other] } } }
  expect(relatedStudies(past, [n])[0].line).toBe(3)
  expect(relatedStudies(past, [{...n, urls:[], copy:true, revision:1}])).toEqual([])
  expect(relatedStudies(current, [{...n, urls:[], copy:true, revision:1}])).toHaveLength(1)
})

test('No vault is needed. No link through a proposal or disabled skill. No untrusted file name.', () => {
  const { skills, records, item } = fixture()
  records.push({...item,name:'peer'}, {...item,name:'failed',status:'proposed'}, {...item,name:'old',status:'off'}, {...item,name:'shipped',curated:true})
  const detail = studySnapshot(skills, null, name)!
  expect(detail.neighbors.map(n => n.ref)).toEqual(['peer'])
  expect(detail.preview).toBeUndefined()
  expect(saveStudy(skills, null, name, '').ok).toBe(false)
  expect(studySnapshot(skills, null, '../checkout-flow')).toBeNull()
})

test('Creating a local note is opt-in, idempotent and adds a real backlink without touching the older note', () => {
  const { skills } = fixture()
  const folder = root()
  const lib = new Library(folder)
  const prior = 'Test\n[Receipt](' + source + ')'
  fs.writeFileSync(path.join(folder,'Other.md'),prior)
  fs.writeFileSync(path.join(folder,'Different.md'), prior.replace('country=gb','country=de'))
  fs.writeFileSync(path.join(folder,'Example.md'), '~~~\n'+prior+'\n~~~')
  const snapshot = studySnapshot(skills,lib,name)!
  expect(snapshot.neighbors.map(n => n.title)).toEqual(['Other'])
  const p = snapshot.preview!
  expect(fs.existsSync(path.join(folder,p.path))).toBe(false)
  expect(saveStudy(skills, lib, name, 'wrong').ok).toBe(false)
  expect(saveStudy(skills, lib, name, p.fingerprint)).toEqual({ok:true,path:p.path,existing:false})
  expect(lib.read('Other')!.backlinks.some(n=>n.path===p.path)).toBe(true)
  expect(lib.graph({ focus:p.path }).edges.some(e=>!e.suggested && e.target==='Other.md' && e.source===p.path)).toBe(true)
  expect(saveStudy(skills, lib, name, p.fingerprint)).toEqual({ok:true,path:p.path,existing:true})
  expect(fs.readFileSync(path.join(folder,'Other.md'),'utf8')).toEqual(prior)
  expect(fs.readdirSync(folder).filter(f=>f.includes('.tmp'))).toHaveLength(0)
})

test('Preview cannot be reused after a folder, status, method or linked note change or an edit at the destination', () => {
  const { skills, item, current } = fixture()
  const a = new Library(root()), b = new Library(root())
  const p = studySnapshot(skills, a, name)!.preview!
  expect(saveStudy(skills, b, name, p.fingerprint).ok).toBe(false)
  item.status = 'off'
  expect(saveStudy(skills, a, name, p.fingerprint).ok).toBe(false)
  item.status = 'active'
  current.file.body += 'Changed'
  expect(saveStudy(skills, a, name, p.fingerprint).ok).toBe(false)
  current.file.body = current.file.body.slice(0,-7)
  fs.writeFileSync(path.join(a.root,'Other.md'),source)
  expect(saveStudy(skills, a, name, p.fingerprint).ok).toBe(false)
  const fresh = studySnapshot(skills, a, name)!.preview!
  fs.writeFileSync(path.join(a.root,p.path),'Private edit')
  expect(saveStudy(skills, a, name, fresh.fingerprint).ok).toBe(false)
  expect(fs.readFileSync(path.join(a.root,p.path),'utf8')).toBe('Private edit')
  expect(fs.readdirSync(b.root)).toHaveLength(0)
})

test('A study cannot inject a wiki link, an embed or metadata into its generated note', () => {
  const { current } = fixture([raw], '![thing](https://a.example)\n![[secret]]\n[[trick]]\n<script>1</script>')
  const s = studyNoteText(current, [])
  expect(s).not.toMatch(/!\[|\[\[|<script>/)
  expect(s).toContain('secret')
})

test('Re-indexing replaces cached edges, and a selection is never stranded outside the visible projection', () => {
  const l = new Library(root())
  const f = path.join(l.root,'Tip.md')
  fs.writeFileSync(f,source)
  expect([...l.studyNotes(name,new Set([source]))]).toHaveLength(1)
  fs.writeFileSync(f,'Plain text')
  l.refresh(true)
  expect([...l.studyNotes(name,new Set([source]))]).toHaveLength(0)
  const sources = Array.from({ length:20 },(_,i)=>'https://example.org/s'+i)
  const {current} = fixture(sources, sources.map((_,i)=>'Step ['+(i+1)+']').join('\n'))
  const neighbors = sources.toReversed().map((s,i)=>({ kind:'note' as const, urls:[s], title:'Tip '+i, ref:'Tip '+i+'.md' }))
  const lines = studyLines(current.file)
  const net = learningNetwork(current, lines, relatedStudies(current,neighbors),[],[])
  expect(net.all).toHaveLength(61)
  for (const focus of net.all) {
    const {dots,links} = projectNetwork(net,focus)
    expect(dots.length).toBeLessThanOrEqual(13)
    expect(dots.some(d=>d.node===focus)).toBe(true)
    expect(dots.every(d=>links.some(l=>l.a===d||l.b===d))).toBe(true)
  }
})
