import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { win } from '../copy-base'
import { endTree } from '../preview/dev'
import { cleanEnv } from '../util'

// What other programs keep so as not to fetch or build it twice. Each is cleaned by the program's own command and by
// nothing else: nothing in these folders is ever deleted by hand. A kind is only here when the maker's documentation says
// what its command removes; `doc` is that page, and `removes` says it in plain words.
//
// Such a command empties its folder, whatever lies in it: an own file of the person's as well when they named a folder of
// theirs for it. So the program is asked first which folder it uses, and when anything in there is not what it makes
// itself the command is not run. The names are those the real programs made in empty folders (December 2026).

/** What a program makes in a part of its folder. */
interface Own {
  /** The way there from the folder: a name, or every folder of such a name. */
  at?: (string | RegExp)[]
  is: RegExp
  /** Nothing but folders lie there. */
  folders?: true
  /** One of the names has to be there, or the folder is somebody else's. */
  has?: RegExp
}

export interface Cache {
  id: string
  title: string
  /** Folders it is in, for the size. Looking is all that is done there. */
  dirs(env: NodeJS.ProcessEnv, home: string): string[]
  /** Asks the program where that is. It changes nothing. */
  ask?: [string, ...string[]]
  /** The folder its command empties, when that is not the one it says. */
  empties?(said: string): string
  own?: (dir: string) => Own[]
  /** The maker's command. */
  command: [string, ...string[]]
  removes: string
  cost: string
  doc: string
  /** An install that runs at the same time could fail. */
  waits: boolean
  /** The room is given back inside a file of its own, which may stay as large. */
  inside?: boolean
}

const local = (env: NodeJS.ProcessEnv, home: string): string => env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
const cache = (home: string): string => (process.platform === 'darwin' ? path.join(home, 'Library', 'Caches') : path.join(home, '.cache'))
const AGAIN = 'The next installs download again and take longer once.'

