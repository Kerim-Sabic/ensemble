import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

// What lies in a folder: names, sizes and dates. Node asks for the size of each file on its own, which on Windows opens
// every one of them and takes minutes for a home folder. Windows' own listing brings the size along, so there a small
// helper reads whole folders and says what it read. Without it (another system, or a computer that does not allow it)
// Node does the same, only slower.

export interface Ent { name: string; dir: boolean; size: number; changed: number; /** Only in the cloud: nothing on this drive. */ online?: boolean }
export interface Lister {
  /** Never throws. A folder that may not be read is empty; links are left out. */
  list(dirs: string[]): Promise<Ent[][]>
  end(): void
}

const taken = (st: fs.Stats): number => (st.nlink > 1 ? Math.round((st.blocks * 512 || st.size) / st.nlink) : st.blocks ? st.blocks * 512 : st.size)

function entry(dir: string, name: string): Ent | null {
  try {
    const st = fs.lstatSync(path.join(dir, name))
    if (st.isSymbolicLink() || (!st.isDirectory() && !st.isFile())) return null
    const online = st.isFile() && st.size > 4096 && st.blocks === 0
    return { name, dir: st.isDirectory(), size: online ? st.size : taken(st), changed: st.mtimeMs, ...(online ? { online } : {}) }
  } catch {
    return null
  }
}

function byNode(dir: string): Ent[] {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d): Ent[] => (d.isSymbolicLink() ? [] : d.isDirectory() ? [{ name: d.name, dir: true, size: 0, changed: 0 }] : [entry(dir, d.name)].filter((e): e is Ent => !!e)))
  } catch {
    return []
  }
}

export const nodeLister: Lister = { list: async (dirs) => dirs.map(byNode), end: () => undefined }

const CODE = `using System;using System.IO;using System.Text;
public static class EnsembleList{public static void Run(){
var u=new UTF8Encoding(false);var i=new StreamReader(Console.OpenStandardInput(),u);var o=new StreamWriter(Console.OpenStandardOutput(),u,1<<16);
o.Write("ready\\n");o.Flush();string p;
while((p=i.ReadLine())!=null){if(p==""){o.Flush();continue;}
try{foreach(var f in new DirectoryInfo(p).EnumerateFileSystemInfos()){int a=(int)f.Attributes;var x=f as FileInfo;
o.Write(a);o.Write('\\t');o.Write(x==null?0L:x.Length);o.Write('\\t');o.Write((f.LastWriteTimeUtc.Ticks-621355968000000000L)/10000L);o.Write('\\t');o.Write(f.Name);o.Write('\\n');}}
catch{o.Write("!\\n");}o.Write("\\n");}o.Flush();}}`

const [DIR, LINK, CLOUD] = [0x10, 0x400, 0x1000 | 0x40000 | 0x400000]

/** The helper, or null when this computer does not run it. */
export function windowsLister(): Promise<Lister | null> {
  if (process.platform !== 'win32') return Promise.resolve(null)
  return new Promise((ready) => {
    const script = `$ErrorActionPreference='Stop';[Diagnostics.Process]::GetCurrentProcess().PriorityClass='Idle';Add-Type -TypeDefinition ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(CODE).toString('base64')}')));[EnsembleList]::Run()`
    let child: ChildProcess
    try {
      child = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    } catch {
      return ready(null)
    }
    let over = false
    let up = false
    let rest = ''
    let job: { dirs: string[]; out: Ent[][]; now: Ent[]; bad: boolean; done(x: Ent[][]): void } | null = null
    const close = (): void => {
      if (over) return
      over = true
      clearTimeout(slow)
      child.kill()
      ready(null)
      // What it had not answered yet is read the other way.
      job?.done([...job.out, ...job.dirs.slice(job.out.length).map(byNode)])
      job = null
    }
    const slow = setTimeout(close, 20_000)
    child.on('error', close)
    child.on('exit', close)
    child.stdin!.on('error', close)
    child.stdout!.setEncoding('utf8')
    child.stdout!.on('data', (text: string) => {
      const lines = (rest + text).split('\n')
      rest = lines.pop()!
      for (const l of lines) {
        if (!up) {
          if (l.trim() !== 'ready') continue
          up = true
          clearTimeout(slow)
          ready(lister)
          continue
        }
        if (!job) continue
        const dir = job.dirs[job.out.length]
        if (l === '') {
          job.out.push(job.bad ? byNode(dir) : job.now)
          job.now = []
          job.bad = false
          if (job.out.length === job.dirs.length) {
            const { done, out } = job
            job = null
            done(out)
          }
          continue
        }
        if (l === '!') {
          job.bad = true
          continue
        }
        const [a, size, changed, name] = l.split('\t')
        const flags = Number(a)
        const isDir = !!(flags & DIR)
        // A link, or something of a cloud program that only looks like one: asked for itself.
        if (flags & LINK) {
          const e = flags & CLOUD ? { name, dir: isDir, size: Number(size), changed: Number(changed), online: !isDir } : entry(dir, name)
          if (e) job.now.push(e)
        } else if (!isDir && flags & CLOUD) job.now.push({ name, dir: false, size: Number(size), changed: Number(changed), online: true })
        // The room a small file takes is a whole block.
        else job.now.push({ name, dir: isDir, size: isDir ? 0 : Math.ceil(Number(size) / 4096) * 4096, changed: Number(changed) })
      }
    })
    const lister: Lister = {
      list: (dirs) => {
        if (over || !dirs.length) return nodeLister.list(dirs)
        return new Promise((done) => {
          job = { dirs, out: [], now: [], bad: false, done }
          child.stdin!.write(dirs.join('\n') + '\n\n')
        })
      },
      end: close,
    }
  })
}
