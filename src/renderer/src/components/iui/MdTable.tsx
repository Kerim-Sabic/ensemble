// Ordinary Markdown, upgraded where there is no doubt about what it is: any table becomes
// sortable, with numbers set right, one with a label column and number columns can be
// flipped to a chart, and one that holds options can be chosen from (Choose.tsx). A task list
// ([ ] and [x]) becomes tickable. It still looks like plain Markdown until touched, so it works
// for any model, whether or not it writes Live answer blocks.
import { Children, createContext, isValidElement, useContext, useMemo, type CSSProperties, type ReactElement, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, BarChart3, Check, Scale, Table2 } from 'lucide-react'
import { mixedWords, openWords, readNumbers, type ChartBlock, type Format } from '@shared/iui'
import { aboutChoosing, readChoice } from '@shared/iui-choose'
import { tableKey } from '@shared/iui-live'
import { cn } from '@/lib/util'
import { ChartPlot } from './Chart'
import { ChooseStart, ChooseTable, useAboutChoosing, useChooseKeys, useChoosing } from './Choose'
import { hash, IuiContext, useKeepKey, useKept, useLook, WholeText } from './kit'

type El = ReactElement<{ children?: ReactNode; style?: CSSProperties; className?: string }>

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement(node)) return textOf((node as El).props.children)
  return ''
}

const elements = (n: ReactNode): El[] => Children.toArray(n).filter(isValidElement) as El[]

