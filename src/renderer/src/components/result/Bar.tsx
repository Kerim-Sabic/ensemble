// The one bar over what is on show: what it is, its version, its size, one thing to do with it, and everything else in
// one menu with words. It is the same row at every width; what gives way first is the dim text, never a control.
import type { ReactNode } from 'react'
import { DropdownMenu } from 'radix-ui'
import { Check, ChevronDown, Columns2, Copy, ExternalLink, FolderOpen, Globe, GlobeLock, MessageSquarePlus, Monitor, MoreHorizontal, MousePointer2, MoveHorizontal, RotateCw, Smartphone, Square, Tablet, TriangleAlert } from 'lucide-react'
import { quoted, type OpenPreview, type ResultState, type Shown, type ShownVersion } from '@shared/preview'
import { lookLine } from '@shared/look'
import { api, cn } from '@/lib/util'
import { intoMessage } from '../chat/into'
import { Kbd, Menu, MenuItem, MenuSeparator, Tip } from '../ui'
import { LookChip } from './LookChip'
import { ago, versionLine, versionsOf, whoWhen, type SizeKey } from './logic'
import { KIND_ICON } from './Views'

export const SIZE: Record<SizeKey, { name: string; hint: string; icon: typeof Monitor }> = {
  phone: { name: 'Phone', hint: '390 px wide', icon: Smartphone },
  tablet: { name: 'Tablet', hint: '820 px wide', icon: Tablet },
  desktop: { name: 'Desktop', hint: '1280 px wide', icon: Monitor },
  fill: { name: 'Fill', hint: 'As wide as there is room', icon: MoveHorizontal },
}
export const ORDER: SizeKey[] = ['fill', 'desktop', 'tablet', 'phone']
export const pageish = (s: Shown | null): s is Shown => !!s && (s.kind === 'page' || s.kind === 'app')

const QUIET = 'rv-focus no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium text-ink-2 transition-colors duration-150 hover:bg-hover hover:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink'

/** The picture of a version: how it looked, or the picture itself when that is what it is. */
export function versionPicture(s: Shown, v: ShownVersion, kept: string | undefined): string {
  if (v.look) return api.fileUrl(v.look)
  if (s.kind !== 'picture') return ''
  const h = v.files?.[0]?.h
  if (h && kept) return api.fileUrl(`${kept}/${h}`)
  return v.v === s.version && s.full ? `${api.fileUrl(s.full)}?v=${s.at}` : ''
}

export function Bar({
  result, current, old, size, scale, page, pointing, comparing, narrow, tiny, onPick, onVersion, onCompare, onSize, onPoint, onReload, onOnline, onStop,
}: {
  result: ResultState
  current: Shown
  /** The older version on show, when it is not the newest. */
  old: ShownVersion | null
  size: SizeKey
  /** How much smaller the page is drawn. */
  scale: number
  page: OpenPreview | null
  pointing: boolean
  comparing: boolean
  narrow: boolean
  tiny: boolean
  onPick(id: string): void
  onVersion(v: number): void
  onCompare(): void
  onSize(k: SizeKey): void
  onPoint(): void
  onReload(): void
  onOnline(on: boolean): void
  onStop(): void
}) {
  const site: boolean = pageish(current)
  return (
    <div className="flex h-11 shrink-0 items-center gap-0.5 border-b border-line px-1.5" data-rv-bar>
      <Title result={result} current={current} tiny={tiny} onPick={onPick} />
      <Versions result={result} current={current} old={old} narrow={narrow} onVersion={onVersion} />
      <span className="min-w-0 flex-1" />
      {site && !old && <LookChip key={current.id} chatId={current.chatId} shown={current} short={narrow} onPhone={() => onSize('phone')} />}
      {site && <Size size={size} scale={scale} narrow={narrow} onSize={onSize} />}
      {!old && !comparing && (
        site ? (
          <Tip label={pointing ? 'Stop pointing' : 'Point at what should change'} kbd="P">
            <button
              aria-pressed={pointing}
              aria-label="Point"
              disabled={!page}
              data-rv-point
              onClick={onPoint}
              className={cn('rv-focus no-drag ml-1 flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2.5 text-[12.5px] font-medium transition-colors duration-150 disabled:opacity-40',
                pointing ? 'bg-[var(--rv-mark)] text-white' : 'bg-ink text-inverse hover:opacity-90')}
            >
              <MousePointer2 className="size-3.5" strokeWidth={2.2} />
              Point
            </button>
          </Tip>
        ) : (
          <Tip label="Puts it in your message, for you to say what should change">
            <button data-rv-ask onClick={() => void intoMessage(current.chatId, `About "${quoted(current.title)}"${current.path ? ` (${current.path})` : ''}: `)} className="rv-focus no-drag ml-1 flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] bg-ink px-2.5 text-[12.5px] font-medium text-inverse hover:opacity-90">
              <MessageSquarePlus className="size-3.5" strokeWidth={2.2} />
              {tiny ? 'Change' : 'Ask for a change'}
            </button>
          </Tip>
        )
      )}
      <More result={result} current={current} page={page} old={old} comparing={comparing} onCompare={onCompare} onReload={onReload} onOnline={onOnline} onStop={onStop} />
    </div>
  )
}

