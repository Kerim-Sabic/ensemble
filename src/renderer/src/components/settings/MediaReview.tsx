import { useState } from 'react'
import { Check, CircleHelp, Film, Link2, Music2 } from 'lucide-react'
import { reviewers, type VideoAccess } from '@shared/video-accounts'
import { useStore } from '@/store'
import { api } from '@/lib/util'
import { Button, Spinner } from '../ui'
import { Orb } from '../Orb'

/** The account list comes from the same place as Choose reviewer. A probe is deliberate,
 * takes no path and never approves anything. A changed sign-in remounts the row. */
function Profile({ row, offline }: { row: ReturnType<typeof reviewers>[number]; offline: boolean }) {
  const { account, model, temporary, reason } = row
  const setModal = useStore(s => s.setModal)
  const [access, setAccess] = useState<VideoAccess | 'checking'>()
  const detail = reason || (offline ? 'This chat keeps media local' : access === 'checking' ? 'Checking access…'
    : access === 'ready' ? 'Video connector available' : access === 'unavailable' ? 'Video connector unavailable'
    : access === 'unknown' ? 'Access unconfirmed' : temporary ? 'Available for a single review' : 'Supports picture and sound')
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3" data-video-profile>
      <Orb account={account} size={16} />
      <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
        <div className="text-[13px] font-medium text-ink">{account.name}{model && <span className="font-normal text-ink-3"> · {model.label}</span>}</div>
        <div role="status" className="mt-0.5 flex items-center gap-1 text-[12px] text-ink-3">
          {!reason && !offline && access === 'ready' && <Check aria-hidden className="size-3 text-ok" />}
          {!reason && !offline && access === 'unknown' && <CircleHelp aria-hidden className="size-3" />}
          {detail}
        </div>
      </div>
      {reason || access === 'unavailable' ? (
        <Button variant="secondary" size="sm" onClick={() => setModal({ kind: 'account', id: account.id })}>View account</Button>
      ) : (
        <Button variant="secondary" size="sm" disabled={offline || access === 'checking'}
          aria-label={`Check video access for ${account.name}`}
          onClick={async () => {
            setAccess('checking')
            try { setAccess(await api.videoCapability(account.id)) } catch { setAccess('unknown') }
          }}>
          {access === 'checking' && <Spinner className="size-3" />} {access ? 'Check again' : 'Check access'}
        </Button>
      )}
    </div>
  )
}

const head = 'flex items-center gap-2 text-[13px] font-medium text-ink'
const copy = 'mt-1.5 text-[12px] leading-[1.55] text-ink-3'

export function VideoProfiles() {
  const accounts = useStore(s => s.accounts)
  const statuses = useStore(s => s.statuses)
  const usage = useStore(s => s.usage)
  const offline = useStore(s => !!s.chats.find(c => c.id === s.chatId)?.videoOffline)
  const setModal = useStore(s => s.setModal)
  const rows = reviewers(accounts, statuses, usage)
  return (
    <div data-review-profiles>
      <div className="py-3.5">
        <h3 className={head}><Film aria-hidden className="size-4" /> Native video with sound</h3>
        <p className={copy}>
          Attach an MP4 or WebM up to 512 MB. Use <strong>Choose reviewer</strong> to switch accounts or models.
          Select <strong>Native review</strong> and <strong>Full timeline + sound</strong> in the message box.
        </p>
        <p className={copy}>OpenAI receives the clips you approve when you send. Reviews come back in sections. Check picture and sound separately before relying on a cut or a beat.</p>
        <p className={copy}>{offline ? 'Online review is off for this chat.' : 'You can check for the video connector without sending a file.'}</p>
      </div>
      <div className="divide-y divide-line border-t border-line">
        {rows.map(row => <Profile key={JSON.stringify([row.account.id, row.model?.value, statuses[row.account.id]?.checkedAt, offline])} row={row} offline={offline} />)}
        {!rows.length && <div className="flex flex-wrap items-center justify-between gap-2 py-3">
          <span className="text-[12px] text-ink-3">Astra needs a ChatGPT account with video access.</span>
          <Button variant="secondary" size="sm" onClick={() => setModal({ kind: 'add-account' })}>Add account</Button>
        </div>}
      </div>
    </div>
  )
}

export function SoundFiles() {
  return (
    <div className="py-3.5">
      <h3 className={head}><Music2 aria-hidden className="size-4" /> Sound files</h3>
      <p className={copy}>Attach the audio and select <strong>Let it hear</strong>. The message box shows whether the chosen model can take sound. An approved video already includes its own soundtrack when available.</p>
    </div>
  )
}

export function OnlineMedia({ openBrowser }: { openBrowser(): void }) {
  const browser = useStore(s => s.settings.browser)
  const offline = useStore(s => !!s.chats.find(c => c.id === s.chatId)?.videoOffline)
  const setModal = useStore(s => s.setModal)
  return (
    <div className="py-3.5">
      <h3 className={head}><Link2 aria-hidden className="size-4" /> YouTube links</h3>
      <p className={copy}>The built-in browser can sample pictures and available captions from public videos. It cannot hear the soundtrack.</p>
      <p className={copy}>For sound, attach a file you can share or select the public link for Gemini media review. Google receives the link and may charge your API key. Your agent gets timestamped notes.</p>
      {offline ? <p className={copy}>Online review is off for this chat.</p> :
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!browser && <>
            <span className="text-xs text-ink-3">The built-in browser is off.</span>
            <Button size="sm" variant="secondary" onClick={openBrowser}>Browser settings</Button>
          </>}
          <Button size="sm" variant="secondary" onClick={() => setModal({ kind: 'connectors' })}>Open Connected apps</Button>
        </div>}
    </div>
  )
}
