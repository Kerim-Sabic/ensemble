// The Operator as the window sees it: a teammate that runs errands on the web with a computer
// and browser of its own. These are the shapes the main process hands the window over IPC.
//
// What never crosses to the window: the engine's port, its launch token, its process id. The
// window asks main (src/main/operator/ipc.ts), and main talks to the engine.
//
// Pure types and constants. No Node or Electron imports.
import type { OperatorEngineState, OperatorHandoffInput } from './operator-api'
import type { OperatorComputerStatus } from './operator-computer'

/** The Operator's account id and name on the team. There is one Operator per Ensemble. */
export const OPERATOR_ID = 'operator'
export const OPERATOR_NAME = 'Operator'
/** The key of its browser among the screens in Live. */
export const OPERATOR_SCREEN = 'operator'
/** The tool name its approvals and steps carry in a transcript. */
export const OPERATOR_TOOL = 'Operator'

export const isOperator = (a?: { provider?: string } | null): boolean => a?.provider === 'operator'

/** What the Operator's computer is, said in Settings beside its state. */
export const OPERATOR_COMPUTER_NOTE =
  'Errands on the web run on the Operator’s own computer: a private Linux system on this PC (WSL 2) with its own browser. It cannot see your files or your other programs.'
/** Added to the note while there is no computer to use. */
export const OPERATOR_COMPUTER_MISSING = 'Until it is set up, the Operator can only plan, answer and use what needs no browser.'

/** What Settings can ask of the Operator's computer. */
export type OperatorComputerAction = 'setup' | 'cancel' | 'remove' | 'refresh'
/** States the demo team's stand-in computer can be put in (screenshots and checks). */
export type OperatorComputerDemoState = 'not-installed' | 'installing' | 'ready' | 'stopped' | 'failed' | 'no-space' | 'wsl-missing' | 'virtualisation-off'

export type OperatorStepState = 'done' | 'running' | 'needs-you' | 'todo' | 'failed'

/** What a step was, for its icon. */
export type OperatorStepKind = 'open' | 'search' | 'read' | 'pick' | 'type' | 'pay' | 'save' | 'tell' | 'think'

export interface OperatorStep {
  id: string
  label: string
  kind: OperatorStepKind
  state: OperatorStepState
  site?: string
  /** When it began (ms), absent for a step still to come. */
  at?: number
}

/** An approval the Operator is waiting on, as Ensemble shows it (Live, the chat card, the Inbox). */
export interface OperatorApprovalView {
  /** Answered like every approval: the window finds the pending card in the Operator's transcript and calls respondPermission. */
  /** One sentence: who wants to do what. */
  title: string
  /** Where and what for, one line. */
  detail: string
  /** The exact action, a line each (what is clicked, typed or sent). */
  action: string[]
  /** The site or app it touches. */
  site?: string
  /** When it stops being valid, in plain words. */
  lapses: string
  askedAt: number
}

export type OperatorErrandStatus = 'waiting-turn' | 'starting' | 'working' | 'needs-you' | 'done' | 'failed' | 'stopped'

export interface OperatorErrandView {
  chatId: string
  /** The teammate account the errand runs as (always the Operator). */
  accountId: string
  title: string
  brief: string
  status: OperatorErrandStatus
  /** What it is doing right now, one line. */
  now: string
  startedAt: number
  steps: OperatorStep[]
  approval?: OperatorApprovalView
  browser: {
    /** A browser is open for this errand. */
    open: boolean
    url?: string
    title?: string
    /** The browser is handed to the person: "Take the mouse" works. */
    handoff: boolean
  }
}

export interface OperatorSpend {
  /** This month so far, in US dollars. */
  month: number
  forecast: number
  /** The monthly limit, or null when none is set. */
  limit: number | null
  reached: boolean
  /** Some of the month's work ran on a plan with no per-call price. */
  unpriced: boolean
  /** Spend per day this month, oldest first. */
  daily: number[]
}

export interface OperatorView {
  /** Switched on in Settings › Operator. Off by default. */
  enabled: boolean
  engine: {
    state: OperatorEngineState
    /** Plain words when it failed. Never a path, a port or a token. */
    error?: string
    readyMs?: number
    restarts: number
  }
  model: {
    /** False until a model is connected for it to think with. */
    ready: boolean
    /** True once the engine has been asked. */
    checked: boolean
    provider?: string
    name?: string
  }
  errand: OperatorErrandView | null
  /** Errands waiting their turn: the engine works one at a time. */
  queue: { chatId: string; title: string; since: number }[]
  spend: OperatorSpend | null
  /** Its own computer. `status` (src/shared/operator-computer.ts) is absent only where there is none to set up. */
  computer: { ready: boolean; note: string; status?: OperatorComputerStatus }
  /** The scripted stand-in (demo team), not a real engine. */
  demo: boolean
}

