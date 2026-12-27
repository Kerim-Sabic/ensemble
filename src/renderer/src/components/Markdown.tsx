import { withoutChosen } from '@shared/decide'
import { Children, createContext, isValidElement, memo, useContext, useEffect, useMemo, useRef, useState, type MouseEvent as ClickEvent, type ReactNode } from 'react'
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'
import { IMAGE_EXT } from '@shared/tools'
import { BLOCK_TYPES, parseBlockCached } from '@shared/iui'
import { fenceBlock } from '@shared/iui-fit'
import { nextOf } from '@shared/iui-live'
import { Next } from './iui/Next'
import { isLocalHref, linkAction, localTarget } from '@shared/links'
import { api, baseName, cn, errorText } from '@/lib/util'
import { hasCode, rehypeColour, useColours } from '@/lib/highlight'
import { useStore } from '@/store'
import { viewFrom } from './Viewer'
import { AppFence, IUI_LANGS, UiFence } from './iui/Block'
import { IuiContext, PlaceContext } from './iui/kit'
import { placeOf } from './iui/keep'
import { MdTable, scopeOf, TaskBox, TaskScope } from './iui/MdTable'
import { linked, useCites, type Cites } from './sources/cites'
import { opensHere, showDoc } from './docs/state'
import { SourceMark, SourcesLine } from './sources/SourceMark'

const NO_NEXT: string[] = []
const ABS_PATH = /^(?:[A-Za-z]:[\\/]|\/)[^\n]*$/

function textOf(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'object' && 'props' in node) return textOf((node as { props: { children?: ReactNode } }).props.children)
  return ''
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const child = Array.isArray(children) ? children[0] : children
  const className = (child as { props?: { className?: string } })?.props?.className || ''
  const lang = /language-([\w+-]+)/.exec(className)?.[1] || ''
  const copy = (): void => {
    void navigator.clipboard.writeText(textOf(children).replace(/\n$/, ''))
    setCopied(true)
    setTimeout(() => setCopied(false), 1400)
  }
  return (
    <div className="group/code relative my-3 overflow-hidden rounded-[11px] bg-[var(--code-bg)] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex h-8 items-center justify-between pr-1.5 pl-3.5">
        <span className="font-mono text-[11px] text-ink-3">{lang || 'text'}</span>
        <button
          onClick={copy}
          className="flex h-6 items-center gap-1.5 rounded-[6px] px-2 text-[11.5px] text-ink-3 opacity-0 transition-opacity group-hover/code:opacity-100 hover:bg-hover hover:text-ink focus-visible:opacity-100"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="!pt-0.5">{children}</pre>
    </div>
  )
}

type Hast = { type: string; tagName?: string; value?: string; children?: Hast[]; properties?: { className?: unknown }; data?: { meta?: string | null }; position?: { start?: { offset?: number }; end?: { offset?: number } } }
const hastText = (n: Hast): string => (n.type === 'text' ? n.value || '' : (n.children || []).map(hastText).join(''))

/**
 * Given while the text is still arriving and its last fence has not been closed: where the text ends so far.
 * It reaches the block through a context, so the block stays the same one from its first word to its last
 * instead of being thrown away and drawn anew on every update.
 */
const WritingEnd = createContext<number | null>(null)
/** The whole text being drawn, and where in it the stretch at hand begins: a live answer is known by its place in it. */
const WholeText = createContext<{ text: string; from: number }>({ text: '', from: 0 })

