import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, BookOpen, Check, ChevronRight, Files, FileText, History, Network, Plus, RefreshCw, Search, X } from 'lucide-react'
import { api, cn } from '@/lib/util'
import { useStore } from '@/store'
import type { SkillInfo } from '@shared/skills'
import { studyDelta, relatedStudies, skillTitle, type StudySnapshot, type StudyRevision } from '@shared/study-map'
import { running } from '@shared/live-study'
import { Button, IconButton, Spinner } from '../ui'
import { usageLine } from '../memory/Skills'
import { useCortex } from './cortexStore'
import { glyph, StudyNetwork } from './StudyNetwork'
import { learningNetwork, type LearningNet, type Neuron } from './learningNetwork'
import { LiveStudyView } from './LiveStudy'
import './studies.css'

const state = (s: SkillInfo) => s.status === 'off' ? 'Off' : s.status === 'proposed' ? 'Proposal' : s.update ? 'Update pending' : 'In use'
const versionLabel = (r: StudyRevision) => (r.role === 'proposal' ? 'Proposal' : r.role === 'current' ? 'Current' : 'Version ' + r.n) + ' · ' + r.file.meta.learned
const format = (s: SkillInfo) => [s.learned, s.versions, s.update, s.check?.at, s.status, s.lessons, s.description, ...s.sources].join('\n')

/** A study being watched, or the finished ones. A running study comes first until the person goes to the others. */
export default function Studies({ library }: { library?: string }) {
  const liveId = useCortex(s => s.liveId)
  const now = useStore(s => s.studies.find(running)?.id)
  const id = liveId === 'off' ? null : liveId || now
  // It stays when it ends: what was watched does not vanish at its best moment.
  useEffect(() => { if (id && !useCortex.getState().liveId) useCortex.setState({ liveId: id }) }, [id])
  return id ? <LiveStudyView key={id} id={id} back={() => useCortex.getState().study(null)} /> : <Finished library={library} />
}

