// A live answer where nothing can live: in words that were copied, in a chat saved as a document, on the phone's page.
// The same figures as on screen, as a small table or plain lines, never the block's own code.
//   md     Markdown, for a saved chat
//   plain  words only, for pasting into a mail
//   phone  Markdown, with two fences of the phone page's own: ```bars (label, value, share) and ```pick (label, message, detail)
import { BLOCK_TYPES, formatValue, parseAppMeta, parseBlockCached, runCalc, asTyped, showCell, type Block } from './iui'
import { fenceBlock } from './iui-fit'
import { canDraw, nextOf, nextOnly, readArriving, readCut, severalBlocks, shownAt } from './iui-live'
import { sourceName } from './iui-from'

export type Still = 'md' | 'plain' | 'phone'
/** Longer tables end with how many rows are left out; the whole of it is in the chat. */
const ROWS: Record<Still, number> = { md: 500, plain: 60, phone: 30 }

const one = (s: unknown): string => String(s ?? '').replace(/\s+/g, ' ').trim()
const cell = (s: string): string => one(s).replace(/\|/g, '\\|')
const bold = (s: string, as: Still): string => (as === 'plain' ? s : `**${s.replace(/\*/g, '')}**`)

function table(head: string[], rows: string[][], as: Still): string {
  const some = rows.slice(0, ROWS[as])
  const rest = rows.length > some.length ? `\n\n${rows.length - some.length} more rows are in the chat.` : ''
  if (as === 'plain') {
    // Two columns read best as "January: €1,200"; more keep their names, so no line needs the one above it.
    const lines = some.map((r) => (head.length === 2 ? `${r[0]}: ${r[1]}` : `${r[0]}: ${r.slice(1).map((c, i) => (c ? `${head[i + 1] ? `${head[i + 1]} ` : ''}${c}` : '')).filter(Boolean).join(', ')}`))
    return lines.join('\n') + rest
  }
  return [`| ${head.map(cell).join(' | ')} |`, `|${head.map(() => ' --- |').join('')}`, ...some.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n') + rest
}

const fence = (name: string, lines: string[][]): string => `\`\`\`${name}\n${lines.map((l) => l.map((x) => one(x).replace(/`/g, '’')).join('\t')).join('\n')}\n\`\`\``

function body(b: Block, as: Still): string {
  switch (b.type) {
    case 'chart': {
      if (b.kind === 'scatter') return table(['', b.xLabel || 'x', b.yLabel || 'y'], b.series.flatMap((s) => (s.points || []).map((p) => [s.name, String(p[0]), String(p[1])])), as)
      const only = b.series.length === 1 ? b.series[0] : null
      const top = Math.max(0, ...(only?.data || []).map((v) => v ?? 0))
      if (as === 'phone' && only && canDraw(b) && b.x.length <= 31 && top > 0 && only.data.every((v) => v == null || v >= 0))
        return fence('bars', b.x.map((x, i) => [x, shownAt(b, 0, i), String(Math.round(((only.data[i] ?? 0) / top) * 1000) / 1000)]))
      return table([b.xLabel || '', ...b.series.map((s) => s.name)], b.x.map((x, i) => [x, ...b.series.map((_, j) => shownAt(b, j, i))]), as)
    }
    case 'table':
      return table(b.columns.map((c) => c.label), b.rows.map((r) => b.columns.map((c) => showCell(r[c.key], c))), as)
    case 'stats':
      return b.items.map((i) => `${as === 'plain' ? '' : '- '}${i.label}: ${bold(i.value, as)}${i.delta ? ` (${i.delta})` : ''}${i.hint ? `, ${i.hint}` : ''}`).join('\n')
    case 'compare':
      return b.options
        .map((o) => {
          const crit = (b.criteria || []).map((c, j) => `${c.name} ${o.scores?.[j] ?? (o.as?.[j] ? `“${o.as[j]}”` : 'no figure')}`)
          return [
            `${bold(o.name, as)}${o.pick ? ' (recommended)' : ''}${o.summary ? `: ${o.summary}` : ''}`,
            ...(crit.length ? [`- ${crit.join(', ')}${b.scale ? ` (of ${b.scale})` : ''}`] : []),
            ...o.pros.map((p) => `- For: ${p}`),
            ...o.cons.map((p) => `- Against: ${p}`),
          ].join('\n')
        })
        .join('\n\n')
    case 'steps':
      return b.items.map((s, i) => `${i + 1}. ${s.title}${s.status === 'done' ? ' (done)' : s.status === 'doing' ? ' (in progress)' : ''}${s.detail ? `: ${s.detail}` : ''}`).join('\n')
    case 'checklist':
      return b.items.map((i) => `- ${as === 'phone' ? (i.done ? '✓' : '○') : i.done ? '[x]' : '[ ]'} ${i.label}`).join('\n')
    case 'diagram': {
      const name = new Map(b.nodes.map((n) => [n.id, n.label]))
      const tied = new Set(b.edges.flatMap((e) => [e.from, e.to]))
      return [...b.edges.map((e) => `- ${name.get(e.from) || e.from} → ${name.get(e.to) || e.to}${e.label ? ` (${e.label})` : ''}`), ...b.nodes.filter((n) => !tied.has(n.id)).map((n) => `- ${n.label}`)].join('\n')
    }
    case 'tabs':
      return b.tabs.map((t) => `${bold(t.label, as)}\n\n${stillAnswer(t.content, as)}`).join('\n\n')
    case 'choices':
      if (as === 'phone' && !b.multiple) return fence('pick', b.options.map((o) => [o.label, `Chose: ${o.label}`, o.detail || '']))
      return b.options.map((o) => `- ${o.label}${o.detail ? `: ${o.detail}` : ''}`).join('\n')
    case 'form':
      return b.fields.map((f) => `- ${f.label}${f.options?.length ? `: ${f.options.map((o) => o.label).join(', ')}` : ''}`).join('\n') + (as === 'phone' ? '\n\nWrite your answers below, in any order.' : '')
    case 'calc': {
      const v = Object.fromEntries(b.inputs.map((i) => [i.name, i.default]))
      const r = runCalc(b, v)
      const inputs = b.inputs.map((i) => `${i.label} ${i.options?.find((o) => o.value === i.default)?.label ?? asTyped(i.default, i.unit)}`)
      return [`With ${inputs.join(', ')}:`, '', ...b.outputs.map((o, k) => `- ${o.label}: ${bold(Number.isFinite(r[k]) ? formatValue(r[k], o.format, o.unit, o.digits) : 'no answer', as)}`)].join('\n')
    }
  }
}

