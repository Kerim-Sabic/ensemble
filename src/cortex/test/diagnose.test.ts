import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { act, conflictsBetween, cutLink, demoDiagnosis, diagnose, DiagnoseStore, scanLibrary, sha1, subjectTerms, verbatimIn, type ChatEvidence } from '../diagnose'

const dirs: string[] = []
function library(files: Record<string, string>): string {
  const root = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-diagnose-')), 'Northwind')
  dirs.push(path.dirname(root))
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(root, rel)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, text, 'utf8')
  }
  return root
}
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const NOW = Date.parse('2026-12-01T12:00:00Z')

/** A library where an old guide says 24 fps and a newer one says 60: agents that read the old one make choppy animations. */
export const STALE_LIBRARY: Record<string, string> = {
  'Guides/Animation export.md': '---\ntype: guide\nupdated: 2026-03-02\n---\n# Animation export\n\nExport every animation at 24 fps for the web.\nKeep each loop under 4 seconds.\nUse linear easing for interface motion so timing stays predictable.\n',
  'Guides/Animation export 2026.md': '---\ntype: guide\nupdated: 2026-11-04\n---\n# Animation export 2026\n\nExport every animation at 60 fps for the web; 24 looks choppy on modern screens.\nUse ease-out curves for interface motion.\nKeep each loop under 4 seconds.\n',
  'Projects/Northwind app.md': '---\ntype: project\n---\n# Northwind app\n\nThe ordering app. Motion follows [[Guides/Animation export]]. Screens are built in React.\n',
  'Projects/Harbor Audio site.md': '# Harbor Audio site\n\nThe shop for Harbor Audio. Mastering notes, loudness targets and the podcast feed live here.\n',
  'Knowledge/Brand colours.md': '# Brand colours\n\nNavy for headings, sand for backgrounds, one accent per screen.\n',
}

function chats(spec: [string, boolean, boolean, string[]][]): ChatEvidence[] {
  return spec.map(([id, matched, bad, reads], i) => ({ id, title: `Chat ${id}`, at: NOW - i * 86_400_000, matched, bad, why: bad ? ['You said it went wrong'] : [], reads, said: matched ? 'The animations are choppy again' : undefined }))
}

const BAD_READS = chats([
  ['a', true, true, ['Guides/Animation export.md', 'Projects/Northwind app.md']],
  ['b', true, true, ['Guides/Animation export.md']],
  ['c', true, true, ['Guides/Animation export.md', 'Knowledge/Brand colours.md']],
  ['d', true, false, ['Guides/Animation export 2026.md']],
  ['e', false, false, ['Knowledge/Brand colours.md', 'Projects/Harbor Audio site.md']],
  ['f', false, false, ['Guides/Animation export 2026.md']],
])

