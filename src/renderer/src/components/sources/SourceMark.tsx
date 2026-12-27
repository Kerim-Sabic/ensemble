// The small mark beside a cited link and the card behind it, and the line under an answer. Titles and passages
// come from pages nobody here vouches for: they are shown as plain text, already cut to size, and nothing is
// fetched to draw any of it.
import { useEffect, useRef, useState, type MouseEvent as ClickEvent, type ReactNode } from 'react'
import { Popover } from 'radix-ui'
import { ExternalLink, FileText, ListTree } from 'lucide-react'
import { requestedNote, sourcesLine, standingText, type Standing, type WebSource } from '@shared/sources'
import { docAt } from '@shared/docs'
import { api, cn } from '@/lib/util'
import { showDoc } from '../docs/state'
import { haveChecked, showSources, type Cites, type Numbered } from './cites'

/** Words that are read, not watched: what else is known about a source, in one sentence each. */
export function about(source: WebSource | undefined, standing: Standing, unnamed: boolean, name: (id: string) => string): string | null {
  if (standing === 'requested') return requestedNote(source)
  if (standing === 'listed') return `It came up in a search by ${name(source!.listed[0].by)}. Nobody opened it, so what is said about it is not checked.`
  if (standing === 'never') return unnamed ? 'A ChatGPT agent read pages without saying which, so this may be one of them.' : 'No agent searched for it or opened it, so what is said about it is not checked.'
  return null
}

export function Passage({ quote, by, doc }: { quote: string; by: string; doc?: boolean }) {
  return (
    <figure className="m-0">
      <blockquote className="m-0 border-l-2 border-line-2 pl-2.5 text-[12.5px] leading-[1.5] break-words text-ink-2">{quote}</blockquote>
      <figcaption className="mt-1 pl-3 text-[11px] text-ink-3">Quoted from the {doc ? 'document' : 'page'} as {by} read it</figcaption>
    </figure>
  )
}

/** A page opens in the browser, a document beside the chat at its place, with the passage marked. */
export function openSource(chatId: string, url: string, source?: WebSource, quote?: string): void {
  if (docAt(url)) showDoc(chatId, source?.url || url, quote || source?.read?.text || '')
  else if (url) void api.openExternal(url)
}

export const QUIET = 'inline-flex h-7 items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink'

function Card({ cite, cites, close }: { cite: Numbered; cites: Cites; close(): void }) {
  const s = cite.source
  const unread = cite.standing === 'listed' || cite.standing === 'never'
  const title = s?.title || cite.label
  const doc = docAt(cite.url)
  const folder = doc?.path.split('/').slice(0, -1).join(' / ')
  const note = about(s, cite.standing, cites.unnamed, cites.name)
  return (
    <div className="flex flex-col gap-2.5">
      <div>
        {(!doc || folder) && (
          <div className="mb-1.5 flex items-center gap-2 text-[11.5px] text-ink-3">
            <span className="min-w-0 truncate">{doc ? folder : cite.site}</span>
            {s?.date && !doc && <span className="shrink-0">· {s.date}</span>}
          </div>
        )}
        {title !== cite.site && <div className="line-clamp-2 text-[13px] leading-[1.4] font-semibold break-words text-ink">{title}</div>}
      </div>
      <div className={cn('text-[12px] font-medium', unread ? 'text-warn' : 'text-ink-2')}>{standingText(s, cites.name, cites.unnamed)}</div>
      {cite.quote ? (
        <Passage quote={cite.quote} by={cites.name(s!.read!.by)} doc={!!doc} />
      ) : note ? (
        <p className="m-0 text-[12px] leading-[1.5] text-ink-3">{note}</p>
      ) : (
        <p className="m-0 text-[12px] leading-[1.5] text-ink-3">{doc ? 'Opening it marks the passage it was read from.' : s?.read ? 'No passage in what was read says this in the same words.' : 'What was on the page was not kept.'}</p>
      )}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        {unread && (
          <button className={QUIET} onClick={() => { close(); void haveChecked(cites.chatId, [cite]) }}>
            Have it checked
          </button>
        )}
        <button className={QUIET} title={s?.url || cite.url} onClick={() => { close(); openSource(cites.chatId, s?.url || cite.url, s, cite.quote) }}>
          {doc ? <FileText className="size-3" /> : <ExternalLink className="size-3" />} {doc ? 'Open the document' : 'Open page'}
        </button>
      </div>
    </div>
  )
}

/** Opens on hover after a moment, and stays open once pressed (or reached with Enter), so its buttons can be used. */
export function SourceMark({ cite, cites }: { cite: Numbered; cites: Cites }) {
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const soon = (next: boolean, ms: number): void => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(next), ms)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const unread = cite.standing === 'listed' || cite.standing === 'never'
  // `pinned` is left as it was: it says, as the card goes, whether the keyboard should return to the mark.
  const close = (): void => {
    clearTimeout(timer.current)
    setOpen(false)
  }
  const press = (e: ClickEvent): void => {
    e.preventDefault()
    clearTimeout(timer.current)
    if (open && pinned.current) return close()
    pinned.current = true
    setOpen(true)
  }
  const enter = (): void => {
    if (!open) pinned.current = false
    soon(true, open ? 0 : 220)
  }
  const hover = { onPointerEnter: enter, onPointerLeave: () => (pinned.current ? clearTimeout(timer.current) : soon(false, 200)) }
  return (
    <Popover.Root open={open} onOpenChange={(v) => (v ? setOpen(true) : close())}>
      <Popover.Trigger asChild>
        <button
          {...hover}
          onClick={press}
          data-source={cite.standing}
          aria-label={unread ? `${cite.site}: not verified` : `Source ${cite.n}: ${cite.site}`}
          className={cn(
            'ml-[3px] inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-[4px] px-[3px] align-[1.5px] text-[10px] leading-none font-semibold whitespace-nowrap tabular-nums select-none',
            unread ? 'bg-warn-soft px-[5px] text-warn shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_35%,transparent)]' : 'bg-surface-3 text-ink-3 hover:bg-active hover:text-ink',
            open && !unread && 'bg-active text-ink',
          )}
        >
          {unread ? 'not verified' : cite.n}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          {...hover}
          side="bottom"
          align="start"
          sideOffset={6}
          collisionPadding={12}
          onOpenAutoFocus={(e) => !pinned.current && e.preventDefault()}
          onCloseAutoFocus={(e) => !pinned.current && e.preventDefault()}
          aria-label="Source"
          className="z-[70] w-[min(340px,calc(100vw-24px))] animate-fade-in rounded-[12px] bg-raised p-3.5 text-left whitespace-normal shadow-[var(--shadow-pop)] outline-none"
        >
          <Card cite={cite} cites={cites} close={close} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function SourcesLine({ cites, text }: { cites: Cites; text: string }): ReactNode {
  if (cites.list.length < 2) return null
  return (
    <button
      data-sources-line
      onClick={() => showSources(cites.chatId, text)}
      className="mt-2 -ml-1.5 inline-flex h-7 items-center gap-1.5 rounded-[8px] px-1.5 text-[12px] font-medium text-ink-3 select-none hover:bg-hover hover:text-ink"
    >
      <ListTree className="size-3.5" />
      {sourcesLine(cites.list)}
    </button>
  )
}
