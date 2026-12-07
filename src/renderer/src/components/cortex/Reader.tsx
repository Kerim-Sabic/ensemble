import { Children, isValidElement, memo, useEffect, useMemo, useState, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { AlertTriangle, CircleCheck, Flag, Hourglass, Info, Lightbulb, OctagonAlert, Quote } from 'lucide-react'
import type { CortexFlag, CortexNote, CortexSourceRef } from '@shared/cortex-types'
import { api, cn } from '@/lib/util'
import { readable, slug, splitFrontmatter } from './readerText'
import { usePeek } from './Peek'

const assetCache = new Map<string, Promise<string | null>>()
export function assetUrl(ref: string, from: string): Promise<string | null> {
  const k = `${from}\n${ref}`
  let p = assetCache.get(k)
  if (!p) {
    p = api.cortexAsset(ref, from).then((a) => a?.url ?? null, () => null)
    assetCache.set(k, p)
  }
  return p
}
export const forgetAssets = (): void => assetCache.clear()

function useAsset(ref: string | null, from: string): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    setUrl(undefined)
    if (ref) void assetUrl(ref, from).then((u) => live && setUrl(u))
    return () => {
      live = false
    }
  }, [ref, from])
  return url
}

export function SourceBadge({ s, href }: { s: Pick<CortexSourceRef, 'kind' | 'who' | 'date'>; href?: string }) {
  const mark =
    s.kind === 'primary' ? (
      <span className="size-[7px] shrink-0 rounded-[2px] bg-ok" />
    ) : s.kind === 'secondary' ? (
      <span className="size-[7px] shrink-0 rounded-[2px] bg-[linear-gradient(90deg,var(--warn)_50%,transparent_50%)] shadow-[inset_0_0_0_1.25px_var(--warn)]" />
    ) : (
      <span className="size-[7px] shrink-0 rounded-[2px] shadow-[inset_0_0_0_1.25px_var(--bad)]" />
    )
  const label = s.kind === 'primary' ? 'Primary source' : s.kind === 'secondary' ? 'Secondary source' : 'Unverified'
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault()
        if (href) void api.openExternal(href)
      }}
      title={`${label}${s.date ? `, read ${s.date}` : ''}. ${href || ''}`}
      className="mr-1 inline-flex items-center gap-1.5 align-baseline text-[11.5px] leading-none whitespace-nowrap !text-ink-2 hover:!text-ink"
    >
      {mark}
      <span className="tabular">{s.who}</span>
      {s.date && <span className="tabular text-ink-3">· {s.date}</span>}
    </a>
  )
}

const FLAG_ICON: Record<CortexFlag['kind'], ReactNode> = {
  superseded: <Flag className="size-3" strokeWidth={2} />,
  expiring: <Hourglass className="size-3" strokeWidth={2} />,
  expired: <Hourglass className="size-3" strokeWidth={2} />,
  contested: <AlertTriangle className="size-3" strokeWidth={2} />,
  unsourced: <Info className="size-3" strokeWidth={2} />,
  stale: <Hourglass className="size-3" strokeWidth={2} />,
}
export function FlagChip({ f }: { f: CortexFlag }) {
  const bad = f.kind === 'contested' || f.kind === 'expired'
  return (
    <span title={f.detail} className={cn('ml-1 inline-flex h-[19px] items-center gap-1 rounded-full px-2 align-middle text-[11px] font-medium', bad ? 'bg-bad-soft text-bad' : 'bg-warn-soft text-warn')}>
      {FLAG_ICON[f.kind]}
      {f.label}
    </span>
  )
}

const CALLOUT: Record<string, { icon: ReactNode; tone: string }> = {
  note: { icon: <Info className="size-3.5" />, tone: 'text-link' },
  info: { icon: <Info className="size-3.5" />, tone: 'text-link' },
  tip: { icon: <Lightbulb className="size-3.5" />, tone: 'text-ok' },
  success: { icon: <CircleCheck className="size-3.5" />, tone: 'text-ok' },
  warning: { icon: <AlertTriangle className="size-3.5" />, tone: 'text-warn' },
  caution: { icon: <AlertTriangle className="size-3.5" />, tone: 'text-warn' },
  danger: { icon: <OctagonAlert className="size-3.5" />, tone: 'text-bad' },
  error: { icon: <OctagonAlert className="size-3.5" />, tone: 'text-bad' },
  quote: { icon: <Quote className="size-3.5" />, tone: 'text-ink-3' },
  abstract: { icon: <Info className="size-3.5" />, tone: 'text-link' },
}

const textOf = (n: ReactNode): string => (n == null || typeof n === 'boolean' ? '' : typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : typeof n === 'object' && 'props' in n ? textOf((n as { props: { children?: ReactNode } }).props.children) : '')

type Pos = { position?: { start?: { line?: number }; end?: { line?: number } } }
const lineRange = (node: unknown, offset: number): [number, number] => {
  const p = (node as Pos | undefined)?.position
  const a = (p?.start?.line ?? 1) - 1 + offset
  const b = (p?.end?.line ?? p?.start?.line ?? 1) - 1 + offset
  return [a, b]
}

interface Ctx {
  note: CortexNote
  offset: number
  onNote(target: string): void
}