describe('diagnose', () => {
  it('keeps what the symptom is about, not the complaint words', () => {
    expect(subjectTerms('my models generate bad animations')).toEqual(['animation'])
  })

  it('drops words about the answer itself: "answers about pricing are wrong" is about pricing', () => {
    expect(subjectTerms('answers about pricing are wrong')).toEqual(['pricing'])
  })

  it('a line marked out of date counts only when it is about the subject', async () => {
    const root = library({
      ...STALE_LIBRARY,
      'Projects/Harbor Audio site.md': '# Harbor Audio site\n\nThe shop for Harbor Audio and its podcast feed.\nThe old loudness target is outdated, use the new one from the mastering guide.\nAnimations on the shop page use the brand easing.\n',
    })
    const notes = scanLibrary(root)
    const ev = chats([
      ['a', true, true, ['Projects/Harbor Audio site.md']],
      ['b', true, true, ['Projects/Harbor Audio site.md']],
      ['c', false, false, ['Projects/Harbor Audio site.md']],
    ])
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes, chats: ev, now: NOW })
    const t = diagnosis.tumors.find((x) => x.path === 'Projects/Harbor Audio site.md')
    expect(t?.evidence.some((e) => e.kind === 'quote' && /outdated/.test(e.quote || ''))).not.toBe(true)
  })

  it('sees two notes give different numbers for the same thing', () => {
    const notes = scanLibrary(library(STALE_LIBRARY))
    const c = conflictsBetween(notes.get('Guides/Animation export.md')!, notes.get('Guides/Animation export 2026.md')!)
    expect(c?.a).toBe('Export every animation at 24 fps for the web.')
  })

  it('names the stale note read in the bad chats, from the evidence alone, as no more than possible', async () => {
    const root = library(STALE_LIBRARY)
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, now: NOW })
    expect(diagnosis.looked.judged).toBe(false)
    expect(diagnosis.inCortex).toBe('maybe')
    const top = diagnosis.tumors[0]
    expect(top.path).toBe('Guides/Animation export.md')
    expect(['outdated', 'contradicts']).toContain(top.kind)
    expect(top.confidence).toBe('possible')
    expect(top.likelihood).toBeLessThanOrEqual(0.6)
    expect(top.evidence.some((e) => e.kind === 'read-in-bad-chat' && /3 of the 3/.test(e.text))).toBe(true)
    expect(top.evidence.some((e) => e.kind === 'contradiction' && e.path === 'Guides/Animation export 2026.md')).toBe(true)
    // The project note leads agents to the old guide: point it at the new one.
    expect(top.rewire?.cut).toEqual([{ source: 'Projects/Northwind app.md', target: 'Guides/Animation export.md' }])
    expect(top.rewire?.add[0].target).toBe('Guides/Animation export 2026.md')
    expect(diagnosis.verdict).toMatch(/no recent chats|came up in/)
    expect(diagnosis.tumors.some((t) => t.path === 'Guides/Animation export 2026.md')).toBe(false)
  })

  it('says honestly that the cause is not in the notes when they are fine', async () => {
    const root = library({
      'Guides/Animation export.md': '---\nupdated: 2026-11-04\n---\n# Animation export\n\nExport every animation at 60 fps for the web.\nUse ease-out curves for interface motion, and keep each loop under 4 seconds so pages stay calm and quick to load.\n',
      'Projects/Northwind app.md': '# Northwind app\n\nThe ordering app. Motion follows [[Guides/Animation export]]. Screens are built in React and tested on phones.\n',
      'Knowledge/Brand colours.md': '# Brand colours\n\nNavy for headings, sand for backgrounds, one accent per screen.\n',
    })
    const ev = chats([
      ['a', true, true, ['Guides/Animation export.md']],
      ['b', true, true, []],
      ['c', true, false, ['Guides/Animation export.md']],
      ['d', false, false, ['Guides/Animation export.md']],
      ['e', false, false, ['Guides/Animation export.md']],
    ])
    const { diagnosis } = await diagnose({ symptom: 'the animations look bad', notes: scanLibrary(root), chats: ev, now: NOW })
    expect(diagnosis.inCortex).toBe('no')
    expect(diagnosis.tumors).toEqual([])
    expect(diagnosis.verdict).toMatch(/probably not in your notes.*the request, the prompt, the model or the tools/)
  })

  it('checks the model: a made-up quote, an unknown note and a link that is not there are dropped; likelihood is capped', async () => {
    const root = library(STALE_LIBRARY)
    let prompt = ''
    const ask = async (_s: string, p: string): Promise<string> => {
      prompt = p
      return JSON.stringify({
        inCortex: 'yes',
        verdict: 'The old export guide tells agents to use 24 fps.',
        tumors: [
          { id: 'c1', kind: 'outdated', likelihood: 1, why: 'It says 24 fps; the newer guide says 60.', rewriteHint: 'Say 60 fps.', quote: 'Always render at 12 fps to save space.', cut: [{ source: 'Projects/Northwind app.md', target: 'Knowledge/Brand colours.md' }], add: [] },
          { id: 'c40', kind: 'thin', likelihood: 0.5, why: 'x', rewriteHint: 'y', quote: '' },
        ],
      })
    }
    const { diagnosis, dropped } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, ask, now: NOW })
    expect(prompt).toContain('[c1] Animation export · path: Guides/Animation export.md')
    expect(diagnosis.looked.judged).toBe(true)
    expect(diagnosis.tumors).toHaveLength(1)
    const t = diagnosis.tumors[0]
    expect(t.path).toBe('Guides/Animation export.md')
    expect(t.likelihood).toBe(0.9)
    expect(t.confidence).toBe('likely')
    expect(t.evidence.some((e) => e.quote === 'Always render at 12 fps to save space.')).toBe(false)
    expect(dropped.join(' | ')).toMatch(/quote .* not in the note/)
    expect(dropped.join(' | ')).toMatch(/not in the evidence/)
    expect(dropped.join(' | ')).toMatch(/link to cut that does not exist/)
    expect(diagnosis.inCortex).toBe('yes')
  })

  it('keeps a real quote, and a model with no direct evidence cannot make a note likely', async () => {
    const root = library(STALE_LIBRARY)
    const ask = async (): Promise<string> =>
      JSON.stringify({ inCortex: 'yes', verdict: 'v', tumors: [{ id: 'c1', kind: 'outdated', likelihood: 0.95, why: 'w', rewriteHint: 'h', quote: 'Export every animation at 24 fps for the web.' }] })
    const noReads = BAD_READS.map((c) => ({ ...c, reads: [] }))
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: noReads, ask, now: NOW })
    const t = diagnosis.tumors.find((x) => x.path === 'Guides/Animation export.md')!
    expect(t.evidence.some((e) => e.quote === 'Export every animation at 24 fps for the web.')).toBe(true)
    expect(t.likelihood).toBeLessThanOrEqual(0.75)
  })

  it('takes a model that names nothing at its word', async () => {
    const root = library(STALE_LIBRARY)
    const ask = async (): Promise<string> => JSON.stringify({ inCortex: 'no', verdict: 'The notes are fine; the prompt asked for 24 fps.', tumors: [] })
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, ask, now: NOW })
    expect(diagnosis.inCortex).toBe('no')
    expect(diagnosis.tumors).toEqual([])
    expect(diagnosis.verdict).toBe('The notes are fine; the prompt asked for 24 fps.')
  })

  it('falls back to the evidence when the model answers nothing usable', async () => {
    const root = library(STALE_LIBRARY)
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, ask: async () => null, now: NOW })
    expect(diagnosis.looked.judged).toBe(false)
    expect(diagnosis.verdict).toMatch(/going by the notes/)
    expect(diagnosis.tumors[0].path).toBe('Guides/Animation export.md')
  })

  it('with no history, names only a note that says itself it is superseded; a word-level contradiction alone is left to a model', async () => {
    const root = library({
      ...STALE_LIBRARY,
      'Guides/Animation easing.md': '---\nsuperseded_by: "[[Guides/Animation export 2026]]"\n---\n# Animation easing\n\nUse linear easing for every animation in the Northwind app, including page transitions and loaders.\n',
    })
    const { diagnosis } = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: [], now: NOW })
    expect(diagnosis.tumors.map((t) => [t.path, t.kind])).toEqual([['Guides/Animation easing.md', 'outdated']])
    expect(diagnosis.tumors[0].confidence).toBe('possible')
  })

  it('verbatim means a real line', () => {
    expect(verbatimIn('a\n  Export at 24 fps.  \nb', 'Export at 24 fps.')).toBe(true)
    expect(verbatimIn('Export every animation at 24 fps for the web.', 'every animation at 24 fps')).toBe(true)
    expect(verbatimIn('Export every animation at 24 fps for the web.', 'Export every animation at 30 fps')).toBe(false)
  })
})

