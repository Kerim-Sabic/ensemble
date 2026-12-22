// A clean-up in a process of its own, for the checks that end it in the middle (cleanup81-aside.ts). It is killed by
// the system at the step it is told, so nothing of it gets to tidy up.
import fs from 'node:fs'
import { WorkCopies } from '../../src/main/copies'
import type { TaskNote } from '../../src/main/worktree-clean'

interface Order { dataDir: string; project: string; tasks: TaskNote[]; act: 'clean' | 'back' | 'drop' | 'discard'; id?: string; step?: string; after?: number }

const o = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as Order
const w = new WorkCopies({
  dataDir: o.dataDir, demo: false, folders: () => [o.project], known: () => ({ tasks: o.tasks, uses: [] }), days: () => 7, busy: () => false,
  changed: () => undefined, toast: () => undefined, onRemoved: () => undefined, onBack: () => undefined,
})
w.now = () => Date.now() + 20 * 86_400_000
const die = (): void => {
  fs.writeSync(1, 'killed\n')
  process.kill(process.pid, 'SIGKILL')
}
w.between = (s) => {
  if (s !== o.step) return
  if (o.after === undefined) die()
  else setTimeout(die, o.after)
}
void (async () => {
  const t = o.tasks[0].worktree
  const said = o.act === 'clean' ? await w.clean('button') : o.act === 'back' ? await w.back(o.id!) : o.act === 'drop' ? await w.drop([o.id!]) : await w.discard(t, (await w.loss(t)).stamp)
  // Not killed: the check says so.
  fs.writeSync(1, `finished ${JSON.stringify(said)}\n`)
  process.exit(0)
})()
