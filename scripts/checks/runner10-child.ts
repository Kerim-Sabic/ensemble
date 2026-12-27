// An app that is ended by the system in the middle of starting or following a command, for runner10.ts.
//   start <data> <folder> <kill at this step, 0 never> <command file> <again>   begins a command and dies at that step
//   on <data> <folder>                                                          starts over, follows to the end, says how it went
import fs from 'node:fs'
import { small, put } from './runner10-kit'

const [what, data, folder, at, file, again] = process.argv.slice(2) as string[]
let n = 0
const step = (): void => {
  if (++n === Number(at)) {
    fs.writeSync(1, `died ${n}\n`)
    process.kill(process.pid, 'SIGKILL')
    // The system takes a moment: nothing more is done meanwhile.
    for (;;) { /* ended */ }
  }
}
if (what === 'start' && Number(at)) {
  for (const o of [fs, fs.promises] as unknown as Record<string, unknown>[]) {
    for (const name of ['writeFileSync', 'renameSync', 'mkdirSync', 'openSync', 'writeSync', 'closeSync', 'writeFile', 'rename', 'mkdir']) {
      const was = o[name] as ((...a: unknown[]) => unknown) | undefined
      if (!was) continue
      o[name] = (...a: unknown[]) => {
        // Before it is done, and after it: every moment in between two of them is one of these.
        if (String(a[0]).includes('run') || String(a[0]).includes('jobs') || typeof a[0] === 'number') step()
        return was.apply(o, a)
      }
    }
  }
}
const s = small(data!, folder!)
if (what === 'start') {
  put(s, fs.readFileSync(file!, 'utf8'), { again: again === 'yes' })
  setInterval(() => undefined, 1000)
  // Never got that far: the end of it is the last step there is.
  setTimeout(() => { fs.writeSync(1, `steps ${n}\n`); process.kill(process.pid, 'SIGKILL') }, 2500)
} else {
  let since = 0
  const t = setInterval(() => {
    const all = [...s.runs['all'].values()]
    if (all.some((x) => !x.closed)) return
    // It is over a moment before its agent is called: that is waited for, not taken for missing.
    since ||= Date.now()
    if (s.woken.length < all.length && Date.now() - since < 5000) return
    clearInterval(t)
    fs.writeSync(1, JSON.stringify(all.map((x) => ({ state: x.run.state, code: x.run.code, t: x.t, told: s.woken.length }))) + '\n')
    s.engine.dispose()
    process.exit(0)
  }, 100)
}
