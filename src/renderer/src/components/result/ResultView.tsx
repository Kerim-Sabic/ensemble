// What the chat made, to look at and to point at. Fills the stage: a slim bar, then the thing itself.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { DropdownMenu } from 'radix-ui'
import { ChevronDown, Columns2, Copy, ExternalLink, FolderOpen, Globe, GlobeLock, Maximize, Monitor, MoreHorizontal, MousePointer2, RotateCw, Smartphone, Square, Tablet, X } from 'lucide-react'
import type { OpenPreview, ResultState, Shown } from '@shared/preview'
import { api, cn } from '@/lib/util'
import { focusOf, isBusy, useStore } from '@/store'
import { IconButton, Kbd, Menu, MenuItem, MenuSeparator, Spinner, Tip } from '../ui'
import { NONE, engine, usePins } from './engine'
import { arrival, fit, pick, settle, versionLine, type SizeKey } from './logic'
import { LookChip } from './LookChip'
import { PageStage, useArea, type Reveal } from './PageStage'
import { Empty, FileStage, KIND_ICON, Waiting } from './Views'
import './result.css'

const SIZE_KEY = 'ensemble.result.size'
const SIZE_ICON: Record<SizeKey, typeof Monitor> = { phone: Smartphone, tablet: Tablet, desktop: Monitor, fill: Maximize }
const SIZE_NAME: Record<SizeKey, string> = { phone: 'Phone · 390', tablet: 'Tablet · 820', desktop: 'Desktop · 1280', fill: 'Fill the space' }
const ORDER: SizeKey[] = ['phone', 'tablet', 'desktop', 'fill']
const pageish = (s: Shown | null): s is Shown => !!s && (s.kind === 'page' || s.kind === 'app')

