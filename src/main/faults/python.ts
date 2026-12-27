// What a Python file's form shows, read by the computer's own Python (never the project's): it compiles the text and
// looks at names, and runs none of it. One short program per edit, nothing stays.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { program } from '../buttons/programs'
import type { Fault } from './forms'

/** In: {root, files: [{file, before, after}], users: [file]}. Out: the faults that were not there before. */
const LOOK = String.raw`
import ast, builtins, json, os, re, symtable, sys
KNOWN = set(dir(builtins)) | {'__file__','__name__','__path__','__doc__','__package__','__spec__','__loader__','__builtins__','__annotations__','__class__','__module__','__qualname__','__debug__','WindowsError','reveal_type','reveal_locals','unicode','get_ipython'}
job = json.loads(sys.stdin.buffer.read().decode('utf-8'))
root = job['root']
texts = {}
def text_of(file):
    if file not in texts:
        try:
            with open(file, 'rb') as f: texts[file] = f.read().decode('utf-8-sig')
        except Exception: texts[file] = None
    return texts[file]
def tree_of(text):
    try: return ast.parse(text) if text is not None else None
    except Exception: return None
def tops(tree):
    names, sure = set(), True
    def target(t):
        if isinstance(t, ast.Name): names.add(t.id)
        elif isinstance(t, (ast.Tuple, ast.List)): [target(x) for x in t.elts]
        elif isinstance(t, ast.Starred): target(t.value)
    def walk(body):
        nonlocal sure
        for n in body:
            if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
                names.add(n.name)
                if n.name == '__getattr__': sure = False
            elif isinstance(n, (ast.Import, ast.ImportFrom)):
                for a in n.names:
                    if a.name == '*': sure = False
                    else: names.add((a.asname or a.name).split('.')[0])
            else:
                for x in ast.walk(n):
                    if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store): names.add(x.id)
                    elif isinstance(x, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)): names.add(x.name)
                    elif isinstance(x, (ast.Import, ast.ImportFrom)):
                        for a in x.names:
                            if a.name == '*': sure = False
                            else: names.add((a.asname or a.name).split('.')[0])
                    elif isinstance(x, ast.ExceptHandler) and x.name: names.add(x.name)
                    elif x.__class__.__name__ in ('MatchAs', 'MatchStar') and getattr(x, 'name', None): names.add(x.name)
                    elif x.__class__.__name__ == 'MatchMapping' and x.rest: names.add(x.rest)
    walk(tree.body)
    for x in ast.walk(tree):
        if isinstance(x, ast.Global): names.update(x.names)
        elif x.__class__.__name__ == 'TypeAlias': names.add(x.name.id)
        elif isinstance(x, ast.Call) and isinstance(x.func, ast.Name) and x.func.id in ('globals', 'exec', 'vars', 'setattr'): sure = False
    return names, sure
def where(file, mod, level):
    parts = (mod or '').split('.') if mod else []
    if level:
        base = os.path.dirname(file)
        for _ in range(level - 1): base = os.path.dirname(base)
        bases = [base]
    else: bases = [os.path.dirname(file), root, os.path.join(root, 'src')]
    for b in bases:
        at = os.path.join(b, *parts)
        if parts and os.path.isfile(at + '.py'): return at + '.py', None
        if os.path.isdir(at) and (parts or level): return os.path.join(at, '__init__.py'), at
    return None, None
def look(file, text, swap):
    out = []
    try: code = compile(text, file, 'exec', dont_inherit=True)
    except SyntaxError as e: return [(e.lineno or 1, 'Not valid Python: %s.' % (e.msg or 'syntax'))]
    except Exception: return []
    tree = ast.parse(text)
    names, sure = tops(tree)
    spots = {}
    for x in ast.walk(tree):
        if isinstance(x, ast.Name): spots.setdefault(x.id, x.lineno)
    if sure:
        lost = set()
        def scope(t):
            for s in t.get_symbols():
                n = s.get_name()
                if s.is_referenced() and n not in names and n not in KNOWN and n in spots:
                    if t.get_type() == 'module' or (s.is_global() and not s.is_assigned()): lost.add(n)
            for c in t.get_children(): scope(c)
        try: scope(symtable.symtable(text, file, 'exec'))
        except Exception: lost = set()
        for n in lost: out.append((spots[n], "The name '%s' is not defined." % n))
    def has(mfile, folder, name):
        if folder and (os.path.isfile(os.path.join(folder, name + '.py')) or os.path.isdir(os.path.join(folder, name))): return True
        t = swap.get(os.path.normcase(mfile), None) if os.path.normcase(mfile) in swap else text_of(mfile)
        if t is None: return True
        tr = tree_of(t)
        if tr is None: return True
        got, certain = tops(tr)
        return not certain or name in got or (name.startswith('__') and name.endswith('__'))
    mods = {}
    for x in ast.walk(tree):
        if isinstance(x, ast.ImportFrom):
            mfile, folder = where(file, x.module, x.level)
            if not mfile: continue
            for a in x.names:
                if a.name != '*' and not has(mfile, folder, a.name): out.append((x.lineno, "'%s' has no '%s'." % (('.' * x.level) + (x.module or ''), a.name)))
                elif a.name != '*' and folder:
                    sub = os.path.join(folder, a.name + '.py')
                    if os.path.isfile(sub): mods[a.asname or a.name] = (sub, None)
        elif isinstance(x, ast.Import):
            for a in x.names:
                if '.' in a.name and not a.asname: continue
                mfile, folder = where(file, a.name, 0)
                if mfile and folder is None: mods[a.asname or a.name] = (mfile, folder)
    stored = {}
    for x in ast.walk(tree):
        if isinstance(x, ast.Name) and isinstance(x.ctx, ast.Store): stored[x.id] = 1
        elif isinstance(x, ast.arg): stored[x.arg] = 1
    said = set()
    for x in ast.walk(tree):
        if isinstance(x, ast.Attribute) and isinstance(x.value, ast.Name) and x.value.id in mods and x.value.id not in stored and isinstance(x.ctx, ast.Load):
            key = (x.value.id, x.attr)
            if key not in said and not has(mods[x.value.id][0], mods[x.value.id][1], x.attr): said.add(key); out.append((x.lineno, "'%s' has no '%s'." % key))
    return out
norm = os.path.normcase
now = {norm(f['file']): f['after'] for f in job['files']}
was = {norm(f['file']): f['before'] for f in job['files']}
out = []
for f in job['files'] + [{'file': u} for u in job['users']]:
    mine = 'after' in f
    after = f['after'] if mine else text_of(f['file'])
    if after is None: continue
    got = look(f['file'], after, now)
    if not got: continue
    before = f['before'] if mine else after
    old = [t for _, t in look(f['file'], before, was)] if before is not None else []
    for line, t in got:
        if t in old: old.remove(t)
        else: out.append({'file': f['file'], 'line': line, 'text': t})
sys.stdout.write(json.dumps(out))
`