export const CACHES: readonly Cache[] = [
  {
    id: 'npm', title: 'Downloads npm keeps', command: ['npm', 'cache', 'clean', '--force'], waits: true,
    ask: ['npm', 'config', 'get', 'cache'], own: () => [{ at: ['_cacache'], is: /^(?:content-v\d+|index-v\d+|tmp)$/ }],
    dirs: (e, h) => [e.npm_config_cache || (win ? path.join(local(e, h), 'npm-cache') : path.join(h, '.npm'))],
    removes: 'all downloaded packages in npm’s cache folder', cost: AGAIN, doc: 'https://docs.npmjs.com/cli/v11/commands/npm-cache',
  },
  {
    id: 'pnpm', title: 'Packages pnpm keeps that no project uses', command: ['pnpm', 'store', 'prune'], waits: true,
    // It has a store on each drive and says the one of the drive it runs on, which is the one its command cleans.
    ask: ['pnpm', 'store', 'path'], own: () => [{ is: /^(?:files|index|projects|tmp|metadata.*|server|links|index\.db.*|v\d+)$/ }, { at: ['files'], is: /^[0-9a-f]{2}$/ }, { at: [/^v\d+$/, 'files'], is: /^[0-9a-f]{2}$/ }],
    dirs: (e, h) => [win ? path.join(local(e, h), 'pnpm', 'store') : process.platform === 'darwin' ? path.join(h, 'Library', 'pnpm', 'store') : path.join(h, '.local', 'share', 'pnpm', 'store')],
    removes: 'packages in the store that no project refers to, and what pnpm knows about packages', cost: 'Only what no project uses goes. ' + AGAIN, doc: 'https://pnpm.io/cli/store',
  },
  {
    id: 'yarn', title: 'Downloads Yarn keeps', command: ['yarn', 'cache', 'clean'], waits: true,
    ask: ['yarn', 'cache', 'dir'], empties: (at) => (/^v\d+$/.test(path.basename(at)) ? path.dirname(at) : at), own: () => [{ is: /^(?:v\d+|\.tmp)$/ }, { at: [/^v\d+$/], is: /^\.tmp$|^\.yarn|-[0-9a-f]{20,}(?:-integrity)?$/ }],
    dirs: (e, h) => [e.YARN_CACHE_FOLDER ? e.YARN_CACHE_FOLDER : win ? path.join(local(e, h), 'Yarn', 'Cache') : process.platform === 'darwin' ? path.join(cache(h), 'Yarn') : path.join(cache(h), 'yarn')],
    removes: 'the global cache of downloaded packages', cost: AGAIN, doc: 'https://classic.yarnpkg.com/lang/en/docs/cli/cache/',
  },
  {
    id: 'pip', title: 'Downloads pip keeps', command: ['pip', 'cache', 'purge'], waits: true,
    ask: ['pip', 'cache', 'dir'], own: () => [{ at: [/^http/], is: /^[0-9a-f]$/ }, { at: ['wheels'], is: /^[0-9a-f]{1,2}$/ }],
    dirs: (e, h) => [e.PIP_CACHE_DIR || (win ? path.join(local(e, h), 'pip', 'cache') : path.join(cache(h), 'pip'))],
    removes: 'all files in pip’s download and wheel caches', cost: AGAIN + ' Packages without a ready-made file are built again.', doc: 'https://pip.pypa.io/en/stable/cli/pip_cache/',
  },
  {
    id: 'uv', title: 'Packages uv keeps', command: ['uv', 'cache', 'clean'], waits: true,
    ask: ['uv', 'cache', 'dir'], own: () => [{ is: /^(?:CACHEDIR\.TAG|\.gitignore|\.git|\.lock|\.tmp.*|(?:archive|binaries|builds|built-wheels|environments|flat-index|git|interpreter|python|sdists|simple|wheels)-v\d+)$/ }],
    dirs: (e, h) => [e.UV_CACHE_DIR || (win ? path.join(local(e, h), 'uv', 'cache') : path.join(h, '.cache', 'uv'))],
    removes: 'all entries in uv’s cache', cost: AGAIN + ' Environments of single scripts are made again.', doc: 'https://docs.astral.sh/uv/concepts/cache/',
  },
  {
    id: 'nuget', title: 'Packages .NET keeps', command: ['dotnet', 'nuget', 'locals', 'all', '--clear'], waits: true,
    ask: ['dotnet', 'nuget', 'locals', 'all', '--list'],
    own: (dir) => (/^nugetscratch/i.test(path.basename(dir)) ? [] : /^(?:v3-cache|http-cache)$/i.test(path.basename(dir)) ? [{ is: /^[0-9a-f]{40}\$/ }] : /^plugins?-cache$/i.test(path.basename(dir)) ? [{ is: /^[0-9a-f]{8,}$/i }]
      : [{ is: /^[^\s]+$/, folders: true }, { at: [/^(?!\.)/], is: /^\d[\w.+-]*$/, folders: true }, { at: [/^(?!\.)/, /./], is: /./, has: /\.nupkg\.metadata$|\.nuspec$/ }]),
    dirs: (e, h) => [e.NUGET_PACKAGES || path.join(h, '.nuget', 'packages'), win ? path.join(local(e, h), 'NuGet', 'v3-cache') : path.join(h, '.local', 'share', 'NuGet', 'http-cache')],
    removes: 'the downloaded packages, the web cache and the temporary folder of NuGet', cost: 'The next build of each .NET project downloads its packages again.', doc: 'https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-nuget-locals',
  },
  {
    id: 'go', title: 'Build results Go keeps', command: ['go', 'clean', '-cache'], waits: false,
    ask: ['go', 'env', 'GOCACHE'], own: () => [{ at: [/^[0-9a-f]{2}$/], is: /^[0-9a-f]{64}-[ad]/ }],
    dirs: (e, h) => [e.GOCACHE || (win ? path.join(local(e, h), 'go-build') : path.join(cache(h), 'go-build'))],
    removes: 'the whole build cache of Go', cost: 'The next build of each Go project takes longer once.', doc: 'https://pkg.go.dev/cmd/go',
  },
  {
    id: 'conda', title: 'Downloads conda keeps', command: ['conda', 'clean', '--index-cache', '--tarballs', '--yes'], waits: true,
    ask: ['conda', 'config', '--show', 'pkgs_dirs'], own: () => [{ is: /^(?!.*\.(?:conda|tar\.bz2)$)|^.+-[^-]+-[^-]+\.(?:conda|tar\.bz2)$/i }, { at: ['cache'], is: /^[0-9a-f]{8}[\w.]*$|^\w+\.(?:json|lock)$/ }],
    dirs: (_e, h) => ['Miniconda3', 'miniconda3', 'Anaconda3', 'anaconda3', 'miniforge3'].map((x) => path.join(h, x, 'pkgs')),
    removes: 'the index and the downloaded archives, not the packages environments may link to', cost: AGAIN, doc: 'https://docs.conda.io/projects/conda/en/stable/commands/clean.html',
  },
  {
    id: 'docker', title: 'What Docker keeps from builds', command: ['docker', 'builder', 'prune', '--force'], waits: false, inside: true,
    dirs: () => [],
    removes: 'build cache that no build refers to any more', cost: 'The next image build takes longer once. Images, containers and their data stay.', doc: 'https://docs.docker.com/reference/cli/docker/builder/prune/',
  },
  {
    id: 'brew', title: 'Old downloads Homebrew keeps', command: ['brew', 'cleanup'], waits: false,
    ask: ['brew', '--cache'], own: () => [{ is: /^(?:\..*|downloads|api|Cask|Homebrew|bootsnap|portable-ruby.*|descriptions\.json|.+_(?:cache|home)|.+--.+)$/ }, { at: ['downloads'], is: /^[0-9a-f]{64}--|\.incomplete$/ }],
    dirs: (_e, h) => (process.platform === 'darwin' ? [path.join(cache(h), 'Homebrew')] : []),
    removes: 'old versions and downloads older than 120 days', cost: 'Can be downloaded again.', doc: 'https://docs.brew.sh/Manpage',
  },
]

/** What systems leave in any folder. */
const ANYWHERE = /^(?:desktop\.ini|thumbs\.db|\.ds_store|\.localized)$/i

