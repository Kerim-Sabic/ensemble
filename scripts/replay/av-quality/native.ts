// Optional local MP4 edition for Studio and reviewers that cannot open AVI.
//   node scripts/replay/av-quality/native.ts <new-folder> [--seed N]
// Only the synthetic fixtures generated below are encoded. No uploads or provider requests.
import { execFileSync } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { build, seedProblem, type Key } from './core.ts'
import { FPS, HEIGHT, RATE, WIDTH, readClip, type Clip } from './media.ts'
import { writeNew } from './run.ts'

const digest = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex')
const opts = { timeout: 30_000, windowsHide: true, maxBuffer: 32 * 1024 * 1024 }
const decode = (f: string, args: string[]): Buffer =>
  execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-nostdin', '-i', f, ...args, 'pipe:1'], opts)

// Check the export against its source before writing a key. A video with no audio
// must stay distinct from one with a silent track. AAC can add a final padded block.
function verify(file: string, expected: Clip): void {
  const { streams } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries',
    'stream=codec_type,avg_frame_rate,start_time,duration', '-of', 'json', file], opts).toString())
  const [v, a] = streams
  if (v?.codec_type !== 'video' || v.avg_frame_rate !== FPS + '/1' || Number(v.start_time) !== 0 ||
    (a?.codec_type === 'audio') !== !!expected.sound || (a && Number(a.start_time) !== 0)) {
    throw Error('Unexpected MP4 streams or clocks in ' + file)
  }
  const rgb = decode(file, ['-map', '0:v:0', '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo'])
  const pixels = WIDTH * HEIGHT
  if (rgb.length !== pixels * 3 * expected.frames.length) throw Error('Frame count changed in ' + file)
  for (let i = 0; i < expected.frames.length; i++) {
    const frame = expected.picture(i)
    let error = 0
    // Check a grid on every frame, including the final frame and any between-sample reaction.
    for (let y = 2; y < HEIGHT; y += 4) for (let x = 2; x < WIDTH; x += 4) {
      const p = y * WIDTH + x
      const original = expected.rgb(frame[p])
      for (let j = 0; j < 3; j++) error += Math.abs(original[j] - rgb[3 * (pixels * i + p) + j])
    }
    if (error / (3 * pixels / 16) > 4) throw Error('Picture mismatch on frame ' + i + ' in ' + file)
  }
  if (!expected.sound) return
  const pcm = decode(file, ['-map', '0:a:0', '-ar', String(RATE), '-ac', '1', '-f', 's16le'])
  const original = expected.sound
  if (pcm.length < original.length * 2 || pcm.length >= (original.length + 1024) * 2)
    throw Error('Unexpected audio length in ' + file)
  for (let i = 0; i < original.length; i += RATE / FPS) {
    let before = 0, after = 0, overlap = 0
    for (let j = i; j < i + RATE / FPS; j++) {
      const sample = pcm.readInt16LE(j * 2)
      before += original[j] ** 2
      after += sample ** 2
      overlap += sample * original[j]
    }
    if (before ? !after || overlap < 0.8 * Math.sqrt(before * after) : after > (RATE / FPS) * 200 ** 2)
      throw Error('Sound changed near ' + i / RATE + ' s in ' + file)
  }
}

function encode(source: Buffer): Buffer {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-av-'))
  const f = path.join(dir, 'clip.mp4')
  try {
    // AAC at 48 kHz keeps the clip on a standard playback clock. The check below
    // resamples to the original PCM rate before comparing each frame's sound.
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-nostdin', '-n', '-f', 'avi', '-i', 'pipe:0',
      '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-bf', '0',
      '-crf', '12', '-threads', '1', '-c:a', 'aac', '-ar', '48000', '-aac_coder', 'fast', '-b:a', '160k', '-movflags', '+faststart', f],
    { ...opts, input: source })
    verify(f, readClip(source))
    return fs.readFileSync(f)
  } finally {
    if (fs.existsSync(f)) fs.unlinkSync(f)
    fs.rmdirSync(dir)
  }
}

function writeNative(out: string, seed: number): Key {
  const { files, key } = build(seed)
  const blind = path.join(out, 'blind')
  let reference: Buffer | undefined
  for (const clip of key.clips.filter(c => c.readable)) {
    const encoded = encode(files.get('clips/' + clip.code + '.avi') as Buffer)
    files.set('clips/' + clip.code + '.mp4', encoded)
    clip.sha256 = digest(encoded)
    if (clip.track === 'audible') reference ??= encoded
  }
  // As with the AVI edition, a plausible header has no playable picture or audio samples.
  for (const clip of key.clips.filter(c => !c.readable)) {
    const at = reference?.indexOf('mdat') ?? -1
    if (!reference || at < 4 || reference.indexOf('moov') < 4 || reference.indexOf('moov') >= at) throw Error('Missing MP4 index')
    const truncated = reference.subarray(0, at + 4)
    clip.sha256 = digest(truncated)
    files.set('clips/' + clip.code + '.mp4', truncated)
  }
  // Container changes produce a distinct ID. An AVI answer sheet cannot be scored against this key.
  const { format, id, ...body } = key
  key.id = digest(JSON.stringify(body)).slice(0, 12)
  // Claim a new directory only after every encode and decode succeeded.
  fs.mkdirSync(path.dirname(out), { recursive: true })
  fs.mkdirSync(out)
  fs.mkdirSync(path.join(blind, 'clips'), { recursive: true })
  for (const [name, bytes] of files) {
    if (name.endsWith('.avi')) continue
    const content = name === 'README.md' ? String(bytes).replaceAll('.avi', '.mp4')
      : name === 'answers.json' ? String(bytes).replace(id, key.id) : bytes
    writeNew(path.join(blind, name), content)
  }
  fs.mkdirSync(path.join(out, 'key'))
  writeNew(path.join(out, 'key/key.json'), JSON.stringify({ ...key, format }, null, 2) + '\n')
  return key
}

const [dir, flag, value, ...extra] = process.argv.slice(2)
const seed = flag === undefined ? randomInt(1, 2 ** 31) : /^\d+$/.test(value ?? '') ? Number(value) : NaN
if (!dir || dir.startsWith('--') || extra.length || (flag !== undefined && flag !== '--seed') || seedProblem(seed)) {
  console.error('Usage: node scripts/replay/av-quality/native.ts <new-folder> [--seed N]')
  if (seedProblem(seed)) console.error(seedProblem(seed))
  process.exitCode = 2
} else if (fs.existsSync(dir)) {
  console.error('Choose a new output folder. Existing files are never replaced.')
  process.exitCode = 2
} else {
  try {
    const out = path.resolve(dir)
    const key = writeNative(out, seed)
    console.log('Made MP4 benchmark %s. Verified %d playable clips. Give only %s to a reviewer.',
      key.id, key.clips.filter(c => c.readable).length, path.join(out, 'blind'))
  } catch (e) {
    console.error('MP4 benchmark failed. Check FFmpeg, FFprobe and the output directory.', (e as Error).message)
    process.exitCode = 1
  }
}
