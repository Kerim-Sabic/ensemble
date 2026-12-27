"""The ten pages every computer reads in the checks (photos10): made smaller from the open half. ten.py <open folder> <truth.json>"""
import io, json, os, sys
import fitz
from PIL import Image
src, truth = sys.argv[1], json.load(open(sys.argv[2], encoding='utf8'))
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ten')
os.makedirs(out, exist_ok=True)
P = ['Phone/IMG_20260107_124417.jpg', 'Phone/IMG_20260120_094512.jpg', 'Phone/IMG_20260125_104808.jpg', 'Phone/IMG_20260214_113045.jpg', 'Phone/IMG_20260301_092210.jpg', 'Phone/IMG_20260328_145050.jpg', 'Scans/Scan0004.jpg', 'Screenshots/Screenshot_20260312-184455.png']
say = {}
def small(im, side, q):
    im = im.convert('RGB'); k = side / max(im.size)
    if k < 1: im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    b = io.BytesIO(); im.save(b, 'JPEG', quality=q, optimize=True); return b.getvalue()
def words(p): return [{'t': w['t'], 'q': [round(c[i] / p['size'][i], 4) for c in w['q'] for i in (0, 1)]} for w in p['words']]
for f in P:
    name = os.path.basename(f)
    if f.endswith('.png'): data = open(os.path.join(src, f), 'rb').read()
    else: data = small(Image.open(os.path.join(src, f)), 1900 if 'IMG' in f else 1500, 62)
    open(os.path.join(out, name), 'wb').write(data)
    say[name] = [words(truth[f]['pages'][0])]
f = 'Letters/2026 school.pdf'
d, n = fitz.open(os.path.join(src, f)), fitz.open()
for p in d:
    x = p.get_pixmap(dpi=150)
    n.new_page(width=595, height=842).insert_image(fitz.Rect(0, 0, 595, 842), stream=small(Image.frombytes('RGB', (x.width, x.height), x.samples).convert('L'), 1500, 55))
n.save(os.path.join(out, 'School.pdf'), deflate=True, garbage=4)
say['School.pdf'] = [words(p) for p in truth[f]['pages']]
json.dump(say, open(os.path.join(out, 'words.json'), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