/** The first thing in the folders of a cache that its program did not make; null when all of it is its own. */
export async function stranger(c: Cache, dirs: readonly string[]): Promise<{ name: string; dir: string } | null> {
  const names = (dir: string): Promise<fs.Dirent[]> => fs.promises.readdir(dir, { withFileTypes: true }).catch(() => [])
  for (const dir of dirs) {
    for (const o of c.own?.(dir) ?? []) {
      let at = [dir]
      for (const step of o.at ?? []) {
        const next: string[] = []
        for (const d of at) for (const e of await names(d)) if (e.isDirectory() && (typeof step === 'string' ? step === e.name : step.test(e.name))) next.push(path.join(d, e.name))
        at = next
      }
      for (const d of at) {
        const list = (await names(d)).filter((e) => !ANYWHERE.test(e.name))
        const other = list.find((e) => !o.is.test(e.name) || (o.folders && !e.isDirectory()))
        if (other) return { name: other.name, dir: d }
        if (o.has && !list.some((e) => o.has!.test(e.name))) return { name: path.basename(d), dir: path.dirname(d) }
      }
    }
  }
  return null
}

/** The folders in a program's answer, one to a line, with or without a word before it. */
export function foldersSaid(c: Cache, out: string): string[] {
  const found = out.split(/\r?\n/).map((l) => (win ? /(?:^|[\s"'])((?:[A-Za-z]:[\\/]|\\\\)[^"']*)/ : /(?:^|[\s"'])(\/[^"']*)/).exec(l)?.[1].trim()).filter((x): x is string => !!x && path.isAbsolute(x))
  return [...new Set(found.map((x) => path.resolve(c.empties?.(path.resolve(x)) ?? x)))].filter((d) => d !== path.parse(d).root)
}

/** Where the program is. The working folder never counts: a file of that name in a project is not the program. */
export function programAt(name: string, env: NodeJS.ProcessEnv = process.env): string | null {
  for (const dir of (env.PATH || env.Path || '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue
    for (const end of win ? ['.exe', '.cmd', '.bat'] : ['']) {
      const at = path.join(dir, name + end)
      if (fs.statSync(at, { throwIfNoEntry: false })?.isFile()) return at
    }
  }
  return null
}

export interface Said { ok: boolean; out: string; why?: string }
export type RunProgram = (command: readonly [string, ...string[]], cwd: string, ms: number, stop?: AbortSignal) => Promise<Said>

/** Runs a program with fixed words, in a folder of the app's own, so no project's settings change what it does. */
export const runProgram: RunProgram = (command, cwd, ms, stop) => new Promise((done) => {
  const exe = programAt(command[0])
  if (!exe) return done({ ok: false, out: '', why: `${command[0]} is not on this computer.` })
  const args = command.slice(1)
  // A .cmd has to go through cmd. Every word is written in this file, none comes from outside.
  const shell = win && /\.(?:cmd|bat)$/i.test(exe)
  const child = shell
    ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${[`"${exe}"`, ...args].join(' ')}"`], { cwd, env: cleanEnv({ CI: '1' }), windowsHide: true, windowsVerbatimArguments: true, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn(exe, args, { cwd, env: cleanEnv({ CI: '1' }), windowsHide: true, detached: !win, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  let err = ''
  let late = false
  let over = false
  const end = (r: Said): void => {
    if (over) return
    over = true
    clearTimeout(timer)
    stop?.removeEventListener('abort', cut)
    done(r)
  }
  const cut = (): void => {
    late = true
    void endTree(child).then(() => end({ ok: false, out, why: `${command[0]} did not finish and was stopped.` }))
  }
  const timer = setTimeout(cut, ms)
  if (stop?.aborted) cut()
  else stop?.addEventListener('abort', cut, { once: true })
  child.stdout?.on('data', (d: Buffer) => void (out = (out + d).slice(-200_000)))
  child.stderr?.on('data', (d: Buffer) => void (err = (err + d).slice(-4000)))
  child.on('error', (e) => end({ ok: false, out, why: e.message }))
  child.on('close', (code) => {
    if (late) return
    const last = err.trim().split('\n').filter((l) => /\S/.test(l) && !/^npm (?:warn|notice)/i.test(l)).pop()?.trim().slice(0, 200)
    end(code === 0 ? { ok: true, out } : { ok: false, out, why: last || `${command[0]} ended with ${code}.` })
  })
})

export const cacheRoot = (c: Cache, env = process.env, home = os.homedir()): string[] => c.dirs(env, home).filter((d) => path.isAbsolute(d) && path.resolve(d) !== path.parse(d).root)

/** "12.3GB" as Docker writes it. */
export function dockerBytes(text: string): number | null {
  for (const line of text.split('\n')) {
    try {
      const r = JSON.parse(line) as { Type?: string; Reclaimable?: string; Size?: string }
      if (r.Type !== 'Build Cache') continue
      const m = /^([\d.]+)\s*([kMGT]?)B/.exec(r.Reclaimable || r.Size || '')
      return m ? Math.round(Number(m[1]) * { '': 1, k: 1e3, M: 1e6, G: 1e9, T: 1e12 }[m[2]]!) : null
    } catch { /* not a line of the answer */ }
  }
  return null
}