/** Existing checked skills, earlier versions and failed proposals. No chat scan, network or model. */
function Finished({ library }: { library?: string }) {
  const skills = useStore(s => s.skills)
  const rev = useCortex(s => s.rev)
  const pin = useCortex(s => s.studyName)
  const select = useCortex(s => s.study)
  const setLibrary = useCortex(s => s.setLibrary)
  const [query, filter] = useState('')
  const [index, refresh] = useState(0)
  const [latest, showLatest] = useState('')
  const learned = useMemo(() => skills.filter(s => !s.curated)
    .sort((a, b) => b.learned.localeCompare(a.learned) || a.name.localeCompare(b.name)), [skills])
  const prior = useRef(new Map(learned.map(s => [s.name, format(s)])))
  useEffect(() => {
    const changed = learned.find(s => prior.current.get(s.name) !== format(s))
    if (changed) showLatest(changed.name)
    prior.current = new Map(learned.map(s => [s.name, format(s)]))
  }, [learned])
  useEffect(() => { if (library) setLibrary(library) }, [library, setLibrary])
  const q = query.trim().toLowerCase()
  const matches = !q ? learned : learned.filter(s => [skillTitle(s.name), s.name, s.description, ...s.sources].join(' ').toLowerCase().includes(q))
  const name = pin || learned.find(s => s.name === latest)?.name || learned[0]?.name
  const info = learned.find(s => s.name === name)
  const [data, load] = useState<StudySnapshot | null>()
  const [page, go] = useState<{ name: string; library?: string; number: number }>()
  const requested = page && page.name === name && page.library === library ? page.number : 1
  const [error, say] = useState('')
  useEffect(() => { go(undefined) }, [name, library])
  useEffect(() => {
    if (!name || !info) { load(null); return }
    let alive = true
    say('')
    void api.cortexStudy(name, requested).then(value => {
      if (!alive) return
      if (!value || value.library !== library) { load(null); say('The study or library has changed.') }
      else load(value)
    }, () => { if (alive) { load(null); say('Could not read this study from disk.') } })
    return () => { alive = false }
  }, [info, name, rev, index, library, requested])
  const retry = () => refresh(v => v + 1)
  const selected = info && data?.skill.name === name && data?.library === library ? data : null
  return <div className="study-layout" data-cortex-studies>
    <div className="study-workspace">
      <aside className="study-index bg-surface-2">
        <div className="sticky top-0 z-10 bg-surface-2 px-3 pt-4 pb-2">
          <div className="mb-3 flex items-center justify-between px-1 text-[13px] font-semibold">
            Studies <span className="font-normal text-ink-3">{learned.length}</span>
          </div>
          <label className="flex h-8 items-center gap-1.5 rounded-lg bg-surface px-2.5 text-[12px] text-ink-3 shadow-card focus-within:ring-1">
            <Search size={14} />
            <input aria-label="Find a study or source" value={query} onChange={e => filter(e.target.value)}
              className="w-0 flex-1 bg-transparent text-ink outline-none" placeholder="Find a study or source" />
            {query && <button aria-label="Clear" onClick={() => filter('')}><X size={13}/></button>}
          </label>
        </div>
        <div className="space-y-1 px-2 py-1">
          {matches.map(s => <button key={s.name} data-study-choice={s.name} aria-pressed={s.name === name}
            className={cn('block w-full rounded-[10px] px-3 py-2.5 text-left', s.name === name ? 'bg-surface shadow-card' : 'hover:bg-hover')}
            onClick={() => select(s.name)}>
            <span className="line-clamp-2 text-[13px] leading-snug font-medium [overflow-wrap:anywhere]">{skillTitle(s.name)}</span>
            <span className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-3">
              <i className={cn('size-1.5 shrink-0 rounded-full', s.status === 'active' ? 'bg-ok' : s.status === 'off' ? 'bg-ink-4' : 'bg-warn')}/>
              {state(s)} · {s.sources.length} {s.sources.length === 1 ? 'source' : 'sources'}
            </span>
          </button>)}
          {!matches.length && q && <p className="px-2 text-[13px] text-ink-3">No matching studies.</p>}
        </div>
      </aside>
      <main className="study-page" key={(name || '') + library}>
        <div className="study-content">
          {learned.length > 0 && <div className="study-mobile mb-3 items-center gap-2 text-[13px]">
            <label htmlFor="study-choice" className="text-ink-3">Study</label>
            <select id="study-choice" value={info?.name || ''} onChange={e => select(e.target.value || null)}
              className="h-8 min-w-0 flex-1 rounded-lg bg-surface px-2 shadow-card">
              {!info && <option value="">Choose a study</option>}
              {learned.map(s => <option key={s.name} value={s.name}>{skillTitle(s.name)} · {state(s)}</option>)}
            </select>
          </div>}
          {latest && name !== latest && learned.some(s => s.name === latest) &&
            <button className="mb-3 flex items-center gap-1 text-[13px] text-link" onClick={() => select(latest)}>
              Recently changed · {skillTitle(latest)} <ArrowRight size={14} />
            </button>}
          {!info ? <div className="mx-auto max-w-md pt-20 text-center">
            <Network className="mx-auto mb-4 text-ink-3" size={32}/>
            <h2 className="text-[18px] font-semibold">{!learned.length ? 'See how your team learns' : 'This study is unavailable'}</h2>
            <p className="mt-2 text-sm text-ink-2">Try <code className="selectable">/learn how to test page layouts</code> in a chat. When the team saves a skill, you can follow its sources and see what changed each time.</p>
            {!!learned.length && <Button className="mt-4" onClick={() => select(null)}>View latest study</Button>}
          </div> : selected ? <StudyDetail snapshot={selected} refresh={retry}
            changePage={number => go({ name: selected.skill.name, library, number })}/>
          : error ? <p role="alert" className="text-sm">{error} <Button onClick={retry}>Refresh</Button></p> : <Spinner />}
        </div>
      </main>
    </div>
  </div>
}

