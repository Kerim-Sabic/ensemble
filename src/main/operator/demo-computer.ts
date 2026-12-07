// The demo team's stand-in for the Operator's computer: the same states and words as the real one
// (sandbox.ts), nothing of it on this PC. Setting it up plays a short scripted run; setDemo() holds
// it still in one state for screenshots and checks.
import { COMPUTER_ERRORS, OPERATOR_COMPUTER_NEEDED_BYTES, STEP_WORDS, type OperatorComputerStatus, type OperatorComputerStep } from '../../shared/operator-computer'
import type { OperatorComputerDemoState } from '../../shared/operator-ui'
import { demoTime } from '../util'
import type { OperatorSandbox } from './sandbox'

export interface DemoComputer extends Required<OperatorSandbox> {
  setDemo(state: OperatorComputerDemoState): void
}

const GB = 1024 ** 3
const ROOT = 'D:/Ensemble/operator-computer'
const SCRIPT: { step: OperatorComputerStep; progress: number; message?: string }[] = [
  { step: 'check', progress: 0.01 },
  { step: 'download', progress: 0.05, message: 'Downloading the system… 0.1 of 0.2 GB' },
  { step: 'import', progress: 0.12 },
  { step: 'system', progress: 0.19 },
  { step: 'docker', progress: 0.25 },
  { step: 'workspace', progress: 0.34, message: 'Building the workspace… step 3 of 13' },
  { step: 'workspace', progress: 0.52, message: 'Building the workspace… step 7 of 13' },
  { step: 'workspace', progress: 0.7, message: 'Building the workspace… step 12 of 13' },
  { step: 'browser', progress: 0.8, message: 'Building the browser… step 2 of 6' },
  { step: 'browser', progress: 0.92, message: 'Building the browser… step 5 of 6' },
  { step: 'containers', progress: 0.98, message: 'Waiting for the browser…' },
]

export function createDemoComputer(options: { stepMs?: number } = {}): DemoComputer {
  const listeners = new Set<(s: OperatorComputerStatus) => void>()
  const base = { installRoot: ROOT, name: 'ensemble-operator-0d5e7f1a2b3c', neededBytes: OPERATOR_COMPUTER_NEEDED_BYTES }
  const fresh = (): OperatorComputerStatus => ({ ...base, phase: 'not-installed', freeBytes: 78 * GB, installed: false })
  const done = (phase: 'ready' | 'stopped'): OperatorComputerStatus => ({ ...base, phase, freeBytes: 70.6 * GB, diskBytes: 7.4 * GB, installed: true })
  let status = fresh()
  let running: Promise<void> | null = null
  let abort: AbortController | null = null
  let pausing = false

  const put = (next: OperatorComputerStatus): void => {
    status = next
    for (const l of listeners) {
      try {
        l({ ...status })
      } catch {
        /* a listener must not break the stand-in */
      }
    }
  }
  const halt = (): void => {
    abort?.abort()
  }

  return {
    ready: () => status.phase === 'ready',
    environment: () => ({}),
    launchEnvironment: () => ({}),
    installRoot: () => ROOT,
    status: () => ({ ...status }),
    onStatus(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    refresh: async () => ({ ...status }),
    ensure() {
      if (running) return running
      if (status.phase === 'ready') return Promise.resolve()
      const mine = (abort = new AbortController())
      const wasSetUp = status.phase === 'stopped'
      const from = { ...status }
      running = (async () => {
        for (const s of wasSetUp ? SCRIPT.slice(-1) : SCRIPT) {
          put({ ...from, phase: wasSetUp ? 'starting' : 'installing', step: s.step, message: s.message || `${STEP_WORDS[s.step]}…`, ...(wasSetUp ? {} : { progress: s.progress }), error: undefined, installed: wasSetUp || s.progress > 0.1 })
          await new Promise((resolve) => setTimeout(resolve, demoTime(options.stepMs ?? 900, true)))
          if (mine.signal.aborted) {
            if (wasSetUp) put(done('stopped'))
            else if (pausing) put({ ...base, phase: 'failed', freeBytes: 74 * GB, diskBytes: 3.1 * GB, installed: true, error: { code: 'failed', message: COMPUTER_ERRORS.interrupted } })
            else put(fresh())
            throw new Error('Setting up the Operator’s computer was cancelled.')
          }
        }
        put(done('ready'))
      })().finally(() => {
        running = null
        abort = null
      })
      return running
    },
    cancel: halt,
    async stop() {
      if (running) {
        pausing = true
        halt()
        await running.catch(() => {})
        pausing = false
        return
      }
      if (status.phase === 'ready') put(done('stopped'))
    },
    async remove() {
      if (running) {
        halt()
        await running.catch(() => {})
      }
      put({ ...status, phase: 'removing', step: undefined, progress: undefined, message: undefined, error: undefined })
      await new Promise((resolve) => setTimeout(resolve, demoTime(500, true)))
      put(fresh())
    },
    setDemo(state) {
      halt()
      if (state === 'not-installed') put(fresh())
      else if (state === 'ready' || state === 'stopped') put(done(state))
      else if (state === 'installing')
        put({ ...base, phase: 'installing', step: 'workspace', message: 'Building the workspace… step 7 of 13', progress: 0.52, freeBytes: 74 * GB, diskBytes: 3.1 * GB, installed: true })
      else if (state === 'failed')
        put({
          ...base,
          phase: 'failed',
          freeBytes: 74 * GB,
          diskBytes: 3.1 * GB,
          installed: true,
          error: { code: 'download', message: 'A download did not finish (docker-28.5.1.tgz: the connection was lost). Check the internet connection and try again; what was downloaded is kept.' },
        })
      else if (state === 'no-space') put({ ...fresh(), phase: 'failed', freeBytes: 6.2 * GB, error: { code: 'no-space', message: COMPUTER_ERRORS.noSpace('D:', 6.2 * GB) } })
      else if (state === 'wsl-missing') put({ ...fresh(), phase: 'failed', error: { code: 'wsl-missing', message: COMPUTER_ERRORS.wslMissing } })
      else put({ ...fresh(), phase: 'failed', error: { code: 'virtualisation-off', message: COMPUTER_ERRORS.virtualisationOff } })
    },
  }
}
