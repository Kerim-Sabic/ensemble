import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, FileText, FolderOpen, RotateCw, Users } from 'lucide-react'
import type { ButtonAsk, ButtonCard, ButtonRun } from '@shared/button'
import { ago } from '@shared/next-steps'
import { api, baseName, cn, errorText } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Menu, MenuItem, Modal, Spinner, inputClass } from '../ui'
import { startWatches, useWatches } from '../watches/state'
import { openButton, startButtons, useButtons } from './state'
import { DAYS, runLine, shown } from './words'
import './buttons.css'

// A kept button, opened: what is new this time, what it will do, and in the same place what came of it. Before the first
// run its steps stand open; later they are one press away.

const PICTURE = /\.(?:png|jpe?g|webp|gif|svg)$/i

function Field({ ask, value, onChange }: { ask: ButtonAsk; value: string; onChange(v: string): void }) {
  const id = `ask-${ask.id}`
  const pick = async (): Promise<void> => {
    const p = ask.kind === 'folder' ? await api.pickFolder() : (await api.pickFiles())[0]?.path
    if (p) onChange(p)
  }
  return (
    <div className="kept-field">
      <label htmlFor={id}>{ask.label}</label>
      {ask.kind === 'file' || ask.kind === 'folder' ? (
        <button id={id} type="button" className={cn(inputClass, 'kept-pick')} title={value} onClick={() => void pick()}>
          <span className="truncate">{value ? shown(ask.kind, value) : `Choose a ${ask.kind}`}</span>
          <FolderOpen aria-hidden className="size-3.5 shrink-0 text-ink-3" />
        </button>
      ) : ask.kind === 'choice' ? (
        <select id={id} className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
          {ask.choices?.map((c) => <option key={c}>{c}</option>)}
        </select>
      ) : <input id={id} className={inputClass} type={ask.kind === 'date' ? 'date' : 'text'} value={value} onChange={(e) => onChange(e.target.value)} />}
    </div>
  )
}

function Steps({ b }: { b: ButtonCard }) {
  const at = b.running?.step ?? -1
  return (
    <ol className="kept-steps">
      {b.steps.map((s, i) => (
        <li key={i} data-now={i === at || undefined} data-done={i < at || undefined}>
          <span className="kept-tick" aria-hidden>{i < at ? <Check strokeWidth={2.4} /> : i === at ? <Spinner className="size-3" /> : i + 1}</span>
          <span>{s.says}{s.who === 'model' && <span className="text-ink-3"> · asks a model, briefly</span>}</span>
        </li>
      ))}
    </ol>
  )
}

function Came({ b, run, onHand }: { b: ButtonCard; run: ButtonRun; onHand(): void }) {
  if (run.state === 'stopped') return <p className="kept-said">Stopped. Nothing was changed.</p>
  if (run.state === 'handed')
    return (
      <div className="kept-odd" role="status">
        <p><b>This does not fit the saved steps.</b> {run.why}</p>
        <p className="text-ink-3">Nothing was made, so nothing is wrong. Choose something else above, or let the team do it this time.</p>
        <Button size="sm" onClick={onHand}><Users className="size-3.5" /> Let the team do it</Button>
      </div>
    )
  const files = run.results || []
  return (
    <div className="kept-came" role="status">
      {files.filter((f) => PICTURE.test(f)).length > 1 && <div className="kept-pics">{files.filter((f) => PICTURE.test(f)).slice(0, 4).map((f) => <img key={f} src={api.fileUrl(f)} alt="" draggable={false} />)}</div>}
      {files.slice(0, 5).map((f) => (
        <button key={f} type="button" className="kept-file" title={f} onClick={() => void api.openPath(f)}>
          <FileText aria-hidden className="size-4 shrink-0 text-ink-3" strokeWidth={1.7} />
          <span className="min-w-0 truncate">{baseName(f)}</span>
          <span className="kept-open">Open <ArrowUpRight aria-hidden className="size-3.5" /></span>
        </button>
      ))}
      {files.length > 5 && <button type="button" className="kept-more" onClick={() => void api.showInFolder(files[5])}>and {files.length - 5} more in the folder</button>}
      {run.notes?.map((n) => <p key={n} className="kept-note">{n}</p>)}
      <p className="kept-said">{runLine(b, run)}.</p>
    </div>
  )
}

/** "By itself": the watches that exist press it, with whatever is new since the last time. */
function ByItself({ b }: { b: ButtonCard }) {
  startWatches()
  const watch = useWatches((s) => s.watches?.find((w) => w.button === b.id))
  const toast = useStore((s) => s.toast)
  const on = watch?.status === 'active' && watch.trigger.kind === 'schedule' ? watch.trigger : undefined
  const set = (day: number | null): void => {
    const trigger = { kind: 'schedule' as const, at: on?.at || '08:00', ...(day === null || day < 0 ? {} : { days: [day] }) }
    const done = day === null
      ? watch ? api.removeWatch(watch.id) : Promise.resolve()
      : api.saveWatch({ ...(watch ? { id: watch.id } : {}), name: b.name, prompt: b.does, trigger, cwd: b.cwd, onFind: 'tell', status: 'active', button: b.id })
    void Promise.resolve(done).catch((e) => toast(errorText(e), 'error'))
  }
  const says = !on ? 'Only when you press it' : `${on.days?.length ? `Every ${DAYS[on.days[0]]}` : 'Every day'} at ${on.at}`
  return (
    <Menu trigger={<button type="button" className="kept-by">{says}<ChevronRight aria-hidden className="size-3 rotate-90" /></button>}>
      <MenuItem onSelect={() => set(null)}>Only when you press it</MenuItem>
      <MenuItem onSelect={() => set(-1)}>Every day at {on?.at || '08:00'}</MenuItem>
      {[1, 2, 3, 4, 5, 6, 0].map((d) => <MenuItem key={d} onSelect={() => set(d)}>Every {DAYS[d]} at {on?.at || '08:00'}</MenuItem>)}
    </Menu>
  )
}

