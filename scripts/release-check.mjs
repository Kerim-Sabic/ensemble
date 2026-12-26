// Checks a release before anyone can download it. Used by .github/workflows/release.yml, which
// stages every release as a draft, checks what GitHub really holds, and only then makes it public:
//
//   node scripts/release-check.mjs local  <dist> <version>                 the files about to be uploaded
//   node scripts/release-check.mjs plan   <releases.json> <tag>            create, reuse a draft, or refuse
//   node scripts/release-check.mjs uploads <dist> <release.json> <tag>           what to upload, skip or replace on the draft
//   node scripts/release-check.mjs remote <dist> <release.json> <tag> <draft|public>            the draft (or the published release) holds exactly them
//
// Fail closed: any file missing, extra, of another version, of another size or hash, a feed that names
// a file the release does not hold, a Mac feed missing either processor, or a release for the tag that
// is already public, is a failure with a plain reason. A public release is never changed here.
//
// What a release holds (electron-builder.yml names them):
//   Windows   Ensemble-Setup-<v>.exe (+ .blockmap), latest.yml
//   Mac arm64 Ensemble-<v>-arm64.dmg, Ensemble-<v>-arm64-mac.zip (+ a .blockmap each)
//   Mac x64   Ensemble-<v>-x64.dmg, Ensemble-<v>-x64-mac.zip (+ a .blockmap each)
//   both Macs latest-mac.yml (one feed listing both processors' files, scripts/mac-feed.mjs)
//   always    ensemble-<v>.spdx.json, SHA256SUMS.txt (every other file)
//   signed    <installer>.sig for each .exe/.zip/.dmg, and the same signatures in the feeds
//             (scripts/update-sign.mjs; required once src/main/release-key.ts holds a key)
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function installersOf(version) {
  return [`Ensemble-Setup-${version}.exe`, `Ensemble-${version}-arm64.dmg`, `Ensemble-${version}-arm64-mac.zip`, `Ensemble-${version}-x64.dmg`, `Ensemble-${version}-x64-mac.zip`]
}

/** Every file a complete release of `version` holds, sorted. */
export function requiredAssets(version, { signed = false } = {}) {
  const inst = installersOf(version)
  return [...inst, ...inst.map((f) => `${f}.blockmap`), ...(signed ? inst.map((f) => `${f}.sig`) : []), 'latest.yml', 'latest-mac.yml', `ensemble-${version}.spdx.json`, 'SHA256SUMS.txt'].sort()
}

/** The tag a version is released under, and whether it is a prerelease (never made "latest"). */
export function tagOf(version) {
  const m = SEMVER.exec(String(version || ''))
  if (!m) throw new Error(`"${version}" is not a version like 5.6.0.`)
  return { tag: `v${version}`, prerelease: !!m[4], title: `Ensemble ${version}` }
}

