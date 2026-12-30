// Where a ```ui or ```app fence in any Markdown becomes a live block. Parsed once per text,
// drawn only when it comes near the view, guarded so a bad block shows its source instead.
import './iui.css'
import { memo, useMemo, type ReactNode } from 'react'
import { APP_LIMITS, isWholePage, parseAppMeta, parseBlockCached, type Block, type ChartBlock } from '@shared/iui'
import { readArriving } from '@shared/iui-live'
import { ChartSheet } from './Chart'
import { Compare } from './Compare'
import { Table } from './Table'
import { Checklist, Stats, Steps, Tabs } from './Bits'
import { Choices, Form } from './Interactive'
import { Calc } from './Calc'
import { Diagram } from './Diagram'
import { AppFrame } from './AppFrame'
import { Fallback, Guard, useNear, Waiting } from './kit'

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

/**
 * A ```ui fence. `open`: it is still being written. The block is the same one before and after its last word
 * arrives: what is already there stays where it is, and only what was still coming changes.
 */
export const UiFence = memo(function UiFence({ source, open }: { source: string; open?: boolean }) {
  const coming = useMemo(() => (open ? readArriving(source) : null), [open, source])
  const parsed = coming ? null : parseBlockCached(source)
  if (parsed && !parsed.ok) return <Fallback source={source} lang="ui" reason={parsed.reason} />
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