function StudyDetail({ snapshot, refresh, changePage }: { snapshot: StudySnapshot; refresh(): void; changePage(n: number): void }) {
  const { skill, revisions, preview, page } = snapshot
  const [chosen, pick] = useState<number>()
  const shown = revisions.find(r => r.n === chosen) || revisions.find(r => r.role === 'current') || revisions[revisions.length - 1]
  const before = revisions[revisions.indexOf(shown) - 1]
  const [previewing, previewNote] = useState(false)
  const [saving, save] = useState(false)
  const watched = useStore(s => s.studies.filter(x => !running(x) && x.skills.some(k => k.ok && k.name === skill.name)).sort((a, b) => b.startedAt - a.startedAt)[0]?.id)
  const [issue, setIssue] = useState('')
  useEffect(() => { previewNote(false); setIssue('') }, [shown.n, shown.role, preview?.fingerprint])
  const mode = shown.role === 'proposal' ? 'Proposal' : shown.role === 'past' ? 'Earlier version' : state(skill)
  const publishCopy = async () => {
    if (saving || !preview || shown.role !== 'current') return
    save(true)
    try {
      const r = await api.cortexSaveStudy(skill.name, preview.fingerprint)
      if (!r.ok) { setIssue(r.error); return }
      const c = useCortex.getState()
      c.bump()
      if (c.tab === 'studies' && c.library === snapshot.library && (!c.studyName || c.studyName === skill.name)) c.open(r.path)
    } catch { setIssue('Could not add the note. Refresh the map to check your library.') }
    finally { save(false) }
  }
  return <>
    <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
      <span data-study-state className={cn('mr-0.5 rounded-md px-2 py-0.5 font-medium',
        shown.role === 'proposal' ? 'bg-warn-soft text-ink-2' : shown.role === 'current' && skill.status === 'active' ? 'bg-ok-soft text-ink-2' : 'bg-hover')}>{mode}</span>
      {revisions.length > 1
        ? <label className="flex min-w-0 items-center gap-1"><History size={13}/>
          <select className="h-7 min-w-0 rounded-md bg-transparent text-ink-2 hover:bg-hover" aria-label="Saved versions" value={shown.n} onChange={e => pick(Number(e.target.value))}>
            {[...revisions].reverse().map(r => <option key={r.n} value={r.n} className="bg-surface">{versionLabel(r)}</option>)}
          </select></label>
        : <span>{shown.file.meta.learned}</span>}
      <div className="flex-1" />
      {preview && shown.role === 'current' && <Button size="sm" data-study-preview aria-expanded={previewing} onClick={() => previewNote(!previewing)}>
        {previewing ? <X size={14}/> : <FileText size={14}/>}{previewing ? 'Close preview' : 'Preview as note'}
      </Button>}
      {watched && <Button size="sm" data-study-again onClick={() => useCortex.getState().watch(watched)}><History size={14}/>Watch how it was learned</Button>}
      <IconButton label="Refresh connections" onClick={refresh}><RefreshCw size={14}/></IconButton>
    </div>
    <h2 className="text-[22px] leading-tight font-semibold tracking-tight [overflow-wrap:anywhere]">{skillTitle(skill.name)}</h2>
    <p className="mt-1.5 mb-4 max-w-[84ch] text-[13.5px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{shown.file.meta.description}</p>
    {preview && previewing && shown.role === 'current' && <div className="mb-4 space-y-3 rounded-xl bg-surface p-4 text-[13px] shadow-card" data-study-copy>
      <h3 className="font-semibold [overflow-wrap:anywhere]">{preview.path}</h3>
      <p className="text-ink-2">Creates a Markdown copy in <span className="selectable [overflow-wrap:anywhere]">{snapshot.library}</span>. The team can find it in that library. Later changes to this skill won’t change the copy.</p>
      <pre className="selectable max-h-60 overflow-auto rounded-lg bg-surface-2 p-3 text-[12px] whitespace-pre-wrap [overflow-wrap:anywhere]">{preview.content}</pre>
      {issue && <p role="alert" className="text-bad">{issue}</p>}
      <Button variant="primary" size="sm" data-study-add onClick={() => void publishCopy()} disabled={saving}><Plus size={14}/>Create note</Button>
    </div>}
    {shown.role === 'proposal' && <div className="mb-3 rounded-xl bg-warn-soft p-3 text-[13px] text-ink-2">
      <strong>{skill.update ? 'The previous version stays in use.' : 'The team cannot use this proposal yet.'}</strong> {skill.check?.said}
      {skill.check?.fix?.map((item, i) => <p key={i}>{item}</p>)}
    </div>}
    {snapshot.missing > 0 && <p className="mb-3 text-xs text-ink-3">Some earlier versions are no longer on disk.</p>}
    {page && <nav className="mb-3 flex flex-wrap items-center gap-2 text-[13px]" aria-label="Library connections">
      <span className="mr-auto text-ink-2" role="status">{page.total} matches across all versions · Page {page.number} of {page.pages}</span>
      <Button size="sm" disabled={page.number <= 1} onClick={() => changePage(page.number - 1)}>Previous</Button>
      <Button size="sm" disabled={page.number >= page.pages} onClick={() => changePage(page.number + 1)}>Next</Button>
    </nav>}
    <Revision key={shown.n + shown.role + (page?.number || 1)} snapshot={snapshot} shown={shown} before={before} />
  </>
}

