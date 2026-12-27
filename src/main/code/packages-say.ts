// What an agent hears about a package: an answer of find_code, and the right names beside an error that says something
// does not exist in one. It says only what the installed files show.
import fs from 'node:fs'
import path from 'node:path'
import { askPython, type PyAnswer } from './packages-py'
import { closest, installed, JsPackage, listed, notesOn, splitName, words, type Decl } from './packages'

const held = new Map<string, { at: number; pkg: JsPackage }>()
function packageAt(dir: string): JsPackage {
  let at = 0
  try { at = fs.statSync(path.join(dir, 'package.json')).mtimeMs } catch { /* gone */ }
  const had = held.get(dir)
  if (had?.at === at) return had.pkg
  const pkg = new JsPackage(dir)
  if (held.size > 20) held.clear()
  held.set(dir, { at, pkg })
  return pkg
}
const isPython = (root: string): boolean => ['.venv', 'venv', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Pipfile'].some((f) => fs.existsSync(path.join(root, f)))
const read = (f: string): string | null => { try { return fs.readFileSync(f, 'utf8') } catch { return null } }
const short = (root: string, f: string): string => { const r = path.relative(root, f).split(path.sep).join('/'); return r.startsWith('..') ? r.replace(/^.*?((?:node_modules|site-packages|Lib)\/)/, '$1') : r }

// ───────────── find_code: about a package ─────────────

/** `zod`, `zod.string`, `three/examples/jsm/…`, `pandas.DataFrame.merge`. '' when it names no installed package. */
export async function aboutPackage(root: string, about: string, room = 6000): Promise<string> {
  const asked = about.trim().replace(/^[`'"]|[`'"]$/g, '').replace(/\(.*\)$/, '').replace(/@\d[\w.-]*$/, '')
  const flip = /^([\w$.]+)\s+(?:from|in|of)\s+(\S+)$/.exec(asked)
  const s = splitName(flip ? `${flip[2]}.${flip[1]}` : asked)
  if (!s || /^\.{0,2}[\\/]/.test(asked)) return ''
  const dir = installed(root, s.name)
  if (dir) return jsAbout(root, packageAt(dir), s.rest, room)
  if (!/^[A-Za-z_][\w.]*$/.test(asked) || !isPython(root)) return ''
  const a = await askPython(root, { way: asked.split('.') }, 12_000)
  return a ? pyAbout(root, asked, a, room) : ''
}

function jsAbout(root: string, pkg: JsPackage, rest: string, room: number): string {
  const head = `${pkg.name} ${pkg.version} (installed; read from its types, nothing was run)`
  // `/part` up to the first name behind a dot or # that is no file ending.
  const m = /^((?:\/[\w@~-]+(?:\.(?=m?js\b|json\b)\w+)?)*)(?:[.#:/](.*))?$/.exec(rest)
  const part = (m?.[1] || '').slice(1), way = (m?.[2] || '').split(/[.#]/).filter(Boolean)
  const entry = pkg.entry(part)
  if (!entry) {
    if (part) { const near = closest(pkg.parts(), part, 8, 0.4); return `${head} has no part "${part}".${near.length ? ` Nearest: ${near.join(', ')}.` : ''} It has: ${pkg.parts().slice(0, 40).join(', ') || 'only the whole package'}.` }
    const names = pkg.scriptNames()
    return names.length ? `${head.replace('its types', 'its script; it brings no types')}\nGives out: ${names.join(', ')}`.slice(0, room) : ''
  }
  if (way.length) {
    const r = pkg.at(entry, way)
    if (r.lead && 'decl' in r.lead) return `${head}\n${one(root, pkg, r.lead.decl, room)}`
    if (!r.lead) {
      const near = closest(r.names, way.at(-1)!, 8)
      const note = notesOn(pkg.folders, way.at(-1)!)
      return `${head} has no "${way.join('.')}"${r.whole ? '' : ' that its types show'}.${near.length ? ` Nearest there: ${near.join(', ')}.` : ''}${note ? ` Its own notes: ${note}` : ''}${near[0] ? `\n${short1(pkg, entry, [...way.slice(0, -1), near[0]])}` : ''}`
    }
  }
  const { map } = way.length ? pkg.names((pkg.at(entry, way).lead as { all: string }).all) : pkg.names(entry)
  const kinds = new Map<string, string[]>()
  for (const [n, l] of map) { const k = 'all' in l ? 'groups' : /^(?:type|interface)$/.test(l.decl.kind) ? 'types' : l.decl.kind === 'class' ? 'classes' : l.decl.kind === 'function' ? 'functions' : 'values'; kinds.set(k, [...(kinds.get(k) || []), n]) }
  let out = `${head}\nTypes: ${short(root, entry)}`
  const parts = part ? [] : pkg.parts()
  if (parts.length) out += `\nParts to import: ${parts.slice(0, 30).join(', ')}${parts.length > 30 ? ', …' : ''}`
  for (const k of ['functions', 'classes', 'values', 'groups', 'types']) {
    const list = kinds.get(k)
    if (list) out += `\n${k[0]!.toUpperCase()}${k.slice(1)} (${list.length}): ${list.slice(0, k === 'types' ? 60 : 150).join(', ')}${list.length > (k === 'types' ? 60 : 150) ? ', …' : ''}`
  }
  return `${out.slice(0, room)}\nFor one of them ask with about: "${pkg.name}${part ? `/${part}` : ''}.${[...map.keys()].find((n) => n !== 'default') ?? 'name'}".`
}
const short1 = (pkg: JsPackage, entry: string, way: string[]): string => { const l = pkg.at(entry, way).lead; return l && 'decl' in l ? l.decl.sig.split('\n')[0]! : '' }

function one(root: string, pkg: JsPackage, d: Decl, room: number): string {
  let out = `${d.sig}\n(${short(root, d.file)}:${d.line})${d.doc ? `\n${d.doc.slice(0, 900)}` : ''}`
  for (const m of pkg.members(d)) {
    const row = `\n  ${m.sig.split('\n')[0]!.slice(0, 200)}${/@deprecated/.test(m.doc) ? '  // deprecated' : ''}`
    if (out.length + row.length > room) { out += '\n  …'; break }
    out += row
  }
  return out
}

function pyAbout(root: string, asked: string, a: PyAnswer, room: number): string {
  const head = `${a.dist} ${a.version ?? ''} (installed; read from its files, nothing was run)`
  if (a.found) {
    let out = `${head}\n${a.found.sig}\n(${short(root, a.found.file)}:${a.found.line})${a.found.doc ? `\n${a.found.doc}` : ''}`
    for (const [, s] of a.found.members) { const row = `\n  ${s.slice(0, 200)}`; if (out.length + row.length > room) { out += '\n  …'; break } out += row }
    return out
  }
  if (!a.missing) return ''
  const near = closest(a.names || [], a.missing.split('.')[0]!, 8)
  const note = a.folder ? notesOn([a.folder], a.missing.split('.')[0]!) : ''
  return `${head} has no "${a.missing}" in ${a.inside}${a.whole ? '' : ' that its files show'}.${near.length ? ` Nearest there: ${near.join(', ')}.` : ''}${note ? ` Its own notes: ${note}` : ''}`
}

/** A question that names a package of the project: the fitting names of the installed one, under the project's own places. */
export async function packagesIn(root: string, question: string, room = 1800): Promise<string> {
  const own = new Set<string>()
  const pkg = JSON.parse(read(path.join(root, 'package.json')) || '{}') as Record<string, Record<string, string>>
  for (const k of ['dependencies', 'devDependencies', 'peerDependencies']) for (const n of Object.keys(pkg[k] || {})) own.add(n)
  const hits = [...own].filter((n) => !n.startsWith('@types/') && n.length > 2 && new RegExp(`(?<![\\w@/-])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/-])`, 'i').test(question)).slice(0, 2)
  const asked = words(question).filter((w) => w.length > 2 && !hits.some((h) => words(h).includes(w)))
  const out: string[] = []
  for (const n of hits) {
    const dir = installed(root, n)
    if (!dir) { out.push(`${n} is named in package.json and not installed.`); continue }
    const p = packageAt(dir)
    const entry = p.entry()
    if (!entry) continue
    const list = [...p.names(entry).map].flatMap(([name, l]) => {
      if (!('decl' in l)) return []
      const w = words(name), s = w.filter((x) => asked.some((q) => q === x || (x.length > 4 && q.startsWith(x)))).length / Math.max(2, w.length)
      return s >= 0.5 ? [{ name, s, d: l.decl }] : []
    }).sort((a, b) => b.s - a.s || a.name.length - b.name.length).slice(0, 5)
    out.push(`${n} ${p.version} is installed (its types, about: "${n}" shows all).${list.map((x) => `\n  ${x.d.sig.split('\n')[0]!.slice(0, 260)}`).join('')}`)
  }
  return out.join('\n').slice(0, room)
}

// ───────────── an error that says a name does not exist ─────────────

interface Want { lang: 'js' | 'py'; pkg: string; part?: string; way: string[]; cls?: string; tops?: string[]; /** Any member of the package: the type is not known. */ loose?: boolean }

const strip = (s: string): string => s.replace(/\u001b\[[0-9;]*m/g, '')

/** A line of a bundle or of data can be as long as a book. No error says anything in it. */
const cut = (row: string): string => (row.length > 1200 ? `${row.slice(0, 600)} … ${row.slice(-600)}` : row)

/** Names an error says are missing, and where. `at`: the file a fault was found in, for one without its own place. */
export function wanted(root: string, output: string, at?: string): Want[] {
  const out: Want[] = []
  const text = strip(output).slice(-60_000).split('\n').map(cut).join('\n')
  const add = (w: Want): void => { if (out.length < 4 && !out.some((o) => JSON.stringify(o) === JSON.stringify(w))) out.push(w) }
  const js = (spec: string, way: string[]): void => { const s = splitName(spec); if (s && !spec.startsWith('.') && !spec.startsWith('node:')) add({ lang: 'js', pkg: s.name, part: s.rest.replace(/^\//, ''), way }) }

  for (const m of text.matchAll(/The requested module '([^']+)' does not provide an export named '([^']+)'/g)) js(m[1]!, [m[2]!])
  for (const m of text.matchAll(/Module '"?([^'"]+)"?' (?:has no exported member|declares) '?([\w$]+)'?(?! locally)/g)) js(m[1]!, [m[2]!])
  for (const m of text.matchAll(/No matching export in "([^"]*node_modules[\\/][^"]+)" for import "([^"]+)"/g)) { const p = /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)(?!.*node_modules)/.exec(m[1]!)?.[1]; if (p) js(p.replace('\\', '/'), [m[2]!]) }
  for (const m of text.matchAll(/"([\w$]+)" is not exported by "([^"]*node_modules[^"]+)"/g)) { const p = /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)(?!.*node_modules)/.exec(m[2]!)?.[1]; if (p) js(p.replace('\\', '/'), [m[1]!]) }
  for (const m of text.matchAll(/Package subpath '\.\/([^']+)' is not defined by "exports" in (.+?)[\\/]package\.json/g)) { const p = /node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)$/.exec(m[2]!)?.[1]; if (p) add({ lang: 'js', pkg: p.replace('\\', '/'), part: m[1]!, way: [] }) }
  // A part of a package that is not there: the import that asked for it says which.
  for (const m of text.matchAll(/Cannot find module '[^']*node_modules[\\/][^']+' imported from ['"]?([^\n'"]+?\.[cm]?[jt]sx?)/g)) {
    for (const p of new Set([...importsOf(path.resolve(root, m[1]!)).values()].map((i) => i.from))) { const s = splitName(p); if (s && s.rest && !p.startsWith('.') && installed(root, s.name)) add({ lang: 'js', pkg: s.name, part: s.rest.slice(1), way: [] }) }
  }
  // TypeScript: a name that a type of a package does not have.
  for (const m of text.matchAll(/(?:^|\n)?(?:([^\s(:]+\.[cm]?tsx?)[(:](\d+)[^\n]*?)?(?:Property '([\w$]+)' does not exist on type '([^']+)'|'([\w$]+)' does not exist in type '([^']+)')/g)) {
    const name = (m[3] || m[5])!, type = (m[4] || m[6])!
    const mod = /typeof import\(["'](?:[^"']*node_modules\/)?((?:@[^/"']+\/)?[^/"']+)/.exec(type)?.[1]
    if (mod) { js(mod, [name]); continue }
    const cls = /^(?:typeof\s+)?([A-Z][\w$]*)/.exec(type)?.[1]
    const file = m[1] ? path.resolve(root, m[1]) : at
    if (!cls || !file) continue
    for (const p of [...new Set([...importsOf(file).values()].map((i) => i.from))].slice(0, 6)) { const s = splitName(p); if (s && !p.startsWith('.') && !p.startsWith('node:')) add({ lang: 'js', pkg: s.name, part: s.rest.replace(/^\//, ''), way: [name], cls }) }
  }
  // While it runs: the line it stands on says what was called.
  // Node's test runner writes `error: 'x is not a function'` and the places without "at".
  for (const m of text.matchAll(/(?:TypeError(?: \[Error\])?: |^\s*error: ')(?:\(0 , )?([\w$.()[\] ]*?)\)? is not a (?:function|constructor)([\s\S]{0,1500})/gm)) {
    const place = /(?:at |\()(?:file:\/\/\/?)?((?:[A-Za-z]:)?[^\s():]+\.[cm]?[jt]sx?):(\d+):\d+/.exec(m[2]!.split('\n').filter((l) => (/^\W*at /.test(l) || /\(file:\/\/|^\s+file:\/\//.test(l)) && !/node_modules|node:|_test_runner/.test(l))[0] || '')
    const name = /([\w$]+)$/.exec(m[1]!.trim())?.[1]
    if (!place || !name) continue
    const file = path.resolve(root, place[1]!)
    const imports = importsOf(file)
    const rows = (read(file) || '').split('\n').map(cut)
    const line = Number(place[2])
    // `z.string().emial()`: the chain begins with what was imported, here or a few lines above.
    const near = rows.slice(Math.max(0, line - 6), line).join('\n')
    const head = new RegExp(`([A-Za-z_$][\\w$]*)((?:\\s*(?:\\.\\s*[\\w$]+|\\((?:[^()]|\\([^()]*\\))*\\)))*?)\\s*\\.\\s*${name.replace(/\$/g, '\\$')}\\s*\\(`).exec(near)
    const first = head?.[1] ?? name
    let i = imports.get(first)
    // A variable: what it was made of says the package (`const g = new THREE.BufferGeometry()`).
    const made = i ? null : new RegExp(`(?:const|let|var)\\s+${first.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*(?:await\\s+)?(new\\s+)?([A-Za-z_$][\\w$]*)((?:\\.[\\w$]+)*)`).exec(rows.slice(0, line).join('\n'))
    if (made && imports.has(made[2]!)) {
      const from = imports.get(made[2]!)!
      const s = splitName(from.from)
      if (!s || from.from.startsWith('.') || from.from.startsWith('node:')) continue
      add({ lang: 'js', pkg: s.name, part: s.rest.replace(/^\//, ''), way: [name], ...(made[1] ? { cls: made[3]!.split('.').filter(Boolean).at(-1) ?? from.name } : { loose: true }) })
      continue
    }
    if (!i || i.from.startsWith('.') || i.from.startsWith('node:')) continue
    const s = splitName(i.from)!
    const mid = head ? [...head[2]!.replace(/\((?:[^()]|\([^()]*\))*\)/g, '()').matchAll(/\.\s*([\w$]+)(\(\))?/g)] : []
    const called = mid.some((x) => x[2]) || /\(/.test(head?.[2] || '')
    const base = i.name === '*' || i.name === 'default' ? [] : [i.name]
    add({ lang: 'js', pkg: s.name, part: s.rest.replace(/^\//, ''), way: called ? [name] : [...base, ...mid.map((x) => x[1]!), ...(head ? [name] : [])], ...(called ? { loose: true } : {}) })
  }

  // Python
  for (const m of text.matchAll(/ImportError: cannot import name '(\w+)' from (?:partially initialized module )?'([\w.]+)'/g)) add({ lang: 'py', pkg: m[2]!.split('.')[0]!, way: [...m[2]!.split('.'), m[1]!] })
  for (const m of text.matchAll(/AttributeError: module '([\w.]+)' has no attribute '(\w+)'/g)) add({ lang: 'py', pkg: m[1]!.split('.')[0]!, way: [...m[1]!.split('.'), m[2]!] })
  for (const m of text.matchAll(/ModuleNotFoundError: No module named '([\w]+(?:\.\w+)+)'/g)) add({ lang: 'py', pkg: m[1]!.split('.')[0]!, way: m[1]!.split('.') })
  for (const m of text.matchAll(/AttributeError: (?:type object )?'(\w+)' object has no attribute '(\w+)'|AttributeError: type object '(\w+)' has no attribute '(\w+)'|TypeError: (?:(\w+)\.)?(\w+)\(\) got an unexpected keyword argument '(\w+)'/g)) {
    const before = text.slice(0, m.index)
    const mine = [...before.matchAll(/File "([^"]+\.py)", line \d+/g)].map((x) => x[1]!).filter((f) => !/site-packages|[\\/]lib[\\/]/i.test(f)).at(-1)
    const tops = mine ? pyImports(path.resolve(root, mine)) : []
    if (!tops.length) continue
    if (m[7]) { if (m[5]) add({ lang: 'py', pkg: tops[0]!, way: [m[6]!, `${m[7]}=`], cls: m[5], tops }); continue }
    add({ lang: 'py', pkg: tops[0]!, way: [(m[2] || m[4])!], cls: (m[1] || m[3])!, tops })
  }
  return out
}

function importsOf(file: string): Map<string, { name: string; from: string }> {
  const text = read(file) || ''
  const out = new Map<string, { name: string; from: string }>()
  for (const m of text.matchAll(/^\s*import\s+(?:type\s+)?([\s\S]+?)\s+from\s*["']([^"']+)["']/gm)) for (const [n, as] of listed(m[1]!)) out.set(as, { name: n, from: m[2]! })
  for (const m of text.matchAll(/(?:const|let|var)\s+(?:([\w$]+)|\{([^}]*)\})\s*=\s*(?:await\s+import|require)\(\s*["']([^"']+)["']\s*\)/g)) {
    if (m[1]) out.set(m[1], { name: '*', from: m[3]! })
    else for (const p of m[2]!.split(',')) { const x = /^\s*([\w$]+)(?:\s*:\s*([\w$]+))?/.exec(p); if (x) out.set(x[2] || x[1]!, { name: x[1]!, from: m[3]! }) }
  }
  return out
}
const pyImports = (file: string): string[] => [...new Set([...(read(file) || '').matchAll(/^\s*(?:from\s+([A-Za-z_]\w*)[\w.]*\s+import|import\s+([^\n#]+))/gm)].flatMap((m) => (m[1] ? [m[1]] : m[2]!.split(',').map((x) => /^\s*([A-Za-z_]\w*)/.exec(x)?.[1] || ''))))].filter((x) => x && !/^(?:os|sys|re|json|math|typing|pathlib|datetime|time|random|collections|itertools|functools|io|csv|abc|dataclasses|enum|logging|subprocess|unittest|__future__)$/.test(x))

/** One line for each missing name whose package really does not have it. */
export async function namesFor(root: string, output: string, at?: string): Promise<string[]> {
  const list = wanted(root, output, at)
  const out: string[] = []
  const done = new Set<string>()
  for (const w of list) {
    const key = `${w.cls ?? ''}:${w.way.join('.')}`
    if (done.has(key)) continue
    const said = w.lang === 'js' ? jsMissing(root, w) : await pyMissing(root, w)
    if (said) { out.push(said); done.add(key) }
  }
  return out.slice(0, 3)
}
const say = (pkg: string, version: string, name: string, inside: string, near: string[], sig: string, note: string, ask = pkg): string =>
  `${pkg} ${version} is installed, and ${inside ? `its ${inside}` : 'it'} has no "${name}".${near.length ? ` Nearest there: ${near.slice(0, 4).join(', ')}.` : ''}${sig ? ` ${sig.split('\n')[0]!.slice(0, 160)}` : ''}${note ? ` Its notes: ${note}` : ''}${near.length || note ? '' : ` find_code with about: "${ask}" shows what it has.`}`
/** Near enough to be named beside an error, where a wrong hint costs a step. */
const NEAR = 0.6

function jsMissing(root: string, w: Want): string {
  const dir = installed(root, w.pkg)
  if (!dir) return ''
  const pkg = packageAt(dir)
  if (!w.way.length) {
    if (pkg.entry(w.part) || fs.existsSync(path.join(dir, w.part!))) return ''
    const near = closest(pkg.parts(), w.part!, 4, 0.4)
    return `${pkg.name} ${pkg.version} is installed and has no part "${w.part}".${near.length ? ` Nearest: ${near.join(', ')}.` : ` It has: ${pkg.parts().slice(0, 8).join(', ')}.`}`
  }
  const entry = pkg.entry(w.part)
  const name = w.way.at(-1)!
  if (!entry && (w.cls || w.loose)) return ''
  if (!entry) { const names = w.part ? [] : pkg.scriptNames(); return names.length && !names.includes(name) ? say(pkg.name, pkg.version, name, '', closest(names, name, 4, NEAR), '', notesOn(pkg.folders, name)) : '' }
  if (w.cls || w.loose) {
    // The member of a type, or of something a call gave back.
    pkg.names(entry)
    const type = w.cls ? pkg.typeCalled(w.cls) : null
    if (w.cls && !type) return ''
    const types = type ? [type] : [...pkg.names(entry).map.values()].flatMap((l) => ('decl' in l && /^(?:class|interface)$/.test(l.decl.kind) ? [l.decl] : [])).slice(0, 400)
    const all = types.flatMap((t) => pkg.members(t))
    if (all.some((m) => m.name === name) && type) return ''
    const near = closest(all.map((m) => m.name), name, 4, w.loose ? 0.7 : NEAR)
    const note = notesOn(pkg.folders, name)
    // Nothing near in a type that is known: the few names it has say more than none.
    const few = w.cls && !near.length && !note ? [...new Set(all.map((m) => m.name))].filter((n) => /^[a-z]/i.test(n) && n !== 'constructor') : []
    if (few.length && few.length <= 40) return `${pkg.name} ${pkg.version} is installed, and its ${w.cls} has no "${name}". It has: ${few.slice(0, 14).join(', ')}${few.length > 14 ? ', …' : ''}.`
    if (!near.length && !note) return ''
    return say(pkg.name, pkg.version, name, w.cls ?? '', near, all.find((m) => m.name === near[0])?.sig ?? '', note)
  }
  const r = pkg.at(entry, w.way)
  if (r.lead || !r.whole || !r.names.length) return ''
  if (name === 'default') {
    const values = [...pkg.names(entry).map].filter(([, l]) => 'all' in l || !/^(?:type|interface)$/.test(l.decl.kind)).map(([n]) => n)
    return `${pkg.name} ${pkg.version} is installed and has no default export. It gives out: ${values.slice(0, 10).join(', ')}${values.length > 10 ? ', …' : ''}.`
  }
  const near = closest(r.names, name, 4, NEAR)
  return say(pkg.name, pkg.version, r.missing!, r.in?.name ?? '', near, near[0] ? short1(pkg, entry, [...w.way.slice(0, -1), near[0]]) : '', notesOn(pkg.folders, name))
}

async function pyMissing(root: string, w: Want): Promise<string> {
  const keyword = w.way.at(-1)!.endsWith('=') ? w.way.at(-1)!.slice(0, -1) : ''
  const a = await askPython(root, { way: keyword ? w.way.slice(0, -1) : w.way, cls: w.cls, tops: w.tops }, 6000)
  if (!a) return ''
  if (keyword) {
    if (!a.found) return ''
    const args = [...a.found.sig.replace(/^[^(]*\(/, '').matchAll(/(?:^|,\s*)\*{0,2}([a-z_]\w*)\s*(?=[:=,)])/g)].map((m) => m[1]!).filter((x) => x !== 'self')
    if (!args.length || args.includes(keyword)) return ''
    const near = closest(args, keyword, 3, NEAR)
    return `${a.dist} ${a.version} is installed, and ${w.cls}.${w.way[0]} takes no "${keyword}".${near.length ? ` Nearest: ${near.join(', ')}.` : ''} It takes: ${args.slice(0, 14).join(', ')}${args.length > 14 ? ', …' : ''}.`
  }
  if (!a.missing || !a.names?.length) return ''
  const name = a.missing.split('.')[0]!
  const note = a.folder ? notesOn([a.folder], name) : ''
  return say(a.dist!, a.version ?? '', name, w.cls ?? (a.inside && a.inside !== w.pkg ? a.inside : ''), closest(a.names, name, 4, NEAR), '', note, w.cls ? w.tops![0] : a.inside)
}
