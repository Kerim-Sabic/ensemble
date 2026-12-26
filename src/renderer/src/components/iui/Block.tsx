// Where a ```ui or ```app fence in any Markdown becomes a live block. Parsed once per text,
// drawn only when it comes near the view, guarded so a bad block shows its source instead.
import './iui.css'
import { memo, useCallback, useContext, useMemo, type ReactNode } from 'react'
import { APP_LIMITS, isWholePage, parseAppMeta, looseJson, parseBlockCached, strings, type Block, type ChartBlock } from '@shared/iui'
import { readArriving, readCut, severalBlocks } from '@shared/iui-live'
import { ChartSheet } from './Chart'
import { Compare } from './Compare'
import { Table } from './Table'
import { Checklist, Stats, Steps, Tabs } from './Bits'
import { Choices, Form } from './Interactive'
import { Calc } from './Calc'
import { Diagram } from './Diagram'
import { AppFrame } from './AppFrame'
import { Living, Sourced } from './Living'
import { Next } from './Next'
import { Fallback, Guard, Notes, PlaceContext, useNear, Waiting } from './kit'

export const IUI_LANGS = new Set(['ui', 'app'])

// Room kept for a block far from the view, until it is drawn.
const HEIGHT: Record<string, number> = { chart: 370, table: 240, stats: 120, compare: 330, steps: 190, diagram: 220, tabs: 180, checklist: 150, choices: 170, form: 340, calc: 300 }

/** `arriving`: the block is still being written, and `b` holds only what has fully arrived. */
function draw(b: Block, source: string, notes: string[], arriving?: boolean): ReactNode {
  switch (b.type) {
    case 'chart':
      return <ChartSheet block={b} notes={notes} arriving={arriving} />
    case 'table':
      return <Table block={b} notes={notes} arriving={arriving} />
    case 'stats':
      return <Stats block={b} arriving={arriving} />
    case 'compare':
      return <Compare block={b} source={source} notes={notes} arriving={arriving} />
    case 'steps':
      return <Steps block={b} arriving={arriving} />
    case 'diagram':
      return <Diagram block={b} notes={notes} />
    case 'tabs':
      return <Tabs block={b} />
    case 'checklist':
      return <Checklist block={b} source={source} arriving={arriving} />
    case 'choices':
      return <Choices block={b} source={source} arriving={arriving} />
    case 'form':
      return <Form block={b} source={source} arriving={arriving} />
    case 'calc':
      return <Calc block={b} source={source} notes={notes} />
  }
}

function Lazy({ height, now, children }: { height: number; now?: boolean; children: ReactNode }) {
  const [ref, near] = useNear<HTMLDivElement>(700)
  if (near || now) return <>{children}</>
  return <div ref={ref} className="my-3" style={{ height }} aria-hidden />
}

const titleOf = (b: Block): string | undefined => ('title' in b ? b.title : 'prompt' in b ? (b as { prompt?: string }).prompt : undefined)

/** The next steps of a block whose figures are read from a file: they are in its words, whether or not the file could be read. */
function NextOf({ source }: { source: string }) {
  const say = useMemo(() => {
    try {
      return strings((looseJson(source) as { next?: unknown }).next).map((t) => t.trim().slice(0, 160)).filter(Boolean).slice(0, 3)
    } catch {
      return []
    }
  }, [source])
  return say.length ? <Next say={say} source={source} /> : null
}

/**
 * A ```ui fence. `open`: it is still being written. The block is the same one before and after its last word
 * arrives: what is already there stays where it is, and only what was still coming changes.
 */
export const UiFence = memo(function UiFence({ source, open }: { source: string; open?: boolean }) {
  const coming = useMemo(() => (open ? readArriving(source) : null), [open, source])
  const many = useMemo(() => (open ? null : severalBlocks(source)), [open, source])
  const place = useContext(PlaceContext)
  // The words a block goes by when its figures come from a file: its own, whatever the file says today.
  const filled = useCallback((now: string) => {
    const r = parseBlockCached(now)
    return r.ok ? draw(r.block, source, r.notes) : <Fallback source={now} lang="ui" reason={r.reason} />
  }, [source])
  if (many)
    return many.map((one, i) => (
      <PlaceContext.Provider key={i} value={`${place}.${i}`}>
        <UiFence source={one} />
      </PlaceContext.Provider>
    ))
  const parsed = coming ? null : parseBlockCached(source)
  const from = parsed && (parsed.ok ? parsed.block.from : parsed.from)
  if (parsed && from?.file) {
    const [type, title] = parsed.ok ? [parsed.block.type, titleOf(parsed.block)] : [readArriving(source).type, readArriving(source).title]
    return (
      <Guard source={source} lang="ui">
        <Lazy height={HEIGHT[type || ''] || 160}>
          <Living source={source} from={from} title={title}>{filled}</Living>
          <NextOf source={source} />
        </Lazy>
      </Guard>
    )
  }
  if (parsed && !parsed.ok) {
    const cut = readCut(source, parsed.reason)
    if (!cut) return <Fallback source={source} lang="ui" reason={parsed.reason} />
    return (
      <Guard source={source} lang="ui">
        <Lazy height={HEIGHT[cut.type] || 160}>
          {draw(cut, source, [])}
          <Notes facts={['This was cut off before it was finished, so only what arrived is shown']} />
        </Lazy>
      </Guard>
    )
  }
  const block = parsed ? parsed.block : coming!.block
  const type = block?.type || coming?.type
  return (
    <Guard source={source} lang="ui">
      <Lazy height={HEIGHT[type || ''] || 160} now={!!open}>
        {type === 'chart' ? (
          <ChartSheet block={block as ChartBlock | undefined} notes={parsed?.notes} arriving={!!open} title={coming?.title} />
        ) : block ? (
          draw(block, source, parsed?.notes || [], open)
        ) : (
          <Waiting kind={type} title={coming?.title} />
        )}
        {parsed && from && <Sourced from={from} title={titleOf(parsed.block)} />}
        {parsed?.block.next && <Next say={parsed.block.next} source={source} />}
      </Lazy>
    </Guard>
  )
})

/** A ```app fence: a mini app in the locked box. */
export const AppFence = memo(function AppFence({ source, meta, open }: { source: string; meta?: string; open?: boolean }) {
  const m = parseAppMeta(meta)
  if (open) return <Waiting kind="app" title={m.title === 'Mini app' ? undefined : m.title} />
  if (!/<[a-z!]/i.test(source)) return <Fallback source={source} lang="app" reason="it holds no HTML" />
  const given = /height\s*=/.test(meta || '')
  // A complete page keeps a set height and scrolls inside; a fragment grows to fit what it shows.
  const whole = isWholePage(source)
  return (
    <Guard source={source} lang="app">
      <AppFrame html={source} title={m.title} height={given || !whole ? m.height : APP_LIMITS.pageHeight} fixedHeight={given || whole} />
    </Guard>
  )
})
