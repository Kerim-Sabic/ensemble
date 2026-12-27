// The thread the book of reasons is kept in (book.ts). One job after another, in the order asked; only Git is not waited for.
import { parentPort, workerData } from 'node:worker_threads'
import { stopGit } from '../code/disk'
import { Desk } from './desk'

export interface ToWhy { id: number; op: string; args: unknown[] }
export interface FromWhy { id: number; result?: unknown; error?: string; /** Nothing is held that is not on the disk. */ idle: boolean }

const desk = new Desk(workerData as { dir: string; undo: string })
let git = 0
parentPort?.on('message', (m: ToWhy | 'stop') => {
  if (m === 'stop') { stopGit(); parentPort!.close(); return }
  const say = (a: { result?: unknown; error?: string }): void => parentPort!.postMessage({ id: m.id, ...a, idle: desk.idle && !git } satisfies FromWhy)
  const no = (e: unknown): void => say({ error: (e as Error).message })
  try {
    const result = desk.run(m.op, m.args)
    if (typeof result !== 'function') return say({ result })
    git++
    void (result as () => Promise<unknown>)().finally(() => { git-- }).then((r) => say({ result: r }), no)
  } catch (e) { no(e) }
})
