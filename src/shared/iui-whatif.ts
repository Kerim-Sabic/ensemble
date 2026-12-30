// What a calculator can say beyond its answers: what a change did to them, what each number would have to be for an
// answer to reach a target, and versions side by side. Pure functions only, checked by scripts/checks/live97.ts.
// A number the person typed is never changed or held back: past the end of a slider it counts as typed, and that is said.
import { asTyped, formatValue, runCalc, type CalcBlock, type CalcInput, type CalcOutput } from './iui'
import { calcText, inputShown } from './iui-live'

export type Numbers = Record<string, number>
/** What was typed, by input; an input left alone is not in it. */
export type Typed = Record<string, string>
/** One answer, and what it should come to, as typed. */
export interface Aim {
  at: number
  typed: string
}

export const startOf = (b: CalcBlock): Numbers => Object.fromEntries(b.inputs.map((i) => [i.name, i.default]))

/** The numbers as they stand. An empty field, or anything that is no number, is not one. */
export function numbersOf(b: CalcBlock, typed: Typed): Numbers {
  return Object.fromEntries(b.inputs.map((i) => [i.name, typed[i.name] == null ? i.default : typed[i.name].trim() === '' ? NaN : Number(typed[i.name])]))
}

/** Said when a number lies outside the range the calculator came with. It is a remark, not a refusal. */
export function outside(i: CalcInput, v: number): string | null {
  if (i.type === 'select' || !Number.isFinite(v)) return null
  const past = i.max != null && v > i.max ? i.max : i.min != null && v < i.min ? i.min : null
  if (past == null) return null
  return i.type === 'range' ? `Past the slider’s ${past === i.max ? 'end' : 'start'} at ${asTyped(past, i.unit)}. It counts as typed.` : `${past === i.max ? 'Above' : 'Below'} the ${asTyped(past, i.unit)} this was made for. It counts as typed.`
}

/**
 * How far an answer is from another: "€38.12 more", "2 points less". It is the difference between the two as they are
 * shown, so whoever takes one from the other gets the same. Null when there is nothing to tell apart.
 */
export function moved(o: CalcOutput, was: number, now: number): string | null {
  if (!Number.isFinite(was) || !Number.isFinite(now)) return null
  // Without the unit, which may hold a digit of its own ("kWh per 100 km").
  const bare = [was, now].map((v) => formatValue(v, o.format, undefined, o.digits).replace(/[^\d.-]/g, ''))
  const digits = Math.max(...bare.map((s) => (s.split('.')[1] || '').length))
  const by = Number((Number(bare[1]) - Number(bare[0])).toFixed(digits))
  if (!by) return null
  const how = by > 0 ? 'more' : 'less'
  // "2% more" would say something else.
  if (o.format === 'percent' || o.unit === '%') return `${formatValue(Math.abs(by), 'number', undefined, digits)} ${Math.abs(by) === 1 ? 'point' : 'points'} ${how}`
  return `${formatValue(Math.abs(by), o.format, o.unit, o.digits ?? (Math.abs(by) >= 1000 ? undefined : digits))} ${how}`
}

export interface Way {
  /** Which input. */
  input: number
  /** What it would have to be. Null: no value of it gets there by itself. */
  to: number | null
  /** Outside the range it came with. */
  beyond?: boolean
  /** What the answer comes to then, when that is not quite the target: half a guest cannot be invited, and a bigger hall gives more than was asked for. */
  gives?: number
}

const decimals = (typed: string): number => (/[.,](\d+)\s*$/.exec(typed.trim())?.[1] || '').length

/** Counted in whole ones: guests, copies, rooms. An amount of money or a percentage is not. */
const whole = (i: CalcInput): boolean => (i.step != null ? Number.isInteger(i.step) && Number.isInteger(i.min ?? 0) : !i.unit && Number.isInteger(i.default) && Math.abs(i.default) >= 2)

/**
 * What each input would have to be, on its own, for one answer to come to `target` as typed: "400" is met by anything
 * that rounds to 400, "2" for a price of 3.17 by what is as close as such a price is shown. It looks at the whole range
 * of an input and takes the place nearest to where it is now. Of a few fixed choices, where none comes to just that, it is
 * the closest one past it: enough for whoever wants at least that much, or at most. An input the answer does not depend on
 * is left out; one that cannot get there says so.
 */