function Inside({ b }: { b: ButtonCard }) {
  const [inputs, setInputs] = useState<Record<string, string>>(() => ({ ...b.last }))
  const [run, setRun] = useState<ButtonRun | null>(null)
  const [odd, setOdd] = useState<string | null>(null)
  const [look, setLook] = useState(!b.known)
  const [scripts, setScripts] = useState<{ name: string; text: string }[] | null>(null)
  const toast = useStore((s) => s.toast)
  const same = useMemo(() => b.asks.every((a) => inputs[a.id] === b.last[a.id]), [b.asks, b.last, inputs])
  const wanted = useRef('')
  // Said while the box is still open, before anything runs.
  useEffect(() => {
    const key = (wanted.current = JSON.stringify(inputs))
    const t = setTimeout(() => void api.checkButton(b.id, inputs).then((why) => wanted.current === key && setOdd(why), () => undefined), 150)
    return () => clearTimeout(t)
  }, [b.id, inputs])
  const go = async (): Promise<void> => {
    setRun(null)
    try {
      const r = await api.runButton(b.id, inputs)
      if (r.ok) setRun(r.run)
      else toast(r.why, 'warn')
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const hand = async (r = run): Promise<void> => {
    const id = r && (await api.handButton(b.id, r.id))
    if (!id) return toast('The team cannot take it right now.', 'warn')
    openButton(null)
    void useStore.getState().openChat(id)
  }
  /** It is seen beforehand that this will not fit: the run only writes that down, and the team starts from it. */
  const team = async (): Promise<void> => {
    try {
      const r = await api.runButton(b.id, inputs)
      if (!r.ok) toast(r.why, 'warn')
      else if (r.run.state === 'handed') await hand(r.run)
      else setRun(r.run)
    } catch (e) {
      toast(errorText(e), 'error')
    }
  }
  const set = (id: string, v: string): void => {
    setInputs((x) => ({ ...x, [id]: v }))
    setRun(null)
  }
  const busy = !!b.running
  const older = b.runs.filter((r) => r.id !== run?.id)
  return (
    <div className="kept-in">
      {b.asks.map((a) => <Field key={a.id} ask={a} value={inputs[a.id] || ''} onChange={(v) => set(a.id, v)} />)}
      {odd && !run && !busy && <p className="kept-warn" role="alert">{odd} The saved steps would not fit it.</p>}
      {busy || look ? (
        <div className="kept-plan">
          <div className="kept-head">{busy ? 'At work' : 'What it does'}</div>
          <Steps b={b} />
          {!busy && <p className="kept-safe">It puts the result in <b>{baseName(b.cwd)}</b> beside what is there. Nothing is written over, and {b.reaches?.length ? `its scripts reach only ${b.reaches.join(', ')}, which you allowed.` : 'its scripts reach no network.'}</p>}
          {!busy && (scripts
            ? <div className="kept-code">{scripts.map((s) => <details key={s.name}><summary>{s.name}</summary><pre>{s.text}</pre></details>)}</div>
            : <button type="button" className="kept-more" onClick={() => void api.buttonSteps(b.id).then(setScripts)}>Show the saved steps as they are</button>)}
        </div>
      ) : run ? <Came b={b} run={run} onHand={() => void hand()} /> : <button type="button" className="kept-more" onClick={() => setLook(true)}>What it does</button>}
      <div className="kept-foot">
        {b.known && !busy && <ByItself b={b} />}
        <span className="flex-1" />
        {busy ? <Button variant="ghost" onClick={() => void api.stopButton(b.id)}>Stop</Button>
          : odd && !run && b.asks.every((a) => inputs[a.id]) ? <Button variant="primary" onClick={() => void team()}><Users className="size-3.5" /> Let the team do it</Button>
          : <Button variant="primary" disabled={!!odd} onClick={() => { setLook(false); void go() }}>{run?.state === 'done' ? <><RotateCw className="size-3.5" /> Run again</> : 'Run'}</Button>}
      </div>
      {!busy && !run && same && b.runs.length > 0 && <p className="kept-said">This is what it had last time. Choose what is new.</p>}
      {older.length > 0 && !busy && (
        <details className="kept-before">
          <summary>Used {b.runs.length} {b.runs.length === 1 ? 'time' : 'times'}</summary>
          <ul>
            {older.slice(0, 8).map((r) => (
              <li key={r.id}>
                <span className="min-w-0 flex-1 truncate">{b.asks.map((a) => shown(a.kind, r.inputs[a.id] || '')).join(' · ')}</span>
                {r.results?.[0] ? <button type="button" className="kept-more" onClick={() => void api.openPath(r.results![0])}>Open</button> : <span title={r.why}>{r.state === 'handed' ? 'Did not fit' : 'Stopped'}</span>}
                <span className="kept-when">{ago(r.at, Date.now())}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="kept-more kept-gone" onClick={() => { openButton(null); void api.removeButton(b.id).then(() => toast(`“${b.name}” is gone. What it made stays.`)) }}>Remove this button</button>
        </details>
      )}
    </div>
  )
}

export function ButtonWindow() {
  startButtons()
  const b = useButtons((s) => s.buttons.find((x) => x.id === s.open))
  return (
    <Modal open={!!b} onClose={() => openButton(null)} title={b?.name || ''} description={b?.does} width={480}>
      {b && <Inside key={b.id} b={b} />}
    </Modal>
  )
}