describe('acting on a tumor', () => {
  async function diagnosed(): Promise<{ root: string; store: DiagnoseStore; id: string }> {
    const root = library(STALE_LIBRARY)
    const store = new DiagnoseStore(root)
    const r = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, now: NOW })
    store.record(r)
    return { root, store, id: r.diagnosis.tumors[0].id }
  }

  it('remove moves the note aside and restore brings it back byte for byte', async () => {
    const { root, store, id } = await diagnosed()
    const file = path.join(root, 'Guides/Animation export.md')
    const before = fs.readFileSync(file)
    const r = await act({ store }, id, { do: 'remove' })
    expect(r.tumor.state).toBe('removed')
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(path.join(root, '.cortex/removed/Guides/Animation export.md')).equals(before)).toBe(true)
    const manifest = JSON.parse(fs.readFileSync(path.join(root, '.cortex/removed/manifest.json'), 'utf8'))
    expect(manifest[0].path).toBe('Guides/Animation export.md')
    // A removed note is not a note of the library any more, nor an open tumor.
    expect(scanLibrary(root).has('Guides/Animation export.md')).toBe(false)
    expect(store.open().some((t) => t.id === id)).toBe(false)
    const back = await act({ store }, id, { do: 'restore' })
    expect(back.refused).toBeUndefined()
    expect(fs.readFileSync(file).equals(before)).toBe(true)
    expect(JSON.parse(fs.readFileSync(path.join(root, '.cortex/diagnoses.json'), 'utf8')).tumors[id].state).toBe('open')
  })

  it('apply-rewrite is refused when the note changed after the proposal', async () => {
    const { root, store, id } = await diagnosed()
    const file = path.join(root, 'Guides/Animation export.md')
    const asked = await act({ store, ask: async () => 'SUMMARY: Says 60 fps now.\n<<<NOTE\n# Animation export\n\nExport every animation at 60 fps for the web.\nNOTE>>>' }, id, { do: 'propose-rewrite' })
    expect(asked.proposal?.summary).toBe('Says 60 fps now.')
    expect(asked.proposal?.after.startsWith('---\ntype: guide')).toBe(true)
    expect(asked.proposal?.hash).toBe(sha1(fs.readFileSync(file, 'utf8')))
    expect(fs.readFileSync(file, 'utf8')).toBe(STALE_LIBRARY['Guides/Animation export.md'])
    fs.appendFileSync(file, 'Someone edited this meanwhile.\n')
    const r = await act({ store }, id, { do: 'apply-rewrite', text: asked.proposal!.after, hash: asked.proposal!.hash })
    expect(r.refused).toMatch(/changed after the proposal/)
    expect(fs.readFileSync(file, 'utf8')).toContain('Someone edited this meanwhile.')
    const ok = await act({ store }, id, { do: 'apply-rewrite', text: 'new text\n', hash: sha1(fs.readFileSync(file, 'utf8')) })
    expect(ok.tumor.state).toBe('rewritten')
    expect(fs.readFileSync(file, 'utf8')).toBe('new text\n')
  })

  it('a rewrite is asked for the whole note, never a cut-short copy of it', async () => {
    const { root, store, id } = await diagnosed()
    const file = path.join(root, 'Guides/Animation export.md')
    const long = `${fs.readFileSync(file, 'utf8')}${Array.from({ length: 400 }, (_, i) => `Clip ${i}: keep each loop under 4 seconds and export at 24 fps.`).join('\n')}\nThe very last line of the note.\n`
    expect(long.length).toBeGreaterThan(20_000)
    fs.writeFileSync(file, long)
    let prompt = ''
    const kept = long.replace('at 24 fps.', 'at 60 fps.')
    const r = await act({ store, ask: async (_s, p) => { prompt = p; return `SUMMARY: 60 fps.\n<<<NOTE\n${kept}NOTE>>>` } }, id, { do: 'propose-rewrite' })
    expect(prompt).toContain('The very last line of the note.')
    expect(r.proposal?.after).toBe(kept)
    expect(r.proposal?.summary).toBe('60 fps.')
  })

  it('a proposal that drops much of the note says so; a note too long to rewrite is refused without asking', async () => {
    const { root, store, id } = await diagnosed()
    const file = path.join(root, 'Guides/Animation export.md')
    const body = Array.from({ length: 80 }, (_, i) => `Line ${i} about exporting animations for the web.`).join('\n')
    fs.writeFileSync(file, `# Animation export\n\n${body}\n`)
    const half = `# Animation export\n\n${body.split('\n').slice(0, 40).join('\n')}\n`
    const r = await act({ store, ask: async () => `SUMMARY: Shortened.\n<<<NOTE\n${half}NOTE>>>` }, id, { do: 'propose-rewrite' })
    expect(r.proposal?.summary).toMatch(/^Shortened\. It is \d+% shorter than the note now: check that nothing you need was dropped\.$/)
    fs.writeFileSync(file, 'x'.repeat(90_000))
    let asked = false
    const big = await act({ store, ask: async () => { asked = true; return null } }, id, { do: 'propose-rewrite' })
    expect(big.refused).toMatch(/too long to rewrite in one go/)
    expect(asked).toBe(false)
  })

  it('propose-rewrite with no model is refused and saves nothing', async () => {
    const { store, id } = await diagnosed()
    const r = await act({ store }, id, { do: 'propose-rewrite' })
    expect(r.refused).toMatch(/No model/)
    expect(r.proposal).toBeUndefined()
  })

  it('apply-rewire cuts the link, keeping its words, and adds the new one', async () => {
    const { root, store, id } = await diagnosed()
    const t = store.load().tumors[id]
    const r = await act({ store }, id, { do: 'apply-rewire', cut: t.rewire!.cut, add: t.rewire!.add })
    expect(r.refused).toBeUndefined()
    const text = fs.readFileSync(path.join(root, 'Projects/Northwind app.md'), 'utf8')
    expect(text).toContain('Motion follows Animation export.')
    expect(text).toContain('[[Guides/Animation export 2026|Animation export 2026]]')
    expect(scanLibrary(root).get('Projects/Northwind app.md')!.links.has('Guides/Animation export.md')).toBe(false)
  })

  it('a dismissed suspect stays dismissed until its note changes', async () => {
    const { root, store, id } = await diagnosed()
    await act({ store }, id, { do: 'dismiss' })
    const again = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, now: NOW, dismissed: store.load().dismissed })
    expect(again.diagnosis.tumors.some((t) => t.id === id)).toBe(false)
    fs.appendFileSync(path.join(root, 'Guides/Animation export.md'), 'Checked again in December.\n')
    const changed = await diagnose({ symptom: 'my models generate bad animations', notes: scanLibrary(root), chats: BAD_READS, now: NOW, dismissed: store.load().dismissed })
    expect(changed.diagnosis.tumors.some((t) => t.id === id)).toBe(true)
  })

  it('cutLink leaves embeds and other links alone', () => {
    expect(cutLink('See [[A|the a]], [[B]] and ![[A]].', 'A.md')).toBe('See the a, [[B]] and ![[A]].')
  })
})

