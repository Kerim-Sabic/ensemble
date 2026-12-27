// Dev-only: runs checks files that need only c.check / c.same, without the hub or the demo team (seconds, not minutes).
//   pnpm exec rolldown scripts/run-checks-lite.ts --platform node --format esm --no-codeSplitting --file out/test/lite.mjs --external electron && node out/test/lite.mjs
import cortexui from './checks/cortexui'
import cortexflow from './checks/cortexflow'
import cortexeditor from './checks/cortexeditor'
let ok = 0
const bad: string[] = []
const c = {
  check(name: string, v: unknown, detail = ''): void { if (v) ok++; else bad.push(`${name}${detail ? ': ' + detail : ''}`) },
  same(name: string, got: unknown, want: unknown): void { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else bad.push(`${name}: got ${a} want ${b}`) },
} as never
for (const [n, f] of [['cortexui', cortexui], ['cortexflow', cortexflow], ['cortexeditor', cortexeditor]] as const) { try { await f(c) } catch (e) { bad.push(`${n} threw: ${(e as Error).stack}`) } }
console.log(`passed ${ok}, failed ${bad.length}`)
for (const b of bad) console.log('  FAIL', b)
process.exit(bad.length ? 1 : 0)
