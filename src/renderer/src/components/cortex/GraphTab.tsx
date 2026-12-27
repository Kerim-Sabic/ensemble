import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CortexGraphData, CortexGraphEdge, CortexResortReport, CortexTumor } from '@shared/cortex-types'
import { Spinner } from '../ui'
import { cn } from '@/lib/util'
import { useCortex, folderOf } from './cortexStore'
import { G } from './graph/graphApi'
import type { CortexGraphExtra } from './graph/CortexGraph'
import type { BrainTopic, BrainTumor } from './graph/brain/BrainView'
import type { ColorBy } from './graph/types'
import { RewireControl } from './graph/resort/RewireControl'
import { ResortPanel } from './graph/resort/ResortPanel'
import { useResort } from './graph/resort/useResort'
import { applyReport, legendShapes, lobeName, openSuggestions, pairKey, type LastBatch } from './graph/resort/model'
import { loadDiagnose, loadRewire, saveDiagnose, saveRewire, toEngine, type DiagnoseOptions, type RewireOptions } from './graph/resort/options'
import { DiagnoseControl } from './graph/diagnose/DiagnoseControl'
import { DiagnosePanel } from './graph/diagnose/DiagnosePanel'
import { kindLabel, oneLine, openTumors } from './graph/diagnose/model'
import { Timeline } from './graph/time/Timeline'
import { DayPanel } from './graph/time/DayPanel'
import { NoteStory } from './graph/time/NoteStory'
import { useTime } from './graph/time/useTime'

// The brain, with the extra props the Graph tab gives it (topics, tumors, panels). It loads (three.js and the mesh) when the tab opens.
const Brain = lazy(() => import('./graph/CortexGraph'))

const NONE: CortexGraphData = { nodes: [], edges: [], totals: { notes: 0, links: 0, missing: 0, orphans: 0 } }
const DISMISSED = 'cortex.resort.dismissed:'
const BATCH = 'cortex.resort.batch:'
const loadDismissed = (at: number): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(DISMISSED + at) || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
const loadBatch = (at: number): LastBatch | null => {
  try {
    const v = JSON.parse(localStorage.getItem(BATCH + at) || 'null') as LastBatch | null
    return v && typeof v.batch === 'string' && Array.isArray(v.pairs) ? v : null
  } catch {
    return null
  }
}
const keep = (key: string, value: unknown): void => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* private mode */
  }
}

