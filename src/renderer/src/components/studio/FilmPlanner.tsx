import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, Clapperboard, Film, FolderOpen, Pencil, Plug, X } from 'lucide-react'
import { directions, emptyIdea, filmBrief, formats, ideaKey, parseIdea, referenceRhythm, storyboard, type FilmIdea } from '@shared/director'
import { VIDEO_EXT } from '@shared/tools'
import { focusOf, useStore } from '@/store'
import { api, baseName, cn } from '@/lib/util'
import { composerBus } from '../chat/Composer'
import { Button, IconButton, Modal } from '../ui'
import { healthOf } from '../connectorsView'
import { CameraPlan } from './CameraPlan'
import { cameraNotes } from '@shared/cinema'

const field = 'mt-1 block w-full rounded-lg border border-line bg-raised px-2.5 py-2 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-ink-2'

function readIdea(id: string) {
  try { return parseIdea(JSON.parse(localStorage.getItem(ideaKey(id)) || 'null')) || emptyIdea }
  catch { return emptyIdea }
}

function Study({ focus }: { focus: boolean }) {
  return <svg viewBox="0 0 108 60" className="w-full rounded-md" aria-hidden>
    <rect width="108" height="60" fill={focus ? '#13111b' : '#f3f1eb'} />
    {focus ? <g transform="translate(54 30) rotate(-22)">
      {[22, 18, 14, 10].map((r, i) => <ellipse key={r} rx={r - 3} ry={r} fill="none" stroke={i % 2 ? '#ffc58a' : '#ff6536'} strokeWidth={i % 2 ? 1 : 2.6} />)}
      <circle r="5" fill="#ffc18b" />
    </g> : ['#182355', '#5135db', '#3760ea', '#559bff', '#75e1c2'].map((color, i) =>
      <rect key={color} x="-12" y="-15" width="24" height="30" rx="2" fill={color} transform={'translate(' + (40 + 7*i) + ' ' + (36 - 3*i) + ') rotate(' + (i*6 + 3) + ')'} />)}
  </svg>
}

export function FilmPlanner() {
  const m = useStore(s => s.modal)
  const cwd = useStore(s => s.draftCwd)
  if (m?.kind !== 'director') return null
  const id = m.chatId ?? 'new-chat-draft:' + JSON.stringify(cwd)
  return <Planner key={id} id={id} chatId={m.chatId} clip={m.path} />
}