export function waysTo(b: CalcBlock, values: Numbers, at: number, typed: string): Way[] {
  const target = Number(typed.replace(',', '.'))
  if (!typed.trim() || !Number.isFinite(target)) return []
  const size = Math.max(Math.abs(target), Math.abs(runCalc(b, values)[at]) || 0)
  const near = decimals(typed) ? 0.5 * 10 ** -decimals(typed) : Math.min(0.5, Math.max(1e-9, size * 0.00125))
  const ways: Way[] = []
  b.inputs.forEach((inp, input) => {
    const now = values[inp.name]
    const f = (x: number): number => runCalc(b, { ...values, [inp.name]: x })[at]
    if (inp.type === 'select') {
      const got = (inp.options || []).map((o) => ({ v: o.value, y: f(o.value) }))
      if (new Set(got.map((g) => g.y)).size < 2) return
      const hit = got.find((g) => g.v !== now && Math.abs(g.y - target) <= near)
      if (hit) return void ways.push({ input, to: hit.v })
      const from = f(now) - target
      const past = got.filter((g) => (g.y - target) * from < 0).sort((p, q) => Math.abs(p.y - target) - Math.abs(q.y - target))[0]
      return void ways.push(past ? { input, to: past.v, gives: past.y } : { input, to: null })
    }
    const base = Number.isFinite(now) ? now : inp.default
    const wide = Math.max(Math.abs(base), Math.abs(inp.default), 1) * 10
    const floor = inp.min ?? (inp.default >= 0 ? 0 : -wide)
    const own: [number, number] = [inp.min ?? floor, inp.max ?? Math.max(wide, floor + wide)]
    let found = search(f, target, own, base, near)
    // No end was given, so none is claimed: it goes on further out before it says that no number will do.
    for (let k = 10; inp.max == null && found.x == null && k <= FAR_OUT; k *= 10) found = search(f, target, [own[0], own[0] + (own[1] - own[0]) * k], base, near)
    const way = (x: number, range: [number, number], beyond?: boolean): void => {
      const v = rounded(f, x, target, near, inp, range)
      const to = whole(inp) && !Number.isInteger(v) ? Math.round(v) : v
      const gives = to === v ? undefined : f(to)
      ways.push({ input, to, ...(beyond ? { beyond } : {}), ...(gives == null || Math.abs(gives - target) <= near ? {} : { gives }) })
    }
    if (found.x != null) return way(found.x, [own[0], Math.max(own[1], found.x * 2)])
    // A slider's range is often only a convenient one: a little further is worth knowing, and said to be further.
    const reach = own[1] - own[0]
    let far = own
    let beyond = found
    for (let k = 4; inp.max != null && beyond.x == null && k <= FAR_OUT; k *= 10) {
      far = [inp.min != null && inp.min >= 0 ? Math.max(0, own[0] - reach * k) : own[0] - reach * k, inp.unit === '%' && own[1] <= 100 ? 100 : own[1] + reach * k]
      beyond = search(f, target, far, base, near)
    }
    if (beyond.x != null) return way(beyond.x, far, beyond.x < own[0] || beyond.x > own[1])
    if (found.depends || beyond.depends) ways.push({ input, to: null })
  })
  // What gets there comes first, then a choice that goes past it, then what lies outside the range.
  const rank = (w: Way): number => (w.to == null ? 3 : w.beyond ? 2 : w.gives != null && b.inputs[w.input].type === 'select' ? 1 : 0)
  return ways.sort((x, y) => rank(x) - rank(y) || x.input - y.input)
}

const STEPS = 96
/** How many times past what was given it still looks. */
const FAR_OUT = 10_000

