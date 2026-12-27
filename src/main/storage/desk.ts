import fs from 'node:fs'
import path from 'node:path'
import { contents, deleteTree, finish, folderKey, heldOpen, sideStep, there, win } from '../copy-base'
import { see, type Seen } from './guard'

// The desk: the one place for temporary work. Every folder lies in a wrapper of its own, `<area>/<number>/<name>`, with a
// note beside it that says whose it is. Only a wrapper that has the right form, lies directly in an area and carries the
// note of this very Ensemble is ever touched; what a list or a journal says is not enough.

export interface About { v: 1; owner: string; id: string; name: string; kind: 'temporary' | 'big' | 'temp'; chatId?: string; taskId?: string; days: number; at: number }

const ID = /^[0-9a-f]{10}$/
export const NOTE = 'about.json'
export const README = `Ensemble keeps temporary work of its agents here, each in a folder of its own.
A folder is deleted by itself a few days after the work it was made for has ended. Nothing here is a result.
`

export const wrapperOf = (dir: string): string => path.dirname(dir)
const goneOf = (dir: string): string => `${wrapperOf(dir)}.gone`

export async function plainFolder(at: string): Promise<boolean> {
  const st = await fs.promises.lstat(at).catch(() => null)
  return !!st?.isDirectory() && !st.isSymbolicLink()
}

/** Makes the area when it is not there. Throws when it cannot be written to. */
export async function openArea(area: string): Promise<void> {
  await fs.promises.mkdir(area, { recursive: true })
  if (!(await plainFolder(area))) throw new Error(`${area} is a link.`)
  await fs.promises.writeFile(path.join(area, 'README.txt'), README, { flag: 'wx' }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'EEXIST') throw e
  })
}

export async function makeFolder(area: string, about: About): Promise<string> {
  const wrapper = path.join(area, about.id)
  await fs.promises.mkdir(wrapper)
  await fs.promises.writeFile(path.join(wrapper, NOTE), JSON.stringify(about))
  await fs.promises.mkdir(path.join(wrapper, about.name))
  return path.join(wrapper, about.name)
}

export async function readNote(wrapper: string): Promise<About | null> {
  try {
    const a = JSON.parse(await fs.promises.readFile(path.join(wrapper, NOTE), 'utf8')) as About
    return a?.v === 1 && ID.test(a.id) && typeof a.owner === 'string' && typeof a.name === 'string' && !/[\\/]/.test(a.name) ? a : null
  } catch {
    return null
  }
}

/** The form of the path alone: directly in one of the areas, under a number, one folder deep. */
export const wellFormed = (dir: string, areas: readonly string[]): boolean =>
  path.resolve(dir) === dir && ID.test(path.basename(wrapperOf(dir))) && areas.some((a) => finish(path.resolve(a)) === finish(path.dirname(wrapperOf(dir))))

/** Null when a folder is really one of the desk's own, or what does not fit. Nothing else than `name` and the note may lie in the wrapper. */
async function mine(wrapper: string, dir: string, owner: string): Promise<string | null> {
  if (!(await plainFolder(path.dirname(wrapper))) || !(await plainFolder(wrapper))) return 'its place is not the folder that was made'
  const note = await readNote(wrapper)
  if (!note || note.owner !== owner || note.id !== path.basename(wrapperOf(dir)) || note.name !== path.basename(dir)) return 'the note beside it does not say that it is Ensemble’s'
  const inside = await contents(wrapper)
  if (inside?.some((x) => x !== NOTE && x !== note.name)) return `there is something else beside it (${inside.find((x) => x !== NOTE && x !== note.name)})`
  return (await there(path.join(wrapper, note.name))) && !(await plainFolder(path.join(wrapper, note.name))) ? 'it became a link' : null
}

export interface ClearHooks {
  /** Null when it may still go. Asked in the very step that moves it, so it must not wait for anything. */
  still(): string | null
  /** Must be on disk when it returns; false stops everything. */
  journal(step: 'aside' | 'deleting' | null): boolean
  stop?(): boolean
  between?(step: string, at: string): void | Promise<void>
}

/**
 * Deletes one folder of the desk: out of reach first, then looked at once more, then gone. `mark`: how it looked when it
 * was found to be finished with. What it came to: null, or why it is still there.
 */
export async function clearFolder(dir: string, owner: string, mark: string, h: ClearHooks): Promise<{ why: string; changed?: boolean; begun?: boolean } | null> {
  const wrapper = wrapperOf(dir)
  const gone = goneOf(dir)
  const no = (await mine(wrapper, dir, owner)) ?? ((await there(gone)) ? 'one like it is still being deleted' : null)
  if (no) return { why: no }
  if (await heldOpen(wrapper)) return { why: 'a program has something in it open' }
  if (!h.journal('aside')) return { why: 'nothing can be written to disk' }
  const said = await sideStep(wrapper, gone, h.still).catch((e: Error) => ({ said: e.message }))
  if (said) {
    h.journal(null)
    return { why: 'said' in said ? said.said : 'a program has something in it open' }
  }
  const back = async (why: string, changed = false): Promise<{ why: string; changed?: boolean }> => {
    try {
      if (fs.existsSync(wrapper)) throw new Error('something else is in its place')
      await fs.promises.rename(gone, wrapper)
      h.journal(null)
      return { why, changed }
    } catch (e) {
      return { why: `${why}, and it could not be put back from ${gone}: ${(e as Error).message}` }
    }
  }
  try {
    await h.between?.('aside', gone)
    const again = await see(path.join(gone, path.basename(dir)), h.stop)
    if (again.why) return await back(again.why)
    if (again.mark !== mark) return await back('it changed just now', true)
    const late = h.still()
    if (late) return await back(late)
    if (!h.journal('deleting')) return await back('nothing can be written to disk')
  } catch (e) {
    return await back(`it could not be looked at: ${(e as Error).message}`)
  }
  await h.between?.('deleting', gone)
  const left = await finishClear(dir, h.stop)
  if (left) return { why: left, begun: true }
  h.journal(null)
  return null
}

