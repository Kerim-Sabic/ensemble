import type { Ctx } from './ctx'
import { address, angles, checkRequest, citations, cited, collect, dateSaid, find, quoteFor, references, requests, sourcesLine, standing, standingText, type AgentRows } from '../../src/shared/sources'
import { door, gets, pageCameByCommand } from '../../src/shared/page-got'
import type { Item, Provider } from '../../src/shared/types'

// Where an answer comes from. The rows below have the shapes the three programs really record; no account,
// no program and no page on the web is used.
export default async function checks(c: Ctx): Promise<void> {
  let n = 0
  const T = Date.UTC(2026, 11, 25, 9, 0)
  const tool = (name: string, input: unknown, output = '', status: 'running' | 'done' | 'error' = 'done'): Item => ({ id: 'r' + ++n, kind: 'tool', ts: T + n * 60_000, name, input, output, status })
  const said = (text: string): Item => ({ id: 'r' + ++n, kind: 'user', ts: T + n * 60_000, text })
  const agent = (id: string, name: string, provider: Provider, rows: Item[]): AgentRows => ({ who: { id, name, provider }, rows })
  const links = (q: string, list: [string, string][]): string => `Web search results for query: "${q}"\n\nLinks: ${JSON.stringify(list.map(([title, url]) => ({ title, url })))}\n\nSome words about what was found.`
  const names = (id: string): string => ({ a: 'Scout', b: 'Table', g: 'Gemini' })[id] || 'Someone'

  // ---- one address for one page ----
  const same = ['http://www.example.com/pricing', 'https://example.com/pricing/', 'https://www.example.com/pricing?utm_source=x&gclid=1&ref=2', 'https://example.com/pricing#plans', 'https://example.com/pricing/index.html'].map((u) => address(u)?.key)
  c.same('sources: http, https, www, tracking words and a closing slash make no second page', new Set(same).size, 1)
  c.check('sources: a page number still tells two pages apart', address('https://example.com/list?page=1')!.key !== address('https://example.com/list?page=2')!.key)
  c.check('sources: a local or private address is not a source', !address('http://localhost:5173/x') && !address('http://192.168.1.4/a') && !address('file:///c:/a.txt'))

  // ---- what each program records ----
  const claude = agent('a', 'Scout', 'claude', [
    said('Compare the plans. Start from https://example.com/my-own-notes please.'),
    tool('WebSearch', { query: 'example pricing three plans' }, links('example pricing three plans', [
      ['Pricing — Example', 'https://www.example.com/pricing?utm_medium=cpc'],
      ['Plans | Example Org', 'https://example.org/plans'],
      ['Annual discounts', 'https://blog.example.com/annual-discount'],
    ])),
    tool('WebFetch', { url: 'https://www.example.com/pricing', prompt: 'prices' }, '# Pricing\n\nStarter is $9 per seat each month. Team is **$19 per seat** each month and includes shared projects.\nUpdated 2026-11-30.'),
    tool('WebFetch', { url: 'https://example.com/pricing', prompt: 'again' }, 'Starter is $9 per seat.'),
    tool('WebFetch', { url: 'https://docs.example.org/old', prompt: 'x' }, 'REDIRECT DETECTED: The URL redirects to a different host.\n\nOriginal URL: https://docs.example.org/old\nRedirect URL: https://example.org/plans\nStatus: 301 Moved Permanently'),
    tool('WebFetch', { url: 'https://example.org/plans', prompt: 'x' }, 'Plans start at $12 a month. The Pro plan is $29 a month with priority support.'),
    tool('WebFetch', { url: 'https://example.net/gone', prompt: 'x' }, 'The server returned HTTP 404 Not Found.'),
    tool('WebFetch', { url: 'https://example.net/broken', prompt: 'x' }, 'Request failed with status code 500', 'error'),
  ])
  const gpt = agent('b', 'Table', 'codex', [
    tool('WebSearch', { query: 'example net pricing' }),
    tool('WebSearch', { query: 'https://example.net/pricing', reading: true, opened: 'https://example.net/pricing' }),
    tool('WebSearch', { query: '', reading: true }),
  ])
  const gem = agent('g', 'Gemini', 'gemini', [
    tool('WebSearch', { query: 'seat pricing survey' }, 'Found https://research.example.org/seat-survey and https://example.com/pricing.'),
    tool('WebFetch', { Url: 'https://research.example.org/seat-survey' }, 'Published 3 March 2026. Most of the 40 products surveyed charge per seat.'),
    tool('mcp__team__browser', { action: 'open', url: 'https://example.com/discounts' }, '<page title="Discounts" address="https://example.com/discounts">\nPaying yearly saves 20% on every plan.\n</page>'),
    tool('mcp__team__browser', { action: 'scroll' }, '<page title="Discounts" address="https://example.com/discounts">\nPaying yearly saves 20% on every plan. Students get half.\n</page>'),
    tool('mcp__team__browser', { action: 'open', url: 'https://duckduckgo.com/?q=plans' }, '<page title="plans at DuckDuckGo" address="https://duckduckgo.com/?q=plans">\nresults\n</page>'),
    tool('mcp__team__browser', { action: 'open', url: 'https://example.net/secret' }, '<page title="Just a moment..." address="https://example.net/secret">\n</page>'),
    tool('mcp__team__your_browser', { action: 'tabs' }, '<page title="My account" address="https://example.com/account">\nprivate\n</page>'),
    tool('mcp__team__your_browser', { action: 'open', url: 'https://example.com/orders' }, '<page title="Orders of Ada Example" address="https://example.com/orders">\nprivate words\n</page>'),
    tool('mcp__claude_ai_PubMed__search_articles', { query: 'x' }, '[{"url":"https://pubmed.example.org/123","title":"A"}]'),
    tool('Shell', { command: 'curl -s https://example.org/changelog' }, 'Version 4: a fourth plan.'),
    tool('Shell', { command: 'curl -X POST https://example.org/hook -d a=1' }, 'ok'),
    tool('Bash', { command: 'gh pr create' }, 'https://example.com/team/repo/pull/12'),
  ])
  const index = collect([claude, gpt, gem])
  const get = (u: string) => find(index, address(u)!.key)
  const price = get('https://example.com/pricing')!
  c.same('sources: a page opened twice is one source with both visits', [price.visits.length, standing(price)], [2, 'opened'])
  c.same('sources: its name comes from the search result with that address', price.title, 'Pricing — Example')
  c.same('sources: the date is one the page said', price.date, '2026-11-30')
  c.check('sources: it is opened by the first who got it, with the time', standingText(price, names).startsWith('Opened by Scout, '), standingText(price, names))
  c.same('sources: only listed in a search stays only seen', [standing(get('https://blog.example.com/annual-discount')), standingText(get('https://blog.example.com/annual-discount'), names)], ['listed', 'Only seen in search results'])
  c.same('sources: a redirect leads to the page that came back', [get('https://docs.example.org/old')?.url, standing(get('https://docs.example.org/old'))], ['https://example.org/plans', 'opened'])
  c.same('sources: a missing page and a failed one were not opened', [standing(get('https://example.net/gone')), standing(get('https://example.net/broken'))], ['never', 'never'])
  c.same('sources: what ChatGPT says it went to is requested, not opened, and has no words', [standing(get('https://example.net/pricing')), get('https://example.net/pricing')?.read], ['requested', undefined])
  c.check('sources: and it says so', standingText(get('https://example.net/pricing'), names).startsWith('Requested by Table, '))
  c.check('sources: a page read without an address is owned up to', index.unnamed.has('b') && standingText(undefined, names, true).includes('without saying which'))
  c.same("sources: Gemini's fetch counts, with its date", [standing(get('https://research.example.org/seat-survey')), get('https://research.example.org/seat-survey')?.date], ['opened', '3 March 2026'])
  c.same('sources: the browser gives the title and the fullest words seen, once', [get('https://example.com/discounts')?.title, get('https://example.com/discounts')?.visits.length, /Students get half/.test(get('https://example.com/discounts')?.read?.text || '')], ['Discounts', 1, true])
  c.check('sources: a results page is a search, a check page is not a source, and the person\'s own tabs are left alone', !get('https://duckduckgo.com/?q=plans') && !get('https://example.net/secret') && !get('https://example.com/account'))
  c.check('sources: the searches are kept for the board', index.steps.some((s) => s.kind === 'search' && s.query === 'plans'))
  const mine = get('https://example.com/orders')!
  c.same("sources: a page opened in the person's own browser counts, with no title or words of theirs", [standing(mine), mine.title, mine.read, standingText(mine, names).includes('in your browser')], ['opened', undefined, undefined, true])
  c.same('sources: a connector that returns links only lists them', standingText(get('https://pubmed.example.org/123'), names), 'Only listed by PubMed')
  c.same('sources: a command that gets a page opened it, one that sends did not', [standing(get('https://example.org/changelog')), standing(get('https://example.org/hook'))], ['opened', 'never'])

  // ---- what an answer cites ----
  const answer = `Both start low. [Example](https://example.com/pricing?utm_campaign=z) charges $19 per seat for Team, with shared projects.
The [Org plans](http://www.example.org/plans) include a Pro plan at $29 a month with priority support.
[A survey](https://research.example.org/seat-survey) found that 90% of 400 products charge per seat.
Yearly plans are cheaper, says [this post](https://blog.example.com/annual-discount).
There is also [a study](https://example.net/never-seen) that says the same.

Your own notes are at https://example.com/my-own-notes, the pull request is https://example.com/team/repo/pull/12, the app runs at http://localhost:5173, and see [Example](https://example.edu).

\`\`\`
curl https://example.com/in-code
\`\`\`
And \`https://example.com/also-code\`.`
  const list = cited(index, answer)
  c.same('sources: the links that stand for sources, in the order the answer uses them', list.map((x) => x.key), ['example.com/pricing', 'example.org/plans', 'research.example.org/seat-survey', 'blog.example.com/annual-discount', 'example.net/never-seen'])
  c.same('sources: how each stands', list.map((x) => x.standing), ['opened', 'opened', 'opened', 'listed', 'never'])
  c.same('sources: the line under the answer', sourcesLine(list), '5 sources, 3 opened')
  c.check('sources: the quote is the words of the page', list[0].quote === 'Team is $19 per seat each month and includes shared projects.', list[0].quote)
  c.check('sources: a figure the page does not have is never quoted as if it did', list[2].quote === undefined, list[2].quote)
  c.check('sources: every quote shown is in what was read', list.every((x) => !x.quote || (x.source?.read?.text || '').replace(/\*/g, '').includes(x.quote.replace(/^…|…$/g, ''))))
  c.same('sources: a claim is the sentence with the link', list[3].claim, 'Yearly plans are cheaper, says this post.')
  c.same('sources: a table row is one claim, without the cell that is only the link', citations('| Plan | [Org](https://example.org/plans) | $29. Monthly |')[0].claim, 'Plan · $29. Monthly')
  c.same('sources: a claim in a list carries no bullet or number', citations('- [A](https://example.com/a) says so.\n12. See [B](https://example.com/b).').map((x) => x.claim), ['A says so.', 'See B.'])
  c.same('sources: a link alone in a list of sources backs nothing by itself', citations('## Sources\n- [Plans and pricing](https://example.com/p)\n- https://example.com/q').map((x) => x.claim), ['', ''])
  c.same('sources: nothing looked up, nothing marked', cited(collect([agent('a', 'Scout', 'claude', [said('hi')])]), 'Read [the guide](https://example.com/guide).'), [])
  const later = { from: T + 1e9, to: T + 2e9 }
  c.same('sources: a link in a later answer that looked nothing up stays a link', cited(index, 'Read [the docs](https://docs.example.com/hooks).', later), [])
  c.same('sources: beside a page the team read, it is a source like the others', cited(index, 'See [a](https://example.com/pricing) and [b](https://docs.example.com/hooks).', later).map((x) => x.standing), ['opened', 'never'])
  c.same('sources: unless the answer presents it as a source', cited(collect([]), 'The price is $9.\n\n## Sources\n- [Guide](https://example.com/guide)').map((x) => x.standing), ['never'])
  const refs = references(list, names)
  c.check('sources: the list copies as references', /^1\. Pricing — Example, example\.com, 2026-11-30\. https:\/\/www\.example\.com\/pricing \(opened by Scout, /.test(refs) && refs.split('\n').length === 5, refs)
  c.check('sources: asking to have it checked names the page and what was said', checkRequest([list[4]]).includes('https://example.net/never-seen') && checkRequest([list[4]]).includes('that says the same'))

  // ---- requests and angles ----
  const lead: Item[] = [said('First question'), { id: 'a1', kind: 'assistant', ts: T + ++n * 60_000, text: 'See [x](https://example.com/pricing).' }, { id: 'a2', kind: 'assistant', ts: T + ++n * 60_000, text: 'Done.' }, said('Second question'), { id: 'a3', kind: 'assistant', ts: T + ++n * 60_000, text: 'No links.' }]
  const reqs = requests(lead)
  c.same('sources: each message of the person is one request, with the last words that cite as its answer', reqs.map((r) => [r.text, r.answer?.id]), [['First question', 'a1'], ['Second question', 'a3']])
  c.check('sources: and each ends where the next begins', reqs[0].end === reqs[1].at && reqs[1].end === Infinity)
  const step = (by: string, at: number, kind: 'search' | 'read', v: string) => ({ id: by + at, by, at, kind, running: false, ...(kind === 'search' ? { query: v } : { key: v }) })
  const walked = [step('a', 10, 'search', 'one'), step('a', 11, 'search', 'one again'), step('a', 12, 'read', 'p1'), step('a', 13, 'search', 'two'), step('a', 14, 'read', 'p2'), step('a', 15, 'read', 'p2'), step('b', 16, 'search', 'side'), step('b', 30, 'read', 'p3')]
  c.same('sources: without tasks, a new question starts at a search that follows reading', angles(walked, []).map((a) => [a.by, a.searches.map((s) => s.query), a.pages.map((p) => p.key)]), [['a', ['one', 'one again'], ['p1']], ['a', ['two'], ['p2']], ['b', ['side'], ['p3']]])
  c.same('sources: a handed-out task is one angle, named by its title', angles(walked, [{ id: 't1', title: 'What rivals charge', to: 'a', createdAt: 5, startedAt: 9, status: 'done' }]).map((a) => [a.title, a.done, a.pages.length]), [['What rivals charge', true, 2], [undefined, false, 1]])
  c.same('sources: only the steps of that request', angles(walked, [], 13, 16).map((a) => a.pages.map((p) => p.key)), [['p2']])

  // ---- quotes ----
  c.same('sources: a long passage is cut at words, and stays the page\'s words', (() => {
    const read = 'Intro line here. ' + 'The plan includes unlimited projects and history, and '.repeat(3) + 'the yearly price is $190 for the whole team, ' + 'with more after it, '.repeat(8) + 'the end.'
    const q = quoteFor('The yearly price for the team is $190.', read) || ''
    return [q.length <= 202, q.includes('$190'), read.includes(q.replace(/^…|…$/g, ''))]
  })(), [true, true, true])
  c.same('sources: too little in common is no quote', quoteFor('Customers love the product.', 'The product ships in a box.'), undefined)
  c.same('sources: formatting goes from a quote, what belongs to a word stays', quoteFor('Set max_retries to 5 in the C# client.', '## Set **max_retries** to 5 for the `C#` client, *not* 3.'), 'Set max_retries to 5 for the C# client, not 3.')
  c.same('sources: words like these carry no date', dateSaid('Call 2026-01-01 today'), undefined)

  // ---- words from pages are not trusted ----
  const nasty = '\u202egpj.exe\u0007 <img src=x onerror=alert(1)> ' + 'A'.repeat(260) + ' sk-abcdefghijklmnopqrstuvwxyz0123456789'
  const bad = collect([agent('a', 'Scout', 'claude', [
    tool('WebSearch', { query: 'x\u0000\u202e' }, links('x', [[nasty, 'https://example.com/bad']])),
    tool('mcp__team__browser', { action: 'open' }, `<page title="${'\u200b\u2066Fine title' + 'z'.repeat(300)}" address="https://example.com/b2">\nkey sk-abcdefghijklmnopqrstuvwxyz0123456789 costs $5 per month here today.\n</page>`),
  ])])
  const t1 = find(bad, 'example.com/bad')!.title!
  const t2 = find(bad, 'example.com/b2')!.title!
  c.check('sources: a title is one plain line, cut to size', t1.length <= 140 && t2.length <= 140 && !/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/.test(t1 + t2), t1)
  c.check('sources: no key comes through in a title or a quote', !/sk-abcdefghij/.test(t1) && !/sk-abcdefghij/.test(quoteFor('The key costs $5 per month.', find(bad, 'example.com/b2')!.read!.text) || ''))
  c.check('sources: a query is plain too', bad.steps.every((s) => !/[\u0000\u202e]/.test(s.query || '')))

  // ---- "opened", and a quote, only when it is true ----
  const U = 'https://example.com/prices'
  const cites = `The plan costs $12 a month per person ([Prices](${U})).`
  const how = (rows: Item[], answer = cites): (string | undefined)[] => { const x = cited(collect([agent('a', 'Scout', 'claude', rows)]), answer)[0]; return x ? [x.standing, x.quote] : [] }
  const sh = (command: string, output: string): (string | undefined)[] => how([tool('Bash', { command }, output)])
  const says = 'The plan costs $12 a month per person.'
  const PAGE = `<!doctype html><html><head><title>Prices</title></head><body><p>${says}</p></body></html>`
  c.same('sources: a command that got something else than the page only asked for it', [
    sh(`curl -sS ${U} 2>&1 | head -40`, 'curl: (6) Could not resolve host: example.com'),
    sh(`curl -s ${U}`, '<html><head><title>404 Not Found</title></head><body><h1>404 Not Found</h1></body></html>'),
    sh(`curl -s ${U}`, '<html><head><title>Sign in to Example</title></head><body>The plan costs $12 a month per person</body></html>'),
    sh(`curl -s ${U}`, '{"message":"Not Found","documentation_url":"https://example.com/docs"}'),
    sh(`curl -s -o /dev/null -w "%{http_code}" ${U}`, '404'), sh(`curl -sI ${U}`, 'HTTP/2 200\ncontent-type: text/html'), sh(`wget ${U}`, 'saved prices.html'),
    sh(`curl -s ${U} | grep plan`, says), sh(`curl -s ${U} | python3 sum.py`, says), sh(`echo "$(curl -s ${U})"`, says),
  ].map((x) => x.join()), Array(10).fill('requested,'))
  c.same('sources: what the same command read from a file is not the page speaking', [sh(`curl -s ${U} | head -c 200; cat notes/plan.md`, `<title>Prices</title>\n${says}`), sh(`curl -s ${U} | cat notes/plan.md`, says)], [['requested', undefined], ['requested', undefined]])
  c.same('sources: a command that only names one asked for nothing', [sh(`grep -rn 'run curl ${U}' docs`, `docs/setup.md:4: run curl ${U}. ${says}`), sh(`git commit -m "Docs: say to use curl ${U}"`, '[main 1a2b3c4] Docs'), sh(`cat > a.md <<'END'\ncurl ${U}\nEND`, 'ok')], [[], [], []])
  c.same('sources: a page a command did get is opened, and quoted', [
    `curl -s ${U}`, `curl -fsSL "${U}" 2>/dev/null | head -c 4000`, `cd docs && curl -sL '${U}' | sed 's/<[^>]*>//g' | head -40`, `curl -sf ${U} | grep -i plan`, `wget -qO- ${U}`, `(Invoke-WebRequest ${U}).Content`, `timeout 20 curl -s ${U} | html2text`,
  ].map((command) => sh(command, /sed|grep|html2/.test(command) ? says : PAGE)[0]), Array(7).fill('opened'))
  c.same('sources: and its words are quoted', sh(`curl -fsSL ${U}`, PAGE)[1], sh(`curl -fsSL ${U}`, PAGE)[1]?.includes(says) ? sh(`curl -fsSL ${U}`, PAGE)[1] : 'the words of the page')
  const went = (title: string, address: string): (string | undefined)[] => how([tool('mcp__team__browser', { action: 'open', url: U }, `<page title="${title}" address="${address}">\n${says}\n</page>`)])
  c.same('sources: a sign-in page, a consent wall or the front page is not the page asked for', [went('Sign in to Example', 'https://accounts.example.com/login?next=%2Fprices'), went('Before you continue', 'https://consent.example.com/ml?continue=x'), went('Log in', U), went('Example', 'https://example.com/en/')].map((x) => x.join()), Array(4).fill('requested,'))
  c.same('sources: one that has moved still is', went('Prices and plans', 'https://www.example.com/pricing/plans'), ['opened', says])
  c.check('sources: pages about signing in are pages', !door('Sessions and tokens', 'https://docs.example.com/auth/sessions', 'https://docs.example.com/auth/sessions') && !door('Accounts', 'https://accounts.example.com/help', 'https://accounts.example.com/faq'))
  c.same('sources: a page that explains a redirect was read', how([tool('WebFetch', { url: U }, `# Redirects for sign-in\nRedirect URL: https://example.org/callback is where the person lands. ${says} ${'More words. '.repeat(40)}`)]), ['opened', says])
  c.same('sources: the fetching model says there was nothing to read: requested, no quote', how([tool('WebFetch', { url: U }, `I am unable to provide the pricing because the page content appears to be empty. Based on general knowledge the plan costs $12 a month per person.`)]), ['requested', undefined])
  c.same('sources: what it says of itself is not the page\'s words', how([tool('WebFetch', { url: U }, `# Prices\n\nThe page lists three plans and their limits. Based on general knowledge the plan costs $12 a month per person.`)]), ['opened', undefined])
  c.same('sources: another port is another server', how([tool('WebFetch', { url: 'https://example.com:8443/prices' }, says.repeat(9))]), ['never', undefined])
  const en = [tool('WebFetch', { url: `${U}?lang=en` }, says)]
  c.same('sources: another language is another page, no language named is any', [how(en, cites.replace(U, `${U}?lang=de`))[0], how(en)[0], how(en, cites.replace(U, `${U}?lang=en`))[0], how([tool('WebFetch', { url: U }, says)], cites.replace(U, `${U}?hl=en`))[0]], ['never', 'opened', 'opened', 'opened'])
  // Eight times what is read of it: without that limit the second one alone takes several seconds.
  const slow = (() => { const t = performance.now(); gets(`curl ${'"'.repeat(160_001)}`, () => []); gets(`curl ${'<<A '.repeat(40_000)}`, () => []); pageCameByCommand('<script>'.repeat(24_000), true, () => false); return performance.now() - t })()
  c.check('sources: a long command is read quickly', slow < 800, `${slow.toFixed(0)} ms`)

  // ---- much research ----
  const many: Item[] = []
  for (let i = 0; i < 500; i++) {
    many.push(i % 2 ? tool('WebFetch', { url: `https://site${i % 80}.example.com/page-${i}`, prompt: 'p' }, `Page ${i} says the plan costs $${i} per month.\n`.repeat(20))
      : tool('WebSearch', { query: 'q' + i }, links('q' + i, [['T' + i, `https://site${i % 80}.example.com/page-${i + 1}`], ['U' + i, `https://site${i % 80}.example.com/other-${i}`]])))
  }
  const rows = [agent('a', 'Scout', 'claude', many)]
  collect(rows)
  let best = Infinity
  let big = collect(rows)
  for (let i = 0; i < 10; i++) {
    const t = performance.now()
    big = collect(rows)
    best = Math.min(best, performance.now() - t)
  }
  c.check('sources: 500 rows are read in under 30 ms', best < 30, best.toFixed(1) + ' ms')
  const text = Array.from({ length: 40 }, (_, i) => `The plan costs $${i * 2 + 1} per month, see [p](https://site${(i * 2 + 1) % 80}.example.com/page-${i * 2 + 1}).`).join('\n')
  const t = performance.now()
  const forty = cited(big, text)
  c.check('sources: and an answer with 40 links is matched in under 20 ms', performance.now() - t < 20 && forty.length === 40 && forty.every((x) => x.quote), `${(performance.now() - t).toFixed(1)} ms, ${forty.filter((x) => x.quote).length} quotes`)
}
