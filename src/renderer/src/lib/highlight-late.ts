// The large part of highlight.ts, read when the first code is drawn: the library itself, and the languages answers and
// files are coloured in. Both ways to colour share the one copy of each language.
import hljs from 'highlight.js/lib/core'
import arduino from 'highlight.js/lib/languages/arduino'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import graphql from 'highlight.js/lib/languages/graphql'
import ini from 'highlight.js/lib/languages/ini'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import less from 'highlight.js/lib/languages/less'
import lua from 'highlight.js/lib/languages/lua'
import makefile from 'highlight.js/lib/languages/makefile'
import markdown from 'highlight.js/lib/languages/markdown'
import objectivec from 'highlight.js/lib/languages/objectivec'
import perl from 'highlight.js/lib/languages/perl'
import php from 'highlight.js/lib/languages/php'
import phpTemplate from 'highlight.js/lib/languages/php-template'
import plaintext from 'highlight.js/lib/languages/plaintext'
import python from 'highlight.js/lib/languages/python'
import pythonRepl from 'highlight.js/lib/languages/python-repl'
import r from 'highlight.js/lib/languages/r'
import ruby from 'highlight.js/lib/languages/ruby'
import rust from 'highlight.js/lib/languages/rust'
import scss from 'highlight.js/lib/languages/scss'
import shell from 'highlight.js/lib/languages/shell'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import vbnet from 'highlight.js/lib/languages/vbnet'
import wasm from 'highlight.js/lib/languages/wasm'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

const languages = { arduino, bash, c, cpp, csharp, css, diff, go, graphql, ini, java, javascript, json, kotlin, less, lua, makefile, markdown, objectivec, perl, php, 'php-template': phpTemplate, plaintext, python, 'python-repl': pythonRepl, r, ruby, rust, scss, shell, sql, swift, typescript, vbnet, wasm, xml, yaml }
for (const [name, rules] of Object.entries(languages)) hljs.registerLanguage(name, rules)

/** A text by itself, as HTML whose only tags are colour spans. */
export const html = (text: string, language: string): string => hljs.highlight(text, { language, ignoreIllegals: true }).value

export interface Node { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: Node[] }

const SIGNS: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#x27': "'" }
const plain = (t: string): string => t.replace(/&(amp|lt|gt|quot|#x27);/g, (_, n: string) => SIGNS[n]!)

/** The same as elements, for the Markdown reader: spans and the text between them is all there is. */
export function nodes(coloured: string): Node[] {
  const root: Node[] = []
  const open: Node[][] = [root]
  let from = 0
  const text = (to: number): void => {
    if (to > from) open.at(-1)!.push({ type: 'text', value: plain(coloured.slice(from, to)) })
  }
  for (const m of coloured.matchAll(/<span class="([^"]*)">|<\/span>/g)) {
    text(m.index)
    from = m.index + m[0].length
    if (m[1] === undefined) open.pop()
    else {
      const span: Node = { type: 'element', tagName: 'span', properties: { className: m[1].replace(/^language-/, '').split(' ') }, children: [] }
      open.at(-1)!.push(span)
      open.push(span.children!)
    }
  }
  text(coloured.length)
  return root
}

const words = (n: Node): string => n.value ?? (n.children || []).map(words).join('')

/** Colours each block of code in a text whose language is named and known. The outcome is that of rehype-highlight, element for element (scripts/checks/swift100.ts). */
export function tree(at: Node): void {
  for (const n of at.children || []) {
    const said = at.tagName === 'pre' && n.tagName === 'code' ? n.properties?.className : undefined
    const language = Array.isArray(said) ? /(?:^| )lang(?:uage)?-(\S+)/.exec(said.join(' '))?.[1] : undefined
    if (!language) {
      tree(n)
      continue
    }
    n.properties = { ...n.properties, className: ['hljs', ...(said as string[])] }
    if (hljs.getLanguage(language)) n.children = nodes(html(words(n), language))
  }
}
