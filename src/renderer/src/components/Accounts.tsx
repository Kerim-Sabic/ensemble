import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, Check, ChevronDown, CircleAlert, ExternalLink, LogIn, LogOut, RefreshCw, Sparkles, Trash2, X } from 'lucide-react'
import { ACCENTS, type AccentKey, type Account, type AccountCandidate, type Provider, type SetupStatus } from '@shared/types'
import { adviseModel, budgetOf, modelForTier } from '@shared/budget'
import { aboutDay, endWords } from '@shared/signin'
import { leadOf, useStore } from '@/store'
import { ACCENT, EFFORT_HINT, PERSISTENT, accentVars, api, cn, effortChoices, effortLabel, tildify, until } from '@/lib/util'
import { Button, IconButton, Menu, MenuItem, Modal, Row, Spinner, Toggle, inputClass } from './ui'
import { Orb, UsageBar } from './Orb'
import { AccountResets } from './Resets'
import { ModelRefresh } from './ModelRefresh'
import { useEffortForAll } from './EffortStrip'
import { useSignInNews } from './SignInNotice'
import { GeminiAllowance } from './GeminiAllowance'
import { YearPanel, YearRow } from './YearSignIn'

const PROVIDER: Record<Provider, { name: string; blurb: string; accent: AccentKey }> = {
  // Not added here: the Operator is turned on in Settings › Operator.
  operator: { name: 'Operator', blurb: 'Errands on the web, with a computer and browser of its own', accent: 'blue' },
  claude: { name: 'Claude', blurb: 'Claude Code, on your Claude plan', accent: 'clay' },
  chatgpt: { name: 'ChatGPT', blurb: 'Codex, on your ChatGPT plan. Can make images.', accent: 'green' },
  gemini: { name: 'Gemini', blurb: 'Use the Google account you use with Antigravity CLI', accent: 'blue' },
  grok: { name: 'Grok', blurb: 'Grok Build, on your SuperGrok or X Premium+ plan', accent: 'slate' },
}

// ───────────── Gemini ─────────────
// One Gemini per computer: it runs through Google's Antigravity CLI, which has one active Google sign-in.

// Google's "Get started" page for the CLI: the install steps are on it without needing a tab chosen.
export const GEMINI_DOCS = 'https://antigravity.google/docs/cli'
/** Which Google sign-in Ensemble expects, and who pays when the CLI uses another. */
export const GEMINI_BILLING = 'Ensemble expects a personal Google sign-in (Google AI Pro or free). If the CLI is signed in with a Google Cloud project, usage is billed to that project.'

/** How Gemini can be set up here: Google's helper is there, can be downloaded when needed, or has to be installed by hand. */
export type GeminiWay = 'ready' | 'download' | 'unsupported'
export function geminiWay(status: SetupStatus | null | undefined): GeminiWay {
  if (!status || status.gemini === undefined || status.gemini) return 'ready'
  return status.geminiCanDownload ? 'download' : 'unsupported'
}

/** Screenshot runs in the demo hand in how Gemini's helper stands, since the real check is not there. */
export function withDemoSetup(status: SetupStatus, demo: boolean): SetupStatus {
  const fake = demo ? (window as unknown as { __demoSetup?: Partial<SetupStatus> }).__demoSetup : undefined
  return fake ? { ...status, ...fake } : status
}

/** A four-point star in Google blue: the sign that this is the Gemini choice. */
export function GeminiMark({ size = 14, className }: { size?: number; className?: string }) {
  const id = useId()
  return (
    <svg aria-hidden viewBox="0 0 24 24" width={size} height={size} className={className}>
      <defs>
        <linearGradient id={id} x1="4" y1="20" x2="20" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2f6bff" />
          <stop offset="0.55" stopColor="#4d8dff" />
          <stop offset="1" stopColor="#8ab8ff" />
        </linearGradient>
      </defs>
      <path d="M12 1.5c.5 5.9 4.6 10 10.5 10.5C16.6 12.5 12.5 16.6 12 22.5 11.5 16.6 7.4 12.5 1.5 12 7.4 11.5 11.5 7.4 12 1.5Z" fill={`url(#${id})`} />
    </svg>
  )
}

/** The chip that says which plan this runs on. */
export function GoogleProChip() {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[color-mix(in_oklab,#3b82f6_12%,transparent)] px-2 py-px text-[11px] font-medium text-[#2457c5] dark:text-[#8ab4ff]">
      <GeminiMark size={10} /> Works with Google AI Pro
    </span>
  )
}

/** Shown where Gemini cannot be set up from here: the way in is Google's own install steps. */
export function GeminiManual({ onRecheck, checking }: { onRecheck(): void; checking: boolean }) {
  return (
    <div role="note" className="flex flex-col gap-2.5 rounded-[11px] bg-surface-2 px-3.5 py-3 text-left text-[12.5px] leading-snug text-ink-2">
      <span>Ensemble cannot set up Google’s sign-in helper on this computer. Install the Antigravity CLI from Google, then check again.</span>
      <span className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => void api.openExternal(GEMINI_DOCS)}>
          <ExternalLink className="size-3.5" /> Open the install steps
        </Button>
        <Button size="sm" variant="ghost" disabled={checking} onClick={onRecheck}>
          {checking ? <Spinner /> : <RefreshCw className="size-3.5" />} Check again
        </Button>
      </span>
    </div>
  )
}

// ───────────── Grok ─────────────
// Any number of Grok accounts, each with a folder of its own. They run through xAI's Grok Build program, which Ensemble
// can fetch when it is missing: only after a press on a button that says so.

export const GROK_DOCS = 'https://docs.x.ai/build/overview'
/** Said next to every button that would fetch the program first. */
export const GROK_DOWNLOAD = 'The first time, Ensemble downloads Grok Build from xAI (about 180 MB), then opens xAI’s sign-in page in your browser.'

