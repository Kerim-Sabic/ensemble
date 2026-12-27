// Offline checks of the release staging: scripts/release-check.mjs on invented release folders (small
// stand-in files, never a real installer), together with the real mac-feed.mjs and update-sign.mjs,
// and the shape of .github/workflows/release.yml. No network, no GitHub, no release is touched.
//
//   node --test scripts/release-check.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeLatest, assertRelease, checkLocal, checkRemote, installersOf, parseFeed, parseSums, plan, readDist, releaseNotes, requiredAssets, tagOf, uploads, whichFile } from './release-check.mjs'
import { mergeMacFeeds } from './mac-feed.mjs'
import { signRelease } from './update-sign.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const V = '9.8.7'
const sha512 = (b) => createHash('sha512').update(b).digest('base64')
const sha256 = (b) => createHash('sha256').update(b).digest('hex')

function feedFor(version, files, at) {
  const lines = [`version: ${version}`, 'files:']
  for (const [name, body] of files) lines.push(`  - url: ${name}`, `    sha512: ${sha512(body)}`, `    size: ${body.length}`)
  lines.push(`path: ${files[0][0]}`, `sha512: ${sha512(files[0][1])}`, `releaseDate: '${at}'`)
  return `${lines.join('\n')}\n`
}

/** A complete invented release folder, built the way the workflow builds it. */
async function makeRelease({ version = V, signed = false, keys } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-check-'))
  const body = (name) => Buffer.from(`invented stand-in for ${name}\n`.repeat(3))
  const put = (name, b = body(name)) => (fs.writeFileSync(path.join(dir, name), b), b)
  const [exe, armDmg, armZip, x64Dmg, x64Zip] = installersOf(version)
  for (const f of installersOf(version)) {
    put(f)
    put(`${f}.blockmap`)
  }
  fs.writeFileSync(path.join(dir, 'latest.yml'), feedFor(version, [[exe, body(exe)]], '2026-12-12T00:00:00.000Z'))
  // Two Mac feeds as the two Mac builds write them, merged by the real script.
  const arm = feedFor(version, [[armZip, body(armZip)], [armDmg, body(armDmg)]], '2026-12-12T00:01:00.000Z')
  const x64 = feedFor(version, [[x64Zip, body(x64Zip)], [x64Dmg, body(x64Dmg)]], '2026-12-12T00:02:00.000Z')
  fs.writeFileSync(path.join(dir, 'latest-mac.yml'), mergeMacFeeds(arm, x64))
  if (signed) await signRelease({ dir, version, secret: keys.privatePem, publicKey: keys.publicPem })
  put(`ensemble-${version}.spdx.json`, Buffer.from('{"spdxVersion":"SPDX-2.3","name":"invented"}'))
  const sums = fs.readdirSync(dir).sort().map((f) => `${sha256(fs.readFileSync(path.join(dir, f)))}  ${f}`)
  fs.writeFileSync(path.join(dir, 'SHA256SUMS.txt'), `${sums.join('\n')}\n`)
  return dir
}

const check = async (dir, version = V, signed = false) => checkLocal({ version, signed, ...(await readDist(dir)) })
const remoteOf = async (dir, patch = (a) => a) => {
  const { files } = await readDist(dir)
  let id = 1
  return { id: 77, tag_name: `v${V}`, draft: true, assets: [...files].map(([name, f]) => patch({ id: id++, name, size: f.size, state: 'uploaded', digest: `sha256:${f.sha256}` })).filter(Boolean) }
}

// ----- local files -----

test('a complete release passes', async () => {
  const dir = await makeRelease()
  assert.deepEqual(await check(dir), [])
  assert.equal((await readDist(dir)).files.size, requiredAssets(V).length)
})

test('every required installer is required: Windows and both Macs', async () => {
  for (const f of installersOf(V)) {
    const dir = await makeRelease()
    fs.rmSync(path.join(dir, f))
    const p = await check(dir)
    assert.ok(p.includes(`Missing ${f}.`), p.join('\n'))
  }
})

test('a Mac feed with only one processor fails (a Mac build that did not make it)', async () => {
  const dir = await makeRelease()
  const feed = fs.readFileSync(path.join(dir, 'latest-mac.yml'), 'utf8')
  const armOnly = feed.split('\n').filter((l, i, all) => !/x64/.test(l) && !(i > 0 && /x64/.test(all[i - 1]) && /sha512|size/.test(l)) && !(i > 1 && /x64/.test(all[i - 2]) && /size/.test(l))).join('\n')
  fs.writeFileSync(path.join(dir, 'latest-mac.yml'), armOnly)
  const p = await check(dir)
  assert.ok(p.some((l) => l.includes(`does not list Ensemble-${V}-x64-mac.zip`)), p.join('\n'))
})