// "What's new" in the desktop updater opens the GitHub release. Only include
// the section for the exact tag, keeping the previous generated notes as fallback.
export function releaseNotes(text, tag) {
  if (tagOf(tag.slice(1)).tag !== tag) throw new Error('Unexpected release tag')
  const sections = text.replaceAll('\r\n', '\n').split(/^##[ \t]+/m).slice(1)
  const current = sections.find(s => s.split(/[ \t\n]/, 1)[0] === tag.slice(1))
  const body = current?.split('\n').slice(1).join('\n').trim()
  return whichFile(tag) + (body && body.length < 30000 ? '\n\n## What’s new\n\n' + body : '')
}

/** The release page lists 14 files, of which each person needs one. These lines stand above everything else. */
export function whichFile(tag) {
  const v = tag.slice(1)
  const file = (what, name) => `**${what}:** [${name}](https://github.com/Kerim-Sabic/ensemble/releases/download/${tag}/${name})`
  return ['The one file you need. Everything else in the list below is for updates and checks.', '',
    '- ' + file('Windows', `Ensemble-Setup-${v}.exe`),
    '- ' + file('Mac with Apple silicon (M1 or newer)', `Ensemble-${v}-arm64.dmg`),
    '- ' + file('Mac with Intel', `Ensemble-${v}-x64.dmg`), '',
    'Ensemble already open? It updates by itself on Windows.'].join('\n')
}

// Publishing a maintenance fix on an older branch must not move stable users backwards.
export function makeLatest(releases, tag) {
  const version = tag.slice(1)
  if (tagOf(version).prerelease) return false
  const candidate = version.split('.').map(BigInt)
  for (const release of releases) {
    if (release.draft || release.prerelease) continue
    const old = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(release.tag_name)
    if (!old) continue
    for (let i = 0; i < 3; i++) {
      const previous = BigInt(old[i + 1])
      if (candidate[i] > previous) break
      if (candidate[i] < previous) return false
    }
  }
  return true
}

// ----- the update feeds (the fixed, simple shape electron-builder writes) -----

/** latest.yml / latest-mac.yml as { version, files: [{ url, sha512, size }], path, sha512, signatures }. */
export function parseFeed(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const feed = { version: '', files: [], path: '', sha512: '', signatures: {} }
  let block = ''
  for (const line of lines) {
    if (!line.trim()) continue
    const top = /^([A-Za-z][\w]*):\s*(.*)$/.exec(line)
    if (top) {
      block = top[1]
      const v = top[2].replace(/^'(.*)'$/, '$1').trim()
      if (block === 'version') feed.version = v
      else if (block === 'path') feed.path = v
      else if (block === 'sha512') feed.sha512 = v
      continue
    }
    if (block === 'files') {
      const item = /^\s*-\s*url:\s*(.+)$/.exec(line)
      if (item) feed.files.push({ url: item[1].trim(), sha512: '', size: NaN })
      const field = /^\s+(sha512|size):\s*(.+)$/.exec(line)
      if (field && feed.files.length) {
        const f = feed.files[feed.files.length - 1]
        if (field[1] === 'size') f.size = Number(field[2])
        else f.sha512 = field[2].trim()
      }
    } else if (block === 'ensembleSignatures') {
      const s = /^\s+'?([^':]+)'?:\s*'?([^']*)'?\s*$/.exec(line)
      if (s) feed.signatures[s[1].trim()] = s[2].trim()
    }
  }
  return feed
}

/** SHA256SUMS.txt as a map from file name to hash. */
export function parseSums(text) {
  const out = new Map()
  for (const line of String(text || '').replace(/\r\n/g, '\n').split('\n')) {
    const m = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim())
    if (m) out.set(m[2].trim(), m[1].toLowerCase())
  }
  return out
}

// ----- the local files -----

/**
 * The files about to be uploaded are a complete, consistent release of `version`.
 * `files` maps each name to { size, sha256 (hex), sha512 (base64) } and `text` holds the feeds' and
 * checksums' contents. Returns the problems, empty when there are none.
 */
export function checkLocal({ version, files, text, signed = false }) {
  const problems = []
  const want = requiredAssets(version, { signed })
  const have = [...files.keys()].sort()
  for (const f of want) if (!files.has(f)) problems.push(`Missing ${f}.`)
  for (const f of have) if (!want.includes(f)) problems.push(f.endsWith('.sig') && !signed ? `${f} is here but this app has no update key, so no signatures are expected.` : `${f} does not belong in the ${version} release.`)
  for (const [f, info] of files) if (!(info.size > 0)) problems.push(`${f} is empty.`)

  // The feeds: what installed copies read to update. Every file they name must be in the release, byte for byte.
  const feedCheck = (name, expect) => {
    if (!text[name]) return
    const feed = parseFeed(text[name])
    if (feed.version !== version) problems.push(`${name} says version ${feed.version || '(none)'}, not ${version}.`)
    const urls = feed.files.map((f) => f.url)
    for (const u of expect) if (!urls.includes(u)) problems.push(`${name} does not list ${u}.`)
    for (const u of urls) if (!expect.includes(u)) problems.push(`${name} lists an unexpected file: ${u}.`)
    if (new Set(urls).size !== urls.length) problems.push(`${name} lists a file twice.`)
    for (const f of feed.files) {
      const local = files.get(f.url)
      if (!local) problems.push(`${name} names ${f.url}, which is not in the release.`)
      else {
        if (f.size !== local.size) problems.push(`${name} gives ${f.url} a size of ${f.size}, but the file is ${local.size} bytes.`)
        if (f.sha512 !== local.sha512) problems.push(`${name} has the wrong sha512 for ${f.url}.`)
      }
    }
    if (feed.path && !urls.includes(feed.path)) problems.push(`${name} points its path at ${feed.path}, which it does not list.`)
    if (feed.path && feed.sha512 && files.get(feed.path) && files.get(feed.path).sha512 !== feed.sha512) problems.push(`${name} has the wrong top-level sha512 for ${feed.path}.`)
    // Signatures: in the feed and in the .sig files alike, for every installer the feed lists.
    const installers = urls.filter((u) => /\.(exe|zip|dmg)$/.test(u))
    if (signed) {
      for (const u of installers) {
        const s = feed.signatures[u]
        if (!s) problems.push(`${name} has no signature for ${u}.`)
        else if (text[`${u}.sig`] !== undefined && text[`${u}.sig`].trim() !== s) problems.push(`${u}.sig does not match the signature in ${name}.`)
      }
    } else if (Object.keys(feed.signatures).length) problems.push(`${name} carries signatures but this app has no update key: installed copies would not check them.`)
  }
  const [exe, armDmg, armZip, x64Dmg, x64Zip] = installersOf(version)
  feedCheck('latest.yml', [exe])
  feedCheck('latest-mac.yml', [armZip, armDmg, x64Zip, x64Dmg])

  // SHA256SUMS.txt: every other file, each hash right, nothing else.
  if (text['SHA256SUMS.txt'] !== undefined) {
    const sums = parseSums(text['SHA256SUMS.txt'])
    for (const f of have) {
      if (f === 'SHA256SUMS.txt') continue
      if (!sums.has(f)) problems.push(`SHA256SUMS.txt does not cover ${f}.`)
      else if (sums.get(f) !== files.get(f).sha256) problems.push(`SHA256SUMS.txt has the wrong hash for ${f}.`)
    }
    for (const f of sums.keys()) if (!files.has(f)) problems.push(`SHA256SUMS.txt names ${f}, which is not in the release.`)
    if (sums.has('SHA256SUMS.txt')) problems.push('SHA256SUMS.txt lists itself.')
  }
  return [...new Set(problems)]
}

