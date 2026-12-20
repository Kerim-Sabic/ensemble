// The two DOM readers each resolve a different version of css-select.
// Exercise both after the production install, away from the user's browser.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const from = base => createRequire(new URL('../../vendor/operator/' + base + 'package.json', import.meta.url))
const root = from('')
const search = from('node_modules/pi-web-access/')
const reader = from('node_modules/defuddle/')

for (const [name, resolve] of [['search', search], ['reader', reader]]) {
  test(name + ' can query nested, escaped and excluded elements', () => {
    const { document } = resolve('linkedom').parseHTML(`
      <html><body>
      <article><a id="build.2" href="/doc">Release</a><small>Today</small></article>
      <article hidden><a href="/other">Draft</a></article>
      </body></html>
    `)
    const hits = [...document.querySelectorAll('article:not([hidden]):has(small) > a[href^="/"]')]
    assert.deepEqual(hits.map(n => n.textContent), ['Release'])
    assert.equal(document.querySelector('#build\\.2'), hits[0])
    assert.equal(document.querySelectorAll('a[href], small').length, 3)
  })
}

test('the Operator engine can compare upgrade versions', () => {
  const semver = root('semver')
  assert.ok(semver.gte(semver.SEMVER_SPEC_VERSION, '2.0.0'))
  assert.equal(semver.maxSatisfying(['7.8.5', '7.8.6', '8.0.0'], '^7'), '7.8.6')
})
