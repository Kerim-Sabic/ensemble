import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { deleteTree, finish, folderKey, heldOpen, ordinary, sideStep, there, win, within } from '../copy-base'
import { see, type Seen } from './guard'

// Moving a folder to another drive: copy under a hidden name, compare every byte, give it its name, take the original out
// of reach, look at it once more, and only then delete it. Until that last step everything can be undone, and after a
// crash it is: the original is where it was and the copy is gone.

export interface Carry {
  /** `copying`: only the hidden copy may exist. `placing`: the copy may have its name, the original may be aside. `removing`: the copy is whole, the original goes. */
  step: 'copying' | 'placing' | 'removing'
  key: string
  from: string
  to: string
  /** How the copy looks under its own name. */
  mark?: string
}

export interface CarryHooks {
  /** Must be on disk when it returns; false stops everything. */
  journal(j: Carry | null): boolean
  /** Bytes that may be written where a folder is. */
  room(at: string): Promise<number>
  still?(): string | null
  stop?(): boolean
  between?(step: string, at: string): void | Promise<void>
}

export type Carried = { ok: true; bytes: number } | { ok: false; why: string }

const partOf = (c: Pick<Carry, 'to' | 'key'>): string => path.join(path.dirname(c.to), `.${path.basename(c.to)}.${c.key}.part`)
const awayOf = (c: Pick<Carry, 'from' | 'key'>): string => path.join(path.dirname(c.from), `.${path.basename(c.from)}.${c.key}.moved`)

async function hash(file: string): Promise<string> {
  const h = createHash('sha256')
  for await (const piece of fs.createReadStream(file, { highWaterMark: 1024 * 1024 })) h.update(piece as Buffer)
  return h.digest('hex')
}

interface Item { rel: string; kind: 'dir' | 'file' | 'link'; size: number; atime: Date; mtime: Date }

async function itemsOf(root: string): Promise<Item[]> {
  const out: Item[] = []
  const walk = async (rel: string): Promise<void> => {
    for (const name of await fs.promises.readdir(path.join(root, rel))) {
      const r = rel ? `${rel}/${name}` : name
      const st = await fs.promises.lstat(path.join(root, r))
      const kind = st.isSymbolicLink() ? 'link' : st.isDirectory() ? 'dir' : st.isFile() ? 'file' : null
      if (!kind) throw new Error(`${r} is neither a file nor a folder`)
      out.push({ rel: r, kind, size: st.size, atime: st.atime, mtime: st.mtime })
      if (kind === 'dir') await walk(r)
    }
  }
  await walk('')
  return out
}

/** On the drive, not only on its way there: the original is about to go. */
async function settle(file: string): Promise<void> {
  const open = (): Promise<fs.promises.FileHandle> => fs.promises.open(file, 'r+')
  const mode = (await fs.promises.stat(file)).mode
  const fh = await open().catch(async () => {
    await fs.promises.chmod(file, 0o666)
    return open()
  })
  try {
    await fh.sync()
  } finally {
    await fh.close()
    if (!(mode & 0o200)) await fs.promises.chmod(file, mode & 0o7777)
  }
}

async function copyAll(from: string, part: string, items: Item[], h: CarryHooks): Promise<void> {
  for (const x of items.filter((i) => i.kind === 'dir')) await fs.promises.mkdir(path.join(part, x.rel))
  let next = 0
  let first = true
  const files = items.filter((i) => i.kind !== 'dir')
  const work = async (): Promise<void> => {
    while (next < files.length) {
      if (h.stop?.()) throw new Error('the app is closing')
      const x = files[next++]
      const [a, b] = [path.join(from, x.rel), path.join(part, x.rel)]
      if (x.kind === 'link') {
        const to = await fs.promises.readlink(a)
        await fs.promises.symlink(to, b, win ? ((await fs.promises.stat(a).catch(() => null))?.isFile() ? 'file' : 'junction') : undefined)
        continue
      }
      await fs.promises.copyFile(a, b, fs.constants.COPYFILE_EXCL)
      if (first) {
        first = false
        await h.between?.('copying', part)
      }
      const st = await fs.promises.stat(b)
      if (!(st.mode & 0o200)) await fs.promises.chmod(b, 0o666)
      await fs.promises.utimes(b, x.atime, x.mtime)
      if (!(st.mode & 0o200)) await fs.promises.chmod(b, st.mode & 0o7777)
      await settle(b)
    }
  }
  await Promise.all(Array.from({ length: 4 }, work))
}