export function ResultView({ chatId }: { chatId: string }) {
  const [result, setResult] = useState<ResultState | null>(null)
  const [wanted, setWanted] = useState<string | null>(null)
  const [size, setSize] = useState<SizeKey>(() => {
    try { const v = localStorage.getItem(SIZE_KEY) as SizeKey | null; return v && ORDER.includes(v) ? v : 'fill' } catch { return 'fill' }
  })
  const [pointing, setPointing] = useState(false)
  /** The thing to point at as soon as its page is there. */
  const [aim, setAim] = useState<string | null>(null)
  const [compare, setCompare] = useState(false)
  const [peek, setPeek] = useState(false)
  const [open, setOpen] = useState<OpenPreview | { error: string } | null>(null)
  const [nonce, setNonce] = useState(0)
  const [again, setAgain] = useState(0)
  const [line, setLine] = useState<{ text: string; id: number } | null>(null)
  const [chip, setChip] = useState<{ text: string; shownId: string; other: boolean } | null>(null)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [stageRef, stage] = useArea()
  const [rootRef, root] = useArea()
  const lead = useStore((s) => { const f = focusOf(s); return (f && s.members[f]?.name) || 'the team' })
  const teamBusy = useStore((s) => { const f = focusOf(s); return !!f && isBusy(s.agents[`${chatId}:${f}`]) })
  const pins = usePins((s) => s.pins[chatId] || NONE)
  const spot = usePins((s) => s.spot)
  const want = usePins((s) => s.want)
  const current = result ? pick(result.shown, wanted) : null
  const before = usePins((s) => (current ? (s.shots[current.id] || []).filter((x) => x.version < current.version).pop() : undefined))
  const say = useCallback((text: string) => setLine({ text, id: Date.now() }), [])

  // What is on show, and what to do when that changes.
  const seen = useRef<{ list: Shown[] | null; id: string | null; version: number; busy: boolean; open: OpenPreview | null }>({ list: null, id: null, version: 0, busy: false, open: null })
  seen.current.busy = pointing || pins.some((p) => p.shownId === current?.id && p.state === 'draft')
  seen.current.open = open && 'id' in open ? open : null
  if (current && (seen.current.id !== current.id || seen.current.version < current.version) && !chip) { seen.current.id = current.id; seen.current.version = current.version }

  const take = useCallback((r: ResultState) => {
    const s = seen.current
    const what = arrival(s.list, r.shown, { id: s.id, version: s.version }, s.busy, Date.now())
    s.list = r.shown
    for (const x of r.shown) usePins.getState().setPins(chatId, (list) => settle(list, x.id, x.version))
    if (what.kind === 'show') {
      setChip(null)
      if (what.other) { setWanted(null); setPointing(false); setCompare(false) }
      s.id = what.shownId
      s.version = r.shown.find((x) => x.id === what.shownId)?.version || s.version
      setLine({ text: what.line, id: Date.now() })
    } else if (what.kind === 'wait') {
      // Nothing is swapped while the person is pointing: what they look at stays, and the newer one waits.
      if (what.other) setWanted((w) => w || s.id)
      setChip({ text: what.chip, shownId: what.shownId, other: what.other })
    }
    setResult(r)
    // A page kept offline may have asked for something from the web since.
    const o = s.open
    if (o && o.kind === 'page' && !o.online) void engine().open(chatId, o.shownId).then((n) => { if ('id' in n && n.id === o.id && (n.src !== o.src || n.asked.join() !== o.asked.join())) setOpen(n) })
  }, [chatId])

  useEffect(() => {
    let live = true
    seen.current = { list: null, id: null, version: 0, busy: false, open: null }
    setResult(null); setWanted(null); setAim(null); setChip(null); setLine(null); setPointing(false); setCompare(false)
    void engine().result(chatId).then((r) => { if (live) take(r) }, () => { if (live) setResult({ chatId, shown: [], scripts: [] }) })
    const off = engine().onResult((r) => { if (live && r.chatId === chatId) take(r) })
    return () => { live = false; off() }
  }, [chatId, take])

  // The page or program of the one on show.
  const openKey = pageish(current) ? current.id : ''
  useEffect(() => {
    setOpen(null)
    if (!openKey) return
    let live = true
    let id = ''
    void engine().open(chatId, openKey).then((o) => {
      if (!live) { if ('id' in o) engine().close(o.id); return }
      if ('id' in o) id = o.id
      setOpen(o)
    }, () => { if (live) setOpen({ error: 'This could not be opened.' }) })
    return () => { live = false; if (id) engine().close(id) }
  }, [chatId, openKey, again])

  useEffect(() => { try { localStorage.setItem(SIZE_KEY, size) } catch { /* optional */ } }, [size])
  useEffect(() => {
    if (!line) return
    const t = setTimeout(() => setLine(null), 4600)
    return () => clearTimeout(t)
  }, [line])
  useEffect(() => { if (!before) setCompare(false) }, [before])
  useEffect(() => { if (compare) setPointing(false) }, [compare])

  // A spot from a sent message.
  useEffect(() => {
    if (!spot || spot.chatId !== chatId || !result) return
    usePins.getState().clearSpot()
    const s = result.shown.find((x) => x.id === spot.marks.shownId)
    const m = spot.marks.marks.find((x) => x.n === spot.n)
    if (!s || !m) return say('That page is no longer on show.')
    setWanted(s.id)
    setCompare(false)
    setReveal({ n: m.n, selector: m.at?.selector || '', ...(m.area && m.at ? { area: { x: m.area.x - m.at.box.x, y: m.area.y - m.at.box.y, w: m.area.w, h: m.area.h } } : {}) })
  }, [spot, chatId, result, say])

  // Asked for from the card under an answer.
  useEffect(() => {
    if (!want || want.chatId !== chatId || !result) return
    usePins.setState({ want: null })
    if (!result.shown.some((x) => x.id === want.shownId)) return
    setWanted(want.shownId)
    setAim(want.point ? want.shownId : null)
    setChip(null)
    setCompare(false)
  }, [want, chatId, result])

  // Hold B to see the version before.
  const can = useRef(false)
  can.current = !!before && !compare
  useEffect(() => {
    const typing = (e: KeyboardEvent): boolean => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')
    const down = (e: KeyboardEvent): void => { if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e) && can.current && !useStore.getState().modal) setPeek(true) }
    const up = (e: KeyboardEvent): void => { if (e.key === 'b' || e.key === 'B') setPeek(false) }
    const off = (): void => setPeek(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', off)
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', off) }
  }, [])

  const acceptChip = (): void => {
    if (!chip) return
    const s = result?.shown.find((x) => x.id === chip.shownId)
    if (chip.other) { setWanted(null); setPointing(false) }
    if (s) { seen.current.id = s.id; seen.current.version = s.version; say(chip.other ? `${s.title} · ${versionLine(s, Date.now()).split(' · ')[1]}` : versionLine(s, Date.now())) }
    setChip(null)
  }

  const page = pageish(current) && open && 'id' in open && open.shownId === current.id ? open : null
  useEffect(() => {
    if (!aim || !current) return
    // Another thing was picked meanwhile, or this one is a picture or a paper: there is nothing to point at.
    if (current.id !== aim || !pageish(current)) return setAim(null)
    if (!page) return
    setAim(null)
    setPointing(true)
  }, [aim, current, page])
  const narrow = root.w > 0 && root.w < 600
  const tiny = root.w > 0 && root.w < 460
  const f = useMemo(() => fit(size, stage), [size, stage.w, stage.h])
  const online = async (on: boolean): Promise<void> => {
    if (!page) return
    try { setOpen(await engine().online(page.id, on)); setNonce((n) => n + 1) } catch (e) { say(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div ref={rootRef} className="rv flex h-full min-h-0 min-w-0 flex-col" data-chat={chatId} data-rv>
      {current && result && (
        <div className="flex h-11 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-1.5" data-rv-bar>
          <Title current={current} shown={result.shown} narrow={narrow} onPick={(id) => { setWanted(id); setChip(null); setPointing(false); setCompare(false) }} />
          {pageish(current) && (
            narrow ? (
              <Menu align="end" trigger={<button aria-label={`Size: ${SIZE_NAME[size]}`} className="rv-focus no-drag grid size-7 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink">{(() => { const I = SIZE_ICON[size]; return <I className="size-4" /> })()}</button>}>
                {ORDER.map((k) => { const I = SIZE_ICON[k]; return <MenuItem key={k} icon={<I className="size-4" />} checked={size === k} onSelect={() => setSize(k)}>{SIZE_NAME[k]}</MenuItem> })}
              </Menu>
            ) : (
              <div className="no-drag flex h-7 shrink-0 items-center gap-0.5 rounded-[9px] bg-hover p-0.5" role="group" aria-label="Size">
                {ORDER.map((k) => {
                  const I = SIZE_ICON[k]
                  return (
                    <Tip key={k} label={SIZE_NAME[k]}>
                      <button aria-label={SIZE_NAME[k]} aria-pressed={size === k} onClick={() => setSize(k)} className={cn('rv-focus grid h-6 w-7 place-items-center rounded-[7px] transition-colors duration-150', size === k ? 'bg-surface text-ink shadow-[0_0_0_0.5px_var(--line-2),0_1px_2px_rgba(0,0,0,0.08)]' : 'text-ink-3 hover:text-ink')}>
                        <I className="size-[15px]" />
                      </button>
                    </Tip>
                  )
                })}
              </div>
            )
          )}
          {pageish(current) && <LookChip key={current.id} chatId={chatId} shown={current} short={narrow} onPhone={() => { setCompare(false); setSize('phone') }} />}
          {pageish(current) && !narrow && f.scale < 0.995 && page && <span className="tabular w-9 shrink-0 text-center text-[11.5px] text-ink-3" title={`${f.w} px wide, shown at ${Math.round(f.scale * 100)}%`}>{Math.round(f.scale * 100)}%</span>}
          {pageish(current) && (
            <Tip label={pointing ? 'Stop pointing' : 'Point at what should change'} kbd="P">
              <button
                aria-pressed={pointing}
                aria-label="Point"
                disabled={!page || compare}
                data-rv-point
                onClick={() => setPointing(!pointing)}
                className={cn('rv-focus no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[12.5px] font-medium transition-colors duration-150 disabled:opacity-40',
                  pointing ? 'bg-[var(--rv-mark)] text-white' : 'bg-ink text-inverse hover:opacity-90')}
              >
                <MousePointer2 className="size-3.5" strokeWidth={2.2} />
                {!tiny && 'Point'}
              </button>
            </Tip>
          )}
          {before && (
            <Tip label={compare ? 'Back to now' : 'Before and now. Hold B to look at before'} kbd="B">
              <button aria-pressed={compare} aria-label="Before and now" data-rv-compare-on onClick={() => setCompare(!compare)} className={cn('rv-focus no-drag grid size-7 shrink-0 place-items-center rounded-[8px] transition-colors duration-150', compare ? 'bg-active text-ink' : 'text-ink-2 hover:bg-hover hover:text-ink')}>
                <Columns2 className="size-4" />
              </button>
            </Tip>
          )}
          {pageish(current) && <IconButton label="Load again" disabled={!page} onClick={() => setNonce((n) => n + 1)}><RotateCw className="size-[15px]" /></IconButton>}
          {(current.url || current.full) && !tiny && (
            <IconButton label={current.url ? 'Open in the browser' : pageish(current) ? 'Open in the browser' : 'Open'} onClick={() => void (current.url ? api.openExternal(current.url) : api.openPath(current.full!))}>
              <ExternalLink className="size-[15px]" />
            </IconButton>
          )}
          <Menu align="end" trigger={<button aria-label="More" className="rv-focus no-drag grid size-7 shrink-0 place-items-center rounded-[8px] text-ink-2 hover:bg-hover hover:text-ink"><MoreHorizontal className="size-4" /></button>}>
            {tiny && (current.url || current.full) && <MenuItem icon={<ExternalLink className="size-4" />} onSelect={() => void (current.url ? api.openExternal(current.url) : api.openPath(current.full!))}>Open in the browser</MenuItem>}
            {current.full && <MenuItem icon={<FolderOpen className="size-4" />} onSelect={() => void api.showInFolder(current.full!)}>Show in folder</MenuItem>}
            {(current.url || current.path || current.full) && <MenuItem icon={<Copy className="size-4" />} onSelect={() => void navigator.clipboard.writeText(current.url || current.path || current.full || '')}>{current.url ? 'Copy the address' : 'Copy the path'}</MenuItem>}
            {page?.kind === 'page' && (
              <>
                <MenuSeparator />
                <MenuItem icon={page.online ? <GlobeLock className="size-4" /> : <Globe className="size-4" />} hint={page.online ? 'It loads things from the web now' : 'It is kept offline: only its own files load'} onSelect={() => void online(!page.online)}>
                  {page.online ? 'Keep this page offline' : 'Allow the web for this page'}
                </MenuItem>
              </>
            )}
            {result.run && (result.run.state === 'running' || result.run.state === 'starting') && (
              <>
                <MenuSeparator />
                <MenuItem icon={<Square className="size-3.5" />} hint={result.run.command} onSelect={() => void engine().devStop(chatId)}>Stop the program</MenuItem>
              </>
            )}
          </Menu>
        </div>
      )}

      {page && page.kind === 'page' && !page.online && page.asked.length > 0 && (
        <div className="flex min-h-8 shrink-0 items-center gap-2 border-b border-line bg-surface-2 py-1 pr-2 pl-3 text-[12px] text-ink-2" role="status" data-rv-web>
          <GlobeLock className="size-3.5 shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1 truncate">
            This page asks for <span className="font-medium text-ink">{page.asked[0]}</span>
            {page.asked.length > 1 && ` and ${page.asked.length - 1} more`}. It is kept offline.
          </span>
          <button onClick={() => void online(true)} className="rv-focus shrink-0 rounded-[6px] px-1.5 py-0.5 font-medium text-ink hover:bg-hover">Allow for this page</button>
        </div>
      )}

      <div ref={stageRef} className={cn('relative min-h-0 flex-1 overflow-hidden', pageish(current) && size !== 'fill' ? 'bg-surface-2' : 'bg-surface')} data-rv-stage>
        {!result ? <div className="grid h-full place-items-center"><Spinner /></div>
          : !current ? <Empty result={result} chatId={chatId} lead={lead} />
          : pageish(current) ? (
            page && stage.w > 0 ? (
              <PageStage
                key={current.id}
                chatId={chatId} shown={current} open={page} size={size} stage={stage}
                pointing={pointing} setPointing={setPointing} compare={compare && !!before} peek={peek && !!before}
                nonce={nonce} lead={lead} teamBusy={teamBusy}
                reveal={reveal} onRevealed={() => setReveal(null)} say={say}
              />
            ) : <Waiting key={`${current.id}|${again}`} title={current.title} error={open && 'error' in open ? open.error : undefined} onAgain={() => setAgain((n) => n + 1)} />
          ) : <FileStage chatId={chatId} shown={current} compare={compare && !!before} peek={peek && !!before} stage={stage} />}

        {line && (
          <div key={line.id} role="status" className="rv-line pointer-events-none absolute top-3 left-1/2 z-40 -translate-x-1/2 max-w-[calc(100%-24px)] truncate rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-inverse shadow-float" data-rv-line>
            {line.text}
          </div>
        )}
        {chip && !line && (
          <div className="rv-line absolute top-3 left-1/2 z-40 -translate-x-1/2 flex h-7 max-w-[calc(100%-24px)] items-center rounded-full bg-raised pr-1 pl-1 shadow-float" data-rv-chip>
            <button onClick={acceptChip} className="rv-focus flex h-6 min-w-0 items-center gap-1.5 rounded-full px-2 text-[12px] font-medium text-ink hover:bg-hover">
              <span className="size-1.5 shrink-0 rounded-full bg-[var(--rv-mark)]" />
              <span className="truncate">{chip.text}</span>
              {chip.other && <span className="shrink-0 text-ink-3">· Show</span>}
            </button>
            <button aria-label="Not now" onClick={() => setChip(null)} className="rv-focus grid size-5 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-hover hover:text-ink"><X className="size-3" /></button>
          </div>
        )}
        {pointing && page && !tiny && pins.filter((p) => p.shownId === current?.id).length === 0 && (
          <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-raised px-3 py-1.5 text-[11.5px] whitespace-nowrap text-ink-2 shadow-float" data-rv-hint>
            Click what should change <span className="text-ink-4">·</span> drag for an area <span className="text-ink-4">·</span> <Kbd>↑</Kbd><Kbd>↓</Kbd> outer and inner <span className="text-ink-4">·</span> <Kbd>Esc</Kbd>
          </div>
        )}
      </div>
    </div>
  )
}

/** What is on show: its name, and a menu of everything else when there is more. */
function Title({ current, shown, narrow, onPick }: { current: Shown; shown: Shown[]; narrow: boolean; onPick(id: string): void }) {
  const Icon = KIND_ICON[current.kind]
  const now = Date.now()
  const shots = usePins((s) => s.shots)
  const inner = (
    <>
      <Icon className="size-4 shrink-0 text-ink-3" strokeWidth={1.75} />
      <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{current.title}</span>
      {!narrow && <span className="min-w-0 shrink-[4] truncate text-[12px] text-ink-3">{versionLine(current, now)}</span>}
    </>
  )
  if (shown.length < 2) return <div className="flex h-7 min-w-0 flex-1 items-center gap-2 px-2" data-rv-title title={current.note}>{inner}</div>
  return (
    <div className="flex min-w-0 flex-1">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button className="rv-focus no-drag flex h-7 min-w-0 items-center gap-2 rounded-[8px] pr-1.5 pl-2 hover:bg-hover" data-rv-title aria-label={`${current.title}. ${shown.length} things on show`}>
            {inner}
            <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={6} collisionPadding={10} className="no-drag z-[70] max-h-[70vh] w-[320px] max-w-[calc(100vw-20px)] animate-pop overflow-y-auto rounded-[12px] bg-raised p-1 shadow-pop outline-none">
            {shown.map((s) => {
              const I = KIND_ICON[s.kind]
              const look = s.versions?.findLast((v) => v.look)?.look || (shots[s.id] || []).filter((x) => x.path).pop()?.path
              const pic = look ? api.fileUrl(look) : s.kind === 'picture' && s.full ? `${api.fileUrl(s.full)}?v=${s.at}` : ''
              return (
                <DropdownMenu.Item key={s.id} onSelect={() => onPick(s.id)} className={cn('flex items-center gap-2.5 rounded-[9px] p-1.5 outline-none data-[highlighted]:bg-hover', s.id === current.id && 'bg-hover')}>
                  <span className="grid h-9 w-[52px] shrink-0 place-items-center overflow-hidden rounded-[6px] bg-surface-2 text-ink-3 shadow-[inset_0_0_0_1px_var(--line)]">
                    {pic ? <img src={pic} alt="" className="size-full object-cover object-left-top" /> : <I className="size-4" strokeWidth={1.75} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-ink">{s.title}</span>
                    <span className="block truncate text-[11.5px] text-ink-3">{versionLine(s, now)}</span>
                  </span>
                </DropdownMenu.Item>
              )
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}
