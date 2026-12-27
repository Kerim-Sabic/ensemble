// The Cortex brain view: the knowledge base drawn inside a real brain. Each note is a neuron placed in
// the brain parcel its brain_region names (see parcels.ts); links are axons routed through the interior;
// agent activity fires neurons. The React part is the chrome (search, legend, panel, labels); the drawing
// is BrainRenderer and BrainMesh. When the brain asset cannot be loaded, a procedural brain is used.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react'
import type { AgentEvent, ColorBy, GraphData, GraphNode, Suggestion, SuggestionProvider } from '../types'
import { TextSimilarityProvider } from '../suggest'
import { linkTextFor } from '../accept'
import { LocalPositionStore, keptPositions, placementKey, signatureOf, type PositionStore } from '../positions'
import { colorKey, indexGraph, isOrphan, localSubgraph, nearestInDirection, passes, searchNodes, shortestPath, type Filters, type Indexes } from '../ops'
import { ChevronDown } from 'lucide-react'
import { categoryColours, hexToRgb01 } from './palette'
import { labeller, rgbCss } from '../regions'
import { dominantTopics, surfaceWash } from './topicTint'
import { WhereLine } from '../WhereLine'
import { ViewMenu } from '../toolbar/ViewMenu'
import { birthsFor, wakeFor, type TimeModel } from '../time/model'
import type { TimeHandle } from '../time/useTime'
import { onDark } from '../resort/model'
import { BrainRenderer, type BrainGraph } from './BrainRenderer'
import { loadBrain, shellSolidFor, type LoadedBrain } from './BrainMesh'
import { placeNotes, type PlaceNote } from './placement'
import { FAMILY_ORDER, MISSING_COLOUR, UNASSIGNED_COLOUR, familyColour, familyOf, isCortex, parcelsFor, parcelsOfFamily, regionColours, ruleFor, surfaceFamily, type Family, type RGB } from './parcels'
import { HULL, placementFor } from './anatomy'
import { inferRegions } from './infer'
import '../graph.css'
import './brain.css'
import '../panels.css'

/** The imported library: read-only notes that should not dominate the view. Dimmed unless shown. */
export const isQuiet = (n: GraphNode): boolean => n.path.startsWith('Knowledge/Imported/')

const DEFAULT_BRAIN_URL = new URL('../assets/brain/brain.glb', import.meta.url).href

/** A topic group of the last Rewire: colours the graph when "Topic" is chosen. */
export interface BrainTopic {
  id: string
  name: string
  /** Hex colour. */
  color: string
  notes: number
  /** Marker shape of its legend row (0 disc, 1 square, 2 diamond, 3 triangle): set when its colour is close to another topic's. */
  shape?: 0 | 1 | 2 | 3
}

/** A note the last diagnosis marked as a suspect: drawn with a red mark. */
export interface BrainTumor {
  id: string
  /** The kind, in words ("Outdated"). */
  kind: string
  /** One line of why. */
  why: string
  likelihood: number
  confidence: 'likely' | 'possible'
}

export interface BrainViewProps {
  data: GraphData
  agentEvents?: AgentEvent[]
  suggester?: SuggestionProvider
  positionStore?: PositionStore
  onOpen?: (node: GraphNode) => void
  onAcceptSuggestion?: (source: GraphNode, target: GraphNode) => Promise<void> | void
  confirm?: (message: string) => boolean | Promise<boolean>
  /** Start with demo activity running, so the brain looks alive. */
  demo?: boolean
  /** Bloom glow pass. On by default; turn off on weak GPUs. */
  bloom?: boolean
  /** Where the brain mesh is served from. null: use the procedural brain. Default: the bundled asset. */
  brainUrl?: string | null
  /** Play the opening camera sweep. Default true (never under reduced motion). */
  intro?: boolean
  initialView?: '2d' | '3d'
  /** Start on "Around note" for this note (its id), at `depth` links. */
  focus?: string
  depth?: 1 | 2 | 3
  /** Show the Firing control (simulated activity). Off where real agent activity is not wired yet. Default true. */
  firing?: boolean
  layoutBudgetMs?: number
  className?: string
  /** Colour scheme to start with, and whenever it changes from outside. Default "region". */
  colorBy?: ColorBy
  onColorBy?: (c: ColorBy) => void
  /** The topics of the last Rewire (needed for "Topic" colouring). */
  topics?: BrainTopic[]
  /** What each lobe holds, in plain words, keyed by the lobe's name. */
  lobeMeaning?: Record<string, string>
  /** Open tumors by note path. Drawn as marks over the brain; they are not part of the scene, so changing them never rebuilds it. */
  tumors?: Map<string, BrainTumor>
  /** Links the last Rewire suggests (not written): drawn dashed, and offered in a note's card. When absent the view finds its own from the notes' words. */
  suggested?: Suggestion[]
  /** Select this note and fly to it. A new `n` asks again for the same note. */
  focusRequest?: { path: string; n: number } | null
  /** Extra controls for the top-right toolbar (Rewire, What's going wrong?). */
  toolbar?: ReactNode
  /** A panel for the right column (the Rewire result, Diagnose). While there is one, the brain is centred in the space left of it. */
  panel?: ReactNode
  panelWidth?: number
  /** Escape, when the brain has nothing left to step back from, closes the panel. */
  onClosePanel?: () => void
  /** Time travel: the library's days, the door its timeline moves the brain through, and the day it stands on (null: now). */
  travel?: { model: TimeModel | null; handle: RefObject<TimeHandle | null>; day: number | null; playing: boolean }
  /** The timeline's place in the View menu. */
  growth?: { playing: boolean; play(): void; shown: boolean; show(v: boolean): void }
  /** Along the bottom, under the brain (the timeline). */
  dock?: ReactNode
  onSelect?: (path: string | null) => void
  /** More about the selected note, at the end of its card. */
  cardExtra?: (n: GraphNode) => ReactNode
}

interface Ui {
  mode: 'global' | 'local'
  depth: 1 | 2 | 3
  center: string | null
  colorBy: ColorBy
  /** A Rewire topic in focus ("Topic" colouring), or tumors only. */
  topic: string
  mark: '' | 'tumors'
  folder: string
  tag: string
  region: string
  /** A whole lobe family in focus (when no single region is). */
  family: Family | ''
  listSort: 'links' | 'recent'
  hideGhosts: boolean
  onlyOrphans: boolean
  showImported: boolean
  query: string
  pathPicking: boolean
  pathFrom: string | null
  path: string[] | null
  view: '2d' | '3d'
  suggestions: boolean
  demo: boolean
  selected: string | null
  status: string
}

interface Drawn {
  index: Map<string, number>
  colors: Float32Array
  /** Parcel index per note (-1 when not in a parcel). */
  parcelOf: Int32Array
  pairs: Int32Array
}

/** sRGB to linear light: the colour that goes to the shaders, so it matches the legend swatch on screen. */
const toLinear = (c: RGB): RGB => [Math.pow(c[0], 2.2), Math.pow(c[1], 2.2), Math.pow(c[2], 2.2)]
const dateText = (ms: number | undefined): string => (ms === undefined ? '' : new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }))
const tumorsNone = new Map<string, BrainTumor>()
const COLOUR_NAME: Record<ColorBy, string> = { region: 'Brain region', topic: 'Topic', folder: 'Folder', type: 'Type', tag: 'Tag' }
/** Possible links are drawn only for the card row you point at, and (at most this many) for the note under the pointer. */
const SUGGESTED_HOVERED = 2
/** The red of a tumor: the same in light and dark. */
const TUMOR_RGB: RGB = [1, 0.31, 0.33]
const LEGEND_W = 236
const SIDE_W = 316
/** Whether a note belongs to the region or lobe family in focus (everything does when nothing is in focus). */
type FocusKey = { region: string; family: Family | ''; topic: string; mark: '' | 'tumors' }
const focusTest = (u: FocusKey, tumors?: Map<string, unknown>) => (nd: GraphNode): boolean =>
  u.mark === 'tumors' ? !!tumors?.has(nd.id) : u.topic ? nd.topic === u.topic : u.region ? nd.region === u.region : u.family === 'Unassigned' ? !nd.region && !nd.ghost : u.family ? !!nd.region && familyOf(nd.region) === u.family : true
const isFocused = (u: FocusKey): boolean => !!(u.region || u.family || u.topic || u.mark)
/** The folder a note is in, said as a place. */
const folderText = (nd: GraphNode): string => nd.path.split('/').slice(0, -1).join(' / ') || 'Top of the library'
/** The start of the status line of the Around-a-note view. */
const AROUND = 'Around "'
/** A suggested link must be at least this likely to be listed on a note's card. */
const SUGGEST_FLOOR = 0.5
/** How many labels the view shows at once, at most. */
const MAX_LABELS = 6
/** The rows a side list draws; a region with more notes says how many are not shown. */
const LIST_ROWS = 250

/** The mesh's credit line (assets/brain/CREDITS.md). Its licence asks for it wherever the mesh is shown. */
export const BRAIN_CREDIT =
  'Brain model: cortex after "Brain for Blender" by Anderson M. Winkler (brainder.org), CC BY-SA 3.0, as adapted by Z-Anatomy (CC BY-SA 4.0); deep structures, brainstem and cerebellum from BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0. Adapted for Ensemble; the mesh files are shared under CC BY-SA 4.0.'

