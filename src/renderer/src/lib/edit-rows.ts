// An edit line by line, the way a person would make it: what stays is plain, and only what goes and what comes is
// marked. While a model is still writing the new text, the old lines it has not come to yet stay where they are.
// Pure, so scripts/checks/scene90.ts can check it.

export interface EditRow {
  /** '' stays, '-' goes, '+' comes, '@' stands for lines left out. */
  sign: '' | '-' | '+' | '@'
  text: string
  /** Where the model is writing. */
  here?: boolean
  /** Old text the writing has not come to yet. */
  ahead?: boolean
}

/** More than this to compare, and the whole of it counts as changed. */
const MOST = 1_000_000

const linesOf = (t: string): string[] => (t ? t.replace(/\r?\n$/, '').split(/\r?\n/) : [])
const all = (sign: EditRow['sign'], lines: string[]): EditRow[] => lines.map((text) => ({ sign, text }))

/** What a finished edit changed: lines both texts have, in the same order, are not a change. */
export function editRows(old: string, next: string): EditRow[] {
  const a = linesOf(old)
  const b = linesOf(next)
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let e = 0
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++
  const go = a.slice(s, a.length - e)
  const come = b.slice(s, b.length - e)
  const out = all('', a.slice(0, s))
  const w = come.length + 1
  if (!go.length || !come.length || go.length * come.length > MOST) out.push(...all('-', go), ...all('+', come))
  else {
    // The longest run of lines both have; then a walk along it.
    const both = new Uint32Array((go.length + 1) * w)
    for (let i = go.length - 1; i >= 0; i--) for (let j = come.length - 1; j >= 0; j--) both[i * w + j] = go[i] === come[j] ? both[(i + 1) * w + j + 1] + 1 : Math.max(both[(i + 1) * w + j], both[i * w + j + 1])
    let i = 0
    let j = 0
    let fresh: EditRow[] = []
    while (i < go.length || j < come.length) {
      if (i < go.length && j < come.length && go[i] === come[j]) {
        out.push(...fresh, { sign: '', text: go[i] })
        fresh = []
        i++
        j++
      } else if (j >= come.length || (i < go.length && both[(i + 1) * w + j] >= both[i * w + j + 1])) out.push({ sign: '-', text: go[i++] })
      else fresh.push({ sign: '+', text: come[j++] })
    }
    out.push(...fresh)
  }
  return [...out, ...all('', a.slice(a.length - e))]
}

/** Long stretches that stay the same are left out, but for a few lines around each change. */
export function foldRows(rows: EditRow[], around = 3): EditRow[] {
  const keep = new Uint8Array(rows.length)
  rows.forEach((r, i) => {
    if (r.sign) keep.fill(1, Math.max(0, i - around), i + around + 1)
  })
  const out: EditRow[] = []
  for (let i = 0; i < rows.length; ) {
    let to = i
    while (to < rows.length && !keep[to]) to++
    // One line left out would take as much room as the line itself.
    if (to - i > 1) out.push({ sign: '@', text: `${to - i} lines the same` })
    else if (to > i) out.push(rows[i])
    if (to < rows.length) out.push(rows[to])
    i = to + 1
  }
  return out
}

/** The same line written anew: it begins as the old one does. */
function rewrites(line: string, old: string | undefined): boolean {
  const a = line.trim()
  const b = (old || '').trim()
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n >= 4
}

/** An edit while it is being written: `old` is what the model takes, `next` what it has written of the new text. */
export function editSoFar(old: string, next: string): EditRow[] {
  const a = linesOf(old)
  if (!next) return a.map((text, k): EditRow => ({ sign: '', text, ...(k === a.length - 1 ? { here: true } : {}) }))
  const lines = next.split(/\r?\n/)
  const tip = lines.pop() || ''
  const out: EditRow[] = []
  let i = 0
  let go: string[] = []
  let come: string[] = []
  const settle = (): void => {
    out.push(...all('-', go), ...all('+', come))
    go = []
    come = []
  }
  const take = (line: string): void => {
    if (rewrites(line, a[i])) go.push(a[i++])
    come.push(line)
  }
  for (const line of lines) {
    // A bracket or an empty line is found everywhere, so it only counts where the writing is.
    const at = a[i] === line ? i : /[\p{L}\p{N}]/u.test(line) ? a.indexOf(line, i) : -1
    if (at < 0) take(line)
    else {
      go.push(...a.slice(i, at))
      settle()
      out.push({ sign: '', text: line })
      i = at + 1
    }
  }
  if (tip && a[i]?.startsWith(tip)) {
    settle()
    out.push({ sign: '', text: a[i++], here: true })
  } else {
    if (tip) take(tip)
    settle()
    if (out.length) out[out.length - 1].here = true
  }
  return [...out, ...a.slice(i).map((text): EditRow => ({ sign: '', text, ahead: true }))]
}

export function countRows(rows: EditRow[]): { plus: number; minus: number } {
  let plus = 0
  let minus = 0
  for (const r of rows) {
    if (r.sign === '+') plus++
    else if (r.sign === '-') minus++
  }
  return { plus, minus }
}