test('the merged Mac feed lists both processors once each, and the merge is idempotent', async () => {
  const dir = await makeRelease()
  const feed = fs.readFileSync(path.join(dir, 'latest-mac.yml'), 'utf8')
  const urls = parseFeed(feed).files.map((f) => f.url)
  assert.deepEqual(urls.sort(), [`Ensemble-${V}-arm64-mac.zip`, `Ensemble-${V}-arm64.dmg`, `Ensemble-${V}-x64-mac.zip`, `Ensemble-${V}-x64.dmg`])
  assert.equal(parseFeed(mergeMacFeeds(feed, feed)).files.length, 4)
})

test('a feed that disagrees with the file fails: size, sha512, version', async () => {
  const dir = await makeRelease()
  fs.appendFileSync(path.join(dir, `Ensemble-Setup-${V}.exe`), 'changed after the feed was written')
  let p = await check(dir)
  assert.ok(p.some((l) => /latest\.yml gives Ensemble-Setup-.* a size/.test(l)) && p.some((l) => /wrong sha512/.test(l)), p.join('\n'))
  const dir2 = await makeRelease()
  const f = path.join(dir2, 'latest.yml')
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(`version: ${V}`, 'version: 9.8.6'))
  p = await check(dir2)
  assert.ok(p.some((l) => l.includes('says version 9.8.6')), p.join('\n'))
})

test('a file of another version, or one that does not belong, fails', async () => {
  const dir = await makeRelease()
  fs.writeFileSync(path.join(dir, 'Ensemble-Setup-9.8.6.exe'), 'old')
  fs.writeFileSync(path.join(dir, 'latest-mac-arm64.yml'), 'left over')
  const p = await check(dir)
  assert.ok(p.includes(`Ensemble-Setup-9.8.6.exe does not belong in the ${V} release.`) && p.includes(`latest-mac-arm64.yml does not belong in the ${V} release.`), p.join('\n'))
})

test('SHA256SUMS.txt must cover every other file with the right hash, and nothing else', async () => {
  const dir = await makeRelease()
  const f = path.join(dir, 'SHA256SUMS.txt')
  const lines = fs.readFileSync(f, 'utf8').trim().split('\n')
  fs.writeFileSync(f, `${lines.slice(1).join('\n').replace(/^[0-9a-f]{8}/m, '00000000')}\n0000000000000000000000000000000000000000000000000000000000000000  gone.exe\n`)
  const p = await check(dir)
  assert.ok(p.some((l) => l.startsWith('SHA256SUMS.txt does not cover')), p.join('\n'))
  assert.ok(p.some((l) => l.startsWith('SHA256SUMS.txt has the wrong hash')), p.join('\n'))
  assert.ok(p.includes('SHA256SUMS.txt names gone.exe, which is not in the release.'), p.join('\n'))
  assert.equal(parseSums('ab'.repeat(32) + ' *x.exe').get('x.exe'), 'ab'.repeat(32))
})

test('signed releases: every installer has its .sig and the feeds carry the same signatures', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const keys = { privatePem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), publicPem: publicKey.export({ type: 'spki', format: 'pem' }).toString() }
  const dir = await makeRelease({ signed: true, keys })
  assert.deepEqual(await check(dir, V, true), [])
  assert.equal((await readDist(dir)).files.size, requiredAssets(V, { signed: true }).length)
  fs.rmSync(path.join(dir, `Ensemble-${V}-x64.dmg.sig`))
  let p = await check(dir, V, true)
  assert.ok(p.includes(`Missing Ensemble-${V}-x64.dmg.sig.`), p.join('\n'))
  const dir2 = await makeRelease({ signed: true, keys })
  fs.writeFileSync(path.join(dir2, `Ensemble-Setup-${V}.exe.sig`), 'AAAA\n')
  p = await check(dir2, V, true)
  assert.ok(p.some((l) => l.includes('.sig does not match the signature in latest.yml')), p.join('\n'))
  // Signatures in a release of an app with no key: installed copies would not check them, so it is a mistake.
  p = await check(await makeRelease({ signed: true, keys }), V, false)
  assert.ok(p.some((l) => l.includes('no update key')), p.join('\n'))
})

// ----- GitHub's side -----