describe('demo diagnosis', () => {
  it('is deterministic, with 2 to 4 tumors of different kinds, evidence and a rewire', () => {
    const notes = scanLibrary(library(STALE_LIBRARY))
    const a = demoDiagnosis('the checkout keeps breaking', notes, NOW)
    const b = demoDiagnosis('the checkout keeps breaking', notes, NOW)
    expect(a).toEqual(b)
    const kinds = a.diagnosis.tumors.map((t) => t.kind)
    expect(kinds.length).toBeGreaterThanOrEqual(2)
    expect(kinds.length).toBeLessThanOrEqual(4)
    expect(new Set(kinds).size).toBe(kinds.length)
    expect(a.diagnosis.tumors.every((t) => t.evidence.length >= 2)).toBe(true)
    expect(a.diagnosis.tumors.some((t) => t.rewire)).toBe(true)
  })
})

describe('diagnose: a read path written through a link', () => {
  it('finds the note whether the path goes through /private or not (macOS temp folders)', async () => {
    const { resolveRef: resolve } = await import('../diagnose')
    const notes = new Map([['Guides/Animation export.md', { path: 'Guides/Animation export.md', title: 'Animation export' } as never]])
    expect(resolve(notes, '/private/var/folders/x/T/lib/Guides/Animation export.md', '/var/folders/x/T/lib')).toBe('Guides/Animation export.md')
    expect(resolve(notes, '/var/folders/x/T/lib/Guides/Animation export.md', '/private/var/folders/x/T/lib')).toBe('Guides/Animation export.md')
    expect(resolve(notes, String.raw`C:\Lib\Guides\Animation export.md`, String.raw`C:\Lib`)).toBe('Guides/Animation export.md')
    expect(resolve(notes, '/elsewhere/Guides/Animation export.md', '/var/folders/x/T/lib')).toBeNull()
  })
})

