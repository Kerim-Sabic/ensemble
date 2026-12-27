import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Download, ExternalLink, FolderGit2, FolderOpen, Plus, Sparkles, X } from 'lucide-react'
import type { Account, AccountCandidate, Provider, SetupStatus } from '@shared/types'
import { firstTasks, projectKind, startFolder, unsafeFolder, type FirstFolders, type FirstTask, type FolderProbe } from '@shared/firstrun'
import { leadOf, useStore } from '@/store'
import { api, cn, tildify } from '@/lib/util'
import { Button, IconButton, Spinner } from './ui'
import { Orb } from './Orb'
import { Logo } from './Sidebar'
import { GeminiManual, GeminiMark, GROK_DOWNLOAD, GoogleProChip, GrokManual, SignInPanel, geminiWay, grokWay, withDemoSetup } from './Accounts'
import './onboarding.css'

/**
 * First run, in two screens: connect an AI account (installing Claude Code if it is missing), then
 * one real task to start. The memory vault no longer asks: one is made quietly (or the one already
 * chosen is kept), and Settings changes it.
 */

type Step = 'connect' | 'task'

const PROVIDERS: Record<Provider, { name: string; blurb: string; accent: 'clay' | 'green' | 'blue' | 'slate' }> = {
  // Never offered at first run: the Operator is turned on later, in Settings › Operator.
  operator: { name: 'Operator', blurb: 'Runs errands on the web with a computer and browser of its own.', accent: 'blue' },
  claude: { name: 'Claude', blurb: 'Plans, builds and checks the work. Uses your Claude Pro or Max plan.', accent: 'clay' },
  chatgpt: { name: 'ChatGPT', blurb: 'Plans, builds and checks the work too, and draws images. Uses your ChatGPT plan.', accent: 'green' },
  gemini: { name: 'Gemini', blurb: 'Use your Google sign-in with Antigravity CLI. No API key needed.', accent: 'blue' },
  grok: { name: 'Grok', blurb: 'Plans, builds and checks the work too. Uses your SuperGrok or X Premium+ plan.', accent: 'slate' },
}

const keyOf = (c: AccountCandidate): string => `${c.provider}:${c.configDir || ''}`

export function Onboarding() {
  const [step, setStep] = useState<Step>('connect')
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const demo = useStore((s) => s.env.demo)
  useEffect(() => {
    void api.setupStatus().then(
      (s) => setStatus(withDemoSetup(s, demo)),
      () => setStatus({ claude: true, chatgpt: true, obsidian: true, gitBash: true }),
    )
  }, [step, demo])

  const index = step === 'connect' ? 0 : 1
  return (
    <div className="onb fixed inset-0 z-40 flex items-start justify-center overflow-y-auto">
      <div className="onb-glow" aria-hidden />
      <div className="drag absolute inset-x-0 top-0 h-11" />
      <main className="relative w-[540px] max-w-[92vw] animate-rise pt-[clamp(40px,8vh,88px)] pb-12">
        <div className="mb-7 flex flex-col items-center gap-2.5">
          <span className="onb-mark">
            <Logo size={52} />
          </span>
          <span className="onb-word">Ensemble</span>
        </div>
        {step === 'connect' && <ConnectStep status={status} onStatus={setStatus} onNext={() => setStep('task')} step={index} />}
        {step === 'task' && <TaskStep status={status} onBack={() => setStep('connect')} step={index} />}
      </main>
    </div>
  )
}

function Heading({ title, step, children }: { title: string; step: number; children: ReactNode }) {
  return (
    <div className="text-center">
      <h1>{title}</h1>
      <p className="onb-lede mx-auto mt-2.5 max-w-[430px]">{children}</p>
      <div className="onb-steps mt-4" aria-label={`Step ${step + 1} of 2`}>
        <i data-on={step === 0} />
        <i data-on={step === 1} />
        <span className="ml-1">Step {step + 1} of 2</span>
      </div>
    </div>
  )
}

// ───────────── 1. accounts ─────────────