/** What differs between the two, or null. Every byte is read again on both sides. */
async function differs(from: string, part: string, items: Item[], stop?: () => boolean): Promise<string | null> {
  const copied = new Map((await itemsOf(part)).map((x) => [x.rel, x]))
  if (copied.size !== items.length) return 'the number of files'
  let next = 0
  let found: string | null = null
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < items.length && !found) {
      if (stop?.()) throw new Error('the app is closing')
      const x = items[next++]
      const y = copied.get(x.rel)
      const [a, b] = [path.join(from, x.rel), path.join(part, x.rel)]
      if (!y || y.kind !== x.kind || (x.kind === 'file' && y.size !== x.size)) found = x.rel
      else if (x.kind === 'link' && (await fs.promises.readlink(a)) !== (await fs.promises.readlink(b))) found = x.rel
      else if (x.kind === 'file' && (await hash(a)) !== (await hash(b))) found = x.rel
    }
  }))
  if (found || !win) return found
  // Hidden notes and marks Windows keeps beside a file: a drive of another kind drops them without a word.
  const dirs = ['', ...items.filter((x) => x.kind === 'dir').map((x) => x.rel)]
  const [a, b] = await Promise.all([ordinary(from, dirs), ordinary(part, dirs)])
  for (const x of items) if (x.kind !== 'link' && a.has(x.rel) !== b.has(x.rel)) return `a hidden mark on ${x.rel}`
  return null
}

const drop = async (dir: string): Promise<void> => {
  if (await there(dir)) await deleteTree(dir)
}