function Revision({ snapshot, shown, before }: { snapshot: StudySnapshot; shown: StudyRevision; before?: StudyRevision }) {
  const [selected, select] = useState<Neuron>()
  const diff = useMemo(() => studyDelta(shown.file, before?.file), [shown, before])
  const matches = useMemo(() => relatedStudies(shown, snapshot.neighbors), [shown, snapshot])
  const net = useMemo(() => learningNetwork(shown, diff.lines, matches, diff.added, diff.sourcesAdded), [shown, diff, matches])
  const node = selected && (selected.neighbor
    ? net.connected.find(n => n.kind === selected.kind && n.neighbor?.ref === selected.neighbor?.ref)
    : net.all.find(n => n.id === selected.id && n.detail === selected.detail)) || net.root
  const focus = (n: Neuron) => select(n)
  useEffect(() => { if (selected && node === net.root) select(undefined) }, [node, net, selected])
  const invalid = diff.lines.filter(l => l.invalid.length)
  return <>
    <div className="study-grid">
      <StudyNetwork net={net} selected={node} select={focus}/>
      <Evidence snapshot={snapshot} shown={shown} net={net} node={node} focus={focus} />
    </div>
    {before && <details data-study-diff className="mt-4 rounded-xl bg-surface px-4 py-3 text-[13px] shadow-card">
      <summary className="cursor-pointer font-medium">Changes since version {before.n} · {diff.added.length} new or edited lines · {diff.sourcesAdded.length} new sources</summary>
      {shown.n !== before.n + 1 && <p className="my-2 text-ink-2">An intermediate version is missing.</p>}
      <div className="selectable mt-3 space-y-1.5 leading-relaxed [overflow-wrap:anywhere]">
        {[...diff.added.map(l => l.text), ...diff.sourcesAdded].map((s, i) => <p key={'a' + i} className="rounded-lg bg-ok-soft px-3 py-1.5">+ {s}</p>)}
        {[...diff.removed.map(l => l.text), ...diff.sourcesRemoved].map((s, i) => <p key={'r' + i} className="rounded-lg bg-bad-soft px-3 py-1.5">− {s}</p>)}
        <p className="text-xs text-ink-3">Compares prose and listed sources. The order of the saved files determines the versions.</p>
      </div>
    </details>}
    {!!invalid.length && <p role="status" className="mt-3 rounded-md bg-warn-soft p-3 text-[13px]">No listed source for the citation on {invalid.length === 1 ? 'line' : 'lines'} {invalid.map(l => l.line).join(', ')}.</p>}
    <div className="mt-4 divide-y divide-line rounded-xl bg-surface px-4 text-[13px] shadow-card">
      {([['All sources', net.sources], ['Method', net.lines], ['Related studies and notes', net.connected]] as const).map(([title, list]) =>
        <details key={title} className="py-3"><summary className="cursor-pointer font-medium">{title} · {list.length}</summary>
          {list.map(n => <button key={n.id} className="mt-1 flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-ink-2 hover:bg-hover" onClick={e => {
            focus(n)
            e.currentTarget.closest('.study-content')?.querySelector('.study-grid')?.scrollIntoView({block:'nearest'})
          }}>
            <ChevronRight size={14} className="mt-0.5 shrink-0"/><span className="min-w-0 [overflow-wrap:anywhere]">
              <span className="mr-2 text-xs text-ink-3">{n.eyebrow}</span>{n.detail}
            </span>
          </button>)}
          {list.length === 0 && <p className="mt-2 text-ink-3">{title.startsWith('Related') ? snapshot.page ? 'No matches for this version on this page.' : 'No shared source links or study notes found.' : 'None recorded.'}</p>}
        </details>)}
      <details className="py-3"><summary className="cursor-pointer font-medium">Read saved method</summary>
        <pre className="selectable mt-2 font-sans leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{shown.file.body}</pre>
      </details>
    </div>
  </>
}