/** Where a function meets a value, nearest to `now`: every crossing between neighbouring samples, closed in on. A jump over the value is not a meeting. */
function search(f: (x: number) => number, target: number, [lo, hi]: [number, number], now: number, near: number): { x: number | null; depends: boolean } {
  const xs = Array.from({ length: STEPS + 1 }, (_, i) => lo + ((hi - lo) * i) / STEPS)
  if (now > lo && now < hi) xs.push(now)
  xs.sort((a, b) => a - b)
  const ys = xs.map(f)
  const said = ys.filter(Number.isFinite)
  const depends = said.some((y) => Math.abs(y - said[0]) > 1e-9 * Math.max(1, Math.abs(said[0])))
  const hits: number[] = []
  for (let i = 0; i < xs.length; i++) {
    if (Math.abs(ys[i] - target) <= near * 1e-6) hits.push(xs[i])
    if (i === 0 || !Number.isFinite(ys[i]) || !Number.isFinite(ys[i - 1]) || (ys[i] - target) * (ys[i - 1] - target) >= 0) continue
    let [a, b, ya] = [xs[i - 1], xs[i], ys[i - 1]]
    for (let k = 0; k < 80; k++) {
      const m = (a + b) / 2
      const ym = f(m)
      if (!Number.isFinite(ym)) break
      if ((ym - target) * (ya - target) <= 0) b = m
      else [a, ya] = [m, ym]
    }
    const x = (a + b) / 2
    if (Math.abs(f(x) - target) <= near) hits.push(x)
  }
  hits.sort((p, q) => Math.abs(p - now) - Math.abs(q - now))
  return { x: depends && hits.length ? hits[0] : null, depends }
}

/** The roundest number that still gets there: on the input's own step if it can be, or else with as few digits as will do. */
function rounded(f: (x: number) => number, x: number, target: number, near: number, inp: CalcInput, [lo, hi]: [number, number]): number {
  const ok = (v: number): boolean => v >= lo && v <= hi && Math.abs(f(v) - target) <= near
  if (inp.step) {
    const from = inp.min ?? 0
    const on = Number((from + Math.round((x - from) / inp.step) * inp.step).toPrecision(12))
    if (ok(on)) return on
  }
  const size = Math.floor(Math.log10(Math.abs(x) || 1))
  for (let d = -size; d <= 8 - size; d++) {
    const v = Number((Math.round(x * 10 ** d) / 10 ** d).toPrecision(12))
    if (ok(v)) return v
  }
  return Number(x.toPrecision(12))
}

/** What sets a version apart from the calculator as it came: "Price €32,000, Years 7". */
export function versionName(b: CalcBlock, typed: Typed): string {
  const v = numbersOf(b, typed)
  const parts = b.inputs.filter((i) => typed[i.name] != null && v[i.name] !== i.default).map((i) => `${i.label} ${inputShown(i, v[i.name])}`)
  return parts.join(', ')
}

export const sameNumbers = (b: CalcBlock, a: Typed, c: Typed): boolean => {
  const [x, y] = [numbersOf(b, a), numbersOf(b, c)]
  return b.inputs.every((i) => Object.is(x[i.name], y[i.name]))
}

/** The calculator as it stands, for the message box, with what lies outside its range, what it should come to and the versions it was held against. */
export function numbersText(b: CalcBlock, typed: Typed, versions: readonly Typed[] = [], aim?: Aim): string {
  const values = numbersOf(b, typed)
  const beyond = b.inputs.filter((i) => outside(i, values[i.name])).map((i) => `${i.label} is outside the range you gave (${[i.min, i.max].map((v) => (v == null ? '' : asTyped(v, i.unit))).filter(Boolean).join(' to ')}).`)
  const others = versions.length ? [{}, ...versions].filter((v, i, all) => !sameNumbers(b, v, typed) && all.findIndex((x) => sameNumbers(b, x, v)) === i) : []
  const out = aim && b.outputs[aim.at]
  const goal = out && aim.typed.trim() && Number.isFinite(Number(aim.typed)) ? `What I am aiming for: ${out.label} ${formatValue(Number(aim.typed), out.format, out.unit, out.digits)}.` : ''
  const line = (v: Typed): string => {
    const r = runCalc(b, numbersOf(b, v))
    return `- ${versionName(b, v) || 'Your first numbers'}: ${b.outputs.map((o, k) => `${o.label} ${formatValue(r[k], o.format, o.unit, o.digits)}`).join(', ')}`
  }
  return [calcText(b, values), beyond.join('\n'), goal, others.length ? `What I compared it with:\n${others.map(line).join('\n')}` : ''].filter(Boolean).join('\n\n')
}
