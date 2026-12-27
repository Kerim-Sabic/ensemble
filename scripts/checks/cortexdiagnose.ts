// Cortex Diagnose end to end through the window's API: a library on disk, chats whose traces say which notes the
// agents read (written in the trace's own line format), the real chat index, and the real Library for saves.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { cortexApi, type CortexCtx } from '../../src/main/cortex/ipc'
import { ChatIndex } from '../../src/cortex/chats'
import { sha1 } from '../../src/cortex/diagnose'
import { inputLine } from '../../src/shared/trace'
import type { CortexDiagnoseProgress } from '../../src/shared/cortex-types'
import { REWIRE_NOTES } from '../../src/cortex/test/rewire-fixture'

const DAY = 86_400_000

const STALE: Record<string, string> = {
  'Guides/Animation export.md': '---\ntype: guide\nupdated: 2026-03-02\n---\n# Animation export\n\nExport every animation at 24 fps for the web.\nKeep each loop under 4 seconds.\nUse linear easing for interface motion so timing stays predictable.\n',
  'Guides/Animation export 2026.md': '---\ntype: guide\nupdated: 2026-11-04\n---\n# Animation export 2026\n\nExport every animation at 60 fps for the web; 24 looks choppy on modern screens.\nUse ease-out curves for interface motion.\nKeep each loop under 4 seconds.\n',
  'Projects/Northwind app.md': '---\ntype: project\n---\n# Northwind app\n\nThe ordering app. Motion follows [[Guides/Animation export]]. Screens are built in React.\n',
  'Projects/Harbor Audio site.md': '# Harbor Audio site\n\nThe shop for Harbor Audio. Mastering notes, loudness targets and the podcast feed live here.\n',
  'Knowledge/Brand colours.md': '# Brand colours\n\nNavy for headings, sand for backgrounds, one accent per screen.\n',
}

const FINE: Record<string, string> = {
  'Guides/Animation export.md': '---\nupdated: 2026-11-04\n---\n# Animation export\n\nExport every animation at 60 fps for the web.\nUse ease-out curves for interface motion, and keep each loop under 4 seconds so pages stay calm and quick to load.\n',
  'Projects/Northwind app.md': '# Northwind app\n\nThe ordering app. Motion follows [[Guides/Animation export]]. Screens are built in React and tested on phones.\n',
  'Knowledge/Brand colours.md': '# Brand colours\n\nNavy for headings, sand for backgrounds, one accent per screen.\n',
}

interface ChatSpec {
  id: string
  title: string
  /** What the person said (the symptom, or something else). */
  said: string
  /** Notes read with vault_read (by title or path), and with a plain file read (relative path, read by full path). */
  vaultReads?: string[]
  fileReads?: string[]
  errors?: number
}

/** A data folder like the app's: chats.json, chats/<id>/<agent>.json and chats/<id>/trace.jsonl. */
function world(files: Record<string, string>, specs: ChatSpec[], now: number): { root: string; dataDir: string; index: ChatIndex; cleanup: () => void } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cortex-diagnose-check-'))
  const root = path.join(base, 'Northwind library')
  for (const [rel, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), text, 'utf8')
  }
  const dataDir = path.join(base, 'data')
  const index = new ChatIndex(path.join(dataDir, 'cortex'))
  fs.mkdirSync(path.join(dataDir, 'chats'), { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'chats.json'), JSON.stringify(specs.map((s) => ({ id: s.id, title: s.title }))))
  specs.forEach((s, i) => {
    const dir = path.join(dataDir, 'chats', s.id)
    fs.mkdirSync(dir, { recursive: true })
    const ts = now - (i + 1) * DAY
    const items = [
      { id: `${s.id}-u1`, kind: 'user', ts, text: s.said },
      { id: `${s.id}-a1`, kind: 'assistant', ts: ts + 60_000, text: 'Done: I rendered the clips and put them in the export folder.' },
    ]
    fs.writeFileSync(path.join(dir, 'ada-1.json'), JSON.stringify(items))
    index.put(s.id, 'ada-1', 'x', items.map((it) => ({ itemId: it.id, user: it.kind === 'user', ts: it.ts, text: it.text })))
    const lines: string[] = [JSON.stringify({ t: 'turn-start', ts, agent: 'ada-1', name: 'Ada', depth: 0, kind: 'user', permission: 'ask', provider: 'claude' })]
    let n = 0
    for (const note of s.vaultReads || []) lines.push(JSON.stringify({ t: 'tool', ts: ts + ++n * 1000, agent: 'ada-1', id: `tu${n}`, name: 'mcp__team__vault_read', input: inputLine('mcp__team__vault_read', { note }), ok: true, ms: 20 }))
    for (const rel of s.fileReads || []) lines.push(JSON.stringify({ t: 'tool', ts: ts + ++n * 1000, agent: 'ada-1', id: `tu${n}`, name: 'Read', input: inputLine('Read', { file_path: path.join(root, rel) }), ok: true, ms: 5 }))
    for (let e = 0; e < (s.errors || 0); e++) lines.push(JSON.stringify({ t: 'turn-end', ts: ts + 50_000 + e, agent: 'ada-1', item: `turn${e}`, status: 'error', error: 'The model stopped answering.' }))
    lines.push(JSON.stringify({ t: 'turn-end', ts: ts + 60_000, agent: 'ada-1', item: 'turn', status: 'done' }))
    fs.writeFileSync(path.join(dir, 'trace.jsonl'), `${lines.join('\n')}\n`)
  })
  return { root, dataDir, index, cleanup: () => { index.close(); fs.rmSync(base, { recursive: true, force: true }) } }
}