/** Nothing is ever put over something that is there. */
export async function carry(from: string, to: string, h: CarryHooks): Promise<Carried> {
  const no = (why: string): Carried => ({ ok: false, why })
  from = path.resolve(from)
  to = path.resolve(to)
  const st = await fs.promises.lstat(from).catch(() => null)
  if (!st?.isDirectory() || st.isSymbolicLink()) return no('It is not a folder.')
  if (await there(to)) return no('There is something at the new place already.')
  if (!(await there(path.dirname(to)))) return no('The new place is not there.')
  const [a, b] = [folderKey(from), finish(path.join(folderKey(path.dirname(to)), path.basename(to)))]
  if (within(a, b) || within(b, a)) return no('The new place is inside the old one.')
  let was: Seen
  let items: Item[]
  try {
    was = await see(from, h.stop)
    if (was.why) return no(`It stays, because ${was.why}.`)
    if (was.links.some((l) => !l.target || within(finish(l.target), finish(from)))) return no('It stays, because a link in it leads to another place in it.')
    items = await itemsOf(from)
  } catch (e) {
    return no(`It could not be read: ${(e as Error).message}`)
  }
  const total = items.reduce((n, x) => n + (x.kind === 'file' ? Math.ceil(x.size / 4096) * 4096 : 4096), 0)
  if ((await h.room(path.dirname(to))) < total) return no('There is not enough room at the new place.')
  const c: Carry = { step: 'copying', key: randomBytes(5).toString('hex'), from, to }
  const part = partOf(c)
  const away = awayOf(c)
  if (!h.journal(c)) return no('Nothing can be written to disk.')
  /** The original is where it was and the copy goes. */
  const undo = async (why: string): Promise<Carried> => {
    try {
      await drop(part)
      h.journal(null)
    } catch {
      /* the journal stays, and the next start takes the copy away */
    }
    return no(why)
  }
  try {
    await fs.promises.mkdir(part)
    await copyAll(from, part, items, h)
    await h.between?.('copied', part)
    const other = await differs(from, part, items, h.stop)
    if (other) return await undo(`The copy was not the same (${other}), so it stays where it is.`)
    if ((await see(from, h.stop)).mark !== was.mark) return await undo('It changed meanwhile, so it stays where it is.')
    c.mark = (await see(part, h.stop)).mark
    c.step = 'placing'
    if (!h.journal(c)) return await undo('Nothing can be written to disk.')
    if (await there(to)) return await undo('There is something at the new place already.')
    await fs.promises.rename(part, to)
  } catch (e) {
    return await undo((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'There is not enough room at the new place.' : `It could not be copied: ${(e as Error).message}`)
  }
  /** The copy has its name; the original may be aside. */
  const back = async (why: string): Promise<Carried> => {
    const r = await undoPlacing(c)
    if (r.done) h.journal(null)
    return no(r.why ? `${why} ${r.why}` : why)
  }
  try {
    await h.between?.('placed', to)
    if (await heldOpen(from)) return await back('A program has something in it open.')
    const said = await sideStep(from, away, () => h.still?.() ?? null)
    if (said) return await back('said' in said ? said.said : 'A program has something in it open.')
    await h.between?.('aside', away)
    if ((await see(away, h.stop)).mark !== was.mark) return await back('It changed meanwhile, so it stays where it is.')
    if (fs.existsSync(from)) return await back('Something was written to its old place just now.')
    if (!h.journal({ ...c, step: 'removing' })) return await back('Nothing can be written to disk.')
  } catch (e) {
    return await back(`It could not be moved: ${(e as Error).message}`)
  }
  await h.between?.('removing', away)
  try {
    await deleteTree(away, h.stop)
    h.journal(null)
  } catch {
    /* it is at its new place; the next start goes on with what is left of the old one */
  }
  return { ok: true, bytes: was.bytes }
}

/** `done`: the original is where it was and nothing is left to do. `why`: what the person should know. */
async function undoPlacing(c: Carry): Promise<{ done: boolean; why?: string }> {
  const away = awayOf(c)
  const part = partOf(c)
  try {
    if (await there(away)) {
      if (await there(c.from)) return { done: false, why: `It is at ${away}: something else is in its place.` }
      await fs.promises.rename(away, c.from)
    }
    if (!(await there(c.from))) return { done: true, why: `It is not at ${c.from} any more; the copy at ${c.to} is whole.` }
    // The copy still has its hidden name: whatever is at the new place is somebody else's.
    if (!(await there(part)) && (await there(c.to))) {
      if (!c.mark || (await see(c.to)).mark !== c.mark) return { done: true, why: `The copy at ${c.to} was changed meanwhile, so both are there.` }
      await fs.promises.rename(c.to, part)
    }
    await drop(part)
    return { done: true }
  } catch (e) {
    return { done: false, why: (e as Error).message }
  }
}

/** After the app was ended in the middle. `done`: put right, and the journal can go. `why`: what the person should know. */
export async function recoverCarry(c: Carry, stop?: () => boolean): Promise<{ done: boolean; why?: string }> {
  if (!/^[0-9a-f]{10}$/.test(c.key) || !['copying', 'placing', 'removing'].includes(c.step)) return { done: true }
  if (c.step === 'placing' && !(await there(path.dirname(c.to))) && (await there(awayOf(c))) && !(await there(c.from))) await fs.promises.rename(awayOf(c), c.from).catch(() => undefined)
  for (const x of [c.from, c.to]) if (!(await there(path.dirname(x)))) return { done: false, why: `${path.dirname(x)} is not there now.${(await there(awayOf(c))) ? ` What was there before is at ${awayOf(c)}.` : ''}` }
  if (c.step === 'placing') return undoPlacing(c)
  try {
    if (c.step === 'removing') {
      if ((await there(awayOf(c))) && !(await there(c.to))) return { done: false, why: `What is left of it is at ${awayOf(c)}.` }
      if (await there(awayOf(c))) await deleteTree(awayOf(c), stop)
    } else await drop(partOf(c))
    return { done: true }
  } catch (e) {
    return { done: false, why: (e as Error).message }
  }
}

// ───────────── one file ─────────────

/** A file on its way to another drive. The same three steps, with one file on each side. */
export interface FileCarry { step: 'copying' | 'placing' | 'removing'; key: string; from: string; to: string; hash?: string }

export async function carryFile(from: string, to: string, h: Omit<CarryHooks, 'journal'> & { journal(j: FileCarry | null): boolean }): Promise<Carried> {
  const no = (why: string): Carried => ({ ok: false, why })
  from = path.resolve(from)
  to = path.resolve(to)
  const was = await fs.promises.lstat(from).catch(() => null)
  if (!was?.isFile() || was.isSymbolicLink()) return no('It is not a file.')
  if (was.nlink > 1) return no('It has a second name on this drive, so moving it would free nothing.')
  if (await there(to)) return no('There is something with that name at the new place already.')
  const same = async (at: string): Promise<boolean> => fs.promises.lstat(at).then((s) => s.isFile() && s.size === was.size && s.mtimeMs === was.mtimeMs, () => false)
  if ((await h.room(path.dirname(to))) < was.size + 4096) return no('There is not enough room at the new place.')
  const c: FileCarry = { step: 'copying', key: randomBytes(5).toString('hex'), from, to }
  const part = partOf(c)
  const away = awayOf(c)
  if (!h.journal({ ...c })) return no('Nothing can be written to disk.')
  const undo = async (why: string): Promise<Carried> => {
    const r = await recoverFile(c)
    if (r.done) h.journal(null)
    return no(r.why ? `${why} ${r.why}` : why)
  }
  try {
    await fs.promises.copyFile(from, part, fs.constants.COPYFILE_EXCL)
    await h.between?.('copied', part)
    const mode = (await fs.promises.stat(part)).mode
    if (!(mode & 0o200)) await fs.promises.chmod(part, 0o666)
    await fs.promises.utimes(part, was.atime, was.mtime)
    await settle(part)
    if (!(mode & 0o200)) await fs.promises.chmod(part, mode & 0o7777)
    if (h.stop?.()) return await undo('The app is closing.')
    c.hash = await hash(from)
    if (c.hash !== (await hash(part))) return await undo('The copy was not the same, so it stays where it is.')
    if (h.stop?.()) return await undo('The app is closing.')
    if (!(await same(from))) return await undo('It changed meanwhile, so it stays where it is.')
    c.step = 'placing'
    if (!h.journal({ ...c })) return await undo('Nothing can be written to disk.')
    // A second name first: it fails when something is there, where a rename would put itself over it.
    await fs.promises.link(part, to)
    await fs.promises.unlink(part)
    await h.between?.('placed', to)
    const held = await sideStep(from, away, () => h.still?.() ?? null)
    if (held) return await undo('said' in held ? held.said : 'A program has it open.')
    await h.between?.('aside', away)
    if (!(await same(away))) return await undo('It changed meanwhile, so it stays where it is.')
    if (!h.journal({ ...c, step: 'removing' })) return await undo('Nothing can be written to disk.')
  } catch (e) {
    return await undo((e as NodeJS.ErrnoException).code === 'ENOSPC' ? 'There is not enough room at the new place.' : `It could not be moved: ${(e as Error).message}`)
  }
  await h.between?.('removing', away)
  try {
    await fs.promises.unlink(away).catch(async () => {
      await fs.promises.chmod(away, 0o666)
      await fs.promises.unlink(away)
    })
    h.journal(null)
  } catch {
    /* it is at its new place; the next start takes the old one away */
    return { ok: true, bytes: 0 }
  }
  return { ok: true, bytes: was.size }
}

export async function recoverFile(c: FileCarry): Promise<{ done: boolean; why?: string }> {
  if (!/^[0-9a-f]{10}$/.test(c.key) || !['copying', 'placing', 'removing'].includes(c.step)) return { done: true }
  const part = partOf(c)
  const away = awayOf(c)
  if ((await there(path.dirname(c.from))) && !(await there(path.dirname(c.to))) && (await there(away)) && !(await there(c.from))) {
    // The other drive is not there now: the old one goes back under its name first, whatever becomes of the new one.
    try {
      await fs.promises.rename(away, c.from)
    } catch (e) {
      return { done: false, why: `It is at ${away}: ${(e as Error).message}` }
    }
    if (c.step === 'removing') return { done: true, why: `${path.dirname(c.to)} is not there now, so it is back in its old place too.` }
  }
  for (const x of [c.from, c.to]) if (!(await there(path.dirname(x)))) return { done: false, why: `${path.dirname(x)} is not there now.` }
  const whole = async (at: string): Promise<boolean> => !!c.hash && (await hash(at).catch(() => '')) === c.hash
  const away1 = async (at: string): Promise<void> => {
    if (!(await there(at))) return
    await fs.promises.chmod(at, 0o666).catch(() => undefined)
    await fs.promises.unlink(at)
  }
  try {
    if (c.step === 'removing') {
      // Only when the new one is surely the same is the old one taken away.
      if (!(await there(away))) return { done: true }
      if (await whole(c.to)) {
        await away1(away)
        return { done: true }
      }
    }
    if (await there(away)) {
      if (await there(c.from)) return { done: true, why: `It is at ${away}: something else is in its place.` }
      await fs.promises.rename(away, c.from)
    }
    if (!(await there(c.from))) return { done: true, why: `It is not at ${c.from} any more.` }
    if (c.step === 'placing' && (await there(c.to))) {
      // The copy made here goes; the original is there, and may even be newer.
      if (await whole(c.to)) await away1(c.to)
      else return { done: true, why: `There is another one at ${c.to}, so both stay.` }
    }
    await away1(part)
    return { done: true }
  } catch (e) {
    return { done: false, why: (e as Error).message }
  }
}
