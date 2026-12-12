// Run on Windows with ffmpeg and ffprobe on PATH via node --test scripts/check-film.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const dir = mkdtempSync(join(tmpdir(), 'film checks '))
const check = (video, ...args) => {
  const p = spawnSync('powershell.exe', ['-NoProfile', '-File', 'resources/skills/film-production/check-film.ps1', '-Video', video, ...args],
    { encoding: 'utf8', timeout: 30000 })
  if (p.error) throw p.error
  return { status: p.status, ...JSON.parse(p.stdout) }
}
const make = (name, source, audio) => {
  const video = join(dir, name)
  execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', source + ':s=320x180:r=24',
    ...(audio ? ['-f', 'lavfi', '-i', audio, '-c:a', 'aac'] : []), '-t', '2', '-c:v', 'libx264', video])
  return video
}

test('local film export checks', { skip: process.platform !== 'win32' }, async t => {
  const good = make('Cut [1].mp4', 'testsrc2=d=2', 'sine=frequency=330')
  const still = make('Hold.mov', 'color=c=teal', null)
  const bad = make('Blank.mp4', 'color=c=black', 'anullsrc=r=48000')
  await t.test('the optional twelve-frame sheet never replaces an existing file', () => {
    const path = join(dir, 'Contact sheet.png')
    const r = check(good, '-Sheet', path)
    assert.equal(r.status, 0)
    const png = readFileSync(path)
    assert.equal(png.readUInt32BE(16), 1176)
    assert.equal(png.readUInt32BE(20), 894)
    assert.equal(check(still, '-Sheet', path).status, 2)
    assert.deepEqual(readFileSync(path), png)
  })
  await t.test('motion and sound decode with matching requirements', () => {
    const r = check(good, '-RequireAudio', '-Width', '320', '-Height', '180', '-Fps', '24', '-Seconds', '2')
    assert.equal(r.status, 0)
    assert.equal(r.result, 'technical-pass')
    assert.equal(r.frames, 48)
    assert.equal(r.audio, 'aac')
    assert.ok(r.peakDb < 0 && r.peakDb > -50)
  })
  await t.test('wrong size, speed and duration all fail', () => {
    const r = check(good, '-Width', '1920', '-Height', '1080', '-Fps', '60', '-Seconds', '10')
    assert.equal(r.status, 1)
    assert.equal(r.failures.length, 4)
  })
  await t.test('phone orientation, a single black frame and shifted audio survive export checks', () => {
    const cut = join(dir, 'Cut with gap.mp4')
    const phone = join(dir, 'Phone.mp4')
    execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=24:d=2',
      '-itsoffset', '0.35', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=2', '-vf', "drawbox=c=black:t=fill:enable='eq(n,13)'",
      '-c:v', 'libx264', '-c:a', 'aac', cut])
    const spin = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-display_rotation:v:0', '90', '-i', cut, '-c', 'copy', phone])
    if (spin.status) execFileSync('ffmpeg', ['-v', 'error', '-nostdin', '-i', cut, '-c', 'copy', '-metadata:s:v:0', 'rotate=90', phone])
    const r = check(phone, '-Width', '180', '-Height', '320', '-RequireAudio')
    assert.deepEqual([r.status, r.result, r.width, r.height], [0, 'inspect', 180, 320])
    assert.ok(r.cues.some(c => c.kind === 'black' && Math.abs(c.at * 24 - 13) < 0.01 && Math.abs(c.duration * 24 - 1) < 0.01))
    assert.ok(r.audioOffsetSeconds > 0.3 && r.audioOffsetSeconds < 0.4)
    assert.ok(r.warnings.some(w => w.includes('opening')) && r.warnings.some(w => w.includes('ending')))
  })
  await t.test('an intentional silent hold needs inspection', () => {
    const r = check(still)
    assert.equal(r.status, 0)
    assert.equal(r.result, 'inspect')
    assert.ok(r.cues.some(c => c.kind === 'freeze' && c.at === 0))
  })
  await t.test('missing mandatory sound fails', () => {
    const r = check(still, '-RequireAudio')
    assert.equal(r.status, 1)
    assert.deepEqual(r.failures, ['Missing required audio'])
  })
  await t.test('silent audio track fails and black frames are flagged', () => {
    const r = check(bad, '-RequireAudio')
    assert.equal(r.status, 1)
    assert.ok(r.failures.some(f => f.includes('silent')))
    assert.ok(r.cues.some(c => c.kind === 'black'))
    assert.ok(r.cues.some(c => c.kind === 'silence'))
  })
  await t.test('a damaged file never earns a pass', () => {
    const path = join(dir, 'unreadable.mp4')
    writeFileSync(path, 'not a movie')
    const r = check(path)
    assert.equal(r.status, 2)
    assert.equal(r.result, 'incomplete')
  })
  await t.test('portrait WebM locates mid-clip defects and respects decoder errors even on exit zero', () => {
    const path = join(dir, 'Portrait.webm')
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=360x640:r=30:d=5',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5', '-vf', "drawbox=c=black:t=fill:enable='between(t,1,2.1)'",
      '-af', "volume=0:enable='between(t,2.5,4.1)'", '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8',
      '-c:a', 'libopus', path])
    // Different FFmpeg builds may log a packet error for this Opus stream.
    const probe = spawnSync('ffmpeg', ['-nostdin', '-v', 'level+error', '-xerror', '-i', path, '-f', 'null', '-'], { encoding: 'utf8' })
    const r = check(path, '-Width', '360', '-Height', '640', '-Fps', '30', '-RequireAudio')
    if (probe.status || /\[(error|fatal|panic)\]/.test(probe.stderr)) {
      assert.equal(r.result, 'incomplete')
      assert.equal(r.status, 2)
    } else {
      assert.equal(r.result, 'inspect')
    }
    if (!probe.status) {
      assert.equal(r.frames, 150)
      assert.ok(r.cues.some(c => c.kind === 'black' && Math.abs(c.at - 1) < .05))
      assert.ok(r.cues.some(c => c.kind === 'silence' && Math.abs(c.at - 2.5) < .05))
    }
  })
})
