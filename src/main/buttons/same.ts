// Does a button repeat the first job? Before anything is kept, it runs with what the first job had, and its results
// are held against the ones that are already there. Wording may differ where a model writes; the numbers may not.
import fs from 'node:fs'
import path from 'node:path'
import { numbersIn, visible } from '../../shared/button'

const TEXT = /\.(html?|md|txt|csv|tsv|json|xml|svg|rtf|ya?ml)$/i
const BAD = /\bundefined\b|\bNaN\b|\[object Object\]|\{\{\s*\w+\s*\}\}|\$\{\w+\}/

/** A page with a hole in it: what a script leaves where a value was missing. Null when there is none. */
export function hole(file: string): string | null {
  if (!TEXT.test(file)) return null
  return BAD.exec(visible(fs.readFileSync(file, 'utf8')))?.[0] ?? null
}

/** What the button's results lack against the first ones, in words the agent can act on. Empty: the same. */
export function differences(first: { rel: string; at: string }[], now: { rel: string; at: string }[], worded: boolean): string[] {
  const out: string[] = []
  const norm = (p: string): string => p.replace(/\\/g, '/').toLowerCase()
  for (const f of first) {
    const n = now.find((x) => norm(x.rel) === norm(f.rel)) || (first.length === 1 && now.length === 1 ? now[0] : undefined)
    if (!n) {
      out.push(`${f.rel} was made the first time and is not there now.`)
      continue
    }
    if (norm(n.rel) !== norm(f.rel)) out.push(`The first result was ${f.rel}, now it is ${n.rel}.`)
    if (!TEXT.test(f.rel)) {
      const [a, b] = [fs.statSync(f.at).size, fs.statSync(n.at).size]
      if (Math.abs(a - b) > 0.5 * Math.max(a, b)) out.push(`${f.rel} had ${a} bytes, now it has ${b}.`)
      continue
    }
    const [a, b] = [f, n].map((x) => visible(fs.readFileSync(x.at, 'utf8')))
    const have = new Set(numbersIn(b))
    const numbers = [...new Set(numbersIn(a))]
    const lost = numbers.filter((x) => !have.has(x))
    if (lost.length > (worded ? Math.max(3, numbers.length * 0.25) : numbers.length * 0.02)) out.push(`${f.rel}: these numbers of the first result are missing now: ${lost.slice(0, 12).join(', ')}.`)
    const words = (t: string): Set<string> => new Set(t.toLowerCase().match(/\p{L}{4,}/gu) || [])
    const [wa, wb] = [words(a), words(b)]
    const kept = [...wa].filter((w) => wb.has(w)).length / Math.max(1, wa.size)
    if (kept < (worded ? 0.4 : 0.85)) out.push(`${f.rel}: much of its text is missing now, for example: ${[...wa].filter((w) => !wb.has(w)).slice(0, 12).join(', ')}.`)
  }
  return out
}

/** Every file under a folder, as paths from it. Links are not followed. */
export function filesUnder(root: string, max = 2000): string[] {
  const out: string[] = []
  const walk = (dir: string): void => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      if (out.length >= max) return
      const at = path.join(dir, d.name)
      if (d.isDirectory()) walk(at)
      else if (d.isFile()) out.push(path.relative(root, at))
    }
  }
  if (fs.existsSync(root)) walk(root)
  return out.sort()
}
