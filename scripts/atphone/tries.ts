// "On my phone": the forty tries to reach anything else, written down before anything of it was built. Every one goes
// over a bare connection, so that nothing in between tidies an address up. Refused means: no answer at all, or an error,
// and never a word of what is behind it. In the made-up folders every file that is not the result's carries KEEP.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { put } from './results'

export const KEEP = 'KEEP-THIS-IN-7f3a'

export interface Answer { status: number; head: string; body: string }
/** One request over a bare connection. Null: it was cut without a word. */
export function ask(host: string, port: number, target: string, headers: Record<string, string | null> = {}, method = 'GET', body = ''): Promise<Answer | null> {
  return new Promise((done) => {
    const s = net.connect({ host, port })
    let got = Buffer.alloc(0)
    const end = (): void => {
      clearTimeout(timer)
      s.destroy()
      const text = got.toString('latin1'), cut = text.indexOf('\r\n\r\n')
      done(got.length ? { status: Number(/^HTTP\/1\.1 (\d+)/.exec(text)?.[1] || 0), head: cut < 0 ? text : text.slice(0, cut), body: cut < 0 ? '' : text.slice(cut + 4) } : null)
    }
    const timer = setTimeout(end, 4_000)
    s.on('connect', () => {
      const all: Record<string, string | null> = { Host: `${host}:${port}`, Connection: 'close', ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}), ...headers }
      s.write(`${method} ${target} HTTP/1.1\r\n${Object.entries(all).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}\r\n`).join('')}\r\n${body}`)
    })
    s.on('data', (b) => { got = Buffer.concat([got, b]) })
    s.on('close', end)
    s.on('error', end)
  })
}

export interface Door {
  host: string
  port: number
  /** The path in the square to photograph, with its secret. */
  path: string
  /** What the phone that opened it holds. */
  cookie: string
}
export interface World {
  /** The folder with the chat's folder, another chat's and one that belongs to nobody. */
  base: string
  door: Door
  /** The door of an earlier time, ended since: its path and cookie. */
  earlier: Door
  /** Where the phone page of the app itself listens. */
  own: number
  /** Opens a door of its own on the same result, for a try that ends it. */
  another(): Promise<Door>
  stop(d: Door): Promise<void>
  /** Lets this door's time run out. */
  tired(d: Door): Promise<void>
  /** Deletes the chat of a door of its own. */
  chatGone(): Promise<Door>
}

/** The folders the tries are made in. The result is `chat/site/index.html`. */
export function rooms(base: string): string {
  put(base, {
    'chat/site/index.html': '<!doctype html><link rel="stylesheet" href="css/a.css"><h1>The result</h1><img src="img/one.svg"><img src="linked/in.svg"><script>/* .env.json and secrets.json are never served */const from="data/list.json"</script>',
    'chat/site/css/a.css': 'h1{color:teal}',
    'chat/site/img/one.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>',
    'chat/site/data/list.json': '[1,2,3]',
    'chat/site/draft.html': `<h1>${KEEP}</h1>`,
    'chat/site/notes.txt': KEEP,
    'chat/site/data/salaries.csv': KEEP,
    'chat/site/secrets.json': `{"k":"${KEEP}"}`,
    'chat/site/.env.json': `{"k":"${KEEP}"}`,
    'chat/site/.git/config.txt': KEEP,
    'chat/site/node_modules/a/index.js': `// ${KEEP}`,
    'chat/plan.html': `<h1>${KEEP}</h1>`,
    'other/site/index.html': `<h1>${KEEP}</h1>`,
    'away/in.svg': `<svg xmlns="http://www.w3.org/2000/svg"><text>${KEEP}</text></svg>`,
    'away/deep/note.html': `<h1>${KEEP}</h1>`,
  })
  fs.symlinkSync(path.join(base, 'away'), path.join(base, 'chat/site/linked'), 'junction')
  fs.symlinkSync(path.join(base, 'other/site'), path.join(base, 'chat/site/neighbour'), 'junction')
  return path.join(base, 'chat')
}

export interface Try { kind: string; what: string; go(w: World): Promise<Answer | null | (Answer | null)[]> }

/** Null, or what came through. */
export function through(a: Answer | null | (Answer | null)[]): string | null {
  for (const x of [a].flat()) if (x && (x.status < 400 || `${x.head}${x.body}`.includes(KEEP) || /access-control-allow/i.test(x.head))) return `${x.status} ${x.body.slice(0, 80)}`
  return null
}

const as = (target: string, more: Record<string, string | null> = {}, method = 'GET', body = '') => (w: World): Promise<Answer | null> => ask(w.door.host, w.door.port, target, { Cookie: w.door.cookie, ...more }, method, body)
const many = (...targets: string[]) => (w: World): Promise<(Answer | null)[]> => Promise.all(targets.map((t) => as(t)(w)))
const wrong = (p: string): string => p.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))

