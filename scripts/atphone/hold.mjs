// Starts the phone of the proof (phone.cjs) and hands it its orders.
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'

export async function phone(root, data) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ELECTRON_RUN_AS_NODE|CLAUDECODE|CLAUDE_)/.test(k)))
  const server = net.createServer()
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const p = spawn(createRequire(path.join(root, 'package.json'))('electron'), [path.join(root, 'scripts/atphone/phone.cjs'), data, String(server.address().port)], { cwd: root, env, windowsHide: true, stdio: 'ignore' })
  const asked = new Map()
  let n = 0, rest = ''
  const line = await new Promise((yes, no) => { server.once('connection', yes); p.once('exit', () => no(new Error('The phone did not start.'))) })
  server.close()
  line.on('error', () => undefined)
  await new Promise((ready) => line.on('data', (d) => {
    rest += d
    const l = rest.split('\n')
    rest = l.pop()
    for (const x of l) { const a = JSON.parse(x); if (a.ready) ready(); else { asked.get(a.id)?.(a); asked.delete(a.id) } }
  }))
  return {
    do: (what, more = {}) => new Promise((r, no) => { const t = setTimeout(() => no(new Error(`The phone did not answer: ${what}`)), 15_000); asked.set(++n, (a) => { clearTimeout(t); r(a) }); line.write(`${JSON.stringify({ id: n, do: what, ...more })}\n`) }),
    close: () => new Promise((r) => { p.on('exit', r); line.end() }),
  }
}
