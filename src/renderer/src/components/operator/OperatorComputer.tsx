// Settings › Operator › The Operator's computer: set it up (with the space it needs and where it
// goes), watch it being set up, cancel, try again, and take it off this PC. What is shown comes
// from the main process (OperatorView.computer.status, src/shared/operator-computer.ts).
import { useEffect, useState } from 'react'
import { CircleAlert, CircleCheck, Monitor } from 'lucide-react'
import { OPERATOR_COMPUTER_MISSING, OPERATOR_COMPUTER_NOTE, type OperatorComputerAction, type OperatorView } from '@shared/operator-ui'
import { computerLine, gb } from '@shared/operator-computer'
import { api } from '@/lib/util'
import { useStore } from '@/store'
import { Button, Spinner } from '../ui'

export function OperatorComputer({ view }: { view: OperatorView | null }) {
  const run = useStore((s) => s.run)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const status = view?.computer.status
  const phase = status?.phase

  // The Remove question goes away when the state changes under it.
  useEffect(() => setAsking(false), [phase])
  // Free space changes while Settings is open: look again when this part appears.
  useEffect(() => {
    if (phase === 'not-installed' || phase === 'failed') void api.operatorComputer('refresh').catch(() => {})
  }, [])

  const act = async (action: OperatorComputerAction): Promise<void> => {
    setBusy(true)
    try {
      await run(api.operatorComputer(action))
    } finally {
      setBusy(false)
    }
  }

  const where = status ? `${status.installRoot.replaceAll('/', '\\')}` : ''
  const tight = !!status && status.freeBytes !== null && status.freeBytes < status.neededBytes
  const percent = Math.round((status?.progress ?? 0) * 100)
  const working = phase === 'installing' || phase === 'starting' || phase === 'removing'
  const operatorOn = !!view?.enabled && view.engine.state === 'ready'

  const chip =
    phase === 'ready' ? (
      <span className="flex items-center gap-1 text-[12px] font-medium whitespace-nowrap text-ok">
        <CircleCheck className="size-3.5" /> Ready
      </span>
    ) : phase === 'failed' ? (
      <span className="flex items-center gap-1 text-[12px] font-medium whitespace-nowrap text-bad">
        <CircleAlert className="size-3.5" /> {status?.installed ? 'Did not finish' : 'Could not set up'}
      </span>
    ) : phase === 'stopped' ? (
      <span className="flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap text-ink-2">
        <Monitor className="size-3.5" strokeWidth={1.8} /> Set up
      </span>
    ) : working ? (
      <Spinner />
    ) : (
      <span className="flex items-center gap-1.5 text-[12px] font-medium whitespace-nowrap text-ink-3">
        <Monitor className="size-3.5" strokeWidth={1.8} /> {phase === 'unsupported' ? 'Not on this PC' : 'Not set up yet'}
      </span>
    )

  return (
    <div className="srow py-3" data-setting="The Operator’s computer">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 text-[13px] font-medium">The Operator’s computer</div>
        <div className="flex shrink-0 items-center gap-2">{chip}</div>
      </div>
      <div className="mt-0.5 text-[12px] leading-snug text-ink-3">
        {OPERATOR_COMPUTER_NOTE}
        {phase !== 'ready' && phase !== 'stopped' && phase !== 'starting' && ` ${OPERATOR_COMPUTER_MISSING}`}
      </div>


      {status && phase === 'not-installed' && (
        <>
          <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[12px]">
            <dt className="text-ink-3">Where</dt>
            <dd className="min-w-0 truncate font-medium text-ink-2">{where}</dd>
            <dt className="text-ink-3">Space</dt>
            <dd className={tight ? 'font-medium text-bad' : 'font-medium text-ink-2'}>
              Needs about {gb(status.neededBytes)}
              {status.freeBytes !== null && <span className={tight ? '' : 'font-normal text-ink-3'}> · {gb(status.freeBytes)} free on this drive</span>}
            </dd>
            <dt className="text-ink-3">Setting up</dt>
            <dd className="text-ink-3">Downloads a few GB, then builds its workspace and its browser on this PC. Usually five to ten minutes; you can keep working.
</dd>

          </dl>
          <div className="mt-2.5 flex items-center gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void act('setup')}>
              Set up the computer
            </Button>
            {tight && <span className="text-[11.5px] text-bad">Free some space on this drive first.</span>}
          </div>
        </>
      )}

      {status && phase === 'installing' && (
        <div className="mt-2.5">
          <div className="flex items-baseline justify-between gap-3 text-[12px]">
            <span className="min-w-0 truncate font-medium text-ink-2" aria-live="polite">
              {status.message || 'Setting up…'}
            </span>
            <span className="tabular shrink-0 text-ink-3">{percent}%</span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-active" role="progressbar" aria-label="Setting up the Operator’s computer" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <div className="h-full rounded-full bg-ink transition-[width] duration-300" style={{ width: `${Math.max(2, percent)}%` }} />
          </div>
          <div className="mt-2 flex items-center gap-3">
            <Button size="sm" disabled={busy} onClick={() => void act('cancel')}>
              Cancel
            </Button>
            <span className="min-w-0 text-[11.5px] leading-snug text-ink-3">You can keep working, and close Settings. Cancel takes back what was set up so far; the downloads are kept.</span>
          </div>
        </div>
      )}

      {status && phase === 'starting' && <div className="mt-2 text-[12px] text-ink-2">{status.message || 'Starting…'}</div>}
      {status && phase === 'removing' && <div className="mt-2 text-[12px] text-ink-2">Removing it from this PC…</div>}

      {status && (phase === 'ready' || phase === 'stopped') && (
        <>
          <div className="mt-2 text-[12px] text-ink-2">
            {phase === 'ready' ? 'Running.' : operatorOn ? 'Not running.' : 'It starts when the Operator is on.'}
            <span className="text-ink-3">
              {' '}
              {status.diskBytes ? `${gb(status.diskBytes)} in ` : 'In '}
              {where}
            </span>
          </div>
          {asking ? (
            <Confirm busy={busy} onRemove={() => void act('remove')} onKeep={() => setAsking(false)} />
          ) : (
            <div className="mt-2 flex items-center gap-2">
              {phase === 'stopped' && operatorOn && (
                <Button size="sm" disabled={busy} onClick={() => void act('setup')}>
                  Start it
                </Button>
              )}
              <Button size="sm" variant="ghost" className={phase === 'stopped' && operatorOn ? '' : '-ml-2'} disabled={busy} onClick={() => setAsking(true)}>
                Remove from this PC…
              </Button>
            </div>
          )}
        </>
      )}

      {status && (phase === 'failed' || phase === 'unsupported') && (
        <>
          <div className="mt-2 text-[12px] leading-relaxed text-bad">{computerLine(status)}</div>
          {phase === 'failed' &&
            (asking ? (
              <Confirm busy={busy} onRemove={() => void act('remove')} onKeep={() => setAsking(false)} />
            ) : (
              <div className="mt-2 flex items-center gap-2">
                <Button size="sm" disabled={busy} onClick={() => void act('setup')}>
                  Try again
                </Button>
                {status.installed && (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(true)}>
                    Remove what was set up…
                  </Button>
                )}
                <span className="min-w-0 truncate text-[11.5px] text-ink-3">{where}</span>
              </div>
            ))}
        </>
      )}
    </div>
  )
}

function Confirm({ busy, onRemove, onKeep }: { busy: boolean; onRemove(): void; onKeep(): void }) {
  return (
    <div className="mt-2 rounded-[10px] bg-bad-soft px-3 py-2.5">
      <div className="text-[12px] leading-relaxed text-ink">
        Remove the Operator’s computer from this PC? The files in its workspace and the sign-ins saved in its browser are deleted with it. Nothing else on this PC is touched, and you can set it up again later.
      </div>
      <div className="mt-2 flex items-center gap-2">
        <Button size="sm" variant="danger" className="bg-surface shadow-card" disabled={busy} onClick={onRemove}>
          Remove it
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={onKeep}>
          Keep it
        </Button>
      </div>
    </div>
  )
}
