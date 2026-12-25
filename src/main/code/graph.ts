// Which file an import means. By what the paths in this project look like, not by any tool's settings:
// "@shared/types" is found because only one file ends in shared/types.ts.
import type { Facts } from './scan'

const JS = ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.vue', '.svelte', '.astro', '.json', '.css', '.scss', '.less']
const INDEX = ['/index.ts', '/index.tsx', '/index.js', '/index.jsx', '/index.mjs', '/index.vue']

export class Paths {
  private all: Set<string>
  /** Last name without its ending -> the paths. */
  private byStem = new Map<string, string[]>()
  private dirs = new Map<string, string[]>()

  constructor(paths: Iterable<string>) {
    this.all = new Set(paths)
    for (const p of this.all) {
      const slash = p.lastIndexOf('/')
      const name = p.slice(slash + 1)
      push(this.byStem, name.replace(/(?:\.d)?\.\w+$/, ''), p)
      push(this.dirs, slash < 0 ? '' : p.slice(0, slash), p)
    }
  }

  has(p: string): boolean {
    return this.all.has(p)
  }

  dir(d: string): string[] {
    return this.dirs.get(d) || []
  }

  /** The one file whose path ends like this, nearest to who asks when there are several. */
  ending(tail: string, exts: string[], from: string): string | null {
    const last = tail.slice(tail.lastIndexOf('/') + 1)
    const stem = last.replace(/(?:\.d)?\.\w+$/, '')
    const found: string[] = []
    for (const list of [this.byStem.get(last), stem !== last ? this.byStem.get(stem) : undefined]) {
      for (const p of list || []) {
        if (p === from) continue
        if (exts.some((e) => p === tail + e || p.endsWith('/' + tail + e)) || p === tail || p.endsWith('/' + tail)) found.push(p)
      }
      if (found.length) break
    }
    if (!found.length && exts === JS) {
      for (const p of this.byStem.get('index') || []) if (INDEX.some((e) => p === tail + e || p.endsWith('/' + tail + e))) found.push(p)
    }
    if (found.length < 2) return found[0] ?? null
    if (found.length > 12) return null
    return found.sort((a, b) => shared(b, from) - shared(a, from) || a.length - b.length)[0]!
  }

  /** The files an import can mean. Several only where a language names a folder. */
  resolve(from: string, spec: string, lang: string): string[] {
    const one = (p: string | null): string[] => (p && p !== from ? [p] : [])
    const dir = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : ''
    switch (lang) {
      case 'js': case 'markup': {
        const s = spec.replace(/\?.*$/, '')
        if (/^\.\.?(?:\/|$)/.test(s)) return one(this.exact(join(dir, s)))
        if (/^node:|^https?:|^data:/.test(s)) return []
        const tail = s.replace(/^(?:@\/|~\/|#\/|\$lib\/|\/)/, '').replace(/^[@#~$]/, '')
        // A bare name is a package, unless it was written with a mark that packages do not have.
        if (!tail.includes('/') && tail === s) return []
        return one(this.ending(tail, JS, from))
      }
      case 'css': return one(this.exact(join(dir, spec)) || this.exact(join(dir, spec.replace(/([^/]+)$/, '_$1'))))
      case 'py': {
        const dots = /^\.+/.exec(spec)?.[0].length || 0
        const tail = spec.slice(dots).replace(/\./g, '/')
        const tries = (at: string): string | null => (this.has(at + '.py') ? at + '.py' : this.has(at + '/__init__.py') ? at + '/__init__.py' : this.has(at + '.pyi') ? at + '.pyi' : null)
        if (dots) return one(tries(join(dir, '../'.repeat(dots - 1) + (tail || '.'))))
        if (!tail) return []
        return one(tries(tail) || (tail.includes('/') ? this.ending(tail, ['.py', '/__init__.py'], from) : tries(join(dir, tail)) || tries('src/' + tail)))
      }
      case 'go': {
        const bits = spec.split('/')
        for (let i = 0; i < bits.length; i++) {
          const list = this.dir(bits.slice(i).join('/')).filter((p) => p.endsWith('.go') && !p.endsWith('_test.go'))
          if (list.length) return list.length > 12 ? list.filter((p) => p.endsWith(`/${bits[bits.length - 1]}.go`)) : list
        }
        return []
      }
      case 'rs': {
        const base = from.replace(/\/(?:mod|lib|main)\.rs$/, '').replace(/\.rs$/, '')
        if (spec.startsWith('mod ')) {
          const m = spec.slice(4)
          return one([`${dir}/${m}.rs`, `${dir}/${m}/mod.rs`, `${base}/${m}.rs`, `${base}/${m}/mod.rs`].map((p) => p.replace(/^\//, '')).find((p) => this.has(p)) ?? null)
        }
        const bits = spec.split('::').filter((b) => !['crate', 'self', 'super', '*'].includes(b))
        if (/^(?:std|core|alloc)$/.test(bits[0] || '')) return []
        for (let n = Math.min(bits.length, 4); n > 0; n--) {
          const tail = bits.slice(0, n).join('/')
          const p = this.ending(tail, ['.rs', '/mod.rs', '/lib.rs'], from)
          if (p && (n > 1 || /^(?:crate|self|super)/.test(spec))) return one(p)
        }
        return []
      }
      case 'java': case 'kt': {
        if (/^\./.test(spec)) return one(this.exact(join(dir, spec)))
        const tail = spec.replace(/\./g, '/')
        return one(this.ending(tail, ['.java', '.kt', '.scala', '.groovy', '.dart'], from) || this.ending(tail.replace(/\/[^/]+$/, ''), ['.java', '.kt', '.scala'], from))
      }
      case 'c': return one(this.has(join(dir, spec)) ? join(dir, spec) : this.ending(spec, [''], from))
      case 'rb': return one(/^\./.test(spec) ? this.exact(join(dir, spec) + '.rb') : this.ending(spec, ['.rb'], from))
      case 'php': {
        if (/^\./.test(spec)) return one(this.exact(join(dir, spec)))
        const bits = spec.split('\\')
        for (let i = 0; i < Math.min(bits.length, 4); i++) {
          const p = this.ending(bits.slice(i).join('/'), ['.php'], from)
          if (p && (bits.length - i > 1 || bits.length === 1)) return one(p)
        }
        return []
      }
    }
    return []
  }

  private exact(p: string): string | null {
    if (this.has(p)) return p
    for (const e of JS) if (this.has(p + e)) return p + e
    const typed = p.replace(/\.(m|c)?js(x?)$/, '.$1ts$2')
    if (typed !== p) for (const q of [typed, typed.replace(/\.ts$/, '.tsx')]) if (this.has(q)) return q
    for (const e of INDEX) if (this.has(p + e)) return p + e
    return null
  }
}

function push(map: Map<string, string[]>, key: string, value: string): void {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const shared = (a: string, b: string): number => {
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  return i
}

export function join(dir: string, rest: string): string {
  const out = dir ? dir.split('/') : []
  for (const part of rest.split('/')) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return out.join('/')
}

export interface Graph { uses: string[][]; usedBy: string[][] }

/** Languages where files of one project use each other's names without an import that says which file. */
const BY_NAME = new Set(['go', 'cs', 'swift', 'java', 'kt', 'c', 'rb', 'php', 'rs'])
export const linksByName = (facts: Facts): boolean => BY_NAME.has(facts.lang)
