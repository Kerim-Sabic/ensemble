import { parentPort, workerData } from 'node:worker_threads'
import { trial, type Given } from './play'

// One rehearsal, then the thread ends. The only thing it is ever told is to stop.
const port = parentPort!
const stop = new AbortController()
port.on('message', () => stop.abort())
void trial(workerData as Given, stop.signal).then((r) => { port.postMessage(r); port.close() })
