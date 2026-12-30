import fs from 'node:fs'
import path from 'node:path'
import { codexHome } from './codex'
import { CodexWire, WireError } from './codex-wire'

// Keeps a ChatGPT account signed in. Codex renews its sign-in itself, once, when the access it has runs out after about ten
// days, and the key for that works a single time. The new one is lost, and the person signed out, when several programs renew
// at the same moment, when one is ended before it has saved, or when something holds the file open just then (openai/codex
// 65248). So the app has it renewed days before, by one program, at a quiet moment, and lets that program finish.
// Its text is never read here: when the file was last written says how old it is.
//
// Signing in goes through Codex's app server too. `codex login` ends the sign-in there is before it opens the browser, so
// that whoever does not finish is signed out. The app server keeps it until the new one is there.

const DAY = 86_400_000
export const RENEW = {
  /** From this age on, while nobody works on the account. */
  quiet: 5 * DAY,
  /** From this age on in any case. */
  anyway: 7 * DAY,
  /** From this age on it may have run out: a program that starts waits until it is renewed. */
  stale: 9 * DAY,
  /** After a try that settled nothing. */
  again: 3_600_000,
}
/** Codex itself gives OpenAI 45 seconds. Nobody ends it before that. */
const ANSWER_MS = 60_000

/** When the sign-in was made or last renewed. Null without one in a file. */
export function codexSignedAt(configDir: string | null): number | null {
  try {
    return fs.statSync(path.join(codexHome(configDir), 'auth.json')).mtimeMs
  } catch {
    return null
  }
}

async function open(exe: string, configDir: string | null, note: (method: string, params: Record<string, unknown>) => void = () => {}, gone: (why: string) => void = () => {}): Promise<CodexWire> {
  const wire = new CodexWire(exe, configDir, { note, gone, ask: async () => { throw new Error('Nobody is here to answer.') } })
  try {
    await wire.call('initialize', { clientInfo: { name: 'ensemble', title: 'Ensemble', version: '9.7.0' }, capabilities: null }, 20_000)
    wire.notify('initialized')
    return wire
  } catch (e) {
    void wire.close()
    throw e
  }
}

const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Whether Codex could save it now. It opens the file for writing first, and gives up when another program holds it. */
async function canSave(file: string): Promise<boolean> {
  for (let tries = 0; tries < 5; tries++) {
    try {
      fs.closeSync(fs.openSync(file, 'r+'))
      return true
    } catch {
      await pause(200)
    }
  }
  return false
}

/** `over`: OpenAI does not take it any more, so only signing in again helps. `unsure`: nothing was settled, and nothing has changed. */
export type Renewed = 'renewed' | 'over' | 'unsure'
const running = new Map<string, Promise<Renewed>>()
/** When a home was last tried, and the age of a sign-in that has nothing to renew (an API key). */
const tried = new Map<string, number>()
const never = new Map<string, number>()

async function renew(exe: string, configDir: string | null, home: string): Promise<Renewed> {
  const before = codexSignedAt(configDir)
  if (before === null || !(await canSave(path.join(home, 'auth.json')))) return 'unsure'
  const wire = await open(exe, configDir)
  // Another program that renewed it meanwhile did the same work.
  const moved = (): boolean => { const at = codexSignedAt(configDir); return at !== null && at !== before }
  try {
    const said = await wire.call<{ account?: { type?: string } | null }>('account/read', { refreshToken: true }, ANSWER_MS).catch((e) => { if (e instanceof WireError) return undefined; throw e })
    if (moved()) return 'renewed'
    if (said?.account && said.account.type !== 'chatgpt') never.set(home, before)
    if (said?.account !== null) return 'unsure'
    // Refused, perhaps only because another program was quicker and is still saving.
    await pause(1500)
    return moved() ? 'renewed' : 'over'
  } finally {
    await wire.close()
  }
}

/** Has the sign-in renewed. Asked for twice at once, it is done once. */
export function renewCodex(exe: string, configDir: string | null): Promise<Renewed> {
  const home = path.resolve(codexHome(configDir))
  const now = running.get(home)
  if (now) return now
  tried.set(home, Date.now())
  const p = renew(exe, configDir, home).catch((): Renewed => 'unsure').finally(() => running.delete(home))
  running.set(home, p)
  return p
}

/**
 * Before an agent's program starts: when the sign-in may have run out (the computer was off for long), it is renewed first.
 * Several that start together would otherwise each try with the same key. Undefined, and nothing to wait for, in every other case.
 */
export function codexFresh(exe: string | null | undefined, configDir: string | null): Promise<unknown> | undefined {
  const at = codexSignedAt(configDir)
  if (!exe || at === null || Date.now() - at < RENEW.stale) return undefined
  const home = path.resolve(codexHome(configDir))
  if (running.has(home)) return running.get(home)
  if (never.get(home) === at || Date.now() - (tried.get(home) || 0) < RENEW.again) return undefined
  return renewCodex(exe, configDir)
}

/**
 * Signs in in the browser. `show` gets the page to open. Resolves with null once the new sign-in is saved, or with why it is
 * not. Until then, and when it is called off, the one there is stays as it was.
 */
export async function codexSignIn(exe: string, configDir: string | null, stop: AbortSignal, show: (url: string) => void): Promise<string | null> {
  let over: (why: string | null) => void = () => {}
  const done = new Promise<string | null>((r) => { over = r })
  const wire = await open(exe, configDir, (method, p) => {
    if (method === 'account/login/completed') over(p.success === true ? null : /timed out/i.test(String(p.error)) ? 'Nobody finished it in the browser within ten minutes.' : 'The sign-in in the browser did not finish.')
  }, () => over('The ChatGPT program stopped before the sign-in was done.'))
  try {
    if (stop.aborted) return 'Cancelled.'
    const { loginId, authUrl } = await wire.call<{ loginId?: string; authUrl?: string }>('account/login/start', { type: 'chatgpt' }, 30_000)
    const off = (): void => { void wire.call('account/login/cancel', { loginId }, 3000).catch(() => undefined).then(() => over('Cancelled.')) }
    if (stop.aborted) off()
    else {
      stop.addEventListener('abort', off, { once: true })
      if (authUrl) show(authUrl)
    }
    return await done
  } finally {
    await wire.close()
  }
}