function Planner({ id, chatId, clip }: { id: string; chatId: string | null; clip?: string }) {
  const [idea, set] = useState(() => readIdea(id))
  const [seconds, duration] = useState(String(idea.seconds))
  const [busy, saving] = useState(false)
  const [editing, edit] = useState<number>()
  const [camera, showCamera] = useState(false)
  const [include, setInclude] = useState(false)
  const [scanning, scan] = useState(false)
  const [error, warn] = useState('')
  const [storage, unavailable] = useState(false)
  const [saved, folder] = useState<{ path: string; plan: string }>()
  const [tools, services] = useState<string[]>()
  const job = useRef('')
  const setModal = useStore(s => s.setModal)
  const agent = useStore(s => s.members[focusOf(s) || ''])
  const account = agent?.spawned?.base || agent?.id
  const close = () => setModal(null)
  const beats = storyboard(idea)
  function writeShot(index: number, text: string) {
    const shots = [...(idea.shots || Array(5).fill(''))]
    shots[index] = text
    update({ shots })
  }
  const current = saved?.plan === JSON.stringify(idea) ? saved.path : ''
  const valid = !!(idea.title.trim() && idea.brief.trim() && Number(seconds) === idea.seconds)
  const update = (change: Partial<FilmIdea>) => { set(prev => ({ ...prev, ...change })); warn('') }

  useEffect(() => {
    try { localStorage.setItem(ideaKey(id), JSON.stringify(idea)); unavailable(false) }
    catch { unavailable(true) }
  }, [id, idea])
  useEffect(() => {
    let live = true
    services(undefined)
    void api.connectors().then(cs => {
      if (live) services(cs.filter(c => account && (c.accounts === 'all' || c.accounts.includes(account)) &&
        healthOf(c).state === 'working' && c.test?.tools.some(name => /video|render|film|audio|sound|music|voice/i.test(name))).map(c => c.name))
    }).catch(() => { if (live) services([]) })
    return () => { live = false }
  }, [account])
  function stop() {
    const request = job.current
    job.current = ''
    if (request) void api.cancelFilmScan(request).catch(() => {})
  }
  useEffect(() => () => stop(), [])
  async function reference(path?: string) {
    const token = job.current = crypto.randomUUID()
    warn('')
    scan(true)
    try {
      if (!path) {
        const files = await api.pickFiles()
        if (job.current !== token || !files.length) return
        if (files.length !== 1) return warn('Choose a single reference clip.')
        path = files[0].path
      }
      if (!VIDEO_EXT.test(path)) return warn('Choose a video file.')
      const result = await api.scanFilm(path, token)
      if (job.current !== token) return
      if (!result.ok) return warn(result.error)
      if (result.scan.partial || !(result.scan.duration > 0)) return warn('Timing unavailable. ' +
        (result.scan.warnings[0] || 'Choose a clip with a known duration.'))
      update({ reference: referenceRhythm(result.scan) })
    } catch { if (job.current === token) warn('Could not read the reference. You can still plan without it.') }
    finally { if (job.current === token) { job.current = ''; scan(false) } }
  }
  async function save() {
    saving(true)
    warn('')
    try {
      const path = await api.saveFilmProject(idea)
      if (path) folder({ path, plan: JSON.stringify(idea) })
    } catch { warn('Could not finish saving the project. Check the folder and available space.') }
    finally { saving(false) }
  }
  function draft() {
    const text = filmBrief(idea) + (include ? '\n\n' + cameraNotes(idea) : '') + (current ? '\nUse the editable studies and timeline in ' + current + '.' : '')
    const event = new CustomEvent('studio-review', { cancelable: true, detail: { chatId, text } })
    if (!composerBus.dispatchEvent(event)) close()
    else warn('Open the original chat to add this to its draft.')
  }
  const ref = idea.reference
  return <Modal open bare title="Studio · Plan a film" width={920} onClose={close}>
    <div className="flex min-h-0 flex-col text-[13px]" data-director>
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-5 py-3">
        <Clapperboard className="size-4 text-ink-2" /><h2 className="text-sm font-semibold">Plan a film</h2>
        <span className="flex-1 text-xs text-ink-2">{storage ? 'Local saving unavailable' : chatId ? 'Saved in this chat on this device' : 'Saved as a local draft'}</span>
        <IconButton label="Close planner" onClick={close}><X className="size-4" /></IconButton>
      </header>
      <div className="grid min-h-0 overflow-y-auto min-[810px]:grid-cols-[1fr_1.07fr]">
        <section className="flex min-w-0 flex-col gap-3 p-5">
          <label>Film name<input autoFocus className={field} value={idea.title} maxLength={64} placeholder="Name your film" onChange={e => update({ title: e.target.value })} /></label>
          <label>What should the viewer see?<textarea rows={3} className={cn(field, 'resize-none')} placeholder="Describe the audience, the action and what changes." value={idea.brief} maxLength={2400} onChange={e => update({ brief: e.target.value })} /></label>
          <div className="grid grid-cols-4 gap-2 text-xs">
            <label>Seconds<input className={field} type="number" value={seconds} min={6} max={180} onChange={e => {
              const n = Number(e.target.value)
              duration(e.target.value)
              if (Number.isInteger(n) && n >= 6 && n <= 180) update({ seconds: n })
            }} /></label>
            <label>Format<select className={field} value={idea.format} onChange={e => update({ format: e.target.value as FilmIdea['format'] })}>{Object.keys(formats).map(k => <option key={k}>{k}</option>)}</select></label>
            <label>FPS<select className={field} value={idea.fps} onChange={e => update({ fps: Number(e.target.value) as FilmIdea['fps'] })}>{[24, 30, 60].map(k => <option key={k}>{k}</option>)}</select></label>
            <label>Sound<select className={field} value={idea.sound} onChange={e => update({ sound: e.target.value as FilmIdea['sound'] })}><option value="design">Design</option><option value="silent">Silent</option></select></label>
          </div>
          {Number(seconds) !== idea.seconds && <p role="alert" className="text-warn">Choose 6 to 180 whole seconds.</p>}
          <fieldset><legend className="mb-1.5">Opening direction</legend>
            <div className="grid grid-cols-2 gap-3">{(['focus', 'layers'] as const).map(key =>
              <button key={key} type="button" aria-pressed={idea.direction === key} onClick={() => update({ direction: key })}
                className={cn('rounded-xl border p-1.5 text-left hover:bg-active', idea.direction === key ? 'border-ink' : 'border-line')}>
                <Study focus={key === 'focus'} />
                <span className="flex items-center justify-between px-1 pt-1.5 pb-0.5 text-xs font-medium">{directions[key].name}{idea.direction === key && <Check className="size-3.5" />}</span>
              </button>)}</div>
          </fieldset>
          <div className="border-t border-line pt-3 text-xs text-ink-2">
            {scanning ? <button onClick={() => { stop(); scan(false) }}>Reading timing… <u>Cancel</u></button> : ref ?
              <div className="flex gap-2"><span className="flex-1">{ref.cuts} cuts in {ref.duration.toFixed(1)}s · {ref.cuts ? 'Timing applied' : 'Using default timing'}</span><button onClick={() => update({ reference: undefined })}>Remove</button></div> :
              <><button className="mb-1 flex max-w-full items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-1 font-medium text-ink hover:bg-active" onClick={() => void reference(clip)}>
                <Film className="size-3.5 shrink-0" /><span className="truncate">{clip ? 'Use timing from ' + baseName(clip) : 'Use reference timing…'}</span>
              </button>
                <p className="mt-1">Only timing goes into the plan. The video stays local.</p></>}
          </div>
        </section>
        <section className="flex min-w-0 flex-col gap-3 border-line bg-surface-2 p-5 min-[810px]:border-l">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="Planning view" className="flex rounded-lg bg-active p-0.5">
              {['Shot plan', 'Camera'].map((label, i) => <button key={label} type="button" aria-pressed={camera === !!i}
                className="rounded-md px-3 py-1 text-xs font-medium text-ink-2 aria-pressed:bg-raised aria-pressed:text-ink aria-pressed:shadow-sm"
                onClick={() => { edit(undefined); showCamera(!!i) }}>{label}</button>)}
            </div>
            <span className="text-xs tabular-nums text-ink-2">{formats[idea.format].join(' × ')} · {idea.seconds * idea.fps} frames</span>
          </div>
          {camera ? <CameraPlan idea={idea} include={include} onInclude={setInclude} /> : <>
          <div className="flex h-1.5 shrink-0 gap-0.5 overflow-hidden rounded-full" aria-hidden>{beats.map((b, i) => <span key={b.name} style={{ flex: b.to - b.from, background: directions[idea.direction].accent, opacity: 1 - i * .15 }} />)}</div>
          <ol className="flex flex-1 flex-col justify-between gap-2">{beats.map((b, i) => <li key={b.name} className="grid grid-cols-[54px_1fr] gap-2">
            <span className="pt-0.5 font-mono text-xs text-ink-2">{(b.from / idea.fps).toFixed(2)}s</span>
            {editing === i ? <div className="min-w-0">
              <span className="font-medium">{b.name}</span>
              <textarea autoFocus aria-label={'Shot ' + b.name} className={field} rows={3} maxLength={300}
                defaultValue={b.visual} onChange={e => writeShot(i, e.target.value)} />
              <div className="mt-1 flex justify-end gap-3 text-xs">
                <button onClick={() => { writeShot(i, ''); edit(undefined) }}>Use suggestion</button>
                <button className="font-semibold" onClick={() => edit(undefined)}>Done</button>
              </div>
            </div> : <button className="group min-w-0 text-left [overflow-wrap:anywhere]" aria-label={'Edit ' + b.name} onClick={() => edit(i)}>
              <span className="flex items-center gap-2 font-medium">{b.name}<Pencil className="size-3 text-ink-2 opacity-50 group-hover:opacity-100" /></span>
              <span className="block whitespace-pre-wrap leading-snug text-ink-2">{b.visual}</span>
            </button>}
          </li>)}</ol></>}
        </section>
      </div>
      {error && <p role="alert" className="px-5 py-2 text-warn">{error}</p>}
      <footer className="flex shrink-0 flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        <div className="min-w-0 flex-1 text-xs text-ink-2">{current ?
          <button title={current} className="flex max-w-full items-center gap-1" onClick={() => void api.openPath(current)}><FolderOpen className="size-4" /><span className="truncate">Open {baseName(current)}</span></button> :
          <button className="flex max-w-full items-center gap-1.5 hover:underline" title={tools?.join(', ')} onClick={() => setModal({ kind: 'connectors' })}><Plug className="size-4 shrink-0" /><span className="truncate">{tools?.length ? tools.length + ' media connections for ' + agent?.name : 'Media connectors'}</span></button>}
        </div>
        <Button variant="ghost" disabled={!valid || busy || scanning} onClick={save} title="Save the brief, timeline and two editable Kinema openings in a new folder">{busy ? 'Saving…' : 'Save project…'}</Button>
        <Button variant="primary" disabled={!valid || busy || scanning} onClick={draft}>Draft for team <ArrowUpRight className="size-4" /></Button>
      </footer>
    </div>
  </Modal>
}
