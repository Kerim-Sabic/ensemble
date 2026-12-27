// The Operator's own computer, as the window sees it: a private Linux system on this PC (WSL 2)
// with a Docker of its own, running the Operator's workspace and its browser. Set up from
// Settings, kept on a drive with room (D:\Ensemble\operator-computer when there is a D:), and
// removable in one step. Pure types and words; no Node or Electron imports.

/**
 * not-installed: nothing of it is on this PC. installing: being set up (downloads, the system,
 * the two images). starting: set up, coming up. ready: both containers answer. stopped: set up,
 * not running. failed: a step failed; what was done is kept and Try again carries on from there.
 * removing: being taken off this PC. unsupported: this PC cannot have one.
 */
export type OperatorComputerPhase = 'unsupported' | 'not-installed' | 'installing' | 'starting' | 'ready' | 'stopped' | 'failed' | 'removing'

export type OperatorComputerStep = 'check' | 'download' | 'import' | 'system' | 'docker' | 'workspace' | 'browser' | 'containers'

export type OperatorComputerErrorCode = 'unsupported' | 'wsl-missing' | 'virtualisation-off' | 'no-space' | 'download' | 'bridge-missing' | 'engine-files-missing' | 'identity' | 'in-use' | 'exists' | 'failed'

export interface OperatorComputerStatus {
  phase: OperatorComputerPhase
  /** While installing or starting: what it is doing, in a short sentence. */
  message?: string
  step?: OperatorComputerStep
  /** While installing: 0 to 1 over the whole setup. */
  progress?: number
  error?: { code: OperatorComputerErrorCode; message: string }
  /** The folder its disk lives in. */
  installRoot: string
  /** Its name among this PC's WSL systems (wsl --list). */
  name: string
  /** What a setup needs free on that drive, and what is free now (null when it cannot be read). */
  neededBytes: number
  freeBytes: number | null
  /** What it takes on disk now, once it exists. */
  diskBytes?: number
  /** Something of it is on this PC (so Remove has something to remove). */
  installed: boolean
}

/** Free space a setup asks for: the system and Docker (1 GB), the two images (about 7 GB), room to build them, and room for the Operator's own files. */
export const OPERATOR_COMPUTER_NEEDED_BYTES = 20 * 1024 ** 3

export const STEP_WORDS: Record<OperatorComputerStep, string> = {
  check: 'Checking this PC',
  download: 'Downloading the system',
  import: 'Creating the computer',
  system: 'Setting the system up',
  docker: 'Starting its Docker',
  workspace: 'Building the workspace',
  browser: 'Building the browser',
  containers: 'Starting the workspace and the browser',
}

/** The errors a person can do something about, in the words Settings shows. */
export const COMPUTER_ERRORS = {
  unsupported: 'The Operator’s computer needs Windows 10 or 11 on a 64-bit Intel or AMD processor.',
  wslMissing: 'Windows Subsystem for Linux (WSL 2) is not installed on this PC. Open PowerShell as administrator, run “wsl --install --no-distribution”, restart Windows, then try again.',
  virtualisationOff:
    'Virtualisation is switched off on this PC. Turn on “Virtual Machine Platform” in Windows features, and virtualisation (Intel VT-x or AMD-V) in the PC’s firmware settings, restart, then try again.',
  noSpace: (drive: string, freeBytes: number): string =>
    `Not enough free space on ${drive}. The computer needs about ${gb(OPERATOR_COMPUTER_NEEDED_BYTES)} and ${gb(freeBytes)} is free. Free some space, then try again.`,
  interrupted: 'Setting it up did not finish. Try again carries on from where it stopped.',
  inUse: 'The Operator’s computer is in use by another copy of Ensemble on this PC. Close that one first.',
  exists: 'A Linux system with the computer’s name is already on this PC, and it is not one Ensemble finished setting up. Remove it here, then set the computer up again.',
  notClosedOff: 'The computer could not be closed off from this PC’s files and programs, so it was stopped. Try again.',
  leftover: 'The setup was cancelled, but Windows did not let go of what was set up. Remove what was set up, then start again.',
  removing: 'The Operator’s computer is being removed. Set it up again when that is done.',
  stoppedItself: 'The Operator’s computer is not running. Start it in Settings › Team and usage.',

}

export function gb(bytes: number): string {

  const v = bytes / 1024 ** 3
  return `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} GB`
}

/** One line under "Operator computer" in Settings. */
export function computerLine(s: OperatorComputerStatus): string {
  switch (s.phase) {
    case 'unsupported':
      return s.error?.message || 'This PC cannot run the Operator’s computer.'
    case 'not-installed':
      return `Not set up yet. It needs about ${gb(s.neededBytes)} in ${s.installRoot}${s.freeBytes === null ? '' : ` (${gb(s.freeBytes)} free)`}.`
    case 'installing':
      return `${s.message || STEP_WORDS[s.step || 'check']}${typeof s.progress === 'number' ? ` · ${Math.round(s.progress * 100)}%` : ''}`
    case 'starting':
      return s.message || 'Starting…'
    case 'ready':
      return `Ready${s.diskBytes ? ` · ${gb(s.diskBytes)} in ${s.installRoot}` : ''}`
    case 'stopped':
      return `Set up, not running${s.diskBytes ? ` · ${gb(s.diskBytes)} in ${s.installRoot}` : ''}. It starts with the Operator.`
    case 'failed':
      return s.error?.message || 'Setting it up failed.'
    case 'removing':
      return 'Removing it from this PC…'
  }
}
