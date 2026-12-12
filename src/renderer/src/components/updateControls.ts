import type { UpdateFailure } from '@shared/types'
import { api } from '@/lib/util'
import { useStore, useWorkSummary } from '@/store'

const errors: Record<UpdateFailure, string> = {
  check: 'Couldn’t check for updates.',
  download: 'Download interrupted.',
  verification: 'Installer verification failed.',
  install: 'The installer couldn’t start.',
}

export function openReleases(): void {
  void api.openExternal('https://github.com/Kerim-Sabic/ensemble/releases/latest')
}

export function useUpdateControls() {
  const update = useStore(s => s.update)
  const demo = useStore(s => s.env?.demo)
  const { working } = useWorkSummary()
  const setModal = useStore(s => s.setModal)
  const check = () => void api.checkUpdates()
  const install = () => void api.installUpdate()
  const disabled = (label: string) => ({ label, action: undefined, hint: '' })
  if (demo || update?.state === 'unavailable') return { label: 'View releases', action: openReleases, hint: 'Automatic updates are off in this build.' }
  switch (update?.state) {
    case 'checking': return disabled('Checking for updates…')
    case 'downloading': return disabled('Downloading ' + update.version + (update.percent === undefined ? '…' : ' · ' + update.percent + '%'))
    case 'verifying': return disabled('Verifying ' + update.version + '…')
    case 'installing': return disabled('Installing ' + update.version + '…')
    case 'failed':
    case 'retry': {
      const retry = update.state === 'retry' ? ' Retrying in ' + update.minutes + (update.minutes === 1 ? ' minute.' : ' minutes.') : ''
      return { label: 'Try again now', action: check, hint: errors[update.reason] + retry }
    }
    case 'ready': {
      async function restart() {
        const operator = await api.operatorView().catch(() => null)
        const errand = operator?.errand
        const busy = !operator || operator.queue.length > 0 || (errand && !['done', 'failed', 'stopped'].includes(errand.status))
        if (!working && !busy) return install()
        setModal({
          kind: 'confirm',
          title: 'Restart to install the update?',
          body: (working ? working + (working === 1 ? ' agent is' : ' agents are') + ' working. ' : '') +
            (busy ? 'Restarting can interrupt Operator errands. ' : 'Restarting interrupts the work. ') +
            'You can also let Ensemble install the update when you quit.',
          action: 'Restart now',
          run: install,
        })
      }
      return { label: 'Restart to update', action: restart, hint: 'Version ' + update.version + ' is ready.' }
    }
    default: return { label: 'Check for updates', action: check, hint: update?.state === 'current' ? 'You’re up to date.' : '' }
  }
}
