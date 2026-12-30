import { spawn } from 'node:child_process'
import type { AccountUsage, ModelOption, SpeedOption, UsageWindow } from '@shared/types'
import { resetsFromCodex } from '@shared/resets'
import { codexCredits, codexPays, type Pays } from '@shared/billing'
import { codexEnv } from './codex'
import { PATIENCE } from './codex-signin'

export interface CodexProbe {
  video?: boolean
  email?: string
  plan?: string
  pays?: Pays
  models: ModelOption[]
  usage: Omit<AccountUsage, 'accountId' | 'updatedAt'> | null
}

const PLAN: Record<string, string> = {
  free: 'Free',
  go: 'Go',
  plus: 'Plus',
  pro: 'Pro',
  prolite: 'Pro',
  promax: 'Pro Max',
  team: 'Team',
  business: 'Business',
  enterprise: 'Enterprise',
  edu: 'Edu',
}

interface RateWindow {
  usedPercent: number
  windowDurationMins: number | null
  resetsAt: number | null
}

interface RateLimits {
  primary?: RateWindow | null
  secondary?: RateWindow | null
  rateLimitReachedType?: string | null
  planType?: string | null
  credits?: { hasCredits?: boolean; unlimited?: boolean; balance?: string | null } | null
}

interface ModelRow {
  inputModalities?: string[]
  model: string
  displayName: string
  description: string
  hidden: boolean
  isDefault: boolean
  defaultReasoningEffort?: string
  supportedReasoningEfforts?: { reasoningEffort: string }[]
  serviceTiers?: { id: string; name: string; description?: string }[]
}

type ModelPage = { data: ModelRow[]; nextCursor?: string | null }

/**
 * The faster speeds of a model, slowest first. Standard speed is what runs when none is chosen, so it is left out, as is
 * one that trades speed away (flex). One that OpenAI says is paid in credits is marked, so it is never chosen by itself.
 */
export function codexSpeeds(tiers: ModelRow['serviceTiers']): SpeedOption[] | undefined {
  const rate = (t: { description?: string }): number => Number(/(\d+(?:\.\d+)?)\s*x\b/i.exec(t.description || '')?.[1]) || 0
  const faster = (Array.isArray(tiers) ? tiers : []).filter((t) => t?.id && !/^(?:default|standard|auto|flex)$/i.test(t.id))
  // The sort keeps the provider's own order where it does not say how much faster one is.
  faster.sort((a, b) => (rate(a) && rate(b) ? rate(a) - rate(b) : 0))
  return faster.length
    ? faster.map((t) => ({ id: t.id, name: t.name || t.id, ...(t.description ? { description: t.description } : {}), ...(/\bcredits?\b/i.test(`${t.name} ${t.description}`) ? { extra: true } : {}) }))
    : undefined
}

/** Some accounts have several pages. Keep valid rows even if a later page fails. */
export async function discoverModels(read: (cursor?: string) => Promise<ModelPage>): Promise<ModelOption[]> {
  const models = new Map<string, ModelOption>()
  const seen = new Set<string>()
  let cursor: string | undefined
  for (let page = 0; page < 12; page++) {
    const result = await read(cursor).catch(() => null)
    if (!Array.isArray(result?.data)) break
    for (const m of result.data) {
      if (!m?.model || m.hidden || models.has(m.model)) continue
      models.set(m.model, {
        value: m.model,
        inputModalities: m.inputModalities,
        label: m.displayName || m.model,
        description: m.description,
        efforts: (m.supportedReasoningEfforts || []).map(e => e.reasoningEffort),
        defaultEffort: m.defaultReasoningEffort || undefined,
        isDefault: m.isDefault || undefined,
        speeds: codexSpeeds(m.serviceTiers),
      })
    }
    if (!result.nextCursor || seen.has(result.nextCursor)) break
    cursor = result.nextCursor
    seen.add(cursor)
  }
  return [...models.values()]
}

/**
 * Asks the ChatGPT runtime's own app server who is signed in, which models the
 * plan offers and how much allowance is left. Nothing is sent to a model, so it
 * costs no usage. `what: 'usage'` asks for the allowance alone.
 */