function buildComponents({ note, offset, onNote }: Ctx): Components {
  const chips = (node: unknown): ReactNode => {
    const [a, b] = lineRange(node, offset)
    const fl = note.flags.filter((f) => f.line !== undefined && f.line >= a && f.line <= b)
    return fl.length ? fl.map((f, i) => <FlagChip key={i} f={f} />) : null
  }
  const heading = (Tag: 'h1' | 'h2' | 'h3' | 'h4'): NonNullable<Components['h1']> =>
    function H({ children }) {
      return <Tag id={slug(textOf(children))}>{children}</Tag>
    }
  return {
    h1: heading('h1'), h2: heading('h2'), h3: heading('h3'), h4: heading('h4'),
    p: ({ node, children }) => (
      <p>
        {children}
        {chips(node)}
      </p>
    ),
    li: ({ node, className, children }) => (
      <li className={className}>
        {children}
        {chips(node)}
      </li>
    ),
    a: ({ node, href, children }) => {
      if (href?.startsWith('vault:')) {
        const target = decodeURIComponent(href.slice(6))
        return (
          <a href={href} onClick={(e) => (e.preventDefault(), onNote(target))} onMouseEnter={(e) => usePeek.getState().show(target, e.currentTarget)} onMouseLeave={() => usePeek.getState().hide()} data-wikilink={target}>
            {children}
          </a>
        )
      }
      if (href && /^https?:/i.test(href)) {
        const [a, b] = lineRange(node, offset)
        let who = ''
        try {
          who = new URL(href).hostname.replace(/^www\./, '')
        } catch {
          /* not a URL */
        }
        const s = note.sources.find((x) => x.who === who && x.line >= a && x.line <= b)
        if (s && s.date) return <SourceBadge s={s} href={href} />
      }
      return (
        <a href={href} onClick={(e) => (e.preventDefault(), href && /^https?:/i.test(href) && void api.openExternal(href))}>
          {children}
        </a>
      )
    },
    img: ({ src, alt }) => <Picture src={src || ''} alt={alt || ''} from={note.path} />,
    blockquote: ({ children }) => {
      const kids = Children.toArray(children).filter((c) => !(typeof c === 'string' && !c.trim()))
      const head = kids[0]
      const link = isValidElement(head) ? Children.toArray((head.props as { children?: ReactNode }).children)[0] : null
      const href = isValidElement(link) ? String((link.props as { href?: string }).href || '') : ''
      if (!href.startsWith('cortex-callout:')) return <blockquote>{children}</blockquote>
      const type = href.slice(15).toLowerCase()
      const c = CALLOUT[type] || CALLOUT.note
      const title = textOf(link as ReactNode).trim() || type[0].toUpperCase() + type.slice(1)
      const body = kids.slice(1)
      return (
        <div className="my-3 rounded-[10px] bg-surface-2 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
          <div className={cn('flex items-center gap-1.5 text-[13px] font-semibold', c.tone)}>
            {c.icon}
            <span className="text-ink">{title}</span>
          </div>
          {body.length > 0 && <div className="mt-1 text-[13.5px] [&>p]:my-1">{body}</div>}
        </div>
      )
    },
    table: ({ children }) => (
      <div className="my-3 overflow-x-auto">
        <table className="min-w-full [&_td:first-child]:whitespace-nowrap [&_td:first-child]:pr-5 [&_td:first-child]:text-ink-2">{children}</table>
      </div>
    ),
  }
}

function Picture({ src, alt, from }: { src: string; alt: string; from: string }) {
  const ref = src.startsWith('cortex-asset:') ? decodeURIComponent(src.slice(13)) : /^(https?:|data:)/i.test(src) ? null : decodeURI(src)
  const url = useAsset(ref, from)
  const direct = /^(https?:|data:)/i.test(src) ? src : null
  if (direct) return <img src={direct} alt={alt} loading="lazy" />
  if (url === undefined) return <span className="my-2 block h-24 w-full max-w-[420px] animate-pulse-soft rounded-[10px] bg-surface-2" />
  if (!url) return <span className="my-1 inline-flex h-6 items-center rounded-full bg-surface-2 px-2.5 text-[11.5px] text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">{alt || ref} (not found)</span>
  return <img src={url} alt={alt} className="my-2 max-h-[420px] rounded-[10px]" />
}

export const Rendered = memo(function Rendered({ note, onNote }: { note: CortexNote; onNote(target: string): void }) {
  const { body, offset } = useMemo(() => splitFrontmatter(note.content), [note.content])
  const text = useMemo(() => {
    const first = /^\s*#\s+(.+?)\s*\r?\n/.exec(body)
    const same = first && [note.title, note.title.replace(/^\d{4}-\d{2}-\d{2} /, '')].some((t) => t.toLowerCase() === first[1].trim().toLowerCase())
    return readable(same ? body.slice(first![0].length) : body)
  }, [body, note.title])
  const components = useMemo(() => buildComponents({ note, offset, onNote }), [note, offset, onNote])
  return (
    <div className="md selectable">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components} urlTransform={(u) => (/^(vault|cortex-asset|cortex-callout):/.test(u) ? u : defaultUrlTransform(u))}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

export { readable, slug, splitFrontmatter }
