// Typed client for the Operator engine (the vendored engine, see vendor/operator/ENSEMBLE.md).
// Talks to 127.0.0.1 only, with the per-launch token. Pure Node: no Electron import, so
// the checks can run it against a real engine without a window.
import { randomUUID } from 'node:crypto'
import {
  OperatorApiError,
  type OperatorBrowserFrame,
  type OperatorClient,
  type OperatorCurrentBrowser,
  type OperatorErrorCode,
  type OperatorEvent,
  type OperatorHandoffInput,
  type OperatorLimits,
  type OperatorMemoryView,
  type OperatorSendInput,
  type OperatorSendResult,
  type OperatorState,
  type OperatorSubscribeOptions,
  type OperatorTask,
  type OperatorTaskDetail,
  type OperatorTraceTurn,
  type OperatorTrustPage,
  type OperatorTrustView,
} from '../../shared/operator-api'

export { OperatorApiError }

/** Header the engine reads the launch token from (kept as upstream names it so rebases stay cheap). */
export const TOKEN_HEADER = 'x-nod-desktop-token'

export interface ClientOptions {
  /** e.g. http://127.0.0.1:4310 */
  baseUrl: string
  token: string
  /** Per-request timeout in ms (not used by streams). Default 30 s. */
  timeoutMs?: number
  fetch?: typeof fetch
}

function codeFor(status: number): OperatorErrorCode {
  if (status === 400) return 'invalid'
  if (status === 401) return 'unauthorized'
  if (status === 403) return 'forbidden'
  if (status === 404) return 'not_found'
  if (status === 408 || status === 504) return 'timeout'
  if (status === 409) return 'conflict'
  if (status === 423) return 'locked'
  return status >= 500 ? 'server' : 'invalid'
}

async function failure(response: Response, route: string): Promise<OperatorApiError> {
  let detail = ''
  try {
    const text = await response.text()
    try {
      const parsed = JSON.parse(text) as { error?: unknown; message?: unknown }
      detail = typeof parsed.error === 'string' ? parsed.error : typeof parsed.message === 'string' ? parsed.message : ''
    } catch {
      detail = text.slice(0, 200)
    }
  } catch {
    // the body is only for the message
  }
  const code: OperatorErrorCode = route === 'POST /api/messages' && response.status === 503 ? 'no_model' : codeFor(response.status)
  const fallback = code === 'no_model' ? 'No model is connected to the Operator yet.' : `The Operator engine answered ${response.status} to ${route}.`
  return new OperatorApiError(code, detail || fallback, response.status)
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        resolve()
      },
      { once: true },
    )
  })

