// Operator engine API: the types the renderer and main process share.
//
// The Operator engine is the vendored open-source agent server (vendor/operator, Apache-2.0)
// running in an Electron utility process. Every shape below is a SUBSET of what
// the engine returns, so a field that is not listed here may still be present
// (read it as `unknown`). Fields listed here are stable: the contract tests in
// scripts/checks/operator-client-contract.ts pin them against the live engine.
//
// Pure types only. No Node or Electron imports, so the renderer can use them.

export type OperatorEngineState = 'stopped' | 'starting' | 'ready' | 'stopping' | 'failed';

export interface OperatorEngineStatus {
  state: OperatorEngineState;
  /** 127.0.0.1 port while `ready`. */
  port?: number;
  /** Process id of the utility process while running. */
  pid?: number;
  /** Milliseconds from start() to the first healthy answer, last start. */
  readyMs?: number;
  /** Times the engine was restarted after an unexpected exit since app start. */
  restarts: number;
  /** Plain-language reason when `failed` (never contains a path or the token). */
  error?: string;
  /** Where the engine is hosted: a real Electron utility process, or the
   *  Node child process that the checks use. */
  host?: 'utility-process' | 'child-process';
}

// ---------------------------------------------------------------- messages

export type OperatorTurnStatus = 'queued' | 'running' | 'succeeded' | 'waiting' | 'failed' | 'cancelled';
export type OperatorApprovalState =
  | 'pending'
  | 'working'
  | 'done'
  | 'declined'
  | 'expired'
  | 'uncertain';

export interface OperatorApproval {
  id: string;
  state: OperatorApprovalState;
  title: string;
  /** Why it did not happen (expired or uncertain). */
  failure?: string;
  /** What declining does, in the engine's words. */
  decline?: string;
  /** App name and slug the action touches. */
  app: string;
  slug: string;
  /** Label/value pairs: what will happen, where. */
  fields?: Array<{ label: string; value: string }>;
  body?: string;
}

export interface OperatorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  turnId: string | null;
  createdAt: string;
  /** Set when the assistant is asking for an approval. */
  approval?: OperatorApproval;
  work?: { kind: 'task' | 'schedule'; id: string; title: string; turnId?: string };
  retryable?: boolean;
}

export interface OperatorTurn {
  id: string;
  status: OperatorTurnStatus;
  source: 'user' | 'schedule' | 'event' | 'resume' | 'task';
  createdAt: string;
  finishedAt?: string | null;
  error?: string | null;
}

export interface OperatorActivity {
  turnId: string;
  taskId: string | null;
  title: string | null;
  step: string | null;
  site: string | null;
  since: string;
  doing: 'queued' | 'model' | 'tool';
  tool?: string;
  model?: string;
}

export interface OperatorConfiguration {
  /** 'unconfigured' until a model is connected. */
  provider: string;
  model: string;
  /** False until a model is connected: briefs are refused (HTTP 503) until true. */
  llmReady: boolean;
  modelReconnect: boolean;
  integrationsReady: boolean;
}

export type OperatorTaskStatus =
  | 'queued'
  | 'working'
  | 'needs_you'
  | 'waiting'
  | 'scheduled'
  | 'failed'
  | 'done'
  | 'cancelled';

export interface OperatorTask {
  id: string;
  title: string;
  doneWhen: string;
  /** What it is doing right now, one line. */
  now: string;
  /** The result text once done. */
  result: string;
  status: OperatorTaskStatus;
  /** A question for the owner while `needs_you`. */
  question: string | null;
  /** True while the browser is waiting for the owner to take the mouse. */
  browserHandoff?: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  messageId?: string | null;
  steps?: string[];
  stepIndex?: number;
}

export interface OperatorTaskEvent {
  id: string;
  type: string;
  summary: string;
  site: string | null;
  createdAt: string;
}

export interface OperatorTaskDetail {
  task: OperatorTask;
  events: OperatorTaskEvent[];
}

export interface OperatorState {
  threadId: string;
  messages: OperatorMessage[];
  turns: OperatorTurn[];
  tasks?: OperatorTask[];
  activity?: OperatorActivity[];
  configuration: OperatorConfiguration;
}

// ------------------------------------------------------------------- send

export interface OperatorSendInput {
  /** The brief, in the owner's words. */
  text: string;
  /** Idempotency key: the same id is never posted twice. A UUID is made if absent. */
  clientMessageId?: string;
  /** Reply to a specific message (for example to answer a question). */
  replyToMessageId?: string;
  /** Attach uploaded files (from POST /api/uploads; not wrapped in phase 1). */
  attachmentIds?: string[];
}