function api(w: { root: string; dataDir: string; index: ChatIndex }, extra: Partial<CortexCtx> = {}, events: CortexDiagnoseProgress[] = []) {
  const titles = new Map<string, string>((JSON.parse(fs.readFileSync(path.join(w.dataDir, 'chats.json'), 'utf8')) as { id: string; title: string }[]).map((c) => [c.id, c.title]))
  return cortexApi({
    vaultPath: () => w.root,
    stateDir: path.join(w.dataDir, 'cortex'),
    send: (ch, p) => { if (ch === 'cortex:diagnose') events.push(p as CortexDiagnoseProgress) },
    chatsDir: path.join(w.dataDir, 'chats'),
    chats: async (q, limit) => w.index.search(q, { limit }).map((m) => ({ chatId: m.chatId, title: titles.get(m.chatId) || '', user: m.user, ts: m.ts, text: m.text })),
    ...extra,
  })
}

const SYMPTOM = 'my models generate bad animations'

export default async function checks(c: Ctx): Promise<void> {
  const now = Date.now()
  const stale = [
    { id: 'c1', title: 'Northwind onboarding animation', said: 'The animations are choppy again, this is wrong.', vaultReads: ['Guides/Animation export', 'Projects/Northwind app'] },
    { id: 'c2', title: 'Menu transitions', said: 'Still bad animations in the menu, they stutter.', vaultReads: ['Animation export'] },
    { id: 'c3', title: 'Splash screen', said: 'Why does the splash animation look so bad?', fileReads: ['Guides/Animation export.md'] },
    { id: 'c4', title: 'Loader animation', said: 'Make a loader animation for the checkout.', vaultReads: ['Guides/Animation export 2026'] },
    { id: 'c5', title: 'Harbor Audio mastering', said: 'Master the podcast episode to the loudness target.', vaultReads: ['Projects/Harbor Audio site'] },
    { id: 'c6', title: 'Brand pass', said: 'Apply the brand colours to the order screen.', vaultReads: ['Knowledge/Brand colours', 'Guides/Animation export 2026'] },
  ]

  // 1. A stale note contradicted by a newer one, read in the bad chats: named, from the evidence alone.
  {
    const w = world(STALE, stale, now)
    const events: CortexDiagnoseProgress[] = []
    const a = api(w, {}, events)
    const d = await a.cortexDiagnose(SYMPTOM)
    const top = d.tumors[0]
    c.check('cortex diagnose: the stale note read in the bad chats is named first', top?.path === 'Guides/Animation export.md', JSON.stringify(d.tumors.map((t) => [t.path, t.kind, t.likelihood])))
    c.check('cortex diagnose: as outdated or contradicts', top && (top.kind === 'outdated' || top.kind === 'contradicts'), top?.kind)
    c.same('cortex diagnose: the chats were read (6, symptom in 3 or more)', [d.looked.chats, d.looked.chatsWithSymptom >= 3], [6, true])
    c.check('cortex diagnose: the trace reads count, by title, by path and by a plain file read', !!top?.evidence.some((e) => e.kind === 'read-in-bad-chat' && /^Read in 3 of the 3 chats/.test(e.text)), JSON.stringify(top?.evidence.map((e) => e.text)))
    c.check('cortex diagnose: a bad chat is shown with its title and the person\'s words', !!top?.evidence.some((e) => e.chatTitle && e.chatId && e.quote), JSON.stringify(top?.evidence))
    c.same('cortex diagnose: no model, so judged is false and nothing is certain', [d.looked.judged, d.inCortex, top?.confidence, (top?.likelihood ?? 1) <= 0.6], [false, 'maybe', 'possible', true])
    c.check('cortex diagnose: the verdict says what was read and where it came up', /came up in 4 of 6 recent chats and went wrong in 3/.test(d.verdict) && !/model answered/.test(d.verdict), d.verdict)
    c.check('cortex diagnose: the newer note is not a suspect', !d.tumors.some((t) => t.path === 'Guides/Animation export 2026.md'))
    c.check('cortex diagnose: progress went out, ending with done', events.some((e) => e.phase === 'chats') && events.at(-1)?.phase === 'done', JSON.stringify(events.map((e) => e.phase)))
    c.same('cortex diagnose: last diagnosis and open tumors are kept', [(await a.cortexDiagnosisLast())?.id, (await a.cortexTumors()).length], [d.id, d.tumors.length])
    c.check('cortex diagnose: kept in <library>/.cortex/diagnoses.json', fs.existsSync(path.join(w.root, '.cortex', 'diagnoses.json')))
    const g = await a.cortexGraph({ orphans: true })
    const node = g.nodes.find((n) => n.id === 'Guides/Animation export.md')
    c.same('cortex diagnose: the graph marks the open tumor', node?.tumor, { id: top?.id, likelihood: top?.likelihood, kind: top?.kind })
    c.check('cortex diagnose: other nodes carry no tumor', !g.nodes.find((n) => n.id === 'Knowledge/Brand colours.md')?.tumor)

    // Remove, then restore: the file comes back byte for byte.
    const file = path.join(w.root, 'Guides/Animation export.md')
    const bytes = fs.readFileSync(file)
    const removed = await a.cortexTumorAct(top.id, { do: 'remove' })
    c.same('cortex diagnose: remove moves the note to .cortex/removed', [removed.tumor.state, fs.existsSync(file), fs.existsSync(path.join(w.root, '.cortex/removed/Guides/Animation export.md'))], ['removed', false, true])
    c.check('cortex diagnose: a removed note leaves the graph and the open tumors', !(await a.cortexGraph({ orphans: true })).nodes.some((n) => n.id === 'Guides/Animation export.md') && !(await a.cortexTumors()).some((t) => t.id === top.id))
    const restored = await a.cortexTumorAct(top.id, { do: 'restore' })
    c.check('cortex diagnose: restore returns the file byte for byte', !restored.refused && fs.readFileSync(file).equals(bytes), restored.refused)

    // A note changed after the proposal: apply-rewrite is refused and the change is kept.
    const hash = sha1(fs.readFileSync(file, 'utf8'))
    fs.appendFileSync(file, 'Edited by hand meanwhile.\n')
    const refused = await a.cortexTumorAct(top.id, { do: 'apply-rewrite', text: '# Animation export\n\nExport at 60 fps.\n', hash })
    c.check('cortex diagnose: a changed note refuses apply-rewrite', !!refused.refused && fs.readFileSync(file, 'utf8').includes('Edited by hand meanwhile.'), refused.refused)
    const noModel = await a.cortexTumorAct(top.id, { do: 'propose-rewrite' })
    c.check('cortex diagnose: no model, no proposal, and it says why', !!noModel.refused && !noModel.proposal, noModel.refused)

    // Dismissed stays dismissed in the next diagnosis while the note stays as it is.
    const second = d.tumors[1] || top
    await a.cortexTumorAct(second.id, { do: 'dismiss' })
    const again = await a.cortexDiagnose(SYMPTOM)
    c.check('cortex diagnose: a dismissed suspect is not named again', !again.tumors.some((t) => t.id === second.id), JSON.stringify(again.tumors.map((t) => t.id)))
    w.cleanup()
  }

  // 2. With a model: its answer is checked. A made-up quote is dropped; a real one kept; the cap holds.
  {
    const w = world(STALE, stale, now)
    let asked = 0
    const a = api(w, {
      asksPerDay: 1,
      ask: async () => {
        asked++
        return JSON.stringify({
          inCortex: 'yes',
          verdict: 'The old export guide tells agents to render at 24 fps; the newer guide says 60.',
          tumors: [{ id: 'c1', kind: 'outdated', likelihood: 0.97, why: 'It says 24 fps.', rewriteHint: 'Say 60 fps.', quote: 'Render every clip at 12 fps to keep files small.' }],
        })
      },
    })
    const d = await a.cortexDiagnose(SYMPTOM)
    const t = d.tumors[0]
    c.same('cortex diagnose: judged by the model, the stale note named likely', [d.looked.judged, t?.path, t?.confidence, d.inCortex], [true, 'Guides/Animation export.md', 'likely', 'yes'])
    c.check('cortex diagnose: a likelihood is never shown as certain', (t?.likelihood ?? 1) <= 0.9, String(t?.likelihood))
    c.check('cortex diagnose: a fabricated quote is dropped', !d.tumors.some((x) => x.evidence.some((e) => e.quote === 'Render every clip at 12 fps to keep files small.')))
    const d2 = await a.cortexDiagnose(SYMPTOM)
    c.same('cortex diagnose: past the daily cap no model is asked (judged false)', [asked, d2.looked.judged], [1, false])
    w.cleanup()
  }

  // 2b. Cancel while the model is reading: the call ends saying so, and nothing is marked.
  {
    const w = world(STALE, stale, now)
    let started = false
    const events: CortexDiagnoseProgress[] = []
    const a = api(w, { ask: () => {
      if (started) return Promise.resolve(null)
      started = true
      return new Promise<string | null>(() => undefined)
    } }, events)
    const run = a.cortexDiagnose(SYMPTOM).then(() => 'finished', (e: Error) => e.message)
    await c.until('cortex diagnose: the model is asked', () => started, 15_000)
    await a.cortexDiagnoseCancel()
    const said = await run
    c.check('cortex diagnose: cancel ends the diagnosis and says nothing was marked', /cancelled; nothing was marked/.test(said), said)
    c.same('cortex diagnose: a cancelled diagnosis keeps nothing', [await a.cortexDiagnosisLast(), (await a.cortexTumors()).length, fs.existsSync(path.join(w.root, '.cortex', 'diagnoses.json'))], [null, 0, false])
    c.check('cortex diagnose: the window is told it stopped', events.at(-1)?.phase === 'error', JSON.stringify(events.at(-1)))
    const again = await a.cortexDiagnose(SYMPTOM).catch((e: Error) => e.message)
    c.check('cortex diagnose: a new diagnosis can start after a cancel', typeof again === 'object', String(again))
    w.cleanup()
  }

  // 3. Notes that are fine: the honest answer is 'no'.
  {
    const fine = [
      { id: 'f1', title: 'Onboarding animation', said: 'The animations are choppy again, this is wrong.', vaultReads: ['Guides/Animation export'] },
      { id: 'f2', title: 'Menu animation', said: 'Still bad animations in the menu.' },
      { id: 'f3', title: 'Loader animation', said: 'Make a loader animation for the checkout.', vaultReads: ['Guides/Animation export'] },
      { id: 'f4', title: 'Brand pass', said: 'Apply the brand colours.', vaultReads: ['Guides/Animation export', 'Knowledge/Brand colours'] },
      { id: 'f5', title: 'Order screen', said: 'Build the order screen.', vaultReads: ['Guides/Animation export', 'Projects/Northwind app'] },
    ]
    const w = world(FINE, fine, now)
    const a = api(w)
    const d = await a.cortexDiagnose(SYMPTOM)
    c.same('cortex diagnose: fine notes, honest no', [d.inCortex, d.tumors.length], ['no', 0])
    c.check('cortex diagnose: the no says where the cause probably is', /probably not in your notes.*the request, the prompt, the model or the tools/.test(d.verdict), d.verdict)
    c.check('cortex diagnose: no tumor on the graph', !(await a.cortexGraph({ orphans: true })).nodes.some((n) => n.tumor))
    w.cleanup()
  }

  // 4. The invented library of the screen review: two Tide launch checklists, no chats and no model. The evidence alone names both.
  {
    const w = world({}, [], now)
    for (const n of REWIRE_NOTES) {
      const abs = path.join(w.root, ...n.path.split('/'))
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.writeFileSync(abs, n.text, 'utf8')
    }
    const a = api(w)
    const d = await a.cortexDiagnose('Two Tide launch checklists say different things')
    const paths = d.tumors.map((t) => t.path)
    c.check('cortex diagnose: two near-duplicate checklists are found with no chats and no model', paths.includes('Playbooks/Tide launch checklist.md') && paths.includes('Inbox/Tide launch checklist copy.md'), JSON.stringify(d.tumors.map((t) => [t.path, t.kind, t.likelihood])))
    c.same('cortex diagnose: that is "maybe in the notes", never certain', [d.inCortex, d.tumors.every((t) => t.confidence === 'possible')], ['maybe', true])
    c.check('cortex diagnose: the figure they disagree on is shown', d.tumors.some((t) => t.evidence.some((e) => /3,000|3,200/.test(`${e.text} ${e.quote || ''}`))), JSON.stringify(d.tumors.map((t) => t.evidence.map((e) => e.text))))
    c.check('cortex diagnose: the verdict names them and does not blame the agents', /Tide launch checklist/.test(d.verdict) && !/probably not in your notes/.test(d.verdict), d.verdict)
    const g = await a.cortexGraph({ orphans: true })
    c.check('cortex diagnose: the graph marks both on the brain', g.nodes.filter((n) => n.tumor).map((n) => n.id).sort().join() === 'Inbox/Tide launch checklist copy.md,Playbooks/Tide launch checklist.md')
    const fine = await a.cortexDiagnose('the Northwind pricing page loads slowly')
    c.check('cortex diagnose: a symptom the notes do not explain is still an honest no', fine.inCortex === 'no' && fine.tumors.length === 0, fine.verdict)
    w.cleanup()
  }
}