test('plan: create, reuse the one draft, never touch a public release', () => {
  assert.deepEqual(plan([{ id: 1, tag_name: 'v9.8.6', draft: false }], `v${V}`), { action: 'create' })
  assert.deepEqual(plan([{ id: 5, tag_name: `v${V}`, draft: true }], `v${V}`), { action: 'reuse', id: 5 })
  assert.equal(plan([{ id: 5, tag_name: `v${V}`, draft: false }], `v${V}`).action, 'refuse')
  assert.equal(plan([{ id: 5, tag_name: `v${V}`, draft: true }, { id: 6, tag_name: `v${V}`, draft: false }], `v${V}`).action, 'refuse')
  assert.equal(plan([{ id: 5, tag_name: `v${V}`, draft: true }, { id: 6, tag_name: `v${V}`, draft: true }], `v${V}`).action, 'refuse')
})

test('uploads: identical files are kept, different or unfinished ones replaced, strays removed, drafts only', async () => {
  const dir = await makeRelease()
  const { files } = await readDist(dir)
  const exe = `Ensemble-Setup-${V}.exe`
  const zip = `Ensemble-${V}-x64-mac.zip`
  const rel = await remoteOf(dir, (a) => (a.name === exe ? { ...a, digest: `sha256:${'0'.repeat(64)}` } : a.name === zip ? { ...a, state: 'starter' } : a.name === 'latest.yml' ? null : a))
  rel.assets.push({ id: 999, name: 'Ensemble-Setup-9.8.6.exe', size: 3, state: 'uploaded', digest: `sha256:${'1'.repeat(64)}` })
  const steps = uploads(files, rel)
  const of = (what) => steps.filter((s) => s.do === what).map((s) => s.name).sort()
  assert.deepEqual(of('upload'), [zip, exe, 'latest.yml'].sort())
  assert.deepEqual(of('delete'), [zip, exe, 'Ensemble-Setup-9.8.6.exe'].sort())
  assert.equal(of('skip').length, files.size - 3)
  // A re-run against a draft that already holds everything does nothing.
  assert.ok(uploads(files, await remoteOf(dir)).every((s) => s.do === 'skip'))
  await assert.rejects(async () => uploads(files, { ...(await remoteOf(dir)), draft: false }), /only ever uploaded to a draft/)
})

test('remote: GitHub must hold exactly the checked files, finished, same size and sha256', async () => {
  const dir = await makeRelease()
  const { files } = await readDist(dir)
  assert.deepEqual(checkRemote(files, await remoteOf(dir)), [])
  const exe = `Ensemble-Setup-${V}.exe`
  const cases = [
    [(a) => (a.name === exe ? null : a), `GitHub does not hold ${exe}.`],
    [(a) => (a.name === exe ? { ...a, state: 'new' } : a), `${exe} did not finish uploading (state new).`],
    [(a) => (a.name === exe ? { ...a, size: a.size + 1 } : a), 'bytes, not'],
    [(a) => (a.name === exe ? { ...a, digest: `sha256:${'f'.repeat(64)}` } : a), 'different sha256'],
    [(a) => (a.name === exe ? { ...a, digest: undefined } : a), 'gives no sha256'],
  ]
  for (const [patch, want] of cases) {
    const p = checkRemote(files, await remoteOf(dir, patch))
    assert.ok(p.some((l) => l.includes(want)), `${want}\n${p.join('\n')}`)
  }
  const extra = await remoteOf(dir)
  extra.assets.push({ id: 500, name: 'notes.txt', size: 1, state: 'uploaded', digest: `sha256:${'2'.repeat(64)}` })
  assert.ok(checkRemote(files, extra).includes('GitHub holds notes.txt, which is not part of this release.'))
})

test('tags: a version gives its tag and title; a prerelease is never made latest', () => {
  assert.deepEqual(tagOf('5.6.0'), { tag: 'v5.6.0', prerelease: false, title: 'Ensemble 5.6.0' })
  assert.equal(tagOf('5.6.0-beta.1').prerelease, true)
  assert.throws(() => tagOf('5.6'), /not a version/)
})

test('the desktop update link leads to notes for this exact version', () => {
  const log = ['# Changelog', '## 8.0.10', 'Another release', '## 8.0.1 (2026-12-20)', '',
    '- Try **Work**', '', '### More', 'The guide', '## 8.0.1-beta.1', 'Preview'].join('\r\n')
  assert.equal(releaseNotes(log, 'v8.0.1'), whichFile('v8.0.1') + '\n\n## What’s new\n\n- Try **Work**\n\n### More\nThe guide')
  assert.equal(releaseNotes(log, 'v8.0.1-beta.1'), whichFile('v8.0.1-beta.1') + '\n\n## What’s new\n\nPreview')
  assert.equal(releaseNotes(log, 'v8.0.0'), whichFile('v8.0.0'))
  assert.throws(() => releaseNotes(log, 'v8.*'), /not a version/)
})

