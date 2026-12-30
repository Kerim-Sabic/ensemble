import fs from 'node:fs'
import path from 'node:path'
import { codexHome } from './codex'
import { CodexWire } from './codex-wire'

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
  /** At this age it has run out. */
  over: 10 * DAY,
  /** After a try that settled nothing. */
  again: 3_600_000,
}
/** How long is waited (ms). Checks shorten it. */
export const PATIENCE = {
  /** Codex itself gives OpenAI 45 seconds. Nobody ends it before that. */
  answer: 60_000,
  /** So long can another program take to save the sign-in that was turned down here, because that program was quicker. */
  other: 45_000,
}

/** When the sign-in was made or last renewed. Null without one in a file. */
export function codexSignedAt(configDir: string | null): number | null {
  try {
    return fs.statSync(path.join(codexHome(configDir), 'auth.json')).mtimeMs
  } catch {
    return null
  }
}

/**
 * How long a program that is let go may take to leave. With a sign-in that may have run out it may be renewing it just then,
 * and ended before it has saved that, it would lose it. Undefined: the usual moment is enough.
 */
export function codexLeave(configDir: string | null): number | undefined {
  const at = codexSignedAt(configDir)
  return at !== null && Date.now() - at >= RENEW.stale ? PATIENCE.answer : undefined
}

const open = (exe: string, configDir: string | null, note: (method: string, params: Record<string, unknown>) => void = () => {}, gone: (why: string) => void = () => {}): CodexWire =>
  new CodexWire(exe, configDir, { note, gone, ask: async () => { throw new Error('Nobody is here to answer.') } })

/**
 * A sign-in that has run out is renewed during this already, so it gets the time for that. Codex gives up on it after 20
 * seconds then, and its key is lost when OpenAI answers later: one more reason to renew days before.
 */
async function hello(wire: CodexWire): Promise<void> {
  await wire.call('initialize', { clientInfo: { name: 'ensemble', title: 'Ensemble', version: '9.7.0' }, capabilities: null }, PATIENCE.answer)
  wire.notify('initialized')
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
/** The age of a sign-in no program has to wait for: nothing to renew there (an API key, or one kept elsewhere), or turned down for good. */
const never = new Map<string, number>()

async function renew(exe: string, configDir: string | null, home: string): Promise<Renewed> {
  const before = codexSignedAt(configDir)
  if (before === null || !(await canSave(path.join(home, 'auth.json')))) return 'unsure'
  // Another program that renewed it meanwhile did the same work.
  const moved = (): boolean => { const at = codexSignedAt(configDir); return at !== null && at !== before }
  const wire = open(exe, configDir)
  let said: { account?: unknown } | undefined
  try {
    await hello(wire)
    if (!moved()) said = await wire.call<{ account?: unknown }>('account/read', { refreshToken: true }, PATIENCE.answer)
  } catch {
    /* No answer, or a failure that says nothing about the sign-in: the file tells. */
  }
  await wire.close(PATIENCE.answer)
  if (moved()) return 'renewed'
  if (said?.account) never.set(home, before)
  if (said?.account !== null) return 'unsure'
  // Turned down, perhaps only because another program was quicker and still waits for the new one.
  for (const end = Date.now() + PATIENCE.other; Date.now() < end && codexSignedAt(configDir) !== null; await pause(250)) if (moved()) return 'renewed'
  if (moved()) return 'renewed'
  never.set(home, before)
  return 'over'
}

/** Has the sign-in renewed. Asked for twice at once, it is done once. */
export function renewCodex(exe: string, configDir: string | null): Promise<Renewed> {
  const home = path.resolve(codexHome(configDir))
  const now = running.get(home)
  if (now) return now
  const p = renew(exe, configDir, home).catch((): Renewed => 'unsure').finally(() => running.delete(home))
  running.set(home, p)
  return p
}

/**
 * Before an agent's program starts: when the sign-in may have run out (the computer was off for long), it is renewed first.
 * Several that start together would otherwise each try with the same key. Undefined, and nothing to wait for, in every other case.
 * After a try that failed, the next one waits as well. Nobody waits longer than OpenAI gets for its answer.
 */
export function codexFresh(exe: string | null | undefined, configDir: string | null): Promise<unknown> | undefined {
  const at = codexSignedAt(configDir)
  if (!exe || at === null || Date.now() - at < RENEW.stale) return undefined
  const home = path.resolve(codexHome(configDir))
  if (never.get(home) === at) return undefined
  return new Promise((r) => {
    const enough = setTimeout(r, PATIENCE.answer)
    void renewCodex(exe, configDir).then((said) => { clearTimeout(enough); r(said) })
  })
}

/**
 * Signs in in the browser. `show` gets the page to open. Resolves with null once the new sign-in is saved, or with why it is
 * not. Until then, and when it is called off, the one there is stays as it was.
 */
export async function codexSignIn(exe: string, configDir: string | null, stop: AbortSignal, show: (url: string) => void): Promise<string | null> {
  let over: (why: string | null) => void = () => {}
  const done = new Promise<string | null>((r) => { over = r })
  // Codex calls it done once the browser has loaded its last page and OpenAI has said more about the account. In a tab that was
  // closed early, or when OpenAI does not answer just then, it never does, though the new one is saved by then and works.
  // A renewal of our own meanwhile is not that.
  const home = path.resolve(codexHome(configDir))
  let [was, ours, seen] = [codexSignedAt(configDir), running.has(home), 0]
  const saved = (): boolean => { const at = codexSignedAt(configDir); return !ours && !running.has(home) && at !== null && at !== was }
  const wire = open(exe, configDir, (method, p) => {
    if (method === 'account/login/completed') over(p.success === true || saved() ? null : stop.aborted ? 'Cancelled.' : /timed out/i.test(String(p.error)) ? 'Nobody finished it in the browser within ten minutes.' : 'The sign-in in the browser did not finish.')
  }, () => over('The ChatGPT program stopped before the sign-in was done.'))
  const look = setInterval(() => {
    if (ours || running.has(home)) [was, ours] = [codexSignedAt(configDir), running.has(home)]
    else if (saved() && ++seen > 5) over(null)
  }, 1000)
  try {
    await hello(wire)
    // The one there was may have been renewed by that.
    ;[was, seen] = [codexSignedAt(configDir), 0]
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
    clearInterval(look)
    // Gone before the next one signs in: a browser would otherwise go on talking to this one, on the same port.
    await wire.close()
  }
}
