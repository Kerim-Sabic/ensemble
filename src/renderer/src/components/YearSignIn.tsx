// A Claude sign-in that lasts a year (src/main/year-login.ts): the row about it in an account's sheet, and the three steps to
// one. Claude makes it in a window of its own and shows it there once; it reaches the app through the clipboard, never this page.

import { useState } from 'react'
import { Check, CircleAlert, ClipboardPaste, SquareTerminal } from 'lucide-react'
import type { Account, AccountStatus, YearSaid } from '@shared/types'
import { aboutDay } from '@shared/signin'
import { useStore } from '@/store'
import { api, cn, errorText } from '@/lib/util'
import { Button, Spinner } from './ui'

export function YearRow({ account, year, onOpen }: { account: Account; year: AccountStatus['year']; onOpen(): void }) {
  const setModal = useStore((s) => s.setModal)
  const run = useStore((s) => s.run)
  const again = `Set it up again, and ${account.name} carries on when Claude ends the usual sign-in.`
  return (
    <div className="flex items-center gap-3 py-3" data-year-sign-in={year ? year.wrong || (year.inUse ? 'in-use' : 'kept') : 'none'}>
      <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ink-2">
        {year?.wrong ? (
          <>
            <span className="font-medium text-ink">Your sign-in for a year is not used.</span>{' '}
            {year.wrong === 'refused' ? 'Claude does not accept it any more.' : <>It belongs to {year.whose ? <span className="selectable break-all">{year.whose}</span> : 'another address'}, and {account.name} uses a different one.</>} {again}
          </>
        ) : year ? (
          <>
            <span className="font-medium text-ink">Kept for a year.</span> {year.inUse ? `${account.name} works with it now, until about ${aboutDay(year.endsAt, Date.now())}.` : `When Claude ends the usual sign-in, ${account.name} carries on by itself, until about ${aboutDay(year.endsAt, Date.now())}.`}
          </>
        ) : (
          <>
            <span className="font-medium text-ink">Stay signed in for a year.</span> Set it up once, and {account.name} carries on when Claude ends the usual sign-in.
          </>
        )}
      </p>
      {year && (
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            setModal({
              kind: 'confirm',
              title: 'Remove the sign-in for a year?',
              body: year.wrong ? `It is deleted from this computer. ${account.name} does not use it, so nothing else changes.` : year.inUse ? `${account.name} is signed out then, because the usual sign-in is over.` : `${account.name} stays signed in until Claude ends the usual sign-in. After that you sign in again by hand.`,
              action: 'Remove',
              run: () => void run(api.yearForget(account.id)),
            })
          }
        >
          Remove
        </Button>
      )}
      <Button size="sm" variant={year && !year.wrong ? 'secondary' : 'primary'} onClick={onOpen}>
        {year && !year.wrong ? 'Renew' : 'Set up'}
      </Button>
    </div>
  )
}

