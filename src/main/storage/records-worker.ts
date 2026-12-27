// The thread that packs and unpacks conversations (records-pack.ts), one file at a time.
import { parentPort } from 'node:worker_threads'
import { work, type RecordJob } from './records-pack'

parentPort!.on('message', (job: RecordJob) => void work(job).then((a) => parentPort!.postMessage(a)))