// ----- GitHub's side -----

/**
 * What to do for this tag, from the list of the repository's releases (drafts included):
 * create a draft, reuse the one draft there is, or refuse. A release that is already public is
 * never touched again: its files stay exactly as published.
 */
export function plan(releases, tag) {
  const mine = (releases || []).filter((r) => r.tag_name === tag)
  const pub = mine.filter((r) => !r.draft)
  if (pub.length) return { action: 'refuse', why: `${tag} is already published (release ${pub[0].id}). A public release is never changed or overwritten; bump the version and tag again.` }
  if (mine.length > 1) return { action: 'refuse', why: `There are ${mine.length} drafts for ${tag} (${mine.map((r) => r.id).join(', ')}). Delete the extra drafts by hand, then run again.` }
  if (mine.length === 1) return { action: 'reuse', id: mine[0].id }
  return { action: 'create' }
}

// A draft may have been edited since the list was read. Validate its identity
// again before planning any file changes and on each side of publication.
export function assertRelease(release, tag, phase) {
  if (!tag?.startsWith('v') || release.tag_name !== tag) throw new Error('Release tag mismatch.')
  if (release.prerelease !== tagOf(tag.slice(1)).prerelease) throw new Error('Release channel mismatch.')
  if (!['draft', 'public'].includes(phase) || release.draft !== (phase === 'draft')) throw new Error('Unexpected publication state.')
}

const digestOf = (a) => (/^sha256:([0-9a-f]{64})$/i.exec(String(a.digest || ''))?.[1] || '').toLowerCase()

/**
 * Which local files still need uploading to the draft. An asset already there with the same size and
 * hash is kept (a re-run does not upload it again); one that differs, or never finished, is deleted
 * and uploaded again; anything on the draft that is not part of this release is deleted.
 */
export function uploads(files, release) {
  if (!release || !release.draft) throw new Error('Files are only ever uploaded to a draft release.')
  const steps = []
  const remote = new Map((release.assets || []).map((a) => [a.name, a]))
  for (const [name, info] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
    const a = remote.get(name)
    if (a && a.state === 'uploaded' && a.size === info.size && digestOf(a) === info.sha256) steps.push({ do: 'skip', name })
    else {
      if (a) steps.push({ do: 'delete', name, id: a.id })
      steps.push({ do: 'upload', name })
    }
  }
  for (const a of release.assets || []) if (!files.has(a.name)) steps.push({ do: 'delete', name: a.name, id: a.id })
  return steps
}