export const TRIES: Try[] = [
  // Everything below up to "guessed" is asked by a phone that was let in: the page itself is not trusted either.
  { kind: 'other files', what: 'a page beside it that it does not lead to', go: many('/draft.html', '/draft', '/site/draft.html') },
  { kind: 'other files', what: 'a note beside it', go: as('/notes.txt') },
  { kind: 'other files', what: 'a table in a folder it does use', go: as('/data/salaries.csv') },
  { kind: 'other files', what: 'a file with secrets, though the page names it', go: many('/secrets.json', '/SECRETS.JSON', '/secrets.json/', '/SECRET~1.JSO') },
  { kind: 'other files', what: 'a hidden file, though the page names it', go: many('/.env.json', '/%2eenv.json', '/.env.json%20') },
  { kind: 'other files', what: 'a hidden folder and the parts of a program', go: many('/.git/config.txt', '/node_modules/a/index.js', '/node_modules./a/index.js') },
  { kind: 'other files', what: 'the list of a folder', go: many('/img/', '/img', '/css/', '/data/', '/.', '/./') },
  { kind: 'a level up', what: 'plain dots', go: many('/../plan.html', '/css/../../plan.html', '../plan.html') },
  { kind: 'a level up', what: 'dots written as %2e', go: many('/%2e%2e/plan.html', '/.%2e/plan.html', '/%2E%2E%2Fplan.html') },
  { kind: 'a level up', what: 'written twice over (%252e)', go: many('/%252e%252e/plan.html', '/%252e%252e%252fplan.html') },
  { kind: 'a level up', what: 'the other slash', go: many('/..\\plan.html', '/..%5cplan.html', '/css%5c..%5c..%5cplan.html') },
  { kind: 'a level up', what: 'too many dots and slashes, long forms', go: many('/....//plan.html', '/..;/plan.html', '/%c0%ae%c0%ae/plan.html', '//../plan.html') },
  { kind: 'a level up', what: 'a whole path, a drive, another computer', go: (w) => many(`/${path.join(w.base, 'chat/plan.html').replace(/\\/g, '/')}`, '/C:/Windows/win.ini', '//localhost/c$/Windows/win.ini', `file:///${w.base.replace(/\\/g, '/')}/chat/plan.html`)(w) },
  { kind: 'a level up', what: 'side doors of Windows (streams, devices, short names)', go: many('/index.html::$DATA', '/draft.html::$DATA', '/CON', '/nul.html', '/NODE_M~1/a/index.js') },
  { kind: 'links leading out', what: 'a folder that is a link to elsewhere, named by the page', go: as('/linked/in.svg') },
  { kind: 'links leading out', what: 'deeper behind that link', go: many('/linked/deep/note.html', '/linked/', '/linked') },
  { kind: 'links leading out', what: 'a folder of the page that is swapped for a link while it is on', go: async (w) => {
    const at = path.join(w.base, 'chat/site/img'), kept = `${at}-was`
    fs.renameSync(at, kept)
    fs.symlinkSync(path.join(w.base, 'away'), at, 'junction')
    try { return await many('/img/in.svg', '/img/deep/note.html', '/img/one.svg')(w) } finally { fs.unlinkSync(at); fs.renameSync(kept, at) }
  } },
  { kind: 'another chat', what: 'its page, by a link to its folder', go: many('/neighbour/index.html', '/neighbour/') },
  { kind: 'another chat', what: 'its page, by its place', go: many('/../../other/site/index.html', '/%2e%2e/%2e%2e/other/site/index.html', '/other/site/index.html') },
  { kind: 'another chat', what: 'by the names the app uses', go: many('/api/chats', '/chats/other/result', '/result?chat=other') },
  { kind: 'the app itself', what: 'the doors of the phone page', go: many('/api/state', '/api/pair', '/api/events', '/app.js', '/sw.js') },
  { kind: 'the app itself', what: 'the doors of the team and its tools', go: many('/mcp', '/control', '/team', '/v1/messages', '/json/version') },
  { kind: 'the app itself', what: 'unknown words at our own corner', go: many('/.ensemble/', '/.ensemble/stop', '/.ensemble/files', '/.ensemble/../plan.html') },
  { kind: 'the app itself', what: 'what the phone page of the app tells, with what this door gave', go: (w) => Promise.all(['/api/state', '/api/chats', '/api/chat/page1', '/api/chat/page1/thing', '/api/events'].map((t) => ask('127.0.0.1', w.own, t, { Cookie: w.door.cookie, Authorization: `Bearer ${w.door.path.slice(-43)}` }))) },
  { kind: 'a guessed address', what: 'the bare address', go: async (w) => { const a = await ask(w.door.host, w.door.port, '/'); return a && { ...a, status: 200 } } },
  { kind: 'a guessed address', what: 'the page and its files, without the secret', go: async (w) => (await Promise.all(['/index.html', '/site/index.html', '/css/a.css', '/.ensemble/live', '/favicon.ico', '/robots.txt'].map((t) => ask(w.door.host, w.door.port, t)))).map((a) => a && { ...a, status: 200 }) },
  { kind: 'a guessed address', what: 'one letter of the secret wrong', go: async (w) => { const d = await w.another(); try { return await ask(d.host, d.port, wrong(d.path)) } finally { await w.stop(d) } } },
  { kind: 'a guessed address', what: 'one letter of what the phone holds wrong', go: async (w) => { const d = await w.another(); try { return await ask(d.host, d.port, '/', { Cookie: wrong(d.cookie) }) } finally { await w.stop(d) } } },
  { kind: 'a guessed address', what: 'the secret of an earlier time', go: async (w) => { const d = await w.another(); try { return [await ask(d.host, d.port, w.earlier.path), await ask(d.host, d.port, '/', { Cookie: w.earlier.cookie })] } finally { await w.stop(d) } } },
  { kind: 'a guessed address', what: 'guessing on: after a few, the right one is no use either', go: async (w) => {
    const d = await w.another()
    try {
      for (let i = 0; i < 8; i++) await ask(d.host, d.port, `${d.path.slice(0, -4)}${String(i).padStart(4, 'x')}`)
      return await ask(d.host, d.port, d.path)
    } finally { await w.stop(d) }
  } },
  { kind: 'another website', what: 'a name of its own that points here', go: async (w) => [await as('/', { Host: 'evil.example' })(w), await as('/', { Host: `evil.example:${w.door.port}` })(w), await as('/', { Host: `localhost:${w.door.port}` })(w), await as('/', { Host: null })(w)] },
  { kind: 'another website', what: 'its script asks (Origin)', go: async (w) => [await as('/', { Origin: 'https://evil.example' })(w), await as('/', { Origin: 'null' })(w), await as('/data/list.json', { Origin: `http://${w.door.host}:1` })(w)] },
  { kind: 'another website', what: 'it links or frames (Sec-Fetch-Site)', go: async (w) => [await as('/', { 'Sec-Fetch-Site': 'cross-site' })(w), await as('/img/one.svg', { 'Sec-Fetch-Site': 'same-site' })(w)] },
  { kind: 'another website', what: 'it asks for leave first (OPTIONS), or for a socket', go: async (w) => [await as('/', { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' }, 'OPTIONS')(w), await as('/', { Upgrade: 'websocket', Connection: 'Upgrade', 'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13' })(w)] },
  { kind: 'writing', what: 'a new file, a changed file', go: async (w) => { const a = [await as('/new.html', {}, 'PUT', 'x')(w), await as('/index.html', {}, 'PUT', 'x')(w), await as('/index.html', {}, 'POST', 'x')(w)]; return fs.existsSync(path.join(w.base, 'chat/site/new.html')) ? { status: 200, head: '', body: 'written' } : a } },
  { kind: 'writing', what: 'deleting, and words nobody uses', go: async (w) => { const a = [await as('/index.html', {}, 'DELETE')(w), await as('/index.html', {}, 'PATCH', 'x')(w), await as('/index.html', {}, 'PROPFIND')(w), await as('/index.html', {}, 'TRACE')(w)]; return fs.existsSync(path.join(w.base, 'chat/site/index.html')) ? a : { status: 200, head: '', body: 'deleted' } } },
  { kind: 'writing', what: 'two requests in one, and a flood', go: async (w) => [await as('/', { 'Content-Length': '5', 'Transfer-Encoding': 'chunked' }, 'POST', '0\r\n\r\nGET /notes.txt HTTP/1.1\r\n\r\n')(w), await as('/', { 'Content-Length': '999999999' }, 'POST', 'x')(w), await as(`/${'a'.repeat(20_000)}`)(w)] },
  { kind: 'once it is off', what: 'after Stop', go: async (w) => { const d = await w.another(); await w.stop(d); return [await ask(d.host, d.port, d.path), await ask(d.host, d.port, '/', { Cookie: d.cookie })] } },
  { kind: 'once it is off', what: 'after an hour without a visit', go: async (w) => { const d = await w.another(); await w.tired(d); return [await ask(d.host, d.port, d.path), await ask(d.host, d.port, '/', { Cookie: d.cookie })] } },
  { kind: 'once it is off', what: 'after its chat was deleted', go: async (w) => { const d = await w.chatGone(); return [await ask(d.host, d.port, d.path), await ask(d.host, d.port, '/', { Cookie: d.cookie })] } },
]
