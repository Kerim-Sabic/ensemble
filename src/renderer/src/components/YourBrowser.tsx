// Settings › Browser and computer › Your browser: setting up the Ensemble extension in the person's own Brave,
// pairing it, and seeing what it is doing. The window only asks and shows; the main process owns the bridge.
// States, from BraveStatus: waiting (never paired: three steps), paired (open Brave to connect), connected
// (browser, tabs, agents), connected but outdated (reload the extension), off (the bridge is not running).

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, Check, Copy, FolderOpen, KeyRound, Link2Off, Pause, RefreshCw, TriangleAlert } from 'lucide-react'
import type { BraveStatus, Settings } from '@shared/types'
import { useStore } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Button, Segmented, Spinner } from './ui'

type Browser = 'Brave' | 'Chrome'
const browserOf = (status: BraveStatus | null): Browser => /chrom/i.test(status?.browser || '') ? 'Chrome' : 'Brave'

type Tone = 'ok' | 'warn' | 'quiet' | 'bad'
const DOT: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', quiet: 'bg-ink-4', bad: 'bg-bad' }

/** The person pressed Stop in the extension (or on a tab): the bridge says so in `error` and stays connected. */
export const stoppedInBrave = (s: BraveStatus | null): boolean => !!s && s.state === 'connected' && /pressed stop/i.test(s.error || '')

/** What the card says about the connection, in one chip. */
export function braveChip(s: BraveStatus | null, setting: Settings['yourBrowser']): { label: string; tone: Tone } {
  if (!s) return { label: 'Checking…', tone: 'quiet' }
  if (s.state === 'off') return { label: 'Not available', tone: 'quiet' }
  if (stoppedInBrave(s)) return { label: 'Stopped in ' + browserOf(s), tone: 'warn' }
  if (s.state === 'connected' && s.outdated) return { label: 'Needs a reload', tone: 'warn' }
  if (s.state === 'connected') return { label: setting === 'off' ? 'Connected · not in use' : 'Connected', tone: setting === 'off' ? 'quiet' : 'ok' }
  if (s.state === 'paired') return { label: 'Not connected', tone: 'quiet' }
  return { label: 'Not set up', tone: 'quiet' }
}

/** "9:42" until a time, never below zero. */
const left = (at: number, now: number): string => {
  const s = Math.max(0, Math.ceil((at - now) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function CopyButton({ text, label, compact, caption = 'Copy' }: { text: string; label: string; compact?: boolean; caption?: string }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  const copy = (): void => {
    void navigator.clipboard.writeText(text).then(() => {
      setDone(true)
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setDone(false), 1600)
    }).catch(() => useStore.getState().toast('Could not copy. Select the text and copy it manually.', 'warn'))
  }
  if (compact) {
    // Inside a sentence: an icon only, so the line reads on.
    return (
      <button type="button" aria-label={done ? 'Copied' : label} title={done ? 'Copied' : 'Copy'} onClick={copy}
        className="no-drag inline-grid size-6 shrink-0 place-items-center rounded-[7px] align-middle text-ink-3 transition-colors hover:bg-hover hover:text-ink">
        {done ? <Check className="size-3.5 text-ok" strokeWidth={2.5} /> : <Copy className="size-3.5" />}
      </button>
    )
  }
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-label={label}
      onClick={copy}
    >
      {done ? <Check className="size-3.5 text-ok" strokeWidth={2.5} /> : <Copy className="size-3.5" />} {done ? 'Copied' : caption}
    </Button>
  )
}

/** brave://extensions as text with a Copy button: the app cannot open browser pages itself. */
function ExtensionsAddress({ browser }: { browser: Browser }) {
  const address = browser === 'Chrome' ? 'chrome://extensions' : 'brave://extensions'
  return (
    <span className="inline-flex items-center gap-0.5 align-middle">
      <code className="selectable rounded-[6px] bg-surface px-1.5 py-0.5 font-mono text-[12px] text-ink shadow-[inset_0_0_0_1px_var(--line)]">{address}</code>
      <CopyButton compact text={address} label={`Copy ${address}`} />
    </span>
  )
}

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <li className="relative flex gap-3 pb-4 last:pb-0">
      {/* The thread between the steps. */}
      <span aria-hidden className="absolute top-7 bottom-1 left-[11px] w-px bg-line [li:last-child>&]:hidden" />
      <span className={cn('relative z-[1] grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold', done ? 'bg-ok text-inverse' : 'bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)]')}>
        {done ? <Check className="size-3.5" strokeWidth={3} /> : n}
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <div className="text-[13px] font-medium text-ink">{title}</div>
        <div className="mt-1 text-[12.5px] leading-relaxed text-ink-3">{children}</div>
      </div>
    </li>
  )
}

