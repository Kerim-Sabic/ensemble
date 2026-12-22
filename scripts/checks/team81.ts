import type { Ctx } from './ctx'
import type { Account, AccentKey, Task } from '../../src/shared/types'
import { castOf, crosses, planStage, settleIn, tidy, wayBetween, type Box, type Plan } from '../../src/renderer/src/components/team/place'
import { tally } from '../../src/renderer/src/components/team/model'

// The Team stage (src/renderer/src/components/team/place.ts): where everyone stands and which way the lines
// run. Invented teams only, from nobody to two hundred, in windows from narrow to very wide.
export default async function team81Checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const acc = (id: string, by?: string, depth = 1, name = id): Account => ({ id, name, provider: 'claude', configDir: null, accent: 'blue' as AccentKey, model: null, effort: null, enabled: true, createdAt: 0, ...(by ? { spawned: { chatId: 'c', base: 'main', by, depth, at: 0 } } : {}) })
  const accounts = [acc('main'), acc('claude'), acc('hello'), acc('gpt')]
  const all = new Set(accounts.map((a) => a.id))
  const many = (n: number, kind: string, by: (i: number) => string, depth = 1): Account[] => Array.from({ length: n }, (_, i) => acc(`${kind}-${i}`, by(i), depth, `${kind} ${i + 1}`))
  const plan = (team: Account[], w: number, h: number, settled = new Set<string>()): Plan => planStage(castOf(team, 'main', settled, all), { width: w, height: h })
  const boxes = (p: Plan): (Box & { id: string })[] => [{ id: 'main', ...p.lead }, ...p.cards, ...p.panels.map((x) => ({ ...x, id: x.key })), ...p.folds.map((x) => ({ ...x, id: x.key }))]
  const faults = (p: Plan): string[] => {
    const out: string[] = []
    const bs = boxes(p)
    bs.forEach((a, i) => {
      if (a.x < 0 || a.x + a.w > p.width + 0.5) out.push(`${a.id} outside`)
      for (const b of bs.slice(i + 1)) if (Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.5 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.5) out.push(`${a.id} over ${b.id}`)
    })
    for (const [key, pts] of p.routes) {
      for (const b of bs) if (crosses(pts, b)) out.push(`line to ${key} through ${b.id}`)
      if (pts.some((q) => q.x < 2 || q.x > p.width - 2)) out.push(`line to ${key} outside`)
      if (pts.some((q, i) => i > 0 && Math.abs(q.x - pts[i - 1].x) > 0.5 && Math.abs(q.y - pts[i - 1].y) > 0.5)) out.push(`line to ${key} slants`)
    }
    for (const x of p.panels) for (const r of x.rows) if (r.x < 0 || r.x + r.w > x.w || r.y + r.h > x.h) out.push(`row ${r.id} outside its panel`)
    return out
  }

  const mixed = (n: number): Account[] => {
    const scouts = many(Math.ceil(n * 0.45), 'Scout', () => 'main')
    const builders = many(Math.ceil(n * 0.25), 'Builder', (i) => (i % 3 === 0 ? 'claude' : 'main'))
    const critics = many(Math.floor(n * 0.2), 'Critic', (i) => builders[i % Math.max(1, builders.length)]?.id || 'main', 2)
    const deep = many(Math.floor(n * 0.1), 'Checker', (i) => critics[i % Math.max(1, critics.length)]?.id || 'main', 3)
    return [...accounts, ...scouts, ...builders, ...critics, ...deep]
  }
  const bad: string[] = []
  let drawn = 0
  for (const n of [0, 1, 2, 3, 4, 5, 7, 9, 12, 16, 24, 40, 80, 200])
    for (const w of [320, 480, 700, 830, 1160, 1640, 2500])
      for (const h of [420, 780, 1300]) {
        const team = mixed(n)
        // As it starts, and with every third agent finished.
        for (const settled of [new Set<string>(), new Set(team.filter((a, i) => a.spawned && i % 3 === 0).map((a) => a.id))]) {
          const p = plan(team, w, h, settled)
          drawn++
          for (const f of faults(p)) bad.push(`${n} in ${w}x${h}: ${f}`)
        }
      }
  same(`team stage: in ${drawn} stages no card lies on another, none is cut off, and no line runs through a card or slants`, [...new Set(bad)].slice(0, 5), [])

  const seen = (team: Account[], settled = new Set<string>()): number => {
    const cast = castOf(team, 'main', settled, all)
    const p = planStage(cast, { width: 1160, height: 780 })
    return 1 + p.cards.length + p.panels.reduce((k, x) => k + x.rows.length + x.hidden, 0) + p.folds.reduce((k, x) => k + x.ids.length, 0) + p.panels.reduce((k, x) => k + x.done, 0) + cast.finished.length + cast.bench.length
  }
  const forty = mixed(40)
  same('team stage: everyone is somewhere, once: drawn, counted in a panel, folded or finished', [seen(mixed(3)), seen(mixed(12)), seen(forty), seen(forty, new Set(['Scout-1', 'Critic-2', 'Builder-1']))], [mixed(3).length, mixed(12).length, forty.length, forty.length])

  const twelve = mixed(8)
  const before = plan(twelve, 1160, 780)
  const after = plan([...twelve, acc('late', 'main', 1, 'Late idea')], 1160, 780)
  const lastRow = Math.max(...before.cards.filter((x) => x.kind === 'card').map((x) => x.y))
  const moved = before.cards.filter((x) => x.kind === 'card' && x.y < lastRow).filter((x) => Math.abs((after.cards.find((y) => y.id === x.id)?.x ?? -1) - x.x) > 0.5)
  same('team stage: someone joining moves nobody sideways but the last row', moved.map((x) => x.id), [])

  const tree = plan([...accounts, acc('a', 'claude', 1, 'Ada'), acc('b', 'a', 2, 'Bea'), acc('d', 'claude', 1, 'Dov')], 1160, 780)
  const box = (id: string): Box => tree.cards.find((x) => x.id === id) as Box
  check('team stage: helpers stand right under whoever started them, set in by one step for each level', box('a').y > box('claude').y && box('a').x > box('claude').x && box('b').x > box('a').x && box('b').y > box('a').y && box('d').y > box('b').y && box('d').x === box('a').x && box('a').x + box('a').w <= box('claude').x + box('claude').w + 0.5)

  const cast = castOf([...accounts, acc('a', 'claude'), acc('b', 'a', 2), acc('s', 'main')], 'main', new Set(['a', 's']), all)
  same('team stage: an agent that finished stays while one of its own still works; a finished one with nobody left goes below', [cast.onStage.map((a) => a.id).includes('a'), cast.finished.map((a) => a.id)], [true, ['s']])
  same('team stage: a finished helper folds under whoever started it while they are still here', [...castOf([...accounts, acc('a', 'claude')], 'main', new Set(['a']), all).folded].map(([k, v]) => [k, v.map((a) => a.id)]), [['claude', ['a']]])
  same('team stage: an account with nothing to do in this chat waits at the side, not among the work', castOf(accounts, 'main', new Set(), new Set(['main', 'claude'])).bench.map((a) => a.id), ['hello', 'gpt'])

  const way = wayBetween(tree, 'b', 'hello', 'main')
  const ends = [way[0], way[way.length - 1]]
  check('team stage: what passes between two agents follows the lines, from one card to the other', way.length > 2 && ends[0].x === box('b').x && ends[1].y === box('hello').y && way.every((q, i) => i === 0 || Math.abs(q.x - way[i - 1].x) < 0.5 || Math.abs(q.y - way[i - 1].y) < 0.5))
  same('team stage: the way back is the way there, turned round', wayBetween(tree, 'hello', 'b', 'main'), [...way].reverse())
  same('team stage: two in the same panel share a place, so nothing pretends to travel', wayBetween(plan(forty, 1160, 780), 'Scout-0', 'Scout-1', 'main'), [])
  same('team stage: a line never doubles back on itself', tidy([{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 5 }]), [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 5 }])

  const T = (status: Task['status']): Task => ({ id: status + Math.random(), chatId: 'c', title: '', brief: '', from: 'main', to: 'a', status, createdAt: 0 })
  same('team stage: progress counts tasks done out of tasks handed out, called-off ones left out', tally([T('done'), T('done'), T('running'), T('failed'), T('cancelled')], ['working', 'problem', 'free']), { tasks: 4, done: 2, working: 1, queued: 0, problem: 1 })
  // One finishes every `gap` ms: when does the first of them go down to the finished row?
  const goneAfter = (gap: number): number => {
    for (let t = 0; t < 60_000; t += gap) if (settleIn(t) <= gap) return t + settleIn(t)
    return Infinity
  }
  same('team stage: one that finishes is seen where it stood, and a team that always finishes something still clears', [settleIn(0), goneAfter(500), goneAfter(3000)], [3600, 8000, 8000])
  same('team stage: forty agents fit an ordinary window when it opens', plan(forty, 1160, 780).height <= 780, true)
}
