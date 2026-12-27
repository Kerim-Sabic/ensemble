import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ask, contents, deleteTree, heldOpen, look, sideStep, STATUS, there, win } from '../copy-base'
import type { Aging } from '../sure-time'
import { NOTE, plainFolder, readNote, README, type About } from './desk'
import { precious } from './guard'

// The temp folder of a chat's commands. Every program an agent starts puts its temporary files where the environment
// says, so nobody has to think of it: they get an owner and an end. It lies in the computer's own temp folder, so paths
// stay short, and what programs expect of a temp folder holds.
//
//   <temp>/ensemble/<number>/about.json    whose it is
//   <temp>/ensemble/<number>/t/            TEMP and TMP, on a Mac TMPDIR
//   <temp>/ensemble/<number>/gone-<part>   on its way out
//
// The folder itself stays as long as its chat. What is in it goes piece by piece, each with days of its own: a cache
// that is still used stays, the leftovers beside it go.

/** One thing in the folder, by its path in it. */
export interface Part extends Aging { rel: string; mark?: string; bytes?: number; why?: string; step?: 'aside' | 'deleting' }

export const TEMP_NAME = 't'
export const tempArea = (temp = os.tmpdir()): string => path.join(path.resolve(temp), 'ensemble')
export const tempId = (owner: string, chatId: string): string => createHash('sha256').update(`${owner}\0${chatId}`).digest('hex').slice(0, 10)

/** The environment of a program with this temp folder. Windows does not tell TEMP from Temp, an object does. */
export function withTemp(env: Record<string, string>, dir?: string): Record<string, string> {
  if (!dir) return env
  const mine = win ? /^(?:temp|tmp)$/i : /^TMPDIR$/
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !mine.test(k)))
  return { ...out, ...(win ? { TEMP: dir, TMP: dir } : { TMPDIR: dir }) }
}

