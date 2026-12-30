import { useContext, useMemo } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Scale, Search } from 'lucide-react'
import { num, showCell, type Cell, type TableBlock, type TableColumn } from '@shared/iui'
import { cn } from '@/lib/util'
import { aboutChoosing, readChoice } from '@shared/iui-choose'
import { tableCsv, fileName, toTsv } from '@shared/iui-live'
import { ChooseStart, ChooseTable, useAboutChoosing, useChooseKeys, useChoosing } from './Choose'
import { copyText, Foot, IuiContext, Notes, saveFile, Sheet, Take, useKeepKey, useLook, Writing } from './kit'

const show = showCell
/** A column whose cells cannot be put in order: they can be read two ways, or are in different currencies. */
const noOrder = (c: TableColumn): boolean => !!c.unsure || !!c.mixed

function compare(a: Cell, b: Cell, c: TableColumn): number {
  const empty = (v: Cell): boolean => v == null || v === ''
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1
  if (c.format !== 'text') {
    const x = typeof a === 'number' ? a : num(a)
    const y = typeof b === 'number' ? b : num(b)
    if (x != null && y != null) return x - y
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' })
}

export function Table({ block, notes, arriving }: { block: TableBlock; notes?: string[]; arriving?: boolean }) {
  const look = useKeepKey('table', block.columns.map((c) => c.label).join('|'))
  const [sort, setSort] = useLook<{ key: string; dir: 1 | -1 } | null>(`${look}:sort`, null)
  const [query, setQuery] = useLook(`${look}:query`, '')
  const rows = useMemo(() => {
    let out = block.rows
    const q = query.trim().toLowerCase()
    if (q) out = out.filter((r) => block.columns.some((c) => show(r[c.key], c).toLowerCase().includes(q)))
    if (sort) {
      const c = block.columns.find((x) => x.key === sort.key)
      if (c) out = [...out].sort((a, b) => compare(a[c.key], b[c.key], c) * sort.dir)
    }
    return out
  }, [block, sort, query])

  // The same as under an ordinary table: options in it can be chosen from.
  const { msg } = useContext(IuiContext)
  const shown = useMemo(() => block.rows.map((r) => block.columns.map((c) => show(r[c.key], c))), [block])
  const choice = useMemo(() => (msg && !arriving ? readChoice(block.columns.map((c) => c.label), shown) : null), [msg, arriving, block, shown])
  const about = useAboutChoosing(aboutChoosing, 0, 0, !!choice && !choice.plain) || (!!choice && aboutChoosing(block.title || ''))
  const ch = useChoosing(choice, 'ui')
  const keys = useChooseKeys(ch)
  const quiet = !!ch && !ch.open && !ch.c.plain && !about && !ch.p.on.length && ch.p.mine == null

  const cycle = (key: string): void =>
    setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null))

  return (
    <Sheet
      title={block.title}
      label="Table"
      aside={
        !arriving && (
          <span data-nopic className="flex items-center gap-1">
            {quiet && (
              <button type="button" data-choose onClick={keys.open} title="Help me choose" aria-label="Help me choose" className="flex size-7 items-center justify-center rounded-[7px] text-ink-3 transition-colors hover:bg-hover hover:text-ink">
                <Scale className="size-3.5" aria-hidden />
              </button>
            )}
            {block.filter && !ch?.open && (
              <label className="flex h-7 w-[170px] items-center gap-1.5 rounded-[8px] bg-surface-2 px-2 shadow-[inset_0_0_0_1px_var(--line)] focus-within:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--link)_18%,transparent)]">
                <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a row" aria-label="Show only rows with these words" className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-ink-3" />
              </label>
            )}
            <Take
              what={block.title || 'this table'}
              items={[
                { label: query ? 'Copy the rows shown' : 'Copy the table', run: () => void copyText(toTsv(tableCsv(block, rows)), 'Copied. Paste into a sheet or a message.') },
                { label: query ? 'Save the rows shown (CSV)' : 'Save as CSV', save: true, run: () => saveFile(fileName(block.title, 'csv'), new Blob(['\ufeff' + tableCsv(block, rows)], { type: 'text/csv' })) },
              ]}
            />
          </span>
        )
      }
    >
      {ch?.open ? (
        <ChooseTable ch={ch} keys={keys} head={block.columns.map((c) => c.label)} cells={shown} order={block.rows.map((_, i) => i)} styleOf={(_, j) => ({ textAlign: ch.c.by === 'column' ? undefined : block.columns[j].align })} />
      ) : (
        <div ref={keys.ref}>
          <div className="max-h-[440px] overflow-auto">
            <table>
              <thead>
                <tr>
                  {block.columns.map((c) => {
                    const on = sort?.key === c.key
                    const Icon = on ? (sort!.dir === 1 ? ArrowUp : ArrowDown) : ChevronsUpDown
                    return (
                      <th key={c.key} style={{ textAlign: c.align }} aria-sort={on ? (sort!.dir === 1 ? 'ascending' : 'descending') : block.sortable && !noOrder(c) ? 'none' : undefined}>
                        {block.sortable && !arriving && !noOrder(c) ? (
                          <button
                            onClick={() => cycle(c.key)}
                            className={cn('group/s -mx-1 inline-flex items-center gap-1 rounded-[5px] px-1 hover:text-ink', on && 'text-ink', c.align === 'right' && 'flex-row-reverse')}
                          >
                            {c.label}
                            <Icon className={cn('size-3 shrink-0', on ? 'opacity-90' : 'opacity-0 group-hover/s:opacity-60 group-focus-visible/s:opacity-60')} aria-hidden />
                          </button>
                        ) : (
                          c.label
                        )}
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {block.columns.map((c, j) => (
                      <td key={c.key} className={cn((c.format !== 'text' || noOrder(c)) && 'tabular', j === 0 ? 'font-medium text-ink' : 'text-ink-2', 'max-w-[360px]')} style={{ textAlign: c.align }}>
                        {show(r[c.key], c) || (!arriving && <span className="text-[12px] font-normal text-ink-3">not given</span>)}
                      </td>
                    ))}
                  </tr>
                ))}
                {!rows.length && (
                  <tr>
                    <td colSpan={block.columns.length} className="py-6 text-center text-ink-3">
                      {query ? 'No rows match' : 'No rows'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {ch && !quiet && <ChooseStart ch={ch} onOpen={keys.open} />}
        </div>
      )}
      {arriving ? (
        <Foot>
          <span role="status">
            <Writing kind="table" />
          </span>
        </Foot>
      ) : (
        <Notes facts={[query ? `${rows.length} of ${block.rows.length} rows` : block.rows.length > 12 ? `${block.rows.length} rows` : undefined, ...(notes || [])]} />
      )}
    </Sheet>
  )
}
