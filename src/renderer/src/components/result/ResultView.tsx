// What the chat made, to look at and to point at. Fills the stage: a slim bar, then the thing itself.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GlobeLock, X } from 'lucide-react'
import type { OpenPreview, ResultState, Shown } from '@shared/preview'
import { cn } from '@/lib/util'
import { focusOf, isBusy, useStore } from '@/store'
import { Spinner } from '../ui'
import { Bar, ORDER, pageish } from './Bar'
import { NONE, engine, usePins } from './engine'
import { arrival, fit, pick, settle, versionLine, versionsOf, type SizeKey } from './logic'
import { Older } from './Older'
import { DOCK, PageStage, useArea, type Other, type Reveal } from './PageStage'
import { Empty, FileStage, Waiting } from './Views'
import './result.css'

const SIZE_KEY = 'ensemble.result.size'

export function ResultView({ chatId, onShows }: { chatId: string; /** Which thing is on show, when that changes. */ onShows?(id: string): void }) {
  const [result, setResult] = useState<ResultState | null>(null)
  const [wanted, setWanted] = useState<string | null>(null)
  const [size, setSize] = useState<SizeKey>(() => {
    try { const v = localStorage.getItem(SIZE_KEY) as SizeKey | null; return v && ORDER.includes(v) ? v : 'fill' } catch { return 'fill' }
  })
  const [pointing, setPointing] = useState(false)
  /** The thing to point at as soon as its page is there. */
  const [aim, setAim] = useState<string | null>(null)
  /** The older version on show. Null: the newest. */
  const [oldV, setOldV] = useState<number | null>(null)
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
  const anyBusy = useStore((s) => Object.values(s.agents).some((a) => a.chatId === chatId && isBusy(a)))
  const pins = usePins((s) => s.pins[chatId] || NONE)
  const spot = usePins((s) => s.spot)
  const want = usePins((s) => s.want)
  const current = result ? pick(result.shown, wanted) : null
  const showing = current?.id || ''
  useEffect(() => onShows?.(showing), [showing, onShows])
  const versions = useMemo(() => (current ? versionsOf(current) : []), [current])
  const old = (oldV !== null && versions.slice(1).find((v) => v.v === oldV)) || null
  // What the one of now is held against: the older one on show, or the one before while B is held.
  const against = old || (peek ? versions[1] || null : null)
  const shot = usePins((s) => (current?.kind === 'app' && against ? (s.shots[current.id] || []).find((x) => x.version === against.v)?.path : undefined))
  const say = useCallback((text: string) => setLine({ text, id: Date.now() }), [])

  // What is on show, and what to do when that changes.
  const seen = useRef<{ list: Shown[] | null; id: string | null; version: number; busy: boolean; open: OpenPreview | null }>({ list: null, id: null, version: 0, busy: false, open: null })
  seen.current.busy = pointing || !!old || pins.some((p) => p.shownId === current?.id && p.state === 'draft')
  seen.current.open = open && 'id' in open ? open : null
  if (current && (seen.current.id !== current.id || seen.current.version < current.version) && !chip) { seen.current.id = current.id; seen.current.version = current.version }

  const take = useCallback((r: ResultState) => {
    const s = seen.current
    const what = arrival(s.list, r.shown, { id: s.id, version: s.version }, s.busy, Date.now())
    s.list = r.shown
    for (const x of r.shown) usePins.getState().setPins(chatId, (list) => settle(list, x.id, x.version))
    if (what.kind === 'show') {
      setChip(null)
      if (what.other) { setWanted(null); setPointing(false); setCompare(false); setOldV(null) }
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
    setResult(null); setWanted(null); setAim(null); setChip(null); setLine(null); setPointing(false); setCompare(false); setOldV(null)
    const off = engine().watch(chatId, (r) => { if (live && r.chatId === chatId) take(r) })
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
  useEffect(() => {
    if (old) setPointing(false)
    else setCompare(false)
  }, [old])

  // The older version, opened from its kept files beside the one of now.
  const [then, setThen] = useState<OpenPreview | null>(null)
  const thenKey = current?.kind === 'page' && against?.files?.length ? `${current.id}|${against.v}` : ''
  useEffect(() => {
    setThen(null)
    if (!thenKey) return
    const at = thenKey.lastIndexOf('|')
    let live = true
    let id = ''
    void engine().open(chatId, thenKey.slice(0, at), Number(thenKey.slice(at + 1))).then((o) => {
      if (!('id' in o)) return
      if (!live) return engine().close(o.id)
      id = o.id
      setThen(o)
    }, () => undefined)
    return () => { live = false; if (id) engine().close(id) }
  }, [chatId, thenKey])

  // A spot from a sent message.
  useEffect(() => {
    if (!spot || spot.chatId !== chatId || !result) return
    usePins.getState().clearSpot()
    const s = result.shown.find((x) => x.id === spot.marks.shownId)
    const m = spot.marks.marks.find((x) => x.n === spot.n)
    if (!s || !m) return say('That page is no longer on show.')
    setWanted(s.id)
    setOldV(null)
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
    setOldV(want.v ?? null)
  }, [want, chatId, result])

  // Hold B to see the version before. Escape leaves an older one.
  const can = useRef(false)
  can.current = versions.length > 1 && !old
  const older = useRef(false)
  older.current = !!old
  useEffect(() => {
    const typing = (e: KeyboardEvent): boolean => !!(e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]')
    const down = (e: KeyboardEvent): void => { if ((e.key === 'b' || e.key === 'B') && !e.ctrlKey && !e.metaKey && !e.altKey && !typing(e) && !useStore.getState().modal) { if (can.current) setPeek(true) } else if (e.key === 'Escape' && older.current && !e.defaultPrevented && !typing(e) && !useStore.getState().modal && !document.querySelector('[data-radix-popper-content-wrapper]')) { e.preventDefault(); setOldV(null) } }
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
    setOldV(null)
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
  // While there is something to point at or to send, a strip under the page holds it: the page ends above it, whole.
  const dock = !!page && !old && (pointing || pins.some((p) => p.shownId === page.shownId)) ? DOCK : 0
  const room = useMemo(() => ({ w: stage.w, h: Math.max(0, stage.h - dock) }), [stage.w, stage.h, dock])
  const f = useMemo(() => fit(size, room), [size, room])
  const other: Other | null = against ? { v: against.v, open: then?.v === against.v ? then : null, opens: !!thenKey, picture: shot || against.look } : null
  const online = async (on: boolean): Promise<void> => {
    if (!page) return
    try { setOpen(await engine().online(page.id, on)); setNonce((n) => n + 1) } catch (e) { say(e instanceof Error ? e.message : String(e)) }
  }

  return (
    <div ref={rootRef} className="rv flex h-full min-h-0 min-w-0 flex-col" data-chat={chatId} data-rv>
      {current && result && (
        <Bar
          result={result} current={current} old={old} size={size} scale={pageish(current) ? f.scale : 1} page={page}
          pointing={pointing} comparing={compare} narrow={narrow} tiny={tiny}
          onPick={(id) => { setWanted(id); setChip(null); setPointing(false); setOldV(null) }}
          onVersion={(v) => { setCompare(false); setOldV(v === current.version ? null : v) }}
          onCompare={() => { const last = versions[1]; if (last) { setOldV(last.v); setCompare(true) } }}
          onSize={setSize}
          onPoint={() => setPointing(!pointing)}
          onReload={() => setNonce((n) => n + 1)}
          onOnline={(on) => void online(on)}
          onStop={() => void engine().devStop(chatId)}
        />
      )}
      {current && old && (
        <Older
          key={current.id} shown={current} v={old} comparing={compare} narrow={narrow} lead={lead}
          onCompare={() => setCompare(!compare)} onNow={() => setOldV(null)}
          onBack={() => { setOldV(null); setChip(null) }}
        />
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
                chatId={chatId} shown={current} open={page} size={size} stage={room} dock={dock} tiny={tiny}
                pointing={pointing} setPointing={setPointing} other={other} compare={compare && !!old}
                nonce={nonce} lead={lead} teamBusy={teamBusy} anyBusy={anyBusy}
                reveal={reveal} onRevealed={() => setReveal(null)} say={say}
              />
            ) : <Waiting key={`${current.id}|${again}`} title={current.title} error={open && 'error' in open ? open.error : undefined} onAgain={() => setAgain((n) => n + 1)} />
          ) : <FileStage chatId={chatId} shown={current} old={against} kept={result.kept} compare={compare && !!old} stage={stage} />}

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
      </div>
    </div>
  )
}