export function grokWay(status: SetupStatus | null | undefined): GeminiWay {
  if (!status || status.grok === undefined || status.grok) return 'ready'
  return status.grokCanDownload ? 'download' : 'unsupported'
}

/** Shown where Grok Build cannot be fetched for this computer. */
export function GrokManual({ onRecheck, checking }: { onRecheck(): void; checking: boolean }) {
  return (
    <div role="note" className="flex flex-col gap-2.5 rounded-[11px] bg-surface-2 px-3.5 py-3 text-left text-[12.5px] leading-snug text-ink-2">
      <span>Ensemble cannot set up Grok Build on this computer. Install it from xAI, then check again.</span>
      <span className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={() => void api.openExternal(GROK_DOCS)}>
          <ExternalLink className="size-3.5" /> Open the install steps
        </Button>
        <Button size="sm" variant="ghost" disabled={checking} onClick={onRecheck}>
          {checking ? <Spinner /> : <RefreshCw className="size-3.5" />} Check again
        </Button>
      </span>
    </div>
  )
}

export function Picker<T extends string>({
  value,
  options,
  footer,
  onChange,
  placeholder,
  width,
}: {
  value: T | null
  options: { value: T; label: string; hint?: ReactNode }[]
  footer?: ReactNode
  onChange(v: T): void
  placeholder?: string
  width?: number
}) {
  const current = options.find((o) => o.value === value)
  return (
    <Menu
      align="end"
      width={width || 220}
      trigger={
        <button className="flex h-8 max-w-[240px] items-center gap-2 rounded-[9px] bg-surface-2 pr-2 pl-3 text-[13px] shadow-[inset_0_0_0_1px_var(--line)] hover:bg-surface-3">
          <span className="truncate">{current?.label || placeholder || 'Choose'}</span>
          <ChevronDown className="size-3.5 shrink-0 text-ink-3" />
        </button>
      }
    >
      {options.map((o) => (
        <MenuItem key={o.value} checked={o.value === value} hint={o.hint ? <span className="block max-w-[264px] whitespace-normal">{o.hint}</span> : undefined} onSelect={() => onChange(o.value)}>
          {o.label}
        </MenuItem>
      ))}
      {footer}
    </Menu>
  )
}

