// Changed by the Ensemble authors, 2026: rebranded to Operator.
import { pool } from './db.ts';
import { authToken, dataRoot, desktopMode, host, port, publicOrigin } from './config.ts';
import { accessKey } from './access.ts';
import { createApplication, createDefaultAdapters } from './composition.ts';
import { createComputerReadiness } from './computer-readiness.ts';

let stopping = false;
let closeApplication: (() => Promise<void>) | undefined;
const parent = (
  process as NodeJS.Process & {
    parentPort?: {
      on(event: 'message', listener: (event: { data: unknown }) => void): void;
    };
  }
).parentPort;
const computerEnvironment = [
  'PATH',
  'DOCKER_HOST',
  'DOCKER_CONFIG',
  'DOCKER_CONTEXT',
  'NOD_WSL_DISTRIBUTION',
  'TEMP',
  'TMP',
];
const computer = desktopMode && parent ? createComputerReadiness() : undefined;
if (computer && parent) {
  parent.on('message', (event) => {
    const message = event.data as {
      type?: string;
      environment?: Record<string, unknown>;
      error?: { code?: unknown; message?: unknown };
    } | null;
    if (message?.type !== 'nod-runtime') return;
    if (message.error)
      return computer.update({
        error: {
          code: typeof message.error.code === 'string' ? message.error.code : undefined,
          message:
            typeof message.error.message === 'string'
              ? message.error.message
              : 'It could not start.',
        },
      });
    for (const key of computerEnvironment) {
      const value = message.environment?.[key];
      if (typeof value === 'string') process.env[key] = value;
    }
    computer.update({ ready: true });
  });
}
const starting = (step: string) => {
  if (desktopMode)
    (
      process as NodeJS.Process & { parentPort?: { postMessage(message: unknown): void } }
    ).parentPort?.postMessage({ type: 'nod-starting', step });
};
starting('loaded');
const { app } = await createApplication(createDefaultAdapters(process.env, computer), {
  starting,
});
closeApplication = () => app.close();
// Ensemble: the engine serves its API only. There is no bundled web interface.
app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'Route not found.' }));
async function shutdown(fenced = false) {
  if (stopping) return;
  stopping = true;
  let failed = fenced;
  for (const close of [() => closeApplication?.(), () => pool.end()]) {
    try {
      await close();
    } catch {
      failed = true;
    }
  }
  if (failed) console.error('Some application resources could not close.');
  process.exit(failed ? 1 : 0);
}
process.on('SIGINT', () => {
  void shutdown();
});
process.on('SIGTERM', () => {
  void shutdown();
});
if (desktopMode)
  process.on('disconnect', () => {
    void shutdown(true);
  });
starting('listening');
await app.listen({
  port,
  host,
});
const address = app.server?.address();
const listeningPort = address && typeof address === 'object' ? address.port : port;
if (desktopMode)
  (
    process as NodeJS.Process & { parentPort?: { postMessage(message: unknown): void } }
  ).parentPort?.postMessage({
    type: 'nod-ready',
    port: listeningPort,
  });
else if (authToken) console.log(`Operator is ready at ${publicOrigin}`);
else console.log(`Operator is ready at ${publicOrigin}/#access=${await accessKey(dataRoot)}`);
