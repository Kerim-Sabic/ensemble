// Technical checks on files explicitly named in Goal options. No discovery, uploads or media grants.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { localFilePath } from '@shared/clip-readiness'
import { goalProductsProblem, type GoalFileCheck, type GoalProduct } from '@shared/goal-products'
import { findTool, refusePath } from './film-scan'

const run = promisify(execFile)
const key = (...parts: (string | number)[]): string => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
// On Windows a file just written can be stamped slightly before Date.now(). Also compare
// its pre-goal fingerprint, so an unchanged output never passes within that clock margin.
const CLOCK_MARGIN_MS = 2

function folder(cwd: string): { root: string; scope: string } | null {
  if (!localFilePath(cwd) || !path.isAbsolute(cwd)) return null
  try {
    const root = fs.realpathSync.native(cwd)
    if (!localFilePath(root)) return null
    const st = fs.statSync(root)
    return st.isDirectory() ? { root, scope: key(root, st.dev, st.ino) } : null
  } catch {
    return null
  }
}

type Snapshot = { file: string; stamp: string; bytes: number; modified: number }

/** Walk only the named path. Reject a link or junction before following it into another folder. */
function snapshot(root: string, name: string): Snapshot | string {
  try {
    let file = root
    for (const part of name.split('/')) {
      file = path.join(file, part)
      if (fs.lstatSync(file).isSymbolicLink()) return 'Choose a file inside the folder without links or junctions.'
    }
    const real = fs.realpathSync.native(file)
    if (!localFilePath(real) || path.relative(file, real) !== '') return 'The file is outside the selected folder.'
    const st = fs.statSync(real, { bigint: true })
    if (!st.isFile()) return 'The path must name a regular file.'
    const stamp = key(String(st.dev), String(st.ino), String(st.mtimeNs), String(st.ctimeNs), String(st.size))
    return { file: real, stamp, bytes: Number(st.size), modified: Number(st.mtimeMs) }
  } catch {
    return 'The file is missing or cannot be read.'
  }
}

/** Ignore any scope or baseline supplied over IPC. An unchanged old output is not a new deliverable. */
export function bindGoalProducts(cwd: string, products?: GoalProduct[]): GoalProduct[] | undefined {
  const problem = goalProductsProblem(products)
  if (problem) throw new Error(problem)
  if (!products?.length) return
  const at = folder(cwd)
  if (!at) throw new Error('Choose a local chat folder before requiring files.')
  return products.map(p => {
    const name = p.path.trim().replace(/\\/g, '/')
    const old = snapshot(at.root, name)
    return { path: name, kind: p.kind, scope: at.scope, before: typeof old === 'string' ? undefined : old.stamp }
  })
}

type Result = Pick<GoalFileCheck, 'state' | 'detail'>
export type GoalVideoProbe = (file: string, audio: boolean, signal: AbortSignal) => Promise<Result>
const passed = (detail: string): Result => ({ state: 'passed', detail })
const failed = (detail: string): Result => ({ state: 'failed', detail })
const unresolved = (detail: string): Result => ({ state: 'unverified', detail })

