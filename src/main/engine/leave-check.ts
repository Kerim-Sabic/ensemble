import type { Check } from '@shared/job'
import type { PermissionLevel } from '@shared/types'

// What could stop a job while nobody is here, looked at in a moment before the person goes. Each line is one plain
// sentence; where the person can settle it now, it has a button. Nothing here changes anything.

export interface LeaveFacts {
  accounts: { id: string; name: string; signedIn: boolean; lead: boolean; /** Out of allowance until then; 0: nobody knows until when. */ out?: number }[]
  /** Bytes free where the work is written, when it is known, and what is needed. */
  disk?: { free: number; need: number }
  permission: PermissionLevel
  /** Every request to run something is answered by the person: how many are open now. */
  asks: { questions: number; permissions: number; signins: number }
  battery?: boolean
  /** The app starts with the computer, so a restart in the night does not end it. */
  startsItself?: boolean
  /** The app stays when its window is closed. */
  stays?: boolean
  /** A new version waits to be put in. */
  update?: boolean
  clock(at: number): string
}

const n = (count: number, one: string, many: string): string => (count === 1 ? one : `${count} ${many}`)
const GB = 1024 ** 3

export function leaveCheck(f: LeaveFacts): Check[] {
  const list: Check[] = []
  const add = (id: string, ok: boolean, says: string, fix?: Check['fix']): void => void list.push({ id, ok, says, ...(ok || !fix ? {} : { fix }) })

  const out = f.accounts.filter((a) => !a.signedIn)
  const ready = f.accounts.filter((a) => a.signedIn)
  if (!ready.length) add('accounts', false, 'No account of this team is signed in, so nothing can go on.', { label: 'Open accounts', does: 'accounts' })
  else if (out.length) add('accounts', false, `${out.map((a) => a.name).join(' and ')} ${out.length === 1 ? 'is' : 'are'} signed out${out.some((a) => a.lead) ? ' and leads this chat' : ''}.`, { label: 'Open accounts', does: 'accounts' })
  else add('accounts', true, 'Every account is signed in.')

  const dry = ready.filter((a) => a.out !== undefined)
  if (ready.length && dry.length === ready.length) {
    const first = dry.map((a) => a.out || 0).filter(Boolean).sort((a, b) => a - b)[0]
    add('allowance', true, `Every account is out of allowance. It goes on by itself ${first ? `at ${f.clock(first)}` : 'when the first one refills'}.`)
  } else if (ready.length) add('allowance', true, 'There is allowance to begin with. When it runs out, it waits for the next refill.')

  if (f.disk) {
    const gb = (b: number): string => `${(b / GB).toFixed(b < 10 * GB ? 1 : 0)} GB`
    add('disk', f.disk.free >= f.disk.need, f.disk.free >= f.disk.need ? `${gb(f.disk.free)} free on the disk.` : `Only ${gb(f.disk.free)} free on the disk. The work may stop when it is full.`, { label: 'Free up space', does: 'storage' })
  }

  const open = f.asks.questions + f.asks.permissions + f.asks.signins
  if (open) add('asks', false, `${n(open, 'A question waits', 'questions wait')} for your answer in the chat.`, { label: 'Show', does: 'asks' })
  if (f.permission === 'ask' || f.permission === 'edits')
    add('access', false, f.permission === 'ask' ? 'It has to ask before every change. While you are away those wait for you.' : 'It has to ask before it runs commands. While you are away those wait for you.', { label: 'Change access', does: 'access' })
  else add('access', true, 'It may do what this work needs. What needs your yes is kept for you.')

  if (f.battery) add('power', false, 'The computer runs on its battery. Plug it in.')
  else if (f.battery === false) add('power', true, 'The computer is plugged in and stays awake while there is work.')
  if (f.startsItself === false) add('start', false, 'If Windows restarts in the night, the work waits until Ensemble is opened.', { label: 'Start with Windows', does: 'start' })
  if (f.stays === false) add('stays', false, 'Closing the window ends Ensemble, and the work with it.', { label: 'Keep it running', does: 'stay' })
  if (f.update) add('update', true, 'A new version waits. It is put in after this work.')
  return list
}