test('the release page says first which one file a person needs, by the names the release really carries', () => {
  const says = releaseNotes('', `v${V}`)
  const named = [...says.matchAll(/\[([^\]]+)\]\((\S+)\)/g)].map((m) => [m[1], m[2]])
  assert.deepEqual(named.map(([name]) => name), installersOf(V).filter((name) => /\.(exe|dmg)$/.test(name)))
  for (const [name, link] of named) assert.equal(link, `https://github.com/Kerim-Sabic/ensemble/releases/download/v${V}/${name}`)
})

test('the feed reader reads the shape electron-builder writes, signatures included', () => {
  const f = parseFeed(`version: ${V}\nfiles:\n  - url: a.zip\n    sha512: AAA=\n    size: 12\n  - url: b.dmg\n    sha512: BBB=\n    size: 34\npath: a.zip\nsha512: AAA=\nreleaseDate: '2026-12-12T00:00:00.000Z'\nensembleSignatures:\n  'a.zip': 'c2ln'\n  'b.dmg': 'c2ln'\n`)
  assert.equal(f.version, V)
  assert.deepEqual(f.files, [{ url: 'a.zip', sha512: 'AAA=', size: 12 }, { url: 'b.dmg', sha512: 'BBB=', size: 34 }])
  assert.equal(f.path, 'a.zip')
  assert.deepEqual(f.signatures, { 'a.zip': 'c2ln', 'b.dmg': 'c2ln' })
})

test('draft reuse requires the same tag, publication state and channel', () => {
  const draft = { draft: true, tag_name: 'v5.6.0', prerelease: false }
  assertRelease(draft, 'v5.6.0', 'draft')
  assertRelease({ ...draft, draft: false }, 'v5.6.0', 'public')
  assert.throws(() => assertRelease(draft, 'v5.6.1', 'draft'), /tag mismatch/)
  assert.throws(() => assertRelease(draft, 'v5.6.0', 'public'), /state/)
  assert.throws(() => assertRelease({ ...draft, prerelease: true }, 'v5.6.0', 'draft'), /channel/)
  assert.throws(() => assertRelease({ ...draft, tag_name: 'v5.6.0-beta.1' }, 'v5.6.0-beta.1', 'draft'), /channel/)
})

test('publishing a maintenance release never supersedes a newer stable version', () => {
  const existing = [{ tag_name: 'v5.10.0' }, { tag_name: 'v6.0.0', draft: true }, { tag_name: 'v7.0.0-beta.1', prerelease: true }]
  assert.equal(makeLatest(existing, 'v5.9.10'), false)
  assert.equal(makeLatest(existing, 'v5.10.1'), true)
  assert.equal(makeLatest(existing, 'v6.0.0-beta.1'), false)
  assert.equal(makeLatest([], 'v1.0.0'), true)
})

// ----- the workflow -----

test('a release runs the same mandatory checks as a branch, on its own commit, without release credentials', () => {
  const workflow = (name) => fs.readFileSync(path.join(root, '.github', 'workflows', name), 'utf8')
  const ci = workflow('ci.yml')
  const verify = workflow('release.yml').split('\n  verify:\n')[1]?.split('\n  windows:\n')[0]
  assert.ok(verify, 'the release has a verification job')
  assert.match(verify, /^    uses: \.\/\.github\/workflows\/ci\.yml$/m)
  assert.match(verify, /^      contents: read$/m)
  assert.doesNotMatch(verify, /secrets:|: write|continue-on-error|\bif:/)
  assert.match(ci, /^  workflow_call:/m)
  assert.match(ci, /^    branches: \['\*\*'\]/m, 'branch pushes still trigger CI')
  assert.match(ci, /^    tags-ignore: \['v\*'\]/m, 'the release already runs CI on version tags')
  assert.match(ci, /^  pull_request:/m)
  const required = ci.split('\n  windows:\n')[1]?.split('\n  macos:\n')[0]
  assert.ok(required)
  assert.doesNotMatch(required, /continue-on-error|\bif:|ENSEMBLE_ONLY/)
  // The list is shared out over several computers: every part of it has one, and one that fails stops no other.
  for (const [name, job] of [['windows', required], ['macos', ci.split('\n  macos:\n')[1]]]) {
    const parts = job.match(/^        part: \[([\d, ]+)\]$/m)?.[1].split(',').map(Number)
    const of = Number(job.match(/^          ENSEMBLE_PART: \$\{\{ matrix\.part \}\}\/(\d+)$/m)?.[1])
    assert.deepEqual(parts, Array.from({ length: of }, (_, i) => i + 1), `${name}: every part of the checks has a computer`)
    assert.match(job, /^      fail-fast: false$/m)
  }
  for (const cmd of [
    'pnpm typecheck', 'node --test scripts/release-check.test.mjs', 'node --test scripts/packaging-deps.test.mjs',
    'pnpm update:loopback', 'pnpm av:loopback', 'pnpm av:loopback --labelled',
    'pnpm audit --prod --audit-level high', 'pnpm auto-test'
  ]) {
    assert.ok(required.split('\n').some((line) => line.trim().replace(/^- /, '') === 'run: ' + cmd), cmd)
  }
})