export function createOperatorClient(options: ClientOptions): OperatorClient {
  const doFetch = options.fetch ?? fetch
  const base = options.baseUrl.replace(/\/+$/, '')
  const timeoutMs = options.timeoutMs ?? 30_000
  const headers = (json = false): Record<string, string> => ({ [TOKEN_HEADER]: options.token, ...(json ? { 'content-type': 'application/json' } : {}) })

  async function raw(method: string, path: string, body?: unknown): Promise<Response> {
    const route = `${method} ${path.split('?')[0]}`
    try {
      return await doFetch(base + path, {
        method,
        headers: headers(body !== undefined),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const timedOut = (error as Error)?.name === 'TimeoutError'
      throw new OperatorApiError(timedOut ? 'timeout' : 'network', timedOut ? `The Operator engine did not answer ${route} in time.` : `Could not reach the Operator engine (${route}).`)
    }
  }

  async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await raw(method, path, body)
    if (!response.ok) throw await failure(response, `${method} ${path.split('?')[0]}`)
    const text = await response.text()
    return (text ? JSON.parse(text) : undefined) as T
  }

  const sent = (value: { threadId?: unknown; turnId?: unknown; messageId?: unknown }): OperatorSendResult => ({
    threadId: String(value.threadId ?? ''),
    turnId: String(value.turnId ?? ''),
    messageId: String(value.messageId ?? ''),
  })

  const client: OperatorClient = {
    async health() {
      const value = await json<{ ok?: unknown }>('GET', '/api/health')
      if (value?.ok !== true) throw new OperatorApiError('server', 'The Operator engine is not healthy.')
      return { ok: true }
    },
    state: () => json<OperatorState>('GET', '/api/state'),

    async send(input: OperatorSendInput) {
      const text = input.text.trim()
      if (!text) throw new OperatorApiError('invalid', 'Write the brief first.')
      return sent(
        await json('POST', '/api/messages', {
          text,
          clientMessageId: input.clientMessageId ?? randomUUID(),
          ...(input.replyToMessageId ? { replyToMessageId: input.replyToMessageId } : {}),
          ...(input.attachmentIds?.length ? { attachmentIds: input.attachmentIds } : {}),
        }),
      )
    },
    async answerApproval(approvalId, approved) {
      return sent(await json('POST', '/api/messages', { text: '', clientMessageId: randomUUID(), approvalAnswer: { approvalId, approved } }))
    },
    async stopAll() {
      await json('POST', '/api/thread/stop', {})
    },

    tasks: () => json<OperatorTask[]>('GET', '/api/tasks'),
    task: (id) => json<OperatorTaskDetail>('GET', `/api/tasks/${encodeURIComponent(id)}`),
    async stopTask(id) {
      await json('POST', `/api/tasks/${encodeURIComponent(id)}/stop`, {})
    },

    memory: () => json<OperatorMemoryView>('GET', '/api/memory'),

    async trust() {
      const value = await json<Record<string, unknown>>('GET', '/api/trust')
      // The engine nests the summary under `view` with the first page of entries beside it.
      const view = (value.view && typeof value.view === 'object' ? { ...(value.view as object), entries: value.entries } : value) as unknown as OperatorTrustView
      return { ...view, entries: view.entries ?? [], next: view.next ?? null, limit: view.limit ?? null, taskUsd: view.taskUsd ?? null }
    },
    async trustEntries(cursor) {
      const query = cursor ? `?at=${encodeURIComponent(cursor.at)}&id=${encodeURIComponent(cursor.id)}` : ''
      const page = await json<Partial<OperatorTrustPage>>('GET', `/api/trust/entries${query}`)
      return { entries: page.entries ?? [], next: page.next ?? null }
    },
    async setLimits(limits: OperatorLimits) {
      await json('PUT', '/api/trust/limit', limits)
    },

    subscribe(onEvent, opts: OperatorSubscribeOptions = {}) {
      const stop = new AbortController()
      void (async () => {
        let attempt = 0
        while (!stop.signal.aborted) {
          try {
            const response = await doFetch(base + '/api/events', { headers: headers(), signal: stop.signal })
            if (!response.ok || !response.body) throw await failure(response, 'GET /api/events')
            attempt = 0
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            for (;;) {
              const { done, value } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              let cut: number
              while ((cut = buffer.indexOf('\n\n')) >= 0) {
                const block = buffer.slice(0, cut)
                buffer = buffer.slice(cut + 2)
                const data = block
                  .split('\n')
                  .filter((line) => line.startsWith('data:'))
                  .map((line) => line.slice(5).trimStart())
                  .join('\n')
                if (!data) continue
                try {
                  onEvent(JSON.parse(data) as OperatorEvent)
                } catch {
                  opts.onBadEvent?.(data)
                }
              }
            }
          } catch {
            if (stop.signal.aborted) return
          }
          if (stop.signal.aborted) return
          attempt += 1
          opts.onReconnect?.(attempt)
          await wait(Math.min(250 * 2 ** Math.min(attempt, 5), 5000), stop.signal)
        }
      })()
      return () => stop.abort()
    },

    async browser() {
      const value = await json<{ currentBrowser?: OperatorCurrentBrowser | null }>('GET', '/api/browser')
      return value.currentBrowser ?? null
    },
    async browserScreen() {
      const response = await raw('GET', '/api/browser/screen')
      if (response.status === 404) return null
      if (!response.ok) throw await failure(response, 'GET /api/browser/screen')
      return new Uint8Array(await response.arrayBuffer())
    },
    async browserFrames(turnId, onFrame: (frame: OperatorBrowserFrame) => void, opts = {}) {
      const query = `?turnId=${encodeURIComponent(turnId)}${opts.viewId ? `&view=${encodeURIComponent(opts.viewId)}` : ''}`
      let response: Response
      try {
        response = await doFetch(base + '/api/browser-handoff/stream' + query, { headers: headers(), signal: opts.signal })
      } catch (error) {
        if (opts.signal?.aborted) return
        throw new OperatorApiError('network', `Could not reach the Operator browser (${(error as Error).message}).`)
      }
      if (!response.ok || !response.body) throw await failure(response, 'GET /api/browser-handoff/stream')
      const reader = response.body.getReader()
      let held = new Uint8Array(0)
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) return
          const joined = new Uint8Array(held.length + value.length)
          joined.set(held)
          joined.set(value, held.length)
          held = joined
          // One frame is a 4-byte big-endian length then that many bytes. Length 0 is a keep-alive.
          for (;;) {
            if (held.length < 4) break
            const length = new DataView(held.buffer, held.byteOffset, 4).getUint32(0)
            if (length === 0) {
              held = held.subarray(4)
              continue
            }
            if (held.length < 4 + length) break
            onFrame({ image: held.slice(4, 4 + length) })
            held = held.subarray(4 + length)
          }
        }
      } catch (error) {
        if (opts.signal?.aborted) return
        throw new OperatorApiError('network', `The Operator browser stream stopped (${(error as Error).message}).`)
      } finally {
        void reader.cancel().catch(() => {})
      }
    },
    async frameAck(turnId, viewId) {
      await json('POST', '/api/browser-handoff/frame-ack', { turnId, view: viewId })
    },
    async browserInput(turnId, inputs: OperatorHandoffInput[]) {
      const value = await json<{ copiedText?: string }>('POST', '/api/browser-handoff', { turnId, inputs })
      return value?.copiedText === undefined ? {} : { copiedText: value.copiedText }
    },
    async browserNavigate(turnId, action) {
      await json('POST', '/api/browser-handoff/navigate', { turnId, action })
    },
    async browserDone(turnId) {
      const value = await json<{ savableLogin?: { host: string } }>('POST', '/api/browser-handoff/done', { turnId })
      return value?.savableLogin ? { savableLogin: value.savableLogin } : {}
    },

    async traces() {
      return (await json<{ turns?: OperatorTraceTurn[] }>('GET', '/api/traces')).turns ?? []
    },
    turnTrace: (turnId) => json<unknown>('GET', `/api/turns/${encodeURIComponent(turnId)}/trace`),

    request: <T>(method: string, path: string, body?: unknown) => json<T>(method, path.startsWith('/') ? path : `/${path}`, body),
  }
  return client
}
