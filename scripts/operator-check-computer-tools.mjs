// Calls the Operator's workspace and browser the way the engine does, with no model in between:
// the engine's own provider code (vendor/operator/src/providers), the same `docker` on the PATH
// (the Operator's docker bridge), the same environment. Started by operator-check-computer.ts
// (`tools`), on Electron's Node, never by hand.
//   argv: <vendor/operator folder with its packages> <workspace container> <browser container> <output folder> <url> [<engine data folder> <engine thread>]
// With the last two, the page is opened as the running engine's own browser (same data folder, same
// thread) and left open, so the engine can be asked for a picture of it afterwards.
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [vendor, workspaceContainer, browserContainer, out, url = 'https://example.com/', engineData, engineThread] = process.argv.slice(2)
const load = (file) => import(pathToFileURL(path.join(vendor, file)).href)
const { register } = await import(pathToFileURL(createRequire(path.join(vendor, 'package.json')).resolve('tsx/esm/api')).href)
register()

const say = (what, value) => console.log(`TOOLS ${JSON.stringify({ what, ...value })}`)
const thread = engineThread || randomUUID()
let failed = false

if (!engineThread)
  try {
    const { runWorkspaceCommand } = await load('src/providers/docker/command.ts')
    const began = Date.now()
    const script = 'uname -sr; id -un; pwd; python3 --version; node --version; echo "written by the workspace" > note.txt; cat note.txt; curl -sS -o /dev/null -w "example.com answered %{http_code}\\n" https://example.com/'
    const r = await runWorkspaceCommand({ container: workspaceContainer, threadId: thread, args: ['/bin/sh', '-c', script], timeoutMs: 120_000 })
    say('workspace', { ms: Date.now() - began, exitCode: r.exitCode, stdout: r.stdout.toString().trim().split('\n'), stderr: r.stderr.toString().trim().slice(0, 300) })
    if (r.exitCode !== 0) failed = true
    // The workspace must not reach this PC or the home network (the firewall around its network).
    const closed = await runWorkspaceCommand({
      container: workspaceContainer,
      threadId: thread,
      args: ['/bin/sh', '-c', 'for a in 172.31.81.1 192.168.1.1 10.0.0.1; do curl -sS -m 4 -o /dev/null "http://$a/" 2>&1 | head -c 120; echo " <- $a"; done'],
      timeoutMs: 60_000,
    })
    say('workspace-closed-off', { stdout: closed.stdout.toString().trim().split('\n') })
  } catch (error) {
    failed = true
    say('workspace', { error: String(error?.message || error).slice(0, 400) })
  }

try {
  const { createContainerBrowserComputer } = await load('src/providers/container-browser/index.ts')
  const computer = createContainerBrowserComputer({ dataRoot: engineData || path.join(out, 'browser-data'), container: browserContainer })
  try {
    let began = Date.now()
    const seen = await computer.act(thread, { action: 'open', url })
    say('browser-open', { ms: Date.now() - began, url: seen.url, text: seen.text.slice(0, 400) })
    began = Date.now()
    const image = await computer.screenshot(thread)
    const file = path.join(out, 'browser-example.png')
    if (image) fs.writeFileSync(file, image)
    say('browser-screenshot', { ms: Date.now() - began, bytes: image?.length ?? 0, png: image ? image.subarray(1, 4).toString() === 'PNG' : false, file: image ? file : null })
    if (!image) failed = true
    if (!engineThread) await computer.clear(thread).catch(() => {})
  } finally {
    if (!engineThread) await computer.dispose().catch(() => {})
  }
} catch (error) {
  failed = true
  say('browser', { error: String(error?.message || error).slice(0, 400) })
}
process.exit(failed ? 1 : 0)
