// What the update UI says and offers in each state, without React: the logo's ring, the sidebar card and
// the Settings row all read from here, so they never disagree. Pure: scripts/checks/updateui60.ts.

import type { UpdateFailure, UpdateStatus, UpdateWait } from '@shared/types'

export type UpdateTone = 'quiet' | 'busy' | 'ready' | 'problem'
export type UpdateAction = 'check' | 'restart' | 'quiet' | 'stay' | 'later' | 'releases'

export interface UpdateView {
  tone: UpdateTone
  /** One short line: "Downloading Ensemble 6.1", "Ensemble 6.1 is ready". */
  title: string
  /** What it means for the person, or what to do. */
  detail: string
  /** 0 to 100 while downloading with a known size; null when unknown (the ring spins); undefined otherwise. */
  percent?: number | null
  /** The main choice first. */
  actions: UpdateAction[]
  /** Help Mac users find the right file on the release page. */
  releaseLabel?: string
  /** Whether the sidebar card shows at all (quiet states and background retries stay out of the way). */
  card: boolean
  /** The logo's own mark: a ring while busy, a dot when ready or when a manual attempt failed. */
  mark: 'none' | 'ring' | 'ready' | 'problem'
}

export const FAILURE: Record<UpdateFailure, { title: string; detail: string }> = {
  check: { title: 'Couldn’t check for updates', detail: 'The update server didn’t answer. Check the connection and try again.' },
  space: { title: 'Not enough disk space', detail: 'Free up space on your system drive for the download and installation, then choose Try again.' },
  download: { title: 'The download stopped', detail: 'Nothing was installed. Try again, or get the installer from the release page.' },
  verification: { title: 'The update didn’t pass its check', detail: 'The download couldn’t be verified. Nothing was installed.' },
  start: { title: 'The new version couldn’t start here', detail: 'It was tried on this computer before installing it. Nothing was changed, and it won’t be installed by itself. The next version will be tried again.' },
  undone: { title: 'The version you had is back', detail: 'The new one couldn’t open on this computer. Your chats and notes were not touched. It won’t be installed again by itself.' },
  files: { title: 'The update wasn’t installed', detail: 'Not every file could be unpacked: the drive may be full, or a virus scanner took a file. The version you have is unchanged. Free up some space, then choose Try again.' },
  held: { title: 'The update wasn’t installed', detail: 'Another program was using Ensemble’s folder. The version you have is unchanged. Close other programs, such as a terminal open in that folder, then choose Try again.' },
  install: { title: 'The installer couldn’t start', detail: 'Ensemble is unchanged. Try again, or install from the release page.' },
}

const clamp = (n: number): number => Math.max(0, Math.min(100, Math.round(n)))
const mb = (bytes: number): string => (bytes >= 1024 ** 3 ? gb(bytes) : `${(bytes / 1024 ** 2).toFixed(bytes < 100 * 1024 ** 2 ? 1 : 0)} MB`)
/** Time left in words, only when it is worth a word: never "0 seconds", never a false exactness. */
const left = (s: number): string => (s < 5 ? '' : s < 55 ? ` · about ${Math.ceil(s / 5) * 5} s left` : ` · about ${Math.round(s / 60)} min left`)
const gb = (bytes: number): string => `${(bytes / 1024 ** 3).toFixed(1)} GB`

/** What a restart at the next quiet moment still waits for. */
function waitWords(w: UpdateWait): string {
  if (w.for === 'you') return w.agents === 1 ? 'Restarts once you have answered the agent that is waiting for you.' : `Restarts once you have answered the ${w.agents} agents that are waiting for you.`
  if (w.for === 'agents') return w.agents < 1 ? 'Restarts when the team is done.' : w.agents === 1 ? 'Restarts when the agent at work is done.' : `Restarts when the ${w.agents} agents at work are done.`
  return w.for === 'errand' ? 'Restarts when the Operator’s errand is done.' : 'Everything is done. Restarts as soon as you pause for a moment.'
}