export function probeCodex(executable: string, configDir: string | null, what: 'all' | 'usage' | 'video' | 'models' = 'all'): Promise<CodexProbe> {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['app-server'], { env: codexEnv(configDir), windowsHide: true })
    const pending = new Map<number, (m: { result?: unknown; error?: { message?: string } }) => void>()
    let seq = 1
    let buf = ''
    let settled = false
    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      // Closing its input lets it finish: ended at once while it renews the sign-in, it would lose it.
      const late = setTimeout(() => child.kill(), PATIENCE.answer)
      child.once('exit', () => clearTimeout(late))
      child.stdin?.on('error', () => undefined)
      child.stdin?.end()
      fn()
    }
    const timer = setTimeout(() => finish(() => reject(new Error('Timed out asking ChatGPT for the account details'))), what === 'video' ? 45000 : 25000)
    child.on('error', (e) => finish(() => reject(e)))
    child.on('exit', () => finish(() => reject(new Error('The ChatGPT runtime closed before answering'))))
    child.stderr?.on('data', () => undefined)
    child.stdout?.on('data', (d: Buffer) => {
      buf += d.toString('utf8')
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        try {
          const m = JSON.parse(line) as { id?: number; result?: unknown; error?: { message?: string } }
          if (typeof m.id === 'number') pending.get(m.id)?.(m)
        } catch {
          /* a log line, not a reply */
        }
      }
    })
    const call = <T>(method: string, params?: unknown): Promise<T> =>
      new Promise<T>((res, rej) => {
        const id = seq++
        pending.set(id, (m) => (m.error ? rej(new Error(m.error.message || `${method} failed`)) : res(m.result as T)))
        child.stdin?.write(`${JSON.stringify({ id, method, params })}\n`)
      })

    const win = (w: RateWindow | null | undefined, reached: boolean): UsageWindow | undefined =>
      w && typeof w.usedPercent === 'number'
        ? {
            utilization: Math.min(1, Math.max(0, w.usedPercent / 100)),
            resetsAt: w.resetsAt ? w.resetsAt * 1000 : null,
            status: reached && w.usedPercent >= 100 ? 'rejected' : w.usedPercent >= 85 ? 'allowed_warning' : 'allowed',
          }
        : undefined

    void (async () => {
      try {
        await call('initialize', { clientInfo: { name: 'ensemble', title: 'Ensemble', version: '3.0.0' }, capabilities: null })
        child.stdin?.write(`${JSON.stringify({ method: 'initialized' })}\n`)
        const out: CodexProbe = { models: [], usage: null }
        const models = () => discoverModels(cursor => call<ModelPage>('model/list', { includeHidden: false, cursor }))
        if (what === 'models') {
          out.models = await models()
          finish(() => resolve(out))
          return
        }
        // Only when a clip is attached. Do not delay model discovery or send
        // a file path, user prompt or media to the account probe.
        if (what === 'video') {
          let cursor: string | undefined
          for (let page = 0; page < 8 && !settled; page++) {
            const result: { data: { id: string; isAccessible: boolean; isEnabled: boolean }[]; nextCursor?: string } =
              await call('app/list', { limit: 100, cursor, forceRefetch: false })
            const video = result.data.find(x => x.id === 'connector_openai_video_tool')
            if (video || !result.nextCursor) {
              out.video = video?.isAccessible === true && video.isEnabled === true
              break
            }
            cursor = result.nextCursor
          }
          finish(() => resolve(out))
          return
        }
        const jobs: Promise<void>[] = [
          call<{ rateLimits?: RateLimits; rateLimitResetCredits?: unknown }>('account/rateLimits/read').then(
            (r) => {
              const rl = r.rateLimits
              // The resets the account holds come back with the allowance; none of this costs usage.
              const resets = resetsFromCodex(r.rateLimitResetCredits)
              if (!rl) {
                if (resets) out.usage = { resets }
                return
              }
              const reached = !!rl.rateLimitReachedType
              // The shorter window is the "session"; the longer one is the week.
              const wins = [rl.primary, rl.secondary].filter((w): w is RateWindow => !!w)
              const short = wins.find((w) => (w.windowDurationMins ?? 0) <= 24 * 60)
              const long = wins.find((w) => (w.windowDurationMins ?? 0) > 24 * 60)
              const credits = codexCredits(rl.credits)
              const usage = { session: win(short, reached), weekly: win(long, reached), ...(resets ? { resets } : {}), ...(credits === undefined ? {} : { credits }) }
              if (usage.session || usage.weekly || usage.resets) out.usage = usage
              if (rl.planType && !out.plan) out.plan = PLAN[rl.planType]
            },
            () => undefined,
          ),
        ]
        if (what === 'all') {
          jobs.push(
            call<{ account?: { type?: string; email?: string | null; planType?: string } | null }>('account/read', { refreshToken: false }).then(
              (r) => {
                out.pays = codexPays(r.account?.type)
                if (r.account?.type !== 'chatgpt') return
                out.email = r.account.email || undefined
                out.plan = PLAN[r.account.planType || ''] || out.plan
              },
              () => undefined,
            ),
            models().then(list => { if (!settled) out.models = list }),
          )
        }
        await Promise.all(jobs)
        finish(() => resolve(out))
      } catch (e) {
        finish(() => reject(e as Error))
      }
    })()
  })
}