function Evidence({ snapshot, shown, net, node, focus }: { snapshot: StudySnapshot; shown: StudyRevision; net: LearningNet; node: Neuron; focus(n: Neuron): void }) {
  const Icon = glyph[node.kind]
  const connections = node === net.root ? net.connected : node.kind === 'source'
    ? [...net.lines, ...net.connected].filter(n => n.refs.includes(node.index + 1))
    : net.sources.filter(n => node.refs.includes(n.index + 1))
  const n = node.neighbor
  const open = () => {
    const c = useCortex.getState()
    if (n?.kind === 'skill') c.study(n.ref)
    else if (n && c.library === snapshot.library) c.open(n.ref, { line: n.line })
  }
  return <aside key={node.id} data-evidence={node.id} className={'study-inspector study-' + node.kind + ' rounded-2xl bg-surface p-4 text-[13px] shadow-card'}>
    <div className="flex items-center gap-2 font-semibold">
      <span className="study-neuron-icon grid size-7 shrink-0 place-items-center rounded-lg"><Icon size={15}/></span>
      <span className="line-clamp-2 flex-1 [overflow-wrap:anywhere]">{node === net.root ? 'Study record' : node.eyebrow}</span>
      {node !== net.root && <IconButton label="Show study record" onClick={() => focus(net.root)}><X size={14}/></IconButton>}
    </div>
    {node === net.root ? <>
      <div className="mt-3 space-y-3 leading-relaxed text-ink-2">
        {shown.file.meta.checked && <p className="flex gap-2"><Check className="mt-0.5 shrink-0 text-ok" size={15}/>{shown.file.meta.checked}</p>}
        <p className="flex gap-2"><BookOpen className="mt-0.5 shrink-0" size={15}/><span>{snapshot.revisions.length > 1 && <span className="block text-xs text-ink-3">Across versions</span>}{usageLine(snapshot.skill)}</span></p>
        <p className="flex gap-2"><Files className="mt-0.5 shrink-0" size={15}/>{net.lines.filter(l => l.refs.length).length} of {net.lines.length} lines cite a listed source.</p>
        <p className="text-[12px] text-ink-3">Select a node to inspect its evidence. A citation alone cannot confirm a claim.</p>
      </div>
    </> : <>
      <p className="selectable mt-3 leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{node.detail}</p>
      {node.neighbor?.kind === 'note' && <div className="mt-2 flex flex-wrap items-center gap-1">
        <Button size="sm" onClick={open}>Open note <ArrowRight size={13}/></Button>
        <Button size="sm" variant="ghost" onClick={() => useCortex.getState().showInGraph(node.neighbor!.ref)}><Network size={14}/>Graph</Button>
      </div>}
      {node.kind === 'skill' && <Button size="sm" className="mt-2" onClick={open}>Open study <ArrowRight size={13}/></Button>}
    </>}
    <div className="mt-4 border-t border-line pt-3">
      <h3 className="mb-1.5 text-[12px] font-semibold">{node === net.root ? 'Connected here' : node.kind === 'source' ? 'Mentions in this map' : n ? 'Shared sources' : 'Cited sources'} · {connections.length}</h3>
        {!connections.length && <p className="text-[12px] leading-relaxed text-ink-3">{snapshot.page ? 'No matching connections on this page.' : node === net.root ? 'No other study or note shares these links.' : 'No direct link recorded.'}</p>}
      {connections.map(other => {
        const Mark = glyph[other.kind]
        return <button key={other.id} className="flex w-full items-start gap-2 rounded-lg px-1.5 py-2 text-left text-[12.5px] hover:bg-hover" onClick={() => focus(other)}>
          <Mark size={14} className="mt-0.5 shrink-0 text-ink-3" /><span className="line-clamp-2 flex-1 [overflow-wrap:anywhere]">{other.label}</span><ChevronRight size={14} className="mt-0.5 shrink-0 text-ink-3" />
        </button>
      })}
    </div>
  </aside>
}