/** The waiting room while the provider's own sign-in runs in the browser. */
export function SignInPanel({ account, onDone, onYear, next }: { account: Account; onDone?(): void; /** Offers to keep it for a year next. */ onYear?(): void; /** Another sign-in that needs the same. */ next?: { name: string; go(): void } }) {
  const progress = useStore((s) => s.logins[account.id])
  const demo = useStore(s => s.env.demo)
  const [code, setCode] = useState('')
  const state = progress?.state || 'starting'
  const gemini = account.provider === 'gemini'
  const grok = account.provider === 'grok'

  const ready = useStore((s) => s.statuses[account.id]?.state === 'ready')

  if (state === 'success') {
    return (
      <div className="flex flex-col items-center px-6 py-8 text-center">
        <span className="flex size-11 animate-pop items-center justify-center rounded-full bg-ok-soft text-ok">
          <Check className="size-5" strokeWidth={2.5} />
        </span>
        <div className="mt-3.5 text-[15px] font-semibold">{gemini && demo ? 'Gemini demo connected' : account.name + ' is signed in'}</div>
        {progress?.other ? (
          <p className="selectable mt-1 max-w-[360px] text-[13px] leading-relaxed text-ink-2" data-other-account>
            Your browser signed in as <span className="font-medium break-all text-ink">{progress.other.now}</span>. Until now {account.name} was <span className="font-medium break-all text-ink">{progress.other.was}</span>. Its work now uses the new account. If that is not what you want, sign in again with the other one.
          </p>
        ) : <p className="mt-1 max-w-[340px] text-[13px] leading-relaxed text-ink-2">It is on the team and ready to work.{onYear ? ' Claude ends this sign-in on a set date. One more step keeps it for a year.' : ''}</p>}
        {(onDone || progress?.other) && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {progress?.other && <Button variant="secondary" onClick={() => void api.login(account.id)}>Sign in again</Button>}
            {onDone && <Button variant={next || onYear ? 'secondary' : 'primary'} onClick={onDone}>Done</Button>}
            {next && <Button variant={onYear ? 'secondary' : 'primary'} onClick={next.go}>Next: {next.name}</Button>}
            {onYear && <Button variant="primary" onClick={onYear}>Keep it for a year</Button>}
          </div>
        )}
      </div>
    )
  }

  if (state === 'failed' || state === 'cancelled') {
    return (
      <div className="flex flex-col items-center px-6 py-8 text-center">
        <span className="flex size-11 items-center justify-center rounded-full bg-bad-soft text-bad">
          <CircleAlert className="size-5" />
        </span>
        <div className="mt-3.5 text-[15px] font-semibold">{state === 'cancelled' ? 'Sign-in cancelled' : 'Sign-in did not finish'}</div>
        {state === 'cancelled' && ready && <p className="mt-1 max-w-[340px] text-[13px] text-ink-2">{account.name} is still signed in, as before.</p>}
        {progress?.message && <p className="selectable mt-1 max-w-[340px] text-[13px] text-ink-2">{progress.message}</p>}
        {gemini && state === 'failed' && !progress?.message && <p className="mt-1 max-w-[340px] text-[13px] text-ink-2">Google’s sign-in did not finish. Nothing was changed.</p>}
        <div className="mt-5 flex items-center gap-2">
          {/* A renewal that was called off: the account works as before, so there is a way back to it. */}
          {ready && onDone && <Button variant="secondary" onClick={onDone}>Back</Button>}
          <Button variant="primary" onClick={() => void api.login(account.id)}>
            Try again
          </Button>
        </div>
        {gemini && (
          <button onClick={() => void api.openExternal(GEMINI_DOCS)} className="mt-3 flex items-center gap-1.5 rounded-[7px] text-[12.5px] font-medium text-link hover:underline focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
            <ExternalLink className="size-3.5" /> Install Google’s helper yourself
          </button>
        )}
      </div>
    )
  }

  // Gemini and Grok first fetch their program when it is missing (a one-time download), then open the browser.
  if ((gemini || (grok && !demo)) && state === 'starting') {
    const pct = typeof progress?.pct === 'number' ? Math.max(0, Math.min(100, Math.round(progress.pct))) : undefined
    return (
      <div className="flex flex-col items-center px-6 py-7 text-center" style={accentVars(account.accent)} role="status" aria-live="polite">
        <Orb account={account} size={44} live />
        <div className="mt-4 text-[15px] font-semibold">{pct === undefined ? `Getting ${PROVIDER[account.provider].name} ready` : grok ? 'Downloading Grok Build' : 'Downloading Google’s sign-in helper'}</div>
        <p className="mt-1.5 max-w-[340px] text-[13px] leading-relaxed text-ink-2">
          {(!grok || pct === undefined) && progress?.message || (grok ? (pct === undefined ? 'An xAI sign-in page opens in your browser next.' : 'A one-time download from xAI, about 180 MB. Its sign-in page opens in your browser when it finishes.') : pct === undefined ? 'A Google sign-in page opens in your browser next.' : 'A one-time download, about 300 MB. Google’s sign-in page opens in your browser when it finishes.')}
        </p>
        {pct !== undefined ? (
          <div className="mt-4 w-full max-w-[300px]">
            <div className="flex items-center justify-between text-[12px] text-ink-3">
              <span>Downloading</span>
              <span className="tabular">{pct}%</span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Download progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="h-full rounded-full bg-[var(--a2)] transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
          </div>
        ) : (
          <div className="mt-4 flex items-center gap-2 text-[12.5px] text-ink-3">
            <Spinner /> One moment…
          </div>
        )}
        <Button variant="ghost" size="sm" className="mt-5" onClick={() => void api.cancelLogin(account.id)}>
          Cancel
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col items-center px-6 py-7 text-center" style={accentVars(account.accent)}>
      <Orb account={account} size={44} live />
      <div className="mt-4 text-[15px] font-semibold">{gemini ? (demo ? 'Connecting the demo account' : 'Finish signing in with Google') : 'Finish signing in in your browser'}</div>
      <p className="mt-1.5 max-w-[340px] text-[13px] leading-relaxed text-ink-2">
        {gemini ? (
          demo ? 'Simulating Google sign-in. No browser will open.' : 'Choose your Google account in the browser, then come back here. For Google AI Pro, use the account on your plan.'
        ) : (
          <>
            {grok ? 'An xAI' : `A ${PROVIDER[account.provider].name}`} sign-in page just opened. Choose the account you want for <span className="font-medium text-ink">{account.name}</span>, then come back here.
          </>
        )}
      </p>
      {ready && !gemini && !grok && <p className="mt-1.5 max-w-[340px] text-[12.5px] leading-relaxed text-ink-3" data-stays>{account.name} stays signed in as before until you finish there.</p>}
      {progress?.code && (
        <div className="mt-4 rounded-[12px] bg-surface-2 px-5 py-3">
          <div className="text-[12px] text-ink-2">Check that the page shows this code</div>
          <div className="selectable tabular mt-1 font-mono text-[20px] font-semibold tracking-[0.08em]" data-login-code>{progress.code}</div>
        </div>
      )}
      <div className="mt-4 flex items-center gap-2 text-[12.5px] text-ink-3">
        <Spinner /> <span role={gemini ? 'status' : undefined}>{gemini && demo ? 'One moment…' : 'Waiting for you…'}</span>
      </div>
      {progress?.url && (
        <button onClick={() => void api.openExternal(progress.url as string)} className="mt-4 flex items-center gap-1.5 text-[12.5px] font-medium text-link hover:underline">
          <ExternalLink className="size-3.5" /> {gemini ? 'Open Google’s sign-in page again' : 'Open the sign-in page again'}
        </button>
      )}
      {account.provider === 'claude' && (
        <div className="mt-5 w-full max-w-[340px]">
          <div className="mb-1.5 text-left text-[11.5px] text-ink-3">If the page shows you a code instead, paste it here:</div>
          <div className="flex gap-2">
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" className={inputClass} />
            <Button
              disabled={!code.trim()}
              onClick={() => {
                void api.submitLoginCode(account.id, code)
                setCode('')
              }}
            >
              Submit
            </Button>
          </div>
        </div>
      )}
      <Button variant="ghost" size="sm" className="mt-5" onClick={() => void api.cancelLogin(account.id)}>
        Cancel
      </Button>
    </div>
  )
}

function CandidateRow({ c, onAdd, busy }: { c: AccountCandidate; onAdd(): void; busy: boolean }) {
  const home = useStore((s) => s.env.home)
  return (
    <div className="flex items-center gap-3 rounded-[12px] px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--line)]">
      <Orb account={{ accent: PROVIDER[c.provider].accent }} size={26} off={!c.signedIn} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[13.5px] font-medium">{c.suggestedName}</span>
          <span className="text-[11.5px] text-ink-3">
            {PROVIDER[c.provider].name}
            {c.plan ? ` · ${c.plan}` : ''}
          </span>
        </div>
        <div className="truncate text-[12px] text-ink-3">{c.signedIn ? c.email || (c.provider === 'gemini' ? 'Google sign-in on this computer' : tildify(c.configDir || (c.provider === 'claude' ? '~/.claude' : c.provider === 'grok' ? '~/.grok' : '~/.codex'), home)) : 'Signed out'}</div>
      </div>
      <Button size="sm" variant={c.signedIn ? 'primary' : 'secondary'} disabled={busy} onClick={onAdd}>
        {c.signedIn ? 'Add' : 'Sign in'}
      </Button>
    </div>
  )
}

