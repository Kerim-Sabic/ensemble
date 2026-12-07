// Changed by the Ensemble authors, 2026: replaces upstream's desktop/main/engine.mjs.
//
// Entry point of the Operator engine inside Ensemble. It runs in an Electron utility
// process (production) or, for Ensemble's own checks, in a plain child process that
// uses Electron's Node (ELECTRON_RUN_AS_NODE). In the second case there is no
// process.parentPort, so a small stand-in over the IPC channel is installed first;
// the engine then behaves identically.
import { register } from 'tsx/esm/api';

if (!process.parentPort && typeof process.send === 'function') {
  const listeners = new Set();
  process.on('message', (data) => {
    for (const listener of listeners) listener({ data });
  });
  process.parentPort = {
    on(event, listener) {
      if (event === 'message') listeners.add(listener);
    },
    postMessage(message) {
      process.send(message);
    },
  };
}

// Graceful stop: Ensemble sends { type: 'ensemble-stop' } and the engine closes its
// resources the same way it does on SIGTERM.
process.parentPort?.on('message', (event) => {
  if (event?.data?.type === 'ensemble-stop') process.emit('SIGTERM');
});

process.parentPort?.postMessage({ type: 'nod-starting', step: 'loading' });
register();
await import('./src/server/index.ts');