describe('diagnose: a read path the trace partly hid', () => {
  it('matches the original Windows separators when the trace masks a long parent folder', async () => {
    const { inputLine } = await import('../../shared/trace')
    const { resolveRef: resolve } = await import('../diagnose')
    const root = String.raw`C:\Temp\ens-media-38dfaff5a200483aa6499869fb1873f5\ensemble-auto-runs\65188\cortex-diagnose-check-ZBr3l1\Northwind library`
    const line = inputLine('Read', { file_path: root + String.raw`\Guides\Animation export.md` })
    expect(line).toContain(String.raw`\[hidden]\ensemble-auto-runs`)
    const notes = new Map([['Guides/Animation export.md', { path: 'Guides/Animation export.md', title: 'Animation export' } as never]])
    expect(resolve(notes, line, root)).toBe('Guides/Animation export.md')
    expect(resolve(notes, line, root.replace('Northwind', 'Harbor'))).toBeNull()
  })

  it('a key-shaped folder name is hidden, the rest of the path stays and still finds the note', async () => {
    const { inputLine, redact } = await import('../../shared/trace')
    const { resolveRef: resolve } = await import('../diagnose')
    const root = '/var/folders/tl/0fgjqd4sz7d3x_1fhkg0x80000gn/T/cortex-diagnose-check-AbC123'
    const line = inputLine('Read', { file_path: `${root}/Guides/Animation export.md` })
    expect(line).toBe('/var/folders/tl/[hidden]/T/cortex-diagnose-check-AbC123/Guides/Animation export.md')
    const notes = new Map([['Guides/Animation export.md', { path: 'Guides/Animation export.md', title: 'Animation export' } as never]])
    expect(resolve(notes, line, root)).toBe('Guides/Animation export.md')
    // A key is still hidden, inside a path or on its own.
    expect(redact('see /srv/aB3dEf9GhIj2KlMnOp4QrStUvWx/Yz5aBcDeF7gHiJkLmN+oP8q/end')).toBe('see /srv/[hidden]/[hidden]/end')
    expect(redact('token aB3dEf9GhIj2KlMnOp4QrStUvWx/Yz5aBcDeF7gHiJkLmN+oP8q')).toBe('token [hidden]')
  })
})