/** The Python a project was made for, without starting anything of its own: the one its environment was made from. */
export function pythonFor(root: string): string | null {
  for (const v of ['.venv', 'venv', 'env']) {
    try {
      const cfg = fs.readFileSync(path.join(root, v, 'pyvenv.cfg'), 'utf8')
      const home = /^home\s*=\s*(.+?)\s*$/m.exec(cfg)?.[1]
      for (const n of process.platform === 'win32' ? ['python.exe'] : ['python3', 'python']) if (home && fs.existsSync(path.join(home, n))) return path.join(home, n)
    } catch { /* none */ }
  }
  return program('python')?.file ?? null
}

export interface PyFile { file: string; before: string | null; after: string | null }
/** null: no Python here, or not in time. */
export function pythonFaults(root: string, files: PyFile[], users: string[], signal: AbortSignal): Promise<Fault[] | null> {
  const exe = pythonFor(root)
  if (!exe) return Promise.resolve([])
  return new Promise((resolve) => {
    // -I -S: nothing of the project, the person's settings or installed packages is loaded.
    const child = spawn(exe, ['-I', '-S', '-B', '-X', 'utf8', '-c', LOOK], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, cwd: path.dirname(exe) })
    const done = (r: Fault[] | null): void => { signal.removeEventListener('abort', stop); resolve(r) }
    const stop = (): void => { child.kill(); done(null) }
    signal.addEventListener('abort', stop, { once: true })
    let out = ''
    child.stdout.setEncoding('utf8').on('data', (d: string) => { out += d })
    child.once('error', () => done([]))
    child.once('close', () => { try { done(JSON.parse(out)) } catch { done([]) } })
    child.stdin.on('error', () => undefined)
    child.stdin.end(JSON.stringify({ root, files, users }))
  })
}
