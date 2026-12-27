// The first start: one question. Everything else (an account, a folder, what a plan allows) is only asked for when the
// answer to that question needs it, and what is already on this computer is found instead of asked for.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowRight, CircleAlert } from 'lucide-react'
import type { AccountCandidate, SetupStatus } from '@shared/types'
import { accountName, cannotWork, FIRST_EXAMPLES, firstAccount, makerName, planSentence, usedUp } from '@shared/first'
import { unsafeFolder } from '@shared/firstrun'
import { useStore } from '@/store'
import { api, cn, tildify } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { Logo } from '../Sidebar'
import { withDemoSetup } from '../Accounts'
import { Example } from './Example'
import { SignIn } from './SignIn'
import { markFirst } from './turn'
import './first.css'

type Stage = 'ask' | 'signin' | 'example'
const ASK = 'ensemble.first.ask'
const kept = (): string => { try { return localStorage.getItem(ASK) || '' } catch { return '' } }
const keep = (t: string): void => { try { if (t) localStorage.setItem(ASK, t); else localStorage.removeItem(ASK) } catch { /* this window only */ } }
const clock = (ms: number): string => new Date(ms).toLocaleString(undefined, new Date(ms).toDateString() === new Date().toDateString() ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'long', hour: '2-digit', minute: '2-digit' })
const keyOf = (c: AccountCandidate): string => `${c.provider}:${c.configDir || ''}`

/** Waits until something is so, looking whenever the store changes. False when the time is over first. */
const until = (test: () => boolean, ms: number): Promise<boolean> => new Promise((done) => {
  if (test()) return done(true)
  const end = (r: boolean): void => { clearTimeout(t); off(); done(r) }
  const off = useStore.subscribe(() => { if (test()) end(true) })
  const t = setTimeout(() => end(test()), ms)
})