export interface OperatorSendResult {
  threadId: string;
  turnId: string;
  messageId: string;
}

// ----------------------------------------------------------------- events

/** One server-sent event from GET /api/events. */
export type OperatorEvent =
  | { type: 'refresh' }
  | { type: 'activity'; items: OperatorActivity[] }
  | {
      type: 'delta';
      threadId: string;
      turnId: string;
      text: string;
      streamId: string;
      done: boolean;
    }
  | { type: 'trace'; turnId: string };

// ----------------------------------------------------------------- memory

export type OperatorMemoryStatus = string;

export interface OperatorMemoryNote {
  path: string;
  area: string;
  text: string;
  status: OperatorMemoryStatus;
  updated: string;
  edited: string | null;
  expires: string | null;
  /** Where it was learned from, newest first. */
  sources: Array<{ kind?: string; label?: string; at?: string; [key: string]: unknown }>;
}

export interface OperatorMemoryView {
  /** False when the owner turned memory saving off. */
  saving: boolean;
  sensitive: boolean;
  notes: OperatorMemoryNote[];
  archive: Array<{ path: string; area: string; text: string; reason: string; archived: string }>;
  skills: Array<{ name: string; [key: string]: unknown }>;
}

// ------------------------------------------------------------------ trust

export interface OperatorTrustEntry {
  id: string;
  messageId: string | null;
  at: string;
  title: string;
  source: 'chat' | 'task' | 'started' | 'schedule' | 'event' | 'check' | 'resume';
  error: string | null;
  /** Null when the model is on a plan (no per-call price). */
  costUsd: number | null;
  models: Array<{ provider: string | null; model: string | null; billing: 'api' | 'plan' }>;
  actions: Array<{ label: string; target?: string; read?: true }>;
}

export interface OperatorTrustView {
  entries: OperatorTrustEntry[];
  /** Cursor for the next page, or null. */
  next: { at: string; id: string } | null;
  week: { things: number; actions: number; spentUsd: number; planUsd: number };
  month: {
    start: string;
    days: number;
    elapsedDays: number;
    spentUsd: number;
    forecastUsd: number;
    planUsd: number;
    daily: number[];
    unpriced: boolean;
  };
  /** The monthly cap, or null when none is set. */
  limit: { monthlyUsd: number; reached: boolean } | null;
  /** Per-errand cap in USD, or null. */
  taskUsd: number | null;
}

export interface OperatorTrustPage {
  entries: OperatorTrustEntry[];
  next: { at: string; id: string } | null;
}

export interface OperatorLimits {
  monthlyUsd?: number;
  taskUsd?: number;
  preparationUsd?: number;
}

// ---------------------------------------------------------------- browser

export interface OperatorCurrentBrowser {
  browserId: string;
  title: string;
  status: string;
  lastActivityAt: string;
}

/** Input the owner sends when taking the mouse. Mouse coordinates are 0..1 of the frame. */
export type OperatorHandoffInput =
  | { type: 'mouse'; event: 'move' | 'down' | 'up'; x: number; y: number; button?: 'left' | 'middle' | 'right' }
  | { type: 'wheel'; deltaX: number; deltaY: number }
  | { type: 'text'; text: string }
  | { type: 'copy' }
  | { type: 'key'; key: string };

export interface OperatorBrowserFrame {
  /** One image of the browser screen (the bytes the engine sent, usually JPEG or PNG). */
  image: Uint8Array;
}

// ------------------------------------------------------------ local traces

/** One turn in the engine's local model-call log (kept in its own database, never sent anywhere). */
export interface OperatorTraceTurn {
  id: string;
  source: string;
  status: string;
  prompt: string;
  createdAt: string;
  startedAt: string;
}

// ---------------------------------------------------------------- client

export type OperatorErrorCode =
  | 'not_ready' // engine is not running
  | 'unauthorized' // 401, token rejected (should never happen from this client)
  | 'forbidden' // 403, host or origin rejected
  | 'no_model' // 503 on POST /messages: no model connected yet
  | 'locked' // 423, browser handoff is closed
  | 'not_found' // 404
  | 'conflict' // 409
  | 'invalid' // 400
  | 'server' // 5xx
  | 'network' // connection refused or reset
  | 'timeout';

