import { parentPort, workerData } from 'node:worker_threads'
import { joinTexts, type Joined, type JoinIn } from './join'

void (async () => {
  const out: Joined[] = []
  for (const j of workerData as JoinIn[]) out.push(await joinTexts(j).catch(() => ({ ok: false as const, why: 'it could not be joined' })))
  parentPort!.postMessage(out)
})()