// Restrict demuxers as well as protocols. A renamed playlist must never open a second input.
// Require a decoded picture (capital V excludes cover art), then check the first audio stream
// separately so a missing or silent track can never be mistaken for a failed picture check.
export const probeGoalVideo: GoalVideoProbe = async (file, audio, signal) => {
  const refused = refusePath(file)
  if (refused) return failed(refused)
  const ffmpeg = findTool('ffmpeg')
  if (!ffmpeg) return unresolved('Video unchecked. Local FFmpeg is unavailable. Make it available and resume to check again.')
  const decode = async (args: string[]): Promise<string | null> => {
    const { stdout, stderr } = await run(ffmpeg, [
      '-nostdin', '-hide_banner', '-v', 'error', '-xerror', '-nostats', '-progress', 'pipe:1',
      '-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,avi,mpeg,mpegts,asf,flv,gif,ogg',
      '-i', 'file:' + file, ...args, '-f', 'null', '-',
    ], { signal, windowsHide: true, maxBuffer: 256 * 1024, killSignal: 'SIGKILL', encoding: 'utf8' })
    // A truncated Matroska stream can print "File ended prematurely" at error level
    // while returning 0 and progress=end. Never treat a partial decode as a pass.
    return stderr.trim() ? null : stdout
  }
  let picture = false
  try {
    const video = await decode(['-map', '0:V:0'])
    if (!video || !/^progress=end\s*$/m.test(video) || !/^frame=\s*[1-9]\d*\s*$/m.test(video)) return failed('Video did not decode to completion. Check the export for errors.')
    picture = true
    if (!audio) return passed('Video decoded. Sound was not checked.')
    // Measure signal, not audibility or quality. After removing leading silence, count output
    // duration from zero, so an empty track or an initial timestamp offset cannot claim sound.
    const sound = await decode(['-map', '0:a:0', '-af', 'silenceremove=start_periods=1:start_threshold=-90dB:detection=peak,asetpts=N/SR/TB'])
    if (sound === null) return failed('Video decoded. The first audio track did not decode to completion.')
    if (!/^progress=end\s*$/m.test(sound)) return unresolved('Video decoded. The audio check did not finish.')
    if (!/^out_time_us=[1-9]\d*\s*$/m.test(sound)) return failed('Video decoded. The first audio track is empty or silent at −90 dB.')
    return passed('Video decoded. The first audio track contains a signal above −90 dB.')
  } catch (e) {
    const err = e as { code?: unknown; stderr?: string }
    if (signal.aborted) return unresolved('The local media check stopped before it finished. Try again.')
    if (typeof err.code !== 'number' || /(?:unrecognized option|no such filter)/i.test(err.stderr || '')) {
      return unresolved('FFmpeg could not run this check. Check the local installation and try again.')
    }
    if (!picture) return failed('Video could not be decoded. Check the export and its format.')
    return failed(/matches no streams/i.test(err.stderr || '') ? 'Video decoded. No audio track was found.' : 'Video decoded. The first audio track could not be decoded.')
  }
}

/** Re-check all file identities at the end, including files checked before a slower video. */
export async function checkGoalProducts(
  cwd: string, products: GoalProduct[], createdAt: number, signal: AbortSignal, probe: GoalVideoProbe = probeGoalVideo,
): Promise<GoalFileCheck[]> {
  const problem = goalProductsProblem(products)
  if (problem || !products?.length) return [{ path: 'File checks', ...unresolved(problem || 'No required files were specified.') }]
  const at = folder(cwd)
  const files: GoalFileCheck[] = []
  const stamps = new Map<string, string>()
  for (const p of products) {
    const name = p.path
    let result: Result
    if (!at || p.scope !== at.scope || name.includes('\\')) result = unresolved('The original chat folder is unavailable or has changed. Restore it to check these files.')
    else if (signal.aborted) result = unresolved('The file check did not finish. Try again.')
    else {
      const current = snapshot(at.root, name)
      if (typeof current === 'string') result = failed(current)
      else if (!current.bytes) result = failed('The file is empty.')
      else if (!Number.isFinite(createdAt) || current.modified + CLOCK_MARGIN_MS < createdAt || current.stamp === p.before) result = failed('The file has not been updated for this goal.')
      else {
        stamps.set(name, current.stamp)
        try {
          result = p.kind === 'file' ? passed('Nonempty file updated for this goal.') : await probe(current.file, p.kind === 'video-audio', signal)
        } catch {
          result = unresolved('The local media check did not finish. Try again.')
        }
        files.push({ path: name, bytes: current.bytes, modified: current.modified, ...result })
        continue
      }
    }
    files.push({ path: name, ...result })
  }
  const end = folder(cwd)
  return files.map(f => {
    if (f.state !== 'passed') return f
    const last = end && at?.scope === end.scope && snapshot(end.root, f.path)
    return !signal.aborted && last && typeof last !== 'string' && last.stamp === stamps.get(f.path)
      ? f : { path: f.path, ...unresolved('The file changed or the check stopped. Check the finished version again.') }
  })
}
