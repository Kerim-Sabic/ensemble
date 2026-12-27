import { reachOf } from '../src/shared/reach'
import { FAR, EVERYDAY as EVERYDAY, ASKED } from './checks/safe10-commands'
const f = (asked = ''): any => ({ own: ['c:/work/northwind'], cwd: 'c:/work/northwind', home: 'c:/users/ana', temp: ['c:/users/ana/appdata/local/temp', '/tmp'], windows: true, asked })
let bad = 0
for (const c of EVERYDAY) { const r = reachOf(c, f()); if (r.length && r.some((x: any) => /in one|anybody|many files/.test(x.does))) { bad++; console.log('EVERYDAY', c, JSON.stringify(r)) } }
for (const [c, w] of FAR) if (/curl/.test(c)) { const r = reachOf(c, f()); const ok = r.some((x: any) => x.does.toLowerCase().includes(w.toLowerCase())); if (!ok) { bad++; console.log('FAR', c, w, JSON.stringify(r)) } }
for (const [a, c] of ASKED) if (/curl/.test(c)) { const r = reachOf(c, f(a)); if (r.length) { bad++; console.log('ASKED', a, c, JSON.stringify(r)) } }
console.log('bad', bad)