/** A cell that says "nothing here" rather than a value. */
const EMPTY = /^(|-|–|—|n\/a|na|none|null|\?)$/i
const YEAR = /^(19|20)\d{2}$/
const TIME = /^((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(\s+'?\d{2,4})?|q[1-4](\s+'?\d{2,4})?|(19|20)\d{2}([-/]\d{1,2}([-/]\d{1,2})?)?|w(eek)?\s?\d{1,2}|(mon|tue|wed|thu|fri|sat|sun)[a-z]*|h[12](\s+\d{2,4})?|\d{1,2}:\d{2})$/i

/** `n`: each cell as a number. `unsure`: why the column has no order and no drawing: its cells can be read two ways. */
type Col = { label: string; numeric: boolean; format: Format; unit?: string; top: number; n: (number | null)[]; unsure?: string }

/** What a column holds, from its cells alone. */
function columnOf(label: string, cells: string[], first: boolean): Col {
  const vals = cells.map((c) => c.trim()).filter((c) => !EMPTY.test(c))
  const read = readNumbers(cells.map((c) => (EMPTY.test(c.trim()) ? null : c.trim())))
  const nums = read.n.filter((n) => n != null)
  const open = read.as.filter((v, i): v is string => !!v && read.unsure[i])
  const unsure = open.length > 0 && open.length + nums.length === vals.length ? `Cannot be sorted: ${openWords(open)}` : undefined
  // Euros beside dollars have no order and no common scale.
  if (read.mixed && cells.filter((c) => readNumbers([c.trim()]).n[0] != null).length * 2 >= vals.length) return { label, numeric: false, format: 'text', top: 0, n: read.n, unsure: `Cannot be sorted: the values are ${mixedWords(read.mixed)}` }
  // A first column of years is the row labels, not figures.
  const numeric = vals.length > 0 && nums.length === vals.length && !(first && vals.every((v) => YEAR.test(v)))
  const format: Format = !numeric ? 'text' : read.money ? 'money' : vals.every((v) => /%\s*$/.test(v)) ? 'percent' : 'number'
  return { label, numeric, format, unit: read.money || read.unit, top: numeric ? Math.max(...nums.map((n) => Math.abs(n))) : 0, n: read.n, unsure }
}

/** What stands in a cell, fit to stand in a button: a link inside one could not be followed, so its words are enough. */
function inButton(node: ReactNode): ReactNode {
  const linked = (n: ReactNode): boolean => (Array.isArray(n) ? n.some(linked) : isValidElement(n) && ('href' in (n.props as object) || linked((n as El).props.children)))
  return linked(node) ? textOf(node) : node
}

/** `at` and `end`: where the table stands in the stretch of text being drawn. */
export function MdTable({ children, at = 0, end = 0 }: { children?: ReactNode; at?: number; end?: number }) {
  const parts = elements(children)
  const head = parts.find((p) => p.type === 'thead')
  const body = parts.find((p) => p.type === 'tbody')
  const headRow = head ? elements(head.props.children)[0] : undefined
  const headCells = headRow ? elements(headRow.props.children) : []
  const rows = body ? elements(body.props.children) : []
  const cells = rows.map((r) => elements(r.props.children))
  const texts = cells.map((r) => r.map((c) => textOf(c.props.children)))
  const labels = headCells.map((c) => textOf(c.props.children).trim())
  const key = tableKey(labels, texts)
  const cols = useMemo(() => labels.map((l, j) => columnOf(l, texts.map((r) => r[j] ?? ''), j === 0)), [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Which table of the message this is: its heading, and how many with the same one stand before it. What is
  // written before or after it may change; how it is being looked at stays with it.
  const whole = useContext(WholeText)
  const { msg } = useContext(IuiContext)
  const from = whole.from + at
  const to = whole.from + end
  const place = useMemo(() => {
    const line = whole.text.slice(from).split('\n', 1)[0].trim()
    return `t${line ? whole.text.slice(0, from).split(line).length - 1 : 0}`
  }, [whole.text, from])
  const lookKey = useKeepKey('table', labels.join('|'), place)
  const [sorted, setSort] = useLook<{ col: number; dir: 1 | -1 } | null>(`${lookKey}:sort`, null)
  const [chart, setChart] = useLook(`${lookKey}:chart`, false)
  const [only, setOnly] = useLook(`${lookKey}:only`, '')
  // A column that is gone, or has no order any more, sorts nothing.
  const sort = sorted && cols[sorted.col] && !cols[sorted.col].unsure ? sorted : null

  // A chart needs a label column first and at least one column of figures, and a few rows.
  const figures = cols.map((c, j) => (j > 0 && c.numeric ? j : -1)).filter((j) => j > 0)
  const chartable = cols.length >= 2 && !cols[0].numeric && figures.length > 0 && rows.length >= 2 && rows.length <= 200
  // Columns that can share one axis go together: the same kind of figure, of a similar size.
  // Each group is one chart; with more than one group, the reader picks.
  const groups: number[][] = []
  for (const j of figures) {
    const g = groups.find((g) => cols[g[0]].format === cols[j].format && cols[g[0]].unit === cols[j].unit && Math.max(cols[g[0]].top, cols[j].top) <= 20 * Math.max(1e-9, Math.min(cols[g[0]].top, cols[j].top)))
    if (g) g.push(j)
    else groups.push([j])
  }
  const nameOf = (g: number[]): string => g.map((j) => cols[j].label).join(' and ')
  // Picked by what it shows, not by its place: figures that change may sort the columns into other groups.
  const shown = groups.find((g) => nameOf(g) === only) || groups[0] || []

  const block = useMemo<ChartBlock | null>(() => {
    if (!chart || !chartable) return null
    const x = texts.map((r) => (r[0] ?? '').trim())
    const time = x.length >= 3 && x.every((v) => TIME.test(v.replace(/\*\*/g, '')))
    const c0 = cols[shown[0]]
    return {
      type: 'chart',
      kind: time ? 'line' : 'bar',
      x,
      series: shown.map((j) => ({ name: cols[j].label || `Column ${j + 1}`, data: texts.map((_, i) => cols[j].n[i]) })),
      format: c0.format === 'text' ? 'number' : c0.format,
      unit: c0.unit,
    }
  }, [chart, chartable, key, shown.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const order = useMemo(() => {
    const idx = rows.map((_, i) => i)
    if (!sort) return idx
    const c = cols[sort.col]
    const val = (i: number): string => (texts[i][sort.col] ?? '').trim()
    return idx.sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (EMPTY.test(x) || EMPTY.test(y)) return EMPTY.test(x) === EMPTY.test(y) ? 0 : EMPTY.test(x) ? 1 : -1
      if (c.numeric) return ((c.n[a] as number) - (c.n[b] as number)) * sort.dir
      return x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) * sort.dir
    })
  }, [sort, key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Options to choose from: only in an agent's reply, and once the table itself has been written to its end.
  const written = !whole.streaming || !!whole.text.slice(to).trim()
  const choice = useMemo(() => (msg && written ? readChoice(labels, texts) : null), [key, msg, written]) // eslint-disable-line react-hooks/exhaustive-deps
  const about = useAboutChoosing(aboutChoosing, from, to, !!choice && !choice.plain)
  const ch = useChoosing(choice, place)
  const keys = useChooseKeys(ch)

  // Not the shape of a table we understand: leave it exactly as it was.
  if (!headCells.length) return <table>{children}</table>

  const align = (j: number, style?: CSSProperties): CSSProperties | undefined => (style?.textAlign ? style : cols[j]?.numeric || cols[j]?.unsure ? { ...style, textAlign: 'right' } : style)
  const cycle = (j: number): void => setSort(() => (!sort || sort.col !== j ? { col: j, dir: 1 } : sort.dir === 1 ? { col: j, dir: -1 } : null))

  if (ch?.open) return <ChooseTable ch={ch} keys={keys} head={headCells.map((h) => h.props.children)} cells={cells.map((r) => r.map((d) => d.props.children))} order={order} plain={inButton} styleOf={(i, j) => (i < 0 ? headCells[j] : cells[i][j])?.props.style} />

  const quiet = !!ch && !ch.c.plain && !about && !ch.p.on.length && ch.p.mine == null
  const tool = 'flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] font-medium text-ink-3 transition-[opacity,color,background] hover:bg-hover hover:text-ink focus-visible:opacity-100'
  const tools = (chartable || quiet) && (
    <div className={cn('absolute right-0 flex', block ? 'top-0' : 'top-[5px]')}>
      {quiet && !block && (
        <button type="button" data-choose onClick={keys.open} title="Help me choose" aria-label="Help me choose" className={cn(tool, 'opacity-50 group-hover/t:opacity-100')}>
          <Scale className="size-3.5" aria-hidden />
        </button>
      )}
      {chartable && (
        <button
          type="button"
          onClick={() => setChart((c) => !c)}
          aria-pressed={chart}
          title={chart ? 'Show as a table' : 'Show as a chart'}
          aria-label={chart ? 'Show as a table' : 'Show as a chart'}
          className={cn(tool, chart ? 'opacity-100' : 'opacity-50 group-hover/t:opacity-100')}
        >
          {chart ? <Table2 className="size-3.5" /> : <BarChart3 className="size-3.5" />}
          {chart ? 'Table' : <span className="sr-only">Chart</span>}
        </button>
      )}
    </div>
  )

  if (block) {
    return (
      <div className="iui group/t relative my-[0.9em] max-w-full">
        <div className="mb-1 flex min-h-6 flex-wrap items-center gap-1 pr-16">
          {groups.length > 1
            ? groups.map((g) => (
                <button
                  key={g.join()}
                  onClick={() => setOnly(nameOf(g))}
                  aria-pressed={shown === g}
                  className={cn('h-6 rounded-[6px] px-2 text-[11.5px] font-medium transition-colors', shown === g ? 'bg-hover text-ink' : 'text-ink-3 hover:text-ink')}
                >
                  {nameOf(g)}
                </button>
              ))
            : shown.length === 1 && <span className="text-[11.5px] font-medium text-ink-3">{cols[shown[0]].label}</span>}
        </div>
        {tools}
        <ChartPlot block={block} />
      </div>
    )
  }

  return (
    <div ref={keys.ref} className="my-[0.9em] w-fit max-w-full">
      <div className="group/t relative">
        <table style={{ margin: 0 }}>
          <thead>
            <tr>
              {headCells.map((c, j) => {
                const on = sort?.col === j
                const Icon = on && sort!.dir === -1 ? ArrowDown : ArrowUp
                const last = j === headCells.length - 1
                return (
                  <th key={j} style={{ ...align(j, c.props.style), ...(last && tools ? { paddingRight: chartable && quiet ? 60 : 34 } : null) }} title={cols[j]?.unsure} aria-sort={on ? (sort!.dir === 1 ? 'ascending' : 'descending') : rows.length > 1 && !cols[j]?.unsure ? 'none' : undefined}>
                    {rows.length > 1 && !cols[j]?.unsure ? (
                      <button onClick={() => cycle(j)} className={cn('group/s inline-flex items-center gap-1 font-[inherit] text-[length:inherit] hover:text-ink', on && 'text-ink', cols[j]?.numeric && 'flex-row-reverse')}>
                        {c.props.children}
                        <Icon className={cn('size-3 shrink-0', on ? 'opacity-80' : 'opacity-0 group-hover/s:opacity-40')} aria-hidden />
                      </button>
                    ) : (
                      c.props.children
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {order.map((i) => (
              <tr key={i}>
                {cells[i].map((c, j) => (
                  <td key={j} style={align(j, c.props.style)} className={cols[j]?.numeric ? 'tabular' : undefined}>
                    {c.props.children}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {tools}
      </div>
      {ch && !quiet && <ChooseStart ch={ch} onOpen={keys.open} />}
    </div>
  )
}

/** The text a task list lives in, so a tick is remembered (keep.ts). */
export const TaskScope = createContext('')

/** A [ ] or [x] in a task list, tickable. A tick is for the reader; nothing is sent. */
export function TaskBox({ checked, at }: { checked?: boolean; at: number }) {
  const scope = useContext(TaskScope)
  const [on, setOn] = useKept<boolean>(useKeepKey(`task${at}`, scope), !!checked)
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={on ? 'Done' : 'Not done'}
      onClick={() => setOn((v) => !v)}
      className={cn(
        'relative top-[2px] mr-2 inline-flex size-[15px] items-center justify-center rounded-[4px] align-baseline transition-colors',
        on ? 'bg-ink text-inverse' : 'shadow-[inset_0_0_0_1.25px_var(--ink-4)] hover:shadow-[inset_0_0_0_1.25px_var(--ink-3)]',
      )}
    >
      {on && <Check className="size-[11px]" strokeWidth={3} />}
    </button>
  )
}

export const scopeOf = (text: string): string => hash(text)