function Row({ picture, icon: I, title, line, note, on, warn, disabled, onSelect }: { picture: string; icon: typeof Monitor; title: string; line: string; note?: string; on: boolean; warn?: string; disabled?: boolean; onSelect(): void }) {
  return (
    <DropdownMenu.Item disabled={disabled} onSelect={onSelect} className="flex items-center gap-2.5 rounded-[9px] p-1.5 pr-2.5 outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-hover" aria-current={on || undefined}>
      <span className="grid h-10 w-[60px] shrink-0 place-items-center overflow-hidden rounded-[6px] bg-surface-2 text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">
        {picture ? <img src={picture} alt="" className="size-full object-cover object-top" /> : <I className="size-4" strokeWidth={1.75} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 truncate text-[13px] font-medium text-ink">{title}</span>
          <span className="min-w-0 flex-1 shrink-[3] truncate text-[12px] text-ink-3">{line}</span>
          {warn && <span title={warn} className="flex shrink-0 self-center text-warn"><TriangleAlert className="size-3.5" aria-label={warn} /></span>}
        </span>
        {note && <span className="block truncate text-[11.5px] text-ink-3">{note}</span>}
      </span>
      <Check className={cn('size-4 shrink-0 text-ink', !on && 'invisible')} strokeWidth={2.2} />
    </DropdownMenu.Item>
  )
}

function List({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} collisionPadding={10} className="no-drag z-[70] max-h-[min(70vh,var(--radix-dropdown-menu-content-available-height))] w-[360px] max-w-[calc(100vw-20px)] animate-pop overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop outline-none" data-rv-list>
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

/** What is on show: its name, and a menu of everything else when there is more. */
function Title({ result, current, tiny, onPick }: { result: ResultState; current: Shown; tiny: boolean; onPick(id: string): void }) {
  const { shown, kept } = result
  const Icon = KIND_ICON[current.kind]
  const now = Date.now()
  // The file's own mark is also its handle: dragging it takes a copy out, to the desktop or into a mail.
  const mark = tiny ? null : current.full ? (
    <span draggable data-drag-path={current.full} title="Drag to take a copy" className="no-drag -mr-1 ml-1 grid size-6 shrink-0 cursor-grab place-items-center rounded-[6px] hover:bg-hover">
      <Icon className="size-4 text-ink-3" strokeWidth={1.75} />
    </span>
  ) : (
    <Icon className="ml-2 size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
  )
  const inner = <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{current.title}</span>
  if (shown.length < 2) return <>{mark}<div className="flex h-7 min-w-0 items-center gap-2 px-2" data-rv-title title={current.title}>{inner}</div></>
  return (
    <>
    {mark}
    <List trigger={
      <button className="rv-focus no-drag flex h-7 min-w-0 items-center gap-2 rounded-[8px] pr-1.5 pl-2 hover:bg-hover data-[state=open]:bg-hover" data-rv-title title={current.title} aria-label={`${current.title}. ${shown.length} things on show`}>
        {inner}
        <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
      </button>
    }>
      {shown.map((s) => {
        const v = versionsOf(s).find((x) => x.look || x.files) || versionsOf(s)[0]
        return <Row key={s.id} picture={versionPicture(s, v, kept)} icon={KIND_ICON[s.kind]} title={s.title} line="" note={versionLine(s, now)} on={s.id === current.id} onSelect={() => onPick(s.id)} />
      })}
    </List>
    </>
  )
}

/** The version on show, and every other one a click away. */
function Versions({ result, current, old, narrow, onVersion }: { result: ResultState; current: Shown; old: ShownVersion | null; narrow: boolean; onVersion(v: number): void }) {
  const all = versionsOf(current)
  const now = Date.now()
  const on = old || all[0]
  const words = (
    <>
      <span className={cn('shrink-0 whitespace-nowrap', old && 'text-ink')}>Version {on.v}</span>
      {!narrow && <span className="min-w-0 truncate font-normal text-ink-3">{whoWhen(on, now)}</span>}
    </>
  )
  // One version needs no list, and next to its name no number either until there is a second.
  if (all.length < 2) return narrow ? null : <span className="min-w-0 shrink-[4] truncate px-1 text-[12.5px] text-ink-3" title={current.note}>{whoWhen(on, now)}</span>
  return (
    <List trigger={
      <button className={cn(QUIET, 'min-w-0 shrink-[2] pr-1.5', old && 'bg-active')} data-rv-versions title={on.note} aria-label={`Version ${on.v} of ${all[0].v}. All versions`}>
        {words}
        <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
      </button>
    }>
      {all.map((v, i) => (
        <Row
          key={v.v}
          picture={versionPicture(current, v, result.kept)}
          icon={KIND_ICON[current.kind]}
          title={`Version ${v.v}`}
          line={i === 0 && old ? `Now · ${whoWhen(v, now)}` : whoWhen(v, now)}
          note={v.note}
          warn={v.found?.length ? lookLine(v.found) : undefined}
          on={v.v === on.v}
          disabled={i > 0 && !v.look && !v.files?.length}
          onSelect={() => onVersion(v.v)}
        />
      ))}
    </List>
  )
}

function Size({ size, scale, narrow, onSize }: { size: SizeKey; scale: number; narrow: boolean; onSize(k: SizeKey): void }) {
  const at = SIZE[size]
  const small = scale < 0.995 ? `${Math.round(scale * 100)}%` : ''
  return (
    <Menu align="end" trigger={
      <button aria-label={`Size: ${at.name}, ${at.hint}${small && `, shown at ${small}`}`} data-rv-size={size} className={cn(QUIET, 'pr-1.5')}>
        <at.icon className="size-4" strokeWidth={1.9} />
        {!narrow && <span>{at.name}</span>}
        {!narrow && small && <span className="tabular font-normal text-ink-3">{small}</span>}
        <ChevronDown className="size-3.5 text-ink-3" />
      </button>
    }>
      {ORDER.map((k) => { const s = SIZE[k]; return <MenuItem key={k} icon={<s.icon className="size-4" />} hint={size === k && small ? `${s.hint}, shown at ${small}` : s.hint} checked={size === k} onSelect={() => onSize(k)}>{k === 'fill' ? 'Fill the space' : s.name}</MenuItem> })}
    </Menu>
  )
}

function More({ result, current, page, old, comparing, onCompare, onReload, onOnline, onStop }: {
  result: ResultState; current: Shown; page: OpenPreview | null; old: ShownVersion | null; comparing: boolean
  onCompare(): void; onReload(): void; onOnline(on: boolean): void; onStop(): void
}) {
  const all = versionsOf(current)
  const last = all[1]
  const looked = all[0].found && !all[0].found.length ? all[0] : null
  const out = current.url || current.full
  const running = result.run && (result.run.state === 'running' || result.run.state === 'starting') ? result.run : null
  return (
    <Menu align="end" width={250} trigger={<button aria-label="More" data-rv-more className="rv-focus no-drag grid size-7 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink data-[state=open]:bg-hover"><MoreHorizontal className="size-4" /></button>}>
      {last && !old && (last.look || last.files) && (
        <MenuItem icon={<Columns2 className="size-4" />} hint={comparing ? undefined : <>Hold <Kbd>B</Kbd> to see it for a moment</>} checked={comparing} onSelect={onCompare}>{comparing ? 'Stop comparing' : `Compare with version ${last.v}`}</MenuItem>
      )}
      {pageish(current) && <MenuItem icon={<RotateCw className="size-4" />} disabled={!page} onSelect={onReload}>Load again</MenuItem>}
      {out && <MenuItem icon={<ExternalLink className="size-4" />} onSelect={() => void (current.url ? api.openExternal(current.url) : api.openPath(current.full!))}>{pageish(current) ? 'Open in the browser' : 'Open'}</MenuItem>}
      {current.full && <MenuItem icon={<FolderOpen className="size-4" />} onSelect={() => void api.showInFolder(current.full!)}>Show in folder</MenuItem>}
      {(current.url || current.path || current.full) && <MenuItem icon={<Copy className="size-4" />} onSelect={() => void navigator.clipboard.writeText(current.url || current.path || current.full || '')}>{current.url ? 'Copy the address' : 'Copy the path'}</MenuItem>}
      {page?.kind === 'page' && (
        <>
          <MenuSeparator />
          <MenuItem icon={page.online ? <GlobeLock className="size-4" /> : <Globe className="size-4" />} hint={page.online ? 'It loads things from the web now' : 'It is kept offline: only its own files load'} onSelect={() => onOnline(!page.online)}>
            {page.online ? 'Keep this page offline' : 'Allow the web for this page'}
          </MenuItem>
        </>
      )}
      {running && (
        <>
          <MenuSeparator />
          <MenuItem icon={<Square className="size-3.5" />} hint={running.command} onSelect={onStop}>Stop the program</MenuItem>
        </>
      )}
      {looked && (
        <>
          <MenuSeparator />
          <p className="flex items-center gap-2 px-2.5 py-1.5 text-[11.5px] text-ink-3"><Check className="size-3.5 shrink-0 text-ok" strokeWidth={2.4} />{lookLine([])}{looked.looked ? `, ${ago(looked.looked, Date.now())}` : ''}</p>
        </>
      )}
    </Menu>
  )
}