/** GitHub holds exactly the local files: the same names, every upload finished, the same sizes and hashes. */
export function checkRemote(files, release) {
  const problems = []
  const remote = new Map()
  for (const a of release?.assets || []) {
    if (remote.has(a.name)) problems.push(`GitHub holds ${a.name} twice.`)
    remote.set(a.name, a)
  }
  for (const [name, info] of files) {
    const a = remote.get(name)
    if (!a) problems.push(`GitHub does not hold ${name}.`)
    else if (a.state !== 'uploaded') problems.push(`${name} did not finish uploading (state ${a.state}).`)
    else if (a.size !== info.size) problems.push(`GitHub holds ${name} at ${a.size} bytes, not ${info.size}.`)
    else if (!digestOf(a)) problems.push(`GitHub gives no sha256 for ${name}, so it cannot be checked.`)
    else if (digestOf(a) !== info.sha256) problems.push(`GitHub's copy of ${name} has a different sha256.`)
  }
  for (const name of remote.keys()) if (!files.has(name)) problems.push(`GitHub holds ${name}, which is not part of this release.`)
  return problems
}

// ----- reading a folder -----

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const a = createHash('sha256')
    const b = createHash('sha512')
    let size = 0
    fs.createReadStream(file)
      .on('data', (d) => {
        a.update(d)
        b.update(d)
        size += d.length
      })
      .on('error', reject)
      .on('end', () => resolve({ size, sha256: a.digest('hex'), sha512: b.digest('base64') }))
  })
}

/** Every file in `dir` with its size and hashes, and the text of the small ones the checks read. */
export async function readDist(dir) {
  const files = new Map()
  const text = {}
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name)
    if (!fs.statSync(p).isFile()) continue
    files.set(name, await hashFile(p))
    if (/\.(yml|sig)$/.test(name) || name === 'SHA256SUMS.txt') text[name] = fs.readFileSync(p, 'utf8')
  }
  return { files, text }
}

/** Whether this app checks update signatures (src/main/release-key.ts holds a key). */
export function appIsSigned(root) {
  const src = fs.readFileSync(path.join(root, 'src', 'main', 'release-key.ts'), 'utf8')
  return !!(/UPDATE_PUBLIC_KEY\s*=\s*`([^`]*)`/.exec(src)?.[1] || '').trim()
}

// ----- the command line -----

const isMain = !!process.argv[1] && path.basename(process.argv[1]) === 'release-check.mjs' && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const [mode, a, b, tag, phase] = process.argv.slice(2)
  const fail = (lines) => {
    for (const l of lines) console.error(`  - ${l}`)
    process.exit(1)
  }
  const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
  try {
    if (mode === 'local') {
      const { files, text } = await readDist(path.resolve(a))
      const signed = appIsSigned(root)
      const problems = checkLocal({ version: b, files, text, signed })
      if (problems.length) {
        console.error(`The ${b} release is not complete or not consistent:`)
        fail(problems)
      }
      console.log(`The ${b} release is complete: ${files.size} files${signed ? ', update signatures included' : ''}.`)
    } else if (mode === 'latest') {
      console.log(makeLatest(readJson(a), b))
    } else if (mode === 'plan') {
      const p = plan(readJson(a), b)
      if (p.action === 'refuse') fail([p.why])
      console.log(p.action === 'reuse' ? `reuse ${p.id}` : 'create')
    } else if (mode === 'uploads') {
      const { files } = await readDist(path.resolve(a))
      const release = readJson(b)
      assertRelease(release, tag, 'draft')
      for (const s of uploads(files, release)) console.log(`${s.do}\t${s.name}${s.id ? `\t${s.id}` : ''}`)
    } else if (mode === 'remote') {
      const { files } = await readDist(path.resolve(a))
      const release = readJson(b)
      assertRelease(release, tag, phase)
      const problems = checkRemote(files, release)
      if (problems.length) {
        console.error(`GitHub's release ${release.tag_name || ''} does not hold exactly the checked files:`)
        fail(problems)
      }
      console.log(`GitHub holds all ${files.size} files of ${release.tag_name || 'the release'}, each the same size and sha256.`)
    } else if (mode === 'notes') {
      process.stdout.write(releaseNotes(fs.readFileSync(b, 'utf8'), a))
    } else if (mode === 'tag') {
      const t = tagOf(a)
      console.log(`tag=${t.tag}\nprerelease=${t.prerelease}\ntitle=${t.title}`)
    } else {
      fail(['Usage: node scripts/release-check.mjs local|plan|uploads|remote|latest|tag|notes …'])
    }
  } catch (e) {
    fail([e.message])
  }
}
