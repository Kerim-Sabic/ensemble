// "On my phone": says what will happen, then shows a square to photograph. Nothing is opened until it is pressed.
import { useEffect, useState } from 'react'
import { Check, Copy, ShieldAlert, ShieldQuestion, Smartphone } from 'lucide-react'
import type { PhoneBefore } from '@shared/phone'
import { api, cn } from '@/lib/util'
import { Qr } from '../remote/Qr'
import { Button, Modal, Spinner } from '../ui'
import { askPhone, usePhone, type Asked } from './state'

/** So long after the square is there, without a visit, the panel says what it may be. */
const LATE = 60_000

const CANNOT: Record<Exclude<PhoneBefore, { can: true }>['why'], [string, string]> = {
  program: ['A running program cannot be opened on a phone yet', 'It answers to this computer only, and stays that way. A page the team made as a file can be opened.'],
  kind: ['This kind of file does not open on a phone', 'Pages, pictures, films, sounds, PDFs and plain texts do.'],
  gone: ['It is no longer on show', 'Open the result again and try once more.'],
  'no-network': ['This computer is in no network', 'Connect it to the Wi-Fi your phone is in, then try again.'],
}

function Wall({ before }: { before: PhoneBefore & { can: true } }) {
  const { wall, open, windows } = before
  if (wall === 'open') return null
  const blocked = wall === 'blocked'
  const Icon = blocked ? ShieldAlert : ShieldQuestion
  return (
    <div data-phone-wall={wall} className="flex gap-3 rounded-[12px] bg-surface-2 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2">
      <Icon className={cn('mt-0.5 size-4 shrink-0', blocked ? 'text-warn' : 'text-ink-3')} />
      <p>
        {blocked ? (
          <><span className="font-medium text-ink">Windows keeps phones out.</span> Ensemble was refused in this network once. To change that, open Windows Security, Firewall, “Allow an app through firewall”, and tick Ensemble{open ? ' under Public' : ''}. Ensemble does not change it for you.</>
        ) : wall === 'asks' ? (
          <><span className="font-medium text-ink">Windows will ask you once</span> whether Ensemble may be reached from this network. Press <span className="font-medium text-ink">Allow</span>.{open && ' Windows takes this network for a public one, so if there are two boxes, tick “Public networks”.'} If you press Cancel, your phone cannot open it.</>
        ) : windows ? (
          <><span className="font-medium text-ink">Windows may ask you</span> whether Ensemble may be reached from this network. Press <span className="font-medium text-ink">Allow</span>.</>
        ) : (
          <><span className="font-medium text-ink">This computer may ask you</span> whether Ensemble may be reached from this network. Allow it, or your phone cannot open it.</>
        )}
      </p>
    </div>
  )
}

function Late({ before }: { before: PhoneBefore | null }) {
  const can = before?.can ? before : null
  return (
    <div data-phone-late role="status" className="rounded-[12px] bg-surface-2 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-2">
      <p className="font-medium text-ink">No phone has opened it yet. If yours cannot:</p>
      <ul className="mt-1 list-disc space-y-1 pl-4">
        <li>It must be in the same Wi-Fi as this computer, not on mobile data and not in a guest Wi-Fi.</li>
        {(can?.windows ?? true) && can?.wall !== 'open' && <li>Windows may be keeping it out. Look in Windows Security, Firewall, “Allow an app through firewall”: Ensemble needs a tick{can?.open ? ' under Public' : ''}.</li>}
        {can?.open && <li>Windows takes this network for a public one. In a café or a hotel, the Wi-Fi itself often keeps devices apart.</li>}
        <li>A VPN on the phone or on this computer can be in the way.</li>
      </ul>
    </div>
  )
}