/** A fence whose language is `ui` or `app` is a Live answers block; anything else is code. The block reaching the end of a text still arriving is itself still being written. */
const Pre: NonNullable<Components['pre']> = ({ children, node }) => {
  const end = useContext(WritingEnd)
  const whole = useContext(WholeText)
  const outer = useContext(PlaceContext)
  const { msg } = useContext(IuiContext)
  const code = (node as Hast | undefined)?.children?.find((c) => c.type === 'element' && c.tagName === 'code')
  const cls = code?.properties?.className
  const lang = (Array.isArray(cls) ? cls : [cls]).map(String).find((c) => c.startsWith('language-'))?.slice(9).toLowerCase()
  if (code && lang && IUI_LANGS.has(lang)) {
    const source = hastText(code).replace(/\n$/, '')
    const writing = end != null && ((node as Hast).position?.end?.offset ?? 0) >= end
    const place = `${outer}/${placeOf(whole.text, whole.from + ((node as Hast).position?.start?.offset ?? 0))}`
    return (
      <PlaceContext.Provider value={place}>
        {lang === 'ui' ? <UiFence source={source} open={writing} /> : <AppFence source={source} meta={code.data?.meta || undefined} open={writing} />}
      </PlaceContext.Provider>
    )
  }
  // A drawing or a live answer in an agent's message under another fence name (```mermaid, ```chart, ```json): drawn when it can be read whole, and code as before when not.
  if (code && lang && msg && !(end != null && ((node as Hast).position?.end?.offset ?? 0) >= end)) {
    const block = fenceBlock(lang, hastText(code).replace(/\n$/, ''), BLOCK_TYPES)
    if (block && parseBlockCached(block).ok)
      return (
        <PlaceContext.Provider value={`${outer}/f${whole.from + ((node as Hast).position?.start?.offset ?? 0)}`}>
          <UiFence source={block} />
        </PlaceContext.Provider>
      )
  }
  return <CodeBlock>{children}</CodeBlock>
}

/** A task list item ([ ] or [x]): its box can be ticked. */
const li: NonNullable<Components['li']> = ({ node, className, children, ...rest }) => {
  if (!String(className || '').includes('task-list-item')) return <li className={className} {...rest}>{children}</li>
  const at = (node as { position?: { start?: { offset?: number } } } | undefined)?.position?.start?.offset ?? 0
  const kids = Children.toArray(children).map((c) => (isValidElement(c) && c.type === 'input' ? <TaskBox key="box" at={at} checked={!!(c.props as { checked?: boolean }).checked} /> : c))
  return (
    <li className={className} {...rest}>
      {kids}
    </li>
  )
}

/** The folder of the chat on screen: a relative link in a reply is read from there. */
const chatFolder = (): string | null => {
  const s = useStore.getState()
  return s.chats.find((c) => c.id === s.chatId)?.cwd || null
}

/** Keeps links to places on this computer, which the renderer's own filter would blank. */
const keepLinks = (u: string): string => (NOTE.test(u) || isLocalHref(u) ? u : defaultUrlTransform(u))

/** The sources of the answer being drawn. Given only once it has ended, so a streaming answer is never held up. */
const CiteContext = createContext<Cites | null>(null)

function Link({ href, children, onNote }: { href?: string; children?: ReactNode; onNote?(target: string): void }) {
  const cites = useContext(CiteContext)
  const cite = cites && href ? linked(cites, href) : undefined
  const note = !!href && !!onNote && NOTE.test(href)
  const local = href && !note && !/^https?:/i.test(href) ? localTarget(href, chatFolder()) : null
  const view = local && linkAction(local.path) === 'view' ? local.path : undefined
  const follow = (e: ClickEvent<HTMLAnchorElement>): void => {
    e.preventDefault()
    if (!href) return
    if (note && onNote) return onNote(decodeURIComponent(href.replace(NOTE, '')))
    if (/^https?:/i.test(href)) return void api.openExternal(href)
    if (!local) return
    // The place in a document an answer names: it opens here, with the passage marked.
    if (opensHere(href, chatFolder())) return showDoc(useStore.getState().chatId!, cite?.source?.url || href, cite?.quote || cite?.source?.read?.text || '')
    const act = linkAction(local.path, e.currentTarget.textContent || '')
    if (act === 'view') return viewFrom(e.currentTarget, local.path)
    const s = useStore.getState()
    void api.openLocal(local.path, act === 'copy' ? 'copy' : 'open').then(
      (r) => {
        if (r === 'copied') s.toast('Copied to the clipboard.')
        else if (r === 'shown') s.toast(`Shown in its folder: ${baseName(local.path)}`)
      },
      (err) => s.toast(errorText(err), 'error'),
    )
  }
  const link = (
    <a onClick={follow} href={href} data-view-path={view} title={note ? decodeURIComponent((href || '').replace(NOTE, '')) : local ? local.path + (local.line ? `, line ${local.line}` : '') : href}>
      {children}
    </a>
  )
  if (!cite || !cites) return link
  return (
    <>
      {link}
      {/* Joined to the link's last word, so that a narrow column never leaves the mark alone on a line. */}
      <span className="whitespace-nowrap">
        <span className="select-none" aria-hidden>{'\u2060'}</span>
        <SourceMark cite={cite} cites={cites} />
      </span>
    </>
  )
}

