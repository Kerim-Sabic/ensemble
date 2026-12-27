// A mail as a file (.eml): who wrote it, when, about what, its words, and what was attached.
import { page } from './plain'
import type { Doc, Piece } from './types'

interface Part { head: Map<string, string>; body: Buffer }

const DEPTH = 8
const ATTACHED = 20

function split(b: Buffer): Part {
  let cut = b.indexOf('\r\n\r\n'), step = 4
  const other = b.indexOf('\n\n')
  if (cut < 0 || (other >= 0 && other < cut)) { cut = other; step = 2 }
  const top = (cut < 0 ? b : b.subarray(0, cut))
  const text = isUtf8(top) ? top.toString('utf8') : top.toString('latin1')
  const head = new Map<string, string>()
  for (const line of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([\w-]+):\s*(.*)$/.exec(line)
    if (m && !head.has(m[1].toLowerCase())) head.set(m[1].toLowerCase(), m[2])
  }
  return { head, body: cut < 0 ? Buffer.alloc(0) : b.subarray(cut + step) }
}
const isUtf8 = (b: Buffer): boolean => { try { new TextDecoder('utf-8', { fatal: true }).decode(b); return true } catch { return false } }

export function charset(b: Buffer, name = ''): string {
  try { return new TextDecoder(name.trim().replace(/^["']|["']$/g, '') || (isUtf8(b) ? 'utf-8' : 'windows-1252')).decode(b) } catch { return b.toString(isUtf8(b) ? 'utf8' : 'latin1') }
}
const quoted = (s: string): Buffer => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([\dA-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1')

/** Words in a mail's head may be written in pieces of another alphabet. */
export function headWords(s = ''): string {
  return s.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, set: string, way: string, t: string) => charset(way.toLowerCase() === 'b' ? Buffer.from(t, 'base64') : quoted(t.replace(/_/g, ' ')), set)).replace(/\s+/g, ' ').trim()
}
function param(head: string, name: string): string {
  const plain = new RegExp(`[;\\s]${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'i').exec(head)
  if (plain) return headWords(plain[1] ?? plain[2])
  // Long or foreign names come in numbered, percent-written pieces.
  const many = [...head.matchAll(new RegExp(`[;\\s]${name}\\*(\\d*)\\*?\\s*=\\s*(?:"([^"]*)"|([^;\\s]+))`, 'gi'))].sort((a, b) => Number(a[1]) - Number(b[1])).map((m) => m[2] ?? m[3]).join('')
  const m = /^([\w-]*)'[^']*'(.*)$/s.exec(many)
  if (!m) return many
  try { return charset(Buffer.from(m[2].replace(/%([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))), 'latin1'), m[1]) } catch { return m[2] }
}
function bytes(p: Part): Buffer {
  const way = (p.head.get('content-transfer-encoding') || '').toLowerCase()
  return way.includes('base64') ? Buffer.from(p.body.toString('latin1'), 'base64') : way.includes('quoted') ? quoted(p.body.toString('latin1')) : p.body
}

export function mail(b: Buffer, attached: (name: string, b: Buffer) => Doc | null): Doc {
  const top = split(b)
  const texts: string[] = [], pages: string[] = [], files: { name: string; body: Buffer }[] = []
  const walk = (p: Part, depth: number): void => {
    const type = p.head.get('content-type') || 'text/plain'
    const kind = /^\s*([\w-]+\/[\w.+-]+)/.exec(type)?.[1].toLowerCase() || 'text/plain'
    const put = p.head.get('content-disposition') || ''
    const name = param(put, 'filename') || param(type, 'name')
    if (kind.startsWith('multipart/') && depth < DEPTH) {
      const mark = param(type, 'boundary')
      if (!mark) return
      const line = Buffer.from('--' + mark)
      let at = p.body.indexOf(line)
      while (at >= 0) {
        const start = p.body.indexOf('\n', at)
        const next = start < 0 ? -1 : p.body.indexOf(line, start)
        if (start < 0 || p.body.toString('latin1', at + line.length, at + line.length + 2) === '--') break
        walk(split(p.body.subarray(start + 1, next < 0 ? p.body.length : next)), depth + 1)
        at = next
      }
      return
    }
    if (name || /^\s*attachment/i.test(put)) { if (files.length < ATTACHED) files.push({ name: name.split(/[\\/]/).pop() || 'attachment', body: bytes(p) }); return }
    if (kind === 'text/plain') texts.push(charset(bytes(p), param(type, 'charset')))
    else if (kind === 'text/html') pages.push(page(charset(bytes(p), param(type, 'charset'))).pieces.map((x) => (x.name ? x.name + '\n' : '') + x.text).join('\n\n'))
  }
  walk(top, 0)
  const text = (texts.join('\n\n').trim() || pages.join('\n\n')).replace(/\r/g, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
  const sent = new Date(top.head.get('date') || '')
  const from = headWords(top.head.get('from')), title = headWords(top.head.get('subject'))
  const pieces: Piece[] = text ? [{ kind: 'mail', n: 1, text }] : []
  let pictures = 0
  for (const f of files) {
    const d = attached(f.name, f.body)
    for (const p of d?.pieces || []) pieces.push({ ...p, file: f.name })
    if (d?.not === 'picture') pictures++
  }
  if (!title && !from && !text) return { title: '', pieces: [], not: 'broken' }
  // A mail that only carries a file still has its head to be found by.
  if (!pieces.length) pieces.push({ kind: 'mail', n: 1, text: title || from })
  return { title, from, ...(Number.isNaN(sent.getTime()) ? {} : { date: sent.toISOString().slice(0, 10) }), pieces, ...(pictures ? { pictures } : {}) }
}
