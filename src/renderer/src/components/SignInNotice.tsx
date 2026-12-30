// The one place that says a sign-in ends soon, or has ended: a card in the sidebar, where the app's other quiet news
// stands. One card however many accounts it is about, and it takes them one after another.

import { useEffect, useMemo, useState } from 'react'
import { KeyRound } from 'lucide-react'
import { aboutDay, byDay, signInNews, type SignInNews } from '@shared/signin'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Button } from './ui'

/** What there is to hear about sign-ins now. Looked at again every ten minutes, since a date comes without any event. */
export function useSignInNews(): SignInNews[] {
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  const later = useStore((s) => s.settings.signInLater)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10 * 60_000)
    return () => clearInterval(timer)
  }, [])
  return useMemo(() => signInNews(accounts, statuses, later, Math.max(now, Date.now())), [accounts, statuses, later, now])
}

export function SignInNotice() {
  const news = useSignInNews()
  const accounts = useStore((s) => s.accounts)
  const logins = useStore((s) => s.logins)
  const later = useStore((s) => s.settings.signInLater)
  const setModal = useStore((s) => s.setModal)
  const open = useStore((s) => (s.modal?.kind === 'account' ? s.modal.id : null))
  const run = useStore((s) => s.run)
  const first = news[0]
  // While the person is signing in, the sheet has the word.
  if (!first || (open && news.some((n) => n.id === open) && ['starting', 'waiting'].includes(logins[open]?.state || ''))) return null
  const now = Date.now()
  const name = (n: SignInNews): string => accounts.find((a) => a.id === n.id)?.name || 'An account'
  const out = first.kind === 'ended'
  // Those that are out come first and are said by themselves: the others can wait until they are back.
  // So do those that a sign-in for a year helps, and those that only signing in again does.
  const about = news.filter((n) => n.kind === first.kind && !n.again === !first.again)
  const many = about.length > 1
  const title = out
    ? many ? `${about.length} accounts are signed out` : `${name(first)} is signed out`
    : many ? `${about.length} sign-ins end soon` : `${name(first)}’s sign-in ends soon`
  const text = out
    ? `The sign-in ended. What waits for ${many ? 'them' : name(first)} goes on by itself after you sign in again.`
    : first.again
      ? many ? 'OpenAI did not renew them. Sign in again before these days, and nothing stops.'
        : `OpenAI did not renew it. It works until about ${aboutDay(first.endsAt!, now)}. Sign in again before that, and nothing stops.`
    : many ? 'Claude ends them on a set date, from these days on. Keep them for a year before that, and nothing stops.'
      : `Claude can end it ${byDay(first.endsAt!, now) === 'any day now' ? 'any day now' : `from ${byDay(first.endsAt!, now)}`}. ${first.year ? 'Renew it' : 'Keep it for a year'} before that, and nothing stops.`
  return (
    <section aria-label="Account sign-ins" data-sign-in-notice={first.kind} className="mt-1.5 rounded-[12px] bg-surface px-3 py-2.5 text-[12px] shadow-[inset_0_0_0_1px_var(--line)]">
      <div className="flex items-start gap-2">
        <KeyRound aria-hidden className={out ? 'mt-px size-3.5 shrink-0 text-warn' : 'mt-px size-3.5 shrink-0 text-ink-3'} />
        <p role="status" className="min-w-0 flex-1 leading-snug font-medium break-words text-ink">{title}</p>
      </div>
      {many && (
        <ul className="mt-1.5 space-y-0.5">
          {about.slice(0, 4).map((n) => (
            <li key={n.id} className="flex items-baseline justify-between gap-3 leading-snug text-ink-2">
              <span className="min-w-0 truncate">{name(n)}</span>
              {n.endsAt && <span className="tabular shrink-0 text-ink-3">{n.again ? aboutDay(n.endsAt, now, false) : byDay(n.endsAt, now, false)}</span>}
            </li>
          ))}
          {about.length > 4 && <li className="text-ink-3">and {about.length - 4} more</li>}
        </ul>
      )}
      <p className="mt-1.5 leading-snug text-ink-3">{text}</p>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-1">
        <Button size="sm" variant="secondary" className="min-w-0 justify-center" onClick={() => setModal({ kind: 'account', id: first.id, ...(out || first.again ? { signIn: true } : { year: true }) })}>
          <span className="truncate">{out || first.again ? 'Sign in again' : first.year ? 'Renew for a year' : 'Keep for a year'}{many ? `: ${name(first)}` : ''}</span>
        </Button>
        <Button size="sm" variant="ghost" className="justify-center" onClick={() => void run(api.updateSettings({ signInLater: { ...later, ...Object.fromEntries(about.map((n) => [n.id, n.key])) } }))}>Later</Button>
      </div>
    </section>
  )
}