function ConnectStep({ status, onStatus, onNext, step }: { status: SetupStatus | null; onStatus(s: SetupStatus): void; onNext(): void; step: number }) {
  const run = useStore((s) => s.run)
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  const [found, setFound] = useState<AccountCandidate[] | null>(null)
  const [lookFailed, setLookFailed] = useState(false)
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [failedAdds, setFailedAdds] = useState<string[]>([])

  useEffect(() => {
    void api.discoverAccounts().then(
      (list) => {
        setFound(list)
        setPicked(Object.fromEntries(list.filter((c) => c.signedIn).map((c) => [keyOf(c), true])))
      },
      () => {
        // Looking for accounts already on this computer is a shortcut, not a requirement: say so and go on.
        setLookFailed(true)
        setFound([])
      },
    )
  }, [])

  const ready = accounts.filter((a) => statuses[a.id]?.state === 'ready')
  // One Gemini per computer: a Google sign-in found here is not offered once Gemini is on the team.
  const hasGemini = accounts.some((a) => a.provider === 'gemini')
  const chosen = (found || []).filter((c) => c.signedIn && picked[keyOf(c)] && (c.provider !== 'gemini' || !hasGemini))
  const count = ready.length + chosen.length

  const vaultPath = useStore((s) => s.settings.vaultPath)
  const next = async (): Promise<void> => {
    setBusy(true)
    setFailedAdds([])
    const failed: string[] = []
    for (const c of chosen) if (!(await run(api.addAccount({ name: c.suggestedName, provider: c.provider, configDir: c.configDir })))) failed.push(c.suggestedName)
    // Nothing on the team after all: stay here and say which ones did not come in, rather than go on with none.
    if (failed.length && failed.length === chosen.length && !ready.length) {
      setFailedAdds(failed)
      setBusy(false)
      return
    }
    // The memory no longer asks: keep the one already chosen, or make one quietly. Settings changes it.
    if (!vaultPath) void run(api.createVault())
    setBusy(false)
    onNext()
  }

  return (
    <>
      <Heading title="Connect your AI" step={step}>
        Choose a Claude, ChatGPT, Gemini or Grok account to get started. You can add more teammates later.
      </Heading>
      <div className="mt-8 space-y-2.5">
        {(['claude', 'chatgpt', 'gemini', 'grok'] as Provider[]).map((p) => (
          <ProviderCard
            key={p}
            provider={p}
            status={status}
            onStatus={onStatus}
            found={found === null ? null : found.filter((c) => c.provider === p && c.signedIn && (p !== 'gemini' || !hasGemini))}
            signedOutFound={(found || []).filter((c) => c.provider === p && !c.signedIn)}
            picked={picked}
            onPick={(k) => setPicked((x) => ({ ...x, [k]: !x[k] }))}
          />
        ))}
      </div>
      {lookFailed && <p className="onb-quiet mt-3 text-center">Ensemble could not check for accounts already signed in on this computer. Signing in below still works.</p>}
      {failedAdds.length > 0 && (
        <div role="alert" className="mt-3 flex items-start gap-2 rounded-[11px] bg-bad-soft px-3 py-2.5 text-[12.5px] text-bad">
          <CircleAlert className="mt-px size-4 shrink-0" />
          <span>
            {failedAdds.join(' and ')} could not be added. Try again, or sign in with the button on {failedAdds.length === 1 ? 'its card' : 'their cards'}.
          </span>
        </div>
      )}
      <div className="onb-next mt-7 flex flex-col items-center gap-2.5">
        <Button variant="primary" size="lg" className="w-[260px]" disabled={busy || count === 0} onClick={() => void next()}>
          {busy ? <Spinner className="text-inverse" /> : null}
          Continue <ArrowRight className="size-4" />
        </Button>
        <p className="onb-quiet" aria-live="polite">
          {count === 0 ? 'Connect at least one account to continue.' : `${count} ${count === 1 ? 'account' : 'accounts'} on your team.`}
        </p>
      </div>
      <TryDemo />
    </>
  )
}