/** The words of a block as they stand where it cannot be used. Null when it cannot be read at all. */
export function stillBlock(source: string, as: Still, have?: (source: string) => string | null): string | null {
  const many = severalBlocks(source)
  if (many) return many.map((s) => stillBlock(s, as, have)).filter(Boolean).join('\n\n') || null
  let p = parseBlockCached(source)
  const from = p.ok ? p.block.from : p.from
  if (from?.file) {
    const read = have?.(source)
    const now = read ? parseBlockCached(read) : null
    if (now?.ok) p = now
  }
  const block = p.ok ? p.block : readCut(source, p.reason)
  if (!block) return from ? `${readArriving(source).title || 'Figures'}: from ${sourceName(from)}, shown in the chat.` : null
  const title = 'title' in block ? block.title : 'prompt' in block ? (block as { prompt?: string }).prompt : undefined
  const next = as === 'phone' && block.type === 'compare' ? block.options.map((o) => [`Go with ${o.name}`, `${block.title ? `${block.title}: ` : ''}let’s go with ${o.name}.`, '']) : []
  // One figure is a sentence of its own, as on screen.
  const named = title && !(block.type === 'stats' && block.items.length === 1)
  return [named ? bold(one(title), as) : '', body(block, as), from && as !== 'plain' ? `From ${sourceName(from)}.` : '', next.length ? fence('pick', next) : ''].filter(Boolean).join('\n\n')
}

/**
 * An answer with its live blocks as words. What cannot be read as a block stays as it is (`md`, `plain`); on the
 * phone it says where to find it. `have`: the block with the figures of the file it names, when they were read.
 */
export function stillAnswer(text: string, as: Still, have?: (source: string) => string | null): string {
  if (!/(`{3}|~{3})/.test(text)) return text
  const out: string[] = []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const open = /^\s{0,3}(`{3,}|~{3,})\s*([\w-]*)(.*)$/.exec(lines[i])
    if (!open) {
      out.push(lines[i])
      continue
    }
    let end = i + 1
    while (end < lines.length && !(lines[end].trim().startsWith(open[1]) && !lines[end].trim().slice(open[1].length).replace(/[`~]/g, ''))) end++
    const lang = open[2].toLowerCase()
    const src = lines.slice(i + 1, end).join('\n')
    const cut = end >= lines.length
    let said: string | null = null
    if (lang === 'app') {
      const { title } = parseAppMeta(open[3])
      said = as === 'phone' ? `${bold(title, as)}: open the chat on your computer to use it.` : as === 'md' ? `${bold(title, as)} (a small app in the chat)` : `[${title}]`
    } else if (lang === 'ui') {
      said = nextOnly(src) ? '' : cut && as === 'phone' ? readArriving(src).title || 'Working out a live answer' : stillBlock(src, as, have)
      if (said == null && as === 'phone') said = 'A live answer: open the chat on your computer to see it.'
    } else if (as !== 'md' && !cut) {
      const block = fenceBlock(lang, src, BLOCK_TYPES)
      said = block ? stillBlock(block, as, have) : null
    }
    if (said == null) out.push(...lines.slice(i, end + 1))
    else {
      if (out.length && out[out.length - 1].trim()) out.push('')
      out.push(said)
      if (lines[end + 1]?.trim()) out.push('')
    }
    i = end
  }
  const next = as === 'phone' ? nextOf(text) : []
  if (next.length) out.push('', fence('pick', next.map((n) => [n, n, ''])))
  return out.join('\n')
}