/** Deletes what was moved aside. The note goes last: until then the rest can be told from anybody else's folder. */
async function finishClear(dir: string, stop?: () => boolean): Promise<string | null> {
  const gone = goneOf(dir)
  if (!(await there(gone))) return null
  if (!(await plainFolder(gone))) return 'its place is not the folder that was made'
  try {
    const at = path.join(gone, path.basename(dir))
    if (await there(at)) await deleteTree(at, stop)
    await fs.promises.unlink(path.join(gone, NOTE)).catch((e: NodeJS.ErrnoException) => {
      if (e.code !== 'ENOENT') throw e
    })
    await fs.promises.rmdir(gone)
    return null
  } catch (e) {
    return `not all of it could be deleted: ${(e as Error).message}`
  }
}

/** After the app was ended in the middle: only moved goes back, being deleted is finished. Null: put right. */
export async function putRight(dir: string, step: 'aside' | 'deleting', owner: string, stop?: () => boolean): Promise<{ gone: boolean } | { why: string }> {
  const wrapper = wrapperOf(dir)
  const gone = goneOf(dir)
  if (!(await there(path.dirname(wrapper)))) return { why: 'its drive is not there now' }
  if (!(await there(gone))) return { gone: !(await there(wrapper)) }
  if (step === 'aside') {
    if (await there(wrapper)) return { why: `something else is in its place, and it is at ${gone}` }
    try {
      await fs.promises.rename(gone, wrapper)
      return { gone: false }
    } catch (e) {
      return { why: (e as Error).message }
    }
  }
  const note = await readNote(gone)
  if (note ? note.owner !== owner || note.id !== path.basename(wrapper) : (await contents(gone))?.length) return { why: `${gone} is not what was being deleted` }
  const left = await finishClear(dir, stop)
  return left ? { why: left } : { gone: true }
}

/** Folders of this Ensemble in an area that its list does not have. */
export async function lostIn(area: string, owner: string, known: ReadonlySet<string>): Promise<{ about: About; dir: string }[]> {
  const out: { about: About; dir: string }[] = []
  if (!(await plainFolder(area))) return out
  for (const id of (await contents(area)) || []) {
    if (!ID.test(id) || known.has(id)) continue
    const about = await readNote(path.join(area, id))
    if (about?.owner === owner && about.id === id && (await there(path.join(area, id, about.name)))) out.push({ about, dir: path.join(area, id, about.name) })
  }
  return out
}

// ───────────── the app's own small leftovers in the system's temp folder ─────────────

const TEMP = /^ensemble-(index|start)-[A-Za-z0-9]{6}(\.gone)?$/
/** All that the app ever writes at the top of each. Anything else in one of them, and it is somebody else's. */
const WRITES: Record<string, RegExp> = { index: /^index(?:\.lock)?$/, start: /^(?:start\.json|data)$/ }

export async function leftIn(temp: string): Promise<{ dir: string; seen: Seen }[]> {
  const out: { dir: string; seen: Seen }[] = []
  for (const name of (await contents(temp)) || []) {
    const m = TEMP.exec(name)
    const dir = path.join(temp, name)
    if (!m || !(await plainFolder(dir)) || (await contents(dir))?.some((x) => !WRITES[m[1]].test(x)) !== false) continue
    const seen = await see(dir).catch(() => null)
    // The start check runs the app on invented data, databases of its own included.
    if (seen && (!seen.why || m[1] === 'start') && !seen.nested.length && !seen.links.length) out.push({ dir, seen })
  }
  return out
}

/** Deletes one of them, still as it was seen. A cut-off deletion leaves its `.gone`, which is found again next time. */
export async function clearLeft(dir: string, mark: string): Promise<string | null> {
  if (!TEMP.test(path.basename(dir)) || folderKey(path.dirname(dir)) !== finish(fs.realpathSync.native(path.dirname(dir)))) return 'it is not one of Ensemble’s'
  if (!win && (await heldOpen(dir))) return 'a program has something in it open'
  const to = dir.endsWith('.gone') ? dir : `${dir}.gone`
  if (to !== dir) {
    const no = await sideStep(dir, to, () => (fs.existsSync(to) ? 'one like it is still being deleted' : null))
    if (no) return 'said' in no ? no.said : 'a program has something in it open'
  }
  if ((await see(to)).mark !== mark) {
    if (to !== dir) await fs.promises.rename(to, dir)
    return 'it changed just now'
  }
  await deleteTree(to)
  return null
}