test('the workflow stages a draft, checks it, and publishes only a complete release from a pushed tag', () => {
  const wf = fs.readFileSync(path.join(root, '.github', 'workflows', 'release.yml'), 'utf8')
  const job = (name) => {
    const start = wf.indexOf(`\n  ${name}:\n`)
    const next = wf.slice(start + 3).search(/\n {2}[a-z][\w-]*:\n/)
    return next < 0 ? wf.slice(start) : wf.slice(start, start + 3 + next)
  }
  const mac = job('mac')
  const pub = job('publish')
  assert.match(job('windows'), /^        run: pnpm av:loopback --packed$/m)
  assert.match(job('windows'), /^        run: pnpm --dir vendor\/operator audit --prod --audit-level high$/m)
  assert.match(job('windows'), /^        run: node --test scripts\/operator\/selector-deps.test.mjs$/m)
  assert.ok(!/continue-on-error/.test(mac), 'a Mac build may not fail quietly')
  assert.ok(/fail-fast:\s*false/.test(mac), 'both Mac builds run to the end, so a re-run redoes only the failed one')
  assert.ok(/needs:\s*\[verify, windows, mac\]/.test(pub))
  assert.ok(pub.includes("!cancelled() && needs.verify.result == 'success' && needs.windows.result == 'success' && needs.mac.result == 'success'"), 'publishing needs passing checks and every build')
  assert.ok(pub.includes("STAGE: ${{ github.event_name == 'push' && github.ref_type == 'tag' }}"), 'only a pushed tag stages')
  assert.ok(!/--clobber/.test(wf), 'nothing is ever overwritten blindly')
  assert.ok(!/gh release (create|upload)/.test(pub), 'no shortcut that publishes or uploads outside the draft')
  const create = pub.slice(pub.indexOf('-X POST "repos/$GITHUB_REPOSITORY/releases"'), pub.indexOf('--jq .id'))
  assert.ok(create.length > 0 && /-F draft=true/.test(create) && !/draft=false/.test(create), 'the release is created as a draft')
  assert.ok(pub.includes('release-check.mjs notes "$TAG" CHANGELOG.md') && create.includes('-f body="$notes"'),
    'only the selected section is sent as a raw field on creation')
  assert.equal((pub.match(/-F draft=false/g) || []).length, 1, 'exactly one step makes it public')
  const order = ['release-check.mjs local dist', 'release-check.mjs plan', 'release-check.mjs uploads', 'release-check.mjs remote dist release.json', '-F draft=false']
  let at = -1
  for (const step of order) {
    const i = pub.indexOf(step, at + 1)
    assert.ok(i > at, `${step} comes after the step before it`)
    at = i
  }
  assert.ok(/-F draft=true --jq \.draft \| grep -qx true/.test(pub), 'a published release that does not check out goes back to a draft')
  assert.ok(/latest-mac-arm64\.yml latest-mac-x64\.yml/.test(pub) && /both Mac builds are required/.test(pub), 'the Mac feed needs both processors')
  // Every step that changes GitHub only runs when staging.
  for (const name of ['Stage the files on a draft release', 'Check what GitHub holds before publishing', 'Publish the release', 'Build-provenance attestation for every file in the release']) {
    const i = pub.indexOf(`- name: ${name}`)
    assert.ok(i >= 0, name)
    assert.ok(/^\s+if: \$\{\{ env\.STAGE == 'true' \}\}/m.test(pub.slice(i, i + 400)), `${name} runs only for a pushed tag`)
  }
})
