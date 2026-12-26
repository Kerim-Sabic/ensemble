// Writes a job's record as fast as it can, for the checks that end it in the middle (engine10.ts). It says how far it
// got after every change, so the check knows what must be there.
import fs from 'node:fs'
import { Journal } from '../../src/main/engine/journal'

const dir = process.argv[2]
const found = Journal.open<{ count: number; text: string }>(dir)
const j = found.what === 'whole' ? found.journal : Journal.create(dir, { count: 0, text: '' })
for (let i = 0; i < 100_000; i++) {
  j.change({ count: j.value.count + 1, text: 'x'.repeat((i * 37) % 4000) })
  if (i % 5 === 0) j.save()
  fs.writeSync(1, `${j.value.count}\n`)
}
