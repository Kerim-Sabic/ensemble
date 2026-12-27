import { spawn } from 'node:child_process'
import type { ClientApp, ClientConnection, ClientContext, InitializeResponse } from '@agentclientprotocol/sdk'
import type { AccountUsage, ModelOption } from '@shared/types'
import type { Pays } from '@shared/billing'
import { acpSdk } from '../lazy'
import { authError, speakAcp } from './acp-client'
import type { AcpConnect } from './acp-runtime'
import { withTemp } from '../storage/temp'
import { grokEnv } from './grok-cli'

type Fields = Record<string, unknown>
const fields = (v: unknown): Fields => (v && typeof v === 'object' && !Array.isArray(v) ? v as Fields : {})
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : undefined)
const number = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** One program per connection, with this account's own folder. `--no-leader`: never through a program another account shares. */
export const connectGrok = (configDir: string | null): AcpConnect => (exe: string, cwd: string, app: ClientApp, temp?: string): ClientConnection =>
  speakAcp(spawn(exe, ['--no-auto-update', 'agent', '--no-leader', 'stdio'], { cwd, env: withTemp(grokEnv(configDir), temp), windowsHide: true }), app,
    'Grok Build stopped. Check your installation and try again.')

/** Signing in again replaces it (accounts.ts, grokLogin): there is no other way to renew it from here. */
export const GROK_MISFIT = 'Grok Build does not fit this version of Ensemble. Open the Grok account and sign in again: that fetches the newest Grok Build. If this stays, update Ensemble.'

export interface GrokHello {
  hello: InitializeResponse
  /** The program holds a sign-in for this account. Whether xAI still takes it shows with the first question. */
  signedIn: boolean
}

export async function initializeGrok(agent: ClientContext): Promise<GrokHello> {
  const hello = await agent.request('initialize', {
    protocolVersion: acpSdk().PROTOCOL_VERSION, clientCapabilities: {}, clientInfo: { name: 'Ensemble', version: '1' },
  })
  if (hello.protocolVersion !== acpSdk().PROTOCOL_VERSION || fields(hello._meta).grokShell !== true) {
    throw new Error(GROK_MISFIT)
  }
  return { hello, signedIn: !!hello.authMethods?.some((m) => m.id === 'cached_token') }
}

/** The models with their own effort levels, from the list the program gives with its first answer. */
export function grokModels(state: unknown): ModelOption[] {
  const s = fields(state)
  const list = Array.isArray(s.availableModels) ? s.availableModels.map(fields) : []
  return list.flatMap((m): ModelOption[] => {
    const value = text(m.modelId)
    if (!value) return []
    const meta = fields(m._meta)
    const offered = Array.isArray(meta.reasoningEfforts) ? meta.reasoningEfforts.map(fields) : []
    const efforts = offered.map((e) => text(e.id) || text(e.value)).filter((e): e is string => !!e)
    const usual = offered.find((e) => e.default === true)
    return [{
      value, label: text(m.name) || value, description: text(m.description), isDefault: value === s.currentModelId,
      efforts, defaultEffort: efforts.length ? text(meta.reasoningEffort) || text(usual?.id) || text(usual?.value) : undefined,
    }]
  })
}

/** How much the model can hold, when the program says so. */
export function grokContext(state: unknown, model: string): number | undefined {
  const list = fields(state).availableModels
  const m = Array.isArray(list) ? list.map(fields).find((x) => x.modelId === model) : undefined
  return number(fields(m?._meta).totalContextTokens)
}

/** The allowance in xAI's own numbers. What it does not say is not shown: a missing number is not zero. */
export function grokUsage(billing: unknown): Omit<AccountUsage, 'accountId' | 'updatedAt'> | undefined {
  const c = fields(fields(billing).config)
  const val = (v: unknown): number | undefined => number(fields(v).val)
  const limit = val(c.monthlyLimit), used = val(c.used)
  const pct = number(c.creditUsagePercent) ?? (limit && used !== undefined ? used * 100 / limit : undefined)
  if (pct === undefined || pct < 0) return undefined
  const period = fields(c.currentPeriod)
  const end = Date.parse(text(period.end) || text(c.billingPeriodEnd) || '')
  const start = Date.parse(text(period.start) || text(c.billingPeriodStart) || '')
  const weekly = /WEEK/i.test(text(period.type) || '') || (end - start > 0 && end - start < 8 * 86400e3)
  const window = { utilization: Math.min(1, pct / 100), resetsAt: Number.isFinite(end) ? end : null }
  // The bars know a session and a week. A month is shown by its own name.
  return weekly ? { weekly: window } : { scoped: [{ label: 'Month', ...window }] }
}

export interface GrokAccount {
  models: ModelOption[]
  email?: string
  plan?: string
  pays?: Pays
  usage?: Omit<AccountUsage, 'accountId' | 'updatedAt'>
}

/** Who is signed in, the models and the allowance. No session, no message to a model, and never a browser. null: signed out. */
export async function probeGrok(exe: string, configDir: string | null, cwd: string, signal: AbortSignal, connect: AcpConnect = connectGrok(configDir)): Promise<GrokAccount | null> {
  const conn = connect(exe, cwd, new (acpSdk().ClientApp)())
  const abort = (): void => conn.close(new Error('Grok did not answer in time. Try again.'))
  signal.addEventListener('abort', abort, { once: true })
  try {
    signal.throwIfAborted()
    const { agent } = conn
    const { hello, signedIn } = await initializeGrok(agent)
    if (!signedIn) return null
    let refused = false
    // Its own additions to the protocol: an older version may not have one of them, and the account works without.
    const ask = async (method: string): Promise<Fields> => {
      try {
        const got = fields(await agent.request<unknown, unknown>(method, {}))
        return 'result' in got ? fields(got.result) : got
      } catch (e) {
        if (signal.aborted || !(e instanceof acpSdk().RequestError)) throw e
        if (authError(e)) refused = true
        return {}
      }
    }
    const who = await ask('_x.ai/auth/info')
    const billing = refused ? {} : await ask('_x.ai/billing')
    const list = refused ? {} : await ask('_x.ai/models/list')
    if (refused) return null
    const models = grokModels(list.availableModels ? list : fields(hello._meta).modelState)
    if (!models.length) throw new Error('Grok did not offer a model. Check that the plan of the signed-in account includes Grok Build.')
    const byKey = who.methodId === 'xai.api_key'
    const tier = text(billing.subscription_tier) || text(billing.subscriptionTier)
    return { models, email: text(who.email), plan: tier || (byKey ? 'API key' : undefined), pays: byKey ? 'api' : tier ? 'plan' : undefined, usage: grokUsage(billing) }
  } finally {
    signal.removeEventListener('abort', abort)
    conn.close()
  }
}