/** `working`: agents at work now, in every chat. */
export function updateView(u: UpdateStatus | null | undefined, opts: { later?: string | null; working?: number } = {}): UpdateView {
  const quiet: UpdateView = { tone: 'quiet', title: 'Ensemble is up to date', detail: '', actions: ['check'], card: false, mark: 'none' }
  if (!u || u.state === 'current') return quiet
  switch (u.state) {
    case 'unavailable':
      if (u.macInstaller) {
        const chip = u.macInstaller === 'arm64' ? 'Apple silicon' : 'Intel'
        return {
          ...quiet, title: 'Update Ensemble manually', actions: ['releases'], releaseLabel: 'Mac downloads',
          detail: `For this Mac (${chip}), download the file ending in -${u.macInstaller}.dmg. Quit Ensemble, open the file and drag Ensemble into Applications. Choose Replace.`,
        }
      }
      return { ...quiet, title: 'Automatic updates are off in this build', detail: 'New versions are on the release page.', actions: ['releases'] }
    case 'checking':
      return { tone: 'busy', title: 'Checking for updates…', detail: '', actions: [], card: u.manual, mark: u.manual ? 'ring' : 'none', percent: u.manual ? null : undefined }
    case 'downloading': {
      const percent = u.percent === undefined || !Number.isFinite(u.percent) ? null : clamp(u.percent)
      const size = u.total && u.done !== undefined ? `${mb(u.done)} of ${mb(u.total)}${u.left !== undefined && Number.isFinite(u.left) ? left(u.left) : ''}. ` : ''
      return { tone: 'busy', title: `Downloading Ensemble ${u.version}`, detail: size ? `${size}Keep working.` : 'Keep working. It installs on restart or when you quit.', actions: [], card: true, mark: 'ring', percent }
    }
    case 'verifying':
      return { tone: 'busy', title: `Checking Ensemble ${u.version}`, detail: 'Verifying the downloaded file.', actions: [], card: true, mark: 'ring', percent: null }
    case 'preparing':
      return { tone: 'busy', title: `Getting Ensemble ${u.version} ready`, detail: 'It is unpacked and tried out beside this one, so the restart takes only seconds. Keep working.', actions: [], card: true, mark: 'ring', percent: null }
    case 'installing':
      return { tone: 'busy', title: `Installing Ensemble ${u.version}`, detail: u.quick ? 'Ensemble closes and opens again in a few seconds.' : 'Ensemble closes, the installer shows its progress, then Ensemble opens again by itself.', actions: [], card: true, mark: 'ring', percent: null }
    case 'ready': {
      // "Later" puts the card away for this version; the logo keeps its dot and the menu keeps the restart.
      if (u.wait) return { tone: 'ready', title: `Ensemble ${u.version} is ready`, detail: waitWords(u.wait), actions: ['restart', 'stay'], card: true, mark: 'ready' }
      const deferred = opts.later === u.version
      if (opts.working) return { tone: 'ready', title: `Ensemble ${u.version} is ready`, detail: deferred ? 'It installs when you quit.' : `The team is at work. Ensemble can restart by itself when it is done${u.quick ? ', which takes a few seconds' : ''}.`, actions: ['quiet', 'restart', 'later', 'releases'], card: !deferred, mark: 'ready' }
      return { tone: 'ready', title: `Ensemble ${u.version} is ready`, detail: deferred ? 'It installs when you quit.' : u.quick ? 'A restart takes a few seconds. Or it installs when you quit.' : 'Restart now, or it installs when you quit.', actions: ['restart', 'later', 'releases'], card: !deferred, mark: 'ready' }
    }
    case 'retry': {
      const f = FAILURE[u.reason]
      const when = `Trying again in ${u.minutes} ${u.minutes === 1 ? 'minute' : 'minutes'}.`
      return { tone: 'problem', title: f.title, detail: `${f.detail} ${when}`, actions: ['check', 'releases'], card: !u.background, mark: u.background ? 'none' : 'problem' }
    }
    case 'failed': {
      const f = FAILURE[u.reason]
      // Checked before a restart: the exact room it needs, and where, so the person knows how much to free.
      const detail = u.reason === 'space' && u.drive && Number.isFinite(u.free) && Number.isFinite(u.needed)
        ? `The update needs about ${gb(u.needed!)} free on ${u.drive.replace(/[\\/]+$/, '')} and ${gb(u.free!)} is free. Nothing was changed. Free up some space, then choose Try again.`
        : f.detail
      const title = u.reason === 'start' && u.version ? `Ensemble ${u.version} couldn’t start here` : f.title
      return { tone: 'problem', title, detail, actions: ['check', 'releases'], card: !u.background, mark: u.background ? 'none' : 'problem' }
    }
  }
}

/** What a screen reader hears on the logo button. */
export function markLabel(v: UpdateView, version?: string): string {
  const base = `Ensemble${version ? ' ' + version : ''}, version and updates`
  if (v.mark === 'ring') return `${base}. ${v.title}${typeof v.percent === 'number' ? `, ${v.percent}%` : ''}`
  if (v.mark === 'ready' || v.mark === 'problem') return `${base}. ${v.title}`
  return base
}

/** The words on each action. */
export const ACTION_LABEL: Record<UpdateAction, string> = { check: 'Try again', restart: 'Restart now', quiet: 'When the team is done', stay: 'Don’t restart', later: 'Later', releases: 'Release notes' }