/** The Graph tab: the brain, with Rewire (place, group, link) and Diagnose ("what is going wrong?") beside it. */
export function GraphTab() {
  const note = useCortex((s) => s.note)
  const open = useCortex((s) => s.open)
  const bump = useCortex((s) => s.bump)
  const diagnoseOpen = useCortex((s) => s.diagnoseOpen)
  const diagnoseSymptom = useCortex((s) => s.diagnoseSymptom)
  const graphFocus = useCortex((s) => s.graphFocus)
  const resortRequested = useCortex((s) => s.resortRequested)
  const clearResortRequest = useCortex((s) => s.clearResortRequest)
  const closeDiagnose = useCortex((s) => s.closeDiagnose)
  const openDiagnose = useCortex((s) => s.openDiagnose)

  const [data, setData] = useState<CortexGraphData | null>(null)
  const [report, setReport] = useState<CortexResortReport | null>(null)
  const [preview, setPreview] = useState(false)
  const [batch, setBatchState] = useState<LastBatch | null>(null)
  const [tumorList, setTumorList] = useState<CortexTumor[]>([])
  const [written, setWritten] = useState<CortexGraphEdge[]>([])
  const [resolved, setResolved] = useState<Set<string>>(new Set())
  const [rewireOpen, setRewireOpen] = useState(false)
  const [colorBy, setColorBy] = useState<ColorBy>('region')
  const [focus, setFocus] = useState<{ path: string; n: number } | null>(null)
  const [rewireOpts, setRewireOpts] = useState<RewireOptions>(loadRewire)
  const [diagnoseOpts, setDiagnoseOpts] = useState<DiagnoseOptions>(loadDiagnose)
  const focusN = useRef(0)
  // Opened from a note, the graph starts around it (the brain's own Whole brain / Around note switch takes it from there).
  const [startNote] = useState(note)

  // The whole library once, with the last kept Rewire and the open tumors: one scene, built once.
  useEffect(() => {
    let live = true
    const safe = <T,>(p: Promise<T> | T, fallback: T): Promise<T> => Promise.resolve(p).catch(() => fallback)
    void Promise.all([safe(G('cortexGraph')({ max: 1_000_000, orphans: true }), NONE), safe(G('cortexResortLast')(), null), safe(G('cortexTumors')(), [] as CortexTumor[])]).then(([g, r, t]) => {
      if (!live) return
      setReport(r)
      if (r) {
        setResolved(new Set(loadDismissed(r.at)))
        setBatchState(loadBatch(r.at))
      }
      setTumorList(t)
      setData(g)
    })
    return () => {
      live = false
    }
  }, [])

  const setBatch = useCallback(
    (b: LastBatch | null) => {
      setBatchState(b)
      if (report) keep(BATCH + report.at, b)
    },
    [report],
  )
  const changeRewire = useCallback((o: RewireOptions) => {
    setRewireOpts(o)
    saveRewire(o)
  }, [])
  const changeDiagnose = useCallback((o: DiagnoseOptions) => {
    setDiagnoseOpts(o)
    saveDiagnose(o)
  }, [])

  // ── Rewire ──
  const sorter = useResort((r, kept) => {
    setReport(r)
    setPreview(!kept)
    setResolved(new Set(loadDismissed(r.at)))
    setBatchState(null)
    setWritten([])
    setColorBy('region')
    closeDiagnose()
    setRewireOpen(true)
  })
  const startRewire = useCallback(() => void sorter.start(toEngine(rewireOpts)), [sorter, rewireOpts])
  // Anything in Cortex can ask for a Rewire (the Today list): it runs once, the same as the button.
  useEffect(() => {
    if (!resortRequested || !data) return
    clearResortRequest()
    if (!sorter.running) startRewire()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resortRequested, data])

  const resolve = useCallback(
    (pairs: { source: string; target: string }[]) => {
      setResolved((prev) => {
        const next = new Set(prev)
        for (const p of pairs) next.add(pairKey(p.source, p.target))
        if (report) keep(DISMISSED + report.at, [...next].slice(-2000))
        return next
      })
    },
    [report],
  )
  const accepted = useCallback(
    (pairs: { source: string; target: string }[]) => {
      setWritten((w) => [...w, ...pairs.map((p) => ({ source: p.source, target: p.target }))])
      bump()
    },
    [bump],
  )
  const undone = useCallback(
    (pairs: { source: string; target: string }[]) => {
      const gone = new Set(pairs.map((p) => pairKey(p.source, p.target)))
      setWritten((w) => w.filter((e) => !gone.has(pairKey(e.source, e.target))))
      setResolved((prev) => {
        const next = new Set(prev)
        for (const k of gone) next.delete(k)
        if (report) keep(DISMISSED + report.at, [...next].slice(-2000))
        return next
      })
      bump()
    },
    [bump, report],
  )
  const create = useCallback(
    async (target: string, from: string[]): Promise<string | null> => {
      const clean = target.trim().replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/\.md$/i, '')
      if (!clean) return null
      const folder = from[0] ? folderOf(from[0]) : ''
      const rel = `${folder ? folder + '/' : ''}${clean}.md`
      // Never over an existing note.
      const there = await Promise.resolve(G('cortexRead')(rel)).catch(() => null)
      if (!there) {
        const r = await Promise.resolve(G('cortexSave')(rel, `# ${clean}\n\n`, null)).catch(() => null)
        if (!r || !r.ok) return null
        bump()
      }
      open(rel, { edit: !there })
      return rel
    },
    [bump, open],
  )

  // ── what the brain gets ──
  const nodes = useMemo(() => (data ? applyReport(data.nodes, report) : []), [data, report])
  const edges = useMemo(() => (data ? (written.length ? [...data.edges, ...written] : data.edges) : []), [data, written])
  const topics = useMemo<BrainTopic[]>(() => {
    const shapes = legendShapes(report?.topics ?? [])
    return (report?.topics ?? []).map((t) => ({ id: t.id, name: t.name, color: t.color, notes: t.notes, shape: shapes.get(t.id) || undefined }))
  }, [report])
  const lobeMeaning = useMemo(() => Object.fromEntries((report?.regions ?? []).map((r) => [lobeName(r.region), r.meaning])), [report])
  const suggested = useMemo(() => (report ? openSuggestions(report, resolved).map((s) => ({ source: s.source, target: s.target, score: s.score })) : undefined), [report, resolved])
  const known = useMemo(() => new Set(nodes.map((n) => n.id)), [nodes])
  const tumors = useMemo(() => {
    const m = new Map<string, BrainTumor>()
    for (const t of openTumors(tumorList)) {
      if (!known.has(t.path)) continue
      const prev = m.get(t.path)
      if (prev && prev.likelihood >= t.likelihood) continue
      m.set(t.path, { id: t.id, kind: kindLabel(t.kind), why: oneLine(t.why), likelihood: t.likelihood, confidence: t.confidence })
    }
    return m
  }, [tumorList, known])
  const tumorCount = tumors.size

  // ── panels: one at a time, Escape closes ──
  const showRewire = rewireOpen && !!report && !diagnoseOpen
  const showInGraph = useCallback((path: string) => setFocus({ path, n: ++focusN.current }), [])
  useEffect(() => {
    if (!graphFocus || !data) return
    showInGraph(graphFocus)
    useCortex.setState({ graphFocus: null })
  }, [graphFocus, data, showInGraph])
  useEffect(() => {
    if (diagnoseOpen) setRewireOpen(false)
  }, [diagnoseOpen])

  // ── time travel: one more panel, so the others step aside for it ──
  const t = useTime(edges, !!data)
  const [picked, setPicked] = useState<string | null>(null)
  const travelTo = useCortex((s) => s.travelTo)
  const { model: days, goTo, setDay, setPlaying, setShown } = t
  const travelDay = useCallback(
    (d: number | null) => {
      if (d !== null) {
        setRewireOpen(false)
        if (useCortex.getState().diagnoseOpen) closeDiagnose()
      }
      goTo(d)
    },
    [goTo, closeDiagnose],
  )
  useEffect(() => {
    if (!travelTo) return
    if (!t.shown) return setShown(true)
    if (!days) return
    setRewireOpen(false)
    closeDiagnose()
    setDay(travelTo)
    useCortex.setState({ travelTo: null })
  }, [travelTo, days, t.shown, setShown, setDay, closeDiagnose])
  useEffect(() => {
    if (!showRewire && !diagnoseOpen) return
    setPlaying(false)
    setDay(null)
  }, [showRewire, diagnoseOpen, setPlaying, setDay])

  const onTumors = useCallback(
    (list: CortexTumor[]) => {
      // Tumors from this diagnosis replace the same ones; others stay.
      setTumorList((prev) => [...prev.filter((p) => !list.some((x) => x.id === p.id)), ...list])
      bump()
    },
    [bump],
  )

  const props = data
    ? ({
        nodes,
        edges,
        activity: [],
        focus: startNote ?? undefined,
        depth: 2 as const,
        mode: startNote ? ('local' as const) : ('global' as const),
        colorBy,
        onColorBy: setColorBy,
        topics,
        lobeMeaning,
        tumors,
        suggested,
        focusRequest: focus,
        onOpen: (p: string) => open(p),
        onClosePanel: () => {
          setRewireOpen(false)
          closeDiagnose()
          setPlaying(false)
          setDay(null)
        },
        time: {
          travel: { model: days, handle: t.handle, day: t.index, playing: t.playing },
          growth: { playing: t.playing, play: () => (t.shown ? setPlaying(!t.playing) : setShown(true)), shown: t.shown, show: setShown },
          dock: t.shown && t.time !== null ? <Timeline model={t.time === undefined ? undefined : days} day={t.index} playing={t.playing} handle={t.handle} onDay={travelDay} onPlaying={setPlaying} /> : undefined,
          onSelect: setPicked,
          cardExtra: (n) => (
            <details className="ct-why" key={n.id}>
              <summary>Where did this come from?</summary>
              <NoteStory path={n.path} time={t.time} compact />
            </details>
          ),
        },
        toolbar: (
          <>
            <RewireControl
              running={sorter.running}
              progress={sorter.progress}
              options={rewireOpts}
              onOptions={changeRewire}
              lastAt={report ? report.at : null}
              panelOpen={showRewire}
              onStart={startRewire}
              onCancel={sorter.cancel}
              onShow={() => {
                closeDiagnose()
                setRewireOpen(true)
              }}
            />
            <DiagnoseControl open={diagnoseOpen} count={tumorCount} options={diagnoseOpts} onOptions={changeDiagnose} onToggle={() => (diagnoseOpen ? closeDiagnose() : openDiagnose())} />
          </>
        ),
        panel: showRewire && report ? (
          <ResortPanel
            report={report}
            preview={preview}
            nodes={data.nodes}
            resolved={resolved}
            batch={batch}
            onBatch={setBatch}
            onResolve={resolve}
            onAccepted={accepted}
            onUndone={undone}
            onClose={() => setRewireOpen(false)}
            onShow={showInGraph}
            onOpen={(p) => open(p)}
            onTopic={() => setColorBy('topic')}
            onCreate={create}
            onAgain={startRewire}
          />
        ) : diagnoseOpen ? (
          <DiagnosePanel symptom={diagnoseSymptom} nodes={nodes} days={diagnoseOpts.days} onTumors={onTumors} onSelect={showInGraph} onClose={closeDiagnose} />
        ) : days && t.index !== null ? (
          <DayPanel model={days} day={t.index} playing={t.playing} selected={picked} handle={t.handle} onOpen={(p) => open(p)} onDay={travelDay} onDate={setDay} />
        ) : undefined,
        panelWidth: t.index !== null && !showRewire && !diagnoseOpen ? 344 : undefined,
      } satisfies Parameters<typeof Brain>[0] & CortexGraphExtra)
    : null

  return (
    <div className="dark relative h-full overflow-hidden bg-[#0b0b10] text-ink">
      {props && (
        <Suspense fallback={<div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Opening the brain…</div>}>
          <Brain {...props} />
        </Suspense>
      )}
      {!data && <div className="absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-ink-3"><Spinner /> Laying out the graph…</div>}
      {data && (data.totals.missing > 0 || data.totals.orphans > 0) && (
        <div className={cn('pointer-events-none absolute left-3 text-[11.5px] text-ink-3', t.shown && t.time !== null ? 'bottom-[88px]' : 'bottom-3', t.index !== null && 'hidden')}>
          {[
            data.totals.missing > 0 && `${data.totals.missing.toLocaleString()} linked ${data.totals.missing === 1 ? 'note is' : 'notes are'} not written yet`,
            data.totals.orphans > 0 && `${data.totals.orphans.toLocaleString()} ${data.totals.orphans === 1 ? 'note' : 'notes'} without links`,
          ].filter(Boolean).join(' · ')}
        </div>
      )}
      {sorter.error && (
        <div role="alert" className="absolute top-[58px] right-3 max-w-[360px] rounded-[10px] bg-surface/95 px-3 py-2 text-[12.5px] text-ink shadow-card">
          Rewire did not finish: {sorter.error}{' '}
          <button className="text-link underline-offset-2 hover:underline" onClick={sorter.clearError}>Dismiss</button>
        </div>
      )}
    </div>
  )
}
