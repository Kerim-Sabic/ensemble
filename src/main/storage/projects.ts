import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { homeIn, tidyName } from '@shared/storage'
import { finish, network, there, within } from '../copy-base'

// Where a new project belongs: beside the person's other projects, under the name a tidy person would give it, and in
// the folder it has already when there is one.

/** Where people and their tools keep projects, by the programs that make these folders themselves or by habit. */
const USUAL = ['Projects', 'projects', 'Code', 'code', 'Developer', 'dev', 'src', 'repos', 'source/repos', 'Documents/GitHub', 'GitHub', 'workspace', 'git']
/** A folder with one of these is a project. */
const SIGNS = ['.git', 'package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'composer.json', 'Gemfile', 'pom.xml', 'build.gradle', 'CMakeLists.txt', 'index.html']

const last = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() || ''

/** Folders that hold everything or belong to the system: no home for projects. */
function general(dir: string, home: string): boolean {
  const at = finish(path.resolve(dir))
  const h = finish(path.resolve(home))
  if (at === h || at === finish(path.dirname(path.resolve(home))) || at === finish(path.parse(path.resolve(dir)).root)) return true
  return ['Desktop', 'Downloads', 'Documents', 'Pictures', 'Videos', 'Music', 'AppData', 'Library'].some((x) => at === finish(path.join(h, x))) || within(at, finish(path.join(h, 'AppData'))) || (within(at, finish(os.tmpdir())) && !within(h, finish(os.tmpdir())))
}

/** The folders of real projects among the known ones; copies made for a task and what the app keeps do not count. */
export const projectsAmong = (folders: readonly string[], skip: (dir: string) => boolean): string[] =>
  folders.filter((f) => f && !network(f) && !skip(f) && !/-wt-[^\\/]+$/.test(last(f)))

/** The folder that holds most of the person's projects; the one used last when two hold as many. */
export async function projectsHome(folders: readonly string[], home = os.homedir()): Promise<string> {
  const count = new Map<string, { dir: string; n: number }>()
  for (const f of new Set(folders.map((x) => path.resolve(x)))) {
    const dir = path.dirname(f)
    if (general(dir, home) || general(f, home)) continue
    const have = count.get(finish(dir)) ?? { dir, n: 0 }
    have.n++
    count.set(finish(dir), have)
  }
  for (const c of [...count.values()].sort((a, b) => b.n - a.n)) if (await there(c.dir)) return c.dir
  // None known: the folder of the usual ones that holds the most.
  let best: { dir: string; n: number } | null = null
  const seen = new Set<string>()
  for (const u of USUAL) {
    const dir = path.join(home, u)
    if (seen.has(finish(dir))) continue
    seen.add(finish(dir))
    const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => null)
    if (!list) continue
    let n = 0
    for (const d of list.slice(0, 200)) if (d.isDirectory() && (await isProject(path.join(dir, d.name)))) n++
    if (!best || n > best.n) best = { dir, n }
  }
  return best?.dir ?? path.join(home, 'Projects')
}

export async function isProject(dir: string): Promise<boolean> {
  const has = await fs.promises.readdir(dir).catch(() => [] as string[])
  return SIGNS.some((s) => has.includes(s))
}

/** The project has a folder already: among the known ones, or beside the others under the same words in any order. */
export async function existing(name: string, known: readonly string[], home: string): Promise<string | null> {
  for (const f of [homeIn(name, known)]) if (f && (await there(f))) return f
  const beside = await fs.promises.readdir(home, { withFileTypes: true }).catch(() => [])
  return homeIn(name, beside.filter((d) => d.isDirectory()).map((d) => path.join(home, d.name)))
}

/** The style of the names already there: "My Shop", "MyShop" or "my-shop". */
export async function inStyle(name: string, home: string): Promise<string> {
  const tidy = tidyName(name, 'project')
  const names = (await fs.promises.readdir(home, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory() && !d.name.startsWith('.') && !/-wt-/.test(d.name)).map((d) => d.name)
  const many = (re: RegExp): number => names.filter((n) => re.test(n)).length
  const words = tidy.split('-')
  const cap = (w: string): string => w[0].toUpperCase() + w.slice(1)
  const styles: [number, string][] = [
    [many(/^[a-z0-9]+(?:-[a-z0-9]+)+$/), tidy],
    [many(/^[a-z0-9]+(?:_[a-z0-9]+)+$/), words.join('_')],
    [many(/^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+$/), words.map(cap).join('')],
    [many(/^[A-Z][A-Za-z0-9]*(?: [A-Za-z0-9]+)+$/), words.map(cap).join(' ')],
  ]
  const top = styles.reduce((a, b) => (b[0] > a[0] ? b : a))
  return top[0] >= 2 ? top[1] : tidy
}