export function YearPanel({ account, onDone }: { account: Account; onDone(): void }) {
  const status = useStore((s) => s.statuses[account.id])
  const accounts = useStore((s) => s.accounts)
  const statuses = useStore((s) => s.statuses)
  const setModal = useStore((s) => s.setModal)
  const demo = useStore((s) => s.env.demo)
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<YearSaid | null>(null)
  // The next one it would help: those whose usual sign-in ends first come first.
  const next = accounts
    .filter((a) => a.id !== account.id && a.enabled && a.provider === 'claude' && statuses[a.id]?.state === 'ready' && (!statuses[a.id]?.year || !!statuses[a.id]?.year?.wrong) && (statuses[a.id]?.endsAt !== undefined || statuses[a.id]?.pays === 'plan'))
    .sort((a, b) => (statuses[a.id]?.endsAt || Infinity) - (statuses[b.id]?.endsAt || Infinity))[0]

  const failed = (e: unknown): void => setSaid({ ok: false, message: errorText(e) })
  const open = async (): Promise<void> => {
    setSaid(null)
    try {
      await api.yearOpen(account.id)
      setOpened(true)
    } catch (e) {
      failed(e)
    }
  }
  const paste = async (sure = false): Promise<void> => {
    if (busy) return
    setBusy(true)
    setSaid(null)
    try {
      setSaid(await api.yearPaste(account.id, sure))
    } catch (e) {
      failed(e)
    } finally {
      setBusy(false)
    }
  }

  if (said?.ok) {
    return (
      <div className="flex flex-col items-center px-6 py-8 text-center" data-year-panel="done">
        <span className="flex size-11 animate-pop items-center justify-center rounded-full bg-ok-soft text-ok">
          <Check className="size-5" strokeWidth={2.5} />
        </span>
        <div className="mt-3.5 text-[15px] font-semibold" role="status">{account.name} stays signed in</div>
        <p className="mt-1 max-w-[340px] text-[13px] leading-relaxed text-ink-2">
          Until about {aboutDay(said.endsAt, Date.now())}. When Claude ends the usual sign-in, {account.name} carries on with this one. Ensemble reminds you before the year is over.
        </p>
        {said.unsure && (
          <div className="mt-4 flex w-full max-w-[380px] items-start gap-2 rounded-[10px] bg-warn-soft px-3 py-2.5 text-left text-[12.5px] leading-relaxed text-ink" data-year-unsure>
            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
            <div className="min-w-0 flex-1">
              Claude did not say whose sign-in this is. Did you approve it as {status?.email ? <span className="selectable font-medium break-all">{status.email}</span> : <span className="font-medium">{account.name}</span>}? If it was another account, its allowance would be used up instead.
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => { setSaid(null); setOpened(false) }}>Do it again</Button>
              </div>
            </div>
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Button variant={next ? 'secondary' : 'primary'} onClick={onDone}>Done</Button>
          {next && <Button variant="primary" onClick={() => setModal({ kind: 'account', id: next.id, year: true })}>Next: {next.name}</Button>}
        </div>
      </div>
    )
  }

  const steps = [
    <>Open Claude’s window. Your browser opens too: approve it there as {status?.email ? <span className="selectable font-medium break-all text-ink">{status.email}</span> : <span className="font-medium text-ink">{account.name}</span>}.</>,
    <>Claude’s window then shows a long line that starts with <span className="font-mono text-[12px] text-ink">sk-ant-oat01</span>. Select the whole line and copy it.</>,
    <>Press <span className="font-medium text-ink">Paste</span> here. Ensemble tries it, keeps it encrypted on this computer and empties the clipboard.</>,
  ]
  return (
    <div className="px-6 pt-6 pb-6" data-year-panel={busy ? 'trying' : 'steps'}>
      <div className="text-center text-[15px] font-semibold">Stay signed in for a year</div>
      <p className="mx-auto mt-1.5 max-w-[360px] text-center text-[13px] leading-relaxed text-ink-2">
        Claude ends the usual sign-in after some weeks. It also gives out one that lasts a year, and {account.name} changes to it by itself when the usual one ends.
      </p>
      <ol className="mx-auto mt-5 max-w-[380px] space-y-3.5">
        {steps.map((step, i) => (
          <li key={i} className="flex gap-3 text-[13px] leading-relaxed text-ink-2">
            <span aria-hidden className={cn('tabular mt-px flex size-5 shrink-0 items-center justify-center rounded-full text-[11.5px] font-semibold', i === 0 && opened ? 'bg-ok-soft text-ok' : 'bg-surface-2 text-ink-2')}>
              {i === 0 && opened ? <Check className="size-3" strokeWidth={3} /> : i + 1}
            </span>
            <span className="min-w-0">{step}</span>
          </li>
        ))}
      </ol>
      {demo && <p className="mt-4 text-center text-[12px] text-ink-3">In the demo no window opens and nothing is pasted.</p>}
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
        <Button variant={opened ? 'secondary' : 'primary'} disabled={busy} onClick={() => void open()}>
          <SquareTerminal className="size-3.5" /> {opened ? 'Open it again' : 'Open Claude’s window'}
        </Button>
        <Button variant={opened ? 'primary' : 'secondary'} disabled={busy} onClick={() => void paste()}>
          {busy ? <Spinner /> : <ClipboardPaste className="size-3.5" />} {busy ? 'Trying it…' : 'Paste'}
        </Button>
      </div>
      <div role="status" aria-live="polite">
        {said && !said.ok && (
          <div className="mt-4 flex items-start gap-2 rounded-[10px] bg-warn-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-ink">
            <CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warn" />
            <div className="selectable min-w-0 flex-1">
              {said.message}
              {said.another && (
                <div className="mt-2">
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void paste(true)}>Keep it anyway</Button>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="mt-4 text-center">
        <Button variant="ghost" size="sm" onClick={onDone}>Not now</Button>
      </div>
    </div>
  )
}