const components: Components = {
  pre: Pre,
  // Every table is sortable, and one of labels and figures can be flipped to a chart.
  table: ({ children }) => <MdTable>{children}</MdTable>,
  li,
  a: ({ href, children }) => <Link href={href}>{children}</Link>,
  code: ({ className, children, ...rest }) => {
    const text = textOf(children)
    // A lone path to a picture becomes something you can open.
    if (!className && ABS_PATH.test(text) && IMAGE_EXT.test(text)) {
      return (
        <code
          {...rest}
          role="link"
          data-view-path={text}
          onClick={(e) => viewFrom(e.currentTarget, text)}
          className="cursor-pointer underline decoration-line-2 underline-offset-2 hover:decoration-ink-3"
          title="View image"
        >
          {baseName(text)}
        </code>
      )
    }
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    )
  },
  img: ({ src, alt }) => {
    const s = typeof src === 'string' ? src : ''
    const local = ABS_PATH.test(s)
    return <img src={local ? api.fileUrl(s) : s} alt={alt || ''} loading="lazy" />
  },
}

const NOTE = /^vault:/

const FENCE = /^ {0,3}(```|~~~)/
// A line that could belong to what came before it: part of a list, a quote, a table, or indented.
const CONTINUES = /^(\s|[-*+>|]|\d+[.)])/

/**
 * Where the settled part of a text that is still being written ends: after the last
 * blank line that is outside a code block and is followed by the start of something new.
 * Everything before it will not change again, so it need not be worked out again.
 */
function settledAt(text: string): number {
  let fenced = false
  let cut = 0
  let pos = 0
  let blank = false
  while (pos < text.length) {
    let end = text.indexOf('\n', pos)
    if (end < 0) end = text.length
    const line = text.slice(pos, end)
    if (FENCE.test(line)) {
      if (!fenced && blank) cut = pos
      fenced = !fenced
      blank = false
    } else if (!fenced) {
      if (!line.trim()) blank = true
      else {
        if (blank && !CONTINUES.test(line)) cut = pos
        blank = false
      }
    }
    pos = end + 1
  }
  return cut
}

const REMARK = [remarkGfm]
const REHYPE = [rehypeColour]

/**
 * Texts already worked out, newest last. Working out a long reply (parsing, then colouring its
 * code) takes several milliseconds; a long chat scrolled through draws the same replies again and
 * again as they come into view, so each is worked out once. What comes out is a description of
 * elements, which React can draw any number of times.
 */
const parsed = new Map<string, ReactNode>()
const PARSED_MAX = 160

/** `plain`: it has code whose colours are still on their way, so what comes out is not kept. */
function parsedOnce(text: string, plain: boolean): ReactNode {
  let out = parsed.get(text)
  if (out !== undefined) {
    parsed.delete(text)
  } else {
    out = ReactMarkdown({ remarkPlugins: REMARK, rehypePlugins: REHYPE, components, urlTransform: keepLinks, children: text })
    if (plain) return out
    if (parsed.size >= PARSED_MAX) parsed.delete(parsed.keys().next().value as string)
  }
  parsed.set(text, out)
  return out
}

/** Whether a text ends inside a fenced block that has not been closed yet. */
export function endsOpen(text: string): boolean {
  let fence: string | null = null
  for (const line of text.split('\n')) {
    const m = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!m) continue
    if (!fence) fence = m[1]
    else if (m[1][0] === fence[0] && m[1].length >= fence.length && !m[2].trim()) fence = null
  }
  return !!fence
}

/** One stretch of text turned into elements. Drawn again only when its own text changes. */
const Part = memo(function Part({ text, parts, writing }: { text: string; parts: Components; writing?: boolean }) {
  // The last stretch of a text still being written may end inside an interactive block.
  const open = writing && endsOpen(text)
  const end = text.trimEnd().length
  const inColour = useColours(hasCode(text))
  if (parts === components && !writing) return parsedOnce(text, !inColour)
  return (
    <WritingEnd.Provider value={open ? end : null}>
      <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE} components={parts} urlTransform={keepLinks}>
        {text}
      </ReactMarkdown>
    </WritingEnd.Provider>
  )
})

export const Markdown = memo(function Markdown({
  text: raw,
  compact,
  className,
  onNote,
  streaming,
  replyTo,
  msg,
}: {
  text: string
  compact?: boolean
  className?: string
  /** When given, links written as vault:<note> open that note instead of a web page. */
  onNote?(target: string): void
  /** The text is still being written: only the part that is still changing is worked out on each update. */
  streaming?: boolean
  /**
   * The agent who wrote the text. Choices, forms and mini apps in it send their answer to them.
   * Left out, an answer goes to whoever the chat is focused on.
   */
  replyTo?: string
  /** The message this text is. What a person answers in it is kept under that, so the same question asked again starts fresh. */
  msg?: string
}) {
  // The list of what an agent chose is shown by the app, not as code while it is being written.
  const text = streaming ? withoutChosen(raw) : raw
  const parts = useMemo<Components>(() => {
    if (!onNote) return components
    return {
      ...components,
      a: ({ href, children }) => (
        <Link href={href} onNote={onNote}>
          {children}
        </Link>
      ),
    }
  }, [onNote])
  // The last word arriving draws the text anew, once and whole. Its box keeps its height meanwhile: empty for a
  // moment, it would pull the page up under whoever is reading further down.
  const box = useRef<HTMLDivElement>(null)
  const wasWriting = useRef(false)
  if (wasWriting.current && !streaming && box.current && !box.current.style.minHeight) box.current.style.minHeight = `${box.current.offsetHeight}px`
  useEffect(() => {
    wasWriting.current = !!streaming
    const el = box.current
    if (streaming || !el?.style.minHeight) return
    const free = (): void => void (el.style.minHeight = '')
    const f = requestAnimationFrame(free)
    return () => {
      cancelAnimationFrame(f)
      free()
    }
  }, [streaming])
  const inColour = useColours(!streaming && hasCode(text))
  let out: ReactNode
  if (streaming) {
    const cut = settledAt(text)
    out = (
      <div ref={box} className={cn('md streaming', compact && 'compact', className)}>
        {cut > 0 && (
          <WholeText.Provider value={{ text, from: 0 }}>
            <Part key="settled" text={text.slice(0, cut)} parts={parts} />
          </WholeText.Provider>
        )}
        <WholeText.Provider value={{ text, from: cut }}>
          <Part key="writing" text={text.slice(cut)} parts={parts} writing />
        </WholeText.Provider>
      </div>
    )
  } else {
    out = (
      <div ref={box} className={cn('md', compact && 'compact', className)}>
        {onNote ? (
          <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={REHYPE} components={parts} urlTransform={keepLinks}>
            {text}
          </ReactMarkdown>
        ) : (
          parsedOnce(text, !inColour)
        )}
      </div>
    )
  }
  // Only an agent's own message has sources: not notes, not what the person wrote.
  const cites = useCites(msg || '', text, !streaming && !!msg && !onNote)
  const said = useMemo(() => ({ replyTo, msg }), [replyTo, msg])
  const next = useMemo(() => (msg && !streaming && !onNote ? nextOf(text) : NO_NEXT), [msg, streaming, onNote, text])
  out = <TaskScope.Provider value={streaming ? '' : scopeOf(text)}><WholeText.Provider value={{ text, from: 0 }}>{out}</WholeText.Provider></TaskScope.Provider>
  // Always there, so what has been done inside the answer is kept when its sources are found.
  out = (
    <CiteContext.Provider value={cites}>
      {out}
      {cites && <SourcesLine cites={cites} text={text} />}
      {next.length > 0 && <IuiContext.Provider value={said}><Next say={next} source={text} /></IuiContext.Provider>}
    </CiteContext.Provider>
  )
  // A tab inside a live answer keeps the message it is in.
  return replyTo || msg ? <IuiContext.Provider value={said}>{out}</IuiContext.Provider> : out
})