describe('diagnose: the evidence alone, with no chats at all', () => {
  const TIDE = (units: string, lead: string): string => `# Tide launch checklist${lead}\n\nBefore the launch on 21 April 2026, confirm each item and tick it off in order.\n\n1. Firmware 1.4.2 flashed on all ${units} retail units.\n2. Press email scheduled for 08:00 on 2026-04-21.\n3. Product page copy approved by Ada.\n4. Returns labels printed for the first 300 orders.\n5. Support macros loaded and tested by Tomas.\n6. Launch film uploaded in four cuts.\n\nOwner: Ada. Backup: Tomas.\n`
  const files = (): Record<string, string> => ({
    'Playbooks/Tide launch checklist.md': TIDE('3,200', ''),
    'Inbox/Tide launch checklist copy.md': TIDE('3,000', ' copy'),
    'Projects/Tide launch plan.md': '# Tide launch plan\n\nThe Tide speaker ships in April. Budget and dates for the launch live here.\n',
    'Projects/Northwind app.md': '# Northwind app\n\nThe ordering app. Screens are built in React and tested on phones.\n',
    'Knowledge/Brand colours.md': '# Brand colours\n\nNavy for headings, sand for backgrounds, one accent per screen.\n',
    'Guides/Animation export.md': '# Animation export\n\nExport every animation at 60 fps for the web.\n',
  })

  it('finds two near-duplicate notes on the subject, and the figure they disagree on', async () => {
    const root = library(files())
    const { diagnosis } = await diagnose({ symptom: 'Two Tide launch checklists say different things', notes: scanLibrary(root), chats: [], now: NOW })
    expect(diagnosis.inCortex).toBe('maybe')
    const paths = diagnosis.tumors.map((t) => t.path).sort()
    expect(paths).toEqual(['Inbox/Tide launch checklist copy.md', 'Playbooks/Tide launch checklist.md'])
    expect(diagnosis.tumors.every((t) => t.confidence === 'possible' && t.likelihood <= 0.6)).toBe(true)
    expect(diagnosis.tumors.some((t) => t.kind === 'contradicts' && t.evidence.some((e) => /3,000|3,200/.test(e.quote || e.text)))).toBe(true)
    expect(diagnosis.verdict).toMatch(/Tide launch checklist/)
    expect(diagnosis.verdict).not.toMatch(/probably not in your notes/)
  })

  it('names a plain duplicate with no differing figure, and says nothing about agents or models', async () => {
    const f = files()
    f['Inbox/Tide launch checklist copy.md'] = f['Playbooks/Tide launch checklist.md'].replace('# Tide launch checklist', '# Tide launch checklist copy')
    const { diagnosis } = await diagnose({ symptom: 'there are two copies of the Tide launch checklist', notes: scanLibrary(library(f)), chats: [], now: NOW })
    expect(diagnosis.tumors).toHaveLength(1)
    expect(diagnosis.tumors[0].kind).toBe('duplicate')
    expect(diagnosis.tumors[0].why).not.toMatch(/\bmodel\b/)
  })

  it('does not call two unrelated notes a problem', async () => {
    const { diagnosis } = await diagnose({ symptom: 'the Tide launch checklist is confusing', notes: scanLibrary(library({ ...files(), 'Inbox/Tide launch checklist copy.md': '# Something else\n\nNavy and sand.\n' })), chats: [], now: NOW })
    expect(diagnosis.tumors.some((t) => t.kind === 'duplicate')).toBe(false)
  })
})