/** The second way in: watch a scripted team work before signing in to anything. */
function TryDemo() {
  const [going, setGoing] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <div className="mt-8 flex items-center justify-center gap-2 border-t border-line pt-5 text-center">
      <Sparkles className="size-3.5 shrink-0 text-ink-3" />
      <span className="onb-quiet">{failed ? 'The demo could not start. Try again.' : 'Want to see it work first? A scripted team, nothing sent anywhere.'}</span>
      <Button
        size="sm"
        variant="ghost"
        disabled={going}
        onClick={() => {
          setGoing(true)
          setFailed(false)
          void api.switchDemo(true).catch(() => {
            setGoing(false)
            setFailed(true)
          })
        }}
      >
        {going ? <Spinner /> : null}
        Try the demo team
      </Button>
    </div>
  )
}

function ProviderCard({
  provider,
  status,
  onStatus,
  found,
  signedOutFound,
  picked,
  onPick,
}: {
  provider: Provider
  status: SetupStatus | null
  onStatus(s: SetupStatus): void
  found: AccountCandidate[] | null
  signedOutFound: AccountCandidate[]
  picked: Record<string, boolean>
  onPick(key: string): void
}) {
  const meta = PROVIDERS[provider]
  const run = useStore((s) => s.run)
  const setModal = useStore((s) => s.setModal)
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  const logins = useStore((s) => s.logins)
  const setup = useStore((s) => s.setup)
  const [signing, setSigning] = useState<string | null>(null)
  const [installing, setInstalling] = useState(false)
  const [problem, setProblem] = useState('')
  const [checking, setChecking] = useState(false)

  const mine = accounts.filter((a) => a.provider === provider)
  const connected = mine.filter((a) => statuses[a.id]?.state === 'ready')
  // A sign-in already under way for this provider (started elsewhere, or before this card was drawn) is shown too.
  const underway = mine.find((a) => logins[a.id]?.state === 'starting' || logins[a.id]?.state === 'waiting')?.id
  const signingId = (signing && accounts.some((a) => a.id === signing) ? signing : null) ?? underway ?? null
  const signingAccount = signingId ? accounts.find((a) => a.id === signingId) : undefined
  const login = signingId ? logins[signingId] : undefined
  const gemini = provider === 'gemini'
  const way = gemini ? geminiWay(status) : provider === 'grok' ? grokWay(status) : 'ready'
  // Its sign-in fetches the program first.
  const fetches = way === 'download' && (!gemini || !mine.length)
  const needsInstall = provider === 'claude' && status !== null && !status.claude
  const pickedHere = !!(found && found.some((c) => picked[keyOf(c)]))
  const on = connected.length > 0 || pickedHere

  // A finished sign-in folds back into the connected list.
  useEffect(() => {
    if (signingId && login?.state === 'success') setSigning(null)
  }, [signingId, login?.state])

  const connect = async (): Promise<void> => {
    setProblem('')
    if (needsInstall) {
      setInstalling(true)
      const ok = await api.installClaude().catch(() => false)
      setInstalling(false)
      onStatus(await api.setupStatus().catch(() => status as SetupStatus))
      if (!ok) return
    }
    // Prefer the provider's usual folder (~/.claude, ~/.codex, ~/.grok), so the account is the same one its own app uses.
    // Gemini has only that one: a Gemini already on the team, signed out, is signed in again and never added twice.
    let account: Account | null | undefined = mine.find((a) => (gemini || a.configDir === null) && statuses[a.id]?.state !== 'ready')
    if (!account) {
      const usual = signedOutFound.find((c) => c.configDir === null)
      const usualTaken = mine.some((a) => a.configDir === null)
      account = await run(
        api.addAccount(
          usual || !usualTaken || gemini
            ? { name: meta.name, provider, configDir: null }
            : { name: `${meta.name} ${mine.length + 1}`, provider, create: true },
        ),
      )
    }
    if (!account) {
      setProblem(`${meta.name} could not be set up for sign-in. Try again in a moment.`)
      return
    }
    await run(api.login(account.id))
    setSigning(account.id)
  }

  const Manual = gemini ? GeminiManual : GrokManual
  const showInstall = installing || (needsInstall && setup && setup.stage !== 'done')
  return (
    <section aria-label={meta.name} className="onb-card p-4" data-on={on}>
      <div className="flex items-start gap-3.5">
        <Orb account={{ accent: meta.accent }} size={32} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="flex items-center gap-1.5 text-[15px] font-semibold tracking-[-0.01em]">
                {meta.name}
              </span>
              {gemini && <GoogleProChip />}
            </span>
            <span className="onb-status" data-on={on}>
              {connected.length ? `${connected.length > 1 ? `${connected.length} accounts` : 'Connected'}` : pickedHere ? 'Ready to add' : 'Not connected'}
            </span>
          </div>
          <div className="mt-0.5 text-[12.5px] leading-snug text-ink-3">{meta.blurb}</div>
        </div>
      </div>

      {(connected.length > 0 || (found && found.length > 0)) && (
        <div className="onb-found mt-3 space-y-0.5 pl-[46px]">
          {connected.map((a) => (
            <div key={a.id} className="flex items-center gap-2.5 py-1.5">
              <span className="flex size-[16px] items-center justify-center rounded-full bg-ok text-inverse">
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px]">
                <span className="font-medium">{a.name}</span>
                <span className="text-ink-3">{statuses[a.id]?.email ? ` · ${statuses[a.id]?.email}` : ''}</span>
              </span>
            </div>
          ))}
          {found && found.length > 0 && <div className="onb-found-head pt-1 pb-0.5 text-[11.5px] text-ink-3">Already signed in on this computer</div>}
          {found?.map((c) => {
            const k = keyOf(c)
            const isOn = !!picked[k]
            return (
              <button key={k} role="checkbox" aria-checked={isOn} aria-label={`Add ${c.suggestedName}${c.email ? `, ${c.email}` : ''}, already signed in on this computer`} onClick={() => onPick(k)} title={c.email || undefined} className="onb-found-row -ml-2 flex w-[calc(100%+8px)] items-center gap-2.5 rounded-[9px] px-2 py-1.5 text-left hover:bg-hover focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
                <span className={cn('flex size-[16px] shrink-0 items-center justify-center rounded-[5px] border transition-colors', isOn ? 'border-ink bg-ink text-inverse' : 'border-ink-4')}>
                  {isOn && <Check className="size-2.5" strokeWidth={3.5} />}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px]">
                  <span className="font-medium">{c.suggestedName}</span>
                  <span className="text-ink-3">
                    {c.email ? <span className="onb-email"> · {c.email}</span> : null}
                    {c.plan ? ` · ${c.plan}` : ''}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {signingAccount && login?.state !== 'success' ? (
        <div className="mt-3 rounded-[12px] bg-surface-2">
          <SignInPanel account={signingAccount} />
          {(login?.state === 'failed' || login?.state === 'cancelled') && (
            <div className="-mt-3 pb-4 text-center">
              <Button variant="ghost" size="sm" onClick={() => setSigning(null)}>
                <ArrowLeft className="size-3.5" /> Back
              </Button>
            </div>
          )}
        </div>
      ) : showInstall ? (
        <InstallProgress />
      ) : (
        <div className="mt-3.5 pl-[46px]">
          {connected.length === 0 && !pickedHere ? (
            <>
              {setup?.stage === 'failed' && provider === 'claude' && (
                <div role="alert" className="mb-3 flex items-start gap-2 rounded-[10px] bg-bad-soft px-3 py-2.5 text-[12.5px] text-bad">
                  <CircleAlert className="mt-px size-4 shrink-0" />
                  <span className="selectable">{setup.message || 'Claude Code could not be set up.'} Check the connection and try again.</span>
                </div>
              )}
              {problem && (
                <div role="alert" className="mb-3 flex items-start gap-2 rounded-[10px] bg-bad-soft px-3 py-2.5 text-[12.5px] text-bad">
                  <CircleAlert className="mt-px size-4 shrink-0" />
                  <span>{problem}</span>
                </div>
              )}
              {way === 'unsupported' ? (
                <Manual
                  checking={checking}
                  onRecheck={() => {
                    setChecking(true)
                    void api
                      .setupStatus()
                      .then((s) => onStatus(s), () => undefined)
                      .finally(() => setChecking(false))
                  }}
                />
              ) : (
                <>
                  <Button variant="secondary" className="w-full" disabled={status === null || found === null} onClick={() => void connect()}>
                    {status === null || found === null ? <Spinner /> : needsInstall || fetches ? <Download className="size-4" /> : gemini ? <GeminiMark size={14} /> : null}
                    {needsInstall ? (setup?.stage === 'failed' ? 'Try again' : `Set up ${meta.name} and sign in`) : gemini ? (fetches ? 'Set up Gemini and sign in with Google' : 'Sign in with Google') : fetches ? `Set up ${meta.name} and sign in` : `Sign in with ${meta.name}`}
                  </Button>
                  {needsInstall && <p className="onb-quiet mt-2 text-center">Ensemble downloads Claude Code from Anthropic (about 350 MB) and installs it for you. It takes a few minutes.</p>}
                  {provider === 'grok' && fetches && <p className="onb-quiet mt-2 text-center">{GROK_DOWNLOAD}</p>}
                  {gemini && fetches && <p className="onb-quiet mt-2 text-center">The first time, Ensemble downloads Google’s sign-in helper (about 300 MB), then opens Google in your browser.</p>}
                </>
              )}
            </>
          ) : (
            gemini ? (
              connected.length > 0 ? <p className="onb-quiet">One Gemini works per computer, with the Google account signed in here.</p> : null
            ) : (
              <button onClick={() => (connected.length ? setModal({ kind: 'add-account' }) : void connect())} className="flex items-center gap-1.5 rounded-[7px] text-[12.5px] font-medium text-ink-3 hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none">
                <Plus className="size-3.5" /> Add another {meta.name} account
              </button>
            )
          )}
        </div>
      )}
    </section>
  )
}

function InstallProgress() {
  const setup = useStore((s) => s.setup)
  const pct = setup?.stage === 'download' ? setup.pct || 0 : setup?.stage === 'install' || setup?.stage === 'done' ? 100 : 0
  return (
    <div className="mt-3.5 rounded-[12px] bg-surface-2 px-3.5 py-3" role="status">
      <div className="flex items-center gap-2 text-[12.5px]">
        <Spinner />
        <span className="flex-1">{setup?.stage === 'install' || setup?.stage === 'done' ? 'Setting up Claude Code…' : 'Downloading Claude Code…'}</span>
        {setup?.stage === 'download' && <span className="tabular text-ink-3">{pct}%</span>}
      </div>
      <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

// ───────────── 2. the first task ─────────────

const andList = (n: string[]): string => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`)

/** "Ensemble in Documents": a folder said by its name and where it is, without the whole path. */
const placeOf = (p: string): string => {
  const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/)
  return parts.length > 1 ? `${parts[parts.length - 1]} in ${parts[parts.length - 2]}` : p
}

/**
 * Straight to one real task. First, where the team works: a project folder chosen here (one click
 * opens the picker, or a recent project), or else a new folder of the app's own, made when the task
 * starts. Never the home folder, a personal folder itself or a drive root. The three tasks offered
 * fit that folder: about the project when it is code, ones that need no files when it is empty.
 */
function TaskStep({ status, onBack, step }: { status: SetupStatus | null; onBack(): void; step: number }) {
  const run = useStore((s) => s.run)
  const accounts = useStore((s) => s.accounts)
  const vault = useStore((s) => s.vault)
  const send = useStore((s) => s.send)
  const newChat = useStore((s) => s.newChat)
  const draftCwd = useStore((s) => s.draftCwd)
  const home = useStore((s) => s.env.home)
  const demo = useStore((s) => s.env.demo)
  const setDraftCwd = useStore((s) => s.setDraftCwd)
  const lead = useStore((s) => leadOf(s))
  const [busy, setBusy] = useState<string | null>(null)
  const [probe, setProbe] = useState<FolderProbe | null>(null)
  const [folders, setFolders] = useState<FirstFolders | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const team = useMemo(() => accounts.filter((a) => a.enabled), [accounts])
  // The folder set before this screen counts only when it is safe; the home folder never does.
  const chosen = startFolder(draftCwd, home)

  useEffect(() => {
    // Screenshot runs in the demo may hand in invented recent projects, so no real project name is captured.
    const fake = demo ? (window as unknown as { __demoFolders?: FirstFolders }).__demoFolders : undefined
    if (fake) return setFolders(fake)
    void api.firstFolders().then(setFolders, () => setFolders({ app: '', recent: [] }))
  }, [demo])
  useEffect(() => {
    let live = true
    setProbe(null)
    if (!chosen) return
    void api.folderProbe(chosen).then(
      (p) => live && setProbe(p),
      () => live && setProbe({ path: chosen, name: '', entries: [], git: false, missing: true }),
    )
    return () => {
      live = false
    }
  }, [chosen])
  const ready = !chosen || !!probe
  const tasks = useMemo(() => firstTasks(chosen ? probe : null), [chosen, probe])
  const kind = chosen && probe && !probe.missing ? projectKind(probe) : null

  /** A folder the person chose: kept when it is safe, refused in one sentence when it is not. */
  const choose = (p: string | null): void => {
    if (!p) return
    const why = unsafeFolder(p, home)
    setRefused(why)
    if (!why) setDraftCwd(p)
  }
  // Screenshot runs cannot drive the system's folder picker; the demo lets them hand in a path.
  useEffect(() => {
    if (!demo) return
    const w = window as unknown as { __pickFolder?: (p: string) => void }
    w.__pickFolder = choose
    return () => {
      delete w.__pickFolder
    }
  })
  const pick = async (): Promise<void> => {
    try {
      choose(await api.pickFolder())
    } catch {
      setRefused('The folder picker did not open. Try again.')
    }
  }

  const start = async (task?: FirstTask): Promise<void> => {
    setBusy(task?.title || 'empty')
    // No folder chosen: the app's own, made now.
    const dir = chosen || (await api.makeFirstFolder().catch(() => null))
    if (!dir || unsafeFolder(dir, home)) {
      setBusy(null)
      setRefused('The new folder could not be made, so choose a project folder.')
      return
    }
    await run(api.updateSettings({ onboarded: true, leadId: lead?.id || null }))
    newChat()
    setDraftCwd(dir)
    if (task) await send(task.text)
  }
  const helpers = team.filter((a) => a.id !== lead?.id)
  const recent = (folders?.recent || []).filter((r) => r.path !== chosen).slice(0, 4)
  const appPlace = folders?.app ? placeOf(folders.app) : 'Ensemble in Documents'
  const gone = !!(chosen && probe?.missing)

  return (
    <>
      <Heading title="Start with one real task" step={step}>
        Pick one and {lead?.name || 'your lead'} starts on it now{helpers.length ? `, with ${andList(helpers.map((a) => a.name))} on the team` : ''}. You can watch it work and steer it as it goes.
      </Heading>

      <section aria-label="Where the team works" className="onb-card mt-8 p-4">
        <div className="flex items-center gap-3">
          <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-[10px]', chosen && !gone ? 'bg-ok-soft text-ok' : 'bg-surface-2 text-ink-2')}>
            {chosen && probe?.git ? <FolderGit2 className="size-[18px]" /> : <FolderOpen className="size-[18px]" />}
          </span>
          <div className="min-w-0 flex-1">
            {chosen ? (
              <>
                <div className="truncate text-[14px] font-semibold" title={chosen}>
                  {probe?.name || placeOf(chosen)}
                </div>
                <div className={cn('truncate text-[12.5px]', gone ? 'text-warn' : 'text-ink-3')} title={chosen}>
                  {gone
                    ? 'This folder could not be read. Choose it again or pick another.'
                    : [kind?.code ? `${kind.kind ? `${kind.kind} project` : 'Code project'}` : probe ? (probe.entries.length ? 'Folder' : 'Empty folder') : null, probe?.git ? 'git' : null, tildify(chosen, home)].filter(Boolean).join(' · ')}
                </div>
              </>
            ) : (
              <>
                <div className="text-[14px] font-semibold">Where should the team work?</div>
                <div className="text-[12.5px] leading-snug text-ink-3">
                  Choose your project folder. Without one, the team works in a new folder,{' '}
                  <span className="font-medium text-ink-2" title={folders?.app || undefined}>
                    {appPlace}
                  </span>
                  .
                </div>
              </>
            )}
          </div>
          {chosen ? (
            <div className="flex shrink-0 items-center gap-0.5">
              <Button variant="ghost" size="sm" disabled={!!busy} onClick={() => void pick()}>
                Change
              </Button>
              <IconButton
                label="Use a new folder instead"
                disabled={!!busy}
                onClick={() => {
                  setRefused(null)
                  setDraftCwd(null)
                }}
              >
                <X className="size-3.5" />
              </IconButton>
            </div>
          ) : (
            <Button variant="secondary" size="md" disabled={!!busy} onClick={() => void pick()}>
              Choose a project folder
            </Button>
          )}
        </div>

        {recent.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
            <span className="mr-1 text-[12px] text-ink-3">{chosen ? 'Or another recent project' : 'Recent projects'}</span>
            {recent.map((r) => (
              <button
                key={r.path}
                title={r.path}
                disabled={!!busy}
                onClick={() => choose(r.path)}
                className="flex max-w-[180px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium text-ink-2 shadow-[inset_0_0_0_1px_var(--line-2)] transition-colors hover:bg-hover hover:text-ink focus-visible:shadow-[0_0_0_2px_var(--a2)] focus-visible:outline-none disabled:opacity-50"
              >
                <FolderGit2 className="size-3.5 shrink-0 text-ink-3" />
                <span className="truncate">{r.name}</span>
              </button>
            ))}
          </div>
        )}

        {refused && (
          <div role="alert" className="mt-3 flex items-start gap-2 rounded-[10px] bg-bad-soft px-3 py-2 text-[12.5px] leading-snug text-bad">
            <CircleAlert className="mt-px size-4 shrink-0" />
            <span>{refused}</span>
          </div>
        )}
      </section>

      <div className="mt-6 mb-2 px-1 text-[12px] font-medium text-ink-3">{chosen ? `Then pick a task for ${probe?.name || 'this folder'}` : 'Then pick a task'}</div>
      <div className="onb-card" role="list" aria-busy={!ready || undefined}>
        {(ready ? tasks : [null, null, null]).map((t, i) =>
          t ? (
            <button key={t.title} role="listitem" disabled={!!busy} onClick={() => void start(t)} className="onb-task disabled:opacity-50">
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold tracking-[-0.01em]">{t.title}</span>
                <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">{t.blurb}</span>
              </span>
              {busy === t.title ? <Spinner /> : <ArrowRight className="onb-go size-4 shrink-0" />}
            </button>
          ) : (
            <div key={i} className="onb-task">
              <span className="h-[38px] flex-1 animate-pulse-soft rounded-[8px] bg-surface-2" />
            </div>
          ),
        )}
      </div>

      <p className="onb-quiet mt-4 text-center">
        {vault ? `Your team keeps its notes in ${vault.name}. Change that any time in Settings.` : 'Your team keeps its notes in a vault made for you. Change that any time in Settings.'}
      </p>
      {status && !status.gitBash && team.some((a) => a.provider === 'claude') && (
        <p className="onb-quiet mt-1.5 text-center">
          Claude runs commands best with Git for Windows.{' '}
          <button onClick={() => void api.openExternal('https://git-scm.com/downloads/win')} className="inline-flex items-center gap-1 font-medium text-link hover:underline">
            Get it (free) <ExternalLink className="size-3" />
          </button>
        </p>
      )}

      <div className="mt-6 flex items-center justify-center gap-2">
        <Button variant="ghost" onClick={onBack} disabled={!!busy}>
          <ArrowLeft className="size-4" /> Accounts
        </Button>
        <Button variant="ghost" disabled={!!busy} onClick={() => void start()}>
          {busy === 'empty' ? <Spinner /> : null}
          Start with an empty chat
        </Button>
      </div>
    </>
  )
}