export interface OperatorModelConnection {
  id: string
  provider: string
  label: string
  method: 'api_key' | 'subscription' | 'oauth'
  status: 'connected' | 'loading' | 'reconnect'
  /** The last characters of a key, never the key. */
  keyEnding?: string
  models: { id: string; name: string }[]
}

export interface OperatorModelsView {
  connections: OperatorModelConnection[]
  selection: { connectionId: string; modelId: string } | null
  /** A ChatGPT sign-in waiting in the browser. */
  signingIn: boolean
  /** Why the last sign-in or key failed, in plain words. */
  error?: string
}

/** Providers the Operator can take an API key for, in the order Settings offers them. */
export const OPERATOR_KEY_PROVIDERS: { id: string; label: string }[] = [
  { id: 'openai', label: 'OpenAI' },
  { id: 'anthropic', label: 'Anthropic' },
  { id: 'google', label: 'Google Gemini' },
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'mistral', label: 'Mistral' },
]

export interface OperatorLicences {
  /** The Operator's own licence (Apache-2.0) and NOTICE, as shipped. */
  operator: { name: string; license: string; notice: string }
  ensemble: { name: string; license: string }
}

/** Events main pushes to the window on the hub channel. */
export type OperatorHubEvent =
  | { type: 'operator'; view: OperatorView }
  /** One picture of the Operator's browser, as a data: URL, sent only while the window watches it. */
  | { type: 'operator-frame'; image: string; at: number }

/** The window's calls (window.ensemble.*). Main answers each in src/main/operator/ipc.ts. */
export interface OperatorBridge {
  operatorView(): Promise<OperatorView>
  /** Turns the Operator on (starts its engine) or off (stops it). */
  operatorSetEnabled(on: boolean): Promise<OperatorView>
  operatorModels(): Promise<OperatorModelsView>
  /** Hands the engine a provider key. It is sealed there and never shown again. */
  operatorAddKey(provider: string, key: string): Promise<OperatorModelsView>
  /** Starts a ChatGPT sign-in in the system browser. */
  operatorSignIn(): Promise<OperatorModelsView>
  operatorSelectModel(connectionId: string, modelId: string): Promise<OperatorModelsView>
  operatorSetLimit(monthlyUsd: number): Promise<OperatorView>
  /** Start or stop sending browser pictures to this window. */
  operatorWatch(on: boolean): Promise<void>
  operatorInput(inputs: OperatorHandoffInput[]): Promise<{ copiedText?: string }>
  operatorNavigate(action: 'back' | 'reload'): Promise<void>
  /** Gives the mouse back: the errand carries on. */
  operatorDone(): Promise<void>
  /** Stops the errand under way. */
  operatorStop(): Promise<void>
  operatorLicences(): Promise<OperatorLicences>
  /** Demo team only: put the stand-in in a state, for screenshots and checks. */
  operatorDemo(state: 'ready' | 'no-model' | 'failed' | 'off'): Promise<OperatorView>
  /** Its own computer: set it up (or carry on, or start it), cancel a setup, take it off this PC, or look again. Returns at once; progress arrives as views. */
  operatorComputer(action: OperatorComputerAction): Promise<OperatorView>
  /** Demo team only: put the stand-in's computer in a state. */
  operatorComputerDemo(state: OperatorComputerDemoState): Promise<OperatorView>
}

export const OPERATOR_METHODS = [
  'operatorView',
  'operatorSetEnabled',
  'operatorModels',
  'operatorAddKey',
  'operatorSignIn',
  'operatorSelectModel',
  'operatorSetLimit',
  'operatorWatch',
  'operatorInput',
  'operatorNavigate',
  'operatorDone',
  'operatorStop',
  'operatorLicences',
  'operatorDemo',
  'operatorComputer',
  'operatorComputerDemo',
] as const satisfies readonly (keyof OperatorBridge)[]

/** Dollars, the way the window shows them: "$3.18", "$0.40". */
export const usd = (n: number): string => `$${(Math.round(n * 100) / 100).toFixed(2)}`