/** Makes it at once, so it is there when the program starts. Null: it cannot be made safely, and the environment stays as it is. */
export function makeTemp(area: string, about: About): string | null {
  const own = (at: string): boolean => {
    const st = fs.lstatSync(at)
    return st.isDirectory() && !st.isSymbolicLink() && (win || st.uid === process.getuid?.())
  }
  try {
    const wrapper = path.join(area, about.id)
    const dir = path.join(wrapper, TEMP_NAME)
    fs.mkdirSync(area, { recursive: true, mode: 0o700 })
    if (!own(area)) return null
    fs.mkdirSync(wrapper, { recursive: true, mode: 0o700 })
    if (!own(wrapper)) return null
    try {
      fs.writeFileSync(path.join(wrapper, NOTE), JSON.stringify(about), { flag: 'wx' })
      fs.writeFileSync(path.join(area, 'README.txt'), README, { flag: 'wx' })
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    return own(dir) ? dir : null
  } catch {
    return null
  }
}

/** Two levels down in the folder Claude Code makes for itself: one for each conversation. Everything else as it lies there. */
export async function partsOf(dir: string): Promise<string[]> {
  const out: string[] = []
  for (const name of (await contents(dir)) || []) {
    if (!/^claude(?:-\d+)?$/.test(name) || !(await plainFolder(path.join(dir, name)))) {
      out.push(name)
      continue
    }
    for (const project of (await contents(path.join(dir, name))) || []) {
      const at = path.join(dir, name, project)
      if (!(await plainFolder(at))) out.push(`${name}/${project}`)
      else for (const one of (await contents(at)) || []) out.push(`${name}/${project}/${one}`)
    }
  }
  return out
}

/** Made for one run by the tools that drive a browser in tests, as they name them. Nobody has signed in there for good. */
const TEST_BROWSER = /^(?:playwright_\w+dev_profile-|puppeteer_dev_\w+_profile-|lighthouse\.\d+)/

const REMOTE = /^(?:https?|ssh|git):\/\/|^[\w.-]+@[\w.-]+:/
/** A downloaded copy of a project in which nothing was done: all of it is where it came from. Null, or what is in it. */
async function untouched(repo: string): Promise<string | null> {
  const git = path.join(repo, '.git')
  if (!(await plainFolder(git))) return 'a work copy of a project'
  for (const x of ['modules', 'worktrees']) if ((await contents(path.join(git, x)))?.length) return 'a project with others in it'
  if (await there(path.join(git, 'objects', 'info', 'alternates'))) return 'a project that shares its history'
  const urls = (await ask(repo, ['remote', '-v'])).split('\n').filter(Boolean).map((l) => l.split(/\s+/)[1] || '')
  if (!urls.length || !urls.every((u) => REMOTE.test(u))) return 'a project that is nowhere else'
  if (await ask(repo, STATUS)) return 'a project with changes of its own'
  if ((await ask(repo, ['for-each-ref', '--format=%(refname)', 'refs/stash', 'refs/notes'])).trim()) return 'a project with something set aside'
  if ((await ask(repo, ['rev-list', '-n', '1', '--reflog', '--branches', '--tags', 'HEAD', '--not', '--remotes'])).trim()) return 'a project with commits that are nowhere else'
  return null
}

export interface PartSeen { mark: string; bytes: number; why: string | null }

/** How one of them looks, and what in it means that it stays. Opens nothing but the history of projects in it. */
export async function seePart(at: string, stop?: () => boolean): Promise<PartSeen> {
  const st = await fs.promises.lstat(at)
  const name = path.basename(at)
  if (st.isSymbolicLink()) return { mark: `l:${st.mtimeMs}`, bytes: 0, why: null }
  if (!st.isDirectory()) return { mark: `f:${st.size}:${st.mtimeMs}`, bytes: st.nlink > 1 ? 0 : st.blocks ? st.blocks * 512 : st.size, why: precious(name, st) }
  const test = TEST_BROWSER.test(name)
  const repos = new Set<string>()
  const heads = new Set<string>()
  const objects = new Set<string>()
  const hits: { rel: string; why: string }[] = []
  const t = await look(at, stop, undefined, (rel, s) => {
    const parts = rel.split('/')
    const git = parts.findIndex((p) => p.toLowerCase() === '.git')
    if (git >= 0) return void repos.add(parts.slice(0, git).join('/'))
    const last = parts[parts.length - 1]
    if (last === 'HEAD' && !s.isDirectory()) heads.add(path.posix.dirname(rel))
    if (last === 'objects' && s.isDirectory()) objects.add(path.posix.dirname(rel))
    const why = test ? null : precious(rel, s)
    if (why) hits.push({ rel, why })
  })
  const seen = (why: string | null): PartSeen => ({ mark: t.mark, bytes: t.bytes, why })
  if (t.odd) return seen(`it holds something of an unusual kind (${t.odd})`)
  if ([...heads].some((h) => objects.has(h))) return seen('it holds the history of a project')
  // The outermost first: what a project's own history holds is not missed when it goes.
  const roots = [...repos].sort((a, b) => a.length - b.length)
  if (roots.length > 20) return seen('it holds many projects')
  const open = new Set(hits)
  for (const r of roots) {
    const dir = path.join(at, r)
    try {
      const why = await untouched(dir)
      if (why) return seen(`it holds ${why}`)
      const inside = hits.filter((h) => !r || h.rel.startsWith(`${r}/`))
      if (!inside.length) continue
      const has = new Set((await ask(dir, ['ls-files', '-z'])).split('\0'))
      for (const h of inside) if (has.has(r ? h.rel.slice(r.length + 1) : h.rel)) open.delete(h)
    } catch {
      return seen('it holds a project that could not be looked at')
    }
  }
  for (const h of open) return seen(h.why)
  return seen(null)
}

export interface PartHooks {
  still(): string | null
  journal(step: 'aside' | 'deleting' | null): boolean
  stop?(): boolean
  between?(step: string, at: string): void | Promise<void>
}

const goneOf = (dir: string, rel: string): string => path.join(path.dirname(dir), `gone-${createHash('sha256').update(rel).digest('hex').slice(0, 12)}`)
const okRel = (rel: string): boolean => !!rel && !path.isAbsolute(rel) && rel.split('/').every((x) => !!x && x !== '.' && x !== '..' && !/[\\:]/.test(x))

/** The folder is the one that was made for this chat, and nothing on the way to the part is a link. */
async function reach(dir: string, rel: string, owner: string): Promise<string | null> {
  const wrapper = path.dirname(dir)
  if (!okRel(rel)) return 'it is not in the folder'
  for (const at of [path.dirname(wrapper), wrapper, dir]) if (!(await plainFolder(at))) return 'its place is not the folder that was made'
  const note = await readNote(wrapper)
  if (note?.kind !== 'temp' || note.owner !== owner || note.id !== path.basename(wrapper)) return 'the note beside it does not say that it is Ensemble’s'
  let at = dir
  for (const step of rel.split('/').slice(0, -1)) if (!(await plainFolder((at = path.join(at, step))))) return 'a folder on the way to it became a link'
  return null
}

async function remove(at: string, stop?: () => boolean): Promise<void> {
  const st = await fs.promises.lstat(at).catch(() => null)
  if (!st) return
  if (st.isDirectory() && !st.isSymbolicLink()) return deleteTree(at, stop)
  if (!st.isSymbolicLink()) await fs.promises.chmod(at, 0o666).catch(() => undefined)
  await fs.promises.unlink(at).catch((e) => (st.isSymbolicLink() ? fs.promises.rmdir(at) : Promise.reject(e)))
}

/** Out of reach first, looked at once more, then gone. Null, or why it is still there. */
export async function clearPart(dir: string, part: Part, owner: string, h: PartHooks): Promise<{ why: string; changed?: boolean } | null> {
  const at = path.join(dir, part.rel)
  const gone = goneOf(dir, part.rel)
  const no = (await reach(dir, part.rel, owner)) ?? ((await there(gone)) ? 'one like it is still being deleted' : null)
  if (no) return { why: no }
  if ((await fs.promises.lstat(at)).isDirectory() && (await heldOpen(at))) return { why: 'a program has something in it open' }
  if (!h.journal('aside')) return { why: 'nothing can be written to disk' }
  const said = await sideStep(at, gone, h.still).catch((e: Error) => ({ said: e.message }))
  if (said) {
    h.journal(null)
    return { why: 'said' in said ? said.said : 'a program has something in it open' }
  }
  const back = async (why: string, changed = false): Promise<{ why: string; changed?: boolean }> => {
    const r = await putBack(dir, part.rel)
    if (r) return { why: `${why}, and it could not be put back from ${gone}: ${r}` }
    h.journal(null)
    return { why, changed }
  }
  try {
    await h.between?.('aside', gone)
    // Looked at under its own name: a project's marks are paths inside it, which stay the same.
    const again = await seePart(gone, h.stop)
    if (again.mark !== part.mark) return await back('it changed just now', true)
    if (again.why && !TEST_BROWSER.test(path.basename(at))) return await back(again.why)
    const late = h.still()
    if (late) return await back(late)
    if (!h.journal('deleting')) return await back('nothing can be written to disk')
  } catch (e) {
    return await back(`it could not be looked at: ${(e as Error).message}`)
  }
  await h.between?.('deleting', gone)
  try {
    await remove(gone, h.stop)
  } catch (e) {
    return { why: `not all of it could be deleted: ${(e as Error).message}` }
  }
  h.journal(null)
  return null
}

async function putBack(dir: string, rel: string): Promise<string | null> {
  const at = path.join(dir, rel)
  try {
    if (await there(at)) return 'something else is in its place'
    await fs.promises.rename(goneOf(dir, rel), at)
    return null
  } catch (e) {
    return (e as Error).message
  }
}

/** After the app was ended in the middle. True: gone. */
export async function rightPart(dir: string, part: Part, owner: string, stop?: () => boolean): Promise<{ gone: boolean } | { why: string }> {
  const gone = goneOf(dir, part.rel)
  const no = await reach(dir, part.rel, owner)
  if (no) return { why: no }
  if (!(await there(gone))) return { gone: !(await there(path.join(dir, part.rel))) }
  if (part.step === 'aside') {
    const r = await putBack(dir, part.rel)
    return r ? { why: r } : { gone: false }
  }
  return remove(gone, stop).then(() => ({ gone: true }), (e: Error) => ({ why: e.message }))
}

/** The chat is gone and so is all it left: only empty folders and the note are taken away here. */
export async function closeTemp(dir: string, owner: string): Promise<boolean> {
  if (await reach(dir, 'x', owner)) return false
  const wrapper = path.dirname(dir)
  try {
    for (const name of (await contents(dir)) || []) {
      if (!/^claude(?:-\d+)?$/.test(name)) continue
      for (const project of (await contents(path.join(dir, name))) || []) await fs.promises.rmdir(path.join(dir, name, project))
      await fs.promises.rmdir(path.join(dir, name))
    }
    if ((await contents(wrapper))?.some((x) => x !== NOTE && x !== TEMP_NAME)) return false
    await fs.promises.rmdir(dir)
    await fs.promises.unlink(path.join(wrapper, NOTE))
    await fs.promises.rmdir(wrapper)
    return true
  } catch {
    return false
  }
}
