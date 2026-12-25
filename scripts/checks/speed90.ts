import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Ctx } from './ctx'

// What the app reads before its window can open (9.0). Four large libraries took over 400 ms of every start, though
// most starts need none of them at once: they are read when they are first used (src/main/lazy.ts). One ordinary
// `import` anywhere in the main process would bring that back for everybody, unseen, so it is looked for here.

const LATE = ['@anthropic-ai/claude-agent-sdk', '@agentclientprotocol/sdk', 'electron-updater', '@modelcontextprotocol/sdk']
/** Imports that are there when the program starts: not `import type`, and not `await import()`. */
const atStart = (text: string): string[] => [...text.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)(?:[^'"();]*?\sfrom\s+)?['"]([^'"]+)['"]/gm)].map((m) => m[1])
const files = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? files(path.join(dir, f.name)) : /\.tsx?$/.test(f.name) ? [path.join(dir, f.name)] : []))

export default async function ({ check, same }: Ctx): Promise<void> {
  same('the search tells an import that runs at the start from one that does not', atStart("import a from 'one'\nimport {\n  b,\n} from 'two'\nimport type { C } from 'three'\nconst d = await import('four')\nimport 'five'\nexport { e } from 'six'\n"), ['one', 'two', 'five', 'six'])
  const early = files('src/main').flatMap((f) => atStart(fs.readFileSync(f, 'utf8')).filter((name) => LATE.some((l) => name === l || name.startsWith(`${l}/`))).map((name) => `${f}: ${name}`))
  same('no part of the main process reads the updater, the Claude or Gemini library or the MCP library before the window', early, [])

  // The same module either way: two copies would mean two of each class, and an error of one is not an error of the other.
  const one = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { createRequire } from 'node:module'
    const load = createRequire(import.meta.url)
    for (const n of ['@anthropic-ai/claude-agent-sdk', '@agentclientprotocol/sdk']) console.log(load(n) === await import(n))
    const c = load('@anthropic-ai/claude-agent-sdk'), a = load('@agentclientprotocol/sdk')
    console.log(typeof c.query, typeof c.tool, typeof c.createSdkMcpServer, typeof a.ndJsonStream, typeof a.ClientApp, typeof a.RequestError, typeof a.PROTOCOL_VERSION)
    console.log(typeof load('electron-updater').CancellationToken)`], { encoding: 'utf8', cwd: process.cwd() })
  same('a library read late is the very same one, with everything that is used of it', one.stdout.trim().split(/\r?\n/), ['true', 'true', 'function function function function function function number', 'function'])

  const main = fs.readFileSync('src/main/index.ts', 'utf8')
  check('the update checks begin on a clock of their own, not when the window has loaded', /setTimeout\(\(\) => \{ if \(!quitting\) beginUpdates\?\.\(\) \}, 1500\)/.test(main) && /checkUpdates: \(\) => beginUpdates\?\.\(\)\?\.check\(\)/.test(main))
}