export function BrainView(props: BrainViewProps) {
  const { agentEvents = [], onOpen, onAcceptSuggestion } = props
  // Notes without a brain_region take the region most of their linked notes have (marked as inferred).
  const data = useMemo(() => inferRegions(props.data), [props.data])
  const reducedMotion = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const confirmFn = props.confirm ?? ((m: string) => window.confirm(m))
  const store = useMemo(() => props.positionStore ?? new LocalPositionStore('cortex-brain-positions:'), [props.positionStore])
  const suggester = useMemo(() => props.suggester ?? new TextSimilarityProvider(), [props.suggester])
  const brainUrl = props.brainUrl === undefined ? DEFAULT_BRAIN_URL : props.brainUrl
  const layoutBudgetMs = props.layoutBudgetMs ?? (data.nodes.length > 50000 ? 25000 : 9000)

  const rootRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const labelsRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<HTMLDivElement>(null)
  const tumorsLayerRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const rendererRef = useRef<BrainRenderer | null>(null)
  const brainRef = useRef<LoadedBrain | null>(null)
  const workerRef = useRef<Worker | null>(null)
  const idxRef = useRef<Indexes | null>(null)
  const dataRef = useRef<GraphData>(data)
  const drawnRef = useRef<Drawn | null>(null)
  const colourOfCat = useRef<Map<string, RGB>>(new Map())
  const regionParcels = useRef<Map<string, number[]>>(new Map())
  const suggRef = useRef<Suggestion[]>([])
  /** Time travel: the day each node was written (BrainRenderer.setTime), the day being looked at, and the notes changed on it. */
  const daysRef = useRef<Float32Array | null>(null)
  /** How far each part of the surface has its colour: worked out by `of` for the moment `at`, eased from `now` to `want`. */
  const wakeRef = useRef<{ brain: LoadedBrain; of: ReturnType<typeof wakeFor>; at: number; want: Float32Array; now: Float32Array; moving: boolean } | null>(null)
  const dayRef = useRef<number | null>(null)
  const dayHeat = useRef<Map<string, number>>(new Map())
  const applyDaysRef = useRef<() => void>(() => {})
  const agentHeat = useRef<Map<string, number>>(new Map())
  const zoomBucket = useRef(0)
  const prominentRef = useRef<Set<number>>(new Set())
  const dimRef = useRef<Float32Array>(new Float32Array(0))
  const bestRef = useRef(-1)
  const kbRef = useRef(-1)
  const cardRef = useRef<HTMLDivElement>(null)
  const hoverRef = useRef(-1)
  const focusNodeRef = useRef(-1)
  const selectedRef = useRef(-1)
  const lastEventRef = useRef(0)
  const introDone = useRef(false)
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const topicsRef = useRef<BrainTopic[]>(props.topics ?? [])
  topicsRef.current = props.topics ?? []
  const tumorsRef = useRef<Map<string, BrainTumor>>(tumorsNone)
  tumorsRef.current = props.tumors ?? tumorsNone
  const sideWRef = useRef(SIDE_W)

  const [ui, setUi] = useState<Ui>(() => ({
    mode: props.focus ? 'local' : 'global',
    depth: props.depth ?? 1,
    center: props.focus ?? null,
    colorBy: props.colorBy ?? 'region',
    topic: '',
    mark: '',
    folder: '',
    tag: '',
    region: '',
    family: '',
    listSort: 'links',
    hideGhosts: true,
    onlyOrphans: false,
    showImported: false,
    query: '',
    pathPicking: false,
    pathFrom: null,
    path: null,
    view: props.initialView ?? '3d',
    suggestions: true,
    demo: !!props.demo && !reducedMotion,
    selected: props.focus ?? null,
    status: '',
  }))
  const uiRef = useRef(ui)
  uiRef.current = ui
  const patch = useCallback((p: Partial<Ui>) => setUi((s) => ({ ...s, ...p })), [])

  const [brainState, setBrainState] = useState<'loading' | 'ready' | 'none'>(brainUrl ? 'loading' : 'none')
  const [layoutState, setLayoutState] = useState<'running' | 'done'>('running')
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [labels, setLabels] = useState<{ id: number; text: string; kind: number; color: string }[]>([])
  const [pick, setPick] = useState<{ x: number; y: number; id: number } | null>(null)
  /** The note the keyboard is on (its card is shown like a hover card). */
  const [kb, setKb] = useState(-1)
  kbRef.current = kb
  const cardLeftRef = useRef<(x: number, id?: number) => number>((x) => x + 22)
  const pickRef = useRef<{ x: number; y: number; id: number } | null>(null)
  pickRef.current = pick
  const [legendHover, setLegendHover] = useState<string | null>(null)
  const [legendTick, setLegendTick] = useState(0)
  const [viewOpen, setViewOpen] = useState(false)
  /** Too narrow for the legend beside a day's list. */
  const [narrow, setNarrow] = useState(false)
  /** Too narrow for both groups of controls at their full width. */
  const [slim, setSlim] = useState(false)

  const day = props.travel?.day ?? null
  const dataIdx = useMemo(() => indexGraph(data), [data])
  const regionNames = useMemo(() => {
    const c = new Map<string, number>()
    for (const n of data.nodes) if (n.region) c.set(n.region, (c.get(n.region) ?? 0) + 1)
    return [...c.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([r]) => r)
  }, [data])
  const folders = useMemo(() => [...new Set(data.nodes.filter((n) => !n.ghost).map((n) => n.folder))].sort(), [data])
  // How many notes there are decides how dense the shell is: with few, the notes are the content.
  const noteCountRef = useRef(0)
  noteCountRef.current = useMemo(() => data.nodes.reduce((c, n) => (n.ghost ? c : c + 1), 0), [data])
  const tags = useMemo(() => {
    const c = new Map<string, number>()
    for (const n of data.nodes) for (const t of n.tags) c.set(t, (c.get(t) ?? 0) + 1)
    return [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([t]) => t)
  }, [data])

  /** How far in the view was, at the last width it was measured for. */
  const zoomWas = useRef({ z: 1, w: 0 })
  // ── renderer lifecycle ───────────────────────────────────────────────────────────────────────
  useEffect(() => {
    const r = new BrainRenderer(stageRef.current!, { maxPixelRatio: 2, bloom: props.bloom !== false })
    rendererRef.current = r
    if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__cortexBrain = r
    r.start()
    r.setInsets(LEGEND_W, 0)
    r.setFlat(uiRef.current.view === '2d')
    const onResize = () => r.resize()
    window.addEventListener('resize', onResize)
    // The stage also changes size by itself: the timeline comes and goes, the app's side columns fold.
    let first = true
    const sized = new ResizeObserver(() => {
      if (!first) r.resize()
      // A whole brain stays whole in the new size, clear of the panels; one looked at from close by is left alone.
      const u = uiRef.current
      if (!first && zoomWas.current.z > 0.7 && zoomWas.current.z < 1.3 && u.mode === 'global' && !u.selected && !isFocused(u)) r.frameAll(false)
      first = false
      zoomWas.current.w = stageRef.current?.clientWidth ?? 0
      setNarrow((rootRef.current?.clientWidth ?? 1440) < 980)
      setSlim((rootRef.current?.clientWidth ?? 1440) < 800)
    })
    sized.observe(stageRef.current!)
    // Automatic quality: step down when frames stay slow.
    let slow = 0
    const t = setInterval(() => {
      slow = r.frameTime > 40 ? slow + 1 : 0
      if (slow === 6) r.setQuality('medium')
    }, 500)
    const canvas = r.renderer.domElement
    const at = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }
    const onMove = (e: PointerEvent) => {
      const p = at(e)
      const id = r.pick(p.x, p.y, 10)
      if (id !== hoverRef.current) {
        hoverRef.current = id
        applyVisibilityRef.current()
      }
      // The pointer takes over from the keyboard as soon as it finds a note.
      if (id >= 0 && kbRef.current >= 0) setKb(-1)
      setPick(id >= 0 ? { x: p.x, y: p.y, id } : null)
    }
    const onLeave = () => {
      hoverRef.current = -1
      setPick(null)
      applyVisibilityRef.current()
    }
    let downAt = { x: 0, y: 0 }
    const onDown = (e: PointerEvent) => {
      downAt = at(e)
    }
    const onUp = (e: PointerEvent) => {
      const p = at(e)
      if (Math.hypot(p.x - downAt.x, p.y - downAt.y) > 4) return // a drag, not a click
      const id = r.pick(p.x, p.y, 10)
      if (id < 0) return
      const nd = dataRef.current.nodes[id]
      if (uiRef.current.pathPicking) return handlePathClick(id)
      // A second click on the same note within a moment opens it.
      const now = performance.now()
      const again = lastClick.id === id && now - lastClick.at < 400
      lastClick = { id, at: now }
      openNode(id, again)
    }
    let lastClick = { id: -1, at: 0 }
    canvas.addEventListener('pointermove', onMove)
    canvas.addEventListener('pointerleave', onLeave)
    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointerup', onUp)
    return () => {
      window.removeEventListener('resize', onResize)
      sized.disconnect()
      clearInterval(t)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerleave', onLeave)
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointerup', onUp)
      workerRef.current?.terminate()
      brainRef.current?.dispose()
      brainRef.current = null
      r.dispose()
      rendererRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The brain mesh loads once; without it the procedural brain is used.
  useEffect(() => {
    if (!brainUrl) return
    let alive = true
    loadBrain(brainUrl)
      .then(async (b) => {
        if (alive && rendererRef.current) await rendererRef.current.prepareBrain(b)
        if (!alive || !rendererRef.current) return b.dispose()
        brainRef.current = b
        rendererRef.current.attachBrain(b)
        setBrainState('ready')
      })
      .catch((e) => {
        console.warn('Brain mesh not loaded; using the procedural brain.', e)
        if (alive) setBrainState('none')
      })
    return () => {
      alive = false
    }
  }, [brainUrl])

  // ── the graph: colours, sizes, positions ─────────────────────────────────────────────────────
  const computeColours = useCallback((): Map<string, RGB> => {
    const by = uiRef.current.colorBy
    if (by === 'topic') {
      const m = new Map<string, RGB>()
      for (const t of topicsRef.current) m.set(t.id, hexToRgb01(onDark(t.color)))
      m.set('(no topic)', UNASSIGNED_COLOUR)
      m.set('ghost', MISSING_COLOUR)
      return m
    }
    if (by !== 'region') return categoryColours(dataRef.current.nodes, by)
    const m = regionColours(regionNames)
    m.set('(no region)', UNASSIGNED_COLOUR)
    m.set('ghost', MISSING_COLOUR)
    return m
  }, [regionNames])

  const applyColours = useCallback(() => {
    const d = drawnRef.current
    if (!d) return
    const cats = computeColours()
    colourOfCat.current = cats
    dataRef.current.nodes.forEach((nd, i) => d.colors.set(toLinear(cats.get(colorKey(nd, uiRef.current.colorBy)) ?? [0.6, 0.62, 0.7]), 3 * i))
    rendererRef.current?.setColors(d.colors)
    setLegendTick((x) => x + 1)
  }, [computeColours])

  useEffect(() => {
    const r = rendererRef.current
    if (!r || brainState === 'loading') return
    dataRef.current = data
    idxRef.current = dataIdx
    const n = data.nodes.length
    const index = new Map<string, number>()
    data.nodes.forEach((nd, i) => index.set(nd.id, i))
    const pairs: number[] = []
    for (const e of data.edges) {
      if (e.kind !== 'link') continue
      const a = index.get(e.source)
      const b = index.get(e.target)
      if (a !== undefined && b !== undefined) pairs.push(a, b)
    }
    const pairArr = Int32Array.from(pairs)
    const drawn: Drawn = { index, colors: new Float32Array(n * 3), parcelOf: new Int32Array(n).fill(-1), pairs: pairArr }
    drawnRef.current = drawn

    const size = new Float32Array(n)
    const kind = new Float32Array(n)
    const mesh = brainRef.current
    data.nodes.forEach((nd, i) => {
      const deg = dataIdx.degree.get(nd.id) ?? 0
      size[i] = nd.ghost ? 1.4 : mesh ? Math.min(5.6, 1.9 + 0.3 * Math.sqrt(deg)) : Math.min(9, 2.4 + 0.7 * Math.sqrt(deg))
      kind[i] = nd.ghost ? 0.5 : isOrphan(dataIdx, nd) ? 0.25 : 1
    })
    const graph: BrainGraph = {
      n,
      src: Int32Array.from(pairArr.filter((_, k) => k % 2 === 0)),
      dst: Int32Array.from(pairArr.filter((_, k) => k % 2 === 1)),
      colors: drawn.colors,
      kind,
      size,
    }
    r.setGraph(graph)
    applyDaysRef.current()
    // Hubs: the best-connected 7% of the user's own notes (not the imported library). At rest they are the
    // bright somas; every other note is a faint point until the view moves in or focuses.
    const own = [...data.nodes.keys()].filter((i) => !data.nodes[i].ghost && !isQuiet(data.nodes[i]))
    prominentRef.current = new Set(own.sort((a, b) => (dataIdx.degree.get(data.nodes[b].id) ?? 0) - (dataIdx.degree.get(data.nodes[a].id) ?? 0)).slice(0, Math.max(12, Math.min(600, Math.round(own.length * 0.07)))))
    const hub = new Float32Array(n)
    for (const i of prominentRef.current) hub[i] = 1
    r.setHubs(hub)
    // Resting tracts: the 300 links between hubs whose weaker end is best connected.
    const degOf = (i: number) => dataIdx.degree.get(data.nodes[i].id) ?? 0
    const tracts: [number, number][] = []
    for (let e = 0; e < pairArr.length / 2; e++) if (hub[pairArr[2 * e]] && hub[pairArr[2 * e + 1]]) tracts.push([e, Math.min(degOf(pairArr[2 * e]), degOf(pairArr[2 * e + 1]))])
    r.setTracts(tracts.sort((x, y) => y[1] - x[1]).slice(0, 300).map((t) => t[0]))
    applyColours()
    workerRef.current?.terminate()
    workerRef.current = null

    const finish = () => {
      setLayoutState('done')
      if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__cortexBrainReady = true
      if (!introDone.current) {
        introDone.current = true
        if (props.intro !== false && !reducedMotion && uiRef.current.view === '3d') r.intro(5)
        else r.frameAll(true, true)
      }
      applyVisibilityRef.current()
    }

    if (mesh) {
      // Real anatomy: every note goes into a parcel of its region.
      const t0 = performance.now()
      const ids = mesh.ids
      const cortex = ids.filter(isCortex)
      const cache = new Map<string, string[]>()
      const parcelsOfRegion = (region: string | undefined): string[] => {
        const key = region ?? ''
        let v = cache.get(key)
        if (!v) cache.set(key, (v = region ? parcelsFor(region, ids) : cortex))
        return v
      }
      const famCache = new Map<string, string[]>()
      const parcelsOfFam = (region: string | undefined): string[] => {
        const fam = familyOf(region)
        let v = famCache.get(fam)
        if (!v) {
          const p = parcelsOfFamily(fam, ids)
          famCache.set(fam, (v = p.length ? p : parcelsOfRegion(region)))
        }
        return v
      }
      const idIndex = new Map(ids.map((id, i) => [id, i]))
      regionParcels.current = new Map(regionNames.map((rn) => [rn, parcelsOfRegion(rn).map((id) => idIndex.get(id) ?? -1)]))
      applyBaseTintRef.current()
      const notes: PlaceNote[] = data.nodes.map((nd) => ({
        id: nd.id,
        // A note with its own region goes into that region's parcels; an inferred one anywhere in the lobe family.
        parcels: nd.ghost ? cortex : nd.regionInferred ? parcelsOfFam(nd.region) : parcelsOfRegion(nd.region),
        // Region notes lie just under the surface; notes without a region lie deeper, as white matter.
        depth: nd.ghost ? [24, 32] : nd.region ? (nd.regionInferred || nd.regionSorted ? [3.5, 9] : [1.2, 4.5]) : [10, 20],
      }))
      const key = `${data.libraryId}:mesh-v4`
      const cached = store.get(key)
      const sig = signatureOf(data)
      // A note keeps its place unless its lobe changed (a Rewire gave it one): only those are placed again, around the others.
      const regionKeys = new Map(data.nodes.map((nd) => [nd.id, placementKey(nd)]))
      const fixed = cached?.regions ? keptPositions(cached.positions, cached.regions, regionKeys) : undefined
      const placed = placeNotes(mesh.parcels, notes, fixed)
      drawn.parcelOf = placed.parcelOf
      r.setPositions(placed.positions)
      if (!fixed || fixed.size < data.nodes.length) {
        const map: Record<string, number[]> = {}
        const regions: Record<string, string> = {}
        data.nodes.forEach((nd, i) => {
          map[nd.id] = [placed.positions[3 * i], placed.positions[3 * i + 1], placed.positions[3 * i + 2]]
          regions[nd.id] = regionKeys.get(nd.id)!
        })
        store.set(key, { signature: sig, positions: map, regions, savedAt: Date.now() })
      }
      if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__cortexBrainStats = { layoutMs: performance.now() - t0, ticks: 0, cached: !!fixed, kept: fixed?.size ?? 0 }
      finish()
    } else {
      // Procedural fallback: anatomical ellipsoids, settled by the layout worker.
      setLayoutState('running')
      r.setHull(HULL)
      const key = `${data.libraryId}:anatomy-v1`
      const cached = store.get(key)
      const sig = signatureOf(data)
      if (cached && cached.signature === sig) {
        const p = new Float32Array(n * 3)
        data.nodes.forEach((nd, i) => p.set((cached.positions[nd.id] ?? [0, 0, 0]).slice(0, 3), 3 * i))
        r.setPositions(p)
        finish()
      } else {
        const worker = new Worker(new URL('./layout3d.worker.ts', import.meta.url), { type: 'module' })
        workerRef.current = worker
        const place = new Float32Array(n * 6)
        const shell = new Uint8Array(n)
        const group = new Int32Array(n)
        const groups = new Map<string, number>()
        data.nodes.forEach((nd, i) => {
          const p = placementFor(nd.region, nd.path || nd.id)
          place.set([...p.center, ...p.radii], 6 * i)
          shell[i] = p.shell ? 1 : 0
          if (!groups.has(p.group)) groups.set(p.group, groups.size)
          group[i] = groups.get(p.group)!
        })
        worker.onmessage = (ev: MessageEvent<{ type: string; positions: Float32Array; ms?: number; ticks?: number }>) => {
          const msg = ev.data
          rendererRef.current?.setPositions(msg.positions)
          if (msg.type !== 'done') return
          if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__cortexBrainStats = { layoutMs: msg.ms ?? -1, ticks: msg.ticks ?? -1 }
          const map: Record<string, number[]> = {}
          data.nodes.forEach((nd, i) => (map[nd.id] = [msg.positions[3 * i], msg.positions[3 * i + 1], msg.positions[3 * i + 2]]))
          store.set(key, { signature: sig, positions: map, savedAt: Date.now() })
          finish()
        }
        const links = Int32Array.from(pairArr)
        worker.postMessage({ type: 'run', n, links, place, shell, group, budgetMs: layoutBudgetMs }, [links.buffer, place.buffer, shell.buffer, group.buffer])
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, dataIdx, store, regionNames, brainState, layoutBudgetMs])

  // The surface carries one colour per lobe family, the same hue as the legend's dot. (Regions of one family
  // differ a little in colour on their neurons, never on the surface, so the lobes read as lobes.)
  const applyBaseTint = useCallback(() => {
    const brain = brainRef.current
    if (!brain) return
    const by = uiRef.current.colorBy
    // By topic each region takes the colour of its main topic; by region, its own colour.
    const dominant = by === 'topic' ? dominantTopics(dataRef.current.nodes) : null
    const topicColour = new Map(topicsRef.current.map((t) => [t.id, surfaceWash(hexToRgb01(onDark(t.color)))]))
    brain.ids.forEach((id, i) => {
      const fam = surfaceFamily(id)
      const tc = dominant && fam ? topicColour.get(dominant.get(fam) ?? '') : undefined
      if (dominant) brain.setBaseTint(i, tc ? toLinear(tc) : [1, 1, 1], tc ? 0.8 : 0)
      else brain.setBaseTint(i, fam ? toLinear(familyColour(fam)) : [1, 1, 1], by === 'region' && fam ? 0.78 : 0)
    })
  }, [])
  const applyBaseTintRef = useRef(applyBaseTint)
  applyBaseTintRef.current = applyBaseTint

  // ── visibility, dimming, heat, labels, parcel tint ───────────────────────────────────────────
  const applyVisibility = useCallback(() => {
    const r = rendererRef.current
    const idx = idxRef.current
    const drawn = drawnRef.current
    if (!r || !idx || !drawn) return
    const u = uiRef.current
    const d = dataRef.current
    const f: Filters = { folders: u.folder ? [u.folder] : undefined, tags: u.tag ? [u.tag] : undefined, hideGhosts: u.hideGhosts, onlyOrphans: u.onlyOrphans }
    const scope = u.mode === 'local' && u.center ? localSubgraph(idx, u.center, u.depth) : null
    const near = scope && u.center ? idx.adj.get(u.center) ?? new Set<string>() : null
    const hits = u.query.trim() ? searchNodes(d, u.query) : null
    const match = hits ? new Set(hits) : null
    bestRef.current = hits?.length ? drawn.index.get(hits[0]) ?? -1 : -1
    const path = u.path ? new Set(u.path) : null
    const inFocus = focusTest(u, tumorsRef.current)
    const focused = !scope && isFocused(u)
    const active = hoverRef.current >= 0 ? hoverRef.current : kbRef.current
    const hov = active >= 0 ? d.nodes[active]?.id : null
    const neighbours = hov ? idx.adj.get(hov) ?? new Set<string>() : null
    const dim = new Float32Array(d.nodes.length)
    const heat = new Float32Array(d.nodes.length)
    const prominent = prominentRef.current
    d.nodes.forEach((nd, i) => {
      let v = 0
      if (scope && !scope.has(nd.id)) v = 1
      else if (!passes(idx, nd, f)) v = 1
      else if (focused && !inFocus(nd)) v = 0.985
      else if (match && !match.has(nd.id)) v = 0.975
      else if (path && !path.has(nd.id)) v = 0.97
      else if (neighbours && nd.id !== hov && !neighbours.has(nd.id)) v = scope ? 0.6 : 0.82
      // Around a note: the notes one link away are full, the ones two or three away are smaller and fainter.
      else if (scope && near && nd.id !== u.center && !near.has(nd.id)) v = 0.5
      else if (!u.showImported && !match && !path && !neighbours && !focused && !scope && isQuiet(nd)) v = 0.78
      dim[i] = v
      heat[i] = Math.max(agentHeat.current.get(nd.id) ?? 0, dayHeat.current.get(nd.id) ?? 0)
      if (neighbours && neighbours.has(nd.id)) heat[i] = Math.max(heat[i], 0.6)
      // What the search found lights up.
      if (match && match.has(nd.id)) heat[i] = Math.max(heat[i], i === bestRef.current ? 0.9 : 0.45)
    })
    dimRef.current = dim
    r.setDim(dim)
    r.setHeat(heat)
    // The resting look (hubs bright, the rest faint) holds only while nothing is searched, focused or traced.
    // In a focused region the hubs still lead, but less so: every note of the region is worth seeing.
    // Colouring by topic is the point of looking, so every note shows its colour, not only the hubs.
    r.setRest(u.mode === 'global' && !match && !path ? (focused ? 0.55 : u.colorBy === 'topic' ? 0.3 : 1) : 0)
    r.setDepthFade(scope ? 0.5 : 1.12)
    const centerIdx = scope && u.center ? drawn.index.get(u.center) ?? -1 : -1
    if (u.path) r.setHighlight(u.path.map((pid) => drawn.index.get(pid) ?? -1).filter((x) => x >= 0), 'path')
    else if (active >= 0) r.setHighlight([active], 'star')
    else if (scope && centerIdx >= 0) {
      r.setHighlightAround(centerIdx)
      if (u.depth >= 2 && near) {
        // The second hop: from each linked note on to the notes it links to, as hairlines.
        const hop: [number, number][] = []
        for (const a of near) {
          const ai = drawn.index.get(a) ?? -1
          if (ai < 0) continue
          for (const b of idx.adj.get(a) ?? []) if (b !== u.center && scope.has(b) && !near.has(b) && hop.length < 1500) hop.push([ai, drawn.index.get(b) ?? -1])
        }
        r.addFaint(hop)
      }
    }
    else r.setHighlight([], 'star')

    // The brain itself answers: the focused or hovered region's parcels take its colour.
    const brain = brainRef.current
    if (brain) {
      const focus = u.region || (u.family ? `family:${u.family}` : '') || legendHoverRef.current
      if (!u.region && focus?.startsWith('family:')) {
        const fam = focus.slice(7) as Family
        const all: number[] = []
        for (const [rn, list] of regionParcels.current) if (familyOf(rn) === fam) all.push(...list)
        if (all.length) brain.tint(all, toLinear(familyColour(fam)), u.family ? 0.6 : 0.4)
        else brain.clearTint()
      } else if (focus && regionParcels.current.has(focus)) brain.tint(regionParcels.current.get(focus)!, toLinear(familyColour(familyOf(focus))), u.region ? 0.6 : 0.4)
      else if (active >= 0 && drawn.parcelOf[active] >= 0 && d.nodes[active].region) {
        const nd = d.nodes[active]
        brain.tint([drawn.parcelOf[active]], toLinear(familyColour(familyOf(nd.region))), 0.3)
      } else brain.clearTint()
      // With a lobe or region in focus the other lobes fall back to grey.
      brain.setMute(focused ? 1 : 0)
      // The shell thins, and the deep structures show, only when what matters lies inside: a deep region, or
      // the surroundings of one note.
      const deep = focused && ((!!u.region && !!ruleFor(u.region)?.deep) || (!u.region && (u.family === 'Deep nuclei' || u.family === 'Brainstem' || u.family === 'Limbic and memory')))
      brain.setOuterSolid(Math.min(deep ? 0.45 : scope ? 0.6 : 1, shellSolidFor(noteCountRef.current)))
      brain.setDeepSolid(deep ? 1 : 0)
    }

    // Labels: hover, selection, search, the path (numbered), and the top hubs (more of them as you zoom in).
    const picks: { id: number; text: string; kind: number; color: string }[] = []
    const want = new Map<number, string>()
    const zoom = r.zoomRatio()
    zoomBucket.current = zoom > 2.2 ? 2 : zoom > 1.4 ? 1 : 0
    const scr = zoom > 1.4 ? r.screenPositions() : null
    const vw = stageRef.current?.clientWidth ?? 1440
    const vh = stageRef.current?.clientHeight ?? 900
    const onScreen = (i: number) => !scr || (scr[3 * i + 2] > 0 && scr[3 * i] > 0 && scr[3 * i] < vw && scr[3 * i + 1] > 0 && scr[3 * i + 1] < vh)
    const short = (s: string) => (s.length > 44 ? s.slice(0, 43) + '…' : s)
    const byDegree = (a: number, b: number) => (idx.degree.get(d.nodes[b].id) ?? 0) - (idx.degree.get(d.nodes[a].id) ?? 0)
    const add = (i: number, text: string) => {
      if (i >= 0 && !want.has(i) && want.size < MAX_LABELS) want.set(i, text)
    }
    // Few labels, chosen by what the view is doing: a path (numbered), a note's surroundings, the neurons a
    // hovered note reaches, the best search results, or else the best-connected notes in sight.
    if (path && u.path) u.path.forEach((pid, k) => want.set(drawn.index.get(pid) ?? -1, `${k + 1}  ${short(idx.byId.get(pid)?.title ?? '')}`))
    else if (hoverRef.current < 0 && kbRef.current >= 0) {
      // On the keyboard: the labels say which linked note each arrow key leads to.
      const glyph = { left: '←', right: '→', up: '↑', down: '↓' } as const
      for (const dir of ['left', 'right', 'up', 'down'] as const) {
        const t = arrowTargetRef.current(kbRef.current, dir)
        if (t >= 0 && !want.has(t)) want.set(t, `${glyph[dir]}  ${short(d.nodes[t].title)}`)
      }
    } else if (neighbours && hov) {
      const reach = [...neighbours].map((id) => drawn.index.get(id) ?? -1).filter((i) => i >= 0 && dim[i] < 0.9 && !d.nodes[i].ghost).sort(byDegree)
      for (const i of reach.slice(0, MAX_LABELS - 1)) add(i, short(d.nodes[i].title))
    } else if (scope && centerIdx >= 0) {
      want.set(centerIdx, short(d.nodes[centerIdx].title))
      const ring = [...(near ?? [])].map((id) => drawn.index.get(id) ?? -1).filter((i) => i >= 0 && dim[i] < 0.9 && !d.nodes[i].ghost).sort(byDegree)
      for (const i of ring) if (want.size < MAX_LABELS + 1) want.set(i, short(d.nodes[i].title))
    } else if (hits) {
      for (const id of hits.slice(0, MAX_LABELS)) add(drawn.index.get(id) ?? -1, short(idx.byId.get(id)?.title ?? ''))
    } else {
      if (selectedRef.current >= 0 && dim[selectedRef.current] < 0.9) add(selectedRef.current, short(d.nodes[selectedRef.current].title))
      // On a day in the past: what was new on it by name, then the hubs there were by then.
      const today = dayRef.current
      const born = daysRef.current
      const there = (i: number) => today === null || !born || Math.abs(born[i]) < today + 1
      if (today !== null && born) {
        const fresh = [...d.nodes.keys()].filter((i) => born[i] >= today && born[i] < today + 1 && dim[i] < 0.9 && !d.nodes[i].ghost && onScreen(i)).sort(byDegree)
        for (const i of fresh.slice(0, MAX_LABELS - 1)) add(i, short(d.nodes[i].title))
      }
      const pool = focused || zoom > 1.4 ? [...d.nodes.keys()] : [...prominent]
      const hubs = pool.filter((i) => there(i) && dim[i] < 0.5 && !d.nodes[i].ghost && !isQuiet(d.nodes[i]) && !!d.nodes[i].region && (focused || !d.nodes[i].regionInferred) && d.nodes[i].title.length > 3 && onScreen(i) && r.nearness(i) > 0.45).sort(byDegree)
      for (const i of hubs.slice(0, MAX_LABELS)) add(i, short(d.nodes[i].title))
    }
    for (const [i, text] of want) {
      if (i < 0 || dim[i] >= 0.99 || i === hoverRef.current) continue
      const nd = d.nodes[i]
      picks.push({ id: i, text, kind: nd.ghost ? 2 : path?.has(nd.id) || i === selectedRef.current || i === centerIdx || (hits && i === bestRef.current) ? 3 : 1, color: rgbCss(colourOfCat.current.get(colorKey(nd, u.colorBy)) ?? [0.8, 0.8, 0.85]) })
    }
    setLabels(picks)
  }, [])
  const applyVisibilityRef = useRef(applyVisibility)
  applyVisibilityRef.current = applyVisibility
  const legendHoverRef = useRef<string | null>(null)
  legendHoverRef.current = legendHover

  useEffect(() => {
    applyVisibility()
  }, [ui.mode, ui.depth, ui.center, ui.folder, ui.tag, ui.region, ui.family, ui.topic, ui.mark, props.tumors, ui.hideGhosts, ui.onlyOrphans, ui.showImported, ui.query, ui.path, ui.selected, kb, legendHover, layoutState, applyVisibility])

  useEffect(() => {
    applyColours()
    applyBaseTint()
    applyVisibility()
  }, [ui.colorBy, props.topics, applyColours, applyBaseTint, applyVisibility])

  // The scheme can be changed from outside (the Graph tab remembers it); the legend's own control tells the host.
  useEffect(() => {
    if (props.colorBy && props.colorBy !== uiRef.current.colorBy) patch({ colorBy: props.colorBy, topic: '' })
  }, [props.colorBy, patch])

  useEffect(() => {
    rendererRef.current?.setFlat(ui.view === '2d')
  }, [ui.view])

  // More hub labels appear as the camera moves in (checked a few times a second, cheap).
  useEffect(() => {
    const t = setInterval(() => {
      const r = rendererRef.current
      if (!r) return
      const z = r.zoomRatio()
      const bucket = z > 2.2 ? 2 : z > 1.4 ? 1 : 0
      if (bucket !== zoomBucket.current || bucket > 0 || kbRef.current >= 0) applyVisibilityRef.current()
    }, 450)
    return () => clearInterval(t)
  }, [])

  // Search: after a short pause in typing the camera flies to the best match, which flashes; the other
  // matches stay lit. Enter in the search field opens the best match.
  useEffect(() => {
    if (!ui.query.trim() || layoutState !== 'done') return
    const t = setTimeout(() => {
      const drawn = drawnRef.current
      const r = rendererRef.current
      if (!drawn || !r) return
      const hits = searchNodes(dataRef.current, ui.query)
      const best = hits.length ? drawn.index.get(hits[0]) ?? -1 : -1
      if (best < 0) return patch({ status: `No note matches "${ui.query.trim()}".` })
      focusNodeRef.current = best
      r.flyToNodes([best], { maxZoom: 1.12, minZoom: 1.12 })
      r.fire(best, 0.5, 8)
      patch({ status: `${hits.length.toLocaleString()} ${hits.length === 1 ? 'note matches' : 'notes match'}. Enter selects "${dataRef.current.nodes[best].title}".` })
    }, 350)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.query, layoutState])

  // Region or family focus: the camera flies to it.
  useEffect(() => {
    const r = rendererRef.current
    const drawn = drawnRef.current
    if (!r || !drawn || layoutState !== 'done') return
    if (!ui.region && !ui.family && !ui.topic && !ui.mark) return
    const test = focusTest(uiRef.current, tumorsRef.current)
    const members: number[] = []
    dataRef.current.nodes.forEach((nd, i) => {
      if (!nd.ghost && test(nd)) members.push(i)
    })
    // Face the hemisphere that holds more of it. A region that sits on both sides is shown from the left.
    const p = r.positions()
    let left = 0
    for (const i of members) if (p[3 * i] >= 0) left++
    const side = members.filter((i) => (left * 2 >= members.length ? p[3 * i] >= 0 : p[3 * i] < 0))
    r.flyToNodes(side.length ? side : members, { fill: 0.72, maxZoom: 1.45, minZoom: 1.12 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.region, ui.family, ui.topic, ui.mark, layoutState])

  // Around a note: the camera frames the note and what it links to.
  useEffect(() => {
    // The "Around ..." line is true only in this view: leaving it (Whole brain) takes it away.
    if (ui.mode !== 'local' && uiRef.current.status.startsWith(AROUND)) patch({ status: '' })
    const r = rendererRef.current
    const drawn = drawnRef.current
    const idx = idxRef.current
    if (!r || !drawn || !idx || layoutState !== 'done' || ui.mode !== 'local' || !ui.center) return
    const ring = ui.depth === 1 ? [ui.center, ...(idx.adj.get(ui.center) ?? [])] : [...localSubgraph(idx, ui.center, 2)]
    const members = ring.map((id) => drawn.index.get(id) ?? -1).filter((i) => i >= 0 && !dataRef.current.nodes[i].ghost)
    r.flyToNodes(members, { fill: 0.7, maxZoom: 2.1, minZoom: 1.05 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.mode, ui.center, ui.depth, layoutState])
  // How many there are is said of today only: on an earlier day some of them are still to come.
  const earlier = day !== null
  useEffect(() => {
    const idx = idxRef.current
    if (!idx || layoutState !== 'done' || ui.mode !== 'local' || !ui.center) return
    const count = [...localSubgraph(idx, ui.center, ui.depth)].filter((id) => id !== ui.center && !idx.byId.get(id)?.ghost).length
    patch({ status: `${AROUND}${idx.byId.get(ui.center)?.title ?? ''}"${earlier ? ', as it was then' : `: ${count.toLocaleString()} notes within ${ui.depth} ${ui.depth === 1 ? 'link' : 'links'}`}.` })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui.mode, ui.center, ui.depth, layoutState, earlier])

  // The list beside the brain: what the search found, the notes around a note (by distance), or the notes of
  // the lobe or region in focus. One place to read and pick from, whatever the view is doing.
  const [listFilter, setListFilter] = useState('')
  const listKind = ui.query.trim() ? 'search' : ui.mode === 'local' && ui.center ? 'around' : ui.region || ui.family || ui.topic || ui.mark ? 'focus' : ''
  useEffect(() => setListFilter(''), [listKind, ui.region, ui.family, ui.topic, ui.mark, ui.center])
  const list = useMemo(() => {
    if (!listKind) return null
    const deg = (n: GraphNode) => dataIdx.degree.get(n.id) ?? 0
    const when = (n: GraphNode) => n.updated ?? n.created ?? 0
    const order = (l: GraphNode[]) => l.sort((a, b) => (ui.listSort === 'links' ? deg(b) - deg(a) || when(b) - when(a) : when(b) - when(a) || deg(b) - deg(a)))
    const f = listFilter.trim().toLowerCase()
    const keep = (l: GraphNode[]) => (f ? l.filter((n) => n.title.toLowerCase().includes(f) || n.path.toLowerCase().includes(f)) : l)
    if (listKind === 'search') {
      const hits = searchNodes(data, ui.query).map((id) => dataIdx.byId.get(id)).filter((n): n is GraphNode => !!n && !n.ghost)
      return { kind: listKind, title: `"${ui.query.trim()}"`, sub: 'Best match first', colour: null as RGB | null, sortable: false, total: hits.length, groups: [{ head: '', notes: keep(hits) }] }
    }
    if (listKind === 'around') {
      // Breadth first from the centre: one group per distance.
      const dist = new Map<string, number>([[ui.center!, 0]])
      let frontier = [ui.center!]
      for (let d = 1; d <= ui.depth; d++) {
        const next: string[] = []
        for (const a of frontier) for (const b of dataIdx.adj.get(a) ?? []) if (!dist.has(b)) (dist.set(b, d), next.push(b))
        frontier = next
      }
      const groups = [] as { head: string; notes: GraphNode[] }[]
      let total = 0
      for (let d = 1; d <= ui.depth; d++) {
        const notes = [...dist].filter(([, k]) => k === d).map(([id]) => dataIdx.byId.get(id)).filter((n): n is GraphNode => !!n && !n.ghost)
        total += notes.length
        groups.push({ head: `${d} ${d === 1 ? 'link' : 'links'} away · ${notes.length.toLocaleString()}`, notes: keep(order(notes)) })
      }
      return { kind: listKind, title: `Around ${dataIdx.byId.get(ui.center!)?.title ?? ''}`, sub: '', colour: null as RGB | null, sortable: true, total, groups }
    }
    const test = focusTest({ region: ui.region, family: ui.family, topic: ui.topic, mark: ui.mark }, props.tumors)
    const notes = data.nodes.filter((n) => !n.ghost && test(n))
    if (ui.mark === 'tumors') return { kind: listKind, title: 'Harmful notes', sub: 'Notes the last look into a problem found to be behind it', colour: TUMOR_RGB, sortable: true, total: notes.length, groups: [{ head: '', notes: keep(order(notes)) }] }
    if (ui.topic) {
      const t = props.topics?.find((x) => x.id === ui.topic)
      return { kind: listKind, title: t?.name ?? ui.topic, sub: 'A topic found by the last Rewire', colour: t ? hexToRgb01(onDark(t.color)) : null, sortable: true, total: notes.length, groups: [{ head: '', notes: keep(order(notes)) }] }
    }
    const fam = ui.region ? familyOf(ui.region) : (ui.family as Family)
    return { kind: listKind, title: ui.region || ui.family, sub: ui.region ? props.lobeMeaning?.[ui.region] ?? ruleFor(ui.region)?.anatomy ?? '' : '', colour: familyColour(fam), sortable: true, total: notes.length, groups: [{ head: '', notes: keep(order(notes)) }] }
  }, [data, dataIdx, listKind, listFilter, ui.query, ui.center, ui.depth, ui.region, ui.family, ui.topic, ui.mark, ui.listSort, props.topics, props.tumors, props.lobeMeaning])

  // The brain is centred in the space between the legend and the side panel.
  const sideOpen = !!(props.panel || ui.selected || list)
  const tight = narrow && !!props.panel && day !== null
  const sideW = tight ? 300 : props.panel ? props.panelWidth ?? 392 : SIDE_W
  sideWRef.current = sideW
  const hadPanel = useRef('false false')
  useEffect(() => {
    const r = rendererRef.current
    r?.setInsets(tight ? 0 : LEGEND_W, sideOpen ? sideW : 0)
    // A panel opening or closing re-fits the whole brain to the space left, unless the view is zoomed in on something.
    const has = `${!!props.panel} ${tight}`
    if (has === hadPanel.current) return
    hadPanel.current = has
    const u = uiRef.current
    if (r && layoutState === 'done' && u.mode === 'global' && !u.selected && !isFocused(u)) {
      const z = r.zoomRatio()
      if (z > 0.4 && z < 2.1) r.frameAll(false)
    }
  }, [sideOpen, sideW, layoutState, props.panel, tight])

  // Potential synapses, kept calm: a note shows its few best possible links only when it is selected or hovered. The whole brain draws
  // none, so a Rewire never leaves a scatter of dashes behind.
  const pickedId = pick ? data.nodes[pick.id]?.id : undefined
  const [suggHover, setSuggHover] = useState<Suggestion | null>(null)
  useEffect(() => {
    suggRef.current = suggestions
    const drawn = drawnRef.current
    const out: number[] = []
    if (drawn && ui.suggestions) {
      const seen = new Set<string>()
      const draw = (id: string | null | undefined, keep: number) => {
        if (!id) return
        const mine = suggestions.filter((s) => (s.source === id || s.target === id) && s.score >= SUGGEST_FLOOR).sort((x, y) => y.score - x.score).slice(0, keep)
        for (const s of mine) {
          const a = drawn.index.get(s.source)
          const b = drawn.index.get(s.target)
          if (a === undefined || b === undefined || seen.has(`${a}:${b}`)) continue
          seen.add(`${a}:${b}`)
          out.push(a, b)
        }
      }
      if (suggHover) {
        const a = drawn.index.get(suggHover.source)
        const b = drawn.index.get(suggHover.target)
        if (a !== undefined && b !== undefined) out.push(a, b)
      }
      draw(pickedId, SUGGESTED_HOVERED)
    }
    rendererRef.current?.setSuggestions(Int32Array.from(out))
  }, [suggestions, ui.suggestions, suggHover, pickedId, layoutState, props.suggested])

  useEffect(() => {
    if (props.suggested) {
      setSuggestions(props.suggested)
      return
    }
    let alive = true
    Promise.resolve(suggester.suggest(data, { limit: 60, minScore: 0.5 })).then((list) => {
      if (alive) setSuggestions(list)
    })
    return () => {
      alive = false
    }
  }, [data, suggester, props.suggested])

  // A request from outside (a tumor card, a suggestion): select the note and fly to it. Filters that would hide it are cleared.
  useEffect(() => {
    const req = props.focusRequest
    if (!req || layoutState !== 'done') return
    const i = drawnRef.current?.index.get(req.path)
    if (i === undefined) return
    const nd = dataRef.current.nodes[i]
    const u = uiRef.current
    if (isFocused(u) && !focusTest(u, tumorsRef.current)(nd)) patch({ region: '', family: '', topic: '', mark: '' })
    // Around a note: stay there when the note is in it, otherwise show the whole brain.
    if (u.mode === 'local' && !(u.center && idxRef.current && localSubgraph(idxRef.current, u.center, u.depth).has(nd.id))) patch({ mode: 'global' })
    if (u.query || u.path) patch({ query: '', path: null, pathFrom: null, pathPicking: false })
    openNode(i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.focusRequest?.n, props.focusRequest?.path, layoutState])

  // ── time travel ──────────────────────────────────────────────────────────────────────────────
  // The days go to the graphics card once; from then on a day is one number, moved by the timeline without React.
  const model = props.travel?.model ?? null
  const modelRef = useRef(model)
  modelRef.current = model
  const applyDays = useCallback(() => {
    const drawn = drawnRef.current
    const m = modelRef.current
    const days = m && drawn ? birthsFor(m, dataRef.current.nodes, drawn.pairs) : null
    daysRef.current = days?.node ?? null
    const brain = brainRef.current
    const had = wakeRef.current
    wakeRef.current = null
    if (!brain) return void rendererRef.current?.setTime(days)
    // The days can be read again while an earlier one is shown: the colours go on from where they are.
    const now = had?.brain === brain ? had.now : new Float32Array(brain.ids.length).fill(1)
    if (days && drawn) wakeRef.current = { brain, of: wakeFor(days.node, drawn.parcelOf, brain.ids.map((id) => surfaceFamily(id) ?? '')), at: NaN, want: new Float32Array(now.length).fill(1), now, moving: true }
    else brain.ids.forEach((_, i) => brain.setLife(i, 1))
    rendererRef.current?.setTime(days)
  }, [])
  applyDaysRef.current = applyDays
  // Each part of the brain gains its colour as its notes arrive, so growth shows from across the room.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const t = performance.now()
      const k = 1 - Math.exp(-Math.min(500, t - last) / 140)
      last = t
      const w = wakeRef.current
      const r = rendererRef.current
      if (!w || !r) return
      const at = r.shownAt()
      if (at !== w.at) {
        w.at = at
        w.of(at, w.want)
        w.moving = true
      }
      if (!w.moving) return
      w.moving = false
      for (let i = 0; i < w.now.length; i++) {
        const gap = w.want[i] - w.now[i]
        if (!gap) continue
        if (Math.abs(gap) < 0.004) w.now[i] = w.want[i]
        else {
          w.now[i] += gap * k
          w.moving = true
        }
        w.brain.setLife(i, w.now[i])
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  useEffect(() => {
    applyDays()
    if (dayRef.current !== null) rendererRef.current?.travel(dayRef.current + 1, { instant: true })
  }, [model, layoutState, applyDays])
  const handle = props.travel?.handle
  useEffect(() => {
    if (!handle) return
    handle.current = {
      travel: (at, o) => {
        const r = rendererRef.current
        if (!r) return
        // The camera holds still while days pass: only what grew moves the eye.
        if (at !== null) r.stopAutoRotate()
        r.travel(at, o)
        // What changed on the day left behind stops glowing at once; the next day's follows when the hand rests.
        if (dayHeat.current.size && at !== (dayRef.current ?? -1) + 1) {
          dayHeat.current = new Map()
          applyVisibilityRef.current()
        }
      },
      point: (path) => {
        focusNodeRef.current = path === null ? selectedRef.current : drawnRef.current?.index.get(path) ?? -1
      },
    }
    return () => {
      handle.current = null
    }
  }, [handle])
  const passing = !!props.travel?.playing
  useEffect(() => {
    dayRef.current = day
    const heat = new Map<string, number>()
    if (day !== null && !passing && model) {
      for (const e of model.eventsOn.get(day) ?? []) if (e.kind === 'changed' || e.kind === 'moved') heat.set(e.path, 0.75)
    }
    dayHeat.current = heat
    applyVisibilityRef.current()
  }, [day, passing, model])

  const onSelectRef = useRef(props.onSelect)
  onSelectRef.current = props.onSelect
  useEffect(() => onSelectRef.current?.(ui.selected), [ui.selected])

  // ── firing ───────────────────────────────────────────────────────────────────────────────────
  const fireNode = useCallback((i: number, hops: number) => {
    const r = rendererRef.current
    const drawn = drawnRef.current
    if (!r || !drawn) return
    r.wave(i, hops, 0.4)
    const nd = dataRef.current.nodes[i]
    const parcel = drawn.parcelOf[i]
    if (parcel >= 0 && nd?.region) r.glowParcel(parcel, toLinear(colourOfCat.current.get(colorKey(nd, 'region')) ?? [1, 1, 1]))
  }, [])

  // Agent activity: each new event fires its note; recent activity stays warm.
  useEffect(() => {
    const drawn = drawnRef.current
    if (!drawn) return
    const now = Date.now()
    const heat = new Map<string, number>()
    for (const e of agentEvents) {
      const h = Math.exp(-(now - e.time) / (6 * 3600_000))
      if (h > (heat.get(e.path) ?? 0)) heat.set(e.path, h)
    }
    agentHeat.current = heat
    const fresh = agentEvents.filter((e) => e.time > lastEventRef.current).sort((a, b) => a.time - b.time)
    if (fresh.length) lastEventRef.current = fresh[fresh.length - 1].time
    // Only events from the last minute fire on arrival; older ones just leave heat.
    for (const e of fresh) {
      const i = drawn.index.get(e.path)
      if (i !== undefined && now - e.time < 60_000) fireNode(i, 2)
    }
    applyVisibility()
  }, [agentEvents, applyVisibility, fireNode, layoutState])

  // Demo mode: action potentials on linked notes, preferring ones that reach another region.
  useEffect(() => {
    if (!ui.demo || layoutState !== 'done') return
    const t = setInterval(() => {
      const d = dataRef.current
      const idx = idxRef.current
      if (!idx || !d.nodes.length) return
      for (let tries = 0; tries < 24; tries++) {
        const i = Math.floor(Math.random() * d.nodes.length)
        const nd = d.nodes[i]
        if (nd.ghost || isQuiet(nd) || !nd.region) continue
        const nb = idx.adj.get(nd.id)
        if (!nb || nb.size < 3 || nb.size > 60) continue
        let crosses = false
        for (const m of nb) if (idx.byId.get(m)?.region && idx.byId.get(m)?.region !== nd.region) crosses = true
        if (!crosses && Math.random() < 0.8) continue
        fireNode(i, 1)
        break
      }
    }, 420)
    return () => clearInterval(t)
  }, [ui.demo, layoutState, fireNode])

  // While a path is shown, the signal runs down it again every few seconds.
  useEffect(() => {
    if (!ui.path) return
    const run = () => {
      const drawn = drawnRef.current
      if (drawn && uiRef.current.path) rendererRef.current?.firePath(uiRef.current.path.map((pid) => drawn.index.get(pid) ?? 0))
    }
    const t = setInterval(run, 3000)
    return () => clearInterval(t)
  }, [ui.path])

  // ── labels and the focus ring follow the camera ──────────────────────────────────────────────
  useEffect(() => {
    let raf = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const r = rendererRef.current
      const div = labelsRef.current
      if (!r || !div) return
      const placed: { x0: number; y0: number; x1: number; y1: number }[] = []
      // No label sits under the toolbars, the legend or the side column.
      const stageW = stageRef.current?.clientWidth ?? 1440
      const stageH = stageRef.current?.clientHeight ?? 900
      if (stageW === zoomWas.current.w) zoomWas.current.z = r.zoomRatio()
      const legendBox = rootRef.current?.querySelector('.cb-legend')?.getBoundingClientRect()
      const rootBox = rootRef.current?.getBoundingClientRect()
      placed.push({ x0: 0, y0: 0, x1: stageW, y1: 56 })
      if (legendBox && rootBox) placed.push({ x0: 0, y0: 56, x1: legendBox.right - rootBox.left + 6, y1: legendBox.bottom - rootBox.top + 6 })
      if (rootRef.current?.querySelector('.cb-side, .cb-panelslot')) placed.push({ x0: stageW - sideWRef.current - 6, y0: 56, x1: stageW, y1: stageH })
      // The hover card counts as placed, so no label sits under it.
      const kbAt = !pickRef.current && kbRef.current >= 0 ? r.project(kbRef.current) : null
      const tip = pickRef.current ?? kbAt
      if (tip) {
        const left = cardLeftRef.current(tip.x, pickRef.current?.id ?? kbRef.current)
        placed.push({ x0: left - 4, y0: Math.max(70, tip.y - 44) - 4, x1: left + 312, y1: Math.max(70, tip.y - 44) + 110 })
      }
      for (let k = 0; k < div.children.length; k++) {
        const el = div.children[k] as HTMLElement
        const p = r.project(Number(el.dataset.id))
        if (!p) {
          el.style.visibility = 'hidden'
          continue
        }
        // Try the right, left, top and bottom of the neuron; path and selection labels are never dropped.
        const w = el.offsetWidth
        const h = el.offsetHeight
        const spots = [[p.x + 10, p.y - h / 2], [p.x - 10 - w, p.y - h / 2], [p.x - w / 2, p.y - h - 9], [p.x - w / 2, p.y + 9]]
        let chosen: number[] | null = null
        for (const s of spots) {
          const box = { x0: s[0] - 12, y0: s[1] - 9, x1: s[0] + w + 12, y1: s[1] + h + 9 }
          if (!placed.some((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0)) {
            chosen = s
            placed.push(box)
            break
          }
        }
        if (!chosen && el.classList.contains('cb-label-3')) {
          chosen = spots[0]
          placed.push({ x0: chosen[0], y0: chosen[1], x1: chosen[0] + w, y1: chosen[1] + h })
        }
        el.style.visibility = chosen ? 'visible' : 'hidden'
        if (chosen) el.style.transform = `translate(${chosen[0]}px, ${chosen[1]}px)`
      }
      const card = cardRef.current
      if (card && kbRef.current >= 0 && !pickRef.current) {
        const p = r.project(kbRef.current)
        if (p) {
          card.style.left = `${cardLeftRef.current(p.x, kbRef.current)}px`
          card.style.top = `${Math.max(70, p.y - 44)}px`
        }
      }
      const tm = tumorsLayerRef.current
      if (tm) {
        const dim = dimRef.current
        for (let k = 0; k < tm.children.length; k++) {
          const el = tm.children[k] as HTMLElement
          const id = Number(el.dataset.id)
          const p = r.project(id)
          if (!p || (dim[id] ?? 0) >= 0.9) {
            el.style.visibility = 'hidden'
            continue
          }
          el.style.visibility = ''
          el.style.opacity = String(0.35 + 0.65 * Math.max(0, Math.min(1, r.nearness(id))))
          el.style.transform = `translate(${p.x - 20}px, ${p.y - 20}px)`
        }
      }
      const f = focusRef.current
      if (f) {
        const p = focusNodeRef.current >= 0 ? r.project(focusNodeRef.current) : null
        f.style.display = p ? '' : 'none'
        if (p) f.style.transform = `translate(${p.x - 9}px, ${p.y - 9}px)`
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])

  // ── interaction ──────────────────────────────────────────────────────────────────────────────
  /** The linked note an arrow key leads to from `cur`: the nearest one in that direction on screen, near side first. */
  const arrowTarget = (cur: number, dir: 'up' | 'down' | 'left' | 'right'): number => {
    const r = rendererRef.current
    const idx = idxRef.current
    const drawn = drawnRef.current
    const d = dataRef.current
    if (!r || !idx || !drawn || cur < 0) return -1
    const s = r.screenPositions()
    const dim = dimRef.current
    const cands: { id: string; x: number; y: number }[] = []
    const far: { id: string; x: number; y: number }[] = []
    for (const id of idx.adj.get(d.nodes[cur].id) ?? []) {
      const i = drawn.index.get(id) ?? -1
      if (i < 0 || s[3 * i + 2] <= 0 || d.nodes[i].ghost || (dim[i] ?? 0) >= 0.9 || !r.isBorn(i)) continue
      ;(r.nearness(i) >= 0.4 ? cands : far).push({ id: String(i), x: s[3 * i], y: s[3 * i + 1] })
    }
    const origin = { x: s[3 * cur], y: s[3 * cur + 1] }
    const hit = nearestInDirection(origin, dir, cands) ?? nearestInDirection(origin, dir, far)
    return hit === null ? -1 : Number(hit)
  }
  const arrowTargetRef = useRef(arrowTarget)
  arrowTargetRef.current = arrowTarget

  /** Rings a note from a list row; a note on the far side is brought round to face the camera. */
  function showNode(i: number, follow: boolean) {
    const r = rendererRef.current
    if (!r || i < 0) return
    focusNodeRef.current = i
    if (follow && r.nearness(i) < 0.4) r.flyToNodes([i], { maxZoom: Math.max(1, r.zoomRatio()), minZoom: Math.max(1, r.zoomRatio()) })
  }

  /** Selects a note, flies to it and tells the host to open it. */
  /**
   * Selects a note: the camera flies to it and its card shows (Open, Around note, Path from here). `open` also
   * hands it to onOpen, which in Ensemble opens it in the Notes tab: a double click, Enter, or the card's Open.
   */
  function openNode(id: number, open = false) {
    const r = rendererRef.current
    const nd = dataRef.current.nodes[id]
    if (!r || !nd) return
    selectedRef.current = id
    focusNodeRef.current = id
    patch({ selected: nd.id })
    r.flyToNodes([id], { maxZoom: 2.2, minZoom: 2.2 })
    r.fire(id, 0.2, 10)
    if (open) onOpenRef.current?.(nd)
  }

  /** While a path is being picked, a note chosen from the search or a list is its next end; otherwise it is selected. */
  function pickOrSelect(id: number) {
    if (id < 0) return
    if (uiRef.current.pathPicking) handlePathClick(id)
    else openNode(id)
  }

  function changeColorBy(c: ColorBy) {
    patch({ colorBy: c, topic: '' })
    props.onColorBy?.(c)
  }

  function clearFocus() {
    patch({ path: null, pathFrom: null, pathPicking: false, region: '', family: '', topic: '', mark: '', mode: 'global', status: '' })
    rendererRef.current?.view('home')
  }

  function handlePathClick(id: number) {
    const u = uiRef.current
    const idx = idxRef.current!
    const nd = dataRef.current.nodes[id]
    if (!u.pathFrom || u.path) {
      patch({ pathFrom: nd.id, path: null, pathPicking: true, status: `From "${nd.title}". Now pick the end note.` })
      return
    }
    setKb(-1)
    const p = shortestPath(idx, u.pathFrom, nd.id)
    patch({ path: p, pathPicking: false, status: p ? `Path of ${p.length} notes from "${idx.byId.get(p[0])?.title}" to "${nd.title}".` : 'No path: these notes are not connected.' })
    const r = rendererRef.current
    const drawn = drawnRef.current
    if (p && r && drawn) {
      const ids = p.map((pid) => drawn.index.get(pid) ?? 0)
      r.firePath(ids)
      r.flyToNodes(ids, { fill: 0.6, maxZoom: 1.15, minZoom: 1 })
    }
  }

  async function accept(s: Suggestion) {
    const d = dataRef.current
    const source = d.nodes.find((n) => n.id === s.source)
    const target = d.nodes.find((n) => n.id === s.target)
    if (!source || !target) return
    const ok = await confirmFn(`Add a link from "${source.title}" to "${target.title}"? This appends [[${linkTextFor(target, d.nodes)}]] to ${source.path}.`)
    if (!ok) return
    try {
      await onAcceptSuggestion?.(source, target)
      setSuggestions((list) => list.filter((x) => x !== s))
      const drawn = drawnRef.current
      const a = drawn?.index.get(s.source)
      const b = drawn?.index.get(s.target)
      if (a !== undefined) rendererRef.current?.fire(a)
      if (b !== undefined) rendererRef.current?.fire(b, 0.15)
      patch({ status: `Linked "${target.title}" from "${source.title}".` })
    } catch (e) {
      patch({ status: `Could not link: ${(e as Error).message}` })
    }
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement
    if ((target.tagName === 'INPUT' || target.tagName === 'SELECT') && e.key !== 'Escape') return
    const r = rendererRef.current
    const d = dataRef.current
    const idx = idxRef.current
    if (!r || !idx) return
    const dirs: Record<string, 'up' | 'down' | 'left' | 'right'> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }
    const cur = kbRef.current >= 0 ? kbRef.current : focusNodeRef.current >= 0 ? focusNodeRef.current : selectedRef.current
    if (dirs[e.key]) {
      e.preventDefault()
      r.stopAutoRotate()
      r.cancelMoves()
      const s = r.screenPositions()
      const dim = dimRef.current
      const drawn = drawnRef.current
      const shown = (i: number) => i >= 0 && r.isBorn(i) && s[3 * i + 2] > 0 && !d.nodes[i].ghost && (dim[i] ?? 0) < 0.9
      let next = -1
      if (cur < 0 || !shown(cur)) {
        // Nothing to start from: the best-connected note in view.
        const rect = r.renderer.domElement.getBoundingClientRect()
        let best = -1
        for (const i of prominentRef.current) {
          if (!shown(i) || r.nearness(i) < 0.5 || s[3 * i] < 250 || s[3 * i] > rect.width - 20 || s[3 * i + 1] < 60 || s[3 * i + 1] > rect.height - 20) continue
          if (best < 0 || (idx.degree.get(d.nodes[i].id) ?? 0) > (idx.degree.get(d.nodes[best].id) ?? 0)) best = i
        }
        next = best
      } else {
        // Along the links: the linked note that lies nearest in that direction on screen.
        const hit = arrowTarget(cur, dirs[e.key])
        if (hit < 0) return patch({ status: `"${d.nodes[cur].title}" has no linked note ${dirs[e.key] === 'up' ? 'above' : dirs[e.key] === 'down' ? 'below' : `to the ${dirs[e.key]}`}. Try another arrow.` })
        next = hit
      }
      if (next < 0) return
      focusNodeRef.current = next
      setPick(null)
      hoverRef.current = -1
      setKb(next)
      // A note on the far side is brought round to face the camera.
      if (r.nearness(next) < 0.4) r.flyToNodes([next], { maxZoom: Math.max(1, r.zoomRatio()), minZoom: Math.max(1, r.zoomRatio()) })
      patch({ status: `${d.nodes[next].title} · ${idx.degree.get(d.nodes[next].id) ?? 0} links · Enter opens` })
      return
    }
    switch (e.key) {
      case 'Enter':
        if (cur < 0) break
        if (uiRef.current.pathPicking) return handlePathClick(cur)
        openNode(cur, true)
        break
      case '/':
        e.preventDefault()
        searchRef.current?.focus()
        break
      case 'p':
        patch({ pathPicking: !uiRef.current.pathPicking, pathFrom: cur >= 0 && !uiRef.current.pathPicking ? d.nodes[cur].id : null, path: null, status: cur >= 0 ? `From "${d.nodes[cur].title}". Now pick the end note.` : 'Pick the start note.' })
        break
      case 'g':
        patch({ mode: uiRef.current.mode === 'local' ? 'global' : 'local', center: cur >= 0 ? d.nodes[cur].id : uiRef.current.center })
        break
      case '1':
      case '2':
      case '3':
        patch({ depth: Number(e.key) as 1 | 2 | 3, mode: 'local', center: cur >= 0 ? d.nodes[cur].id : uiRef.current.center })
        break
      case 'd':
        if (props.firing !== false) patch({ demo: !uiRef.current.demo })
        break
      case 'v':
        patch({ view: uiRef.current.view === '2d' ? '3d' : '2d' })
        break
      case 'f':
        r.view('home')
        break
      case 'Escape':
        if (uiRef.current.query) patch({ query: '', status: '' })
        else if (uiRef.current.path || uiRef.current.pathPicking) patch({ path: null, pathFrom: null, pathPicking: false, status: '' })
        else if (uiRef.current.mode === 'local') patch({ mode: 'global', status: '' })
        else if (isFocused(uiRef.current)) clearFocus()
        else if (props.panel && props.onClosePanel) props.onClosePanel()
        else {
          selectedRef.current = -1
          focusNodeRef.current = -1
          setKb(-1)
          patch({ selected: null, status: '' })
        }
        break
    }
  }

  // ── view ─────────────────────────────────────────────────────────────────────────────────────
  const selected = ui.selected ? data.nodes.find((n) => n.id === ui.selected) : undefined
  // Weak guesses (a few shared words) are not worth a row: the card lists a link only when it is at least this likely.
  const selectedSugg = selected ? suggestions.filter((s) => (s.source === selected.id || s.target === selected.id) && s.score >= SUGGEST_FLOOR).slice(0, 5) : []
  const labelOf = useMemo(() => labeller(data.nodes), [data.nodes])
  const counts = useMemo(() => {
    const per = new Map<string, number>()
    // On a day in the past the numbers are those of that day; what is not there yet counts 0 and keeps its row.
    const born = day === null ? null : model?.births
    for (const nd of data.nodes) {
      const k = colorKey(nd, ui.colorBy)
      const there = !born || nd.ghost || Math.abs(born.get(nd.id) ?? Infinity) < day! + 1
      per.set(k, (per.get(k) ?? 0) + (there ? 1 : 0))
    }
    return { per, notes: data.nodes.filter((n) => !n.ghost).length, links: data.edges.filter((e) => e.kind === 'link').length }
  }, [data, ui.colorBy, day, model])
  // Legend rows, grouped by lobe family when colouring by region.
  const legend = useMemo(() => {
    void legendTick
    // Missing notes that are hidden are not in the legend either: its counts add up to the notes you can see.
    const rows = [...colourOfCat.current.entries()].filter(([k]) => counts.per.has(k) && !(k === 'ghost' && ui.hideGhosts))
    // "Missing notes" is not a topic: in topic colouring only real topics (and notes with none yet) are listed.
    if (ui.colorBy === 'topic') rows.splice(0, rows.length, ...rows.filter(([k]) => k !== 'ghost'))
    if (ui.colorBy === 'topic') rows.sort((a, b) => (a[0] === 'ghost' ? 1 : b[0] === 'ghost' ? -1 : a[0] === '(no topic)' ? 1 : b[0] === '(no topic)' ? -1 : (counts.per.get(b[0]) ?? 0) - (counts.per.get(a[0]) ?? 0)))
    if (ui.colorBy !== 'region') return [{ family: '' as Family | '', rows: rows.slice(0, 24) }]
    const groups: { family: Family | ''; rows: [string, RGB][] }[] = []
    for (const fam of FAMILY_ORDER) {
      const members = rows.filter(([k]) => (k === '(no region)' || k === 'ghost' ? fam === 'Unassigned' : familyOf(k) === fam))
      if (members.length) groups.push({ family: fam, rows: members })
    }
    return groups
  }, [legendTick, counts, ui.colorBy, ui.hideGhosts])
  const hovered = pick ? data.nodes[pick.id] : kb >= 0 ? data.nodes[kb] : undefined
  const kbPos = !pick && kb >= 0 ? rendererRef.current?.project(kb) ?? null : null
  // The hover card sits on the side away from the note's fan of links, so it never covers them.
  const cardLeft = (x: number, id = -1) => {
    const w = stageRef.current?.clientWidth ?? 1440
    const r = rendererRef.current
    const right = w - (sideOpen ? sideW + 12 : 0)
    let fanRight: boolean | null = null
    if (r && id >= 0 && idxRef.current && drawnRef.current) {
      const sp = r.screenPositions()
      let sum = 0
      let k = 0
      for (const nb of idxRef.current.adj.get(dataRef.current.nodes[id]?.id ?? '') ?? []) {
        const i = drawnRef.current.index.get(nb) ?? -1
        if (i >= 0 && sp[3 * i + 2] > 0 && (dimRef.current[i] ?? 0) < 0.9) (sum += sp[3 * i] - x), k++
      }
      if (k) fanRight = sum / k > 0
    }
    const centre = r?.projectWorld([0, 0, 0])?.x ?? w / 2
    const goLeft = fanRight ?? x < centre
    const left = goLeft ? x - 28 - 292 : x + 28
    // Not under the legend, not under the side column; if that side has no room, the other one.
    if (goLeft && left < LEGEND_W + 16) return Math.min(x + 28, right - 300)
    if (!goLeft && left > right - 300) return Math.max(LEGEND_W + 16, x - 28 - 292)
    return left
  }
  cardLeftRef.current = cardLeft
  const topicOf = useMemo(() => new Map((props.topics ?? []).map((t) => [t.id, t])), [props.topics])
  const rowName = (k: string) => (k === 'ghost' ? 'Missing notes' : k === '(no region)' ? 'No region' : k === '(no topic)' ? 'No topic' : ui.colorBy === 'topic' ? topicOf.get(k)?.name ?? k : k)
  const tumorItems = useMemo(() => {
    const out: { id: number; path: string }[] = []
    if (props.tumors?.size) {
      const at = new Map(data.nodes.map((n, i) => [n.id, i]))
      for (const path of props.tumors.keys()) {
        const i = at.get(path)
        if (i !== undefined) out.push({ id: i, path })
      }
    }
    return out.slice(0, 80)
  }, [props.tumors, data])
  const tumorOf = (n: GraphNode | undefined): BrainTumor | undefined => (n ? props.tumors?.get(n.id) : undefined)

  return (
    <div
      ref={rootRef}
      className={`cg-root cb-root ${props.className ?? ''}`}
      data-foot={props.dock ? '' : undefined}
      data-side={sideOpen ? '' : undefined}
      data-tight={tight ? '' : undefined}
      data-narrow={slim ? '' : undefined}
      style={{ ['--side' as string]: `${sideW}px` }}
      tabIndex={0}
      role="application"
      aria-label="Brain view of your notes. A click selects a note and a double click opens it. Arrow keys move along a note's links, Enter opens it, slash searches, P starts a path, F resets the view, Escape steps back."
      onKeyDown={onKeyDown}
    >
      <div ref={stageRef} className="cb-stage" />
      <div className="cb-vignette" aria-hidden="true" />
      <div ref={labelsRef} className="cb-labels" aria-hidden="true">
        {labels.map((l) => (
          <div key={l.id} data-id={l.id} className={`cb-label cb-label-${l.kind}`} style={{ ['--lc' as string]: l.color }}>{l.text}</div>
        ))}
      </div>
      <div ref={focusRef} className="cb-focus" style={{ display: 'none' }} aria-hidden="true" />
      <div ref={tumorsLayerRef} className="cb-tumors" aria-hidden="true">
        {tumorItems.map((t) => (
          <div key={t.path} data-id={t.id} className="cb-tumor" style={{ visibility: 'hidden' }}>
            <i />
          </div>
        ))}
      </div>

      <div className="cb-bar cb-bar-left">
        <input ref={searchRef} className="cg-search" type="search" placeholder="Find a note" aria-label="Find a note on the map" value={ui.query} onChange={(e) => patch({ query: e.target.value, status: '' })}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && bestRef.current >= 0) pickOrSelect(bestRef.current)
            // Down from the field steps into the list of results.
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              rootRef.current?.querySelector<HTMLElement>('.cb-row')?.focus()
            }
          }}
        />
        <div className="cg-seg" role="group" aria-label="Scope">
          <button aria-pressed={ui.mode === 'global'} onClick={() => patch({ mode: 'global' })}>Whole brain</button>
          <button aria-pressed={ui.mode === 'local'} disabled={!ui.selected && !ui.center} title={!ui.selected && !ui.center ? 'Pick a note first' : undefined} onClick={() => patch({ mode: 'local', center: ui.selected ?? ui.center })}>Around note</button>
        </div>
        {ui.mode === 'local' && (
          <div className="cg-seg" role="group" aria-label="Depth">
            {([1, 2, 3] as const).map((d) => (
              <button key={d} aria-pressed={ui.depth === d} onClick={() => patch({ depth: d })}>{d}</button>
            ))}
          </div>
        )}
      </div>

      <div className="cb-bar cb-bar-right">
        {props.toolbar}
        <ViewMenu
          open={viewOpen}
          onOpenChange={setViewOpen}
          colorBy={ui.colorBy}
          onColorBy={changeColorBy}
          hasTopics={!!props.topics?.length}
          onCamera={(v) => rendererRef.current?.view(v)}
          folder={ui.folder}
          folders={folders}
          onFolder={(folder) => patch({ folder })}
          tag={ui.tag}
          tags={tags}
          onTag={(tag) => patch({ tag })}
          showImported={ui.showImported}
          onShowImported={(showImported) => patch({ showImported })}
          showMissing={!ui.hideGhosts}
          onShowMissing={(v) => patch({ hideGhosts: !v })}
          onlyOrphans={ui.onlyOrphans}
          onOnlyOrphans={(onlyOrphans) => patch({ onlyOrphans })}
          synapses={ui.suggestions}
          onSynapses={(suggestions) => patch({ suggestions })}
          flat={ui.view === '2d'}
          onFlat={(flat) => patch({ view: flat ? '2d' : '3d' })}
          pathOn={ui.pathPicking || !!ui.path}
          onPath={() => patch({ pathPicking: !ui.pathPicking, pathFrom: null, path: null, status: ui.pathPicking ? '' : 'Pick the start note.' })}
          growth={props.growth}
          firing={props.firing !== false ? { on: ui.demo, toggle: () => patch({ demo: !ui.demo }) } : undefined}
        />
      </div>

      {(ui.status || ui.path) && (
        <div className="cg-status" role="status">
          {ui.status || (ui.path ? `Path of ${ui.path.length} notes from "${dataIdx.byId.get(ui.path[0])?.title ?? ''}" to "${dataIdx.byId.get(ui.path[ui.path.length - 1])?.title ?? ''}".` : '')}
          {(ui.path || ui.pathFrom || ui.mode === 'local') && (
            <button className="cg-x" onClick={clearFocus} aria-label="Back to the whole brain">×</button>
          )}
        </div>
      )}

      <div className="cb-hud tabular">
        {/* The timeline has the numbers of the day it stands on. */}
        {props.dock ? '' : `${counts.notes.toLocaleString()} notes · ${counts.links.toLocaleString()} links`}{layoutState === 'running' || brainState === 'loading' ? `${props.dock ? 'P' : ' · p'}reparing…` : ''}
        {brainState === 'ready' && (
          <span className="cb-credit" title={BRAIN_CREDIT}>
            {props.dock ? '' : ' · '}Brain model credits
          </span>
        )}
      </div>

      {hovered && (pick || kbPos) && (
        <div ref={cardRef} className="cg-preview cb-preview" style={pick ? { left: cardLeft(pick.x, pick.id), top: Math.max(70, pick.y - 44) } : { left: cardLeft(kbPos!.x, kb), top: Math.max(70, kbPos!.y - 44) }}>
          <div className="cg-preview-title">{hovered.title}</div>
          {hovered.ghost ? (
            <div className="cg-muted">Missing note (linked, not written yet)</div>
          ) : (
            <>
              <div className="cb-where">{folderText(hovered)}</div>
              <WhereLine n={hovered} />
              {hovered.topic && topicOf.get(hovered.topic) && <div className="cg-muted">Topic: {topicOf.get(hovered.topic)!.name}</div>}
              {tumorOf(hovered) && (
                <div className="cb-tumor-line">
                  <i />
                  <span><b>{tumorOf(hovered)!.confidence === 'likely' ? 'Likely' : 'Possibly'} harmful · {tumorOf(hovered)!.kind}.</b> {tumorOf(hovered)!.why}</span>
                </div>
              )}
            </>
          )}
          <div className="cg-meta tabular">
            {!hovered.ghost && (hovered.updated ?? hovered.created) !== undefined ? `Updated ${dateText(hovered.updated ?? hovered.created)} · ` : ''}
            {(dataIdx.degree.get(hovered.id) ?? 0).toLocaleString()} {(dataIdx.degree.get(hovered.id) ?? 0) === 1 ? 'link' : 'links'}
          </div>
          <div className="cb-hint">{pick ? 'Click to select · double click to open' : 'Enter opens · arrows follow its links'}</div>
        </div>
      )}

      {props.panel && (
        <div className="cb-panelslot" style={{ width: sideW }}>
          {props.panel}
        </div>
      )}
      {sideOpen && !props.panel && (
        <div className="cb-side">
          {selected && (
            <aside className="cb-card" aria-label="Selected note">
              <div className="cb-card-head">
                <div className="cg-panel-title">{selected.title}</div>
                <button
                  className="cg-x"
                  aria-label="Close this note's card"
                  onClick={() => {
                    selectedRef.current = -1
                    patch({ selected: null, mode: 'global' })
                  }}
                >×</button>
              </div>
              <div className="cb-where">{selected.ghost ? 'Missing note (linked, not written yet)' : folderText(selected)}</div>
              <WhereLine n={selected} full />
              {selected.topic && topicOf.get(selected.topic) && <div className="cg-muted cb-where-line">{ui.colorBy === 'topic' && <i style={{ background: topicOf.get(selected.topic)!.color }} aria-hidden="true" />}<span>Topic: {topicOf.get(selected.topic)!.name}</span></div>}
              {tumorOf(selected) && (
                <div className="cb-tumor-line">
                  <i />
                  <span><b>{tumorOf(selected)!.confidence === 'likely' ? 'Likely' : 'Possibly'} harmful · {tumorOf(selected)!.kind}.</b> {tumorOf(selected)!.why}</span>
                </div>
              )}
              <div className="cg-meta tabular">
                {(selected.updated ?? selected.created) !== undefined ? `Updated ${dateText(selected.updated ?? selected.created)} · ` : ''}
                {dataIdx.degree.get(selected.id) ?? 0} {(dataIdx.degree.get(selected.id) ?? 0) === 1 ? 'link' : 'links'}, {dataIdx.inDegree.get(selected.id) ?? 0} of them pointing here
              </div>
              <div className="cg-panel-actions">
                <button className="cg-btn" onClick={() => onOpen?.(selected)}>Open</button>
                <button className="cg-btn" aria-pressed={ui.mode === 'local' && ui.center === selected.id} onClick={() => patch(ui.mode === 'local' && ui.center === selected.id ? { mode: 'global', status: '' } : { mode: 'local', center: selected.id })}>Around note</button>
                <button className="cg-btn" onClick={() => patch({ pathPicking: true, pathFrom: selected.id, path: null, status: `From "${selected.title}". Now pick the end note.` })}>Path from here</button>
              </div>
              {selectedSugg.length > 0 && <div className="cg-panel-h">Could link to</div>}
              {selectedSugg.map((s) => {
                const other = data.nodes.find((n) => n.id === (s.source === selected.id ? s.target : s.source))
                if (!other) return null
                return (
                  <div key={`${s.source}>${s.target}`} className="cg-sugg" onMouseEnter={() => setSuggHover(s)} onMouseLeave={() => setSuggHover(null)} onFocus={() => setSuggHover(s)} onBlur={() => setSuggHover(null)}>
                    <span className="cg-sugg-name" title={other.path}>{labelOf(other.id)}</span>
                    <span className="cg-muted tabular">{Math.round(s.score * 100)}%</span>
                    {onAcceptSuggestion && (
                      <button className="cg-btn" onClick={() => void accept(s)} aria-label={`Link ${labelOf(other.id)}`}>
                        Link
                      </button>
                    )}
                  </div>
                )
              })}
              {!selected.ghost && props.cardExtra?.(selected)}
            </aside>
          )}
          {list && (
            <aside className="cb-list" aria-label={`Notes: ${list.title}`}>
              <div className="cb-card-head">
                {list.colour && <i style={{ background: rgbCss(list.colour), boxShadow: `0 0 8px ${rgbCss(list.colour)}` }} />}
                <div className="cg-panel-title">{list.title}</div>
                <span className="cg-muted tabular">{list.total.toLocaleString()}</span>
                <button className="cg-x" aria-label="Close the list and show the whole brain" onClick={() => (list.kind === 'search' ? patch({ query: '', status: '' }) : clearFocus())}>×</button>
              </div>
              {list.sub && <div className="cg-muted cb-list-sub">{list.sub}</div>}
              <div className="cb-list-tools">
                <input className="cg-search cb-filter" type="search" placeholder="Filter this list" aria-label="Filter this list" value={listFilter} onChange={(e) => setListFilter(e.target.value)} />
                {list.sortable && (
                  <div className="cg-seg cb-sort" role="group" aria-label="Sort the list">
                    <button aria-pressed={ui.listSort === 'links'} onClick={() => patch({ listSort: 'links' })}>Links</button>
                    <button aria-pressed={ui.listSort === 'recent'} onClick={() => patch({ listSort: 'recent' })}>Recent</button>
                  </div>
                )}
              </div>
              <div
                className="cb-rows"
                onKeyDown={(e) => {
                  // Up and down step through the rows; the brain's own arrow keys are not used here.
                  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return
                  e.stopPropagation()
                  if (e.key === 'Enter') return
                  e.preventDefault()
                  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.cb-row')]
                  const at = rows.indexOf(document.activeElement as HTMLElement)
                  rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
                }}
              >
                {(() => {
                  let left = LIST_ROWS
                  const shownTotal = list.groups.reduce((t, g) => t + g.notes.length, 0)
                  return (
                    <>
                      {list.groups.map((g) => {
                        const rows = g.notes.slice(0, Math.max(0, left))
                        left -= rows.length
                        return (
                          <div key={g.head || 'all'}>
                            {g.head && <div className="cb-group">{g.head}</div>}
                            {rows.map((n, k) => (
                              <button
                                key={n.id}
                                className="cb-row"
                                aria-current={ui.selected === n.id || (list.kind === 'search' && !ui.selected && k === 0 && !listFilter) ? 'true' : undefined}
                                title={n.path}
                                onMouseEnter={() => showNode(drawnRef.current?.index.get(n.id) ?? -1, false)}
                                onFocus={() => showNode(drawnRef.current?.index.get(n.id) ?? -1, true)}
                                onClick={() => pickOrSelect(drawnRef.current?.index.get(n.id) ?? -1)}
                              >
                                <span>
                                  <b>{n.title}</b>
                                  <small>{folderText(n)}</small>
                                </span>
                                <em className="tabular" title="Links">{list.sortable && ui.listSort === 'recent' ? dateText(n.updated ?? n.created) || 'no date' : (dataIdx.degree.get(n.id) ?? 0).toLocaleString()}</em>
                              </button>
                            ))}
                          </div>
                        )
                      })}
                      {shownTotal === 0 && <div className="cg-muted cb-list-sub">{listFilter ? 'Nothing in this list matches the filter.' : 'No notes here yet.'}</div>}
                      {shownTotal > LIST_ROWS && <div className="cg-muted cb-list-sub">And {(shownTotal - LIST_ROWS).toLocaleString()} more. Filter the list to find one of them.</div>}
                    </>
                  )
                })()}
              </div>
            </aside>
          )}
        </div>
      )}

      <div className="cb-legend" aria-label="Legend" onMouseLeave={() => setLegendHover(null)}>
        <button className="cb-by" onClick={() => setViewOpen(true)} title="Change how the notes are coloured" aria-label={`Coloured by ${COLOUR_NAME[ui.colorBy]}. Change`}>
          <span>Coloured by</span>
          <b>{COLOUR_NAME[ui.colorBy]}</b>
          <ChevronDown aria-hidden="true" />
        </button>
        {legend.map((g) => {
          const open = !g.family || ui.family === g.family || g.rows.some(([k]) => k === ui.region)
          const total = g.rows.reduce((t, [k]) => t + (counts.per.get(k) ?? 0), 0)
          return (
            <div key={g.family || 'all'} className="cb-legend-group">
              {g.family && (
                <button
                  className="cb-chip cb-family"
                  aria-expanded={open}
                  aria-pressed={ui.family === g.family && !ui.region}
                  title={`Fly to ${g.family} and list its notes`}
                  onMouseEnter={() => setLegendHover(`family:${g.family}`)}
                  onFocus={() => setLegendHover(`family:${g.family}`)}
                  onBlur={() => setLegendHover(null)}
                  onClick={() => (ui.family === g.family && !ui.region ? clearFocus() : patch({ family: g.family as Family, region: '', mode: 'global', query: '', path: null, pathFrom: null, pathPicking: false, status: '' }))}
                >
                  <i style={{ background: rgbCss(familyColour(g.family as Family)), boxShadow: `0 0 8px ${rgbCss(familyColour(g.family as Family))}` }} />
                  <span>{g.family}</span>
                  <em className="tabular">{total}</em>
                  <b aria-hidden="true">{open ? '–' : '›'}</b>
                </button>
              )}
              {open && g.rows.map(([k, c]) => (
                <button
                  key={k}
                  className={`cb-chip ${g.family ? 'cb-sub' : ''}`}
                  aria-pressed={ui.colorBy === 'topic' ? ui.topic === k : ui.region === k}
                  onMouseEnter={() => setLegendHover(k)}
                  onFocus={() => setLegendHover(k)}
                  onBlur={() => setLegendHover(null)}
                  onClick={() => {
                    if (ui.colorBy === 'topic') {
                      if (k !== 'ghost' && k !== '(no topic)') patch({ topic: ui.topic === k ? '' : k, mark: '', region: '', family: '', mode: 'global', query: '', path: null, pathFrom: null, pathPicking: false, status: '' })
                    } else if (ui.colorBy === 'region' && k !== 'ghost' && k !== '(no region)') patch({ region: ui.region === k ? '' : k, family: (g.family || ui.family) as Family | '', topic: '', mark: '', mode: 'global', query: '', path: null, pathFrom: null, pathPicking: false, status: '' })
                  }}
                  title={ui.colorBy === 'region' ? props.lobeMeaning?.[k] ?? ruleFor(k === '(no region)' || k === 'ghost' ? undefined : k)?.anatomy ?? rowName(k) : ui.colorBy === 'topic' ? `${rowName(k)}: ${counts.per.get(k) ?? 0} notes. Click to show only these.` : k}
                >
                  <i data-shape={ui.colorBy === 'topic' ? topicOf.get(k)?.shape || undefined : undefined} style={{ background: rgbCss(c) }} />
                  <span>{rowName(k)}</span>
                  <em className="tabular">{counts.per.get(k) ?? ''}</em>
                </button>
              ))}
            </div>
          )
        })}
        {tumorItems.length > 0 && (
          <div className="cb-legend-group cb-legend-tumors">
            <button
              className="cb-chip"
              aria-pressed={ui.mark === 'tumors'}
              title="Notes the last look into a problem marked as suspects. Click to show only these."
              onClick={() => patch(ui.mark === 'tumors' ? { mark: '' } : { mark: 'tumors', topic: '', region: '', family: '', mode: 'global', query: '', path: null, pathFrom: null, pathPicking: false, status: '' })}
            >
              <i className="cb-tumor-dot" />
              <span>Harmful notes</span>
              <em className="tabular">{tumorItems.length}</em>
            </button>
          </div>
        )}
      </div>
      {/* The brain's own keys (arrows, Enter) are not meant while the hand is on the timeline. */}
      {props.dock && <div onKeyDown={(e) => e.key !== 'Escape' && e.stopPropagation()}>{props.dock}</div>}
      <div className="cg-sr" aria-live="polite">{ui.status}</div>
    </div>
  )
}