/** The one-time pairing code replaces the button that requested it. */
function PairingCode({ browser }: { browser: Browser }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [now, setNow] = useState(Date.now())
  const expired = !!code && now >= code.expiresAt
  useLayoutEffect(() => {
    // The new panel is taller than the button. Keep it inside the dialog
    // and preserve the keyboard user's place without moving on each tick.
    const el = panel.current
    if (!el || !code) return
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    if (document.activeElement === document.body) el.querySelector('button')?.focus({ preventScroll: true })
  }, [code])
  useEffect(() => {
    if (!code || expired) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [code, expired])
  const get = async (): Promise<void> => {
    setBusy(true)
    setIssue('')
    try {
      setCode(await api.bravePair())
      setNow(Date.now())
    } catch (e) {
      setIssue(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  if (!code || expired) {
    return (
      <div className="mt-2 space-y-2">
        {expired && <div className="text-[12px] text-ink-3">That code has run out. Codes last 10 minutes.</div>}
        <Button size="sm" variant="primary" disabled={busy} onClick={() => void get()}>
          {busy ? <Spinner className="size-3 text-inverse" /> : <KeyRound className="size-3.5" />} {expired ? 'Get a new code' : 'Get a pairing code'}
        </Button>
        {issue && <div role="alert" className="text-[12px] text-bad">{issue}</div>}
      </div>
    )
  }
  const shown = code.code.match(/.{1,4}/g)?.join(' ')
  return (
    <div ref={panel} className="mt-2 scroll-mb-3 rounded-[12px] bg-surface px-3.5 py-3 shadow-card" data-brave-code>
      <div className="flex items-center gap-3">
        <span aria-label={`Pairing code ${code.code.split('').join(' ')}`} className="selectable font-mono text-[15px] leading-snug font-semibold tracking-[0.03em] text-ink tabular-nums">
          {shown}
        </span>
        <span className="flex-1" />
        <CopyButton text={code.code} label="Copy the pairing code" />
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
        <span>
          In {browser}, click the Ensemble icon in the toolbar (or the puzzle piece, then Ensemble) and paste this code.
        </span>
        <span className="tabular-nums" aria-live="off">Expires in {left(code.expiresAt, now)}</span>
      </div>
    </div>
  )
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="min-w-0 flex-1 rounded-[10px] bg-surface px-3 py-2 shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="text-[18px] leading-tight font-semibold tabular-nums text-ink">{value}</div>
      <div className="mt-0.5 truncate text-[11.5px] text-ink-3">{label}</div>
    </div>
  )
}

/** The card. It reads the status from the store (the hub's 'brave' event) and asks once when it opens. */
export function YourBrowserCard({ setting }: { setting: Settings['yourBrowser'] }) {
  const status = useStore((s) => s.brave)
  const [issue, setIssue] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    const before = useStore.getState().brave
    void api.braveStatus().then(
      (s) => live && useStore.getState().brave === before && useStore.setState({ brave: s }),
      (e) => live && setIssue(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [])
  const useMac = useStore((s) => s.env.platform === 'darwin')
  const [choice, choose] = useState<Browser>('Brave')
  const browser = status?.state === 'waiting' ? choice : browserOf(status)
  const chip = braveChip(status, setting)
  const unpair = async (): Promise<void> => {
    setBusy(true)
    setIssue('')
    try {
      useStore.setState({ brave: await api.braveUnpair() })
    } catch (e) {
      setIssue(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const openFolder = (): void => void api.braveOpenFolder().catch((e) => setIssue(errorText(e)))

  let body: ReactNode = null
  if (!status) {
    body = <div className="flex items-center gap-2 text-[12.5px] text-ink-3"><Spinner className="size-3" /> Looking for the extension…</div>
  } else if (status.state === 'off') {
    // No bridge at all: a test run, or it could not start (then it says why).
    body = <p className="text-[12.5px] leading-relaxed text-ink-3">{status.error || 'Your browser cannot be connected in this run of Ensemble.'}</p>
  } else if (status.state === 'waiting') {
    body = (
      <ol className="mt-1">
        <Step n={1} title="Open your extensions page">
          <div className="mb-2">
            <Segmented<Browser> value={choice} onChange={choose} options={[{ value: 'Brave', label: 'Brave' }, { value: 'Chrome', label: 'Chrome' }]} />
          </div>
          Paste <ExtensionsAddress browser={browser} /> into the {browser} address bar. Turn on <strong className="font-medium text-ink">Developer mode</strong> at the top right.
        </Step>
        <Step n={2} title="Load the included extension">
          Click <strong className="font-medium text-ink">Load unpacked</strong>. {useMac ? 'Press ⇧⌘G in the folder picker, paste this path and select the folder.' : 'Paste the path below in the folder box and choose Select Folder.'}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <CopyButton text={status.folder} label="Copy folder path" caption="Copy folder path" />
            <Button size="sm" variant="ghost" onClick={openFolder}>
              <FolderOpen className="size-3.5" /> Show the folder
            </Button>
          </div>
          <span className="selectable mt-1 block truncate text-left font-mono text-[11px] text-ink-3" dir="rtl" title={status.folder}><bdi dir="ltr">{status.folder}</bdi></span>
        </Step>
        <Step n={3} title="Pair once for your team">
          All your connected Claude, ChatGPT and Gemini accounts share this browser profile.
          <PairingCode browser={browser} />
        </Step>
      </ol>
    )
  } else if (status.state === 'paired') {
    body = (
      <div className="space-y-3">
        <div className="flex items-start gap-3 rounded-[12px] bg-surface px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
          <AppWindow className="mt-0.5 size-4 shrink-0 text-ink-3" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-ink">Open {browser} to connect</div>
            <div className="mt-0.5 text-[12.5px] leading-relaxed text-ink-3">{browser} is paired. If it is already open, check that the extension is enabled and press Resume if needed.</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void unpair()}>
            <Link2Off className="size-3.5" /> Forget this browser
          </Button>
        </div>
      </div>
    )
  } else {
    body = (
      <div className="space-y-3">
        {stoppedInBrave(status) ? (
          <div role="status" className="flex items-start gap-2.5 rounded-[12px] bg-warn-soft px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]">
            <Pause className="mt-0.5 size-4 shrink-0 text-warn" />
            <span className="min-w-0">
              <span className="block font-medium text-ink">Agents are stopped in {browser}</span>
              Stop cleared temporary approvals. Click <span className="text-ink">Resume</span> in the Ensemble extension.{' '}
              {setting === 'off'
                ? 'Agents still need you to turn on browser access here.'
                : setting === 'on'
                  ? 'With Always selected, agents can use any site in any chat without asking.'
                  : 'Ask first will prompt again for each chat and site. Full access skips these prompts.'}
            </span>
          </div>
        ) : status.error && (
          <div role="status" className="flex items-start gap-2 text-[12.5px] leading-relaxed text-warn">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span className="selectable min-w-0">{status.error}</span>
          </div>
        )}
        {status.outdated && (
          <div role="status" className="flex items-start gap-2.5 rounded-[12px] bg-warn-soft px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_28%,transparent)]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" />
            <span className="min-w-0">
              <span className="block font-medium text-ink">The extension in {browser} needs a reload</span>
              Ensemble was updated. Open <ExtensionsAddress browser={browser} /> and press the <RefreshCw className="inline size-3 align-[-1px]" /> reload button on Ensemble. Until then agents cannot use {browser}.
            </span>
          </div>
        )}
        <div className="flex items-center gap-3 rounded-[12px] bg-surface px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)]">
          <AppWindow className="size-4 shrink-0 text-ink-3" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-ink">{status.browser || 'Your browser'}</div>
            <div className="truncate text-[12px] text-ink-3">Ensemble extension {status.extensionVersion || ''} · this computer only</div>
          </div>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void unpair()}>
            <Link2Off className="size-3.5" /> Disconnect
          </Button>
        </div>
        <div className="flex gap-2">
          <Stat value={status.tabs} label={status.tabs === 1 ? 'tab open' : 'tabs open'} />
          <Stat value={status.agentTabs} label={status.agentTabs === 1 ? 'tab opened by agents' : 'tabs opened by agents'} />
        </div>
        {!stoppedInBrave(status) && setting !== 'off' && (
          <p className="text-[12px] leading-relaxed text-ink-3">
            Agents open tabs in the Ensemble group. You enter passwords yourself. To stop agents, use the extension in {browser} or the Stop button on the tab.
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="mt-3 rounded-[16px] bg-surface-2 p-4 shadow-[inset_0_0_0_1px_var(--line)]" data-brave-state={stoppedInBrave(status) ? 'stopped' : status?.outdated ? 'outdated' : status?.state || 'loading'}>
      <div className="mb-3 flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-surface text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <AppWindow className="size-4" strokeWidth={1.8} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-ink">Your browser</div>
          <div className="truncate text-[12px] text-ink-3">Brave or Chrome · one paired profile at a time</div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[11.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
          <span className={cn('size-1.5 rounded-full', DOT[chip.tone])} />
          {chip.label}
        </span>
      </div>
      {setting === 'off' && status?.state !== 'off' && (
        <p className="mb-3 text-[12.5px] leading-relaxed text-ink-3">Agents will not use your browser while this is off. You can still set it up now.</p>
      )}
      {body}
      {issue && <div role="alert" className="selectable mt-3 rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">{issue}</div>}
    </div>
  )
}
