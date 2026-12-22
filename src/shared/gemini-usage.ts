// What Google's Antigravity CLI answers to its own "/usage" command, read as an allowance.
//
// The command is part of the editor connection (ACP) and uses no model turn:
// https://antigravity.google/docs/ide/extensions/acp and https://antigravity.google/docs/cli/commands/usage (22 Dec 2026).
// Google says what it lists (model group, weekly or five-hour limit, how much is left, when it resets) but not how it is
// written, so only a line whose limit, number and direction are all plain is taken as a number. Everything else is
// left as Google's words, and nothing is ever worked out or guessed.
import type { UsageWindow } from './types'
import type { LedgerRow } from './usage-report'

export interface GeminiWindows {
  session?: UsageWindow
  weekly?: UsageWindow
}

const HOUR = 3_600_000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** Plain text of one line: no colours, no table lines, no bold. */
const plain = (line: string): string => line.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/^\s*>+(?!\s*\d)/, ' ').replace(/[|│┃*`_#]+/g, ' ').replace(/[█▓▒░▏▎▍▌▋▊▉■□─-╿]+/g, ' ').replace(/\s+/g, ' ').trim()

/** When a limit refills, from "in 3h 12m", "Dec 28, 3:15 PM", "15:30" or an ISO time. Null when it does not say. */
export function resetTime(said: string, now: number): number | null {
  // "9 p.m." is "9:00 pm".
  const text = said.replace(/\b([ap])\.\s?m\b\.?/gi, '$1m').replace(/(?<![\d:])(\d{1,2})\s*([ap]m)\b/gi, '$1:00 $2')
  const iso = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?: ?(?:Z|[+-]\d{2}:?\d{2}))?/i.exec(text)
  if (iso) {
    const t = Date.parse(iso[0].replace(' ', 'T'))
    return Number.isFinite(t) ? t : null
  }
  const clock = /(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?/i.exec(text)
  const time = (d: Date): number => {
    let h = clock ? Number(clock[1]) : 0
    if (clock?.[3]) h = (h % 12) + (/pm/i.test(clock[3]) ? 12 : 0)
    d.setHours(h, clock ? Number(clock[2]) : 0, 0, 0)
    return d.getTime()
  }
  // "9:15 PM UTC" is not this computer's clock, and which day "Mon 9:00" is, is not worth a guess.
  const elsewhere = !!clock && /^\s*(?:\(?(?!(?:am|pm|on|today|local)\b)[a-z]{2,}|[+-]\d)/i.test(text.slice(clock.index + clock[0].length))
  const weekday = /\b(?:mon|tue|wed|thu|fri|sat|sun)(?:day|s|sday|nesday|r|rs|rsday|urday)?\b/i.test(text)
  const day = /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\.? (\d{1,2})(?:st|nd|rd|th)?\b(?!:\d)/i.exec(text) || /\b(\d{1,2})(?:st|nd|rd|th|\.)? ((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*)\b/i.exec(text)
  const month = day ? MONTHS.findIndex((m) => (/^\d/.test(day[1]) ? day[2] : day[1]).toLowerCase().startsWith(m)) : -1
  if (day && month >= 0 && !elsewhere) {
    const n = Number(/^\d/.test(day[1]) ? day[1] : day[2])
    const at = new Date(now)
    const t = time(new Date(at.getFullYear(), month, n))
    // Without a year: around New Year the next one is meant.
    return t < now - 24 * HOUR ? time(new Date(at.getFullYear() + 1, month, n)) : t
  }
  const part = (unit: string): number => Number(new RegExp(`(\\d+)\\s*(?:${unit})\\b`, 'i').exec(text)?.[1] || 0)
  const ms = part('d|days?') * 24 * HOUR + part('h|hrs?|hours?') * HOUR + part('m|mins?|minutes?') * 60_000
  if (ms) return now + ms
  if (!clock || elsewhere || weekday || /\btomorrow\b/i.test(text) || month >= 0) return null
  const today = time(new Date(now))
  return today > now ? today : time(new Date(now + 24 * HOUR))
}

/** A share of 100, whole: not the end of a longer number ("1000%", "1,000%"). */
const SHARE = /(?<![\d.,])(100|\d{1,2})(?:[.,](\d{1,2}))?\s*%/
/**
 * What may stand right before the share: a word that names the limit or the direction, a colon, "=" or a bracket. Whatever
 * else is there (a range, a sign, "to", "about", another number) makes it something other than one plain figure.
 */
const BEFORE = /(?:^|[:=()[\]·]|\b(?:limit|quota|allowance|usage|window|left|remaining|available|used|consumed|week|weekly|days?|hrs?|hours?|\d+h))\s*$/i
/** A figure that goes on after the share: "65% - 70", "65% to 70". */
const GOES_ON = /^\s*(?:[-–—−~±+/]|to\b|or\b|of\b)\s*[~<>≤≥]?\s*\d/i
/** What may follow it: the direction, the name of the limit, and when it resets. Any other word may change what it means. */
const AFTER = /^(?:left|remaining|available|used|consumed|of|the|your|this|in|at|on|and|until|next|will|gemini|limit|quota|allowance|usage|window|week|weekly|today|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|five|days?|hours?|hrs?|minutes?|mins?|[ap]\.?m|utc|gmt|\d[\d:.]*(?:st|nd|rd|th|d|h|m|s|z|am|pm)?|\d+t[\d:.]+z?)$/i
/** Words and signs that make a figure a bound or an estimate, wherever they stand in the line ("65% or less", "at most: 65%"), or one about something else ("last week", "not used"). */
const LOOSE = /[~≈<>≤≥±+]|\b(?:at (?:most|least)|or (?:less|more|fewer|so)|up to|(?:less|more|fewer) than|under|over|below|above|about|around|approx\w*|roughly|almost|nearly|between|maximum|minimum|max|estimated?|last|previous|past|not|yesterday|daily|month(?:ly)?)\b/i
const plainAfter = (s: string): boolean => s.split(/[\s()[\],;:·•–—-]+/).map((w) => w.replace(/\.$/, '')).every((w) => !w || AFTER.test(w))

/** The Gemini limits in Google's answer. A group of other models (Claude, GPT) in the same list is not this account's. */
export function readGeminiUsage(text: string, now = Date.now()): GeminiWindows {
  const lines = String(text || '').slice(0, 20_000).split(/\r?\n/).map(plain).filter(Boolean)
  // Columns say it once, above the rows: "Group  Limit  Remaining  Resets".
  const left = /\b(?:left|remaining|available)\b/i
  const used = /\b(?:used|consumed|usage)\b/i
  // The nearest heading above a row counts. A line with a number of its own ("Tokens used: 45,000") is no heading.
  let overall: 'left' | 'used' | null = null
  const unsure = new Set<keyof GeminiWindows>()
  const out: GeminiWindows = {}
  let group: 'gemini' | 'other' | null = null
  for (const line of lines) {
    const taken = /\b(?:used|consumed)\b/i.test(line)
    if (!/\d/.test(line) && (left.test(line) || taken)) overall = left.test(line) && taken ? null : taken ? 'used' : 'left'
    if (/\bgemini\b/i.test(line)) group = 'gemini'
    else if (/\b(?:claude|gpt|gpt-oss|anthropic|openai|third[- ]party|other models)\b/i.test(line)) group = 'other'
    const pct = SHARE.exec(line)
    // A figure of the session: its heading says nothing about the limits further down.
    if (pct && !group) overall = null
    if (!pct || group !== 'gemini') continue
    const cut = line.search(/\b(?:resets?|refresh(?:es)?|refills?|renews?)\b/i)
    const what = cut > pct.index ? line.slice(0, cut) : line
    const weekly = /\bweek(?:ly)?\b|\b7[- ]?days?\b/i.test(what)
    const short = /\b(?:5|five)[- ]?(?:h|hrs?|hours?)\b/i.test(what)
    const kind = weekly === short ? null : weekly ? 'weekly' : 'session'
    // "35% used, 65% remaining", or two limits in one line: which number is which is not for us to say.
    if (what.split('%').length !== 2 || !BEFORE.test(what.slice(0, pct.index)) || GOES_ON.test(line.slice(pct.index + pct[0].length))) continue
    if (LOOSE.test(what) || !plainAfter(what.slice(pct.index + pct[0].length))) continue
    const way = left.test(what) && used.test(what) ? null : left.test(what) ? 'left' : used.test(what) ? 'used' : overall
    const value = Number(`${pct[1]}.${pct[2] || 0}`) / 100
    if (!kind || !way || !(value >= 0 && value <= 1) ) continue
    // Two figures for one limit: which one counts is not for us to say.
    if (out[kind]) {
      unsure.add(kind)
      continue
    }
    const when = resetTime(cut > pct.index ? line.slice(cut) : line.slice(pct.index + pct[0].length), now)
    const longest = (kind === 'weekly' ? 8 * 24 : 6) * HOUR
    out[kind] = { utilization: Math.round((way === 'left' ? 1 - value : value) * 1000) / 1000, resetsAt: when && when > now && when - now <= longest ? when : null }
  }
  for (const kind of unsure) delete out[kind]
  return out
}

/** What this account did in Ensemble since `from`: replies, and the time they took. */
export function geminiWork(rows: LedgerRow[], id: string, from: number): { replies: number; minutes: number } {
  const own = rows.filter((r) => r.provider === 'gemini' && (r.base || r.accountId) === id && r.ts >= from)
  return { replies: own.length, minutes: Math.round(own.reduce((n, r) => n + (r.ms || 0), 0) / 60_000) }
}