export function PhonePanel() {
  const { phone, asked } = usePhone()
  // What it was opened for stays readable while it fades out.
  const [it, setIt] = useState<Asked | null>(asked)
  const [before, setBefore] = useState<PhoneBefore | null>(null)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [late, setLate] = useState(false)
  useEffect(() => {
    if (!asked) return
    let live = true
    setIt(asked); setBefore(null); setError(''); setCopied(false); setAddress('')
    api.phoneBefore(asked.chatId, asked.shownId).then((b) => { if (live) setBefore(b) }, () => { if (live) setBefore({ can: false, why: 'gone' }) })
    return () => { live = false }
  }, [asked])
  const on = phone && it && phone.shownId === it.shownId ? phone : null
  const waiting = !!on && !on.visits
  const since = on?.since
  useEffect(() => {
    setLate(false)
    if (!waiting || !since) return
    const t = setTimeout(() => setLate(true), Math.max(0, since + LATE - Date.now()))
    return () => clearTimeout(t)
  }, [waiting, since])
  if (!it) return null
  const open = async (): Promise<void> => {
    setBusy(true); setError('')
    try {
      const r = await api.phoneOn(it.chatId, it.shownId, address || undefined)
      if ('error' in r) setError(r.error)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  const cannot = before && !before.can ? CANNOT[before.why] : null
  return (
    <Modal open={!!asked} onClose={() => askPhone(null)} width={440} title={cannot ? cannot[0] : 'On my phone'} description={cannot ? cannot[1] : on ? 'Point your phone’s camera at the code. It changes on the phone by itself when the team changes it.' : `Opens “${it.title}” on a phone in the same Wi-Fi, straight from this computer. Nothing is uploaded.`}>
      <div className={cn('flex min-h-0 flex-col gap-4 overflow-y-auto px-6 pt-4', on ? 'pb-3' : 'pb-6')} data-phone-panel={cannot ? 'cannot' : on ? 'on' : before ? 'before' : 'loading'}>
        {cannot ? <div className="flex justify-end"><Button onClick={() => askPhone(null)}>Close</Button></div>
          : on ? (
            <>
              <div className="flex flex-col items-center gap-3">
                <Qr text={on.url} size={216} label={`Code to open ${on.title} on your phone`} />
                <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink" role="status" data-phone-seen={on.visits}>
                  {on.looking ? <><Check className="size-4 text-ok" strokeWidth={2.4} />{on.looking > 1 ? `${on.looking} phones have it open` : 'One phone has it open'}</> : on.visits ? 'No phone has it open now' : 'Waiting for your phone'}
                </p>
              </div>
              {late && <Late before={before} />}
              <p className="text-[12px] leading-relaxed text-ink-3">Whoever has this code can see this one result while they are in this network. It closes when you press Stop, when you close Ensemble, or after an hour without a visit.</p>
            </>
          ) : !before ? <div className="grid h-24 place-items-center"><Spinner /></div>
          : before.can && (
            <>
              <Wall before={before} />
              {before.networks.length > 1 && (
                <div role="radiogroup" aria-label="Network your phone is in" className="flex flex-col gap-0.5">
                  <p className="pb-1 text-[12px] text-ink-3">Which network is your phone in?</p>
                  {before.networks.map((n, i) => {
                    const picked = (address || before.networks[0].address) === n.address
                    return (
                      <button key={n.address} role="radio" aria-checked={picked} onClick={() => setAddress(n.address)} className="rv-focus flex h-8 items-center gap-2.5 rounded-[8px] px-2 text-left text-[13px] hover:bg-hover">
                        <span className={cn('size-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--line-2)]', picked && 'shadow-[inset_0_0_0_4px_var(--ink)]')} />
                        <span className="min-w-0 truncate text-ink">{n.name}</span>
                        <span className="tabular ml-auto shrink-0 text-[12px] text-ink-3">{n.far ? 'private network' : i ? n.address : 'most likely'}</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <p className="text-[12px] leading-relaxed text-ink-3">Only this one result can be seen, and nothing on this computer can be changed from there. {phone ? `“${phone.title}” closes for it.` : 'A line at the top of the window shows while it is open.'}</p>
              {error && <p role="alert" className="text-[12.5px] text-bad">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button onClick={() => askPhone(null)}>Cancel</Button>
                <Button variant="primary" disabled={busy} data-phone-open onClick={() => void open()}><Smartphone className="size-3.5" />Show the code</Button>
              </div>
            </>
          )}
      </div>
      {/* In a low window the words above scroll and these stay. */}
      {on && !cannot && (
        <div className="flex shrink-0 items-center gap-2 px-6 pt-2 pb-5">
          <Button variant="ghost" onClick={() => void navigator.clipboard.writeText(on.url).then(() => setCopied(true))}>{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}{copied ? 'Copied' : 'Copy the address'}</Button>
          <span className="flex-1" />
          <Button onClick={() => void api.phoneOff()}>Stop</Button>
          <Button variant="primary" onClick={() => askPhone(null)}>Done</Button>
        </div>
      )}
    </Modal>
  )
}
