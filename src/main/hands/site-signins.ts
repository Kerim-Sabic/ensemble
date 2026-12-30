// Many sites keep a sign-in in a cookie without an end date, "until the browser is closed". The agents' browser shares one
// profile so that signing in once is enough, and Chromium drops those cookies when the app closes. This keeps a sealed copy
// of them and puts them back before the first page of the next run loads. Nothing about a cookie is ever logged.
import { BrowserWindow, safeStorage, type Session } from 'electron'
import fs from 'node:fs'

/** What tells our file apart, and which form of it this is. */
const HEAD = Buffer.from('ensemble-signins-1\n')
/** Far above what a person signs in to: Chromium itself holds about 3,300 cookies. */
const MOST = 3000
const MOST_BYTES = 2_000_000
/** Changes are written this long after the first of them. A cookie that was taken away is written at once. */
const WAIT = 1000

/** A cookie as the engine tells it (Network.Cookie), with all it takes to set the very same one again. */
interface Cookie {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite?: string
  priority?: string
  sourceScheme?: string
  sourcePort?: number
  partitionKey?: { topLevelSite: string; hasCrossSiteAncestor: boolean }
}

export interface SignIns {
  /** Writes now, and resolves when the file says what the profile holds. */
  save(): Promise<void>
}

const which = (c: Cookie): string => JSON.stringify([c.name, c.domain, c.path, c.partitionKey?.topLevelSite, c.partitionKey?.hasCrossSiteAncestor])

/** A path the engine would write differently when set again (a space, a letter beyond ASCII) would make another cookie. */
function samePath(path: string): boolean {
  try {
    return new URL(`http://cookie.invalid${path}`).pathname === path
  } catch {
    return false
  }
}

/** Only those without an end date: the others the engine keeps by itself. */
const keepable = (c: Cookie & { session?: boolean; partitionKeyOpaque?: boolean }): boolean => !!c.session && !c.partitionKeyOpaque && samePath(c.path)

const own = ({ name, value, domain, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey }: Cookie): Cookie => ({ name, value, domain, path, secure, httpOnly, sameSite, priority, sourceScheme, sourcePort, partitionKey })

/** Within the bounds. A site is kept whole or not at all, the small ones first: half a sign-in is none. */
function bounded(cookies: Cookie[]): Cookie[] {
  if (cookies.length <= MOST && JSON.stringify(cookies).length <= MOST_BYTES) return cookies
  const sites = new Map<string, Cookie[]>()
  for (const c of cookies) {
    const site = c.domain.replace(/^\./, '')
    sites.set(site, [...(sites.get(site) || []), c])
  }
  const kept: Cookie[] = []
  let bytes = 0
  for (const list of [...sites.values()].sort((a, b) => JSON.stringify(a).length - JSON.stringify(b).length)) {
    const size = JSON.stringify(list).length
    if (kept.length + list.length > MOST || bytes + size > MOST_BYTES) continue
    kept.push(...list)
    bytes += size
  }
  return kept
}

/** True when this computer can seal it for this person alone. A Linux without a keyring would only pretend to. */
function canSeal(): boolean {
  try {
    return safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text')
  } catch {
    return false
  }
}

/** What was kept. Anything that is not wholly ours and wholly readable counts as nothing. */
async function read(file: string): Promise<Cookie[]> {
  for (let tries = 1; ; tries++) {
    try {
      if ((await fs.promises.stat(file)).size > MOST_BYTES * 2) return []
      const data = await fs.promises.readFile(file)
      if (!data.subarray(0, HEAD.length).equals(HEAD)) return []
      const list = JSON.parse(safeStorage.decryptString(data.subarray(HEAD.length))) as Cookie[]
      return Array.isArray(list) && list.every((c) => c && [c.name, c.value, c.domain, c.path].every((s) => typeof s === 'string')) ? list.slice(0, MOST) : []
    } catch (e) {
      // A scanner can hold a file for a moment. A missing or damaged one stays as it is.
      if (!['EBUSY', 'EPERM', 'EACCES'].includes((e as NodeJS.ErrnoException).code || '') || tries === 5) return []
      await new Promise((r) => setTimeout(r, 100))
    }
  }
}

/** Puts the new copy in the old one's place in one step: cut off anywhere, one of the two is there whole. */
async function replace(file: string, data: Buffer): Promise<void> {
  const next = `${file}.tmp`
  const handle = await fs.promises.open(next, 'w', 0o600)
  try {
    await handle.writeFile(data)
    await handle.sync()
  } finally {
    await handle.close()
  }
  for (let tries = 1; ; tries++) {
    try {
      return await fs.promises.rename(next, file)
    } catch (e) {
      if (tries === 5) throw e
      await new Promise((r) => setTimeout(r, 50))
    }
  }
}

/**
 * Puts back what `file` holds and keeps it up to date from then on. Null when nothing is kept here: then there is no file
 * either, so that an old copy cannot sign anybody in later.
 */
export async function keepSignIns(ses: Session, file: string): Promise<SignIns | null> {
  const none = async (): Promise<null> => {
    await fs.promises.rm(file, { force: true }).catch(() => undefined)
    return null
  }
  if (!canSeal()) return none()
  // The engine tells and takes every field of a cookie only through a page's own line to it. This window never loads anything.
  const window = new BrowserWindow({ show: false, skipTaskbar: true, webPreferences: { session: ses, sandbox: true } })
  const engine = (method: string, params?: object): Promise<any> => window.webContents.debugger.sendCommand(method, params)
  const all = async (): Promise<Cookie[]> => (await engine('Network.getAllCookies')).cookies
  try {
    window.webContents.debugger.attach('1.3')
    const there = new Set((await all()).map(which))
    // A cookie the profile already holds is newer than the kept one.
    await Promise.all((await read(file)).filter((c) => !there.has(which(c))).map((c) => {
      const url = `${c.secure || c.sourceScheme === 'Secure' ? 'https' : 'http'}://${c.domain.replace(/^\./, '')}/`
      // Without a domain it is set for this host alone, as it was.
      const { domain, ...rest } = own(c)
      return engine('Network.setCookie', { url, ...rest, ...(domain.startsWith('.') ? { domain } : {}) }).catch(() => undefined)
    }))
  } catch {
    window.destroy()
    return none()
  }

  let written = ''
  let taken = false
  let timer: NodeJS.Timeout | null = null
  let due = 0
  let last: Promise<void> = Promise.resolve()

  const write = async (): Promise<void> => {
    if (window.isDestroyed()) return
    const urgent = taken
    taken = false
    try {
      const cookies = bounded((await all()).filter(keepable).map(own))
      const text = JSON.stringify(cookies)
      if (text === written) return
      if (cookies.length) await replace(file, Buffer.concat([HEAD, safeStorage.encryptString(text)]))
      else await fs.promises.rm(file, { force: true })
      written = text
    } catch {
      if (window.isDestroyed() || !urgent) return
      // The old copy still holds what was just signed out or forgotten: none is better than that one.
      written = ''
      await fs.promises.rm(file, { force: true }).catch(() => { taken = true })
    }
  }
  const save = (): Promise<void> => {
    if (timer) clearTimeout(timer)
    timer = null
    return (last = last.then(write))
  }
  const soon = (wait: number): void => {
    if (timer && due <= Date.now() + wait) return
    if (timer) clearTimeout(timer)
    due = Date.now() + wait
    timer = setTimeout(() => void save(), wait)
  }
  ses.cookies.on('changed', (_e, _cookie, _cause, removed) => {
    taken ||= removed
    soon(removed ? 0 : WAIT)
  })
  soon(WAIT)
  return { save }
}
