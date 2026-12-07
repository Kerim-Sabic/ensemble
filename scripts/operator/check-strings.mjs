// The "no n8n" build check for the Operator.
//
//   node scripts/operator/check-strings.mjs        exits 1 and lists every hit
//
// What ships as the Operator is: the engine source (vendor/operator, minus its own
// node_modules), Ensemble's built main process (out/main when it exists) and the installed
// third-party packages of the engine. The first two must contain NO n8n or Nod name, no
// n8n host, no analytics host. Third-party packages are scanned for hosts only, because a
// library may legitimately mention a name in its own docs.
//
// NOTICE and LICENSE are not scanned: Apache-2.0 requires the n8n attribution in them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

/** Hosts and endpoints that must never appear in anything we ship. Case-insensitive. */
export const FORBIDDEN_HOSTS = [
  { name: 'n8n host', re: /n8n\.(?:io|cloud)\b/i },
  { name: 'n8n webhook', re: /internal\.users\.n8n|\/webhook\/nod\//i },
  { name: 'Composio proxy', re: /composio\.n8n/i },
  { name: 'PostHog', re: /posthog/i },
  { name: 'phc_ project key', re: /\bphc_[A-Za-z0-9]{20,}/ },
  { name: 'OTLP exporter default', re: /OTEL_EXPORTER_OTLP/ },
  { name: 'Nod attribution', re: /nod\.n8n/i },
]

/** Names that must not appear in our own code: the product name Nod (as a word) and n8n. */
export const FORBIDDEN_NAMES = [
  { name: 'n8n name', re: /n8n/i },
  { name: 'Nod name', re: /\bNod(?:'s|’s)?\b/ },
]

const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.json', '.md', '.yml', '.yaml', '.html', '.txt', '.ps1', '.py', '.go', '.sh', '.svg', '.nsi'])

function* walk(dir, skip) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (skip(full, entry)) continue
    if (entry.isDirectory()) yield* walk(full, skip)
    else if (entry.isFile()) yield full
  }
}

function scanFile(file, patterns, hits, label) {
  if (!SOURCE_EXT.has(path.extname(file).toLowerCase())) return
  let text
  try {
    const stat = fs.statSync(file)
    if (stat.size > 6 * 1024 * 1024) return
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return
  }
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    for (const { name, re } of patterns) {
      if (re.test(lines[i])) hits.push({ area: label, file: path.relative(root, file).replaceAll('\\', '/'), line: i + 1, rule: name, text: lines[i].trim().slice(0, 140) })
    }
  }
}

export function scan({ includeOut = true, includeModules = true } = {}) {
  const hits = []
  const vendor = path.join(root, 'vendor', 'operator')
  const own = [
    path.join(vendor, 'src'),
    path.join(vendor, 'desktop', 'runtime'),
    path.join(vendor, 'desktop', 'scripts'),
    path.join(vendor, 'desktop', 'licenses'),
    path.join(root, 'src', 'main', 'operator'),
    path.join(root, 'src', 'shared', 'operator-api.ts'),
    // The Operator inside Ensemble (OpShell): the teammate, its view types, its screens.
    path.join(root, 'src', 'main', 'providers', 'operator.ts'),
    path.join(root, 'src', 'shared', 'operator-ui.ts'),
  ]
  const ownFiles = [
    ...own.flatMap((entry) => (fs.existsSync(entry) && fs.statSync(entry).isDirectory() ? [...walk(entry, (full, e) => e.isDirectory() && e.name === 'node_modules')] : fs.existsSync(entry) ? [entry] : [])),
    ...['ensemble-entry.mjs', 'package.json', 'compose.yaml', 'Dockerfile.browser', 'Dockerfile.workspace', 'pnpm-workspace.yaml'].map((name) => path.join(vendor, name)).filter((file) => fs.existsSync(file)),
  ]
  for (const file of ownFiles) scanFile(file, [...FORBIDDEN_HOSTS, ...FORBIDDEN_NAMES], hits, 'engine source')
  // The Operator's screens. About › Licences is the one place the attribution names may appear (Apache-2.0 NOTICE).
  for (const file of walk(path.join(root, 'src', 'renderer', 'src', 'components', 'operator'), () => false))
    scanFile(file, path.basename(file) === 'Licences.tsx' ? FORBIDDEN_HOSTS : [...FORBIDDEN_HOSTS, ...FORBIDDEN_NAMES], hits, 'window')
  if (includeOut) {
    for (const file of walk(path.join(root, 'out', 'main'), () => false)) scanFile(file, FORBIDDEN_HOSTS, hits, 'built main process')
  }
  if (includeModules) {
    const modules = path.join(vendor, 'node_modules')
    for (const file of walk(modules, (full, e) => e.isDirectory() && ['.bin', '.cache', 'test', 'tests', 'docs', 'examples', '@types'].includes(e.name)))
      if (/\.(?:m?js|cjs|json)$/.test(file) && !file.endsWith('.d.ts')) scanFile(file, FORBIDDEN_HOSTS.filter((rule) => rule.name !== 'OTLP exporter default'), hits, 'third-party package')
  }
  return hits
}

if (process.argv[1] && path.basename(process.argv[1]) === 'check-strings.mjs') {
  const hits = scan()
  if (hits.length) {
    console.error(`${hits.length} forbidden string(s) in what the Operator ships:`)
    for (const hit of hits.slice(0, 80)) console.error(`  [${hit.area}] ${hit.file}:${hit.line} (${hit.rule}) ${hit.text}`)
    if (hits.length > 80) console.error(`  ... and ${hits.length - 80} more`)
    process.exit(1)
  }
  console.log('No n8n, Nod, PostHog or Composio-proxy string in what the Operator ships.')
}