export function First() {
  const demo = useStore((s) => s.env.demo)
  const home = useStore((s) => s.env.home)
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  const run = useStore((s) => s.run)
  const folder = useStore((s) => s.draftCwd)
  const setFolder = useStore((s) => s.setDraftCwd)
  const [stage, setStage] = useState<Stage>('ask')
  const [ask, setAsk] = useState(kept)
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const [found, setFound] = useState<AccountCandidate[] | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState<{ text: string; example?: boolean; folder?: boolean } | null>(null)
  const [note, setNote] = useState('')
  const [place, setPlace] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    void api.setupStatus().then((s) => setStatus(withDemoSetup(s, demo)), () => setStatus({ claude: true, chatgpt: true, obsidian: true, gitBash: true }))
    void api.discoverAccounts().then(setFound, () => setFound([]))
    void api.firstFolders().then((f) => setPlace(f.app), () => undefined)
  }, [demo])
  useEffect(() => keep(ask), [ask])
  useEffect(() => { if (stage === 'ask') box.current?.focus({ preventScroll: true }) }, [stage])

  // One that is on the team already (an earlier try, or signed in a moment ago), or one found on this computer.
  const mine = accounts.filter((a) => a.enabled && statuses[a.id]?.state === 'ready' && !cannotWork({ provider: a.provider, plan: statuses[a.id]?.plan }))
  const able = (found || []).filter((c) => c.signedIn && !cannotWork(c))
  const onTeam = mine.find((a) => a.id === picked) || (picked ? undefined : mine[0])
  const candidate = onTeam ? null : able.find((c) => keyOf(c) === picked) || firstAccount(able)
  const looking = found === null && !mine.length
  const unable = !onTeam && !candidate ? (found || []).map((c) => (c.signedIn ? cannotWork(c) : null)).find(Boolean) || null : null
  const who = onTeam ? { name: makerName(onTeam.provider), sentence: planSentence({ provider: onTeam.provider, plan: statuses[onTeam.id]?.plan, pays: statuses[onTeam.id]?.pays }) }
    : candidate ? { name: makerName(candidate.provider), sentence: planSentence(candidate) } : null
  const chosen = folder && !unsafeFolder(folder, home) ? folder : null

  /** Everything between the press and the work: the account is there and has room, a place is made, the sentence goes. */
  const begin = useCallback(async (accountId?: string): Promise<void> => {
    const text = ask.trim()
    if (!text) return box.current?.focus()
    setProblem(null)
    setNote('')
    if (demo ? (window as unknown as { __offline?: boolean }).__offline : !navigator.onLine) return setProblem({ text: 'This computer is not connected to the internet. Your sentence is kept. Connect, then press Make it again.', example: true })
    let id = accountId || onTeam?.id
    if (!id && !candidate) {
      if (unable) setNote(unable)
      return setStage('signin')
    }
    setBusy('Getting it ready…')
    const stop = (p: { text: string; example?: boolean; folder?: boolean }): void => { setBusy(''); setStage('ask'); setProblem(p) }
    if (!id && candidate) {
      const a = await run(api.addAccount({ name: accountName(candidate), provider: candidate.provider, configDir: candidate.configDir }))
      if (!a) { setBusy(''); setNote(`${makerName(candidate.provider)} was found on this computer but could not be used. Sign in again, or choose another one.`); return setStage('signin') }
      id = a.id
    }
    const me = id as string
    const state = () => useStore.getState().statuses[me]
    await until(() => !!state() && state().state !== 'checking', 25_000)
    const now = state()
    const name = makerName(useStore.getState().accounts.find((a) => a.id === me)?.provider || 'claude')
    if (now?.state !== 'ready') { setBusy(''); setNote(`${name} is not signed in any more. Sign in again, or choose another one.`); return setStage('signin') }
    const cannot = cannotWork({ provider: useStore.getState().accounts.find((a) => a.id === me)?.provider || 'claude', plan: now.plan })
    if (cannot) { setBusy(''); setNote(cannot); return setStage('signin') }
    // What is left on the plan is often known a moment after the sign-in. Not worth waiting longer for: the chat says it too.
    await until(() => !!useStore.getState().usage[me], 1500)
    const out = usedUp(useStore.getState().usage[me], Date.now(), clock)
    if (out) return stop({ text: `Your ${name} account ${out}. Your sentence is kept. Use another account, or press Make it again then.`, example: true })
    const dir = chosen || (await api.makeFirstFolder().catch(() => null))
    if (!dir || unsafeFolder(dir, home)) return stop({ text: 'There is no place yet to save what is made: the usual folder could not be created. Choose a folder and it goes on.', folder: true })
    const s = useStore.getState()
    // The memory is made quietly, or the one already chosen is kept. Settings changes it.
    if (!s.settings.vaultPath) void run(api.createVault())
    await run(api.updateSettings({ leadId: me }))
    s.newChat()
    s.setDraftCwd(dir)
    const sent = await s.send(text, undefined, me, { first: true, onCreated: markFirst })
    if (!sent) return stop({ text: 'It could not be started just now. Your sentence is kept. Press Make it again.' })
    keep('')
    await run(api.updateSettings({ onboarded: true }))
  }, [ask, demo, onTeam, candidate, unable, chosen, home, run])

  /** Past all of this, for somebody who knows what they want: the accounts found here join, and an empty chat opens. */
  const skip = async (): Promise<void> => {
    setBusy('Opening…')
    for (const c of able) await run(api.addAccount({ name: able.filter((x) => x.provider === c.provider).length > 1 ? c.suggestedName : accountName(c), provider: c.provider, configDir: c.configDir }))
    const s = useStore.getState()
    if (!s.settings.vaultPath) void run(api.createVault())
    const dir = chosen || (await api.makeFirstFolder().catch(() => null))
    keep('')
    await run(api.updateSettings({ onboarded: true, leadId: mine[0]?.id || useStore.getState().accounts[0]?.id || null }))
    s.newChat()
    if (dir && !unsafeFolder(dir, home)) s.setDraftCwd(dir)
  }

  const pickFolder = async (): Promise<void> => {
    const p = await api.pickFolder().catch(() => null)
    if (!p) return
    const why = unsafeFolder(p, home)
    setProblem(why ? { text: why, folder: true } : null)
    if (!why) setFolder(p)
  }
  // Screenshot runs cannot drive the system's folder picker; the demo lets them hand in a path.
  useEffect(() => {
    if (!demo) return
    const w = window as unknown as { __pickFolder?: (p: string) => void }
    w.__pickFolder = (p) => { const why = unsafeFolder(p, home); setProblem(why ? { text: why, folder: true } : null); if (!why) setFolder(p) }
    return () => { delete w.__pickFolder }
  }, [demo, home, setFolder])

  const others = [...mine.map((a) => ({ key: a.id, name: a.name, about: statuses[a.id]?.email || '' })), ...able.map((c) => ({ key: keyOf(c), name: accountName(c), about: [c.email, c.plan].filter(Boolean).join(', ') }))]
  const now = onTeam?.id || (candidate ? keyOf(candidate) : '')

  return (
    <div className="onb first fixed inset-0 z-40 overflow-y-auto">
      <div className="drag absolute inset-x-0 top-0 h-11" />
      <main className="first-main" data-first={stage}>
        <div className="first-brand"><Logo size={26} /><span>Ensemble</span></div>
        {stage === 'signin' && (
          <SignIn ask={ask.trim()} note={note} status={status} onStatus={setStatus} found={found} onReady={(id) => void begin(id)} onBack={() => setStage('ask')} onExample={() => setStage('example')} />
        )}
        {stage === 'example' && <Example ask={ask} onBack={() => setStage('ask')} onOwn={() => { if (ask.trim()) void begin(); else setStage('ask') }} />}
        {stage === 'ask' && (
          <>
            <h1 id="first-q">What do you want finished today?</h1>
            <div className="first-cols">
              <form
                className="min-w-0"
                aria-busy={!!busy}
                onSubmit={(e) => { e.preventDefault(); if (!busy) void begin() }}
              >
                <div className="first-box">
                  <textarea
                    ref={box}
                    autoFocus
                    rows={4}
                    aria-labelledby="first-q"
                    placeholder="Say it in one sentence, as you would to a colleague."
                    value={ask}
                    readOnly={!!busy}
                    onChange={(e) => { setAsk(e.target.value); setProblem(null) }}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) void begin() } }}
                  />
                  <div className="first-go">
                    <span className="first-quiet min-w-0 truncate" title={chosen || place || undefined}>
                      {chosen ? `Saved in ${tildify(chosen, home)}` : 'Saved in Documents, in a folder named Ensemble'}{' '}
                      <button type="button" className="first-link" disabled={!!busy} onClick={() => void pickFolder()}>Change</button>
                    </span>
                    <Button type="submit" variant="primary" size="lg" disabled={!!busy || !ask.trim()} className="min-w-[116px]">
                      {busy ? <Spinner className="text-inverse" /> : null}{busy ? 'Starting' : 'Make it'} {!busy && <ArrowRight className="size-4" />}
                    </Button>
                  </div>
                </div>
                <div className="first-who" role="status">
                  {busy ? <p>{busy}</p> : looking ? <p>Looking whether you are signed in to an AI on this computer…</p> : who ? (
                    <p>
                      <strong>{who.name} does it.</strong> You are already signed in on this computer. {who.sentence}{' '}
                      {others.length > 1 && <button type="button" className="first-link" aria-expanded={choosing} onClick={() => setChoosing((v) => !v)}>Use another account</button>}
                    </p>
                  ) : <p>{unable || 'It takes one account you may already have: Claude, ChatGPT, Gemini or Grok. You sign in after you press Make it.'}</p>}
                </div>
                {choosing && others.length > 1 && !busy && (
                  <fieldset className="first-others">
                    <legend className="sr-only">Who does it</legend>
                    {others.map((o) => (
                      <label key={o.key}>
                        <input type="radio" name="first-who" checked={o.key === now} onChange={() => setPicked(o.key)} />
                        <span className="font-medium text-ink">{o.name}</span> <span className="truncate text-ink-3">{o.about}</span>
                      </label>
                    ))}
                    <button type="button" className="first-link" onClick={() => (ask.trim() ? setStage('signin') : box.current?.focus())}>Sign in with another one</button>
                  </fieldset>
                )}
                {problem && (
                  <div role="alert" className="first-alert">
                    <CircleAlert aria-hidden className="mt-px size-4 shrink-0" />
                    <span className="min-w-0 flex-1">{problem.text}</span>
                    {problem.folder && <Button type="button" size="sm" onClick={() => void pickFolder()}>Choose a folder</Button>}
                    {problem.example && <Button type="button" size="sm" onClick={() => setStage('example')}>See an example</Button>}
                  </div>
                )}
              </form>
              <aside aria-label="Examples">
                <h2 className="first-eg">For example</h2>
                <ul className="list-none">
                  {FIRST_EXAMPLES.map((x) => (
                    <li key={x.key}>
                      <button type="button" className={cn('first-sample', ask === x.ask && 'is-on')} aria-pressed={ask === x.ask} disabled={!!busy} onClick={() => { setAsk(x.ask); setProblem(null); box.current?.focus() }}>{x.ask}</button>
                    </li>
                  ))}
                </ul>
              </aside>
            </div>
            <footer className="first-foot">
              {!looking && !who && <button type="button" className="first-link" onClick={() => setStage('example')}>See an example without an account</button>}
              {!looking && !!who && <button type="button" className="first-link" disabled={!!busy} onClick={() => void skip()}>Start with an empty chat</button>}
            </footer>
          </>
        )}
      </main>
    </div>
  )
}
