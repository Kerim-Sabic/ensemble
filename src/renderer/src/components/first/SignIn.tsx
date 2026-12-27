// The one account a first job needs. Four rows, one press each; the sentence the person wrote stays in sight.
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, CircleAlert } from 'lucide-react'
import type { AccountCandidate, Provider, SetupStatus } from '@shared/types'
import { makerName } from '@shared/first'
import { useStore } from '@/store'
import { api, cn } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { Orb } from '../Orb'
import { GeminiManual, GrokManual, SignInPanel } from '../Accounts'
import { useConnect, wayOf } from './connect'

const ROWS: { p: Provider; accent: 'clay' | 'green' | 'blue' | 'slate'; needs: string; size: string }[] = [
  { p: 'claude', accent: 'clay', needs: 'Needs Claude Pro or a higher plan.', size: 'about 350\u00a0MB' },
  { p: 'chatgpt', accent: 'green', needs: 'Works with a free account too, for a little work at a time.', size: '' },
  { p: 'gemini', accent: 'blue', needs: 'Works with a personal Google account.', size: 'about 300\u00a0MB' },
  { p: 'grok', accent: 'slate', needs: 'Needs SuperGrok or X Premium+.', size: 'about 180\u00a0MB' },
]

export function SignIn({ ask, note, status, onStatus, found, onReady, onBack, onExample }: {
  ask: string
  /** Why the person is here again: a sign-in that ended, a plan that cannot work. */
  note: string
  status: SetupStatus | null
  onStatus(s: SetupStatus): void
  found: AccountCandidate[] | null
  onReady(accountId: string): void
  onBack(): void
  onExample(): void
}) {
  const { connect, busy, account: id, problem, leave } = useConnect(status, onStatus, found)
  const account = useStore((s) => s.accounts.find((a) => a.id === id))
  const login = useStore((s) => (id ? s.logins[id] : undefined))
  const setup = useStore((s) => s.setup)
  const [manual, setManual] = useState<Provider | null>(null)
  const [checking, setChecking] = useState(false)
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => head.current?.focus({ preventScroll: true }), [])

  // Signed in: the work starts by itself, with the sentence that was already written.
  const done = useRef('')
  useEffect(() => {
    if (!id || login?.state !== 'success' || done.current === id) return
    done.current = id
    onReady(id)
  }, [id, login?.state, onReady])

  const recheck = (): void => {
    setChecking(true)
    void api.setupStatus().then(onStatus, () => undefined).finally(() => setChecking(false))
  }
  const Manual = manual === 'gemini' ? GeminiManual : GrokManual

  return (
    <div className="w-full max-w-[600px]">
      <h1 ref={head} tabIndex={-1} className="outline-none">Who should do it?</h1>
      <p className="first-lede">Choose the one you already use. You sign in on its own page, and then it starts on this:</p>
      <blockquote className="first-ask">{ask}</blockquote>
      {(note || problem) && (
        <div role="alert" className="first-alert">
          <CircleAlert aria-hidden className="mt-px size-4 shrink-0" />
          <span>{problem || note}</span>
        </div>
      )}
      {account && login ? (
        <div className="first-card mt-5 overflow-hidden">
          {login.state === 'success' ? (
            <div role="status" className="flex items-center justify-center gap-2.5 px-6 py-10 text-[14px]"><Spinner /> Signed in. Starting…</div>
          ) : (
            <>
              <SignInPanel account={account} />
              {(login.state === 'failed' || login.state === 'cancelled') && (
                <p className="-mt-3 pb-5 text-center">
                  <span className="first-quiet block pb-2">Your sentence is still here.</span>
                  <Button variant="ghost" size="sm" onClick={leave}>Choose another one</Button>
                </p>
              )}
            </>
          )}
        </div>
      ) : (
        <ul className="first-card mt-5 list-none">
          {ROWS.map(({ p, accent, needs, size }) => {
            const way = wayOf(p, status)
            const name = makerName(p)
            const loading = busy === p && setup && setup.stage !== 'done' && setup.stage !== 'failed'
            return (
              <li key={p} className="first-row">
                <button className="first-task disabled:opacity-60" disabled={!!busy || status === null || found === null} onClick={() => (way === 'unsupported' ? setManual(p) : void connect(p))}>
                  <Orb account={{ accent }} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-semibold tracking-[-0.01em]">{`Sign in with ${name}`}</span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-3">
                      {loading ? (setup.stage === 'download' ? `Downloading its program: ${setup.pct || 0}%` : 'Setting up its program…') : `${needs}${way === 'download' && size ? ` Downloads its program first, ${size}.` : ''}`}
                    </span>
                  </span>
                  {busy === p ? <Spinner /> : <ArrowRight aria-hidden className="first-arrow size-4 shrink-0" />}
                </button>
                {manual === p && way === 'unsupported' && <div className="px-4 pb-4"><Manual checking={checking} onRecheck={recheck} /></div>}
              </li>
            )
          })}
        </ul>
      )}
      <div className={cn('mt-6 flex flex-wrap items-center justify-between gap-2')}>
        <Button variant="ghost" onClick={() => { leave(); onBack() }}><ArrowLeft className="size-4" /> Back to my sentence</Button>
        <Button variant="ghost" onClick={() => { leave(); onExample() }}>I have none of these. Show me an example</Button>
      </div>
    </div>
  )
}