export class OperatorApiError extends Error {
  readonly code: OperatorErrorCode;
  readonly status?: number;
  constructor(code: OperatorErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'OperatorApiError';
    this.code = code;
    this.status = status;
  }
}

export interface OperatorSubscribeOptions {
  /** Called when the stream drops and is being re-opened. */
  onReconnect?: (attempt: number) => void;
  /** Called for events the client could not parse (never throws). */
  onBadEvent?: (raw: string) => void;
}

/**
 * Typed wrapper over the engine's /api routes. Obtain one from
 * OperatorEngine.client() once the engine is `ready`. All methods reject with
 * OperatorApiError. Nothing here talks to the network except 127.0.0.1.
 */
export interface OperatorClient {
  /** GET /api/health */
  health(): Promise<{ ok: true }>;
  /** GET /api/state: messages, turns, tasks, approvals (inside messages), configuration. */
  state(): Promise<OperatorState>;

  /** POST /api/messages: hand over a brief. Rejects with code 'no_model' until a model is connected. */
  send(input: OperatorSendInput): Promise<OperatorSendResult>;
  /** POST /api/messages {approvalAnswer}: answer a pending approval. */
  answerApproval(approvalId: string, approved: boolean): Promise<OperatorSendResult>;
  /** POST /api/thread/stop: stop everything running. */
  stopAll(): Promise<void>;

  /** GET /api/tasks (open and closed). */
  tasks(): Promise<OperatorTask[]>;
  /** GET /api/tasks/:id */
  task(id: string): Promise<OperatorTaskDetail>;
  /** POST /api/tasks/:id/stop */
  stopTask(id: string): Promise<void>;

  /** GET /api/memory */
  memory(): Promise<OperatorMemoryView>;

  /** GET /api/trust: month and week spend, forecast, limit, first page of the audit trail. */
  trust(): Promise<OperatorTrustView>;
  /** GET /api/trust/entries: the audit trail, paged by the `next` cursor. */
  trustEntries(cursor?: { at: string; id: string }): Promise<OperatorTrustPage>;
  /** PUT /api/trust/limit */
  setLimits(limits: OperatorLimits): Promise<void>;

  /** GET /api/events (SSE). Returns an unsubscribe function. Reconnects with backoff while subscribed. */
  subscribe(
    onEvent: (event: OperatorEvent) => void,
    options?: OperatorSubscribeOptions,
  ): () => void;

  /** GET /api/browser: the browser the Operator is using now, or null. */
  browser(): Promise<OperatorCurrentBrowser | null>;
  /**
   * GET /api/browser/screen: one picture of the Operator's browser as it is now (PNG), or null
   * when it has nothing to show. Asks the browser in the Operator's computer, so it also tells
   * whether that computer answers.
   */
  browserScreen?(): Promise<Uint8Array | null>;
  /**
   * GET /api/browser-handoff/stream: frames of the Operator's browser while a
   * task waits for the owner (task.browserHandoff). `turnId` is the task's
   * turn. Resolves when the stream ends or `signal` aborts. `viewId` makes the
   * engine wait for frameAck() between frames (flow control); pass a stable id
   * per viewer.
   */
  browserFrames(
    turnId: string,
    onFrame: (frame: OperatorBrowserFrame) => void,
    options?: { viewId?: string; signal?: AbortSignal },
  ): Promise<void>;
  /** POST /api/browser-handoff/frame-ack */
  frameAck(turnId: string, viewId: string): Promise<void>;
  /** POST /api/browser-handoff: the owner's mouse, keys and text. */
  browserInput(turnId: string, inputs: OperatorHandoffInput[]): Promise<{ copiedText?: string }>;
  /** POST /api/browser-handoff/navigate */
  browserNavigate(turnId: string, action: 'back' | 'reload'): Promise<void>;
  /** POST /api/browser-handoff/done: give the mouse back; the errand resumes. */
  browserDone(turnId: string): Promise<{ savableLogin?: { host: string } }>;

  /** GET /api/traces: the last turns that have a local model-call log (newest first). */
  traces(): Promise<OperatorTraceTurn[]>;
  /** GET /api/turns/:id/trace: every model call of one turn (prompt, tools, output, usage), secrets redacted. */
  turnTrace(turnId: string): Promise<unknown>;

  /**
   * Escape hatch for routes phase 1 does not wrap (models, vault, schedules,
   * preferences). JSON in, JSON out. Prefer adding a typed method over using this.
   */
  request<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
}
