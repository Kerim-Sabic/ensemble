import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Ctx } from './ctx'
import { findTool, newFindings, readLine, refusePath, runningScans, scanFilm } from '../../src/main/film-scan'

// Film scan: real measurements of real (synthetic) clips with this computer's FFmpeg, bad files
// refused, cancellation and time limits that leave no process behind. Invented clips only.
export default async function checks(c: Ctx): Promise<void> {
  const { check, same } = c
  const never = new AbortController().signal

  // ----- paths refused before anything runs -----
  const refused = ['', 'clip.mp4', '\\\\studio-nas\\share\\clip.mp4', '//studio-nas/share/clip.mp4', '\\\\.\\PhysicalDrive0', '\\\\?\\C:\\clip.mp4', 'https://media.example/clip.mp4', 'file:C:/clip.mp4', 'concat:a.mp4|b.mp4', 'C:\\films\\list.m3u8', 'C:\\films\\notes.txt', 'C:\\films\\NUL', 'C:\\films\\con.mp4', 'C:\\films\\clip.exe']
  check('every unsafe or unsupported path is refused before anything runs', refused.every((p) => refusePath(p) !== null), refused.filter((p) => refusePath(p) === null).join(' | '))
  same('an ordinary local file passes the path check', refusePath(path.resolve('Northwind launch.mp4')), null)

  // ----- reading the log -----
  const f = newFindings()
  const sum = { on: false }
  for (const l of ['[Parsed_showinfo_3 @ 0x1] n:   1 pts:  51200 pts_time:2.04 duration: 512', '[blackdetect @ 0x2] black_start:2 black_end:2.04 black_duration:0.04', '[freezedetect @ 0x3] lavfi.freezedetect.freeze_start: 4.04', '[freezedetect @ 0x3] lavfi.freezedetect.freeze_end: 6.04', '[silencedetect @ 0x4] silence_start: 1', '[silencedetect @ 0x4] silence_end: 2.5 | silence_duration: 1.5', '[Parsed_volumedetect_1 @ 0x5] max_volume: -3.2 dB', '[Parsed_ebur128_2 @ 0x6] Summary:', '    I:         -16.4 LUFS', '    Peak:       -1.1 dBFS']) readLine(l, f, sum)
  same('every kind of line is read', [f.cuts, f.black, f.freezes, f.silences, f.peakDb, f.loudnessLufs, f.truePeakDb], [[2.04], [{ at: 2, end: 2.04 }], [{ at: 4.04, end: 6.04 }], [{ at: 1, end: 2.5 }], -3.2, -16.4, -1.1])

  const ffmpeg = findTool('ffmpeg')
  const ffprobe = findTool('ffprobe')
  if (!ffmpeg || !ffprobe) {
    check('FFmpeg is not on this computer: the live scans are skipped', true)
    same('without ffprobe the scan says what to install', (await scanFilm('C:\\films\\a.mp4', never, { ffprobe: null })).ok, false)
    return
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ens-scan58-'))
  const make = (name: string, args: string[]): string => {
    const out = path.join(dir, name)
    execFileSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', ...args, out], { windowsHide: true })
    return out
  }
  try {
    // A 6.64 s clip: moving pattern, a one-frame black flash at 2.0 s, another moving pattern, a red
    // still (a freeze, 4.04–6.04 s), black at the end; sound with 1.5 s of silence from 1.0 s.
    const clip = make('northwind-cut.mp4', ['-f', 'lavfi', '-i', 'testsrc=d=2:s=320x240:r=25', '-f', 'lavfi', '-i', 'color=black:d=0.04:s=320x240:r=25', '-f', 'lavfi', '-i', 'testsrc2=d=2:s=320x240:r=25', '-f', 'lavfi', '-i', 'color=red:d=2:s=320x240:r=25', '-f', 'lavfi', '-i', 'color=black:d=0.6:s=320x240:r=25', '-f', 'lavfi', '-i', 'sine=f=440:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono', '-f', 'lavfi', '-i', 'sine=f=660:d=4.14', '-filter_complex', '[0:v][1:v][2:v][3:v][4:v]concat=n=5:v=1:a=0[v];[6:a]atrim=0:1.5[s];[5:a][s][7:a]concat=n=3:v=0:a=1[a]', '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac'])
    const r = await scanFilm(clip, never)
    check('a real clip is scanned', r.ok, JSON.stringify(r))
    if (r.ok) {
      const s = r.scan
      const near = (kind: string, at: number, tol = 0.1): boolean => s.moments.some((m) => m.kind === kind && Math.abs(m.at - at) <= tol)
      same('length, size, frame rate and sound', [Math.abs(s.duration - 6.64) < 0.1, s.width, s.height, s.fps, s.hasAudio], [true, 320, 240, 25, true])
      check('the cuts into the red still and into the closing black are found', s.cuts >= 2 && near('cut', 4.04) && near('cut', 6.04), JSON.stringify(s.moments))
      check('the one-frame black flash is found and called a flash', near('black', 2) && s.warnings.some((w) => /1 black flash frame \(2s\)/.test(w)), JSON.stringify(s.warnings))
      check('the red still is found as a freeze from 4.04 s to 6.04 s', s.moments.some((m) => m.kind === 'freeze' && Math.abs(m.at - 4.04) < 0.1 && Math.abs((m.end || 0) - 6.04) < 0.1))
      check('the silence from 1.0 s to 2.5 s is found', s.moments.some((m) => m.kind === 'silence' && Math.abs(m.at - 1) < 0.1 && Math.abs((m.end || 0) - 2.5) < 0.1))
      check('peak and integrated loudness are measured, not guessed', typeof s.peakDb === 'number' && s.peakDb < 0 && typeof s.loudnessLufs === 'number' && s.loudnessLufs < 0 && s.loudnessLufs > -40, `${s.peakDb} dB, ${s.loudnessLufs} LUFS`)
      check('moments are in time order', s.moments.every((m, i) => i === 0 || s.moments[i - 1].at <= m.at))
      const capped = await scanFilm(clip, never, { maxMoments: 2 })
      check('moments are capped, and what was left out is said', capped.ok && capped.scan.moments.length === 2 && capped.scan.warnings.some((w) => /later moments were left out/.test(w)))
    }

    // Displayed orientation: a phone clip stored landscape with a 90° rotation shows portrait.
    const flat = make('harbor-flat.mp4', ['-f', 'lavfi', '-i', 'testsrc2=d=1:s=320x180:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an'])
    const turned = path.join(dir, 'harbor-turned.mp4')
    execFileSync(ffmpeg, ['-hide_banner', '-v', 'error', '-y', '-display_rotation:v:0', '90', '-i', flat, '-c', 'copy', turned], { windowsHide: true })
    const rt = await scanFilm(turned, never)
    same('a rotated clip reports the size as displayed', rt.ok ? [rt.scan.width, rt.scan.height] : rt, [180, 320])
    same('a clip without sound says so', rt.ok ? [rt.scan.hasAudio, rt.scan.warnings.includes('There is no sound track.'), rt.scan.loudnessLufs] : rt, [false, true, undefined])

    // ----- bad files -----
    const junk = path.join(dir, 'junk.mp4')
    fs.writeFileSync(junk, Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)))
    const empty = path.join(dir, 'empty.mp4')
    fs.writeFileSync(empty, '')
    const textual = path.join(dir, 'notes.mov')
    fs.writeFileSync(textual, 'Northwind launch film notes, not a video.')
    const playlist = path.join(dir, 'reel.m3u8')
    const disguised = path.join(dir, 'reel.mp4')
    fs.writeFileSync(disguised, 'ffconcat version 1.0\nfile northwind-cut.mp4\n')
    check('renaming a playlist cannot turn it into a video', !(await scanFilm(disguised, never)).ok)
    fs.writeFileSync(playlist, '#EXTM3U\nhttps://media.example/a.ts\n')
    const folder = path.join(dir, 'folder.mp4')
    fs.mkdirSync(folder)
    const bad = await Promise.all([junk, empty, textual, playlist, path.join(dir, 'missing.mp4'), folder].map((p) => scanFilm(p, never)))
    check('damaged, empty, fake, playlist, missing and folder inputs fail with a plain reason', bad.every((x) => !x.ok && x.error.length > 10 && !x.error.includes(dir)), JSON.stringify(bad))

    // ----- missing tools -----
    same('without ffprobe it says FFmpeg is not installed', (await scanFilm(clip, never, { ffprobe: null })).ok ? 'ok' : 'refused', 'refused')
    const probeOnly = await scanFilm(clip, never, { ffmpeg: null })
    check('a metadata-only scan cannot set reference timing', probeOnly.ok && probeOnly.scan.partial)
    check('without ffmpeg the basics are still given, and what was not measured is said', probeOnly.ok && probeOnly.scan.duration > 6 && probeOnly.scan.moments.length === 0 && probeOnly.scan.warnings.some((w) => /were not measured/.test(w)))

    // ----- cancel and time limits leave nothing running -----
    const long = make('northwind-long.mp4', ['-f', 'lavfi', '-i', 'testsrc2=d=120:s=1280x720:r=30', '-f', 'lavfi', '-i', 'sine=f=440:d=120', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest'])
    const ctrl = new AbortController()
    const started = Date.now()
    const pending = scanFilm(long, ctrl.signal)
    setTimeout(() => ctrl.abort(), 400)
    const cancelled = await pending
    await new Promise((r) => setTimeout(r, 200))
    check('cancelling stops the scan at once and leaves no FFmpeg running', !cancelled.ok && cancelled.error === 'Cancelled.' && Date.now() - started < 5000 && runningScans() === 0, `${JSON.stringify(cancelled)} after ${Date.now() - started} ms, ${runningScans()} running`)
    same('an already cancelled scan does not start', await scanFilm(long, ctrl.signal), { ok: false, error: 'Cancelled.' })
    const partial = await scanFilm(long, never, { timeoutMs: 300 })
    check('a scan that runs out of time returns what it measured and says how far it got', partial.ok && partial.scan.warnings.some((w) => /stopped after 0\.3 s; only the first [\d.]+ s were measured/.test(w)) && runningScans() === 0, JSON.stringify(partial.ok ? partial.scan.warnings : partial))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
