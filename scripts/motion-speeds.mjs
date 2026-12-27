// Three speeds of motion instead of 45 (10.0). `node scripts/motion-speeds.mjs` puts every short transition and
// entrance in the window on one of them, and changes nothing the second time. `--list` only says what is left.
//   quick    an answer to the hand: hover, press, a colour that changes
//   move     something opens, closes or goes to another place
//   arrive   something new comes: a page, a result
// Not touched: what goes on without end (a light, a spinner), what takes longer than a move (a gauge that fills, a wash
// that fades), and the films in FILMS, which are told in their own time.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SPEEDS = { quick: 0.12, move: 0.2, arrive: 0.34 }
/** Longer than this it is not a move any more. */
const LONGEST = 0.6
export const FILMS = ['components/whatsnew/', 'components/first/', 'components/cortex/live-study.css', 'components/ultra/', 'components/studio/']
/** Being rebuilt by somebody else right now. Taken out of here, and run once, when that is merged. */
export const LATER = ['components/iui/']

const name = (s) => (s <= 0.16 ? 'quick' : s <= 0.26 ? 'move' : 'arrive')

/** The parts of a value, at the commas that are not inside brackets. */
function parts(value) {
  const out = ['']
  let deep = 0
  for (const c of value) {
    if (c === '(') deep++
    if (c === ')') deep--
    if (c === ',' && !deep) out.push('')
    else out[out.length - 1] += c
  }
  return out
}

/** One transition or animation: its duration is the first time in it, a second one is a delay and stays. */
function part(text, only) {
  if ((!only && /\binfinite\b/.test(text)) || /var\(--(?:quick|move|arrive)\)/.test(text)) return text
  let deep = 0
  for (const m of text.matchAll(/[()]|(?<![\w.-])(\d*\.?\d+)(ms|s)\b/g)) {
    if (m[0] === '(') deep++
    else if (m[0] === ')') deep--
    else if (!deep) {
      const s = Number(m[1]) / (m[2] === 'ms' ? 1000 : 1)
      return s < 0.05 || s > LONGEST ? text : `${text.slice(0, m.index)}var(--${name(s)})${text.slice(m.index + m[0].length)}`
    }
  }
  return text
}

export const css = (text) => text.replace(/((?:^|[{;\s])(?:-webkit-)?(?:transition|animation|--animate-[\w-]+)(-duration)?\s*:\s*)([^;{}]+)/g, (_all, head, only, value) => head + parts(value).map((p) => part(p, !!only)).join(','))

/** The same in what a component moves by itself (motion/react). */
export function tsx(text) {
  const used = new Set()
  let out = text.replace(/(\btransition(?:=\{\{|: \{)[^{}]*?\bduration: )((?:[\w.]+ \? 0 : )?)(\d*\.?\d+)(?=[ ,}])/g, (all, head, when, n) => {
    const s = Number(n)
    if (s < 0.05 || s > LONGEST) return all
    const word = name(s).toUpperCase()
    used.add(word)
    return `${head}${when}${word}`
  })
  if (!used.size) return out
  const has = /import \{([^}]*)\} from '@\/lib\/motion'\r?\n/.exec(out)
  const nl = out.includes('\r\n') ? '\r\n' : '\n'
  const line = (names) => `import { ${[...names].sort().join(', ')} } from '@/lib/motion'${nl}`
  if (has) out = out.replace(has[0], line(new Set([...has[1].split(',').map((x) => x.trim()).filter(Boolean), ...used])))
  else {
    const at = [...out.matchAll(/^import [^\n]*from '[^']+'\r?\n/gm)].at(-1)
    out = out.slice(0, at.index + at[0].length) + line(used) + out.slice(at.index + at[0].length)
  }
  return out
}

export function files(root) {
  return fs.readdirSync(root, { recursive: true }).map((f) => String(f).replace(/\\/g, '/')).filter((f) => /\.(css|tsx)$/.test(f) && ![...FILMS, ...LATER].some((x) => f.startsWith(x)))
}

/** The files with a short move that is on none of the three speeds. */
export function left(root) {
  return files(root).filter((f) => {
    const text = fs.readFileSync(path.join(root, f), 'utf8')
    return (f.endsWith('.css') ? css : tsx)(text) !== text
  })
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer', 'src')
  const todo = left(root)
  if (process.argv.includes('--list')) console.log(todo.length ? todo.join('\n') : 'Every short move is on one of the three speeds.')
  else {
    for (const f of todo) {
      const p = path.join(root, f)
      fs.writeFileSync(p, (f.endsWith('.css') ? css : tsx)(fs.readFileSync(p, 'utf8')))
    }
    console.log(`${todo.length} files changed`)
  }
}