export function AddAccountDialog() {
  const open = useStore((s) => s.modal?.kind === 'add-account')
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const accounts = useStore((s) => s.accounts)
  const [candidates, setCandidates] = useState<AccountCandidate[] | null>(null)
  const [step, setStep] = useState<{ kind: 'pick' } | { kind: 'name'; provider: Provider } | { kind: 'signin'; id: string }>({ kind: 'pick' })
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState<SetupStatus | null>(null)
  const [checking, setChecking] = useState(false)
  const [problem, setProblem] = useState('')
  const demo = useStore((s) => s.env.demo)
  const statuses = useStore((s) => s.statuses)

  const loadSetup = async (): Promise<void> => setSetup(withDemoSetup(await api.setupStatus(), demo))
  useEffect(() => {
    if (!open) return
    setStep({ kind: 'pick' })
    setName('')
    setProblem('')
    setCandidates(null)
    void api.discoverAccounts().then(setCandidates, () => setCandidates([]))
    void loadSetup().catch(() => setSetup(null))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])
  const gemini = accounts.find((a) => a.provider === 'gemini')
  const geminiOn = !!gemini && statuses[gemini.id]?.state === 'ready'
  const way = geminiWay(setup)
  const grok = grokWay(setup)
  // Only one Gemini lives on a computer, so a Google sign-in found on it is offered only while none is on the team.
  const shown = (candidates || []).filter((c) => c.provider !== 'gemini' || !gemini)

  const close = (): void => setModal(null)
  const signingIn = step.kind === 'signin' ? accounts.find((a) => a.id === step.id) : undefined

  const addExisting = async (c: AccountCandidate): Promise<void> => {
    setBusy(true)
    const a = await run(api.addAccount({ name: c.suggestedName, provider: c.provider, configDir: c.configDir }))
    setBusy(false)
    if (!a) return
    if (c.signedIn) {
      setCandidates((list) => (list || []).filter((x) => x !== c))
    } else {
      await run(api.login(a.id))
      setStep({ kind: 'signin', id: a.id })
    }
  }

  /** The one Gemini: an account already on the team (signed out) is signed in again, never added twice. */
  const startGemini = async (): Promise<void> => {
    setProblem('')
    setBusy(true)
    const a = gemini || (await run(api.addAccount({ name: PROVIDER.gemini.name, provider: 'gemini', configDir: null })))
    if (!a) {
      setBusy(false)
      setProblem('Gemini could not be set up for sign-in. Try again in a moment.')
      return
    }
    await run(api.login(a.id))
    setBusy(false)
    setStep({ kind: 'signin', id: a.id })
  }

  const createNew = async (provider: Provider): Promise<void> => {
    setBusy(true)
    const a = await run(api.addAccount({ name: name.trim() || PROVIDER[provider].name, provider, create: true }))
    setBusy(false)
    if (!a) return
    await run(api.login(a.id))
    setStep({ kind: 'signin', id: a.id })
  }

  return (
    <Modal
      open={open}
      onClose={close}
      width={500}
      title={step.kind === 'signin' ? 'Sign in' : step.kind === 'name' ? `New ${PROVIDER[step.provider].name} account` : 'Add an account'}
      description={step.kind === 'pick' ? 'Each account joins the team with its own allowance.' : undefined}
    >
      {step.kind === 'pick' && (
        <div className="space-y-5 overflow-y-auto px-6 pt-3 pb-6">
          {candidates === null ? (
            <div className="flex items-center gap-2 py-3 text-[13px] text-ink-3">
              <Spinner /> Looking for accounts on this computer…
            </div>
          ) : (
            shown.length > 0 && (
              <section>
                <div className="mb-2 text-[12px] font-medium text-ink-3">Already on this computer</div>
                <div className="space-y-1.5">
                  {shown.map((c) => (
                    <CandidateRow key={`${c.provider}:${c.configDir}`} c={c} busy={busy} onAdd={() => void addExisting(c)} />
                  ))}
                </div>
              </section>
            )
          )}
          <section>
            <div className="mb-2 text-[12px] font-medium text-ink-3">Sign in to another account</div>
            <div className="grid grid-cols-2 gap-2">
              {(['claude', 'chatgpt'] as Provider[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setStep({ kind: 'name', provider: p })}
                  className="flex flex-col items-start rounded-[14px] px-4 py-3.5 text-left shadow-[inset_0_0_0_1px_var(--line)] transition-all duration-150 hover:-translate-y-px hover:bg-surface-2 hover:shadow-[inset_0_0_0_1px_var(--line-2)]"
                >
                  <Orb account={{ accent: PROVIDER[p].accent }} size={28} />
                  <span className="mt-3 text-[14px] font-semibold">{PROVIDER[p].name}</span>
                  <span className="mt-0.5 text-[12px] leading-snug text-ink-3">{PROVIDER[p].blurb}</span>
                </button>
              ))}
              <div className="col-span-2 rounded-[14px] px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" data-gemini>
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
                  <Orb account={{ accent: PROVIDER.gemini.accent }} size={28} />
                  <div className="min-w-0 flex-1 basis-[200px]">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-[14px] font-semibold">Gemini</span>
                      <GoogleProChip />
                    </div>
                    <div className="mt-0.5 text-[12px] leading-snug text-ink-3">
                      {geminiOn ? 'One active sign-in, shared with Antigravity CLI.' : way === 'download' ? 'First use downloads Google’s Antigravity CLI (about 300 MB), then opens Google sign-in.' : demo ? 'Try a simulated Google account. No browser or subscription needed.' : 'Use the Google sign-in shared with Antigravity CLI. No API key needed.'}
                    </div>
                    {/* Ensemble cannot tell from the CLI which kind of Google sign-in is active, so the card says what it expects. */}
                    {!demo && (
                      <div className="mt-1 text-[11.5px] leading-snug text-ink-3" data-gemini-billing>
                        {GEMINI_BILLING}
                      </div>
                    )}
                  </div>
                  {geminiOn ? (
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                      <Check className="size-3.5 text-ok" strokeWidth={2.5} /> On the team
                    </span>
                  ) : way === 'unsupported' ? null : (
                    <Button variant="secondary" disabled={busy} onClick={() => void startGemini()}>
                      {busy ? <Spinner /> : <GeminiMark size={14} />} {way === 'download' && !gemini ? 'Set up Gemini' : 'Sign in with Google'}
                    </Button>
                  )}
                </div>
                {way === 'unsupported' && !geminiOn && (
                  <div className="mt-3">
                    <GeminiManual
                      checking={checking}
                      onRecheck={() => {
                        setChecking(true)
                        void loadSetup().finally(() => setChecking(false))
                      }}
                    />
                  </div>
                )}
                {problem && (
                  <p role="alert" className="mt-3 flex items-start gap-2 rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] text-bad">
                    <CircleAlert className="mt-px size-4 shrink-0" /> <span>{problem}</span>
                  </p>
                )}
              </div>
              <div className="col-span-2 rounded-[14px] px-4 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]" data-grok>
                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
                  <Orb account={{ accent: PROVIDER.grok.accent }} size={28} />
                  <div className="min-w-0 flex-1 basis-[200px]">
                    <span className="text-[14px] font-semibold">Grok</span>
                    <div className="mt-0.5 text-[12px] leading-snug text-ink-3">{PROVIDER.grok.blurb}</div>
                    <button onClick={() => setModal({ kind: 'grok-bot' })} className="mt-1 rounded-[6px] text-[12px] font-medium text-link hover:underline focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">Send work to Grok Bot instead</button>
                  </div>
                  {grok !== 'unsupported' && (
                    <Button variant="secondary" disabled={busy} onClick={() => setStep({ kind: 'name', provider: 'grok' })}>
                      {grok === 'download' ? 'Set up Grok' : 'Sign in with Grok'}
                    </Button>
                  )}
                </div>
                {grok === 'unsupported' && (
                  <div className="mt-3">
                    <GrokManual
                      checking={checking}
                      onRecheck={() => {
                        setChecking(true)
                        void loadSetup().finally(() => setChecking(false))
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {step.kind === 'name' && (
        <div className="px-6 pt-3 pb-6">
          <label className="mb-1.5 block text-[12px] font-medium text-ink-2">What should this teammate be called?</label>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !busy && void createNew(step.provider)}
            placeholder={step.provider === 'claude' ? 'For example: Work, Claude 4' : step.provider === 'grok' ? 'For example: Grok, Second opinion' : 'For example: ChatGPT, Images'}
            className={inputClass}
          />
          <p className="mt-2.5 text-[12px] leading-relaxed text-ink-3">
            {step.provider !== 'grok' ? `Next, a ${PROVIDER[step.provider].name} sign-in page opens in your browser.` : grok === 'download' ? GROK_DOWNLOAD : 'Next, an xAI sign-in page opens in your browser.'} Sign in with the account you want here. Its sign-in is kept in its own folder, separate from your other accounts.
          </p>
          <div className="mt-5 flex justify-between">
            <Button variant="ghost" onClick={() => setStep({ kind: 'pick' })}>
              <ArrowLeft className="size-3.5" /> Back
            </Button>
            <Button variant="primary" disabled={busy} onClick={() => void createNew(step.provider)}>
              {busy ? <Spinner className="text-inverse" /> : <LogIn className="size-3.5" />} {step.provider === 'grok' && grok === 'download' ? 'Download and sign in' : 'Continue to sign-in'}
            </Button>
          </div>
        </div>
      )}

      {step.kind === 'signin' && signingIn && <SignInPanel account={signingIn} onDone={close} />}
    </Modal>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-2 text-[12px] font-medium text-ink-3">{title}</div>
      {children}
    </section>
  )
}

export function AccountSheet() {
  const id = useStore((s) => (s.modal?.kind === 'account' ? s.modal.id : null))
  const account = useStore((s) => s.accounts.find((a) => a.id === id))
  const status = useStore((s) => (id ? s.statuses[id] : undefined))
  const usage = useStore((s) => (id ? s.usage[id] : undefined))
  const login = useStore((s) => (id ? s.logins[id] : undefined))
  const isLead = useStore((s) => leadOf(s)?.id === id)
  const accounts = useStore((s) => s.accounts)
  const home = useStore((s) => s.env.home)
  const smart = useStore((s) => s.settings.smartModels)
  const autoUpdateClaude = useStore(s => s.settings.autoUpdateClaude === true)
  const [canUpdate, setCanUpdate] = useState(false)
  /** Signing in to Grok would fetch its program first: the button then says so. */
  const [fetchesGrok, setFetchesGrok] = useState(false)
  useEffect(() => {
    if (account?.provider !== 'claude' && account?.provider !== 'grok') return
    let active = true
    void api.setupStatus().then(info => { if (active) { setCanUpdate(!!info.claudeCanUpdate); setFetchesGrok(grokWay(info) === 'download') } }).catch(() => {})
    return () => { active = false }
  }, [account?.provider, id])
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const effortForAll = useEffortForAll(account)
  const [refreshing, setRefreshing] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  // How the allowance stands against the time it has to last, and what the app runs because of it.
  const budget = useMemo(() => budgetOf(usage), [usage])
  const advice = smart && account?.provider === 'claude' && !account.model ? adviseModel(budget, isLead ? 'lead' : 'worker') : null

  const signIn = useStore((s) => s.modal?.kind === 'account' && !!s.modal.signIn)
  const year = useStore((s) => s.modal?.kind === 'account' && !!s.modal.year)
  const news = useSignInNews()
  // The notice's button begins the sign-in at once; a sheet opened any other way begins nothing.
  useEffect(() => {
    setSigningIn(signIn && !!id)
    if (signIn && id) void run(api.login(id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, signIn])
  // The Operator has no sign-in or allowance of its own: everything about it lives in Settings › Operator.
  const operator = account?.provider === 'operator'
  useEffect(() => {
    if (operator) setModal({ kind: 'settings' })
  }, [operator, setModal])

  if (!account || operator) return <Modal open={false} onClose={() => setModal(null)} title="Account" children={null} />

  const close = (): void => setModal(null)
  const out = status?.state === 'signed-out'
  // Only Claude plans meter their strongest model on its own, so only there is the model chosen from the allowance.
  const auto = smart && account.provider === 'claude'
  const models = [
    { value: '', label: auto ? 'Best for the allowance' : 'Account default', hint: auto ? 'The strongest model the allowance can afford, chosen each time it starts' : 'Whatever this account is set to use' },
    ...(status?.models || []).filter((m) => m.value).map((m) => ({ value: m.value, label: m.label, hint: m.description })),
  ]
  // Gemini and Grok list only the efforts their models return: no guessing a set for it.
  const efforts =
    status?.models?.find(m => account.model && account.model !== 'default' ? m.value === account.model : m.isDefault)?.efforts?.filter((e) => e !== 'ultra') ||
    (account.provider === 'claude' ? ['low', 'medium', 'high', 'xhigh', 'max'] : account.provider === 'gemini' || account.provider === 'grok' ? [] : ['low', 'medium', 'high'])
  // Persistent only when the model lists it; an effort set by hand that this model lacks is kept, and said so.
  const effortsOf = effortChoices(efforts, account.effort)
  const effortOptions = [
    { value: '', label: 'Default', hint: 'Use the model’s usual effort' },
    ...(effortsOf.persistent ? [{ value: PERSISTENT, label: 'Persistent reasoning', hint: EFFORT_HINT.persistent }] : []),
    ...effortsOf.plain.map((e) => ({ value: e, label: effortLabel(e), hint: EFFORT_HINT[e] })),
    ...(effortsOf.missing ? [{ value: effortsOf.missing, label: `${effortLabel(effortsOf.missing)} (not offered)`, hint: 'This model does not offer it, so it runs at its default effort. Kept as you set it' }] : []),
  ]
  const inFlight = signingIn && login && (login.state !== 'cancelled' || signIn)
  // After one renewal, the next account that needs it.
  const after = news.find((n) => n.id !== account.id)
  // Only a plan's sign-in ends on a date, and only a plan has one for a year.
  const canYear = account.provider === 'claude' && (!!status?.year || (status?.state === 'ready' && (status.endsAt !== undefined || status.pays === 'plan')))
  const toYear = (): void => setModal({ kind: 'account', id: account.id, year: true })
  const next = after ? { name: accounts.find((a) => a.id === after.id)?.name || 'the next account', go: () => setModal({ kind: 'account', id: after.id, signIn: true }) } : undefined
  const endsAt = status?.state === 'ready' ? status.endsAt : undefined

  return (
    <Modal open onClose={close} title={account.name} bare width={480}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-[var(--a-soft)] to-transparent" style={accentVars(account.accent)} />
      <button onClick={close} aria-label="Close" className="absolute top-4 right-4 z-[1] flex size-7 items-center justify-center rounded-[8px] text-ink-3 hover:bg-hover hover:text-ink">
        <X className="size-4" />
      </button>
      <div className="relative overflow-y-auto [scrollbar-gutter:stable]" style={accentVars(account.accent)}>
        <div className="relative flex flex-col items-center pt-8 pr-3.5 pb-5 pl-6">
          <Orb account={account} size={56} off={out || !account.enabled} className="relative" />
          <input
            key={account.id}
            defaultValue={account.name}
            aria-label="Name"
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== account.name && void run(api.updateAccount(account.id, { name: e.target.value }))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className="selectable relative mt-3 w-full rounded-[8px] bg-transparent py-0.5 text-center text-[18px] font-semibold tracking-[-0.015em] outline-none hover:bg-hover focus:bg-surface-2"
          />
          <div className="relative mt-0.5 text-[12.5px] text-ink-3">
            {PROVIDER[account.provider].name}
            {status?.plan && status.plan !== 'ChatGPT' ? ` · ${status.plan.replace(/^ChatGPT\s+/, '')}` : ''}
            {isLead ? ' · Team lead' : ''}
          </div>
          {status?.email && <div className="selectable relative mt-0.5 text-[12px] text-ink-3">{status.email}</div>}
        </div>

        {year ? (
          <div className="border-t border-line">
            <YearPanel key={account.id} account={account} onDone={() => setModal({ kind: 'account', id: account.id })} />
          </div>
        ) : inFlight ? (
          <div className="border-t border-line">
            <SignInPanel account={account} next={next} onYear={canYear && (!status?.year || status.year.wrong) ? toYear : undefined} onDone={() => (signIn ? setModal({ kind: 'account', id: account.id }) : setSigningIn(false))} />
          </div>
        ) : (
          <div className="space-y-6 pr-3.5 pb-6 pl-6">
            {out && (
              <div className="flex items-center gap-3 rounded-[12px] bg-warn-soft px-3.5 py-3 shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--warn)_30%,transparent)]">
                <div className="min-w-0 flex-1 text-[13px]">
                  <div className="font-medium">This account is signed out</div>
                  <div className="text-[12px] text-ink-2">{account.provider === 'grok' && fetchesGrok ? GROK_DOWNLOAD : status?.endedAt ? 'Its sign-in ended. What waits for it goes on after you sign in again.' : 'Sign in to put it back on the team.'}</div>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setSigningIn(true)
                    void run(api.login(account.id))
                  }}
                >
                  <LogIn className="size-3.5" /> {account.provider === 'gemini' ? 'Sign in with Google' : account.provider === 'grok' && fetchesGrok ? 'Download and sign in' : 'Sign in'}
                </Button>
              </div>
            )}
            {status?.state === 'error' && (
              <div className="selectable rounded-[12px] bg-bad-soft px-3.5 py-3 text-[13px] shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--bad)_25%,transparent)]">
                {status.error}
                {account.provider === 'grok' && (
                  <div className="mt-2.5">
                    <Button variant="secondary" size="sm" onClick={() => { setSigningIn(true); void run(api.login(account.id)) }}>
                      <LogIn className="size-3.5" /> Sign in again
                    </Button>
                  </div>
                )}
              </div>
            )}

            {!out && account.provider !== 'gemini' && (account.provider === 'claude' || usage?.session || usage?.weekly || (account.provider === 'grok' && !!usage?.scoped?.length)) && (
              <Section title="Allowance">
                <div className="space-y-3.5 rounded-[12px] px-3.5 py-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
                  {/* Grok counts one allowance, by the week or by the month: no empty bars for the others. */}
                  {(account.provider !== 'grok' || usage?.session) && <UsageBar label="Current session" window={usage?.session} sub={usage?.session?.resetsAt ? `refills in ${until(usage.session.resetsAt)}` : undefined} />}
                  {(account.provider !== 'grok' || usage?.weekly) && <UsageBar label="This week" window={usage?.weekly} pace={budget.weekly?.pace} sub={usage?.weekly?.resetsAt ? `refills in ${until(usage.weekly.resetsAt)}` : undefined} />}
                  {usage?.scoped?.map((sc) => (
                    <UsageBar
                      key={sc.label}
                      label={sc.label === 'Month' ? 'This month' : `${sc.label} this week`}
                      window={{ utilization: sc.utilization, resetsAt: sc.resetsAt }}
                      pace={budget.top?.label === sc.label ? budget.top.pace : undefined}
                      sub={sc.resetsAt && sc.resetsAt > Date.now() ? `refills in ${until(sc.resetsAt)}` : undefined}
                    />
                  ))}
                  <AccountResets account={account} usage={usage} />
                  {advice && (
                    <div className="flex items-start gap-2 rounded-[9px] bg-surface-2 px-2.5 py-2 text-[12px] leading-snug text-ink-2">
                      <Sparkles className="mt-px size-3.5 shrink-0 text-ink-3" strokeWidth={1.9} />
                      <span>
                        <span className="font-medium text-ink">
                          Runs {modelForTier(status?.models || [], advice.tier)?.label || (advice.tier === 'top' ? budget.top?.label || 'its strongest model' : advice.tier === 'strong' ? 'the next model down' : 'its everyday model')}
                          {advice.effort ? ' at high effort' : ''} for now.
                        </span>{' '}
                        {advice.why}.
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between pt-0.5 text-[11.5px] text-ink-3">
                    <span>Reading this costs nothing.</span>
                    <button
                      className="flex items-center gap-1 font-medium hover:text-ink"
                      onClick={async () => {
                        setRefreshing(true)
                        await run(api.refreshAccounts(account.id))
                        setRefreshing(false)
                      }}
                    >
                      <RefreshCw className={cn('size-3', refreshing && 'animate-spin')} /> Refresh
                    </button>
                  </div>
                </div>
              </Section>
            )}

            {status?.state === 'ready' && account.provider === 'gemini' && (
              <Section title="Allowance">
                <GeminiAllowance key={account.id} account={account} usage={usage} />
              </Section>
            )}

            {account.provider === 'chatgpt' && status?.state === 'ready' && status.renewedAt !== undefined && (
              <Section title="Sign-in">
                <div className="flex items-center gap-3 rounded-[12px] px-3.5 py-3 shadow-[inset_0_0_0_1px_var(--line)]" data-renewed-by-itself>
                  <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-2">
                    {endsAt
                      ? <><span className="font-medium text-ink">OpenAI did not renew this sign-in.</span> It works until about {aboutDay(endsAt, Date.now())}. Sign in again before that, and nothing stops.</>
                      : <><span className="font-medium text-ink">Renewed by itself.</span> Ensemble renews this sign-in every few days, before it runs out. The last time was on {aboutDay(status.renewedAt, Date.now())}.</>}
                  </p>
                  <Button size="sm" variant={endsAt ? 'primary' : undefined} onClick={() => { setSigningIn(true); void run(api.login(account.id)) }}>
                    <LogIn className="size-3.5" /> Sign in again
                  </Button>
                </div>
              </Section>
            )}

            {canYear && (
              <Section title="Sign-in">
                <div className="divide-y divide-line rounded-[12px] px-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
                  {(endsAt !== undefined || status?.year?.inUse) && (
                    <div className="flex items-center gap-3 py-3" data-sign-in-ends>
                      <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-2">
                        {status?.year?.inUse
                          ? 'Claude ended the usual sign-in, and the work goes on without it. Sign in again to see the allowance between replies and to use connectors from claude.ai.'
                          : <>{endsAt ? endWords(endsAt, Date.now()) : 'Claude gives no end date for this sign-in.'} Using it does not extend it.</>}
                      </p>
                      <Button size="sm" onClick={() => { setSigningIn(true); void run(api.login(account.id)) }}>
                        <LogIn className="size-3.5" /> {status?.year?.inUse ? 'Sign in again' : 'Renew'}
                      </Button>
                    </div>
                  )}
                  <YearRow account={account} year={status?.year} onOpen={toYear} />
                </div>
              </Section>
            )}

            <Section title="Best at">
              <input
                key={`${account.id}:${account.role || ''}`}
                defaultValue={account.role || ''}
                placeholder={account.provider === 'chatgpt' ? 'For example: research, or images and design' : 'For example: frontend and visual polish'}
                aria-label="What this teammate is best at"
                maxLength={160}
                onBlur={(e) => (e.target.value.trim() || '') !== (account.role || '') && void run(api.updateAccount(account.id, { role: e.target.value.trim() || null }))}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className={inputClass}
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {(account.provider === 'chatgpt' ? ['Coding', 'Research', 'Review and testing', 'Images and design'] : ['Frontend and design', 'Backend and data', 'Tests and review', 'Research and writing']).map((r) => (
                  <button
                    key={r}
                    onClick={() => void run(api.updateAccount(account.id, { role: r }))}
                    className={cn(
                      'h-6 rounded-full px-2.5 text-[11.5px] transition-colors',
                      account.role === r ? 'bg-ink text-inverse' : 'text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] hover:bg-hover hover:text-ink',
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11.5px] leading-relaxed text-ink-3">The lead sees this and sends matching work here first. Leave it empty for a generalist.</p>
            </Section>

            <Section title="How it works">
              <div className="divide-y divide-line rounded-[12px] px-3.5 shadow-[inset_0_0_0_1px_var(--line)]">
                {(models.length > 1 || (status?.state === 'ready' && account.enabled)) && (
                  <Row label="Model">
                    <Picker value={account.model || ''} options={models} width={280} onChange={(v) => void run(api.updateAccount(account.id, { model: v || null }))}
                      footer={account.enabled && status?.state === 'ready' && <ModelRefresh id={account.id} />} />
                  </Row>
                )}
                {((account.provider !== 'gemini' && account.provider !== 'grok') || efforts.length > 0 || !!account.effort) && (
                  <Row label="Effort" hint={<>
                    {effortsOf.persistent ? 'Higher thinks longer and uses more allowance. Persistent keeps reasoning through long tasks.' : 'Higher thinks longer and uses more allowance.'}
                    {effortForAll && <button onClick={effortForAll.set} className="-mx-1 mt-1 block rounded-[6px] px-1 text-left font-medium text-link hover:underline">{effortForAll.label}</button>}
                  </>}>
                    <Picker
                      value={account.effort || ''}
                      width={300}
                      options={effortOptions}
                      onChange={(v) => void run(api.updateAccount(account.id, { effort: v || null }))}
                    />
                  </Row>
                )}
                {account.provider === 'claude' && (canUpdate || autoUpdateClaude) && (
                  <Row label="Keep Claude Code updated" hint="Checks every 30 minutes while Ensemble is open. Installs updates for all Claude accounts on this computer.">
                    <Toggle checked={autoUpdateClaude} onChange={v => void run(api.updateSettings({ autoUpdateClaude: v }))} label="Keep Claude Code updated" />
                  </Row>
                )}
                <Row label="Team lead" hint="The lead plans the work and hands parts of it to the others.">
                  {isLead ? (
                    <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink-2">
                      <Check className="size-3.5 text-ok" strokeWidth={2.5} /> Leading
                    </span>
                  ) : (
                    <Button size="sm" disabled={out || !account.enabled} onClick={() => void run(api.updateSettings({ leadId: account.id }))}>
                      Make lead
                    </Button>
                  )}
                </Row>
                <Row label="On the team" hint="Turn off to keep the account but leave it out of the work.">
                  <Toggle checked={account.enabled} onChange={(v) => void run(api.updateAccount(account.id, { enabled: v }))} label="On the team" />
                </Row>
              </div>
            </Section>

            {account.provider === 'gemini' && (
              <Section title="Google plan">
                <p className="rounded-[12px] px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
                  Ensemble uses your active Antigravity CLI sign-in. Google manages your limits and any extra usage. Check your plan and credits in Google before starting a long task.
                </p>
              </Section>
            )}

            {account.provider === 'grok' && (
              <Section title="Grok Bot">
                <div className="flex items-center gap-3 rounded-[12px] px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2 shadow-[inset_0_0_0_1px_var(--line)]">
                  <span className="min-w-0 flex-1">Send a task from here and read the reply in Grok Bot.</span>
                  <Button size="sm" onClick={() => setModal({ kind: 'grok-bot' })}>Send work</Button>
                </div>
              </Section>
            )}

            <Section title="Colour">
              <div className="flex gap-2">
                {ACCENTS.map((k) => (
                  <button
                    key={k}
                    aria-label={ACCENT[k].label}
                    onClick={() => void run(api.updateAccount(account.id, { accent: k }))}
                    className={cn('rounded-full p-[3px] transition-shadow', account.accent === k ? 'shadow-[0_0_0_2px_var(--ink)]' : 'hover:shadow-[0_0_0_2px_var(--line-2)]')}
                  >
                    <Orb account={{ accent: k }} size={22} />
                  </button>
                ))}
              </div>
            </Section>

            <div className="flex items-center gap-2 border-t border-line pt-4">
              <span className="selectable min-w-0 flex-1 truncate font-mono text-[11px] text-ink-4" title={account.provider === 'gemini' ? 'Gemini uses the Google sign-in of the Antigravity CLI on this computer' : "Where this account's sign-in lives"}>
                {account.provider === 'gemini' ? 'Google sign-in · Antigravity CLI' : tildify(account.configDir || (account.provider === 'claude' ? `${home}\\.claude` : account.provider === 'grok' ? `${home}\\.grok` : `${home}\\.codex`), home)}
              </span>
              {!out && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setModal({
                      kind: 'confirm',
                      title: `Sign ${account.name} out?`,
                      body:
                        account.provider === 'gemini'
                          ? 'Ensemble uses the one Google sign-in of Google’s Antigravity CLI, so this signs the CLI out too. Gemini stays on the team list until you sign in again.'
                          : account.configDir
                            ? 'It stays on the team list, but cannot work until you sign in again.'
                            : 'This is the account your regular Claude Code, Codex or Grok Build uses, so signing out here signs that out too.',
                      action: 'Sign out',
                      run: () => void run(api.logout(account.id)),
                    })
                  }
                >
                  <LogOut className="size-3.5" /> Sign out
                </Button>
              )}
              <IconButton
                label="Remove from Ensemble"
                side="top"
                className="hover:bg-bad-soft hover:text-bad"
                onClick={() =>
                  setModal({
                    kind: 'confirm',
                    title: `Remove ${account.name}?`,
                    body: account.provider === 'gemini' ? 'It leaves the team here. Your Google sign-in is left as it is, so you can add Gemini back any time.' : 'It leaves the team here. The account itself and its sign-in are not touched, so you can add it back any time.',
                    action: 'Remove',
                    run: () => void run(api.removeAccount(account.id)),
                  })
                }
              >
                <Trash2 className="size-3.5" />
              </IconButton>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
