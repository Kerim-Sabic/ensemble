import { AsyncLocalStorage } from 'node:async_hooks'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { logOf } from '../../src/main/row-log'
import { readJson, Saver, saveIo } from '../../src/main/util'
import type { Ctx } from './ctx'

// 9.0.1: what whole transcripts write to disk does not grow with the number of agents at work, and nothing is less safe
// for it. Fourteen transcripts of the sizes a busy day has, all changing, on a clock that is wound forward by hand.

interface R { id: string; text: string; n: number }
const MB = 1024 * 1024
const SIZES = [34, 28, 23, 21, 21, 20, 18, 17, 14, 13, 11, 8, 5, 0.2]
const MINUTES = 12

/** What runs in here lives by the wound clock. Everything else in this process keeps the real one, and its timers. */
const here = new AsyncLocalStorage<true>()
export default (c: Ctx): Promise<void> => here.run(true, () => checks(c))

async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-disk901-'))
  const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, now: Date.now, io: { ...saveIo } }
  // A budget of its own as well: whoever saves next in this process is not to find theirs hours ahead. (9.0 has none.)
  const theirs = (Saver as unknown as { wholes?: object }).wholes
  const mine = theirs && new (theirs.constructor as new () => object)()
  if (theirs) Object.defineProperty(Saver, 'wholes', { configurable: true, get: () => (here.getStore() ? mine : theirs) })
  let now = real.now()
  let ids = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  const turn = (): Promise<void> => new Promise((r) => setImmediate(r))
  let writing = 0
  let whole = 0
  const wrote = new Map<string, number>()
  const savers: { file: string; rows: R[]; saver: Saver }[] = []
  /** Everything that is on its way to disk lands before the clock goes on. */
  const land = async (): Promise<void> => {
    for (let quiet = 0; quiet < 3;) {
      await turn()
      quiet = savers.some((s) => (s.saver as unknown as { writing: boolean }).writing) || writing ? 0 : quiet + 1
    }
  }
  const wind = async (ms: number): Promise<void> => {
    const end = now + ms
    for (;;) {
      await land()
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!next) break
      timers.delete(next[0])
      now = Math.max(now, next[1].at)
      next[1].run()
    }
    now = end
  }
  try {
    Date.now = () => (here.getStore() ? now : real.now())
    globalThis.setTimeout = ((run: () => void, ms = 0, ...a: []) => {
      if (!here.getStore()) return real.setTimeout(run, ms, ...a)
      const id = ids++
      timers.set(id, { at: now + ms, run })
      return { id, unref() { return this }, ref() { return this } }
    }) as unknown as typeof setTimeout
    globalThis.clearTimeout = ((t: { id: number } | null) => { if (!t || !timers.delete(t.id)) real.clearTimeout(t as never) }) as unknown as typeof clearTimeout
    // The disk itself is not what is measured.
    saveIo.syncData = async (fh) => (here.getStore() ? undefined : real.io.syncData(fh))
    saveIo.renameAsync = async (from, to, current) => {
      if (!here.getStore()) return real.io.renameAsync(from, to, current)
      const { size } = fs.statSync(from)
      whole += size
      wrote.set(to, (wrote.get(to) || 0) + 1)
      writing++
      try { await real.io.renameAsync(from, to, current) } finally { writing-- }
    }

    for (const [k, mb] of SIZES.entries()) {
      const rows: R[] = Array.from({ length: Math.ceil((mb * MB) / 50_000) }, (_, i) => ({ id: `r${i}`, text: 'x'.repeat(50_000), n: 0 }))
      const s = { file: path.join(root, `a${k}.json`), rows, saver: null as unknown as Saver }
      s.saver = new Saver(s.file, () => s.rows, 2500, { list: () => s.rows, more: () => [] })
      s.saver.touch()
      savers.push(s)
    }
    await wind(5000)
    same('disk901: the first save of each is the whole file', savers.map((s) => fs.existsSync(s.file)), savers.map(() => true))

    // All of them at work: about what fourteen agents really change, 0.3 MB a minute together.
    whole = 0
    wrote.clear()
    let lost = 0
    for (let step = 0; step < MINUTES * 12; step++) {
      for (const [k, s] of savers.entries()) {
        const r: R = { id: `n${step}`, text: `step ${step} `.repeat(180), n: k }
        s.saver.log!.added(r)
        s.rows.push(r)
        const old = s.rows[step % 7]
        s.saver.log!.before(old)
        old.n++
        s.saver.touch()
      }
      await wind(5000)
      // The process ends here, at one place after another: what was saved is there.
      if (step % 9 === 4) {
        const s = savers[SIZES.length - 1 - (step % 3)]
        const to = path.join(root, `killed${step}.json`)
        for (const x of ['', '.sum', '.bak', '.log', '.bak.log']) if (fs.existsSync(s.file + x)) fs.copyFileSync(s.file + x, to + x)
        if (JSON.stringify(readJson(to, null)) !== JSON.stringify(s.rows)) lost++
        for (const x of ['', '.sum', '.bak', '.log', '.bak.log']) fs.rmSync(to + x, { force: true })
      }
    }
    const perMinute = whole / MB / MINUTES
    // 9.0 lets each write 150 bytes a ms, at most once in two minutes.
    const before = SIZES.reduce((n, mb) => n + Math.min(mb / 2, (150 * 60_000) / MB), 0)
    check(`disk901: fourteen transcripts at work write at most a tenth of what 9.0 did (${before.toFixed(0)} MB a minute)`, perMinute <= before / 10, `${perMinute.toFixed(1)} MB a minute`)
    same('disk901: ended at any moment, everything saved is there', lost, 0)
    check('disk901: a short transcript is not kept waiting by the long ones', !!wrote.get(savers.at(-1)!.file), JSON.stringify([...wrote.values()]))

    // They fall quiet: each gets its turn, and then nothing is written any more.
    let minutes = 0
    while (minutes < 90 && savers.some((s) => fs.existsSync(logOf(s.file)))) { await wind(60_000); minutes++ }
    same('disk901: every one gets its turn', savers.filter((s) => fs.existsSync(logOf(s.file))).length, 0)
    whole = 0
    await wind(40 * 60_000)
    same('disk901: with nothing new, nothing is written', whole, 0)

    // A log that grows fast does not wait for its turn, so there is never much of it to read.
    const loud = savers[6]
    let longest = 0
    for (let step = 0; step < 40; step++) {
      const r: R = { id: `l${step}`, text: 'y'.repeat(700_000), n: 0 }
      loud.saver.log!.added(r)
      loud.rows.push(r)
      loud.saver.touch()
      await wind(3000)
      if (fs.existsSync(logOf(loud.file))) longest = Math.max(longest, fs.statSync(logOf(loud.file)).size)
    }
    check('disk901: a log never grows past half its transcript', longest > MB && longest < 0.5 * 48 * MB, `${(longest / MB).toFixed(1)} MB`)

    // Closing the app: one whole file each, as ever.
    for (const s of savers) { s.rows[0].n = -1; s.saver.log!.before(s.rows[0]); s.saver.flushSync(true) }
    same('disk901: closing leaves the one whole file each', savers.map((s) => [fs.existsSync(logOf(s.file)), (JSON.parse(fs.readFileSync(s.file, 'utf8')) as R[]).length === s.rows.length]), savers.map(() => [false, true]))
  } finally {
    Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout })
    Date.now = real.now
    if (theirs) Object.defineProperty(Saver, 'wholes', { configurable: true, writable: true, value: theirs })
    Object.assign(saveIo, real.io)
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
}
