import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { serveSite, type Site } from '../../src/main/preview/site'
import { Undo } from '../../src/main/undo'
import { Engine, KEEP_MS } from '../../src/main/undo/engine'
import { outsideOf } from '../../src/main/undo/outside'
import type { Work } from '../../src/main/undo/record'
import { sha } from '../../src/main/undo/store'
import { SLACK_MS } from '../../src/main/undo/take'
import { doneWords, momentBefore, planWords, wentBackNote, type Moment, type TimePlan, type Timeline } from '../../src/shared/time'
import { blocksOf, linesOf } from '../../src/renderer/src/components/time/blocks'
import type { Ctx } from './ctx'

// One line of time (10.0): every moment can be gone back to, byte for byte, and gone back on. What the person wrote
// is never touched, nothing is lost by a stop in the middle, and what stays is said. Throwaway folders only.

/** `order`: only the long run of random work, which has a process of its own. */
export default async function (c: Ctx, part: 'moments' | 'order' = 'moments'): Promise<void> {
  const { check, same } = c
  const made: string[] = []
  const temp = (name: string): string => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `ens-time-${name}-`)))
    made.push(dir)
    return dir
  }
  const put = (root: string, rel: string, body: string | Buffer): void => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true })
    fs.writeFileSync(path.join(root, rel), body)
  }
  const git = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const rest = (ms = SLACK_MS * 2): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms) }
  const folder = (name: string, files: Record<string, string | Buffer>): string => {
    const root = temp(name)
    for (const [p, body] of Object.entries(files)) put(root, p, body)
    rest()
    return root
  }
  const all = (root: string): Record<string, string> => {
    const out: Record<string, string> = {}
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
        const rel = dir ? `${dir}/${e.name}` : e.name
        if (e.name === '.git' || e.isSymbolicLink()) continue
        if (e.isDirectory()) walk(rel)
        else out[rel] = fs.readFileSync(path.join(root, rel)).toString('base64')
      }
    }
    if (fs.existsSync(root)) walk('')
    return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
  }
  const engineIn = (name: string, more: { hook?: (s: string) => void; cap?: number } = {}): Engine => {
    const data = temp(`data-${name}`)
    return new Engine({ dir: path.join(data, 'undo'), data, ...more })
  }
  const idOf = (full: string): string | null => { try { return sha(fs.readFileSync(full)) } catch { return null } }
  let n = 0
  /** A request under way. `does` is one step of the team, seen as the app sees it: before, after, whose. */
  const begin = async (engine: Engine, chatId: string, root: string, row = `row${n + 1}`) => {
    const reqId = `req${++n}`
    rest(SLACK_MS + 5)
    await engine.open({ chatId, reqId, root, row, at: Date.now(), carry: false })
    const work: Work[] = []
    rest(2)
    return {
      reqId,
      does(files: Record<string, string | Buffer | null>, how: 'edit' | 'unnamed' = 'edit') {
        const start = Date.now()
        const seen = Object.entries(files).map(([rel, body]) => {
          const full = path.join(root, rel)
          const from = idOf(full)
          if (body === null) fs.rmSync(full, { force: true })
          else put(root, rel, body)
          return { path: full, from, to: idOf(full), sure: true }
        })
        work.push(how === 'edit' ? { agent: 'Ana', kind: 'edit', paths: Object.keys(files), start, end: Date.now(), saw: { seen, gone: [], names: [] } } : { agent: 'Ana', kind: 'command', command: 'node build.js', start, end: Date.now() })
      },
      mark: (task: string) => engine.mark({ chatId, reqId, at: Date.now(), task }),
      end: async () => { await engine.close({ chatId, work, others: [], shared: false, turnIds: [`turn-${reqId}`] }); return reqId },
    }
  }
  const request = async (engine: Engine, chatId: string, root: string, files: Record<string, string | Buffer | null>, how?: 'edit' | 'unnamed'): Promise<string> => {
    const r = await begin(engine, chatId, root)
    r.does(files, how)
    return r.end()
  }
  const kinds = (engine: Engine, chat: string): string[] => engine.line(chat).moments.map((m) => m.kind + (m.aside ? '-' : ''))

  try {
    // ───────────── anything in any order ─────────────
    if (part === 'order') {
      let seed = 20261227
      const rnd = (k: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k }
      const wrong: string[] = []
      let goes = 0
      let clean = 0
      for (let run = 0; run < 12; run++) {
        const names = ['a.txt', 'b.txt', 'd/c.txt', 'd/e.txt', 'f/g/h.txt']
        const root = folder(`mix${run}`, { 'a.txt': 'a0', 'd/c.txt': 'c0' })
        const engine = engineIn(`mix${run}`)
        const at = new Map<string, Record<string, string>>()
        /** What the person last wrote: file → bytes, until the team writes there again. */
        const mine = new Map<string, string | undefined>()
        let edited = false
        const plain = run % 3 === 0
        let k = 0
        for (let step = 0; step < 14; step++) {
          const what = rnd(10)
          if (what < 5) {
            const before = all(root)
            const r = await begin(engine, 'x', root)
            for (let j = 0; j <= rnd(3); j++) {
              const f = names[rnd(names.length)]
              r.does({ [f]: rnd(4) ? `team ${run}.${++k}` : null })
              mine.delete(f)
              if (rnd(2)) { const news = await r.mark(`t${k}`); if (news) at.set(`${r.reqId}~?${k}`, all(root)) }
            }
            await r.end()
            const line = engine.line('x')
            if (!at.size) at.set(line.moments[0]?.id || '', before)
            if (line.moments.some((m) => m.id === r.reqId)) at.set(r.reqId, all(root))
            for (const m of line.moments) if (m.kind === 'part' && m.id.startsWith(`${r.reqId}~`) && !at.has(m.id)) at.set(m.id, at.get(`${r.reqId}~?${m.task!.slice(1)}`)!)
            rest(SLACK_MS + 5)
          } else if (what < 7 && !plain) {
            const f = names[rnd(names.length)]
            put(root, f, `mine ${++k}`)
            mine.set(f, Buffer.from(`mine ${k}`).toString('base64'))
            edited = true
            rest(SLACK_MS + 5)
          } else {
            const moments = engine.line('x').moments
            if (!moments.length) continue
            const m = moments[rnd(moments.length)]
            const before = all(root)
            const plan = engine.plan('x', m.id)
            const r = engine.go('x', m.id, true)
            const now = all(root)
            goes++
            for (const [f, body] of mine) if (now[f] !== body) wrong.push(`run ${run} step ${step}: the person’s ${f} was changed`)
            for (const f of plan.files) if (f.stays && f.stays !== 'maybe' && now[f.path] !== before[f.path]) wrong.push(`run ${run} step ${step}: ${f.path} was to stay`)
            for (const f of new Set([...Object.keys(now), ...Object.keys(before)])) if (now[f] !== before[f] && !r.done.includes(f)) wrong.push(`run ${run} step ${step}: ${f} changed unsaid`)
            const want = at.get(m.id)
            if (!edited && want) { clean++; if (JSON.stringify(now) !== JSON.stringify(want)) wrong.push(`run ${run} step ${step}: not as at ${m.id}`) }
            if (r.ok && r.from && r.done.length) {
              // And at once back again.
              engine.go('x', r.from, true)
              if (JSON.stringify(all(root)) !== JSON.stringify(before)) { if (!edited) wrong.push(`run ${run} step ${step}: no way back from going back`) }
              for (const [f, body] of mine) if (all(root)[f] !== body) wrong.push(`run ${run} step ${step}: the person’s ${f} was changed on the way back`)
            }
          }
        }
      }
      check('any order: enough was tried', goes >= 25 && clean >= 8, `${goes} ${clean}`)
      same('any order: the person’s words are never touched, every change is said, and without them each moment is exact', wrong, [])
      return
    }

    // ───────────── a page made in three requests, one of them by two people ─────────────
    {
      const root = folder('page', { 'notes.txt': 'mine\n', 'img/a.bin': Buffer.from([0, 1, 255]) })
      const engine = engineIn('page')
      const at: Record<string, Record<string, string>> = { start: all(root) }
      const one = await begin(engine, 'p', root, 'u1')
      one.does({ 'index.html': '<h1>Rough</h1>\n' })
      same('moments: files as at the last moment make no new one', [await one.mark('t1'), await one.mark('t1')], [true, false])
      at.rough = all(root)
      one.does({ 'index.html': '<h1>Bakery</h1><p>3</p>\n', 'css/site.css': 'h1{}\n', 'tmp.txt': 'x' })
      await one.mark('t2')
      one.does({ 'tmp.txt': null })
      at.prices = all(root)
      one.does({ 'index.html': '<h1>Bakery</h1><p>3</p><img>\n' })
      await one.mark('t3')
      const r1 = await one.end()
      at.page = all(root)
      rest()
      const r2 = await request(engine, 'p', root, { 'css/site.css': 'h1{color:#222}\n', 'img/a.bin': Buffer.from([7, 0, 7]) })
      at.dark = all(root)
      const r3 = await request(engine, 'p', root, { 'index.html': null, 'home/index.html': '<h1>Moved</h1>\n', 'css/site.css': 'h1{color:red}\n' })
      at.moved = all(root)
      const line = engine.line('p')
      same('moments: the start, each finished piece, and each request; one that ends like the last piece counts once', line.moments.map((m) => [m.kind, m.task || m.row || '']), [['start', ''], ['part', 't1'], ['part', 't2'], ['asked', 'u1'], ['asked', 'row2'], ['asked', 'row3']])
      same('moments: things are at the last one', line.here, r3)
      const id = { start: line.moments[0].id, rough: line.moments[1].id, prices: line.moments[2].id, page: r1, dark: r2, moved: r3 }
      const bad: string[] = []
      // Every way from every moment to every other one.
      const names = Object.keys(id) as (keyof typeof id)[]
      for (const from of names) for (const to of names) {
        if (engine.line('p').here !== id[from]) engine.go('p', id[from], false)
        const before = all(root)
        if (JSON.stringify(before) !== JSON.stringify(at[from])) bad.push(`at ${from}`)
        if (from === to) continue
        const r = engine.go('p', id[to], false)
        if (!r.ok || r.left.length || JSON.stringify(all(root)) !== JSON.stringify(at[to]) || engine.line('p').here !== id[to]) bad.push(`${from} → ${to}: ${r.error || JSON.stringify(r.left)}`)
      }
      same('going back: from each moment to each other one, every file is exactly as it was', bad, [])
      check('going back: the empty folders made since go too', (engine.go('p', id.start, false), !fs.existsSync(path.join(root, 'home')) && !fs.existsSync(path.join(root, 'css')) && fs.existsSync(path.join(root, 'img'))))
      same('going back: what came after is kept, set aside, and the line knows where it was', [kinds(engine, 'p'), !!engine.line('p').back], [['start', 'part-', 'part-', 'asked-', 'asked-', 'asked-'], true])
      same('going back: the old lists hold requests only', engine.list('p').map((r) => r.id), [r3, r2, r1])
      same('going back: there already', engine.go('p', id.start, false), { ok: false, error: 'Everything is as it was then already.', done: [], left: [] })
      engine.go('p', id.rough, false)
      const r4 = await request(engine, 'p', root, { 'index.html': '<h1>Other way</h1>\n' })
      at.other = all(root)
      same('another way from there: the moments left behind stand aside', [kinds(engine, 'p'), engine.line('p').here, engine.line('p').back], [['start', 'part', 'part-', 'asked-', 'asked-', 'asked-', 'asked'], r4, undefined])
      engine.go('p', id.dark, false)
      same('another way from there: and are still reached', all(root), at.dark)
      engine.go('p', r4, false)
      same('another way from there: as is the new one', all(root), at.other)
      same('a moment that is not there', engine.go('p', 'nope', false).error, 'The copies of this moment were cleared.')
    }

    // ───────────── what the person wrote ─────────────
    {
      const root = folder('own', { 'a.txt': 'a\n', 'b.txt': 'b\n', 'c.txt': 'c\n', 'own.txt': 'own\n' })
      const engine = engineIn('own')
      const r1 = await request(engine, 'o', root, { 'a.txt': 'a1\n', 'b.txt': 'b1\n', 'c.txt': 'c1\n', 'new.txt': 'n1\n' })
      put(root, 'b.txt', 'b1 and mine\n')
      put(root, 'own.txt', 'own, changed\n')
      rest()
      await request(engine, 'o', root, { 'a.txt': 'a2\n', 'b.txt': 'b2 with mine\n' })
      put(root, 'c.txt', 'c, by hand\n')
      put(root, 'fresh.txt', 'mine too\n')
      const start = engine.line('o').moments[0].id
      const plan = engine.plan('o', start)
      same('the person’s: the plan says what stays and what goes', plan.files, [{ path: 'a.txt', does: 'change' }, { path: 'b.txt', does: 'change', stays: 'yours' }, { path: 'c.txt', does: 'change', stays: 'yours' }, { path: 'new.txt', does: 'remove' }])
      const r = engine.go('o', start, true)
      same('the person’s: edits after, between and beside the work all stay, even when everything doubtful is asked for', all(root), all(folder('own-want', { 'a.txt': 'a\n', 'b.txt': 'b2 with mine\n', 'c.txt': 'c, by hand\n', 'own.txt': 'own, changed\n', 'fresh.txt': 'mine too\n' })))
      same('the person’s: and that is said', r.left.map((l) => l.path), ['b.txt', 'c.txt'])
      engine.go('o', r1, false)
      // b.txt holds the person's line in both: only what the second request made of it goes.
      same('the person’s: going forward leaves them too', ['a.txt', 'b.txt', 'c.txt', 'own.txt', 'fresh.txt'].map((f) => fs.readFileSync(path.join(root, f), 'utf8')), ['a1\n', 'b1 and mine\n', 'c, by hand\n', 'own, changed\n', 'mine too\n'])
    }

    // ───────────── what may be the person's ─────────────
    {
      const root = folder('maybe', { 'a.txt': 'a\n', 'out.txt': 'old\n' })
      const engine = engineIn('maybe')
      const r = await begin(engine, 'm', root)
      r.does({ 'a.txt': 'a1\n' })
      r.does({ 'out.txt': 'built\n' }, 'unnamed')
      await r.end()
      const start = engine.line('m').moments[0].id
      same('may be yours: it is asked about', engine.plan('m', start).files, [{ path: 'a.txt', does: 'change' }, { path: 'out.txt', does: 'change', stays: 'maybe' }])
      same('may be yours: left alone unless asked for', [engine.go('m', start, false).done, fs.readFileSync(path.join(root, 'out.txt'), 'utf8')], [['a.txt'], 'built\n'])
      same('may be yours: asked for later, it goes back as well', [engine.go('m', start, true).done, fs.readFileSync(path.join(root, 'out.txt'), 'utf8')], [['out.txt'], 'old\n'])
      engine.go('m', r.reqId, false)
      same('may be yours: and all of it comes back', all(root), all(folder('maybe-want', { 'a.txt': 'a1\n', 'out.txt': 'built\n' })))
    }

    // ───────────── names that change places ─────────────
    {
      const root = folder('swap', { 'thing': 'a file\n', 'box/in.txt': 'in\n', 'Case.txt': 'case\n', 'src/m.txt': 'moved\n' })
      const engine = engineIn('swap')
      const before = all(root)
      const r1 = await request(engine, 's', root, { 'thing': null, 'src/m.txt': null, 'm2.txt': 'moved\n' })
      fs.rmSync(path.join(root, 'box/in.txt'))
      fs.rmdirSync(path.join(root, 'box'))
      put(root, 'box/in.txt', 'in\n')
      rest()
      const two = await begin(engine, 's', root)
      two.does({ 'thing/part.txt': 'now a folder\n', 'box/in.txt': null })
      fs.rmdirSync(path.join(root, 'box'))
      two.does({ 'box': 'now a file\n', 'Case.txt': null })
      two.does({ 'case.txt': 'case\n' })
      await two.end()
      const after = all(root)
      const start = engine.line('s').moments[0].id
      engine.go('s', start, true)
      same('files, folders and capitals trade places: back', all(root), before)
      engine.go('s', two.reqId, true)
      same('files, folders and capitals trade places: and forward', all(root), after)
      engine.go('s', r1, true)
      check('a moved file is never nowhere', fs.existsSync(path.join(root, 'm2.txt')) !== fs.existsSync(path.join(root, 'src/m.txt')))
    }

    // ───────────── stopped at every step ─────────────
    {
      const make = async (name: string) => {
        const root = folder(name, { 'a.txt': 'a\n', 'gone.txt': 'gone\n', 'thing': 'file\n', 'src/m.txt': 'm\n' })
        const steps: string[] = []
        let stop = -1
        let on = false
        const engine = engineIn(name, { hook: (s) => { if (on && steps.push(s) - 1 === stop) throw new Error('stopped here') } })
        const before = all(root)
        await request(engine, 'k', root, { 'a.txt': 'a1\n', 'thing': null, 'src/m.txt': null, 'm2.txt': 'm\n' })
        const r2 = await request(engine, 'k', root, { 'a.txt': 'a2\n', 'gone.txt': null, 'thing/t.txt': 't\n', 'new/n.txt': 'n\n' })
        return { root, engine, steps, before, after: all(root), r2, start: engine.line('k').moments[0].id, arm: (k: number) => { on = true; stop = k; steps.length = 0 }, off: () => { on = false } }
      }
      const first = await make('steps')
      first.arm(-1)
      first.engine.go('k', first.start, false)
      const count = first.steps.length
      const wrong: string[] = []
      for (let k = 0; k < count; k++) {
        const t = await make(`stop${k}`)
        t.arm(k)
        let threw = false
        try { t.engine.go('k', t.start, false) } catch { threw = true }
        t.off()
        const again = new Engine({ dir: t.engine.store.dir, data: path.dirname(t.engine.store.dir) })
        const said = again.finish()
        // Before the journal is written nothing has begun; after it, the next start brings it to its end.
        if (JSON.stringify(all(t.root)) !== JSON.stringify(t.before)) wrong.push(`${k} ${t.steps.at(-1)}: not finished`)
        if (!threw) wrong.push(`${k}: not stopped`)
        if (again.line('k').here !== t.start) wrong.push(`${k} ${t.steps.at(-1)}: the line is not there`)
        if (said && said.to !== t.start) wrong.push(`${k}: ${JSON.stringify(said)}`)
        again.finish()
        if (!again.go('k', t.r2, false).ok || JSON.stringify(all(t.root)) !== JSON.stringify(t.after)) wrong.push(`${k} ${t.steps.at(-1)}: no way forward`)
        if (fs.readdirSync(t.root).some((f) => f.startsWith('.~'))) wrong.push(`${k}: something is left lying`)
      }
      check('stopped: at each step of going back in turn', count >= 12, String(count))
      same('stopped: the next start finishes it, the line knows, and there is a way forward', wrong, [])
    }

    // ───────────── the system refuses, once at each file operation ─────────────
    {
      const wrong: string[] = []
      let runs = 0
      const box = fs as unknown as Record<string, (...a: unknown[]) => unknown>
      const root = folder('refused', { 'a.txt': 'a\n', 'gone.txt': 'gone\n', 'thing': 'file\n' })
      const engine = engineIn('refused')
      const before = all(root)
      await request(engine, 'e', root, { 'a.txt': 'a1\n', 'thing': null })
      const r2 = await request(engine, 'e', root, { 'a.txt': 'a2\n', 'gone.txt': null, 'new/n.txt': 'n\n', 'thing/t.txt': 't\n' })
      const after = all(root)
      const start = engine.line('e').moments[0].id
      const file = path.join(engine.store.dir, 'chats', 'e.json')
      const recs = fs.readFileSync(file)
      for (const op of ['renameSync', 'unlinkSync', 'rmdirSync', 'mkdirSync', 'openSync']) for (let at = 0; at < 40; at++) {
        const real = box[op]
        let seen = 0
        let hit = false
        box[op] = (...a: unknown[]) => {
          if (String(a[0]).startsWith(root) && !(op === 'openSync' && a[1] === 'r') && !(op === 'unlinkSync' && !fs.existsSync(String(a[0]))) && seen++ === at) { hit = true; throw Object.assign(new Error('refused'), { code: 'EPERM' }) }
          return real(...a)
        }
        let res: ReturnType<Engine['go']>
        try { res = engine.go('e', start, false) } finally { box[op] = real }
        engine.finish()
        const now = all(root)
        runs++
        for (const p of new Set([...Object.keys(before), ...Object.keys(after), ...Object.keys(now)])) {
          if (now[p] !== before[p] && now[p] !== after[p]) wrong.push(`${op} ${at}: ${p} is neither`)
          if (res.done.includes(p) && now[p] !== before[p]) wrong.push(`${op} ${at}: ${p} is said to be done`)
        }
        // Whatever part of it worked, the way forward brings all of it to where it was.
        if (res.done.length && (engine.go('e', r2, false), JSON.stringify(all(root)) !== JSON.stringify(after))) wrong.push(`${op} ${at}: not all came back`)
        for (const e of fs.readdirSync(root)) fs.rmSync(path.join(root, e), { recursive: true, force: true })
        for (const [p, b] of Object.entries(after)) put(root, p, Buffer.from(b, 'base64'))
        fs.writeFileSync(file, recs)
        if (!hit) break
      }
      check('refused: at each file operation in turn', runs > 15, String(runs))
      same('refused: every file is one or the other, what is said is true, and the way forward holds', wrong, [])
    }

    // ───────────── two chats, a hole, moments cleared, the folder ─────────────
    {
      const root = folder('two', { 'a.txt': 'a\n', 'b.txt': 'b\n' })
      const engine = engineIn('two')
      await request(engine, 'one', root, { 'a.txt': 'a1\n', 'b.txt': 'b1\n' })
      await request(engine, 'two', root, { 'a.txt': 'a by the other chat\n' })
      const r = engine.go('one', engine.line('one').moments[0].id, true)
      same('two chats in one folder: what the other one wrote stays', [r.done, fs.readFileSync(path.join(root, 'a.txt'), 'utf8')], [['b.txt'], 'a by the other chat\n'])

      const old = folder('thin', { 'a.txt': '0\n' })
      const thin = engineIn('thin')
      const ids: string[] = []
      const clock = Date.now()
      let up = 0
      for (let i = 1; i <= 4; i++) {
        ids.push(await request(thin, 't', old, { 'a.txt': `${i}\n`, [`f${i}.txt`]: `${i}\n` }))
        // On a slow computer the folder is still read in the background, and a sweep waits for that.
        await thin.warmed()
        if (i !== 2) continue
        // Its time begins once it was seen: the first two are older than the last two by all of it.
        thin.sweep()
        // Not earlier than that look at it: a running time that is less than before means the computer was started again.
        up = os.uptime() * 1000
        Object.assign(thin, { now: () => clock + 400 * 86400e3, up: () => up })
        thin.sweep()
        same('a clock that jumps ahead by a year clears nothing', thin.line('t').moments.length, 3)
        thin.now = () => clock
      }
      Object.assign(thin, { now: () => clock + KEEP_MS + 3600e3, up: () => up + KEEP_MS + 3600e3 })
      thin.sweep()
      const line = thin.line('t')
      same('cleared: the oldest moments go first, the line begins later and says why', [line.moments.map((m) => m.kind), line.thinned?.why, line.moments.at(-1)?.id === ids[3]], [['start', 'asked', 'asked'], 'age', true])
      thin.go('t', line.moments[0].id, false)
      same('cleared: back to the first one that is left', [fs.readFileSync(path.join(old, 'a.txt'), 'utf8'), fs.existsSync(path.join(old, 'f2.txt')), fs.existsSync(path.join(old, 'f3.txt'))], ['2\n', true, false])
      thin.forget('t')
      same('cleared: a deleted chat leaves nothing of its line', [thin.line('t'), thin.store.names('thin')], [{ moments: [], here: null }, []])

      const full = folder('room', { 'a.txt': '0\n' })
      const tight = engineIn('room', { cap: 1 })
      await request(tight, 'r', full, { 'a.txt': '1\n' })
      await tight.warmed()
      tight.sweep()
      same('no room for it, and it stays all the same: its three days are not over', tight.line('r').moments.length, 2)
      const base = os.uptime() * 1000
      tight.up = () => base + 4 * 86400e3
      tight.sweep()
      same('cleared for room: said as such', [tight.line('r').moments.length, tight.line('r').thinned?.why], [0, 'room'])

      const away = `${root}-renamed`
      fs.renameSync(root, away)
      made.push(away)
      same('the folder is away: it says so and makes none', [/not where it was/.test(engine.go('one', engine.line('one').moments[1].id, true).error || ''), fs.existsSync(root)], [true, false])
    }

    // ───────────── work that comes in from a copy ─────────────
    {
      const root = folder('join', { 'a.txt': 'a\n', 'mine.txt': 'mine\n' })
      git(root, 'init', '-q')
      const data = temp('data-join')
      const said: string[] = []
      const undo = new Undo({ dataDir: data, workerFile: null, enabled: () => true, changed: (id) => said.push(id), titleOf: (_, row) => (row === 'u1' ? 'Make the page' : ''), taskOf: (_, t) => ({ t1: 'Add the prices', t2: 'Header, darker' })[t] || '', quietMs: 30 })
      const chat = { id: 'j', cwd: root }
      const before = all(root)
      const bring = (task: string, files: Record<string, string>, during?: () => void) => undo.join(chat, { task, agent: 'Bo' }, async () => { for (const [f, b] of Object.entries(files)) put(root, f, b); during?.(); return true }, async () => Object.keys(files).map((f) => path.join(root, f)))
      await bring('t1', { 'prices.html': '3\n', 'a.txt': 'a1\n' }, () => put(root, 'mine.txt', 'mine, at that very moment\n'))
      const line = await undo.line('j')
      same('joined with nobody at work: a moment of its own, named after the work', line.moments.map((m) => [m.kind, m.title]), [['start', 'Before you began'], ['joined', 'Prices added']])
      const plan = await undo.plan('j', line.moments[0].id)
      same('joined: only what came in is surely the team’s', plan.files, [{ path: 'a.txt', does: 'change' }, { path: 'mine.txt', does: 'change', stays: 'maybe' }, { path: 'prices.html', does: 'remove' }])
      same('joined: the old list does not call it a request', await undo.list('j'), [])
      await undo.go('j', line.moments[0].id, false, ['x'])
      same('joined: gone back on, the person’s stays', all(root), { ...before, 'mine.txt': Buffer.from('mine, at that very moment\n').toString('base64') })
      const note = undo.note('j', 'x')
      check('joined: the next message to an agent says where things are', note.includes('went back to an earlier moment, "Before you began"') === false && note.includes('went back to an earlier moment') && note.includes('prices.html') && !undo.note('j', 'x'), note)
      // Within a request: a step of whoever did the work.
      rest()
      undo.starting(chat, { fresh: true, row: 'u1', gather: () => ({ work: [], others: [], shared: false, turnIds: ['e1'] }) })
      await undo.settled()
      rest()
      await bring('t2', { 'head.html': 'dark\n' })
      put(root, 'after.txt', 'by hand\n')
      undo.turnOver('j', () => true)
      await c.pause(60)
      await undo.settled()
      const two = await undo.line('j')
      same('joined within a request: a moment within it', two.moments.map((m) => [m.kind, m.title, !!m.aside]), [['start', 'Before you began', false], ['joined', 'Prices added', true], ['part', 'Header, darker', false], ['asked', 'Make the page', false]])
      same('joined within a request: known to be the team’s, the rest is asked about', (await undo.plan('j', two.moments[0].id)).files, [{ path: 'after.txt', does: 'remove', stays: 'maybe' }, { path: 'head.html', does: 'remove' }, { path: 'mine.txt', does: 'change', stays: 'maybe' }])
      const failed = await undo.join(chat, { task: 't3', agent: 'Bo' }, async () => { throw new Error('it clashes') }, async () => null).catch((e: Error) => e.message)
      same('joined: when it does not work out, no moment is made and the reason is passed on', [failed, (await undo.line('j')).moments.length], ['it clashes', 4])
      const kept = (fs.readdirSync(path.join(data, 'undo'), { recursive: true }) as string[]).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(data, 'undo', f), 'utf8')).join('')
      check('no words of the person’s are kept with the copies', !/Make the page|Add the prices/.test(kept))
      undo.dispose()
    }

    // ───────────── the page as it was ─────────────
    {
      // As the app hands it over: a temp folder on a hosted runner goes by its short name.
      const root = fs.realpathSync.native(folder('serve', { 'index.html': '<h1>Now</h1>', 'css/a.css': 'now{}', 'same.js': 'same()' }))
      const kept = new Map<string, () => Buffer | null>([['index.html', () => Buffer.from('<h1>Then</h1>')], ['css/a.css', () => Buffer.from('then{}')], ['later.png', () => null], ['.env', () => Buffer.from('KEY=1')], ['run.exe', () => Buffer.from('MZ')]])
      put(root, 'later.png', 'x')
      const site: Site = { id: 'x', root: await fs.promises.realpath(root), page: 'index.html', online: false, asked: new Set(), then: kept }
      const get = async (p: string, range?: string): Promise<[number, string]> => { const r = await serveSite(site, { url: `ensemble-site://x/${p}`, method: 'GET', range }); return [r.status, await r.text()] }
      const [page, css, js, later, env, exe, part] = [await get('index.html'), await get('css/a.css'), await get('same.js'), await get('later.png'), await get('.env'), await get('run.exe'), await get('css/a.css', 'bytes=0-3')]
      same('the page then: its files of then, the rest as it is, and what was not there is not there', [page[0], page[1].includes('Then'), css, js, later[0], part], [200, true, [200, 'then{}'], [200, 'same()'], 404, [206, 'then']])
      same('the page then: nothing a page may not have now', [env[0], exe[0]], [404, 404])
    }

    // ───────────── one budget for what is kept ─────────────
    {
      const data = folder('budget-data', {})
      const root = folder('budget', { 'a.txt': 'a0', 'same.txt': 'same' })
      const engine = new Engine({ dir: path.join(data, 'undo'), data })
      const turn = async (id: string, files: Record<string, string>, full = false): Promise<void> => {
        rest()
        await engine.open({ chatId: 'k', reqId: id, root, row: id, at: Date.now(), carry: false, full })
        const start = Date.now()
        const seen = Object.entries(files).map(([f, b]) => ({ path: path.join(root, f), from: fs.existsSync(path.join(root, f)) ? sha(fs.readFileSync(path.join(root, f))) : null, to: sha(Buffer.from(b)), sure: true }))
        for (const [f, b] of Object.entries(files)) put(root, f, b)
        await engine.close({ chatId: 'k', work: [{ agent: 'Bo', kind: 'edit', paths: seen.map((x) => x.path), start, end: Date.now(), saw: { seen, gone: [], names: [] } }], others: [], shared: false, turnIds: [] })
      }
      await turn('r1', { 'a.txt': 'a1', 'one.txt': 'one' })
      await turn('r2', { 'a.txt': 'a2' })
      await turn('r3', { 'a.txt': 'a3' })
      const disk = (): number => [...engine.store.sizes().values()].reduce((n, x) => n + x, 0)
      const held = engine.held()
      same('budget: every copy counts once, so the pieces add up to what is on the disk', [held.reduce((n, h) => n + h.bytes, 0), held.map((h) => h.again).sort()], [disk(), ['no', 'no', 'no', 'yes']])
      const now = Date.now()
      same('budget: a moment of the last three days stays, whoever asks', held.filter((h) => h.again === 'no').map((h) => [engine.shed(h.key).ok, h.until! > now + 2 * 86400e3]), [[false, true], [false, true], [false, true]])
      const first = held.filter((h) => h.again === 'no').sort((a, b) => a.used - b.used)[0]
      const cache = held.find((h) => h.again === 'yes')!
      const whole = disk()
      same('budget: a folder at rest goes first, for it is read again', [engine.shed(cache.key).ok, whole - disk()], [true, cache.bytes])
      const was = disk()
      // Four days go by: the computer's own running time says so.
      engine.sweep()
      const up = os.uptime() * 1000
      engine.up = () => up + 4 * 86400e3
      same('budget: later the oldest goes, frees what it said, and the line says that it begins later', [engine.shed(first.key), was - disk(), engine.line('k').moments.map((m) => m.id), engine.line('k').thinned?.why], [{ ok: true, chatId: 'k' }, first.bytes, ['r2~0', 'r2', 'r3'], 'room'])
      const back = await engine.go('k', 'r2~0', false)
      same('budget: what is left still goes back whole', [back.error || back.ok, fs.readFileSync(path.join(root, 'a.txt'), 'utf8')], [true, 'a1'])
      await engine.open({ chatId: 'k', reqId: 'r4', root, row: 'r4', at: Date.now(), carry: false })
      same('budget: the folder somebody is at work in stays', engine.shed(cache.key), { ok: false })
      await engine.close({ chatId: 'k', work: [], others: [], shared: false, turnIds: [] })
      same('budget: a folder at rest can go, for it is read again', [engine.shed(cache.key).ok, engine.shed(cache.key).ok, engine.line('k').moments.every((m) => !m.gap)], [true, false, true])
      same('budget: a name that is not ours takes nothing', [engine.shed('../../a.txt'), engine.shed('chats/k.json|nobody'), fs.existsSync(path.join(root, 'a.txt'))], [{ ok: false }, { ok: false }, true])
      await turn('r5', { 'a.txt': 'a5' }, true)
      const m = engine.line('k').moments.find((x) => x.id === 'r5')
      same('a full drive: the work goes on, no copy is made, and the moment says why', [m?.gap, fs.readFileSync(path.join(root, 'a.txt'), 'utf8')], ['The drive was full.', 'a5'])
    }

    // ───────────── what the screen works out ─────────────
    {
      const m = (id: string, kind: Moment['kind'], aside = false): Moment => ({ id, kind, title: id, at: 1, ...(aside ? { aside } : {}) })
      const line = { here: 'b', moments: [m('a~0', 'start'), m('a~1', 'part'), m('a', 'asked'), m('x', 'asked', true), m('b~1', 'part'), m('b', 'asked')] } as Timeline
      same('screen: going back on a request leads to the moment before it, past its own pieces and what was gone back on', ['a', 'b', 'x', 'nobody'].map((id) => momentBefore(line, id)), ['a~0', 'a', 'a', null])
      same('screen: a document paragraph by paragraph, with code in one piece', blocksOf('One\n\nTwo\n\n```\na\n\nb\n```', 'One\n\nTwo, now\n\n```\na\n\nb\n```\n\nNew'), [{ is: 'same', text: 'One' }, { is: 'gone', text: 'Two' }, { is: 'new', text: 'Two, now' }, { is: 'same', text: '```\na\n\nb\n```' }, { is: 'new', text: 'New' }])
      same('screen: a table row by row', blocksOf('a,1\nb,2', 'a,1\nb,3', true).map((b) => b.is), ['same', 'gone', 'new'])
      const long = Array.from({ length: 2000 }, (_, i) => `r${i}`).join('\n')
      same('screen: a very long table is not compared row by row', blocksOf(long, long + '\nx', true).map((b) => b.is), ['gone', 'new'])
      same('screen: the exact text, with its lines counted on both sides', linesOf({ before: 'a\r\nb\nc\n', after: 'a\nB\nc\n' }), [{ kind: 'ctx', text: 'a', a: 1, b: 1 }, { kind: 'del', text: 'b', a: 2 }, { kind: 'add', text: 'B', b: 2 }, { kind: 'ctx', text: 'c', a: 3, b: 3 }])
      same('screen: a new file is all new', linesOf({ before: '', after: 'x\ny\n' }).map((l) => l.kind), ['add', 'add'])
    }

    // ───────────── words ─────────────
    {
      same('words: a simple piece of work is named as done, everything else keeps its own words', ['Add the prices', 'Build the pricing page', 'Fix login', 'Make it darker', 'Tests for the checkout endpoint', 'Fix the header and the footer', 'Update prices for summer', 'Napravi stranicu', 'Check'].map(doneWords), ['Prices added', 'Pricing page built', 'Login fixed', 'Make it darker', 'Tests for the checkout endpoint', 'Fix the header and the footer', 'Update prices for summer', 'Napravi stranicu', 'Check'])
      const plan: TimePlan = { ok: true, id: 'x', title: 'T', at: 0, gaps: ['Big one'], outside: ['commits in the project’s history'], files: [{ path: 'a/index.html', does: 'change' }, { path: 'b.css', does: 'change' }, { path: 'n.png', does: 'remove' }, { path: 'o.txt', does: 'add' }, { path: 'm.txt', does: 'change', stays: 'yours' }, { path: 'c.js', does: 'change', stays: 'maybe' }] }
      const w = planWords(plan)
      same('words: what changes, what stays, what cannot be taken back', w, { does: 'index.html and b.css go back to how they were. o.txt comes back. n.png goes away, because it was not there yet.', stays: ['m.txt stays as it is now, because it holds changes the team did not make.', 'What “Big one” changed was not kept and stays.'], not: 'It cannot take back what left this folder: commits in the project’s history.' })
      check('words: the ones in doubt count once they are asked for', planWords(plan, true).does.startsWith('index.html, b.css and c.js go back'))
      check('words: a note without a name', wentBackNote('', ['a']).startsWith('(From Ensemble, not from the person.) The person went back to an earlier moment. These files'))
      const cmd = (command: string, ts = 10) => ({ name: 'Bash', input: { command }, ts, status: 'done' })
      const at = path.join(os.tmpdir(), 'x')
      same('what left the folder: pushed, published, sent, written elsewhere', outsideOf(at, [cmd('cd a && git push origin main'), cmd('npx vercel --prod'), cmd('npm publish', 1), { name: 'mcp__gmail__send_message', ts: 11 }, { name: 'mcp__team__message', ts: 11 }, { name: 'Write', input: { file_path: path.join(os.tmpdir(), 'y', 'z.txt') }, ts: 12 }, { name: 'Write', input: { file_path: 'in.txt' }, ts: 12 }], 5), ['what was sent to the project’s server (git push)', 'a page or program put on the internet', 'what a connected app sent or changed', 'z.txt outside the folder'])
      const place = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-time-out-'))
      made.push(place)
      for (const d of ['project', 'other']) fs.mkdirSync(path.join(place, d))
      fs.symlinkSync(path.join(place, 'project'), path.join(place, 'link'), 'junction')
      fs.symlinkSync(path.join(place, 'other'), path.join(place, 'project', 'shared'), 'junction')
      const wrote = (file: string) => ({ name: 'Write', input: { file_path: file }, ts: 1 })
      same('what left the folder: told by where a file lies, not by how it is named', [outsideOf(path.join(place, 'link'), [wrote(path.join(place, 'project', 'a.txt')), wrote('b.txt')], 0), outsideOf(path.join(place, 'project'), [wrote(path.join('shared', 'c.txt'))], 0)], [[], ['c.txt outside the folder']])
      same('what left the folder: nothing when nothing did, or when it failed', [outsideOf(at, [cmd('git status && npm test'), { ...cmd('git push'), status: 'error' }], 0)], [[]])
    }
  } finally {
    for (const dir of made) try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }) } catch { /* the system's temp folder clears itself */ }
  }
}
