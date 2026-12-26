// Cleaning or moving in a process of its own, for the checks that end it in the middle (storage10.ts). It is killed at
// the step it is told, so nothing of it gets to tidy up.
import fs from 'node:fs'
import { engine, type Clocked, type Fake } from './storage10-kit'

interface Order { dataDir: string; drives: Fake[]; clock: Clocked; act: 'clean' | 'move'; step: string; at: string; from?: string; to?: string; bytes?: number }
const o = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')) as Order
const { s } = engine(o.dataDir, o.drives, o.clock)
s.between = (step) => {
  if (step !== o.step) return
  fs.writeSync(1, 'killed\n')
  process.kill(process.pid, 'SIGKILL')
}
void (async () => {
  const said = o.act === 'clean' ? await s.room({ at: o.at, bytes: o.bytes!, what: 'the job' }) : await s.move(o.from!, o.to!)
  fs.writeSync(1, `finished ${JSON.stringify(said)}\n`)
  process.exit(0)
})()
