// Google's real Colab program, started the way Ensemble starts it, against a stand-in for the notebook page on this
// computer. Run with pnpm colab:loopback (needs uv; the first run downloads the program). No Google account, no browser
// window, nothing sent to Colab: the page's address goes to this file instead of a browser.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { ConnectorStore } from '../src/main/connectors'
import { colabTools } from '../src/main/colab'
import { CATALOG, COLAB } from '../src/shared/connectors'

const me = fileURLToPath(import.meta.url)
const [mode, arg] = process.argv.slice(2)
if (mode === 'page') {
  page(arg)
} else {
  await main()
}

/** What Colab's page does: connects to the program with its token, and is the notebook. */
function page(address: string): void {
  const url = new URL(address)
  const q = new URLSearchParams(url.hash.slice(1))
  const dir = process.env.COLAB_LOOP as string
  fs.appendFileSync(path.join(dir, 'opened'), url.origin + url.pathname + '\n')
  // Node's own client can name the page it stands for; the types leave that out.
  const ws = new (WebSocket as unknown as new (u: string, o: object) => WebSocket)(`ws://localhost:${q.get('mcpProxyPort')}/?access_token=${q.get('mcpProxyToken')}`, { protocols: ['mcp'], headers: { Origin: 'https://colab.research.google.com' } })
  const cells: string[] = []
  const tools = [
    { name: 'add_code_cell', description: 'Adds a code cell to the notebook', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
    { name: 'run_code_cell', description: 'Runs a cell', inputSchema: { type: 'object', properties: { index: { type: 'number' } } } },
  ]
  const text = (t: string): object => ({ type: 'text', text: t })
  ws.onmessage = (e) => {
    note(String(e.data).slice(0, 200))
    const m = JSON.parse(String(e.data)) as { id?: number; method?: string; params?: { protocolVersion?: string; name?: string; arguments?: { code?: string; index?: number } } }
    if (m.id === undefined) return
    const say = (result: object): void => ws.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, result }))
    if (m.method === 'initialize') return say({ protocolVersion: m.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'page', version: '1' } })
    if (m.method === 'tools/list') return say({ tools })
    if (m.method === 'tools/call' && m.params?.name === 'add_code_cell') return say({ content: [text(`cell ${cells.push(String(m.params.arguments?.code)) - 1}`)] })
    if (m.method === 'tools/call') return say({ content: [text(`ran: ${cells[m.params?.arguments?.index || 0]}`), { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] })
    say({})
  }
  const note = (what: string): void => fs.appendFileSync(path.join(dir, 'page.log'), what + '\n')
  ws.onopen = () => note('connected')
  ws.onclose = (e) => { note(`closed ${e.code} ${e.reason}`); process.exit(0) }
  ws.onerror = (e) => note(`error ${(e as ErrorEvent).message || ''}`)
  setInterval(() => { if (fs.existsSync(path.join(dir, 'close'))) ws.close() }, 100)
  setTimeout(() => process.exit(0), 120_000)
}

async function main(): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ensemble-colab-loop-'))
  process.env.COLAB_LOOP = dir
  // Python loads this file by itself when it starts: opening a page starts the stand-in instead of the browser.
  process.env.PYTHONPATH = dir
  fs.writeFileSync(path.join(dir, 'sitecustomize.py'), `import os, subprocess, webbrowser
def page(url, *_, **__):
    if not os.path.exists(os.path.join(os.environ['COLAB_LOOP'], 'nobody')):
        n = subprocess.DEVNULL
        subprocess.Popen([${JSON.stringify(process.execPath)}, ${JSON.stringify(me)}, 'page', url], stdin=n, stdout=n, stderr=n, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    return True
webbrowser.open = webbrowser.open_new = webbrowser.open_new_tab = page
`)
  const t0 = Date.now()
  const step = (s: string): void => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${s}`)
  const store = new ConnectorStore(dir)
  try {
    const entry = CATALOG.find((e) => e.id === COLAB)!
    const k = store.put({ name: entry.name, slug: entry.slug, spec: entry.spec, source: 'catalog', catalogId: COLAB })
    const t = await store.test(k.id)
    assert.ok(t.ok, t.error)
    step('Google’s program starts and passes the test')
    const [open, run] = colabTools(store.colab, 'loop', async () => null)
    const [one, two] = await Promise.all([open.run({}), open.run({})])
    if (typeof one === 'object') throw new Error(`${one.text}\nThe page's side:\n${fs.existsSync(path.join(dir, 'page.log')) ? fs.readFileSync(path.join(dir, 'page.log'), 'utf8') : 'never opened'}`)
    assert.match(String(one), /Connected[\s\S]*add_code_cell[\s\S]*run_code_cell/)
    assert.match(String(two), /Connected/)
    assert.deepEqual(fs.readFileSync(path.join(dir, 'opened'), 'utf8').trim().split('\n'), ['https://colab.research.google.com/notebooks/empty.ipynb'])
    step('two agents opened one page and see its tools')
    assert.deepEqual(await run.run({ tool: 'add_code_cell', input: { code: 'print("Northwind")' } }), { text: 'cell 0' })
    assert.deepEqual(await run.run({ tool: 'run_code_cell', input: { index: 0 } }), { text: 'ran: print("Northwind")', images: [{ data: 'iVBORw0KGgo=', mime: 'image/png' }] })
    step('a cell was added and run, with its text and picture')
    fs.writeFileSync(path.join(dir, 'close'), '')
    await new Promise((r) => setTimeout(r, 800))
    const gone = await run.run({ tool: 'run_code_cell', input: { index: 0 } })
    assert.ok(typeof gone === 'object' && gone.isError && /colab_open/.test(gone.text), JSON.stringify(gone))
    step('the page was closed, and the next call says so')
    fs.rmSync(path.join(dir, 'close'))
    assert.match(String(await open.run({})), /Connected/)
    assert.equal(fs.readFileSync(path.join(dir, 'opened'), 'utf8').trim().split('\n').length, 2)
    step('a new page connected after that')
    await store.colab.close()
    if (process.argv.includes('--timeout')) {
      fs.writeFileSync(path.join(dir, 'nobody'), '')
      const no = await open.run({})
      assert.ok(typeof no === 'object' && no.isError && /signed in to Google/.test(no.text), JSON.stringify(no))
      fs.rmSync(path.join(dir, 'nobody'))
      assert.match(String(await open.run({})), /Connected/)
      step('no page for a minute was said so, and the try after it worked')
      await store.colab.close()
    }
    console.log('Colab: OK')
  } finally {
    await store.colab.close()
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
