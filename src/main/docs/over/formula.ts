// As much of a sheet's arithmetic as it takes to know that a formula must end in an error. Files made by a program hold
// no results: they are only worked out when somebody opens them. Whatever is not known here stays unknown, and is let be.

export type Val = number | string | boolean | null | Err | typeof UNKNOWN | Val[]
export class Err { constructor(readonly e: string) {} }
export const UNKNOWN = Symbol('unknown')

/** The functions Excel knows. A name that is not among them gives #NAME?. */
const KNOWN = new Set(('ABS ACCRINT ACCRINTM ACOS ACOSH ACOT ACOTH ADDRESS AGGREGATE AMORDEGRC AMORLINC AND ANCHORARRAY ARABIC AREAS ARRAYTOTEXT ASC ASIN ASINH ATAN ATAN2 ATANH AVEDEV AVERAGE AVERAGEA AVERAGEIF AVERAGEIFS BAHTTEXT BASE BESSELI BESSELJ BESSELK BESSELY BETA.DIST BETA.INV BETADIST BETAINV BIN2DEC BIN2HEX BIN2OCT BINOM.DIST BINOM.DIST.RANGE BINOM.INV BINOMDIST BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CALL CEILING CEILING.MATH CEILING.PRECISE CELL CHAR CHIDIST CHIINV CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHITEST CHOOSE CHOOSECOLS CHOOSEROWS CLEAN CODE COLUMN COLUMNS COMBIN COMBINA COMPLEX CONCAT CONCATENATE CONFIDENCE CONFIDENCE.NORM CONFIDENCE.T CONVERT CORREL COS COSH COT COTH COUNT COUNTA COUNTBLANK COUNTIF COUNTIFS COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD COUPNUM COUPPCD COVAR COVARIANCE.P COVARIANCE.S CRITBINOM CSC CSCH CUBEKPIMEMBER CUBEMEMBER CUBEMEMBERPROPERTY CUBERANKEDMEMBER CUBESET CUBESETCOUNT CUBEVALUE CUMIPMT CUMPRINC DATE DATEDIF DATEVALUE DAVERAGE DAY DAYS DAYS360 DB DBCS DCOUNT DCOUNTA DDB DEC2BIN DEC2HEX DEC2OCT DECIMAL DEGREES DELTA DEVSQ DGET DISC DMAX DMIN DOLLAR DOLLARDE DOLLARFR DPRODUCT DROP DSTDEV DSTDEVP DSUM DURATION DVAR DVARP ECMA.CEILING EDATE EFFECT ENCODEURL EOMONTH ERF ERF.PRECISE ERFC ERFC.PRECISE ERROR.TYPE EUROCONVERT EVEN EXACT EXP EXPAND EXPON.DIST EXPONDIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FACT FACTDOUBLE FALSE FDIST FILTER FILTERXML FIND FINDB FINV FISHER FISHERINV FIXED FLOOR FLOOR.MATH FLOOR.PRECISE FORECAST FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT FORECAST.LINEAR FORMULATEXT FREQUENCY FTEST FV FVSCHEDULE GAMMA GAMMA.DIST GAMMA.INV GAMMADIST GAMMAINV GAMMALN GAMMALN.PRECISE GAUSS GCD GEOMEAN GESTEP GETPIVOTDATA GROUPBY GROWTH HARMEAN HEX2BIN HEX2DEC HEX2OCT HLOOKUP HOUR HSTACK HYPERLINK HYPGEOM.DIST HYPGEOMDIST IF IFERROR IFNA IFS IMABS IMAGE IMAGINARY IMARGUMENT IMCONJUGATE IMCOS IMCOSH IMCOT IMCSC IMCSCH IMDIV IMEXP IMLN IMLOG10 IMLOG2 IMPOWER IMPRODUCT IMREAL IMSEC IMSECH IMSIN IMSINH IMSQRT IMSUB IMSUM IMTAN INDEX INDIRECT INFO INT INTERCEPT INTRATE IPMT IRR ISBLANK ISERR ISERROR ISEVEN ISFORMULA ISLOGICAL ISNA ISNONTEXT ISNUMBER ISO.CEILING ISODD ISOMITTED ISOWEEKNUM ISPMT ISREF ISTEXT JIS KURT LAMBDA LARGE LCM LEFT LEFTB LEN LENB LET LINEST LN LOG LOG10 LOGEST LOGINV LOGNORM.DIST LOGNORM.INV LOGNORMDIST LOOKUP LOWER MAKEARRAY MAP MATCH MAX MAXA MAXIFS MDETERM MDURATION MEDIAN MID MIDB MIN MINA MINIFS MINUTE MINVERSE MIRR MMULT MOD MODE MODE.MULT MODE.SNGL MONTH MROUND MULTINOMIAL MUNIT N NA NEGBINOM.DIST NEGBINOMDIST NETWORKDAYS NETWORKDAYS.INTL NOMINAL NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV NOT NOW NPER NPV NUMBERVALUE OCT2BIN OCT2DEC OCT2HEX ODD ODDFPRICE ODDFYIELD ODDLPRICE ODDLYIELD OFFSET OR PDURATION PEARSON PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERCENTOF PERCENTRANK PERCENTRANK.EXC PERCENTRANK.INC PERMUT PERMUTATIONA PHI PHONETIC PI PIVOTBY PMT POISSON POISSON.DIST POWER PPMT PRICE PRICEDISC PRICEMAT PROB PRODUCT PROPER PV QUARTILE QUARTILE.EXC QUARTILE.INC QUOTIENT RADIANS RAND RANDARRAY RANDBETWEEN RANK RANK.AVG RANK.EQ RATE RECEIVED REDUCE REGISTER.ID REGEXEXTRACT REGEXREPLACE REGEXTEST REPLACE REPLACEB REPT RIGHT RIGHTB ROMAN ROUND ROUNDDOWN ROUNDUP ROW ROWS RRI RSQ RTD SCAN SEARCH SEARCHB SEC SECH SECOND SEQUENCE SERIESSUM SHEET SHEETS SIGN SIN SINGLE SINH SKEW SKEW.P SLN SLOPE SMALL SORT SORTBY SQRT SQRTPI STANDARDIZE STDEV STDEV.P STDEV.S STDEVA STDEVP STDEVPA STEYX STOCKHISTORY SUBSTITUTE SUBTOTAL SUM SUMIF SUMIFS SUMPRODUCT SUMSQ SUMX2MY2 SUMX2PY2 SUMXMY2 SWITCH SYD T T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TAN TANH TBILLEQ TBILLPRICE TBILLYIELD TDIST TEXT TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TIME TIMEVALUE TINV TOCOL TODAY TOROW TRANSLATE DETECTLANGUAGE TRANSPOSE TREND TRIM TRIMMEAN TRIMRANGE TRUE TRUNC TTEST TYPE UNICHAR UNICODE UNIQUE UPPER VALUE VALUETOTEXT VAR VAR.P VAR.S VARA VARP VARPA VDB VLOOKUP VSTACK WEBSERVICE WEEKDAY WEEKNUM WEIBULL WEIBULL.DIST WORKDAY WORKDAY.INTL WRAPCOLS WRAPROWS XIRR XLOOKUP XMATCH XNPV XOR YEAR YEARFRAC YIELD YIELDDISC YIELDMAT Z.TEST ZTEST').split(' '))
/** Younger than the file format: written without the mark in front of them (_xlfn.), Excel does not know them either. */
const YOUNG = /^(?:XLOOKUP|XMATCH|FILTER|SORT|SORTBY|UNIQUE|SEQUENCE|RANDARRAY|LET|LAMBDA|TEXTJOIN|CONCAT|IFS|SWITCH|MAXIFS|MINIFS|TEXTSPLIT|TEXTBEFORE|TEXTAFTER|[VH]STACK|TOCOL|TOROW|TAKE|DROP|CHOOSECOLS|CHOOSEROWS|EXPAND|WRAPROWS|WRAPCOLS|IFNA|FORECAST\.LINEAR|(?:STDEV|VAR)\.[SP]|(?:PERCENTILE|QUARTILE)\.(?:INC|EXC)|RANK\.(?:EQ|AVG))$/i
const known = (n: string): boolean => KNOWN.has(n.toUpperCase().replace(/^(?:_XLFN\.|_XLWS\.|_XLL\.|_XLUDF\.)+/, ''))

