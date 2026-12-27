// The same for Python: what an installed package really has, read out of its files by the computer's own Python. It
// reads them as text (ast) and never imports them.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { pythonFor } from '../faults/python'

export interface PyAnswer {
  dist?: string
  version?: string
  /** The name is there: how it is called, its note, where it stands, and what it holds. */
  found?: { sig: string; doc: string; file: string; line: number; members: [string, string][] }
  /** It is not: the part that is missing, what it was looked for in, and the names that are there. */
  missing?: string
  inside?: string
  names?: string[]
  /** False: not everything could be followed, so a missing name is not sure. */
  whole?: boolean
  folder?: string
}

const LOOK = String.raw`
import ast, json, os, re, sys
job = json.loads(sys.stdin.buffer.read().decode('utf-8'))
dirs = [os.path.join(job['root'], v, *p) for v in ('.venv', 'venv', 'env') for p in ([('Lib', 'site-packages')] if os.name == 'nt' else [('lib', d, 'site-packages') for d in (os.listdir(os.path.join(job['root'], v, 'lib')) if os.path.isdir(os.path.join(job['root'], v, 'lib')) else [])])]
dirs = [d for d in dirs if os.path.isdir(d)]
if not dirs:
    import site
    dirs = [d for d in site.getsitepackages() + [site.getusersitepackages()] if os.path.isdir(d)]
cache = {}
held = {}
def isfile(f):
    # Some computers take Frame.py for frame.py.
    d, b = os.path.split(f)
    if d not in held:
        try: held[d] = set(os.listdir(d))
        except Exception: held[d] = set()
    return b in held[d] and os.path.isfile(f)
def tree(f):
    if f not in cache:
        try:
            with open(f, 'rb') as h: cache[f] = ast.parse(h.read())
        except Exception: cache[f] = None
    return cache[f]
def mod(parts):
    for d in dirs:
        at = os.path.join(d, *parts)
        for f in (os.path.join(at, '__init__.py'), at + '.py', os.path.join(at, '__init__.pyi'), at + '.pyi'):
            if isfile(f): return f
        if parts and os.path.isdir(at): return at
        base = os.path.dirname(at)
        if os.path.isdir(base):
            for n in os.listdir(base):
                if n.startswith(parts[-1] + '.') and n.endswith(('.pyd', '.so')): return ''
    return None
def rel(f, level, name):
    base = os.path.dirname(f)
    for _ in range(level - 1): base = os.path.dirname(base)
    at = os.path.join(base, *(name.split('.') if name else []))
    for x in (os.path.join(at, '__init__.py'), at + '.py', at + '.pyi', os.path.join(at, '__init__.pyi')):
        if isfile(x): return x
    return None
def names(f, seen=None):
    seen = seen or set()
    if f in seen: return {}, True
    seen.add(f)
    t = tree(f)
    if t is None: return {}, False
    out, whole = {}, True
    folder = os.path.dirname(f) if os.path.basename(f).startswith('__init__.') else None
    def target(x, n):
        if isinstance(x, ast.Name): out[x.id] = ('here', f, n)
        elif isinstance(x, (ast.Tuple, ast.List)): [target(y, n) for y in x.elts]
    def walk(body):
        nonlocal whole
        for n in body:
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                if n.name == '__getattr__': whole = False
                else: out[n.name] = ('here', f, n)
            elif isinstance(n, ast.Assign): [target(x, n) for x in n.targets]
            elif isinstance(n, (ast.AnnAssign, ast.AugAssign)): target(n.target, n)
            elif isinstance(n, ast.ImportFrom):
                to = rel(f, n.level, n.module) if n.level else (mod(n.module.split('.')) if n.module else None)
                for a in n.names:
                    if a.name == '*':
                        if to and isfile(to):
                            got, w = names(to, seen)
                            listed = None
                            tt = tree(to)
                            for x in (tt.body if tt else []):
                                if isinstance(x, ast.Assign) and any(isinstance(y, ast.Name) and y.id == '__all__' for y in x.targets):
                                    try: listed = set(ast.literal_eval(x.value))
                                    except Exception: listed = None
                            whole = whole and w
                            for k, v in got.items():
                                if (k in listed) if listed is not None else not k.startswith('_'): out.setdefault(k, v)
                        else: whole = False
                    else: out[a.asname or a.name] = ('from', to, a.name, f, n)
            elif isinstance(n, ast.Import):
                for a in n.names: out[(a.asname or a.name).split('.')[0]] = ('mod', a.name if a.asname else a.name.split('.')[0])
            elif isinstance(n, ast.If): walk(n.body); walk(n.orelse)
            elif isinstance(n, ast.Try): walk(n.body); [walk(h.body) for h in n.handlers]; walk(n.orelse); walk(n.finalbody)
            elif isinstance(n, (ast.With, ast.For, ast.While)): walk(n.body)
    walk(t.body)
    if folder:
        for e in os.listdir(folder):
            b = e.split('.')[0]
            if b and not b.startswith('__') and (os.path.isdir(os.path.join(folder, e)) or e.endswith(('.py', '.pyi', '.pyd', '.so'))): out.setdefault(b, ('sub', os.path.join(folder, b)))
    return out, whole
def solve(v, deep=0):
    # Where a name leads in the end: ('here', file, node), ('file', path) or None.
    if v is None or deep > 12: return None
    if v[0] == 'here': return v
    if v[0] == 'sub':
        for x in (os.path.join(v[1], '__init__.py'), v[1] + '.py', v[1] + '.pyi', os.path.join(v[1], '__init__.pyi')):
            if isfile(x): return ('file', x)
        return None
    if v[0] == 'mod':
        m = mod(v[1].split('.'))
        return ('file', m) if m and isfile(m) else None
    if not v[1]: return None
    got, _ = names(v[1])
    if v[2] in got and got[v[2]] is not v: return solve(got[v[2]], deep + 1)
    if v[1].endswith(('__init__.py', '__init__.pyi')):
        return solve(('sub', os.path.join(os.path.dirname(v[1]), v[2])), deep + 1)
    return None
def said(n):
    d = ast.get_docstring(n) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) else None
    if not d: return ''
    # The first part, and what it says of names that went.
    first = re.split(r'\n\s*\n', d)[0]
    more = [l.strip() for l in d.split('\n') if re.search(r'deprecated|removed|renamed', l, re.I)][:2]
    return ' '.join((first + ' ' + ' '.join(m for m in more if m not in first)).split())[:500]
def sig(n, name):
    if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)):
        deco = [ast.unparse(d) for d in n.decorator_list]
        if any(d.split('.')[-1] in ('property', 'cached_property') for d in deco): return name + (': ' + ast.unparse(n.returns) if n.returns else '')
        return (name + '(' + ast.unparse(n.args) + ')' + (' -> ' + ast.unparse(n.returns) if n.returns else ''))[:700]
    if isinstance(n, ast.ClassDef):
        init = next((x for x in n.body if isinstance(x, ast.FunctionDef) and x.name == '__init__'), None)
        return ('class ' + name + ('(' + ', '.join(ast.unparse(b) for b in n.bases) + ')' if n.bases else '') + ('; ' + name + '(' + ', '.join(x for x in [ast.unparse(init.args).replace('self, ', '', 1)] if x != 'self') + ')' if init else ''))[:700]
    try: return ast.unparse(n)[:200]
    except Exception: return name
def members(f, n, seen=None):
    seen = seen or set()
    if (f, n.name) in seen: return {}, True
    seen.add((f, n.name))
    out, whole = {}, True
    for x in n.body:
        if isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            if x.name == '__getattr__': whole = False
            else: out.setdefault(x.name, (f, x))
        elif isinstance(x, ast.Assign):
            for y in x.targets:
                if isinstance(y, ast.Name): out[y.id] = (f, x)
        elif isinstance(x, ast.AnnAssign) and isinstance(x.target, ast.Name): out[x.target.id] = (f, x)
    for x in ast.walk(n):
        if isinstance(x, (ast.Assign, ast.AnnAssign)):
            for y in (x.targets if isinstance(x, ast.Assign) else [x.target]):
                if isinstance(y, ast.Attribute) and isinstance(y.value, ast.Name) and y.value.id == 'self': out.setdefault(y.attr, (f, x))
    got, _ = names(f)
    for b in n.bases:
        if isinstance(b, ast.Subscript): b = b.value
        way = ast.unparse(b).split('.')
        v = solve(got.get(way[0]))
        for w in way[1:]:
            if v and v[0] == 'file': v = solve(names(v[1])[0].get(w))
            else: v = None
        if v and v[0] == 'here' and isinstance(v[2], ast.ClassDef):
            up, w = members(v[1], v[2], seen)
            whole = whole and w
            for k, x in up.items(): out.setdefault(k, x)
        elif way[-1] not in ('object', 'Generic', 'Protocol', 'ABC', 'Exception', 'dict', 'list', 'str', 'int', 'tuple', 'Enum'): whole = False
    return out, whole
def dist(top):
    for d in dirs:
        for e in os.listdir(d):
            if not e.endswith('.dist-info'): continue
            name, _, ver = e[:-10].rpartition('-')
            at = os.path.join(d, e, 'top_level.txt')
            tops = open(at, encoding='utf-8').read().split() if isfile(at) else [name]
            if top in tops or name.lower().replace('-', '_') == top.lower(): return name, ver
    for d in dirs:
        for e in os.listdir(d):
            rec = os.path.join(d, e, 'RECORD')
            if e.endswith('.dist-info') and isfile(rec):
                with open(rec, encoding='utf-8', errors='replace') as h:
                    if any(l.startswith(top + '/') for l in h): return e[:-10].rpartition('-')[0], e[:-10].rpartition('-')[2]
    return None, None
def find_class(name, tops):
    for top in tops:
        base = next((os.path.join(d, top) for d in dirs if os.path.isdir(os.path.join(d, top))), None)
        if not base: continue
        want = re.compile(rb'^class ' + name.encode() + rb'\b', re.M)
        n = 0
        for at, sub, files in os.walk(base):
            sub[:] = [s for s in sub if s not in ('tests', 'test', '__pycache__')]
            for f in files:
                if not f.endswith('.py'): continue
                n += 1
                if n > 4000: return None
                p = os.path.join(at, f)
                with open(p, 'rb') as h: raw = h.read()
                if want.search(raw):
                    t = tree(p)
                    for x in (t.body if t else []):
                        if isinstance(x, ast.ClassDef) and x.name == name: return top, p, x
    return None
def describe(f, n, name):
    out = {'sig': sig(n, name), 'doc': said(n), 'file': f, 'line': getattr(n, 'lineno', 1), 'members': []}
    if isinstance(n, ast.ClassDef):
        got, _ = members(f, n)
        out['members'] = [[k, sig(v[1], k)] for k, v in got.items() if not k.startswith('_')]
    return out
def main():
    way = job['way']
    if job.get('cls'):
        got = find_class(job['cls'], job['tops'])
        if not got: return {}
        top, f, n = got
        name, ver = dist(top)
        have, whole = members(f, n)
        base = {'dist': name or top, 'version': ver, 'whole': whole, 'names': [k for k in have if not k.startswith('_')], 'inside': job['cls'], 'folder': os.path.dirname(f)}
        k = way[0]
        if k in have: return {**base, 'found': describe(have[k][0], have[k][1], k)}
        return {**base, 'missing': k}
    # The longest module, then names in it.
    n, f = 0, None
    for i in range(1, len(way) + 1):
        m = mod(way[:i])
        if m is None: break
        n, f = i, m
        if m == '': break
    if f is None: return {}
    name, ver = dist(way[0])
    base = {'dist': name or way[0], 'version': ver, 'folder': os.path.dirname(f) if f else None}
    if not f or not isfile(f): return base
    v, inside = ('file', f), '.'.join(way[:n])
    for i in range(n, len(way)):
        k = way[i]
        if v and v[0] == 'file':
            got, whole = names(v[1])
            if k not in got: return {**base, 'missing': '.'.join(way[i:]), 'inside': inside, 'names': [x for x in got if not x.startswith('_')], 'whole': whole}
            v = solve(got[k])
        elif v and v[0] == 'here' and isinstance(v[2], ast.ClassDef):
            got, whole = members(v[1], v[2])
            if k not in got: return {**base, 'missing': '.'.join(way[i:]), 'inside': inside, 'names': [x for x in got if not x.startswith('_')], 'whole': whole}
            v = ('here', *got[k])
        else: return base
        if v is None: return base
        inside += '.' + k
    if v[0] == 'file':
        got, whole = names(v[1])
        def one(k, x):
            r = solve(x)
            return [k, sig(r[2], k)] if r and r[0] == 'here' else [k, k]
        t = tree(v[1])
        pub = [k for k in got if not k.startswith('_') and got[k][0] != 'mod']
        return {**base, 'names': pub, 'whole': whole, 'found': {'sig': 'module ' + inside, 'doc': ' '.join((ast.get_docstring(t) or '').split('\n\n')[0].split())[:300] if t else '', 'file': v[1], 'line': 1, 'members': [one(k, got[k]) for k in pub[:120]]}}
    return {**base, 'found': describe(v[1], v[2], way[-1])}
sys.setrecursionlimit(5000)
sys.stdout.write(json.dumps(main()))
`

export function askPython(root: string, job: { way: string[]; cls?: string; tops?: string[] }, ms: number): Promise<PyAnswer | null> {
  const exe = pythonFor(root)
  if (!exe) return Promise.resolve(null)
  return new Promise((resolve) => {
    const child = spawn(exe, ['-E', '-B', '-X', 'utf8', '-S', '-c', LOOK], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, cwd: path.dirname(exe) })
    const timer = setTimeout(() => { child.kill(); resolve(null) }, ms)
    let out = ''
    child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d })
    child.once('error', () => { clearTimeout(timer); resolve(null) })
    child.once('close', () => { clearTimeout(timer); try { const a = JSON.parse(out) as PyAnswer; resolve(a.dist ? a : null) } catch { resolve(null) } })
    child.stdin.on('error', () => undefined)
    child.stdin.end(JSON.stringify({ root, ...job }))
  })
}
