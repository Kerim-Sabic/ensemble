import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Search } from 'lucide-react'
import { num, showCell, type Cell, type TableBlock, type TableColumn } from '@shared/iui'
import { cn } from '@/lib/util'
import { tableCsv, fileName, toTsv } from '@shared/iui-live'
import { copyText, Do, Foot, Notes, saveFile, Sheet, Take, Writing } from './kit'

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

/** From here on a table is something to work with elsewhere, so its file is one press away. */
const LONG = 8

export function Table({ block, notes, arriving }: { block: TableBlock; notes?: string[]; arriving?: boolean }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null)
  const [query, setQuery] = useState('')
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

  const save = (): void => saveFile(fileName(block.title, 'csv'), new Blob(['\ufeff' + tableCsv(block, rows)], { type: 'text/csv' }))
  const cycle = (key: string): void =>
    setSort((s) => (!s || s.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null))

  return (
    <Sheet
      title={block.title}
      label="Table"
      aside={
        !arriving && (
          <span data-nopic className="flex items-center gap-1">
            {block.filter && (
              <label className="flex h-7 w-[170px] items-center gap-1.5 rounded-[8px] bg-surface-2 px-2 shadow-[inset_0_0_0_1px_var(--line)] focus-within:shadow-[inset_0_0_0_1px_var(--line-2),0_0_0_3px_color-mix(in_oklab,var(--link)_18%,transparent)]">
                <Search className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a row" aria-label="Show only rows with these words" className="min-w-0 flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-ink-3" />
              </label>
            )}
            <Take
              what={block.title || 'this table'}
              items={[
                { label: query ? 'Copy the rows shown' : 'Copy the table', run: () => void copyText(toTsv(tableCsv(block, rows)), 'Copied. Paste into a sheet or a message.') },
                { label: query ? 'Save the rows shown (CSV)' : 'Save as CSV', save: true, run: save },
              ]}
            />
          </span>
        )
      }
    >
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
      {arriving ? (
        <Foot>
          <span role="status">
            <Writing kind="table" />
          </span>
        </Foot>
      ) : (
        <>
          {block.rows.length >= LONG && (
            <Foot action={<span data-nopic><Do onClick={save} title="Opens in Excel, Numbers or Sheets">Save as a file</Do></span>}>{query ? `${rows.length} of ${block.rows.length} rows` : `${block.rows.length} rows`}</Foot>
          )}
          <Notes facts={[query && block.rows.length < LONG ? `${rows.length} of ${block.rows.length} rows` : undefined, ...(notes || [])]} />
        </>
      )}
    </Sheet>
  )
}