type Tok = { t: 'num' | 'str' | 'op' | 'fn' | 'ref' | 'name' | 'err'; v: string; sheet?: string }
const REF = /^\$?[A-Z]{1,3}\$?\d{1,7}(?::\$?[A-Z]{1,3}\$?\d{1,7})?(?![\w(])|^\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w(])|^\$?\d{1,7}:\$?\d{1,7}/i

export function tokens(f: string): Tok[] | null {
  const out: Tok[] = []
  let s = f.trim()
  while (s) {
    const sp = /^\s+/.exec(s)
    if (sp) { s = s.slice(sp[0].length); continue }
    let m: RegExpExecArray | null
    if ((m = /^"((?:[^"]|"")*)"/.exec(s))) out.push({ t: 'str', v: m[1].replace(/""/g, '"') })
    else if ((m = /^#(?:REF!|DIV\/0!|NAME\?|VALUE!|N\/A|NUM!|NULL!|SPILL!|CALC!)/i.exec(s))) out.push({ t: 'err', v: m[0].toUpperCase() })
    else if ((m = /^(?:'((?:[^']|'')+)'|([\p{L}_][\p{L}\p{N}_.]*))!/u.exec(s))) {
      const sheet = (m[1] ?? m[2]).replace(/''/g, "'"), rest = s.slice(m[0].length), r = REF.exec(rest), e = /^#REF!/i.exec(rest)
      if (e) { out.push({ t: 'err', v: '#REF!' }); s = rest.slice(5); continue }
      if (!r) return null
      out.push({ t: 'ref', v: r[0], sheet })
      s = rest.slice(r[0].length)
      continue
    } else if ((m = REF.exec(s))) out.push({ t: 'ref', v: m[0] })
    else if ((m = /^\d+(?:\.\d*)?(?:E[+-]?\d+)?|^\.\d+/i.exec(s))) out.push({ t: 'num', v: m[0] })
    else if ((m = /^([\p{L}_][\p{L}\p{N}_.]*)\s*\(/u.exec(s))) out.push({ t: 'fn', v: m[1] })
    else if ((m = /^[\p{L}_\\][\p{L}\p{N}_.]*/u.exec(s))) out.push({ t: 'name', v: m[0] })
    else if ((m = /^(?:<>|<=|>=|[-+*/^&=<>%(),;:{}@#])/.exec(s))) out.push({ t: 'op', v: m[0] })
    else return null
    s = s.slice(m[0].length)
  }
  return out
}

export interface Book {
  /** The value of a cell: worked out, if it is a formula. */
  cell(sheet: string, col: number, row: number): Val
  has(sheet: string): boolean
  names: Set<string>
}
export const colOf = (s: string): number => { let n = 0; for (const c of s.toUpperCase()) n = n * 26 + c.charCodeAt(0) - 64; return n }

/** The error a formula names in itself, whatever its cells hold: a lost cell, a sheet that is not there, no such function. */
export function plainly(f: string, book: Book, raw = false): string {
  const t = tokens(f)
  if (!t) return ''
  // A formula may give names of its own.
  const own = t.some((x) => x.t === 'fn' && /(^|\.)(LET|LAMBDA)$/i.test(x.v)) || t.some((x) => x.t === 'op' && x.v === ':')
  for (const x of t) {
    if (x.t === 'err' && x.v === '#REF!') return '#REF!'
    if (x.t === 'fn' && raw && YOUNG.test(x.v)) return '#NAME?'
    if (x.t === 'fn' && !known(x.v) && !book.names.has(x.v.toLowerCase())) return '#NAME?'
    if (x.t === 'name' && !/^(true|false)$/i.test(x.v) && !book.names.has(x.v.toLowerCase()) && !own) return '#NAME?'
    if (x.t === 'ref' && x.sheet && !/^\[/.test(x.sheet) && !book.has(x.sheet)) return '#REF!'
  }
  return ''
}

/** Worked out as far as can be. */
export function work(f: string, sheet: string, book: Book): Val {
  const t = tokens(f)
  if (!t || t.length > 400) return UNKNOWN
  let i = 0
  const op = (...v: string[]): string | null => (t[i]?.t === 'op' && v.includes(t[i].v) ? t[i++].v : null)
  const one = (v: Val): Val => (Array.isArray(v) ? (v.length === 1 ? one(v[0]) : UNKNOWN) : v)
  const n = (v: Val): number | Err | typeof UNKNOWN => {
    const x = one(v)
    if (x instanceof Err || x === UNKNOWN) return x as Err
    if (x === null) return 0
    if (typeof x === 'boolean') return x ? 1 : 0
    if (typeof x === 'number') return x
    const s = String(x).trim()
    // Words that are a number or a date in some country are taken for one there.
    return /^[-+]?\d+(\.\d+)?$/.test(s) ? Number(s) : /\d/.test(s) ? UNKNOWN : new Err('#VALUE!')
  }
  const two = (a: Val, b: Val, go: (x: number, y: number) => Val): Val => { const x = n(a), y = n(b); return x instanceof Err ? x : x === UNKNOWN || y === UNKNOWN ? (y instanceof Err ? y : UNKNOWN) : y instanceof Err ? y : go(x as number, y as number) }
  const compare = (): Val => {
    let a = join()
    for (let o; (o = op('=', '<>', '<', '>', '<=', '>='));) {
      const b = join(), x = one(a), y = one(b)
      if (x instanceof Err) a = x; else if (y instanceof Err) a = y
      else if (x === UNKNOWN || y === UNKNOWN) a = UNKNOWN
      else { const p = x === null ? (typeof y === 'string' ? '' : 0) : x, q = y === null ? (typeof x === 'string' ? '' : 0) : y; if (typeof p !== typeof q) a = o === '<>' ? true : o === '=' ? false : UNKNOWN; else { const l = typeof p === 'string' ? p.toLowerCase() : p as number, r = typeof q === 'string' ? q.toLowerCase() : q as number; a = o === '=' ? l === r : o === '<>' ? l !== r : o === '<' ? l < r : o === '>' ? l > r : o === '<=' ? l <= r : l >= r } }
    }
    return a
  }
  const join = (): Val => { let a = sum(); while (op('&')) { const b = sum(), x = one(a), y = one(b); a = x instanceof Err ? x : y instanceof Err ? y : x === UNKNOWN || y === UNKNOWN ? UNKNOWN : `${x ?? ''}${y ?? ''}` } return a }
  const sum = (): Val => { let a = times(); for (let o; (o = op('+', '-'));) a = two(a, times(), (x, y) => (o === '+' ? x + y : x - y)); return a }
  const times = (): Val => { let a = power(); for (let o; (o = op('*', '/'));) { const b = power(); a = o === '/' && n(b) === 0 && !(one(a) instanceof Err) ? new Err('#DIV/0!') : two(a, b, (x, y) => (o === '*' ? x * y : x / y)) } return a }
  const power = (): Val => { let a = sign(); while (op('^')) a = two(a, sign(), (x, y) => { const v = x ** y; return Number.isFinite(v) ? v : UNKNOWN }); return a }
  const sign = (): Val => { if (op('-')) return two(0, sign(), (x, y) => x - y); if (op('+', '@')) return sign(); let a = atom(); while (op('%')) a = two(a, 100, (x, y) => x / y); return a }
  const range = (x: Tok): Val => {
    const m = /^\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?$/i.exec(x.v), at = x.sheet ?? sheet
    if (!m || (x.sheet && !book.has(x.sheet))) return m ? new Err('#REF!') : UNKNOWN
    const c0 = colOf(m[1]), r0 = +m[2], c1 = m[3] ? colOf(m[3]) : c0, r1 = m[4] ? +m[4] : r0
    if (!m[3]) return book.cell(at, c0, r0)
    const cells = (Math.abs(c1 - c0) + 1) * (Math.abs(r1 - r0) + 1)
    if (cells > 20_000) return UNKNOWN
    const out: Val[] = []
    for (let r = Math.min(r0, r1); r <= Math.max(r0, r1); r++) for (let c = Math.min(c0, c1); c <= Math.max(c0, c1); c++) out.push(book.cell(at, c, r))
    return Object.assign(out, { range: true, w: Math.abs(c1 - c0) + 1, h: Math.abs(r1 - r0) + 1 })
  }
  const atom = (): Val => {
    const x = t[i++]
    if (!x) return UNKNOWN
    if (x.t === 'num') return Number(x.v)
    if (x.t === 'str') return x.v
    if (x.t === 'err') return new Err(x.v)
    if (x.t === 'ref') return t[i]?.t === 'op' && t[i].v === ':' ? UNKNOWN : range(x)
    if (x.t === 'name') return /^true$/i.test(x.v) ? true : /^false$/i.test(x.v) ? false : UNKNOWN
    if (x.t === 'op' && x.v === '(') { const v = compare(); return op(')') ? v : ((i = t.length), UNKNOWN) }
    if (x.t === 'fn') {
      const a: Val[] = []
      if (!op(')')) for (;;) { a.push(t[i]?.t === 'op' && /^[,;)]$/.test(t[i].v) ? null : compare()); if (op(',', ';')) continue; if (op(')')) break; i = t.length; return UNKNOWN }
      return call(x.v.toUpperCase().replace(/^(?:_XLFN\.|_XLWS\.)+/, ''), a)
    }
    i = t.length
    return UNKNOWN
  }
  const flat = (a: Val[]): Val[] => a.flatMap((v) => (Array.isArray(v) ? flat(v) : [v]))
  /** The numbers among these, as the functions that add up see them. */
  const nums = (a: Val[]): number[] | Err | typeof UNKNOWN => {
    const out: number[] = []
    let dim = false
    for (const v of a) for (const x of Array.isArray(v) ? flat(v) : [v]) {
      if (x instanceof Err) return x
      if (x === UNKNOWN) dim = true
      else if (typeof x === 'number') out.push(x)
      else if (!Array.isArray(v) && typeof x === 'boolean') out.push(x ? 1 : 0)
    }
    return dim ? UNKNOWN : out
  }
  const call = (f: string, a: Val[]): Val => {
    if (!known(f)) return book.names.has(f.toLowerCase()) ? UNKNOWN : new Err('#NAME?')
    if (f === 'IFERROR') { const v = one(a[0]); return v instanceof Err ? a[1] ?? null : v }
    if (f === 'IFNA') { const v = one(a[0]); return v instanceof Err && v.e === '#N/A' ? a[1] ?? null : v }
    if (f === 'IF') { const v = one(a[0]); if (v instanceof Err) return v; if (v === UNKNOWN || typeof v === 'string') return UNKNOWN; return v ? a[1] ?? 0 : a.length > 2 ? a[2] : false }
    if (/^(SUM|AVERAGE|MIN|MAX|PRODUCT|MEDIAN|STDEV|STDEV\.S)$/.test(f)) {
      const v = nums(a)
      if (v instanceof Err || v === UNKNOWN) return v as Err
      const l = v as number[]
      if (f === 'SUM') return l.reduce((s, x) => s + x, 0)
      if (f === 'AVERAGE') return l.length ? l.reduce((s, x) => s + x, 0) / l.length : new Err('#DIV/0!')
      if (f === 'STDEV' || f === 'STDEV.S') return l.length < 2 ? new Err('#DIV/0!') : UNKNOWN
      if (f === 'MEDIAN') return l.length ? UNKNOWN : new Err('#NUM!')
      if (f === 'PRODUCT') return l.length ? l.reduce((s, x) => s * x, 1) : 0
      return l.length ? (f === 'MIN' ? Math.min(...l) : Math.max(...l)) : 0
    }
    if (f === 'COUNT' || f === 'COUNTA') { const l = flat(a); return l.includes(UNKNOWN) ? UNKNOWN : l.filter((x) => (f === 'COUNT' ? typeof x === 'number' : x !== null)).length }
    if (/^(ROUND|ROUNDUP|ROUNDDOWN|ABS|INT|SQRT|TRUNC)$/.test(f)) {
      const v = n(a[0])
      if (v instanceof Err || v === UNKNOWN) return v as Err
      const x = v as number, d = a.length > 1 ? n(a[1]) : 0
      if (f === 'ABS') return Math.abs(x)
      if (f === 'INT') return Math.floor(x)
      if (f === 'SQRT') return x < 0 ? new Err('#NUM!') : Math.sqrt(x)
      if (typeof d !== 'number') return UNKNOWN
      const k = 10 ** d, y = x * k
      return (f === 'ROUND' ? Math.round(y) : f === 'ROUNDUP' ? Math.sign(y) * Math.ceil(Math.abs(y)) : Math.trunc(y)) / k
    }
    const sized = (v: Val | undefined): { w: number; h: number; l: Val[] } | null => (Array.isArray(v) && 'w' in v ? { w: (v as unknown as { w: number }).w, h: (v as unknown as { h: number }).h, l: v } : null)
    if (/^(COUNTIF|SUMIF|AVERAGEIF)$/.test(f)) {
      const r = sized(a[0]), want = one(a[1]), of = a.length > 2 ? sized(a[2]) : r
      if (!r || !of || want === UNKNOWN || want instanceof Err || r.w !== of.w || r.h !== of.h) return UNKNOWN
      const hits = r.l.map((v) => fits(v, want as string | number | boolean | null))
      if (f === 'COUNTIF') return hits.includes(null) ? UNKNOWN : hits.filter(Boolean).length
      const l = of.l.filter((_v, k) => hits[k] !== false)
      if (hits.includes(null) || l.some((v) => v === UNKNOWN)) return UNKNOWN
      const v = nums([l])
      if (v instanceof Err || v === UNKNOWN) return v as Err
      const sum_ = (v as number[]).reduce((s, x) => s + x, 0)
      return f === 'SUMIF' ? sum_ : (v as number[]).length ? sum_ / (v as number[]).length : new Err('#DIV/0!')
    }
    if (f === 'VLOOKUP' || f === 'HLOOKUP') {
      const r = sized(a[1]), k = n(a[2]), exact = a.length > 3 && (a[3] === null || one(a[3]) === false || one(a[3]) === 0)
      if (!r || typeof k !== 'number') return UNKNOWN
      if (k < 1) return new Err('#VALUE!')
      if (k > (f === 'VLOOKUP' ? r.w : r.h)) return new Err('#REF!')
      const want = one(a[0])
      if (!exact || want === UNKNOWN) return UNKNOWN
      if (want instanceof Err) return want
      const keys = f === 'VLOOKUP' ? Array.from({ length: r.h }, (_, q) => r.l[q * r.w]) : r.l.slice(0, r.w)
      const hits = keys.map((v) => fits(v, want as string, true)), at = hits.indexOf(true)
      if (at < 0) return hits.includes(null) ? UNKNOWN : new Err('#N/A')
      return hits.slice(0, at).includes(null) ? UNKNOWN : f === 'VLOOKUP' ? r.l[at * r.w + k - 1] : r.l[(k - 1) * r.w + at]
    }
    if (f === 'MATCH') {
      const r = sized(a[1]), want = one(a[0])
      if (!r || a.length < 3 || (a[2] !== null && one(a[2]) !== 0) || want === UNKNOWN) return UNKNOWN
      if (want instanceof Err) return want
      const hits = r.l.map((v) => fits(v, want as string, true)), at = hits.indexOf(true)
      return at < 0 ? (hits.includes(null) ? UNKNOWN : new Err('#N/A')) : hits.slice(0, at).includes(null) ? UNKNOWN : at + 1
    }
    if (f === 'INDEX') {
      const r = sized(a[0]), y = n(a[1] ?? null), x = a.length > 2 ? n(a[2]) : 1
      if (y instanceof Err) return y
      if (!r || typeof y !== 'number' || typeof x !== 'number' || y < 1 || x < 1) return UNKNOWN
      const flat_ = r.h === 1 && a.length < 3
      return flat_ ? (y > r.w ? new Err('#REF!') : r.l[y - 1]) : y > r.h || x > r.w ? new Err('#REF!') : r.l[(y - 1) * r.w + x - 1]
    }
    if (f === 'MOD' || f === 'QUOTIENT') return two(a[0], a[1], (x, y) => (y === 0 ? new Err('#DIV/0!') : UNKNOWN))
    return UNKNOWN
  }
  const v = compare()
  return i < t.length ? UNKNOWN : v
}

/** Whether a cell is what is asked for: ">5", "open", "A*", 12. Null: not to be known. */
function fits(v: Val, want: string | number | boolean | null, exact = false): boolean | null {
  if (v === UNKNOWN || Array.isArray(v)) return null
  if (v instanceof Err) return false
  if (typeof want !== 'string') return want === null ? null : v === want || (!exact && typeof v === 'string' && String(want) === v.trim())
  const m = exact ? null : /^(>=|<=|<>|>|<|=)(.*)$/.exec(want), op = m?.[1] || '=', w = m ? m[2] : want
  const num = w.trim() !== '' && Number.isFinite(Number(w)) && !exact
  if (op !== '=' && op !== '<>') { if (!num) return null; return typeof v !== 'number' ? false : op === '>' ? v > +w : op === '<' ? v < +w : op === '>=' ? v >= +w : v <= +w }
  if (w === '') return null
  if (/[?*~]/.test(w)) return null
  const same = num ? v === +w || String(v).trim() === w.trim() : String(v ?? '').toLowerCase() === w.toLowerCase()
  return op === '=' ? same : !same
}
